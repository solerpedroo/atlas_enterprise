package com.atlas.finance;

import static org.springframework.http.HttpStatus.*;

import com.atlas.audit.Journal;
import com.atlas.finance.CostAllocator.FinAllocationSlice;
import com.atlas.finance.CostAllocator.FinAllocationTarget;
import com.atlas.identity.Access;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.time.Instant;
import java.util.*;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/finance")
class FinanceController {
  private final JdbcClient db;
  private final Access access;
  private final Journal journal;

  FinanceController(JdbcClient db, Access access, Journal journal) {
    this.db = db;
    this.access = access;
    this.journal = journal;
  }

  record FinTariffView(
      UUID id,
      String scopeKind,
      String code,
      int version,
      long unitCents,
      String currency,
      Instant effectiveAt,
      String reason) {}

  record FinTariffCommand(
      @NotBlank @Pattern(regexp = "PURCHASE|PRODUCTION|STORAGE|TRANSPORT|HANDLING|WAITING|SCRAP")
          String scopeKind,
      @NotBlank @Pattern(regexp = "^[A-Za-z0-9._-]{1,40}$") String code,
      @Min(0) @Max(1000000000) long unitCents,
      @NotBlank @Size(max = 200) String reason) {}

  record FinEntryView(
      UUID id,
      String category,
      String nature,
      String refKind,
      String refId,
      UUID siteId,
      UUID productId,
      int quantity,
      int tariffVersion,
      long unitCents,
      long amountCents,
      String currency,
      boolean internalTransfer,
      UUID closeId,
      UUID actor,
      String note,
      Instant occurredAt) {}

  record FinEntryCommand(
      @NotBlank
          @Pattern(
              regexp = "PURCHASE|PRODUCTION|STORAGE|TRANSPORT|HANDLING|WAITING|SCRAP|ADJUSTMENT")
          String category,
      @NotBlank @Pattern(regexp = "PLANNED|ACTUAL") String nature,
      @NotBlank @Pattern(regexp = "ORDER|TRIP|WORK_ORDER|CONTAINER|PERIOD") String refKind,
      @NotBlank @Size(max = 80) String refId,
      UUID siteId,
      UUID productId,
      @Min(1) @Max(1000000) int quantity,
      @Min(1) @Max(1000) Integer tariffVersion,
      @Min(-1000000000) @Max(1000000000) long unitCents,
      boolean internalTransfer,
      @NotBlank @Size(max = 200) String note) {}

  record FinAllocTargetReq(
      @NotBlank @Size(max = 80) String targetRef, @Min(1) @Max(1000000000) long weight) {}

  record FinAllocateCommand(
      @NotBlank @Pattern(regexp = "QUANTITY|WEIGHT|VOLUME|VALUE") String policy,
      @NotEmpty @Size(max = 100) List<@Valid FinAllocTargetReq> targets,
      @NotBlank @Size(max = 200) String reason) {}

  record FinAllocationView(
      UUID id,
      UUID costEntryId,
      String policy,
      String targetRef,
      long weightNum,
      long allocatedCents,
      int seq) {}

  record FinCloseCommand(
      @NotBlank @Pattern(regexp = "ORDER|TRIP|PERIOD") String scopeKind,
      @NotBlank @Size(max = 80) String scopeRef,
      @NotBlank @Size(max = 200) String reason) {}

  record FinReopenCommand(@NotBlank @Size(max = 200) String reason) {}

  record FinCloseView(
      UUID id,
      String scopeKind,
      String scopeRef,
      String state,
      long plannedCents,
      long actualCents,
      long varianceCents,
      int entryCount,
      UUID closedBy,
      Instant closedAt,
      UUID reopenedBy,
      Instant reopenedAt,
      String reopenReason,
      String reason) {}

  record FinCategoryTotal(String category, long plannedCents, long actualCents) {}

