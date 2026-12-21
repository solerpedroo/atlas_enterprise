package com.atlas.port;

import static org.springframework.http.HttpStatus.*;

import java.time.*;
import java.util.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.transaction.annotation.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

/** Read-only stress test. Retain the approved order even when the resulting window is missed. */
@RestController
@RequestMapping("/api/v1/port/forecast")
class QuayForecast {
  private final PortAccess access;
  private final JdbcClient db;

  QuayForecast(PortAccess access, JdbcClient db) {
    this.access = access;
    this.db = db;
  }

  record Booking(
      UUID id,
      String code,
      UUID berth,
      UUID crane,
      UUID vessel,
      Instant startAt,
      Instant endAt,
      Instant deadline,
      Integer seaSeconds,
      Instant gateEnd,
      boolean linked) {}

  enum Outcome {
    WITHIN_WINDOW,
    MISSED_CALL,
    GATE_RISK,
    NO_MANIFEST
  }

  record QuayImpact(
      UUID callId,
      String code,
      Instant plannedStart,
      Instant plannedEnd,
      Instant startAt,
      Instant endAt,
      long delayS,
      Outcome outcome,
      Instant plannedEta,
      Instant forecastEta) {}

  @GetMapping
  @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ, timeout = 8)
  List<QuayImpact> forecastQuay(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam UUID siteId,
      @RequestParam UUID callId,
      @RequestParam int delayS) {
    access.require(jwt, tenant, siteId, false);
    if (delayS < 0 || delayS > 604800) throw new ResponseStatusException(BAD_REQUEST);
    var bookings =
        db.sql(
                """
 with upcoming as (
 select q.* from quay_booking q join quay_booking origin
 on origin.tenant_id=q.tenant_id and origin.site_id=q.site_id and origin.call_id=?
 where q.tenant_id=? and q.site_id=? and q.starts_at>=origin.starts_at
 order by q.starts_at,q.call_id limit 4097)
 select q.call_id id,c.code,q.berth_id berth,q.crane_id crane,q.vessel_id vessel,q.starts_at start_at,
 q.ends_at end_at,c.ends_at deadline,m.sea_seconds,m.gate_end,coalesce(m.linked,false) linked
 from upcoming q join port_call c on c.tenant_id=q.tenant_id and c.id=q.call_id
 cross join lateral (
 select max(n.duration_s) sea_seconds,max(e.ends_at) gate_end,
 count(*)=count(e.id) and count(distinct e.lane_id)=1 and
 bool_and(n.active and n.version=e.lane_version and s.active and d.active and e.ends_at>now()
 and (exists(select from cargo_ready r where r.tenant_id=e.tenant_id and r.id=e.load_id)
 or exists(select from inland_container i where i.tenant_id=e.tenant_id and i.appointment_id=e.id))) and
 sum(b.gross_g)<=min(n.capacity_kg)::bigint*1000 linked
 from quay_lift l join port_container b on b.tenant_id=l.tenant_id and b.id=l.container_id
 left join export_appointment e on e.tenant_id=l.tenant_id and e.container_id=l.container_id and e.state='SCHEDULED'
 left join lane n on n.tenant_id=e.tenant_id and n.id=e.lane_id
 left join site s on s.tenant_id=e.tenant_id and s.id=e.terminal_id
 left join site d on d.tenant_id=e.tenant_id and d.id=e.destination
 where l.tenant_id=q.tenant_id and l.call_id=q.call_id) m
 order by q.starts_at,q.call_id
 """)
            .params(callId, tenant, siteId)
            .query(Booking.class)
            .list();
    if (bookings.isEmpty()) throw new ResponseStatusException(NOT_FOUND);
    if (bookings.size() > 4096) throw new ResponseStatusException(UNPROCESSABLE_ENTITY);
    return project(bookings, callId, delayS);
  }

  static List<QuayImpact> project(List<Booking> ordered, UUID source, int delayS) {
    Map<UUID, Instant> free = new HashMap<>();
    List<QuayImpact> changes = new ArrayList<>();
    for (var b : ordered) {
      var resources = List.of(b.berth, b.crane, b.vessel);
      var start = b.id.equals(source) ? b.startAt.plusSeconds(delayS) : b.startAt;
      for (var resource : resources) {
        var ready = free.get(resource);
        if (ready != null && ready.isAfter(start)) start = ready;
      }
      var end = start.plus(Duration.between(b.startAt, b.endAt));
      for (var resource : resources) free.put(resource, end);
      if (!b.id.equals(source) && start.equals(b.startAt)) continue;
      Outcome outcome =
          end.isAfter(b.deadline)
              ? Outcome.MISSED_CALL
              : !b.linked
                  ? Outcome.NO_MANIFEST
                  : b.gateEnd.isAfter(start) ? Outcome.GATE_RISK : Outcome.WITHIN_WINDOW;
      Instant plan =
          b.linked && !b.gateEnd.isAfter(b.startAt) ? b.endAt.plusSeconds(b.seaSeconds) : null;
      Instant eta = outcome == Outcome.WITHIN_WINDOW ? end.plusSeconds(b.seaSeconds) : null;
      changes.add(
          new QuayImpact(
              b.id,
              b.code,
              b.startAt,
              b.endAt,
              start,
              end,
              Duration.between(b.startAt, start).getSeconds(),
              outcome,
              plan,
              eta));
    }
    return List.copyOf(changes);
  }
}
