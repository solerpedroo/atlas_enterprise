package com.atlas.transport;

import static com.atlas.transport.RouteValidation.*;

import java.util.*;

record GraphPosition(double longitude, double latitude) {
  static GraphPosition at(RoadGraph graph, RoadPath path, int seconds) {
    if (seconds < 0 || seconds > path.seconds() || path.vertices().size() < 2)
      throw new IllegalArgumentException();
    Map<String, Junction> nodes = new HashMap<>();
    for (var n : graph.nodes()) nodes.put(n.code(), n);
    long remaining = seconds;
    GraphPosition point = null;
    for (int i = 1; i < path.vertices().size(); i++) {
      var a = nodes.get(path.vertices().get(i - 1));
      var b = nodes.get(path.vertices().get(i));
      if (a == null || b == null) throw new IllegalArgumentException();
      var edge =
          graph.roads().stream()
              .filter(r -> r.source().equals(a.code()) && r.target().equals(b.code()))
              .findFirst()
              .orElseThrow(IllegalArgumentException::new);
      if (edge.seconds() <= 0) throw new IllegalArgumentException();
      if (point == null && remaining <= edge.seconds()) {
        double f = (double) remaining / edge.seconds();
        point =
            new GraphPosition(a.lon() + (b.lon() - a.lon()) * f, a.lat() + (b.lat() - a.lat()) * f);
      }
      remaining -= edge.seconds();
    }
    if (point == null || seconds - remaining != path.seconds())
      throw new IllegalArgumentException();
    return point;
  }
}
