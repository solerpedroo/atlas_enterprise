package com.atlas.planning;

import static org.springframework.http.HttpStatus.*;

import com.atlas.audit.Journal;
import com.atlas.identity.Access;
import com.atlas.planning.PlanningValidation.*;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.*;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/planning/runs")
class PlanningStudio {
  private final JdbcClient db;
  private final Access access;
  private final Journal journal;
  private final ObjectMapper json;

  PlanningStudio(JdbcClient db, Access access, Journal journal, ObjectMapper json) {
    this.db = db;
    this.access = access;
    this.journal = journal;
    this.json = json;
  }

  record PlanExtraDemand(
      @NotBlank @Pattern(regexp = "^[A-Za-z0-9._-]{1,40}$") String orderId,
      @NotBlank @Pattern(regexp = "^[A-Za-z0-9._-]{1,40}$") String site,
      @NotBlank @Pattern(regexp = "^[A-Za-z0-9._-]{1,40}$") String sku,
      @Min(1) @Max(1000000) int quantity,
      @Min(0) @Max(365) int dueDay,
      @Min(1) @Max(5) int priority,
      @Pattern(regexp = "DOMESTIC|EXPORT") String mode,
      boolean frozen,
      boolean allowLate) {}

  record PlanRunCommand(
      @Min(1) @Max(90) int horizonDays,
      @Min(0) @Max(30) int freezeDays,
      @Min(1) @Max(5) int maxPasses,
      int seed,
      @Min(100) @Max(30000) int timeLimitMs,
      UUID parentRunId,
      @Size(max = 50) List<@NotBlank @Size(max = 40) String> blockedLaneIds,
      @Size(max = 200) List<@NotBlank @Size(max = 40) String> frozenOrderIds,
      @Size(max = 50) List<@Valid PlanExtraDemand> extraDemands,
      boolean excludeExistingSupply,
      @NotBlank @Size(max = 200) String reason) {}

  record PlanActionCommand(@NotBlank @Size(max = 200) String reason) {}

  record PlanRunSummary(
      UUID id,
      UUID parentRunId,
      UUID actor,
      String state,
      int horizonDays,
      int freezeDays,
      int maxPasses,
      int seed,
      int timeLimitMs,
      String inputHash,
      String stateFingerprint,
      String reason,
      Instant createdAt,
      Instant finishedAt,
      UUID approvedBy,
      Instant approvedAt,
      UUID appliedBy,
      Instant appliedAt) {}

  record PlanDecisionView(
      UUID id,
      String action,
      UUID actor,
      String reason,
      String stateFingerprint,
      Instant occurredAt) {}

  record PlanAppliedActionView(
      UUID id,
      int seq,
      String kind,
      String refCode,
      String siteCode,
      String sku,
      int quantity,
      long costCents,
      Instant appliedAt) {}

  record PlanRunDetail(
      PlanRunSummary run,
      PlanSnapshot snapshot,
      PlanResult result,
      List<PlanDecisionView> decisions,
      List<PlanAppliedActionView> appliedActions,
      boolean stateStale,
      String currentStateFingerprint) {}

  record PlanRow(
      UUID id,
      UUID parentRunId,
      UUID actor,
      String state,
      int horizonDays,
      int freezeDays,
      int maxPasses,
      int seed,
      int timeLimitMs,
      String inputHash,
      String stateFingerprint,
      String reason,
      String snapshot,
      String result,
      Instant createdAt,
      Instant finishedAt,
      UUID approvedBy,
      Instant approvedAt,
      UUID appliedBy,
      Instant appliedAt) {}

  private UUID authorize(Jwt jwt, UUID tenant, boolean write) {
    String role = access.context(jwt, tenant).role();
    if (!Set.of("ADMIN", "PLANNER").contains(role) && (write || !"AUDITOR".equals(role)))
      throw new ResponseStatusException(FORBIDDEN);
    return UUID.fromString(jwt.getSubject());
  }

  private static String sha256(String text) {
    try {
      return HexFormat.of()
          .formatHex(
              MessageDigest.getInstance("SHA-256").digest(text.getBytes(StandardCharsets.UTF_8)));
    } catch (NoSuchAlgorithmException e) {
      throw new IllegalStateException(e);
    }
  }

