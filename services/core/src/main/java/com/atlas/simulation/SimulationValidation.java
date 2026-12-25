package com.atlas.simulation;

import java.util.*;

final class SimulationValidation {
  private SimulationValidation() {}

  record SimIntervention(
      int supplierDelayHours,
      Integer machineOutageStartHour,
      int machineOutageDurationHours,
      int vehicleUnavailableCount,
      int vehicleUnavailableAtHour,
      int demandMultiplierPct,
      int cdStagingCapacityPct,
      int berthDelayHours,
      boolean blockedRoadLane,
      boolean infeasibleZeroSupply) {}

  record SimSnapshot(
      String scenarioCode,
      int horizonHours,
      int seed,
      int replicas,
      int checkpointIntervalHours,
      int maxStoredEvents,
      int ordersPerHour,
      int baseStockUnits,
      int initialOrderBatchQty,
      int machineCount,
      int cdStagingSlots,
      int vehicleCount,
      int portBerthCount,
      double roadTransitHours,
      double seaTransitHours,
      long unitMaterialCostCents,
      long unitConversionCostCents,
      long unitTransportCostCents,
      long portHandlingCents,
      SimIntervention intervention) {}

  record SimEvent(
      int seq,
      double simTimeHours,
      String entity,
      String source,
      String kind,
      String site,
      Map<String, Object> payload) {}

  record SimCheckpoint(
      double simTimeHours,
      int lastSeq,
      String stateHash,
      int inventoryUnits,
      int ordersCreated,
      int ordersDelivered,
      int ordersUnmet,
      int factoryQueue,
      int cdQueue,
      int portQueue,
      int vehiclesBusy,
      long cumulativeCostCents,
      List<String> activeAlerts) {}

  record SimKpiSummary(
      double otifPct,
      double fillRatePct,
      double avgLeadTimeHours,
      double p95LeadTimeHours,
      int throughputUnits,
      double factoryUtilPct,
      int cdQueueMax,
      double portDwellAvgHours,
      int finalStockUnits,
      int unmetUnits,
      long totalCostCents,
      List<String> cascadingImpacts) {}

  record SimReplicaStats(
      int replicas,
      List<Integer> seeds,
      double otifMean,
      double otifP10,
      double otifP50,
      double otifP90,
      long costMeanCents,
      long costP10Cents,
      long costP50Cents,
      long costP90Cents,
      double unmetMean,
      String uncertaintyNote) {}

  record SimProposalSuggestion(
      String summary,
      int suggestedReplenishmentUnits,
      int suggestedFreezeDays,
      boolean blockedLaneHint,
      boolean requiresHumanApproval) {}

  record SimResult(
      String algorithmId,
      int version,
      String scenarioCode,
      String inputHash,
      int seed,
      long durationMs,
      String status,
      String normalizedEventHash,
      int eventCount,
      boolean eventsTruncated,
      List<SimEvent> events,
      List<SimCheckpoint> checkpoints,
      SimKpiSummary kpis,
      SimReplicaStats replicaStats,
      List<String> reasonCodes,
      SimProposalSuggestion proposal,
      List<String> assumptions) {}

  private static void check(boolean ok, String msg) {
    if (!ok) throw new IllegalArgumentException("invalid simulation result: " + msg);
  }

  static void verify(SimSnapshot snap, SimResult res) {
    check("ALG-08".equals(res.algorithmId), "algorithmId");
    check(res.version == 1, "version");
    check(res.seed == snap.seed, "seed");
    check(res.durationMs >= 0, "durationMs");
    check(
        res.normalizedEventHash != null && res.normalizedEventHash.matches("^[0-9a-f]{64}$"),
        "normalizedEventHash");
    check(res.checkpoints != null && !res.checkpoints.isEmpty(), "checkpoints");
    check(res.kpis != null && res.replicaStats != null, "kpis/replicas");
    check(res.replicaStats.replicas == snap.replicas, "replica count");
    check(res.events != null, "events");

    int prevSeq = 0;
    double prevTime = -1.0;
    for (var ev : res.events) {
      check(ev.seq > prevSeq, "non-monotonic seq");
      check(ev.simTimeHours >= prevTime, "non-monotonic simTime");
      check(ev.simTimeHours >= 0.0 && ev.simTimeHours <= snap.horizonHours + 1e-6, "event horizon");
      if ("MACHINE_OUTAGE_STARTED".equals(ev.kind)
          && snap.intervention != null
          && snap.intervention.machineOutageStartHour != null) {
        check(
            ev.simTimeHours + 1e-6 >= snap.intervention.machineOutageStartHour,
            "premature machine outage");
      }
      if ("VEHICLE_UNAVAILABLE".equals(ev.kind) && snap.intervention != null) {
        check(
            ev.simTimeHours + 1e-6 >= snap.intervention.vehicleUnavailableAtHour,
            "premature vehicle outage");
      }
      prevSeq = ev.seq;
      prevTime = ev.simTimeHours;
    }

    double prevCp = -1.0;
    for (var cp : res.checkpoints) {
      check(cp.simTimeHours >= prevCp, "non-monotonic checkpoint");
      check(cp.ordersDelivered + cp.ordersUnmet <= cp.ordersCreated, "checkpoint order balance");
      check(cp.inventoryUnits >= 0, "negative checkpoint inventory");
      prevCp = cp.simTimeHours;
    }

    if ("INFEASIBLE".equals(res.status)) {
      check(res.reasonCodes != null && !res.reasonCodes.isEmpty(), "infeasible reasons");
      check(res.proposal == null, "infeasible must not propose");
    } else {
      check("FEASIBLE".equals(res.status), "status");
      if (res.proposal != null) {
        check(res.proposal.requiresHumanApproval, "proposal must require approval");
      }
    }
  }
}
