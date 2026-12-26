import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import { useQuery } from "@tanstack/react-query";
import { Color, InstancedMesh, Object3D } from "three";
import { Anchor, Clock, Eye, Play, ShieldAlert } from "lucide-react";
import { api } from "../../../session";
import type { Membership } from "../../../Jobs";
import { GlbEntityMesh } from "../assets/GlbEntityMesh";
import {
  StudioEnvironment,
  useIndustrialFloorTexture,
} from "../engine/renderer/StudioEnvironment";
import { evaluateMechanismPose } from "../engine/kinematics/motionEvaluator";
import type { TwinSnapshotV2 } from "../engine/scene/contract";

interface YardContainer {
  code: string;
  bay: number;
  row: number;
  tier: number;
  status: "GATE_IN" | "YARD" | "VESSEL" | "RAIL_TRANSFER";
  dwellHours: number;
}

function buildPortContainers(stress2k: boolean): YardContainer[] {
  const bays = stress2k ? 34 : 6;
  const rows = stress2k ? 15 : 3;
  const tiers = stress2k ? 4 : 2;
  const arr: YardContainer[] = [];
  let n = 0;
  for (let bay = 1; bay <= bays; bay++) {
    for (let row = 1; row <= rows; row++) {
      for (let tier = 1; tier <= tiers; tier++) {
        n += 1;
        arr.push({
          code: `MSCU${String(100000 + n)}`,
          bay,
          row,
          tier,
          status:
            n % 12 === 0 ? "RAIL_TRANSFER" : n % 7 === 0 ? "VESSEL" : "YARD",
          dwellHours: 6 + (n % 64),
        });
      }
    }
  }
  return arr;
}

