package com.atlas.port;

import static org.springframework.http.HttpStatus.*;

import com.atlas.audit.Journal;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.time.*;
import java.util.*;
import java.util.function.Supplier;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/port")
class PortRegistry {
  private final JdbcClient db;
  private final PortAccess access;
  private final Journal journal;

  PortRegistry(JdbcClient db, PortAccess access, Journal journal) {
    this.db = db;
    this.access = access;
    this.journal = journal;
  }

  static final String CODE = "[A-Z0-9_-]{1,32}";

  enum AssetKind {
    YARD,
    GATE,
    BERTH,
    CRANE,
    VESSEL
  }

  record NewPortAsset(
      @NotNull UUID siteId,
      @NotNull AssetKind kind,
      @NotNull @Pattern(regexp = CODE) String code,
      @Min(1) @Max(64) Integer lanes,
      @Min(1000) @Max(1000000) Integer lengthMm,
      @Min(1) @Max(200000000) Integer liftG,
      @Min(1) @Max(50000) Integer teu,
      @NotBlank @Size(max = 200) String reason) {
    boolean valid() {
      return (kind == AssetKind.GATE) == (lanes != null)
          && (kind == AssetKind.BERTH || kind == AssetKind.VESSEL) == (lengthMm != null)
          && (kind == AssetKind.CRANE) == (liftG != null)
          && (kind == AssetKind.VESSEL) == (teu != null);
    }
  }

  record NewPortBlock(
      @NotNull UUID siteId,
      @NotNull UUID yardId,
      @NotNull @Pattern(regexp = CODE) String code,
      @Min(1) @Max(100) int bays,
      @Min(1) @Max(32) int rows,
      @Min(1) @Max(10) int tiers,
      int feet,
      @Min(1) @Max(100000000) int maxGrossG,
      @Min(2591) @Max(4000) int maxHeightMm,
      @NotBlank @Size(max = 200) String reason) {}

  record NewPortContainer(
      @NotNull UUID siteId,
      @NotNull @Pattern(regexp = "CX-[A-Z0-9_-]{1,29}") String code,
      int feet,
      int heightMm,
      @Positive int tareG,
      @Positive @Max(100000000) int grossG,
      @NotBlank @Size(max = 200) String reason) {}

  record NewPortCall(
      @NotNull UUID siteId,
      @NotNull UUID vesselId,
      @NotNull @Pattern(regexp = CODE) String code,
      @NotNull Instant startsAt,
      @NotNull Instant endsAt,
      @NotBlank @Size(max = 200) String reason) {}

  record TerminalSite(UUID id, String code, String name, String zone, boolean active) {}

  record PortAsset(
      UUID id,
      AssetKind kind,
      String code,
      Integer lanes,
      Integer lengthMm,
      Integer liftG,
      Integer teu) {}

  record PortBlock(
      UUID id,
      UUID yardId,
      String code,
      int bays,
      int rows,
      int tiers,
      int slots,
      int feet,
      int maxGrossG,
      int maxHeightMm) {}

  record PortContainer(
      UUID id,
      String code,
      int feet,
      int lengthMm,
      int widthMm,
      int heightMm,
      int tareG,
      int grossG) {}

  record PortCall(UUID id, UUID vesselId, String code, Instant startsAt, Instant endsAt) {}

  private int offset(int page) {
    if (page < 0 || page > 10000) throw new ResponseStatusException(BAD_REQUEST);
    return page * 50;
  }

  @GetMapping("/terminals")
  List<TerminalSite> terminals(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam(defaultValue = "0") int page) {
    UUID actor = access.actor(jwt, tenant, false);
    return db.sql(
            """
 select s.id,s.code,s.name,s.zone,s.active from site s join site_grant g on g.tenant_id=s.tenant_id and g.site_id=s.id
 where s.tenant_id=? and g.subject=? and s.kind='TERMINAL' order by s.code limit 50 offset ?
 """)
        .params(tenant, actor, offset(page))
        .query(TerminalSite.class)
        .list();
  }

  @GetMapping("/assets")
  List<PortAsset> assets(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam UUID siteId,
      @RequestParam(defaultValue = "0") int page) {
    access.require(jwt, tenant, siteId, false);
    return db.sql(
            """
 select id,kind,code,lanes,length_mm,lift_g,teu from port_asset where tenant_id=? and site_id=? order by kind,code limit 50 offset ?
 """)
        .params(tenant, siteId, offset(page))
        .query(PortAsset.class)
        .list();
  }

  @GetMapping("/blocks")
  List<PortBlock> blocks(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam UUID siteId,
      @RequestParam(required = false) UUID containerId,
      @RequestParam(defaultValue = "0") int page) {
    access.require(jwt, tenant, siteId, false);
    return db.sql(
            """
 select id,yard_id,code,bays,rows,tiers,slots,feet,max_gross_g,max_height_mm from port_block b
 where tenant_id=? and site_id=? and (?::uuid is null or exists(
 select from port_container c where c.tenant_id=b.tenant_id and c.site_id=b.site_id and c.id=?
 and c.feet=b.feet and c.gross_g<=b.max_gross_g and c.height_mm<=b.max_height_mm))
 order by code limit 50 offset ?
 """)
        .params(tenant, siteId, containerId, containerId, offset(page))
        .query(PortBlock.class)
        .list();
  }

