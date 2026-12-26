import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { Line, OrbitControls } from "@react-three/drei";
import { useQuery } from "@tanstack/react-query";
import { Compass, Eye, Navigation, Sun, Truck } from "lucide-react";
import { api } from "../../../session";
import type { Membership } from "../../../Jobs";
import { GlbEntityMesh } from "../assets/GlbEntityMesh";
import { StudioEnvironment } from "../engine/renderer/StudioEnvironment";
import {
  computeAtmosphere,
  type WeatherKind,
} from "../engine/environment/atmosphere";
import {
  chunkCoordsForPosition,
  quatFromYaw,
  rebaseToChunk,
  wgs84ToLocal,
  type GeoOrigin,
  type Vec3,
} from "../engine/math/coordinates";
import {
  evaluateRoadCorridorEta,
  findPathAStar,
  verifyPath,
  type NavGraph,
} from "../engine/navigation/multiAgentNav";

export interface WorldDrillContext {
  siteId: string;
  siteCode: string;
  targetEnv: "factory" | "warehouse" | "port" | "rail";
  logicalTimeMs: number;
  orderRef: string;
}

interface TwinSiteApi {
  id: string;
  code: string;
  name: string;
  kind: string;
  latitude: number;
  longitude: number;
  zone: string;
  active: boolean;
}

interface WorldSiteNode {
  id: string;
  code: string;
  name: string;
  kind: string;
  targetEnv: "factory" | "warehouse" | "port" | "rail";
  lat: number;
  lon: number;
  worldM: Vec3;
  scenePos: Vec3;
  chunkKey: string;
  rebasedPos: Vec3;
  assetRef: string;
  bboxM: Vec3;
  synthetic: boolean;
}

const REGION_ORIGIN: GeoOrigin = { latDeg: -23.35, lonDeg: -46.72, altM: 0 };
const WORLD_SCALE = 0.00055; // Maps ~140 km Campinas-Santos corridor into clean ~80 m local scene coordinates

function siteTargetEnv(
  code: string,
  kind: string,
): "factory" | "warehouse" | "port" | "rail" {
  const c = code.toUpperCase();
  const k = kind.toUpperCase();
  if (c.includes("RAIL") || k === "RAIL") return "rail";
  if (c.includes("PORT") || k === "PORT" || k === "TERMINAL") return "port";
  if (c.includes("CD") || k === "WAREHOUSE" || k === "DISTRIBUTION")
    return "warehouse";
  return "factory";
}

function siteAssetRef(env: "factory" | "warehouse" | "port" | "rail"): string {
  switch (env) {
    case "port":
      return "sts-quay-crane";
    case "rail":
      return "rail-locomotive";
    case "warehouse":
      return "office-building";
    default:
      return "industrial-hall";
  }
}

interface FleetVehicle {
  id: string;
  mode: "ROAD" | "RAIL" | "SEA";
  orderRef: string;
  fromIdx: number;
  toIdx: number;
  phase: number;
  speed: number;
  assetRef: string;
}

function AnimatedCorridorVehicle({
  vehicle,
  points,
  reducedMotion,
  highlighted,
  selected,
  onSelect,
}: {
  vehicle: FleetVehicle;
  points: Vec3[];
  reducedMotion: boolean;
  highlighted: boolean;
  selected: boolean;
  onSelect: (id: string) => void;
}) {
  const tRef = useRef(vehicle.phase);
  const [pose, setPose] = useState<{ pos: Vec3; yaw: number }>({
    pos: points[0] ?? [0, 0, 0],
    yaw: 0,
  });

  useFrame((_, delta) => {
    if (points.length < 2) return;
    if (!reducedMotion) {
      tRef.current = (tRef.current + Math.min(0.05, delta) * vehicle.speed) % 1;
    }
    const segTotal = points.length - 1;
    const raw = tRef.current * segTotal;
    const idx = Math.min(segTotal - 1, Math.floor(raw));
    const frac = raw - idx;
    const a = points[idx]!;
    const b = points[idx + 1]!;
    const pos: Vec3 = [
      a[0] + (b[0] - a[0]) * frac,
      a[1] + (b[1] - a[1]) * frac + 0.15,
      a[2] + (b[2] - a[2]) * frac,
    ];
    const yaw = Math.atan2(b[0] - a[0], b[2] - a[2]);
    setPose({ pos, yaw });
  });

  return (
    <group
      position={pose.pos}
      quaternion={quatFromYaw(pose.yaw)}
      onClick={(ev) => {
        ev.stopPropagation();
        onSelect(vehicle.id);
      }}
    >
      <mesh position={[0, 0.7, 0]} castShadow>
        <boxGeometry
          args={
            vehicle.mode === "SEA"
              ? [2.6, 1.4, 5.2]
              : vehicle.mode === "RAIL"
                ? [1.2, 1.1, 4.2]
                : [1.1, 1.0, 2.4]
          }
        />
        <meshStandardMaterial
          color={
            selected
              ? "#5ef3d3"
              : highlighted
                ? "#f5b041"
                : vehicle.mode === "RAIL"
                  ? "#4895ef"
                  : vehicle.mode === "SEA"
                    ? "#00b4d8"
                    : "#94a3b8"
          }
          roughness={0.45}
          metalness={0.35}
        />
      </mesh>
    </group>
  );
}

