package com.atlas.transport;

import java.time.Instant;
import java.util.*;

/** Fastest possible road approach under lane and site mass limits, before service or breaks. */
final class GateApproach {
  private GateApproach() {}

  record Leg(UUID id, long version, UUID source, UUID destination, int seconds, int capacityKg) {}

  record Path(Instant earliestDeparture, Instant earliestArrival, List<Leg> legs) {}

  private record Visit(UUID site, long seconds) {}

  static Optional<Path> earliest(
      List<Leg> legs,
      UUID source,
      UUID terminal,
      long grossG,
      Instant departure,
      Instant deadline) {
    if (grossG <= 0 || source.equals(terminal) || !departure.isBefore(deadline))
      return Optional.empty();
    Map<UUID, List<Leg>> links = new HashMap<>();
    for (var leg : legs) {
      if (leg.seconds <= 0) throw new IllegalArgumentException("invalid lane duration");
      if (leg.capacityKg * 1000L >= grossG)
        links.computeIfAbsent(leg.source, k -> new ArrayList<>()).add(leg);
    }
    var queue =
        new PriorityQueue<>(Comparator.comparingLong(Visit::seconds).thenComparing(Visit::site));
    Map<UUID, Leg> previous = new HashMap<>();
    Map<UUID, Long> best = new HashMap<>();
    best.put(source, 0L);
    queue.add(new Visit(source, 0));
    while (!queue.isEmpty()) {
      var node = queue.remove();
      if (node.seconds != best.get(node.site)) continue;
      if (node.site.equals(terminal)) {
        var path = new ArrayDeque<Leg>();
        for (var at = terminal; !at.equals(source); ) {
          var edge = previous.get(at);
          path.addFirst(edge);
          at = edge.source;
        }
        return Optional.of(
            new Path(departure, departure.plusSeconds(node.seconds), List.copyOf(path)));
      }
      for (var edge : links.getOrDefault(node.site, List.of())) {
        long seconds = node.seconds + edge.seconds;
        if (seconds >= best.getOrDefault(edge.destination, Long.MAX_VALUE)
            || !departure.plusSeconds(seconds).isBefore(deadline)) continue;
        best.put(edge.destination, seconds);
        previous.put(edge.destination, edge);
        queue.add(new Visit(edge.destination, seconds));
      }
    }
    return Optional.empty();
  }
}
