import { useMemo, useState } from "react";
import { Canvas } from "@react-three/fiber";
import { Line, OrbitControls } from "@react-three/drei";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowRightLeft,
  Eye,
  GitFork,
  ShieldAlert,
  TrainFront,
} from "lucide-react";
import { api, apiRequest } from "../../../session";
import type { Membership } from "../../../Jobs";
import { GlbEntityMesh } from "../assets/GlbEntityMesh";
import {
  StudioEnvironment,
  useIndustrialFloorTexture,
} from "../engine/renderer/StudioEnvironment";
import { quatFromYaw } from "../engine/math/coordinates";
import { sampleConsistPoses } from "./arcLength";

interface RailNodeView {
  id: string;
  code: string;
  kind: string;
  xM: number;
  yM: number;
  zM: number;
}

interface RailBlockView {
  id: string;
  code: string;
  fromNodeId: string;
  toNodeId: string;
  lengthM: number;
  maxSpeedMs: number;
  direction: string;
  switchState: string;
  status: string;
  geometryPoints: number[][];
}

interface RailWagonView {
  id: string;
  code: string;
  kind: string;
  lengthM: number;
  activeTrainId: string | null;
  consistPosition: number | null;
  containerCode: string | null;
}

interface RailTrainView {
  id: string;
  code: string;
  locomotiveLengthM: number;
  totalConsistLengthM: number;
  wagonCount: number;
  state: string;
  currentBlockId: string | null;
  positionM: number;
}

interface RailReservationView {
  id: string;
  blockId: string;
  blockCode: string;
  trainId: string;
  trainCode: string;
  startsAtS: number;
  endsAtS: number;
  consistLengthM: number;
  state: string;
  reason: string;
}

interface RailTransferView {
  id: string;
  containerCode: string;
  fromMode: string;
  toMode: string;
  wagonId: string | null;
  tariffCents: number;
  status: string;
  note: string;
  occurredAt: string;
}

interface RailOverviewView {
  disclaimer: string;
  terminal: {
    id: string;
    code: string;
    name: string;
    maxConsistLengthM: number;
    active: boolean;
  };
  nodes: RailNodeView[];
  blocks: RailBlockView[];
  trains: RailTrainView[];
  wagons: RailWagonView[];
  reservations: RailReservationView[];
  transfers: RailTransferView[];
}

