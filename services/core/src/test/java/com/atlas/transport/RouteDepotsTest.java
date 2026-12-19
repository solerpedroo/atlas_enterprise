package com.atlas.transport;

import static org.junit.jupiter.api.Assertions.*;

import com.atlas.transport.RouteRuns.*;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.LocalDate;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;

class RouteDepotsTest {
  private final UUID factory = UUID.randomUUID(), warehouse = UUID.randomUUID();

  private RoutePair pair(UUID site) {
    return new RoutePair(site, UUID.randomUUID(), 1, UUID.randomUUID(), 2, UUID.randomUUID(), true);
  }

  private DeliveryWindow visit(UUID site) {
    return new DeliveryWindow(site, UUID.randomUUID(), 2, LocalDate.of(2026, 12, 21), 120, 300);
  }

  private RouteCommand command(List<RoutePair> pairs, List<DeliveryWindow> deliveries) {
    return new RouteCommand(
        Network.MICRO, factory, pairs, deliveries, List.of(), 1000, "Duas bases");
  }

  @Test
  void legacyCommandKeepsJournalShape() {
    var request = command(List.of(pair(null)), List.of(visit(null)));
    assertEquals(Set.of(factory), RouteRuns.depots(request));
    var json = new ObjectMapper().findAndRegisterModules().valueToTree(request);
    assertTrue(json.findValues("depotId").isEmpty());
  }

  @Test
  void comparesSitesIndependentlyOfSequenceAndCount() {
    var request =
        command(
            List.of(pair(warehouse), pair(null)),
            List.of(visit(factory), visit(warehouse), visit(warehouse)));
    assertEquals(Set.of(factory, warehouse), RouteRuns.depots(request));
  }

  @Test
  void rejectsMissingFleetMissingVisitsAndUnrelatedInitiator() {
    for (var request :
        List.of(
            command(List.of(pair(factory)), List.of(visit(factory), visit(warehouse))),
            command(List.of(pair(null), pair(warehouse)), List.of(visit(factory))),
            command(List.of(pair(warehouse)), List.of(visit(warehouse))))) {
      var failure = assertThrows(ResponseStatusException.class, () -> RouteRuns.depots(request));
      assertEquals(422, failure.getStatusCode().value());
    }
  }
}
