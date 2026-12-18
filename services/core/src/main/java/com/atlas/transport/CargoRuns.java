package com.atlas.transport;

import static org.springframework.http.HttpStatus.*;

import com.atlas.audit.Journal;
import com.atlas.transport.CargoValidation.*;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.time.Instant;
import java.util.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/transport/loads/{loadId}/packing")
class CargoRuns {
  private final JdbcClient db;
  private final TransportAccess access;
  private final Journal journal;
  private final ObjectMapper json;

  CargoRuns(JdbcClient db, TransportAccess access, Journal journal, ObjectMapper json) {
    this.db = db;
    this.access = access;
    this.journal = journal;
    this.json = json;
  }

  record CargoCommand(
      @NotNull UUID siteId,
      @Positive int version,
      @NotEmpty @Size(max = 32) List<@NotBlank @Size(max = 64) String> destinations,
      @Positive Integer doorWidthMm,
      @Positive Integer doorHeightMm,
      @Positive Long zoneLimitG,
      @NotBlank @Size(max = 200) String reason) {}

  record CargoRun(
      UUID id,
      int loadVersion,
      String state,
      Instant createdAt,
      Instant finishedAt,
      String inputHash,
      boolean current) {}

  record CargoDetail(
      CargoRun run, List<String> destinations, CargoInput input, CargoResult result) {}

  record Stored(String destinations, String snapshot, String result) {}

  record Source(
      UUID id,
      int widthMm,
      int heightMm,
      int depthMm,
      long grossG,
      boolean fragile,
      String orientation,
      long maxStackG,
      String temperature,
      String destination,
      int priority) {}

  record RequestEvent(UUID eventId, String digest) {}

  private static final String HISTORY =
      """
    select r.id,r.load_version,r.state,r.created_at,r.finished_at,r.input_hash,
    (c.id is not null and c.version=r.load_version) as current
    from cargo_run r left join cargo_ready c on r.tenant_id=c.tenant_id and r.load_id=c.id
    where r.tenant_id=? and r.site_id=? and r.load_id=?
    """;

  @GetMapping
  List<CargoRun> cargoHistory(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @PathVariable UUID loadId,
      @RequestParam UUID siteId,
      @RequestParam(defaultValue = "0") int page) {
    access.require(jwt, tenant, siteId, false);
    if (page < 0 || page > 10000) throw new ResponseStatusException(BAD_REQUEST);
    return db.sql(HISTORY + " order by r.created_at desc,r.id limit 50 offset ?")
        .params(tenant, siteId, loadId, page * 50)
        .query(CargoRun.class)
        .list();
  }

