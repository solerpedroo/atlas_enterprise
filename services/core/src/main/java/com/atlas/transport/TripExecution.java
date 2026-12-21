package com.atlas.transport;

import static org.springframework.http.HttpStatus.*;

import com.atlas.audit.Journal;
import jakarta.validation.constraints.*;
import java.sql.Timestamp;
import java.time.*;
import java.util.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

@Service
class TripExecution {
  private final JdbcClient db;

  TripExecution(JdbcClient db) {
    this.db = db;
  }

  enum Action {
    DEPART,
    ARRIVE,
    SERVICE,
    FAIL,
    DELIVER,
    COMPLETE
  }

  record Command(
      @Positive int version,
      @NotNull Action action,
      @Min(1) @Max(128) Integer seq,
      @NotBlank @Size(max = 200) String reason,
      @Pattern(regexp = "POD-[A-Z0-9-]{4,60}") String proof,
      @NotNull @Size(max = 500) List<@NotNull UUID> units) {}

  record Milestone(
      UUID id,
      int version,
      Integer seq,
      String action,
      String reason,
      String proof,
      Instant occurredAt,
      int packages) {}

  record Parcel(int seq, UUID unitId, long grossG, boolean partial, UUID receipt) {}

  record FailureNotice(
      String reason,
      Instant recordedAt,
      int skipped,
      int retained,
      Instant transferredAt,
      String reliefVehicle,
      int outstanding) {}

  record Execution(List<Milestone> history, List<Parcel> parcels, FailureNotice failure) {}

  record Stop(
      int seq,
      String state,
      Instant arrivalAt,
      Instant serviceAt,
      Instant endsAt,
      Instant previousEnd,
      UUID orderId) {}

  record Receipt(UUID id, Instant occurredAt) {}

  Execution read(UUID tenant, UUID trip) {
    var events =
        db.sql(
                """
      select e.id,e.trip_version version,e.seq,e.action,e.reason,e.proof,e.occurred_at,
      (select count(*)::int from delivery_unit u where u.tenant_id=e.tenant_id and u.execution_id=e.id) packages
      from trip_execution e where tenant_id=? and trip_id=? order by trip_version desc limit 100
      """)
            .params(tenant, trip)
            .query(Milestone.class)
            .list();
    var units =
        db.sql(
                """
      select s.seq,u.unit_id,h.gross_g,o.partial,coalesce(d.execution_id,d.recovery_id) receipt from transport_trip t
      join trip_stop s on s.tenant_id=t.tenant_id and s.trip_id=t.id and s.kind='DROPOFF'
      join transport_load_unit u on u.tenant_id=t.tenant_id and u.load_id=t.load_id and u.visit_id=s.visit_id
      join handling_unit h on h.tenant_id=t.tenant_id and h.id=u.unit_id
      join sales_order o on o.tenant_id=h.tenant_id and o.id=h.order_id
      left join delivery_unit d on d.tenant_id=u.tenant_id and d.unit_id=u.unit_id
      where t.tenant_id=? and t.id=? order by s.seq,u.unit_id
      """)
            .params(tenant, trip)
            .query(Parcel.class)
            .list();
    var failure =
        db.sql(
                """
            select f.reason,f.recorded_at,cardinality(f.skipped) skipped,cardinality(f.retained) retained,c.transferred_at,v.code relief_vehicle,
            (select count(*)::int from unnest(f.retained) h(unit_id) where not exists(
            select from delivery_unit du where du.tenant_id=f.tenant_id and du.unit_id=h.unit_id)) outstanding
            from trip_failure f left join rescue_custody c on c.tenant_id=f.tenant_id and c.trip_id=f.trip_id and c.transferred_at is not null
            left join fleet_resource v on v.tenant_id=c.tenant_id and v.id=c.carrier where f.tenant_id=? and f.trip_id=?
            """)
            .params(tenant, trip)
            .query(FailureNotice.class)
            .optional();
    return new Execution(events, units, failure.orElse(null));
  }

  static void require(boolean ok) {
    if (!ok) throw new ResponseStatusException(CONFLICT);
  }

  static void validate(Command c) {
    boolean stop = c.action != Action.DEPART && c.action != Action.COMPLETE;
    boolean delivery = c.action == Action.DELIVER;
    if (stop != (c.seq != null)
        || delivery != (c.proof != null)
        || delivery != !c.units.isEmpty()
        || new HashSet<>(c.units).size() != c.units.size())
      throw new ResponseStatusException(BAD_REQUEST);
  }

  private Optional<Stop> next(UUID tenant, UUID trip) {
    return db.sql(
            """
    select s.seq,s.state,s.arrival_at,s.service_at,s.ends_at,p.ends_at previous_end,v.order_id
    from scheduled_stop s join scheduled_stop p on p.tenant_id=s.tenant_id and p.trip_id=s.trip_id and p.seq=s.seq-1
    join dock_visit v on s.tenant_id=v.tenant_id and v.id=s.visit_id
    where s.tenant_id=? and s.trip_id=? and s.kind='DROPOFF' and s.state<>'DELIVERED'
    order by s.seq limit 1
    """)
        .params(tenant, trip)
        .query(Stop.class)
        .optional();
  }

