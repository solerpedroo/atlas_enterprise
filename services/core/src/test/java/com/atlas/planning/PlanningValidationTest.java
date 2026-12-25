package com.atlas.planning;

import static org.junit.jupiter.api.Assertions.*;

import com.atlas.planning.PlanningValidation.*;
import java.util.List;
import org.junit.jupiter.api.Test;

class PlanningValidationTest {
  private PlanSnapshot sampleSnapshot() {
    return new PlanSnapshot(
        10,
        0,
        3,
        42,
        5000,
        List.of(new PlanSupply("FAB-01", "COMP-A", 10, 1000)),
        List.of(new PlanSupplierOffer("FORN-01", "FAB-01", "COMP-A", 1, 5, 5, 50, 1000)),
        List.of(new PlanBomEdge("KIT-A", "COMP-A", 2)),
        List.of(new PlanMachine("FAB-01", "KIT-A", 30, 240, 500, List.of())),
        List.of(new PlanLane("L-1", "FAB-01", "CD-SP", "ROAD", 1, 10, 300, false)),
        List.of(
            new PlanDemand(
                "ORD-1", "CD-SP", "KIT-A", 6, 5, 5, "DOMESTIC", false, true, 5000, 50000)),
        List.of());
  }

  private PlanAlternative validAlternative(String name) {
    return new PlanAlternative(
        name,
        "FEASIBLE",
        1,
        List.of(new PlanPurchase("FORN-01", "FAB-01", "COMP-A", 5, 0, 1, 5000)),
        List.of(new PlanProduction("FAB-01", "KIT-A", 1, 6, 180, 3000)),
        List.of(new PlanTransfer("L-1", "FAB-01", "CD-SP", "KIT-A", 1, 2, 6, 1800)),
        List.of(new PlanAllocation("ORD-1", "CD-SP", "KIT-A", 6, 0, 2, 0, false)),
        List.of(),
        new PlanScore(0, 0, 0, 5000, 3000, 1800, 0, 0, 9800, 0, 100.0),
        List.of("ok"));
  }

  @Test
  void acceptsValidFeasiblePlan() {
    var snap = sampleSnapshot();
    var base = validAlternative("BASELINE_GREEDY");
    var prop = validAlternative("DECOMPOSED_CPSAT");
    var res =
        new PlanResult(
            "ALG-09",
            1,
            "a".repeat(64),
            42,
            12,
            5000,
            "FEASIBLE",
            "DECOMPOSED_CPSAT",
            null,
            "Decomposição coordenada por horizonte (até 3 passes); sem garantia de ótimo global",
            prop,
            base,
            List.of());
    assertDoesNotThrow(() -> PlanningValidation.verify(snap, res));
  }

  @Test
  void rejectsBomComponentShortage() {
    var snap = sampleSnapshot();
    var bad =
        new PlanAlternative(
            "DECOMPOSED_CPSAT",
            "FEASIBLE",
            1,
            List.of(),
            List.of(new PlanProduction("FAB-01", "KIT-A", 1, 6, 180, 3000)),
            List.of(new PlanTransfer("L-1", "FAB-01", "CD-SP", "KIT-A", 1, 2, 6, 1800)),
            List.of(new PlanAllocation("ORD-1", "CD-SP", "KIT-A", 6, 0, 2, 0, false)),
            List.of(),
            new PlanScore(0, 0, 0, 0, 3000, 1800, 0, 0, 4800, 0, 100.0),
            List.of());
    assertThrows(
        IllegalArgumentException.class, () -> PlanningValidation.verifyAlternative(snap, bad));
  }

  @Test
  void rejectsProposalWorseThanFeasibleBaseline() {
    var snap = sampleSnapshot();
    var base = validAlternative("BASELINE_GREEDY");
    var worse =
        new PlanAlternative(
            "DECOMPOSED_CPSAT",
            "FEASIBLE",
            1,
            List.of(new PlanPurchase("FORN-01", "FAB-01", "COMP-A", 10, 0, 1, 10000)),
            List.of(new PlanProduction("FAB-01", "KIT-A", 1, 6, 180, 3000)),
            List.of(new PlanTransfer("L-1", "FAB-01", "CD-SP", "KIT-A", 1, 2, 6, 1800)),
            List.of(new PlanAllocation("ORD-1", "CD-SP", "KIT-A", 6, 0, 2, 0, false)),
            List.of(),
            new PlanScore(0, 0, 0, 10000, 3000, 1800, 0, 0, 14800, 0, 100.0),
            List.of());
    var res =
        new PlanResult(
            "ALG-09",
            1,
            "a".repeat(64),
            42,
            15,
            5000,
            "FEASIBLE",
            "DECOMPOSED_CPSAT",
            null,
            "notice",
            worse,
            base,
            List.of());
    assertThrows(IllegalArgumentException.class, () -> PlanningValidation.verify(snap, res));
  }
}
