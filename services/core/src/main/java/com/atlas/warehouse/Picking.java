package com.atlas.warehouse;

import static org.springframework.http.HttpStatus.*;

import com.atlas.audit.Journal;
import com.atlas.identity.SiteAccess;
import com.atlas.warehouse.Walkway.*;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.util.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/warehouse/picking")
class Picking {
  private final JdbcClient db;
  private final Journal journal;
  private final ObjectMapper json;
  private final SiteAccess access;

  Picking(JdbcClient db, Journal journal, ObjectMapper json, SiteAccess access) {
    this.db = db;
    this.journal = journal;
    this.json = json;
    this.access = access;
  }

  record PickSource(
      UUID movementId,
      UUID reservationId,
      UUID orderId,
      UUID stockId,
      UUID locationId,
      String location,
      String sku,
      String lot,
      long quantity,
      String massG,
      String volumeMm3,
      Instant expiresAt) {}

  record PickCommand(
      @NotNull UUID siteId,
      @Positive int layoutRevision,
      @NotNull UUID staging,
      @NotEmpty @Size(max = 128) List<@NotNull UUID> movements,
      @Positive @Max(1000000000000L) long maxMassG,
      @Positive @Max(1000000000000000L) long maxVolumeMm3,
      @NotBlank @Size(max = 200) String reason) {}

  record PickJob(
      UUID id,
      UUID siteId,
      String state,
      String inputHash,
      int layoutRevision,
      UUID staging,
      Instant createdAt,
      Instant finishedAt) {}

  record PickDetail(
      PickJob job, Graph graph, List<PickSource> sources, PickValidation.PickResult result) {}

  private static final String SOURCES =
      """
 select movement_id,reservation_id,order_id,stock_id,location_id,location,sku,lot,quantity,
 mass_g::text,volume_mm3::text,expires_at
 from pick_source p where tenant_id=:tenant and site_id=:site and not exists(select from pick_task t where t.tenant_id=p.tenant_id and t.movement_id=p.movement_id)
 """;

  private void range(int page) {
    if (page < 0 || page > 10000) throw new ResponseStatusException(BAD_REQUEST);
  }

  @GetMapping("/sources")
  List<PickSource> sources(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam UUID siteId,
      @RequestParam(defaultValue = "0") int page) {
    access.require(jwt, tenant, siteId, false);
    range(page);
    return db.sql(SOURCES + " order by occurred_at,movement_id limit 50 offset :skip")
        .param("tenant", tenant)
        .param("site", siteId)
        .param("skip", page * 50)
        .query(PickSource.class)
        .list();
  }

  private static final String JOBS =
      "select id,site_id,state,input_hash,layout_revision,staging,created_at,finished_at from picking_run where tenant_id=? and site_id=?";

  @GetMapping
  List<PickJob> jobs(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam UUID siteId,
      @RequestParam(defaultValue = "0") int page) {
    access.require(jwt, tenant, siteId, false);
    range(page);
    return db.sql(JOBS + " order by created_at desc,id limit 20 offset ?")
        .params(tenant, siteId, page * 20)
        .query(PickJob.class)
        .list();
  }

  private PickJob get(UUID tenant, UUID site, UUID id) {
    return db.sql(JOBS + " and id=?")
        .params(tenant, site, id)
        .query(PickJob.class)
        .optional()
        .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
  }

  record Stored(String snapshot, String sources, String result) {}

  @org.springframework.transaction.annotation.Transactional(
      readOnly = true,
      isolation = org.springframework.transaction.annotation.Isolation.REPEATABLE_READ)
  @GetMapping("/{id}")
  PickDetail detail(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam UUID siteId,
      @PathVariable UUID id)
      throws JsonProcessingException {
    access.require(jwt, tenant, siteId, false);
    return restore(tenant, siteId, id);
  }

  private String hashSnapshot(String snapshot) {
    byte[] bytes = snapshot.getBytes(StandardCharsets.UTF_8);
    if (bytes.length > 1048576) throw new ResponseStatusException(PAYLOAD_TOO_LARGE);
    try {
      return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
    } catch (NoSuchAlgorithmException ex) {
      throw new IllegalStateException(ex);
    }
  }

  PickDetail restore(UUID tenant, UUID siteId, UUID id) throws JsonProcessingException {
    var job = get(tenant, siteId, id);
    var data =
        db.sql(
                """
 select o.payload->>'snapshot' snapshot,r.sources::text,r.result::text from picking_run r
 join domain_outbox o on o.tenant_id=r.tenant_id and o.event_id=r.request_event where r.tenant_id=? and r.site_id=? and r.id=?
 """)
            .params(tenant, siteId, id)
            .query(Stored.class)
            .single();
    if (!job.inputHash().equals(hashSnapshot(data.snapshot)))
      throw new ResponseStatusException(CONFLICT);
    return new PickDetail(
        job,
        json.readValue(data.snapshot, Graph.class),
        List.of(json.readValue(data.sources, PickSource[].class)),
        data.result == null ? null : json.readValue(data.result, PickValidation.PickResult.class));
  }

