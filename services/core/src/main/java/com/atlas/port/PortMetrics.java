package com.atlas.port;

import static org.springframework.http.HttpStatus.*;

import com.atlas.audit.Journal;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.time.Instant;
import java.util.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/port")
class PortMetrics {
  private final JdbcClient db;
  private final PortAccess access;
  private final Journal journal;

  PortMetrics(JdbcClient db, PortAccess access, Journal journal) {
    this.db = db;
    this.access = access;
    this.journal = journal;
  }

  record NewPortTariff(
      @NotNull UUID siteId,
      @Min(1) @Max(1000000000) long handlingCents,
      @Min(0) @Max(1000000000) long storageDayCents,
      @Min(0) @Max(1000000000) long waitHourCents,
      @NotBlank @Size(max = 200) String reason) {}

  record PortTariffView(
      UUID id,
      int version,
      long handlingCents,
      long storageDayCents,
      long waitHourCents,
      String currency,
      Instant effectiveAt,
      String reason) {}

  record PortChargeView(
      UUID id,
      String container,
      String category,
      int tariffVersion,
      int quantity,
      long unitCents,
      long amountCents,
      String currency,
      String note,
      Instant occurredAt) {}

  record PortMetricsSnapshot(
      int yardCapacitySlots,
      int yardOccupiedSlots,
      double yardUtilizationPct,
      int gateQueueCount,
      int gateCheckedInCount,
      int berthCount,
      int craneCount,
      int activeBookings,
      int completedLifts,
      Double avgDwellSeconds,
      int pendingInYardCount,
      int movesLast24h,
      double movesPerHour,
      long handlingCents,
      long storageCents,
      long waitingCents,
      long totalCostCents,
      String currency) {}

  record ManifestContainer(
      int seq,
      UUID containerId,
      String code,
      int feet,
      int tareG,
      int grossG,
      String stage,
      UUID orderId,
      String customer,
      int volumes,
      long units) {}

  record InternalManifest(
      String notice,
      UUID callId,
      String callCode,
      String vessel,
      String berth,
      String crane,
      String originTerminal,
      String destinationTerminal,
      Instant startsAt,
      Instant endsAt,
      String voyageStage,
      int totalContainers,
      int totalTeu,
      long totalTareG,
      long totalGrossG,
      List<ManifestContainer> containers) {}

  record CallHeader(
      UUID callId,
      String callCode,
      String vessel,
      String berth,
      String crane,
      String originTerminal,
      String destinationTerminal,
      Instant startsAt,
      Instant endsAt,
      String voyageStage) {}

  @GetMapping("/tariffs")
  @Transactional(readOnly = true, timeout = 5)
  List<PortTariffView> tariffs(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam UUID siteId) {
    access.require(jwt, tenant, siteId, false);
    return db.sql(
            """
 select id,version,handling_cents,storage_day_cents,wait_hour_cents,currency,effective_at,reason
 from port_tariff where tenant_id=? and site_id=? order by version desc limit 20
 """)
        .params(tenant, siteId)
        .query(PortTariffView.class)
        .list();
  }

  @PostMapping("/tariffs")
  @Transactional(timeout = 8)
  Journal.Receipt createTariff(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @Valid @RequestBody NewPortTariff r) {
    access.access().require(jwt, tenant, true);
    var actor = access.require(jwt, tenant, r.siteId, true);
    return journal.run(
        tenant,
        actor,
        key,
        "PortTariffUpdated",
        r.reason,
        r,
        () -> {
          access.lockTerminal(tenant, r.siteId);
          int next =
              db.sql(
                      "select coalesce(max(version),0)+1 from port_tariff where tenant_id=? and site_id=?")
                  .params(tenant, r.siteId)
                  .query(Integer.class)
                  .single();
          var id =
              db.sql(
                      """
 insert into port_tariff(tenant_id,site_id,version,handling_cents,storage_day_cents,wait_hour_cents,currency,actor,reason)
 values(?,?,?,?,?,?,'BRL',?,?) returning id
 """)
                  .params(
                      tenant,
                      r.siteId,
                      next,
                      r.handlingCents,
                      r.storageDayCents,
                      r.waitHourCents,
                      actor,
                      r.reason.trim())
                  .query(UUID.class)
                  .single();
          return new Journal.Change(id, null, Map.of("id", id, "version", next));
        });
  }

