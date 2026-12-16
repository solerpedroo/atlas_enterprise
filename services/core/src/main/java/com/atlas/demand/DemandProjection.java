package com.atlas.demand;

import java.time.LocalDate;
import java.util.*;

final class DemandProjection {
  private DemandProjection() {}

  record Revision(LocalDate day, long quantity, int version) {}

  record Sales(LocalDate day, long confirmed, long allocated) {}

  record History(LocalDate day, Long observed, int version, Double forecast) {}

  record Bucket(
      LocalDate day,
      Double baseline,
      Long plan,
      int version,
      long confirmed,
      long allocated,
      long overdue,
      long independent,
      long requirement,
      long plannedReceipts,
      long usable,
      long shortage,
      long remaining) {}

  record Projection(
      LocalDate today,
      int window,
      int horizon,
      int comparisons,
      Double mae,
      Double wape,
      List<History> history,
      List<Bucket> buckets) {}

  static Projection project(
      LocalDate today,
      int window,
      int horizon,
      int history,
      List<Revision> observations,
      List<Revision> overrides,
      List<Sales> orders,
      Map<LocalDate, Long> freeByExpiry,
      Map<LocalDate, Long> incoming) {
    Map<LocalDate, Revision> actual = new HashMap<>(), plans = new HashMap<>();
    Map<LocalDate, Sales> sales = new HashMap<>();
    observations.forEach(x -> actual.put(x.day, x));
    overrides.forEach(x -> plans.put(x.day, x));
    orders.forEach(x -> sales.put(x.day, x));
    var past = new ArrayList<History>();
    int count = 0;
    double error = 0, volume = 0;
    for (int i = history; i > 0; i--) {
      var day = today.minusDays(i);
      var recorded = actual.get(day);
      var estimate = mean(actual, day, window);
      if (recorded != null && estimate != null) {
        count++;
        error += Math.abs(estimate - recorded.quantity);
        volume += recorded.quantity;
      }
      past.add(
          new History(
              day,
              recorded == null ? null : recorded.quantity,
              recorded == null ? 0 : recorded.version,
              estimate));
    }
    var future = new ArrayList<Bucket>();
    var baseline = mean(actual, today, window);
    long overdue =
        orders.stream()
            .filter(x -> x.day.isBefore(today))
            .mapToLong(x -> x.confirmed - x.allocated)
            .reduce(0, Math::addExact);
    // Each unit is consumed once. A later arrival cannot cure an earlier shortage.
    var free = new TreeMap<>(freeByExpiry);
    for (int i = 0; i < horizon; i++) {
      var day = today.plusDays(i);
      free.headMap(day, false).clear();
      var order = sales.getOrDefault(day, new Sales(day, 0, 0));
      var manual = plans.get(day);
      long estimate =
          manual != null ? manual.quantity : baseline == null ? 0 : Math.round(baseline);
      long independent = Math.max(0, estimate - order.confirmed);
      long requirement =
          Math.addExact(overdue, Math.addExact(independent, order.confirmed - order.allocated));
      long planned = incoming.getOrDefault(day, 0L);
      if (planned > 0) free.merge(LocalDate.MAX, planned, Math::addExact);
      long usable = free.values().stream().reduce(0L, Math::addExact);
      long left = requirement;
      while (left > 0 && !free.isEmpty()) {
        var lot = free.pollFirstEntry();
        long take = Math.min(lot.getValue(), left);
        left -= take;
        if (take < lot.getValue()) free.put(lot.getKey(), lot.getValue() - take);
      }
      future.add(
          new Bucket(
              day,
              baseline,
              manual == null ? null : manual.quantity,
              manual == null ? 0 : manual.version,
              order.confirmed,
              order.allocated,
              overdue,
              independent,
              requirement,
              planned,
              usable,
              left,
              usable - (requirement - left)));
      overdue = 0;
    }
    return new Projection(
        today,
        window,
        horizon,
        count,
        count == 0 ? null : error / count,
        volume == 0 ? null : error / volume,
        past,
        future);
  }

  private static Double mean(Map<LocalDate, Revision> actual, LocalDate day, int window) {
    long total = 0;
    for (int i = 1; i <= window; i++) {
      var observation = actual.get(day.minusDays(i));
      if (observation == null) return null;
      total = Math.addExact(total, observation.quantity);
    }
    return (double) total / window;
  }
}