  private String computeStateFingerprint(UUID tenant) {
    String stockSig =
        db.sql(
                """
   select coalesce(string_agg(id::text||':'||physical||':'||reserved||':'||blocked||':'||version,',' order by id),'')
   from stock where tenant_id=?
   """)
            .param(tenant)
            .query(String.class)
            .single();
    String orderSig =
        db.sql(
                """
   select coalesce(string_agg(id::text||':'||stage||':'||version,',' order by id),'')
   from sales_order where tenant_id=? and stage not in ('DELIVERED','CANCELLED')
   """)
            .param(tenant)
            .query(String.class)
            .single();
    String laneSig =
        db.sql(
                """
   select coalesce(string_agg(id::text||':'||active||':'||cost_cents||':'||version,',' order by id),'')
   from lane where tenant_id=?
   """)
            .param(tenant)
            .query(String.class)
            .single();
    String machSig =
        db.sql(
                """
   select coalesce(string_agg(id::text||':'||capacity||':'||capacity_version,',' order by id),'')
   from machine where tenant_id=?
   """)
            .param(tenant)
            .query(String.class)
            .single();
    String offerSig =
        db.sql(
                """
   select coalesce(string_agg(id::text||':'||revision||':'||daily_limit||':'||unit_cents,',' order by id),'')
   from current_offer where tenant_id=?
   """)
            .param(tenant)
            .query(String.class)
            .single();
    return sha256(stockSig + "|" + orderSig + "|" + laneSig + "|" + machSig + "|" + offerSig);
  }

  private static String safeCode(String raw, String fallback) {
    if (raw == null || raw.isBlank()) return fallback;
    String cleaned = raw.replaceAll("[^A-Za-z0-9._-]", "-");
    return cleaned.length() > 40 ? cleaned.substring(0, 40) : cleaned;
  }

  record StockAgg(String site, String sku, int available, long unitCostCents) {}

  record OfferAgg(
      String supplier,
      String site,
      String sku,
      int leadDays,
      int moq,
      int multiple,
      int capacity,
      long unitCostCents) {}

  record BomAgg(String parentSku, String componentSku, int qtyPerUnit) {}

  record MachineAgg(String site, String sku, int capacity, long unitCostCents) {}

  record LaneAgg(
      UUID id,
      String source,
      String destination,
      String mode,
      int durationS,
      int capacityKg,
      long costCents,
      boolean active) {}

  record OrderAgg(
      UUID id,
      String site,
      String sku,
      int quantity,
      LocalDate promisedOn,
      int priority,
      String mode) {}

