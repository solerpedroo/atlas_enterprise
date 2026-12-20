package com.atlas.transport;

import static com.atlas.transport.RouteValidation.*;

import java.util.*;

/** Fastest directed access from the rescue base on the frozen synthetic network. */
final class RescuePath {
  private RescuePath() {}

  static Optional<RoadPath> access(RouteInput data, String base, String point) {
    var graph = data.graph();
    if (graph.nodes().size() > 256 || graph.roads().size() > 4096)
      throw new IllegalArgumentException();
    var links = new HashMap<String, List<Road>>();
    for (var node : graph.nodes()) links.put(node.code(), new ArrayList<>());
    if (!links.containsKey(base) || !links.containsKey(point)) return Optional.empty();
    var blocked = new HashSet<>(data.closed());
    for (var road : graph.roads()) {
      if (road.seconds() <= 0
          || road.meters() <= 0
          || !links.containsKey(road.source())
          || !links.containsKey(road.target())) throw new IllegalArgumentException();
      if (!blocked.contains(List.of(road.source(), road.target())))
        links.get(road.source()).add(road);
    }
    var priority =
        Comparator.comparingLong(RoadPath::seconds)
            .thenComparingLong(RoadPath::meters)
            .thenComparing(RoadPath::target);
    var queue = new PriorityQueue<>(priority);
    var best = new HashMap<String, RoadPath>();
    var origin = new RoadPath(base, base, List.of(base), 0, 0);
    queue.add(origin);
    best.put(base, origin);
    while (!queue.isEmpty()) {
      var path = queue.remove();
      if (best.get(path.target()) != path) continue;
      if (path.target().equals(point)) return Optional.of(path);
      for (var edge : links.get(path.target())) {
        long time = path.seconds() + edge.seconds(), distance = path.meters() + edge.meters();
        if (time > 86400 || distance > Integer.MAX_VALUE) continue;
        var previous = best.get(edge.target());
        if (previous != null
            && (previous.seconds() < time
                || previous.seconds() == time && previous.meters() <= distance)) continue;
        var nodes = new ArrayList<>(path.vertices());
        nodes.add(edge.target());
        var next = new RoadPath(base, edge.target(), List.copyOf(nodes), time, distance);
        best.put(next.target(), next);
        queue.add(next);
      }
    }
    return Optional.empty();
  }
}
