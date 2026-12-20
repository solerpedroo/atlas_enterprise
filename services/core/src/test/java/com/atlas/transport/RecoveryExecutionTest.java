package com.atlas.transport;

import static com.atlas.transport.RecoveryExecution.*;
import static org.junit.jupiter.api.Assertions.*;

import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;

class RecoveryExecutionTest {
  private static final UUID PLAN = UUID.randomUUID();
  private static final String LABEL = "ATLAS-HU-" + UUID.randomUUID() + "-V3";

  private static void check(Step action, Integer seq, String proof, String... labels) {
    validate(new RecoveryAction(PLAN, 1, action, seq, "Conferência", proof, List.of(labels)));
  }

  @Test
  void acceptsOnlyCorrectPayloadForEachStep() {
    check(Step.DEPART, null, null);
    check(Step.ARRIVE, 2, null);
    check(Step.SERVICE, 2, null);
    check(Step.DELIVER, 2, "POD-TEST", LABEL);
    check(Step.COMPLETE, null, null);
  }

  @Test
  void refusesPhantomStopOrReceipt() {
    assertThrows(ResponseStatusException.class, () -> check(Step.DEPART, 2, null));
    assertThrows(ResponseStatusException.class, () -> check(Step.COMPLETE, 2, null));
    assertThrows(ResponseStatusException.class, () -> check(Step.SERVICE, null, null));
    assertThrows(ResponseStatusException.class, () -> check(Step.ARRIVE, 2, "POD-TEST"));
    assertThrows(ResponseStatusException.class, () -> check(Step.SERVICE, 2, null, LABEL));
  }

  @Test
  void refusalNeedsStopAndCannotCarryReceiptOrLabels() {
    check(Step.REFUSED, 2, null);
    assertThrows(ResponseStatusException.class, () -> check(Step.REFUSED, null, null));
    assertThrows(ResponseStatusException.class, () -> check(Step.REFUSED, 2, "POD-TEST"));
    assertThrows(ResponseStatusException.class, () -> check(Step.REFUSED, 2, null, LABEL));
  }

  @Test
  void deliveryRequiresUniqueLabelsAndReceipt() {
    assertThrows(ResponseStatusException.class, () -> check(Step.DELIVER, 2, null, LABEL));
    assertThrows(ResponseStatusException.class, () -> check(Step.DELIVER, 2, "POD-TEST"));
    assertThrows(
        ResponseStatusException.class, () -> check(Step.DELIVER, 2, "POD-TEST", LABEL, LABEL));
  }
}
