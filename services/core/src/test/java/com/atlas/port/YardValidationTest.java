package com.atlas.port;

import static org.junit.jupiter.api.Assertions.*;

import com.atlas.port.YardValidation.*;
import java.util.List;
import org.junit.jupiter.api.Test;

class YardValidationTest {
  final Block block = new Block("A20", 2, 2, 3, 20, 30000000, 2896);

  @Test
  void acceptsValidStoreRehandleAndRetrieve() {
    var base = new Position("A20", 1, 1, 1);
    var top = new Position("A20", 1, 1, 2);
    var side = new Position("A20", 1, 2, 1);
    var input =
        new YardInput(
            List.of(block),
            List.of(
                new Unit("CX-1", 20, 2591, 10000000, base),
                new Unit("CX-2", 20, 2591, 10000000, top)),
            List.of(new Task("RETRIEVE", "CX-1")),
            1000);
    var moves =
        List.of(new Move("REHANDLE", "CX-2", top, side), new Move("RETRIEVE", "CX-1", base, null));
    var score = new YardScore(2, 1, 1);
    var plan =
        new YardPlan(
            "ALG-07-YARD",
            1,
            "a".repeat(64),
            5,
            1000,
            "FEASIBLE",
            "FIRST_AVAILABLE",
            null,
            moves,
            score,
            moves,
            score,
            List.of());
    assertDoesNotThrow(() -> YardValidation.verify(input, plan));
  }

  @Test
  void rejectsFloatingOrBlockedRemoval() {
    var base = new Position("A20", 1, 1, 1);
    var top = new Position("A20", 1, 1, 2);
    var floating = new Position("A20", 2, 2, 2);
    var input =
        new YardInput(
            List.of(block),
            List.of(
                new Unit("CX-1", 20, 2591, 10000000, base),
                new Unit("CX-2", 20, 2591, 10000000, top)),
            List.of(new Task("RETRIEVE", "CX-1")),
            1000);
    assertThrows(
        IllegalArgumentException.class,
        () -> YardValidation.replay(input, List.of(new Move("RETRIEVE", "CX-1", base, null))));
    assertThrows(
        IllegalArgumentException.class,
        () ->
            YardValidation.replay(
                input,
                List.of(
                    new Move("REHANDLE", "CX-2", top, floating),
                    new Move("RETRIEVE", "CX-1", base, null))));
  }
}
