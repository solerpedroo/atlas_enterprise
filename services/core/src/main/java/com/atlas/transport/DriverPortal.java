package com.atlas.transport;

import static org.springframework.http.HttpStatus.*;

import com.atlas.audit.Journal;
import com.atlas.identity.Access;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.time.Instant;
import java.util.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.transaction.annotation.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/driver/trips")
class DriverPortal {
  private final JdbcClient db;
  private final Journal journal;
  private final Access access;
  private final TripExecution execution;

  DriverPortal(JdbcClient db, Journal journal, Access access, TripExecution execution) {
    this.execution = execution;
    this.db = db;
    this.journal = journal;
    this.access = access;
  }

  record DriverTrip(
      UUID id,
      String base,
      String zone,
      String vehicle,
      String driver,
      Instant startsAt,
      Instant endsAt,
      Instant dispatchedAt,
      String state,
      int version,
      int packages,
      long grossG,
      String container) {}

  record DriverStop(
      int seq,
      String siteCode,
      String name,
      String kind,
      Instant serviceAt,
      Instant endsAt,
      String state,
      int packages) {}

  record DriverNote(UUID id, String kind, String reason, Instant occurredAt, boolean resolved) {}

  record DriverDetail(
      DriverTrip trip,
      List<DriverStop> stops,
      List<DriverNote> reports,
      TripExecution.Execution execution) {}

  enum DriverAction {
    CUSTODY,
    DELAY,
    ROAD_CLOSED,
    BREAKDOWN
  }

  record DriverCommand(
      @Positive int version,
      @NotNull DriverAction kind,
      @NotBlank @Size(max = 200) String reason) {}

  private static final String LIST =
      """
 select t.id,s.code base,s.zone,v.code vehicle,d.code driver,t.starts_at,b.ends_at,t.dispatched_at,t.state,t.version,
 m.packages,coalesce(c.gross_g,m.gross_g) gross_g,c.code container from driver_account a
 join transport_trip t on a.tenant_id=t.tenant_id and a.driver_id=t.driver_id
 join route_run r on r.tenant_id=t.tenant_id and r.id=t.run_id
 left join export_appointment e on e.tenant_id=r.tenant_id and e.id=r.appointment_id
 left join port_container c on c.tenant_id=e.tenant_id and c.id=e.container_id
 join trip_schedule b on b.tenant_id=t.tenant_id and b.id=t.id
 join fleet_resource v on v.tenant_id=t.tenant_id and v.id=t.vehicle_id
 join fleet_resource d on d.tenant_id=t.tenant_id and d.id=t.driver_id and d.kind='DRIVER'
 join site s on s.tenant_id=t.tenant_id and s.id=t.site_id
 cross join lateral (select count(*)::int packages,sum(h.gross_g)::bigint gross_g
 from transport_load_unit u join handling_unit h on h.tenant_id=u.tenant_id and h.id=u.unit_id
 where u.tenant_id=t.tenant_id and u.load_id=t.load_id) m
 where a.tenant_id=? and a.subject=? and t.state in ('APPROVED','DISPATCHED','IN_TRANSIT','COMPLETED','FAILED')
 """;

  private UUID actor(Jwt jwt, UUID tenant) {
    if (!"DRIVER".equals(access.context(jwt, tenant).role()))
      throw new ResponseStatusException(FORBIDDEN);
    return UUID.fromString(jwt.getSubject());
  }

  private DriverTrip own(UUID tenant, UUID subject, UUID id, boolean lock) {
    return db.sql(LIST + " and t.id=?" + (lock ? " for update of t" : ""))
        .params(tenant, subject, id)
        .query(DriverTrip.class)
        .optional()
        .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
  }

