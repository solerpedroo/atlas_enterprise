package com.atlas.twin;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.*;

/**
 * Independent server-side validator for 3D scene layouts, spatial constraints, navigation graph
 * reachability, hierarchy acyclicity, and asset upload security (EDT-05, INT-03, SEC3D-02).
 */
public final class TwinLayoutValidator {
  private static final double EPS = 1e-4;
  private static final int MAX_ASSET_BYTES = 25 * 1024 * 1024;
  private static final int MAX_ASSET_TRIANGLES = 250_000;
  private static final double MIN_AISLE_CLEARANCE_M = 1.2;

  private TwinLayoutValidator() {}

  public record TwinBoundsDef(double widthM, double depthM, double heightM) {}

  public record TwinPoseV2(List<Double> positionM, List<Double> rotationQuat) {}

  public record TwinDomainRef(String type, UUID id) {}

  public record TwinMotionSpan(
      long startMs,
      long endMs,
      String pathRef,
      String action,
      List<String> resourceIds,
      String interpolation) {}

  public record TwinEntityDef(
      String id,
      TwinDomainRef domainRef,
      String assetRef,
      String assetVersion,
      String parentId,
      String classification,
      TwinPoseV2 pose,
      List<Double> bboxM,
      String state,
      String provenance,
      boolean solid,
      Map<String, Object> properties) {}

  public record TwinZoneDef(
      String id,
      String name,
      String kind,
      double minX,
      double maxX,
      double minZ,
      double maxZ,
      double heightM) {}

  public record TwinNavNode(String id, double x, double y, double z, List<String> allowedAgents) {}

  public record TwinNavEdge(
      String id,
      String fromNodeId,
      String toNodeId,
      double widthM,
      double maxSpeedMs,
      boolean bidirectional,
      int capacity) {}

  public record TwinNavGraph(List<TwinNavNode> nodes, List<TwinNavEdge> edges) {}

  public record TwinValidationIssue(
      String severity, String code, String entityId, String message, List<Double> locationM) {}

  public record TwinValidationReport(
      boolean valid,
      List<TwinValidationIssue> hardViolations,
      List<TwinValidationIssue> warnings) {}

  public record TwinAssetValidationResult(
      boolean valid, List<String> errors, String detectedFormat, String sha256) {}

