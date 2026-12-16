package com.atlas.warehouse;

import static org.junit.jupiter.api.Assertions.*;

import com.atlas.warehouse.PickValidation.*;
import com.atlas.warehouse.Walkway.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;

class WalkwayTest {
  private final UUID id = UUID.randomUUID(), location = UUID.randomUUID();
  private final Stop staging = new Stop(UUID.randomUUID(), 1000, 3000, 1000, 1000);
  private final List<Aisle> aisles =
      List.of(
          new Aisle(0, 0, 1000, 3000),
          new Aisle(1000, 0, 5000, 1000),
          new Aisle(1000, 2000, 5000, 3000));

  private Graph build(Stop target) {
    return new Walkway(aisles)
        .build(
            staging, Map.of(location, target), List.of(new Load(id, location, 25, 60)), 100, 100);
  }

  @Test
  void aisleSpinesMeetAtSharedSidesOnly() {
    var g = build(new Stop(location, 4000, 1000, 1000, 900));
    List<Point> points =
        List.of(
            new Point(1500, 2500),
            new Point(1000, 2500),
            new Point(500, 2500),
            new Point(500, 500),
            new Point(1000, 500),
            new Point(4500, 500));
    var path = new ArrayList<>(points.stream().map(g.nodes()::indexOf).toList());
    path.addAll(new ArrayList<>(path.subList(0, path.size() - 1).reversed()));
    var check = new PickValidation(g);
    var tour = new Tour(List.of(id), path, 14000, 25, 60);
    var plan = new PickPlan(List.of(tour), List.of(), 14000);
    check.validate(plan, true);
    path.remove(2);
    assertThrows(IllegalArgumentException.class, () -> check.validate(plan, false));
  }

  @Test
  void refuseUnreachableShelf() {
    assertThrows(
        ResponseStatusException.class, () -> build(new Stop(location, 6000, 5000, 1000, 1000)));
  }

  @Test
  void rejectForgedCapacityAndDistance() {
    var g = build(new Stop(location, 1000, 1000, 1000, 900));
    var v = new PickValidation(g);
    assertThrows(
        IllegalArgumentException.class,
        () -> v.validate(new PickPlan(List.of(), List.of(new Omission(id, "CAPACITY")), 0), false));
    assertThrows(
        IllegalArgumentException.class,
        () ->
            v.validate(
                new PickPlan(List.of(), List.of(new Omission(id, "UNREACHABLE")), 0), false));
  }
}
