package com.atlas.transport;

import static org.junit.jupiter.api.Assertions.*;

import com.fasterxml.jackson.databind.*;
import com.fasterxml.jackson.databind.node.*;
import java.io.IOException;
import java.util.function.Consumer;
import org.junit.jupiter.api.Test;

class RouteValidationTest {
  private final ObjectMapper mapper =
      new ObjectMapper().enable(DeserializationFeature.FAIL_ON_MISSING_CREATOR_PROPERTIES);

  private JsonNode read() throws IOException {
    try (var in = getClass().getResourceAsStream("/transport/route-micro.json")) {
      return mapper.readTree(in);
    }
  }

  private void replay(JsonNode data) throws IOException {
    var input = mapper.treeToValue(data.path("input"), RouteValidation.RouteInput.class);
    var output = mapper.treeToValue(data.path("output"), RouteValidation.RouteOutput.class);
    RouteValidation.verify(input, output);
  }

  private void reject(String path, Consumer<ObjectNode> change) throws IOException {
    var data = read();
    change.accept((ObjectNode) data.at(path));
    assertThrows(IllegalArgumentException.class, () -> replay(data));
  }

  @Test
  void actualEngineOutput() throws IOException {
    var data = read();
    replay(data);
    assertEquals(53200, data.at("/output/solution/baseline/trips/0/meters").asInt());
    assertEquals(26600, data.at("/output/solution/baseline/trips/0/emptyMeters").asInt());
    assertTrue(data.at("/output/solution/solver/trips/0").isObject());
  }

  @Test
  void validateBothBaselineVersions() throws IOException {
    var data = read();
    ((ObjectNode) data.at("/output/solution")).put("version", 2);
    replay(data);
    reject("/output/solution", s -> s.put("version", 3));
    reject("/output/solution", s -> s.put("version", 0));
  }

  @Test
  void scheduleAndInventory() throws IOException {
    String trip = "/output/solution/baseline/trips/0";
    reject(trip, t -> t.put("driverId", "D2"));
    reject(trip, t -> t.put("costCents", 0));
    reject(trip, t -> t.put("waitS", 1 + t.path("waitS").intValue()));
    reject(trip, t -> t.put("emptyMeters", 0));
    reject(trip + "/visits/0", t -> t.put("kind", "DROPOFF"));
    reject(trip + "/visits/1", t -> t.put("loadG", 1));
    reject(trip + "/visits/1", t -> t.put("arrivalS", 1));
    reject("/input/problem/vehicles/0", v -> v.put("payloadG", 12999));
    reject(
        "/input/problem/vehicles/0",
        v -> v.putArray("unavailable").addObject().put("startS", 0).put("endS", 50000));
    reject("/input/problem/shipments/0", s -> s.putArray("eligibleVehicles"));
    reject("/input/problem/shipments/0/dropoff/window", w -> w.put("endS", 1));
  }

  @Test
  void geometryAndRanking() throws IOException {
    reject("/output/solution", s -> s.put("selected", "OR_TOOLS"));
    reject("/output/solution/solver", s -> s.put("objectiveScaled", 1));
    reject("/output/geometry/0", g -> g.put("seconds", 42));
    reject("/output", o -> o.putArray("geometry"));
    reject("/input", i -> i.putArray("closed").addArray().add("J3").add("DEST-01"));
  }
}
