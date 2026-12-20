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
class RescueTravel {
  private final JdbcClient db;
  private final Journal journal;
  private final Access access;
  private final TransportAccess transport;
  private final ObjectMapper json;

  RescueTravel(
      JdbcClient db, Journal journal, Access access, TransportAccess transport, ObjectMapper json) {
    this.db = db;
    this.journal = journal;
    this.access = access;
    this.transport = transport;
    this.json = json;
  }

  enum TravelAction {
    LOCATE,
    DEPART,
    ARRIVE
  }

  record RescueMove(
      @NotNull TravelAction action,
      @NotBlank @Pattern(regexp = "[A-Z0-9_-]{1,40}") String point,
      @NotBlank @Size(max = 200) String reason) {}

  record RescueMission(
      UUID reviewId,
      String base,
      String zone,
      String vehicle,
      Instant startsAt,
      Instant endsAt,
      boolean original,
      String point,
      List<String> vertices,
      Integer meters,
      Integer seconds,
      Instant locatedAt,
      Instant departedAt,
      Instant arrivedAt,
      List<String> checkpoints,
      TransferStatus custody) {}

  record Stowage(
      int positionNo,
      int x,
      int y,
      int z,
      int widthMm,
      int heightMm,
      int depthMm,
      String rotation,
      long grossG) {}

  record TransferStatus(
      int packages, Instant offeredAt, Instant transferredAt, List<Stowage> positions) {}

  enum TransferAction {
    OFFER,
    ACCEPT
  }

  record HandOver(
      @NotNull TransferAction action,
      @NotEmpty @Size(max = 200)
          List<
                  @NotBlank
                  @Pattern(
                      regexp =
                          "ATLAS-HU-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-V[1-9][0-9]{0,9}")
                  String>
              labels,
      @NotBlank @Size(max = 200) String reason) {}

  record Custody(int packages, Instant offeredAt, Instant transferredAt) {}

  private TransferStatus custody(UUID tenant, UUID review) {
    var state =
        db.sql(
                "select packages,offered_at,transferred_at from rescue_custody where tenant_id=? and review_id=?")
            .params(tenant, review)
            .query(Custody.class)
            .single();
    var positions =
        db.sql(
                """
      select position_no::int,x,y,z,width_mm,height_mm,depth_mm,rotation,gross_g
      from rescue_manifest where tenant_id=? and review_id=? order by position_no
      """)
            .params(tenant, review)
            .query(Stowage.class)
            .list();
    return new TransferStatus(state.packages, state.offeredAt, state.transferredAt, positions);
  }

  record Assignment(
      UUID reviewId,
      String base,
      String zone,
      String vehicle,
      Instant startsAt,
      Instant endsAt,
      boolean original,
      String point,
      String path,
      Integer meters,
      Integer seconds,
      Instant locatedAt,
      Instant departedAt,
      Instant arrivedAt) {}

  private static final String FIELDS =
      """
    select m.review_id,m.base,m.zone,m.vehicle,m.starts_at,m.ends_at,m.point,array_to_string(m.vertices,',') path,
    m.meters,m.seconds,m.located_at,m.departed_at,m.arrived_at,
    """;
  private static final String OWN =
      FIELDS
          + """
    a.driver_id=m.original_driver original
    from rescue_mission m join driver_account a on a.tenant_id=m.tenant_id and a.driver_id in (m.driver_id,m.original_driver)
    where m.tenant_id=? and a.subject=?
    """;

  private UUID driver(Jwt jwt, UUID tenant) {
    if (!"DRIVER".equals(access.context(jwt, tenant).role()))
      throw new ResponseStatusException(FORBIDDEN);
    return UUID.fromString(jwt.getSubject());
  }

  private RescueMission detail(UUID tenant, Assignment m) {
    var checkpoints =
        m.original && m.point == null
            ? db.sql(
                    """
      select point from rescue_checkpoint where tenant_id=? and review_id=? order by elapsed desc
      """)
                .params(tenant, m.reviewId)
                .query(String.class)
                .list()
            : List.<String>of();
    return new RescueMission(
        m.reviewId,
        m.base,
        m.zone,
        m.vehicle,
        m.startsAt,
        m.endsAt,
        m.original,
        m.point,
        m.path == null ? List.of() : List.of(m.path.split(",")),
        m.meters,
        m.seconds,
        m.locatedAt,
        m.departedAt,
        m.arrivedAt,
        checkpoints,
        m.arrivedAt == null ? null : custody(tenant, m.reviewId));
  }

  @GetMapping("/driver/rescues")
  @Transactional(readOnly = true, timeout = 8)
  List<RescueMission> myRescues(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam(defaultValue = "0") int page) {
    var actor = driver(jwt, tenant);
    if (page < 0 || page > 10000) throw new ResponseStatusException(BAD_REQUEST);
    return db
        .sql(
            OWN
                + " and (m.ends_at>clock_timestamp() or m.departed_at is not null) order by m.departed_at nulls last,m.starts_at,m.review_id limit 20 offset ?")
        .params(tenant, actor, page * 20)
        .query(Assignment.class)
        .list()
        .stream()
        .map(m -> detail(tenant, m))
        .toList();
  }