  @GetMapping("/charges")
  @Transactional(readOnly = true, timeout = 5)
  List<PortChargeView> charges(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam UUID siteId,
      @RequestParam(defaultValue = "0") int page) {
    access.require(jwt, tenant, siteId, false);
    if (page < 0 || page > 10000) throw new ResponseStatusException(BAD_REQUEST);
    return db.sql(
            """
 select p.id,c.code container,p.category,p.tariff_version,p.quantity,p.unit_cents,p.amount_cents,p.currency,p.note,p.occurred_at
 from port_charge p join port_container c on c.tenant_id=p.tenant_id and c.id=p.container_id
 where p.tenant_id=? and p.site_id=? order by p.occurred_at desc,p.id limit 50 offset ?
 """)
        .params(tenant, siteId, page * 50)
        .query(PortChargeView.class)
        .list();
  }

  @GetMapping("/metrics")
  @Transactional(readOnly = true, timeout = 5)
  PortMetricsSnapshot metrics(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam UUID siteId) {
    access.require(jwt, tenant, siteId, false);
    int cap =
        db.sql("select coalesce(sum(slots),0)::int from port_block where tenant_id=? and site_id=?")
            .params(tenant, siteId)
            .query(Integer.class)
            .single();
    int occ =
        db.sql("select count(*)::int from yard_slot where tenant_id=? and site_id=?")
            .params(tenant, siteId)
            .query(Integer.class)
            .single();
    int queued =
        db.sql(
                """
 select count(*)::int from gate_transit t join export_appointment e on (e.tenant_id,e.id)=(t.tenant_id,t.appointment_id)
 where e.tenant_id=? and e.terminal_id=? and t.position='AT_GATE' and t.checked_at is null and t.gate_out_at is null
 """)
            .params(tenant, siteId)
            .query(Integer.class)
            .single();
    int checked =
        db.sql(
                """
 select count(*)::int from gate_transit t join export_appointment e on (e.tenant_id,e.id)=(t.tenant_id,t.appointment_id)
 where e.tenant_id=? and e.terminal_id=? and t.position='AT_GATE' and t.checked_at is not null and t.gate_out_at is null
 """)
            .params(tenant, siteId)
            .query(Integer.class)
            .single();
    int berths =
        db.sql(
                "select count(*)::int from port_asset where tenant_id=? and site_id=? and kind='BERTH'")
            .params(tenant, siteId)
            .query(Integer.class)
            .single();
    int cranes =
        db.sql(
                "select count(*)::int from port_asset where tenant_id=? and site_id=? and kind='CRANE'")
            .params(tenant, siteId)
            .query(Integer.class)
            .single();
    int bookings =
        db.sql("select count(*)::int from quay_booking where tenant_id=? and site_id=?")
            .params(tenant, siteId)
            .query(Integer.class)
            .single();
    int lifts =
        db.sql(
                "select count(*)::int from quay_lift_execution where tenant_id=? and site_id=? and stage='ON_VESSEL'")
            .params(tenant, siteId)
            .query(Integer.class)
            .single();
    Double dwell =
        db.sql(
                """
 select avg(extract(epoch from out_m.occurred_at - in_m.occurred_at))
 from terminal_move out_m join lateral (
  select occurred_at from terminal_move m where m.tenant_id=out_m.tenant_id and m.container_id=out_m.container_id
  and m.kind in ('GATE_IN_YARD','STORE_DIRECT') and m.occurred_at<=out_m.occurred_at order by m.occurred_at desc limit 1
 ) in_m on true
 where out_m.tenant_id=? and out_m.site_id=? and out_m.kind='TO_BERTH'
 """)
            .params(tenant, siteId)
            .query(Double.class)
            .optional()
            .orElse(null);
    int moves24 =
        db.sql(
                "select count(*)::int from terminal_move where tenant_id=? and site_id=? and occurred_at>=now()-interval '24 hours'")
            .params(tenant, siteId)
            .query(Integer.class)
            .single();
    long handling =
        db.sql(
                "select coalesce(sum(amount_cents),0)::bigint from port_charge where tenant_id=? and site_id=? and category='HANDLING'")
            .params(tenant, siteId)
            .query(Long.class)
            .single();
    long storage =
        db.sql(
                "select coalesce(sum(amount_cents),0)::bigint from port_charge where tenant_id=? and site_id=? and category='STORAGE'")
            .params(tenant, siteId)
            .query(Long.class)
            .single();
    long waiting =
        db.sql(
                "select coalesce(sum(amount_cents),0)::bigint from port_charge where tenant_id=? and site_id=? and category='WAITING'")
            .params(tenant, siteId)
            .query(Long.class)
            .single();
    double util = cap > 0 ? Math.round((occ * 10000.0) / cap) / 100.0 : 0.0;
    double mph = Math.round((moves24 / 24.0) * 100.0) / 100.0;
    return new PortMetricsSnapshot(
        cap,
        occ,
        util,
        queued,
        checked,
        berths,
        cranes,
        bookings,
        lifts,
        dwell,
        occ,
        moves24,
        mph,
        handling,
        storage,
        waiting,
        handling + storage + waiting,
        "BRL");
  }

