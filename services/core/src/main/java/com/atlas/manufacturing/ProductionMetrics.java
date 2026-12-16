package com.atlas.manufacturing;

import java.time.*;
import java.util.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

@Service
final class ProductionMetrics {
  private final JdbcClient db;

  ProductionMetrics(JdbcClient db) {
    this.db = db;
  }

  record MachineTime(
      String machine,
      long plannedMs,
      long elapsedMs,
      long pausedMs,
      long idealMs,
      long calendarMs,
      long downtimeMs,
      boolean consistent) {}

  record MachineUse(
      String machine, long calendarMs, long downtimeMs, long runMs, Double utilization) {}

  record Indicators(
      Instant releasedAt,
      Instant closedAt,
      long leadMs,
      long plannedMs,
      long elapsedMs,
      long pausedMs,
      long runMs,
      long idealMs,
      int plannedUnits,
      int scrap,
      Integer accepted,
      Double availability,
      Double performance,
      Double quality,
      Double oee,
      Double utilization,
      String issue,
      List<MachineUse> machines) {}

  static Indicators calculate(
      Instant release,
      Instant closed,
      int quantity,
      int good,
      int scrap,
      String verdict,
      List<MachineTime> times) {
    long planned = 0, elapsed = 0, pause = 0, ideal = 0, net = 0;
    var machines = new ArrayList<MachineUse>();
    boolean calendar = !times.isEmpty();
    boolean standard = true;
    for (var m : times) {
      long available = m.calendarMs - m.downtimeMs;
      long busy = m.elapsedMs - m.pausedMs;
      boolean valid =
          m.consistent && busy > 0 && available >= busy && m.pausedMs >= 0 && m.downtimeMs >= 0;
      calendar &= valid;
      standard &= m.idealMs > 0 && m.idealMs <= busy;
      machines.add(
          new MachineUse(
              m.machine,
              m.calendarMs,
              m.downtimeMs,
              busy,
              valid ? (double) busy / available : null));
      planned += m.plannedMs;
      elapsed += m.elapsedMs;
      pause += m.pausedMs;
      ideal += m.idealMs;
      net += available;
    }
    long run = elapsed - pause;
    long lead = Duration.between(release, closed).toMillis();
    calendar &= lead >= elapsed && planned > 0 && elapsed > 0;
    Integer accepted =
        switch (verdict) {
          case "PASSED" -> good;
          case "FAILED", "SCRAPPED" -> 0;
          default -> null;
        };
    Double quality =
        accepted != null && quantity > 0 && good + scrap == quantity
            ? (double) accepted / quantity
            : null;
    Double availability = calendar ? (double) run / elapsed : null;
    Double performance = calendar && standard ? (double) ideal / run : null;
    String issue =
        !calendar
            ? "CALENDAR_OR_TIME"
            : !standard ? "INVALID_RATE" : quality == null ? "PENDING_QUALITY" : null;
    return new Indicators(
        release,
        closed,
        lead,
        planned,
        elapsed,
        pause,
        run,
        ideal,
        quantity,
        scrap,
        accepted,
        availability,
        performance,
        quality,
        issue == null ? availability * performance * quality : null,
        calendar ? (double) run / net : null,
        issue,
        List.copyOf(machines));
  }

  private record Period(Instant releasedAt, Instant closedAt) {}

  Indicators measure(
      UUID tenant, UUID site, UUID id, int quantity, Execution.ProductionBatch batch) {
    var window =
        db.sql(
                """
    select r.released_at,o.closed_at from production_release r join production_output o using(tenant_id,order_id)
    where r.tenant_id=? and r.site_id=? and r.order_id=?
    """)
            .params(tenant, site, id)
            .query(Period.class)
            .single();
    // Union before summing. Multiple stops or multiple operations on one resource may overlap the
    // same shift.
    var times =
        db.sql(
                """
  with steps as (
   select b.tenant_id,b.site_id,b.machine,b.starts_at,b.ends_at,e.started_at,e.finished_at,e.paused_ms,
    p.unit_s::bigint*w.quantity*1000 ideal,s.zone
   from machine_booking b join operation_execution e using(tenant_id,site_id,machine,step_id)
   join work_step p on p.tenant_id=b.tenant_id and p.id=b.step_id
   join work_order w on w.tenant_id=b.tenant_id and w.id=b.order_id
   join site s on s.tenant_id=b.tenant_id and s.id=b.site_id
   where b.tenant_id=? and b.site_id=? and b.order_id=?
  ), bounds as (
   select min(started_at) a,max(finished_at) z from steps
  ), resources as (
   select tenant_id,site_id,machine,zone,
    sum(extract(epoch from ends_at-starts_at)*1000)::bigint planned_ms,
    sum(floor(extract(epoch from finished_at-started_at)*1000))::bigint elapsed_ms,
    sum(paused_ms)::bigint paused_ms,sum(ideal)::bigint ideal_ms,
    range_agg(tstzrange(started_at,finished_at,'[)')) occupied
   from steps group by tenant_id,site_id,machine,zone
  ), ranges as (
   select r.*,
   coalesce((
     select range_agg(tstzrange((d+start_min*interval '1 minute') at time zone r.zone,
                               (d+end_min*interval '1 minute') at time zone r.zone,'[)') * tstzrange(a,z,'[)'))
     from generate_series(case when z-a<=interval '365 days' then (a at time zone r.zone)::date::timestamp end,
        least((z at time zone r.zone)::date::timestamp,(a at time zone r.zone)::date+interval '366 days'),interval '1 day') d
     join machine_shift h on h.weekday=extract(isodow from d)
     where h.tenant_id=r.tenant_id and h.site_id=r.site_id and h.machine=r.machine
   ),'{}'::tstzmultirange) shifts,
   coalesce((
    select range_agg(tstzrange(starts_at,ends_at,'[)')) from machine_stop m
    where m.tenant_id=r.tenant_id and m.site_id=r.site_id and m.machine=r.machine
      and starts_at<z and ends_at>a
   ),'{}'::tstzmultirange) stops
   from resources r cross join bounds
  )
  select machine,planned_ms,elapsed_ms,paused_ms,ideal_ms,
   coalesce((select floor(sum(extract(epoch from upper(i)-lower(i))*1000)) from unnest(shifts) i),0)::bigint calendar_ms,
   coalesce((select floor(sum(extract(epoch from upper(i)-lower(i))*1000)) from unnest(shifts*stops) i),0)::bigint downtime_ms,
   occupied <@ (shifts-stops) consistent
  from ranges order by machine
  """)
            .params(tenant, site, id)
            .query(MachineTime.class)
            .list();
    return calculate(
        window.releasedAt,
        window.closedAt,
        quantity,
        batch.good(),
        batch.scrap(),
        batch.verdict(),
        times);
  }
}