  record FinSummaryView(
      long totalPlannedCents,
      long totalActualCents,
      long varianceCents,
      long portActualChargesCents,
      long simulatedLatestCostCents,
      List<FinCategoryTotal> byCategory,
      String landedCostPolicy) {}

  private UUID authorize(Jwt jwt, UUID tenant, boolean write) {
    String role = access.context(jwt, tenant).role();
    if (!Set.of("ADMIN", "PLANNER", "BUYER").contains(role) && (write || !"AUDITOR".equals(role)))
      throw new ResponseStatusException(FORBIDDEN);
    return UUID.fromString(jwt.getSubject());
  }

  @GetMapping("/tariffs")
  List<FinTariffView> listTariffs(
      @AuthenticationPrincipal Jwt jwt, @RequestHeader("X-Tenant-ID") UUID tenant) {
    authorize(jwt, tenant, false);
    return db.sql(
            """
   select id,scope_kind,code,version,unit_cents,currency,effective_at,reason
   from fin_tariff where tenant_id=? order by scope_kind,code,version desc
   """)
        .param(tenant)
        .query(FinTariffView.class)
        .list();
  }

  @PostMapping("/tariffs")
  @ResponseStatus(CREATED)
  FinTariffView createTariff(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @Valid @RequestBody FinTariffCommand cmd) {
    UUID actor = authorize(jwt, tenant, true);
    var receipt =
        journal.run(
            tenant,
            actor,
            key,
            "FinanceTariffVersioned",
            cmd.reason,
            cmd,
            () -> {
              db.sql("select pg_advisory_xact_lock(hashtextextended(?,0))")
                  .param("fin-tariff:" + tenant + ":" + cmd.scopeKind + ":" + cmd.code)
                  .query((rs, i) -> true)
                  .single();
              int nextVer =
                  db.sql(
                          "select coalesce(max(version),0)+1 from fin_tariff where tenant_id=? and scope_kind=? and code=?")
                      .params(tenant, cmd.scopeKind, cmd.code)
                      .query(Integer.class)
                      .single();
              UUID id = UUID.randomUUID();
              db.sql(
                      """
     insert into fin_tariff(tenant_id,id,scope_kind,code,version,unit_cents,currency,actor,reason)
     values(?,?,?,?,?,?,'BRL',?,?)
     """)
                  .params(
                      tenant,
                      id,
                      cmd.scopeKind,
                      cmd.code,
                      nextVer,
                      cmd.unitCents,
                      actor,
                      cmd.reason)
                  .update();
              return new Journal.Change(id, null, tariff(tenant, id));
            });
    return tariff(tenant, receipt.id());
  }

  private FinTariffView tariff(UUID tenant, UUID id) {
    return db.sql(
            "select id,scope_kind,code,version,unit_cents,currency,effective_at,reason from fin_tariff where tenant_id=? and id=?")
        .params(tenant, id)
        .query(FinTariffView.class)
        .optional()
        .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
  }

  @GetMapping("/entries")
  List<FinEntryView> listEntries(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam(required = false) String refKind,
      @RequestParam(required = false) String refId,
      @RequestParam(required = false) String nature) {
    authorize(jwt, tenant, false);
    StringBuilder sql =
        new StringBuilder(
            """
   select id,category,nature,ref_kind,ref_id,site_id,product_id,quantity,tariff_version,unit_cents,
   amount_cents,currency,is_internal_transfer internal_transfer,close_id,actor,note,occurred_at
   from fin_cost_entry where tenant_id=?
   """);
    List<Object> params = new ArrayList<>();
    params.add(tenant);
    if (refKind != null && !refKind.isBlank()) {
      sql.append(" and ref_kind=?");
      params.add(refKind);
    }
    if (refId != null && !refId.isBlank()) {
      sql.append(" and ref_id=?");
      params.add(refId);
    }
    if (nature != null && !nature.isBlank()) {
      sql.append(" and nature=?");
      params.add(nature);
    }
    sql.append(" order by occurred_at desc,id desc limit 200");
    return db.sql(sql.toString()).params(params).query(FinEntryView.class).list();
  }