  private PlanSnapshot buildSnapshot(UUID tenant, PlanRunCommand cmd) {
    List<PlanSupply> supplies = new ArrayList<>();
    if (!cmd.excludeExistingSupply) {
      for (var r :
          db.sql(
                  """
     select s.code site,p.sku sku,greatest(0,sum(st.physical-st.reserved-st.blocked))::int available,
     coalesce(max(p.cost_cents),0)::bigint unit_cost_cents
     from stock st join site s on s.tenant_id=st.tenant_id and s.id=st.site_id
     join inventory_lot l on l.tenant_id=st.tenant_id and l.id=st.lot_id
     join product p on p.tenant_id=l.tenant_id and p.id=l.product_id
     where st.tenant_id=? and s.active and p.active
     group by s.code,p.sku having sum(st.physical-st.reserved-st.blocked)>0
     order by s.code,p.sku
     """)
              .param(tenant)
              .query(StockAgg.class)
              .list()) {
        supplies.add(
            new PlanSupply(
                safeCode(r.site, "SITE"),
                safeCode(r.sku, "SKU"),
                r.available,
                Math.max(0, r.unitCostCents)));
      }
    }

    List<PlanSupplierOffer> offers = new ArrayList<>();
    if (!cmd.excludeExistingSupply) {
      // Suppliers deliver to active factories/warehouses
      List<String> factorySites =
          db.sql(
                  "select code from site where tenant_id=? and active and kind in ('FACTORY','WAREHOUSE') order by kind,code")
              .param(tenant)
              .query(String.class)
              .list();
      String defaultRecvSite =
          factorySites.isEmpty() ? "FAB-01" : safeCode(factorySites.getFirst(), "FAB-01");
      for (var o :
          db.sql(
                  """
     select coalesce(ps.code,left(pa.id::text,8)) supplier,p.sku sku,o.lead_days,
     greatest(1,o.minimum)::int moq,greatest(1,o.multiple)::int multiple,
     least(1000000,greatest(o.minimum,o.daily_limit*?))::int capacity,o.unit_cents unit_cost_cents
     from current_offer o join partner pa on pa.tenant_id=o.tenant_id and pa.id=o.supplier_id
     left join site ps on ps.tenant_id=pa.tenant_id and ps.id=pa.site_id
     join product p on p.tenant_id=o.tenant_id and p.id=o.product_id
     where o.tenant_id=? and p.active
     order by supplier,p.sku
     """)
              .params(cmd.horizonDays, tenant)
              .query(
                  (rs, i) ->
                      new OfferAgg(
                          rs.getString("supplier"),
                          defaultRecvSite,
                          rs.getString("sku"),
                          rs.getInt("lead_days"),
                          rs.getInt("moq"),
                          rs.getInt("multiple"),
                          rs.getInt("capacity"),
                          rs.getLong("unit_cost_cents")))
              .list()) {
        offers.add(
            new PlanSupplierOffer(
                safeCode(o.supplier, "SUP"),
                o.site,
                safeCode(o.sku, "SKU"),
                Math.max(0, Math.min(365, o.leadDays)),
                Math.max(1, o.moq),
                Math.max(1, o.multiple),
                Math.max(0, o.capacity),
                Math.max(0, o.unitCostCents)));
      }
    }

    List<PlanBomEdge> bom =
        db
            .sql(
                """
   select distinct on (pp.sku,cp.sku) pp.sku parent_sku,cp.sku component_sku,greatest(1,bc.quantity)::int qty_per_unit
   from bom_version bv join bom_component bc on bc.tenant_id=bv.tenant_id and bc.bom_id=bv.id
   join product pp on pp.tenant_id=bv.tenant_id and pp.id=bv.product_id
   join product cp on cp.tenant_id=bc.tenant_id and cp.id=bc.component_id
   where bv.tenant_id=? and pp.active and cp.active
   order by pp.sku,cp.sku,bv.version desc
   """)
            .param(tenant)
            .query(BomAgg.class)
            .list()
            .stream()
            .map(
                b ->
                    new PlanBomEdge(
                        safeCode(b.parentSku, "SKU"),
                        safeCode(b.componentSku, "COMP"),
                        b.qtyPerUnit))
            .toList();

    List<PlanMachine> machines = new ArrayList<>();
    if (!cmd.excludeExistingSupply) {
      for (var m :
          db.sql(
                  """
     select distinct s.code site,p.sku sku,greatest(1,max(m.capacity))::int capacity,
     coalesce(max(p.cost_cents),500)::bigint unit_cost_cents
     from bom_version bv join site s on s.tenant_id=bv.tenant_id and s.id=bv.site_id
     join product p on p.tenant_id=bv.tenant_id and p.id=bv.product_id
     left join machine m on m.tenant_id=bv.tenant_id and m.site_id=bv.site_id
     where bv.tenant_id=? and s.active and p.active
     group by s.code,p.sku order by s.code,p.sku
     """)
              .param(tenant)
              .query(MachineAgg.class)
              .list()) {
        int capMin = Math.max(60, Math.min(1440, m.capacity * 24));
        machines.add(
            new PlanMachine(
                safeCode(m.site, "FAB-01"),
                safeCode(m.sku, "SKU"),
                15,
                capMin,
                Math.max(100, m.unitCostCents / 5),
                List.of()));
      }
    }

    Set<String> blockedOverride =
        cmd.blockedLaneIds == null ? Set.of() : new HashSet<>(cmd.blockedLaneIds);
    List<PlanLane> lanes = new ArrayList<>();
    Set<String> seenLaneIds = new HashSet<>();
    for (var ln :
        db.sql(
                """
   select l.id,src.code source,dst.code destination,l.mode,l.duration_s,l.capacity_kg,l.cost_cents,l.active
   from lane l join site src on src.tenant_id=l.tenant_id and src.id=l.source
   join site dst on dst.tenant_id=l.tenant_id and dst.id=l.destination
   where l.tenant_id=? and src.active and dst.active
   order by src.code,dst.code,l.mode,l.id
   """)
            .param(tenant)
            .query(LaneAgg.class)
            .list()) {
      String lid =
          safeCode(
              ln.source + "-" + ln.destination + "-" + ln.mode, ln.id.toString().substring(0, 8));
      if (!seenLaneIds.add(lid))
        lid =
            safeCode(
                lid + "-" + ln.id.toString().substring(0, 4), ln.id.toString().substring(0, 8));
      String mode = "SEA".equals(ln.mode) ? "SEA" : "ROAD";
      int transitDays = Math.max(0, Math.min(30, (int) Math.ceil(ln.durationS / 86400.0)));
      int capUnits = Math.max(1, Math.min(10000, ln.capacityKg / 50));
      boolean blocked =
          !ln.active || blockedOverride.contains(lid) || blockedOverride.contains(ln.id.toString());
      lanes.add(
          new PlanLane(
              lid,
              safeCode(ln.source, "SRC"),
              safeCode(ln.destination, "DST"),
              mode,
              transitDays,
              capUnits,
              Math.max(0, ln.costCents),
              blocked));
    }

    Set<String> frozenSet =
        cmd.frozenOrderIds == null ? Set.of() : new HashSet<>(cmd.frozenOrderIds);
    List<String> priorOrders = new ArrayList<>();
    if (cmd.parentRunId != null) {
      String parentRes =
          db.sql("select result::text from planning_run where tenant_id=? and id=?")
              .params(tenant, cmd.parentRunId)
              .query(String.class)
              .optional()
              .orElseThrow(() -> new ResponseStatusException(NOT_FOUND, "parent run not found"));
      if (parentRes != null) {
        try {
          var parsed = json.readValue(parentRes, PlanResult.class);
          if (parsed.proposal() != null) {
            for (var a : parsed.proposal().allocations()) {
              if (a.allocated() > 0) priorOrders.add(a.orderId());
            }
          }
        } catch (JsonProcessingException ignored) {
        }
      }
    }

    LocalDate today = LocalDate.now();
    List<PlanDemand> demands = new ArrayList<>();
    Set<String> seenOrderIds = new HashSet<>();
    for (var o :
        db.sql(
                """
   select o.id,coalesce(ps.code,s.code) site,p.sku sku,sum(ol.quantity)::int quantity,
   o.promised_on,o.priority,o.mode
   from sales_order o join order_line ol on ol.tenant_id=o.tenant_id and ol.order_id=o.id
   join product p on p.tenant_id=ol.tenant_id and p.id=ol.product_id
   join site s on s.tenant_id=o.tenant_id and s.id=o.site_id
   left join partner pa on pa.tenant_id=o.tenant_id and pa.id=o.customer_id
   left join site ps on ps.tenant_id=pa.tenant_id and ps.id=pa.site_id
   where o.tenant_id=? and o.stage not in ('DELIVERED','CANCELLED')
   group by o.id,coalesce(ps.code,s.code),p.sku,o.promised_on,o.priority,o.mode
   order by o.priority desc,o.promised_on,o.id,p.sku
   """)
            .param(tenant)
            .query(OrderAgg.class)
            .list()) {
      String oid =
          safeCode(
              "ORD-" + o.id.toString().substring(0, 8) + "-" + o.sku,
              o.id.toString().substring(0, 8));
      if (!seenOrderIds.add(oid)) continue;
      int dueDay =
          (int)
              Math.max(
                  0, Math.min(cmd.horizonDays - 1, ChronoUnit.DAYS.between(today, o.promisedOn)));
      int prio = Math.max(1, Math.min(5, o.priority));
      String mode = "EXPORT".equals(o.mode) ? "EXPORT" : "DOMESTIC";
      boolean frozen = frozenSet.contains(oid) || (cmd.freezeDays > 0 && dueDay < cmd.freezeDays);
      demands.add(
          new PlanDemand(
              oid,
              safeCode(o.site, "CD-SP"),
              safeCode(o.sku, "SKU"),
              Math.max(1, o.quantity),
              dueDay,
              prio,
              mode,
              frozen,
              true,
              5000,
              50000));
    }
    if (cmd.extraDemands != null) {
      for (var ed : cmd.extraDemands) {
        if (!seenOrderIds.add(ed.orderId))
          throw new ResponseStatusException(BAD_REQUEST, "duplicate extraDemand orderId");
        demands.add(
            new PlanDemand(
                ed.orderId,
                ed.site,
                ed.sku,
                ed.quantity,
                Math.min(cmd.horizonDays - 1, ed.dueDay),
                ed.priority,
                ed.mode == null ? "DOMESTIC" : ed.mode,
                ed.frozen,
                ed.allowLate,
                5000,
                50000));
      }
    }
    if (demands.isEmpty()) {
      // Fallback synthetic demand from active product/site only if tenant has zero open orders and
      // no extraDemands
      throw new ResponseStatusException(
          UNPROCESSABLE_ENTITY, "Nenhum pedido aberto ou demanda informada para planejar");
    }

    return new PlanSnapshot(
        cmd.horizonDays,
        cmd.freezeDays,
        cmd.maxPasses,
        cmd.seed,
        cmd.timeLimitMs,
        supplies,
        offers,
        bom,
        machines,
        lanes,
        demands,
        priorOrders);
  }

