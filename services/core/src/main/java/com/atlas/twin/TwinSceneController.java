package com.atlas.twin;

import static org.springframework.http.HttpStatus.*;

import com.atlas.audit.Journal;
import com.atlas.identity.Access;
import com.atlas.simulation.SimulationInputs;
import com.atlas.twin.TwinLayoutValidator.*;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.annotation.PreDestroy;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.*;
import org.slf4j.MDC;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

/**
 * Unified Atlas Digital Twin Engine API (INT-01..INT-08, PROD-03..04, EDT-05..06, SEC3D-01..02).
 * Serves authorized site listings, unified TwinSnapshotV2 projections, authenticated SSE streams,
 * versioned Scene Studio layouts with separation-of-duties approval, and asset registry validation.
 */
@RestController
@RequestMapping("/api/v1/twin")
class TwinSceneController {
  private static final String DEFAULT_MANIFEST = "atlas-3d-v2";
  private final JdbcClient db;
  private final Access access;
  private final Journal journal;
  private final SimulationInputs simulationInputs;
  private final ObjectMapper json;
  private final Semaphore streamSlots = new Semaphore(64);
  private final ExecutorService streamPool = Executors.newVirtualThreadPerTaskExecutor();

  TwinSceneController(JdbcClient db, Access access, Journal journal, ObjectMapper json, SimulationInputs simulationInputs) {
    this.simulationInputs = simulationInputs;
    this.db = db;
    this.access = access;
    this.journal = journal;
    this.json = json;
  }

  @PreDestroy
  void shutdown() {
    streamPool.shutdownNow();
  }

  record TwinSiteView(
      UUID id,
      String code,
      String name,
      String kind,
      double latitude,
      double longitude,
      String zone,
      boolean active,
      String publishedLayoutVersion,
      long publishedRevision) {}

  record TwinEntityV2(
      String id,
      TwinDomainRef domainRef,
      String assetRef,
      String assetVersion,
      String parentId,
      String classification,
      TwinPoseV2 pose,
      List<Double> bboxM,
      String state,
      String provenance,
      long entityRevision,
      TwinMotionSpan motion,
      Map<String, Object> metadata) {}

  record TwinSnapshotV2(
      int schemaVersion,
      String sceneId,
      UUID tenantId,
      UUID siteId,
      String sceneType,
      String context,
      long sceneRevision,
      String layoutVersion,
      String cursor,
      long logicalTimeMs,
      UUID runId,
      String coordinateFrameId,
      String assetManifestVersion,
      String freshness,
      TwinBoundsDef boundsM,
      List<TwinEntityV2> entities) {}

  record TwinEventV2(
      int schemaVersion,
      String eventId,
      String eventType,
      UUID tenantId,
      UUID siteId,
      String aggregateId,
      String context,
      long sequence,
      String cursor,
      long logicalTimeMs,
      String layoutVersion,
      String assetManifestVersion,
      String correlationId,
      String cause) {}

  record TwinLayoutSummary(
      UUID id,
      UUID siteId,
      String sceneType,
      String name,
      String layoutVersion,
      long revision,
      String state,
      String coordinateFrameId,
      String assetManifestVersion,
      String checksum,
      int entityCount,
      boolean valid,
      UUID createdBy,
      UUID approvedBy,
      Instant updatedAt,
      Instant publishedAt) {}

  record TwinLayoutDetail(
      UUID id,
      UUID siteId,
      String sceneType,
      String name,
      String layoutVersion,
      long revision,
      String state,
      String coordinateFrameId,
      String assetManifestVersion,
      TwinBoundsDef boundsM,
      List<TwinEntityDef> entities,
      List<TwinZoneDef> zones,
      TwinNavGraph navGraph,
      TwinValidationReport validationReport,
      String checksum,
      UUID parentLayoutId,
      UUID createdBy,
      UUID updatedBy,
      UUID approvedBy,
      UUID publishedBy,
      String reason,
      Instant createdAt,
      Instant updatedAt,
      Instant approvedAt,
      Instant publishedAt) {}

  record TwinLayoutCreateCommand(
      UUID siteId,
      @NotBlank @Pattern(regexp = "WORLD|FACTORY|WAREHOUSE|CARGO|PORT|RAIL|DATACENTER|CUSTOM")
          String sceneType,
      @NotBlank @Size(max = 120) String name,
      @NotBlank @Size(max = 64) String layoutVersion,
      @NotNull TwinBoundsDef boundsM,
      List<TwinEntityDef> entities,
      List<TwinZoneDef> zones,
      TwinNavGraph navGraph,
      UUID parentLayoutId,
      @NotBlank @Size(max = 200) String reason) {}

  record TwinLayoutUpdateCommand(
      @Min(1) long expectedRevision,
      @NotBlank @Size(max = 120) String name,
      @NotNull TwinBoundsDef boundsM,
      List<TwinEntityDef> entities,
      List<TwinZoneDef> zones,
      TwinNavGraph navGraph,
      @NotBlank @Size(max = 200) String reason) {}

  record TwinLayoutActionCommand(@Min(1) long expectedRevision, @NotBlank @Size(max = 200) String reason) {}

  record TwinLayoutExport(
      int schemaVersion,
      String exportedAt,
      String layoutVersion,
      long revision,
      String sceneType,
      String coordinateFrameId,
      String assetManifestVersion,
      String checksum,
      TwinBoundsDef boundsM,
      List<TwinEntityDef> entities,
      List<TwinZoneDef> zones,
      TwinNavGraph navGraph,
      List<String> assetDependencies) {}

  record TwinScenarioFromLayoutResponse(UUID layoutId, UUID scenarioId, String layoutChecksum) {}

  record TwinAssetEntry(
      UUID id,
      String assetRef,
      String version,
      String familyGroup,
      String displayName,
      String license,
      String checksum,
      String format,
      int sizeBytes,
      int triangleCount,
      List<Double> bboxM,
      List<Map<String, Object>> sockets,
      Map<String, Object> colliderProxy,
      Map<String, Object> metadata,
      Instant createdAt) {}

  record TwinAssetValidateCommand(
      @NotBlank @Size(max = 120) String filename,
      @NotBlank @Pattern(regexp = "GLB|JSON") String format,
      @NotBlank String base64Payload,
      @Min(1) @Max(250000) int triangleCount) {}

  record TwinAssetRegisterCommand(
      @NotBlank @Pattern(regexp = "^[a-z0-9][a-z0-9._-]{1,63}$") String assetRef,
      @NotBlank @Pattern(regexp = "^[0-9]+\\.[0-9]+\\.[0-9]+$") String version,
      @NotBlank
          @Pattern(regexp = "INDUSTRIAL|WAREHOUSE|ROAD|PORT|RAIL|DATACENTER|ENVIRONMENT|CUSTOM")
          String familyGroup,
      @NotBlank @Size(max = 120) String displayName,
      @NotBlank @Size(max = 80) String license,
      @NotBlank @Size(max = 120) String filename,
      @NotBlank @Pattern(regexp = "GLB|JSON") String format,
      @NotBlank String base64Payload,
      @Min(1) @Max(250000) int triangleCount,
      @NotEmpty @Size(min = 3, max = 3) List<Double> bboxM,
      List<Map<String, Object>> sockets,
      Map<String, Object> colliderProxy,
      Map<String, Object> metadata,
      @NotBlank @Size(max = 200) String reason) {}

  private Access.Membership authorizeRead(Jwt jwt, UUID tenant) {
    Access.Membership member = access.context(jwt, tenant);
    if ("CUSTOMER".equals(member.role()) || "DRIVER".equals(member.role())) {
      throw new ResponseStatusException(FORBIDDEN);
    }
    return member;
  }

  private Access.Membership authorizeEdit(Jwt jwt, UUID tenant) {
    Access.Membership member = authorizeRead(jwt, tenant);
    if (!Set.of("ADMIN", "PLANNER", "SUPERVISOR", "WAREHOUSE", "PORT_OPERATOR")
        .contains(member.role())) {
      throw new ResponseStatusException(FORBIDDEN);
    }
    return member;
  }

