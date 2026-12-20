package com.atlas.port;

import static org.springframework.http.HttpStatus.*;

import com.atlas.audit.Journal;
import com.atlas.port.QuayValidation.*;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.time.*;
import java.util.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/port/quay")
class QuayRuns {
  private final JdbcClient db;
  private final Journal journal;
  private final PortAccess access;
  private final ObjectMapper json;

  QuayRuns(JdbcClient db, Journal journal, PortAccess access, ObjectMapper json) {
    this.db = db;
    this.journal = journal;
    this.access = access;
    this.json = json;
  }

  record ServiceOrder(
      @NotNull UUID callId,
      @NotEmpty @Size(max = 100) List<@NotNull UUID> containerIds,
      @Min(1) @Max(86400) int secondsPerLift) {}

  record QuayRequest(
      @NotNull UUID siteId,
      @NotEmpty @Size(max = 32) List<@Valid @NotNull ServiceOrder> services,
      @NotBlank @Size(max = 200) String reason) {}

  record QuayApproval(
      @NotNull UUID siteId, @NotNull UUID runId, @NotBlank @Size(max = 200) String reason) {}

  record QuayRun(
      UUID id,
      Instant originAt,
      String state,
      Instant createdAt,
      String inputHash,
      boolean approved,
      boolean ownRequest,
      List<ServiceOrder> services,
      QuayPlan result) {}

  record Row(
      UUID id,
      UUID actor,
      Instant originAt,
      String state,
      Instant createdAt,
      String inputHash,
      boolean approved,
      String result,
      String snapshot) {}

  record Source(UUID id, UUID vesselId, Instant startsAt, Instant endsAt, int lengthMm, int teu) {}

  record Taken(UUID berthId, UUID craneId, UUID vesselId, Instant startsAt, Instant endsAt) {}

  record Event(UUID eventId, String digest) {}

  record Asset(UUID id, String kind, Integer lengthMm, Integer liftG) {}

  record Box(UUID id, int feet, int grossG) {}

  private static void require(boolean ok) {
    if (!ok) throw new ResponseStatusException(UNPROCESSABLE_ENTITY);
  }

  private static int seconds(Instant origin, Instant at) {
    return Math.toIntExact(Duration.between(origin, at).getSeconds());
  }

  private void lock(UUID tenant, UUID site) {
    db.sql("select pg_advisory_xact_lock(hashtextextended(?,0))")
        .param("quay:" + tenant + ":" + site)
        .query((rs, i) -> true)
        .single();
    access.lockTerminal(tenant, site);
  }

  private static final String ROWS =
      """
 select r.id,r.actor,r.origin_at,r.state,r.created_at,r.input_hash,exists(select from quay_booking b where b.tenant_id=r.tenant_id and b.run_id=r.id) approved,
 r.result::text result,o.payload->>'snapshot' snapshot from quay_run r join domain_outbox o on o.tenant_id=r.tenant_id and o.event_id=r.request_event
 where r.tenant_id=? and r.site_id=?
 """;

  private <T> T read(String text, Class<T> type) {
    try {
      return json.readValue(text, type);
    } catch (JsonProcessingException e) {
      throw new IllegalStateException("invalid quay history", e);
    }
  }

  @GetMapping
  List<QuayRun> quayHistory(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam UUID siteId,
      @RequestParam(defaultValue = "0") int page) {
    access.require(jwt, tenant, siteId, false);
    if (page < 0 || page > 10000) throw new ResponseStatusException(BAD_REQUEST);
    return db
        .sql(ROWS + " order by r.created_at desc,r.id limit 10 offset ?")
        .params(tenant, siteId, page * 10)
        .query(Row.class)
        .list()
        .stream()
        .map(
            r ->
                new QuayRun(
                    r.id,
                    r.originAt,
                    r.state,
                    r.createdAt,
                    r.inputHash,
                    r.approved,
                    r.actor.equals(UUID.fromString(jwt.getSubject())),
                    read(r.snapshot, QuayInput.class).calls().stream()
                        .map(
                            c ->
                                new ServiceOrder(
                                    c.id(),
                                    c.lifts().stream().map(Lift::container).toList(),
                                    c.lifts().getFirst().seconds()))
                        .toList(),
                    r.result == null ? null : read(r.result, QuayPlan.class)))
        .toList();
  }

  @PostMapping
  Journal.Receipt computeQuay(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @Valid @RequestBody QuayRequest r) {
    UUID actor = access.require(jwt, tenant, r.siteId, true);
    return journal.run(
        tenant,
        actor,
        key,
        "QuayRequested",
        r.reason,
        r,
        () -> {
          lock(tenant, r.siteId);
          if (db.sql(
                  "select exists(select from quay_run where tenant_id=? and site_id=? and state='QUEUED')")
              .params(tenant, r.siteId)
              .query(Boolean.class)
              .single()) throw new ResponseStatusException(CONFLICT);
          return request(tenant, actor, key, r);
        });
  }