  @GetMapping("/{id}")
  @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ, timeout = 8)
  CargoDetail cargoDetail(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @PathVariable UUID loadId,
      @RequestParam UUID siteId,
      @PathVariable UUID id)
      throws JsonProcessingException {
    access.require(jwt, tenant, siteId, false);
    var run =
        db.sql(HISTORY + " and r.id=?")
            .params(tenant, siteId, loadId, id)
            .query(CargoRun.class)
            .optional()
            .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
    var data =
        db.sql(
                """
      select to_json(r.destinations)::text destinations,o.payload->>'snapshot' snapshot,r.result::text result
      from cargo_run r join domain_outbox o on r.tenant_id=o.tenant_id and r.request_event=o.event_id
      where r.tenant_id=? and r.id=? and o.aggregate_id=r.id
      and r.input_hash=encode(sha256(convert_to(o.payload->>'snapshot','UTF8')),'hex')
      """)
            .params(tenant, id)
            .query(Stored.class)
            .single();
    var input = json.readValue(data.snapshot, CargoInput.class);
    var result = data.result == null ? null : json.readValue(data.result, CargoResult.class);
    if (result != null) CargoValidation.verify(input, result);
    return new CargoDetail(
        run, List.of(json.readValue(data.destinations, String[].class)), input, result);
  }

  @PostMapping
  @Transactional(timeout = 10)
  Journal.Receipt queueCargo(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @PathVariable UUID loadId,
      @Valid @RequestBody CargoCommand r) {
    var actor = access.require(jwt, tenant, r.siteId, true);
    return journal.run(
        tenant,
        actor,
        key,
        "CargoRequested",
        r.reason,
        List.of(loadId, r),
        () -> request(tenant, loadId, actor, key, r));
  }

  private CargoInput snapshot(UUID tenant, UUID loadId, CargoCommand r) {
    var version =
        db.sql(
                "select version from transport_load where tenant_id=? and site_id=? and id=? for update")
            .params(tenant, r.siteId, loadId)
            .query(Integer.class)
            .optional()
            .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
    if (version != r.version) throw new ResponseStatusException(CONFLICT);
    var v =
        db.sql(
                """
      select vehicle_id id,width_mm,height_mm,depth_mm,payload_g,temperature from cargo_ready
      where tenant_id=? and site_id=? and id=? and version=?
      """)
            .params(tenant, r.siteId, loadId, r.version)
            .query(CargoVehicle.class)
            .optional()
            .orElseThrow(() -> new ResponseStatusException(CONFLICT));
    var sources =
        db.sql(
                """
      select h.id,h.width_mm,h.height_mm,h.depth_mm,h.gross_g,h.fragile,h.orientation,h.max_stack_g,h.temperature,
      d.code destination,6-o.priority priority from transport_load_unit u
      join handling_unit h on u.tenant_id=h.tenant_id and u.unit_id=h.id
      join sales_order o on o.tenant_id=h.tenant_id and o.id=h.order_id
      join partner p on p.tenant_id=o.tenant_id and p.id=o.customer_id
      join site d on d.tenant_id=p.tenant_id and d.id=p.site_id
      where u.tenant_id=? and u.load_id=? order by h.id
      """)
            .params(tenant, loadId)
            .query(Source.class)
            .list();
    var stops = sources.stream().map(Source::destination).distinct().toList();
    int width = Objects.requireNonNullElse(r.doorWidthMm, v.widthMm());
    int height = Objects.requireNonNullElse(r.doorHeightMm, v.heightMm());
    long limit = Objects.requireNonNullElse(r.zoneLimitG, v.payloadG());
    if (stops.size() != r.destinations.size()
        || !r.destinations.containsAll(stops)
        || width > v.widthMm()
        || height > v.heightMm()
        || limit > v.payloadG()) throw new ResponseStatusException(UNPROCESSABLE_ENTITY);
    var items =
        sources.stream()
            .map(
                s ->
                    new CargoItem(
                        s.id,
                        s.widthMm,
                        s.heightMm,
                        s.depthMm,
                        s.grossG,
                        s.fragile,
                        s.orientation,
                        s.maxStackG,
                        s.temperature,
                        r.destinations.indexOf(s.destination) + 1,
                        s.priority))
            .toList();
    List<CargoZone> zones = new ArrayList<>();
    if (v.depthMm() > 1) zones.add(new CargoZone(v.depthMm() / 2, limit));
    zones.add(new CargoZone(v.depthMm(), limit));
    return new CargoInput(
        v, items, new CargoDoor((v.widthMm() - width) / 2, width, height), zones, true, 42, 10000);
  }

  private Journal.Change request(UUID tenant, UUID loadId, UUID actor, UUID key, CargoCommand r) {
    db.sql("select pg_advisory_xact_lock(hashtextextended(?,0))")
        .param("cargo:" + tenant)
        .query((rs, i) -> true)
        .single();
    if (db.sql("select count(*) from cargo_run where tenant_id=? and state='QUEUED'")
            .param(tenant)
            .query(Integer.class)
            .single()
        >= 8) throw new ResponseStatusException(TOO_MANY_REQUESTS);
    if (db.sql(
            "select exists(select from cargo_run where tenant_id=? and load_id=? and state='QUEUED')")
        .params(tenant, loadId)
        .query(Boolean.class)
        .single()) throw new ResponseStatusException(CONFLICT);
    var input = snapshot(tenant, loadId, r);
    var id = UUID.randomUUID();
    try {
      var event =
          db.sql(
                  """
        with data as (select ?::text snapshot)
        insert into domain_outbox(tenant_id,aggregate_id,aggregate_version,event_type,correlation_id,causation_id,payload)
        select ?,?,1,'CargoRequested',current_setting('atlas.correlation_id')::uuid,?,
        jsonb_build_object('snapshot',snapshot,'inputHash',encode(sha256(convert_to(snapshot,'UTF8')),'hex')) from data
        returning event_id,payload->>'inputHash' digest
        """)
              .params(json.writeValueAsString(input), tenant, id, key)
              .query(RequestEvent.class)
              .single();
      db.sql(
              """
        insert into cargo_run(tenant_id,id,site_id,actor,load_id,load_version,destinations,request_event,input_hash)
        values(?,?,?,?,?,?,array(select jsonb_array_elements_text(?::jsonb)),?,?)
        """)
          .params(
              tenant,
              id,
              r.siteId,
              actor,
              loadId,
              r.version,
              json.writeValueAsString(r.destinations),
              event.eventId,
              event.digest)
          .update();
      return new Journal.Change(
          id,
          null,
          Map.of("inputHash", event.digest, "loadId", loadId, "destinations", r.destinations));
    } catch (JsonProcessingException ex) {
      throw new IllegalStateException(ex);
    }
  }
}
