package com.atlas.transport;

import static org.junit.jupiter.api.Assertions.*;

import java.time.Instant;
import java.util.List;
import org.junit.jupiter.api.Test;

class DispatchWindowTest {
  private static DispatchWindow span(int start, int end) {
    return new DispatchWindow(Instant.ofEpochSecond(start), Instant.ofEpochSecond(end));
  }

  @Test
  void simultaneousDocksAndPlanBoundTheHandoff() {
    var slots = DispatchWindow.common(List.of(span(0, 70), span(12, 80), span(2, 60)));
    assertEquals(span(12, 60), slots);
    assertTrue(slots.feasible());
    assertEquals(span(20, 40), slots.intersect(span(20, 40)));
    assertEquals(span(12, 57), slots.intersect(span(0, 57)));
    assertFalse(slots.intersect(span(60, 61)).feasible());
  }

  @Test
  void adjacencyGapsAndPairwiseChainAreInsufficient() {
    assertFalse(DispatchWindow.common(List.of(span(1, 3), span(3, 6))).feasible());
    assertFalse(DispatchWindow.common(List.of(span(9, 12), span(1, 3))).feasible());
    assertFalse(DispatchWindow.common(List.of(span(1, 4), span(3, 8), span(6, 10))).feasible());
    assertThrows(IllegalArgumentException.class, () -> DispatchWindow.common(List.of()));
  }
}
