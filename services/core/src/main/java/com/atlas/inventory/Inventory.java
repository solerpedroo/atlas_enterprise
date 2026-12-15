package com.atlas.inventory;

import static org.springframework.http.HttpStatus.*;

import com.atlas.audit.Journal;
import com.atlas.audit.Journal.*;
import com.atlas.identity.SiteAccess;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.time.*;
import java.util.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1")
class Inventory {
  private final Ledger ledger;
  private final Journal journal;
  private final SiteAccess access;
  private final JdbcClient db;

  Inventory(Ledger ledger, Journal journal, SiteAccess access, JdbcClient db) {
    this.ledger = ledger;
    this.journal = journal;
    this.access = access;
    this.db = db;
  }

  record Balance(
      UUID id,
      UUID productId,
      String sku,
      String name,
      String uom,
      String location,
      String lot,
      LocalDate expiresOn,
      long physical,
      long reserved,
      long blocked,
      long available,
      long version) {}

  record Movement(
      UUID id,
      UUID stockId,
      UUID reference,
      String kind,
      long physicalDelta,
      long reservedDelta,
      long blockedDelta,
      String reason,
      Instant occurredAt) {}

  record Reserve(
      @NotNull UUID siteId,
      @NotNull UUID productId,
      @Positive long quantity,
      @Min(1) @Max(10080) int minutes) {}

  record Release(@NotNull UUID siteId, @NotBlank @Size(max = 200) String reason) {}

  record ReceiptInput(
      @NotNull UUID siteId,
      @NotNull UUID locationId,
      @NotNull UUID productId,
      @NotNull @Pattern(regexp = "[A-Z0-9_-]{1,64}") String lot,
      LocalDate expiresOn,
      @Positive long quantity,
      boolean quarantine,
      @NotBlank @Size(max = 200) String reason) {}

  record Transfer(
      @NotNull UUID siteId,
      @NotNull UUID stockId,
      @NotNull UUID destinationSiteId,
      @NotNull UUID destinationId,
      @Positive long quantity,
      @Positive long version,
      @NotBlank @Size(max = 200) String reason) {}

  record Arrival(
      @NotNull UUID siteId, @Positive long quantity, @NotBlank @Size(max = 200) String reason) {}

  record Inspection(
      @NotNull UUID siteId,
      @NotNull UUID stockId,
      @Positive long quantity,
      @Positive long version,
      boolean block,
      @NotBlank @Size(max = 200) String reason) {}

  record Allocation(UUID id, UUID productId, long quantity, Instant expiresAt, UUID orderLineId) {}

  private int offset(int page) {
    if (page < 0 || page > 100000) throw new ResponseStatusException(BAD_REQUEST);
    return page * 50;
  }

  @GetMapping("/inventory/balances")
  List<Balance> balances(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam UUID siteId,
      @RequestParam(required = false) UUID productId,
      @RequestParam(defaultValue = "") String sku,
      @RequestParam(defaultValue = "") String lot,
      @RequestParam(defaultValue = "0") int page) {
    access.require(jwt, tenant, siteId, false);
    return db.sql(
            """
 select s.id,l.product_id,p.sku,p.name,p.uom,b.code location,l.code lot,l.expires_on,s.physical,s.reserved,s.blocked,
 case when l.expires_on<(now() at time zone w.zone)::date then 0 else s.physical-s.reserved-s.blocked end available,s.version
 from stock s join inventory_lot l on l.tenant_id=s.tenant_id and l.id=s.lot_id
 join product p on p.id=l.product_id and p.tenant_id=l.tenant_id
 join site w on w.tenant_id=s.tenant_id and w.id=s.site_id
 join location b on b.tenant_id=s.tenant_id and b.id=s.location_id
 where s.tenant_id=? and s.site_id=? and l.product_id=coalesce(?::uuid,l.product_id)
 and starts_with(p.sku,upper(?)) and starts_with(l.code,upper(?))
 order by p.sku,l.expires_on nulls last,l.created_at,s.id limit 50 offset ?
 """)
        .params(tenant, siteId, productId, sku.trim(), lot.trim(), offset(page))
        .query(Balance.class)
        .list();
  }

  @GetMapping("/inventory/movements")
  List<Movement> movements(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam UUID siteId,
      @RequestParam UUID stockId,
      @RequestParam(required = false) LocalDate fromDate,
      @RequestParam(required = false) LocalDate toDate,
      @RequestParam(defaultValue = "0") int page) {
    access.require(jwt, tenant, siteId, false);
    if (fromDate != null && toDate != null && fromDate.isAfter(toDate))
      throw new ResponseStatusException(BAD_REQUEST);
    return db.sql(
            """
 select m.id,m.stock_id,m.reference,m.kind,m.physical_delta,m.reserved_delta,m.blocked_delta,m.reason,m.occurred_at
 from stock_movement m join stock s on s.id=m.stock_id and s.tenant_id=m.tenant_id
 join site w on w.tenant_id=s.tenant_id and w.id=s.site_id
 where m.tenant_id=? and s.site_id=? and s.id=?
 and m.occurred_at>=coalesce(?::date::timestamp at time zone w.zone,'-infinity'::timestamptz)
 and m.occurred_at<coalesce((?::date+1)::timestamp at time zone w.zone,'infinity'::timestamptz)
 order by m.occurred_at desc,m.id limit 50 offset ?
 """)
        .params(tenant, siteId, stockId, fromDate, toDate, offset(page))
        .query(Movement.class)
        .list();
  }

