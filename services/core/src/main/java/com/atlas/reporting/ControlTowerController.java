package com.atlas.reporting;

import static org.springframework.http.HttpStatus.*;

import com.atlas.audit.Journal;
import com.atlas.identity.Access;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.*;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/reporting")
class ControlTowerController {
  private final JdbcClient db;
  private final Access access;
  private final Journal journal;
  private final ObjectMapper json;

  ControlTowerController(JdbcClient db, Access access, Journal journal, ObjectMapper json) {
    this.db = db;
    this.access = access;
    this.journal = journal;
    this.json = json;
  }

  record RepOrderRisk(
      UUID orderId,
      String siteCode,
      String stage,
      String mode,
      String promisedOn,
      int priority,
      long orderedQty,
      boolean overdue) {}

  record RepStockRisk(String siteCode, String sku, long available, long safety) {}

  record RepAlertView(
      UUID id,
      String ruleCode,
      String kind,
      String severity,
      String entityType,
      String entityRef,
      UUID siteId,
      String message,
      String state,
      int hitCount,
      Instant firstSeenAt,
      Instant lastSeenAt,
      UUID ackBy,
      UUID resolvedBy,
      String resolutionNote) {}

  record RepControlTowerView(
      Instant generatedAt,
      int windowDays,
      UUID siteFilter,
      int totalOrders,
      int deliveredOrders,
      int openOrders,
      int ordersAtRiskCount,
      double otifPct,
      double avgLeadTimeHours,
      double p95LeadTimeHours,
      int censoredOpenCount,
      int stockoutRiskCount,
      int activeMachineStops,
      int portContainersInYard,
      long plannedCostCents,
      long actualCostCents,
      long simulatedCostCents,
      int openAlertsCount,
      List<RepOrderRisk> ordersAtRisk,
      List<RepStockRisk> stockRisks,
      List<RepAlertView> recentAlerts) {}

  record RepAlertActionCommand(@NotBlank @Size(max = 200) String note) {}

  record RepExportCommand(
      @NotBlank @Pattern(regexp = "CONTROL_TOWER|COSTS|ALERTS|PLANNING|SIMULATION") String kind,
      @NotBlank @Pattern(regexp = "CSV|JSON") String format,
      @Min(1) @Max(168) Integer ttlHours,
      @NotBlank @Size(max = 200) String reason) {}

  record RepExportSummary(
      UUID id,
      String kind,
      String format,
      UUID actor,
      int rowCount,
      String contentSha256,
      Instant createdAt,
      Instant expiresAt,
      boolean expired) {}

