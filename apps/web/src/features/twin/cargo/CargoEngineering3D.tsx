import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import { Color, InstancedMesh, Object3D } from "three";
import { Download, FlaskConical, RotateCw, ShieldCheck } from "lucide-react";
import { GlbEntityMesh } from "../assets/GlbEntityMesh";
import {
  StudioEnvironment,
  useIndustrialFloorTexture,
} from "../engine/renderer/StudioEnvironment";
import {
  CARGO_VEHICLES,
  computeCargoBalance,
  generate200BoxFixture,
  validateCargoArrangement,
  type CargoBoxItem,
  type CargoVehiclePreset,
} from "./cargoPhysics";
import { buildPhysicsFixture } from "../engine/physics/rapierEngine";

const INITIAL_DEMO_BOXES: CargoBoxItem[] = [
  {
    id: "BX-01",
    sku: "KIT-A",
    stopOrder: 1,
    xMm: 0,
    yMm: 0,
    zMm: 0,
    wMm: 1000,
    hMm: 900,
    dMm: 1200,
    massG: 420000,
    fragile: false,
  },
  {
    id: "BX-02",
    sku: "KIT-A",
    stopOrder: 2,
    xMm: 1050,
    yMm: 0,
    zMm: 0,
    wMm: 1000,
    hMm: 900,
    dMm: 1200,
    massG: 380000,
    fragile: false,
  },
  {
    id: "BX-03",
    sku: "MTR-22",
    stopOrder: 3,
    xMm: 0,
    yMm: 0,
    zMm: 1250,
    wMm: 1000,
    hMm: 800,
    dMm: 1200,
    massG: 510000,
    fragile: false,
  },
  {
    id: "BX-04",
    sku: "SENS-04",
    stopOrder: 4,
    xMm: 0,
    yMm: 900,
    zMm: 0,
    wMm: 900,
    hMm: 600,
    dMm: 1100,
    massG: 140000,
    fragile: true,
  },
  {
    id: "BX-05",
    sku: "CHASSIS",
    stopOrder: 5,
    xMm: 1050,
    yMm: 0,
    zMm: 1250,
    wMm: 1000,
    hMm: 850,
    dMm: 1200,
    massG: 460000,
    fragile: false,
  },
];

