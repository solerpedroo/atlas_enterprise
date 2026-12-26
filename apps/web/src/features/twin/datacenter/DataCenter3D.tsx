import { useMemo, useState } from "react";
import { Canvas } from "@react-three/fiber";
import { Line, OrbitControls } from "@react-three/drei";
import { useQuery } from "@tanstack/react-query";
import { Eye, Flame, Plus, Server, ShieldCheck } from "lucide-react";
import { api, apiRequest } from "../../../session";
import type { Membership } from "../../../Jobs";
import { GlbEntityMesh } from "../assets/GlbEntityMesh";
import {
  StudioEnvironment,
  useIndustrialFloorTexture,
} from "../engine/renderer/StudioEnvironment";

interface DcRackView {
  id: string;
  code: string;
  name: string;
  totalU: number;
  aisleKind: string;
  posXM: number;
  posZM: number;
  maxPowerW: number;
  syntheticInventory: boolean;
}

interface DcEquipmentView {
  id: string;
  rackId: string;
  code: string;
  name: string;
  kind: string;
  uStart: number;
  uHeight: number;
  depthMm: number;
  ratedPowerW: number;
  serviceKey: string;
  assetRef: string;
  provenance: string;
}

interface DcLinkView {
  id: string;
  fromEquipmentId: string;
  toEquipmentId: string;
  linkKind: string;
  bandwidthGbps: number;
}

interface DcMetricReading {
  serviceKey: string;
  metricKey: string;
  label: string;
  value: number | null;
  unit: string;
  provenance: "OBSERVED" | "ESTIMATED" | "NA" | "SIMULATED";
  freshness: string;
  observedAtIso: string | null;
  definition: string;
}

interface DcOverviewView {
  disclaimer: string;
  racks: DcRackView[];
  equipment: DcEquipmentView[];
  links: DcLinkView[];
  metrics: DcMetricReading[];
}

const U_HEIGHT_M = 0.04445;

