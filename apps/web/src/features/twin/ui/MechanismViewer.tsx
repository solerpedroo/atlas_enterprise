import { useMemo, useState } from "react";
import { Canvas } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import { OctagonAlert, Pause, Play, RotateCcw, Target } from "lucide-react";
import { StudioEnvironment } from "../engine/renderer/StudioEnvironment";
import { GlbEntityMesh, type JointPoseOverride } from "../assets/GlbEntityMesh";
import { solveRobot6AxisIK } from "../engine/kinematics/ikSolver";
import {
  evaluateMechanismPose,
  type MechanismState,
} from "../engine/kinematics/motionEvaluator";

const MECHANISMS = [
  { id: "robot-6axis", label: "Robô 6 Eixos (IK + Pick/Place)" },
  { id: "hydraulic-press", label: "Prensa Hidráulica (Curso Ram)" },
  { id: "cnc-mill", label: "CNC Enclausurada (Portas + Spindle)" },
  { id: "forklift-counterbalance", label: "Empilhadeira (Elevação Mastro)" },
  { id: "asrs-stacker-crane", label: "AS/RS Stacker Crane (Elevador + Garfo)" },
  { id: "sts-quay-crane", label: "Guindaste STS (Trolley + Spreader)" },
  { id: "loading-dock", label: "Doca (Porta Seccional + Niveladora)" },
] as const;

/**
 * Interactive Mechanism & IK Inspector (Wave 3D-04, ASSET-04, PHY-03..04).
 * Demonstrates clock-driven MotionSpan evaluation, interruption freeze, unique payload attachment,
 * and 6-DOF analytical IK target validation with reachability rejection.
 */
