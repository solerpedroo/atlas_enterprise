package com.atlas.transport;

import java.util.*;

/** Accept only Core-generated compartments and replay both plans in insertion order. */
final class CargoValidation {
  record CargoVehicle(
      UUID id, int widthMm, int heightMm, int depthMm, long payloadG, String temperature) {}

  record CargoItem(
      UUID id,
      int widthMm,
      int heightMm,
      int depthMm,
      long grossG,
      boolean fragile,
      String orientation,
      long maxStackG,
      String temperature,
      int stop,
      int priority) {
    long volume() {
      return (long) widthMm * heightMm * depthMm;
    }
  }

  record CargoZone(int endMm, long maxMassG) {}

  record CargoDoor(int x, int widthMm, int heightMm) {}

  record CargoInput(
      CargoVehicle vehicle,
      List<CargoItem> items,
      CargoDoor door,
      List<CargoZone> zones,
      boolean requireAccess,
      int seed,
      int timeLimitMs) {}

  record CargoPose(
      UUID id,
      int x,
      int y,
      int z,
      int widthMm,
      int heightMm,
      int depthMm,
      String rotation,
      List<UUID> supportIds,
      long supportAreaMm2,
      long topLoadG) {}

  record CargoOmission(UUID id, String reason) {}

  record CargoCenter(double x, double y, double z) {}

  record CargoObjective(int missedPriority, int missingCount, long missingVolumeMm3)
      implements Comparable<CargoObjective> {
    public int compareTo(CargoObjective other) {
      int priority = Integer.compare(missedPriority, other.missedPriority);
      if (priority != 0) return priority;
      int count = Integer.compare(missingCount, other.missingCount);
      return count != 0 ? count : Long.compare(missingVolumeMm3, other.missingVolumeMm3);
    }
  }

  record CargoPlan(
      List<CargoPose> placements,
      List<UUID> unloadOrder,
      List<CargoOmission> omitted,
      long massG,
      long volumeMm3,
      long usableVolumeMm3,
      long massFillPpm,
      long volumeFillPpm,
      CargoCenter centerMm,
      List<Long> zoneMassG,
      CargoObjective objective) {}

  record CargoResult(
      String algorithmId,
      String version,
      String inputHash,
      int seed,
      int timeLimitMs,
      String status,
      String termination,
      String selected,
      CargoPlan baseline,
      CargoPlan proposal,
      List<String> checks) {}

  private static void check(boolean ok) {
    if (!ok) throw new IllegalArgumentException("invalid cargo plan");
  }

  static void verify(CargoInput in, CargoResult result) {
    check("ALG-05".equals(result.algorithmId) && "1.0".equals(result.version) && in.requireAccess);
    check(result.seed == in.seed && result.timeLimitMs == in.timeLimitMs);
    check(
        List.of(
                "CONSERVATION",
                "AABB",
                "COLLISION",
                "SUPPORT",
                "ORIENTATION",
                "TEMPERATURE",
                "PAYLOAD",
                "ZONES",
                "ACCESS",
                "METRICS")
            .equals(result.checks));
    check(Set.of("COMPLETED", "TIME_LIMIT").contains(result.termination));
    boolean unknown = "UNKNOWN".equals(result.status);
    if (unknown)
      check("TIME_LIMIT".equals(result.termination) && result.proposal.placements.isEmpty());
    else check((result.proposal.omitted.isEmpty() ? "FEASIBLE" : "PARTIAL").equals(result.status));
    check(
        "FIRST_FIT".equals(result.selected)
            ? result.baseline.equals(result.proposal)
            : Set.of("EXTREME_VOLUME", "EXTREME_MASS").contains(result.selected)
                && result.proposal.objective.compareTo(result.baseline.objective) < 0);
    inspect(in, result.baseline, unknown);
    inspect(in, result.proposal, unknown);
  }

  private static void dimensions(CargoInput in, CargoItem i, CargoPose p) {
    check(i.temperature.equals(in.vehicle.temperature));
    check(
        switch (i.orientation) {
          case "FIXED" -> "XYZ".equals(p.rotation);
          case "UPRIGHT" -> Set.of("XYZ", "ZYX").contains(p.rotation);
          case "FREE" -> Set.of("XYZ", "ZYX", "XZY", "YXZ", "YZX", "ZXY").contains(p.rotation);
          default -> false;
        });
    int[] original = {i.widthMm, i.heightMm, i.depthMm};
    int[] actual = {p.widthMm, p.heightMm, p.depthMm};
    for (int a = 0; a < 3; a++) check(actual[a] == original[p.rotation.charAt(a) - 'X']);
    check(
        p.x >= in.door.x
            && p.y >= 0
            && p.z >= 0
            && p.x <= in.door.x + in.door.widthMm - p.widthMm
            && p.y <= in.door.heightMm - p.heightMm
            && p.z <= in.vehicle.depthMm - p.depthMm);
  }

