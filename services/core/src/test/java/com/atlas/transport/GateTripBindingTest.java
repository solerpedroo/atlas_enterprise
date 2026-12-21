package com.atlas.transport;

import static org.junit.jupiter.api.Assertions.*;

import com.atlas.transport.GateTripBinding.*;
import com.atlas.transport.RouteRuns.*;
import com.atlas.transport.RouteValidation.*;
import java.time.Instant;
import java.util.*;
import org.junit.jupiter.api.Test;

class GateTripBindingTest {
  private final UUID id = UUID.randomUUID();
  private final List<Leg> road =
      List.of(new Leg("FAB", "CD", 20, 1, 1), new Leg("CD", "PORT", 40, 2, 1));
  private final RouteDetail route =
      new RouteDetail(
          new RouteRun(
              UUID.randomUUID(),
              UUID.randomUUID(),
              Instant.EPOCH,
              Instant.EPOCH,
              Instant.EPOCH,
              "SUCCEEDED",
              "hash",
              id,
              UUID.randomUUID(),
              UUID.randomUUID()),
          new RouteInput(
              new RoadGraph(
                  "test",
                  "test",
                  List.of(
                      new Junction("FAB", 0, 1),
                      new Junction("J", 0.5, 1),
                      new Junction("CD", 1, 1),
                      new Junction("PORT", 2, 1)),
                  List.of(
                      new Road("FAB", "J", 10, 5),
                      new Road("J", "CD", 30, 15),
                      new Road("CD", "PORT", 60, 40))),
              List.of(),
              null),
          new RouteOutput(
              "hash",
              null,
              List.of(new RoadPath("FAB", "PORT", List.of("FAB", "J", "CD", "PORT"), 60, 100))));
  private final RouteTrip trip =
      new RouteTrip(
          "T",
          "M",
          0,
          100,
          List.of(
              new RouteVisit(id.toString(), "PICKUP", "FAB", 0, 0, 10, 0, 2209000, 38000000000L),
              new RouteVisit(id.toString(), "DROPOFF", "PORT", 70, 80, 100, 100, 0, 0)),
          100,
          0,
          60,
          10,
          30,
          0,
          0);

  private Gate gate(int start, int end, long weight) {
    return new Gate(
        "FAB",
        0,
        1,
        "PORT",
        2,
        1,
        Instant.ofEpochSecond(start),
        Instant.ofEpochSecond(end),
        weight,
        38000000000L,
        2);
  }

  @Test
  void permitsWaitingBeforeGateAndExactServiceWindow() {
    GateTripBinding.verifyJourney(id, gate(80, 100, 2209000), road, route, trip);
  }

  @Test
  void rejectsDriftInLaneCountDurationLocationAndConnection() {
    for (var legs :
        List.of(
            road.subList(0, 1),
            List.of(new Leg("FAB", "CD", 21, 1, 1), road.getLast()),
            List.of(new Leg("FAB", "CD", 20, 0, 1), road.getLast()),
            List.of(road.getFirst(), new Leg("FAB", "PORT", 40, 2, 1))))
      assertThrows(
          IllegalArgumentException.class,
          () -> GateTripBinding.verifyJourney(id, gate(80, 100, 2209000), legs, route, trip));
  }

  @Test
  void rejectsWrongContainerWeightAppointmentAndWindow() {
    for (var box : List.of(gate(81, 100, 2209000), gate(80, 99, 2209000), gate(80, 100, 9000)))
      assertThrows(
          IllegalArgumentException.class,
          () -> GateTripBinding.verifyJourney(id, box, road, route, trip));
    assertThrows(
        IllegalArgumentException.class,
        () ->
            GateTripBinding.verifyJourney(
                UUID.randomUUID(), gate(80, 100, 2209000), road, route, trip));
  }
}
