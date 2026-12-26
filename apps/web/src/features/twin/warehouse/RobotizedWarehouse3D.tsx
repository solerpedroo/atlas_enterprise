import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas } from "@react-three/fiber";
import { Line, OrbitControls } from "@react-three/drei";
import { useQuery } from "@tanstack/react-query";
import { Color, InstancedMesh, Object3D } from "three";
import { BatteryCharging, Eye, ScanBarcode, ShieldAlert } from "lucide-react";
import { api } from "../../../session";
import type { Membership } from "../../../Jobs";
import { GlbEntityMesh } from "../assets/GlbEntityMesh";
import {
  StudioEnvironment,
  useIndustrialFloorTexture,
} from "../engine/renderer/StudioEnvironment";
import { evaluateMechanismPose } from "../engine/kinematics/motionEvaluator";
import {
  detectWaitForDeadlocks,
  findPathAStar,
  resolveDeadlockByYield,
  SpatiotemporalReservationTable,
  verifyPath,
  type NavGraph,
  type VirtualAgent,
} from "../engine/navigation/multiAgentNav";
import type { TwinSnapshotV2 } from "../engine/scene/contract";

interface WarehouseBin {
  id: string;
  code: string;
  aisle: number;
  bay: number;
  level: number;
  x: number;
  y: number;
  z: number;
  sku: string | null;
  qty: number;
  picksLast24h: number;
}

const WH_GRAPH: NavGraph = {
  nodes: [
    { id: "DOCK-01", x: -16, y: 0, z: 0, allowedAgents: ["AMR", "FORKLIFT"] },
    { id: "AISLE-W", x: -8, y: 0, z: 0, allowedAgents: ["AMR", "FORKLIFT"] },
    { id: "AISLE-MID", x: 0, y: 0, z: 0, allowedAgents: ["AMR", "FORKLIFT"] },
    { id: "AISLE-E", x: 8, y: 0, z: 0, allowedAgents: ["AMR", "FORKLIFT"] },
    {
      id: "SIDING-N",
      x: 0,
      y: 0,
      z: -6,
      allowedAgents: ["AMR", "FORKLIFT"],
    },
    {
      id: "CHARGER-01",
      x: -14,
      y: 0,
      z: -8,
      allowedAgents: ["AMR"],
      isCharger: true,
    },
    { id: "STAGING-01", x: 16, y: 0, z: 0, allowedAgents: ["AMR", "FORKLIFT"] },
  ],
  edges: [
    {
      id: "w-e1",
      fromNodeId: "DOCK-01",
      toNodeId: "AISLE-W",
      widthM: 2.8,
      maxSpeedMs: 1.8,
      bidirectional: true,
      capacity: 1,
    },
    {
      id: "w-e2",
      fromNodeId: "AISLE-W",
      toNodeId: "AISLE-MID",
      widthM: 2.2,
      maxSpeedMs: 1.5,
      bidirectional: true,
      capacity: 1,
    },
    {
      id: "w-e3",
      fromNodeId: "AISLE-MID",
      toNodeId: "AISLE-E",
      widthM: 2.2,
      maxSpeedMs: 1.5,
      bidirectional: true,
      capacity: 1,
    },
    {
      id: "w-e4",
      fromNodeId: "AISLE-MID",
      toNodeId: "SIDING-N",
      widthM: 2.4,
      maxSpeedMs: 1.4,
      bidirectional: true,
      capacity: 1,
    },
    {
      id: "w-e5",
      fromNodeId: "AISLE-W",
      toNodeId: "CHARGER-01",
      widthM: 2.4,
      maxSpeedMs: 1.4,
      bidirectional: true,
      capacity: 1,
    },
    {
      id: "w-e6",
      fromNodeId: "AISLE-E",
      toNodeId: "STAGING-01",
      widthM: 3.0,
      maxSpeedMs: 2.0,
      bidirectional: true,
      capacity: 1,
    },
  ],
};

