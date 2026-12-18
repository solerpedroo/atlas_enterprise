package com.atlas.transport;

import static org.junit.jupiter.api.Assertions.*;

import com.atlas.transport.RouteValidation.*;
import com.atlas.transport.TripBinding.Manifest;
import java.util.*;
import org.junit.jupiter.api.Test;

class TripBindingTest {
  final UUID a = UUID.randomUUID(), b = UUID.randomUUID();
  final List<Manifest> units = List.of(new Manifest(a, "A", 5, 2), new Manifest(b, "B", 5, 2));

  RouteVisit stop(UUID id, String site, int count) {
    return new RouteVisit(
        id.toString(),
        site.equals("D") ? "PICKUP" : "DROPOFF",
        site,
        0,
        0,
        1,
        0,
        5L * count,
        2L * count);
  }

  RouteTrip trip(RouteVisit... stops) {
    return new RouteTrip("V", "M", 0, 5, List.of(stops), 0, 0, 0, 0, 4, 0, 0);
  }

  @Test
  void exactMassVolumeAndDestinationSequence() {
    var route = trip(stop(a, "D", 1), stop(b, "D", 2), stop(a, "A", 1), stop(b, "B", 0));
    TripBinding.verify(route, units, List.of("A", "B"));
    assertThrows(
        IllegalArgumentException.class, () -> TripBinding.verify(route, units, List.of("B", "A")));
    assertThrows(
        IllegalArgumentException.class,
        () -> TripBinding.verify(route, List.of(units.getFirst()), List.of("A")));
    assertThrows(
        IllegalArgumentException.class,
        () ->
            TripBinding.verify(
                route, List.of(units.getFirst(), new Manifest(b, "B", 5, 3)), List.of("A", "B")));
    assertThrows(
        IllegalArgumentException.class,
        () ->
            TripBinding.verify(
                route,
                List.of(new Manifest(a, "B", 5, 2), new Manifest(b, "A", 5, 2)),
                List.of("A", "B")));
  }

  @Test
  void cannotSplitLoadOverTwoDepartures() {
    var route = trip(stop(a, "D", 1), stop(a, "A", 0), stop(b, "D", 1), stop(b, "B", 0));
    assertThrows(
        IllegalArgumentException.class, () -> TripBinding.verify(route, units, List.of("A", "B")));
  }
}
