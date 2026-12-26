package com.atlas.rail;

import static org.junit.jupiter.api.Assertions.*;

import com.atlas.rail.RailDispatchValidator.RailExistingReservation;
import java.util.*;
import org.junit.jupiter.api.Test;

class RailDispatchValidatorTest {

  @Test
  void enforcesExclusiveBlockReservationAndSuggestsReplanWindow() {
    UUID blockId = UUID.randomUUID();
    UUID trainA = UUID.randomUUID();
    UUID trainB = UUID.randomUUID();

    // Train A (72m consist) on 60m block at 10 m/s requires ceil((60+72)/10) = 14s
    int clearance = RailDispatchValidator.computeClearanceSeconds(60, 72, 10);
    assertEquals(14, clearance);

    var okA =
        RailDispatchValidator.validateBlockReservation(
            "BLK-MAIN", "OPEN", 60, 10, trainA, 72, 100, 120, List.of());
    assertTrue(okA.allowed());

    // Train B attempting overlapping window [110..130] must be rejected with suggested start = 120
    var active =
        List.of(new RailExistingReservation(UUID.randomUUID(), blockId, trainA, 100, 120, 72));
    var conflictB =
        RailDispatchValidator.validateBlockReservation(
            "BLK-MAIN", "OPEN", 60, 10, trainB, 58, 110, 130, active);
    assertFalse(conflictB.allowed());
    assertEquals("BLOCK_CONFLICT", conflictB.code());
    assertEquals(120, conflictB.suggestedStartS());

    // Train B rescheduled to [120..140] succeeds cleanly
    var okB =
        RailDispatchValidator.validateBlockReservation(
            "BLK-MAIN", "OPEN", 60, 10, trainB, 58, 120, 140, active);
    assertTrue(okB.allowed());
  }

  @Test
  void blocksClosedSwitchAndMovingCoupling() {
    UUID trainA = UUID.randomUUID();
    UUID trainB = UUID.randomUUID();
    var closed =
        RailDispatchValidator.validateBlockReservation(
            "BLK-SIDING", "CLOSED", 36, 6, trainA, 40, 0, 30, List.of());
    assertFalse(closed.allowed());
    assertEquals("BLOCK_CLOSED", closed.code());

    assertNotNull(RailDispatchValidator.validateCoupling("MOVING", null, trainA));
    assertNotNull(RailDispatchValidator.validateCoupling("PARKED", trainB, trainA));
    assertNull(RailDispatchValidator.validateCoupling("PARKED", null, trainA));
  }
}
