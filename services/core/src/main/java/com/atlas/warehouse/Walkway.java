package com.atlas.warehouse;

import static org.springframework.http.HttpStatus.UNPROCESSABLE_ENTITY;

import java.util.*;
import org.springframework.web.server.ResponseStatusException;

final class Walkway {
  record Point(int x, int z) {}

  record Aisle(int x, int z, int right, int front) {
    boolean contains(Point p) {
      return p.x >= x && p.z >= z && p.x <= right && p.z <= front;
    }

    Point spine(Point p) {
      return right - x >= front - z
          ? new Point(p.x, (z + front) / 2)
          : new Point((x + right) / 2, p.z);
    }

    Point portal(Aisle b) {
      int lo = Math.max(x, b.x),
          hi = Math.min(right, b.right),
          back = Math.max(z, b.z),
          end = Math.min(front, b.front);
      if ((lo == hi && back < end) || (back == end && lo < hi))
        return new Point((lo + hi) / 2, (back + end) / 2);
      return null;
    }
  }

  record Edge(int a, int b, int aisle) {}

  record PickTask(UUID id, int node, long massG, long volumeMm3) {}

  record Graph(
      List<Aisle> aisles,
      List<Point> nodes,
      List<Edge> edges,
      int depot,
      List<PickTask> tasks,
      long maxMassG,
      long maxVolumeMm3,
      int seed,
      int timeLimitMs) {}

  record Stop(UUID id, int x, int z, int width, int depth) {}

  record Load(UUID movementId, UUID locationId, long massG, long volumeMm3) {}

  private final List<Aisle> aisles;
  private final Map<Point, Integer> ids = new LinkedHashMap<>();
  private final Set<Edge> edges = new LinkedHashSet<>();
  private final List<SortedSet<Point>> spines = new ArrayList<>();

  private static void require(boolean ok) {
    if (!ok)
      throw new ResponseStatusException(
          UNPROCESSABLE_ENTITY, "Confira corredores, acesso e limites da onda.");
  }

  private int index(Point p) {
    return ids.computeIfAbsent(p, k -> ids.size());
  }

  private void connect(int aisle, Point first, Point last) {
    if (first.equals(last)) return;
    int a = index(first), b = index(last);
    edges.add(new Edge(Math.min(a, b), Math.max(a, b), aisle));
    require(ids.size() <= 2048 && edges.size() <= 4096);
  }

  private void add(int aisle, Point portal) {
    Point middle = aisles.get(aisle).spine(portal);
    spines.get(aisle).add(middle);
    connect(aisle, portal, middle);
  }

  Walkway(List<Aisle> aisles) {
    require(!aisles.isEmpty() && aisles.size() <= 512);
    this.aisles = List.copyOf(aisles);
    for (int i = 0; i < aisles.size(); i++) {
      spines.add(new TreeSet<>(Comparator.comparingInt(Point::x).thenComparingInt(Point::z)));
      for (int j = 0; j < i; j++) {
        Point portal = aisles.get(i).portal(aisles.get(j));
        if (portal != null) {
          add(i, portal);
          add(j, portal);
        }
      }
    }
  }

  private int access(Stop s) {
    int best = 601, which = -1;
    Point target = null;
    int x = s.x + s.width / 2, z = s.z + s.depth / 2;
    for (int i = 0; i < aisles.size(); i++) {
      Aisle a = aisles.get(i);
      int gap;
      if (x >= a.x && x <= a.right) {
        gap = Math.max(a.z - s.z - s.depth, s.z - a.front);
      } else if (z >= a.z && z <= a.front) {
        gap = Math.max(a.x - s.x - s.width, s.x - a.right);
      } else continue;
      if (gap < 0 || gap >= best) continue;
      best = gap;
      which = i;
      target = a.spine(new Point(Math.clamp(x, a.x, a.right), Math.clamp(z, a.z, a.front)));
    }
    require(which >= 0 && target != null);
    spines.get(which).add(target);
    return index(target);
  }

  Graph build(Stop depot, Map<UUID, Stop> stops, List<Load> loads, long mass, long volume) {
    int origin = access(depot);
    List<PickTask> picks = new ArrayList<>();
    for (var load : loads) {
      var stop = stops.get(load.locationId);
      require(stop != null);
      picks.add(new PickTask(load.movementId, access(stop), load.massG, load.volumeMm3));
    }
    for (int i = 0; i < spines.size(); i++) {
      Point previous = null;
      for (Point p : spines.get(i)) {
        if (previous != null) connect(i, previous, p);
        previous = p;
      }
    }
    require(ids.size() <= 2048 && edges.size() <= 4096);
    return new Graph(
        aisles,
        new ArrayList<>(ids.keySet()),
        List.copyOf(edges),
        origin,
        picks,
        mass,
        volume,
        42,
        5000);
  }
}
