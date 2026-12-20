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
import org.springframework.transaction.annotation.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/transport")
class TransportPerformance {
  private final JdbcClient db;
  private final TransportAccess access;
  private final Journal journal;

  TransportPerformance(JdbcClient db, TransportAccess access, Journal journal) {
    this.db = db;
    this.access = access;
    this.journal = journal;
  }

  enum ExpenseKind {
    FREIGHT,
    FUEL,
    TOLL,
    PARKING,
    OTHER
  }

  record ExpenseCommand(
      @NotNull UUID siteId,
      @NotNull ExpenseKind category,
      @NotBlank @Pattern(regexp = "EXP-[A-Z0-9-]{4,56}") String document,
      @Min(1) @Max(1_000_000_000) long amountCents,
      @NotBlank @Size(max = 200) String reason) {}

  record TripExpense(
      UUID id,
      UUID tripId,
      String category,
      String document,
      long amountCents,
      String currency,
      String reason,
      Instant recordedAt) {}

  record PerformancePeriod(
      Instant startsAt, Instant asOf, LocalDate firstDay, LocalDate today, String zone) {}

  record JourneyTotals(
      long journeys,
      long deliveries,
      long late,
      long meters,
      long emptyMeters,
      long grossG,
      long payloadG,
      long volumeMm3,
      long capacityMm3,
      long documents,
      long reportedJourneys,
      long reportedDeliveries,
      long amountCents,
      long missing) {}

  record ServiceTotals(
      long due,
      long onTime,
      long overdue,
      long partial,
      long failures,
      long available,
      long vehicles) {}

  record TransportIndicators(
      PerformancePeriod period, JourneyTotals journeys, ServiceTotals service) {}

  private String state(UUID tenant, UUID site, UUID id) {
    return db.sql("select state from transport_trip where tenant_id=? and site_id=? and id=?")
        .params(tenant, site, id)
        .query(String.class)
        .optional()
        .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
  }

  @PostMapping("/trips/{id}/expenses")
  @Transactional(timeout = 10)
  Journal.Receipt postTripExpense(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @PathVariable UUID id,
      @Valid @RequestBody ExpenseCommand c) {
    var actor = access.require(jwt, tenant, c.siteId, true);
    return journal.run(
        tenant,
        actor,
        key,
        "TripExpenseRecorded",
        c.reason,
        List.of(id, c),
        () -> {
          if (!state(tenant, c.siteId, id).equals("COMPLETED"))
            throw new ResponseStatusException(CONFLICT);
          var expense =
              db.sql(
                      """
        insert into trip_expense(tenant_id,trip_id,actor,category,document,amount_cents,reason)
        values(?,?,?,?,?,?,?) returning id,trip_id,category,document,amount_cents,currency,reason,recorded_at
        """)
                  .params(
                      tenant,
                      id,
                      actor,
                      c.category.name(),
                      c.document,
                      c.amountCents,
                      c.reason.trim())
                  .query(TripExpense.class)
                  .single();
          db.sql(
                  """
        insert into domain_outbox(tenant_id,aggregate_id,aggregate_version,event_type,correlation_id,causation_id,payload)
        select tenant_id,id,1,'TripExpenseRecorded',current_setting('atlas.correlation_id')::uuid,?,
        jsonb_build_object('siteId',?::uuid,'tripId',trip_id,'category',category,'amountCents',amount_cents,'currency',currency)
        from trip_expense where tenant_id=? and id=?
        """)
              .params(key, c.siteId, tenant, expense.id)
              .update();
          return new Journal.Change(expense.id, null, expense);
        });
  }

  @GetMapping("/trips/{id}/expenses")
  List<TripExpense> tripExpenses(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @PathVariable UUID id,
      @RequestParam UUID siteId,
      @RequestParam(defaultValue = "0") int page) {
    access.require(jwt, tenant, siteId, false);
    state(tenant, siteId, id);
    if (page < 0 || page > 10000) throw new ResponseStatusException(BAD_REQUEST);
    return db.sql(
            """
      select id,trip_id,category,document,amount_cents,currency,reason,recorded_at
      from trip_expense where tenant_id=? and trip_id=? order by recorded_at desc,id limit 50 offset ?
      """)
        .params(tenant, id, 50 * page)
        .query(TripExpense.class)
        .list();
  }

