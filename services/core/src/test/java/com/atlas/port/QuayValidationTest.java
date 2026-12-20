package com.atlas.port;

import static org.junit.jupiter.api.Assertions.*;

import com.atlas.port.QuayValidation.*;
import java.util.*;
import org.junit.jupiter.api.Test;

class QuayValidationTest {
  final UUID berth = UUID.randomUUID(),
      crane = UUID.randomUUID(),
      vessel = UUID.randomUUID(),
      first = UUID.randomUUID(),
      second = UUID.randomUUID();
  final QuayInput data =
      new QuayInput(
          600,
          42,
          10000,
          List.of(new Berth(berth, 180000, List.of(new Span(0, 10)))),
          List.of(new Crane(crane, 30000000, List.of(berth), List.of())),
          List.of(new Vessel(vessel, 180000, 2, List.of())),
          List.of(
              new Call(
                  first, vessel, 0, 300, List.of(new Lift(UUID.randomUUID(), 40, 30000000, 90))),
              new Call(
                  second, vessel, 30, 200, List.of(new Lift(UUID.randomUUID(), 20, 10000, 60)))));
  final QuayAllocation a = new QuayAllocation(first, berth, crane, 10, 100),
      b = new QuayAllocation(second, berth, crane, 100, 160);

  @Test
  void recompute() {
    assertEquals(new QuayScore(80, 2, 160), QuayValidation.score(data, List.of(a, b)));
    for (var wrong :
        List.of(
            List.of(a),
            List.of(a, a),
            List.of(a, new QuayAllocation(second, berth, crane, 99, 159)),
            List.of(a, new QuayAllocation(second, berth, crane, 100, 161)),
            List.of(b, new QuayAllocation(first, berth, crane, 9, 99)),
            List.of(a, new QuayAllocation(second, berth, crane, 141, 201)),
            List.of(a, new QuayAllocation(second, berth, UUID.randomUUID(), 100, 160))))
      assertThrows(IllegalArgumentException.class, () -> QuayValidation.score(data, wrong));
  }

  @Test
  void rejectTampering() {
    var slots = List.of(a, b);
    var score = QuayValidation.score(data, slots);
    double value = score.value(600);
    var plan =
        new QuayPlan(
            "ALG-07-QUAY",
            1,
            "hash",
            10,
            42,
            10000,
            "OPTIMAL",
            null,
            "CP_SAT",
            slots,
            slots,
            score,
            score,
            List.of(),
            value);
    QuayValidation.verify(data, plan);
    assertThrows(
        IllegalArgumentException.class,
        () ->
            QuayValidation.verify(
                data,
                new QuayPlan(
                    "ALG-07-QUAY",
                    1,
                    "hash",
                    10,
                    42,
                    10000,
                    "OPTIMAL",
                    null,
                    "CP_SAT",
                    slots,
                    slots,
                    score,
                    score,
                    List.of(),
                    value - 1)));
    assertThrows(
        IllegalArgumentException.class,
        () ->
            QuayValidation.verify(
                data,
                new QuayPlan(
                    "ALG-07-QUAY",
                    1,
                    "hash",
                    10,
                    42,
                    10000,
                    "FEASIBLE",
                    "TIME_LIMIT",
                    "CP_SAT",
                    slots,
                    slots,
                    new QuayScore(79, 2, 160),
                    score,
                    List.of(),
                    value)));
  }
}
