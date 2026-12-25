package com.atlas.planning;

import java.util.*;

final class PlanningValidation {
  private PlanningValidation() {}

  record PlanSupply(String site, String sku, int available, long unitCostCents) {}

  record PlanSupplierOffer(
      String supplier,
      String site,
      String sku,
      int leadDays,
      int moq,
      int multiple,
      int capacity,
      long unitCostCents) {}

  record PlanBomEdge(String parentSku, String componentSku, int qtyPerUnit) {}

  record PlanMachine(
      String site,
      String sku,
      int minutesPerUnit,
      int capacityMinutesPerDay,
      long productionCostCents,
      List<Integer> unavailableDays) {}

  record PlanLane(
      String id,
      String source,
      String destination,
      String mode,
      int transitDays,
      int capacityUnitsPerDay,
      long unitCostCents,
      boolean blocked) {}

  record PlanDemand(
      String orderId,
      String site,
      String sku,
      int quantity,
      int dueDay,
      int priority,
      String mode,
      boolean frozen,
      boolean allowLate,
      long latenessPenaltyCents,
      long unmetPenaltyCents) {}

  record PlanSnapshot(
      int horizonDays,
      int freezeDays,
      int maxPasses,
      int seed,
      int timeLimitMs,
      List<PlanSupply> supplies,
      List<PlanSupplierOffer> offers,
      List<PlanBomEdge> bom,
      List<PlanMachine> machines,
      List<PlanLane> lanes,
      List<PlanDemand> demands,
      List<String> priorPlanOrderIds) {}

  record PlanPurchase(
      String supplier,
      String site,
      String sku,
      int quantity,
      int orderDay,
      int arrivalDay,
      long costCents) {}

  record PlanProduction(
      String site, String sku, int day, int quantity, int minutesUsed, long costCents) {}

  record PlanTransfer(
      String laneId,
      String source,
      String destination,
      String sku,
      int day,
      int arrivalDay,
      int quantity,
      long costCents) {}

  record PlanAllocation(
      String orderId,
      String site,
      String sku,
      int allocated,
      int unmet,
      Integer deliveryDay,
      int lateDays,
      boolean frozenPreserved) {}

  record PlanUnmetReason(
      String orderId, String sku, int shortage, String reasonCode, String explanation) {}

  record PlanScore(
      long unmetPriorityUnits,
      long unmetUnits,
      long lateDaysTotal,
      long purchaseCostCents,
      long productionCostCents,
      long transportCostCents,
      long latenessPenaltyCents,
      long unmetPenaltyCents,
      long totalOperationalCostCents,
      long planChanges,
      double fillRatePct) {
    int compareLex(PlanScore other) {
      int c = Long.compare(unmetPriorityUnits, other.unmetPriorityUnits);
      if (c != 0) return c;
      c = Long.compare(latenessPenaltyCents, other.latenessPenaltyCents);
      if (c != 0) return c;
      c = Long.compare(totalOperationalCostCents, other.totalOperationalCostCents);
      if (c != 0) return c;
      return Long.compare(planChanges, other.planChanges);
    }
  }

  record PlanAlternative(
      String name,
      String status,
      int passesExecuted,
      List<PlanPurchase> purchases,
      List<PlanProduction> productions,
      List<PlanTransfer> transfers,
      List<PlanAllocation> allocations,
      List<PlanUnmetReason> unmet,
      PlanScore score,
      List<String> explanations) {}

  record PlanResult(
      String algorithmId,
      int version,
      String inputHash,
      int seed,
      long durationMs,
      int timeLimitMs,
      String status,
      String selected,
      String reason,
      String decompositionNotice,
      PlanAlternative proposal,
      PlanAlternative baseline,
      List<String> violations) {}

  private static void check(boolean ok, String msg) {
    if (!ok) throw new IllegalArgumentException("invalid planning result: " + msg);
  }