export default function RailYard3D({
  member,
  onBackToWorld,
}: {
  member: Membership;
  onBackToWorld?: () => void;
}) {
  const [selectedBlockId, setSelectedBlockId] = useState("");
  const [selectedTrainId, setSelectedTrainId] = useState("");
  const [startsAtS, setStartsAtS] = useState(100);
  const [endsAtS, setEndsAtS] = useState(220);
  const [transferCode, setTransferCode] = useState("CX-INTERMODAL-01");
  const [feedback, setFeedback] = useState<{
    tone: "live" | "bad";
    text: string;
  } | null>(null);
  const [view2D, setView2D] = useState(false);
  const [advanceOffsetM, setAdvanceOffsetM] = useState(0);
  const floorTex = useIndustrialFloorTexture("asphalt", 18);

  const overviewQuery = useQuery({
    queryKey: ["rail", member.tenantId, "overview"],
    queryFn: () => api<RailOverviewView>("rail/overview", member.tenantId),
  });

  const data = overviewQuery.data;
  const activeBlock = useMemo(() => {
    const blocks = data?.blocks ?? [];
    return (
      blocks.find((b) => b.id === selectedBlockId) ??
      blocks.find((b) => b.code === "BLK-MAIN") ??
      blocks[0] ??
      null
    );
  }, [data, selectedBlockId]);

  const activeTrain = useMemo(() => {
    const trains = data?.trains ?? [];
    return trains.find((t) => t.id === selectedTrainId) ?? trains[0] ?? null;
  }, [data, selectedTrainId]);

  // Compute arc-length oriented 3D poses for each train consist on its curved block polyline
  const trainRenderModels = useMemo(() => {
    if (!data) return [];
    const blockMap = new Map(data.blocks.map((b) => [b.id, b]));
    return data.trains.map((train) => {
      const blk =
        (train.currentBlockId ? blockMap.get(train.currentBlockId) : null) ??
        data.blocks[0];
      const poly: Array<[number, number, number]> =
        blk && blk.geometryPoints.length >= 2
          ? blk.geometryPoints.map((pt) => [pt[0] ?? 0, pt[1] ?? 0, pt[2] ?? 0])
          : [
              [-60, 0, 0],
              [60, 0, 0],
            ];
      const wagons = data.wagons
        .filter((w) => w.activeTrainId === train.id)
        .sort((a, b) => (a.consistPosition ?? 0) - (b.consistPosition ?? 0));
      const lengths = [
        Math.min(7.5, train.locomotiveLengthM * 0.45),
        ...wagons.map((w) => Math.min(6.5, w.lengthM * 0.42)),
      ];
      const poses = sampleConsistPoses(
        poly,
        Math.min(35, train.positionM + advanceOffsetM),
        lengths,
        0.9,
      );
      return { train, wagons, poses };
    });
  }, [data, advanceOffsetM]);

  const toggleBlockStatus = async (blk: RailBlockView) => {
    const nextStatus = blk.status === "OPEN" ? "CLOSED" : "OPEN";
    const res = await apiRequest<RailBlockView>(
      "POST",
      `rail/blocks/${blk.id}/status`,
      member.tenantId,
      {
        status: nextStatus,
        switchState: nextStatus === "CLOSED" ? "LOCKED" : "MAIN",
        reason: `Alteração de pátio 3D para ${nextStatus}`,
      },
    );
    if (res.status >= 200 && res.status < 300) {
      setFeedback({
        tone: "live",
        text: `Bloco ${blk.code} atualizado para ${nextStatus}.`,
      });
      await overviewQuery.refetch();
    } else {
      setFeedback({
        tone: "bad",
        text: `HTTP ${res.status}: ${res.errorText ?? "Erro"}`,
      });
    }
  };

  const submitReservation = async () => {
    if (!activeBlock || !activeTrain) return;
    const res = await apiRequest<RailReservationView>(
      "POST",
      "rail/reservations",
      member.tenantId,
      {
        blockId: activeBlock.id,
        trainId: activeTrain.id,
        startsAtS,
        endsAtS,
        reason: "Despacho pátio ferroviário 3D (DT-S07)",
      },
    );
    if (res.status >= 200 && res.status < 300 && res.data) {
      setFeedback({
        tone: "live",
        text: `Reserva ${res.data.blockCode} confirmada para ${res.data.trainCode} [${res.data.startsAtS}s..${res.data.endsAtS}s].`,
      });
      await overviewQuery.refetch();
    } else {
      setFeedback({
        tone: "bad",
        text: `CONFLITO/REJEIÇÃO HTTP ${res.status}: ${res.errorText ?? "Erro"}`,
      });
    }
  };

  const coupleFreeWagon = async () => {
    if (!data || !activeTrain) return;
    const freeWagon = data.wagons.find((w) => !w.activeTrainId);
    if (!freeWagon) {
      setFeedback({
        tone: "bad",
        text: "Todos os vagões já estão acoplados (unicidade garantida).",
      });
      return;
    }
    const res = await apiRequest<RailWagonView>(
      "POST",
      `rail/trains/${activeTrain.id}/couple`,
      member.tenantId,
      {
        wagonId: freeWagon.id,
        reason: "Acoplamento de vagão parado no pátio 3D",
      },
    );
    if (res.status >= 200 && res.status < 300) {
      setFeedback({
        tone: "live",
        text: `Vagão ${freeWagon.code} acoplado ao trem ${activeTrain.code}.`,
      });
      await overviewQuery.refetch();
    } else {
      setFeedback({
        tone: "bad",
        text: `HTTP ${res.status}: ${res.errorText ?? "Erro"}`,
      });
    }
  };

  const recordIntermodalTransfer = async (
    fromMode: "ROAD" | "RAIL",
    toMode: "RAIL" | "PORT",
  ) => {
    if (!data) return;
    const emptyWagon =
      toMode === "RAIL"
        ? data.wagons.find((w) => w.activeTrainId && !w.containerCode)
        : undefined;
    const res = await apiRequest<RailTransferView>(
      "POST",
      "rail/transfers",
      member.tenantId,
      {
        containerCode: transferCode.trim() || "CX-INTERMODAL-01",
        fromMode,
        toMode,
        wagonId: emptyWagon?.id ?? null,
        tariffCents: 18500,
        note: `Transbordo intermodal ${fromMode}→${toMode} (E3D-13)`,
      },
    );
    if (res.status >= 200 && res.status < 300 && res.data) {
      setFeedback({
        tone: "live",
        text: `Transbordo ${res.data.fromMode}→${res.data.toMode} de ${res.data.containerCode} registrado (tarifa R$ ${(res.data.tariffCents / 100).toFixed(2)}).`,
      });
      await overviewQuery.refetch();
    } else {
      setFeedback({
        tone: "bad",
        text: `HTTP ${res.status}: ${res.errorText ?? "Erro"}`,
      });
    }
  };

  return (
    <div className="twin-wb" data-testid="rail-yard-3d">
      <div className="twin-wb-bar">
        <div>
          <p className="eyebrow">
            Onda 3D-11 · {data?.terminal.code ?? "RAIL-CAMP-01"} ·{" "}
            {data?.disclaimer ?? "Laboratório ferroviário"}
          </p>
          <h2>
            Pátio Ferroviário 3D (Reservas de Bloco, Arc-Length & Transbordo)
          </h2>
        </div>
        <div className="twin-wb-badges">
          {onBackToWorld && (
            <button type="button" onClick={onBackToWorld}>
              ← Voltar ao Mundo
            </button>
          )}
          <span className="twin-pill" data-tone="live">
            Blocos: {data?.blocks.length ?? 0} · Trens:{" "}
            {data?.trains.length ?? 0}
          </span>
          <span
            className="twin-pill"
            data-tone="accent"
            data-testid="rail-res-count"
          >
            Reservas ativas: {data?.reservations.length ?? 0} · Transbordos:{" "}
            {data?.transfers.length ?? 0}
          </span>
        </div>
      </div>

      <div className="twin-wb-bar">
        <div className="flex flex-wrap gap-2 items-center">
          <label className="text-xs">
            Bloco
            <select
              aria-label="Bloco ferroviário"
              value={activeBlock?.id ?? ""}
              onChange={(e) => setSelectedBlockId(e.target.value)}
            >
              {(data?.blocks ?? []).map((b) => (
                <option key={b.id} value={b.id}>
                  {b.code} ({b.status} · {b.lengthM}m)
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs">
            Trem
            <select
              aria-label="Composição ferroviária"
              value={activeTrain?.id ?? ""}
              onChange={(e) => setSelectedTrainId(e.target.value)}
            >
              {(data?.trains ?? []).map((t) => (
                <option key={t.id} value={t.id}>
                  {t.code} ({t.wagonCount} vagões ·{" "}
                  {t.totalConsistLengthM.toFixed(0)}m)
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs">
            Início (s)
            <input
              type="number"
              style={{ width: 76 }}
              value={startsAtS}
              onChange={(e) => setStartsAtS(Number(e.target.value))}
            />
          </label>
          <label className="text-xs">
            Fim (s)
            <input
              type="number"
              style={{ width: 76 }}
              value={endsAtS}
              onChange={(e) => setEndsAtS(Number(e.target.value))}
            />
          </label>
          <button
            type="button"
            className="primary"
            data-testid="rail-reserve-btn"
            onClick={() => void submitReservation()}
          >
            <TrainFront size={15} /> Reservar Bloco
          </button>
          {activeBlock && (
            <button
              type="button"
              data-testid="rail-toggle-block-btn"
              onClick={() => void toggleBlockStatus(activeBlock)}
            >
              <ShieldAlert size={15} />{" "}
              {activeBlock.status === "OPEN"
                ? `Fechar ${activeBlock.code}`
                : `Abrir ${activeBlock.code}`}
            </button>
          )}
        </div>
        <div className="flex flex-wrap gap-2 items-center">
          <button type="button" onClick={() => void coupleFreeWagon()}>
            <GitFork size={15} /> Acoplar Vagão Livre
          </button>
          <button
            type="button"
            onClick={() => setAdvanceOffsetM((v) => (v + 6) % 24)}
          >
            Mover Arc-Length (+6m)
          </button>
          <button
            type="button"
            aria-pressed={view2D}
            onClick={() => setView2D((v) => !v)}
          >
            <Eye size={15} /> {view2D ? "Voltar ao 3D" : "Diagrama 2D"}
          </button>
        </div>
      </div>

      {feedback && (
        <p
          role={feedback.tone === "bad" ? "alert" : "status"}
          data-testid="rail-feedback"
        >
          {feedback.text}
        </p>
      )}

      <div className="twin-wb-grid">
        <aside className="twin-panel" aria-label="Transbordo Intermodal">
          <strong>
            <ArrowRightLeft size={14} /> Transbordo Rodovia–Rail–Porto
          </strong>
          <input
            type="text"
            aria-label="Código do contêiner para transbordo"
            value={transferCode}
            onChange={(e) => setTransferCode(e.target.value)}
          />
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              data-testid="rail-transfer-road-rail"
              onClick={() => void recordIntermodalTransfer("ROAD", "RAIL")}
            >
              ROAD → RAIL
            </button>
            <button
              type="button"
              data-testid="rail-transfer-rail-port"
              onClick={() => void recordIntermodalTransfer("RAIL", "PORT")}
            >
              RAIL → PORT
            </button>
          </div>
          <strong>Reservas ({data?.reservations.length ?? 0})</strong>
          <ul className="twin-tree-list" style={{ maxHeight: 220 }}>
            {(data?.reservations ?? []).map((r) => (
              <li key={r.id} className="text-xs">
                <code>{r.blockCode}</code> · {r.trainCode} [{r.startsAtS}s–
                {r.endsAtS}s]
              </li>
            ))}
          </ul>
        </aside>

        <section
          className="twin-viewport-shell"
          aria-label="Viewport Pátio Ferroviário"
        >
          {view2D ? (
            <div className="twin-fallback" data-testid="rail-2d-diagram">
              <p className="twin-fallback-banner">
                Diagrama de Blocos 2D (RAIL-06): blocos, desvios, status
                OPEN/CLOSED e composições em tempo real do Core.
              </p>
              <div className="twin-fallback-svg-wrap">
                <svg viewBox="-75 -16 150 36" className="twin-fallback-svg">
                  {(data?.blocks ?? []).map((b) => (
                    <polyline
                      key={b.id}
                      fill="none"
                      stroke={b.status === "CLOSED" ? "#ef4444" : "#5ef3d3"}
                      strokeWidth={1.4}
                      points={b.geometryPoints
                        .map((p) => `${p[0]},${p[2]}`)
                        .join(" ")}
                    />
                  ))}
                  {trainRenderModels.map(({ train, poses }) =>
                    poses[0] ? (
                      <circle
                        key={train.id}
                        cx={poses[0].position[0]}
                        cy={poses[0].position[2]}
                        r={2.5}
                        fill="#f59e0b"
                      />
                    ) : null,
                  )}
                </svg>
              </div>
            </div>
          ) : (
            <div className="twin-viewport-canvas">
              <Canvas
                shadows
                dpr={[1, 1.5]}
                camera={{ position: [0, 42, 72], fov: 48 }}
              >
                <color attach="background" args={["#0b1622"]} />
                <StudioEnvironment
                  center={[0, 0, 0]}
                  radius={55}
                  envIntensity={0.95}
                  keyIntensity={1.75}
                />
                <mesh
                  rotation={[-Math.PI / 2, 0, 0]}
                  position={[0, -0.05, 0]}
                  receiveShadow
                >
                  <planeGeometry args={[160, 48]} />
                  <meshStandardMaterial
                    map={floorTex ?? undefined}
                    color="#253440"
                    roughness={0.82}
                    metalness={0.1}
                  />
                </mesh>
                <gridHelper args={[150, 30, "#2b4257", "#172533"]} />

                {/* Track block curved polylines & signals derived from Core state */}
                {(data?.blocks ?? []).map((blk) => {
                  const pts = blk.geometryPoints.map(
                    (p) =>
                      [p[0] ?? 0, 0.12, p[2] ?? 0] as [number, number, number],
                  );
                  const hasRes = (data?.reservations ?? []).some(
                    (r) => r.blockId === blk.id,
                  );
                  const color =
                    blk.status === "CLOSED"
                      ? "#ef4444"
                      : hasRes
                        ? "#f59e0b"
                        : "#5ef3d3";
                  const sigPos = pts[0] ?? [0, 0, 0];
                  return (
                    <group key={blk.id}>
                      {pts.length >= 2 && (
                        <Line points={pts} color={color} lineWidth={3.2} />
                      )}
                      <GlbEntityMesh
                        id={`SIG-${blk.code}`}
                        assetRef="rail-signal"
                        positionM={[sigPos[0], 0, sigPos[2] - 2.2]}
                        rotationQuat={[0, 0, 0, 1]}
                        bboxM={[0.6, 3.6, 0.6]}
                        state={
                          blk.status === "CLOSED"
                            ? "FAULT"
                            : hasRes
                              ? "WARNING"
                              : "RUNNING"
                        }
                      />
                    </group>
                  );
                })}

                {/* Switches */}
                {(data?.nodes ?? [])
                  .filter((n) => n.kind === "SWITCH")
                  .map((sw) => (
                    <GlbEntityMesh
                      key={sw.id}
                      id={sw.code}
                      assetRef="rail-track-switch"
                      positionM={[sw.xM, 0, sw.zM]}
                      rotationQuat={[0, 0, 0, 1]}
                      bboxM={[3, 0.5, 2]}
                      state="IDLE"
                    />
                  ))}

                {/* Arc-length positioned locomotives + ordered coupled wagons */}
                {trainRenderModels.map(({ train, wagons, poses }) => (
                  <group key={train.id}>
                    {poses.map((pose, idx) => {
                      const isLoco = idx === 0;
                      const wag = isLoco ? null : wagons[idx - 1];
                      return (
                        <GlbEntityMesh
                          key={`${train.id}-${idx}`}
                          id={isLoco ? train.code : (wag?.code ?? `W-${idx}`)}
                          assetRef={isLoco ? "rail-locomotive" : "rail-flatcar"}
                          positionM={pose.position}
                          rotationQuat={quatFromYaw(pose.yawRad)}
                          bboxM={isLoco ? [7.5, 3.4, 2.6] : [6.4, 1.8, 2.5]}
                          state={wag?.containerCode ? "RUNNING" : "IDLE"}
                        />
                      );
                    })}
                  </group>
                ))}

                <OrbitControls makeDefault maxPolarAngle={Math.PI / 2.05} />
              </Canvas>
            </div>
          )}
        </section>

        <aside className="twin-panel" aria-label="Composições e Custódia">
          <strong>Composições & Vagões</strong>
          {(data?.trains ?? []).map((t) => (
            <div key={t.id} className="text-xs">
              <strong>{t.code}</strong> · {t.state} · {t.wagonCount} vagões ·{" "}
              {t.totalConsistLengthM.toFixed(1)} m
            </div>
          ))}
          <strong>Transferências Recentes</strong>
          <ul className="twin-tree-list" style={{ maxHeight: 200 }}>
            {(data?.transfers ?? []).map((tr) => (
              <li key={tr.id} className="text-xs">
                <code>{tr.containerCode}</code> {tr.fromMode}→{tr.toMode} (R${" "}
                {(tr.tariffCents / 100).toFixed(2)})
              </li>
            ))}
          </ul>
        </aside>
      </div>
    </div>
  );
}
