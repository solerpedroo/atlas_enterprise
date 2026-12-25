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
@RequestMapping("/api/v1/port/gates")
class GateEvents {
  private final JdbcClient db;
  private final PortAccess access;
  private final Journal journal;

  GateEvents(JdbcClient db, PortAccess access, Journal journal) {
    this.db = db;
    this.access = access;
    this.journal = journal;
  }

  enum Step {
    ARRIVE,
    CHECK_IN
  }

  record GateObservation(
      @NotNull UUID siteId,
      @NotNull UUID appointmentId,
      @NotNull Step step,
      @NotBlank @Size(max = 64) String vehicle,
      @NotBlank @Size(max = 64) String container,
      @NotBlank @Size(max = 200) String reason) {}

  record Identification(String vehicle, String container) {}

  record Observation(UUID id, Instant occurredAt) {}

  @PostMapping("/events")
  @Transactional(timeout = 8)
  Journal.Receipt observeGate(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @Valid @RequestBody GateObservation command) {
    var actor = access.require(jwt, tenant, command.siteId, true);
    String action = command.step == Step.ARRIVE ? "TruckArrived" : "GateCheckedIn";
    return journal.run(
        tenant,
        actor,
        key,
        action,
        command.reason,
        command,
        () -> {
          access.lockTerminal(tenant, command.siteId);
          var expected =
              db.sql(
                      """
 select v.code vehicle,c.code container from export_appointment e
 join fleet_resource v on v.tenant_id=e.tenant_id and v.id=e.vehicle_id
 join port_container c on c.tenant_id=e.tenant_id and c.id=e.container_id
 where e.tenant_id=? and e.terminal_id=? and e.id=? and e.state='SCHEDULED'
 """)
                  .params(tenant, command.siteId, command.appointmentId)
                  .query(Identification.class)
                  .optional()
                  .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
          if (!expected.equals(
              new Identification(command.vehicle.trim(), command.container.trim())))
            throw new ResponseStatusException(UNPROCESSABLE_ENTITY);
          var event =
              db.sql(
                      """
 insert into gate_event(tenant_id,terminal_id,appointment_id,actor,kind) values(?,?,?,?,?) returning id,occurred_at
 """)
                  .params(tenant, command.siteId, command.appointmentId, actor, command.step.name())
                  .query(Observation.class)
                  .single();
          db.sql(
                  """
 insert into domain_outbox(tenant_id,aggregate_id,aggregate_version,event_type,correlation_id,causation_id,payload)
 values(?,?,1,?,current_setting('atlas.correlation_id')::uuid,?,jsonb_build_object('siteId',?::uuid,'appointmentId',?::uuid,'position','AT_GATE'))
 """)
              .params(tenant, event.id, action, key, command.siteId, command.appointmentId)
              .update();
          return new Journal.Change(event.id, null, event);
        });
  }
}