  @GetMapping
  List<PlanRunSummary> listRuns(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam(defaultValue = "0") int page) {
    authorize(jwt, tenant, false);
    if (page < 0 || page > 1000) throw new ResponseStatusException(BAD_REQUEST);
    return db.sql(
            """
   select id,parent_run_id,actor,state,horizon_days,freeze_days,max_passes,seed,time_limit_ms,
   input_hash,state_fingerprint,reason,created_at,finished_at,approved_by,approved_at,applied_by,applied_at
   from planning_run where tenant_id=? order by created_at desc,id desc limit 20 offset ?
   """)
        .params(tenant, page * 20)
        .query(PlanRunSummary.class)
        .list();
  }

  @GetMapping("/{id}")
  PlanRunDetail getRun(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @PathVariable UUID id) {
    authorize(jwt, tenant, false);
    return detail(tenant, id);
  }

  private PlanRunDetail detail(UUID tenant, UUID id) {
    var row =
        db.sql(
                """
   select id,parent_run_id,actor,state,horizon_days,freeze_days,max_passes,seed,time_limit_ms,
   input_hash,state_fingerprint,reason,snapshot::text snapshot,result::text result,
   created_at,finished_at,approved_by,approved_at,applied_by,applied_at
   from planning_run where tenant_id=? and id=?
   """)
            .params(tenant, id)
            .query(PlanRow.class)
            .optional()
            .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
    String curFp = computeStateFingerprint(tenant);
    var decisions =
        db.sql(
                """
   select id,action,actor,reason,state_fingerprint,occurred_at
   from planning_decision where tenant_id=? and run_id=? order by occurred_at,id
   """)
            .params(tenant, id)
            .query(PlanDecisionView.class)
            .list();
    var actions =
        db.sql(
                """
   select id,seq,kind,ref_code,site_code,sku,quantity,cost_cents,applied_at
   from planning_applied_action where tenant_id=? and run_id=? order by seq
   """)
            .params(tenant, id)
            .query(PlanAppliedActionView.class)
            .list();
    try {
      PlanSnapshot snap = json.readValue(row.snapshot, PlanSnapshot.class);
      PlanResult res = row.result == null ? null : json.readValue(row.result, PlanResult.class);
      var summary =
          new PlanRunSummary(
              row.id,
              row.parentRunId,
              row.actor,
              row.state,
              row.horizonDays,
              row.freezeDays,
              row.maxPasses,
              row.seed,
              row.timeLimitMs,
              row.inputHash,
              row.stateFingerprint,
              row.reason,
              row.createdAt,
              row.finishedAt,
              row.approvedBy,
              row.approvedAt,
              row.appliedBy,
              row.appliedAt);
      boolean stale =
          !curFp.equals(row.stateFingerprint)
              && !Set.of("APPLIED", "REJECTED", "CANCELLED", "TIMED_OUT").contains(row.state);
      return new PlanRunDetail(summary, snap, res, decisions, actions, stale, curFp);
    } catch (JsonProcessingException e) {
      throw new IllegalStateException(e);
    }
  }

