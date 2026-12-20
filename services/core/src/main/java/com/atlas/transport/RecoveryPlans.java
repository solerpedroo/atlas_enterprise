package com.atlas.transport;

import static com.atlas.transport.RecoveryRoute.*;
import static com.atlas.transport.TransportIncidents.ReviewDecision;
import static org.springframework.http.HttpStatus.*;

import com.atlas.audit.Journal;
import com.atlas.identity.Access;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.time.*;
import java.util.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1")
class RecoveryPlans {
  private final JdbcClient db;
  private final Journal journal;
  private final ObjectMapper json;
  private final TransportAccess transport;
  private final Access access;

  RecoveryPlans(
      JdbcClient db, Journal journal, ObjectMapper json, TransportAccess transport, Access access) {
    this.db = db;
    this.journal = journal;
    this.json = json;
    this.transport = transport;
    this.access = access;
  }

  record RecoveryCommand(
      @NotNull UUID siteId,
      @NotNull @Min(0) @Max(99) Integer revision,
      @NotNull ReviewDecision decision,
      @NotNull Instant departure,
      @NotBlank @Size(max = 200) String reason) {}

  record RecoveryReview(
      UUID id,
      int revision,
      String decision,
      String reason,
      Instant recordedAt,
      boolean ownReview,
      RecoveryPlan plan) {}

  record Stored(
      UUID id,
      int revision,
      String decision,
      String reason,
      Instant recordedAt,
      boolean ownReview,
      String plan) {}

  record Delivery(
      int seq,
      UUID visitId,
      String site,
      int packages,
      LocalDate deliveryDay,
      String weekdays,
      LocalTime opens,
      LocalTime closes,
      String zone,
      double lon,
      double lat) {}

  record Network(String snapshot, double lon, double lat) {}

  private RecoveryPlan parse(String plan) {
    try {
      return json.readValue(plan, RecoveryPlan.class);
    } catch (JsonProcessingException e) {
      throw new IllegalStateException("invalid recovery plan", e);
    }
  }

  @GetMapping("/transport/rescues/{id}/plans")
  @Transactional(readOnly = true, timeout = 8)
  List<RecoveryReview> recoveryHistory(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @PathVariable UUID id,
      @RequestParam UUID siteId,
      @RequestParam(defaultValue = "0") int page) {
    var actor = transport.require(jwt, tenant, siteId, false);
    if (page < 0 || page > 9) throw new ResponseStatusException(BAD_REQUEST);
    return db
        .sql(
            """
 select p.id,p.revision,p.decision,p.reason,p.recorded_at,p.actor=? own_review,p.plan::text
 from recovery_review p join rescue_review a on a.tenant_id=p.tenant_id and a.id=p.review_id
 where p.tenant_id=? and p.review_id=? and a.site_id=? order by p.revision desc limit 10 offset ?
 """)
        .params(actor, tenant, id, siteId, page * 10)
        .query(Stored.class)
        .list()
        .stream()
        .map(
            p ->
                new RecoveryReview(
                    p.id,
                    p.revision,
                    p.decision,
                    p.reason,
                    p.recordedAt,
                    p.ownReview,
                    parse(p.plan)))
        .toList();
  }

  record DriverRecovery(RecoveryPlan approved) {}

  @GetMapping("/driver/rescues/{id}/plan")
  @Transactional(readOnly = true, timeout = 8)
  DriverRecovery driverPlan(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @PathVariable UUID id) {
    if (!"DRIVER".equals(access.context(jwt, tenant).role()))
      throw new ResponseStatusException(FORBIDDEN);
    var data =
        db.sql(
                """
 select coalesce(p.plan::text,'') from rescue_custody c
 join driver_account d on d.tenant_id=c.tenant_id and d.driver_id=c.driver_id
 left join recovery_review p on p.tenant_id=c.tenant_id and p.review_id=c.review_id and p.decision='APPROVE'
 where c.tenant_id=? and c.review_id=? and d.subject=? and c.transferred_at is not null
 """)
            .params(tenant, id, UUID.fromString(jwt.getSubject()))
            .query(String.class)
            .optional()
            .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
    return new DriverRecovery(data.isEmpty() ? null : parse(data));
  }

