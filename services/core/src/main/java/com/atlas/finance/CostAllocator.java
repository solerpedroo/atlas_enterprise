package com.atlas.finance;

import java.math.BigDecimal;
import java.math.MathContext;
import java.math.RoundingMode;
import java.util.*;

/**
 * Deterministic cent-conserving cost allocator (FIN-02) using largest-remainder method. Guarantees
 * sum(allocatedCents) == totalCents with deterministic tie-breaking on targetRef.
 */
public final class CostAllocator {
  private CostAllocator() {}

  public record FinAllocationTarget(String targetRef, long weight) {}

  public record FinAllocationSlice(String targetRef, long weight, long allocatedCents, int seq) {}

  public static List<FinAllocationSlice> allocate(
      long totalCents, List<FinAllocationTarget> targets) {
    if (targets == null || targets.isEmpty())
      throw new IllegalArgumentException("allocation targets must not be empty");
    long totalWeight = 0;
    for (var t : targets) {
      if (t.targetRef() == null || t.targetRef().isBlank())
        throw new IllegalArgumentException("blank targetRef");
      if (t.weight() <= 0) throw new IllegalArgumentException("allocation weight must be positive");
      totalWeight = Math.addExact(totalWeight, t.weight());
    }
    long sign = totalCents < 0 ? -1L : 1L;
    long absTotal = Math.abs(totalCents);

    record Bucket(int index, String ref, long weight, long floorVal, BigDecimal frac) {}
    List<Bucket> buckets = new ArrayList<>(targets.size());
    BigDecimal denom = BigDecimal.valueOf(totalWeight);
    long sumFloor = 0;
    for (int i = 0; i < targets.size(); i++) {
      var t = targets.get(i);
      BigDecimal exact =
          BigDecimal.valueOf(absTotal)
              .multiply(BigDecimal.valueOf(t.weight()))
              .divide(denom, new MathContext(24, RoundingMode.HALF_EVEN));
      long fl = exact.setScale(0, RoundingMode.FLOOR).longValueExact();
      BigDecimal frac = exact.subtract(BigDecimal.valueOf(fl));
      sumFloor += fl;
      buckets.add(new Bucket(i, t.targetRef(), t.weight(), fl, frac));
    }
    long remainder = absTotal - sumFloor;
    long[] allocated = new long[targets.size()];
    for (var b : buckets) allocated[b.index()] = b.floorVal();

    // Distribute residual cents deterministically by largest fractional remainder, tie-break by
    // targetRef then index.
    List<Bucket> sorted = new ArrayList<>(buckets);
    sorted.sort(
        Comparator.comparing(Bucket::frac)
            .reversed()
            .thenComparing(Bucket::ref)
            .thenComparingInt(Bucket::index));
    for (int i = 0; i < remainder; i++) {
      allocated[sorted.get(i).index()] += 1L;
    }

    List<FinAllocationSlice> out = new ArrayList<>(targets.size());
    long checkSum = 0;
    for (int i = 0; i < targets.size(); i++) {
      var t = targets.get(i);
      long cents = sign * allocated[i];
      checkSum += cents;
      out.add(new FinAllocationSlice(t.targetRef(), t.weight(), cents, i + 1));
    }
    if (checkSum != totalCents)
      throw new IllegalStateException("cent conservation invariant broken");
    return out;
  }
}
