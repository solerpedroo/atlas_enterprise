package com.atlas.manufacturing;

import static org.springframework.http.HttpStatus.*;

import com.atlas.audit.Journal;
import com.atlas.manufacturing.ShopCalendar.*;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.time.*;
import java.util.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/manufacturing/schedules")
class Schedules {
  private final JdbcClient db;
  private final Factory factory;
  private final Journal journal;
  private final ObjectMapper mapper;

  Schedules(JdbcClient db, Factory factory, Journal journal, ObjectMapper mapper) {
    this.db = db;
    this.factory = factory;
    this.journal = journal;
    this.mapper = mapper;
  }

  record ScheduleCommand(
      @NotNull UUID siteId,
      @NotNull Instant origin,
      @Min(1) @Max(2678400) int horizon,
      @NotEmpty @Size(max = 150) List<@NotNull UUID> orders,
      @NotBlank @Size(max = 200) String reason) {}

  record ScheduleJob(
      UUID id,
      UUID siteId,
      int revision,
      Instant origin,
      String state,
      String inputHash,
      Instant createdAt,
      Instant finishedAt,
      UUID repairId) {}

  record ScheduleDetail(
      ScheduleJob job, Shop input, Proposal proposal, List<Factory.Ticket> orders) {}

  private static final String SELECT =
      "select id,site_id,revision,origin,state,input_hash,created_at,finished_at,(select f.id from factory_replan f where f.tenant_id=schedule_run.tenant_id and f.run_id=schedule_run.id) repair_id from schedule_run where tenant_id=? and site_id=?";

  @GetMapping
  List<ScheduleJob> schedules(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam UUID siteId,
      @RequestParam(defaultValue = "0") int page) {
    factory.authorize(jwt, tenant, siteId, Factory.Permission.READ);
    if (page < 0 || page > 10000) throw new ResponseStatusException(BAD_REQUEST);
    return db.sql(SELECT + " order by revision desc limit 20 offset ?")
        .params(tenant, siteId, page * 20)
        .query(ScheduleJob.class)
        .list();
  }

  private ScheduleJob job(UUID tenant, UUID site, UUID id) {
    return db.sql(SELECT + " and id=?")
        .params(tenant, site, id)
        .query(ScheduleJob.class)
        .optional()
        .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
  }

  record History(String snapshot, String result, String orders) {}

  @GetMapping("/{id}")
  ScheduleDetail scheduleDetail(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam UUID siteId,
      @PathVariable UUID id)
      throws JsonProcessingException {
    factory.authorize(jwt, tenant, siteId, Factory.Permission.READ);
    var job = job(tenant, siteId, id);
    var data =
        db.sql(
                """
   select o.payload->>'snapshot' snapshot,r.result::text,a.after_data->'result'->'orders' as orders
    from schedule_run r join domain_outbox o on r.tenant_id=o.tenant_id and r.request_event=o.event_id
    join audit_entry a on a.tenant_id=r.tenant_id and a.resource=r.id and a.action='ScheduleRequested'
    where r.tenant_id=? and r.site_id=? and r.id=?
   """)
            .params(tenant, siteId, id)
            .query(History.class)
            .single();
    return new ScheduleDetail(
        job,
        mapper.readValue(data.snapshot, Shop.class),
        data.result == null ? null : mapper.readValue(data.result, Proposal.class),
        List.of(mapper.readValue(data.orders, Factory.Ticket[].class)));
  }

  @PostMapping
  @ResponseStatus(ACCEPTED)
  ScheduleJob schedule(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @Valid @RequestBody ScheduleCommand r) {
    var actor = factory.authorize(jwt, tenant, r.siteId, Factory.Permission.PLAN);
    var receipt =
        journal.run(
            tenant,
            actor,
            key,
            "ScheduleRequested",
            r.reason,
            r,
            () -> request(tenant, actor, key, r, false));
    return job(tenant, r.siteId, receipt.id());
  }

  private Journal.Change request(
      UUID tenant, UUID actor, UUID key, ScheduleCommand r, boolean repair) {
    if (r.origin.getNano() != 0
        || r.origin.isBefore(Instant.parse("2000-01-01T00:00:00Z"))
        || r.origin.isAfter(Instant.parse("2200-01-01T00:00:00Z"))
        || new HashSet<>(r.orders).size() != r.orders.size())
      throw new ResponseStatusException(BAD_REQUEST);
    db.sql("select pg_advisory_xact_lock(hashtextextended(?,0))")
        .param("schedules:" + tenant)
        .query((rs, i) -> true)
        .single();
    var zone = ZoneId.of(factory.zone(tenant, r.siteId, true));
    if (db.sql("select count(*) from schedule_run where tenant_id=? and state='QUEUED'")
            .param(tenant)
            .query(Integer.class)
            .single()
        >= 8) throw new ResponseStatusException(TOO_MANY_REQUESTS);
    var orders = factory.orders(tenant, r.siteId, 0, r.orders, repair);
    if (orders.size() != r.orders.size())
      throw new ResponseStatusException(CONFLICT, "Selecione ordens em rascunho da mesma fábrica.");
    var snapshot = calendar(tenant, zone, r, orders, repair);
    String input, digest;
    try {
      input = mapper.writeValueAsString(snapshot);
      byte[] bytes = input.getBytes(StandardCharsets.UTF_8);
      if (bytes.length > 1048576) throw new ResponseStatusException(PAYLOAD_TOO_LARGE);
      digest = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
    } catch (NoSuchAlgorithmException | JsonProcessingException ex) {
      throw new IllegalStateException(ex);
    }
    UUID id = UUID.randomUUID();
    UUID event =
        db.sql(
                """
   insert into domain_outbox(tenant_id,aggregate_id,aggregate_version,event_type,correlation_id,causation_id,payload)
   values(?,?,1,'ScheduleRequested',current_setting('atlas.correlation_id')::uuid,?,jsonb_build_object('inputHash',?::text,'snapshot',?::text)) returning event_id
   """)
            .params(tenant, id, key, digest, input)
            .query(UUID.class)
            .single();
    int revision =
        db.sql(
                """
   insert into schedule_run(tenant_id,id,site_id,actor,revision,origin,request_event,input_hash)
   select ?,?,?,?,coalesce(max(revision),0)+1,?,?,? from schedule_run where tenant_id=? and site_id=? returning revision
   """)
            .params(
                tenant,
                id,
                r.siteId,
                actor,
                r.origin.atOffset(ZoneOffset.UTC),
                event,
                digest,
                tenant,
                r.siteId)
            .query(Integer.class)
            .single();
    return new Journal.Change(
        id, null, Map.of("revision", revision, "orders", orders, "inputHash", digest));
  }

