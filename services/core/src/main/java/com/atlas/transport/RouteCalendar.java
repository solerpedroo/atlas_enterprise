package com.atlas.transport;

import com.atlas.transport.RouteValidation.RouteWindow;
import java.time.*;
import java.time.temporal.ChronoUnit;
import java.util.*;

/** Bounds round inward for availability and outward for interruptions. */
record RouteCalendar(Instant origin) {
  static final int HORIZON = 31 * 86400;

  RouteCalendar {
    if (origin.getNano() != 0) throw new IllegalArgumentException("fractional origin");
  }

  static RouteCalendar at(Instant now) {
    return new RouteCalendar(
        now.truncatedTo(ChronoUnit.SECONDS).plusSeconds(now.getNano() == 0 ? 0 : 1));
  }

  private int second(Instant instant, boolean up) {
    long delta =
        instant.getEpochSecond()
            - origin.getEpochSecond()
            + (up && instant.getNano() > 0 ? 1L : 0L);
    return (int) Math.clamp(delta, 0L, HORIZON);
  }

  private RouteWindow bounded(Instant start, Instant end, boolean interruption) {
    int a = second(start, !interruption), b = second(end, interruption);
    if (a >= b) throw new IllegalArgumentException("empty planning interval");
    return new RouteWindow(a, b);
  }

  RouteWindow available(Instant start, Instant end) {
    return bounded(start, end, false);
  }

  RouteWindow delivery(
      LocalDate day, String weekdays, LocalTime opens, LocalTime closes, String zone) {
    if (!weekdays.contains(Integer.toString(day.getDayOfWeek().getValue())))
      throw new IllegalArgumentException("non-working day");
    var id = ZoneId.of(zone);
    var start = day.atTime(opens);
    var finish = day.atTime(closes);
    if (id.getRules().getValidOffsets(start).size() != 1
        || id.getRules().getValidOffsets(finish).size() != 1)
      throw new IllegalArgumentException("ambiguous or nonexistent local time");
    return available(start.atZone(id).toInstant(), finish.atZone(id).toInstant());
  }

  record Block(Instant startsAt, Instant endsAt) {}

  List<RouteWindow> blocks(RouteWindow shift, List<Block> input) {
    var windows = new ArrayList<RouteWindow>();
    for (var b : input) {
      if (!b.startsAt.isBefore(b.endsAt)) throw new IllegalArgumentException("invalid block");
      if (!b.endsAt.isAfter(origin.plusSeconds(shift.startS()))
          || !b.startsAt.isBefore(origin.plusSeconds(shift.endS()))) continue;
      var w = bounded(b.startsAt, b.endsAt, true);
      windows.add(
          new RouteWindow(Math.max(w.startS(), shift.startS()), Math.min(w.endS(), shift.endS())));
    }
    windows.sort(Comparator.comparingInt(RouteWindow::startS));
    var merged = new ArrayList<RouteWindow>();
    for (var w : windows) {
      if (merged.isEmpty() || merged.getLast().endS() < w.startS()) merged.add(w);
      else {
        var last = merged.removeLast();
        merged.add(new RouteWindow(last.startS(), Math.max(last.endS(), w.endS())));
      }
    }
    if (merged.size() > 32) throw new IllegalArgumentException("too many interruptions");
    return List.copyOf(merged);
  }
}
