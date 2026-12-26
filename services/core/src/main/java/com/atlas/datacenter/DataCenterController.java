package com.atlas.datacenter;

import static org.springframework.http.HttpStatus.*;

import com.atlas.datacenter.DcMetricsAdapter.DcMetricReading;
import com.atlas.identity.Access;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.util.*;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

/**
 * Data Center Digital Twin REST API (DC-01..05, SEC3D-03, E3D-14, DT-S09). Manages tenant-isolated
 * logical 42U racks with U-slot collision protection and serves read-only allowlisted telemetry
 * without any control/reboot/shell capability.
 */
@RestController
@RequestMapping("/api/v1/datacenter")
class DataCenterController {
  private final JdbcClient db;
  private final Access access;
  private final DcMetricsAdapter metrics;

  DataCenterController(JdbcClient db, Access access, DcMetricsAdapter metrics) {
    this.db = db;
    this.access = access;
    this.metrics = metrics;
  }

  record DcRackView(
      UUID id,
      String code,
      String name,
      int totalU,
      String aisleKind,
      double posXM,
      double posZM,
      int maxPowerW,
      boolean syntheticInventory) {}

  record DcEquipmentView(
      UUID id,
      UUID rackId,
      String code,
      String name,
      String kind,
      int uStart,
      int uHeight,
      int depthMm,
      int ratedPowerW,
      String serviceKey,
      String assetRef,
      String provenance) {}

  record DcLinkView(
      UUID id, UUID fromEquipmentId, UUID toEquipmentId, String linkKind, int bandwidthGbps) {}

  record DcOverviewView(
      String disclaimer,
      List<DcRackView> racks,
      List<DcEquipmentView> equipment,
      List<DcLinkView> links,
      List<DcMetricReading> metrics) {}

  record DcInstallEquipmentCommand(
      @NotBlank @Pattern(regexp = "^[A-Za-z0-9._-]{1,40}$") String code,
      @NotBlank @Size(max = 120) String name,
      @NotBlank @Pattern(regexp = "SERVER|SWITCH|UPS|CRAC") String kind,
      @Min(1) @Max(48) int uStart,
      @Min(1) @Max(12) int uHeight,
      @Min(200) @Max(1100) Integer depthMm,
      @Min(20) @Max(15000) Integer ratedPowerW,
      @NotBlank @Pattern(regexp = "^[a-z0-9._-]{1,64}$") String serviceKey,
      @NotBlank @Size(max = 64) String assetRef) {}

  /** Pure helper validated in unit tests and mirrored by DB trigger guard_dc_u_slot. */
  public static String validateSlotFit(
      int rackTotalU, int newStart, int newHeight, List<int[]> occupiedRanges) {
    int newEnd = newStart + newHeight - 1;
    if (newStart < 1 || newHeight < 1 || newEnd > rackTotalU) {
      return "Equipamento excede a altura disponível do rack (" + rackTotalU + "U).";
    }
    for (int[] range : occupiedRanges) {
      int s = range[0];
      int e = range[1];
      if (!(newEnd < s || newStart > e)) {
        return "Colisão de posição U detectada com equipamento existente (U" + s + "..U" + e + ").";
      }
    }
    return null;
  }

  private Access.Membership authorize(Jwt jwt, UUID tenant, boolean write) {
    Access.Membership m = access.context(jwt, tenant);
    if (Set.of("CUSTOMER", "DRIVER").contains(m.role())) {
      throw new ResponseStatusException(FORBIDDEN);
    }
    if (write && !Set.of("ADMIN", "PLANNER").contains(m.role())) {
      throw new ResponseStatusException(FORBIDDEN);
    }
    return m;
  }

