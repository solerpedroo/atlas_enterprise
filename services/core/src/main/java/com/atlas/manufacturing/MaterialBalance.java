package com.atlas.manufacturing;

import com.atlas.manufacturing.MaterialRuns.*;
import java.math.BigInteger;
import java.time.LocalDate;
import java.util.*;
import java.util.function.Function;
import java.util.stream.Collectors;

/** Reconcile the worker's sparse rows against the frozen statement snapshot in the Core. */
final class MaterialBalance {
  private MaterialBalance() {}

  record Lot(long free, int lastDay) {}

  record Demand(int day, long required, long scheduled) {}

  record Recipe(UUID id, int start, int yieldBps, Map<String, Integer> components) {}

  record Item(
      UUID productId,
      String sku,
      long safety,
      int leadDays,
      int minimum,
      int multiple,
      UUID offerId,
      List<Lot> lots,
      List<Demand> demand,
      List<Recipe> recipes) {}

  record Snapshot(LocalDate start, int horizon, int seed, int timeLimitMs, List<Item> items) {}

  private record Key(String sku, int day) {}

  private static void require(boolean valid) {
    if (!valid) throw new IllegalArgumentException("material snapshot mismatch");
  }

  static void verify(Snapshot input, Calculation result) {
    if (result.status().equals("UNKNOWN")) return;
    Map<String, Item> items =
        input.items.stream().collect(Collectors.toMap(Item::sku, Function.identity()));
    Map<Key, MaterialPeriod> rows = new HashMap<>();
    Map<Key, Long> gross = new HashMap<>(), arrivals = new HashMap<>();
    for (var m : input.items) {
      for (var d : m.demand) {
        var key = new Key(m.sku, d.day);
        gross.put(key, d.required);
        arrivals.put(key, d.scheduled);
      }
    }
    for (var row : result.periods()) {
      var item = items.get(row.sku());
      require(item != null && rows.put(new Key(row.sku(), row.day()), row) == null);
      if (row.net() == 0) {
        require(
            row.kind().equals("NONE")
                && row.releaseDay() == null
                && row.starts() == 0
                && row.planned() == 0
                && row.bomId() == null
                && row.warning() == null);
        continue;
      }
      int release = row.day() - item.leadDays;
      require(Objects.equals(row.releaseDay(), release));
      int start = Math.max(release, 0);
      boolean make = !item.recipes.isEmpty();
      require(row.kind().equals(make ? "MAKE" : "BUY"));
      var version =
          item.recipes.stream()
              .filter(b -> b.start <= start)
              .max(Comparator.comparingInt(Recipe::start));
      if (make && version.isEmpty()) {
        require(
            "NO_EFFECTIVE_BOM".equals(row.warning())
                && row.bomId() == null
                && row.planned() == 0
                && row.starts() == 0);
        continue;
      }
      require(Objects.equals(row.warning(), release < 0 ? "LEAD_TIME" : null));
      long target = Math.max(row.net(), item.minimum);
      require(
          row.planned() % item.multiple == 0
              && row.planned() >= target
              && row.planned() - item.multiple < target);
      if (!make) {
        require(row.bomId() == null && row.starts() == 0);
        continue;
      }
      var b = version.orElseThrow();
      BigInteger needed = BigInteger.valueOf(row.planned()).multiply(BigInteger.valueOf(10000));
      long starts =
          needed
              .add(BigInteger.valueOf(b.yieldBps - 1))
              .divide(BigInteger.valueOf(b.yieldBps))
              .longValueExact();
      require(b.id.equals(row.bomId()) && starts == row.starts());
      b.components.forEach(
          (sku, qty) -> {
            require(items.containsKey(sku));
            gross.merge(new Key(sku, start), Math.multiplyExact(starts, qty), Math::addExact);
          });
    }
    for (var m : input.items) {
      var lots = new TreeMap<Integer, Long>();
      m.lots.forEach(l -> lots.merge(l.lastDay, l.free, Math::addExact));
      long opening = lots.values().stream().reduce(0L, Math::addExact);
      for (int day = 0; day < input.horizon; day++) {
        var key = new Key(m.sku, day);
        long expired = lots.getOrDefault(day - 1, 0L);
        lots.remove(day - 1);
        long scheduled = arrivals.getOrDefault(key, 0L);
        long required = gross.getOrDefault(key, 0L);
        long available = Math.addExact(opening - expired, scheduled);
        long net = Math.max(0, Math.addExact(required, m.safety) - available);
        if (expired == 0 && scheduled == 0 && required == 0 && net == 0) continue;
        var row = rows.remove(key);
        require(
            row != null
                && row.gross() == required
                && row.opening() == opening
                && row.expired() == expired
                && row.net() == net
                && row.scheduled() == scheduled);
        lots.merge(input.horizon, Math.addExact(scheduled, row.planned()), Math::addExact);
        long balance = Math.addExact(available, row.planned()) - required;
        require(row.closing() == Math.max(balance, 0) && row.unmet() == Math.max(-balance, 0));
        long left = required;
        while (left > 0 && !lots.isEmpty()) {
          var lot = lots.pollFirstEntry();
          long taken = Math.min(left, lot.getValue());
          if (lot.getValue() > taken) lots.put(lot.getKey(), lot.getValue() - taken);
          left -= taken;
        }
        require(left == row.unmet());
        opening = row.closing();
      }
    }
    require(rows.isEmpty());
  }
}