  private Access.Membership authorizeApprove(Jwt jwt, UUID tenant) {
    Access.Membership member = authorizeRead(jwt, tenant);
    if (!Set.of("ADMIN", "PLANNER").contains(member.role())) {
      throw new ResponseStatusException(FORBIDDEN);
    }
    return member;
  }

  private void requireSiteGrant(UUID tenant, UUID siteId, UUID actor) {
    boolean exists =
        db.sql(
                """
                select exists(
                  select 1 from site s
                  join site_grant g on g.tenant_id=s.tenant_id and g.site_id=s.id and g.subject=?
                  where s.tenant_id=? and s.id=?
                )
                """)
            .params(actor, tenant, siteId)
            .query(Boolean.class)
            .single();
    if (!exists) throw new ResponseStatusException(NOT_FOUND);
  }

  @GetMapping("/sites")
  List<TwinSiteView> listSites(
      @AuthenticationPrincipal Jwt jwt, @RequestHeader("X-Tenant-ID") UUID tenant) {
    authorizeRead(jwt, tenant);
    UUID actor = UUID.fromString(jwt.getSubject());
    return db.sql(
            """
            select s.id, s.code, s.name, s.kind,
                   st_y(s.coordinates) as latitude,
                   st_x(s.coordinates) as longitude,
                   s.zone, s.active,
                   l.layout_version as published_layout_version,
                   coalesce(l.revision, 0) as published_revision
            from site s
            join site_grant g on g.tenant_id=s.tenant_id and g.site_id=s.id and g.subject=?
            left join lateral (
              select layout_version, revision
              from twin_scene_layout
              where tenant_id=s.tenant_id and site_id=s.id and state='PUBLISHED'
              order by published_at desc limit 1
            ) l on true
            where s.tenant_id=?
            order by s.code
            """)
        .params(actor, tenant)
        .query(TwinSiteView.class)
        .list();
  }

  private record PublishedLayoutRow(
      String layoutVersion,
      long revision,
      String frameId,
      String manifest,
      String bounds,
      String entities,
      Instant updatedAt) {}

  private record FactoryFrameRow(long revision, Instant occurredAt, String machines) {}

  private record ProjectionClock(long sequence, Instant changed) {}

  private ProjectionClock clock(UUID tenant, UUID siteId) {
    return db.sql(
            "select cursor_value,changed_at from twin_site_clock where tenant_id=? and site_id=?")
        .params(tenant, siteId)
        .query((rs, n) -> new ProjectionClock(rs.getLong(1), rs.getTimestamp(2).toInstant()))
        .optional()
        .orElse(new ProjectionClock(0, Instant.EPOCH));
  }

  @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
  @GetMapping("/scenes/{siteId}/snapshot")
  TwinSnapshotV2 snapshot(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @PathVariable UUID siteId,
      @RequestParam(required = false) String sceneType) {
    authorizeRead(jwt, tenant);
    UUID actor = UUID.fromString(jwt.getSubject());
    requireSiteGrant(tenant, siteId, actor);

    var siteRow =
        db.sql("select code, name, kind from site where tenant_id=? and id=?")
            .params(tenant, siteId)
            .query(
                (rs, n) ->
                    Map.of(
                        "code", rs.getString("code"),
                        "name", rs.getString("name"),
                        "kind", rs.getString("kind")))
            .single();

    String resolvedType =
        sceneType != null && !sceneType.isBlank()
            ? sceneType.toUpperCase(Locale.ROOT)
            : switch (siteRow.get("kind")) {
              case "FACTORY" -> "FACTORY";
              case "DC" -> "WAREHOUSE";
              case "TERMINAL" -> "PORT";
              default -> "CUSTOM";
            };

    if (!Set.of("FACTORY", "WAREHOUSE", "PORT", "WORLD", "CARGO", "RAIL", "DATACENTER", "CUSTOM")
        .contains(resolvedType)) throw new ResponseStatusException(BAD_REQUEST);
    String cursor = Long.toString(clock(tenant, siteId).sequence());

    // Check if there is an explicitly published Scene Studio layout for this site & sceneType
    var publishedLayout =
        db.sql(
                """
                select layout_version, revision, coordinate_frame_id, asset_manifest_version,
                       bounds_m::text, entities::text, updated_at
                from twin_scene_layout
                where tenant_id=? and site_id=? and scene_type=? and state='PUBLISHED'
                order by published_at desc limit 1
                """)
            .params(tenant, siteId, resolvedType)
            .query(
                (rs, n) ->
                    new PublishedLayoutRow(
                        rs.getString("layout_version"),
                        rs.getLong("revision"),
                        rs.getString("coordinate_frame_id"),
                        rs.getString("asset_manifest_version"),
                        rs.getString("bounds_m"),
                        rs.getString("entities"),
                        rs.getTimestamp("updated_at").toInstant()))
            .optional();

    if ("FACTORY".equals(resolvedType)) {
      return projectFactorySnapshot(tenant, siteId, publishedLayout.orElse(null), cursor);
    }
    if ("WAREHOUSE".equals(resolvedType)) {
      return projectWarehouseSnapshot(tenant, siteId, publishedLayout.orElse(null), cursor);
    }
    if ("PORT".equals(resolvedType)) {
      return projectPortSnapshot(tenant, siteId, publishedLayout.orElse(null), cursor);
    }

    if (publishedLayout.isPresent()) {
      PublishedLayoutRow row = publishedLayout.get();
      long rev = row.revision();
      Instant ts = row.updatedAt();
      TwinBoundsDef bounds = decode(row.bounds(), TwinBoundsDef.class);
      List<TwinEntityDef> defs =
          decode(row.entities(), new TypeReference<List<TwinEntityDef>>() {});
      List<TwinEntityV2> entities =
          defs.stream()
              .map(
                  d ->
                      new TwinEntityV2(
                          d.id(),
                          d.domainRef(),
                          d.assetRef(),
                          d.assetVersion() == null ? "2.0.0" : d.assetVersion(),
                          d.parentId(),
                          d.classification(),
                          d.pose(),
                          d.bboxM(),
                          d.state() == null ? "ACTIVE" : d.state(),
                          d.provenance() == null ? "STATIC" : d.provenance(),
                          rev,
                          null,
                          d.properties() == null ? Map.of() : d.properties()))
              .toList();
      return new TwinSnapshotV2(
          2,
          resolvedType.toLowerCase(Locale.ROOT) + "/" + siteId,
          tenant,
          siteId,
          resolvedType,
          "OPERATIONAL",
          rev,
          row.layoutVersion(),
          cursor,
          ts.toEpochMilli(),
          null,
          row.frameId(),
          row.manifest(),
          "LIVE",
          bounds,
          entities);
    }

    return new TwinSnapshotV2(
        2,
        resolvedType.toLowerCase(Locale.ROOT) + "/" + siteId,
        tenant,
        siteId,
        resolvedType,
        "OPERATIONAL",
        1L,
        resolvedType.toLowerCase(Locale.ROOT) + "-default-v1",
        cursor,
        Instant.now().toEpochMilli(),
        null,
        "site/" + siteId,
        DEFAULT_MANIFEST,
        "LIVE",
        new TwinBoundsDef(40.0, 30.0, 12.0),
        List.of());
  }

