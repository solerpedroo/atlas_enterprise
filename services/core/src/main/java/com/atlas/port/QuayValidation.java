package com.atlas.port;

import java.util.*;
import java.util.function.Function;
import java.util.stream.Collectors;

final class QuayValidation {
  private QuayValidation() {}

  record Span(int start, int end) {}

  record Berth(UUID id, int lengthMm, List<Span> unavailable) {}

  record Crane(UUID id, int liftG, List<UUID> berths, List<Span> unavailable) {}

  record Vessel(UUID id, int lengthMm, int teu, List<Span> unavailable) {}

  record Lift(UUID container, int feet, int grossG, int seconds) {}

  record Call(UUID id, UUID vessel, int arrival, int latestEnd, List<Lift> lifts) {}

  record QuayInput(
      int horizon,
      int seed,
      int timeLimitMs,
      List<Berth> berths,
      List<Crane> cranes,
      List<Vessel> vessels,
      List<Call> calls) {}

  record QuayAllocation(UUID call, UUID berth, UUID crane, int start, int end) {}

  record QuayScore(long waitingS, int movements, int makespanS) {
    long value(int horizon) {
      return Math.addExact(Math.multiplyExact(waitingS, horizon + 1L), makespanS);
    }
  }

  record QuayPlan(
      String algorithmId,
      int version,
      String inputHash,
      long durationMs,
      int seed,
      int timeLimitMs,
      String status,
      String reason,
      String selected,
      List<QuayAllocation> allocations,
      List<QuayAllocation> baseline,
      QuayScore score,
      QuayScore baselineScore,
      List<UUID> missing,
      Double objectiveBound) {}

  private static void check(boolean ok) {
    if (!ok) throw new IllegalArgumentException("invalid quay plan");
  }

  static void verify(QuayInput data, QuayPlan p) {
    check(
        "ALG-07-QUAY".equals(p.algorithmId)
            && p.version == 1
            && p.seed == data.seed
            && p.timeLimitMs == data.timeLimitMs
            && p.durationMs >= 0);
    check(p.allocations != null && p.baseline != null && p.missing != null);
    check(p.baseline.isEmpty() == (p.baselineScore == null));
    if (p.baselineScore != null) check(score(data, p.baseline).equals(p.baselineScore));
    if (p.allocations.isEmpty()) {
      check(
          p.score == null
              && p.selected == null
              && p.baseline.isEmpty()
              && p.objectiveBound == null
              && p.missing.equals(data.calls.stream().map(Call::id).toList()));
      check(
          ("UNKNOWN".equals(p.status) && "TIME_LIMIT".equals(p.reason))
              || ("INFEASIBLE".equals(p.status) && "NO_SCHEDULE".equals(p.reason)));
      return;
    }
    check(p.missing.isEmpty() && score(data, p.allocations).equals(p.score));
    boolean fallback = "FIRST_AVAILABLE".equals(p.selected);
    check(fallback ? p.allocations.equals(p.baseline) : "CP_SAT".equals(p.selected));
    long value = p.score.value(data.horizon);
    check(p.baselineScore == null || value <= p.baselineScore.value(data.horizon));
    if (p.objectiveBound != null)
      check(
          Double.isFinite(p.objectiveBound) && p.objectiveBound >= 0 && p.objectiveBound <= value);
    if ("OPTIMAL".equals(p.status)) {
      check(!fallback && p.reason == null && p.objectiveBound != null && p.objectiveBound == value);
    } else {
      check(
          "FEASIBLE".equals(p.status)
              && ("TIME_LIMIT".equals(p.reason)
                  || (fallback && "BASELINE_BETTER".equals(p.reason))));
    }
  }

  private static <T> Map<UUID, T> index(List<T> values, Function<T, UUID> key) {
    return values.stream().collect(Collectors.toMap(key, Function.identity()));
  }

  static QuayScore score(QuayInput data, List<QuayAllocation> slots) {
    var calls = index(data.calls, Call::id);
    var berths = index(data.berths, Berth::id);
    var cranes = index(data.cranes, Crane::id);
    var vessels = index(data.vessels, Vessel::id);
    Map<UUID, List<Span>> busy = new HashMap<>();
    data.berths.forEach(b -> busy.put(b.id, new ArrayList<>(b.unavailable)));
    data.cranes.forEach(c -> busy.put(c.id, new ArrayList<>(c.unavailable)));
    data.vessels.forEach(v -> busy.put(v.id, new ArrayList<>(v.unavailable)));
    check(slots.size() == calls.size());
    long wait = 0;
    int moves = 0, end = 0;
    var containers = new HashSet<UUID>();
    for (var slot : slots) {
      var call = calls.remove(slot.call);
      var berth = berths.get(slot.berth);
      var crane = cranes.get(slot.crane);
      check(call != null && berth != null && crane != null && crane.berths.contains(berth.id));
      var vessel = vessels.get(call.vessel);
      check(vessel != null && vessel.lengthMm <= berth.lengthMm);
      check(call.arrival <= slot.start && slot.start < slot.end && slot.end <= call.latestEnd);
      long cursor = slot.start;
      int teu = 0;
      for (var lift : call.lifts) {
        check(containers.add(lift.container) && lift.grossG <= crane.liftG);
        teu += lift.feet / 20;
        cursor += lift.seconds;
        moves++;
      }
      check(teu <= vessel.teu && cursor == slot.end);
      for (UUID id : List.of(berth.id, crane.id, vessel.id))
        busy.get(id).add(new Span(slot.start, slot.end));
      wait += slot.start - call.arrival;
      end = Math.max(end, slot.end);
    }
    for (var spans : busy.values()) {
      spans.sort(Comparator.comparingInt(Span::start));
      int last = 0;
      for (var span : spans) {
        check(span.start >= last && span.end <= data.horizon);
        last = span.end;
      }
    }
    return new QuayScore(wait, moves, end);
  }
}