  @GetMapping("/manifest/{callId}")
  @Transactional(readOnly = true, timeout = 5)
  InternalManifest manifest(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam UUID siteId,
      @PathVariable UUID callId) {
    access.require(jwt, tenant, siteId, false);
    var header =
        db.sql(
                """
 select b.call_id,c.code call_code,ve.code vessel,be.code berth,cr.code crane,
 orig.code origin_terminal,coalesce(dest.code,'—') destination_terminal,b.starts_at,b.ends_at,
 case when exists(select from voyage_event v where v.tenant_id=b.tenant_id and v.call_id=b.call_id and v.kind='ARRIVE_DEST') then 'AT_DESTINATION'
      when exists(select from voyage_event v where v.tenant_id=b.tenant_id and v.call_id=b.call_id and v.kind='SAIL') then 'IN_TRANSIT'
      else 'AT_ORIGIN' end voyage_stage
 from quay_booking b join port_call c on c.tenant_id=b.tenant_id and c.id=b.call_id
 join port_asset ve on ve.tenant_id=b.tenant_id and ve.id=b.vessel_id
 join port_asset be on be.tenant_id=b.tenant_id and be.id=b.berth_id
 join port_asset cr on cr.tenant_id=b.tenant_id and cr.id=b.crane_id
 join site orig on orig.tenant_id=b.tenant_id and orig.id=b.site_id
 left join lateral (
   select d.code from quay_lift ql join export_appointment ea on ea.tenant_id=ql.tenant_id and ea.container_id=ql.container_id and ea.state='SCHEDULED'
   join site d on d.tenant_id=ea.tenant_id and d.id=ea.destination
   where ql.tenant_id=b.tenant_id and ql.call_id=b.call_id limit 1
 ) dest on true
 where b.tenant_id=? and (b.site_id=? or exists(select from voyage_event v where v.tenant_id=b.tenant_id and v.call_id=b.call_id and v.destination_site_id=?))
 and b.call_id=?
 """)
            .params(tenant, siteId, siteId, callId)
            .query(CallHeader.class)
            .optional()
            .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
    var items =
        db.sql(
                """
 select l.seq,c.id container_id,c.code,c.feet,c.tare_g,c.gross_g,cc.stage,
 ord.order_id,ord.customer,coalesce(ord.volumes,0)::int volumes,coalesce(ord.units,0)::bigint units
 from quay_lift l join port_container c on c.tenant_id=l.tenant_id and c.id=l.container_id
 join container_custody cc on cc.tenant_id=c.tenant_id and cc.container_id=c.id
 left join lateral (
   select o.id order_id,ps.name customer,count(distinct u.unit_id) volumes,coalesce(sum(pl.quantity),0) units
   from export_appointment ea join transport_load_unit u on u.tenant_id=ea.tenant_id and u.load_id=ea.load_id
   join handling_unit h on h.tenant_id=u.tenant_id and h.id=u.unit_id
   join packed_line pl on pl.tenant_id=h.tenant_id and pl.unit_id=h.id
   join sales_order o on o.tenant_id=h.tenant_id and o.id=h.order_id
   join partner p on p.tenant_id=o.tenant_id and p.id=o.customer_id
   join site ps on ps.tenant_id=p.tenant_id and ps.id=p.site_id
   where ea.tenant_id=l.tenant_id and ea.container_id=l.container_id and ea.state='SCHEDULED'
   group by o.id,ps.name limit 1
 ) ord on true
 where l.tenant_id=? and l.call_id=? order by l.seq
 """)
            .params(tenant, callId)
            .query(ManifestContainer.class)
            .list();
    int teu = items.stream().mapToInt(i -> i.feet / 20).sum();
    long tare = items.stream().mapToLong(ManifestContainer::tareG).sum();
    long gross = items.stream().mapToLong(ManifestContainer::grossG).sum();
    return new InternalManifest(
        "Manifesto interno fictício — sem valor aduaneiro ou transmissão externa",
        header.callId,
        header.callCode,
        header.vessel,
        header.berth,
        header.crane,
        header.originTerminal,
        header.destinationTerminal,
        header.startsAt,
        header.endsAt,
        header.voyageStage,
        items.size(),
        teu,
        tare,
        gross,
        items);
  }
}
