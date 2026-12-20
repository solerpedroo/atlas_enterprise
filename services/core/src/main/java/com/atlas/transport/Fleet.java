package com.atlas.transport;

import static org.springframework.http.HttpStatus.*;

import com.atlas.audit.Journal;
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
@RequestMapping("/api/v1/transport/fleet")
class Fleet {
  private final JdbcClient db;
  private final Journal journal;
  private final TransportAccess access;

  Fleet(JdbcClient db, Journal journal, TransportAccess access) {
    this.db = db;
    this.journal = journal;
    this.access = access;
  }

  enum ResourceKind {
    VEHICLE,
    DRIVER
  }

  enum VehicleClass {
    VAN,
    UTILITY,
    TRUCK
  }

  enum Ownership {
    OWN,
    CONTRACTED
  }

  enum Climate {
    AMBIENT,
    CHILLED,
    FROZEN
  }

  enum CalendarKind {
    SHIFT,
    MAINTENANCE,
    ABSENCE
  }

  record VehicleSpec(
      @NotNull Ownership ownership,
      @Min(1) @Max(5000) int widthMm,
      @Min(1) @Max(5000) int heightMm,
      @Min(1) @Max(30000) int depthMm,
      @Min(1) @Max(100000000) long payloadG,
      @NotNull Climate temperature,
      @NotNull @Min(0) @Max(100000000) Long fixedCents,
      @NotNull @Min(0) @Max(1000000) Long kmCents,
      @NotNull @Min(0) @Max(1000000) Long hourCents) {}

  record RegisterResource(
      @NotNull UUID siteId,
      @NotNull ResourceKind kind,
      @NotNull @Pattern(regexp = "[A-Z0-9_-]{1,32}") String code,
      @NotNull VehicleClass vehicleClass,
      @Valid VehicleSpec vehicle,
      @NotBlank @Size(max = 200) String reason) {}

  record FleetResource(
      UUID id,
      UUID siteId,
      String location,
      String code,
      String kind,
      String vehicleClass,
      String ownership,
      Integer widthMm,
      Integer heightMm,
      Integer depthMm,
      Long payloadG,
      Long volumeMm3,
      String temperature,
      Long fixedCents,
      Long kmCents,
      Long hourCents,
      int version,
      String availability) {}

  record CalendarEntry(
      UUID id,
      UUID resourceId,
      String kind,
      Instant startsAt,
      Instant endsAt,
      Instant breakStart,
      Instant breakEnd,
      boolean cancelled) {}

  record BookInterval(
      @NotNull UUID siteId,
      @Positive int version,
      @NotNull CalendarKind kind,
      @NotNull Instant startsAt,
      @NotNull Instant endsAt,
      Instant breakStart,
      Instant breakEnd,
      @NotBlank @Size(max = 200) String reason) {}

  record CancelInterval(
      @NotNull UUID siteId, @Positive int version, @NotBlank @Size(max = 200) String reason) {}

  private int offset(int page) {
    if (page < 0 || page > 10000) throw new ResponseStatusException(BAD_REQUEST);
    return page * 50;
  }

  private void depot(UUID tenant, UUID site) {
    if (!db.sql(
            "select active and kind in ('FACTORY','DC') from site where tenant_id=? and id=? for share")
        .params(tenant, site)
        .query(Boolean.class)
        .single()) throw new ResponseStatusException(CONFLICT);
  }