  private void checkCalendar(UUID tenant, UUID trip, Instant now) {
    var instant = Timestamp.from(now);
    require(
        db.sql(
                """
      select exists(select from transport_trip t join route_pair p on p.tenant_id=t.tenant_id and p.run_id=t.run_id and p.vehicle_id=t.vehicle_id
      join fleet_calendar w on w.tenant_id=t.tenant_id and w.id=p.shift_id
      where t.tenant_id=? and t.id=? and not w.cancelled and w.starts_at<=? and w.ends_at>?
      and (w.break_start is null or w.break_start>? or w.break_end<=?)
      and not exists(select from fleet_calendar c where c.tenant_id=t.tenant_id and c.resource_id in (t.driver_id,t.vehicle_id)
      and not c.cancelled and c.kind in ('MAINTENANCE','ABSENCE') and c.starts_at<=? and c.ends_at>?))
      """)
            .params(tenant, trip, instant, instant, instant, instant, instant, instant)
            .query(Boolean.class)
            .single());
  }

  private void open(UUID tenant, UUID trip, int seq, Instant now) {
    var instant = Timestamp.from(now);
    require(
        db.sql(
                """
      select exists(select from trip_stop p join site s on s.tenant_id=p.tenant_id and s.code=p.site_code
      join route_visit v on v.tenant_id=p.tenant_id and v.run_id=p.run_id and v.visit_id=p.visit_id
      join route_run r on r.tenant_id=p.tenant_id and r.id=p.run_id
      join domain_outbox q on q.tenant_id=r.tenant_id and q.event_id=r.request_event
      cross join lateral jsonb_array_elements((q.payload->>'snapshot')::jsonb#>'{graph,nodes}') n
      where p.tenant_id=? and p.trip_id=? and p.seq=? and s.active and n->>'code'=s.code
      and abs(st_x(s.coordinates)-(n->>'lon')::float8)<1e-7 and abs(st_y(s.coordinates)-(n->>'lat')::float8)<1e-7
      and (?::timestamptz at time zone s.zone)::date=v.delivery_day
      and position(extract(isodow from v.delivery_day)::int::text in s.weekdays)>0
      and (?::timestamptz at time zone s.zone)::time>=s.opens and (?::timestamptz at time zone s.zone)::time<s.closes
      for share of s)
      """)
            .params(tenant, trip, seq, instant, instant, instant)
            .query(Boolean.class)
            .single());
  }

  static void checkStep(Stop s, Action action, Instant previous, Instant now) {
    require(!now.isBefore(previous));
    switch (action) {
      case ARRIVE -> {
        require(s.state.equals("PENDING") || s.state.equals("FAILED"));
        if (s.state.equals("PENDING"))
          require(!now.isBefore(previous.plus(Duration.between(s.previousEnd, s.arrivalAt))));
      }
      case SERVICE -> require(s.state.equals("ARRIVED") && !now.isBefore(s.serviceAt));
      case DELIVER -> require(s.state.equals("SERVICING"));
      case FAIL -> require(Set.of("ARRIVED", "SERVICING").contains(s.state));
      default -> throw new ResponseStatusException(CONFLICT);
    }
  }

