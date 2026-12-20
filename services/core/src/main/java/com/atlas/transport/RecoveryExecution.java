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
@RequestMapping("/api/v1")
class RecoveryExecution {
  private final JdbcClient db;
  private final Journal journal;
  private final Access access;
  private final TransportAccess transport;
  private final TripExecution orders;

  RecoveryExecution(
      JdbcClient db,
      Journal journal,
      Access access,
      TransportAccess transport,
      TripExecution orders) {
    this.db = db;
    this.journal = journal;
    this.access = access;
    this.transport = transport;
    this.orders = orders;
  }

  enum Step {
    DEPART,
    ARRIVE,
    SERVICE,
    REFUSED,
    DELIVER,
    COMPLETE
  }

  record RecoveryAction(
      @NotNull UUID planId,
      @NotNull @Min(0) @Max(449) Integer version,
      @NotNull Step action,
      @Min(1) @Max(128) Integer seq,
      @NotBlank @Size(max = 200) String reason,
      @Pattern(regexp = "POD-[A-Z0-9-]{4,60}") String proof,
      @NotNull @Size(max = 200)
          List<
                  @NotBlank
                  @Pattern(
                      regexp =
                          "ATLAS-HU-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-V[1-9][0-9]{0,9}")
                  String>
              labels) {}

  record RecoveryMilestone(
      UUID id,
      int version,
      Step action,
      Integer seq,
      Instant occurredAt,
      int packages,
      String proof,
      String reason) {}

  record RecoveryProgress(
      UUID planId,
      int version,
      Step nextAction,
      Integer seq,
      Instant earliest,
      int packages,
      int outstanding,
      Instant releasedAt,
      Instant deadline,
      boolean retryRequired,
      List<PermitEntry> permits,
      List<RecoveryMilestone> history) {}

  record Progress(
      UUID planId,
      int version,
      String nextAction,
      Integer seq,
      Instant earliest,
      int packages,
      int outstanding,
      Instant releasedAt,
      Instant deadline,
      boolean retryRequired) {}

  enum PermitKind {
    EXTEND,
    RETRY
  }

  record PermitEntry(
      int revision,
      int executionVersion,
      PermitKind kind,
      Instant endsAt,
      Instant recordedAt,
      String reason) {}

  record RecoveryPermit(
      @NotNull UUID siteId,
      @NotNull UUID planId,
      @NotNull @Min(0) @Max(449) Integer version,
      @NotNull @Min(0) @Max(255) Integer revision,
      @NotNull PermitKind kind,
      @NotNull Instant endsAt,
      @NotBlank @Size(max = 200) String reason) {}

  record Assignment(UUID tripId, UUID siteId, UUID planId) {}

  record Receipt(UUID id, Instant occurredAt) {}

  static void validate(RecoveryAction c) {
    boolean delivery = c.action == Step.DELIVER;
    if ((c.seq == null) != (c.action == Step.DEPART || c.action == Step.COMPLETE)
        || delivery != (c.proof != null)
        || delivery == c.labels.isEmpty()
        || new HashSet<>(c.labels).size() != c.labels.size())
      throw new ResponseStatusException(BAD_REQUEST);
  }

  private UUID driver(Jwt jwt, UUID tenant) {
    if (!"DRIVER".equals(access.context(jwt, tenant).role()))
      throw new ResponseStatusException(FORBIDDEN);
    return UUID.fromString(jwt.getSubject());
  }

  private Assignment assignment(UUID tenant, UUID review, UUID actor, boolean lock) {
    return db.sql(
            """
 select m.trip_id,m.site_id,p.id plan_id from rescue_mission m
 join recovery_review p on p.tenant_id=m.tenant_id and p.review_id=m.review_id and p.decision='APPROVE'
 join driver_account d on d.tenant_id=m.tenant_id and d.driver_id=m.driver_id
 join transport_trip t on t.tenant_id=m.tenant_id and t.id=m.trip_id
 where m.tenant_id=? and m.review_id=? and d.subject=?
 """
                + (lock ? " for update of t" : ""))
        .params(tenant, review, actor)
        .query(Assignment.class)
        .optional()
        .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
  }

