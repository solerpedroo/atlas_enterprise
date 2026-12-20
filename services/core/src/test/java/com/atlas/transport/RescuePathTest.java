package com.atlas.transport;

import static com.atlas.transport.RouteValidation.*;
import static org.junit.jupiter.api.Assertions.*;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.util.List;
import org.junit.jupiter.api.Test;

class RescuePathTest {
  private RouteInput input(List<List<String>> closed) throws IOException {
    try (var file = getClass().getResourceAsStream("/road-graph/campus.json")) {
      return new RouteInput(
          new ObjectMapper().readValue(file, RoadGraph.class),
          closed,
          new RoutingProblem(List.of(), List.of(), 1000, 42));
    }
  }

  @Test
  void honorsDirectionAndClosure() throws IOException {
    var map = input(List.of());
    assertEquals(
        new RoadPath("FAB-01", "PORTARIA", List.of("FAB-01", "PORTARIA"), 9, 50),
        RescuePath.access(map, "FAB-01", "PORTARIA").orElseThrow());
    assertEquals(28, RescuePath.access(map, "DEST-01", "FAB-01").orElseThrow().seconds());
    var closed = input(List.of(List.of("FAB-01", "PORTARIA")));
    assertTrue(RescuePath.access(closed, "FAB-01", "DEST-01").isEmpty());
    assertEquals(11, RescuePath.access(closed, "PORTARIA", "FAB-01").orElseThrow().seconds());
  }

  @Test
  void sameNodeAndUnknownNode() throws IOException {
    var map = input(List.of());
    assertEquals(0, RescuePath.access(map, "FAB-01", "FAB-01").orElseThrow().meters());
    assertTrue(RescuePath.access(map, "FAB-01", "UNKNOWN").isEmpty());
  }

  @Test
  void fasterIndirectPathAndInvalidCost() throws IOException {
    var map = input(List.of());
    var roads = new java.util.ArrayList<>(map.graph().roads());
    roads.add(new Road("FAB-01", "DEST-01", 80, 25));
    var data =
        new RouteInput(
            new RoadGraph("test", "test", map.graph().nodes(), roads), List.of(), map.problem());
    assertEquals(24, RescuePath.access(data, "FAB-01", "DEST-01").orElseThrow().seconds());
    roads.add(new Road("DEST-01", "FAB-01", 80, -1));
    assertThrows(
        IllegalArgumentException.class, () -> RescuePath.access(data, "FAB-01", "DEST-01"));
  }
}