  Shop calendar(
      UUID tenant, ZoneId zone, ScheduleCommand r, List<Factory.Ticket> orders, boolean repair) {
    var query =
        db.sql(
                """
     select id,machine,kind,starts_at,ends_at,reason from factory_calendar
     where tenant_id=:tenant and site_id=:site and starts_at<:until and ends_at>:begin
     """
                    + (repair ? " and (kind<>'BOOKING' or id not in (:steps))" : "")
                    + " order by machine,starts_at,ends_at,id limit 6401")
            .param("tenant", tenant)
            .param("site", r.siteId)
            .param("until", r.origin.plusSeconds(r.horizon).atOffset(ZoneOffset.UTC))
            .param("begin", r.origin.atOffset(ZoneOffset.UTC));
    if (repair)
      query.param(
          "steps", orders.stream().flatMap(o -> o.steps().stream()).map(Factory.Step::id).toList());
    var stops = query.query(Factory.Stop.class).list();
    return ShopCalendar.freeze(
        r.origin, r.horizon, zone, factory.machines(tenant, r.siteId), stops, orders);
  }

  record Disruption(
      UUID id,
      String machine,
      String cause,
      String reason,
      Instant createdAt,
      int affected,
      int frozen,
      String status,
      UUID runId) {}

  @GetMapping("/disruptions")
  List<Disruption> disruptions(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam UUID siteId,
      @RequestParam(defaultValue = "0") int page) {
    factory.authorize(jwt, tenant, siteId, Factory.Permission.READ);
    if (page < 0 || page > 10000) throw new ResponseStatusException(BAD_REQUEST);
    return db.sql(
            """
    select id,machine,cause,reason,created_at,cardinality(affected) affected,cardinality(frozen) frozen,status,run_id
    from factory_replan where tenant_id=? and site_id=? order by created_at desc,id limit 20 offset ?
   """)
        .params(tenant, siteId, page * 20)
        .query(Disruption.class)
        .list();
  }

  private record Pending(
      UUID tenant,
      UUID site,
      UUID id,
      UUID actor,
      String reason,
      List<UUID> orders,
      Instant first,
      Instant due) {}

  @org.springframework.scheduling.annotation.Scheduled(fixedDelay = 1500)
  void proposeRepairs() {
    var pending =
        db.sql(
                """
   select f.*,d.first_start,d.last_due from factory_replan f cross join lateral (
    select min(b.starts_at) first_start,max(w.due_at) last_due from machine_booking b join work_order w
    on w.tenant_id=b.tenant_id and w.id=b.order_id where b.tenant_id=f.tenant_id and b.order_id=any(f.affected)
   ) d where status='PENDING' order by f.created_at limit 8
  """)
            .query(
                (r, i) ->
                    new Pending(
                        r.getObject("tenant_id", UUID.class),
                        r.getObject("site_id", UUID.class),
                        r.getObject("id", UUID.class),
                        r.getObject("actor", UUID.class),
                        r.getString("reason"),
                        List.of((UUID[]) r.getArray("affected").getArray()),
                        r.getTimestamp("first_start").toInstant(),
                        r.getTimestamp("last_due").toInstant()))
            .list();
    for (var item : pending) {
      var start =
          Instant.ofEpochSecond(
              Math.max(Instant.now().getEpochSecond() + 120, item.first.getEpochSecond()));
      long horizon = Math.max(86400, item.due.getEpochSecond() - start.getEpochSecond() + 3600);
      if (item.due.isBefore(start) || horizon > 2678400 || item.orders.size() > 150) {
        flag(item, "LIMIT");
        continue;
      }
      var command = new ScheduleCommand(item.site, start, (int) horizon, item.orders, item.reason);
      try {
        journal.run(
            item.tenant,
            item.actor,
            item.id,
            "ScheduleRequested",
            item.reason,
            Map.of("incident", item.id),
            () -> {
              var result = request(item.tenant, item.actor, item.id, command, true);
              int changed =
                  db.sql(
                          "update factory_replan set status='PROPOSED',run_id=? where tenant_id=? and id=? and status='PENDING'")
                      .params(result.id(), item.tenant, item.id)
                      .update();
              if (changed != 1) throw new ResponseStatusException(CONFLICT);
              return result;
            });
      } catch (ResponseStatusException e) {
        if (e.getStatusCode() != TOO_MANY_REQUESTS)
          flag(item, e.getStatusCode() == CONFLICT ? "STALE" : "LIMIT");
      }
    }
  }

  private void flag(Pending item, String status) {
    db.sql("update factory_replan set status=? where tenant_id=? and id=? and status='PENDING'")
        .params(status, item.tenant, item.id)
        .update();
  }
}
