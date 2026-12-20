package com.atlas.transport;

import static com.atlas.transport.RouteValidation.*;

import java.time.*;
import java.util.*;

/** Preserve the validated unloading order. The rescue already holds the parcels. */
final class RecoveryRoute {
  private RecoveryRoute() {}

  record Duty(
      Instant origin,
      String vehicle,
      String base,
      String meeting,
      Instant departedAt,
      int accessMeters,
      Instant until,
      int packages,
      long fixedCents,
      long kmCents,
      long hourCents) {}

  record Remaining(int seq, UUID visitId, String site, int packages, RouteWindow receiving) {}

  record RecoveryLeg(
      int seq, RoadPath path, int packages, Instant arrivalAt, Instant serviceAt, Instant endsAt) {}

  record RecoveryPlan(
      Instant departure,
      List<RecoveryLeg> stops,
      RoadPath back,
      Instant finish,
      long meters,
      long missionMeters,
      long missionSeconds,
      long costCents) {}

  private static void require(boolean valid) {
    if (!valid) throw new IllegalArgumentException("infeasible recovery");
  }

  private static RoadPath path(RouteInput data, String from, String to) {
    return RescuePath.access(data, from, to).orElseThrow(IllegalArgumentException::new);
  }

  static RecoveryPlan calculate(
      RouteInput data, Duty duty, Instant departure, List<Remaining> pending) {
    require(
        !pending.isEmpty()
            && pending.size() <= 64
            && departure.isAfter(duty.departedAt)
            && departure.isBefore(duty.until));
    var original =
        data.problem().vehicles().stream()
            .filter(v -> v.id().equals(duty.vehicle) && v.depot().equals(duty.base))
            .findFirst()
            .orElseThrow(IllegalArgumentException::new);
    var shipments = new HashMap<String, RouteStop>();
    for (var s : data.problem().shipments()) shipments.put(s.id(), s.dropoff());
    var cursor = departure;
    var location = duty.meeting;
    var stops = new ArrayList<RecoveryLeg>();
    long meters = 0;
    int last = 0, count = 0;
    for (var p : pending) {
      var stop = shipments.remove(p.visitId.toString());
      require(
          stop != null
              && stop.site().equals(p.site)
              && p.seq > last
              && p.packages > 0
              && stop.serviceS() > 0);
      var leg = path(data, location, p.site);
      var arrival = cursor.plusSeconds(leg.seconds());
      var opens = duty.origin.plusSeconds(Math.max(stop.window().startS(), p.receiving.startS()));
      var closes = duty.origin.plusSeconds(Math.min(stop.window().endS(), p.receiving.endS()));
      var service = arrival.isAfter(opens) ? arrival : opens;
      cursor = service.plusSeconds(stop.serviceS());
      require(!cursor.isAfter(closes));
      stops.add(new RecoveryLeg(p.seq, leg, p.packages, arrival, service, cursor));
      last = p.seq;
      count += p.packages;
      location = p.site;
      meters += leg.meters();
    }
    RoadPath back = null;
    if (original.returnToDepot()) {
      back = path(data, location, duty.base);
      cursor = cursor.plusSeconds(back.seconds());
      meters += back.meters();
    }
    long total = duty.accessMeters + meters;
    long seconds = Duration.between(duty.departedAt, cursor).toSeconds();
    if (duty.departedAt.plusSeconds(seconds).isBefore(cursor)) seconds++;
    require(
        count == duty.packages
            && !cursor.isAfter(duty.until)
            && total <= 2000000
            && seconds <= 86400);
    long cents =
        duty.fixedCents
            + (duty.kmCents * total + 999) / 1000
            + (duty.hourCents * seconds + 3599) / 3600;
    return new RecoveryPlan(
        departure, List.copyOf(stops), back, cursor, meters, total, seconds, cents);
  }
}