  @PostMapping
  @ResponseStatus(ACCEPTED)
  PlanRunSummary submitRun(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @Valid @RequestBody PlanRunCommand cmd) {
    UUID actor = authorize(jwt, tenant, true);
    var receipt =
        journal.run(
            tenant,
            actor,
            key,
            "PlanningRequested",
            cmd.reason,
            cmd,
            () -> {
              db.sql("select pg_advisory_xact_lock(hashtextextended(?,0))")
                  .param("planning-run:" + tenant)
                  .query((rs, i) -> true)
                  .single();
              int active =
                  db.sql(
                          "select count(*) from planning_run where tenant_id=? and state in ('QUEUED','COMPUTING')")
                      .param(tenant)
                      .query(Integer.class)
                      .single();
              if (active >= 10) throw new ResponseStatusException(TOO_MANY_REQUESTS);
              var snap = buildSnapshot(tenant, cmd);
              String raw;
              try {
                raw = json.writeValueAsString(snap);
              } catch (JsonProcessingException e) {
                throw new IllegalStateException(e);
              }
              if (raw.getBytes(StandardCharsets.UTF_8).length > 1_900_000)
                throw new ResponseStatusException(PAYLOAD_TOO_LARGE);
              String digest = sha256(raw);
              String fp = computeStateFingerprint(tenant);
              UUID id = UUID.randomUUID();
              UUID event =
                  db.sql(
                          """
     insert into domain_outbox(tenant_id,aggregate_id,aggregate_version,event_type,correlation_id,causation_id,payload)
     values(?,?,1,'PlanningRequested',current_setting('atlas.correlation_id')::uuid,?,
       jsonb_build_object('inputHash',?::text,'snapshot',?::text)) returning event_id
     """)
                      .params(tenant, id, key, digest, raw)
                      .query(UUID.class)
                      .single();
              db.sql(
                      """
     insert into planning_run(tenant_id,id,parent_run_id,actor,request_event,state,horizon_days,freeze_days,max_passes,seed,time_limit_ms,input_hash,state_fingerprint,reason,snapshot)
     values(?,?,?,?,?,'QUEUED',?,?,?,?,?,?,?,?,?::jsonb)
     """)
                  .params(
                      tenant,
                      id,
                      cmd.parentRunId,
                      actor,
                      event,
                      cmd.horizonDays,
                      cmd.freezeDays,
                      cmd.maxPasses,
                      cmd.seed,
                      cmd.timeLimitMs,
                      digest,
                      fp,
                      cmd.reason,
                      raw)
                  .update();
              return new Journal.Change(id, null, detail(tenant, id).run());
            });
    return detail(tenant, receipt.id()).run();
  }