  @PostMapping("/entries")
  @ResponseStatus(CREATED)
  FinEntryView recordEntry(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @Valid @RequestBody FinEntryCommand cmd) {
    UUID actor = authorize(jwt, tenant, true);
    if (cmd.internalTransfer && "PURCHASE".equals(cmd.category))
      throw new ResponseStatusException(
          UNPROCESSABLE_ENTITY,
          "Transferência interna não pode ser contabilizada como nova compra");
    if (!"ADJUSTMENT".equals(cmd.category) && cmd.unitCents < 0)
      throw new ResponseStatusException(
          UNPROCESSABLE_ENTITY, "Valor negativo permitido somente em lançamento de ajuste");
    try {
      var receipt =
          journal.run(
              tenant,
              actor,
              key,
              "FinanceCostRecorded",
              cmd.note,
              cmd,
              () -> {
                boolean isClosed =
                    db.sql(
                            "select exists(select from fin_cost_close where tenant_id=? and scope_kind=? and scope_ref=? and state='CLOSED')")
                        .params(tenant, cmd.refKind, cmd.refId)
                        .query(Boolean.class)
                        .single();
                if (isClosed)
                  throw new ResponseStatusException(
                      CONFLICT, "Escopo fechado: reabra com aprovação antes de lançar ajuste");
                UUID id = UUID.randomUUID();
                long amount = Math.multiplyExact((long) cmd.quantity, cmd.unitCents);
                int tv = cmd.tariffVersion == null ? 1 : cmd.tariffVersion;
                db.sql(
                        """
       insert into fin_cost_entry(tenant_id,id,category,nature,ref_kind,ref_id,site_id,product_id,
         quantity,tariff_version,unit_cents,amount_cents,currency,is_internal_transfer,actor,note)
       values(?,?,?,?,?,?,?,?,?,?,?,?,'BRL',?,?,?)
       """)
                    .params(
                        tenant,
                        id,
                        cmd.category,
                        cmd.nature,
                        cmd.refKind,
                        cmd.refId,
                        cmd.siteId,
                        cmd.productId,
                        cmd.quantity,
                        tv,
                        cmd.unitCents,
                        amount,
                        cmd.internalTransfer,
                        actor,
                        cmd.note)
                    .update();
                return new Journal.Change(id, null, entry(tenant, id));
              });
      return entry(tenant, receipt.id());
    } catch (DataIntegrityViolationException e) {
      throw new ResponseStatusException(CONFLICT, "Conflito de integridade no lançamento de custo");
    }
  }

  private FinEntryView entry(UUID tenant, UUID id) {
    return db.sql(
            """
   select id,category,nature,ref_kind,ref_id,site_id,product_id,quantity,tariff_version,unit_cents,
   amount_cents,currency,is_internal_transfer internal_transfer,close_id,actor,note,occurred_at
   from fin_cost_entry where tenant_id=? and id=?
   """)
        .params(tenant, id)
        .query(FinEntryView.class)
        .optional()
        .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
  }

  @PostMapping("/entries/{id}/allocate")
  @ResponseStatus(CREATED)
  List<FinAllocationView> allocateEntry(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @PathVariable UUID id,
      @Valid @RequestBody FinAllocateCommand cmd) {
    UUID actor = authorize(jwt, tenant, true);
    journal.run(
        tenant,
        actor,
        key,
        "FinanceCostAllocated",
        cmd.reason,
        Map.of("entryId", id, "policy", cmd.policy, "targets", cmd.targets),
        () -> {
          var e = entry(tenant, id);
          int existing =
              db.sql(
                      "select count(*) from fin_cost_allocation where tenant_id=? and cost_entry_id=?")
                  .params(tenant, id)
                  .query(Integer.class)
                  .single();
          if (existing > 0) throw new ResponseStatusException(CONFLICT, "Lançamento já rateado");
          List<FinAllocationTarget> targets =
              cmd.targets.stream()
                  .map(t -> new FinAllocationTarget(t.targetRef, t.weight))
                  .toList();
          List<FinAllocationSlice> slices = CostAllocator.allocate(e.amountCents, targets);
          for (var s : slices) {
            db.sql(
                    """
       insert into fin_cost_allocation(tenant_id,cost_entry_id,policy,target_ref,weight_num,allocated_cents,seq)
       values(?,?,?,?,?,?,?)
       """)
                .params(
                    tenant, id, cmd.policy, s.targetRef(), s.weight(), s.allocatedCents(), s.seq())
                .update();
          }
          return new Journal.Change(id, null, Map.of("slices", slices.size()));
        });
    return listAllocations(jwt, tenant, id);
  }