  private Journal.Change request(UUID tenant, UUID actor, UUID key, QuayRequest r) {
    UUID site = r.siteId;
    var sources = new LinkedHashMap<UUID, Source>();
    var ids = new LinkedHashSet<UUID>();
    for (var service : r.services) {
      require(!sources.containsKey(service.callId));
      for (var id : service.containerIds) require(ids.add(id));
      var source =
          db.sql(
                  """
 select c.id,c.vessel_id,c.starts_at,c.ends_at,v.length_mm,v.teu from port_call c join port_asset v on v.tenant_id=c.tenant_id and v.id=c.vessel_id
 where c.tenant_id=? and c.site_id=? and c.id=? and c.starts_at>clock_timestamp()
 and not exists(select from quay_booking b where b.tenant_id=c.tenant_id and b.call_id=c.id)
 """)
              .params(tenant, site, service.callId)
              .query(Source.class)
              .optional()
              .orElseThrow(() -> new ResponseStatusException(CONFLICT));
      sources.put(source.id, source);
    }
    require(ids.size() <= 500);
    Instant origin =
        sources.values().stream().map(Source::startsAt).min(Instant::compareTo).orElseThrow();
    Instant last =
        sources.values().stream().map(Source::endsAt).max(Instant::compareTo).orElseThrow();
    require(Duration.between(origin, last).compareTo(Duration.ofDays(31)) <= 0);
    int horizon = seconds(origin, last);
    require(horizon > 0);
    var occupied = new HashMap<UUID, List<Span>>();
    var taken =
        db.sql(
                """
 select berth_id,crane_id,vessel_id,starts_at,ends_at from quay_booking where tenant_id=? and site_id=? and ends_at>? and starts_at<? order by starts_at limit 4097
 """)
            .params(tenant, site, origin.atOffset(ZoneOffset.UTC), last.atOffset(ZoneOffset.UTC))
            .query(Taken.class)
            .list();
    require(taken.size() <= 4096);
    for (var t : taken) {
      int start = Math.max(0, seconds(origin, t.startsAt));
      int end = Math.min(horizon, seconds(origin, t.endsAt.plusNanos(999999999)));
      if (start >= end) continue;
      for (var resource : List.of(t.berthId, t.craneId, t.vesselId)) {
        var spans = occupied.computeIfAbsent(resource, k -> new ArrayList<>());
        if (!spans.isEmpty() && spans.getLast().end() >= start) mergeOverlap(spans, start, end);
        else spans.add(new Span(start, end));
        require(spans.size() <= 128);
      }
    }
    var assets =
        db.sql(
                "select id,kind,length_mm,lift_g from port_asset where tenant_id=? and site_id=? and kind in ('BERTH','CRANE') order by id limit 97")
            .params(tenant, site)
            .query(Asset.class)
            .list();
    var berths =
        assets.stream()
            .filter(a -> "BERTH".equals(a.kind))
            .map(a -> new Berth(a.id, a.lengthMm, occupied.getOrDefault(a.id, List.of())))
            .toList();
    var reach = berths.stream().map(Berth::id).toList();
    var cranes =
        assets.stream()
            .filter(a -> "CRANE".equals(a.kind))
            .map(a -> new Crane(a.id, a.liftG, reach, occupied.getOrDefault(a.id, List.of())))
            .toList();
    require(
        !berths.isEmpty()
            && berths.size() <= 32
            && !cranes.isEmpty()
            && cranes.size() <= 64
            && cranes.size() * berths.size() * sources.size() <= 6000);
    var boxes = new HashMap<UUID, Box>();
    db.sql(
            """
 select c.id,c.feet,c.gross_g from port_container c where c.tenant_id=? and c.site_id=? and c.id=any(string_to_array(?,',')::uuid[])
 and not exists(select from quay_lift l where l.tenant_id=c.tenant_id and l.container_id=c.id)
 """)
        .params(tenant, site, String.join(",", ids.stream().map(UUID::toString).toList()))
        .query(Box.class)
        .list()
        .forEach(b -> boxes.put(b.id, b));
    if (boxes.size() != ids.size()) throw new ResponseStatusException(CONFLICT);
    var vessels = new LinkedHashMap<UUID, Vessel>();
    var calls = new ArrayList<Call>();
    for (var service : r.services) {
      var s = sources.get(service.callId);
      vessels.put(
          s.vesselId,
          new Vessel(s.vesselId, s.lengthMm, s.teu, occupied.getOrDefault(s.vesselId, List.of())));
      var lifts =
          service.containerIds.stream()
              .map(boxes::get)
              .map(b -> new Lift(b.id, b.feet, b.grossG, service.secondsPerLift))
              .toList();
      int arrival = seconds(origin, s.startsAt.plusNanos(999999999));
      int end = seconds(origin, s.endsAt);
      require(arrival < end);
      calls.add(new Call(s.id, s.vesselId, arrival, end, lifts));
    }
    return enqueue(
        tenant,
        actor,
        key,
        site,
        origin,
        new QuayInput(horizon, 42, 10000, berths, cranes, List.copyOf(vessels.values()), calls));
  }

