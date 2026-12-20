package com.atlas.transport;

import static com.atlas.transport.RecoveryRoute.*;
import static com.atlas.transport.RouteValidation.*;
import static org.junit.jupiter.api.Assertions.*;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.time.Instant;
import java.util.*;
import org.junit.jupiter.api.Test;

class RecoveryRouteTest {
  private static final UUID VISIT = UUID.randomUUID();
  private static final Instant T = Instant.parse("2026-12-19T19:00:00Z");
  private static final Remaining STOP =
      new Remaining(3, VISIT, "DEST-01", 2, new RouteWindow(90, 125));

  private static Duty duty(int limit) {
    return new Duty(
        T,
        "VAN",
        "FAB-01",
        "PORTARIA",
        T.plusMillis(500),
        50,
        T.plusSeconds(limit),
        2,
        1000,
        400,
        3600);
  }

  private RouteInput input(boolean back, List<List<String>> closed) throws IOException {
    try (var file = getClass().getResourceAsStream("/road-graph/campus.json")) {
      var window = new RouteWindow(0, 120);
      var original =
          new RouteVehicle(
              "VAN", "D", "FAB-01", window, List.of(), 100000, 1000000, 0, 0, 0, back, 86400, 86400,
              2000000);
      var job =
          new Shipment(
              VISIT.toString(),
              new RouteStop("FAB-01", window, 3, 0),
              new RouteStop("DEST-01", window, 4, 0),
              20,
              10,
              1,
              List.of("VAN"));
      return new RouteInput(
          new ObjectMapper().readValue(file, RoadGraph.class),
          closed,
          new RoutingProblem(List.of(original), List.of(job), 1000, 42));
    }
  }

  @Test
  void includesApproachWaitingAndEmptyReturn() throws IOException {
    var plan = calculate(input(true, List.of()), duty(122), T.plusSeconds(60), List.of(STOP));
    var stop = plan.stops().getFirst();
    assertEquals(3, stop.seq());
    assertEquals(T.plusSeconds(75), stop.arrivalAt());
    assertEquals(T.plusSeconds(90), stop.serviceAt());
    assertEquals(T.plusSeconds(94), stop.endsAt());
    assertEquals("PORTARIA", stop.path().source());
    assertEquals(190, plan.meters());
    assertEquals(240, plan.missionMeters());
    assertEquals(T.plusSeconds(122), plan.finish());
    assertEquals(122, plan.missionSeconds());
    assertEquals(1218, plan.costCents());
  }

  @Test
  void preservesWindowAndRejectsImpossibleReturn() throws IOException {
    var route = input(false, List.of());
    var plan = calculate(route, duty(148), T.plusSeconds(101), List.of(STOP));
    assertEquals("FAB-01", plan.back().target());
    assertEquals(190, plan.meters());
    assertEquals(T.plusSeconds(148), plan.finish());
    assertThrows(
        IllegalArgumentException.class,
        () -> calculate(route, duty(160), T.plusSeconds(102), List.of(STOP)));
    assertThrows(
        IllegalArgumentException.class,
        () -> calculate(input(true, List.of()), duty(121), T.plusSeconds(60), List.of(STOP)));
    assertThrows(
        IllegalArgumentException.class,
        () ->
            calculate(
                input(true, List.of(List.of("DEST-01", "PORTARIA"))),
                duty(130),
                T.plusSeconds(60),
                List.of(STOP)));
  }

  @Test
  void detoursOnTheBlockedDirectionOnly() throws IOException {
    var graph = input(false, List.of(List.of("PORTARIA", "DEST-01")));
    var plan = calculate(graph, duty(160), T.plusSeconds(70), List.of(STOP));
    assertEquals(
        List.of("PORTARIA", "DESVIO", "DEST-01"), plan.stops().getFirst().path().vertices());
    assertEquals(List.of("DEST-01", "PORTARIA", "FAB-01"), plan.back().vertices());
    assertEquals(310, plan.missionMeters());
    assertEquals(T.plusSeconds(130), plan.finish());
    assertThrows(
        IllegalArgumentException.class,
        () -> calculate(graph, duty(129), T.plusSeconds(70), List.of(STOP)));
  }

  @Test
  void rejectsMissingDuplicatedOrUnreachableParcels() throws IOException {
    var map = input(false, List.of());
    var time = T.plusSeconds(60);
    var work = duty(130);
    assertThrows(IllegalArgumentException.class, () -> calculate(map, work, time, List.of()));
    var partial = new Remaining(2, VISIT, "DEST-01", 1, STOP.receiving());
    assertThrows(
        IllegalArgumentException.class, () -> calculate(map, work, time, List.of(partial)));
    assertThrows(
        IllegalArgumentException.class,
        () -> calculate(map, work, time, List.of(partial, partial)));
    assertThrows(
        IllegalArgumentException.class,
        () ->
            calculate(
                input(
                    false, List.of(List.of("PORTARIA", "DEST-01"), List.of("PORTARIA", "DESVIO"))),
                work,
                time,
                List.of(STOP)));
    assertThrows(
        IllegalArgumentException.class,
        () ->
            calculate(
                map,
                work,
                time,
                List.of(new Remaining(3, VISIT, "DEST-01", 2, new RouteWindow(0, 78)))));
  }
}