  public static TwinValidationReport validateLayout(
      TwinBoundsDef bounds,
      List<TwinEntityDef> entities,
      List<TwinZoneDef> zones,
      TwinNavGraph navGraph) {
    List<TwinValidationIssue> hard = new ArrayList<>();
    List<TwinValidationIssue> warn = new ArrayList<>();

    if (bounds == null
        || !isFinitePositive(bounds.widthM())
        || !isFinitePositive(bounds.depthM())
        || !isFinitePositive(bounds.heightM())) {
      hard.add(
          new TwinValidationIssue(
              "HARD",
              "INVALID_BOUNDS",
              null,
              "Dimensões da cena devem ser finitas e positivas.",
              List.of(0d, 0d, 0d)));
      return new TwinValidationReport(false, hard, warn);
    }

    List<TwinEntityDef> safeEntities = entities == null ? List.of() : entities;
    List<TwinZoneDef> safeZones = zones == null ? List.of() : zones;

    // 1. Check duplicate IDs, finiteness, quaternion unit norm, bounds, floor support, and zones
    Map<String, TwinEntityDef> byId = new LinkedHashMap<>();
    for (TwinEntityDef e : safeEntities) {
      if (e == null || e.id() == null || e.id().isBlank()) {
        hard.add(
            new TwinValidationIssue(
                "HARD", "MISSING_ENTITY_ID", null, "Entidade sem identificador.", null));
        continue;
      }
      if (byId.put(e.id(), e) != null) {
        hard.add(
            new TwinValidationIssue(
                "HARD",
                "DUPLICATE_ENTITY_ID",
                e.id(),
                "Entidade duplicada no layout: " + e.id(),
                safePos(e)));
        continue;
      }
      if (e.assetRef() == null || e.assetRef().isBlank()) {
        hard.add(
            new TwinValidationIssue(
                "HARD",
                "MISSING_ASSET_REF",
                e.id(),
                "Entidade sem assetRef válido: " + e.id(),
                safePos(e)));
      }
      if (!"OPERATIONAL".equals(e.classification()) && !"DECORATIVE".equals(e.classification())) {
        hard.add(
            new TwinValidationIssue(
                "HARD",
                "INVALID_CLASSIFICATION",
                e.id(),
                "Classificação deve ser OPERATIONAL ou DECORATIVE.",
                safePos(e)));
      }
      if ("OPERATIONAL".equals(e.classification()) && e.domainRef() == null) {
        warn.add(
            new TwinValidationIssue(
                "WARN",
                "UNBOUND_OPERATIONAL_ENTITY",
                e.id(),
                "Entidade operacional sem vínculo domainRef explícito (adequado apenas em rascunho de laboratório).",
                safePos(e)));
      }
      if (!validVector3(e.pose() == null ? null : e.pose().positionM())) {
        hard.add(
            new TwinValidationIssue(
                "HARD",
                "NON_FINITE_POSITION",
                e.id(),
                "Posição inválida ou não finita em " + e.id(),
                null));
        continue;
      }
      if (!validUnitQuaternion(e.pose().rotationQuat())) {
        hard.add(
            new TwinValidationIssue(
                "HARD",
                "INVALID_QUATERNION",
                e.id(),
                "Quaternion não normalizado em " + e.id(),
                e.pose().positionM()));
      }
      if (!validPositiveVector3(e.bboxM())) {
        hard.add(
            new TwinValidationIssue(
                "HARD",
                "INVALID_DIMENSIONS",
                e.id(),
                "Dimensões bboxM inválidas em " + e.id(),
                e.pose().positionM()));
        continue;
      }

      double x = e.pose().positionM().get(0);
      double y = e.pose().positionM().get(1);
      double z = e.pose().positionM().get(2);
      double w = e.bboxM().get(0);
      double h = e.bboxM().get(1);
      double d = e.bboxM().get(2);

      // Floor support check
      if (y < -0.05) {
        hard.add(
            new TwinValidationIssue(
                "HARD",
                "BELOW_FLOOR",
                e.id(),
                "Entidade penetra o piso operacional (Y < 0): " + e.id(),
                e.pose().positionM()));
      } else if (y > 0.05 && (e.parentId() == null || e.parentId().isBlank())) {
        warn.add(
            new TwinValidationIssue(
                "WARN",
                "ELEVATED_WITHOUT_PARENT",
                e.id(),
                "Entidade elevada acima do piso sem suporte/parentId explícito.",
                e.pose().positionM()));
      }

      // Bounds containment using rotated 2D footprint
      double[][] corners = obbCornersXZ(x, z, w, d, yawFromQuat(e.pose().rotationQuat()));
      boolean outside = false;
      for (double[] c : corners) {
        if (c[0] < -bounds.widthM() / 2.0 - EPS
            || c[0] > bounds.widthM() / 2.0 + EPS
            || c[1] < -bounds.depthM() / 2.0 - EPS
            || c[1] > bounds.depthM() / 2.0 + EPS) {
          outside = true;
          break;
        }
      }
      if (outside || y + h > bounds.heightM() + EPS) {
        hard.add(
            new TwinValidationIssue(
                "HARD",
                "OUT_OF_BOUNDS",
                e.id(),
                "Entidade excede os limites espaciais da cena: " + e.id(),
                e.pose().positionM()));
      }

      // Prohibited / interdicted zone overlap check
      for (TwinZoneDef zone : safeZones) {
        if (zone == null) continue;
        if ("INTERDICTED".equals(zone.kind()) || "SAFETY_EXCLUSION".equals(zone.kind())) {
          double[][] zoneBox =
              obbCornersXZ(
                  (zone.minX() + zone.maxX()) / 2.0,
                  (zone.minZ() + zone.maxZ()) / 2.0,
                  Math.max(0.01, zone.maxX() - zone.minX()),
                  Math.max(0.01, zone.maxZ() - zone.minZ()),
                  0.0);
          if (polygonsIntersectSAT(corners, zoneBox)) {
            hard.add(
                new TwinValidationIssue(
                    "HARD",
                    "INTERDICTED_ZONE_VIOLATION",
                    e.id(),
                    "Entidade " + e.id() + " invade zona interdita " + zone.name(),
                    e.pose().positionM()));
          }
        }
      }
    }

    // 2. Hierarchy parent existence & cycle detection
    for (TwinEntityDef e : byId.values()) {
      String p = e.parentId();
      if (p == null || p.isBlank()) continue;
      if (!byId.containsKey(p)) {
        hard.add(
            new TwinValidationIssue(
                "HARD", "MISSING_PARENT", e.id(), "parentId inexistente: " + p, safePos(e)));
        continue;
      }
      Set<String> seen = new HashSet<>();
      seen.add(e.id());
      String cur = p;
      while (cur != null && !cur.isBlank()) {
        if (!seen.add(cur)) {
          hard.add(
              new TwinValidationIssue(
                  "HARD",
                  "HIERARCHY_CYCLE",
                  e.id(),
                  "Ciclo detectado na hierarquia pai-filho envolvendo " + e.id(),
                  safePos(e)));
          break;
        }
        TwinEntityDef parent = byId.get(cur);
        cur = parent == null ? null : parent.parentId();
      }
    }

    // 3. Pairwise 3D OBB (horizontal rotated SAT + vertical Y interval) hard collisions
    List<TwinEntityDef> solidList =
        byId.values().stream()
            .filter(
                e ->
                    e.solid()
                        && validVector3(e.pose() == null ? null : e.pose().positionM())
                        && validPositiveVector3(e.bboxM()))
            .toList();
    for (int i = 0; i < solidList.size(); i++) {
      TwinEntityDef a = solidList.get(i);
      double ay0 = a.pose().positionM().get(1);
      double ay1 = ay0 + a.bboxM().get(1);
      double[][] aCorners =
          obbCornersXZ(
              a.pose().positionM().get(0),
              a.pose().positionM().get(2),
              a.bboxM().get(0),
              a.bboxM().get(2),
              yawFromQuat(a.pose().rotationQuat()));
      for (int j = i + 1; j < solidList.size(); j++) {
        TwinEntityDef b = solidList.get(j);
        if (isAncestorOrDescendant(byId, a.id(), b.id())) continue;
        double by0 = b.pose().positionM().get(1);
        double by1 = by0 + b.bboxM().get(1);
        if (ay1 <= by0 + EPS || by1 <= ay0 + EPS) continue;
        double[][] bCorners =
            obbCornersXZ(
                b.pose().positionM().get(0),
                b.pose().positionM().get(2),
                b.bboxM().get(0),
                b.bboxM().get(2),
                yawFromQuat(b.pose().rotationQuat()));
        if (polygonsIntersectSAT(aCorners, bCorners)) {
          hard.add(
              new TwinValidationIssue(
                  "HARD",
                  "ENTITY_COLLISION",
                  a.id(),
                  "Colisão espacial proibida entre " + a.id() + " e " + b.id(),
                  a.pose().positionM()));
        }
      }
    }

    // 4. Navigation graph connectivity & corridor width checks
    if (navGraph != null && navGraph.nodes() != null && !navGraph.nodes().isEmpty()) {
      Map<String, TwinNavNode> nodeMap = new LinkedHashMap<>();
      for (TwinNavNode n : navGraph.nodes()) {
        if (n == null || n.id() == null || n.id().isBlank()) continue;
        if (!Double.isFinite(n.x()) || !Double.isFinite(n.y()) || !Double.isFinite(n.z())) {
          hard.add(
              new TwinValidationIssue(
                  "HARD",
                  "INVALID_NAV_NODE",
                  n.id(),
                  "Nó de navegação com coordenadas inválidas: " + n.id(),
                  null));
          continue;
        }
        nodeMap.put(n.id(), n);
      }
      Map<String, List<String>> undirected = new HashMap<>();
      for (String nid : nodeMap.keySet()) undirected.put(nid, new ArrayList<>());
      List<TwinNavEdge> edges = navGraph.edges() == null ? List.of() : navGraph.edges();
      for (TwinNavEdge edge : edges) {
        if (edge == null) continue;
        if (!nodeMap.containsKey(edge.fromNodeId()) || !nodeMap.containsKey(edge.toNodeId())) {
          hard.add(
              new TwinValidationIssue(
                  "HARD",
                  "DANGLING_NAV_EDGE",
                  edge.id(),
                  "Aresta de navegação aponta para nó inexistente: " + edge.id(),
                  null));
          continue;
        }
        if (!isFinitePositive(edge.widthM()) || edge.capacity() < 1) {
          hard.add(
              new TwinValidationIssue(
                  "HARD",
                  "INVALID_NAV_EDGE",
                  edge.id(),
                  "Aresta com largura ou capacidade inválida: " + edge.id(),
                  null));
          continue;
        }
        if (edge.widthM() < MIN_AISLE_CLEARANCE_M) {
          warn.add(
              new TwinValidationIssue(
                  "WARN",
                  "NARROW_CORRIDOR",
                  edge.id(),
                  "Corredor estreito (< 1,2 m) na aresta " + edge.id(),
                  null));
        }
        undirected.get(edge.fromNodeId()).add(edge.toNodeId());
        undirected.get(edge.toNodeId()).add(edge.fromNodeId());
      }
      if (nodeMap.size() > 1) {
        String start = nodeMap.keySet().iterator().next();
        Set<String> visited = new HashSet<>();
        Deque<String> q = new ArrayDeque<>();
        visited.add(start);
        q.add(start);
        while (!q.isEmpty()) {
          String cur = q.poll();
          for (String nxt : undirected.getOrDefault(cur, List.of())) {
            if (visited.add(nxt)) q.add(nxt);
          }
        }
        for (String nid : nodeMap.keySet()) {
          if (!visited.contains(nid)) {
            TwinNavNode node = nodeMap.get(nid);
            hard.add(
                new TwinValidationIssue(
                    "HARD",
                    "DISCONNECTED_NAV_NODE",
                    nid,
                    "Nó de navegação desconectado do grafo principal: " + nid,
                    List.of(node.x(), node.y(), node.z())));
          }
        }
      }
    }

    return new TwinValidationReport(hard.isEmpty(), hard, warn);
  }

