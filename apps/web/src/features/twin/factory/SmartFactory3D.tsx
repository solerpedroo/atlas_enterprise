import { useMemo, useState } from "react";
import { Canvas } from "@react-three/fiber";
import { Line, OrbitControls } from "@react-three/drei";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Cpu, Eye, Play, RotateCcw } from "lucide-react";
import { api } from "../../../session";
import type { Membership } from "../../../Jobs";
import { GlbEntityMesh } from "../assets/GlbEntityMesh";
import {
  StudioEnvironment,
  useIndustrialFloorTexture,
} from "../engine/renderer/StudioEnvironment";
import { solveRobot6AxisIK } from "../engine/kinematics/ikSolver";
import {
  evaluateMechanismPose,
  type MechanismMotionSpan,
} from "../engine/kinematics/motionEvaluator";
import {
  findPathAStar,
  verifyPath,
  type NavGraph,
} from "../engine/navigation/multiAgentNav";
import type { TwinSnapshotV2 } from "../engine/scene/contract";

interface FactoryStation {
  id: string;
  code: string;
  name: string;
  assetRef: string;
  positionM: [number, number, number];
  bboxM: [number, number, number];
  utilizationPct: number;
  status: "RUNNING" | "IDLE" | "FAULT";
}

const FACTORY_AGV_GRAPH: NavGraph = {
  nodes: [
    { id: "BUF-IN", x: -12, y: 0, z: 7, allowedAgents: ["AGV"] },
    { id: "CELL-PRESS", x: -5, y: 0, z: 7, allowedAgents: ["AGV"] },
    { id: "CELL-CNC", x: 3, y: 0, z: 7, allowedAgents: ["AGV"] },
    { id: "CELL-QA", x: 11, y: 0, z: 7, allowedAgents: ["AGV"] },
    { id: "BUF-OUT", x: 16, y: 0, z: 2, allowedAgents: ["AGV"] },
  ],
  edges: [
    {
      id: "agv-1",
      fromNodeId: "BUF-IN",
      toNodeId: "CELL-PRESS",
      widthM: 2.6,
      maxSpeedMs: 1.8,
      bidirectional: true,
      capacity: 1,
    },
    {
      id: "agv-2",
      fromNodeId: "CELL-PRESS",
      toNodeId: "CELL-CNC",
      widthM: 2.6,
      maxSpeedMs: 1.8,
      bidirectional: true,
      capacity: 1,
    },
    {
      id: "agv-3",
      fromNodeId: "CELL-CNC",
      toNodeId: "CELL-QA",
      widthM: 2.6,
      maxSpeedMs: 1.8,
      bidirectional: true,
      capacity: 1,
    },
    {
      id: "agv-4",
      fromNodeId: "CELL-QA",
      toNodeId: "BUF-OUT",
      widthM: 2.6,
      maxSpeedMs: 1.8,
      bidirectional: true,
      capacity: 1,
    },
  ],
};

