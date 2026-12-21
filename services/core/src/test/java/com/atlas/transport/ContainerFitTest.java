package com.atlas.transport;

import static org.junit.jupiter.api.Assertions.*;

import com.atlas.transport.CargoValidation.*;
import com.atlas.transport.ContainerFit.*;
import java.util.*;
import org.junit.jupiter.api.Test;

class ContainerFitTest {
  final UUID id = UUID.randomUUID();
  final CargoVehicle truck = new CargoVehicle(id, 2438, 2591, 6058, 2209000, "AMBIENT");
  final Envelope box = new Envelope(20, 2591, 2200000, 2209000);

  CargoPlan plan(int w, int h, int d) {
    var pose = new CargoPose(id, 50, 0, 100, w, h, d, "XYZ", List.of(), (long) w * d, 0);
    return new CargoPlan(
        List.of(pose),
        List.of(id),
        List.of(),
        9000,
        (long) w * h * d,
        0,
        0,
        0,
        null,
        List.of(),
        null);
  }

  @Test
  void exactFit() {
    assertEquals(
        new Shift(-40, -100), ContainerFit.fit(truck, box, plan(2330, 2271, 5890)).orElseThrow());
  }

  @Test
  void incompatible() {
    for (var p : List.of(plan(2331, 2271, 5890), plan(2330, 2272, 5890), plan(2330, 2271, 5891)))
      assertTrue(ContainerFit.fit(truck, box, p).isEmpty());
    var small = plan(200, 100, 200);
    assertTrue(ContainerFit.fit(truck, new Envelope(20, 2591, 2200000, 2208999), small).isEmpty());
    assertTrue(ContainerFit.fit(truck, new Envelope(40, 2591, 2200000, 2209000), small).isEmpty());
    assertTrue(
        ContainerFit.fit(new CargoVehicle(id, 2438, 2591, 6058, 2208999, "AMBIENT"), box, small)
            .isEmpty());
  }
}
