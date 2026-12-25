package com.atlas.port;

import java.util.*;

final class YardValidation {
  private YardValidation() {}

  record YardBlock(
      String id, int bays, int rows, int tiers, int feet, int maxGrossG, int maxHeightMm) {}

  record YardPosition(String block, int bay, int row, int tier) {}

  record YardUnit(String id, int feet, int heightMm, int grossG, YardPosition position) {}

  record YardTask(String kind, String container) {}

  record YardInput(
      List<YardBlock> blocks, List<YardUnit> containers, List<YardTask> tasks, int timeLimitMs) {}

  record YardMove(String kind, String container, YardPosition source, YardPosition target) {}

  record YardScore(int movements, int rehandles, int completed) {}

  record YardPlan(
      String algorithmId,
      int version,
      String inputHash,
      long durationMs,
      int timeLimitMs,
      String status,
      String selected,
      String reason,
      List<YardMove> moves,
      YardScore score,
      List<YardMove> baseline,
      YardScore baselineScore,
      List<YardTask> pending) {}

  private static void check(boolean ok) {
    if (!ok) throw new IllegalArgumentException("invalid yard plan");
  }

  static void verify(YardInput data, YardPlan plan) {
    check(
        "ALG-07-YARD".equals(plan.algorithmId)
            && plan.version == 1
            && plan.timeLimitMs == data.timeLimitMs
            && plan.durationMs >= 0);
    check(plan.moves != null && plan.baseline != null && plan.pending != null);
    check(plan.baseline.isEmpty() == (plan.baselineScore == null));
    if (plan.baselineScore != null) {
      check(replay(data, plan.baseline).equals(plan.baselineScore));
    }
    if ("UNKNOWN".equals(plan.status)) {
      check(
          plan.moves.isEmpty()
              && plan.score == null
              && plan.selected == null
              && plan.baseline.isEmpty()
              && plan.pending.equals(data.tasks)
              && ("TIME_LIMIT".equals(plan.reason) || "NO_PLACEMENT_FOUND".equals(plan.reason)));
      return;
    }
    check("FEASIBLE".equals(plan.status) && plan.pending.isEmpty() && plan.score != null);
    check(replay(data, plan.moves).equals(plan.score));
    boolean fallback = "FIRST_AVAILABLE".equals(plan.selected);
    check(fallback ? plan.moves.equals(plan.baseline) : "DEPARTURE_ORDER".equals(plan.selected));
    check(plan.baselineScore == null || plan.score.rehandles <= plan.baselineScore.rehandles);
  }

  static YardScore replay(YardInput data, List<YardMove> moves) {
    Map<String, YardBlock> blocks = new HashMap<>();
    for (var b : data.blocks) blocks.put(b.id, b);
    Map<String, YardUnit> units = new HashMap<>();
    for (var u : data.containers) units.put(u.id, u);
    Map<String, YardPosition> positions = new HashMap<>();
    Map<YardPosition, String> occupied = new HashMap<>();

    List<YardUnit> ordered = new ArrayList<>(data.containers);
    ordered.sort(Comparator.comparingInt(u -> u.position == null ? 0 : u.position.tier));
    for (var u : ordered) {
      if (u.position != null) place(blocks, units, positions, occupied, u.id, u.position);
    }

    int cursor = 0;
    int rehandles = 0;
    for (var m : moves) {
      check(cursor < data.tasks.size());
      var task = data.tasks.get(cursor);
      check(units.containsKey(m.container) && Objects.equals(positions.get(m.container), m.source));
      if ("REHANDLE".equals(m.kind)) {
        var goal = positions.get(task.container);
        check(
            "RETRIEVE".equals(task.kind)
                && goal != null
                && m.source != null
                && goal.block.equals(m.source.block)
                && goal.bay == m.source.bay
                && goal.row == m.source.row
                && goal.tier < m.source.tier);
        rehandles++;
      } else {
        check(m.kind.equals(task.kind) && m.container.equals(task.container));
        cursor++;
      }
      if (!"STORE".equals(m.kind)) {
        check(m.source != null);
        var above = new YardPosition(m.source.block, m.source.bay, m.source.row, m.source.tier + 1);
        check(!occupied.containsKey(above));
        occupied.remove(m.source);
        positions.remove(m.container);
      }
      if ("RETRIEVE".equals(m.kind)) {
        check(m.target == null);
      } else {
        check(m.target != null && !m.target.equals(m.source));
        place(blocks, units, positions, occupied, m.container, m.target);
      }
    }
    check(cursor == data.tasks.size());
    return new YardScore(moves.size(), rehandles, cursor);
  }

  private static void place(
      Map<String, YardBlock> blocks,
      Map<String, YardUnit> units,
      Map<String, YardPosition> positions,
      Map<YardPosition, String> occupied,
      String uid,
      YardPosition p) {
    var b = blocks.get(p.block);
    var u = units.get(uid);
    check(
        b != null
            && u != null
            && p.bay >= 1
            && p.bay <= b.bays
            && p.row >= 1
            && p.row <= b.rows
            && p.tier >= 1
            && p.tier <= b.tiers);
    check(u.feet == b.feet && u.grossG <= b.maxGrossG && u.heightMm <= b.maxHeightMm);
    check(!positions.containsKey(uid) && !occupied.containsKey(p));
    if (p.tier > 1) {
      check(occupied.containsKey(new YardPosition(p.block, p.bay, p.row, p.tier - 1)));
    }
    positions.put(uid, p);
    occupied.put(p, uid);
  }
}
