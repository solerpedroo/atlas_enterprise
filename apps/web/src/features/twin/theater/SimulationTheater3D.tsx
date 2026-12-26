import { useEffect, useMemo, useState } from "react";
import { Canvas } from "@react-three/fiber";
import { Line, OrbitControls } from "@react-three/drei";
import { useQuery } from "@tanstack/react-query";
import { Download, Eye, Pause, Play, SkipForward, Square } from "lucide-react";
import { useOperationalComparison } from "./useOperationalComparison";
import { api } from "../../../session";
import type { Membership } from "../../../Jobs";
import { GlbEntityMesh } from "../assets/GlbEntityMesh";
import {
  StudioEnvironment,
  useIndustrialFloorTexture,
} from "../engine/renderer/StudioEnvironment";
import { evaluateMechanismPose } from "../engine/kinematics/motionEvaluator";
import {
  buildReplayTimeline,
  DT_SCENARIOS,
  seekReplayState,
  type ScenarioCode,
} from "./replayEngine";

interface CoreSimRunSummary {
  id: string;
  scenarioCode: string;
  state: string;
  eventCount: number;
  operationalFingerprint: string;
  normalizedEventHash: string | null;
}

const SPEED_OPTIONS = [0.5, 1, 5, 20] as const;

export default function SimulationTheater3D({
  member,
}: {
  member: Membership;
}) {
  const [scenarioCode, setScenarioCode] = useState<ScenarioCode>("DT-S12");
  const [seed, setSeed] = useState(42);
  const [horizonHours, setHorizonHours] = useState<24 | 168>(168);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<(typeof SPEED_OPTIONS)[number]>(5);
  const [currentSeq, setCurrentSeq] = useState(4000);
  const [cancelled, setCancelled] = useState(false);
  const [view2D, setView2D] = useState(false);
  const floorTex = useIndustrialFloorTexture("concrete", 12);

  // Live read-only link to persisted Core SimPy runs
  const check = useOperationalComparison(member);
  const coreRunsQuery = useQuery({
    enabled: check.allowed,
    queryKey: ["sim3d", member.tenantId, "core-runs"],
    queryFn: () => api<CoreSimRunSummary[]>("simulation/runs", member.tenantId),
  });

  const baseline = DT_SCENARIOS[0]!;
  const activePreset =
    DT_SCENARIOS.find((s) => s.code === scenarioCode) ?? baseline;

  const timeline = useMemo(
    () => buildReplayTimeline(scenarioCode, seed, 10000, horizonHours),
    [scenarioCode, seed, horizonHours],
  );

  const seekState = useMemo(
    () => seekReplayState(timeline, currentSeq),
    [timeline, currentSeq],
  );

  // Playback timer respecting speed multiplier and real cancellation (SIM3D-01, SIM3D-05)
  useEffect(() => {
    if (!playing || cancelled) return;
    const id = window.setInterval(() => {
      setCurrentSeq((prev) => {
        const step = Math.max(1, Math.round(speed * 25));
        if (prev + step >= timeline.eventCount) {
          setPlaying(false);
          return timeline.eventCount;
        }
        return prev + step;
      });
    }, 120);
    return () => window.clearInterval(id);
  }, [playing, cancelled, speed, timeline.eventCount]);

  // Synchronized L3 articulated rigs driven strictly by logical clock (SIM3D-02)
  const rigTimeMs = (seekState.simTimeS % 30) * 1000;
  const robotPose = useMemo(
    () =>
      evaluateMechanismPose(
        {
          assetRef: "robot-6axis",
          startMs: 0,
          endMs: 30000,
          state: seekState.faultActive ? "INTERRUPTED" : "RUNNING",
          interruptedAtMs: seekState.faultActive ? 12000 : null,
        },
        rigTimeMs,
      ),
    [seekState.faultActive, rigTimeMs],
  );
  const stsPose = useMemo(
    () =>
      evaluateMechanismPose(
        {
          assetRef: "sts-quay-crane",
          startMs: 0,
          endMs: 30000,
          state:
            seekState.faultActive &&
            (scenarioCode === "DT-S06" || scenarioCode === "DT-S12")
              ? "INTERRUPTED"
              : "RUNNING",
          interruptedAtMs: 14000,
        },
        rigTimeMs,
      ),
    [seekState.faultActive, scenarioCode, rigTimeMs],
  );

  const exportReport = (fmt: "json" | "csv") => {
    const content =
      fmt === "json"
        ? JSON.stringify(
            {
              scenario: activePreset,
              baseline,
              seed,
              horizonHours,
              eventCount: timeline.eventCount,
              eventHash: timeline.eventHash,
              context: "SIMULATION",
              provenance: "SIMULATED",
              operationalComparison: check.report,
              currentSeek: seekState,
            },
            null,
            2,
          )
        : [
            "simulated_metric,baseline_DT_S00,scenario,delta",
            `service_level_pct,${baseline.serviceLevelPct},${activePreset.serviceLevelPct},${(activePreset.serviceLevelPct - baseline.serviceLevelPct).toFixed(2)}`,
            `cost_brl,${baseline.costBrl},${activePreset.costBrl},${activePreset.costBrl - baseline.costBrl}`,
            `factory_queue_peak,${baseline.factoryQueuePeak},${activePreset.factoryQueuePeak},${activePreset.factoryQueuePeak - baseline.factoryQueuePeak}`,
            `port_moves_per_hour,${baseline.portMovesPerHour},${activePreset.portMovesPerHour},${activePreset.portMovesPerHour - baseline.portMovesPerHour}`,
            `deadlocks_resolved,${baseline.deadlocksResolved},${activePreset.deadlocksResolved},${activePreset.deadlocksResolved - baseline.deadlocksResolved}`,
          ].join("\n");

    const blob = new Blob([content], {
      type: fmt === "json" ? "application/json" : "text/csv",
    });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `atlas-theater-${scenarioCode}-seed${seed}.${fmt}`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const serviceDelta = Number(
    (activePreset.serviceLevelPct - baseline.serviceLevelPct).toFixed(1),
  );
  const costDelta = activePreset.costBrl - baseline.costBrl;

  return (
    <div className="twin-wb" data-testid="simulation-theater-3d">
      <div className="twin-wb-bar">
        <div>
          <p className="eyebrow">
            Onda 3D-15 · Simulation Theater 3D · Snapshot Isolado (Zero Writes
            Operacionais)
          </p>
          <h2>
            Teatro de Simulação 3D — Relógio Lógico, Replay 10k & DT-S00..S13
          </h2>
        </div>
        <div className="twin-wb-badges">
          <span
            className="twin-pill"
            data-tone="live"
            data-testid="theater-hash-badge"
          >
            Event Hash: {timeline.eventHash} · {timeline.eventCount} eventos
          </span>
          <span
            className="twin-pill"
            data-tone="accent"
            data-testid="theater-seek-badge"
          >
            Seek: {seekState.seekDurationMs} ms (cp #
            {seekState.checkpointUsedSeq})
          </span>
          <span
            role="status"
            className="twin-pill"
            data-tone={
              check.report.equal === null
                ? "accent"
                : check.report.equal
                  ? "live"
                  : "warn"
            }
            data-testid="theater-op-invariance"
          >
            Core · {check.status}
          </span>
          {check.allowed && (
            <button disabled={check.busy} onClick={check.compare}>
              {check.report.before
                ? "Comparar com o Core"
                : "Coletar referência"}
            </button>
          )}
        </div>
      </div>

      <div className="twin-wb-bar">
        <div className="flex flex-wrap gap-2 items-center">
          <label className="text-xs">
            Cenário (DT-S00..S13)
            <select
              aria-label="Selecionar cenário de simulação 3D"
              value={scenarioCode}
              onChange={(e) => {
                setScenarioCode(e.target.value as ScenarioCode);
                setCancelled(false);
                setCurrentSeq(4000);
              }}
            >
              {DT_SCENARIOS.map((s) => (
                <option key={s.code} value={s.code}>
                  {s.code} · {s.title}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs">
            Seed
            <input
              type="number"
              style={{ width: 72 }}
              value={seed}
              onChange={(e) => setSeed(Number(e.target.value))}
            />
          </label>
          <label className="text-xs">
            Horizonte
            <select
              aria-label="Horizonte de simulação"
              value={horizonHours}
              onChange={(e) =>
                setHorizonHours(Number(e.target.value) as 24 | 168)
              }
            >
              <option value={24}>24 horas</option>
              <option value={168}>7 dias (168h · 10k eventos)</option>
            </select>
          </label>
          <button
            type="button"
            className="primary"
            data-testid="theater-play-pause"
            onClick={() => {
              setCancelled(false);
              setPlaying((p) => !p);
            }}
          >
            {playing ? <Pause size={15} /> : <Play size={15} />}{" "}
            {playing ? "Pausar" : "Reproduzir"}
          </button>
          <button
            type="button"
            data-testid="theater-step"
            onClick={() => {
              setPlaying(false);
              setCurrentSeq((s) => Math.min(timeline.eventCount, s + 250));
            }}
          >
            <SkipForward size={15} /> Passo (+250)
          </button>
          <button
            type="button"
            data-testid="theater-cancel"
            onClick={() => {
              setPlaying(false);
              setCancelled(true);
            }}
          >
            <Square size={15} /> Cancelar Run
          </button>
          <div className="flex gap-1">
            {SPEED_OPTIONS.map((sp) => (
              <button
                key={sp}
                type="button"
                className="twin-pill"
                aria-pressed={speed === sp}
                onClick={() => setSpeed(sp)}
              >
                {sp}x
              </button>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap gap-2 items-center">
          <button type="button" onClick={() => exportReport("json")}>
            <Download size={14} /> JSON
          </button>
          <button type="button" onClick={() => exportReport("csv")}>
            <Download size={14} /> CSV
          </button>
          <button
            type="button"
            aria-pressed={view2D}
            onClick={() => setView2D((v) => !v)}
          >
            <Eye size={15} /> {view2D ? "Voltar ao 3D" : "Fallback 2D"}
          </button>
        </div>
      </div>

      {/* Deterministic Checkpoint + Delta Seek Scrubber */}
      <div className="twin-panel">
        <div className="flex items-center justify-between gap-2 text-xs">
          <strong>
            Relógio Lógico: {(seekState.simTimeS / 3600).toFixed(2)} h /{" "}
            {horizonHours} h · Evento #{seekState.seq} / {timeline.eventCount}
          </strong>
          <span>
            {cancelled
              ? "RUN CANCELADO PELO OPERADOR"
              : seekState.faultActive
                ? `FALHA ATIVA (${scenarioCode})`
                : "OPERAÇÃO NOMINAL / RECUPERADA"}
          </span>
        </div>
        <input
          type="range"
          aria-label="Buscar instante na timeline de 10.000 eventos"
          data-testid="theater-seek-slider"
          min={1}
          max={timeline.eventCount}
          step={1}
          value={currentSeq}
          onChange={(e) => {
            setPlaying(false);
            setCurrentSeq(Number(e.target.value));
          }}
        />
        <small data-testid="theater-last-event">
          Último evento: [{seekState.lastEvent?.site}]{" "}
          {seekState.lastEvent?.kind} — {seekState.lastEvent?.message}
        </small>
      </div>

      <div className="twin-wb-grid">
        <aside
          className="twin-panel"
          aria-label="Comparação Baseline vs Cenário"
        >
          <strong>Baseline (DT-S00) vs {scenarioCode}</strong>
          <p className="text-xs" style={{ margin: 0, color: "var(--sub)" }}>
            {activePreset.description}
          </p>
          <dl className="twin-kv" data-testid="theater-kpi-compare">
            <dt>Nível Serviço</dt>
            <dd>
              {activePreset.serviceLevelPct}% ({serviceDelta >= 0 ? "+" : ""}
              {serviceDelta} pp)
            </dd>
            <dt>Custo Sim.</dt>
            <dd>
              R$ {activePreset.costBrl.toLocaleString("pt-BR")} (
              {costDelta >= 0 ? "+" : ""}
              R$ {costDelta.toLocaleString("pt-BR")})
            </dd>
            <dt>Pico Fila Fáb.</dt>
            <dd>
              {activePreset.factoryQueuePeak} (base {baseline.factoryQueuePeak})
            </dd>
            <dt>Porto moves/h</dt>
            <dd>
              {activePreset.portMovesPerHour} (base {baseline.portMovesPerHour})
            </dd>
            <dt>Deadlocks</dt>
            <dd>{activePreset.deadlocksResolved} resolvidos</dd>
            <dt>Rail Conflitos</dt>
            <dd>{activePreset.railConflictsPrevented} evitados</dd>
            <dt>Runs Core</dt>
            <dd>
              {coreRunsQuery.data
                ? coreRunsQuery.data.length + " persistidos"
                : "Indisponível"}
            </dd>
            <dt>Referência</dt>
            <dd>
              {check.report.before
                ? new Date(check.report.before.observedAt).toLocaleString(
                    "pt-BR",
                  )
                : "—"}
            </dd>
            <dt>Comparação</dt>
            <dd>
              {check.report.after
                ? new Date(check.report.after.observedAt).toLocaleString(
                    "pt-BR",
                  )
                : "—"}
            </dd>
          </dl>
          <p>
            O Core compara estoque, pedidos abertos, rotas, capacidade das
            máquinas e ofertas em dois instantes. Outras operações podem alterar
            esses dados.
          </p>
        </aside>

        <section
          className="twin-viewport-shell"
          aria-label="Palco 3D do Simulation Theater"
        >
          {view2D || scenarioCode === "DT-S13" ? (
            <div className="twin-fallback" data-testid="theater-2d-fallback">
              <p className="twin-fallback-banner">
                Modo 2D Replay (DT-S13 / REL3D-05): cadeia causal FAB-01 → CD-01
                → RAIL-CAMP-01 → PORT-01 sincronizada ao evento #{seekState.seq}
                .
              </p>
              <dl className="twin-kv">
                <dt>Ordens Concluídas</dt>
                <dd>{seekState.completedOrders}</dd>
                <dt>Fila Atual</dt>
                <dd>{seekState.queueDepth}</dd>
                <dt>Custo Acumulado</dt>
                <dd>
                  R${" "}
                  {(seekState.cumulativeCostCents / 100).toLocaleString(
                    "pt-BR",
                  )}
                </dd>
                <dt>Fase Robô IK</dt>
                <dd>{robotPose.phase}</dd>
                <dt>Fase STS Guindaste</dt>
                <dd>{stsPose.phase}</dd>
              </dl>
            </div>
          ) : (
            <div className="twin-viewport-canvas">
              <Canvas
                dpr={[1, 1.5]}
                camera={{ position: [0, 18, 28], fov: 44 }}
              >
                <color attach="background" args={["#0a1522"]} />
                <StudioEnvironment
                  center={[0, 2, 0]}
                  radius={26}
                  envIntensity={0.95}
                  keyIntensity={1.7}
                  shadows={false}
                />
                <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.02, 0]}>
                  <planeGeometry args={[52, 26]} />
                  <meshStandardMaterial
                    map={floorTex ?? undefined}
                    color="#223546"
                    roughness={0.72}
                    metalness={0.14}
                  />
                </mesh>
                <gridHelper args={[48, 24, "#294154", "#172533"]} />

                {/* Multi-site causal flow chain */}
                <Line
                  points={[
                    [-15, 0.2, 0],
                    [-5, 0.2, 0],
                    [5, 0.2, 0],
                    [15, 0.2, 0],
                  ]}
                  color={seekState.faultActive ? "#ef4444" : "#5ef3d3"}
                  lineWidth={3}
                />

                {/* 4 Synchronized Domain Stations Driven by Replay Clock (SIM3D-02) */}
                <GlbEntityMesh
                  id="THEATER-ROBOT"
                  assetRef="robot-6axis"
                  positionM={[-15, 0, 0]}
                  rotationQuat={[0, 0, 0, 1]}
                  bboxM={[2.2, 2.8, 2.2]}
                  state={seekState.faultActive ? "FAULT" : "RUNNING"}
                  jointOverrides={robotPose.jointOverrides}
                />
                <GlbEntityMesh
                  id="THEATER-AMR"
                  assetRef="amr-carrier"
                  positionM={[-5, 0, Math.sin(seekState.seq * 0.02) * 3]}
                  rotationQuat={[0, 0, 0, 1]}
                  bboxM={[1.3, 0.7, 1.0]}
                  state="RUNNING"
                />
                <GlbEntityMesh
                  id="THEATER-RAIL"
                  assetRef="rail-locomotive"
                  positionM={[5, 0, 0]}
                  rotationQuat={[0, 0, 0, 1]}
                  bboxM={[6.5, 3.2, 2.5]}
                  state={
                    scenarioCode === "DT-S07" && seekState.faultActive
                      ? "WARNING"
                      : "RUNNING"
                  }
                />
                <GlbEntityMesh
                  id="THEATER-STS"
                  assetRef="sts-quay-crane"
                  positionM={[15, 0, 0]}
                  rotationQuat={[0, 0, 0, 1]}
                  bboxM={[7, 14, 9]}
                  state={
                    seekState.faultActive &&
                    (scenarioCode === "DT-S06" || scenarioCode === "DT-S12")
                      ? "FAULT"
                      : "RUNNING"
                  }
                  jointOverrides={stsPose.jointOverrides}
                />

                <OrbitControls makeDefault />
              </Canvas>
            </div>
          )}
        </section>

        <aside className="twin-panel" aria-label="Cadeia Causal Multi-Site">
          <strong>Rastreamento Causal KIT-A</strong>
          <dl className="twin-kv">
            <dt>Concluídos</dt>
            <dd>{seekState.completedOrders}</dd>
            <dt>Fila atual</dt>
            <dd>{seekState.queueDepth}</dd>
            <dt>Custo acum.</dt>
            <dd>
              R$ {(seekState.cumulativeCostCents / 100).toLocaleString("pt-BR")}
            </dd>
            <dt>Robô IK</dt>
            <dd>{robotPose.phase}</dd>
            <dt>STS Crane</dt>
            <dd>{stsPose.phase}</dd>
            <dt>Temp DC Sim.</dt>
            <dd>{activePreset.dcSimTempC} °C (SIMULATED)</dd>
          </dl>
        </aside>
      </div>
    </div>
  );
}