export default function SmartFactory3D({
  member,
  siteId,
  orderRef = "KIT-A",
  onBackToWorld,
}: {
  member: Membership;
  siteId: string | null;
  orderRef?: string;
  onBackToWorld?: () => void;
}) {
  const [cycleStep, setCycleStep] = useState(8); // 0..20 KIT-A units processed
  const [cncFaulted, setCncFaulted] = useState(false);
  const [faultTimeS, setFaultTimeS] = useState<number | null>(null);
  const [heatmapOn, setHeatmapOn] = useState(false);
  const [roofCutaway, setRoofCutaway] = useState(true);
  const [topDown, setTopDown] = useState(false);
  const [view2D, setView2D] = useState(false);
  const [selectedId, setSelectedId] = useState("ROBOT-01");
  const floorTex = useIndustrialFloorTexture("concrete", 12);

  const snapshotQuery = useQuery({
    queryKey: ["twin", member.tenantId, "factory-snap", siteId ?? ""],
    enabled: !!siteId,
    queryFn: () =>
      api<TwinSnapshotV2>(
        `twin/scenes/${siteId}/snapshot?sceneType=FACTORY`,
        member.tenantId,
      ),
  });

  // Strict conservation of 20 KIT-A units across raw buffer, WIP, inspected good, and buffer blocked (E3D-05)
  const totalKitA = 20;
  const completedGood = Math.min(totalKitA, cycleStep);
  const wipInRobot = completedGood < totalKitA && !cncFaulted ? 1 : 0;
  const blockedQueue = cncFaulted ? Math.min(totalKitA - completedGood, 4) : 0;
  const rawRemaining = Math.max(
    0,
    totalKitA - completedGood - wipInRobot - blockedQueue,
  );
  const conservationSum =
    rawRemaining + wipInRobot + blockedQueue + completedGood;

  const logicalClockMs = cycleStep * 4500;
  const robotSpan: MechanismMotionSpan = useMemo(
    () => ({
      assetRef: "robot-6axis",
      startMs: 0,
      endMs: 90000,
      state: cncFaulted ? "INTERRUPTED" : "RUNNING",
      interruptedAtMs: faultTimeS != null ? faultTimeS * 1000 : null,
    }),
    [cncFaulted, faultTimeS],
  );

  const robotPose = useMemo(
    () => evaluateMechanismPose(robotSpan, logicalClockMs),
    [robotSpan, logicalClockMs],
  );
  const ikCheck = useMemo(() => solveRobot6AxisIK([1.15, 1.35, 0.45]), []);

  const pressPose = useMemo(
    () =>
      evaluateMechanismPose(
        {
          assetRef: "hydraulic-press",
          startMs: 0,
          endMs: 90000,
          state: cncFaulted ? "PAUSED" : "RUNNING",
          interruptedAtMs: faultTimeS != null ? faultTimeS * 1000 : null,
        },
        logicalClockMs,
      ),
    [cncFaulted, faultTimeS, logicalClockMs],
  );

  const cncPose = useMemo(
    () =>
      evaluateMechanismPose(
        {
          assetRef: "cnc-mill",
          startMs: 0,
          endMs: 90000,
          state: cncFaulted ? "INTERRUPTED" : "RUNNING",
          interruptedAtMs: faultTimeS != null ? faultTimeS * 1000 : null,
        },
        logicalClockMs,
      ),
    [cncFaulted, faultTimeS, logicalClockMs],
  );

  const agvPath = useMemo(
    () => findPathAStar(FACTORY_AGV_GRAPH, "BUF-IN", "BUF-OUT", "AGV"),
    [],
  );
  const agvPathValid = useMemo(
    () => verifyPath(FACTORY_AGV_GRAPH, agvPath.nodeIds, "AGV").valid,
    [agvPath],
  );

  const stations: FactoryStation[] = useMemo(
    () => [
      {
        id: "PRESS-01",
        code: "PRESS-01",
        name: "Prensa Hidráulica 120t",
        assetRef: "hydraulic-press",
        positionM: [-9, 0, -2],
        bboxM: [3.2, 4.2, 2.8],
        utilizationPct: cncFaulted ? 42 : 84,
        status: cncFaulted ? "IDLE" : "RUNNING",
      },
      {
        id: "CONV-01",
        code: "CONV-01",
        name: "Esteira Transferência Linha A",
        assetRef: "conveyor-straight",
        positionM: [-3, 0, -2],
        bboxM: [5.5, 1.1, 1.4],
        utilizationPct: cncFaulted ? 35 : 88,
        status: cncFaulted ? "IDLE" : "RUNNING",
      },
      {
        id: "ROBOT-01",
        code: "ROBOT-01",
        name: "Braço Articulado 6-DOF (IK)",
        assetRef: "robot-6axis",
        positionM: [1.5, 0, -2],
        bboxM: [2.2, 2.8, 2.2],
        utilizationPct: cncFaulted ? 20 : 91,
        status: cncFaulted ? "FAULT" : "RUNNING",
      },
      {
        id: "CNC-01",
        code: "CNC-01",
        name: "Centro de Usinagem CNC 5 Eixos",
        assetRef: "cnc-mill",
        positionM: [6.5, 0, -2],
        bboxM: [3.5, 3.0, 2.8],
        utilizationPct: cncFaulted ? 0 : 86,
        status: cncFaulted ? "FAULT" : "RUNNING",
      },
      {
        id: "QA-01",
        code: "QA-01",
        name: "Estação de Inspeção Óptica KIT-A",
        assetRef: "inspection-station",
        positionM: [12, 0, -2],
        bboxM: [2.4, 2.3, 2.0],
        utilizationPct: 76,
        status: completedGood > 0 ? "RUNNING" : "IDLE",
      },
    ],
    [cncFaulted, completedGood],
  );

  const selectedStation =
    stations.find((s) => s.id === selectedId) ?? stations[0]!;
  const agvNode =
    FACTORY_AGV_GRAPH.nodes[cycleStep % FACTORY_AGV_GRAPH.nodes.length]!;

  const oeePct = cncFaulted ? 48.2 : 84.6;

  return (
    <div className="twin-wb" data-testid="smart-factory-3d">
      <div className="twin-wb-bar">
        <div>
          <p className="eyebrow">
            Onda 3D-07 · Smart Factory · Ordem {orderRef} · Referência do Core ·
            revisão {snapshotQuery.data?.sceneRevision ?? "indisponível"}
          </p>
          <h2>Fábrica Inteligente 3D (IK 6-DOF, Buffers & OEE)</h2>
        </div>
        <div className="twin-wb-badges">
          {onBackToWorld && (
            <button
              type="button"
              onClick={onBackToWorld}
              data-testid="back-to-world"
            >
              ← Voltar ao Mundo
            </button>
          )}
          <span
            className="twin-pill"
            data-tone={conservationSum === totalKitA ? "live" : "bad"}
            data-testid="factory-conservation"
          >
            Conservação {orderRef}: {completedGood} prontos + {wipInRobot} WIP +{" "}
            {blockedQueue} fila + {rawRemaining} MP = {conservationSum}/
            {totalKitA}
          </span>
          <span
            className="twin-pill"
            data-tone={cncFaulted ? "bad" : "live"}
            data-testid="factory-oee"
          >
            OEE simulado · {oeePct.toFixed(1)}% ·{" "}
            {cncFaulted ? "FALHA CNC-01 (DT-S01)" : "LINHA ATIVA"}
          </span>
        </div>
      </div>

      <div className="twin-wb-bar">
        <div className="flex flex-wrap gap-2 items-center">
          <button
            type="button"
            className="primary"
            disabled={cncFaulted || completedGood >= totalKitA}
            onClick={() => setCycleStep((s) => Math.min(totalKitA, s + 2))}
            data-testid="factory-step-order"
          >
            <Play size={15} /> Avançar Produção (+2 un. {orderRef})
          </button>
          <button
            type="button"
            onClick={() => {
              setCycleStep(0);
              setCncFaulted(false);
              setFaultTimeS(null);
            }}
          >
            <RotateCcw size={15} /> Reiniciar Lote
          </button>
          <button
            type="button"
            aria-pressed={cncFaulted}
            data-testid="factory-toggle-fault"
            onClick={() => {
              setCncFaulted((prev) => {
                const next = !prev;
                setFaultTimeS(next ? logicalClockMs / 1000 : null);
                return next;
              });
            }}
          >
            <AlertTriangle size={15} />{" "}
            {cncFaulted
              ? "Restaurar CNC-01 & Replanejar"
              : "Injetar Falha CNC-01 (DT-S01)"}
          </button>
        </div>
        <div className="flex flex-wrap gap-2 items-center">
          <button
            type="button"
            aria-pressed={heatmapOn}
            onClick={() => setHeatmapOn((v) => !v)}
          >
            Mapa de Calor (Utilização)
          </button>
          <button
            type="button"
            aria-pressed={roofCutaway}
            onClick={() => setRoofCutaway((v) => !v)}
          >
            {roofCutaway ? "Corte do Galpão: ON" : "Galpão Fechado"}
          </button>
          <button
            type="button"
            aria-pressed={topDown}
            onClick={() => setTopDown((v) => !v)}
          >
            Câmera Top-Down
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

      {cncFaulted && (
        <p role="alert" data-testid="factory-fault-banner">
          <strong>Interrupção DT-S01 (t={faultTimeS?.toFixed(1)}s):</strong>{" "}
          CNC-01 e ROBOT-01 congelados em posse segura (sem operação durante
          falha). Fila acumulada: {blockedQueue} unidades. Replanejamento
          proposto: redirecionar 2 ordens para turno B (+18 min lead time).
        </p>
      )}

      <div className="twin-wb-grid">
        <aside className="twin-panel" aria-label="Estações da Fábrica">
          <strong>Centros de Trabalho ({stations.length})</strong>
          <ul className="twin-tree-list">
            {stations.map((st) => (
              <li key={st.id}>
                <button
                  type="button"
                  className="twin-tree-item"
                  aria-pressed={selectedStation.id === st.id}
                  onClick={() => setSelectedId(st.id)}
                >
                  <span>{st.code}</span>
                  <small>
                    {st.status} · {st.utilizationPct}%
                  </small>
                </button>
              </li>
            ))}
          </ul>
          <small>
            Rota AGV validada: {agvPathValid ? "PASS" : "ERRO"} (
            {agvPath.nodeIds.join("→")})
          </small>
        </aside>

        <section
          className="twin-viewport-shell"
          aria-label="Viewport Fábrica 3D"
        >
          {view2D ? (
            <div className="twin-fallback">
              <p className="twin-fallback-banner">
                Planta 2D da Smart Factory sincronizada com os 5 centros de
                trabalho, rota AGV e estado de conservação {orderRef}.
              </p>
              <div className="twin-fallback-svg-wrap">
                <svg viewBox="-16 -10 36 22" className="twin-fallback-svg">
                  {stations.map((st) => (
                    <g
                      key={st.id}
                      onClick={() => setSelectedId(st.id)}
                      style={{ cursor: "pointer" }}
                    >
                      <rect
                        x={st.positionM[0] - st.bboxM[0] / 2}
                        y={st.positionM[2] - st.bboxM[2] / 2}
                        width={st.bboxM[0]}
                        height={st.bboxM[2]}
                        fill={
                          st.status === "FAULT"
                            ? "#ef4444"
                            : heatmapOn && st.utilizationPct > 85
                              ? "#f59e0b"
                              : "#10b981"
                        }
                        opacity={0.75}
                      />
                      <text
                        x={st.positionM[0]}
                        y={st.positionM[2]}
                        textAnchor="middle"
                        fill="#fff"
                        fontSize="1.1"
                      >
                        {st.code}
                      </text>
                    </g>
                  ))}
                  <circle
                    cx={agvNode.x}
                    cy={agvNode.z}
                    r={0.9}
                    fill="#38bdf8"
                  />
                </svg>
              </div>
            </div>
          ) : (
            <div className="twin-viewport-canvas">
              <Canvas
                key={topDown ? "top" : "iso"}
                shadows
                dpr={[1, 1.5]}
                camera={{
                  position: topDown ? [2, 34, 0.1] : [18, 14, 19],
                  fov: 42,
                }}
              >
                <color attach="background" args={["#0b1622"]} />
                <StudioEnvironment
                  center={[2, 0, 0]}
                  radius={22}
                  envIntensity={0.95}
                  keyIntensity={1.75}
                />

                {/* Textured industrial epoxy concrete factory floor */}
                <mesh
                  rotation={[-Math.PI / 2, 0, 0]}
                  position={[2, -0.02, 2]}
                  receiveShadow
                >
                  <planeGeometry args={[42, 26]} />
                  <meshStandardMaterial
                    map={floorTex ?? undefined}
                    color="#25394a"
                    roughness={0.68}
                    metalness={0.16}
                  />
                </mesh>
                <gridHelper args={[40, 20, "#2b4257", "#182836"]} />

                {/* Optional hall shell when cutaway is OFF */}
                {!roofCutaway && (
                  <mesh position={[2, 5.5, 2]}>
                    <boxGeometry args={[36, 11, 22]} />
                    <meshStandardMaterial
                      color="#334155"
                      transparent
                      opacity={0.28}
                    />
                  </mesh>
                )}

                {/* Validated AGV corridor line */}
                <Line
                  points={FACTORY_AGV_GRAPH.nodes.map((n) => [n.x, 0.08, n.z])}
                  color="#38bdf8"
                  lineWidth={2.5}
                />

                {/* Articulated 3D industrial assets */}
                {stations.map((st) => (
                  <group key={st.id}>
                    <GlbEntityMesh
                      id={st.id}
                      assetRef={st.assetRef}
                      positionM={st.positionM}
                      rotationQuat={[0, 0, 0, 1]}
                      bboxM={st.bboxM}
                      state={st.status}
                      selected={selectedStation.id === st.id}
                      jointOverrides={
                        st.id === "ROBOT-01"
                          ? robotPose.jointOverrides
                          : st.id === "PRESS-01"
                            ? pressPose.jointOverrides
                            : st.id === "CNC-01"
                              ? cncPose.jointOverrides
                              : undefined
                      }
                      onSelect={(id) => setSelectedId(id)}
                    />
                    {heatmapOn && (
                      <mesh
                        position={[st.positionM[0], 0.08, st.positionM[2]]}
                        rotation={[-Math.PI / 2, 0, 0]}
                      >
                        <circleGeometry args={[2.7, 24]} />
                        <meshBasicMaterial
                          color={
                            st.utilizationPct === 0
                              ? "#ef4444"
                              : st.utilizationPct > 85
                                ? "#f59e0b"
                                : "#10b981"
                          }
                          transparent
                          opacity={0.35}
                        />
                      </mesh>
                    )}
                  </group>
                ))}

                {/* Single-ownership payload attached to robot gripper during active cycle */}
                {wipInRobot === 1 && (
                  <mesh position={[1.5 + 1.15, 1.35, -2 + 0.45]} castShadow>
                    <boxGeometry args={[0.42, 0.34, 0.42]} />
                    <meshStandardMaterial color="#f5b041" roughness={0.4} />
                  </mesh>
                )}

                {/* AGV moving strictly along validated graph node */}
                <GlbEntityMesh
                  id="AGV-01"
                  assetRef="agv-tugger"
                  positionM={[agvNode.x, 0, agvNode.z]}
                  rotationQuat={[0, 0, 0, 1]}
                  bboxM={[1.6, 1.2, 0.9]}
                  state={cncFaulted ? "IDLE" : "RUNNING"}
                  onSelect={() => setSelectedId("CNC-01")}
                />

                <OrbitControls makeDefault maxPolarAngle={Math.PI / 2.05} />
              </Canvas>
            </div>
          )}
        </section>

        <aside className="twin-panel" aria-label="Inspetor de Equipamento">
          <strong>
            <Cpu size={15} /> {selectedStation.code}
          </strong>
          <p className="text-sm" style={{ margin: 0 }}>
            {selectedStation.name}
          </p>
          <span
            className="twin-pill"
            data-tone={selectedStation.status === "FAULT" ? "bad" : "live"}
          >
            {selectedStation.status} · Utilização{" "}
            {selectedStation.utilizationPct}%
          </span>
          <dl className="twin-kv">
            <dt>Ordem simulada</dt>
            <dd>{orderRef} (20 un.)</dd>
            <dt>IK Braço</dt>
            <dd>
              {ikCheck.reachable
                ? `Alcançável (err ${(ikCheck.tipErrorM ?? 0).toFixed(3)} m)`
                : "Rejeitado"}
            </dd>
            <dt>Posse Peça</dt>
            <dd>
              {wipInRobot === 1
                ? `${orderRef}-UNIT-${completedGood + 1} (${robotPose.phase})`
                : "Nenhuma (livre)"}
            </dd>
            <dt>Progresso</dt>
            <dd>
              {completedGood}/{totalKitA} inspecionados
            </dd>
            <dt>Core Site</dt>
            <dd>{snapshotQuery.data?.siteId ?? siteId ?? "Indisponível"}</dd>
          </dl>
        </aside>
      </div>
    </div>
  );
}
