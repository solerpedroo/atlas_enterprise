package com.atlas.simulation;

import static org.junit.jupiter.api.Assertions.*;

import com.atlas.simulation.SimulationValidation.*;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

class SimulationValidationTest {
  private SimSnapshot sampleSnap(Integer outageAt) {
    return new SimSnapshot(
        "S02",
        168,
        42,
        1,
        24,
        400,
        1,
        80,
        4,
        2,
        4,
        3,
        2,
        4.0,
        18.0,
        2000,
        500,
        300,
        1500,
        new SimIntervention(0, outageAt, 8, 0, 0, 100, 100, 0, false, false));
  }

  private SimResult validResult(double outageHour) {
    return new SimResult(
        "ALG-08",
        1,
        "S02",
        "a".repeat(64),
        42,
        10,
        "FEASIBLE",
        "b".repeat(64),
        2,
        false,
        List.of(
            new SimEvent(1, 0.0, "SIM-ORD-1", "DEMAND", "ORDER_CREATED", "CD-SP", Map.of()),
            new SimEvent(
                2,
                outageHour,
                "MAQ-01",
                "INTERVENTION",
                "MACHINE_OUTAGE_STARTED",
                "FAB-01",
                Map.of())),
        List.of(new SimCheckpoint(0.0, 1, "abc", 80, 1, 0, 0, 0, 0, 0, 0, 0, List.of())),
        new SimKpiSummary(95.0, 100.0, 6.0, 10.0, 40, 50.0, 1, 2.0, 40, 0, 100000, List.of()),
        new SimReplicaStats(
            1, List.of(42), 95.0, 95.0, 95.0, 95.0, 100000, 100000, 100000, 100000, 0.0, "note"),
        List.of(),
        new SimProposalSuggestion("ok", 0, 1, false, true),
        List.of("SimPy"));
  }

  @Test
  void acceptsValidCausalSimulation() {
    assertDoesNotThrow(() -> SimulationValidation.verify(sampleSnap(24), validResult(24.0)));
  }

  @Test
  void rejectsPrematureInterventionEvent() {
    assertThrows(
        IllegalArgumentException.class,
        () -> SimulationValidation.verify(sampleSnap(24), validResult(12.0)));
  }

  @Test
  void rejectsInfeasibleWithProposal() {
    var bad =
        new SimResult(
            "ALG-08",
            1,
            "S09",
            "a".repeat(64),
            42,
            1,
            "INFEASIBLE",
            "b".repeat(64),
            1,
            false,
            List.of(),
            List.of(new SimCheckpoint(0.0, 1, "abc", 0, 1, 0, 1, 0, 0, 0, 0, 0, List.of())),
            new SimKpiSummary(0, 0, 0, 0, 0, 0, 0, 0, 0, 4, 0, List.of()),
            new SimReplicaStats(1, List.of(42), 0, 0, 0, 0, 0, 0, 0, 0, 4, "note"),
            List.of("NO_CAPACITY"),
            new SimProposalSuggestion("bad", 4, 0, false, true),
            List.of());
    assertThrows(
        IllegalArgumentException.class, () -> SimulationValidation.verify(sampleSnap(null), bad));
  }
}
