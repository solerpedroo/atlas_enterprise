package com.atlas.warehouse;

import static org.springframework.http.HttpStatus.*;

import com.atlas.audit.Journal;
import com.atlas.identity.*;
import com.atlas.inventory.PickStock;
import com.atlas.warehouse.Picking.*;
import com.fasterxml.jackson.core.JsonProcessingException;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.util.*;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/warehouse/picking/{run}")
class PickExecution {
  private final JdbcClient db;
  private final Journal journal;
  private final SiteAccess sites;
  private final Access auth;
  private final Picking plans;
  private final PickStock stock;

  PickExecution(
      JdbcClient db,
      Journal journal,
      SiteAccess sites,
      Access auth,
      Picking plans,
      PickStock stock) {
    this.db = db;
    this.journal = journal;
    this.sites = sites;
    this.auth = auth;
    this.plans = plans;
    this.stock = stock;
  }

  record StartWave(
      @NotNull UUID siteId,
      @NotNull @Pattern(regexp = "[a-f0-9]{64}") String inputHash,
      @NotBlank @Size(max = 200) String reason) {}

  record PickScan(
      @NotNull UUID siteId,
      @Positive int version,
      @Positive long stockVersion,
      @NotBlank @Size(max = 40) String sku,
      @NotBlank @Size(max = 64) String lot,
      @NotNull @PositiveOrZero Long quantity,
      @PositiveOrZero Long counted,
      @NotBlank @Size(max = 200) String reason) {}

  record PickStep(
      UUID id,
      UUID movementId,
      UUID reservationId,
      UUID stockId,
      String location,
      String sku,
      String lot,
      long quantity,
      int tour,
      int position,
      String state,
      int version,
      long stockVersion,
      UUID stagedStock,
      UUID countId,
      String countState,
      Long counted,
      Long found,
      Long expected) {}

  private static final String STEPS =
      """
 select p.*, (select e.found from short_pick e where e.tenant_id=p.tenant_id and e.count_id=p.count_id) found,
 (select c.expected from count_session c where c.tenant_id=p.tenant_id and c.id=p.count_id) expected
 from pick_progress p where tenant_id=? and site_id=? and run_id=?
 """;

  @GetMapping("/tasks")
  List<PickStep> tasks(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @PathVariable UUID run,
      @RequestParam UUID siteId) {
    sites.require(jwt, tenant, siteId, false);
    return db.sql(STEPS + " order by tour,position")
        .params(tenant, siteId, run)
        .query(PickStep.class)
        .list();
  }

  private void event(
      UUID tenant, UUID site, UUID key, UUID resource, UUID run, int version, String action) {
    db.sql(
            """
 insert into domain_outbox(tenant_id,aggregate_id,aggregate_version,event_type,correlation_id,causation_id,payload)
 values(?,?,?,?,current_setting('atlas.correlation_id')::uuid,?,jsonb_build_object('siteId',?::uuid,'runId',?::uuid))
 """)
        .params(tenant, resource, version, action, key, site, run)
        .update();
  }

  private PickDetail plan(UUID tenant, UUID site, UUID run) {
    try {
      return plans.restore(tenant, site, run);
    } catch (JsonProcessingException e) {
      throw new IllegalStateException(e);
    }
  }

  @PostMapping("/start")
  Journal.Receipt start(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @PathVariable UUID run,
      @Valid @RequestBody StartWave r) {
    var actor = sites.require(jwt, tenant, r.siteId, true);
    return journal.run(
        tenant,
        actor,
        key,
        "PickWaveStarted",
        r.reason,
        List.of(run, r),
        () -> {
          int revision =
              db.sql(
                      "select revision from warehouse_floor where tenant_id=? and site_id=? for update")
                  .params(tenant, r.siteId)
                  .query(Integer.class)
                  .optional()
                  .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
          var original = plan(tenant, r.siteId, run);
          var job = original.job();
          if (!job.state().equals("SUCCEEDED")
              || !r.inputHash.equals(job.inputHash())
              || job.layoutRevision() != revision
              || !r.inputHash.equals(original.result().inputHash()))
            throw new ResponseStatusException(CONFLICT);
          stock.lock(
              tenant,
              r.siteId,
              original.sources().stream().map(PickSource::reservationId).toList());
          var ids = original.sources().stream().map(PickSource::movementId).toList();
          var current = plans.current(tenant, r.siteId, ids);
          var g = original.graph();
          var cmd =
              new PickCommand(
                  r.siteId, revision, job.staging(), ids, g.maxMassG(), g.maxVolumeMm3(), r.reason);
          if (!current.equals(original.sources()) || !plans.graph(tenant, cmd, current).equals(g))
            throw new ResponseStatusException(CONFLICT);
          PickValidation.verify(g, original.result());
          var byId = new HashMap<UUID, PickSource>();
          current.forEach(s -> byId.put(s.movementId(), s));
          int trip = 0;
          for (var tour : original.result().proposal().tours()) {
            trip++;
            int sequence = 0;
            for (var movement : tour.tasks()) {
              var source = byId.get(movement);
              db.sql(
                      """
 insert into pick_task(tenant_id,site_id,run_id,tour,position,movement_id,reservation_id,stock_id,quantity)
 values(?,?,?,?,?,?,?,?,?)
 """)
                  .params(
                      tenant,
                      r.siteId,
                      run,
                      trip,
                      ++sequence,
                      movement,
                      source.reservationId(),
                      source.stockId(),
                      source.quantity())
                  .update();
            }
          }
          event(tenant, r.siteId, key, run, run, 3, "PickWaveStarted");
          return new Journal.Change(run, job, Map.of("tasks", ids.size(), "tours", trip));
        });
  }