  private static final String FIELDS =
      """
 select id,site_id,location,code,kind,vehicle_class,ownership,width_mm,height_mm,depth_mm,payload_g,
 volume_mm3,temperature,fixed_cents,km_cents,hour_cents,version,
 """;
  private static final String RESOURCES =
      FIELDS
          + """
 case when exists(select from rescue_custody c join rescue_duty d using(tenant_id,review_id) where c.tenant_id=r.tenant_id and c.transferred_at is not null and r.id in (c.custodian,c.carrier)
 and not exists(select from recovery_parcel p where p.tenant_id=c.tenant_id and p.review_id=c.review_id and p.receipt is not null
 group by p.tenant_id,p.review_id having count(*)=c.packages)) then 'CUSTODY'
 when exists(select from rescue_custody c join rescue_duty d using(tenant_id,review_id) where c.tenant_id=r.tenant_id and c.transferred_at is not null and r.id in (c.custodian,c.carrier)) then 'RECOVERY'
 when exists(select from rescue_custody c join transport_trip t on t.tenant_id=c.tenant_id and t.id=c.trip_id where c.tenant_id=r.tenant_id and c.transferred_at is not null and r.id in (t.driver_id,t.vehicle_id)) then 'RECOVERY'
 when exists(select from custody_hold h where h.tenant_id=r.tenant_id and r.id in (h.vehicle_id,h.driver_id)) then 'CUSTODY'
 when exists(select from rescue_duty u where u.tenant_id=r.tenant_id and r.id in (u.vehicle_id,u.driver_id)) then 'ASSIGNED'
 when exists(select from open_incident b where b.tenant_id=r.tenant_id and b.vehicle_id=r.id and b.kind='BREAKDOWN') then 'BREAKDOWN'
 when exists(select from transport_trip t where t.tenant_id=r.tenant_id and t.state in ('DISPATCHED','IN_TRANSIT') and r.id in (t.vehicle_id,t.driver_id)) then 'ASSIGNED'
 when exists(select from fleet_assignment a where a.tenant_id=r.tenant_id and a.resource_id=r.id
 and a.starts_at<=now() and a.ends_at>now()) then 'ASSIGNED' else r.availability end availability
 from fleet_status r where tenant_id=? and site_id=?
 """;

  // Half-open windows. A continuous assignment cannot bridge two separate shifts.
  private static final String WINDOW =
      FIELDS
          + """
 case when r.availability='INACTIVE' then 'INACTIVE'
 when exists(select from rescue_custody c join rescue_duty d using(tenant_id,review_id) where c.tenant_id=r.tenant_id and c.transferred_at is not null and r.id in (c.custodian,c.carrier)
 and not exists(select from recovery_parcel p where p.tenant_id=c.tenant_id and p.review_id=c.review_id and p.receipt is not null
 group by p.tenant_id,p.review_id having count(*)=c.packages)) then 'CUSTODY'
 when exists(select from rescue_custody c join rescue_duty d using(tenant_id,review_id) where c.tenant_id=r.tenant_id and c.transferred_at is not null and r.id in (c.custodian,c.carrier)) then 'RECOVERY'
 when exists(select from rescue_custody c join transport_trip t on t.tenant_id=c.tenant_id and t.id=c.trip_id where c.tenant_id=r.tenant_id and c.transferred_at is not null and r.id in (t.driver_id,t.vehicle_id)) then 'RECOVERY'
 when exists(select from custody_hold h where h.tenant_id=r.tenant_id and r.id in (h.vehicle_id,h.driver_id)) then 'CUSTODY'
 when exists(select from rescue_duty u where u.tenant_id=r.tenant_id and r.id in (u.vehicle_id,u.driver_id)) then 'ASSIGNED'
 when exists(select from open_incident b where b.tenant_id=r.tenant_id and b.vehicle_id=r.id and b.kind='BREAKDOWN') then 'BREAKDOWN'
 when exists(select from fleet_calendar c where c.tenant_id=r.tenant_id and c.resource_id=r.id
   and not c.cancelled and c.kind in ('MAINTENANCE','ABSENCE')
   and c.starts_at<w.finish and c.ends_at>w.begin_at)
   then case when r.kind='VEHICLE' then 'MAINTENANCE' else 'ABSENCE' end
 when exists(select from fleet_assignment a where a.tenant_id=r.tenant_id and a.resource_id=r.id
   and a.starts_at<w.finish and a.ends_at>w.begin_at) then 'ASSIGNED'
 when r.kind='VEHICLE' then 'AVAILABLE'
 when not exists(select from fleet_calendar c where c.tenant_id=r.tenant_id and c.resource_id=r.id
   and not c.cancelled and c.kind='SHIFT' and c.starts_at<=w.begin_at and c.ends_at>=w.finish)
   then 'OFF_SHIFT'
 when exists(select from fleet_calendar c where c.tenant_id=r.tenant_id and c.resource_id=r.id
   and not c.cancelled and c.kind='SHIFT' and c.break_start<w.finish and c.break_end>w.begin_at)
   then 'BREAK'
 else 'AVAILABLE' end availability
 from fleet_status r cross join (values (?::timestamptz,?::timestamptz)) w(begin_at,finish)
 where tenant_id=? and site_id=?
 """;
  private static final String CALENDAR =
      """
 select id,resource_id,kind,starts_at,ends_at,break_start,break_end,cancelled
 from fleet_calendar where tenant_id=? and site_id=? and resource_id=?
 """;