  @GetMapping
  List<DriverTrip> myTrips(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam(defaultValue = "0") int page) {
    var subject = actor(jwt, tenant);
    if (page < 0 || page > 10000) throw new ResponseStatusException(BAD_REQUEST);
    return db.sql(
            LIST
                + " order by t.state in ('DISPATCHED','IN_TRANSIT','FAILED') desc,t.state='COMPLETED',case when t.state='COMPLETED' then t.starts_at end desc,t.starts_at,t.id limit 20 offset ?")
        .params(tenant, subject, page * 20)
        .query(DriverTrip.class)
        .list();
  }

  @GetMapping("/{id}")
  @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ, timeout = 8)
  DriverDetail myTrip(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @PathVariable UUID id) {
    var trip = own(tenant, actor(jwt, tenant), id, false);
    var stops =
        db.sql(
                """
 select p.seq,p.site_code,s.name,p.kind,p.service_at,p.ends_at,p.state,
 (select count(*)::int from dock_check k where k.tenant_id=p.tenant_id and k.visit_id=p.visit_id) packages
 from scheduled_stop p join site s on s.tenant_id=p.tenant_id and s.code=p.site_code
 where p.tenant_id=? and p.trip_id=? order by p.seq
 """)
            .params(tenant, id)
            .query(DriverStop.class)
            .list();
    return new DriverDetail(trip, stops, notes(db, tenant, id), execution.read(tenant, id));
  }

  static List<DriverNote> notes(JdbcClient db, UUID tenant, UUID id) {
    return db.sql(
            """
 select * from (select r.id,r.kind,r.reason,r.occurred_at,(r.kind<>'CUSTODY' and not exists(
 select from open_incident a where a.tenant_id=r.tenant_id and a.id=r.id)) resolved
 from driver_report r where r.tenant_id=? and r.trip_id=?
 order by kind='CUSTODY' desc, resolved, kind='BREAKDOWN' desc,occurred_at desc,id limit 50) n order by occurred_at desc,id
 """)
        .params(tenant, id)
        .query(DriverNote.class)
        .list();
  }

  @PostMapping("/{id}/reports")
  @Transactional(timeout = 10)
  Journal.Receipt reportTrip(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @PathVariable UUID id,
      @Valid @RequestBody DriverCommand r) {
    var actor = actor(jwt, tenant);
    return journal.run(
        tenant,
        actor,
        key,
        "DriverReported",
        r.reason,
        List.of(id, r),
        () -> {
          var trip = own(tenant, actor, id, true);
          if (!Set.of("DISPATCHED", "IN_TRANSIT").contains(trip.state) || trip.version != r.version)
            throw new ResponseStatusException(CONFLICT);
          var note =
              db.sql(
                      """
 insert into driver_report(tenant_id,trip_id,actor,driver_id,vehicle_id,trip_version,kind,reason)
 select tenant_id,id,?,driver_id,vehicle_id,version,?,? from transport_trip where tenant_id=? and id=? returning id
 """)
                  .params(actor, r.kind.name(), r.reason.trim(), tenant, id)
                  .query(UUID.class)
                  .single();
          db.sql(
                  """
 insert into domain_outbox(tenant_id,aggregate_id,aggregate_version,event_type,correlation_id,causation_id,payload)
 select tenant_id,?,1,'DriverReported',current_setting('atlas.correlation_id')::uuid,?,
 jsonb_build_object('siteId',site_id,'tripId',id,'kind',?::text) from transport_trip where tenant_id=? and id=?
 """)
              .params(note, key, r.kind.name(), tenant, id)
              .update();
          return new Journal.Change(note, null, Map.of("tripId", id, "kind", r.kind));
        });
  }

  @PostMapping("/{id}/execution")
  @Transactional(timeout = 12)
  Journal.Receipt executeTrip(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @PathVariable UUID id,
      @Valid @RequestBody TripExecution.Command c) {
    var actor = actor(jwt, tenant);
    return journal.run(
        tenant,
        actor,
        key,
        "TripExecuted",
        c.reason(),
        List.of(id, c),
        () -> execution.apply(tenant, actor, key, own(tenant, actor, id, true), c));
  }
}