function generateBins(stressMode: boolean): WarehouseBin[] {
  const aisles = stressMode ? 9 : 3;
  const bays = stressMode ? 30 : 10;
  const levels = 4;
  const skus = ["KIT-A", "MTR-22", "CHASSIS-09", "SENSOR-04", null];
  const bins: WarehouseBin[] = [];
  let idx = 0;
  for (let a = 0; a < aisles; a++) {
    for (let b = 0; b < bays; b++) {
      for (let lv = 1; lv <= levels; lv++) {
        idx += 1;
        const sku = skus[idx % skus.length]!;
        const zBand =
          a % 2 === 0
            ? -4.2 - Math.floor(a / 2) * 4.5
            : 4.2 + Math.floor(a / 2) * 4.5;
        bins.push({
          id: `BIN-A${a + 1}-B${String(b + 1).padStart(2, "0")}-L${lv}`,
          code: `A${a + 1}-${String(b + 1).padStart(2, "0")}-L${lv}`,
          aisle: a + 1,
          bay: b + 1,
          level: lv,
          x: -14 + b * (stressMode ? 1.05 : 2.8),
          y: 0.55 + (lv - 1) * 1.35,
          z: zBand,
          sku,
          qty: sku ? 4 + (idx % 18) : 0,
          picksLast24h: sku ? (idx * 7) % 45 : 0,
        });
      }
    }
  }
  return bins;
}