  @GetMapping("/entries/{id}/allocations")
  List<FinAllocationView> listAllocations(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @PathVariable UUID id) {
    authorize(jwt, tenant, false);
    entry(tenant, id);
    return db.sql(
            """
   select id,cost_entry_id,policy,target_ref,weight_num,allocated_cents,seq
   from fin_cost_allocation where tenant_id=? and cost_entry_id=? order by seq
   """)
        .params(tenant, id)
        .query(FinAllocationView.class)
        .list();
  }

  @GetMapping("/closes")
  List<FinCloseView> listCloses(
      @AuthenticationPrincipal Jwt jwt, @RequestHeader("X-Tenant-ID") UUID tenant) {
    authorize(jwt, tenant, false);
    return db.sql(
            """
   select id,scope_kind,scope_ref,state,planned_cents,actual_cents,variance_cents,entry_count,
   closed_by,closed_at,reopened_by,reopened_at,reopen_reason,reason
   from fin_cost_close where tenant_id=? order by closed_at desc,id desc limit 100
   """)
        .param(tenant)
        .query(FinCloseView.class)
        .list();
  }

  @PostMapping("/closes")
  @ResponseStatus(CREATED)
  FinCloseView closeScope(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @Valid @RequestBody FinCloseCommand cmd) {
    UUID actor = authorize(jwt, tenant, true);
    var receipt =
        journal.run(
            tenant,
            actor,
            key,
            "FinanceScopeClosed",
            cmd.reason,
            cmd,
            () -> {
              db.sql("select pg_advisory_xact_lock(hashtextextended(?,0))")
                  .param("fin-close:" + tenant + ":" + cmd.scopeKind + ":" + cmd.scopeRef)
                  .query((rs, i) -> true)
                  .single();
              boolean alreadyClosed =
                  db.sql(
                          "select exists(select from fin_cost_close where tenant_id=? and scope_kind=? and scope_ref=? and state='CLOSED')")
                      .params(tenant, cmd.scopeKind, cmd.scopeRef)
                      .query(Boolean.class)
                      .single();
              if (alreadyClosed)
                throw new ResponseStatusException(CONFLICT, "Escopo já está fechado");

              var agg =
                  db.sql(
                          """
     select coalesce(sum(case when nature='PLANNED' then amount_cents else 0 end),0)::bigint planned,
     coalesce(sum(case when nature='ACTUAL' then amount_cents else 0 end),0)::bigint actual,
     count(*)::int cnt
     from fin_cost_entry where tenant_id=? and ref_kind=? and ref_id=?
     """)
                      .params(tenant, cmd.scopeKind, cmd.scopeRef)
                      .query(
                          (rs, i) ->
                              Map.of(
                                  "planned", rs.getLong("planned"),
                                  "actual", rs.getLong("actual"),
                                  "cnt", rs.getInt("cnt")))
                      .single();
              int cnt = (Integer) agg.get("cnt");
              if (cnt == 0)
                throw new ResponseStatusException(
                    UNPROCESSABLE_ENTITY, "Sem lançamentos de custo no escopo para fechamento");
              long planned = (Long) agg.get("planned");
              long actual = (Long) agg.get("actual");
              long variance = actual - planned;
              UUID id = UUID.randomUUID();
              db.sql(
                      """
     insert into fin_cost_close(tenant_id,id,scope_kind,scope_ref,state,planned_cents,actual_cents,variance_cents,entry_count,closed_by,reason)
     values(?,?,?,?,'CLOSED',?,?,?,?,?,?)
     """)
                  .params(
                      tenant,
                      id,
                      cmd.scopeKind,
                      cmd.scopeRef,
                      planned,
                      actual,
                      variance,
                      cnt,
                      actor,
                      cmd.reason)
                  .update();
              return new Journal.Change(id, null, closeView(tenant, id));
            });
    return closeView(tenant, receipt.id());
  }