  private RecoveryProgress progress(UUID tenant, UUID id, UUID site) {
    var next =
        db.sql(
                """
 select n.plan_id,n.version,n.next_action,n.seq,n.earliest,n.packages,
 (select count(*)::int from recovery_parcel p where p.tenant_id=n.tenant_id and p.review_id=n.review_id and p.receipt is null) outstanding, x.released_at, i.ends_at deadline, n.retry_required
 from recovery_next n join rescue_review a on a.tenant_id=n.tenant_id and a.id=n.review_id
 join rescue_interval i on i.tenant_id=a.tenant_id and i.id=a.id
 left join rescue_release x on x.tenant_id=n.tenant_id and x.review_id=n.review_id
 where n.tenant_id=? and n.review_id=? and a.site_id=?
 """)
            .params(tenant, id, site)
            .query(Progress.class)
            .optional()
            .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
    var events =
        db.sql(
                """
 select id,version,action,seq,occurred_at,cardinality(labels) packages,proof,reason
 from recovery_execution where tenant_id=? and plan_id=? order by version desc limit 450
 """)
            .params(tenant, next.planId)
            .query(RecoveryMilestone.class)
            .list();
    return new RecoveryProgress(
        next.planId,
        next.version,
        next.nextAction == null ? null : Step.valueOf(next.nextAction),
        next.seq,
        next.earliest,
        next.packages,
        next.outstanding,
        next.releasedAt,
        next.deadline,
        next.retryRequired,
        db.sql(
                """
 select revision,execution_version,kind,ends_at,recorded_at,reason from recovery_permit
 where tenant_id=? and plan_id=? order by revision desc limit 256
 """)
            .params(tenant, next.planId)
            .query(PermitEntry.class)
            .list(),
        events);
  }

  @GetMapping("/driver/rescues/{id}/execution")
  @Transactional(readOnly = true, timeout = 8, isolation = Isolation.REPEATABLE_READ)
  RecoveryProgress driverRecoveryProgress(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @PathVariable UUID id) {
    return progress(tenant, id, assignment(tenant, id, driver(jwt, tenant), false).siteId);
  }

  @GetMapping("/transport/rescues/{id}/execution")
  @Transactional(readOnly = true, timeout = 8, isolation = Isolation.REPEATABLE_READ)
  RecoveryProgress recoveryProgress(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @PathVariable UUID id,
      @RequestParam UUID siteId) {
    transport.require(jwt, tenant, siteId, false);
    return progress(tenant, id, siteId);
  }

  @PostMapping("/driver/rescues/{id}/execution")
  @Transactional(timeout = 12)
  Journal.Receipt executeRecovery(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @PathVariable UUID id,
      @Valid @RequestBody RecoveryAction c) {
    var actor = driver(jwt, tenant);
    validate(c);
    return journal.run(
        tenant,
        actor,
        key,
        "RecoveryExecuted",
        c.reason,
        List.of(id, c),
        () -> {
          var a = assignment(tenant, id, actor, true);
          TripExecution.require(c.planId.equals(a.planId));
          var receipt =
              db.sql(
                      """
 insert into recovery_execution(tenant_id,actor,plan_id,version,action,seq,reason,proof,labels)
 values(?,?,?,?,?,?,?,?,string_to_array(?,',')) returning id,occurred_at
 """)
                  .params(
                      tenant,
                      actor,
                      c.planId,
                      c.version + 1,
                      c.action.name(),
                      c.seq,
                      c.reason.trim(),
                      c.proof,
                      String.join(",", c.labels.stream().sorted().toList()))
                  .query(Receipt.class)
                  .single();
          if (c.action == Step.DELIVER) {
            var order =
                db.sql(
                        "select distinct order_id from recovery_parcel where tenant_id=? and review_id=? and seq=?")
                    .params(tenant, id, c.seq)
                    .query(UUID.class)
                    .single();
            var partial = orders.lockOrder(tenant, order);
            TripExecution.require(
                db.sql(
                            """
 insert into delivery_unit(tenant_id,unit_id,recovery_id)
 select tenant_id,unit_id,? from recovery_parcel where tenant_id=? and review_id=? and seq=? and receipt is null
 """)
                        .params(receipt.id, tenant, id, c.seq)
                        .update()
                    == c.labels.size());
            orders.settle(tenant, a.tripId, order, receipt.id, partial);
          }
          db.sql(
                  """
 insert into domain_outbox(tenant_id,aggregate_id,aggregate_version,event_type,correlation_id,causation_id,payload)
 values(?,?,?,'RecoveryExecuted',current_setting('atlas.correlation_id')::uuid,?,
 jsonb_build_object('siteId',?::uuid,'tripId',?::uuid,'reviewId',?::uuid,'executionId',?::uuid,'action',?::text,'packages',?::int))
 """)
              .params(
                  tenant,
                  a.planId,
                  c.version + 1,
                  key,
                  a.siteId,
                  a.tripId,
                  id,
                  receipt.id,
                  c.action.name(),
                  c.labels.size())
              .update();
          return new Journal.Change(
              receipt.id,
              null,
              Map.of(
                  "tripId",
                  a.tripId,
                  "reviewId",
                  id,
                  "action",
                  c.action,
                  "occurredAt",
                  receipt.occurredAt,
                  "packages",
                  c.labels.size()));
        });
  }

