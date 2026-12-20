package com.atlas.transport;

import static org.springframework.http.HttpStatus.*;

import com.atlas.audit.Journal;
import com.atlas.identity.Access;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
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
@RequestMapping("/api/v1")
class FieldReturn {
  private final JdbcClient db;
  private final Journal journal;
  private final Access access;
  private final TransportAccess transport;
  private final ObjectMapper json;

  FieldReturn(
      JdbcClient db, Journal journal, Access access, TransportAccess transport, ObjectMapper json) {
    this.db = db;
    this.journal = journal;
    this.access = access;
    this.transport = transport;
    this.json = json;
  }

  enum ReturnStep {
    DEPART,
    ARRIVE
  }

  record DriverReturn(
      @NotNull UUID repairId,
      @NotNull ReturnStep action,
      @NotBlank @Size(max = 200) String reason) {}

  record ReceiveReturn(
      @NotNull UUID siteId, @NotNull UUID repairId, @NotBlank @Size(max = 200) String reason) {}

  record FieldReturnStatus(
      UUID repairId,
      String vehicle,
      Instant repairedAt,
      Instant departedAt,
      Instant arrivedAt,
      Instant receivedAt,
      RouteValidation.RoadPath route) {}

  record Context(
      UUID tripId,
      UUID siteId,
      UUID repairId,
      String vehicle,
      String point,
      String base,
      Instant repairedAt,
      Instant departedAt,
      Instant arrivedAt,
      Instant receivedAt,
      String vertices,
      Integer seconds,
      Integer meters) {}

  static RouteValidation.RoadPath path(
      JdbcClient db, ObjectMapper json, UUID tenant, UUID review, String source, String target) {
    var snapshot =
        db.sql(
                """
      select relief_graph(q.payload->>'snapshot',m.tenant_id,m.review_id) from rescue_mission m join route_run r on r.tenant_id=m.tenant_id and r.id=m.run_id
      join domain_outbox q on q.tenant_id=r.tenant_id and q.event_id=r.request_event
      where m.tenant_id=? and m.review_id=? and q.aggregate_id=r.id
      and r.input_hash=encode(sha256(convert_to(q.payload->>'snapshot','UTF8')),'hex')
      """)
            .params(tenant, review)
            .query(String.class)
            .optional()
            .orElseThrow(() -> new ResponseStatusException(CONFLICT));
    try {
      return RescuePath.access(
              json.readValue(snapshot, RouteValidation.RouteInput.class), source, target)
          .orElseThrow(() -> new ResponseStatusException(CONFLICT));
    } catch (JsonProcessingException | IllegalArgumentException ex) {
      throw new ResponseStatusException(CONFLICT);
    }
  }

  private static final String SQL =
      """
 select f.trip_id,f.site_id,f.repair_id,v.code vehicle,f.point,f.base,f.repaired_at,f.departed_at,f.arrived_at,f.received_at,
 array_to_string(x.vertices,',') vertices,x.seconds,x.meters
 from field_repair f join fleet_resource v on v.tenant_id=f.tenant_id and v.id=f.vehicle_id
 join transport_trip t on t.tenant_id=f.tenant_id and t.id=f.trip_id
 left join field_return x on x.tenant_id=f.tenant_id and x.review_id=f.review_id and x.action='DEPART'
 where f.tenant_id=? and f.review_id=?
 """;

  private RouteValidation.RoadPath route(UUID tenant, UUID id, Context f) {
    if (f.departedAt != null)
      return new RouteValidation.RoadPath(
          f.point, f.base, List.of(f.vertices.split(",")), f.seconds, f.meters);
    return path(db, json, tenant, id, f.point, f.base);
  }

  FieldReturnStatus status(UUID tenant, UUID id) {
    var f = db.sql(SQL).params(tenant, id).query(Context.class).optional().orElse(null);
    if (f == null) return null;
    RouteValidation.RoadPath road = null;
    if (f.repairId != null) {
      try {
        road = route(tenant, id, f);
      } catch (ResponseStatusException ex) {
        if (ex.getStatusCode() != CONFLICT) throw ex;
      }
    }
    return new FieldReturnStatus(
        f.repairId, f.vehicle, f.repairedAt, f.departedAt, f.arrivedAt, f.receivedAt, road);
  }

  @PostMapping("/driver/rescues/{id}/field-return")
  @Transactional(timeout = 10)
  Journal.Receipt driveBack(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @PathVariable UUID id,
      @Valid @RequestBody DriverReturn c) {
    if (!"DRIVER".equals(access.context(jwt, tenant).role()))
      throw new ResponseStatusException(FORBIDDEN);
    return command(
        tenant,
        UUID.fromString(jwt.getSubject()),
        key,
        id,
        null,
        c.repairId,
        c.action.name(),
        c.reason,
        c);
  }

  @PostMapping("/transport/rescues/{id}/field-return")
  @Transactional(timeout = 10)
  Journal.Receipt receiveOriginal(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @PathVariable UUID id,
      @Valid @RequestBody ReceiveReturn c) {
    var actor = transport.require(jwt, tenant, c.siteId, true);
    return command(tenant, actor, key, id, c.siteId, c.repairId, "RECEIVE", c.reason, c);
  }

  private Journal.Receipt command(
      UUID tenant,
      UUID actor,
      UUID key,
      UUID id,
      UUID site,
      UUID repair,
      String action,
      String reason,
      Object body) {
    return journal.run(
        tenant,
        actor,
        key,
        "FieldReturnRecorded",
        reason,
        List.of(id, body),
        () -> {
          String scope =
              site == null
                  ? " and exists(select from driver_account a where a.tenant_id=f.tenant_id and a.driver_id=f.original_driver and a.subject=?)"
                  : " and f.site_id=?";
          var f =
              db.sql(SQL + scope + " for update of t")
                  .params(tenant, id, site == null ? actor : site)
                  .query(Context.class)
                  .optional()
                  .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
          if (!repair.equals(f.repairId) || f.receivedAt != null)
            throw new ResponseStatusException(CONFLICT);
          var road = route(tenant, id, f);
          var step =
              db.sql(
                      """
 insert into field_return(tenant_id,review_id,repair_id,actor,action,vertices,meters,seconds,reason)
 values(?,?,?,?,?,string_to_array(?,','),?,?,?) returning id
 """)
                  .params(
                      tenant,
                      id,
                      repair,
                      actor,
                      action,
                      String.join(",", road.vertices()),
                      road.meters(),
                      road.seconds(),
                      reason.trim())
                  .query(UUID.class)
                  .single();
          db.sql(
                  """
 insert into domain_outbox(tenant_id,aggregate_id,aggregate_version,event_type,correlation_id,causation_id,payload)
 values(?,?,1,'FieldReturnRecorded',current_setting('atlas.correlation_id')::uuid,?,
 jsonb_build_object('siteId',?::uuid,'tripId',?::uuid,'reviewId',?::uuid,'repairId',?::uuid,'action',?::text,'meters',?::int,'seconds',?::int))
 """)
              .params(
                  tenant,
                  step,
                  key,
                  f.siteId,
                  f.tripId,
                  id,
                  repair,
                  action,
                  road.meters(),
                  road.seconds())
              .update();
          return new Journal.Change(
              step,
              null,
              Map.of(
                  "action",
                  action,
                  "tripId",
                  f.tripId,
                  "reviewId",
                  id,
                  "repairId",
                  repair,
                  "meters",
                  road.meters(),
                  "seconds",
                  road.seconds()));
        });
  }
}
