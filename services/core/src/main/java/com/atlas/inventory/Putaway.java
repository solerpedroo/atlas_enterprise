package com.atlas.inventory;

import static org.springframework.http.HttpStatus.*;

import com.atlas.audit.Journal;
import com.atlas.identity.SiteAccess;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.time.*;
import java.util.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.transaction.annotation.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/warehouse/putaway")
class Putaway {
  private final Ledger ledger;
  private final Journal journal;
  private final SiteAccess access;
  private final JdbcClient db;

  Putaway(Ledger ledger, Journal journal, SiteAccess access, JdbcClient db) {
    this.ledger = ledger;
    this.journal = journal;
    this.access = access;
    this.db = db;
  }

  record PutawayTask(
      UUID id,
      UUID stockId,
      String sku,
      String lot,
      LocalDate expiresOn,
      long physical,
      long reserved,
      long blocked,
      long available,
      long stockVersion,
      int layoutRevision,
      int version,
      Instant createdAt) {}

  record BinOption(UUID destination, String code, long quantity, long distanceMm, int tier) {}

  record PutawayProposal(
      PutawayTask task, long outflow30d, int rejected, List<BinOption> options) {}

  enum Decision {
    ACCEPT,
    REJECT,
    RESET
  }

  record PutawayCommand(
      @NotNull UUID siteId,
      @Positive int version,
      @Positive long stockVersion,
      @Positive int layoutRevision,
      @NotNull Decision action,
      UUID destination,
      @PositiveOrZero long quantity,
      @NotBlank @Size(max = 200) String reason) {}

  @GetMapping
  List<PutawayTask> tasks(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam UUID siteId,
      @RequestParam(defaultValue = "0") int page) {
    access.require(jwt, tenant, siteId, false);
    if (page < 0 || page > 100000) throw new ResponseStatusException(BAD_REQUEST);
    return db.sql(
            "select * from putaway_open where tenant_id=? and site_id=? order by created_at,id limit 50 offset ?")
        .params(tenant, siteId, page * 50)
        .query(PutawayTask.class)
        .list();
  }

  @GetMapping("/{id}")
  @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
  PutawayProposal read(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam UUID siteId,
      @PathVariable UUID id) {
    access.require(jwt, tenant, siteId, false);
    return propose(tenant, siteId, id);
  }

  private PutawayProposal propose(UUID tenant, UUID site, UUID id) {
    var task =
        db.sql("select * from putaway_open where tenant_id=? and site_id=? and id=?")
            .params(tenant, site, id)
            .query(PutawayTask.class)
            .optional()
            .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
    if (task.available == 0 || task.layoutRevision == 0)
      return new PutawayProposal(task, 0, 0, List.of());
    long flow =
        db.sql(
                """
 select coalesce(-sum(m.physical_delta),0) from putaway_open t
 join inventory_lot l on l.tenant_id=t.tenant_id and l.product_id=t.product_id
 join stock s on s.tenant_id=l.tenant_id and s.lot_id=l.id and s.site_id=t.site_id
 join stock_movement m on m.tenant_id=s.tenant_id and m.stock_id=s.id
 where t.tenant_id=? and t.id=? and m.kind in ('CONSUME','SHIP') and m.occurred_at>=now()-interval '30 days'
 """)
            .params(tenant, id)
            .query(Long.class)
            .single();
    List<UUID> rejected =
        db.sql(
                """
 select c.destination from putaway_choice c where tenant_id=? and task_id=? and stock_version=? and layout_revision=? and action='REJECT'
 and version>coalesce((select max(version) from putaway_choice where tenant_id=c.tenant_id and task_id=c.task_id and action='RESET'),0)
 """)
            .params(tenant, id, task.stockVersion, task.layoutRevision)
            .query(UUID.class)
            .list();
    var options =
        db.sql(
                """
 with candidates as (
 select b.id destination,b.code,b.tier,b.y_mm,
 least(t.available,floor((b.max_mass_g-coalesce(v.mass,0))/t.mass_g),
 floor((b.width_mm::numeric*b.height_mm*b.depth_mm-coalesce(v.volume,0))/(t.width_mm::numeric*t.height_mm*t.depth_mm)))::bigint quantity,
 coalesce((select min(abs((b.x_mm+b.width_mm/2)-(d.x_mm+d.width_mm/2))+abs((b.z_mm+b.depth_mm/2)-(d.z_mm+d.depth_mm/2)))
 from warehouse_place d where d.tenant_id=b.tenant_id and d.site_id=b.site_id and d.kind='DOCK'),
 b.x_mm+b.width_mm/2+b.z_mm+b.depth_mm/2) distance_mm
 from putaway_open t join warehouse_place b on b.tenant_id=t.tenant_id and b.site_id=t.site_id
 cross join lateral (select sum(mass_g) mass,sum(volume_mm3) volume from warehouse_load where tenant_id=b.tenant_id and location_id=b.id) v
 where t.tenant_id=:tenant and t.id=:task and b.kind='BIN' and b.temperature=t.temperature
 and (b.product_id is null or b.product_id=t.product_id) and b.id not in (:excluded)
 and b.width_mm>=t.width_mm and b.depth_mm>=t.depth_mm and b.height_mm>=t.height_mm
 )
 select * from candidates where quantity>0 order by quantity desc,
 distance_mm+y_mm*case when :fast then 4 else 1 end, tier,code limit 5
 """)
            .param("tenant", tenant)
            .param("task", id)
            .param("excluded", rejected.isEmpty() ? List.of(new UUID(0, 0)) : rejected)
            .param("fast", flow >= task.physical)
            .query(BinOption.class)
            .list();
    return new PutawayProposal(task, flow, rejected.size(), options);
  }

