import { useCallback, useEffect, useRef, useState } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import { Quaternion } from "three";
import {
  Bug,
  Link2,
  Pause,
  Play,
  RotateCcw,
  StepForward,
  Unlink2,
} from "lucide-react";
import { StudioLight } from "../../../StudioLight";
import {
  buildPhysicsFixture,
  type BrakingLabParams,
  type PhysicsFixtureId,
  type PhysicsFrameSnapshot,
  type RapierPhysicsWorld,
} from "../engine/physics/rapierEngine";

const FIXTURE_LABELS: Record<PhysicsFixtureId, string> = {
  drop_and_rest: "Queda Livre & Apoio Estático",
  collision_ccd: "Colisão & CCD (Anti-Tunneling)",
  prismatic_limits: "Junta Prismática com Limites",
  grip_ownership: "Grip Attach / Detach (Ownership Único)",
  cargo_braking: "Frenagem de Carga Sintética",
};

function PhysicsStage({
  worldRef,
  playing,
  debugOverlay,
  onSnapshot,
}: {
  worldRef: React.MutableRefObject<RapierPhysicsWorld | null>;
  playing: boolean;
  debugOverlay: boolean;
  onSnapshot: (snap: PhysicsFrameSnapshot) => void;
}) {
  const [frame, setFrame] = useState<PhysicsFrameSnapshot | null>(null);
  const frameTick = useRef(0);

  useFrame((_, delta) => {
    const w = worldRef.current;
    if (!w) return;
    if (playing) {
      w.advanceFrame(delta);
    }
    const snap = w.snapshot();
    setFrame(snap);
    if (++frameTick.current % 6 === 0) {
      onSnapshot(snap);
    }
  });

  return (
    <>
      <StudioLight x={0} z={0} radius={16} high={false} />
      <gridHelper
        args={[24, 24, "#4b6a82", "#263c50"]}
        position={[0, 0.01, 0]}
      />
      {frame?.bodies.map((b) => {
        const q = new Quaternion(...b.rotation).normalize();
        const [hx, hy, hz] = b.halfExtents;
        return (
          <group key={b.id} position={b.position} quaternion={q}>
            <mesh castShadow receiveShadow>
              <boxGeometry args={[hx * 2, hy * 2, hz * 2]} />
              <meshStandardMaterial
                color={b.color}
                roughness={0.52}
                metalness={0.22}
                opacity={b.sensor ? 0.35 : 1}
                transparent={b.sensor}
              />
            </mesh>
            {debugOverlay && (
              <mesh>
                <boxGeometry
                  args={[hx * 2 + 0.04, hy * 2 + 0.04, hz * 2 + 0.04]}
                />
                <meshBasicMaterial
                  color={
                    b.kind === "STATIC"
                      ? "#66d9ef"
                      : b.ownerId
                        ? "#5ef3d3"
                        : "#ff6b6b"
                  }
                  wireframe
                />
              </mesh>
            )}
          </group>
        );
      })}
      <OrbitControls makeDefault enableDamping={false} target={[0, 1.2, 0]} />
    </>
  );
}

/**
 * Isolated Rapier 3D Physics Lab (PHY-01..07, CARGO3D-05).
 * Strictly SIMULATED: never writes to operational Core endpoints or tables.
 */
