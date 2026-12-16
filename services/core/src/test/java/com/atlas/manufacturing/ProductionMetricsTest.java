package com.atlas.manufacturing;

import static com.atlas.manufacturing.ProductionMetrics.*;
import static org.junit.jupiter.api.Assertions.*;

import java.time.Instant;
import java.util.List;
import org.junit.jupiter.api.Test;

class ProductionMetricsTest {
  private final Instant start = Instant.parse("2026-04-01T09:00:00Z");
  private final MachineTime press =
      new MachineTime("PRE", 90000, 100000, 20000, 60000, 200000, 20000, true);

  private Indicators measure(String verdict, MachineTime... resources) {
    return calculate(start, start.plusSeconds(350), 10, 8, 2, verdict, List.of(resources));
  }

  @Test
  void weightedUtilizationAndLosses() {
    var m =
        measure("PASSED", press, new MachineTime("MON", 80000, 100000, 0, 84000, 120000, 0, true));
    assertEquals(350000, m.leadMs());
    assertEquals(170000, m.plannedMs());
    assertEquals(180000, m.runMs());
    assertEquals(.9, m.availability(), 1e-10);
    assertEquals(.8, m.performance(), 1e-10);
    assertEquals(.8, m.quality(), 1e-10);
    assertEquals(.576, m.oee(), 1e-10);
    assertEquals(.6, m.utilization(), 1e-10);
    assertEquals(80.0 / 180, m.machines().getFirst().utilization(), 1e-10);
    assertNull(m.issue());
  }

  @Test
  void pendingAndRejectedAreDifferent() {
    var pending = measure("PENDING", press);
    assertNull(pending.quality());
    assertNull(pending.oee());
    assertEquals("PENDING_QUALITY", pending.issue());
    assertEquals(0.0, measure("FAILED", press).oee());
    assertEquals(
        0.0, calculate(start, start.plusSeconds(120), 10, 0, 10, "SCRAPPED", List.of(press)).oee());
  }

  @Test
  void missingDataOrImpossibleRatesAreNotClipped() {
    assertNull(measure("PASSED").oee());
    for (var resource :
        List.of(
            new MachineTime("A", 1, 100, 100, 1, 100, 0, true),
            new MachineTime("B", 1, 100, 0, 1, 100, 100, true),
            new MachineTime("C", 1, 100, 0, 1, 100, 0, false),
            new MachineTime("D", 1, 100, 0, 101, 100, 0, true))) {
      var m = measure("PASSED", resource);
      assertNull(m.oee());
      assertNotNull(m.issue());
    }
  }
}