  @PostMapping("/transport/rescues/{id}/permits")
  @Transactional(timeout = 12)
  Journal.Receipt authorizeRecovery(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @PathVariable UUID id,
      @Valid @RequestBody RecoveryPermit c) {
    var actor = transport.require(jwt, tenant, c.siteId, true);
    if (!Fleet.validTime(c.endsAt)) throw new ResponseStatusException(BAD_REQUEST);
    return journal.run(
        tenant,
        actor,
        key,
        "RecoveryAuthorized",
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
          var receipt =
              db.sql(
                      """
 insert into recovery_permit(tenant_id,plan_id,review_id,actor,revision,execution_version,kind,ends_at,reason)
 values(?,?,?,?,?,?,?,?,?) returning id,recorded_at occurred_at
 """)
                  .params(
                      tenant,
                      c.planId,
                      id,
                      actor,
                      c.revision + 1,
                      c.version,
                      c.kind.name(),
                      c.endsAt.atOffset(java.time.ZoneOffset.UTC),
                      c.reason.trim())
                  .query(Receipt.class)
                  .single();
          db.sql(
                  """
 insert into domain_outbox(tenant_id,aggregate_id,aggregate_version,event_type,correlation_id,causation_id,payload)
 values(?,?,1,'RecoveryAuthorized',current_setting('atlas.correlation_id')::uuid,?,
 jsonb_build_object('siteId',?::uuid,'tripId',?::uuid,'reviewId',?::uuid,'planId',?::uuid,'revision',?::int,'kind',?::text))
 """)
              .params(
                  tenant,
                  receipt.id,
                  key,
                  c.siteId,
                  trip,
                  id,
                  c.planId,
                  c.revision + 1,
                  c.kind.name())
              .update();
          return new Journal.Change(
              receipt.id,
              null,
              Map.of(
                  "tripId",
                  trip,
                  "reviewId",
                  id,
                  "planId",
                  c.planId,
                  "revision",
                  c.revision + 1,
                  "version",
                  c.version,
                  "kind",
                  c.kind,
                  "endsAt",
                  c.endsAt));
        });
  }

  record ReleaseRescue(
      @NotNull UUID siteId, @NotNull UUID completionId, @NotBlank @Size(max = 200) String reason) {}

  @PostMapping("/transport/rescues/{id}/release")
  @Transactional(timeout = 12)
  Journal.Receipt releaseRescue(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @PathVariable UUID id,
      @Valid @RequestBody ReleaseRescue c) {
    var actor = transport.require(jwt, tenant, c.siteId, true);
    return journal.run(
        tenant,
        actor,
        key,
        "RescueReleased",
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
          var receipt =
              db.sql(
                      """
 insert into rescue_release(tenant_id,review_id,completion_id,actor,reason)
 values(?,?,?,?,?) returning id,released_at occurred_at
 """)
                  .params(tenant, id, c.completionId, actor, c.reason.trim())
                  .query(Receipt.class)
                  .single();
          db.sql(
                  """
 insert into domain_outbox(tenant_id,aggregate_id,aggregate_version,event_type,correlation_id,causation_id,payload)
 values(?,?,1,'RescueReleased',current_setting('atlas.correlation_id')::uuid,?,
 jsonb_build_object('siteId',?::uuid,'tripId',?::uuid,'reviewId',?::uuid,'completionId',?::uuid))
 """)
              .params(tenant, receipt.id, key, c.siteId, trip, id, c.completionId)
              .update();
          return new Journal.Change(
              receipt.id,
              null,
              Map.of(
                  "tripId",
                  trip,
                  "reviewId",
                  id,
                  "completionId",
                  c.completionId,
                  "releasedAt",
                  receipt.occurredAt));
        });
  }
}