  @PostMapping("/closes/{id}/reopen")
  FinCloseView reopenScope(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @PathVariable UUID id,
      @Valid @RequestBody FinReopenCommand cmd) {
    UUID actor = authorize(jwt, tenant, true);
    journal.run(
        tenant,
        actor,
        key,
        "FinanceScopeReopened",
        cmd.reason,
        Map.of("closeId", id, "reason", cmd.reason),
        () -> {
          var row = closeView(tenant, id);
          if ("REOPENED".equals(row.state)) return new Journal.Change(id, "REOPENED", "REOPENED");
          if (actor.equals(row.closedBy))
            throw new ResponseStatusException(
                FORBIDDEN, "Separação de funções: quem fechou não pode reabrir");
          db.sql(
                  """
     update fin_cost_close set state='REOPENED',reopened_by=?,reopened_at=clock_timestamp(),reopen_reason=?
     where tenant_id=? and id=?
     """)
              .params(actor, cmd.reason, tenant, id)
              .update();
          return new Journal.Change(id, "CLOSED", "REOPENED");
        });
    return closeView(tenant, id);
  }

  private FinCloseView closeView(UUID tenant, UUID id) {
    return db.sql(
            """
   select id,scope_kind,scope_ref,state,planned_cents,actual_cents,variance_cents,entry_count,
   closed_by,closed_at,reopened_by,reopened_at,reopen_reason,reason
   from fin_cost_close where tenant_id=? and id=?
   """)
        .params(tenant, id)
        .query(FinCloseView.class)
        .optional()
        .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
  }

  @GetMapping("/summary")
  FinSummaryView summary(
      @AuthenticationPrincipal Jwt jwt, @RequestHeader("X-Tenant-ID") UUID tenant) {
    authorize(jwt, tenant, false);
    var cats =
        db.sql(
                """
   select category,
   coalesce(sum(case when nature='PLANNED' then amount_cents else 0 end),0)::bigint planned_cents,
   coalesce(sum(case when nature='ACTUAL' then amount_cents else 0 end),0)::bigint actual_cents
   from fin_cost_entry where tenant_id=? group by category order by category
   """)
            .param(tenant)
            .query(FinCategoryTotal.class)
            .list();
    long planned = cats.stream().mapToLong(FinCategoryTotal::plannedCents).sum();
    long actual = cats.stream().mapToLong(FinCategoryTotal::actualCents).sum();
    long portCharges =
        db.sql("select coalesce(sum(amount_cents),0)::bigint from port_charge where tenant_id=?")
            .param(tenant)
            .query(Long.class)
            .single();
    long simLatest =
        db.sql(
                """
   select coalesce((result#>'{kpis,totalCostCents}')::bigint,0)
   from sim_run where tenant_id=? and state='COMPLETED' order by finished_at desc limit 1
   """)
            .param(tenant)
            .query(Long.class)
            .optional()
            .orElse(0L);
    return new FinSummaryView(
        planned,
        actual,
        actual - planned,
        portCharges,
        simLatest,
        cats,
        "Landed cost gerencial BRL (centavos exatos): material + transformação + armazenagem + transporte + handling/espera; transferências internas excluídas de compras; rateio maior-resto determinístico.");
  }
}
