package com.atlas.transport;

import static com.atlas.transport.TripExecution.*;
import static com.atlas.transport.TripExecution.Action.*;
import static org.junit.jupiter.api.Assertions.*;

import java.time.Instant;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;

class TripExecutionTest {
  private final Instant start = Instant.parse("2026-12-19T01:00:00Z");
  private final UUID unit = UUID.fromString("00000000-0000-4000-8000-000000000001");

  Stop stop(String state) {
    return new Stop(
        2, state, start.plusSeconds(24), start.plusSeconds(30), start.plusSeconds(40), start, unit);
  }

  @Test
  void actualDepartureAndServiceWindow() {
    var late = start.plusSeconds(4);
    assertThrows(
        ResponseStatusException.class,
        () -> checkStep(stop("PENDING"), ARRIVE, late, start.plusSeconds(27)));
    checkStep(stop("PENDING"), ARRIVE, late, start.plusSeconds(28));
    assertThrows(
        ResponseStatusException.class,
        () -> checkStep(stop("ARRIVED"), SERVICE, start, start.plusSeconds(29)));
    checkStep(stop("ARRIVED"), SERVICE, start, start.plusSeconds(30));
    assertThrows(
        ResponseStatusException.class, () -> checkStep(stop("SERVICING"), FAIL, late, start));
  }

  @Test
  void failedAttemptRequiresAnotherArrival() {
    checkStep(stop("SERVICING"), FAIL, start, start);
    for (var a : List.of(SERVICE, DELIVER, FAIL, COMPLETE))
      assertThrows(
          ResponseStatusException.class,
          () -> checkStep(stop("FAILED"), a, start, start.plusSeconds(40)));
    checkStep(stop("FAILED"), ARRIVE, start, start.plusSeconds(40));
    checkStep(stop("SERVICING"), DELIVER, start, start.plusSeconds(40));
    assertThrows(
        ResponseStatusException.class,
        () -> checkStep(stop("ARRIVED"), DELIVER, start, start.plusSeconds(40)));
  }

  @Test
  void proofAndUniqueUnitsOnlyOnDelivery() {
    validate(new Command(4, ARRIVE, 2, "nota", null, List.of()));
    validate(new Command(4, DELIVER, 2, "nota", "POD-0001", List.of(unit)));
    for (var c :
        List.of(
            new Command(4, DELIVER, 2, "nota", "POD-0001", List.of()),
            new Command(4, DELIVER, 2, "nota", null, List.of(unit)),
            new Command(4, DELIVER, 2, "nota", "POD-0001", List.of(unit, unit)),
            new Command(4, FAIL, 2, "nota", null, List.of(unit)),
            new Command(4, DEPART, 2, "nota", null, List.of()),
            new Command(4, ARRIVE, null, "nota", null, List.of())))
      assertEquals(
          400,
          assertThrows(ResponseStatusException.class, () -> validate(c)).getStatusCode().value());
  }
}
