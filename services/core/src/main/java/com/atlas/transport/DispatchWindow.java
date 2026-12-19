package com.atlas.transport;

import java.time.Instant;
import java.util.List;

/** Dispatch is a single handoff. Every dock and the trip must be open at that instant. */
record DispatchWindow(Instant startsAt, Instant endsAt) {
  boolean feasible() {
    return startsAt.isBefore(endsAt);
  }

  DispatchWindow intersect(DispatchWindow other) {
    return new DispatchWindow(
        startsAt.isAfter(other.startsAt) ? startsAt : other.startsAt,
        endsAt.isBefore(other.endsAt) ? endsAt : other.endsAt);
  }

  static DispatchWindow common(List<DispatchWindow> docks) {
    return docks.stream()
        .reduce(DispatchWindow::intersect)
        .orElseThrow(() -> new IllegalArgumentException("missing collection"));
  }
}
