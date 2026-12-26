package com.atlas.simulation;

import static org.springframework.http.HttpStatus.*;

import com.atlas.audit.Journal;
import com.atlas.identity.Access;
import com.atlas.simulation.SimulationValidation.*;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.util.*;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/simulation")
class SimulationLab {
  private final JdbcClient db;
  private final Access access;
  private final Journal journal;
  private final ObjectMapper json;

  SimulationLab(JdbcClient db, Access access, Journal journal, ObjectMapper json) {
    this.db = db;
    this.access = access;
    this.journal = journal;
    this.json = json;
  }

  record SimScenarioCommand(
      @NotBlank @Size(max = 120) String name,
      @NotBlank @Pattern(regexp = "S00|S01|S02|S03|S04|S05|S06|S07|S08|S09|CUSTOM")
          String scenarioCode,
      @Min(4) @Max(720) int horizonHours,
      int seed,
      @Min(1) @Max(30) int replicas,
      @Min(1) @Max(50) Integer ordersPerHour,
      SimIntervention customIntervention,
      @NotBlank @Size(max = 200) String reason) {}

  record SimActionCommand(@NotBlank @Size(max = 200) String reason) {}

  record SimScenarioView(
      UUID id,
      String name,
      String scenarioCode,
      UUID actor,
      int horizonHours,
      int seed,
      int replicas,
      String operationalFingerprint,
      String reason,
      Instant createdAt) {}

  record SimRunSummary(
      UUID id,
      UUID scenarioId,
      String scenarioName,
      String scenarioCode,
      UUID actor,
      String state,
      String inputHash,
      String operationalFingerprint,
      String normalizedEventHash,
      int eventCount,
      long durationMs,
      Instant createdAt,
      Instant finishedAt) {}

  record SimRunDetail(
      SimRunSummary run,
      SimSnapshot snapshot,
      SimResult result,
      String currentOperationalFingerprint,
      boolean operationalStateUnchanged) {}

  record SimSeekState(
      UUID runId,
      double requestedHour,
      double checkpointHour,
      int eventsReplayed,
      SimCheckpoint reconstructedState,
      List<SimEvent> deltaEvents) {}

  record SimComparisonView(
      UUID baselineRunId,
      UUID candidateRunId,
      String baselineCode,
      String candidateCode,
      boolean sameOperationalSnapshot,
      boolean sameSeed,
      SimKpiSummary baselineKpis,
      SimKpiSummary candidateKpis,
      SimReplicaStats baselineReplicas,
      SimReplicaStats candidateReplicas,
      double deltaOtifPct,
      double deltaFillRatePct,
      long deltaCostCents,
      int deltaUnmetUnits) {}

  record SimConvertResponse(UUID simulationRunId, UUID planningRunId, String planningState) {}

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

  record OperationalReading(UUID tenantId, Instant observedAt, String scope, String fingerprint) {}

