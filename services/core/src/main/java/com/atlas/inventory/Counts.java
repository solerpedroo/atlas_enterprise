package com.atlas.inventory;

import static org.springframework.http.HttpStatus.*;

import com.atlas.audit.Journal;
import com.atlas.audit.Journal.*;
import com.atlas.identity.Access;
import com.atlas.identity.SiteAccess;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.time.Instant;
import java.util.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/inventory/counts")
class Counts {
  private final JdbcClient db;
  private final Journal journal;
  private final SiteAccess scope;
  private final Access access;
  private final Ledger ledger;

  Counts(JdbcClient db, Journal journal, SiteAccess scope, Access access, Ledger ledger) {
    this.db = db;
    this.journal = journal;
    this.scope = scope;
    this.access = access;
    this.ledger = ledger;
  }

  record Start(@NotNull UUID siteId, @NotNull UUID stockId) {}

  record Observation(
      @NotNull UUID siteId,
      @NotNull @PositiveOrZero Long counted,
      @NotBlank @Size(max = 200) String reason) {}

  record Approval(
      @NotNull UUID siteId, UUID reservationId, @NotBlank @Size(max = 200) String reason) {}

  record Session(
      UUID id,
      UUID stockId,
      UUID openedBy,
      long expected,
      long stockVersion,
      Long counted,
      String reason,
      String state,
      Instant openedAt,
      UUID pickingReservation) {}

  private static final String QUERY =
      """
 select c.id,c.stock_id,c.opened_by,c.expected,c.stock_version,c.counted,c.reason,c.state,c.opened_at,t.reservation_id picking_reservation
 from count_session c join stock s on s.id=c.stock_id and s.tenant_id=c.tenant_id
 left join short_pick e on e.tenant_id=c.tenant_id and e.count_id=c.id
 left join pick_task t on t.tenant_id=e.tenant_id and t.id=e.task_id and t.state='SHORT'
 where c.tenant_id=? and s.site_id=?
 """;

  @GetMapping
  List<Session> list(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam UUID siteId,
      @RequestParam UUID stockId,
      @RequestParam(defaultValue = "0") int page) {
    scope.require(jwt, tenant, siteId, false);
    if (page < 0 || page > 10000) throw new ResponseStatusException(BAD_REQUEST);
    return db.sql(QUERY + " and c.stock_id=? order by opened_at desc,c.id limit 20 offset ?")
        .params(tenant, siteId, stockId, page * 20)
        .query(Session.class)
        .list();
  }

  private Session get(UUID tenant, UUID site, UUID id) {
    return db.sql(QUERY + " and c.id=? for update of c")
        .params(tenant, site, id)
        .query(Session.class)
        .optional()
        .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
  }

  @PostMapping
  Receipt start(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @Valid @RequestBody Start r) {
    var actor = scope.require(jwt, tenant, r.siteId, true);
    if (!access.require(jwt, tenant, false).role().equals("WAREHOUSE"))
      throw new ResponseStatusException(FORBIDDEN);
    return journal.run(
        tenant,
        actor,
        key,
        "CountOpened",
        "Contagem cíclica",
        r,
        () -> {
          var stock = ledger.lock(tenant, r.siteId, r.stockId);
          var id = UUID.randomUUID();
          db.sql(
                  "insert into count_session(tenant_id,id,stock_id,opened_by,expected,stock_version) values(?,?,?,?,?,?)")
              .params(tenant, id, r.stockId, actor, stock.physical(), stock.version())
              .update();
          return new Change(id, null, get(tenant, r.siteId, id));
        });
  }

  @PostMapping("/{id}/observe")
  Receipt count(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @PathVariable UUID id,
      @Valid @RequestBody Observation r) {
    var actor = scope.require(jwt, tenant, r.siteId, true);
    return journal.run(
        tenant,
        actor,
        key,
        "CountObserved",
        r.reason,
        List.of(id, r),
        () -> {
          var c = get(tenant, r.siteId, id);
          if (!actor.equals(c.openedBy)) throw new ResponseStatusException(FORBIDDEN);
          if (!c.state.equals("OPEN")) throw new ResponseStatusException(CONFLICT);
          db.sql(
                  "update count_session set counted=?,reason=?,state='COUNTED' where tenant_id=? and id=?")
              .params(r.counted, r.reason, tenant, id)
              .update();
          return new Change(id, c, get(tenant, r.siteId, id));
        });
  }

  @PostMapping("/{id}/reconcile")
  Receipt approve(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @PathVariable UUID id,
      @Valid @RequestBody Approval r) {
    access.require(jwt, tenant, true);
    var actor = scope.require(jwt, tenant, r.siteId, true);
    var result =
        journal.run(
            tenant,
            actor,
            key,
            "CountReviewed",
            r.reason,
            List.of(id, r),
            () -> {
              var c = get(tenant, r.siteId, id);
              if (c.openedBy.equals(actor)) throw new ResponseStatusException(FORBIDDEN);
              if (!c.state.equals("COUNTED")) throw new ResponseStatusException(CONFLICT);
              var shortage =
                  db.sql(
                          """
               select t.reservation_id from short_pick e join pick_task t on t.tenant_id=e.tenant_id and t.id=e.task_id
               join reservation r on r.tenant_id=t.tenant_id and r.id=t.reservation_id
               where e.tenant_id=? and e.count_id=? and t.state='SHORT' and r.released_at is null for update of r,t
               """)
                      .params(tenant, id)
                      .query(UUID.class)
                      .optional();
              if (!Objects.equals(r.reservationId, shortage.orElse(null)))
                throw new ResponseStatusException(CONFLICT);
              var stock = ledger.lock(tenant, r.siteId, c.stockId);
              boolean stale = stock.version() != c.stockVersion;
              if (shortage.isPresent() && !stale) {
                ledger.release(tenant, r.siteId, shortage.get(), r.reason);
                stock = ledger.lock(tenant, r.siteId, c.stockId);
                if (c.counted < stock.reserved() + stock.blocked())
                  throw new ResponseStatusException(CONFLICT);
              }
              if (stale || c.counted < stock.reserved() + stock.blocked()) {
                db.sql(
                        "update count_session set state='STALE',closed_at=now() where tenant_id=? and id=?")
                    .params(tenant, id)
                    .update();
              } else {
                long delta = c.counted - c.expected;
                if (delta != 0) ledger.move(tenant, c.stockId, id, "ADJUST", delta, 0, 0, r.reason);
                db.sql(
                        "update count_session set approved_by=?,state='RECONCILED',closed_at=now() where tenant_id=? and id=?")
                    .params(actor, tenant, id)
                    .update();
              }
              return new Change(id, c, get(tenant, r.siteId, id));
            });
    if (db.sql("select state from count_session where tenant_id=? and id=?")
        .params(tenant, id)
        .query(String.class)
        .single()
        .equals("STALE"))
      throw new ResponseStatusException(CONFLICT, "Contagem obsoleta. Refaça a contagem.");
    return result;
  }
}