  private UUID authorize(Jwt jwt, UUID tenant, boolean write) {
    String role = access.context(jwt, tenant).role();
    if (!Set.of(
                "ADMIN",
                "PLANNER",
                "BUYER",
                "SUPERVISOR",
                "TRANSPORT",
                "PORT_OPERATOR",
                "WAREHOUSE")
            .contains(role)
        && (write || !"AUDITOR".equals(role))) throw new ResponseStatusException(FORBIDDEN);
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

  @GetMapping("/control-tower")
  RepControlTowerView controlTower(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam(defaultValue = "30") int days,
      @RequestParam(required = false) UUID siteId) {
    authorize(jwt, tenant, false);
    int win = Math.max(1, Math.min(365, days));

    int totalOrders =
        db.sql(
                """
   select count(*)::int from sales_order
   where tenant_id=? and created_at>=now()-make_interval(days=>?) and (?::uuid is null or site_id=?)
   """)
            .params(tenant, win, siteId, siteId)
            .query(Integer.class)
            .single();
    int deliveredOrders =
        db.sql(
                """
   select count(*)::int from sales_order
   where tenant_id=? and stage='DELIVERED' and created_at>=now()-make_interval(days=>?) and (?::uuid is null or site_id=?)
   """)
            .params(tenant, win, siteId, siteId)
            .query(Integer.class)
            .single();
    int openOrders =
        db.sql(
                """
   select count(*)::int from sales_order
   where tenant_id=? and stage not in ('DELIVERED','CANCELLED') and (?::uuid is null or site_id=?)
   """)
            .params(tenant, siteId, siteId)
            .query(Integer.class)
            .single();

    var riskOrders =
        db.sql(
                """
   select o.id order_id,s.code site_code,o.stage,o.mode,o.promised_on::text promised_on,o.priority,
   coalesce(sum(ol.quantity),0)::bigint ordered_qty,(o.promised_on < current_date) overdue
   from sales_order o join site s on s.tenant_id=o.tenant_id and s.id=o.site_id
   left join order_line ol on ol.tenant_id=o.tenant_id and ol.order_id=o.id
   where o.tenant_id=? and o.stage not in ('DELIVERED','CANCELLED') and (?::uuid is null or o.site_id=?)
   group by o.id,s.code,o.stage,o.mode,o.promised_on,o.priority
   order by overdue desc,o.promised_on asc,o.priority desc limit 25
   """)
            .params(tenant, siteId, siteId)
            .query(RepOrderRisk.class)
            .list();

    // Lead time of delivered orders (in hours) + censored count (open orders)
    List<Double> leadHours =
        db.sql(
                """
   select greatest(0.1,extract(epoch from (coalesce(confirmed_at,created_at)-created_at))/3600.0)
   from sales_order where tenant_id=? and stage='DELIVERED' and created_at>=now()-make_interval(days=>?)
   order by 1
   """)
            .params(tenant, win)
            .query(Double.class)
            .list();
    double avgLt =
        leadHours.isEmpty()
            ? 0.0
            : Math.round(
                    leadHours.stream().mapToDouble(Double::doubleValue).average().orElse(0) * 100.0)
                / 100.0;
    double p95Lt =
        leadHours.isEmpty()
            ? 0.0
            : Math.round(
                    leadHours.get(
                            Math.min(
                                leadHours.size() - 1, (int) Math.floor(leadHours.size() * 0.95)))
                        * 100.0)
                / 100.0;
    double otif =
        totalOrders > 0 ? Math.round((deliveredOrders * 10000.0) / totalOrders) / 100.0 : 100.0;

    var stockRisks =
        db.sql(
                """
   with avail as (
    select st.site_id,l.product_id,
    sum(greatest(0,st.physical-st.reserved-st.blocked))::bigint qty
    from stock st join inventory_lot l on l.tenant_id=st.tenant_id and l.id=st.lot_id
    where st.tenant_id=? and (?::uuid is null or st.site_id=?)
    group by st.site_id,l.product_id
   )
   select s.code site_code,p.sku,coalesce(a.qty,0)::bigint available,p.safety
   from product p join site s on s.tenant_id=p.tenant_id and s.active
   left join avail a on a.site_id=s.id and a.product_id=p.id
   where p.tenant_id=? and p.active and p.safety>0 and (?::uuid is null or s.id=?)
   and coalesce(a.qty,0) < p.safety
   order by available asc,p.sku limit 25
   """)
            .params(tenant, siteId, siteId, tenant, siteId, siteId)
            .query(RepStockRisk.class)
            .list();

    int machStops =
        db.sql(
                """
   select count(*)::int from machine_stop
   where tenant_id=? and ends_at>=now() and (?::uuid is null or site_id=?)
   """)
            .params(tenant, siteId, siteId)
            .query(Integer.class)
            .single();
    int inYard =
        db.sql(
                "select count(*)::int from yard_slot where tenant_id=? and (?::uuid is null or site_id=?)")
            .params(tenant, siteId, siteId)
            .query(Integer.class)
            .single();

    long plannedCost =
        db.sql(
                "select coalesce(sum(amount_cents),0)::bigint from fin_cost_entry where tenant_id=? and nature='PLANNED'")
            .param(tenant)
            .query(Long.class)
            .single();
    long actualCost =
        db.sql(
                "select coalesce(sum(amount_cents),0)::bigint from fin_cost_entry where tenant_id=? and nature='ACTUAL'")
            .param(tenant)
            .query(Long.class)
            .single();
    long simCost =
        db.sql(
                """
   select coalesce((result#>'{kpis,totalCostCents}')::bigint,0)
   from sim_run where tenant_id=? and state='COMPLETED' order by finished_at desc limit 1
   """)
            .param(tenant)
            .query(Long.class)
            .optional()
            .orElse(0L);

    var alerts = listAlertsInternal(tenant, null, 20);
    int openAlerts =
        db.sql("select count(*)::int from alert_event where tenant_id=? and state<>'RESOLVED'")
            .param(tenant)
            .query(Integer.class)
            .single();

    return new RepControlTowerView(
        Instant.now(),
        win,
        siteId,
        totalOrders,
        deliveredOrders,
        openOrders,
        riskOrders.size(),
        otif,
        avgLt,
        p95Lt,
        openOrders,
        stockRisks.size(),
        machStops,
        inYard,
        plannedCost,
        actualCost,
        simCost,
        openAlerts,
        riskOrders,
        stockRisks,
        alerts);
  }

  private List<RepAlertView> listAlertsInternal(UUID tenant, String state, int limit) {
    if (state != null && !state.isBlank()) {
      return db.sql(
              """
     select id,rule_code,kind,severity,entity_type,entity_ref,site_id,message,state,hit_count,
     first_seen_at,last_seen_at,ack_by,resolved_by,resolution_note
     from alert_event where tenant_id=? and state=? order by last_seen_at desc,id desc limit ?
     """)
          .params(tenant, state, limit)
          .query(RepAlertView.class)
          .list();
    }
    return db.sql(
            """
   select id,rule_code,kind,severity,entity_type,entity_ref,site_id,message,state,hit_count,
   first_seen_at,last_seen_at,ack_by,resolved_by,resolution_note
   from alert_event where tenant_id=? order by last_seen_at desc,id desc limit ?
   """)
        .params(tenant, limit)
        .query(RepAlertView.class)
        .list();
  }

  @GetMapping("/alerts")
  List<RepAlertView> listAlerts(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam(required = false) String state) {
    authorize(jwt, tenant, false);
    return listAlertsInternal(tenant, state, 100);
  }

  @PostMapping("/alerts/evaluate")
  List<RepAlertView> evaluateAlerts(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key) {
    UUID actor = authorize(jwt, tenant, true);
    journal.run(
        tenant,
        actor,
        key,
        "OperationalAlertsEvaluated",
        "Avaliação determinística de regras operacionais",
        Map.of("tenant", tenant),
        () -> {
          Instant bucket = Instant.now().truncatedTo(ChronoUnit.HOURS);
          int raised = 0;

          // 1. Overdue open sales orders -> DELAY
          var overdueOrders =
              db.sql(
                      """
     select id,site_id,promised_on::text promised from sales_order
     where tenant_id=? and stage not in ('DELIVERED','CANCELLED') and promised_on < current_date
     """)
                  .param(tenant)
                  .query(
                      (rs, i) ->
                          Map.of(
                              "id", rs.getObject("id", UUID.class),
                              "siteId", rs.getObject("site_id", UUID.class),
                              "promised", rs.getString("promised")))
                  .list();
          for (var o : overdueOrders) {
            upsertAlert(
                tenant,
                "R-DELAY",
                "DELAY",
                "HIGH",
                "SALES_ORDER",
                o.get("id").toString(),
                (UUID) o.get("siteId"),
                "Pedido em atraso: promessa " + o.get("promised"),
                "DELAY:ORDER:" + o.get("id"),
                bucket);
            raised++;
          }

          // 2. Stock below safety threshold -> STOCKOUT
          var lowStock =
              db.sql(
                      """
     with avail as (
      select st.site_id,l.product_id,
      sum(greatest(0,st.physical-st.reserved-st.blocked))::bigint qty
      from stock st join inventory_lot l on l.tenant_id=st.tenant_id and l.id=st.lot_id
      where st.tenant_id=? group by st.site_id,l.product_id
     )
     select s.id site_id,s.code site_code,p.sku,coalesce(a.qty,0)::bigint avail,p.safety
     from product p join site s on s.tenant_id=p.tenant_id and s.active
     left join avail a on a.site_id=s.id and a.product_id=p.id
     where p.tenant_id=? and p.active and p.safety>0 and coalesce(a.qty,0) < p.safety
     limit 20
     """)
                  .params(tenant, tenant)
                  .query(
                      (rs, i) ->
                          Map.of(
                              "siteId", rs.getObject("site_id", UUID.class),
                              "siteCode", rs.getString("site_code"),
                              "sku", rs.getString("sku"),
                              "avail", rs.getLong("avail"),
                              "safety", rs.getLong("safety")))
                  .list();
          for (var s : lowStock) {
            upsertAlert(
                tenant,
                "R-STOCKOUT",
                "STOCKOUT",
                "HIGH",
                "PRODUCT_SITE",
                s.get("siteCode") + ":" + s.get("sku"),
                (UUID) s.get("siteId"),
                "Saldo disponível ("
                    + s.get("avail")
                    + ") abaixo da segurança ("
                    + s.get("safety")
                    + ") em "
                    + s.get("siteCode"),
                "STOCKOUT:" + s.get("siteCode") + ":" + s.get("sku"),
                bucket);
            raised++;
          }

          // 3. Active machine stops -> MACHINE_STOP
          var stops =
              db.sql(
                      """
     select id,site_id,machine,reason from machine_stop where tenant_id=? and ends_at>=now()
     """)
                  .param(tenant)
                  .query(
                      (rs, i) ->
                          Map.of(
                              "id", rs.getObject("id", UUID.class),
                              "siteId", rs.getObject("site_id", UUID.class),
                              "machine", rs.getString("machine"),
                              "reason", rs.getString("reason")))
                  .list();
          for (var m : stops) {
            upsertAlert(
                tenant,
                "R-MACH-STOP",
                "MACHINE_STOP",
                "CRITICAL",
                "MACHINE",
                m.get("machine").toString(),
                (UUID) m.get("siteId"),
                "Parada ativa na máquina " + m.get("machine") + ": " + m.get("reason"),
                "MACHINE_STOP:" + m.get("id"),
                bucket);
            raised++;
          }

          return new Journal.Change(tenant, null, Map.of("evaluated", raised));
        });
    return listAlertsInternal(tenant, null, 50);
  }

  private void upsertAlert(
      UUID tenant,
      String ruleCode,
      String kind,
      String severity,
      String entityType,
      String entityRef,
      UUID siteId,
      String message,
      String dedupKey,
      Instant bucketStart) {
    db.sql(
            """
   insert into alert_event(tenant_id,rule_code,kind,severity,entity_type,entity_ref,site_id,message,dedup_key,bucket_start)
   values(?,?,?,?,?,?,?,?,?,?)
   on conflict (tenant_id,dedup_key,bucket_start)
   do update set hit_count=alert_event.hit_count+1,last_seen_at=clock_timestamp(),message=excluded.message
   """)
        .params(
            tenant,
            ruleCode,
            kind,
            severity,
            entityType,
            entityRef,
            siteId,
            message,
            dedupKey,
            java.sql.Timestamp.from(bucketStart))
        .update();
  }

  @PostMapping("/alerts/{id}/ack")
  RepAlertView ackAlert(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @PathVariable UUID id,
      @Valid @RequestBody RepAlertActionCommand cmd) {
    UUID actor = authorize(jwt, tenant, true);
    journal.run(
        tenant,
        actor,
        key,
        "OperationalAlertAcknowledged",
        cmd.note,
        Map.of("alertId", id, "note", cmd.note),
        () -> {
          int updated =
              db.sql(
                      """
     update alert_event set state='ACKNOWLEDGED',ack_by=?,ack_at=clock_timestamp()
     where tenant_id=? and id=? and state='OPEN'
     """)
                  .params(actor, tenant, id)
                  .update();
          if (updated == 0) {
            boolean exists =
                db.sql("select exists(select from alert_event where tenant_id=? and id=?)")
                    .params(tenant, id)
                    .query(Boolean.class)
                    .single();
            if (!exists) throw new ResponseStatusException(NOT_FOUND);
          }
          return new Journal.Change(id, "OPEN", "ACKNOWLEDGED");
        });
    return alertById(tenant, id);
  }

  @PostMapping("/alerts/{id}/resolve")
  RepAlertView resolveAlert(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @PathVariable UUID id,
      @Valid @RequestBody RepAlertActionCommand cmd) {
    UUID actor = authorize(jwt, tenant, true);
    journal.run(
        tenant,
        actor,
        key,
        "OperationalAlertResolved",
        cmd.note,
        Map.of("alertId", id, "note", cmd.note),
        () -> {
          int updated =
              db.sql(
                      """
     update alert_event set state='RESOLVED',resolved_by=?,resolved_at=clock_timestamp(),resolution_note=?
     where tenant_id=? and id=? and state<>'RESOLVED'
     """)
                  .params(actor, cmd.note, tenant, id)
                  .update();
          if (updated == 0) {
            boolean exists =
                db.sql("select exists(select from alert_event where tenant_id=? and id=?)")
                    .params(tenant, id)
                    .query(Boolean.class)
                    .single();
            if (!exists) throw new ResponseStatusException(NOT_FOUND);
          }
          return new Journal.Change(id, "OPEN", "RESOLVED");
        });
    return alertById(tenant, id);
  }

  private RepAlertView alertById(UUID tenant, UUID id) {
    return db.sql(
            """
   select id,rule_code,kind,severity,entity_type,entity_ref,site_id,message,state,hit_count,
   first_seen_at,last_seen_at,ack_by,resolved_by,resolution_note
   from alert_event where tenant_id=? and id=?
   """)
        .params(tenant, id)
        .query(RepAlertView.class)
        .optional()
        .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
  }

  @GetMapping("/exports")
  List<RepExportSummary> listExports(
      @AuthenticationPrincipal Jwt jwt, @RequestHeader("X-Tenant-ID") UUID tenant) {
    authorize(jwt, tenant, false);
    return db.sql(
            """
   select id,kind,format,actor,row_count,content_sha256,created_at,expires_at,(expires_at < clock_timestamp()) expired
   from report_export where tenant_id=? order by created_at desc,id desc limit 50
   """)
        .param(tenant)
        .query(RepExportSummary.class)
        .list();
  }

  @PostMapping("/exports")
  @ResponseStatus(CREATED)
  RepExportSummary createExport(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @Valid @RequestBody RepExportCommand cmd) {
    UUID actor = authorize(jwt, tenant, false); // Auditors may export authorized reports too!
    int ttl = cmd.ttlHours == null ? 24 : cmd.ttlHours;
    var receipt =
        journal.run(
            tenant,
            actor,
            key,
            "ReportExportCreated",
            cmd.reason,
            cmd,
            () -> {
              List<String> headers;
              List<List<String>> rows = new ArrayList<>();
              Object jsonPayload;
              switch (cmd.kind) {
                case "COSTS" -> {
                  headers =
                      List.of(
                          "id",
                          "category",
                          "nature",
                          "refKind",
                          "refId",
                          "quantity",
                          "unitCents",
                          "amountCents",
                          "note");
                  var list =
                      db.sql(
                              """
         select id::text,category,nature,ref_kind,ref_id,quantity::text,unit_cents::text,amount_cents::text,note
         from fin_cost_entry where tenant_id=? order by occurred_at desc limit 500
         """)
                          .param(tenant)
                          .query(
                              (rs, i) ->
                                  List.of(
                                      rs.getString(1),
                                      rs.getString(2),
                                      rs.getString(3),
                                      rs.getString(4),
                                      rs.getString(5),
                                      rs.getString(6),
                                      rs.getString(7),
                                      rs.getString(8),
                                      rs.getString(9)))
                          .list();
                  rows.addAll(list);
                  jsonPayload = Map.of("kind", "COSTS", "headers", headers, "rows", rows);
                }
                case "ALERTS" -> {
                  headers =
                      List.of(
                          "id",
                          "ruleCode",
                          "kind",
                          "severity",
                          "entityRef",
                          "state",
                          "hitCount",
                          "message");
                  var list =
                      db.sql(
                              """
         select id::text,rule_code,kind,severity,entity_ref,state,hit_count::text,message
         from alert_event where tenant_id=? order by last_seen_at desc limit 500
         """)
                          .param(tenant)
                          .query(
                              (rs, i) ->
                                  List.of(
                                      rs.getString(1),
                                      rs.getString(2),
                                      rs.getString(3),
                                      rs.getString(4),
                                      rs.getString(5),
                                      rs.getString(6),
                                      rs.getString(7),
                                      rs.getString(8)))
                          .list();
                  rows.addAll(list);
                  jsonPayload = Map.of("kind", "ALERTS", "headers", headers, "rows", rows);
                }
                case "PLANNING" -> {
                  headers = List.of("id", "state", "horizonDays", "freezeDays", "seed", "reason");
                  var list =
                      db.sql(
                              """
         select id::text,state,horizon_days::text,freeze_days::text,seed::text,reason
         from planning_run where tenant_id=? order by created_at desc limit 200
         """)
                          .param(tenant)
                          .query(
                              (rs, i) ->
                                  List.of(
                                      rs.getString(1),
                                      rs.getString(2),
                                      rs.getString(3),
                                      rs.getString(4),
                                      rs.getString(5),
                                      rs.getString(6)))
                          .list();
                  rows.addAll(list);
                  jsonPayload = Map.of("kind", "PLANNING", "headers", headers, "rows", rows);
                }
                case "SIMULATION" -> {
                  headers =
                      List.of("id", "scenarioCode", "state", "eventCount", "normalizedEventHash");
                  var list =
                      db.sql(
                              """
         select r.id::text,s.scenario_code,r.state,r.event_count::text,coalesce(r.normalized_event_hash,'')
         from sim_run r join sim_scenario s on s.tenant_id=r.tenant_id and s.id=r.scenario_id
         where r.tenant_id=? order by r.created_at desc limit 200
         """)
                          .param(tenant)
                          .query(
                              (rs, i) ->
                                  List.of(
                                      rs.getString(1),
                                      rs.getString(2),
                                      rs.getString(3),
                                      rs.getString(4),
                                      rs.getString(5)))
                          .list();
                  rows.addAll(list);
                  jsonPayload = Map.of("kind", "SIMULATION", "headers", headers, "rows", rows);
                }
                default -> {
                  var ct = controlTower(jwt, tenant, 30, null);
                  headers =
                      List.of(
                          "totalOrders",
                          "deliveredOrders",
                          "openOrders",
                          "otifPct",
                          "avgLeadTimeHours",
                          "p95LeadTimeHours",
                          "plannedCostCents",
                          "actualCostCents",
                          "simulatedCostCents",
                          "openAlertsCount");
                  rows.add(
                      List.of(
                          String.valueOf(ct.totalOrders),
                          String.valueOf(ct.deliveredOrders),
                          String.valueOf(ct.openOrders),
                          String.valueOf(ct.otifPct),
                          String.valueOf(ct.avgLeadTimeHours),
                          String.valueOf(ct.p95LeadTimeHours),
                          String.valueOf(ct.plannedCostCents),
                          String.valueOf(ct.actualCostCents),
                          String.valueOf(ct.simulatedCostCents),
                          String.valueOf(ct.openAlertsCount)));
                  jsonPayload = ct;
                }
              }
              String content;
              try {
                content =
                    "CSV".equals(cmd.format)
                        ? CsvSanitizer.encode(headers, rows)
                        : json.writerWithDefaultPrettyPrinter().writeValueAsString(jsonPayload);
              } catch (JsonProcessingException e) {
                throw new IllegalStateException(e);
              }
              String digest = sha256(content);
              UUID id = UUID.randomUUID();
              Instant expires = Instant.now().plus(ttl, ChronoUnit.HOURS);
              db.sql(
                      """
     insert into report_export(tenant_id,id,kind,format,actor,row_count,content_text,content_sha256,expires_at)
     values(?,?,?,?,?,?,?,?,?)
     """)
                  .params(
                      tenant,
                      id,
                      cmd.kind,
                      cmd.format,
                      actor,
                      rows.size(),
                      content,
                      digest,
                      java.sql.Timestamp.from(expires))
                  .update();
              return new Journal.Change(id, null, exportSummary(tenant, id));
            });
    return exportSummary(tenant, receipt.id());
  }

  private RepExportSummary exportSummary(UUID tenant, UUID id) {
    return db.sql(
            """
   select id,kind,format,actor,row_count,content_sha256,created_at,expires_at,(expires_at < clock_timestamp()) expired
   from report_export where tenant_id=? and id=?
   """)
        .params(tenant, id)
        .query(RepExportSummary.class)
        .optional()
        .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
  }

  @GetMapping("/exports/{id}/download")
  ResponseEntity<String> downloadExport(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @PathVariable UUID id) {
    authorize(jwt, tenant, false);
    var row =
        db.sql(
                """
   select kind,format,content_text,(expires_at < clock_timestamp()) expired
   from report_export where tenant_id=? and id=?
   """)
            .params(tenant, id)
            .query(
                (rs, i) ->
                    Map.of(
                        "kind", rs.getString("kind"),
                        "format", rs.getString("format"),
                        "content", rs.getString("content_text"),
                        "expired", rs.getBoolean("expired")))
            .optional()
            .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
    if ((Boolean) row.get("expired"))
      throw new ResponseStatusException(GONE, "Exportação expirada");
    boolean csv = "CSV".equals(row.get("format"));
    String ext = csv ? "csv" : "json";
    return ResponseEntity.ok()
        .contentType(
            csv ? MediaType.parseMediaType("text/csv; charset=utf-8") : MediaType.APPLICATION_JSON)
        .header(
            HttpHeaders.CONTENT_DISPOSITION,
            "attachment; filename=\"atlas-"
                + row.get("kind").toString().toLowerCase()
                + "."
                + ext
                + "\"")
        .body((String) row.get("content"));
  }
}
