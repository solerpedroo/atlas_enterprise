package com.atlas.inventory;

import static org.springframework.http.HttpStatus.*;

import com.atlas.audit.Journal;
import com.atlas.audit.Journal.*;
import com.atlas.identity.SiteAccess;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.util.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/inventory")
class Issues {
  private final JdbcClient db;
  private final SiteAccess access;
  private final Journal journal;
  private final Ledger ledger;

  Issues(JdbcClient db, SiteAccess access, Journal journal, Ledger ledger) {
    this.db = db;
    this.access = access;
    this.journal = journal;
    this.ledger = ledger;
  }

  enum Disposition {
    CONSUME,
    SCRAP
  }

  record Issue(
      @NotNull UUID siteId,
      @NotNull UUID stockId,
      @Positive long version,
      @Positive long quantity,
      @NotNull Disposition kind,
      @NotBlank @Size(max = 200) String reason) {}

  record ReturnInput(
      @NotNull UUID siteId,
      @NotNull UUID stockId,
      @Positive long version,
      @Positive long quantity,
      @NotBlank @Size(max = 200) String reason) {}

  @PostMapping("/issues")
  Receipt issue(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @Valid @RequestBody Issue r) {
    var actor = access.require(jwt, tenant, r.siteId, true);
    return journal.run(
        tenant,
        actor,
        key,
        "MaterialIssued",
        r.reason,
        r,
        () -> {
          var p = ledger.lock(tenant, r.siteId, r.stockId);
          if (p.version() != r.version
              || r.quantity > p.available()
              || r.kind == Disposition.CONSUME && !ledger.fresh(tenant, r.stockId))
            throw new ResponseStatusException(CONFLICT);
          var movement =
              ledger.move(tenant, r.stockId, key, r.kind.name(), -r.quantity, 0, 0, r.reason);
          return new Change(movement, p, ledger.lock(tenant, r.siteId, r.stockId));
        });
  }

  @PostMapping("/issues/{movement}/returns")
  Receipt receiveReturn(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @PathVariable UUID movement,
      @Valid @RequestBody ReturnInput r) {
    var actor = access.require(jwt, tenant, r.siteId, true);
    return journal.run(
        tenant,
        actor,
        key,
        "MaterialReturned",
        r.reason,
        List.of(movement, r),
        () -> {
          var p = ledger.lock(tenant, r.siteId, r.stockId);
          if (p.version() != r.version) throw new ResponseStatusException(CONFLICT);
          long remaining =
              db.sql(
                      """
        select -m.physical_delta-coalesce((select sum(b.physical_delta) from stock_movement b
         where b.tenant_id=m.tenant_id and b.stock_id=m.stock_id and b.kind='RETURN' and b.reference=m.id),0)
        from stock_movement m where m.tenant_id=? and m.stock_id=? and m.id=? and m.kind='CONSUME'
        """)
                  .params(tenant, r.stockId, movement)
                  .query(Long.class)
                  .optional()
                  .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
          if (r.quantity > remaining) throw new ResponseStatusException(CONFLICT);
          var id =
              ledger.move(
                  tenant, r.stockId, movement, "RETURN", r.quantity, 0, r.quantity, r.reason);
          return new Change(id, p, ledger.lock(tenant, r.siteId, r.stockId));
        });
  }
}