  /**
   * Validates uploaded asset payloads against security & technical budgets (SEC3D-02, INT-08):
   * allowlisted formats (GLB/JSON), magic bytes for GLB, size & triangle limits, and rejection of
   * external URIs, scripts, or path traversal.
   */
  public static TwinAssetValidationResult validateAssetUpload(
      String filename, String format, byte[] bytes, int triangleCount) {
    List<String> errors = new ArrayList<>();
    if (filename == null
        || filename.isBlank()
        || filename.contains("..")
        || filename.contains("/")
        || filename.contains("\\")) {
      errors.add("Nome de arquivo inválido ou tentativa de path traversal.");
    }
    if (bytes == null || bytes.length == 0) {
      errors.add("Conteúdo do asset vazio.");
      return new TwinAssetValidationResult(false, errors, format == null ? "UNKNOWN" : format, "");
    }
    if (bytes.length > MAX_ASSET_BYTES) {
      errors.add("Tamanho excede a cota máxima de 25 MiB.");
    }
    if (triangleCount < 1 || triangleCount > MAX_ASSET_TRIANGLES) {
      errors.add("Contagem de triângulos fora do orçamento permitido (1..250000).");
    }

    String upper = format == null ? "" : format.toUpperCase(Locale.ROOT);
    if (!"GLB".equals(upper) && !"JSON".equals(upper)) {
      errors.add("Formato não permitido; apenas GLB ou JSON são aceitos.");
    }
    if ("GLB".equals(upper)) {
      if (bytes.length < 12
          || bytes[0] != 'g'
          || bytes[1] != 'l'
          || bytes[2] != 'T'
          || bytes[3] != 'F') {
        errors.add("Cabeçalho binário GLB inválido (magic bytes glTF ausentes).");
      } else {
        int version =
            (bytes[4] & 0xFF)
                | ((bytes[5] & 0xFF) << 8)
                | ((bytes[6] & 0xFF) << 16)
                | ((bytes[7] & 0xFF) << 24);
        if (version != 2) {
          errors.add("Apenas glTF versão 2 é suportada.");
        }
      }
    }

    // Scan textual content / glTF JSON chunk for external URIs or embedded scripts
    String probe = new String(bytes, 0, Math.min(bytes.length, 262_144), StandardCharsets.UTF_8);
    String lower = probe.toLowerCase(Locale.ROOT);
    if (lower.contains("http://")
        || lower.contains("https://")
        || lower.contains("file://")
        || lower.contains("<script")
        || lower.contains("javascript:")) {
      errors.add("URI externa ou script embutido rejeitado pela política de segurança.");
    }

    return new TwinAssetValidationResult(errors.isEmpty(), errors, upper, sha256(bytes));
  }

