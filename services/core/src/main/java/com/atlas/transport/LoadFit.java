package com.atlas.transport;

import java.util.*;

/** Necessary conditions only. A draft is not proof of a feasible 3D arrangement. */
final class LoadFit {
  record Bay(int widthMm, int heightMm, int depthMm, long payloadG, String temperature) {
    long volume() {
      return (long) widthMm * heightMm * depthMm;
    }
  }

  record LoadUnit(
      UUID unitId,
      UUID visitId,
      UUID orderId,
      String destination,
      int widthMm,
      int heightMm,
      int depthMm,
      long grossG,
      String orientation,
      String temperature,
      boolean fragile,
      long maxStackG) {
    long volume() {
      return (long) widthMm * heightMm * depthMm;
    }
  }

  enum Constraint {
    TEMPERATURE,
    DIMENSIONS,
    PAYLOAD,
    VOLUME,
    SERVICE,
    WINDOW,
    MAINTENANCE
  }

  record LoadIssue(Constraint code, UUID unitId) {}

  record LoadCheck(
      long grossG,
      long volumeMm3,
      long payloadG,
      long capacityMm3,
      List<LoadUnit> units,
      List<LoadIssue> issues) {}

  private static boolean fits(Bay b, int x, int y, int z) {
    return x <= b.widthMm && y <= b.heightMm && z <= b.depthMm;
  }

  static boolean fits(Bay b, LoadUnit u) {
    int x = u.widthMm, y = u.heightMm, z = u.depthMm;
    boolean fixed = fits(b, x, y, z);
    boolean upright = fixed || fits(b, z, y, x);
    return switch (u.orientation) {
      case "FIXED" -> fixed;
      case "UPRIGHT" -> upright;
      case "FREE" ->
          upright || fits(b, x, z, y) || fits(b, y, z, x) || fits(b, y, x, z) || fits(b, z, x, y);
      default -> false;
    };
  }

  static LoadCheck check(Bay bay, List<LoadUnit> units, Set<Constraint> schedule) {
    var issues = new ArrayList<LoadIssue>();
    schedule.forEach(code -> issues.add(new LoadIssue(code, null)));
    long gross = 0, volume = 0;
    for (var u : units) {
      gross = Math.addExact(gross, u.grossG);
      volume = Math.addExact(volume, u.volume());
      if (!bay.temperature.equals(u.temperature))
        issues.add(new LoadIssue(Constraint.TEMPERATURE, u.unitId));
      if (!fits(bay, u)) issues.add(new LoadIssue(Constraint.DIMENSIONS, u.unitId));
    }
    if (gross > bay.payloadG) issues.add(new LoadIssue(Constraint.PAYLOAD, null));
    if (volume > bay.volume()) issues.add(new LoadIssue(Constraint.VOLUME, null));
    return new LoadCheck(gross, volume, bay.payloadG, bay.volume(), units, issues);
  }
}
