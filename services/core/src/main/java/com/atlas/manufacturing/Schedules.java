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
      Instant finishedAt) {}

  record ScheduleDetail(
      ScheduleJob job, Shop input, Proposal proposal, List<Factory.Ticket> orders) {}

  private static final String SELECT =
      "select id,site_id,revision,origin,state,input_hash,created_at,finished_at from schedule_run where tenant_id=? and site_id=?";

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
            () -> request(tenant, actor, key, r));
    return job(tenant, r.siteId, receipt.id());
  }

  private Journal.Change request(UUID tenant, UUID actor, UUID key, ScheduleCommand r) {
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
    var orders = factory.orders(tenant, r.siteId, 0, r.orders);
    if (orders.size() != r.orders.size())
      throw new ResponseStatusException(CONFLICT, "Selecione ordens em rascunho da mesma fábrica.");
    var snapshot = calendar(tenant, zone, r, orders);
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

  Shop calendar(UUID tenant, ZoneId zone, ScheduleCommand r, List<Factory.Ticket> orders) {
    var stops =
        db.sql(
                """
    select id,machine,kind,starts_at,ends_at,reason from factory_calendar
    where tenant_id=? and site_id=? and starts_at<? and ends_at>? order by machine,starts_at,ends_at,id limit 6401
    """)
            .params(
                tenant,
                r.siteId,
                r.origin.plusSeconds(r.horizon).atOffset(ZoneOffset.UTC),
                r.origin.atOffset(ZoneOffset.UTC))
            .query(Factory.Stop.class)
            .list();
    return ShopCalendar.freeze(
        r.origin, r.horizon, zone, factory.machines(tenant, r.siteId), stops, orders);
  }
}
