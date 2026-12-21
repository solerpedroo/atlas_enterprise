package com.atlas.transport;

import static org.springframework.http.HttpStatus.*;

import com.atlas.audit.Journal;
import com.atlas.transport.ContainerFit.Envelope;
import com.fasterxml.jackson.core.JsonProcessingException;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.time.*;
import java.util.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/transport/exports")
class ExportAppointments {
  private final JdbcClient db;
  private final Journal journal;
  private final TransportAccess access;
  private final CargoRuns packing;

  ExportAppointments(JdbcClient db, Journal journal, TransportAccess access, CargoRuns packing) {
    this.db = db;
    this.journal = journal;
    this.access = access;
    this.packing = packing;
  }

  record ExportWindow(
      @NotNull UUID siteId,
      @NotNull UUID loadId,
      @Positive int loadVersion,
      @NotNull UUID cargoId,
      @NotNull UUID terminalId,
      @NotNull UUID destination,
      @NotNull UUID laneId,
      @Positive long laneVersion,
      @NotNull UUID gateId,
      @Min(1) @Max(64) int channel,
      @NotNull UUID containerId,
      @NotNull Instant startsAt,
      @NotNull Instant endsAt,
      @NotBlank @Size(max = 200) String reason) {}

  record ExportGate(
      UUID terminalId,
      String terminal,
      UUID destination,
      String target,
      UUID laneId,
      long laneVersion,
      UUID gateId,
      String code,
      int lanes) {}

  record ExportBox(UUID id, String code, int feet, int grossG, int tareG, int heightMm) {}

  record ExportVisit(
      UUID id,
      UUID loadId,
      UUID cargoId,
      UUID containerId,
      String container,
      String terminal,
      String target,
      String gate,
      int channel,
      Instant startsAt,
      Instant endsAt,
      String state,
      int shiftX,
      int shiftZ,
      boolean current) {}

  private static int offset(int page) {
    if (page < 0 || page > 10000) throw new ResponseStatusException(BAD_REQUEST);
    return page * 50;
  }

  @GetMapping("/gates")
  List<ExportGate> exportGates(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam UUID siteId,
      @RequestParam UUID loadId,
      @RequestParam(defaultValue = "0") int page) {
    var actor = access.require(jwt, tenant, siteId, false);
    return db.sql(
            """
 select a.id terminal_id,a.code terminal,b.id destination,b.code target,n.id lane_id,n.version lane_version,g.id gate_id,g.code,g.lanes
 from lane n join site a on a.tenant_id=n.tenant_id and a.id=n.source and a.active
 join site b on b.tenant_id=n.tenant_id and b.id=n.destination and b.active and b.kind='TERMINAL'
 join site_grant x on x.tenant_id=n.tenant_id and x.site_id=a.id
 join site_grant y on y.tenant_id=n.tenant_id and y.site_id=b.id and x.subject=y.subject
 join port_asset g on g.tenant_id=n.tenant_id and g.site_id=a.id and g.kind='GATE'
 where n.tenant_id=? and x.subject=? and n.mode='SEA' and n.active and exists(
 select from transport_load_unit u join handling_unit h on h.tenant_id=u.tenant_id and h.id=u.unit_id
 join sales_order o on o.tenant_id=h.tenant_id and o.id=h.order_id
 where u.tenant_id=n.tenant_id and u.site_id=? and u.load_id=? and o.mode='EXPORT' and not u.released)
 order by a.code,b.code,g.code limit 50 offset ?
 """)
        .params(tenant, actor, siteId, loadId, offset(page))
        .query(ExportGate.class)
        .list();
  }

  @GetMapping("/boxes")
  List<ExportBox> exportBoxes(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam UUID terminalId,
      @RequestParam(defaultValue = "0") int page) {
    access.require(jwt, tenant, terminalId, false);
    return db.sql(
            """
 select c.id,c.code,c.feet,c.gross_g,c.tare_g,c.height_mm from port_container c
 where c.tenant_id=? and c.site_id=? and not exists(select from export_appointment a
 where a.tenant_id=c.tenant_id and a.container_id=c.id and a.state='SCHEDULED')
 order by c.code limit 50 offset ?
 """)
        .params(tenant, terminalId, offset(page))
        .query(ExportBox.class)
        .list();
  }