  static void verify(PlanSnapshot snapshot, PlanResult result) {
    check("ALG-09".equals(result.algorithmId), "algorithmId");
    check(result.version == 1, "version");
    check(result.seed == snapshot.seed, "seed");
    check(result.timeLimitMs == snapshot.timeLimitMs, "timeLimitMs");
    check(result.durationMs >= 0, "durationMs");
    check(result.proposal != null && result.baseline != null, "alternatives");
    check(result.violations != null, "violations");

    verifyAlternative(snapshot, result.baseline);
    verifyAlternative(snapshot, result.proposal);

    if ("FEASIBLE".equals(result.status)) {
      check(result.violations.isEmpty(), "feasible with violations");
      check(
          "DECOMPOSED_CPSAT".equals(result.selected) || "BASELINE_GREEDY".equals(result.selected),
          "selected");
      if ("DECOMPOSED_CPSAT".equals(result.selected) && "FEASIBLE".equals(result.baseline.status)) {
        check(
            result.proposal.score.compareLex(result.baseline.score) <= 0,
            "proposal worse than feasible baseline");
      }
    } else {
      check(
          "INFEASIBLE".equals(result.status) || "UNKNOWN".equals(result.status),
          "status " + result.status);
      check(result.selected == null, "infeasible must not select alternative");
    }
  }