function InstancedCargoBoxes({
  boxes,
  internalWidthMm,
  exploded,
  replayLimit,
  selectedId,
  invalidIds,
}: {
  boxes: CargoBoxItem[];
  internalWidthMm: number;
  exploded: boolean;
  replayLimit: number;
  selectedId: string;
  invalidIds: Set<string>;
}) {
  const meshRef = useRef<InstancedMesh>(null);
  const visible = useMemo(
    () => boxes.slice(0, Math.min(replayLimit, boxes.length)),
    [boxes, replayLimit],
  );

  useEffect(() => {
    const mesh = meshRef.current;
    if (!mesh) return;
    const dummy = new Object3D();
    const color = new Color();
    const expScale = exploded ? 1.18 : 1.0;
    for (let i = 0; i < visible.length; i++) {
      const b = visible[i]!;
      // Longitudinal zMm -> scene +X, transverse xMm -> scene Z centered, vertical yMm -> scene +Y
      const cx = ((b.zMm + b.dMm / 2) / 1000) * expScale;
      const cy = ((b.yMm + b.hMm / 2) / 1000) * expScale + 0.95;
      const cz = ((b.xMm + b.wMm / 2 - internalWidthMm / 2) / 1000) * expScale;
      dummy.position.set(cx, cy, cz);
      dummy.scale.set(
        Math.max(0.05, b.dMm / 1000 - 0.02),
        Math.max(0.05, b.hMm / 1000 - 0.02),
        Math.max(0.05, b.wMm / 1000 - 0.02),
      );
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      if (invalidIds.has(b.id)) {
        color.set("#ef4444");
      } else if (b.id === selectedId) {
        color.set("#5ef3d3");
      } else if (b.fragile) {
        color.set("#f59e0b");
      } else {
        color.set("#3b82f6");
      }
      mesh.setColorAt(i, color);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }, [visible, internalWidthMm, exploded, selectedId, invalidIds]);

  return (
    <instancedMesh
      key={`cargo-${visible.length}`}
      ref={meshRef}
      args={[undefined, undefined, Math.max(1, visible.length)]}
    >
      <boxGeometry args={[1, 1, 1]} />
      <meshStandardMaterial roughness={0.5} metalness={0.12} />
    </instancedMesh>
  );
}

export default function CargoEngineering3D() {
  const [vehicleKind, setVehicleKind] =
    useState<CargoVehiclePreset>("rigid-truck");
  const [stress200, setStress200] = useState(false);
  const [demoBoxes, setDemoBoxes] =
    useState<CargoBoxItem[]>(INITIAL_DEMO_BOXES);
  const [selectedId, setSelectedId] = useState("BX-04");
  const [cutaway, setCutaway] = useState(true);
  const [exploded, setExploded] = useState(false);
  const [internalCam, setInternalCam] = useState(false);
  const [replayStep, setReplayStep] = useState(200);
  const [planStatus, setPlanStatus] = useState<string>(
    "Plano validado em preview (nenhuma mutação operacional aplicada).",
  );
  const [brakingResult, setBrakingResult] = useState<{
    maxDisplacementM: number;
    status: string;
  } | null>(null);
  const [runningBrake, setRunningBrake] = useState(false);
  const floorTex = useIndustrialFloorTexture("asphalt", 10);

  const vehicle = CARGO_VEHICLES[vehicleKind];
  const stressBoxes = useMemo(
    () => generate200BoxFixture(CARGO_VEHICLES["tractor-trailer"]),
    [],
  );
  const activeBoxes = stress200 ? stressBoxes : demoBoxes;

  const validation = useMemo(
    () => validateCargoArrangement(vehicle, activeBoxes),
    [vehicle, activeBoxes],
  );
  const balance = useMemo(
    () => computeCargoBalance(vehicle, activeBoxes),
    [vehicle, activeBoxes],
  );

  const volumeUtilizationPct = useMemo(() => {
    const cap =
      vehicle.internalLengthMm *
      vehicle.internalWidthMm *
      vehicle.internalHeightMm;
    const used = activeBoxes.reduce((acc, b) => acc + b.wMm * b.hMm * b.dMm, 0);
    return Number(((used / Math.max(1, cap)) * 100).toFixed(1));
  }, [vehicle, activeBoxes]);

  const invalidIds = useMemo(
    () => new Set(validation.violations.map((v) => v.itemId)),
    [validation],
  );

  const selectedBox =
    activeBoxes.find((b) => b.id === selectedId) ?? activeBoxes[0]!;

  const updateSelectedBox = (patch: Partial<CargoBoxItem>) => {
    if (stress200) return;
    setDemoBoxes((prev) =>
      prev.map((b) => (b.id === selectedBox.id ? { ...b, ...patch } : b)),
    );
  };

  const injectInvalidOverlap = () => {
    setStress200(false);
    setSelectedId("BX-04");
    setDemoBoxes((prev) =>
      prev.map((b) =>
        b.id === "BX-04" ? { ...b, xMm: 200, yMm: 200, zMm: 200 } : b,
      ),
    );
    setPlanStatus(
      "Edição manual colidente detectada — confirmação bloqueada pelo validador (DT-S04).",
    );
  };

  const resetValidPlan = () => {
    setDemoBoxes(INITIAL_DEMO_BOXES);
    setPlanStatus("Arranjo válido restaurado.");
  };

  const runBrakingLab = async () => {
    setRunningBrake(true);
    try {
      const world = await buildPhysicsFixture("cargo_braking", {
        massKg: 120,
        friction: 0.35,
        restitution: 0.1,
        decelerationMs2: 5.5,
      });
      const before =
        world.snapshot().bodies.find((b) => b.id === "cargo_front")
          ?.position[2] ?? 0;
      for (let i = 0; i < 60; i++) world.stepFixed();
      const after =
        world.snapshot().bodies.find((b) => b.id === "cargo_front")
          ?.position[2] ?? before;
      world.dispose();
      setBrakingResult({
        maxDisplacementM: Number(Math.abs(after - before).toFixed(3)),
        status:
          "SIMULATED (Rapier 3D isolado · frenagem 5.5 m/s² · plano operacional intocado)",
      });
    } catch (e) {
      setBrakingResult({
        maxDisplacementM: 0,
        status: `Erro no lab Rapier: ${e instanceof Error ? e.message : String(e)}`,
      });
    } finally {
      setRunningBrake(false);
    }
  };

  const exportReport = () => {
    const payload = {
      vehicle,
      boxCount: activeBoxes.length,
      validation,
      balance,
      volumeUtilizationPct,
      brakingLab: brakingResult,
      generatedAt: new Date().toISOString(),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json",
    });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `atlas-cargo-plan-${vehicleKind}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const maxSeq = Math.max(1, activeBoxes.length);

  return (
    <div className="twin-wb" data-testid="cargo-engineering-3d">
      <div className="twin-wb-bar">
        <div>
          <p className="eyebrow">
            Onda 3D-09 · Cargo Engineering · Validador Inteiro-mm & COM
            Analítico
          </p>
          <h2>
            Engenharia de Carga 3D (Veículos Paramétricos, Cutaway & Lab
            Frenagem)
          </h2>
        </div>
        <div className="twin-wb-badges">
          <span
            className="twin-pill"
            data-tone={validation.valid ? "live" : "bad"}
            data-testid="cargo-validation-badge"
          >
            {validation.valid
              ? `VÁLIDO (${activeBoxes.length} caixas)`
              : `INVÁLIDO (${validation.violations.length} violações)`}
          </span>
          <span
            className="twin-pill"
            data-tone="accent"
            data-testid="cargo-com-badge"
          >
            COM: Z={balance.combinedComM[2].toFixed(2)}m Y=
            {balance.combinedComM[1].toFixed(2)}m · {balance.cargoMassKg} kg
          </span>
          <span className="twin-pill">
            Eixos:{" "}
            {balance.frontReactionKg !== null
              ? `Diant. ${balance.frontReactionKg}kg / Tras. ${balance.rearReactionKg}kg`
              : "N/A (Multi-eixo articulado)"}
          </span>
        </div>
      </div>

      <div className="twin-wb-bar">
        <div className="flex flex-wrap gap-2 items-center">
          <label>
            Veículo paramétrico
            <select
              aria-label="Selecionar veículo de carga"
              value={vehicleKind}
              onChange={(e) => {
                setVehicleKind(e.target.value as CargoVehiclePreset);
                setStress200(false);
              }}
            >
              <option value="utility-van">Furgão Utilitário (3,6m)</option>
              <option value="rigid-truck">Caminhão Rígido Baú (5,6m)</option>
              <option value="tractor-trailer">
                Cavalo + Semirreboque 13,6m (Multi-eixo)
              </option>
            </select>
          </label>
          <button
            type="button"
            aria-pressed={stress200}
            data-testid="cargo-toggle-200"
            onClick={() => {
              const next = !stress200;
              setStress200(next);
              if (next) {
                setVehicleKind("tractor-trailer");
                setPlanStatus(
                  "Fixture determinístico de 200 pacotes validado (0 violações).",
                );
              }
              setReplayStep(200);
            }}
          >
            {stress200
              ? "Benchmark 200 Caixas: ON"
              : "Carregar 200 Caixas (E3D-09)"}
          </button>
          <button
            type="button"
            data-testid="cargo-inject-invalid"
            onClick={injectInvalidOverlap}
          >
            Testar Edição Colidente (DT-S04)
          </button>
          <button type="button" onClick={resetValidPlan}>
            Restaurar Plano Válido
          </button>
        </div>
        <div className="flex flex-wrap gap-2 items-center">
          <button
            type="button"
            aria-pressed={cutaway}
            onClick={() => setCutaway((v) => !v)}
          >
            {cutaway ? "Cutaway: ON" : "Baú Fechado"}
          </button>
          <button
            type="button"
            aria-pressed={exploded}
            onClick={() => setExploded((v) => !v)}
          >
            Vista Explodida
          </button>
          <button
            type="button"
            aria-pressed={internalCam}
            onClick={() => setInternalCam((v) => !v)}
          >
            Câmera Interna
          </button>
          <button
            type="button"
            className="primary"
            disabled={runningBrake}
            data-testid="cargo-run-braking"
            onClick={() => void runBrakingLab()}
          >
            <FlaskConical size={15} />{" "}
            {runningBrake ? "Simulando…" : "Lab Frenagem Rapier (DT-S05)"}
          </button>
          <button type="button" onClick={exportReport}>
            <Download size={15} /> Relatório JSON
          </button>
        </div>
      </div>

      {brakingResult && (
        <p role="status" data-testid="cargo-braking-result">
          <strong>Lab Frenagem:</strong> Deslocamento máximo medido ={" "}
          <code>{brakingResult.maxDisplacementM} m</code> ·{" "}
          {brakingResult.status}
        </p>
      )}

      <div className="twin-wb-grid">
        <aside className="twin-panel" aria-label="Editor Manual e Restrições">
          <strong>Pacotes ({activeBoxes.length})</strong>
          <label className="text-xs">
            Sequência carga/descarga ({Math.min(replayStep, maxSeq)}/{maxSeq})
            <input
              type="range"
              min={1}
              max={maxSeq}
              value={Math.min(replayStep, maxSeq)}
              onChange={(e) => setReplayStep(Number(e.target.value))}
            />
          </label>
          {!stress200 && (
            <>
              <div className="flex flex-wrap gap-1">
                {demoBoxes.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    className="twin-pill"
                    aria-pressed={selectedBox.id === b.id}
                    onClick={() => setSelectedId(b.id)}
                  >
                    {b.id}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap gap-2 items-center">
                <label className="text-xs">
                  Z Long. (mm)
                  <input
                    type="number"
                    step={100}
                    style={{ width: 84 }}
                    value={selectedBox.zMm}
                    onChange={(e) =>
                      updateSelectedBox({ zMm: Number(e.target.value) })
                    }
                  />
                </label>
                <label className="text-xs">
                  Y Alt. (mm)
                  <input
                    type="number"
                    step={100}
                    style={{ width: 84 }}
                    value={selectedBox.yMm}
                    onChange={(e) =>
                      updateSelectedBox({ yMm: Number(e.target.value) })
                    }
                  />
                </label>
                <button
                  type="button"
                  onClick={() =>
                    updateSelectedBox({
                      wMm: selectedBox.dMm,
                      dMm: selectedBox.wMm,
                    })
                  }
                >
                  <RotateCw size={14} /> Girar 90°
                </button>
              </div>
            </>
          )}
          <button
            type="button"
            className="primary"
            disabled={!validation.valid}
            data-testid="cargo-confirm-plan"
            onClick={() =>
              setPlanStatus(
                `Plano versionado confirmado com ${activeBoxes.length} volumes e 0 violações.`,
              )
            }
          >
            <ShieldCheck size={15} /> Confirmar Arranjo Validado
          </button>
          <p className="text-xs" style={{ margin: 0 }}>
            {planStatus}
          </p>
          {validation.violations.length > 0 && (
            <ul
              className="text-xs"
              style={{ color: "var(--bad)", margin: 0, paddingLeft: "1.1rem" }}
              data-testid="cargo-violations-list"
            >
              {validation.violations.slice(0, 6).map((v, i) => (
                <li key={i}>
                  <strong>{v.code}:</strong> {v.message}
                </li>
              ))}
            </ul>
          )}
        </aside>

        <section className="twin-viewport-shell" aria-label="Viewport Carga 3D">
          <div className="twin-viewport-canvas">
            <Canvas
              key={`${vehicleKind}-${internalCam ? "in" : "out"}`}
              shadows
              dpr={[1, 1.5]}
              camera={{
                position: internalCam
                  ? [0.6, 2.0, 0]
                  : vehicleKind === "tractor-trailer"
                    ? [14, 8.5, 16]
                    : [11, 6.5, 9.5],
                fov: 42,
              }}
            >
              <color attach="background" args={["#0b1622"]} />
              <StudioEnvironment
                center={[4, 0, 0]}
                radius={18}
                envIntensity={0.95}
                keyIntensity={1.75}
              />
              <mesh
                rotation={[-Math.PI / 2, 0, 0]}
                position={[4, -0.02, 0]}
                receiveShadow
              >
                <planeGeometry args={[32, 18]} />
                <meshStandardMaterial
                  map={floorTex ?? undefined}
                  color="#243340"
                  roughness={0.78}
                  metalness={0.12}
                />
              </mesh>
              <gridHelper args={[30, 15, "#2b4257", "#182836"]} />

              <GlbEntityMesh
                id="VEHICLE-CHASSIS"
                assetRef={
                  vehicleKind === "utility-van"
                    ? "utility-van"
                    : vehicleKind === "rigid-truck"
                      ? "rigid-truck"
                      : "tractor-unit"
                }
                positionM={[-3.2, 0, 0]}
                rotationQuat={[0, 0, 0, 1]}
                bboxM={[3.5, 2.8, 2.4]}
                state="IDLE"
              />

              <mesh
                position={[
                  vehicle.internalLengthMm / 2000,
                  vehicle.internalHeightMm / 2000 + 0.95,
                  0,
                ]}
              >
                <boxGeometry
                  args={[
                    vehicle.internalLengthMm / 1000,
                    vehicle.internalHeightMm / 1000,
                    vehicle.internalWidthMm / 1000,
                  ]}
                />
                <meshStandardMaterial
                  color="#64748b"
                  wireframe={cutaway}
                  transparent
                  opacity={cutaway ? 0.55 : 0.3}
                />
              </mesh>

              <InstancedCargoBoxes
                boxes={activeBoxes}
                internalWidthMm={vehicle.internalWidthMm}
                exploded={exploded}
                replayLimit={replayStep}
                selectedId={selectedBox.id}
                invalidIds={invalidIds}
              />

              {/* Exact Center of Mass (COM) 3D indicator */}
              <mesh
                position={[
                  balance.combinedComM[2],
                  balance.combinedComM[1] + 0.95,
                  balance.combinedComM[0] - vehicle.internalWidthMm / 2000,
                ]}
              >
                <sphereGeometry args={[0.24, 16, 16]} />
                <meshStandardMaterial
                  color="#f43f5e"
                  emissive="#f43f5e"
                  emissiveIntensity={0.6}
                />
              </mesh>

              <OrbitControls
                makeDefault
                target={[vehicle.internalLengthMm / 2000, 1.8, 0]}
              />
            </Canvas>
          </div>
        </section>

        <aside className="twin-panel" aria-label="Medidores de Balanço">
          <strong>Balanço & Capacidade</strong>
          <dl className="twin-kv">
            <dt>Veículo</dt>
            <dd>{vehicle.label}</dd>
            <dt>Carga / Tara</dt>
            <dd>
              {balance.cargoMassKg} kg / {vehicle.maxPayloadKg} kg (Total:{" "}
              {balance.totalMassKg} kg)
            </dd>
            <dt>Volume</dt>
            <dd>{volumeUtilizationPct}% ocupado</dd>
            <dt>COM Combinado</dt>
            <dd>
              X={balance.combinedComM[0].toFixed(2)} · Y=
              {balance.combinedComM[1].toFixed(2)} · Z=
              {balance.combinedComM[2].toFixed(2)} m
            </dd>
            <dt>Zonas Massa</dt>
            <dd>
              F {balance.massZones.frontPct}% · M {balance.massZones.midPct}% ·
              T {balance.massZones.rearPct}%
            </dd>
            <dt>Reação Eixos</dt>
            <dd>
              {balance.frontReactionKg !== null
                ? `Diant. ${balance.frontReactionKg} kg · Tras. ${balance.rearReactionKg} kg`
                : balance.axleModelNote}
            </dd>
          </dl>
        </aside>
      </div>
    </div>
  );
}