  private void ensureReferenceRack(UUID tenant) {
    boolean hasRack =
        db.sql("select exists(select 1 from dc_rack where tenant_id=?)")
            .params(tenant)
            .query(Boolean.class)
            .single();
    if (hasRack) return;

    UUID rackId =
        db.sql(
                """
                insert into dc_rack(tenant_id, code, name, total_u, aisle_kind, pos_x_m, pos_z_m, max_power_w, synthetic_inventory)
                values (?, 'RACK-A01', 'Rack Principal 42U · Corredor Frio (Inventário Lógico)', 42, 'COLD', 0, 0, 12000, true)
                on conflict (tenant_id, code) do update set synthetic_inventory=true
                returning id
                """)
            .params(tenant)
            .query(UUID.class)
            .single();

    // 8+ logical equipments mapped to real Atlas services (DC-01 acceptance)
    UUID ups =
        insertEquip(
            tenant,
            rackId,
            "UPS-01",
            "UPS Modular Redundante",
            "UPS",
            1,
            4,
            800,
            1200,
            "ups-main-01",
            "dc-ups-unit");
    UUID dbNode =
        insertEquip(
            tenant,
            rackId,
            "SRV-DB-01",
            "PostgreSQL / PostGIS Primary",
            "SERVER",
            6,
            2,
            740,
            420,
            "atlas-db",
            "dc-server-2u");
    UUID broker =
        insertEquip(
            tenant,
            rackId,
            "SRV-MQ-01",
            "RabbitMQ Outbox Broker",
            "SERVER",
            9,
            2,
            740,
            260,
            "atlas-broker",
            "dc-server-2u");
    UUID core =
        insertEquip(
            tenant,
            rackId,
            "SRV-CORE-01",
            "Atlas Core Spring Boot",
            "SERVER",
            12,
            2,
            740,
            380,
            "atlas-core",
            "dc-server-2u");
    UUID engine =
        insertEquip(
            tenant,
            rackId,
            "SRV-ENG-01",
            "Atlas Engine OR-Tools / SimPy",
            "SERVER",
            15,
            2,
            740,
            450,
            "atlas-engine",
            "dc-server-2u");
    UUID auth =
        insertEquip(
            tenant,
            rackId,
            "SRV-IAM-01",
            "Keycloak OIDC Identity",
            "SERVER",
            18,
            2,
            740,
            290,
            "atlas-auth",
            "dc-server-2u");
    UUID web =
        insertEquip(
            tenant,
            rackId,
            "SRV-WEB-01",
            "Nginx Web & Twin Gateway",
            "SERVER",
            21,
            2,
            700,
            180,
            "atlas-web",
            "dc-server-2u");
    UUID sw =
        insertEquip(
            tenant,
            rackId,
            "SW-TOR-01",
            "Switch Top-of-Rack 48p 10G",
            "SWITCH",
            40,
            1,
            460,
            140,
            "tor-switch-01",
            "dc-network-switch");
    insertEquip(
        tenant,
        rackId,
        "CRAC-01",
        "Unidade CRAC Corredor Frio",
        "CRAC",
        26,
        4,
        900,
        950,
        "crac-unit-01",
        "dc-crac-cooling");

    insertLink(tenant, web, core, "NETWORK", 10);
    insertLink(tenant, core, dbNode, "DATA", 10);
    insertLink(tenant, core, broker, "DATA", 10);
    insertLink(tenant, broker, engine, "DATA", 10);
    insertLink(tenant, core, auth, "NETWORK", 10);
    insertLink(tenant, sw, core, "NETWORK", 40);
    insertLink(tenant, ups, core, "POWER", 1);
  }

  private UUID insertEquip(
      UUID tenant,
      UUID rackId,
      String code,
      String name,
      String kind,
      int uStart,
      int uHeight,
      int depthMm,
      int watts,
      String serviceKey,
      String assetRef) {
    return db.sql(
            """
            insert into dc_equipment(
              tenant_id, rack_id, code, name, kind, u_start, u_height, depth_mm,
              rated_power_w, service_key, asset_ref, provenance
            ) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'STATIC')
            on conflict (tenant_id, code) do update set name=excluded.name
            returning id
            """)
        .params(
            tenant, rackId, code, name, kind, uStart, uHeight, depthMm, watts, serviceKey, assetRef)
        .query(UUID.class)
        .single();
  }

  private void insertLink(UUID tenant, UUID fromId, UUID toId, String kind, int gbps) {
    db.sql(
            "insert into dc_link(tenant_id, from_equipment_id, to_equipment_id, link_kind, bandwidth_gbps) values (?, ?, ?, ?, ?)")
        .params(tenant, fromId, toId, kind, gbps)
        .update();
  }