  public static String sha256(String text) {
    return sha256(text.getBytes(StandardCharsets.UTF_8));
  }

  public static String sha256(byte[] data) {
    try {
      return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(data));
    } catch (NoSuchAlgorithmException e) {
      throw new IllegalStateException("SHA-256 unavailable", e);
    }
  }

  private static boolean isAncestorOrDescendant(
      Map<String, TwinEntityDef> byId, String a, String b) {
    return isDescendant(byId, a, b) || isDescendant(byId, b, a);
  }

  private static boolean isDescendant(
      Map<String, TwinEntityDef> byId, String node, String maybeAncestor) {
    Set<String> seen = new HashSet<>();
    String cur = node;
    while (cur != null && seen.add(cur)) {
      TwinEntityDef def = byId.get(cur);
      if (def == null) return false;
      if (maybeAncestor.equals(def.parentId())) return true;
      cur = def.parentId();
    }
    return false;
  }

  private static List<Double> safePos(TwinEntityDef e) {
    return e != null && e.pose() != null && validVector3(e.pose().positionM())
        ? e.pose().positionM()
        : null;
  }

  private static boolean isFinitePositive(double v) {
    return Double.isFinite(v) && v > 0.0;
  }

  private static boolean validVector3(List<Double> v) {
    return v != null
        && v.size() == 3
        && v.stream().allMatch(x -> x != null && Double.isFinite(x) && Math.abs(x) <= 100_000.0);
  }

  private static boolean validPositiveVector3(List<Double> v) {
    return v != null
        && v.size() == 3
        && v.stream().allMatch(x -> x != null && Double.isFinite(x) && x > 0.0 && x <= 10_000.0);
  }

  private static boolean validUnitQuaternion(List<Double> q) {
    if (q == null || q.size() != 4) return false;
    for (Double d : q) {
      if (d == null || !Double.isFinite(d)) return false;
    }
    double norm =
        Math.sqrt(
            q.get(0) * q.get(0) + q.get(1) * q.get(1) + q.get(2) * q.get(2) + q.get(3) * q.get(3));
    return Math.abs(norm - 1.0) <= 1e-3;
  }

  static double yawFromQuat(List<Double> q) {
    if (q == null || q.size() != 4) return 0.0;
    double x = q.get(0), y = q.get(1), z = q.get(2), w = q.get(3);
    double sinyCosp = 2.0 * (w * y + z * x);
    double cosyCosp = 1.0 - 2.0 * (y * y + z * z);
    return Math.atan2(sinyCosp, cosyCosp);
  }

  static double[][] obbCornersXZ(double cx, double cz, double w, double d, double yaw) {
    double hw = w / 2.0;
    double hd = d / 2.0;
    double cos = Math.cos(yaw);
    double sin = Math.sin(yaw);
    double[][] local = {{-hw, -hd}, {hw, -hd}, {hw, hd}, {-hw, hd}};
    double[][] out = new double[4][2];
    for (int i = 0; i < 4; i++) {
      out[i][0] = cx + local[i][0] * cos + local[i][1] * sin;
      out[i][1] = cz - local[i][0] * sin + local[i][1] * cos;
    }
    return out;
  }

  static boolean polygonsIntersectSAT(double[][] a, double[][] b) {
    return !hasSeparatingAxis(a, b) && !hasSeparatingAxis(b, a);
  }

  private static boolean hasSeparatingAxis(double[][] polyA, double[][] polyB) {
    for (int i = 0; i < polyA.length; i++) {
      double[] p1 = polyA[i];
      double[] p2 = polyA[(i + 1) % polyA.length];
      double axisX = -(p2[1] - p1[1]);
      double axisZ = p2[0] - p1[0];
      double len = Math.hypot(axisX, axisZ);
      if (len < 1e-9) continue;
      axisX /= len;
      axisZ /= len;
      double[] projA = project(polyA, axisX, axisZ);
      double[] projB = project(polyB, axisX, axisZ);
      if (projA[1] <= projB[0] + EPS || projB[1] <= projA[0] + EPS) {
        return true;
      }
    }
    return false;
  }

  private static double[] project(double[][] poly, double ax, double az) {
    double min = Double.POSITIVE_INFINITY;
    double max = Double.NEGATIVE_INFINITY;
    for (double[] p : poly) {
      double v = p[0] * ax + p[1] * az;
      if (v < min) min = v;
      if (v > max) max = v;
    }
    return new double[] {min, max};
  }
}
