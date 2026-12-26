import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas } from "@react-three/fiber";
import { Line, OrbitControls } from "@react-three/drei";
import { Color, InstancedMesh, Object3D } from "three";
import { Cpu, GitBranch, Play, ShieldAlert } from "lucide-react";
import {
  detectWaitForDeadlocks,
  evaluateRoadCorridorEta,
  resolveDeadlockByYield,
  runLogicalAgentBatch,
  SpatiotemporalReservationTable,
  type NavGraph,
  type VirtualAgent,
} from "../engine/navigation/multiAgentNav";

const CROSSING_GRAPH: NavGraph = {
  nodes: [
    { id: "N-W", x: -16, y: 0, z: 0, allowedAgents: ["AMR", "AGV"] },
    { id: "N-X", x: 0, y: 0, z: 0, allowedAgents: ["AMR", "AGV"] },
    { id: "N-E", x: 16, y: 0, z: 0, allowedAgents: ["AMR", "AGV"] },
    { id: "N-N", x: 0, y: 0, z: -12, allowedAgents: ["AMR", "AGV"] },
    { id: "N-S", x: 0, y: 0, z: 12, allowedAgents: ["AMR", "AGV"] },
    { id: "N-YIELD", x: -8, y: 0, z: -7, allowedAgents: ["AMR", "AGV"] },
  ],
  edges: [
    {
      id: "x-w",
      fromNodeId: "N-W",
      toNodeId: "N-X",
      widthM: 2.4,
      maxSpeedMs: 1.8,
      bidirectional: true,
      capacity: 1,
    },
    {
      id: "x-e",
      fromNodeId: "N-X",
      toNodeId: "N-E",
      widthM: 2.4,
      maxSpeedMs: 1.8,
      bidirectional: true,
      capacity: 1,
    },
    {
      id: "x-n",
      fromNodeId: "N-N",
      toNodeId: "N-X",
      widthM: 2.4,
      maxSpeedMs: 1.8,
      bidirectional: true,
      capacity: 1,
    },
    {
      id: "x-s",
      fromNodeId: "N-X",
      toNodeId: "N-S",
      widthM: 2.4,
      maxSpeedMs: 1.8,
      bidirectional: true,
      capacity: 1,
    },
    {
      id: "x-yield",
      fromNodeId: "N-X",
      toNodeId: "N-YIELD",
      widthM: 2.4,
      maxSpeedMs: 1.4,
      bidirectional: true,
      capacity: 1,
    },
  ],
};

function InstancedVisualAgents({
  activeCount,
  tick,
}: {
  activeCount: number;
  tick: number;
}) {
  const ref = useRef<InstancedMesh>(null);
  useEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const dummy = new Object3D();
    const color = new Color();
    for (let i = 0; i < activeCount; i++) {
      const lane = i % 6;
      const angle = (i * 0.27 + tick * 0.12) % (Math.PI * 2);
      const radius = 5 + lane * 2.1;
      dummy.position.set(
        Math.cos(angle) * radius,
        0.38,
        Math.sin(angle) * (radius * 0.68),
      );
      dummy.rotation.set(0, -angle, 0);
      dummy.scale.set(0.7, 0.55, 1.05);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      color.set(i % 9 === 0 ? "#f59e0b" : i % 4 === 0 ? "#5ef3d3" : "#38bdf8");
      mesh.setColorAt(i, color);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }, [activeCount, tick]);

  return (
    <instancedMesh ref={ref} args={[undefined, undefined, activeCount]}>
      <boxGeometry args={[1, 1, 1]} />
      <meshStandardMaterial roughness={0.45} metalness={0.3} />
    </instancedMesh>
  );
}