  private TwinSnapshotV2 projectFactorySnapshot(
      UUID tenant, UUID siteId, PublishedLayoutRow publishedLayout, String cursor) {
    var frameOpt =
        db.sql(
                "select revision, occurred_at, machines::text from factory_frame where tenant_id=? and site_id=? order by revision desc limit 1")
            .params(tenant, siteId)
            .query(
                (rs, n) ->
                    new FactoryFrameRow(
                        rs.getLong("revision"),
                        rs.getTimestamp("occurred_at").toInstant(),
                        rs.getString("machines")))
            .optional();

    long rev = frameOpt.map(FactoryFrameRow::revision).orElse(0L);
    Instant ts = frameOpt.map(FactoryFrameRow::occurredAt).orElse(Instant.now());
    List<TwinEntityV2> entities = new ArrayList<>();
    if (frameOpt.isPresent()) {
      List<Map<String, Object>> raw =
          decode(frameOpt.get().machines(), new TypeReference<List<Map<String, Object>>>() {});
      for (Map<String, Object> m : raw) {
        String id = String.valueOf(m.get("entityId"));
        String geom = String.valueOf(m.getOrDefault("geometryRef", "cnc-mill"));
        String assetRef = "press".equalsIgnoreCase(geom) ? "hydraulic-press" : "robot-6axis";
        List<Double> pose = toDoubles(m.get("pose"), List.of(0d, 0d, 0d));
        List<Double> dims = toDoubles(m.get("dimensions"), List.of(3d, 2.5d, 2.4d));
        Map<String, Object> meta = new LinkedHashMap<>();
        meta.put("code", m.getOrDefault("metadataRef", id));
        meta.put("center", m.getOrDefault("center", ""));
        meta.put("capacity", m.getOrDefault("capacity", 0));
        meta.put("onShift", m.getOrDefault("onShift", false));
        meta.put("pending", m.getOrDefault("pending", 0));
        meta.put("queuedUnits", m.getOrDefault("queuedUnits", 0));
        if (m.get("stopReason") != null) meta.put("stopReason", m.get("stopReason"));
        entities.add(
            new TwinEntityV2(
                id,
                new TwinDomainRef("MACHINE", UUID.fromString(id)),
                assetRef,
                "2.0.0",
                null,
                "OPERATIONAL",
                new TwinPoseV2(pose, List.of(0d, 0d, 0d, 1d)),
                dims,
                String.valueOf(m.getOrDefault("state", "IDLE")),
                "OBSERVED",
                rev,
                null,
                meta));
      }
    }
    String layoutVer =
        publishedLayout != null ? publishedLayout.layoutVersion() : "factory-grid-v1";
    return new TwinSnapshotV2(
        2,
        "factory/" + siteId,
        tenant,
        siteId,
        "FACTORY",
        "OPERATIONAL",
        rev,
        layoutVer,
        cursor,
        ts.toEpochMilli(),
        null,
        "site/" + siteId,
        DEFAULT_MANIFEST,
        "LIVE",
        new TwinBoundsDef(36.0, 24.0, 10.0),
        entities);
  }

  private TwinSnapshotV2 projectWarehouseSnapshot(
      UUID tenant, UUID siteId, PublishedLayoutRow publishedLayout, String cursor) {
    var floor =
        db.sql(
                "select width_mm, depth_mm, height_mm from warehouse_floor where tenant_id=? and site_id=?")
            .params(tenant, siteId)
            .query(
                (rs, n) ->
                    new TwinBoundsDef(
                        rs.getInt("width_mm") / 1000.0,
                        rs.getInt("depth_mm") / 1000.0,
                        rs.getInt("height_mm") / 1000.0))
            .optional()
            .orElse(new TwinBoundsDef(40.0, 28.0, 10.0));

    long rev =
        db.sql(
                "select coalesce(max(revision), 1) from inventory_cursor where tenant_id=? and site_id=?")
            .params(tenant, siteId)
            .query(Long.class)
            .single();

    List<TwinEntityV2> entities =
        db.sql(
                """
                select p.id, p.code, p.kind, p.x_mm, p.y_mm, p.z_mm,
                       p.width_mm, p.height_mm, p.depth_mm, p.max_mass_g,
                       coalesce(sum(s.physical), 0) as qty
                from warehouse_place p
                left join location l on l.tenant_id=p.tenant_id and l.site_id=p.site_id and l.id=p.location_id
                left join stock s on s.tenant_id=l.tenant_id and s.location_id=l.id
                where p.tenant_id=? and p.site_id=?
                group by p.id, p.code, p.kind, p.x_mm, p.y_mm, p.z_mm,
                         p.width_mm, p.height_mm, p.depth_mm, p.max_mass_g
                order by p.code
                limit 2000
                """)
            .params(tenant, siteId)
            .query(
                (rs, n) -> {
                  UUID id = rs.getObject("id", UUID.class);
                  String kind = rs.getString("kind");
                  long qty = rs.getLong("qty");
                  String assetRef =
                      switch (kind) {
                        case "DOCK" -> "loading-dock";
                        case "BIN" -> "pallet-rack";
                        default -> "euro-pallet";
                      };
                  double w = rs.getInt("width_mm") / 1000.0;
                  double h = rs.getInt("height_mm") / 1000.0;
                  double d = rs.getInt("depth_mm") / 1000.0;
                  double x = rs.getInt("x_mm") / 1000.0 + w / 2.0;
                  double y = rs.getInt("y_mm") / 1000.0;
                  double z = rs.getInt("z_mm") / 1000.0 + d / 2.0;
                  return new TwinEntityV2(
                      id.toString(),
                      new TwinDomainRef("WAREHOUSE_" + kind, id),
                      assetRef,
                      "2.0.0",
                      null,
                      "OPERATIONAL",
                      new TwinPoseV2(List.of(x, y, z), List.of(0d, 0d, 0d, 1d)),
                      List.of(Math.max(0.2, w), Math.max(0.2, h), Math.max(0.2, d)),
                      qty > 0 ? "OCCUPIED" : "VACANT",
                      "OBSERVED",
                      rev,
                      null,
                      Map.of(
                          "code",
                          rs.getString("code"),
                          "kind",
                          kind,
                          "physicalUnits",
                          qty,
                          "capacityG",
                          Optional.ofNullable(rs.getObject("max_mass_g")).orElse("N/A")));
                })
            .list();

    String layoutVer =
        publishedLayout != null ? publishedLayout.layoutVersion() : "warehouse-wms-v1";
    return new TwinSnapshotV2(
        2,
        "warehouse/" + siteId,
        tenant,
        siteId,
        "WAREHOUSE",
        "OPERATIONAL",
        rev,
        layoutVer,
        cursor,
        Instant.now().toEpochMilli(),
        null,
        "site/" + siteId,
        DEFAULT_MANIFEST,
        "LIVE",
        floor,
        entities);
  }

