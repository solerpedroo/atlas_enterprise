package com.atlas.transport;

import static com.atlas.transport.RouteValidation.*;
import static org.junit.jupiter.api.Assertions.*;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.util.List;
import org.junit.jupiter.api.Test;

class GraphPositionTest {
  final RoadPath outward =
      new RoadPath("FAB-01", "DEST-01", List.of("FAB-01", "PORTARIA", "DEST-01"), 24, 120);

  private RoadGraph graph() throws IOException {
    try (var file = getClass().getResourceAsStream("/road-graph/campus.json")) {
      return new ObjectMapper().readValue(file, RoadGraph.class);
    }
  }

  @Test
  void samplesFollowArcDurationAndDirectedTurn() throws IOException {
    var graph = graph();
    assertEquals(new GraphPosition(-47.08, -22.91), GraphPosition.at(graph, outward, 0));
    assertEquals(new GraphPosition(-47.0796, -22.9098), GraphPosition.at(graph, outward, 9));
    var point = GraphPosition.at(graph, outward, 14);
    assertEquals(-47.0794, point.longitude(), 1e-9);
    assertEquals(-22.90986666667, point.latitude(), 1e-9);
    assertEquals(new GraphPosition(-47.079, -22.91), GraphPosition.at(graph, outward, 24));
    var back = new RoadPath("DEST-01", "FAB-01", List.of("DEST-01", "PORTARIA", "FAB-01"), 28, 120);
    assertEquals(GraphPosition.at(graph, outward, 9), GraphPosition.at(graph, back, 17));
  }

  @Test
  void noShortcutOrExtrapolation() throws IOException {
    var graph = graph();
    assertThrows(IllegalArgumentException.class, () -> GraphPosition.at(graph, outward, -1));
    assertThrows(IllegalArgumentException.class, () -> GraphPosition.at(graph, outward, 25));
    var direct = new RoadPath("FAB-01", "DEST-01", List.of("FAB-01", "DEST-01"), 24, 120);
    assertThrows(IllegalArgumentException.class, () -> GraphPosition.at(graph, direct, 0));
    var wrong = new RoadPath("FAB-01", "DEST-01", outward.vertices(), 25, 120);
    assertThrows(IllegalArgumentException.class, () -> GraphPosition.at(graph, wrong, 4));
  }
}