export default function MultiAgentTrafficLab() {
  const [agentCount, setAgentCount] = useState(1000);
  const [seed, setSeed] = useState(42);
  const [laneDetourKm, setLaneDetourKm] = useState(3.5);
  const [visualTick, setVisualTick] = useState(1);
  const [batchResult, setBatchResult] = useState(() =>
    runLogicalAgentBatch(1000, 24, 42),
  );

  const visualActiveCap = Math.min(120, agentCount); // Strict L1 vs L3 separation (NAV-08, PERF3D-12)

  const deadlockAudit = useMemo(() => {
    const table = new SpatiotemporalReservationTable();
    table.tryReserve({
      resourceId: "N-X",
      agentId: "AGV-A",
      startS: 0,
      endS: 10,
      priority: 3,
    });
    const conflict = table.tryReserve({
      resourceId: "N-X",
      agentId: "AGV-B",
      startS: 4,
      endS: 14,
      priority: 1,
    });
    const cycles = detectWaitForDeadlocks([
      { waiter: "AGV-A", holder: "AGV-B" },
      { waiter: "AGV-B", holder: "AGV-A" },
    ]);
    const agents: VirtualAgent[] = [
      {
        id: "AGV-A",
        kind: "AGV",
        state: "waiting",
        currentNodeId: "N-W",
        targetNodeId: "N-E",
        batteryPct: 84,
        capacityKg: 500,
        speedMs: 1.8,
        carryingCargoId: "KIT-A-01",
        priority: 3,
        waitTicks: 2,
        route: ["N-W", "N-X", "N-E"],
      },
      {
        id: "AGV-B",
        kind: "AGV",
        state: "waiting",
        currentNodeId: "N-X",
        targetNodeId: "N-W",
        batteryPct: 71,
        capacityKg: 500,
        speedMs: 1.8,
        carryingCargoId: "KIT-A-02",
        priority: 1,
        waitTicks: 2,
        route: ["N-X", "N-W"],
      },
    ];
    const resolution = resolveDeadlockByYield(
      CROSSING_GRAPH,
      cycles[0]!,
      agents,
    );
    return { conflict, cycles, resolution };
  }, []);

  const roadEta = useMemo(
    () =>
      evaluateRoadCorridorEta({
        distanceM: 12000,
        freeFlowSpeedMs: 16.6,
        vehicleCount: 240,
        laneCapacityVehPerKm: 40,
        signalRedFraction: 0.35,
        laneClosedDetourM: laneDetourKm * 1000,
      }),
    [laneDetourKm],
  );

  const runBatch = () => {
    setBatchResult(runLogicalAgentBatch(agentCount, 24, seed));
    setVisualTick((t) => t + 1);
  };

  return (
    <div className="twin-wb" data-testid="multiagent-nav-lab">
      <div className="twin-wb-bar">
        <div>
          <p className="eyebrow">
            Onda 3D-13 · Navegação Multiagente, Reservas Espaço-Temporais & Lote
            1k
          </p>
          <h2>
            Controle de Tráfego, Deadlock & Benchmark 1.000 Agentes Lógicos
          </h2>
        </div>
        <div className="twin-wb-badges">
          <span
            className="twin-pill"
            data-tone="live"
            data-testid="nav-batch-badge"
          >
            L1 Lógicos: {batchResult.agentCount} · L3 Visuais Instanciados:{" "}
            {visualActiveCap}
          </span>
          <span className="twin-pill" data-tone="accent" data-testid="nav-hash">
            Hash: {batchResult.eventHash} · {batchResult.durationMs} ms
          </span>
          <span className="twin-pill" data-tone="live">
            Starvation: {batchResult.starvationDetected}
          </span>
        </div>
      </div>

      <div className="twin-wb-bar">
        <div className="flex flex-wrap gap-3 items-center">
          <label className="text-xs">
            Agentes Lógicos (24h)
            <input
              type="number"
              min={100}
              max={2000}
              step={100}
              style={{ width: 90 }}
              value={agentCount}
              onChange={(e) => setAgentCount(Number(e.target.value))}
            />
          </label>
          <label className="text-xs">
            Seed Determinística
            <input
              type="number"
              style={{ width: 78 }}
              value={seed}
              onChange={(e) => setSeed(Number(e.target.value))}
            />
          </label>
          <label className="text-xs">
            Desvio Rodoviário (km)
            <input
              type="number"
              step={0.5}
              min={0}
              max={30}
              style={{ width: 76 }}
              value={laneDetourKm}
              onChange={(e) => setLaneDetourKm(Number(e.target.value))}
            />
          </label>
          <button
            type="button"
            className="primary"
            data-testid="nav-run-batch"
            onClick={runBatch}
          >
            <Play size={15} /> Executar Lote 24h (NAV-08)
          </button>
        </div>
      </div>

      <div className="twin-wb-grid">
        <aside className="twin-panel" aria-label="Auditoria Deadlock e ETA">
          <strong>
            <ShieldAlert size={14} /> Deadlock & Reservas (NAV-03)
          </strong>
          <dl className="twin-kv">
            <dt>Conflito</dt>
            <dd>
              N-X bloqueado por {deadlockAudit.conflict.conflictAgentId} (livre
              em {deadlockAudit.conflict.earliestFreeS}s)
            </dd>
            <dt>Ciclos</dt>
            <dd>{deadlockAudit.cycles.length} detectado(s)</dd>
            <dt>Resolução</dt>
            <dd data-testid="nav-deadlock-resolution">
              {deadlockAudit.resolution.yieldAgentId} recua →{" "}
              {deadlockAudit.resolution.retreatNodeId}
            </dd>
          </dl>
          <strong>
            <GitBranch size={14} /> Tráfego Rodoviário (NAV-06)
          </strong>
          <dl className="twin-kv">
            <dt>Fluxo Livre</dt>
            <dd>{roadEta.freeFlowEtaS} s</dd>
            <dt>Congestionado</dt>
            <dd>
              {roadEta.congestedEtaS} s (+{roadEta.delayS} s)
            </dd>
            <dt>Vel. Média</dt>
            <dd>{roadEta.avgSpeedMs} m/s</dd>
          </dl>
        </aside>

        <section
          className="twin-viewport-shell"
          aria-label="Viewport Tráfego Multiagente"
        >
          <div className="twin-viewport-canvas">
            <Canvas dpr={[1, 1.5]} camera={{ position: [0, 26, 28], fov: 44 }}>
              <color attach="background" args={["#0d1926"]} />
              <ambientLight intensity={0.7} />
              <directionalLight position={[18, 28, 14]} intensity={1.1} />
              <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.02, 0]}>
                <planeGeometry args={[48, 36]} />
                <meshStandardMaterial color="#182633" roughness={0.88} />
              </mesh>
              <gridHelper args={[44, 22, "#294154", "#172533"]} />
              {CROSSING_GRAPH.edges.map((e) => {
                const a = CROSSING_GRAPH.nodes.find(
                  (n) => n.id === e.fromNodeId,
                )!;
                const b = CROSSING_GRAPH.nodes.find(
                  (n) => n.id === e.toNodeId,
                )!;
                return (
                  <Line
                    key={e.id}
                    points={[
                      [a.x, 0.08, a.z],
                      [b.x, 0.08, b.z],
                    ]}
                    color={e.id === "x-yield" ? "#f59e0b" : "#5ef3d3"}
                    lineWidth={2.6}
                  />
                );
              })}
              <InstancedVisualAgents
                activeCount={visualActiveCap}
                tick={visualTick}
              />
              <OrbitControls makeDefault />
            </Canvas>
          </div>
        </section>

        <aside className="twin-panel" aria-label="Resultados Batch 1k Agentes">
          <strong>
            <Cpu size={14} /> Métricas do Lote 24h (PERF3D-03)
          </strong>
          <dl className="twin-kv">
            <dt>Missões</dt>
            <dd data-testid="nav-missions">
              {batchResult.completedMissions.toLocaleString("pt-BR")}
            </dd>
            <dt>Recargas AMR</dt>
            <dd>{batchResult.chargingStops.toLocaleString("pt-BR")}</dd>
            <dt>Deadlocks</dt>
            <dd>{batchResult.deadlocksResolved} resolvidos</dd>
            <dt>Eventos</dt>
            <dd>{batchResult.eventsGenerated.toLocaleString("pt-BR")}</dd>
            <dt>Tempo Lote</dt>
            <dd>{batchResult.durationMs} ms (meta ≤ 120.000 ms)</dd>
            <dt>Hash Lógico</dt>
            <dd>{batchResult.eventHash}</dd>
          </dl>
          <p className="text-xs" style={{ color: "var(--sub)", margin: 0 }}>
            Escala lógica L1 desacoplada da renderização L3 (limite de{" "}
            {visualActiveCap} agentes instanciados em tela sem criar 1.000 rigs
            WebGL ou corpos Rapier).
          </p>
        </aside>
      </div>
    </div>
  );
}
