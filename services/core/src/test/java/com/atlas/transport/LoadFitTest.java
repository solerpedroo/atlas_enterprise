package com.atlas.transport;

import static com.atlas.transport.LoadFit.Constraint.*;
import static org.junit.jupiter.api.Assertions.*;

import java.time.Instant;
import java.util.*;
import org.junit.jupiter.api.Test;

class LoadFitTest {
  private Loads.LoadCandidate visit(String mode, int from, int to) {
    return new Loads.LoadCandidate(
        UUID.randomUUID(),
        3,
        UUID.randomUUID(),
        "DEST-01",
        "2030-03-04",
        1,
        mode,
        "D-" + from,
        Instant.ofEpochSecond(from),
        Instant.ofEpochSecond(to),
        1,
        6500,
        6000000);
  }

  @Test
  void allVisitsMustShareOneServiceAndOneInstant() {
    var first = visit("DOMESTIC", 0, 10);
    var second = visit("DOMESTIC", 6, 19);
    var third = visit("DOMESTIC", 9, 25);
    var touching = visit("DOMESTIC", 10, 25);
    var mixed = visit("EXPORT", 9, 25);
    assertEquals(Set.of(), Loads.consolidationIssues(List.of(third, first, second)));
    assertEquals(Set.of(WINDOW), Loads.consolidationIssues(List.of(first, second, touching)));
    assertEquals(Set.of(SERVICE), Loads.consolidationIssues(List.of(mixed, first)));
    assertEquals(
        Set.of(SERVICE, WINDOW),
        Loads.consolidationIssues(List.of(touching, second, first, mixed)));
  }

  private LoadFit.LoadUnit unit(String orientation) {
    return new LoadFit.LoadUnit(
        UUID.randomUUID(),
        UUID.randomUUID(),
        UUID.randomUUID(),
        "DEST-01",
        300,
        100,
        200,
        6500,
        orientation,
        "AMBIENT",
        false,
        1200);
  }

  @Test
  void respectUprightRotationAndDistinguishParcelFromBatchIssues() {
    var upright = unit("UPRIGHT");
    var bay = new LoadFit.Bay(200, 100, 300, 6500, "AMBIENT");
    assertTrue(LoadFit.check(bay, List.of(upright), Set.of()).issues().isEmpty());
    assertFalse(LoadFit.fits(bay, unit("FIXED")));
    var rotated = new LoadFit.Bay(100, 200, 300, 6500, "FROZEN");
    assertTrue(LoadFit.fits(rotated, unit("FREE")));
    assertFalse(LoadFit.fits(rotated, upright));
    var check = LoadFit.check(rotated, List.of(upright, unit("FREE")), Set.of(MAINTENANCE));
    assertEquals(13000, check.grossG());
    assertEquals(12000000, check.volumeMm3());
    assertEquals(
        List.of(MAINTENANCE, TEMPERATURE, DIMENSIONS, TEMPERATURE, PAYLOAD, VOLUME),
        check.issues().stream().map(LoadFit.LoadIssue::code).toList());
    assertEquals(upright.unitId(), check.issues().get(2).unitId());
    assertNull(check.issues().getLast().unitId());
  }
}