  @PostMapping
  @ResponseStatus(ACCEPTED)
  PickJob plan(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @Valid @RequestBody PickCommand r) {
    var actor = access.require(jwt, tenant, r.siteId, true);
    if (new HashSet<>(r.movements).size() != r.movements.size())
      throw new ResponseStatusException(BAD_REQUEST);
    var receipt =
        journal.run(
            tenant,
            actor,
            key,
            "PickingRequested",
            r.reason,
            r,
            () -> request(tenant, actor, key, r));
    return get(tenant, r.siteId, receipt.id());
  }

  List<PickSource> current(UUID tenant, UUID site, List<UUID> movements) {
    var sources =
        db.sql(SOURCES + " and movement_id in (:picked) order by occurred_at,movement_id")
            .param("tenant", tenant)
            .param("site", site)
            .param("picked", movements)
            .query(PickSource.class)
            .list();
    if (sources.size() != movements.size()) throw new ResponseStatusException(CONFLICT);
    return sources;
  }

  private long amount(String value) {
    var n = new java.math.BigInteger(value);
    if (n.signum() < 1 || n.compareTo(java.math.BigInteger.valueOf(9000000000000000L)) > 0)
      throw new ResponseStatusException(UNPROCESSABLE_ENTITY);
    return n.longValueExact();
  }

  Graph graph(UUID tenant, PickCommand r, List<PickSource> sources) {
    var aisles =
        db.sql(
                "select x_mm x,z_mm z,x_mm+width_mm as \"right\",z_mm+depth_mm front from warehouse_place where tenant_id=? and site_id=? and kind='AISLE' order by code limit 513")
            .params(tenant, r.siteId)
            .query(Aisle.class)
            .list();
    var stops = new HashMap<UUID, Stop>();
    String select =
        "select id,x_mm x,z_mm z,width_mm width,depth_mm depth from warehouse_place where tenant_id=:tenant and site_id=:site";
    var depot =
        db.sql(select + " and kind='STAGING' and id=:id")
            .param("tenant", tenant)
            .param("site", r.siteId)
            .param("id", r.staging)
            .query(Stop.class)
            .optional()
            .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
    db.sql(select + " and kind='BIN' and id in (:ids)")
        .param("tenant", tenant)
        .param("site", r.siteId)
        .param("ids", sources.stream().map(PickSource::locationId).toList())
        .query(Stop.class)
        .list()
        .forEach(s -> stops.put(s.id(), s));
    return new Walkway(aisles)
        .build(
            depot,
            stops,
            sources.stream()
                .map(
                    s -> new Load(s.movementId, s.locationId, amount(s.massG), amount(s.volumeMm3)))
                .toList(),
            r.maxMassG,
            r.maxVolumeMm3);
  }

  private Journal.Change request(UUID tenant, UUID actor, UUID key, PickCommand r) {
    db.sql("select pg_advisory_xact_lock(hashtextextended(?,0))")
        .param("picking:" + tenant)
        .query((rs, i) -> true)
        .single();
    if (db.sql("select count(*) from picking_run where tenant_id=? and state='QUEUED'")
            .param(tenant)
            .query(Integer.class)
            .single()
        >= 8) throw new ResponseStatusException(TOO_MANY_REQUESTS);
    int revision =
        db.sql("select revision from warehouse_floor where tenant_id=? and site_id=? for share")
            .params(tenant, r.siteId)
            .query(Integer.class)
            .optional()
            .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
    if (revision != r.layoutRevision) throw new ResponseStatusException(CONFLICT);
    var sources = current(tenant, r.siteId, r.movements);
    var graph = graph(tenant, r, sources);
    try {
      String snapshot = json.writeValueAsString(graph);
      String digest = hashSnapshot(snapshot);
      UUID id = UUID.randomUUID();
      UUID event =
          db.sql(
                  """
 insert into domain_outbox(tenant_id,aggregate_id,aggregate_version,event_type,correlation_id,causation_id,payload)
 values(?,?,1,'PickingRequested',current_setting('atlas.correlation_id')::uuid,?,jsonb_build_object('inputHash',?::text,'snapshot',?::text)) returning event_id
 """)
              .params(tenant, id, key, digest, snapshot)
              .query(UUID.class)
              .single();
      db.sql(
              "insert into picking_run(tenant_id,id,site_id,actor,layout_revision,staging,sources,request_event,input_hash) values(?,?,?,?,?,?,?::jsonb,?,?)")
          .params(
              tenant,
              id,
              r.siteId,
              actor,
              revision,
              r.staging,
              json.writeValueAsString(sources),
              event,
              digest)
          .update();
      return new Journal.Change(id, null, Map.of("inputHash", digest, "tasks", sources.size()));
    } catch (JsonProcessingException ex) {
      throw new IllegalStateException(ex);
    }
  }
}