  private PickStep step(UUID tenant, UUID site, UUID run, UUID id) {
    return db.sql(STEPS + " and id=?")
        .params(tenant, site, run, id)
        .query(PickStep.class)
        .optional()
        .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
  }

  @PostMapping("/tasks/{id}")
  Journal.Receipt confirm(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @PathVariable UUID run,
      @PathVariable UUID id,
      @Valid @RequestBody PickScan r) {
    var actor = sites.require(jwt, tenant, r.siteId, true);
    return journal.run(
        tenant,
        actor,
        key,
        "PickScanned",
        r.reason,
        List.of(run, id, r),
        () -> {
          var initial = step(tenant, r.siteId, run, id);
          stock.lock(tenant, r.siteId, List.of(initial.reservationId));
          db.sql("select id from pick_task where tenant_id=? and id=? for update")
              .params(tenant, id)
              .query(UUID.class)
              .single();
          var t = step(tenant, r.siteId, run, id);
          if (!t.state.equals("READY")
              || r.version != t.version
              || r.stockVersion != t.stockVersion
              || db.sql(
                      """
 select exists(select from pick_task where tenant_id=? and run_id=? and tour=? and position<? and state in ('READY','SHORT'))
 """)
                  .params(tenant, run, t.tour, t.position)
                  .query(Boolean.class)
                  .single()) throw new ResponseStatusException(CONFLICT);
          if (!t.sku.equals(r.sku) || !t.lot.equals(r.lot) || r.quantity > t.quantity)
            throw new ResponseStatusException(UNPROCESSABLE_ENTITY);
          var load = new PickStock.Load(t.stockId, t.reservationId, t.quantity, r.stockVersion);
          if (r.quantity == t.quantity) {
            if (r.counted != null) throw new ResponseStatusException(UNPROCESSABLE_ENTITY);
            UUID staging =
                db.sql(
                        """
 select r.staging from picking_run r join pick_source s on s.tenant_id=r.tenant_id and s.site_id=r.site_id
 where r.tenant_id=? and r.id=? and s.movement_id=?
 """)
                    .params(tenant, run, t.movementId)
                    .query(UUID.class)
                    .optional()
                    .orElseThrow(() -> new ResponseStatusException(CONFLICT));
            var dest = stock.stage(tenant, r.siteId, load, staging, r.reason);
            db.sql(
                    "update pick_task set state='STAGED',version=version+1,transfer_id=?,staged_stock=? where tenant_id=? and id=?")
                .params(dest.transfer(), dest.stock(), tenant, id)
                .update();
            event(tenant, r.siteId, key, id, run, t.version + 1, "PickStaged");
          } else {
            if (!auth.require(jwt, tenant, false).role().equals("WAREHOUSE"))
              throw new ResponseStatusException(FORBIDDEN);
            if (r.counted == null) throw new ResponseStatusException(UNPROCESSABLE_ENTITY);
            UUID count =
                stock.report(tenant, r.siteId, load, r.quantity, r.counted, actor, r.reason);
            db.sql(
                    "insert into short_pick(tenant_id,task_id,version,count_id,found) values(?,?,?,?,?)")
                .params(tenant, id, t.version + 1, count, r.quantity)
                .update();
            db.sql(
                    "update pick_task set state='SHORT',version=version+1 where tenant_id=? and id=?")
                .params(tenant, id)
                .update();
            event(tenant, r.siteId, key, id, run, t.version + 1, "ShortPickReported");
          }
          return new Journal.Change(id, t, step(tenant, r.siteId, run, id));
        });
  }
}
