package com.atlas.transport;

import static org.junit.jupiter.api.Assertions.*;

import com.atlas.transport.GateRouting.*;
import com.atlas.transport.RouteRuns.*;
import com.atlas.transport.RouteValidation.*;
import java.time.*;
import java.util.*;
import org.junit.jupiter.api.Test;

class GateRoutingTest {
  final UUID appointment = UUID.randomUUID();
  final RouteCalendar calendar = new RouteCalendar(Instant.EPOCH);
  final RouteVehicle truck =
      new RouteVehicle(
          "TRUCK",
          "DRIVER",
          "FAB",
          new RouteWindow(0, 34000),
          List.of(),
          2209000,
          48750000000L,
          100,
          1,
          1,
          false,
          86400,
          86400,
          2000000);

  Plan plan(long weight, long volume, int end) {
    var visits =
        List.of(
            new Visit(UUID.randomUUID(), 2, at(0), at(600), 1),
            new Visit(UUID.randomUUID(), 1, at(120), at(end), 5));
    var booking =
        new Booking(
            UUID.randomUUID(),
            UUID.randomUUID(),
            2,
            "PORT",
            0,
            0,
            "UTC",
            at(16000),
            at(16300),
            weight,
            volume);
    var request =
        new RouteCommand(
            Network.MICRO,
            UUID.randomUUID(),
            List.of(),
            visits.stream()
                .map(v -> new DeliveryWindow(null, v.id(), v.version(), LocalDate.EPOCH, 120, 300))
                .toList(),
            List.of(),
            2000,
            "Test");
    return new Plan(request, booking, visits);
  }

  Instant at(int seconds) {
    return Instant.ofEpochSecond(seconds);
  }

  @Test
  void shipsOneContainerInCommonWindow() {
    var shipment =
        GateRouting.shipment(appointment, plan(2209000, 48750000000L, 240), "FAB", truck, calendar);
    assertEquals(appointment.toString(), shipment.id());
    assertEquals(new RouteStop("FAB", new RouteWindow(120, 240), 120, 0), shipment.pickup());
    assertEquals(new RouteStop("PORT", new RouteWindow(16000, 16300), 300, 0), shipment.dropoff());
    assertEquals(2209000, shipment.massG());
    assertEquals(48750000000L, shipment.volumeMm3());
    assertEquals(5, shipment.priority());
    assertEquals(List.of("TRUCK"), shipment.eligibleVehicles());
  }

  @Test
  void rejectsShortServiceWindowOrExcess() {
    for (var p :
        List.of(
            plan(2209001, 1, 240),
            plan(1, 48750000001L, 240),
            plan(100, 100, 239),
            plan(100, 100, 120)))
      assertThrows(
          IllegalArgumentException.class,
          () -> GateRouting.shipment(appointment, p, "FAB", truck, calendar));
  }
}