  @GetMapping("/transport/incidents/{id}/mission")
  @Transactional(readOnly = true, timeout = 8)
  RescueMission rescueMission(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @PathVariable UUID id,
      @RequestParam UUID siteId) {
    transport.require(jwt, tenant, siteId, false);
    var row =
        db.sql(
                FIELDS
                    + " false original from rescue_mission m where m.tenant_id=? and m.site_id=? and m.report_id=?")
            .params(tenant, siteId, id)
            .query(Assignment.class)
            .optional()
            .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
    return detail(tenant, row);
  }

  private RouteValidation.RoadPath path(UUID tenant, Assignment m, String point) {
    var snapshot =
        db.sql(
                """
      select q.payload->>'snapshot' from rescue_mission m join route_run r on r.tenant_id=m.tenant_id and r.id=m.run_id
      join domain_outbox q on q.tenant_id=r.tenant_id and q.event_id=r.request_event
      where m.tenant_id=? and m.review_id=? and q.aggregate_id=r.id
      and r.input_hash=encode(sha256(convert_to(q.payload->>'snapshot','UTF8')),'hex')
      """)
            .params(tenant, m.reviewId)
            .query(String.class)
            .optional()
            .orElseThrow(() -> new ResponseStatusException(CONFLICT));
    try {
      return RescuePath.access(
              json.readValue(snapshot, RouteValidation.RouteInput.class), m.base, point)
          .orElseThrow(() -> new ResponseStatusException(CONFLICT));
    } catch (JsonProcessingException | IllegalArgumentException ex) {
      throw new ResponseStatusException(CONFLICT);
    }
  }

  @PostMapping("/driver/rescues/{id}/steps")
  @Transactional(timeout = 10)
  Journal.Receipt moveRescue(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @PathVariable UUID id,
      @Valid @RequestBody RescueMove c) {
    var actor = driver(jwt, tenant);
    return journal.run(
        tenant,
        actor,
        key,
        "RescueMoved",
        c.reason,
        List.of(id, c),
        () -> {
          var m =
              db.sql(OWN + " and m.review_id=?")
                  .params(tenant, actor, id)
                  .query(Assignment.class)
                  .optional()
                  .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
          if (m.original != (c.action == TravelAction.LOCATE))
            throw new ResponseStatusException(FORBIDDEN);
          if (c.action != TravelAction.LOCATE && !c.point.equals(m.point))
            throw new ResponseStatusException(CONFLICT);
          var route = path(tenant, m, c.point);
          var step =
              db.sql(
                      """
        insert into rescue_step(tenant_id,review_id,actor,action,point,vertices,seconds,meters,reason)
        values(?,?,?,?,?,string_to_array(?,','),?,?,?) returning id
        """)
                  .params(
                      tenant,
                      id,
                      actor,
                      c.action.name(),
                      c.point,
                      String.join(",", route.vertices()),
                      route.seconds(),
                      route.meters(),
                      c.reason.trim())
                  .query(UUID.class)
                  .single();
          db.sql(
                  """
        insert into domain_outbox(tenant_id,aggregate_id,aggregate_version,event_type,correlation_id,causation_id,payload)
        values(?,?,1,'RescueMoved',current_setting('atlas.correlation_id')::uuid,?,
         jsonb_build_object('reviewId',?::uuid,'action',?::text,'meters',?::int,'seconds',?::int))
        """)
              .params(tenant, step, key, id, c.action.name(), route.meters(), route.seconds())
              .update();
          return new Journal.Change(
              step,
              null,
              Map.of(
                  "reviewId",
                  id,
                  "action",
                  c.action,
                  "point",
                  c.point,
                  "meters",
                  route.meters(),
                  "seconds",
                  route.seconds()));
        });
  }

  @PostMapping("/driver/rescues/{id}/handover")
  @Transactional(timeout = 10)
  Journal.Receipt transferRescue(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @PathVariable UUID id,
      @Valid @RequestBody HandOver c) {
    var actor = driver(jwt, tenant);
    if (new HashSet<>(c.labels).size() != c.labels.size())
      throw new ResponseStatusException(BAD_REQUEST);
    return journal.run(
        tenant,
        actor,
        key,
        "RescueHandoverRecorded",
        c.reason,
        List.of(id, c),
        () -> {
          var m =
              db.sql(OWN + " and m.review_id=?")
                  .params(tenant, actor, id)
                  .query(Assignment.class)
                  .optional()
                  .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
          if (m.original != (c.action == TransferAction.OFFER))
            throw new ResponseStatusException(FORBIDDEN);
          var labels = String.join(",", c.labels.stream().sorted().toList());
          var transfer =
              db.sql(
                      """
        insert into rescue_handover(tenant_id,review_id,actor,action,labels,reason)
        values(?,?,?,?,string_to_array(?,','),?) returning id
        """)
                  .params(tenant, id, actor, c.action.name(), labels, c.reason.trim())
                  .query(UUID.class)
                  .single();
          db.sql(
                  """
        insert into domain_outbox(tenant_id,aggregate_id,aggregate_version,event_type,correlation_id,causation_id,payload)
        values(?,?,1,'RescueHandoverRecorded',current_setting('atlas.correlation_id')::uuid,?,
          jsonb_build_object('reviewId',?::uuid,'action',?::text,'packages',?::int))
        """)
              .params(tenant, transfer, key, id, c.action.name(), c.labels.size())
              .update();
          return new Journal.Change(
              transfer,
              null,
              Map.of("reviewId", id, "action", c.action, "packages", c.labels.size()));
        });
  }
}