  @PostMapping("/{id}/cancel")
  PlanRunDetail cancelRun(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @PathVariable UUID id,
      @Valid @RequestBody PlanActionCommand cmd) {
    UUID actor = authorize(jwt, tenant, true);
    journal.run(
        tenant,
        actor,
        key,
        "PlanningCancelled",
        cmd.reason,
        Map.of("runId", id, "reason", cmd.reason),
        () -> {
          String state =
              db.sql("select state from planning_run where tenant_id=? and id=? for update")
                  .params(tenant, id)
                  .query(String.class)
                  .optional()
                  .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
          if ("CANCELLED".equals(state)) return new Journal.Change(id, state, "CANCELLED");
          if (!Set.of("QUEUED", "COMPUTING", "CANCEL_REQUESTED").contains(state))
            throw new ResponseStatusException(
                CONFLICT, "run cannot be cancelled in state " + state);
          db.sql(
                  "update planning_run set state='CANCELLED',finished_at=clock_timestamp() where tenant_id=? and id=?")
              .params(tenant, id)
              .update();
          db.sql(
                  """
     insert into planning_decision(tenant_id,run_id,action,actor,reason,state_fingerprint)
     values(?,?,'CANCEL',?,?,?)
     """)
              .params(tenant, id, actor, cmd.reason, computeStateFingerprint(tenant))
              .update();
          return new Journal.Change(id, state, "CANCELLED");
        });
    return detail(tenant, id);
  }

  @PostMapping("/{id}/approve")
  ResponseEntity<PlanRunDetail> approveRun(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @PathVariable UUID id,
      @Valid @RequestBody PlanActionCommand cmd) {
    UUID actor = authorize(jwt, tenant, true);
    // Check staleness outside throwing rollback if needed
    boolean[] staleDetected = {false};
    journal.run(
        tenant,
        actor,
        key,
        "PlanningApproved",
        cmd.reason,
        Map.of("runId", id, "reason", cmd.reason),
        () -> {
          var row =
              db.sql(
                      """
     select state,actor,state_fingerprint,result::text result from planning_run
     where tenant_id=? and id=? for update
     """)
                  .params(tenant, id)
                  .query(
                      (rs, i) ->
                          Map.of(
                              "state", rs.getString("state"),
                              "actor", rs.getObject("actor", UUID.class),
                              "fp", rs.getString("state_fingerprint"),
                              "result",
                                  rs.getString("result") == null ? "" : rs.getString("result")))
                  .optional()
                  .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
          String state = (String) row.get("state");
          UUID creator = (UUID) row.get("actor");
          if (actor.equals(creator))
            throw new ResponseStatusException(
                FORBIDDEN, "Separação de funções: autor do plano não pode aprovar");
          if ("APPROVED".equals(state)) return new Journal.Change(id, state, "APPROVED");
          if (!"READY".equals(state))
            throw new ResponseStatusException(CONFLICT, "run not READY: " + state);
          PlanResult res;
          try {
            res = json.readValue((String) row.get("result"), PlanResult.class);
          } catch (JsonProcessingException e) {
            throw new IllegalStateException(e);
          }
          if (!"FEASIBLE".equals(res.status()) || res.selected() == null)
            throw new ResponseStatusException(
                CONFLICT, "Plano inviável (INFEASIBLE) não pode ser aprovado");
          String curFp = computeStateFingerprint(tenant);
          if (!curFp.equals(row.get("fp"))) {
            db.sql("update planning_run set state='STALE' where tenant_id=? and id=?")
                .params(tenant, id)
                .update();
            db.sql(
                    """
       insert into planning_decision(tenant_id,run_id,action,actor,reason,state_fingerprint)
       values(?,?,'STALE_CONFLICT',?,?,?)
       """)
                .params(tenant, id, actor, "Estado operacional alterado antes da aprovação", curFp)
                .update();
            staleDetected[0] = true;
            return new Journal.Change(id, state, "STALE");
          }
          db.sql(
                  "update planning_run set state='APPROVED',approved_by=?,approved_at=clock_timestamp() where tenant_id=? and id=?")
              .params(actor, tenant, id)
              .update();
          db.sql(
                  """
     insert into planning_decision(tenant_id,run_id,action,actor,reason,state_fingerprint)
     values(?,?,'APPROVE',?,?,?)
     """)
              .params(tenant, id, actor, cmd.reason, curFp)
              .update();
          db.sql(
                  """
     insert into domain_outbox(tenant_id,aggregate_id,aggregate_version,event_type,correlation_id,causation_id,payload)
     values(?,?,3,'PlanApproved',current_setting('atlas.correlation_id')::uuid,?,jsonb_build_object('runId',?::text,'actor',?::text))
     """)
              .params(tenant, id, key, id.toString(), actor.toString())
              .update();
          return new Journal.Change(id, state, "APPROVED");
        });
    var d = detail(tenant, id);
    return (staleDetected[0] || "STALE".equals(d.run().state()))
        ? ResponseEntity.status(CONFLICT).body(d)
        : ResponseEntity.ok(d);
  }