export default function MechanismViewer() {
  const [mechanism, setMechanism] = useState<string>("robot-6axis");
  const [state, setState] = useState<MechanismState>("RUNNING");
  const [timeMs, setTimeMs] = useState(1800);
  const [interruptedAtMs, setInterruptedAtMs] = useState<number | null>(null);
  const [ikMode, setIkMode] = useState(false);
  const [target, setTarget] = useState<[number, number, number]>([
    1.45, 1.35, -0.3,
  ]);

  const ikResult = useMemo(
    () =>
      mechanism === "robot-6axis"
        ? solveRobot6AxisIK(target, [
            {
              id: "ZONA_PROIBIDA_A",
              min: [-2.0, 0.0, 0.8],
              max: [-0.8, 2.0, 1.8],
            },
          ])
        : null,
    [mechanism, target],
  );

  const evalPose = useMemo(
    () =>
      evaluateMechanismPose(
        {
          assetRef: mechanism,
          startMs: 0,
          endMs: 4000,
          state,
          interruptedAtMs,
        },
        timeMs,
      ),
    [mechanism, state, timeMs, interruptedAtMs],
  );

  const overrides: JointPoseOverride[] = useMemo(() => {
    if (
      mechanism === "robot-6axis" &&
      ikMode &&
      ikResult?.reachable &&
      ikResult.angles
    ) {
      return [
        {
          nodeName: "base_turret",
          rotationEuler: [0, ikResult.angles.baseYaw, 0],
        },
        {
          nodeName: "shoulder_link",
          rotationEuler: [0, 0, -ikResult.angles.shoulderPitch],
        },
        {
          nodeName: "elbow_link",
          rotationEuler: [0, 0, -ikResult.angles.elbowPitch],
        },
        {
          nodeName: "wrist_pitch",
          rotationEuler: [0, 0, -ikResult.angles.wristPitch],
        },
      ];
    }
    return evalPose.jointOverrides;
  }, [mechanism, ikMode, ikResult, evalPose.jointOverrides]);

  return (
    <div className="twin-wb" data-testid="mechanism-viewer">
      <div className="twin-wb-bar">
        <div>
          <h2>Viewer de Mecanismos, Rigs e Cinemática Inversa (6-DOF)</h2>
          <p className="text-sm">
            Movimentos dirigidos pelo relógio lógico (MotionSpan) e validação IK
            com rejeição explícita de alvos inviáveis.
          </p>
        </div>
        <div className="twin-wb-badges">
          <span
            className="twin-pill"
            data-tone="accent"
            data-testid="mech-phase"
          >
            Fase:{" "}
            {ikMode && mechanism === "robot-6axis"
              ? "IK_DIRECT"
              : evalPose.phase}
          </span>
          <span
            className="twin-pill"
            data-tone={state === "INTERRUPTED" ? "bad" : "live"}
          >
            {state}
          </span>
          <span className="twin-pill" data-testid="mech-payload-status">
            Carga acoplada: {evalPose.payloadAttached ? "SIM (1 única)" : "NÃO"}
          </span>
        </div>
      </div>

      <div className="twin-wb-grid">
        <aside className="twin-panel" aria-label="Controles de mecanismo e IK">
          <strong>Mecanismo articulado</strong>
          <select
            aria-label="Selecionar mecanismo articulado"
            value={mechanism}
            onChange={(e) => {
              setMechanism(e.target.value);
              setIkMode(false);
              setState("RUNNING");
              setInterruptedAtMs(null);
            }}
          >
            {MECHANISMS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>

          <label className="text-xs">
            Relógio lógico ({timeMs} ms / 4000 ms)
            <input
              type="range"
              aria-label="Relógio lógico do mecanismo"
              min={0}
              max={4000}
              step={100}
              value={timeMs}
              onChange={(e) => setTimeMs(Number(e.target.value))}
            />
          </label>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                setState("RUNNING");
                setInterruptedAtMs(null);
              }}
            >
              <Play size={14} /> Ativo
            </button>
            <button type="button" onClick={() => setState("PAUSED")}>
              <Pause size={14} /> Pausar
            </button>
            <button
              type="button"
              onClick={() => {
                setState("INTERRUPTED");
                setInterruptedAtMs(timeMs);
              }}
            >
              <OctagonAlert size={14} /> Interromper em t
            </button>
            <button
              type="button"
              onClick={() => {
                setTimeMs(0);
                setState("RUNNING");
                setInterruptedAtMs(null);
              }}
            >
              <RotateCcw size={14} /> Reiniciar
            </button>
          </div>

          {mechanism === "robot-6axis" && (
            <div className="flex flex-col gap-2 pt-2 border-t border-[var(--edge)]">
              <button
                type="button"
                className={ikMode ? "primary" : ""}
                aria-pressed={ikMode}
                onClick={() => setIkMode((v) => !v)}
              >
                <Target size={14} />{" "}
                {ikMode ? "Modo IK 6-DOF Ativo" : "Ativar Alvo IK 6-DOF"}
              </button>
              {ikMode && (
                <>
                  {(["X", "Y", "Z"] as const).map((axis, idx) => (
                    <label key={axis} className="text-xs">
                      Alvo {axis} ({(target[idx] ?? 0).toFixed(2)} m)
                      <input
                        type="range"
                        aria-label={`Alvo IK ${axis}`}
                        min={axis === "Y" ? 0 : -2.5}
                        max={axis === "Y" ? 3.5 : 4.5}
                        step={0.05}
                        value={target[idx]}
                        onChange={(e) => {
                          const next: [number, number, number] = [...target];
                          next[idx] = Number(e.target.value);
                          setTarget(next);
                        }}
                      />
                    </label>
                  ))}
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setTarget([1.45, 1.35, -0.3])}
                    >
                      Alvo Válido
                    </button>
                    <button
                      type="button"
                      onClick={() => setTarget([4.2, 2.0, 0])}
                    >
                      Alvo Inalcançável
                    </button>
                  </div>
                  <p
                    role="status"
                    className="text-xs"
                    data-testid="ik-validation-status"
                  >
                    {ikResult?.reachable
                      ? `Alcançável · erro ponta ${((ikResult.tipErrorM ?? 0) * 1000).toFixed(1)} mm`
                      : `Rejeitado: ${ikResult?.reason}`}
                  </p>
                </>
              )}
            </div>
          )}
        </aside>

        <section
          className="twin-viewport-shell"
          aria-label="Viewport do mecanismo"
        >
          <div className="twin-viewport-canvas" data-testid="mechanism-canvas">
            <Canvas
              key={mechanism}
              shadows
              dpr={1.5}
              camera={{
                fov: 40,
                position:
                  mechanism === "sts-quay-crane"
                    ? [24, 18, 28]
                    : mechanism === "asrs-stacker-crane"
                      ? [9, 6.5, 11]
                      : [5.2, 3.8, 5.8],
                near: 0.1,
                far: 300,
              }}
            >
              <color attach="background" args={["#0b1622"]} />
              <StudioEnvironment
                center={[0, 0, 0]}
                radius={mechanism === "sts-quay-crane" ? 36 : 16}
                envIntensity={1.0}
                keyIntensity={1.8}
              />
              <gridHelper
                args={[
                  mechanism === "sts-quay-crane" ? 50 : 24,
                  30,
                  "#4b6a82",
                  "#263c50",
                ]}
              />
              <GlbEntityMesh
                id={mechanism}
                assetRef={mechanism}
                lod={0}
                positionM={[0, 0, 0]}
                rotationQuat={[0, 0, 0, 1]}
                bboxM={
                  mechanism === "sts-quay-crane"
                    ? [10, 22, 26]
                    : [2.5, 2.5, 2.5]
                }
                state={state === "INTERRUPTED" ? "FAULT" : "RUNNING"}
                jointOverrides={overrides}
              />
              {mechanism === "robot-6axis" && ikMode && (
                <mesh position={target}>
                  <sphereGeometry args={[0.12, 12, 12]} />
                  <meshStandardMaterial
                    color={ikResult?.reachable ? "#3dd6a5" : "#f4685d"}
                    emissive={ikResult?.reachable ? "#14664d" : "#701814"}
                  />
                </mesh>
              )}
              <OrbitControls
                makeDefault
                enableDamping={false}
                target={
                  mechanism === "sts-quay-crane"
                    ? [0, 10, -3]
                    : mechanism === "asrs-stacker-crane"
                      ? [0, 3.5, 0]
                      : [0, 1.4, 0]
                }
              />
            </Canvas>
          </div>
        </section>

        <aside className="twin-panel" aria-label="Telemetria de juntas">
          <strong>Juntas Avaliadas</strong>
          <dl className="twin-kv">
            <dt>Progresso</dt>
            <dd>{(evalPose.progress * 100).toFixed(0)}%</dd>
            <dt>Interrompido em</dt>
            <dd>
              {interruptedAtMs !== null ? `${interruptedAtMs} ms` : "Não"}
            </dd>
            {overrides.map((ov) => (
              <div key={ov.nodeName} style={{ display: "contents" }}>
                <dt>{ov.nodeName}</dt>
                <dd>
                  {ov.rotationEuler
                    ? `rot [${ov.rotationEuler.map((n) => n.toFixed(2)).join(", ")}] rad`
                    : `pos [${(ov.positionOffset ?? [0, 0, 0]).map((n) => n.toFixed(2)).join(", ")}] m`}
                </dd>
              </div>
            ))}
          </dl>
        </aside>
      </div>
    </div>
  );
}
