package com.atlas.datacenter;

import static org.junit.jupiter.api.Assertions.*;

import java.util.List;
import org.junit.jupiter.api.Test;

class DcRackValidationTest {

  @Test
  void acceptsNonOverlappingSlotAndRejectsUCollisionOrOverflow() {
    List<int[]> occupied = List.of(new int[] {1, 4}, new int[] {12, 13});

    assertNull(DataCenterController.validateSlotFit(42, 6, 2, occupied));
    assertNull(DataCenterController.validateSlotFit(42, 41, 2, occupied));

    // Overlaps U12..U13
    String collision = DataCenterController.validateSlotFit(42, 11, 2, occupied);
    assertNotNull(collision);
    assertTrue(collision.contains("Colisão"));

    // Exceeds 42U rack height
    String overflow = DataCenterController.validateSlotFit(42, 42, 2, occupied);
    assertNotNull(overflow);
    assertTrue(overflow.contains("42U"));
  }
}