  private TwinSnapshotV2 projectPortSnapshot(
      UUID tenant, UUID siteId, PublishedLayoutRow publishedLayout, String cursor) {
    List<TwinEntityV2> entities = new ArrayList<>();
    long rev =
        db.sql("select coalesce(count(*), 0) from port_container where tenant_id=? and site_id=?")
            .params(tenant, siteId)
            .query(Long.class)
            .single();

    db.sql(
            "select id, code, kind from port_asset where tenant_id=? and site_id=? order by code,kind,id")
        .params(tenant, siteId)
        .query(
            (rs, idx) -> {
              UUID id = rs.getObject("id", UUID.class);
              String kind = rs.getString("kind");
              String assetRef =
                  switch (kind) {
                    case "CRANE" -> "sts-quay-crane";
                    case "VESSEL" -> "container-vessel";
                    default -> "loading-dock";
                  };
              entities.add(
                  new TwinEntityV2(
                      id.toString(),
                      new TwinDomainRef("PORT_" + kind, id),
                      assetRef,
                      "2.0.0",
                      null,
                      "OPERATIONAL",
                      new TwinPoseV2(List.of((idx - 2) * 14.0, 0.0, 2.0), List.of(0d, 0d, 0d, 1d)),
                      List.of(12.0, 14.0, 8.0),
                      "REGISTERED",
                      "OBSERVED",
                      Math.max(1L, rev),
                      null,
                      Map.of("code", rs.getString("code"), "kind", kind)));
              return true;
            })
        .list();

    db.sql(
            """
            select c.id,c.code,cc.stage,cc.bay,cc.row_no,cc.tier,c.gross_g,
              c.length_mm,c.height_mm,c.width_mm,
              exists(select from yard_slot u where u.tenant_id=c.tenant_id and u.site_id=c.site_id
                and u.block_id=cc.block_id and u.bay=cc.bay and u.row_no=cc.row_no
                and u.tier=cc.tier+1) blocked
            from port_container c join container_custody cc
              on cc.tenant_id=c.tenant_id and cc.container_id=c.id
            where c.tenant_id=? and c.site_id=?
            order by c.code limit 2000
            """)
        .params(tenant, siteId)
        .query(
            (rs, idx) -> {
              UUID id = rs.getObject("id", UUID.class);
              int bay = rs.getObject("bay") == null ? (idx % 6) + 1 : rs.getInt("bay");
              int rowNo = rs.getObject("row_no") == null ? (idx / 6) + 1 : rs.getInt("row_no");
              int tier = rs.getObject("tier") == null ? 1 : rs.getInt("tier");
              entities.add(
                  new TwinEntityV2(
                      id.toString(),
                      new TwinDomainRef("CONTAINER", id),
                      "iso-container",
                      "2.0.0",
                      null,
                      "OPERATIONAL",
                      new TwinPoseV2(
                          List.of(bay * 6.5, (tier - 1) * 2.6, 16.0 + rowNo * 2.9),
                          List.of(0d, 0d, 0d, 1d)),
                      List.of(
                          rs.getInt("length_mm") / 1000d,
                          rs.getInt("height_mm") / 1000d,
                          rs.getInt("width_mm") / 1000d),
                      rs.getString("stage"),
                      "OBSERVED",
                      Math.max(1L, rev),
                      null,
                      Map.of(
                          "code",
                          rs.getString("code"),
                          "bay",
                          bay,
                          "row",
                          rowNo,
                          "tier",
                          tier,
                          "grossG",
                          rs.getLong("gross_g"),
                          "blocked",
                          rs.getBoolean("blocked"))));
              return true;
            })
        .list();

    String layoutVer = publishedLayout != null ? publishedLayout.layoutVersion() : "port-yard-v1";
    return new TwinSnapshotV2(
        2,
        "port/" + siteId,
        tenant,
        siteId,
        "PORT",
        "OPERATIONAL",
        Math.max(1L, rev),
        layoutVer,
        cursor,
        Instant.now().toEpochMilli(),
        null,
        "site/" + siteId,
        DEFAULT_MANIFEST,
        "LIVE",
        new TwinBoundsDef(90.0, 60.0, 28.0),
        entities);
  }