  @PostMapping("/{id}/reject")
  PlanRunDetail rejectRun(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @PathVariable UUID id,
      @Valid @RequestBody PlanActionCommand cmd) {
    UUID actor = authorize(jwt, tenant, true);
    journal.run(
        tenant,
        actor,
        key,
        "PlanningRejected",
        cmd.reason,
        Map.of("runId", id, "reason", cmd.reason),
        () -> {
          String state =
              db.sql("select state from planning_run where tenant_id=? and id=? for update")
                  .params(tenant, id)
                  .query(String.class)
                  .optional()
                  .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
          if ("REJECTED".equals(state)) return new Journal.Change(id, state, "REJECTED");
          if (!Set.of("READY", "APPROVED", "STALE").contains(state))
            throw new ResponseStatusException(CONFLICT, "run cannot be rejected in state " + state);
          db.sql("update planning_run set state='REJECTED' where tenant_id=? and id=?")
              .params(tenant, id)
              .update();
          db.sql(
                  """
     insert into planning_decision(tenant_id,run_id,action,actor,reason,state_fingerprint)
     values(?,?,'REJECT',?,?,?)
     """)
              .params(tenant, id, actor, cmd.reason, computeStateFingerprint(tenant))
              .update();
          return new Journal.Change(id, state, "REJECTED");
        });
    return detail(tenant, id);
  }