  @GetMapping
  List<ExportVisit> exportHistory(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam UUID siteId,
      @RequestParam UUID loadId,
      @RequestParam(defaultValue = "0") int page) {
    var actor = access.require(jwt, tenant, siteId, false);
    return db.sql(
            """
 select e.id,e.load_id,e.cargo_id,e.container_id,c.code container,a.code terminal,b.code target,g.code gate,
 e.channel,e.starts_at,e.ends_at,e.state,e.shift_x,e.shift_z,
 (e.state='SCHEDULED' and e.ends_at>now() and n.version=e.lane_version and n.active and a.active and b.active
 and (exists(select from cargo_ready r where r.tenant_id=e.tenant_id and r.id=e.load_id)
 or exists(select from inland_container i where i.tenant_id=e.tenant_id and i.appointment_id=e.id))) current
 from export_appointment e join lane n on n.tenant_id=e.tenant_id and n.id=e.lane_id
 join site a on a.tenant_id=n.tenant_id and a.id=n.source join site b on b.tenant_id=n.tenant_id and b.id=n.destination
 join port_asset g on g.tenant_id=e.tenant_id and g.id=e.gate_id
 join port_container c on c.tenant_id=e.tenant_id and c.id=e.container_id
 join site_grant x on x.tenant_id=e.tenant_id and x.site_id=a.id
 join site_grant y on y.tenant_id=e.tenant_id and y.site_id=b.id and y.subject=x.subject
 where e.tenant_id=? and e.site_id=? and e.load_id=? and x.subject=? order by e.created_at desc,e.id limit 50 offset ?
 """)
        .params(tenant, siteId, loadId, actor, offset(page))
        .query(ExportVisit.class)
        .list();
  }

  @PostMapping
  @Transactional(timeout = 10)
  Journal.Receipt bookExport(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @Valid @RequestBody ExportWindow r) {
    UUID actor = access.require(jwt, tenant, r.siteId, true);
    access.require(jwt, tenant, r.terminalId, true);
    access.require(jwt, tenant, r.destination, true);
    if (!r.startsAt.isBefore(r.endsAt)
        || Duration.between(r.startsAt, r.endsAt).compareTo(Duration.ofDays(1)) > 0
        || r.startsAt.isBefore(Instant.EPOCH)
        || r.endsAt.isAfter(Instant.parse("2100-01-01T00:00:00Z"))
        || r.startsAt.getNano() % 1000 != 0
        || r.endsAt.getNano() % 1000 != 0) throw new ResponseStatusException(UNPROCESSABLE_ENTITY);
    return journal.run(
        tenant,
        actor,
        key,
        "ExportAppointmentBooked",
        r.reason,
        r,
        () -> reserve(jwt, tenant, key, r));
  }

  private GateApproach.Path approach(UUID tenant, ExportWindow r, int grossG) {
    var roads =
        db.sql(
                """
 select n.id,n.version,n.source,n.destination,n.duration_s seconds,
 least(n.capacity_kg,a.capacity_kg,b.capacity_kg) capacity_kg
 from lane n join site a on a.tenant_id=n.tenant_id and a.id=n.source and a.active
 join site b on b.tenant_id=n.tenant_id and b.id=n.destination and b.active
 where n.tenant_id=? and n.mode='ROAD' and n.active and (a.id=? or a.kind='DC') and (b.id=? or b.kind='DC')
 order by n.id limit 4097 for share of n,a,b
 """)
            .params(tenant, r.siteId, r.terminalId)
            .query(GateApproach.Leg.class)
            .list();
    if (roads.size() > 4096) throw new ResponseStatusException(UNPROCESSABLE_ENTITY);
    var departure =
        db.sql(
                """
 select greatest(clock_timestamp(),max(w.starts_at))
 from transport_load_unit u join dock_visit v on v.tenant_id=u.tenant_id and v.id=u.visit_id
 join dock_slot w on w.tenant_id=v.tenant_id and w.id=v.slot_id
 where u.tenant_id=? and u.load_id=?
 """)
            .params(tenant, r.loadId)
            .query((row, index) -> row.getTimestamp(1).toInstant())
            .single();
    return GateApproach.earliest(roads, r.siteId, r.terminalId, grossG, departure, r.endsAt)
        .orElseThrow(() -> new ResponseStatusException(UNPROCESSABLE_ENTITY));
  }

