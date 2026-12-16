package com.atlas.manufacturing;

import static org.junit.jupiter.api.Assertions.*;

import com.atlas.manufacturing.MaterialRuns.*;
import java.util.List;
import org.junit.jupiter.api.Test;

class MaterialDeliveryTest {
  private static Calculation result(MaterialPeriod... rows) {
    return new Calculation("ALG-01", 1, "hash", "CALCULATED", null, 1, List.of(rows));
  }

  private static MaterialPeriod entry(long proposed) {
    return new MaterialPeriod(
        "COMP-A", 8, 10, 0, 0, 40, 30, proposed, 0, 0, "BUY", 7, null, 0, null);
  }

  @Test
  void requiresValidBalanceAndHorizon() {
    assertDoesNotThrow(() -> MaterialDelivery.validate(result(entry(30)), 14));
    assertThrows(
        IllegalArgumentException.class, () -> MaterialDelivery.validate(result(entry(31)), 14));
    assertThrows(
        IllegalArgumentException.class, () -> MaterialDelivery.validate(result(entry(30)), 8));
    assertThrows(
        IllegalArgumentException.class,
        () -> MaterialDelivery.validate(result(entry(30), entry(30)), 14));
    assertThrows(
        IllegalArgumentException.class, () -> MaterialDelivery.validate(result(entry(-1)), 14));
  }
}