  static void verifyAlternative(PlanSnapshot snapshot, PlanAlternative alt) {
    check(alt.passesExecuted >= 1 && alt.passesExecuted <= snapshot.maxPasses, "passesExecuted");
    check(alt.score != null, "score");

    // 1. Supplier offers
    Map<String, PlanSupplierOffer> offers = new HashMap<>();
    for (var o : snapshot.offers) {
      offers.put(o.supplier + "|" + o.site + "|" + o.sku, o);
    }
    Map<String, Integer> offerUsed = new HashMap<>();
    long purchaseCost = 0;
    Map<String, Integer> supplyPool = new HashMap<>();
    for (var s : snapshot.supplies) {
      supplyPool.merge(s.site + "|" + s.sku, s.available, Integer::sum);
    }
    for (var p : alt.purchases) {
      String k = p.supplier + "|" + p.site + "|" + p.sku;
      var off = offers.get(k);
      check(off != null, "unknown offer " + k);
      check(p.quantity >= off.moq && p.quantity % off.multiple == 0, "lot sizing " + k);
      check(
          p.orderDay >= 0
              && p.arrivalDay == p.orderDay + off.leadDays
              && p.arrivalDay < snapshot.horizonDays,
          "purchase horizon " + k);
      check(p.costCents == (long) p.quantity * off.unitCostCents, "purchase cost " + k);
      int used = offerUsed.merge(k, p.quantity, Integer::sum);
      check(used <= off.capacity, "supplier capacity " + k);
      purchaseCost += p.costCents;
      supplyPool.merge(p.site + "|" + p.sku, p.quantity, Integer::sum);
    }

    // 2. Machine daily capacity & BOM consumption
    Map<String, PlanMachine> machines = new HashMap<>();
    for (var m : snapshot.machines) {
      machines.put(m.site + "|" + m.sku, m);
    }
    Map<String, List<PlanBomEdge>> bomByParent = new HashMap<>();
    for (var b : snapshot.bom) {
      bomByParent.computeIfAbsent(b.parentSku, x -> new ArrayList<>()).add(b);
    }
    Map<String, Integer> machDayMin = new HashMap<>();
    long productionCost = 0;
    for (var pr : alt.productions) {
      String mk = pr.site + "|" + pr.sku;
      var m = machines.get(mk);
      check(m != null, "unknown machine " + mk);
      check(
          pr.day >= 0
              && pr.day < snapshot.horizonDays
              && (m.unavailableDays == null || !m.unavailableDays.contains(pr.day)),
          "production day " + pr.day);
      check(pr.minutesUsed == pr.quantity * m.minutesPerUnit, "production minutes");
      check(pr.costCents == (long) pr.quantity * m.productionCostCents, "production cost");
      int usedMin = machDayMin.merge(mk + "|" + pr.day, pr.minutesUsed, Integer::sum);
      check(usedMin <= m.capacityMinutesPerDay, "machine capacity " + mk);
      productionCost += pr.costCents;

      for (var edge : bomByParent.getOrDefault(pr.sku, List.of())) {
        String ck = pr.site + "|" + edge.componentSku;
        int need = pr.quantity * edge.qtyPerUnit;
        int have = supplyPool.getOrDefault(ck, 0);
        check(have >= need, "BOM shortage " + ck);
        supplyPool.put(ck, have - need);
      }
      supplyPool.merge(mk, pr.quantity, Integer::sum);
    }

    // 3. Network lanes & flow conservation
    Map<String, PlanLane> lanes = new HashMap<>();
    for (var ln : snapshot.lanes) {
      lanes.put(ln.id, ln);
    }
    Map<String, Integer> laneDayUse = new HashMap<>();
    Map<String, Integer> inflow = new HashMap<>();
    Map<String, Integer> outflow = new HashMap<>();
    long transportCost = 0;
    for (var tr : alt.transfers) {
      var ln = lanes.get(tr.laneId);
      check(ln != null && !ln.blocked, "blocked or unknown lane " + tr.laneId);
      check(ln.source.equals(tr.source) && ln.destination.equals(tr.destination), "lane endpoints");
      check(tr.day >= 0 && tr.day < snapshot.horizonDays, "transfer day");
      check(tr.arrivalDay == tr.day + ln.transitDays, "transfer arrival");
      check(tr.quantity > 0, "transfer qty");
      check(tr.costCents == (long) tr.quantity * ln.unitCostCents, "transfer cost");
      int used = laneDayUse.merge(tr.laneId + "|" + tr.day, tr.quantity, Integer::sum);
      check(used <= ln.capacityUnitsPerDay, "lane capacity " + tr.laneId);
      transportCost += tr.costCents;
      outflow.merge(tr.source + "|" + tr.sku, tr.quantity, Integer::sum);
      inflow.merge(tr.destination + "|" + tr.sku, tr.quantity, Integer::sum);
    }

    // 4. Demand conservation & score recomputation
    Map<String, PlanDemand> demands = new HashMap<>();
    for (var d : snapshot.demands) demands.put(d.orderId, d);
    Set<String> seen = new HashSet<>();
    Set<String> prior =
        snapshot.priorPlanOrderIds == null ? Set.of() : new HashSet<>(snapshot.priorPlanOrderIds);
    Map<String, Integer> consumed = new HashMap<>();
    long unmetPrio = 0;
    long unmetUnits = 0;
    long totalDem = 0;
    long totalAlloc = 0;
    long lateTotal = 0;
    long latePen = 0;
    long unmetPen = 0;
    long changes = 0;
    for (var a : alt.allocations) {
      var d = demands.get(a.orderId);
      check(d != null && seen.add(a.orderId), "unknown or duplicate order " + a.orderId);
      check(a.allocated >= 0 && a.unmet >= 0 && a.allocated + a.unmet == d.quantity, "demand sum");
      check(d.allowLate || a.lateDays == 0, "late on strict order " + a.orderId);
      consumed.merge(a.site + "|" + a.sku, a.allocated, Integer::sum);
      totalDem += d.quantity;
      totalAlloc += a.allocated;
      unmetUnits += a.unmet;
      unmetPrio += (long) a.unmet * d.priority;
      lateTotal += a.lateDays;
      latePen += (long) a.lateDays * d.latenessPenaltyCents;
      unmetPen += (long) a.unmet * d.unmetPenaltyCents;
      if (prior.contains(d.orderId) && a.unmet > 0) changes++;
    }
    check(seen.size() == demands.size(), "missing demand allocation");

    Set<String> allNodes = new HashSet<>();
    allNodes.addAll(supplyPool.keySet());
    allNodes.addAll(inflow.keySet());
    allNodes.addAll(outflow.keySet());
    allNodes.addAll(consumed.keySet());
    for (var node : allNodes) {
      int netAvail = supplyPool.getOrDefault(node, 0) + inflow.getOrDefault(node, 0);
      int netUsed = consumed.getOrDefault(node, 0) + outflow.getOrDefault(node, 0);
      check(netUsed <= netAvail, "supply conservation at " + node);
    }

    long opCost = purchaseCost + productionCost + transportCost;
    check(alt.score.unmetPriorityUnits == unmetPrio, "score unmetPriorityUnits");
    check(alt.score.unmetUnits == unmetUnits, "score unmetUnits");
    check(alt.score.lateDaysTotal == lateTotal, "score lateDaysTotal");
    check(alt.score.purchaseCostCents == purchaseCost, "score purchaseCostCents");
    check(alt.score.productionCostCents == productionCost, "score productionCostCents");
    check(alt.score.transportCostCents == transportCost, "score transportCostCents");
    check(alt.score.latenessPenaltyCents == latePen, "score latenessPenaltyCents");
    check(alt.score.unmetPenaltyCents == unmetPen, "score unmetPenaltyCents");
    check(alt.score.totalOperationalCostCents == opCost, "score totalOperationalCostCents");
    check(alt.score.planChanges == changes, "score planChanges");
    double expectedFill =
        totalDem > 0 ? Math.round((totalAlloc * 10000.0) / totalDem) / 100.0 : 100.0;
    check(Math.abs(alt.score.fillRatePct - expectedFill) <= 0.02, "score fillRatePct");
  }
}