  private Journal.Change reserve(Jwt jwt, UUID tenant, UUID key, ExportWindow r) {
    if (!db.sql(
            """
 select state='DRAFT' and version=? from transport_load where tenant_id=? and site_id=? and id=? for update
 """)
        .params(r.loadVersion, tenant, r.siteId, r.loadId)
        .query(Boolean.class)
        .optional()
        .orElseThrow(() -> new ResponseStatusException(NOT_FOUND)))
      throw new ResponseStatusException(CONFLICT);
    if (!db.sql(
            """
 select coalesce(bool_and(o.mode='EXPORT' and o.stage='CONFIRMED' and w.starts_at<? and not u.released),false)
 from transport_load_unit u join handling_unit h on h.tenant_id=u.tenant_id and h.id=u.unit_id
 join sales_order o on o.tenant_id=h.tenant_id and o.id=h.order_id
 join dock_visit v on v.tenant_id=u.tenant_id and v.id=u.visit_id
 join dock_slot w on w.tenant_id=v.tenant_id and w.id=v.slot_id
 where u.tenant_id=? and u.load_id=?
 """)
        .params(r.startsAt.atOffset(ZoneOffset.UTC), tenant, r.loadId)
        .query(Boolean.class)
        .single()) throw new ResponseStatusException(UNPROCESSABLE_ENTITY);
    var box =
        db.sql(
                """
 select c.feet,c.height_mm,c.tare_g,c.gross_g from port_container c join lane n on n.tenant_id=c.tenant_id and n.source=c.site_id
 join site a on a.tenant_id=n.tenant_id and a.id=n.source and a.active
 join site b on b.tenant_id=n.tenant_id and b.id=n.destination and b.active and b.kind='TERMINAL'
 join site f on f.tenant_id=n.tenant_id and f.id=? and f.active
 where c.tenant_id=? and c.site_id=? and c.id=? and n.id=? and n.destination=? and n.version=? and n.mode='SEA'
 and n.active and n.capacity_kg::bigint*1000>=c.gross_g for share of n,a,b,f
 """)
            .params(
                r.siteId,
                tenant,
                r.terminalId,
                r.containerId,
                r.laneId,
                r.destination,
                r.laneVersion)
            .query(Envelope.class)
            .optional()
            .orElseThrow(() -> new ResponseStatusException(CONFLICT));
    CargoRuns.CargoDetail detail;
    try {
      detail = packing.cargoDetail(jwt, tenant, r.loadId, r.siteId, r.cargoId);
    } catch (JsonProcessingException ex) {
      throw new IllegalStateException("cargo snapshot", ex);
    }
    if (!detail.run().current() || !"SUCCEEDED".equals(detail.run().state()))
      throw new ResponseStatusException(CONFLICT);
    var truck = detail.input().vehicle();
    var shift =
        ContainerFit.fit(truck, box, detail.result().proposal())
            .orElseThrow(() -> new ResponseStatusException(UNPROCESSABLE_ENTITY));
    var route = approach(tenant, r, box.grossG());
    var id =
        db.sql(
                """
 insert into export_appointment(tenant_id,site_id,load_id,cargo_id,terminal_id,destination,lane_id,lane_version,
 gate_id,channel,container_id,vehicle_id,starts_at,ends_at,shift_x,shift_z)
 values(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) returning id
 """)
            .params(
                tenant,
                r.siteId,
                r.loadId,
                r.cargoId,
                r.terminalId,
                r.destination,
                r.laneId,
                r.laneVersion,
                r.gateId,
                r.channel,
                r.containerId,
                truck.id(),
                r.startsAt.atOffset(ZoneOffset.UTC),
                r.endsAt.atOffset(ZoneOffset.UTC),
                shift.x(),
                shift.z())
            .query(UUID.class)
            .single();
    db.sql(
            """
 insert into domain_outbox(tenant_id,aggregate_id,aggregate_version,event_type,correlation_id,causation_id,payload)
 values(?,?,1,'ExportAppointmentBooked',current_setting('atlas.correlation_id')::uuid,?,
 jsonb_build_object('siteId',?::uuid,'terminalId',?::uuid,'loadId',?::uuid))
 """)
        .params(tenant, id, key, r.siteId, r.terminalId, r.loadId)
        .update();
    return new Journal.Change(
        id,
        null,
        Map.of(
            "id",
            id,
            "translation",
            shift,
            "approach",
            route,
            "inputHash",
            detail.run().inputHash()));
  }
}