export default function DataCenter3D({ member }: { member: Membership }) {
  const [cutawayDoor, setCutawayDoor] = useState(true);
  const [thermalFaultSim, setThermalFaultSim] = useState(false);
  const [view2D, setView2D] = useState(false);
  const [selectedEquipId, setSelectedEquipId] = useState("");
  const [installCode, setInstallCode] = useState("SRV-TEST-01");
  const [installUStart, setInstallUStart] = useState(12); // defaults to occupied U12 to easily test 409 collision
  const [installUHeight, setInstallUHeight] = useState(2);
  const floorTex = useIndustrialFloorTexture("datacenter", 8);
  const [feedback, setFeedback] = useState<{
    tone: "live" | "bad";
    text: string;
  } | null>(null);

  const overviewQuery = useQuery({
    queryKey: ["datacenter", member.tenantId, "overview"],
    queryFn: () => api<DcOverviewView>("datacenter/overview", member.tenantId),
  });

  const data = overviewQuery.data;
  const rack = data?.racks[0] ?? null;
  const equipment = data?.equipment ?? [];
  const selectedEquip =
    equipment.find((e) => e.id === selectedEquipId) ?? equipment[0] ?? null;

  const equipYMap = useMemo(() => {
    const m = new Map<string, number>();
    for (const eq of equipment) {
      const y = 0.14 + (eq.uStart - 1 + eq.uHeight / 2) * U_HEIGHT_M;
      m.set(eq.id, y);
    }
    return m;
  }, [equipment]);

  // Isolated SIMULATED thermal/power telemetry (DT-S09) — strictly separated from OBSERVED Core metrics
  const simulatedMetrics = useMemo<DcMetricReading[]>(
    () => [
      {
        serviceKey: "crac-unit-01",
        metricKey: "inlet_air_temperature",
        label: "Temp. Insuflamento CRAC",
        value: thermalFaultSim ? 36.4 : 21.8,
        unit: "°C",
        provenance: "SIMULATED",
        freshness: "LIVE",
        observedAtIso: new Date().toISOString(),
        definition: thermalFaultSim
          ? "Falha térmica simulada do CRAC-01 — NÃO altera métricas OBSERVED nem reinicia serviços."
          : "Fluxo térmico ilustrativo corredor frio.",
      },
    ],
    [thermalFaultSim],
  );

  const installEquipment = async () => {
    if (!rack) return;
    const res = await apiRequest<DcEquipmentView>(
      "POST",
      `datacenter/racks/${rack.id}/equipment`,
      member.tenantId,
      {
        code: installCode.trim() || "SRV-LAB-01",
        name: "Servidor Teste Validação U",
        kind: "SERVER",
        uStart: installUStart,
        uHeight: installUHeight,
        depthMm: 740,
        ratedPowerW: 320,
        serviceKey: "atlas-core",
        assetRef: "dc-server-2u",
      },
    );
    if (res.status >= 200 && res.status < 300 && res.data) {
      setFeedback({
        tone: "live",
        text: `Equipamento ${res.data.code} instalado em U${res.data.uStart}..U${res.data.uStart + res.data.uHeight - 1}.`,
      });
      await overviewQuery.refetch();
    } else {
      setFeedback({
        tone: "bad",
        text: `REJEITADO HTTP ${res.status}: ${res.errorText ?? "Erro"}`,
      });
    }
  };

  return (
    <div className="twin-wb" data-testid="datacenter-3d">
      <div className="twin-wb-bar">
        <div>
          <p className="eyebrow">
            Onda 3D-12 · Data Center Twin · Read-Only Allowlisted Telemetry
            (Zero Controle de Infra)
          </p>
          <h2>Data Center 3D (Rack 42U, Dependências & Telemetria Honesta)</h2>
        </div>
        <div className="twin-wb-badges">
          <span
            className="twin-pill"
            data-tone="live"
            data-testid="dc-equip-count"
          >
            Rack {rack?.code ?? "RACK-A01"} ({rack?.totalU ?? 42}U) ·{" "}
            {equipment.length} equipamentos
          </span>
          <span className="twin-pill" data-tone="accent">
            <ShieldCheck size={13} /> Read-Only (Sem Docker Socket/Shell)
          </span>
          <span
            className="twin-pill"
            data-tone={thermalFaultSim ? "warn" : "live"}
            data-testid="dc-thermal-badge"
          >
            Temp. SIMULATED:{" "}
            {thermalFaultSim ? "36.4 °C (CRAC FAULT)" : "21.8 °C"}
          </span>
        </div>
      </div>

      <p className="text-xs" style={{ color: "var(--sub)", margin: 0 }}>
        {data?.disclaimer}
      </p>

      <div className="twin-wb-bar">
        <div className="flex flex-wrap gap-2 items-center">
          <button
            type="button"
            aria-pressed={cutawayDoor}
            onClick={() => setCutawayDoor((v) => !v)}
          >
            {cutawayDoor ? "Porta Cutaway: Aberta" : "Porta Fechada"}
          </button>
          <button
            type="button"
            aria-pressed={thermalFaultSim}
            data-testid="dc-toggle-thermal-sim"
            onClick={() => setThermalFaultSim((v) => !v)}
          >
            <Flame size={15} />{" "}
            {thermalFaultSim
              ? "Limpar Alerta Térmico Simulado"
              : "Simular Falha Térmica CRAC (DT-S09)"}
          </button>
          <button
            type="button"
            aria-pressed={view2D}
            onClick={() => setView2D((v) => !v)}
          >
            <Eye size={15} /> {view2D ? "Voltar ao 3D" : "Mapa U 2D"}
          </button>
        </div>

        <div className="flex flex-wrap gap-2 items-center">
          <label className="text-xs">
            Código
            <input
              type="text"
              style={{ width: 132 }}
              value={installCode}
              onChange={(e) => setInstallCode(e.target.value)}
            />
          </label>
          <label className="text-xs">
            U Início
            <input
              type="number"
              min={1}
              max={42}
              style={{ width: 64 }}
              value={installUStart}
              onChange={(e) => setInstallUStart(Number(e.target.value))}
            />
          </label>
          <label className="text-xs">
            Altura (U)
            <input
              type="number"
              min={1}
              max={6}
              style={{ width: 58 }}
              value={installUHeight}
              onChange={(e) => setInstallUHeight(Number(e.target.value))}
            />
          </label>
          <button
            type="button"
            className="primary"
            data-testid="dc-install-btn"
            onClick={() => void installEquipment()}
          >
            <Plus size={15} /> Validar & Instalar no Rack
          </button>
        </div>
      </div>

      {feedback && (
        <p
          role={feedback.tone === "bad" ? "alert" : "status"}
          data-testid="dc-feedback"
        >
          {feedback.text}
        </p>
      )}

      <div className="twin-wb-grid">
        <aside className="twin-panel" aria-label="Equipamentos do Rack 42U">
          <strong>
            <Server size={14} /> Inventário Lógico ({equipment.length})
          </strong>
          <ul className="twin-tree-list" style={{ maxHeight: 380 }}>
            {equipment.map((eq) => (
              <li key={eq.id}>
                <button
                  type="button"
                  className="twin-tree-item"
                  aria-pressed={selectedEquip?.id === eq.id}
                  onClick={() => setSelectedEquipId(eq.id)}
                >
                  <span>{eq.code}</span>
                  <small>
                    U{eq.uStart}–U{eq.uStart + eq.uHeight - 1}
                  </small>
                </button>
              </li>
            ))}
          </ul>
        </aside>

        <section
          className="twin-viewport-shell"
          aria-label="Viewport Rack 42U 3D"
        >
          {view2D ? (
            <div className="twin-fallback" data-testid="dc-2d-umap">
              <p className="twin-fallback-banner">
                Mapa 2D U01–U42 equivalente (DC-04) — sem dependências WebGL.
              </p>
              <table>
                <thead>
                  <tr>
                    <th>Slots U</th>
                    <th>Código</th>
                    <th>Serviço</th>
                    <th>Tipo</th>
                    <th>Potência</th>
                    <th>Origem</th>
                  </tr>
                </thead>
                <tbody>
                  {equipment.map((eq) => (
                    <tr key={eq.id}>
                      <td>
                        U{eq.uStart}..U{eq.uStart + eq.uHeight - 1}
                      </td>
                      <td>{eq.code}</td>
                      <td>{eq.serviceKey}</td>
                      <td>{eq.kind}</td>
                      <td>{eq.ratedPowerW} W</td>
                      <td>{eq.provenance}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="twin-viewport-canvas">
              <Canvas
                shadows
                dpr={[1, 1.5]}
                camera={{ position: [2.6, 1.55, 2.8], fov: 40 }}
              >
                <color attach="background" args={["#09131f"]} />
                <StudioEnvironment
                  center={[0, 1.05, 0]}
                  radius={5}
                  envIntensity={1.0}
                  keyIntensity={1.8}
                />
                <mesh
                  rotation={[-Math.PI / 2, 0, 0]}
                  position={[0, -0.02, 0]}
                  receiveShadow
                >
                  <planeGeometry args={[10, 10]} />
                  <meshStandardMaterial
                    map={floorTex ?? undefined}
                    color="#213548"
                    roughness={0.55}
                    metalness={0.28}
                  />
                </mesh>

                {/* 42U Rack enclosure frame */}
                <GlbEntityMesh
                  id={rack?.code ?? "RACK-A01"}
                  assetRef="dc-rack-42u"
                  positionM={[0, 0, 0]}
                  rotationQuat={[0, 0, 0, 1]}
                  bboxM={[0.65, 2.1, 1.05]}
                  state={thermalFaultSim ? "WARNING" : "RUNNING"}
                />

                {/* Semi-transparent glass front door when cutaway is OFF */}
                {!cutawayDoor && (
                  <mesh position={[0, 1.05, 0.56]}>
                    <boxGeometry args={[0.62, 2.02, 0.03]} />
                    <meshStandardMaterial
                      color="#38bdf8"
                      transparent
                      opacity={0.28}
                    />
                  </mesh>
                )}

                {/* Installed equipment scaled and positioned accurately at their U-slots */}
                {equipment.map((eq) => {
                  const y = equipYMap.get(eq.id) ?? 0.5;
                  const h = eq.uHeight * U_HEIGHT_M * 0.92;
                  const isSel = selectedEquip?.id === eq.id;
                  const color =
                    thermalFaultSim && eq.kind === "CRAC"
                      ? "#ef4444"
                      : isSel
                        ? "#5ef3d3"
                        : eq.kind === "UPS"
                          ? "#f59e0b"
                          : eq.kind === "SWITCH"
                            ? "#a855f7"
                            : eq.kind === "CRAC"
                              ? "#06b6d4"
                              : "#2563eb";
                  return (
                    <mesh
                      key={eq.id}
                      position={[0, y, 0.02]}
                      onClick={(ev) => {
                        ev.stopPropagation();
                        setSelectedEquipId(eq.id);
                      }}
                    >
                      <boxGeometry args={[0.52, h, 0.86]} />
                      <meshStandardMaterial
                        color={color}
                        roughness={0.45}
                        metalness={0.35}
                      />
                    </mesh>
                  );
                })}

                {/* 3D dependency links (NETWORK/DATA/POWER) */}
                {(data?.links ?? []).map((lnk) => {
                  const y1 = equipYMap.get(lnk.fromEquipmentId);
                  const y2 = equipYMap.get(lnk.toEquipmentId);
                  if (y1 === undefined || y2 === undefined) return null;
                  const xOff =
                    lnk.linkKind === "POWER"
                      ? -0.38
                      : lnk.linkKind === "DATA"
                        ? 0.38
                        : 0.44;
                  return (
                    <Line
                      key={lnk.id}
                      points={[
                        [xOff, y1, 0.1],
                        [xOff + (xOff > 0 ? 0.14 : -0.14), (y1 + y2) / 2, 0.18],
                        [xOff, y2, 0.1],
                      ]}
                      color={
                        lnk.linkKind === "POWER"
                          ? "#f59e0b"
                          : lnk.linkKind === "DATA"
                            ? "#5ef3d3"
                            : "#38bdf8"
                      }
                      lineWidth={2}
                    />
                  );
                })}

                <OrbitControls makeDefault target={[0, 1.05, 0]} />
              </Canvas>
            </div>
          )}
        </section>

        <aside
          className="twin-panel"
          aria-label="Telemetria Read-Only e Proveniência"
        >
          <strong>Telemetria (OBSERVED · ESTIMATED · NA · SIMULATED)</strong>
          <ul
            className="twin-tree-list"
            style={{ maxHeight: 420 }}
            data-testid="dc-metrics-table"
          >
            {[...(data?.metrics ?? []), ...simulatedMetrics].map((m, idx) => (
              <li
                key={`${m.serviceKey}-${m.metricKey}-${idx}`}
                style={{
                  padding: "0.45rem 0.55rem",
                  borderRadius: 6,
                  background: "var(--well)",
                  display: "flex",
                  flexDirection: "column",
                  gap: "0.2rem",
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <strong className="text-xs">{m.serviceKey}</strong>
                  <span
                    className="twin-pill"
                    data-tone={
                      m.provenance === "OBSERVED"
                        ? "live"
                        : m.provenance === "SIMULATED"
                          ? "warn"
                          : "accent"
                    }
                  >
                    {m.provenance} · {m.freshness}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span style={{ color: "var(--sub)" }}>{m.label}</span>
                  <code>
                    {m.value === null ? "N/A" : `${m.value} ${m.unit}`}
                  </code>
                </div>
              </li>
            ))}
          </ul>
        </aside>
      </div>
    </div>
  );
}
