package com.atlas.port;

import static org.junit.jupiter.api.Assertions.*;

import com.atlas.port.QuayForecast.*;
import java.time.Instant;
import java.util.*;
import org.junit.jupiter.api.Test;

class QuayForecastTest {
  private final UUID berth = UUID.randomUUID(),
      crane = UUID.randomUUID(),
      vessel = UUID.randomUUID();

  private Booking call(int start, int deadline, UUID b, UUID c, UUID v, int gate) {
    return new Booking(
        UUID.randomUUID(),
        "TEST",
        b,
        c,
        v,
        at(start),
        at(start + 60),
        at(deadline),
        172800,
        at(gate),
        true);
  }

  private static Instant at(int seconds) {
    return Instant.EPOCH.plusSeconds(seconds);
  }

  @Test
  void propagateByResourceAndAbsorbSlack() {
    var a = call(0, 70, berth, crane, vessel, 0);
    var b = call(60, 150, berth, UUID.randomUUID(), UUID.randomUUID(), 30);
    var c = call(120, 190, UUID.randomUUID(), b.crane(), UUID.randomUUID(), 10);
    var d = call(180, 310, UUID.randomUUID(), UUID.randomUUID(), c.vessel(), 0);
    var spare = call(251, 320, berth, crane, d.vessel(), 0);
    var unrelated = call(1, 61, UUID.randomUUID(), UUID.randomUUID(), UUID.randomUUID(), 0);
    var rows = List.of(a, unrelated, b, c, d, spare);
    var impacts = QuayForecast.project(rows, a.id(), 10);
    assertEquals(
        List.of(a.id(), b.id(), c.id(), d.id()), impacts.stream().map(QuayImpact::callId).toList());
    assertTrue(
        impacts.stream().allMatch(r -> r.delayS() == 10 && r.outcome() == Outcome.WITHIN_WINDOW));
    assertEquals(at(172860), impacts.getFirst().plannedEta());
    assertEquals(at(172870), impacts.getFirst().forecastEta());
    assertEquals(1, QuayForecast.project(rows, a.id(), 0).size());
    assertEquals(at(0), a.startAt());
  }

  @Test
  void suppressUnjustifiedArrival() {
    var a = call(0, 60, berth, crane, vessel, 0);
    var missed = QuayForecast.project(List.of(a), a.id(), 1).getFirst();
    assertEquals(Outcome.MISSED_CALL, missed.outcome());
    assertNull(missed.forecastEta());
    var late = call(0, 100, berth, crane, vessel, 20);
    var risk = QuayForecast.project(List.of(late), late.id(), 19).getFirst();
    assertEquals(Outcome.GATE_RISK, risk.outcome());
    assertNull(risk.forecastEta());
    assertNull(risk.plannedEta());
    assertEquals(
        Outcome.WITHIN_WINDOW,
        QuayForecast.project(List.of(late), late.id(), 20).getFirst().outcome());
    var missing =
        new Booking(
            UUID.randomUUID(),
            "NO",
            berth,
            crane,
            vessel,
            at(0),
            at(60),
            at(60),
            null,
            null,
            false);
    assertEquals(
        Outcome.NO_MANIFEST,
        QuayForecast.project(List.of(missing), missing.id(), 0).getFirst().outcome());
  }
}