  @GetMapping(value = "/scenes/{siteId}/stream", produces = "text/event-stream")
  SseEmitter streamScene(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @PathVariable UUID siteId,
      @RequestHeader(value = "Last-Event-ID", required = false) Long cursor) {
    Access.Membership member = authorizeRead(jwt, tenant);
    UUID actor = UUID.fromString(jwt.getSubject());
    requireSiteGrant(tenant, siteId, actor);
    if (cursor != null && cursor < 0) throw new ResponseStatusException(BAD_REQUEST);
    if (!streamSlots.tryAcquire()) throw new ResponseStatusException(TOO_MANY_REQUESTS);

    String correlation =
        Optional.ofNullable(MDC.get("correlationId")).orElseGet(() -> UUID.randomUUID().toString());
    SseEmitter emitter = new SseEmitter(60_000L);
    java.util.concurrent.Future<?> task =
        streamPool.submit(
            () -> {
              try {
                long last = cursor == null ? -1L : cursor;
                long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(50);
                int tick = 0;
                while (System.nanoTime() < deadline
                    && jwt.getExpiresAt() != null
                    && jwt.getExpiresAt().isAfter(Instant.now())) {
                  if (!member.equals(authorizeRead(jwt, tenant)))
                    throw new ResponseStatusException(FORBIDDEN);
                  requireSiteGrant(tenant, siteId, actor);
                  ProjectionClock projection = clock(tenant, siteId);
                  long head = projection.sequence();
                  if (last != head) {
                    String eventName = (last >= 0 && last + 1 == head) ? "change" : "snapshot";
                    TwinEventV2 ev =
                        new TwinEventV2(
                            2,
                            tenant + "/site/" + siteId + "/" + head,
                            "ResourceStateChanged",
                            tenant,
                            siteId,
                            "site/" + siteId,
                            "OPERATIONAL",
                            head,
                            Long.toString(head),
                            projection.changed().toEpochMilli(),
                            "active",
                            DEFAULT_MANIFEST,
                            correlation,
                            "SceneStateUpdated");
                    emitter.send(
                        SseEmitter.event().name(eventName).id(Long.toString(head)).data(ev));
                    last = head;
                  }
                  if (tick++ % 10 == 0) {
                    emitter.send(SseEmitter.event().comment("keep-alive"));
                  }
                  Thread.sleep(900);
                }
                emitter.complete();
              } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
              } catch (ResponseStatusException e) {
                try {
                  emitter.send(SseEmitter.event().name("revoked").data("access"));
                } catch (IOException | IllegalStateException ignored) {
                }
                emitter.complete();
              } catch (IOException | IllegalStateException e) {
                emitter.complete();
              } finally {
                streamSlots.release();
              }
            });
    emitter.onCompletion(() -> task.cancel(true));
    return emitter;
  }

  @GetMapping("/layouts")
  List<TwinLayoutSummary> listLayouts(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam(required = false) UUID siteId,
      @RequestParam(required = false) String sceneType,
      @RequestParam(required = false) String state) {
    authorizeRead(jwt, tenant);
    return db.sql(
            """
            select id, site_id, scene_type, name, layout_version, revision, state,
                   coordinate_frame_id, asset_manifest_version, checksum,
                   jsonb_array_length(entities) as entity_count,
                   coalesce((validation_report->>'valid')::boolean, false) as valid,
                   created_by, approved_by, updated_at, published_at
            from twin_scene_layout
            where tenant_id=?
              and ((site_id is null and created_by=?) or exists(
              select from site_grant g where g.tenant_id=twin_scene_layout.tenant_id
              and g.site_id=twin_scene_layout.site_id and g.subject=?))
              and (?::uuid is null or site_id=?)
              and (?::text is null or scene_type=?)
              and (?::text is null or state=?)
            order by updated_at desc, id
            limit 200
            """)
        .params(
            tenant,
            UUID.fromString(jwt.getSubject()),
            UUID.fromString(jwt.getSubject()),
            siteId,
            siteId,
            sceneType,
            sceneType,
            state,
            state)
        .query(TwinLayoutSummary.class)
        .list();
  }

  @Transactional(timeout = 10)
  @PostMapping("/layouts")
  @ResponseStatus(CREATED)
  TwinLayoutDetail createLayout(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID idempotencyKey,
      @Valid @RequestBody TwinLayoutCreateCommand cmd) {
    authorizeEdit(jwt, tenant);
    UUID actor = UUID.fromString(jwt.getSubject());
    if (cmd.siteId() != null) {
      requireSiteGrant(tenant, cmd.siteId(), actor);
    }
    if (cmd.parentLayoutId() != null
        && !Objects.equals(loadLayout(jwt, tenant, cmd.parentLayoutId()).siteId(), cmd.siteId()))
      throw new ResponseStatusException(CONFLICT);
    List<TwinEntityDef> entities = cmd.entities() == null ? List.of() : cmd.entities();
    List<TwinZoneDef> zones = cmd.zones() == null ? List.of() : cmd.zones();
    TwinNavGraph nav =
        cmd.navGraph() == null ? new TwinNavGraph(List.of(), List.of()) : cmd.navGraph();

    TwinValidationReport report =
        TwinLayoutValidator.validateLayout(cmd.boundsM(), entities, zones, nav);
    String frameId = cmd.siteId() != null ? "site/" + cmd.siteId() : "lab/" + cmd.sceneType();
    String canonical =
        encode(Map.of("bounds", cmd.boundsM(), "entities", entities, "zones", zones, "nav", nav));
    String checksum = TwinLayoutValidator.sha256(canonical);

    var receipt =
        journal.run(
            tenant,
            actor,
            idempotencyKey,
            "TwinLayoutCreated",
            cmd.reason(),
            cmd,
            () -> {
              UUID id =
                  db.sql(
                          """
                          insert into twin_scene_layout(
                            tenant_id, site_id, scene_type, name, layout_version, revision, state,
                            coordinate_frame_id, asset_manifest_version, bounds_m, entities, zones,
                            nav_graph, validation_report, checksum, parent_layout_id,
                            created_by, updated_by, reason
                          ) values (
                            ?, ?, ?, ?, ?, 1, 'DRAFT',
                            ?, ?, ?::jsonb, ?::jsonb, ?::jsonb,
                            ?::jsonb, ?::jsonb, ?, ?,
                            ?, ?, ?
                          ) returning id
                          """)
                      .params(
                          tenant,
                          cmd.siteId(),
                          cmd.sceneType(),
                          cmd.name().trim(),
                          cmd.layoutVersion().trim(),
                          frameId,
                          DEFAULT_MANIFEST,
                          encode(cmd.boundsM()),
                          encode(entities),
                          encode(zones),
                          encode(nav),
                          encode(report),
                          checksum,
                          cmd.parentLayoutId(),
                          actor,
                          actor,
                          cmd.reason().trim())
                      .query(UUID.class)
                      .single();
              syncBindings(tenant, id, entities);
              appendSceneEvent(
                  tenant,
                  cmd.siteId(),
                  "layout/" + id,
                  "LayoutDraftCreated",
                  "EDITOR_DRAFT",
                  cmd.layoutVersion(),DEFAULT_MANIFEST,
                  Map.of("layoutId", id, "revision", 1, "checksum", checksum));
              return new Journal.Change(
                  id, Map.of(), Map.of("layoutId", id, "revision", 1, "valid", report.valid()));
            });
    return loadLayout(jwt, tenant, receipt.id());
  }

  @GetMapping("/layouts/{layoutId}")
  TwinLayoutDetail getLayout(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @PathVariable UUID layoutId) {
    authorizeRead(jwt, tenant);
    return loadLayout(jwt, tenant, layoutId);
  }

  @Transactional(timeout = 10)
  @PutMapping("/layouts/{layoutId}")
  TwinLayoutDetail updateLayout(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @PathVariable UUID layoutId,
      @RequestHeader("Idempotency-Key") UUID idempotencyKey,
      @Valid @RequestBody TwinLayoutUpdateCommand cmd) {
    authorizeEdit(jwt, tenant);
    UUID actor = UUID.fromString(jwt.getSubject());
    TwinLayoutDetail current = lockLayout(jwt, tenant, layoutId);
    journal.run(
        tenant,
        actor,
        idempotencyKey,
        "TwinLayoutUpdated",
        cmd.reason(),
        Map.of("layoutId", layoutId, "command", cmd),
        () -> applyDraftUpdate(tenant, actor, current, cmd));
    TwinLayoutDetail result = loadLayout(jwt, tenant, layoutId);
    // Do not acknowledge someone else's newer edits as the client's saved draft.
    if (result.revision() != cmd.expectedRevision() + 1 || !"DRAFT".equals(result.state()))
      throw new ResponseStatusException(CONFLICT, "Recarregue a versão atual do layout.");
    return result;
  }

  private Journal.Change applyDraftUpdate(
      UUID tenant, UUID actor, TwinLayoutDetail current, TwinLayoutUpdateCommand cmd) {
    UUID layoutId = current.id();
    if (!Set.of("DRAFT", "VALIDATED").contains(current.state())) {
      throw new ResponseStatusException(
          CONFLICT, "Somente layouts DRAFT ou VALIDATED podem ser editados.");
    }
    if (current.revision() != cmd.expectedRevision()) {
      throw new ResponseStatusException(
          CONFLICT,
          "Conflito de revisão otimista: esperado "
              + cmd.expectedRevision()
              + ", atual "
              + current.revision());
    }

    List<TwinEntityDef> entities = cmd.entities() == null ? List.of() : cmd.entities();
    Set<String> nextIds = new HashSet<>();
    for (TwinEntityDef e : entities) {
      if (e != null && e.id() != null) nextIds.add(e.id());
    }
    // INT-03: Block removing entities that carry active operational bindings on published/linked
    // layouts
    List<String> boundActive =
        db.sql(
                "select entity_id from twin_scene_binding where tenant_id=? and layout_id=? and active")
            .params(tenant, layoutId)
            .query(String.class)
            .list();
    for (String boundId : boundActive) {
      if (!nextIds.contains(boundId) && current.parentLayoutId() != null) {
        throw new ResponseStatusException(
            CONFLICT, "Entidade com vínculo operacional ativo não pode ser removida: " + boundId);
      }
    }

    List<TwinZoneDef> zones = cmd.zones() == null ? List.of() : cmd.zones();
    TwinNavGraph nav =
        cmd.navGraph() == null ? new TwinNavGraph(List.of(), List.of()) : cmd.navGraph();
    TwinValidationReport report =
        TwinLayoutValidator.validateLayout(cmd.boundsM(), entities, zones, nav);
    String checksum =
        TwinLayoutValidator.sha256(
            encode(
                Map.of("bounds", cmd.boundsM(), "entities", entities, "zones", zones, "nav", nav)));
    long nextRev = current.revision() + 1;

    int updated =
        db.sql(
                """
                update twin_scene_layout
                set name=?, revision=?, state='DRAFT', bounds_m=?::jsonb, entities=?::jsonb,
                    zones=?::jsonb, nav_graph=?::jsonb, validation_report=?::jsonb,
                    checksum=?, updated_by=?, approved_by=null, approved_at=null, reason=?, updated_at=clock_timestamp()
                where tenant_id=? and id=? and revision=?
                """)
            .params(
                cmd.name().trim(),
                nextRev,
                encode(cmd.boundsM()),
                encode(entities),
                encode(zones),
                encode(nav),
                encode(report),
                checksum,
                actor,
                cmd.reason().trim(),
                tenant,
                layoutId,
                cmd.expectedRevision())
            .update();
    if (updated == 0) {
      throw new ResponseStatusException(CONFLICT, "Revisão alterada concorrentemente.");
    }
    syncBindings(tenant, layoutId, entities);
    appendSceneEvent(
        tenant,
        current.siteId(),
        "layout/" + layoutId,
        "LayoutDraftUpdated",
        "EDITOR_DRAFT",
        current.layoutVersion(),current.assetManifestVersion(),
        Map.of("layoutId", layoutId, "revision", nextRev, "checksum", checksum));
    return new Journal.Change(
        layoutId,
        Map.of("revision", current.revision(), "checksum", current.checksum()),
        Map.of("revision", nextRev, "checksum", checksum));
  }

  @Transactional(timeout = 10)
  @PostMapping("/layouts/{layoutId}/validate")
  TwinLayoutDetail validateLayout(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @PathVariable UUID layoutId,
      @Valid @RequestBody TwinLayoutActionCommand cmd) {
    authorizeEdit(jwt,tenant);
    return transition(jwt,tenant,key,layoutId,cmd,Transition.VALIDATE);
  }

  @Transactional(timeout = 10)
  @PostMapping("/layouts/{layoutId}/submit")
  TwinLayoutDetail submitLayout(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @PathVariable UUID layoutId,
      @Valid @RequestBody TwinLayoutActionCommand cmd) {
    authorizeEdit(jwt,tenant);
    return transition(jwt,tenant,key,layoutId,cmd,Transition.SUBMIT);
  }

  @Transactional(timeout = 10)
  @PostMapping("/layouts/{layoutId}/approve")
  TwinLayoutDetail approveLayout(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @PathVariable UUID layoutId,
      @Valid @RequestBody TwinLayoutActionCommand cmd) {
    authorizeApprove(jwt,tenant);
    return transition(jwt,tenant,key,layoutId,cmd,Transition.APPROVE);
  }

  @Transactional(timeout = 10)
  @PostMapping("/layouts/{layoutId}/publish")
  TwinLayoutDetail publishLayout(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @PathVariable UUID layoutId,
      @Valid @RequestBody TwinLayoutActionCommand cmd) {
    authorizeApprove(jwt,tenant);
    return transition(jwt,tenant,key,layoutId,cmd,Transition.PUBLISH);
  }

  @Transactional(timeout = 10)
  @PostMapping("/layouts/{layoutId}/archive")
  TwinLayoutDetail archiveLayout(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @PathVariable UUID layoutId,
      @Valid @RequestBody TwinLayoutActionCommand cmd) {
    authorizeApprove(jwt,tenant);
    return transition(jwt,tenant,key,layoutId,cmd,Transition.ARCHIVE);
  }

  private enum Transition {
    VALIDATE("DRAFT", "VALIDATED", "LayoutValidated"),
    SUBMIT("VALIDATED", "PENDING_APPROVAL", "LayoutSubmitted"),
    APPROVE("PENDING_APPROVAL", "PENDING_APPROVAL", "LayoutApproved"),
    PUBLISH("PENDING_APPROVAL", "PUBLISHED", "LayoutVersionPublished"),
    ARCHIVE("PUBLISHED", "ARCHIVED", "LayoutArchived");

    final String from;
    final String to;
    final String event;

    Transition(String from, String to, String event) {
      this.from=from;
      this.to=to;
      this.event=event;
    }
  }

  private TwinLayoutDetail transition(Jwt jwt, UUID tenant, UUID key, UUID layoutId,
      TwinLayoutActionCommand cmd, Transition step) {
    UUID actor = UUID.fromString(jwt.getSubject());
    TwinLayoutDetail current = lockLayout(jwt, tenant, layoutId);
    if (cmd.expectedRevision() != current.revision()) throw new ResponseStatusException(CONFLICT);
    journal.run(tenant,actor,key,"Twin"+step.event,cmd.reason(),
      Map.of("layoutId",layoutId,"command",cmd),
      () -> applyTransition(tenant, actor, current, cmd, step));
    TwinLayoutDetail result=loadLayout(jwt,tenant,layoutId);
    if (!step.to.equals(result.state()) ||
        (step==Transition.SUBMIT && result.approvedBy()!=null) ||
        (step==Transition.APPROVE && !actor.equals(result.approvedBy()))) {
      throw new ResponseStatusException(CONFLICT,"Estado alterado. Recarregue a revisão do layout.");
    }
    return result;
  }

  private Journal.Change applyTransition(UUID tenant, UUID actor, TwinLayoutDetail current,
      TwinLayoutActionCommand cmd, Transition step) {
    if (!step.from.equals(current.state())) throw new ResponseStatusException(CONFLICT,"Transição de layout inválida.");
    if (step==Transition.APPROVE) {
      if (actor.equals(current.createdBy()) || actor.equals(current.updatedBy()))
        throw new ResponseStatusException(FORBIDDEN, "Separação de funções: o autor não pode aprovar o próprio layout.");
      if (current.approvedBy()!=null) throw new ResponseStatusException(CONFLICT,"Layout já aprovado.");
    }
    if (step==Transition.PUBLISH && current.approvedBy()==null)
      throw new ResponseStatusException(CONFLICT,"Aprovação independente obrigatória.");
    var report = step==Transition.ARCHIVE ? current.validationReport() : validateForUse(tenant,current);
    if (step==Transition.PUBLISH && current.siteId()!=null) {
      db.sql("select pg_advisory_xact_lock(hashtextextended(?,0))")
          .param("publish/"+tenant+"/"+current.siteId()+"/"+current.sceneType())
          .query((rs,n)->true).single();
      UUID previous = db.sql("""
          update twin_scene_layout set state='ARCHIVED',updated_at=clock_timestamp()
          where tenant_id=? and site_id=? and scene_type=? and state='PUBLISHED' returning id
          """).params(tenant,current.siteId(),current.sceneType()).query(UUID.class).optional().orElse(null);
      if (previous!=null) {
        var prior=db.sql("select layout_version,asset_manifest_version,revision from twin_scene_layout where tenant_id=? and id=?")
            .params(tenant,previous).query((rs,n)->new PriorPublication(rs.getString(1),rs.getString(2),rs.getLong(3))).single();
        appendSceneEvent(tenant,current.siteId(),"layout/"+previous, "LayoutArchived","OPERATIONAL",
           prior.version(),prior.manifest(),Map.of("layoutId",previous,"revision",prior.revision(),"successor",current.id()));
      }
    }
    int count=db.sql("""
        update twin_scene_layout set state=:state, reason=:reason, validation_report=cast(:report as jsonb),
          approved_by=case when :approve then :actor else approved_by end,
          approved_at=case when :approve then clock_timestamp() else approved_at end,
          published_by=case when :publish then :actor else published_by end,
          published_at=case when :publish then clock_timestamp() else published_at end,
          updated_at=clock_timestamp()
        where tenant_id=:tenant and id=:layout and revision=:revision and state=:previous
        """).param("state",step.to).param("reason",cmd.reason().trim()).param("report",encode(report))
        .param("approve",step==Transition.APPROVE).param("publish",step==Transition.PUBLISH)
        .param("actor",actor).param("tenant",tenant).param("layout",current.id())
        .param("revision",cmd.expectedRevision()).param("previous",step.from).update();
    if (count!=1) throw new ResponseStatusException(CONFLICT);
    var effect=Map.of("layoutId",current.id(),"revision",current.revision(),"checksum",current.checksum(),
        "state",step.to,"actor",actor,"valid",report.valid());
    appendSceneEvent(tenant,current.siteId(),"layout/"+current.id(),step.event,
      step==Transition.PUBLISH || step==Transition.ARCHIVE ? "OPERATIONAL":"EDITOR_DRAFT",
      current.layoutVersion(),current.assetManifestVersion(),effect);
    return new Journal.Change(current.id(),Map.of("state",step.from,"revision",current.revision()),effect);
  }

  private record PriorPublication(String version,String manifest,long revision) {}

  private TwinValidationReport validateForUse(UUID tenant,TwinLayoutDetail d) {
    TwinValidationReport report=TwinLayoutValidator.validateLayout(d.boundsM(),d.entities(),d.zones(),d.navGraph());
    if (!report.valid()) throw new ResponseStatusException(UNPROCESSABLE_ENTITY,
        "Layout rejeitado com "+report.hardViolations().size()+" violações duras.");
    boundMachines(tenant,d);
    return report;
  }

  private Set<UUID> boundMachines(UUID tenant,TwinLayoutDetail d) {
    Set<UUID> ids = new HashSet<>();
    for (var entity : d.entities()) {
      if (!"OPERATIONAL".equals(entity.classification())) continue;
      var ref=entity.domainRef();
      if (ref==null || ref.id()==null || ref.type()==null || d.siteId()==null)
        throw new ResponseStatusException(UNPROCESSABLE_ENTITY,"Vínculo operacional incompleto.");
      if ("MACHINE".equals(ref.type()) && !ids.add(ref.id()))
        throw new ResponseStatusException(UNPROCESSABLE_ENTITY,"Máquina duplicada.");
    }
    if (!ids.isEmpty() && db.sql("select count(*) from machine where tenant_id=:tenant and site_id=:site and id in (:ids)")
        .param("tenant",tenant).param("site",d.siteId()).param("ids",ids).query(Integer.class).single()!=ids.size())
      throw new ResponseStatusException(UNPROCESSABLE_ENTITY,"Máquina fora da unidade do layout.");
    return ids;
  }

  record SceneEventSummary(long sequence,String eventType,long revision,Instant occurredAt) {}

  @GetMapping("/layouts/{layoutId}/events")
  List<SceneEventSummary> layoutEvents(@AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,@PathVariable UUID layoutId,
      @RequestParam(defaultValue="0") long after) {
    authorizeRead(jwt,tenant);
    loadLayout(jwt,tenant,layoutId);
    if (after<0) throw new ResponseStatusException(BAD_REQUEST);
    return db.sql("""
        select sequence,event_type,coalesce((payload->>'revision')::bigint,0),occurred_at
        from twin_scene_event where tenant_id=? and aggregate_id=? and sequence>? order by sequence limit 100
        """).params(tenant,"layout/"+layoutId,after)
        .query((rs,n)->new SceneEventSummary(rs.getLong(1),rs.getString(2),rs.getLong(3),rs.getTimestamp(4).toInstant())).list();
  }

  @GetMapping("/layouts/{layoutId}/export")
  TwinLayoutExport exportLayout(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @PathVariable UUID layoutId) {
    authorizeRead(jwt, tenant);
    return exportOf(loadLayout(jwt, tenant, layoutId));
  }

  private TwinLayoutExport exportOf(TwinLayoutDetail d) {
    List<String> deps =
        d.entities().stream()
            .map(TwinEntityDef::assetRef)
            .filter(Objects::nonNull)
            .distinct()
            .sorted()
            .toList();
    return new TwinLayoutExport(
        2,
        Instant.now().toString(),
        d.layoutVersion(),
        d.revision(),
        d.sceneType(),
        d.coordinateFrameId(),
        d.assetManifestVersion(),
        d.checksum(),
        d.boundsM(),
        d.entities(),
        d.zones(),
        d.navGraph(),
        deps);
  }

  @Transactional(timeout=12)
  @PostMapping("/layouts/{layoutId}/to-scenario")
  @ResponseStatus(CREATED)
  TwinScenarioFromLayoutResponse createScenarioFromLayout(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @PathVariable UUID layoutId,
      @Valid @RequestBody TwinLayoutActionCommand cmd) {
    authorizeApprove(jwt,tenant);
    UUID actor=UUID.fromString(jwt.getSubject());
    var layout=lockLayout(jwt,tenant,layoutId);
    var receipt=journal.run(tenant,actor,key,"TwinScenarioCreated",cmd.reason(),
      Map.of("layoutId",layoutId,"command",cmd), ()->{
        if (cmd.expectedRevision()!=layout.revision() || "ARCHIVED".equals(layout.state()))
          throw new ResponseStatusException(CONFLICT);
        validateForUse(tenant,layout);
        UUID id=simulationInputs.createFromLayout(tenant,actor,layout.name(),cmd.reason(),layout.siteId(),boundMachines(tenant,layout));
        db.sql("""
          insert into simulation_layout_source(tenant_id,scenario_id,layout_id,revision,layout_snapshot)
          values(?,?,?,?,?::jsonb)
          """).params(tenant,id,layoutId,layout.revision(),encode(exportOf(layout))).update();
        var event=Map.of("layoutId",layoutId,"scenarioId",id,"revision",layout.revision(),"checksum",layout.checksum());
        appendSceneEvent(tenant,layout.siteId(),"layout/"+layoutId,"ScenarioCheckpointCreated","SIMULATION",
          layout.layoutVersion(),layout.assetManifestVersion(),event);
        return new Journal.Change(id,null,event);
      });
    var source=sourceOf(tenant,layoutId,receipt.id());
    return new TwinScenarioFromLayoutResponse(layoutId,receipt.id(),source.layout().checksum());
  }

  record FrozenLayout(UUID layoutId,UUID scenarioId,long revision,TwinLayoutExport layout) {}

  @GetMapping("/layouts/{layoutId}/scenarios/{scenarioId}")
  FrozenLayout frozenLayout(@AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,@PathVariable UUID layoutId,@PathVariable UUID scenarioId) {
    authorizeRead(jwt,tenant);
    loadLayout(jwt,tenant,layoutId);
    return sourceOf(tenant,layoutId,scenarioId);
  }

  private FrozenLayout sourceOf(UUID tenant, UUID layoutId,UUID scenarioId) {
    return db.sql("""
       select revision,layout_snapshot::text from simulation_layout_source
       where tenant_id=? and layout_id=? and scenario_id=?
       """).params(tenant,layoutId,scenarioId)
       .query((rs,n)->new FrozenLayout(layoutId,scenarioId,rs.getLong(1),decode(rs.getString(2),TwinLayoutExport.class)))
       .optional().orElseThrow(()->new ResponseStatusException(NOT_FOUND));
  }

  @GetMapping("/assets")
  List<TwinAssetEntry> listAssets(
      @AuthenticationPrincipal Jwt jwt, @RequestHeader("X-Tenant-ID") UUID tenant) {
    authorizeRead(jwt, tenant);
    return db.sql(
            """
            select id, asset_ref, version, family_group, display_name, license, checksum, format,
                   size_bytes, triangle_count, bbox_m::text, sockets::text, collider_proxy::text,
                   metadata::text, created_at
            from twin_asset_registry
            where tenant_id=?
            order by family_group, asset_ref, version
            """)
        .params(tenant)
        .query(
            (rs, n) ->
                new TwinAssetEntry(
                    rs.getObject("id", UUID.class),
                    rs.getString("asset_ref"),
                    rs.getString("version"),
                    rs.getString("family_group"),
                    rs.getString("display_name"),
                    rs.getString("license"),
                    rs.getString("checksum"),
                    rs.getString("format"),
                    rs.getInt("size_bytes"),
                    rs.getInt("triangle_count"),
                    decode(rs.getString("bbox_m"), new TypeReference<List<Double>>() {}),
                    decode(
                        rs.getString("sockets"), new TypeReference<List<Map<String, Object>>>() {}),
                    decode(
                        rs.getString("collider_proxy"),
                        new TypeReference<Map<String, Object>>() {}),
                    decode(rs.getString("metadata"), new TypeReference<Map<String, Object>>() {}),
                    rs.getTimestamp("created_at").toInstant()))
        .list();
  }

  @PostMapping("/assets/validate")
  TwinAssetValidationResult validateAsset(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @Valid @RequestBody TwinAssetValidateCommand cmd) {
    authorizeEdit(jwt, tenant);
    byte[] raw = decodeBase64(cmd.base64Payload());
    return TwinLayoutValidator.validateAssetUpload(
        cmd.filename(), cmd.format(), raw, cmd.triangleCount());
  }

  @PostMapping("/assets")
  @ResponseStatus(CREATED)
  TwinAssetEntry registerAsset(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @Valid @RequestBody TwinAssetRegisterCommand cmd) {
    authorizeEdit(jwt, tenant);
    UUID actor = UUID.fromString(jwt.getSubject());
    byte[] raw = decodeBase64(cmd.base64Payload());
    TwinAssetValidationResult check =
        TwinLayoutValidator.validateAssetUpload(
            cmd.filename(), cmd.format(), raw, cmd.triangleCount());
    if (!check.valid()) {
      throw new ResponseStatusException(UNPROCESSABLE_ENTITY, String.join("; ", check.errors()));
    }
    UUID id =
        db.sql(
                """
                insert into twin_asset_registry(
                  tenant_id, asset_ref, version, family_group, display_name, license, checksum,
                  format, size_bytes, triangle_count, bbox_m, sockets, collider_proxy, metadata, created_by
                ) values (
                  ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?::jsonb, ?::jsonb, ?::jsonb, ?::jsonb, ?
                ) returning id
                """)
            .params(
                tenant,
                cmd.assetRef(),
                cmd.version(),
                cmd.familyGroup(),
                cmd.displayName().trim(),
                cmd.license().trim(),
                check.sha256(),
                check.detectedFormat(),
                raw.length,
                cmd.triangleCount(),
                encode(cmd.bboxM()),
                encode(cmd.sockets() == null ? List.of() : cmd.sockets()),
                encode(cmd.colliderProxy() == null ? Map.of() : cmd.colliderProxy()),
                encode(cmd.metadata() == null ? Map.of() : cmd.metadata()),
                actor)
            .query(UUID.class)
            .single();
    return db.sql(
            """
            select id, asset_ref, version, family_group, display_name, license, checksum, format,
                   size_bytes, triangle_count, bbox_m::text, sockets::text, collider_proxy::text,
                   metadata::text, created_at
            from twin_asset_registry where tenant_id=? and id=?
            """)
        .params(tenant, id)
        .query(
            (rs, n) ->
                new TwinAssetEntry(
                    rs.getObject("id", UUID.class),
                    rs.getString("asset_ref"),
                    rs.getString("version"),
                    rs.getString("family_group"),
                    rs.getString("display_name"),
                    rs.getString("license"),
                    rs.getString("checksum"),
                    rs.getString("format"),
                    rs.getInt("size_bytes"),
                    rs.getInt("triangle_count"),
                    decode(rs.getString("bbox_m"), new TypeReference<List<Double>>() {}),
                    decode(
                        rs.getString("sockets"), new TypeReference<List<Map<String, Object>>>() {}),
                    decode(
                        rs.getString("collider_proxy"),
                        new TypeReference<Map<String, Object>>() {}),
                    decode(rs.getString("metadata"), new TypeReference<Map<String, Object>>() {}),
                    rs.getTimestamp("created_at").toInstant()))
        .single();
  }

  private TwinLayoutDetail lockLayout(Jwt jwt, UUID tenant, UUID layoutId) {
    return loadLayout(jwt, tenant, layoutId, true);
  }

  private TwinLayoutDetail loadLayout(Jwt jwt, UUID tenant, UUID layoutId) {
    return loadLayout(jwt, tenant, layoutId, false);
  }

  private TwinLayoutDetail loadLayout(Jwt jwt, UUID tenant, UUID layoutId, boolean lock) {
    UUID actor = UUID.fromString(jwt.getSubject());
    return db.sql(
            """
            select id, site_id, scene_type, name, layout_version, revision, state,
                   coordinate_frame_id, asset_manifest_version, bounds_m::text,
                   entities::text, zones::text, nav_graph::text, validation_report::text,
                   checksum, parent_layout_id, created_by, updated_by, approved_by, published_by,
                   reason, created_at, updated_at, approved_at, published_at
            from twin_scene_layout
            where tenant_id=? and id=?
            and ((site_id is null and created_by=?) or exists(
              select from site_grant g where g.tenant_id=twin_scene_layout.tenant_id
              and g.site_id=twin_scene_layout.site_id and g.subject=?))
            """
                + (lock ? " for update" : ""))
        .params(tenant, layoutId, actor, actor)
        .query(
            (rs, n) ->
                new TwinLayoutDetail(
                    rs.getObject("id", UUID.class),
                    rs.getObject("site_id", UUID.class),
                    rs.getString("scene_type"),
                    rs.getString("name"),
                    rs.getString("layout_version"),
                    rs.getLong("revision"),
                    rs.getString("state"),
                    rs.getString("coordinate_frame_id"),
                    rs.getString("asset_manifest_version"),
                    decode(rs.getString("bounds_m"), TwinBoundsDef.class),
                    decode(rs.getString("entities"), new TypeReference<List<TwinEntityDef>>() {}),
                    decode(rs.getString("zones"), new TypeReference<List<TwinZoneDef>>() {}),
                    decode(rs.getString("nav_graph"), TwinNavGraph.class),
                    decode(rs.getString("validation_report"), TwinValidationReport.class),
                    rs.getString("checksum"),
                    rs.getObject("parent_layout_id", UUID.class),
                    rs.getObject("created_by", UUID.class),
                    rs.getObject("updated_by", UUID.class),
                    rs.getObject("approved_by", UUID.class),
                    rs.getObject("published_by", UUID.class),
                    rs.getString("reason"),
                    rs.getTimestamp("created_at").toInstant(),
                    rs.getTimestamp("updated_at").toInstant(),
                    rs.getTimestamp("approved_at") == null
                        ? null
                        : rs.getTimestamp("approved_at").toInstant(),
                    rs.getTimestamp("published_at") == null
                        ? null
                        : rs.getTimestamp("published_at").toInstant()))
        .optional()
        .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
  }

  private void syncBindings(UUID tenant, UUID layoutId, List<TwinEntityDef> entities) {
    db.sql("update twin_scene_binding set active=false where tenant_id=? and layout_id=?")
        .params(tenant, layoutId)
        .update();
    for (TwinEntityDef e : entities) {
      if (e == null || e.domainRef() == null || e.domainRef().id() == null) continue;
      db.sql(
              """
              insert into twin_scene_binding(tenant_id, layout_id, entity_id, domain_type, domain_id, active)
              values (?, ?, ?, ?, ?, true)
              on conflict (tenant_id, layout_id, entity_id)
              do update set domain_type=excluded.domain_type, domain_id=excluded.domain_id, active=true
              """)
          .params(tenant, layoutId, e.id(), e.domainRef().type(), e.domainRef().id())
          .update();
    }
  }

  private void appendSceneEvent(
      UUID tenant,
      UUID siteId,
      String aggregateId,
      String eventType,
      String context,
      String layoutVersion,
      String manifest,
      Object payload) {
    long seq =
        db.sql(
                "select coalesce(max(sequence), 0) + 1 from twin_scene_event where tenant_id=? and aggregate_id=?")
            .params(tenant, aggregateId)
            .query(Long.class)
            .single();
    UUID corr =
        Optional.ofNullable(MDC.get("correlationId"))
            .map(UUID::fromString)
            .orElseGet(UUID::randomUUID);
    db.sql(
            """
            insert into twin_scene_event(
              tenant_id, site_id, aggregate_id, sequence, event_id, event_type,
              schema_version, context, logical_time_ms, layout_version,
              asset_manifest_version, correlation_id, payload
            ) values (?, ?, ?, ?, ?, ?, 2, ?, ?, ?, ?, ?, ?::jsonb)
            """)
        .params(
            tenant,
            siteId,
            aggregateId,
            seq,
            tenant + "/" + aggregateId + "/" + seq,
            eventType,
            context,
            Instant.now().toEpochMilli(),
            layoutVersion,
            manifest,
            corr,
            encode(payload))
        .update();
  }

  private byte[] decodeBase64(String b64) {
    try {
      return Base64.getDecoder().decode(b64.getBytes(StandardCharsets.UTF_8));
    } catch (IllegalArgumentException e) {
      throw new ResponseStatusException(BAD_REQUEST, "Base64 inválido.");
    }
  }

  private String encode(Object value) {
    try {
      return json.writeValueAsString(value);
    } catch (JsonProcessingException e) {
      throw new IllegalStateException("JSON serialization error", e);
    }
  }

  private <T> T decode(String value, Class<T> type) {
    try {
      return json.readValue(value, type);
    } catch (JsonProcessingException e) {
      throw new IllegalStateException("JSON parse error", e);
    }
  }

  private <T> T decode(String value, TypeReference<T> type) {
    try {
      return json.readValue(value, type);
    } catch (JsonProcessingException e) {
      throw new IllegalStateException("JSON parse error", e);
    }
  }

  @SuppressWarnings("unchecked")
  private static List<Double> toDoubles(Object raw, List<Double> fallback) {
    if (raw instanceof List<?> list && list.size() == 3) {
      List<Double> out = new ArrayList<>(3);
      for (Object item : list) {
        if (item instanceof Number num) out.add(num.doubleValue());
        else return fallback;
      }
      return out;
    }
    return fallback;
  }
}