  @GetMapping("/performance")
  @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ, timeout = 12)
  TransportIndicators transportIndicators(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam UUID siteId,
      @RequestParam(defaultValue = "7") int days) {
    access.require(jwt, tenant, siteId, false);
    if (days < 1 || days > 90) throw new ResponseStatusException(BAD_REQUEST);
    var period =
        db.sql(
                """
      select ((d-?::int)::timestamp at time zone zone) starts_at,now() as_of,d-?::int first_day,d today,zone
      from (select (now() at time zone zone)::date d,zone from site where tenant_id=? and id=? and kind in ('DC','FACTORY')) s
      """)
            .params(days - 1, days - 1, tenant, siteId)
            .query(PerformancePeriod.class)
            .optional()
            .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
    var totals =
        db.sql(
                """
      select count(*) journeys,coalesce(sum(deliveries),0) deliveries,coalesce(sum(late),0) late,
      coalesce(sum(meters),0) meters,coalesce(sum(empty_meters),0) empty_meters,
      coalesce(sum(gross_g),0) gross_g,coalesce(sum(payload_g),0) payload_g,coalesce(sum(volume_mm3),0) volume_mm3,
      coalesce(sum(capacity_mm3),0) capacity_mm3,coalesce(sum(documents),0) documents,
      count(*) filter(where documents>0) reported_journeys,coalesce(sum(deliveries) filter(where documents>0),0) reported_deliveries,
      coalesce(sum(amount_cents),0) amount_cents,coalesce(sum(missing),0) missing
      from completed_journey where tenant_id=? and site_id=? and completed_at between ? and now()
      """)
            .params(tenant, siteId, java.sql.Timestamp.from(period.startsAt))
            .query(JourneyTotals.class)
            .single();
    if (totals.missing > 0) throw new ResponseStatusException(CONFLICT);
    return new TransportIndicators(period, totals, serviceTotals(db, tenant, siteId, period));
  }

  static ServiceTotals serviceTotals(
      JdbcClient db, UUID tenant, UUID siteId, PerformancePeriod period) {
    return db.sql(
            """
      with orders as (
        select count(*) filter(where o.promised_on>=:first) due,
         count(*) filter(where o.promised_on>=:first and o.stage='DELIVERED' and exists(
           select from domain_outbox e where e.tenant_id=o.tenant_id and e.aggregate_id=o.id and e.event_type='OrderDelivered'
           and (e.occurred_at at time zone :zone)::date<=o.promised_on)) on_time,
         count(*) filter(where o.stage<>'DELIVERED') overdue,
         count(*) filter(where o.stage='PARTIALLY_DELIVERED') partial
        from sales_order o where o.tenant_id=:tenant and o.site_id=:site and o.mode='DOMESTIC' and o.confirmed_at is not null
         and o.stage<>'CANCELLED' and o.promised_on<:today
      ), failures as (
        select count(*) failures from trip_execution e join transport_trip t on t.tenant_id=e.tenant_id and t.id=e.trip_id
        where e.tenant_id=:tenant and t.site_id=:site and e.action='FAIL' and e.occurred_at between :start and now()
      ), fleet as (
        select count(*) vehicles,count(*) filter(where v.availability='AVAILABLE'
          and not exists(select from open_incident b where b.tenant_id=v.tenant_id and b.vehicle_id=v.id and b.kind='BREAKDOWN')
          and not exists(select from transport_trip t where t.tenant_id=v.tenant_id and t.vehicle_id=v.id and t.state in ('DISPATCHED','IN_TRANSIT'))
          and not exists(select from custody_hold h where h.tenant_id=v.tenant_id and h.vehicle_id=v.id)
          and not exists(select from rescue_duty u where u.tenant_id=v.tenant_id and u.vehicle_id=v.id)
          and not exists(select from fleet_assignment a where a.tenant_id=v.tenant_id and a.resource_id=v.id and a.starts_at<=now() and a.ends_at>now())
         ) available from fleet_status v where v.tenant_id=:tenant and v.site_id=:site and v.kind='VEHICLE'
      )
      select due,on_time,overdue,partial,failures.failures,available,vehicles from orders cross join failures cross join fleet
      """)
        .param("tenant", tenant)
        .param("site", siteId)
        .param("first", period.firstDay)
        .param("today", period.today)
        .param("zone", period.zone)
        .param("start", java.sql.Timestamp.from(period.startsAt))
        .query(ServiceTotals.class)
        .single();
  }
}