  @GetMapping("/operational-fingerprint")
  @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ, timeout = 8)
  ResponseEntity<OperationalReading> readOperationalFingerprint(
      @AuthenticationPrincipal Jwt jwt, @RequestHeader("X-Tenant-ID") UUID tenant) {
    authorize(jwt, tenant, false);
    Instant observedAt =
        db.sql("select transaction_timestamp()")
            .query((rs, n) -> rs.getTimestamp(1).toInstant())
            .single();
    return ResponseEntity.ok()
        .cacheControl(CacheControl.noStore())
        .body(
            new OperationalReading(
                tenant, observedAt, "simulation-inputs-v1", operationalFingerprint(tenant)));
  }

  private String operationalFingerprint(UUID tenant) {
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

  private static SimIntervention preset(String code, SimIntervention custom) {
    if ("CUSTOM".equals(code) && custom != null) return custom;
    return switch (code) {
      case "S01" -> new SimIntervention(48, null, 0, 0, 0, 100, 100, 0, false, false);
      case "S02" -> new SimIntervention(0, 24, 8, 0, 0, 100, 100, 0, false, false);
      case "S03" -> new SimIntervention(0, null, 0, 1, 4, 100, 100, 0, false, false);
      case "S04" -> new SimIntervention(0, null, 0, 0, 0, 140, 100, 0, false, false);
      case "S05" -> new SimIntervention(0, null, 0, 0, 0, 100, 70, 0, false, false);
      case "S06" -> new SimIntervention(0, null, 0, 0, 0, 100, 100, 12, false, false);
      case "S07" -> new SimIntervention(0, null, 0, 0, 0, 100, 100, 0, true, false);
      case "S08" -> new SimIntervention(48, 24, 8, 1, 4, 100, 100, 0, false, false);
      case "S09" -> new SimIntervention(0, null, 0, 0, 0, 100, 100, 0, false, true);
      default -> new SimIntervention(0, null, 0, 0, 0, 100, 100, 0, false, false);
    };
  }

  private SimSnapshot freezeOperationalSnapshot(UUID tenant, SimScenarioCommand cmd) {
    int liveStock =
        db.sql(
                "select coalesce(sum(greatest(0,physical-reserved-blocked)),0)::int from stock where tenant_id=?")
            .param(tenant)
            .query(Integer.class)
            .single();
    int liveMachines =
        db.sql("select count(*)::int from machine where tenant_id=?")
            .param(tenant)
            .query(Integer.class)
            .single();
    int liveVehicles =
        db.sql("select count(*)::int from fleet_resource where tenant_id=? and kind='VEHICLE'")
            .param(tenant)
            .query(Integer.class)
            .single();
    int liveBerths =
        db.sql("select count(*)::int from port_asset where tenant_id=? and kind='BERTH'")
            .param(tenant)
            .query(Integer.class)
            .single();
    int baseStock = Math.max(80, Math.min(2000, liveStock));
    int machCount = Math.max(2, Math.min(20, liveMachines));
    int vehCount = Math.max(3, Math.min(20, liveVehicles));
    int berthCount = Math.max(2, Math.min(10, liveBerths));
    int oph = cmd.ordersPerHour == null ? 1 : cmd.ordersPerHour;
    return new SimSnapshot(
        cmd.scenarioCode,
        cmd.horizonHours,
        cmd.seed,
        cmd.replicas,
        Math.max(1, Math.min(24, cmd.horizonHours / 7)),
        400,
        oph,
        baseStock,
        4,
        machCount,
        4,
        vehCount,
        berthCount,
        4.0,
        18.0,
        2000,
        500,
        300,
        1500,
        preset(cmd.scenarioCode, cmd.customIntervention));
  }

  @GetMapping("/scenarios")
  List<SimScenarioView> listScenarios(
      @AuthenticationPrincipal Jwt jwt, @RequestHeader("X-Tenant-ID") UUID tenant) {
    authorize(jwt, tenant, false);
    return db.sql(
            """
   select id,name,scenario_code,actor,horizon_hours,seed,replicas,operational_fingerprint,reason,created_at
   from sim_scenario where tenant_id=? order by created_at desc,id desc limit 50
   """)
        .param(tenant)
        .query(SimScenarioView.class)
        .list();
  }

  @PostMapping("/scenarios")
  @ResponseStatus(CREATED)
  SimScenarioView createScenario(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @Valid @RequestBody SimScenarioCommand cmd) {
    UUID actor = authorize(jwt, tenant, true);
    var receipt =
        journal.run(
            tenant,
            actor,
            key,
            "SimulationScenarioCreated",
            cmd.reason,
            cmd,
            () -> {
              var snap = freezeOperationalSnapshot(tenant, cmd);
              String fp = operationalFingerprint(tenant);
              String raw;
              try {
                raw = json.writeValueAsString(snap);
              } catch (JsonProcessingException e) {
                throw new IllegalStateException(e);
              }
              UUID id = UUID.randomUUID();
              db.sql(
                      """
     insert into sim_scenario(tenant_id,id,name,scenario_code,actor,horizon_hours,seed,replicas,operational_fingerprint,snapshot,reason)
     values(?,?,?,?,?,?,?,?,?,?::jsonb,?)
     """)
                  .params(
                      tenant,
                      id,
                      cmd.name,
                      cmd.scenarioCode,
                      actor,
                      cmd.horizonHours,
                      cmd.seed,
                      cmd.replicas,
                      fp,
                      raw,
                      cmd.reason)
                  .update();
              return new Journal.Change(id, null, scenarioView(tenant, id));
            });
    return scenarioView(tenant, receipt.id());
  }

  private SimScenarioView scenarioView(UUID tenant, UUID id) {
    return db.sql(
            """
   select id,name,scenario_code,actor,horizon_hours,seed,replicas,operational_fingerprint,reason,created_at
   from sim_scenario where tenant_id=? and id=?
   """)
        .params(tenant, id)
        .query(SimScenarioView.class)
        .optional()
        .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
  }

  @PostMapping("/scenarios/{scenarioId}/runs")
  @ResponseStatus(ACCEPTED)
  SimRunSummary submitRun(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @PathVariable UUID scenarioId,
      @Valid @RequestBody SimActionCommand cmd) {
    UUID actor = authorize(jwt, tenant, true);
    var receipt =
        journal.run(
            tenant,
            actor,
            key,
            "SimulationRequested",
            cmd.reason,
            Map.of("scenarioId", scenarioId, "reason", cmd.reason),
            () -> {
              db.sql("select pg_advisory_xact_lock(hashtextextended(?,0))")
                  .param("sim-run:" + tenant)
                  .query((rs, i) -> true)
                  .single();
              var sc =
                  db.sql(
                          "select operational_fingerprint,snapshot::text snapshot from sim_scenario where tenant_id=? and id=?")
                      .params(tenant, scenarioId)
                      .query(
                          (rs, i) ->
                              Map.of(
                                  "fp", rs.getString("operational_fingerprint"),
                                  "snap", rs.getString("snapshot")))
                      .optional()
                      .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
              String snapRaw = sc.get("snap");
              String digest = sha256(snapRaw);
              UUID id = UUID.randomUUID();
              UUID event =
                  db.sql(
                          """
     insert into domain_outbox(tenant_id,aggregate_id,aggregate_version,event_type,correlation_id,causation_id,payload)
     values(?,?,1,'SimulationRequested',current_setting('atlas.correlation_id')::uuid,?,
       jsonb_build_object('inputHash',?::text,'snapshot',?::text)) returning event_id
     """)
                      .params(tenant, id, key, digest, snapRaw)
                      .query(UUID.class)
                      .single();
              db.sql(
                      """
     insert into sim_run(tenant_id,id,scenario_id,actor,request_event,state,input_hash,operational_fingerprint)
     values(?,?,?,?,?,'QUEUED',?,?)
     """)
                  .params(tenant, id, scenarioId, actor, event, digest, sc.get("fp"))
                  .update();
              return new Journal.Change(id, null, runSummary(tenant, id));
            });
    return runSummary(tenant, receipt.id());
  }

  private SimRunSummary runSummary(UUID tenant, UUID id) {
    return db.sql(
            """
   select r.id,r.scenario_id,s.name scenario_name,s.scenario_code,r.actor,r.state,r.input_hash,
   r.operational_fingerprint,r.normalized_event_hash,r.event_count,r.duration_ms,r.created_at,r.finished_at
   from sim_run r join sim_scenario s on s.tenant_id=r.tenant_id and s.id=r.scenario_id
   where r.tenant_id=? and r.id=?
   """)
        .params(tenant, id)
        .query(SimRunSummary.class)
        .optional()
        .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
  }

  @GetMapping("/runs")
  List<SimRunSummary> listRuns(
      @AuthenticationPrincipal Jwt jwt, @RequestHeader("X-Tenant-ID") UUID tenant) {
    authorize(jwt, tenant, false);
    return db.sql(
            """
   select r.id,r.scenario_id,s.name scenario_name,s.scenario_code,r.actor,r.state,r.input_hash,
   r.operational_fingerprint,r.normalized_event_hash,r.event_count,r.duration_ms,r.created_at,r.finished_at
   from sim_run r join sim_scenario s on s.tenant_id=r.tenant_id and s.id=r.scenario_id
   where r.tenant_id=? order by r.created_at desc,r.id desc limit 50
   """)
        .param(tenant)
        .query(SimRunSummary.class)
        .list();
  }

  @GetMapping("/runs/{id}")
  SimRunDetail getRun(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @PathVariable UUID id) {
    authorize(jwt, tenant, false);
    var summary = runSummary(tenant, id);
    var row =
        db.sql(
                """
   select s.snapshot::text snapshot,r.result::text result
   from sim_run r join sim_scenario s on s.tenant_id=r.tenant_id and s.id=r.scenario_id
   where r.tenant_id=? and r.id=?
   """)
            .params(tenant, id)
            .query(
                (rs, i) ->
                    Map.of(
                        "snap",
                        rs.getString("snapshot"),
                        "res",
                        rs.getString("result") == null ? "" : rs.getString("result")))
            .single();
    String curFp = operationalFingerprint(tenant);
    try {
      var snap = json.readValue(row.get("snap"), SimSnapshot.class);
      var res = row.get("res").isEmpty() ? null : json.readValue(row.get("res"), SimResult.class);
      return new SimRunDetail(
          summary, snap, res, curFp, curFp.equals(summary.operationalFingerprint()));
    } catch (JsonProcessingException e) {
      throw new IllegalStateException(e);
    }
  }

  @GetMapping("/runs/{id}/events")
  List<SimEvent> getEvents(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @PathVariable UUID id,
      @RequestParam(defaultValue = "0") int fromSeq,
      @RequestParam(defaultValue = "100") int limit) {
    authorize(jwt, tenant, false);
    runSummary(tenant, id);
    int capped = Math.max(1, Math.min(500, limit));
    return db.sql(
            """
   select seq,sim_time_hours,entity,source,kind,site,payload::text payload
   from sim_event where tenant_id=? and run_id=? and seq>? order by seq limit ?
   """)
        .params(tenant, id, fromSeq, capped)
        .query(
            (rs, i) -> {
              try {
                @SuppressWarnings("unchecked")
                Map<String, Object> pl = json.readValue(rs.getString("payload"), Map.class);
                return new SimEvent(
                    rs.getInt("seq"),
                    rs.getDouble("sim_time_hours"),
                    rs.getString("entity"),
                    rs.getString("source"),
                    rs.getString("kind"),
                    rs.getString("site"),
                    pl);
              } catch (JsonProcessingException e) {
                throw new IllegalStateException(e);
              }
            })
        .list();
  }

  @GetMapping("/runs/{id}/seek")
  SimSeekState seekRun(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @PathVariable UUID id,
      @RequestParam double atHour) {
    authorize(jwt, tenant, false);
    runSummary(tenant, id);
    if (atHour < 0 || atHour > 720) throw new ResponseStatusException(BAD_REQUEST);
    var cpRow =
        db.sql(
                """
   select sim_time_hours,last_seq,state::text state from sim_checkpoint
   where tenant_id=? and run_id=? and sim_time_hours<=? order by sim_time_hours desc,seq_idx desc limit 1
   """)
            .params(tenant, id, atHour)
            .query(
                (rs, i) ->
                    Map.of(
                        "t", rs.getDouble("sim_time_hours"),
                        "seq", rs.getInt("last_seq"),
                        "state", rs.getString("state")))
            .optional()
            .orElseThrow(() -> new ResponseStatusException(CONFLICT, "run has no checkpoints yet"));
    double cpHour = (Double) cpRow.get("t");
    int cpSeq = (Integer) cpRow.get("seq");
    SimCheckpoint baseCp;
    try {
      baseCp = json.readValue((String) cpRow.get("state"), SimCheckpoint.class);
    } catch (JsonProcessingException e) {
      throw new IllegalStateException(e);
    }
    var deltas =
        db.sql(
                """
   select seq,sim_time_hours,entity,source,kind,site,payload::text payload
   from sim_event where tenant_id=? and run_id=? and seq>? and sim_time_hours<=? order by seq limit 200
   """)
            .params(tenant, id, cpSeq, atHour)
            .query(
                (rs, i) -> {
                  try {
                    @SuppressWarnings("unchecked")
                    Map<String, Object> pl = json.readValue(rs.getString("payload"), Map.class);
                    return new SimEvent(
                        rs.getInt("seq"),
                        rs.getDouble("sim_time_hours"),
                        rs.getString("entity"),
                        rs.getString("source"),
                        rs.getString("kind"),
                        rs.getString("site"),
                        pl);
                  } catch (JsonProcessingException e) {
                    throw new IllegalStateException(e);
                  }
                })
            .list();

    // Apply delta events deterministically on top of checkpoint state
    int created = baseCp.ordersCreated();
    int delivered = baseCp.ordersDelivered();
    int unmet = baseCp.ordersUnmet();
    int inv = baseCp.inventoryUnits();
    int lastSeq = baseCp.lastSeq();
    List<String> alerts = new ArrayList<>(baseCp.activeAlerts());
    for (var ev : deltas) {
      lastSeq = ev.seq();
      switch (ev.kind()) {
        case "ORDER_CREATED" -> created++;
        case "ORDER_DELIVERED" -> delivered++;
        case "ORDER_STOCKOUT", "TRANSIT_EXCEEDED_HORIZON", "VESSEL_WINDOW_MISSED" -> unmet++;
        case "REPLENISHMENT_ARRIVED" -> {
          Object invAfter = ev.payload().get("inventoryAfter");
          if (invAfter instanceof Number n) inv = n.intValue();
        }
        case "MACHINE_OUTAGE_STARTED" -> {
          if (!alerts.contains("MACHINE_OUTAGE")) alerts.add("MACHINE_OUTAGE");
        }
        case "MACHINE_OUTAGE_ENDED" -> alerts.remove("MACHINE_OUTAGE");
        case "VEHICLE_UNAVAILABLE" -> {
          if (!alerts.contains("VEHICLE_UNAVAILABLE")) alerts.add("VEHICLE_UNAVAILABLE");
        }
        case "ROAD_LANE_BLOCKED" -> {
          if (!alerts.contains("ROAD_LANE_BLOCKED")) alerts.add("ROAD_LANE_BLOCKED");
        }
        default -> {}
      }
    }
    var reconstructed =
        new SimCheckpoint(
            atHour,
            lastSeq,
            sha256(baseCp.stateHash() + "|" + lastSeq + "|" + atHour).substring(0, 16),
            inv,
            created,
            delivered,
            unmet,
            baseCp.factoryQueue(),
            baseCp.cdQueue(),
            baseCp.portQueue(),
            baseCp.vehiclesBusy(),
            baseCp.cumulativeCostCents(),
            alerts);
    return new SimSeekState(id, atHour, cpHour, deltas.size(), reconstructed, deltas);
  }

  @PostMapping("/runs/{id}/cancel")
  SimRunSummary cancelRun(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @PathVariable UUID id,
      @Valid @RequestBody SimActionCommand cmd) {
    UUID actor = authorize(jwt, tenant, true);
    journal.run(
        tenant,
        actor,
        key,
        "SimulationCancelled",
        cmd.reason,
        Map.of("runId", id, "reason", cmd.reason),
        () -> {
          String state =
              db.sql("select state from sim_run where tenant_id=? and id=? for update")
                  .params(tenant, id)
                  .query(String.class)
                  .optional()
                  .orElseThrow(() -> new ResponseStatusException(NOT_FOUND));
          if ("CANCELLED".equals(state)) return new Journal.Change(id, state, "CANCELLED");
          if (!Set.of("QUEUED", "COMPUTING").contains(state))
            throw new ResponseStatusException(CONFLICT, "cannot cancel run in state " + state);
          db.sql(
                  "update sim_run set state='CANCELLED',finished_at=clock_timestamp() where tenant_id=? and id=?")
              .params(tenant, id)
              .update();
          return new Journal.Change(id, state, "CANCELLED");
        });
    return runSummary(tenant, id);
  }

  @GetMapping("/compare")
  SimComparisonView compareRuns(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestParam UUID baselineRunId,
      @RequestParam UUID candidateRunId) {
    authorize(jwt, tenant, false);
    var b = getRun(jwt, tenant, baselineRunId);
    var c = getRun(jwt, tenant, candidateRunId);
    if (b.result() == null || c.result() == null)
      throw new ResponseStatusException(CONFLICT, "both runs must be completed before comparison");
    var bk = b.result().kpis();
    var ck = c.result().kpis();
    return new SimComparisonView(
        baselineRunId,
        candidateRunId,
        b.run().scenarioCode(),
        c.run().scenarioCode(),
        b.run().operationalFingerprint().equals(c.run().operationalFingerprint()),
        b.snapshot().seed() == c.snapshot().seed(),
        bk,
        ck,
        b.result().replicaStats(),
        c.result().replicaStats(),
        Math.round((ck.otifPct() - bk.otifPct()) * 100.0) / 100.0,
        Math.round((ck.fillRatePct() - bk.fillRatePct()) * 100.0) / 100.0,
        ck.totalCostCents() - bk.totalCostCents(),
        ck.unmetUnits() - bk.unmetUnits());
  }

  @PostMapping("/runs/{id}/convert-to-plan")
  @ResponseStatus(ACCEPTED)
  SimConvertResponse convertToPlan(
      @AuthenticationPrincipal Jwt jwt,
      @RequestHeader("X-Tenant-ID") UUID tenant,
      @RequestHeader("Idempotency-Key") UUID key,
      @PathVariable UUID id,
      @Valid @RequestBody SimActionCommand cmd) {
    UUID actor = authorize(jwt, tenant, true);
    var sim = getRun(jwt, tenant, id);
    if (sim.result() == null || !"COMPLETED".equals(sim.run().state()))
      throw new ResponseStatusException(CONFLICT, "simulation run not completed");
    if (!"FEASIBLE".equals(sim.result().status()) || sim.result().proposal() == null)
      throw new ResponseStatusException(
          CONFLICT, "Simulação inviável não pode ser convertida em proposta operacional");

    // Creates a QUEUED PlanningStudio proposal (requires explicit human review & approval, never
    // direct operational apply!)
    var receipt =
        journal.run(
            tenant,
            actor,
            key,
            "SimulationConvertedToPlan",
            cmd.reason,
            Map.of("simRunId", id, "reason", cmd.reason),
            () -> {
              // Find active site and product for planning proposal
              String siteCode =
                  db.sql(
                          "select code from site where tenant_id=? and active order by kind,code limit 1")
                      .param(tenant)
                      .query(String.class)
                      .optional()
                      .orElse("CD-SP");
              String sku =
                  db.sql(
                          "select sku from product where tenant_id=? and active order by sku limit 1")
                      .param(tenant)
                      .query(String.class)
                      .optional()
                      .orElse("KIT-A");
              int qty = Math.max(4, sim.result().proposal().suggestedReplenishmentUnits());
              int freeze = sim.result().proposal().suggestedFreezeDays();
              Map<String, Object> planSnap = new LinkedHashMap<>();
              planSnap.put("horizonDays", Math.max(7, sim.snapshot().horizonHours() / 24));
              planSnap.put("freezeDays", freeze);
              planSnap.put("maxPasses", 3);
              planSnap.put("seed", sim.snapshot().seed());
              planSnap.put("timeLimitMs", 5000);
              planSnap.put(
                  "supplies",
                  List.of(
                      Map.of(
                          "site", siteCode, "sku", sku, "available", qty, "unitCostCents", 2500)));
              planSnap.put("offers", List.of());
              planSnap.put("bom", List.of());
              planSnap.put("machines", List.of());
              planSnap.put("lanes", List.of());
              Map<String, Object> dem = new LinkedHashMap<>();
              dem.put("orderId", "SIM-PROP-" + id.toString().substring(0, 8));
              dem.put("site", siteCode);
              dem.put("sku", sku);
              dem.put("quantity", qty);
              dem.put("dueDay", 3);
              dem.put("priority", 4);
              dem.put("mode", "DOMESTIC");
              dem.put("frozen", freeze > 0);
              dem.put("allowLate", true);
              dem.put("latenessPenaltyCents", 5000);
              dem.put("unmetPenaltyCents", 50000);
              planSnap.put("demands", List.of(dem));
              planSnap.put("priorPlanOrderIds", List.of());
              String raw;
              try {
                raw = json.writeValueAsString(planSnap);
              } catch (JsonProcessingException e) {
                throw new IllegalStateException(e);
              }
              String digest = sha256(raw);
              String fp = operationalFingerprint(tenant);
              UUID planId = UUID.randomUUID();
              UUID event =
                  db.sql(
                          """
     insert into domain_outbox(tenant_id,aggregate_id,aggregate_version,event_type,correlation_id,causation_id,payload)
     values(?,?,1,'PlanningRequested',current_setting('atlas.correlation_id')::uuid,?,
       jsonb_build_object('inputHash',?::text,'snapshot',?::text)) returning event_id
     """)
                      .params(tenant, planId, key, digest, raw)
                      .query(UUID.class)
                      .single();
              db.sql(
                      """
     insert into planning_run(tenant_id,id,actor,request_event,state,horizon_days,freeze_days,max_passes,seed,time_limit_ms,input_hash,state_fingerprint,reason,snapshot)
     values(?,?,?,?,'QUEUED',?,?,3,?,5000,?,?,?,?::jsonb)
     """)
                  .params(
                      tenant,
                      planId,
                      actor,
                      event,
                      Math.max(7, sim.snapshot().horizonHours() / 24),
                      freeze,
                      sim.snapshot().seed(),
                      digest,
                      fp,
                      "Proposta convertida de simulação "
                          + sim.run().scenarioCode()
                          + ": "
                          + cmd.reason,
                      raw)
                  .update();
              return new Journal.Change(
                  planId, null, Map.of("planningRunId", planId, "state", "QUEUED"));
            });
    return new SimConvertResponse(id, receipt.id(), "QUEUED");
  }
}