  // The caller holds the owner's trip row lock inside Journal.run.
  Journal.Change apply(UUID tenant, UUID actor, UUID key, DriverPortal.DriverTrip trip, Command c) {
    validate(c);
    var id = trip.id();
    require(
        c.version == trip.version()
            && trip.state().equals(c.action == Action.DEPART ? "DISPATCHED" : "IN_TRANSIT"));
    require(trip.container() == null || c.action == Action.DEPART);
    var stop = next(tenant, id);
    Instant now = db.sql("select clock_timestamp()").query(Instant.class).single();
    checkCalendar(tenant, id, now);
    var previous =
        db.sql(
                "select occurred_at from trip_execution where tenant_id=? and trip_id=? and trip_version=?")
            .params(tenant, id, c.version)
            .query(Instant.class)
            .optional()
            .orElse(trip.dispatchedAt());
    if (c.action == Action.DEPART) {
      require(stop.isPresent() && !now.isBefore(stop.get().previousEnd));
    } else if (c.action == Action.COMPLETE) {
      require(stop.isEmpty());
      var last =
          db.sql("select max(ends_at) from scheduled_stop where tenant_id=? and trip_id=?")
              .params(tenant, id)
              .query(Instant.class)
              .single();
      require(!now.isBefore(previous.plus(Duration.between(last, trip.endsAt()))));
    } else {
      require(stop.isPresent() && stop.get().seq == c.seq);
      var s = stop.get();
      checkStep(s, c.action, previous, now);
      if (c.action == Action.SERVICE || c.action == Action.DELIVER) open(tenant, id, s.seq, now);
      if (c.action == Action.DELIVER) {
        var started =
            db.sql(
                    "select max(occurred_at) from trip_execution where tenant_id=? and trip_id=? and seq=? and action='SERVICE'")
                .params(tenant, id, c.seq)
                .query(Instant.class)
                .single();
        require(!now.isBefore(started.plus(Duration.between(s.serviceAt, s.endsAt))));
      }
    }
    var receipt =
        db.sql(
                """
      insert into trip_execution(tenant_id,trip_id,trip_version,actor,seq,action,reason,proof)
      values(?,?,?,?,?,?,?,?) returning id,occurred_at
      """)
            .params(
                tenant, id, c.version + 1, actor, c.seq, c.action.name(), c.reason.trim(), c.proof)
            .query(Receipt.class)
            .single();
    String state = c.action == Action.COMPLETE ? "COMPLETED" : "IN_TRANSIT";
    String event =
        switch (c.action) {
          case DEPART -> {
            require(
                db.sql(
                            "update trip_stop set state='DELIVERED' where tenant_id=? and trip_id=? and kind='PICKUP' and state='PENDING'")
                        .params(tenant, id)
                        .update()
                    > 0);
            yield "TripDeparted";
          }
          case COMPLETE -> "TripCompleted";
          case ARRIVE -> change(tenant, id, c.seq, "ARRIVED", "StopArrived");
          case SERVICE -> change(tenant, id, c.seq, "SERVICING", "StopServicing");
          case FAIL -> change(tenant, id, c.seq, "FAILED", "DeliveryFailed");
          case DELIVER -> deliver(tenant, id, stop.orElseThrow(), receipt.id, c.units);
        };
    require(
        db.sql(
                    "update transport_trip set state=?,version=version+1 where tenant_id=? and id=? and version=?")
                .params(state, tenant, id, c.version)
                .update()
            == 1);
    db.sql(
            """
      insert into domain_outbox(tenant_id,aggregate_id,aggregate_version,event_type,correlation_id,causation_id,payload)
      select tenant_id,id,version,?,current_setting('atlas.correlation_id')::uuid,?,
      jsonb_build_object('state',state,'siteId',site_id,'executionId',?::uuid,'seq',?::int,'packages',?::int)
      from transport_trip where tenant_id=? and id=?
      """)
        .params(event, key, receipt.id, c.seq, c.units.size(), tenant, id)
        .update();
    return new Journal.Change(
        receipt.id,
        trip,
        Map.of("tripId", id, "state", state, "event", event, "version", c.version + 1));
  }

  private String change(UUID tenant, UUID id, int seq, String state, String event) {
    require(
        db.sql(
                    "update trip_stop set state=? where tenant_id=? and trip_id=? and seq=? and kind='DROPOFF'")
                .params(state, tenant, id, seq)
                .update()
            == 1);
    return event;
  }

  private String deliver(UUID tenant, UUID id, Stop stop, UUID receipt, List<UUID> units) {
    var partial = lockOrder(tenant, stop.orderId);
    require(
        db.sql(
                    """
      insert into delivery_unit(tenant_id,unit_id,execution_id)
      select tenant_id,id,:receipt from handling_unit where tenant_id=:tenant and order_id=:order and id in (:units)
      """)
                .param("receipt", receipt)
                .param("tenant", tenant)
                .param("order", stop.orderId)
                .param("units", units)
                .update()
            == units.size());
    return settle(tenant, id, stop.orderId, receipt, partial)
        ? change(tenant, id, stop.seq, "DELIVERED", "DeliveryCompleted")
        : "DeliveryPartial";
  }

  boolean lockOrder(UUID tenant, UUID orderId) {
    return db.sql(
            "select partial from sales_order where tenant_id=? and id=? and stage in ('FULFILLING','PARTIALLY_DELIVERED') for update")
        .params(tenant, orderId)
        .query(Boolean.class)
        .optional()
        .orElseThrow(() -> new ResponseStatusException(CONFLICT));
  }

  boolean settle(UUID tenant, UUID id, UUID orderId, UUID receipt, boolean partial) {
    var balance =
        db.sql(
                """
      select bool_and(coalesce(d.delivered,0)<=l.quantity) valid,bool_and(coalesce(d.delivered,0)=l.quantity) complete
      from order_line l left join delivered_line d on l.tenant_id=d.tenant_id and l.id=d.order_line_id
      where l.tenant_id=? and l.order_id=?
      """)
            .params(tenant, orderId)
            .query(Balance.class)
            .single();
    require(balance.valid && (partial || balance.complete));
    var stage = balance.complete ? "DELIVERED" : "PARTIALLY_DELIVERED";
    require(
        db.sql(
                    """
      with changed as (update sales_order set stage=?,version=version+1 where tenant_id=? and id=? returning *)
      insert into domain_outbox(tenant_id,aggregate_id,aggregate_version,event_type,correlation_id,causation_id,payload)
      select tenant_id,id,version,?,current_setting('atlas.correlation_id')::uuid,?,
      jsonb_build_object('siteId',site_id,'tripId',?::uuid,'executionId',?::uuid,'stage',stage) from changed
      """)
                .params(
                    stage,
                    tenant,
                    orderId,
                    balance.complete ? "OrderDelivered" : "OrderPartiallyDelivered",
                    receipt,
                    id,
                    receipt)
                .update()
            == 1);
    return balance.complete;
  }

  record Balance(boolean valid, boolean complete) {}
}
