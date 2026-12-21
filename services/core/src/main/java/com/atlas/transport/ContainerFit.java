package com.atlas.transport;

import com.atlas.transport.CargoValidation.*;
import java.util.*;

final class ContainerFit {
  private ContainerFit() {}

  record Envelope(int feet, int heightMm, int tareG, int grossG) {}

  record Shift(int x, int z) {}

  static Optional<Shift> fit(CargoVehicle truck, Envelope unit, CargoPlan plan) {
    int length = unit.feet == 20 ? 6058 : 12192;
    if (!"AMBIENT".equals(truck.temperature())
        || truck.widthMm() < 2438
        || truck.heightMm() < unit.heightMm
        || truck.depthMm() < length
        || truck.payloadG() < unit.grossG
        || plan.massG() + unit.tareG != unit.grossG
        || plan.placements().isEmpty()
        || !plan.omitted().isEmpty()) return Optional.empty();
    // Translate the complete validated arrangement, preserving support and unloading order.
    int x = Integer.MAX_VALUE, z = Integer.MAX_VALUE, right = 0, back = 0, top = 0;
    for (var p : plan.placements()) {
      x = Math.min(x, p.x());
      z = Math.min(z, p.z());
      right = Math.max(right, p.x() + p.widthMm());
      back = Math.max(back, p.z() + p.depthMm());
      top = Math.max(top, p.y() + p.heightMm());
    }
    int usable = unit.feet == 20 ? 5890 : 12000;
    if (right - x > 2330 || back - z > usable || top > unit.heightMm - 320) return Optional.empty();
    return Optional.of(new Shift((2350 - (right - x)) / 2 - x, usable - back));
  }
}
