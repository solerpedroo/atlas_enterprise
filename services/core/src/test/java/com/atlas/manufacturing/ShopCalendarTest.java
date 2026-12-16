package com.atlas.manufacturing;

import static org.junit.jupiter.api.Assertions.*;

import com.atlas.manufacturing.ShopCalendar.*;
import java.time.*;
import java.util.*;
import org.junit.jupiter.api.Test;

class ShopCalendarTest {
  private final UUID a = UUID.randomUUID(), b = UUID.randomUUID();
  private final Slot first = new Slot(a, "M", 0, 2, 6), second = new Slot(b, "M", 8, 0, 12);
  private final Machine machine =
      new Machine("M", null, 2, List.of(new Span(0, 20)), List.of(new Span(6, 8)));

  private Work order(UUID id, UUID op, int due) {
    return new Work(
        id, "X", 2, 0, due, true, List.of(new Operation(op, List.of(new Choice("M", 2, 2)))));
  }

  private final Shop shop =
      new Shop(
          20,
          42,
          30000,
          List.of(machine),
          List.of(order(UUID.randomUUID(), a, 6), order(UUID.randomUUID(), b, 12)));

  private Proposal solution(List<Slot> slots, int finish) {
    return new Proposal(
        "ALG-02",
        1,
        "hash",
        "OPTIMAL",
        "CP_SAT",
        null,
        10,
        slots,
        new Score(0, finish),
        null,
        List.of(),
        List.of(),
        (double) finish);
  }

  @Test
  void verifyBoundaryAndRejectFalseResults() {
    ShopCalendar.verify(shop, solution(List.of(first, second), 12));
    for (var slots :
        List.of(
            List.of(first),
            List.of(first, first, second),
            List.of(first, new Slot(b, "M", 6, 0, 10)),
            List.of(first, new Slot(b, "M", 8, 2, 14)),
            List.of(first, new Slot(b, "M", 9, 0, 13)),
            List.of(first, new Slot(b, "N", 8, 0, 12)),
            List.of(new Slot(a, "M", 0, 0, 4), second),
            List.of(first, new Slot(b, "M", 8, 0, 11))))
      assertThrows(
          IllegalArgumentException.class, () -> ShopCalendar.verify(shop, solution(slots, 12)));
    assertThrows(
        IllegalArgumentException.class,
        () -> ShopCalendar.verify(shop, solution(List.of(first, second), 11)));
  }

  @Test
  void calendarUsesLocalShiftAcrossClockChange() {
    var origin = Instant.parse("2026-03-08T05:00:00Z");
    var resource =
        new Factory.Resource("M", "WC", 2, null, List.of(new Factory.Shift(7, 60, 240)), 1);
    var ticket =
        new Factory.Ticket(
            UUID.randomUUID(),
            "OP",
            "KIT-A",
            UUID.randomUUID(),
            1,
            "X",
            2,
            origin,
            origin.plusSeconds(30000),
            true,
            "DRAFT",
            1,
            List.of(new Factory.Step(a, 1, "WC", 2, 2)));
    var input =
        ShopCalendar.freeze(
            origin,
            36000,
            ZoneId.of("America/New_York"),
            List.of(resource),
            List.of(),
            List.of(ticket));
    assertEquals(List.of(new Span(3600, 10800)), input.machines().getFirst().shifts());
  }
}
