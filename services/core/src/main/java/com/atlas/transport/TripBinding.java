package com.atlas.transport;

import com.atlas.transport.RouteValidation.*;
import java.util.*;

/** One packed load is collected at the depot before any delivery. */
final class TripBinding {
  record Manifest(UUID visitId, String destination, long grossG, long volumeMm3) {}

  static void verify(RouteTrip trip, List<Manifest> visits, List<String> destinations) {
    var waiting = new HashMap<UUID, Manifest>();
    for (var row : visits) require(waiting.put(row.visitId, row) == null);
    var loaded = new HashMap<UUID, Manifest>();
    var drops = new ArrayList<String>();
    long mass = 0, volume = 0;
    for (var stop : trip.visits()) {
      var id = UUID.fromString(stop.shipmentId());
      if ("PICKUP".equals(stop.kind())) {
        var entry = waiting.remove(id);
        require(entry != null && drops.isEmpty());
        loaded.put(id, entry);
        mass += entry.grossG;
        volume += entry.volumeMm3;
      } else {
        var entry = loaded.remove(id);
        require(
            "DROPOFF".equals(stop.kind())
                && entry != null
                && entry.destination.equals(stop.site())
                && waiting.isEmpty());
        if (drops.isEmpty() || !drops.getLast().equals(stop.site())) drops.add(stop.site());
        mass -= entry.grossG;
        volume -= entry.volumeMm3;
      }
      require(mass == stop.loadG() && volume == stop.loadMm3());
    }
    require(
        !drops.isEmpty() && waiting.isEmpty() && loaded.isEmpty() && drops.equals(destinations));
  }

  private static void require(boolean valid) {
    if (!valid) throw new IllegalArgumentException("route and cargo disagree");
  }
}