export default function PhysicsLab() {
  const [fixture, setFixture] = useState<PhysicsFixtureId>("drop_and_rest");
  const [playing, setPlaying] = useState(false);
  const [debugOverlay, setDebugOverlay] = useState(false); // OFF by default per PHY-07
  const [params, setParams] = useState<BrakingLabParams>({
    massKg: 120,
    friction: 0.35,
    restitution: 0.1,
    decelerationMs2: 5.5,
  });
  const [snap, setSnap] = useState<PhysicsFrameSnapshot | null>(null);
  const [statusMsg, setStatusMsg] = useState(
    "Pronto (passo fixo 1/60 s, Rapier 3D WASM).",
  );
  const worldRef = useRef<RapierPhysicsWorld | null>(null);

  const rebuild = useCallback(
    async (nextFixture: PhysicsFixtureId, nextParams: BrakingLabParams) => {
      setPlaying(false);
      worldRef.current?.dispose();
      worldRef.current = null;
      const created = await buildPhysicsFixture(nextFixture, nextParams);
      worldRef.current = created;
      setSnap(created.snapshot());
      setStatusMsg(
        `Fixture '${FIXTURE_LABELS[nextFixture]}' inicializado (SIMULATED).`,
      );
    },
    [],
  );

  useEffect(() => {
    let mounted = true;
    void buildPhysicsFixture(fixture, params)
      .then((created) => {
        if (!mounted) {
          created.dispose();
          return;
        }
        worldRef.current?.dispose();
        worldRef.current = created;
        setSnap(created.snapshot());
      })
      .catch((err) => {
        if (mounted) {
          setStatusMsg(
            `Fallback cinemático: falha ao iniciar Rapier WASM (${err instanceof Error ? err.message : String(err)}).`,
          );
        }
      });
    return () => {
      mounted = false;
      worldRef.current?.dispose();
      worldRef.current = null;
    };
  }, [fixture, params]);

  const stepOnce = () => {
    const w = worldRef.current;
    if (!w) return;
    w.stepFixed();
    setSnap(w.snapshot());
  };

  const handleAttach = (holder: string) => {
    const w = worldRef.current;
    if (!w) return;
    const res = w.attachCargo(holder, "cargo_unit_1", [0, -0.55, 0]);
    if (res.ok) {
      w.setKinematicPosition(holder, [0, 2.1, 0]);
      w.stepFixed();
      setStatusMsg(`Acoplado exclusivamente a ${holder} (sem duplicação).`);
    } else {
      setStatusMsg(res.error ?? "Acoplamento rejeitado.");
    }
    setSnap(w.snapshot());
  };

  const handleDetach = (holder: string) => {
    const w = worldRef.current;
    if (!w) return;
    const res = w.detachCargo(holder, "cargo_unit_1");
    setStatusMsg(
      res.ok ? `Liberado por ${holder}.` : (res.error ?? "Erro ao liberar."),
    );
    setSnap(w.snapshot());
  };

  return (
    <div className="twin-wb" data-testid="physics-lab">
      <div className="twin-wb-bar">
        <div>
          <h2>Laboratório Físico Isolado · Rapier 3D WASM</h2>
          <p className="text-sm">
            Ambiente experimental (SIMULATED) com passo fixo 1/60 s, gravidade
            SI e zero mutação operacional.
          </p>
        </div>
        <div className="twin-wb-badges">
          <span className="twin-pill" data-tone="warn">
            SIMULATED · NÃO OPERACIONAL
          </span>
          <span className="twin-pill" data-testid="physics-step-count">
            Passos: {snap?.stepCount ?? 0} · t=
            {snap?.simTimeS.toFixed(2) ?? "0.00"}s
          </span>
        </div>
      </div>

      <div className="twin-wb-grid">
        <aside
          className="twin-panel"
          aria-label="Fixtures e parâmetros físicos"
        >
          <strong>Cenário físico</strong>
          <select
            aria-label="Selecionar fixture físico"
            value={fixture}
            onChange={(e) => setFixture(e.target.value as PhysicsFixtureId)}
          >
            {Object.entries(FIXTURE_LABELS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>

          <label className="text-xs">
            Atrito sintético (μ = {params.friction.toFixed(2)})
            <input
              type="range"
              min={0.05}
              max={0.95}
              step={0.05}
              value={params.friction}
              onChange={(e) =>
                setParams((p) => ({ ...p, friction: Number(e.target.value) }))
              }
            />
          </label>
          <label className="text-xs">
            Massa (kg = {params.massKg})
            <input
              type="range"
              min={10}
              max={500}
              step={10}
              value={params.massKg}
              onChange={(e) =>
                setParams((p) => ({ ...p, massKg: Number(e.target.value) }))
              }
            />
          </label>
          <label className="text-xs">
            Frenagem sintética ({params.decelerationMs2.toFixed(1)} m/s²)
            <input
              type="range"
              min={1}
              max={9}
              step={0.5}
              value={params.decelerationMs2}
              onChange={(e) =>
                setParams((p) => ({
                  ...p,
                  decelerationMs2: Number(e.target.value),
                }))
              }
            />
          </label>

          {fixture === "grip_ownership" && (
            <div className="flex flex-col gap-2">
              <strong>Controle de Ownership Único</strong>
              <button type="button" onClick={() => handleAttach("gripper_a")}>
                <Link2 size={14} /> Acoplar Garra A
              </button>
              <button type="button" onClick={() => handleAttach("gripper_b")}>
                <Link2 size={14} /> Tentar Garra B (Conflito)
              </button>
              <button type="button" onClick={() => handleDetach("gripper_a")}>
                <Unlink2 size={14} /> Liberar Garra A
              </button>
            </div>
          )}

          <p role="status" className="text-xs" data-testid="physics-status">
            {statusMsg}
          </p>
        </aside>

        <section
          className="twin-viewport-shell"
          aria-label="Viewport físico Rapier"
        >
          <div className="twin-toolbar">
            <button
              type="button"
              className="primary"
              aria-pressed={playing}
              onClick={() => setPlaying((v) => !v)}
            >
              {playing ? <Pause size={14} /> : <Play size={14} />}
              {playing ? "Pausar" : "Executar"}
            </button>
            <button type="button" disabled={!snap} onClick={stepOnce}>
              <StepForward size={14} /> Passo 1/60s
            </button>
            <button type="button" onClick={() => void rebuild(fixture, params)}>
              <RotateCcw size={14} /> Reiniciar
            </button>
            <button
              type="button"
              aria-pressed={debugOverlay}
              onClick={() => setDebugOverlay((v) => !v)}
            >
              <Bug size={14} /> Debug Colliders
            </button>
          </div>
          <div className="twin-viewport-canvas" data-testid="physics-canvas">
            <Canvas
              camera={{ fov: 45, position: [7, 5.5, 9], near: 0.1, far: 200 }}
            >
              <PhysicsStage
                worldRef={worldRef}
                playing={playing}
                debugOverlay={debugOverlay}
                onSnapshot={setSnap}
              />
            </Canvas>
          </div>
        </section>

        <aside className="twin-panel" aria-label="Telemetria física">
          <strong>Telemetria Rapier 3D</strong>
          <dl className="twin-kv">
            <dt>Origem</dt>
            <dd>SIMULATED</dd>
            <dt>Passo fixo</dt>
            <dd>16,67 ms (60 Hz)</dd>
            <dt>Corpos</dt>
            <dd data-testid="physics-body-count">{snap?.bodies.length ?? 0}</dd>
            <dt>Contatos</dt>
            <dd>{snap?.activeContacts ?? 0}</dd>
            <dt>Juntas</dt>
            <dd>{snap?.joints.length ?? 0}</dd>
            <dt>Lag Clamp</dt>
            <dd>{snap?.lagClamped ? "Ativo" : "Nominal"}</dd>
          </dl>
          <strong>Posições (m)</strong>
          <dl className="twin-kv">
            {(snap?.bodies ?? [])
              .filter((b) => b.id !== "floor")
              .map((b) => (
                <div key={b.id} style={{ display: "contents" }}>
                  <dt>{b.id}</dt>
                  <dd>
                    {b.position.map((v) => v.toFixed(2)).join(", ")}
                    {b.ownerId ? ` [owner:${b.ownerId}]` : ""}
                  </dd>
                </div>
              ))}
          </dl>
        </aside>
      </div>
    </div>
  );
}
