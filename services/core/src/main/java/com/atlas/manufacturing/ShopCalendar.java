package com.atlas.manufacturing;

import static org.springframework.http.HttpStatus.UNPROCESSABLE_ENTITY;

import java.time.*;
import java.util.*;
import org.springframework.web.server.ResponseStatusException;

final class ShopCalendar {
  private ShopCalendar() {}

  record Span(int start, int end) {}

  record Machine(
      String id, String family, int capacity, List<Span> shifts, List<Span> unavailable) {}

  record Choice(String machine, int unitS, int setupS) {}

  record Operation(UUID id, List<Choice> alternatives) {}

  record Work(
      UUID id,
      String family,
      int quantity,
      int release,
      int due,
      boolean hardDue,
      List<Operation> operations) {}

  record Shop(int horizon, int seed, int timeLimitMs, List<Machine> machines, List<Work> orders) {}

  record Slot(UUID operation, String machine, int start, int setupS, int end) {}

  record Score(int tardinessS, int makespanS) {}

  record Proposal(
      String algorithmId,
      int version,
      String inputHash,
      String status,
      String selected,
      String reason,
      long durationMs,
      List<Slot> slots,
      Score score,
      Score baseline,
      List<Slot> baselineSlots,
      List<UUID> missing,
      Double objectiveBound) {}

  private static void limit(boolean valid) {
    if (!valid)
      throw new ResponseStatusException(
          UNPROCESSABLE_ENTITY,
          "Confira horizonte, turnos, alternativas e tamanho do lote de ordens.");
  }

  private static int seconds(Instant origin, Instant time) {
    return Math.toIntExact(time.getEpochSecond() - origin.getEpochSecond());
  }

  static Shop freeze(
      Instant origin,
      int horizon,
      ZoneId zone,
      List<Factory.Resource> resources,
      List<Factory.Stop> stops,
      List<Factory.Ticket> tickets) {
    var end = origin.plusSeconds(horizon);
    List<Machine> machines = new ArrayList<>();
    for (var resource : resources) {
      List<Span> shifts = new ArrayList<>(), blocks = new ArrayList<>();
      for (LocalDate day = origin.atZone(zone).toLocalDate();
          !day.isAfter(end.atZone(zone).toLocalDate());
          day = day.plusDays(1)) {
        for (var shift : resource.shifts()) {
          if (day.getDayOfWeek().getValue() != shift.weekday()) continue;
          int start =
              Math.max(
                  0,
                  seconds(
                      origin,
                      day.atStartOfDay().plusMinutes(shift.startMin()).atZone(zone).toInstant()));
          int finish =
              Math.min(
                  horizon,
                  seconds(
                      origin,
                      day.atStartOfDay().plusMinutes(shift.endMin()).atZone(zone).toInstant()));
          if (start < finish) {
            limit(shifts.isEmpty() || shifts.getLast().end <= start);
            shifts.add(new Span(start, finish));
          }
        }
      }
      for (var stop : stops)
        if (stop.machine().equals(resource.code())
            && stop.startsAt().isBefore(end)
            && stop.endsAt().isAfter(origin))
          blocks.add(
              new Span(
                  Math.max(0, seconds(origin, stop.startsAt())),
                  Math.min(horizon, seconds(origin, stop.endsAt()))));
      limit(shifts.size() <= 100 && blocks.size() <= 100);
      machines.add(
          new Machine(resource.code(), resource.family(), resource.capacity(), shifts, blocks));
    }
    Map<String, Integer> counts = new HashMap<>();
    int total = 0;
    List<Work> work = new ArrayList<>();
    for (var order : tickets) {
      limit(
          !order.dueAt().isBefore(origin)
              && !order.dueAt().isAfter(end)
              && !order.steps().isEmpty());
      var steps = new ArrayList<Operation>();
      for (var step : order.steps()) {
        var alternatives =
            resources.stream()
                .filter(m -> m.center().equals(step.center()))
                .map(m -> new Choice(m.code(), step.unitS(), step.setupS()))
                .toList();
        limit(!alternatives.isEmpty() && alternatives.size() <= 16);
        for (var option : alternatives) counts.merge(option.machine, 1, Integer::sum);
        steps.add(new Operation(step.id(), alternatives));
        total++;
      }
      work.add(
          new Work(
              order.id(),
              order.family(),
              order.quantity(),
              order.releaseAt().isBefore(origin) ? 0 : seconds(origin, order.releaseAt()),
              seconds(origin, order.dueAt()),
              order.hardDue(),
              steps));
    }
    limit(
        total > 0
            && total <= 150
            && machines.size() <= 64
            && counts.values().stream().mapToInt(i -> i).sum() <= 600
            && counts.values().stream().mapToInt(i -> i * i).sum() <= 50000);
    return new Shop(horizon, 42, 30000, machines, work);
  }

