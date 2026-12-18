package com.atlas.transport;

import static org.junit.jupiter.api.Assertions.*;

import com.atlas.transport.CargoValidation.*;
import java.util.*;
import org.junit.jupiter.api.Test;

class CargoValidationTest {
  private final UUID base = UUID.randomUUID(), top = UUID.randomUUID();
  private final CargoPose floor =
      new CargoPose(base, 0, 0, 0, 100, 100, 100, "XYZ", List.of(), 10000, 100);
  private final CargoPose upper =
      new CargoPose(top, 0, 100, 0, 100, 100, 100, "XYZ", List.of(base), 10000, 0);

  private CargoInput input(long max, int firstStop) {
    return new CargoInput(
        new CargoVehicle(UUID.randomUUID(), 100, 200, 100, 200, "AMBIENT"),
        List.of(
            new CargoItem(
                base, 100, 100, 100, 100, max == 0, "FIXED", max, "AMBIENT", firstStop, 1),
            new CargoItem(top, 100, 100, 100, 100, true, "UPRIGHT", 0, "AMBIENT", 1, 2)),
        new CargoDoor(0, 100, 200),
        List.of(new CargoZone(100, 200)),
        true,
        42,
        10000);
  }

  private CargoResult result(CargoPose bottom, CargoPose last, List<UUID> unload) {
    var p =
        new CargoPlan(
            List.of(bottom, last),
            unload,
            List.of(),
            200,
            2000000,
            2000000,
            1000000,
            1000000,
            new CargoCenter(50, 100, 50),
            List.of(200L),
            new CargoObjective(0, 0, 0));
    return new CargoResult(
        "ALG-05",
        "1.0",
        "0".repeat(64),
        42,
        10000,
        "FEASIBLE",
        "COMPLETED",
        "FIRST_FIT",
        p,
        p,
        List.of(
            "CONSERVATION",
            "AABB",
            "COLLISION",
            "SUPPORT",
            "ORIENTATION",
            "TEMPERATURE",
            "PAYLOAD",
            "ZONES",
            "ACCESS",
            "METRICS"));
  }

  @Test
  void stacked() {
    var r = result(floor, upper, List.of(top, base));
    CargoValidation.verify(input(100, 2), r);
    assertThrows(IllegalArgumentException.class, () -> CargoValidation.verify(input(99, 2), r));
    assertThrows(IllegalArgumentException.class, () -> CargoValidation.verify(input(0, 2), r));
    assertThrows(
        IllegalArgumentException.class,
        () -> CargoValidation.verify(input(100, 2), result(floor, upper, List.of(base, top))));
  }

  @Test
  void rejectsTampering() {
    var in = input(100, 2);
    for (var invalid :
        List.of(
            new CargoPose(top, 0, 99, 0, 100, 100, 100, "XYZ", List.of(base), 10000, 0),
            new CargoPose(top, 0, 100, 0, 100, 100, 100, "XZY", List.of(base), 10000, 0),
            new CargoPose(top, 0, 100, 0, 100, 100, 100, "XYZ", List.of(), 10000, 0),
            new CargoPose(
                top, 0, Integer.MAX_VALUE, 0, 100, 100, 100, "XYZ", List.of(base), 10000, 0),
            new CargoPose(base, 0, 100, 0, 100, 100, 100, "XYZ", List.of(base), 10000, 0))) {
      assertThrows(
          IllegalArgumentException.class,
          () -> CargoValidation.verify(in, result(floor, invalid, List.of(top, base))));
    }
  }
}
