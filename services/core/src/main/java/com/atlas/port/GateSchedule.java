package com.atlas.port;

import static org.springframework.http.HttpStatus.BAD_REQUEST;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

/** Terminal projection of gate reservations. Time alone never records a physical arrival. */
@RestController
@RequestMapping("/api/v1/port/gates")
class GateSchedule {
  private final JdbcClient db;
  private final PortAccess access;

  GateSchedule(JdbcClient db, PortAccess access) {
    this.db = db;
    this.access = access;
  }

  enum WindowStatus {
    PLANNED,
    OPEN,
    EXPIRED,
    REVIEW,
    RELEASED
  }

  record GateReservation(
      UUID id,
      String gate,
      int channel,
      String container,
      int grossG,
      String vehicle,
      Instant startsAt,
      Instant endsAt,
      WindowStatus status,
      @JsonInclude(JsonInclude.Include.NON_NULL) String position,
      @JsonInclude(JsonInclude.Include.NON_NULL) Instant arrivedAt,
      @JsonInclude(JsonInclude.Include.NON_NULL) Instant checkedAt,
      @JsonInclude(JsonInclude.Include.NON_NULL) Instant gateOutAt,
      @JsonInclude(JsonInclude.Include.NON_NULL) Long queueNumber) {}

  @GetMapping
  @Transactional(readOnly = true, timeout = 5)
  List<GateReservation> gateReservations(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam UUID siteId,
      @RequestParam(required = false) UUID gateId,
      @RequestParam(defaultValue = "false") boolean history,
      @RequestParam(defaultValue = "0") int page) {
    access.require(jwt, tenant, siteId, false);
    if (page < 0 || page > 10000) throw new ResponseStatusException(BAD_REQUEST);
    return db.sql(
            """
 select e.id,g.code gate,e.channel,c.code container,c.gross_g,v.code vehicle,e.starts_at,e.ends_at,
 case when e.state='RELEASED' then 'RELEASED'
 when e.ends_at<=now() then 'EXPIRED'
 when not n.active or not a.active or not b.active or n.version<>e.lane_version or (i.trip_id is null and not exists(
 select from cargo_ready r where r.tenant_id=e.tenant_id and r.id=e.load_id)) then 'REVIEW'
 when e.starts_at<=now() then 'OPEN' else 'PLANNED' end status,i.position,i.arrived_at,i.checked_at,i.gate_out_at,i.queue_number
 from export_appointment e join port_asset g on g.tenant_id=e.tenant_id and g.id=e.gate_id
 join port_container c on c.tenant_id=e.tenant_id and c.id=e.container_id
 left join gate_transit i on i.tenant_id=e.tenant_id and i.appointment_id=e.id
 join fleet_resource v on v.tenant_id=e.tenant_id and v.id=e.vehicle_id
 join lane n on n.tenant_id=e.tenant_id and n.id=e.lane_id
 join site a on a.tenant_id=e.tenant_id and a.id=e.terminal_id
 join site b on b.tenant_id=e.tenant_id and b.id=e.destination
 where e.tenant_id=:tenant and e.terminal_id=:site and (:gate::uuid is null or e.gate_id=:gate::uuid)
 and :history=(e.state='RELEASED' or e.ends_at<=now())
 order by case when :history then e.ends_at end desc,e.starts_at,e.id limit 50 offset :offset
 """)
        .param("tenant", tenant)
        .param("site", siteId)
        .param("gate", gateId)
        .param("history", history)
        .param("offset", page * 50)
        .query(GateReservation.class)
        .list();
  }
}
