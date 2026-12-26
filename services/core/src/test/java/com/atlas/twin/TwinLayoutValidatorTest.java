package com.atlas.twin;

import static org.junit.jupiter.api.Assertions.*;

import com.atlas.twin.TwinLayoutValidator.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import org.junit.jupiter.api.Test;

class TwinLayoutValidatorTest {

  private static TwinEntityDef entity(
      String id,
      double x,
      double y,
      double z,
      double w,
      double h,
      double d,
      List<Double> quat,
      String parentId,
      boolean solid) {
    return new TwinEntityDef(
        id,
        new TwinDomainRef("MACHINE", UUID.nameUUIDFromBytes(id.getBytes(StandardCharsets.UTF_8))),
        "robot-6axis",
        "1.0.0",
        parentId,
        "OPERATIONAL",
        new TwinPoseV2(List.of(x, y, z), quat),
        List.of(w, h, d),
        "IDLE",
        "STATIC",
        solid,
        Map.of());
  }

  @Test
  void acceptsValidLayoutWithConnectedNavGraph() {
    var bounds = new TwinBoundsDef(40, 30, 10);
    var e1 = entity("M-01", -6, 0, 0, 3, 2.5, 2.5, List.of(0d, 0d, 0d, 1d), null, true);
    var e2 = entity("M-02", 6, 0, 0, 3, 2.5, 2.5, List.of(0d, 0d, 0d, 1d), null, true);
    var nav =
        new TwinNavGraph(
            List.of(
                new TwinNavNode("N1", -10, 0, 6, List.of("AMR")),
                new TwinNavNode("N2", 10, 0, 6, List.of("AMR"))),
            List.of(new TwinNavEdge("E1", "N1", "N2", 2.4, 1.5, true, 1)));
    var report = TwinLayoutValidator.validateLayout(bounds, List.of(e1, e2), List.of(), nav);
    assertTrue(report.valid(), () -> "Expected valid report: " + report.hardViolations());
    assertTrue(report.hardViolations().isEmpty());
  }

  @Test
  void detectsCollisionHierarchyCycleAndDisconnectedGraph() {
    var bounds = new TwinBoundsDef(20, 20, 8);
    // Overlapping M-01 and M-02
    var e1 = entity("M-01", 0, 0, 0, 4, 2, 4, List.of(0d, 0d, 0d, 1d), "M-02", true);
    var e2 = entity("M-02", 1.5, 0, 0, 4, 2, 4, List.of(0d, 0d, 0d, 1d), "M-01", true);
    // Non-overlapping in 2D unless rotated? Add another pair overlapping cleanly without parentage
    var e3 = entity("R-01", -5, 0, -5, 3, 2, 3, List.of(0d, 0d, 0d, 1d), null, true);
    var e4 = entity("R-02", -4, 0, -5, 3, 2, 3, List.of(0d, 0d, 0d, 1d), null, true);
    var zone = new TwinZoneDef("Z1", "Zona Proibida", "INTERDICTED", 4, 9, 4, 9, 4);
    var e5 = entity("R-03", 6, 0, 6, 2, 2, 2, List.of(0d, 0d, 0d, 1d), null, true);
    var nav =
        new TwinNavGraph(
            List.of(
                new TwinNavNode("N1", -8, 0, 0, List.of("AMR")),
                new TwinNavNode("N2", 8, 0, 0, List.of("AMR")),
                new TwinNavNode("N3", 0, 0, 8, List.of("AMR"))),
            List.of(new TwinNavEdge("E1", "N1", "N2", 2.0, 1.5, true, 1)));

    var report =
        TwinLayoutValidator.validateLayout(bounds, List.of(e1, e2, e3, e4, e5), List.of(zone), nav);
    assertFalse(report.valid());
    Set<String> codes = new HashSet<>();
    report.hardViolations().forEach(v -> codes.add(v.code()));
    assertTrue(codes.contains("HIERARCHY_CYCLE"));
    assertTrue(codes.contains("ENTITY_COLLISION"));
    assertTrue(codes.contains("INTERDICTED_ZONE_VIOLATION"));
    assertTrue(codes.contains("DISCONNECTED_NAV_NODE"));
  }

  @Test
  void rejectsOutOfBoundsAndInvalidQuaternion() {
    var bounds = new TwinBoundsDef(10, 10, 5);
    var bad = entity("BAD", 9.5, 0, 0, 2, 2, 2, List.of(0d, 0d, 0d, 2d), null, true);
    var report = TwinLayoutValidator.validateLayout(bounds, List.of(bad), List.of(), null);
    assertFalse(report.valid());
    Set<String> codes = new HashSet<>();
    report.hardViolations().forEach(v -> codes.add(v.code()));
    assertTrue(codes.contains("OUT_OF_BOUNDS"));
    assertTrue(codes.contains("INVALID_QUATERNION"));
  }

  @Test
  void validatesGlbMagicBytesAndRejectsMaliciousAssetUpload() {
    // Minimal valid GLB header (version 2)
    byte[] glb = new byte[] {'g', 'l', 'T', 'F', 2, 0, 0, 0, 12, 0, 0, 0};
    var ok = TwinLayoutValidator.validateAssetUpload("robot.glb", "GLB", glb, 1200);
    assertTrue(ok.valid(), () -> "Errors: " + ok.errors());
    assertEquals(64, ok.sha256().length());

    // Reject path traversal + bad magic + remote URI
    byte[] evil =
        "glTF\u0002\u0000\u0000\u0000{\"uri\":\"https://evil.example/x.bin\"}"
            .getBytes(StandardCharsets.UTF_8);
    var bad = TwinLayoutValidator.validateAssetUpload("../evil.glb", "GLB", evil, 500_000);
    assertFalse(bad.valid());
    assertTrue(bad.errors().size() >= 3);
  }
}