  private static void require(boolean valid) {
    if (!valid) throw new IllegalArgumentException("invalid schedule");
  }

  private record Placement(Slot slot, String family, int setup) {}

  private static Score score(Shop shop, List<Slot> slots) {
    Map<UUID, Slot> assigned = new HashMap<>();
    for (var s : slots) require(assigned.put(s.operation, s) == null);
    Map<String, List<Placement>> queues = new HashMap<>();
    int delay = 0, finish = 0;
    for (var order : shop.orders) {
      int ready = order.release;
      for (var op : order.operations) {
        var s = assigned.remove(op.id);
        require(s != null && s.start >= ready && s.start < s.end && s.end <= shop.horizon);
        var alt =
            op.alternatives.stream()
                .filter(a -> a.machine.equals(s.machine))
                .findFirst()
                .orElseThrow(IllegalArgumentException::new);
        require(s.end - s.start == (long) order.quantity * alt.unitS + s.setupS);
        queues
            .computeIfAbsent(s.machine, x -> new ArrayList<>())
            .add(new Placement(s, order.family, alt.setupS));
        require(
            shop.machines.stream()
                .anyMatch(m -> m.id.equals(s.machine) && m.capacity >= order.quantity));
        ready = s.end;
      }
      require(!order.hardDue || ready <= order.due);
      delay += Math.max(0, ready - order.due);
      finish = Math.max(finish, ready);
    }
    require(assigned.isEmpty());
    for (var m : shop.machines) {
      var sequence = queues.get(m.id);
      if (sequence == null) continue;
      sequence.sort(Comparator.comparingInt(p -> p.slot.start));
      String family = m.family;
      int free = 0;
      for (var p : sequence) {
        var s = p.slot;
        require(s.start >= free && s.setupS == (p.family.equals(family) ? 0 : p.setup));
        require(m.shifts.stream().anyMatch(w -> w.start <= s.start && s.end <= w.end));
        require(m.unavailable.stream().noneMatch(w -> w.start < s.end && s.start < w.end));
        family = p.family;
        free = s.end;
      }
    }
    return new Score(delay, finish);
  }

  static void verify(Shop input, Proposal result) {
    require("ALG-02".equals(result.algorithmId) && result.version == 1 && result.durationMs >= 0);
    if (result.slots.isEmpty()) {
      require(
          result.score == null
              && result.selected == null
              && result.baseline == null
              && result.baselineSlots.isEmpty()
              && result.objectiveBound == null);
      require(result.missing.equals(input.orders.stream().map(Work::id).toList()));
      require(
          ("INFEASIBLE".equals(result.status) && "NO_SCHEDULE".equals(result.reason))
              || ("UNKNOWN".equals(result.status) && "TIME_LIMIT".equals(result.reason)));
      return;
    }
    require(result.missing.isEmpty() && score(input, result.slots).equals(result.score));
    boolean edd = "EDD".equals(result.selected);
    require(edd || "CP_SAT".equals(result.selected));
    require(!edd || result.slots.equals(result.baselineSlots));
    require(result.baselineSlots.isEmpty() == (result.baseline == null));
    var s = result.score;
    long objective = (long) s.tardinessS * (input.horizon + 1) + s.makespanS;
    if (result.objectiveBound != null)
      require(
          Double.isFinite(result.objectiveBound)
              && result.objectiveBound >= 0
              && result.objectiveBound <= objective + 0.001);
    if ("OPTIMAL".equals(result.status))
      require(
          !edd
              && result.reason == null
              && result.objectiveBound != null
              && Math.abs(result.objectiveBound - objective) < 0.001);
    else
      require(
          "FEASIBLE".equals(result.status)
              && ("TIME_LIMIT".equals(result.reason)
                  || (edd && "BASELINE_BETTER".equals(result.reason))));
    if (result.baseline != null) {
      var b = score(input, result.baselineSlots);
      require(
          b.equals(result.baseline)
              && (s.tardinessS < b.tardinessS
                  || s.tardinessS == b.tardinessS && s.makespanS <= b.makespanS));
    }
  }
}
