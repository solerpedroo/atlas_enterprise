package com.atlas.transport;

import static org.junit.jupiter.api.Assertions.*;

import com.atlas.transport.GateApproach.Leg;
import java.time.Instant;
import java.util.*;
import org.junit.jupiter.api.Test;

class GateApproachTest {
  final UUID origin = UUID.randomUUID(), hub = UUID.randomUUID(), gate = UUID.randomUUID();
  final Instant start = Instant.EPOCH;
  final Leg first = new Leg(UUID.randomUUID(), 1, origin, hub, 2400, 10000),
      last = new Leg(UUID.randomUUID(), 2, hub, gate, 12600, 2209),
      bypass = new Leg(UUID.randomUUID(), 1, origin, gate, 13000, 2208);
  final List<Leg> roads =
      List.of(
          first,
          last,
          bypass,
          new Leg(UUID.randomUUID(), 3, hub, origin, 600, 2500),
          new Leg(UUID.randomUUID(), 2, hub, gate, 18000, 3000));

  @Test
  void directedAccessAndGrossWeight() {
    var end = start.plusSeconds(19000);
    var path = GateApproach.earliest(roads, origin, gate, 2209000, start, end).orElseThrow();
    assertEquals(List.of(first, last), path.legs());
    assertEquals(start.plusSeconds(15000), path.earliestArrival());
    assertEquals(
        List.of(bypass),
        GateApproach.earliest(roads, origin, gate, 2208000, start, end).orElseThrow().legs());
    assertTrue(GateApproach.earliest(roads, gate, origin, 1, start, end).isEmpty());
    assertTrue(
        GateApproach.earliest(List.of(first, last), origin, gate, 2209001, start, end).isEmpty());
  }

  @Test
  void deadlineExclusive() {
    var end = start.plusSeconds(15000);
    assertTrue(GateApproach.earliest(roads, origin, gate, 2209000, start, end).isEmpty());
    assertTrue(
        GateApproach.earliest(roads, origin, gate, 2209000, start, end.plusNanos(1000))
            .isPresent());
    assertThrows(
        IllegalArgumentException.class,
        () ->
            GateApproach.earliest(
                List.of(new Leg(UUID.randomUUID(), 1, origin, gate, 0, 1)),
                origin,
                gate,
                1000,
                start,
                end));
  }
}