  private String compute(UUID tenant, UUID id, Instant departure) {
    var duty =
        db.sql(
                """
 select r.origin,o.code vehicle,m.base,m.point meeting,m.departed_at,m.meters access_meters,
 m.ends_at until,c.packages,v.fixed_cents,v.km_cents,v.hour_cents
 from rescue_mission m join rescue_custody c using(tenant_id,review_id)
 join transport_trip t on t.tenant_id=m.tenant_id and t.id=m.trip_id
 join fleet_resource o on o.tenant_id=t.tenant_id and o.id=t.vehicle_id
 join fleet_resource v on v.tenant_id=m.tenant_id and v.id=m.vehicle_id
 join route_run r on r.tenant_id=m.tenant_id and r.id=m.run_id
 where m.tenant_id=? and m.review_id=? and c.transferred_at is not null
 """)
            .params(tenant, id)
            .query(Duty.class)
            .optional()
            .orElseThrow(() -> new ResponseStatusException(CONFLICT));
    var network =
        db.sql(
                """
 select relief_graph(q.payload->>'snapshot',m.tenant_id,m.review_id) snapshot,st_x(s.coordinates) lon,st_y(s.coordinates) lat
 from rescue_mission m join route_run r on r.tenant_id=m.tenant_id and r.id=m.run_id
 join domain_outbox q on q.tenant_id=r.tenant_id and q.event_id=r.request_event and q.aggregate_id=r.id
 join site s on s.tenant_id=m.tenant_id and s.id=m.site_id and s.active
 where m.tenant_id=? and m.review_id=? and r.input_hash=encode(sha256(convert_to(q.payload->>'snapshot','UTF8')),'hex')
 for share of s
 """)
            .params(tenant, id)
            .query(Network.class)
            .optional()
            .orElseThrow(() -> new ResponseStatusException(CONFLICT));
    var destinations =
        db.sql(
                """
 select p.seq,p.visit_id,p.site_code site,p.packages,p.delivery_day,s.weekdays,s.opens,s.closes,s.zone,
 st_x(s.coordinates) lon,st_y(s.coordinates) lat from recovery_stop p
 join site s on s.tenant_id=p.tenant_id and s.code=p.site_code and s.active
 where p.tenant_id=? and p.review_id=? order by p.seq for share of s
 """)
            .params(tenant, id)
            .query(Delivery.class)
            .list();
    try {
      var input = json.readValue(network.snapshot, RouteValidation.RouteInput.class);
      RouteRuns.locate(input.graph(), duty.base(), network.lon, network.lat);
      var calendar = new RouteCalendar(duty.origin());
      var pending = new ArrayList<Remaining>();
      for (var d : destinations) {
        RouteRuns.locate(input.graph(), d.site, d.lon, d.lat);
        pending.add(
            new Remaining(
                d.seq,
                d.visitId,
                d.site,
                d.packages,
                calendar.delivery(d.deliveryDay, d.weekdays, d.opens, d.closes, d.zone)));
      }
      return json.writeValueAsString(calculate(input, duty, departure, pending));
    } catch (JsonProcessingException | IllegalArgumentException | DateTimeException ex) {
      throw new ResponseStatusException(CONFLICT);
    }
  }

  @PostMapping("/transport/rescues/{id}/plans")
  @Transactional(timeout = 12)
  Journal.Receipt reviewRecovery(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @PathVariable UUID id,
      @Valid @RequestBody RecoveryCommand c) {
    var actor = transport.require(jwt, tenant, c.siteId, true);
    if (!Fleet.validTime(c.departure)) throw new ResponseStatusException(BAD_REQUEST);
    return journal.run(
        tenant,
        actor,
        key,
        "RecoveryReviewed",
        c.reason,
        List.of(id, c),
        () -> {
          var trip =
              db.sql(
                      """
 select t.id from rescue_mission m join transport_trip t on t.tenant_id=m.tenant_id and t.id=m.trip_id
 where m.tenant_id=? and m.review_id=? and m.site_id=? for update of t
 """)
                  .params(tenant, id, c.siteId)
                  .query(UUID.class)
                  .optional()
                  .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
          var data =
              c.decision == ReviewDecision.REJECT
                  ? db.sql(
                          """
 select plan::text from recovery_review where tenant_id=? and review_id=? and revision=? and decision='PROPOSE'
 """)
                      .params(tenant, id, c.revision)
                      .query(String.class)
                      .optional()
                      .orElseThrow(() -> new ResponseStatusException(CONFLICT))
                  : compute(tenant, id, c.departure);
          var plan = parse(data);
          var revision = c.revision + 1;
          var review =
              db.sql(
                      """
 insert into recovery_review(tenant_id,review_id,actor,revision,decision,departure,finish,plan,reason)
 values(?,?,?,?,?,?,?,?::jsonb,?) returning id
 """)
                  .params(
                      tenant,
                      id,
                      actor,
                      revision,
                      c.decision.name(),
                      c.departure.atOffset(ZoneOffset.UTC),
                      plan.finish().atOffset(ZoneOffset.UTC),
                      data,
                      c.reason.trim())
                  .query(UUID.class)
                  .single();
          db.sql(
                  """
 insert into domain_outbox(tenant_id,aggregate_id,aggregate_version,event_type,correlation_id,causation_id,payload)
 values(?,?,1,'RecoveryReviewed',current_setting('atlas.correlation_id')::uuid,?,
 jsonb_build_object('siteId',?::uuid,'tripId',?::uuid,'reviewId',?::uuid,'revision',?::int,'decision',?::text))
 """)
              .params(tenant, review, key, c.siteId, trip, id, revision, c.decision.name())
              .update();
          return new Journal.Change(
              review,
              null,
              Map.of(
                  "reviewId",
                  id,
                  "tripId",
                  trip,
                  "revision",
                  revision,
                  "decision",
                  c.decision,
                  "costCents",
                  plan.costCents()));
        });
  }
}