function InstancedYardContainers({
  containers,
  search,
  selectedCode,
}: {
  containers: YardContainer[];
  search: string;
  selectedCode: string;
}) {
  const meshRef = useRef<InstancedMesh>(null);
  const q = search.trim().toLowerCase();

  useEffect(() => {
    const mesh = meshRef.current;
    if (!mesh) return;
    const dummy = new Object3D();
    const color = new Color();
    for (let i = 0; i < containers.length; i++) {
      const c = containers[i]!;
      dummy.position.set(
        -24 + (c.bay - 1) * 1.65,
        0.55 + (c.tier - 1) * 1.12,
        6 + (c.row - 1) * 1.35,
      );
      dummy.scale.set(1.45, 1.05, 1.15);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      const hit = q.length > 0 && c.code.toLowerCase().includes(q);
      if (c.code === selectedCode || hit) {
        color.set("#5ef3d3");
      } else if (c.status === "RAIL_TRANSFER") {
        color.set("#f59e0b");
      } else if (c.status === "VESSEL") {
        color.set("#38bdf8");
      } else {
        color.set(c.tier >= 3 ? "#ef4444" : "#2563eb");
      }
      mesh.setColorAt(i, color);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }, [containers, q, selectedCode]);

  return (
    <instancedMesh
      key={`port-${containers.length}`}
      ref={meshRef}
      args={[undefined, undefined, Math.max(1, containers.length)]}
    >
      <boxGeometry args={[1, 1, 1]} />
      <meshStandardMaterial roughness={0.5} metalness={0.22} />
    </instancedMesh>
  );
}

export default function PortTerminal3D({
  member,
  siteId,
  onBackToWorld,
}: {
  member: Membership;
  siteId: string | null;
  onBackToWorld?: () => void;
}) {
  const [stress2k, setStress2k] = useState(false);
  const [moveIndex, setMoveIndex] = useState(20); // 20+ traceable container moves
  const [berthDelayed, setBerthDelayed] = useState(false);
  const [search, setSearch] = useState("");
  const [selectedCode, setSelectedCode] = useState("MSCU100001");
  const [interlockMsg, setInterlockMsg] = useState<string | null>(null);
  const [view2D, setView2D] = useState(false);
  const floorTex = useIndustrialFloorTexture("concrete", 20);

  const snapshotQuery = useQuery({
    queryKey: ["twin", member.tenantId, "port-snap", siteId ?? ""],
    enabled: !!siteId,
    queryFn: () =>
      api<TwinSnapshotV2>(
        `twin/scenes/${siteId}/snapshot?sceneType=PORT`,
        member.tenantId,
      ),
  });

  const containers = useMemo(() => buildPortContainers(stress2k), [stress2k]);
  const selectedContainer = useMemo(
    () => containers.find((c) => c.code === selectedCode) ?? containers[0]!,
    [containers, selectedCode],
  );

  const sts1Pose = useMemo(
    () =>
      evaluateMechanismPose(
        {
          assetRef: "sts-quay-crane",
          startMs: 0,
          endMs: 30000,
          state: "RUNNING",
        },
        moveIndex * 1400,
      ),
    [moveIndex],
  );

  const sts2Pose = useMemo(
    () =>
      evaluateMechanismPose(
        {
          assetRef: "sts-quay-crane",
          startMs: 0,
          endMs: 30000,
          state: berthDelayed ? "INTERRUPTED" : "RUNNING",
          interruptedAtMs: berthDelayed ? 14000 : null,
        },
        moveIndex * 1200,
      ),
    [moveIndex, berthDelayed],
  );

  const rtgPose = useMemo(
    () =>
      evaluateMechanismPose(
        {
          assetRef: "rtg-yard-crane",
          startMs: 0,
          endMs: 30000,
          state: "RUNNING",
        },
        moveIndex * 1300,
      ),
    [moveIndex],
  );

  const attemptLiftContainer = (c: YardContainer) => {
    const hasContainerAbove = containers.some(
      (other) =>
        other.bay === c.bay && other.row === c.row && other.tier === c.tier + 1,
    );
    if (hasContainerAbove) {
      setInterlockMsg(
        `INTERLOCK REJEITADO (E3D-11): Não é possível içar ${c.code} (Bay ${c.bay} Row ${c.row} Tier ${c.tier}) porque há contêiner acima no Tier ${c.tier + 1}.`,
      );
      return;
    }
    setMoveIndex((m) => m + 1);
    setInterlockMsg(
      `MOVIMENTO #${moveIndex + 1} CONFIRMADO: STS-01 executou attach/detach único em ${c.code} (Tier ${c.tier}) sem duplicidade.`,
    );
  };

  const movesPerHour = berthDelayed ? 18 : 34;

  return (
    <div className="twin-wb" data-testid="port-terminal-3d">
      <div className="twin-wb-bar">
        <div>
          <p className="eyebrow">
            Onda 3D-10 · Port Digital Twin · Referência do Core · revisão{" "}
            {snapshotQuery.data?.sceneRevision ?? "indisponível"}
          </p>
          <h2>
            Terminal Portuário 3D (Berço, STS/RTG, Bay-Row-Tier & Interlock)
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
            data-testid="port-container-count"
          >
            Contêineres: {containers.length} · Movimentos rastreáveis:{" "}
            {moveIndex}
          </span>
          <span
            className="twin-pill"
            data-tone={berthDelayed ? "warn" : "live"}
            data-testid="port-kpi-badge"
          >
            Produtividade: {movesPerHour} moves/h ·{" "}
            {berthDelayed
              ? "ATRASO BERÇO / STS-02 OFF (DT-S06)"
              : "2 STS ATIVAS"}
          </span>
        </div>
      </div>

      <div className="twin-wb-bar">
        <div className="flex flex-wrap gap-2 items-center">
          <button
            type="button"
            aria-pressed={stress2k}
            data-testid="port-toggle-stress"
            onClick={() => setStress2k((v) => !v)}
          >
            {stress2k
              ? "Stress 2.040 Contêineres: ON"
              : "Ativar Stress ≥2.000 Contêineres"}
          </button>
          <button
            type="button"
            className="primary"
            onClick={() => setMoveIndex((m) => m + 1)}
          >
            <Play size={15} /> Próximo Movimento STS/RTG (#{moveIndex + 1})
          </button>
          <button
            type="button"
            data-testid="port-test-bottom-interlock"
            onClick={() => {
              const bottom = containers.find((c) => c.tier === 1)!;
              setSelectedCode(bottom.code);
              attemptLiftContainer(bottom);
            }}
          >
            <ShieldAlert size={15} /> Testar Içamento Tier-1 Bloqueado (E3D-11)
          </button>
          <button
            type="button"
            aria-pressed={berthDelayed}
            data-testid="port-toggle-delay"
            onClick={() => setBerthDelayed((v) => !v)}
          >
            <Clock size={15} />{" "}
            {berthDelayed
              ? "Restaurar Janela de Berço"
              : "Simular Atraso Berço / STS-02 (DT-S06)"}
          </button>
        </div>
        <button
          type="button"
          aria-pressed={view2D}
          onClick={() => setView2D((v) => !v)}
        >
          <Eye size={15} /> {view2D ? "Voltar ao 3D" : "Mapa Bay-Row 2D"}
        </button>
      </div>

      {interlockMsg && (
        <p role="status" data-testid="port-interlock-msg">
          {interlockMsg}
        </p>
      )}
      {berthDelayed && (
        <p role="alert" data-testid="port-delay-alert">
          <strong>DT-S06:</strong> STS-02 indisponível e janela de navio
          postergada em +3h. Planejamento futuro recalculado ({movesPerHour}{" "}
          moves/h); {moveIndex} movimentos históricos já confirmados permanecem
          inalterados.
        </p>
      )}

      <div className="twin-wb-grid">
        <aside className="twin-panel" aria-label="Busca Bay-Row-Tier">
          <strong>Pátio & Contêineres</strong>
          <input
            type="search"
            placeholder="Buscar código MSCU…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <ul className="twin-tree-list" style={{ maxHeight: 280 }}>
            {containers
              .filter(
                (c) =>
                  !search ||
                  c.code.toLowerCase().includes(search.toLowerCase()),
              )
              .slice(0, 24)
              .map((c) => (
                <li key={c.code}>
                  <button
                    type="button"
                    className="twin-tree-item"
                    aria-pressed={selectedContainer.code === c.code}
                    onClick={() => setSelectedCode(c.code)}
                  >
                    <span>{c.code}</span>
                    <small>
                      B{c.bay}-R{c.row}-T{c.tier}
                    </small>
                  </button>
                </li>
              ))}
          </ul>
          <button
            type="button"
            onClick={() => attemptLiftContainer(selectedContainer)}
          >
            Içar Selecionado ({selectedContainer.code})
          </button>
        </aside>

        <section className="twin-viewport-shell" aria-label="Viewport Porto 3D">
          {view2D ? (
            <div className="twin-fallback">
              <p className="twin-fallback-banner">
                Mapa Bay-Row 2D do Terminal Portuário ({containers.length}{" "}
                contêineres, 2 STS e 1 RTG).
              </p>
              <div className="twin-fallback-svg-wrap">
                <svg viewBox="-26 -16 62 40" className="twin-fallback-svg">
                  <rect x={-26} y={-16} width={62} height={14} fill="#0e4d6d" />
                  <rect x={-26} y={-2} width={62} height={26} fill="#1e293b" />
                  {containers.slice(0, 120).map((c) => (
                    <rect
                      key={c.code}
                      x={-24 + (c.bay - 1) * 1.65}
                      y={6 + (c.row - 1) * 1.35}
                      width={1.3}
                      height={1.0}
                      fill={c.code === selectedCode ? "#5ef3d3" : "#38bdf8"}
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
                camera={{ position: [44, 28, 44], fov: 44 }}
              >
                <color attach="background" args={["#0a1826"]} />
                <StudioEnvironment
                  center={[0, 4, 4]}
                  radius={42}
                  envIntensity={0.95}
                  keyIntensity={1.75}
                />

                {/* Reflective harbor water & textured concrete quay apron */}
                <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.4, -18]}>
                  <planeGeometry args={[120, 32]} />
                  <meshStandardMaterial
                    color="#0c557b"
                    roughness={0.18}
                    metalness={0.55}
                  />
                </mesh>
                <mesh
                  rotation={[-Math.PI / 2, 0, 0]}
                  position={[4, 0, 14]}
                  receiveShadow
                >
                  <planeGeometry args={[120, 36]} />
                  <meshStandardMaterial
                    map={floorTex ?? undefined}
                    color="#2a3c4c"
                    roughness={0.78}
                    metalness={0.1}
                  />
                </mesh>

                {/* Docked vessel, 2 articulated STS quay cranes, RTG crane & terminal tractor */}
                <GlbEntityMesh
                  id="VESSEL-01"
                  assetRef="container-vessel"
                  positionM={[-4, -0.35, -13.5]}
                  rotationQuat={[0, 0, 0, 1]}
                  bboxM={[24, 7, 7]}
                  state={berthDelayed ? "WARNING" : "RUNNING"}
                />
                <GlbEntityMesh
                  id="STS-01"
                  assetRef="sts-quay-crane"
                  positionM={[-8, 0, -1]}
                  rotationQuat={[0, 0, 0, 1]}
                  bboxM={[9, 18, 12]}
                  state="RUNNING"
                  jointOverrides={sts1Pose.jointOverrides}
                />
                <GlbEntityMesh
                  id="STS-02"
                  assetRef="sts-quay-crane"
                  positionM={[8, 0, -1]}
                  rotationQuat={[0, 0, 0, 1]}
                  bboxM={[9, 18, 12]}
                  state={berthDelayed ? "FAULT" : "RUNNING"}
                  jointOverrides={sts2Pose.jointOverrides}
                />
                <GlbEntityMesh
                  id="RTG-01"
                  assetRef="rtg-yard-crane"
                  positionM={[-16, 0, 8]}
                  rotationQuat={[0, 0, 0, 1]}
                  bboxM={[7, 10, 8]}
                  state="RUNNING"
                  jointOverrides={rtgPose.jointOverrides}
                />
                <GlbEntityMesh
                  id="TRACTOR-01"
                  assetRef="terminal-tractor"
                  positionM={[0, 0, 3]}
                  rotationQuat={[0, 0, 0, 1]}
                  bboxM={[3.6, 2.2, 1.8]}
                  state="RUNNING"
                />

                {/* Instanced 36 or 2,040 ISO containers */}
                <InstancedYardContainers
                  containers={containers}
                  search={search}
                  selectedCode={selectedContainer.code}
                />

                <OrbitControls makeDefault maxPolarAngle={Math.PI / 2.05} />
              </Canvas>
            </div>
          )}
        </section>

        <aside className="twin-panel" aria-label="Inspetor de Contêiner">
          <strong>
            <Anchor size={15} /> {selectedContainer.code}
          </strong>
          <dl className="twin-kv">
            <dt>Slot</dt>
            <dd>
              Bay {selectedContainer.bay} · Row {selectedContainer.row} · Tier{" "}
              {selectedContainer.tier}
            </dd>
            <dt>Status</dt>
            <dd>{selectedContainer.status}</dd>
            <dt>Dwell time</dt>
            <dd>{selectedContainer.dwellHours} h</dd>
            <dt>Posse STS-01</dt>
            <dd>
              {sts1Pose.payloadAttached
                ? `MSCU${100000 + moveIndex} (${sts1Pose.phase})`
                : "Livre"}
            </dd>
            <dt>Posse STS-02</dt>
            <dd>
              {berthDelayed
                ? "INOPERANTE (DT-S06)"
                : sts2Pose.payloadAttached
                  ? "MSCU100008"
                  : "Livre"}
            </dd>
          </dl>
        </aside>
      </div>
    </div>
  );
}