  @PostMapping("/{id}/apply")
  ResponseEntity<PlanRunDetail> applyRun(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @PathVariable UUID id,
      @Valid @RequestBody PlanActionCommand cmd) {
    UUID actor = authorize(jwt, tenant, true);
    boolean[] staleDetected = {false};
    journal.run(
        tenant,
        actor,
        key,
        "PlanningApplied",
        cmd.reason,
        Map.of("runId", id, "reason", cmd.reason),
        () -> {
          db.sql("select pg_advisory_xact_lock(hashtextextended(?,0))")
              .param("planning-apply:" + tenant)
              .query((rs, i) -> true)
              .single();
          var row =
              db.sql(
                      """
     select state,state_fingerprint,result::text result from planning_run
     where tenant_id=? and id=? for update
     """)
                  .params(tenant, id)
                  .query(
                      (rs, i) ->
                          Map.of(
                              "state", rs.getString("state"),
                              "fp", rs.getString("state_fingerprint"),
                              "result",
                                  rs.getString("result") == null ? "" : rs.getString("result")))
                  .optional()
                  .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
          String state = (String) row.get("state");
          if ("APPLIED".equals(state)) return new Journal.Change(id, state, "APPLIED");
          if (!"APPROVED".equals(state))
            throw new ResponseStatusException(
                CONFLICT, "run must be APPROVED before apply: " + state);
          String curFp = computeStateFingerprint(tenant);
          if (!curFp.equals(row.get("fp"))) {
            db.sql("update planning_run set state='STALE' where tenant_id=? and id=?")
                .params(tenant, id)
                .update();
            db.sql(
                    """
       insert into planning_decision(tenant_id,run_id,action,actor,reason,state_fingerprint)
       values(?,?,'STALE_CONFLICT',?,?,?)
       """)
                .params(tenant, id, actor, "Estado operacional divergiu antes da aplicação", curFp)
                .update();
            staleDetected[0] = true;
            return new Journal.Change(id, state, "STALE");
          }
          PlanResult res;
          try {
            res = json.readValue((String) row.get("result"), PlanResult.class);
          } catch (JsonProcessingException e) {
            throw new IllegalStateException(e);
          }
          if (!"FEASIBLE".equals(res.status()) || res.selected() == null)
            throw new ResponseStatusException(CONFLICT, "cannot apply infeasible plan");
          PlanAlternative chosen =
              "BASELINE_GREEDY".equals(res.selected()) ? res.baseline() : res.proposal();
          int seq = 0;
          try {
            for (var p : chosen.purchases()) {
              db.sql(
                      """
       insert into planning_applied_action(tenant_id,run_id,seq,kind,ref_code,site_code,sku,quantity,cost_cents,payload)
       values(?,?,?,'PURCHASE',?,?,?,?,?,?::jsonb)
       """)
                  .params(
                      tenant,
                      id,
                      ++seq,
                      p.supplier(),
                      p.site(),
                      p.sku(),
                      p.quantity(),
                      p.costCents(),
                      json.writeValueAsString(p))
                  .update();
            }
            for (var pr : chosen.productions()) {
              db.sql(
                      """
       insert into planning_applied_action(tenant_id,run_id,seq,kind,ref_code,site_code,sku,quantity,cost_cents,payload)
       values(?,?,?,'PRODUCTION',?,?,?,?,?,?::jsonb)
       """)
                  .params(
                      tenant,
                      id,
                      ++seq,
                      "DAY-" + pr.day(),
                      pr.site(),
                      pr.sku(),
                      pr.quantity(),
                      pr.costCents(),
                      json.writeValueAsString(pr))
                  .update();
            }
            for (var tr : chosen.transfers()) {
              db.sql(
                      """
       insert into planning_applied_action(tenant_id,run_id,seq,kind,ref_code,site_code,sku,quantity,cost_cents,payload)
       values(?,?,?,'TRANSFER',?,?,?,?,?,?::jsonb)
       """)
                  .params(
                      tenant,
                      id,
                      ++seq,
                      tr.laneId(),
                      tr.destination(),
                      tr.sku(),
                      tr.quantity(),
                      tr.costCents(),
                      json.writeValueAsString(tr))
                  .update();
            }
            for (var al : chosen.allocations()) {
              db.sql(
                      """
       insert into planning_applied_action(tenant_id,run_id,seq,kind,ref_code,site_code,sku,quantity,cost_cents,payload)
       values(?,?,?,'ALLOCATION',?,?,?,?,?,?::jsonb)
       """)
                  .params(
                      tenant,
                      id,
                      ++seq,
                      al.orderId(),
                      al.site(),
                      al.sku(),
                      al.allocated(),
                      0L,
                      json.writeValueAsString(al))
                  .update();
            }
          } catch (JsonProcessingException e) {
            throw new IllegalStateException(e);
          }
          db.sql(
                  "update planning_run set state='APPLIED',applied_by=?,applied_at=clock_timestamp() where tenant_id=? and id=?")
              .params(actor, tenant, id)
              .update();
          db.sql(
                  """
     insert into planning_decision(tenant_id,run_id,action,actor,reason,state_fingerprint)
     values(?,?,'APPLY',?,?,?)
     """)
              .params(tenant, id, actor, cmd.reason, curFp)
              .update();
          db.sql(
                  """
     insert into domain_outbox(tenant_id,aggregate_id,aggregate_version,event_type,correlation_id,causation_id,payload)
     values(?,?,4,'PlanApplied',current_setting('atlas.correlation_id')::uuid,?,jsonb_build_object('runId',?::text,'actions',?::int))
     """)
              .params(tenant, id, key, id.toString(), seq)
              .update();
          return new Journal.Change(id, state, "APPLIED");
        });
    var d = detail(tenant, id);
    return (staleDetected[0] || "STALE".equals(d.run().state()))
        ? ResponseEntity.status(CONFLICT).body(d)
        : ResponseEntity.ok(d);
  }
}
