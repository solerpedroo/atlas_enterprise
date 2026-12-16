package com.atlas.warehouse;

import com.atlas.warehouse.Walkway.*;
import java.util.*;

final class PickValidation {
  record Tour(List<UUID> tasks, List<Integer> path, long distanceMm, long massG, long volumeMm3) {}

  record Omission(UUID task, String reason) {}

  record PickPlan(List<Tour> tours, List<Omission> omitted, long distanceMm) {}

  record PickResult(
      String algorithmId,
      String version,
      String inputHash,
      int seed,
      int timeLimitMs,
      String status,
      String termination,
      String selected,
      PickPlan baseline,
      PickPlan proposal,
      List<String> checks) {}

  private static void check(boolean valid) {
    if (!valid) throw new IllegalArgumentException("invalid picking plan");
  }

  private final Graph g;
  private final List<Map<Integer, Integer>> graph = new ArrayList<>();
  private final Map<Integer, long[]> cache = new HashMap<>();

  private record Visit(int node, long distance) {}

  PickValidation(Graph g) {
    this.g = g;
    for (var ignored : g.nodes()) graph.add(new HashMap<>());
    for (var e : g.edges()) {
      var a = g.nodes().get(e.a());
      var b = g.nodes().get(e.b());
      var aisle = g.aisles().get(e.aisle());
      check(aisle.contains(a) && aisle.contains(b) && (a.x() == b.x() || a.z() == b.z()));
      int cost = Math.abs(a.x() - b.x()) + Math.abs(a.z() - b.z());
      check(cost > 0);
      graph.get(e.a()).put(e.b(), cost);
      graph.get(e.b()).put(e.a(), cost);
    }
  }

  private long distance(int start, int end) {
    return cache
        .computeIfAbsent(
            start,
            k -> {
              long[] d = new long[graph.size()];
              Arrays.fill(d, Long.MAX_VALUE);
              d[k] = 0;
              var queue = new PriorityQueue<>(Comparator.comparingLong(Visit::distance));
              queue.add(new Visit(k, 0));
              while (!queue.isEmpty()) {
                var u = queue.remove();
                if (u.distance != d[u.node]) continue;
                graph
                    .get(u.node)
                    .forEach(
                        (v, cost) -> {
                          long candidate = u.distance + cost;
                          if (candidate < d[v]) {
                            d[v] = candidate;
                            queue.add(new Visit(v, candidate));
                          }
                        });
              }
              return d;
            })[end];
  }

  private boolean fits(PickTask p) {
    return p.massG() <= g.maxMassG() && p.volumeMm3() <= g.maxVolumeMm3();
  }

  void validate(PickPlan plan, boolean registration) {
    Map<UUID, PickTask> pending = new LinkedHashMap<>();
    for (var t : g.tasks()) check(pending.put(t.id(), t) == null);
    check(plan.tours.size() <= pending.size() && plan.omitted.size() <= pending.size());
    for (var skip : plan.omitted) {
      var p = pending.remove(skip.task);
      check(
          p != null
              && (!fits(p)
                  ? "CAPACITY".equals(skip.reason)
                  : "UNREACHABLE".equals(skip.reason)
                      && distance(g.depot(), p.node()) == Long.MAX_VALUE));
    }
    long total = 0;
    int nodes = 0;
    for (var tour : plan.tours) {
      nodes += tour.path.size();
      check(
          nodes <= 30000
              && !tour.tasks.isEmpty()
              && !tour.path.isEmpty()
              && tour.path.getFirst() == g.depot()
              && tour.path.getLast() == g.depot());
      long mass = 0, volume = 0, travel = 0, shortest = 0;
      int cursor = 0, previous = g.depot();
      for (int i = 1; i < tour.path.size(); i++) {
        Integer cost = graph.get(tour.path.get(i - 1)).get(tour.path.get(i));
        check(cost != null);
        travel += cost;
      }
      for (var id : tour.tasks) {
        if (registration) check(pending.keySet().iterator().next().equals(id));
        var task = pending.remove(id);
        check(task != null);
        while (cursor < tour.path.size() && tour.path.get(cursor) != task.node()) cursor++;
        check(cursor < tour.path.size());
        mass = Math.addExact(mass, task.massG());
        volume = Math.addExact(volume, task.volumeMm3());
        shortest = Math.addExact(shortest, distance(previous, task.node()));
        previous = task.node();
      }
      shortest = Math.addExact(shortest, distance(previous, g.depot()));
      if (registration && !pending.isEmpty()) {
        var next = pending.values().iterator().next();
        check(mass + next.massG() > g.maxMassG() || volume + next.volumeMm3() > g.maxVolumeMm3());
      }
      check(
          mass <= g.maxMassG()
              && volume <= g.maxVolumeMm3()
              && mass == tour.massG
              && volume == tour.volumeMm3
              && travel == tour.distanceMm
              && shortest == travel);
      total += travel;
    }
    check(total == plan.distanceMm && pending.isEmpty());
  }

  static void verify(Graph g, PickResult result) {
    check(
        "ALG-06".equals(result.algorithmId)
            && "1.0".equals(result.version)
            && result.seed == g.seed()
            && result.timeLimitMs == g.timeLimitMs()
            && Set.of("COMPLETED", "TIME_LIMIT", "PATH_LIMIT").contains(result.termination));
    if (result.status.equals("UNKNOWN")) {
      check(
          result.baseline == null
              && result.proposal == null
              && result.selected.equals("NONE")
              && !result.termination.equals("COMPLETED"));
      return;
    }
    var verifier = new PickValidation(g);
    var first = result.baseline;
    var best = result.proposal;
    verifier.validate(first, true);
    verifier.validate(best, false);
    check(
        first.omitted.equals(best.omitted)
            && result.status.equals(best.omitted.isEmpty() ? "FEASIBLE" : "PARTIAL"));
    check(
        result.selected.equals("REGISTRATION") && first.equals(best)
            || result.selected.equals("NEAREST")
                && (best.tours.size() < first.tours.size()
                    || best.tours.size() == first.tours.size()
                        && best.distanceMm < first.distanceMm));
  }
}