  private FleetResource resource(UUID tenant, UUID site, UUID id) {
    return db.sql(RESOURCES + " and id=?")
        .params(tenant, site, id)
        .query(FleetResource.class)
        .optional()
        .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
  }

  @GetMapping
  List<FleetResource> list(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam UUID siteId,
      @RequestParam ResourceKind kind,
      @RequestParam(required = false) Instant startsAt,
      @RequestParam(required = false) Instant endsAt,
      @RequestParam(defaultValue = "0") int page) {
    access.require(jwt, tenant, siteId, false);
    String order = " and kind=? order by code limit 50 offset ?";
    if (startsAt != null || endsAt != null) {
      if (startsAt == null
          || endsAt == null
          || !startsAt.isBefore(endsAt)
          || !validTime(startsAt)
          || !validTime(endsAt)
          || Duration.between(startsAt, endsAt).compareTo(Duration.ofDays(1)) > 0)
        throw new ResponseStatusException(BAD_REQUEST);
      return db.sql(WINDOW + order)
          .params(utc(startsAt), utc(endsAt), tenant, siteId, kind.name(), offset(page))
          .query(FleetResource.class)
          .list();
    }
    return db.sql(RESOURCES + order)
        .params(tenant, siteId, kind.name(), offset(page))
        .query(FleetResource.class)
        .list();
  }

  @GetMapping("/{id}/calendar")
  List<CalendarEntry> calendar(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @PathVariable UUID id,
      @RequestParam UUID siteId,
      @RequestParam(defaultValue = "0") int page) {
    access.require(jwt, tenant, siteId, false);
    resource(tenant, siteId, id);
    return db.sql(CALENDAR + " order by starts_at desc,id limit 50 offset ?")
        .params(tenant, siteId, id, offset(page))
        .query(CalendarEntry.class)
        .list();
  }

  private void event(
      UUID tenant, UUID key, UUID site, UUID resource, int version, String action, UUID entry) {
    db.sql(
            """
 insert into domain_outbox(tenant_id,aggregate_id,aggregate_version,event_type,correlation_id,causation_id,payload)
 values(?,?,?,?,current_setting('atlas.correlation_id')::uuid,?,jsonb_build_object('siteId',?::uuid,'entryId',?::uuid))
 """)
        .params(tenant, resource, version, action, key, site, entry)
        .update();
  }

  @PostMapping
  Journal.Receipt register(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @Valid @RequestBody RegisterResource r) {
    var actor = access.require(jwt, tenant, r.siteId, true);
    var v = r.vehicle;
    if ((r.kind == ResourceKind.VEHICLE) != (v != null))
      throw new ResponseStatusException(UNPROCESSABLE_ENTITY);
    return journal.run(
        tenant,
        actor,
        key,
        "FleetRegistered",
        r.reason,
        r,
        () -> {
          depot(tenant, r.siteId);
          UUID id =
              v == null
                  ? db.sql(
                          "insert into fleet_resource(tenant_id,site_id,kind,code,vehicle_class) values(?,?,?,?,?) returning id")
                      .params(tenant, r.siteId, r.kind.name(), r.code, r.vehicleClass.name())
                      .query(UUID.class)
                      .single()
                  : db.sql(
                          """
 insert into fleet_resource(tenant_id,site_id,kind,code,vehicle_class,ownership,width_mm,height_mm,depth_mm,payload_g,
 temperature,fixed_cents,km_cents,hour_cents) values(?,?,?,?,?,?,?,?,?,?,?,?,?,?) returning id
 """)
                      .params(
                          tenant,
                          r.siteId,
                          r.kind.name(),
                          r.code,
                          r.vehicleClass.name(),
                          v.ownership.name(),
                          v.widthMm,
                          v.heightMm,
                          v.depthMm,
                          v.payloadG,
                          v.temperature.name(),
                          v.fixedCents,
                          v.kmCents,
                          v.hourCents)
                      .query(UUID.class)
                      .single();
          event(tenant, key, r.siteId, id, 1, "FleetRegistered", null);
          return new Journal.Change(id, null, resource(tenant, r.siteId, id));
        });
  }