export default function NetworkWorld3D({
  member,
  initialContext,
  onDrillIn,
}: {
  member: Membership;
  initialContext?: {
    siteId?: string;
    logicalTimeMs?: number;
    orderRef?: string;
  };
  onDrillIn?: (ctx: WorldDrillContext) => void;
}) {
  const [selectedSiteId, setSelectedSiteId] = useState(
    initialContext?.siteId ?? "",
  );
  const [selectedVehicleId, setSelectedVehicleId] = useState<string | null>(
    null,
  );
  const [orderFilter, setOrderFilter] = useState(
    initialContext?.orderRef ?? "KIT-A",
  );
  const [laneBlocked, setLaneBlocked] = useState(false);
  const [hour, setHour] = useState(
    initialContext?.logicalTimeMs
      ? (initialContext.logicalTimeMs / 3600000) % 24
      : 10.5,
  );
  const [weather, setWeather] = useState<WeatherKind>("SUN");
  const [reducedMotion, setReducedMotion] = useState(false);
  const [view2D, setView2D] = useState(false);
  const [activeChunkRegion, setActiveChunkRegion] = useState<
    "ALL" | "NORTH" | "SOUTH"
  >("ALL");
  const [disposedChunksCount, setDisposedChunksCount] = useState(0);

  const sitesQuery = useQuery({
    queryKey: ["twin", member.tenantId, "world-sites"],
    queryFn: () => api<TwinSiteApi[]>("twin/sites", member.tenantId),
  });

  // Filter to primary operational hubs + non-overlapping distinct active sites (avoids stacking hundreds of E2E supplier fixtures)
  const worldNodes = useMemo<WorldSiteNode[]>(() => {
    const raw = sitesQuery.data ?? [];
    const primaryCodes = new Set([
      "FAB-01",
      "CD-01",
      "PORT-01",
      "RAIL-CAMP-01",
    ]);
    const prioritized = [
      ...raw.filter((s) => primaryCodes.has(s.code)),
      ...raw
        .filter(
          (s) =>
            !primaryCodes.has(s.code) &&
            s.active &&
            !/^[0-9A-F]{8}/.test(s.code),
        )
        .slice(0, 6),
    ];
    const fallbackCoords: Record<string, [number, number]> = {
      "FAB-01": [-22.9056, -47.0608],
      "CD-01": [-23.1857, -46.8978],
      "PORT-01": [-23.9608, -46.3336],
    };

    const mapped: WorldSiteNode[] = prioritized.map((s, idx) => {
      const fb = fallbackCoords[s.code] ?? [
        -23.05 - idx * 0.18,
        -46.92 + idx * 0.14,
      ];
      const lat =
        Number.isFinite(s.latitude) && Math.abs(s.latitude) > 1
          ? s.latitude
          : fb[0];
      const lon =
        Number.isFinite(s.longitude) && Math.abs(s.longitude) > 1
          ? s.longitude
          : fb[1];
      const worldM = wgs84ToLocal(lat, lon, REGION_ORIGIN, 0);
      const chunk = chunkCoordsForPosition(worldM, 25000);
      const rebased = rebaseToChunk(worldM, chunk, 25000);
      const env = siteTargetEnv(s.code, s.kind);
      return {
        id: s.id,
        code: s.code,
        name: s.name,
        kind: s.kind,
        targetEnv: env,
        lat,
        lon,
        worldM,
        scenePos: [worldM[0] * WORLD_SCALE, 0, worldM[2] * WORLD_SCALE],
        chunkKey: chunk.key,
        rebasedPos: rebased,
        assetRef: siteAssetRef(env),
        bboxM: env === "port" ? [8, 8, 8] : [6, 4, 6],
        synthetic: false,
      };
    });

    // Ensure synthetic intermodal rail terminal node is always represented on corridor
    if (!mapped.some((m) => m.targetEnv === "rail")) {
      const railLat = -23.54;
      const railLon = -46.62;
      const worldM = wgs84ToLocal(railLat, railLon, REGION_ORIGIN, 0);
      const chunk = chunkCoordsForPosition(worldM, 25000);
      mapped.push({
        id: "rail-camp-01",
        code: "RAIL-CAMP-01",
        name: "Pátio Ferroviário Intermodal (Lab)",
        kind: "RAIL",
        targetEnv: "rail",
        lat: railLat,
        lon: railLon,
        worldM,
        scenePos: [worldM[0] * WORLD_SCALE, 0, worldM[2] * WORLD_SCALE],
        chunkKey: chunk.key,
        rebasedPos: rebaseToChunk(worldM, chunk, 25000),
        assetRef: "rail-locomotive",
        bboxM: [5, 3, 5],
        synthetic: true,
      });
    }
    return mapped;
  }, [sitesQuery.data]);

  const activeSite = useMemo(() => {
    return (
      worldNodes.find((n) => n.id === selectedSiteId) ??
      worldNodes.find((n) => n.code === "FAB-01") ??
      worldNodes[0] ??
      null
    );
  }, [worldNodes, selectedSiteId]);

  // Regional chunk streaming & disposal simulation (WORLD-02)
  const visibleNodes = useMemo(() => {
    if (activeChunkRegion === "NORTH")
      return worldNodes.filter((n) => n.scenePos[2] <= 5);
    if (activeChunkRegion === "SOUTH")
      return worldNodes.filter((n) => n.scenePos[2] > -5);
    return worldNodes;
  }, [worldNodes, activeChunkRegion]);

  const loadedChunkKeys = useMemo(
    () => Array.from(new Set(visibleNodes.map((n) => n.chunkKey))),
    [visibleNodes],
  );

  const prevChunkSetRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    const next = new Set(loadedChunkKeys);
    let evicted = 0;
    for (const oldKey of prevChunkSetRef.current) {
      if (!next.has(oldKey)) evicted += 1;
    }
    if (evicted > 0) setDisposedChunksCount((c) => c + evicted);
    prevChunkSetRef.current = next;
  }, [loadedChunkKeys]);

  // Validated regional corridor NavGraph (WORLD-03)
  const corridorGraph = useMemo<NavGraph>(() => {
    const fab = worldNodes.find((n) => n.targetEnv === "factory");
    const cd = worldNodes.find((n) => n.targetEnv === "warehouse");
    const rail = worldNodes.find((n) => n.targetEnv === "rail");
    const port = worldNodes.find((n) => n.targetEnv === "port");
    const nodes = [
      {
        id: "FAB",
        x: fab?.scenePos[0] ?? -20,
        y: 0,
        z: fab?.scenePos[2] ?? -25,
        allowedAgents: ["TRUCK"],
      },
      {
        id: "CD",
        x: cd?.scenePos[0] ?? -10,
        y: 0,
        z: cd?.scenePos[2] ?? -10,
        allowedAgents: ["TRUCK"],
      },
      {
        id: "ALT-BYPASS",
        x: -24,
        y: 0,
        z: 4,
        allowedAgents: ["TRUCK"],
      },
      {
        id: "RAIL",
        x: rail?.scenePos[0] ?? 4,
        y: 0,
        z: rail?.scenePos[2] ?? 10,
        allowedAgents: ["TRUCK", "RAIL"],
      },
      {
        id: "PORT",
        x: port?.scenePos[0] ?? 22,
        y: 0,
        z: port?.scenePos[2] ?? 32,
        allowedAgents: ["TRUCK", "RAIL"],
      },
    ];
    const edges = [
      {
        id: "rod-fab-cd",
        fromNodeId: "FAB",
        toNodeId: "CD",
        widthM: 12,
        maxSpeedMs: 22,
        bidirectional: true,
        capacity: 40,
      },
      {
        id: "rod-cd-rail-main",
        fromNodeId: "CD",
        toNodeId: "RAIL",
        widthM: 12,
        maxSpeedMs: 20,
        bidirectional: true,
        capacity: 40,
        blocked: laneBlocked,
      },
      {
        id: "rod-cd-bypass",
        fromNodeId: "CD",
        toNodeId: "ALT-BYPASS",
        widthM: 9,
        maxSpeedMs: 14,
        bidirectional: true,
        capacity: 25,
      },
      {
        id: "rod-bypass-rail",
        fromNodeId: "ALT-BYPASS",
        toNodeId: "RAIL",
        widthM: 9,
        maxSpeedMs: 14,
        bidirectional: true,
        capacity: 25,
      },
      {
        id: "fer-rail-port",
        fromNodeId: "RAIL",
        toNodeId: "PORT",
        widthM: 6,
        maxSpeedMs: 15,
        bidirectional: true,
        capacity: 4,
      },
    ];
    return { nodes, edges };
  }, [worldNodes, laneBlocked]);

  const activePath = useMemo(() => {
    const res = findPathAStar(corridorGraph, "FAB", "PORT", "TRUCK");
    const check = verifyPath(corridorGraph, res.nodeIds, "TRUCK");
    return { res, valid: check.valid };
  }, [corridorGraph]);

  const corridorEta = useMemo(
    () =>
      evaluateRoadCorridorEta({
        distanceM: 138000,
        freeFlowSpeedMs: 21.5,
        vehicleCount: laneBlocked ? 320 : 120,
        laneCapacityVehPerKm: 45,
        signalRedFraction: laneBlocked ? 0.35 : 0.12,
        laneClosedDetourM: laneBlocked ? 18500 : 0,
      }),
    [laneBlocked],
  );

  const pathPoints = useMemo<Vec3[]>(() => {
    const map = new Map(
      corridorGraph.nodes.map((n) => [n.id, [n.x, 0.2, n.z] as Vec3]),
    );
    return activePath.res.nodeIds
      .map((id) => map.get(id))
      .filter((p): p is Vec3 => !!p);
  }, [corridorGraph, activePath]);

  const fleet = useMemo<FleetVehicle[]>(() => {
    const arr: FleetVehicle[] = [];
    for (let i = 0; i < 20; i++) {
      const mode: "ROAD" | "RAIL" | "SEA" =
        i < 13 ? "ROAD" : i < 18 ? "RAIL" : "SEA";
      arr.push({
        id: `${mode === "ROAD" ? "TRK" : mode === "RAIL" ? "TRN" : "VSL"}-${String(i + 1).padStart(2, "0")}`,
        mode,
        orderRef: i % 4 === 0 ? "KIT-A" : `PED-${100 + i}`,
        fromIdx: 0,
        toIdx: 1,
        phase: (i * 0.053) % 1,
        speed: mode === "SEA" ? 0.025 : mode === "RAIL" ? 0.04 : 0.06,
        assetRef:
          mode === "SEA"
            ? "container-vessel"
            : mode === "RAIL"
              ? "rail-locomotive"
              : "rigid-truck",
      });
    }
    return arr;
  }, []);

  const atmosphere = useMemo(
    () => computeAtmosphere(hour, weather),
    [hour, weather],
  );

  const seaLane: Vec3[] = [
    [22, 0.1, 32],
    [34, 0.1, 44],
    [46, 0.1, 52],
  ];

  const logicalTimeMs = Math.round(hour * 3600000);

  return (
    <div className="twin-wb" data-testid="network-world-3d">
      <div className="twin-wb-bar">
        <div>
          <p className="eyebrow">
            Onda 3D-06 · Região Sintética Campinas–Santos (Offline WGS84 → ENU)
          </p>
          <h2>Network World 3D — Navegação Macro ↔ Micro</h2>
        </div>
        <div className="twin-wb-badges">
          <span className="twin-pill" data-tone="accent">
            Chunks ativos: {loadedChunkKeys.length} · Liberados:{" "}
            {disposedChunksCount}
          </span>
          <span
            className="twin-pill"
            data-tone={laneBlocked ? "warn" : "live"}
            data-testid="world-eta-badge"
          >
            ETA Corredor: {Math.round(corridorEta.congestedEtaS / 60)} min
            {laneBlocked
              ? ` (+${Math.round(corridorEta.delayS / 60)} min desvio)`
              : " (fluxo normal)"}
          </span>
          <span className="twin-pill">
            Grafo verificado: {activePath.valid ? "PASS" : "BLOQUEADO"}
          </span>
        </div>
      </div>

      <div className="twin-wb-bar">
        <div className="flex flex-wrap gap-3 items-center">
          <label>
            Pedido multimodal
            <select
              aria-label="Filtrar pedido no mundo"
              value={orderFilter}
              onChange={(e) => setOrderFilter(e.target.value)}
            >
              <option value="KIT-A">KIT-A (Fábrica → CD → Rail → Porto)</option>
              <option value="ALL">
                Todos os fluxos ({fleet.length} veículos)
              </option>
            </select>
          </label>
          <label>
            Região (Chunk Streaming)
            <select
              aria-label="Região de chunks do mundo"
              value={activeChunkRegion}
              onChange={(e) =>
                setActiveChunkRegion(
                  e.target.value as "ALL" | "NORTH" | "SOUTH",
                )
              }
            >
              <option value="ALL">Corredor Completo</option>
              <option value="NORTH">Setor Norte (Campinas / Jundiaí)</option>
              <option value="SOUTH">Setor Sul (Rail / Porto Santos)</option>
            </select>
          </label>
          <label>
            <Sun size={14} /> Hora ({hour.toFixed(1)}h)
            <input
              type="range"
              aria-label="Hora solar ilustrativa"
              min={0}
              max={24}
              step={0.5}
              value={hour}
              onChange={(e) => setHour(Number(e.target.value))}
            />
          </label>
          <label>
            Clima (Ilustrativo)
            <select
              aria-label="Clima ilustrativo"
              value={weather}
              onChange={(e) => setWeather(e.target.value as WeatherKind)}
            >
              <option value="SUN">Sol (SUN)</option>
              <option value="RAIN">Chuva (RAIN)</option>
              <option value="FOG">Neblina (FOG)</option>
            </select>
          </label>
        </div>
        <div className="flex flex-wrap gap-2 items-center">
          <button
            type="button"
            aria-pressed={laneBlocked}
            onClick={() => setLaneBlocked((v) => !v)}
            data-testid="world-toggle-lane-block"
          >
            {laneBlocked
              ? "Liberar Via Principal"
              : "Simular Bloqueio de Via (DT-S08)"}
          </button>
          <button
            type="button"
            aria-pressed={reducedMotion}
            onClick={() => setReducedMotion((v) => !v)}
          >
            {reducedMotion ? "Movimento Reduzido: ON" : "Movimento Reduzido"}
          </button>
          <button
            type="button"
            aria-pressed={view2D}
            onClick={() => setView2D((v) => !v)}
          >
            <Eye size={15} /> {view2D ? "Voltar ao 3D" : "Mapa 2D"}
          </button>
        </div>
      </div>

      <p className="text-xs" style={{ color: "var(--sub)", margin: 0 }}>
        {atmosphere.kpiNote} Rota ativa: {activePath.res.nodeIds.join(" → ")} ·{" "}
        {corridorEta.explanation}.
      </p>

      <div className="twin-wb-grid">
        <aside className="twin-panel" aria-label="Sites do Network World">
          <strong>Unidades na Rede ({visibleNodes.length})</strong>
          <ul className="twin-tree-list">
            {visibleNodes.map((node) => {
              const isSel = activeSite?.id === node.id;
              return (
                <li key={node.id}>
                  <button
                    type="button"
                    className="twin-tree-item"
                    aria-pressed={isSel}
                    onClick={() => {
                      setSelectedSiteId(node.id);
                      setSelectedVehicleId(null);
                    }}
                  >
                    <span>
                      {node.code} · {node.kind}
                    </span>
                    <small>{node.chunkKey}</small>
                  </button>
                </li>
              );
            })}
          </ul>
          {activeSite && onDrillIn && (
            <button
              type="button"
              className="primary"
              data-testid="world-drill-in"
              onClick={() =>
                onDrillIn({
                  siteId: activeSite.id,
                  siteCode: activeSite.code,
                  targetEnv: activeSite.targetEnv,
                  logicalTimeMs,
                  orderRef: orderFilter,
                })
              }
            >
              <Navigation size={15} /> Entrar em {activeSite.code} (Cena Local)
            </button>
          )}
        </aside>

        <section className="twin-viewport-shell" aria-label="Mapa 3D da Rede">
          {view2D ? (
            <div className="twin-fallback" data-testid="world-2d-fallback">
              <p className="twin-fallback-banner">
                Mapa 2D equivalente (WORLD-05) — mesmas coordenadas WGS84→ENU,
                grafo validado e status de bloqueio (
                {laneBlocked ? "DESVIO" : "NORMAL"}).
              </p>
              <div className="twin-fallback-svg-wrap">
                <svg viewBox="-40 -40 100 100" className="twin-fallback-svg">
                  {pathPoints.length >= 2 && (
                    <polyline
                      fill="none"
                      stroke={laneBlocked ? "#f59e0b" : "#5ef3d3"}
                      strokeWidth={1.2}
                      points={pathPoints
                        .map((p) => `${p[0]},${p[2]}`)
                        .join(" ")}
                    />
                  )}
                  {visibleNodes.map((n) => (
                    <g
                      key={n.id}
                      onClick={() => setSelectedSiteId(n.id)}
                      style={{ cursor: "pointer" }}
                    >
                      <circle
                        cx={n.scenePos[0]}
                        cy={n.scenePos[2]}
                        r={activeSite?.id === n.id ? 3.2 : 2.3}
                        fill={activeSite?.id === n.id ? "#5ef3d3" : "#4895ef"}
                      />
                      <text
                        x={n.scenePos[0] + 3.5}
                        y={n.scenePos[2] + 1}
                        fill="currentColor"
                        fontSize="3.2"
                      >
                        {n.code}
                      </text>
                    </g>
                  ))}
                </svg>
              </div>
            </div>
          ) : (
            <div className="twin-viewport-canvas">
              <Canvas
                shadows
                dpr={[1, 1.5]}
                camera={{
                  position: [42, 38, 48],
                  fov: 42,
                  near: 0.5,
                  far: 450,
                }}
              >
                <color attach="background" args={[atmosphere.skyColor]} />
                <fog
                  attach="fog"
                  args={[
                    atmosphere.skyColor,
                    atmosphere.fogNear,
                    atmosphere.fogFar,
                  ]}
                />
                <StudioEnvironment
                  center={[0, 0, 0]}
                  radius={65}
                  envIntensity={atmosphere.isNight ? 0.45 : 0.9}
                  keyIntensity={Math.max(0.5, atmosphere.sunIntensity * 1.4)}
                  keyColor={atmosphere.sunColor}
                  ambientIntensity={atmosphere.ambientIntensity}
                  sunPosition={atmosphere.sunPosition}
                />

                {/* Regional synthetic land + Atlantic harbor plane */}
                <mesh
                  rotation={[-Math.PI / 2, 0, 0]}
                  position={[0, -0.05, 0]}
                  receiveShadow
                >
                  <planeGeometry args={[160, 160]} />
                  <meshStandardMaterial
                    color={atmosphere.isNight ? "#12212d" : "#1c313f"}
                    roughness={0.92}
                  />
                </mesh>
                <mesh
                  rotation={[-Math.PI / 2, 0, 0]}
                  position={[36, -0.02, 46]}
                >
                  <planeGeometry args={[65, 45]} />
                  <meshStandardMaterial
                    color="#0e4d6d"
                    roughness={0.35}
                    metalness={0.25}
                  />
                </mesh>
                <gridHelper args={[140, 28, "#294861", "#182c3d"]} />

                {/* Active validated multimodal corridor polyline */}
                {pathPoints.length >= 2 && (
                  <Line
                    points={pathPoints}
                    color={laneBlocked ? "#f59e0b" : "#5ef3d3"}
                    lineWidth={3}
                  />
                )}
                {/* Maritime export shipping lane */}
                <Line
                  points={seaLane}
                  color="#38bdf8"
                  lineWidth={2}
                  dashed
                  dashSize={1.5}
                  gapSize={1}
                />

                {/* 3D Site complexes */}
                {visibleNodes.map((node) => (
                  <GlbEntityMesh
                    key={node.id}
                    id={node.id}
                    assetRef={node.assetRef}
                    lod={1}
                    positionM={node.scenePos}
                    rotationQuat={[0, 0, 0, 1]}
                    bboxM={node.bboxM}
                    state={activeSite?.id === node.id ? "RUNNING" : "IDLE"}
                    selected={activeSite?.id === node.id}
                    onSelect={(id) => {
                      setSelectedSiteId(id);
                      setSelectedVehicleId(null);
                    }}
                  />
                ))}

                {/* 20 Animated multimodal vehicles bound to validated path */}
                {fleet.map((veh) => (
                  <AnimatedCorridorVehicle
                    key={veh.id}
                    vehicle={veh}
                    points={veh.mode === "SEA" ? seaLane : pathPoints}
                    reducedMotion={reducedMotion}
                    highlighted={
                      orderFilter === "ALL" || veh.orderRef === orderFilter
                    }
                    selected={selectedVehicleId === veh.id}
                    onSelect={(id) => setSelectedVehicleId(id)}
                  />
                ))}

                <OrbitControls
                  makeDefault
                  enableDamping={!reducedMotion}
                  maxPolarAngle={Math.PI / 2.1}
                />
              </Canvas>
            </div>
          )}
        </section>

        <aside className="twin-panel" aria-label="Inspetor Regional">
          <strong>
            <Compass size={15} /> Inspetor Macro
          </strong>
          {selectedVehicleId ? (
            <>
              <h3>
                <Truck size={15} /> {selectedVehicleId}
              </h3>
              <dl className="twin-kv">
                <dt>Pedido</dt>
                <dd>
                  {fleet.find((f) => f.id === selectedVehicleId)?.orderRef ??
                    "—"}
                </dd>
                <dt>Modal</dt>
                <dd>
                  {fleet.find((f) => f.id === selectedVehicleId)?.mode ?? "—"}
                </dd>
                <dt>Corredor</dt>
                <dd>{activePath.res.nodeIds.join(" → ")}</dd>
                <dt>ETA</dt>
                <dd>{Math.round(corridorEta.congestedEtaS / 60)} min</dd>
              </dl>
            </>
          ) : activeSite ? (
            <>
              <h3>
                {activeSite.code} · {activeSite.name}
              </h3>
              <span
                className="twin-pill"
                data-tone={activeSite.synthetic ? "warn" : "live"}
              >
                {activeSite.synthetic
                  ? "SIMULATED (Lab)"
                  : "OBSERVED (Core Site)"}
              </span>
              <dl className="twin-kv">
                <dt>WGS84</dt>
                <dd>
                  {activeSite.lat.toFixed(4)}, {activeSite.lon.toFixed(4)}
                </dd>
                <dt>Chunk</dt>
                <dd>{activeSite.chunkKey} (25 km rebase)</dd>
                <dt>Local ENU (m)</dt>
                <dd>
                  {activeSite.rebasedPos.map((v) => v.toFixed(0)).join(" / ")}
                </dd>
                <dt>Pedido ativo</dt>
                <dd>{orderFilter} (custódia única, sem duplicação)</dd>
                <dt>Relógio</dt>
                <dd>{hour.toFixed(1)}h (preservado no drill-in)</dd>
              </dl>
            </>
          ) : (
            <p className="text-sm">Carregando unidades da rede…</p>
          )}
        </aside>
      </div>
    </div>
  );
}