  private static int overlap(int a, int width, int b, int other) {
    return Math.max(0, Math.min(a + width, b + other) - Math.max(a, b));
  }

  private static void inspect(CargoInput in, CargoPlan plan, boolean unknown) {
    Map<UUID, CargoItem> units = new HashMap<>();
    for (var item : in.items) check(units.put(item.id, item) == null);
    check(plan.placements.size() + plan.omitted.size() == units.size());
    check(plan.unloadOrder.equals(plan.placements.reversed().stream().map(CargoPose::id).toList()));
    Set<UUID> remaining = new HashSet<>(units.keySet());
    Map<UUID, Set<UUID>> ancestors = new HashMap<>();
    Map<UUID, Long> burden = new HashMap<>();
    List<CargoPose> placed = new ArrayList<>();
    long mass = 0, volume = 0, x = 0, y = 0, z = 0;
    long[] zones = new long[in.zones.size()];
    int stop = Integer.MAX_VALUE;
    for (var p : plan.placements) {
      check(remaining.remove(p.id));
      var i = units.get(p.id);
      dimensions(in, i, p);
      check(i.stop <= stop);
      stop = i.stop;
      long area = p.y == 0 ? (long) p.widthMm * p.depthMm : 0;
      Set<UUID> direct = new HashSet<>(), below = new HashSet<>();
      for (var b : placed) {
        int dx = overlap(p.x, p.widthMm, b.x, b.widthMm);
        if (dx == 0) continue;
        // The swept prism from the door through the final box must be empty.
        check(overlap(p.y, p.heightMm, b.y, b.heightMm) == 0 || b.z >= p.z + p.depthMm);
        int dz = overlap(p.z, p.depthMm, b.z, b.depthMm);
        if (dz > 0 && b.y + b.heightMm == p.y) {
          area += (long) dx * dz;
          direct.add(b.id);
          below.add(b.id);
          below.addAll(ancestors.get(b.id));
        }
      }
      check(
          direct.size() == p.supportIds.size()
              && direct.containsAll(p.supportIds)
              && new HashSet<>(p.supportIds).equals(direct));
      check(area == p.supportAreaMm2 && area == (long) p.widthMm * p.depthMm);
      ancestors.put(p.id, below);
      for (UUID id : below) burden.merge(id, i.grossG, Long::sum);
      placed.add(p);
      mass += i.grossG;
      volume += i.volume();
      x += (2L * p.x + p.widthMm) * i.grossG;
      y += (2L * p.y + p.heightMm) * i.grossG;
      z += (2L * p.z + p.depthMm) * i.grossG;
      int start = 0;
      for (int k = 0; k < zones.length; k++) {
        CargoZone band = in.zones.get(k);
        if (p.z < band.endMm && p.z + p.depthMm > start) zones[k] += i.grossG;
        check(zones[k] <= band.maxMassG);
        start = band.endMm;
      }
    }
    for (var p : placed) {
      var unit = units.get(p.id);
      check(
          p.topLoadG == burden.getOrDefault(p.id, 0L)
              && p.topLoadG <= (unit.fragile ? 0 : unit.maxStackG));
    }
    int missed = 0;
    long missing = 0;
    for (var o : plan.omitted) {
      check(remaining.remove(o.id));
      check(
          unknown
              ? "TIME_LIMIT".equals(o.reason)
              : Set.of(
                      "TEMPERATURE",
                      "MASS_LIMIT",
                      "DIMENSIONS",
                      "ORIENTATION",
                      "DOOR",
                      "ZONE_LIMIT",
                      "NO_POSITION")
                  .contains(o.reason));
      var unit = units.get(o.id);
      missed += unit.priority;
      missing += unit.volume();
    }
    check(
        remaining.isEmpty()
            && new CargoObjective(missed, plan.omitted.size(), missing).equals(plan.objective));
    var v = in.vehicle;
    long capacity = (long) v.widthMm * v.heightMm * v.depthMm;
    check(
        plan.massG == mass
            && mass <= v.payloadG
            && plan.volumeMm3 == volume
            && plan.usableVolumeMm3 == capacity);
    check(
        plan.volumeFillPpm == volume * 1000000 / capacity
            && plan.massFillPpm == mass * 1000000 / v.payloadG);
    check(plan.zoneMassG.equals(Arrays.stream(zones).boxed().toList()));
    var center = plan.centerMm;
    check(
        mass == 0
            ? center == null
            : center != null
                && Math.abs(center.x - x / (2.0 * mass)) <= 1e-6
                && Math.abs(center.y - y / (2.0 * mass)) <= 1e-6
                && Math.abs(center.z - z / (2.0 * mass)) <= 1e-6);
  }
}