  @PostMapping("/{id}")
  Journal.Receipt decide(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @PathVariable UUID id,
      @Valid @RequestBody PutawayCommand r) {
    var actor = access.require(jwt, tenant, r.siteId, true);
    return journal.run(
        tenant,
        actor,
        key,
        "PutawayDecided",
        r.reason,
        Map.of("task", id, "decision", r),
        () -> {
          UUID source =
              db.sql(
                      "select stock_id from putaway_task where tenant_id=? and site_id=? and id=? for update")
                  .params(tenant, r.siteId, id)
                  .query(UUID.class)
                  .optional()
                  .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
          var stock = ledger.lock(tenant, r.siteId, source);
          if (stock.version() != r.stockVersion || stock.physical() == 0)
            throw new ResponseStatusException(CONFLICT);
          int revision =
              db.sql(
                      "select revision from warehouse_floor where tenant_id=? and site_id=? for share")
                  .params(tenant, r.siteId)
                  .query(Integer.class)
                  .optional()
                  .orElseThrow(() -> new ResponseStatusException(CONFLICT));
          if (revision != r.layoutRevision) throw new ResponseStatusException(CONFLICT);
          var proposal = propose(tenant, r.siteId, id);
          if (proposal.task.version != r.version) throw new ResponseStatusException(CONFLICT);
          UUID transfer = null;
          if (r.action == Decision.RESET) {
            if (proposal.rejected == 0 || r.destination != null || r.quantity != 0)
              throw new ResponseStatusException(UNPROCESSABLE_ENTITY);
          } else {
            if (proposal.options.stream()
                .noneMatch(b -> b.destination.equals(r.destination) && b.quantity == r.quantity))
              throw new ResponseStatusException(CONFLICT);
            if (r.action == Decision.ACCEPT) {
              transfer =
                  ledger
                      .send(
                          tenant,
                          r.siteId,
                          source,
                          r.destination,
                          r.quantity,
                          r.stockVersion,
                          r.reason)
                      .id();
              ledger.arrive(tenant, r.siteId, transfer, r.quantity, r.reason);
            }
          }
          db.sql(
                  """
 insert into putaway_choice(tenant_id,task_id,version,actor,action,stock_version,layout_revision,destination,quantity,transfer_id,reason)
 values(?,?,?,?,?,?,?,?,?,?,?)
 """)
              .params(
                  tenant,
                  id,
                  r.version,
                  actor,
                  r.action.name(),
                  r.stockVersion,
                  revision,
                  r.destination,
                  r.quantity,
                  transfer,
                  r.reason)
              .update();
          db.sql("update putaway_task set version=version+1 where tenant_id=? and id=?")
              .params(tenant, id)
              .update();
          db.sql(
                  """
 insert into domain_outbox(tenant_id,aggregate_id,aggregate_version,event_type,correlation_id,causation_id,payload)
 values(?,?,?,'PutawayDecided',current_setting('atlas.correlation_id')::uuid,?,jsonb_build_object('siteId',?::uuid,'stockId',?::uuid,'action',?::text,'transferId',?::uuid))
 """)
              .params(tenant, id, r.version + 1, key, r.siteId, source, r.action.name(), transfer)
              .update();
          return new Journal.Change(
              id,
              proposal,
              Map.of("version", r.version + 1, "transfer", Optional.ofNullable(transfer)));
        });
  }
}