  @GetMapping("/reservations")
  List<Allocation> reservations(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam UUID siteId,
      @RequestParam(defaultValue = "0") int page) {
    access.require(jwt, tenant, siteId, false);
    return db.sql(
            "select id,product_id,quantity,expires_at,order_line_id from reservation where tenant_id=? and site_id=? and released_at is null order by expires_at,id limit 50 offset ?")
        .params(tenant, siteId, offset(page))
        .query(Allocation.class)
        .list();
  }

  @PostMapping("/reservations")
  Receipt reserve(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @Valid @RequestBody Reserve r) {
    var actor = access.require(jwt, tenant, r.siteId, true);
    return journal.run(
        tenant,
        actor,
        key,
        "StockReserved",
        "Reserva manual",
        r,
        () -> ledger.reserve(tenant, r.siteId, r.productId, r.quantity, r.minutes));
  }

  @PostMapping("/reservations/{id}/release")
  Receipt release(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @PathVariable UUID id,
      @Valid @RequestBody Release r) {
    var actor = access.require(jwt, tenant, r.siteId, true);
    return journal.run(
        tenant,
        actor,
        key,
        "StockReleased",
        r.reason,
        List.of(id, r),
        () -> {
          if (db.sql(
                  "select exists(select from reservation where tenant_id=? and site_id=? and id=? and order_line_id is not null)")
              .params(tenant, r.siteId, id)
              .query(Boolean.class)
              .single()) throw new ResponseStatusException(CONFLICT);
          return ledger.release(tenant, r.siteId, id, r.reason);
        });
  }

  @PostMapping("/inventory/receipts")
  Receipt receive(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @Valid @RequestBody ReceiptInput r) {
    var actor = access.require(jwt, tenant, r.siteId, true);
    return journal.run(
        tenant,
        actor,
        key,
        "GoodsReceived",
        r.reason,
        r,
        () -> {
          boolean perishable =
              db.sql(
                      "select perishable from product where tenant_id=? and id=? and active for share")
                  .params(tenant, r.productId)
                  .query(Boolean.class)
                  .optional()
                  .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
          if (perishable && r.expiresOn == null)
            throw new ResponseStatusException(UNPROCESSABLE_ENTITY);
          UUID lot = UUID.randomUUID();
          db.sql(
                  "insert into inventory_lot(tenant_id,id,product_id,code,expires_on) values(?,?,?,?,?)")
              .params(tenant, lot, r.productId, r.lot, r.expiresOn)
              .update();
          UUID id = ledger.position(tenant, r.siteId, r.locationId, lot);
          ledger.move(
              tenant, id, lot, "RECEIVE", r.quantity, 0, r.quarantine ? r.quantity : 0, r.reason);
          return new Change(id, null, ledger.lock(tenant, r.siteId, id));
        });
  }

  @PostMapping("/inventory/inspections")
  Receipt inspect(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @Valid @RequestBody Inspection r) {
    var actor = access.require(jwt, tenant, r.siteId, true);
    return journal.run(
        tenant,
        actor,
        key,
        "StockInspected",
        r.reason,
        r,
        () -> {
          var p = ledger.lock(tenant, r.siteId, r.stockId);
          if (p.version() != r.version) throw new ResponseStatusException(CONFLICT);
          ledger.move(
              tenant,
              p.id(),
              key,
              r.block ? "BLOCK" : "UNBLOCK",
              0,
              0,
              r.block ? r.quantity : -r.quantity,
              r.reason);
          return new Change(p.id(), p, ledger.lock(tenant, r.siteId, r.stockId));
        });
  }

  @PostMapping("/inventory/transfers")
  Receipt send(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @Valid @RequestBody Transfer r) {
    var actor = access.require(jwt, tenant, r.siteId, true);
    access.require(jwt, tenant, r.destinationSiteId, true);
    return journal.run(
        tenant,
        actor,
        key,
        "TransferStarted",
        r.reason,
        r,
        () -> {
          if (!db.sql(
                  "select exists(select 1 from location where tenant_id=? and site_id=? and id=?)")
              .params(tenant, r.destinationSiteId, r.destinationId)
              .query(Boolean.class)
              .single()) throw new ResponseStatusException(NOT_FOUND);
          return ledger.send(
              tenant, r.siteId, r.stockId, r.destinationId, r.quantity, r.version, r.reason);
        });
  }

  @PostMapping("/inventory/transfers/{id}/arrive")
  Receipt arrive(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @PathVariable UUID id,
      @Valid @RequestBody Arrival r) {
    var actor = access.require(jwt, tenant, r.siteId, true);
    return journal.run(
        tenant,
        actor,
        key,
        "TransferArrived",
        r.reason,
        List.of(id, r),
        () -> ledger.arrive(tenant, r.siteId, id, r.quantity, r.reason));
  }
}