function InstancedBins({
  bins,
  maxLevel,
  heatmapOn,
  searchQuery,
  selectedBinId,
}: {
  bins: WarehouseBin[];
  maxLevel: number;
  heatmapOn: boolean;
  searchQuery: string;
  selectedBinId: string;
}) {
  const meshRef = useRef<InstancedMesh>(null);
  const q = searchQuery.trim().toLowerCase();

  const visibleBins = useMemo(
    () => bins.filter((b) => b.level <= maxLevel),
    [bins, maxLevel],
  );

  useEffect(() => {
    const mesh = meshRef.current;
    if (!mesh) return;
    const dummy = new Object3D();
    const color = new Color();
    for (let i = 0; i < visibleBins.length; i++) {
      const b = visibleBins[i]!;
      dummy.position.set(b.x, b.y, b.z);
      dummy.scale.set(0.85, 0.72, 0.95);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      const matches =
        q.length > 0 &&
        (b.code.toLowerCase().includes(q) ||
          (b.sku?.toLowerCase().includes(q) ?? false));
      if (b.id === selectedBinId || matches) {
        color.set("#5ef3d3");
      } else if (!b.sku) {
        color.set("#334155");
      } else if (heatmapOn) {
        color.set(
          b.picksLast24h > 30
            ? "#ef4444"
            : b.picksLast24h > 15
              ? "#f59e0b"
              : "#10b981",
        );
      } else {
        color.set(b.sku === "KIT-A" ? "#f5b041" : "#3b82f6");
      }
      mesh.setColorAt(i, color);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }, [visibleBins, heatmapOn, q, selectedBinId]);

  return (
    <instancedMesh
      key={`bins-${visibleBins.length}`}
      ref={meshRef}
      args={[undefined, undefined, Math.max(1, visibleBins.length)]}
    >
      <boxGeometry args={[1, 1, 1]} />
      <meshStandardMaterial roughness={0.55} metalness={0.18} />
    </instancedMesh>
  );
}

export default function RobotizedWarehouse3D({
  member,
  siteId,
  onBackToWorld,
}: {
  member: Membership;
  siteId: string | null;
  onBackToWorld?: () => void;
}) {
  const [stressMode, setStressMode] = useState(false);
  const [maxLevel, setMaxLevel] = useState(4);
  const [heatmapOn, setHeatmapOn] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [lowBatteryFault, setLowBatteryFault] = useState(false);
  const [deadlockScenario, setDeadlockScenario] = useState(false);
  const [asrsCycleS, setAsrsCycleS] = useState(6);
  const [scanInput, setScanInput] = useState("KIT-A");
  const [scanFeedback, setScanFeedback] = useState<string | null>(null);
  const [shortPickTriggered, setShortPickTriggered] = useState(false);
  const [view2D, setView2D] = useState(false);
  const [selectedBinId, setSelectedBinId] = useState("BIN-A1-B01-L1");
  const floorTex = useIndustrialFloorTexture("concrete", 14);

  const snapshotQuery = useQuery({
    queryKey: ["twin", member.tenantId, "wh-snap", siteId ?? ""],
    enabled: !!siteId,
    queryFn: () =>
      api<TwinSnapshotV2>(
        `twin/scenes/${siteId}/snapshot?sceneType=WAREHOUSE`,
        member.tenantId,
      ),
  });

  const bins = useMemo(() => generateBins(stressMode), [stressMode]);
  const occupiedCount = useMemo(
    () => bins.filter((b) => b.sku !== null).length,
    [bins],
  );
  const selectedBin = useMemo(
    () => bins.find((b) => b.id === selectedBinId) ?? bins[0]!,
    [bins, selectedBinId],
  );

  // Real DT-S03 Deadlock Detection & Deterministic Yield Resolution
  const deadlockResult = useMemo(() => {
    const table = new SpatiotemporalReservationTable();
    table.tryReserve({
      resourceId: "w-e2",
      agentId: "AMR-01",
      startS: 0,
      endS: 12,
      priority: 2,
    });
    const conflict = table.tryReserve({
      resourceId: "w-e2",
      agentId: "AMR-02",
      startS: 4,
      endS: 16,
      priority: 1,
    });
    const cycles = detectWaitForDeadlocks([
      { waiter: "AMR-01", holder: "AMR-02" },
      { waiter: "AMR-02", holder: "AMR-01" },
    ]);
    const agents: VirtualAgent[] = [
      {
        id: "AMR-01",
        kind: "AMR",
        state: "waiting",
        currentNodeId: "AISLE-W",
        targetNodeId: "STAGING-01",
        batteryPct: lowBatteryFault ? 14 : 78,
        capacityKg: 300,
        speedMs: 1.5,
        carryingCargoId: "PAL-KIT-A-01",
        priority: 2,
        waitTicks: 3,
        route: ["AISLE-W", "AISLE-MID", "AISLE-E", "STAGING-01"],
      },
      {
        id: "AMR-02",
        kind: "AMR",
        state: "waiting",
        currentNodeId: "AISLE-MID",
        targetNodeId: "DOCK-01",
        batteryPct: 68,
        capacityKg: 300,
        speedMs: 1.5,
        carryingCargoId: "PAL-MTR-02",
        priority: 1,
        waitTicks: 3,
        route: ["AISLE-MID", "AISLE-W", "DOCK-01"],
      },
    ];
    const resolution =
      cycles.length > 0
        ? resolveDeadlockByYield(WH_GRAPH, cycles[0]!, agents)
        : { resolved: false, reason: "Sem deadlock." };
    return { conflict, cycles, resolution };
  }, [lowBatteryFault]);

  // Real A* Path for AMR-01 (either charging route on DT-S02 or picking route to staging)
  const amrRoute = useMemo(() => {
    const goal = lowBatteryFault ? "CHARGER-01" : "STAGING-01";
    const path = findPathAStar(WH_GRAPH, "DOCK-01", goal, "AMR");
    const valid = verifyPath(WH_GRAPH, path.nodeIds, "AMR").valid;
    return { path, valid, goal };
  }, [lowBatteryFault]);

  const forkliftPose = useMemo(
    () =>
      evaluateMechanismPose(
        {
          assetRef: "forklift-counterbalance",
          startMs: 0,
          endMs: 20000,
          state: "RUNNING",
        },
        asrsCycleS * 1000,
      ),
    [asrsCycleS],
  );

  const asrsPose = useMemo(
    () =>
      evaluateMechanismPose(
        {
          assetRef: "asrs-stacker-crane",
          startMs: 0,
          endMs: 20000,
          state: shortPickTriggered ? "PAUSED" : "RUNNING",
          interruptedAtMs: shortPickTriggered ? asrsCycleS * 1000 : null,
        },
        asrsCycleS * 1000,
      ),
    [asrsCycleS, shortPickTriggered],
  );

  const handleScanValidate = () => {
    const expected = selectedBin.sku ?? "";
    if (!expected) {
      setScanFeedback(
        `REJEITADO: Bin ${selectedBin.code} está vazio (sem saldo).`,
      );
    } else if (scanInput.trim().toUpperCase() !== expected) {
      setScanFeedback(
        `REJEITADO: Código lido '${scanInput}' diverge do SKU esperado '${expected}' no bin ${selectedBin.code}.`,
      );
    } else {
      setScanFeedback(
        `Simulação de picking de ${expected} validado no bin ${selectedBin.code} com posse única transferida ao AMR-01.`,
      );
    }
  };

  return (
    <div className="twin-wb" data-testid="robotized-warehouse-3d">
      <div className="twin-wb-bar">
        <div>
          <p className="eyebrow">
            Onda 3D-08 · Armazém Robotizado · Referência do Core · revisão{" "}
            {snapshotQuery.data?.sceneRevision ?? "indisponível"}
          </p>
          <h2>
            Robotized Warehouse 3D (Instanced Bins, AMR, Empilhadeira & AS/RS)
          </h2>
        </div>
        <div className="twin-wb-badges">
          {onBackToWorld && (
            <button type="button" onClick={onBackToWorld}>
              ← Voltar ao Mundo
            </button>
          )}
          <span
            className="twin-pill"
            data-tone="live"
            data-testid="wh-bin-count"
          >
            Bins: {bins.length} ({occupiedCount} ocupados)
          </span>
          <span className="twin-pill" data-tone="accent">
            Rota AMR: {amrRoute.valid ? "PASS" : "ERRO"} (
            {amrRoute.path.nodeIds.join("→")})
          </span>
          <span
            className="twin-pill"
            data-tone={lowBatteryFault ? "warn" : "live"}
          >
            AMR-01 Bateria: {lowBatteryFault ? "14% → Recarga" : "78%"}
          </span>
        </div>
      </div>

      <div className="twin-wb-bar">
        <div className="flex flex-wrap gap-2 items-center">
          <button
            type="button"
            aria-pressed={stressMode}
            data-testid="wh-toggle-stress"
            onClick={() => setStressMode((v) => !v)}
          >
            {stressMode ? "Stress 1.080 Bins: ON" : "Ativar Stress ≥1.000 Bins"}
          </button>
          <button
            type="button"
            aria-pressed={deadlockScenario}
            data-testid="wh-toggle-deadlock"
            onClick={() => setDeadlockScenario((v) => !v)}
          >
            <ShieldAlert size={15} />{" "}
            {deadlockScenario
              ? "Limpar Deadlock DT-S03"
              : "Simular Deadlock Corredor (DT-S03)"}
          </button>
          <button
            type="button"
            aria-pressed={lowBatteryFault}
            data-testid="wh-toggle-battery"
            onClick={() => setLowBatteryFault((v) => !v)}
          >
            <BatteryCharging size={15} />{" "}
            {lowBatteryFault ? "Bateria Normal" : "Bateria Baixa AMR (DT-S02)"}
          </button>
          <button
            type="button"
            aria-pressed={shortPickTriggered}
            onClick={() => setShortPickTriggered((v) => !v)}
          >
            {shortPickTriggered ? "Resolver Short Pick" : "Simular Short Pick"}
          </button>
          <button
            type="button"
            onClick={() => setAsrsCycleS((s) => (s + 3) % 20)}
          >
            Ciclo AS/RS + Empilhadeira (t={asrsCycleS}s)
          </button>
        </div>
        <div className="flex flex-wrap gap-2 items-center">
          <label className="text-xs">
            Corte Níveis (1–{maxLevel})
            <input
              type="range"
              min={1}
              max={4}
              value={maxLevel}
              onChange={(e) => setMaxLevel(Number(e.target.value))}
            />
          </label>
          <button
            type="button"
            aria-pressed={heatmapOn}
            onClick={() => setHeatmapOn((v) => !v)}
          >
            Mapa de Calor (Picks)
          </button>
          <button
            type="button"
            aria-pressed={view2D}
            onClick={() => setView2D((v) => !v)}
          >
            <Eye size={15} /> {view2D ? "Voltar ao 3D" : "Planta 2D"}
          </button>
        </div>
      </div>

      {deadlockScenario && (
        <p role="status" data-testid="wh-deadlock-result">
          <strong>DT-S03 Reserva & Deadlock:</strong> Conflito detectado em{" "}
          <code>w-e2</code> (próximo livre t=
          {deadlockResult.conflict.earliestFreeS}s) · Ciclos wait-for:{" "}
          {deadlockResult.cycles.length} ·{" "}
          <strong>{deadlockResult.resolution.reason}</strong>
        </p>
      )}

      <div className="twin-wb-grid">
        <aside className="twin-panel" aria-label="Busca de Bins e Scan">
          <strong>Bins & Picking ({bins.length})</strong>
          <input
            type="search"
            placeholder="Buscar bin ou SKU (ex: KIT-A)…"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
          <ul className="twin-tree-list" style={{ maxHeight: 220 }}>
            {bins
              .filter(
                (b) =>
                  !searchQuery ||
                  b.code.toLowerCase().includes(searchQuery.toLowerCase()) ||
                  (b.sku?.toLowerCase().includes(searchQuery.toLowerCase()) ??
                    false),
              )
              .slice(0, 24)
              .map((b) => (
                <li key={b.id}>
                  <button
                    type="button"
                    className="twin-tree-item"
                    aria-pressed={selectedBin.id === b.id}
                    onClick={() => setSelectedBinId(b.id)}
                  >
                    <span>{b.code}</span>
                    <small>
                      {b.sku ?? "VAZIO"} ({b.qty})
                    </small>
                  </button>
                </li>
              ))}
          </ul>

          <strong>
            <ScanBarcode size={14} /> Scan de Conferência (WHD-04)
          </strong>
          <div className="flex flex-col gap-2">
            <input
              type="text"
              aria-label="Código SKU escaneado"
              style={{ width: "100%", minWidth: 0 }}
              value={scanInput}
              onChange={(e) => setScanInput(e.target.value)}
            />
            <button
              type="button"
              className="primary"
              data-testid="wh-validate-scan"
              onClick={handleScanValidate}
            >
              Validar Scan
            </button>
          </div>
          {scanFeedback && (
            <p className="text-xs" role="status" data-testid="wh-scan-feedback">
              {scanFeedback}
            </p>
          )}
        </aside>

        <section
          className="twin-viewport-shell"
          aria-label="Viewport Armazém 3D"
        >
          {view2D ? (
            <div className="twin-fallback">
              <p className="twin-fallback-banner">
                Planta 2D equivalente do armazém ({bins.length} bins, rota AMR e
                siding de resolução de deadlock).
              </p>
              <div className="twin-fallback-svg-wrap">
                <svg viewBox="-20 -16 40 32" className="twin-fallback-svg">
                  {WH_GRAPH.edges.map((e) => {
                    const a = WH_GRAPH.nodes.find(
                      (n) => n.id === e.fromNodeId,
                    )!;
                    const b = WH_GRAPH.nodes.find((n) => n.id === e.toNodeId)!;
                    return (
                      <line
                        key={e.id}
                        x1={a.x}
                        y1={a.z}
                        x2={b.x}
                        y2={b.z}
                        stroke="#38bdf8"
                        strokeWidth={0.5}
                      />
                    );
                  })}
                  {bins.slice(0, 120).map((b) => (
                    <rect
                      key={b.id}
                      x={b.x - 0.3}
                      y={b.z - 0.3}
                      width={0.6}
                      height={0.6}
                      fill={b.sku ? "#f5b041" : "#475569"}
                    />
                  ))}
                </svg>
              </div>
            </div>
          ) : (
            <div className="twin-viewport-canvas">
              <Canvas
                shadows
                dpr={[1, 1.5]}
                camera={{ position: [22, 18, 22], fov: 42 }}
              >
                <color attach="background" args={["#0b1622"]} />
                <StudioEnvironment
                  center={[0, 0, 0]}
                  radius={26}
                  envIntensity={0.9}
                  keyIntensity={1.7}
                />
                <mesh
                  rotation={[-Math.PI / 2, 0, 0]}
                  position={[0, -0.02, 0]}
                  receiveShadow
                >
                  <planeGeometry args={[52, 34]} />
                  <meshStandardMaterial
                    map={floorTex ?? undefined}
                    color="#233748"
                    roughness={0.7}
                    metalness={0.14}
                  />
                </mesh>
                <gridHelper args={[48, 24, "#294154", "#172533"]} />

                {/* Validated AMR navigation aisle lines */}
                {WH_GRAPH.edges.map((e) => {
                  const a = WH_GRAPH.nodes.find((n) => n.id === e.fromNodeId)!;
                  const b = WH_GRAPH.nodes.find((n) => n.id === e.toNodeId)!;
                  return (
                    <Line
                      key={e.id}
                      points={[
                        [a.x, 0.08, a.z],
                        [b.x, 0.08, b.z],
                      ]}
                      color={
                        deadlockScenario && e.id === "w-e2"
                          ? "#f59e0b"
                          : "#38bdf8"
                      }
                      lineWidth={2.2}
                    />
                  );
                })}

                {/* Instanced 120 or 1,080 bins */}
                <InstancedBins
                  bins={bins}
                  maxLevel={maxLevel}
                  heatmapOn={heatmapOn}
                  searchQuery={searchQuery}
                  selectedBinId={selectedBin.id}
                />

                {/* Real articulated GLB warehouse equipment */}
                <GlbEntityMesh
                  id="AMR-01"
                  assetRef="amr-carrier"
                  positionM={lowBatteryFault ? [-14, 0, -8] : [-8, 0, 0]}
                  rotationQuat={[0, 0, 0, 1]}
                  bboxM={[1.2, 0.6, 0.9]}
                  state={lowBatteryFault ? "WARNING" : "RUNNING"}
                />
                <GlbEntityMesh
                  id="AMR-02"
                  assetRef="amr-carrier"
                  positionM={deadlockScenario ? [0, 0, -6] : [0, 0, 0]}
                  rotationQuat={[0, 0, 0, 1]}
                  bboxM={[1.2, 0.6, 0.9]}
                  state="RUNNING"
                />
                <GlbEntityMesh
                  id="CHARGER-01"
                  assetRef="amr-charger"
                  positionM={[-15.5, 0, -8]}
                  rotationQuat={[0, 0, 0, 1]}
                  bboxM={[1.0, 1.4, 0.8]}
                  state="RUNNING"
                />
                <GlbEntityMesh
                  id="FORK-01"
                  assetRef="forklift-counterbalance"
                  positionM={[11, 0, 0]}
                  rotationQuat={[0, 0, 0, 1]}
                  bboxM={[2.4, 2.3, 1.3]}
                  state="RUNNING"
                  jointOverrides={forkliftPose.jointOverrides}
                />
                <GlbEntityMesh
                  id="ASRS-01"
                  assetRef="asrs-stacker-crane"
                  positionM={[0, 0, 2.1]}
                  rotationQuat={[0, 0, 0, 1]}
                  bboxM={[2.0, 6.0, 1.6]}
                  state={shortPickTriggered ? "WARNING" : "RUNNING"}
                  jointOverrides={asrsPose.jointOverrides}
                />
                <GlbEntityMesh
                  id="DOCK-01"
                  assetRef="loading-dock"
                  positionM={[-17, 0, 0]}
                  rotationQuat={[0, 0, 0, 1]}
                  bboxM={[3.0, 3.2, 3.6]}
                  state="IDLE"
                />

                <OrbitControls makeDefault maxPolarAngle={Math.PI / 2.05} />
              </Canvas>
            </div>
          )}
        </section>

        <aside className="twin-panel" aria-label="Inspetor de Bin e AS/RS">
          <strong>Inspetor WMS 3D</strong>
          <h3>{selectedBin.code}</h3>
          <dl className="twin-kv">
            <dt>SKU / Lote</dt>
            <dd>{selectedBin.sku ?? "Vazio"}</dd>
            <dt>Saldo</dt>
            <dd>{selectedBin.qty} un. (fonte única)</dd>
            <dt>Picks 24h</dt>
            <dd>{selectedBin.picksLast24h}</dd>
            <dt>AS/RS Lock</dt>
            <dd>
              {shortPickTriggered
                ? "PAUSADO (Short Pick)"
                : `Exclusivo · ${asrsPose.payloadAttached ? "TOTE-441" : "livre"}`}
            </dd>
            <dt>Deadlock</dt>
            <dd>
              {deadlockResult.resolution.yieldAgentId} →{" "}
              {deadlockResult.resolution.retreatNodeId}
            </dd>
          </dl>
        </aside>
      </div>
    </div>
  );
}