  @GetMapping("/containers")
  List<PortContainer> containers(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam UUID siteId,
      @RequestParam(defaultValue = "0") int page) {
    access.require(jwt, tenant, siteId, false);
    return db.sql(
            """
 select id,code,feet,length_mm,width_mm,height_mm,tare_g,gross_g from port_container where tenant_id=? and site_id=? order by code limit 50 offset ?
 """)
        .params(tenant, siteId, offset(page))
        .query(PortContainer.class)
        .list();
  }

  @GetMapping("/calls")
  List<PortCall> calls(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam UUID siteId,
      @RequestParam(defaultValue = "0") int page) {
    access.require(jwt, tenant, siteId, false);
    return db.sql(
            """
 select id,vessel_id,code,starts_at,ends_at from port_call where tenant_id=? and site_id=? order by starts_at,code limit 50 offset ?
 """)
        .params(tenant, siteId, offset(page))
        .query(PortCall.class)
        .list();
  }

  private Journal.Receipt register(
      UUID tenant,
      UUID site,
      UUID actor,
      UUID key,
      String event,
      String reason,
      Object request,
      Supplier<UUID> insert) {
    return journal.run(
        tenant,
        actor,
        key,
        event,
        reason,
        request,
        () -> {
          access.lockTerminal(tenant, site);
          UUID id = insert.get();
          db.sql(
                  """
 insert into domain_outbox(tenant_id,aggregate_id,aggregate_version,event_type,correlation_id,causation_id,payload)
 values(?,?,1,?,current_setting('atlas.correlation_id')::uuid,?,jsonb_build_object('siteId',?::uuid))
 """)
              .params(tenant, id, event, key, site)
              .update();
          return new Journal.Change(id, null, new Journal.Receipt(id));
        });
  }

  @PostMapping("/assets")
  Journal.Receipt asset(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @Valid @RequestBody NewPortAsset r) {
    UUID actor = access.require(jwt, tenant, r.siteId, true);
    if (!r.valid()) throw new ResponseStatusException(UNPROCESSABLE_ENTITY);
    return register(
        tenant,
        r.siteId,
        actor,
        key,
        "PortAssetRegistered",
        r.reason,
        r,
        () ->
            db.sql(
                    """
 insert into port_asset(tenant_id,site_id,kind,code,lanes,length_mm,lift_g,teu) values(?,?,?,?,?,?,?,?) returning id
 """)
                .params(
                    tenant, r.siteId, r.kind.name(), r.code, r.lanes, r.lengthMm, r.liftG, r.teu)
                .query(UUID.class)
                .single());
  }

  @PostMapping("/blocks")
  Journal.Receipt block(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @Valid @RequestBody NewPortBlock r) {
    UUID actor = access.require(jwt, tenant, r.siteId, true);
    if (r.feet != 20 && r.feet != 40) throw new ResponseStatusException(UNPROCESSABLE_ENTITY);
    return register(
        tenant,
        r.siteId,
        actor,
        key,
        "PortBlockRegistered",
        r.reason,
        r,
        () ->
            db.sql(
                    """
 insert into port_block(tenant_id,site_id,yard_id,code,bays,rows,tiers,feet,max_gross_g,max_height_mm)
 values(?,?,?,?,?,?,?,?,?,?) returning id
 """)
                .params(
                    tenant,
                    r.siteId,
                    r.yardId,
                    r.code,
                    r.bays,
                    r.rows,
                    r.tiers,
                    r.feet,
                    r.maxGrossG,
                    r.maxHeightMm)
                .query(UUID.class)
                .single());
  }

  @PostMapping("/containers")
  Journal.Receipt container(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @Valid @RequestBody NewPortContainer r) {
    UUID actor = access.require(jwt, tenant, r.siteId, true);
    if ((r.feet != 20 && r.feet != 40)
        || (r.heightMm != 2591 && r.heightMm != 2896)
        || r.grossG < r.tareG) throw new ResponseStatusException(UNPROCESSABLE_ENTITY);
    return register(
        tenant,
        r.siteId,
        actor,
        key,
        "PortContainerRegistered",
        r.reason,
        r,
        () ->
            db.sql(
                    """
 insert into port_container(tenant_id,site_id,code,feet,height_mm,tare_g,gross_g) values(?,?,?,?,?,?,?) returning id
 """)
                .params(tenant, r.siteId, r.code, r.feet, r.heightMm, r.tareG, r.grossG)
                .query(UUID.class)
                .single());
  }

  @PostMapping("/calls")
  Journal.Receipt call(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @Valid @RequestBody NewPortCall r) {
    UUID actor = access.require(jwt, tenant, r.siteId, true);
    if (!r.startsAt.isBefore(r.endsAt)
        || r.startsAt.isBefore(Instant.EPOCH)
        || r.endsAt.isAfter(Instant.parse("2100-01-01T00:00:00Z"))
        || Duration.between(r.startsAt, r.endsAt).compareTo(Duration.ofDays(30)) > 0
        || r.startsAt.getNano() % 1000 != 0
        || r.endsAt.getNano() % 1000 != 0) throw new ResponseStatusException(UNPROCESSABLE_ENTITY);
    return register(
        tenant,
        r.siteId,
        actor,
        key,
        "PortCallRegistered",
        r.reason,
        r,
        () ->
            db.sql(
                    """
 insert into port_call(tenant_id,site_id,vessel_id,code,starts_at,ends_at) values(?,?,?,?,?,?) returning id
 """)
                .params(
                    tenant,
                    r.siteId,
                    r.vesselId,
                    r.code,
                    r.startsAt.atOffset(ZoneOffset.UTC),
                    r.endsAt.atOffset(ZoneOffset.UTC))
                .query(UUID.class)
                .single());
  }
}
