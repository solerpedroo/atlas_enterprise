package com.atlas.transport;

import static org.junit.jupiter.api.Assertions.*;

import com.atlas.transport.RouteCalendar.Block;
import com.atlas.transport.RouteValidation.RouteWindow;
import java.time.*;
import java.util.List;
import org.junit.jupiter.api.Test;

class RouteCalendarTest {
  private final Instant t = Instant.parse("2026-12-14T00:00:00Z");
  private final RouteCalendar cal = RouteCalendar.at(t);

  @Test
  void conservativeRounding() {
    assertEquals(t.plusSeconds(1), RouteCalendar.at(t.plusMillis(5)).origin());
    var shift = cal.available(t.plusMillis(1), t.plusMillis(10099));
    assertEquals(new RouteWindow(1, 10), shift);
    assertEquals(
        List.of(new RouteWindow(1, 7), new RouteWindow(8, 10)),
        cal.blocks(
            shift,
            List.of(
                new Block(t.plusMillis(3499), t.plusMillis(6400)),
                    new Block(t.minusSeconds(1), t.plusMillis(3001)),
                new Block(t.plusMillis(8200), t.plusSeconds(20)),
                    new Block(t.plusSeconds(10), t.plusSeconds(12)))));
    assertThrows(
        IllegalArgumentException.class, () -> cal.available(t.plusMillis(1), t.plusMillis(999)));
    assertThrows(
        IllegalArgumentException.class,
        () ->
            cal.available(
                t.plusSeconds(RouteCalendar.HORIZON), t.plusSeconds(RouteCalendar.HORIZON + 20)));
  }

  @Test
  void localHours() {
    var day = LocalDate.parse("2026-12-14");
    assertEquals(
        new RouteWindow(39600, 75600),
        cal.delivery(day, "12345", LocalTime.of(8, 0), LocalTime.of(18, 0), "America/Sao_Paulo"));
    assertThrows(
        IllegalArgumentException.class,
        () -> cal.delivery(day, "67", LocalTime.NOON, LocalTime.of(18, 0), "UTC"));
    var spring = RouteCalendar.at(Instant.parse("2026-03-08T00:00:00Z"));
    assertThrows(
        IllegalArgumentException.class,
        () ->
            spring.delivery(
                LocalDate.parse("2026-03-08"),
                "7",
                LocalTime.of(2, 30),
                LocalTime.NOON,
                "America/New_York"));
  }
}