  private static void mergeOverlap(List<Span> spans, int start, int end) {
    Span prev = spans.removeLast();
    spans.add(new Span(Math.min(prev.start(), start), Math.max(prev.end(), end)));
  }

  private Journal.Change enqueue(
      UUID tenant, UUID actor, UUID key, UUID site, Instant origin, QuayInput data) {
    UUID id = UUID.randomUUID();
    try {
      String snapshot = json.writeValueAsString(data);
      require(snapshot.length() <= 1048576);
      var event =
          db.sql(
                  """
 with data as(select ?::text snapshot)
 insert into domain_outbox(tenant_id,aggregate_id,aggregate_version,event_type,correlation_id,causation_id,payload)
 select ?,?,1,'QuayRequested',current_setting('atlas.correlation_id')::uuid,?,
 jsonb_build_object('snapshot',snapshot,'inputHash',encode(sha256(convert_to(snapshot,'UTF8')),'hex')) from data
 returning event_id,payload->>'inputHash' digest
 """)
              .params(snapshot, tenant, id, key)
              .query(Event.class)
              .single();
      db.sql(
              "insert into quay_run(tenant_id,id,site_id,actor,origin_at,request_event,input_hash) values(?,?,?,?,?,?,?)")
          .params(
              tenant, id, site, actor, origin.atOffset(ZoneOffset.UTC), event.eventId, event.digest)
          .update();
      return new Journal.Change(id, null, Map.of("inputHash", event.digest, "siteId", site));
    } catch (JsonProcessingException e) {
      throw new IllegalStateException("quay snapshot", e);
    }
  }

  @PostMapping("/approve")
  Journal.Receipt approveQuay(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @Valid @RequestBody QuayApproval r) {
    access.access().require(jwt, tenant, true);
    UUID actor = access.require(jwt, tenant, r.siteId, true);
    return journal.run(
        tenant,
        actor,
        key,
        "QuayApproved",
        r.reason,
        r,
        () -> {
          lock(tenant, r.siteId);
          var run =
              db.sql(ROWS + " and r.id=? for update of r")
                  .params(tenant, r.siteId, r.runId)
                  .query(Row.class)
                  .optional()
                  .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
          if (run.actor.equals(actor)) throw new ResponseStatusException(FORBIDDEN);
          if (!"SUCCEEDED".equals(run.state) || run.approved)
            throw new ResponseStatusException(CONFLICT);
          var input = read(run.snapshot, QuayInput.class);
          var plan = read(run.result, QuayPlan.class);
          QuayValidation.verify(input, plan);
          if (!run.inputHash.equals(plan.inputHash())) throw new ResponseStatusException(CONFLICT);
          for (var slot : plan.allocations()) {
            var call =
                input.calls().stream()
                    .filter(c -> c.id().equals(slot.call()))
                    .findFirst()
                    .orElseThrow();
            db.sql(
                    """
 insert into quay_booking(tenant_id,site_id,call_id,run_id,berth_id,crane_id,vessel_id,starts_at,ends_at)
 values(?,?,?,?,?,?,?,?,?)
 """)
                .params(
                    tenant,
                    r.siteId,
                    call.id(),
                    r.runId,
                    slot.berth(),
                    slot.crane(),
                    call.vessel(),
                    run.originAt.plusSeconds(slot.start()).atOffset(ZoneOffset.UTC),
                    run.originAt.plusSeconds(slot.end()).atOffset(ZoneOffset.UTC))
                .update();
            int seq = 0;
            for (var lift : call.lifts())
              db.sql(
                      "insert into quay_lift(tenant_id,site_id,call_id,seq,container_id,seconds) values(?,?,?,?,?,?)")
                  .params(tenant, r.siteId, call.id(), ++seq, lift.container(), lift.seconds())
                  .update();
          }
          db.sql(
                  """
 insert into domain_outbox(tenant_id,aggregate_id,aggregate_version,event_type,correlation_id,causation_id,payload)
 values(?,?,3,'QuayApproved',current_setting('atlas.correlation_id')::uuid,?,jsonb_build_object('siteId',?::uuid))
 """)
              .params(tenant, r.runId, key, r.siteId)
              .update();
          return new Journal.Change(
              r.runId, null, Map.of("inputHash", run.inputHash, "calls", input.calls().size()));
        });
  }
}
