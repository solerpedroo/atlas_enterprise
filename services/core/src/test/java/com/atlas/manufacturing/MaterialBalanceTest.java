package com.atlas.manufacturing;

import static org.junit.jupiter.api.Assertions.*;

import com.atlas.manufacturing.MaterialBalance.*;
import com.atlas.manufacturing.MaterialRuns.*;
import java.time.LocalDate;
import java.util.*;
import org.junit.jupiter.api.Test;

class MaterialBalanceTest {
  private final UUID bom = UUID.randomUUID();
  private final Snapshot snapshot =
      new Snapshot(
          LocalDate.of(2026, 12, 16),
          10,
          42,
          5000,
          List.of(
              new Item(
                  UUID.randomUUID(),
                  "KIT",
                  0,
                  2,
                  1,
                  1,
                  null,
                  List.of(),
                  List.of(new Demand(6, 9, 0)),
                  List.of(new Recipe(bom, 0, 9000, Map.of("A", 2)))),
              new Item(
                  UUID.randomUUID(),
                  "A",
                  2,
                  1,
                  5,
                  5,
                  null,
                  List.of(new Lot(4, 0), new Lot(9, 10)),
                  List.of(new Demand(4, 0, 2)),
                  List.of())));
  private final MaterialPeriod expiry =
      new MaterialPeriod("A", 1, 13, 4, 0, 0, 0, 0, 9, 0, "NONE", null, null, 0, null);
  private final MaterialPeriod make =
      new MaterialPeriod("KIT", 6, 0, 0, 0, 9, 9, 9, 0, 0, "MAKE", 4, bom, 10, null);
  private final MaterialPeriod buy =
      new MaterialPeriod("A", 4, 9, 0, 2, 20, 11, 15, 6, 0, "BUY", 3, null, 0, null);

  private void check(MaterialPeriod... periods) {
    var result = new Calculation("ALG-01", 1, "test", "CALCULATED", null, 1, List.of(periods));
    MaterialDelivery.validate(result, snapshot.horizon());
    MaterialBalance.verify(snapshot, result);
  }

  @Test
  void reconcileYieldExpirySafetyReceiptsAndLots() {
    assertDoesNotThrow(() -> check(expiry, buy, make));
  }

  @Test
  void rejectBalancedButInventedMovements() {
    assertThrows(IllegalArgumentException.class, () -> check(expiry, make));
    assertThrows(IllegalArgumentException.class, () -> check(expiry, buy));
    assertThrows(
        IllegalArgumentException.class,
        () ->
            check(
                expiry,
                buy,
                new MaterialPeriod("KIT", 6, 0, 0, 0, 9, 9, 9, 0, 0, "MAKE", 4, bom, 9, null)));
    assertThrows(
        IllegalArgumentException.class,
        () ->
            check(
                expiry,
                make,
                new MaterialPeriod("A", 4, 9, 0, 2, 20, 11, 20, 11, 0, "BUY", 3, null, 0, null)));
    assertThrows(
        IllegalArgumentException.class,
        () ->
            check(
                expiry,
                make,
                new MaterialPeriod("A", 4, 9, 0, 2, 20, 11, 15, 6, 0, "BUY", 2, null, 0, null)));
  }
}
