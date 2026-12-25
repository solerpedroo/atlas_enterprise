package com.atlas.finance;

import static org.junit.jupiter.api.Assertions.*;

import com.atlas.finance.CostAllocator.*;
import java.util.*;
import org.junit.jupiter.api.Test;

class CostAllocatorTest {
  @Test
  void kitaBaseCostConservesExactCentsAndSplitsHomogeneously() {
    // Contract section 6.2: 40 COMP-A * R$5 (20,000c) + 20 COMP-B * R$10 (20,000c) + R$100
    // conversion (10,000c) = R$500 (50,000c)
    long materialCents = 40L * 500L + 20L * 1000L;
    long conversionCents = 10_000L;
    long baseTotalCents = materialCents + conversionCents;
    assertEquals(40_000L, materialCents);
    assertEquals(50_000L, baseTotalCents);

    var slices =
        CostAllocator.allocate(
            baseTotalCents,
            List.of(
                new FinAllocationTarget("ORD-DOM-12", 12),
                new FinAllocationTarget("ORD-EXP-08", 8)));
    assertEquals(2, slices.size());
    assertEquals(30_000L, slices.get(0).allocatedCents()); // 12 kits * R$25
    assertEquals(20_000L, slices.get(1).allocatedCents()); // 8 kits * R$25
    assertEquals(
        baseTotalCents, slices.stream().mapToLong(FinAllocationSlice::allocatedCents).sum());
  }

  @Test
  void primeRemainderSplitIsDeterministicAndConservesCents() {
    var targets =
        List.of(
            new FinAllocationTarget("A", 1),
            new FinAllocationTarget("B", 1),
            new FinAllocationTarget("C", 1));
    var r1 = CostAllocator.allocate(100, targets);
    var r2 = CostAllocator.allocate(100, targets);
    assertEquals(r1, r2);
    assertEquals(100, r1.stream().mapToLong(FinAllocationSlice::allocatedCents).sum());
    assertEquals(34, r1.get(0).allocatedCents());
    assertEquals(33, r1.get(1).allocatedCents());
    assertEquals(33, r1.get(2).allocatedCents());
  }

  @Test
  void propertyCentConservationAcross500SeededRandomCases() {
    Random rng = new Random(42L);
    for (int trial = 0; trial < 500; trial++) {
      long total = rng.nextLong(-500_000, 1_000_000);
      int n = rng.nextInt(1, 15);
      List<FinAllocationTarget> targets = new ArrayList<>();
      for (int i = 0; i < n; i++) {
        targets.add(new FinAllocationTarget("T-" + i, rng.nextLong(1, 10_000)));
      }
      var res = CostAllocator.allocate(total, targets);
      long sum = res.stream().mapToLong(FinAllocationSlice::allocatedCents).sum();
      assertEquals(total, sum, "trial " + trial);
      // Determinism check
      assertEquals(res, CostAllocator.allocate(total, targets));
    }
  }

  @Test
  void rejectsInvalidWeightsOrEmptyTargets() {
    assertThrows(IllegalArgumentException.class, () -> CostAllocator.allocate(100, List.of()));
    assertThrows(
        IllegalArgumentException.class,
        () -> CostAllocator.allocate(100, List.of(new FinAllocationTarget("X", 0))));
  }
}