  @GetMapping("/overview")
  DcOverviewView overview(
      @AuthenticationPrincipal Jwt jwt, @RequestHeader("X-Tenant-ID") UUID tenant) {
    authorize(jwt, tenant, false);
    ensureReferenceRack(tenant);

    List<DcRackView> racks =
        db.sql(
                """
                select id, code, name, total_u, aisle_kind, pos_x_m, pos_z_m, max_power_w, synthetic_inventory
                from dc_rack where tenant_id=? order by code
                """)
            .params(tenant)
            .query(DcRackView.class)
            .list();

    List<DcEquipmentView> equipment =
        db.sql(
                """
                select id, rack_id, code, name, kind, u_start, u_height, depth_mm, rated_power_w,
                       service_key, asset_ref, provenance
                from dc_equipment where tenant_id=? order by u_start
                """)
            .params(tenant)
            .query(DcEquipmentView.class)
            .list();

    List<DcLinkView> links =
        db.sql(
                "select id, from_equipment_id, to_equipment_id, link_kind, bandwidth_gbps from dc_link where tenant_id=?")
            .params(tenant)
            .query(DcLinkView.class)
            .list();

    return new DcOverviewView(
        "Inventário físico de rack é lógico/sintético (STATIC). Telemetria OBSERVED provém exclusivamente do adaptador read-only allowlisted; sem comandos de infraestrutura ou Docker socket.",
        racks,
        equipment,
        links,
        metrics.readAllowlistedMetrics());
  }

  @GetMapping("/metrics")
  List<DcMetricReading> readMetrics(
      @AuthenticationPrincipal Jwt jwt, @RequestHeader("X-Tenant-ID") UUID tenant) {
    authorize(jwt, tenant, false);
    return metrics.readAllowlistedMetrics();
  }

  @PostMapping("/racks/{rackId}/equipment")
  @ResponseStatus(CREATED)
  DcEquipmentView installEquipment(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @PathVariable UUID rackId,
      @Valid @RequestBody DcInstallEquipmentCommand cmd) {
    authorize(jwt, tenant, true);
    int totalU =
        db.sql("select total_u from dc_rack where tenant_id=? and id=?")
            .params(tenant, rackId)
            .query(Integer.class)
            .optional()
            .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));

    List<int[]> occupied =
        db.sql("select u_start, u_height from dc_equipment where tenant_id=? and rack_id=?")
            .params(tenant, rackId)
            .query(
                (rs, n) ->
                    new int[] {
                      rs.getInt("u_start"), rs.getInt("u_start") + rs.getInt("u_height") - 1
                    })
            .list();

    String err = validateSlotFit(totalU, cmd.uStart(), cmd.uHeight(), occupied);
    if (err != null) {
      throw new ResponseStatusException(CONFLICT, err);
    }

    try {
      UUID id =
          db.sql(
                  """
                  insert into dc_equipment(
                    tenant_id, rack_id, code, name, kind, u_start, u_height, depth_mm,
                    rated_power_w, service_key, asset_ref, provenance
                  ) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'STATIC')
                  returning id
                  """)
              .params(
                  tenant,
                  rackId,
                  cmd.code().trim(),
                  cmd.name().trim(),
                  cmd.kind(),
                  cmd.uStart(),
                  cmd.uHeight(),
                  cmd.depthMm() != null ? cmd.depthMm() : 740,
                  cmd.ratedPowerW() != null ? cmd.ratedPowerW() : 350,
                  cmd.serviceKey(),
                  cmd.assetRef())
              .query(UUID.class)
              .single();
      return db.sql(
              """
              select id, rack_id, code, name, kind, u_start, u_height, depth_mm, rated_power_w,
                     service_key, asset_ref, provenance
              from dc_equipment where tenant_id=? and id=?
              """)
          .params(tenant, id)
          .query(DcEquipmentView.class)
          .single();
    } catch (DataIntegrityViolationException e) {
      throw new ResponseStatusException(
          CONFLICT, "Colisão de U ou código de equipamento duplicado no rack.");
    }
  }
}