  private FleetResource lock(UUID tenant, UUID site, UUID id, int version) {
    depot(tenant, site);
    int current =
        db.sql(
                "select version from fleet_resource where tenant_id=? and site_id=? and id=? for update")
            .params(tenant, site, id)
            .query(Integer.class)
            .optional()
            .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
    if (current != version) throw new ResponseStatusException(CONFLICT);
    return resource(tenant, site, id);
  }

  private Journal.Change changed(
      UUID tenant, UUID key, FleetResource before, UUID entry, String action) {
    db.sql("update fleet_resource set version=version+1 where tenant_id=? and id=?")
        .params(tenant, before.id)
        .update();
    event(tenant, key, before.siteId, before.id, before.version + 1, action, entry);
    return new Journal.Change(entry, before, resource(tenant, before.siteId, before.id));
  }

  private Instant now() {
    return db.sql("select clock_timestamp()").query(Instant.class).single();
  }

  private static OffsetDateTime utc(Instant t) {
    return t == null ? null : t.atOffset(ZoneOffset.UTC);
  }

  // Reject timestamps that would be rounded at a PostgreSQL interval boundary.
  private static final Instant END_OF_RANGE = Instant.parse("+10000-01-01T00:00:00Z");

  static boolean validTime(Instant time) {
    return time.getNano() % 1000 == 0
        && !time.isBefore(Instant.EPOCH)
        && time.isBefore(END_OF_RANGE);
  }

  @PostMapping("/{id}/calendar")
  Journal.Receipt book(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @PathVariable UUID id,
      @Valid @RequestBody BookInterval r) {
    var actor = access.require(jwt, tenant, r.siteId, true);
    return journal.run(
        tenant,
        actor,
        key,
        "FleetIntervalBooked",
        r.reason,
        List.of(id, r),
        () -> {
          var old = lock(tenant, r.siteId, id, r.version);
          var at = now();
          boolean pause = r.breakStart != null || r.breakEnd != null;
          if (old.kind.equals("VEHICLE") != (r.kind == CalendarKind.MAINTENANCE)
              || !validTime(r.startsAt)
              || !validTime(r.endsAt)
              || !r.startsAt.isBefore(r.endsAt)
              || !r.endsAt.isAfter(at)
              || r.startsAt.isBefore(at.minus(Duration.ofDays(1)))
              || r.endsAt.isAfter(at.plus(Duration.ofDays(366)))
              || Duration.between(r.startsAt, r.endsAt)
                      .compareTo(Duration.ofDays(r.kind == CalendarKind.SHIFT ? 1 : 365))
                  > 0
              || pause
                  && (r.kind != CalendarKind.SHIFT
                      || r.breakStart == null
                      || r.breakEnd == null
                      || !validTime(r.breakStart)
                      || !validTime(r.breakEnd)
                      || !r.startsAt.isBefore(r.breakStart)
                      || !r.breakStart.isBefore(r.breakEnd)
                      || !r.breakEnd.isBefore(r.endsAt)))
            throw new ResponseStatusException(UNPROCESSABLE_ENTITY);
          UUID entry =
              db.sql(
                      """
 insert into fleet_calendar(tenant_id,site_id,resource_id,kind,starts_at,ends_at,break_start,break_end)
 values(?,?,?,?,?,?,?,?) returning id
 """)
                  .params(
                      tenant,
                      r.siteId,
                      id,
                      r.kind.name(),
                      utc(r.startsAt),
                      utc(r.endsAt),
                      utc(r.breakStart),
                      utc(r.breakEnd))
                  .query(UUID.class)
                  .single();
          return changed(tenant, key, old, entry, "FleetIntervalBooked");
        });
  }

  @PostMapping("/{id}/calendar/{entry}/cancel")
  Journal.Receipt cancel(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @PathVariable UUID id,
      @PathVariable UUID entry,
      @Valid @RequestBody CancelInterval r) {
    var actor = access.require(jwt, tenant, r.siteId, true);
    return journal.run(
        tenant,
        actor,
        key,
        "FleetIntervalCancelled",
        r.reason,
        List.of(id, entry, r),
        () -> {
          var old = lock(tenant, r.siteId, id, r.version);
          if (db.sql(
                      "update fleet_calendar set cancelled=true where tenant_id=? and resource_id=? and id=? and not cancelled and starts_at>clock_timestamp()")
                  .params(tenant, id, entry)
                  .update()
              != 1) throw new ResponseStatusException(CONFLICT);
          return changed(tenant, key, old, entry, "FleetIntervalCancelled");
        });
  }
}
