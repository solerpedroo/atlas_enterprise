import { useGraphics, resolution, type Profile } from "./useGraphics";
import { SceneLabel } from "./SceneLabel";
import "./viewport.css";
import { StudioLight } from "./StudioLight";
import {
  Component,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentRef,
  type ReactNode,
} from "react";
import { useQuery } from "@tanstack/react-query";
import { Canvas, useThree, type ThreeEvent } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import { Color, InstancedMesh, Object3D } from "three";
import { Focus, Minus, Plus, RefreshCw, Scan } from "lucide-react";
import { api } from "./session";
import {
  buildPortScene,
  type PortEntity,
  type PortSceneModel,
  type PortTwinSnapshot,
  type Vec3,
} from "./portScene";

type View = {
  mode: "orbit" | "iso" | "top" | "focus" | "in" | "out";
  target?: Vec3;
};
type BoxPart = {
  angle?: number;
  at: Vec3;
  size: Vec3;
  color: string;
  entity?: PortEntity;
};

const portNames: Record<string, string> = {
  BERTH: "Berço",
  CRANE: "Guindaste",
  GATE: "Portão",
  BLOCK: "Bloco",
  TRUCK: "Caminhão",
  VESSEL: "Navio",
  CONTAINER: "Contêiner",
  IN_YARD: "No pátio",
  ON_VESSEL: "Embarcado",
  AT_BERTH: "No berço",
  CHECKED_IN: "Entrada registrada",
  ACTIVE: "Ativo",
  READY: "Disponível",
  YARD: "Pátio",
  OPEN: "Aberto",
  IN_TRANSIT: "Em trânsito",
  RELEASED: "Liberado",
  LOADING: "Embarque",
  WAITING: "Aguardando",
  QUEUED: "Na fila",
};
const portName = (code: string) =>
  Object.hasOwn(portNames, code) ? (portNames[code] ?? code) : code;

function PortInspection({
  entity,
  snapshot,
}: {
  entity: PortEntity;
  snapshot: PortTwinSnapshot;
}) {
  const block = snapshot.blocks.find((b) => b.id === entity.entityId);
  const vessel = snapshot.berthVessels.find(
    (v) => v.callId === entity.entityId,
  );
  const stock = block
    ? snapshot.containers.filter(
        (c) => c.stage === "IN_YARD" && c.blockId === block.id,
      ).length
    : 0;
  const capacity = block ? block.bays * block.rows * block.tiers : 0;
  const container = entity.container;
  return (
    <div
      className="dock-inspection"
      role="region"
      aria-label="Inspetor 3D do porto"
    >
      <div>
        <small>
          {portName(entity.domainType)} · {portName(entity.state)}
        </small>
        <h3>{entity.code}</h3>
      </div>
      <div>
        <p>{entity.detail}</p>
        {container && (
          <small>
            Altura {container.heightMm.toLocaleString("pt-BR")} mm · Massa bruta{" "}
            {(container.grossG / 1000).toLocaleString("pt-BR")} kg
            {container.blocked ? " · Bloqueado" : ""}
          </small>
        )}
        {vessel && (
          <small>
            Comprimento {(vessel.lengthMm / 1000).toLocaleString("pt-BR")} m
          </small>
        )}
      </div>
      {capacity > 0 && (
        <div>
          <small>
            {stock} de {capacity} posições ocupadas
          </small>
          <progress
            aria-label="Ocupação do bloco"
            value={stock}
            max={capacity}
          />
        </div>
      )}
    </div>
  );
}

const stageColor: Record<string, string> = {
  IN_YARD: "#42c19e",
  AT_BERTH: "#ffbb54",
  ON_VESSEL: "#519eff",
  TRUCK: "#f58465",
  CHECKED_IN: "#4bf1ce",
};

function drawPort(
  model: PortSceneModel,
  selected: string,
  query: string,
  snapshot: PortTwinSnapshot,
  profile: Profile,
  layer: string,
  stage: string,
): BoxPart[] {
  const parts: BoxPart[] = [];
  const w = model.width;
  const d = model.depth;
  const add = (at: Vec3, size: Vec3, color: string, entity?: PortEntity) =>
    parts.push({ at, size, color, entity });

  // Water plane (stylized harbor basin, z < 0)
  add([w / 2, -0.5, -14], [w + 24, 0.8, 28], "#1c4a6b");
  // Concrete quay + yard apron
  add([w / 2, -0.25, d / 2], [w + 10, 0.5, d], "#3b5266");
  // Quay wall edge stripe
  add([w / 2, 0.04, 0.4], [w + 10, 0.08, 0.8], "#d9b44a");

  const detail =
    profile !== "low" &&
    model.entities.length < (profile === "high" ? 700 : 300);
  for (let i = 1; i < w; i += 4) {
    add([i, 0.025, 11.3], [2, 0.05, 0.16], "#e9ddae");
    if (detail)
      for (let k = 0; k < 4; k++)
        add(
          [i + Math.sin(i * k) * 1.7, -0.091, -3 - k * 6 + Math.sin(i) * 1.4],
          [1.8, 0.022, 0.09],
          "#37859c",
        );
  }
  for (const lane of [8.7, 13.8])
    add([w / 2, 0.025, lane], [w, 0.05, 0.1], "#efbd55");
  // Mark the apron between the last occupied block footprint and gate lanes.
  const apron =
    model.entities
      .filter((e) => e.domainType === "BLOCK")
      .reduce(
        (edge, e) => Math.max(edge, e.pose[2] + e.dimensions[2] / 2),
        16,
      ) + 4;
  add([w / 2, 0.009, apron], [w + 3, 0.018, 6], "#283d52");
  for (const dir of [-1, 1]) {
    const x = dir === 1 ? w + 1.5 : -1.5;
    add([x, 0.01, (apron + 11) / 2], [4, 0.02, apron - 11], "#283d52");
    add([w / 2, 0.026, apron + dir * 2.9], [w, 0.032, 0.1], "#ffcf73");
    if (detail)
      for (let i = 11; i < apron; i += 3)
        add([x, 0.025, i], [0.1, 0.02, 1.5], "#bed0da");
  }
  // Apron lane boundaries and mooring bollards remain legible in low quality.
  for (let x = 1; x < w; x += 6) {
    add([x, 0.025, apron], [2.8, 0.03, 0.16], "#b3ccdc");
    add([x, 0.23, 0.5], [0.56, 0.45, 0.54], "#182d3d");
    add([x, 0.5, 0.5], [0.7, 0.14, 0.68], "#f4b34b");
  }
  for (let x = 0; x < w; x += 9)
    add([x, 0.008, (apron + d) / 2], [0.065, 0.01, d - apron], "#2b4257");
  if (detail) {
    for (let x = 4; x < w; x += 6)
      add([x, 0.026, apron], [1.5, 0.03, 0.12], "#bed0da");
    for (let x = 1; x < w; x += 15) {
      add([x, 0.32, 1], [0.5, 0.62, 0.56], "#122433");
      add([x, 0.68, 1], [0.67, 0.17, 0.64], "#ffb347");
    }
    for (let z = 2; z < d; z += 5)
      add([w / 2, 0.002, z], [w + 9, 0.004, 0.035], "#273f52");
    for (let x = 0; x < w; x += 5)
      add([x, 0.002, d / 2], [0.035, 0.004, d], "#273f52");
  }
  const q = query.trim().toLowerCase();
  for (const e of model.entities) {
    if (layer && layer !== e.domainType) continue;
    if (stage && stage !== e.state) continue;
    const isSelected = e.entityId === selected;
    const isMatch = q.length > 0 && e.code.toLowerCase().includes(q);
    const fade =
      q.length > 0 && !isMatch && !isSelected && e.domainType === "CONTAINER";

    const [x, y, z] = e.pose;
    const [w, h, d] = e.dimensions;
    const steel = "#263d50",
      paint = "#e1edf3",
      orange = isSelected ? "#4bf1ce" : "#ff8339",
      glass = "#154560";
    const part = (
      dx: number,
      dy: number,
      dz: number,
      a: number,
      b: number,
      c: number,
      color: string,
      angle = 0,
    ) =>
      parts.push({
        at: [x + dx, dy, z + dz],
        size: [a, b, c],
        color,
        entity: e,
        angle,
      });
    if (e.domainType === "BERTH" || e.domainType === "BLOCK") {
      add(
        e.pose,
        e.dimensions,
        isSelected
          ? "#297d79"
          : e.domainType === "BERTH"
            ? "#657988"
            : "#526776",
        e,
      );
      for (const side of [-1, 1]) {
        part(
          0,
          h + 0.012,
          side * (d / 2 - 0.14),
          w - 0.2,
          0.024,
          0.095,
          "#ffcf73",
        );
        part(
          side * (w / 2 - 0.14),
          h + 0.012,
          0,
          0.095,
          0.024,
          d - 0.2,
          "#ffcf73",
        );
      }
      if (e.domainType === "BERTH") {
        for (let i = 1; i < w; i += 3)
          part(i - w / 2, 0.25, -3.85, 0.65, 0.54, 0.6, steel);
      } else if (detail || model.entities.length < 100) {
        const block = snapshot.blocks.find((b) => b.id === e.entityId);
        if (block) {
          for (let i = 1; i < block.rows; i++)
            part(
              0,
              0.112,
              -d / 2 + 0.6 + i * 2.938,
              w - 1,
              0.022,
              0.055,
              "#92acbb",
            );
          for (let i = 1; i < block.bays; i++)
            part(
              -w / 2 + 0.6 + (i * (w - 1.2)) / block.bays,
              0.112,
              0,
              0.055,
              0.022,
              d - 1,
              "#92acbb",
            );
        }
      }
    } else if (e.domainType === "GATE") {
      const run = model.depth - apron - 3;
      const lanes =
        snapshot.assets.find((a) => a.id === e.entityId)?.lanes ?? 1;
      part(0, 0.012, model.depth - z - run / 2, w, 0.024, run, "#283d52");
      for (let lane = 0; lane <= lanes; lane++) {
        part(
          w * (lane / lanes - 0.5),
          0.027,
          model.depth - z - run / 2,
          0.11,
          0.03,
          run,
          "#ffcd6d",
        );
      }
      if (detail)
        for (let i = 0; i < 7; i++)
          part(0, 0.03, 3 + i * 0.45, w, 0.034, 0.2, "#c4d3da");

      for (const side of [-1, 1]) {
        part(w * 0.45 * side, y, 0, 0.5, h, d, steel);
        part(w * 0.45 * side, 0.55, 0, 0.75, 1.1, d + 0.25, orange);
        part(w * 0.45 * side, h + 0.35, 0, 0.34, 0.25, 0.34, paint);
      }
      part(0, h, 0, w, 0.55, d, orange);
      part(0, h - 0.45, 0, w - 0.5, 0.32, d - 0.35, steel);
      part(0, h - 0.45, d * 0.49, w * 0.45, 0.18, 0.08, "#5afad7");
    } else if (e.domainType === "CRANE") {
      for (const side of [-1, 1]) {
        for (const rail of [-2, 2]) {
          part(side * 2, 6.4, rail, 0.56, 11.6, 0.62, orange);
          part(side * 2, 0.9, rail, 1.4, 0.73, 0.96, steel);
          part(side * 2, 1.47, rail, 1.27, 0.4, 0.91, orange);
          part(0, 7, rail, 4.4, 0.54, 0.48, orange);
        }
        part(side * 2, 7, 0, 0.48, 0.54, 4.2, orange);
        part(side * 1.2, 12.25, -6, 0.5, 0.83, 22, orange);
        part(side * 1.2, 13, -6, 0.09, 0.1, 22, paint);
        part(side * 1.2, 15, -2, 0.34, 6, 0.4, orange);
        for (const end of [-16, -9, 4.5]) {
          const run = end + 2;
          part(
            side * 1.2,
            15.4,
            -2 + run / 2,
            0.093,
            0.093,
            Math.hypot(run, 5.1),
            paint,
            Math.atan2(5.1, run),
          );
        }
        part(side * 0.85, 10.8, -10, 0.075, 2.1, 0.075, steel);
      }
      part(0, 18, -2, 3, 0.47, 0.48, paint);
      part(0, 12, 0, 4.65, 0.76, 5, orange);
      part(0, 13, 2.8, 3, 0.7, 3.6, steel);
      part(0, 14, 2.8, 2.85, 1.4, 3.4, paint);
      part(0, 11.6, -10, 3, 0.75, 2, glass);
      part(0, 9.7, -10, 3.3, 0.35, 1.2, "#ffc143");
      if (detail)
        for (let i = 0; i < 22; i++)
          part(0, 12.17, i - 16.5, 2.5, 0.17, 0.19, orange);
    } else if (e.domainType === "VESSEL") {
      const hull = isSelected ? "#4bf1ce" : "#163449";
      part(-w * 0.066, 1.6, 0, w * 0.86, h, d, hull);
      part(-w * 0.066, 0.44, 0, w * 0.865, 0.55, d + 0.05, "#bc4425");
      for (let i = 0; i < 10; i++)
        part(
          w * (0.37 + i * 0.014),
          1.6,
          0,
          w * 0.0142,
          h,
          d * (1 - (i / 10) ** 2),
          hull,
        );
      part(-w * 0.066, 3.11, 0, w * 0.86, 0.18, d + 0.1, paint);
      part(-w * 0.403, 4.75, 0, w * 0.155, 3.1, d * 0.73, paint);
      part(-w * 0.403, 6.74, 0, w * 0.17, 0.91, d * 0.87, glass);
      part(-w * 0.403, 7.3, 0, w * 0.18, 0.22, d * 0.9, paint);
      part(-w * 0.403, 8.55, 0, 0.17, 2.4, 0.17, paint);
      part(-w * 0.403, 9.2, 0, 2, 0.16, 0.16, paint);
      if (detail)
        for (let i = 0; i < 10; i++)
          part(-w * 0.37 + i * w * 0.075, 2.5, 0, 0.4, 0.22, d + 0.08, paint);
    } else if (e.domainType === "TRUCK") {
      part(0, 0.73, 0, w * 0.92, 0.48, d, steel);
      part(0, 1.88, 2.37, w, 2, 2.16, orange);
      part(0, 2.23, 2.6, w + 0.035, 0.78, 1.78, glass);
      part(0, 1.94, -1.12, w, 1.94, 4.68, isSelected ? orange : paint);
      part(0, 1.18, 3.48, 1.45, 0.51, 0.09, steel);
      for (const side of [-1, 1]) {
        part(side * 0.97, 1.05, 3.5, 0.33, 0.25, 0.1, "#fff4cf");
        for (const axle of [-2.71, -1.58, 2.25]) {
          for (const a of [0, Math.PI / 4])
            part(side * 1.1, 0.47, axle, 0.45, 0.8, 0.8, "#102031", a);
          part(side * 1.33, 0.47, axle, 0.07, 0.38, 0.38, "#94a6b3");
        }
      }
    } else {
      const color = isSelected
        ? "#4bf1ce"
        : isMatch
          ? "#fce05d"
          : fade
            ? "#445769"
            : e.container?.blocked
              ? "#ff7566"
              : (stageColor[e.state] ?? "#42c19e");
      add(e.pose, [w - 0.1, h - 0.08, d - 0.12], color, e);
      if (detail || isSelected) {
        for (const side of [-1, 1]) {
          part(0, y + side * (h / 2 - 0.07), 0, w, 0.14, d, color);
          part(side * (w / 2 - 0.08), y, 0, 0.16, h, d, color);
          for (const door of [-1, 1])
            part(
              side * (w / 2 - 0.014),
              y,
              door * 0.55,
              0.03,
              h - 0.24,
              0.07,
              steel,
            );
        }
        for (let i = 0.36; i < w - 0.25; i += 0.44)
          part(i - w / 2, y, 0, 0.09, h - 0.17, d - 0.025, color);
        part(-w * 0.34, y + h * 0.24, 0, 0.67, 0.37, d, paint);
      }
    }
  }
  return parts;
}

function InstancedPort({
  parts,
  choose,
  hover,
}: {
  parts: BoxPart[];
  choose: (e: PortEntity) => void;
  hover: (label: string) => void;
}) {
  const ref = useRef<InstancedMesh>(null);
  const invalidate = useThree((s) => s.invalidate);

  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const obj = new Object3D();
    const c = new Color();
    parts.forEach(({ at, size, color, angle = 0 }, i) => {
      obj.position.set(...at);
      obj.rotation.x = angle;
      obj.scale.set(...size);
      obj.updateMatrix();
      mesh.setMatrixAt(i, obj.matrix);
      mesh.setColorAt(i, c.set(color));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    invalidate();
  }, [parts, invalidate]);

  const hit = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    return parts[e.instanceId ?? -1]?.entity;
  };

  return (
    <instancedMesh
      ref={ref}
      args={[undefined, undefined, parts.length]}
      castShadow
      receiveShadow
      onClick={(e) => {
        const entity = hit(e);
        if (entity && e.delta < 5) choose(entity);
      }}
      onPointerMove={(e) => {
        const entity = hit(e);
        hover(entity ? entity.detail : "");
      }}
      onPointerOut={() => hover("")}
    >
      <boxGeometry />
      <meshStandardMaterial roughness={0.59} metalness={0.2} />
    </instancedMesh>
  );
}

function PortCamera({
  view,
  model,
  lost,
}: {
  view: View;
  model: PortSceneModel;
  lost: () => void;
}) {
  const controls = useRef<ComponentRef<typeof OrbitControls>>(null);
  const { camera, size, gl, invalidate } = useThree();

  useEffect(() => {
    const el = gl.domElement;
    el.addEventListener("webglcontextlost", lost);
    return () => el.removeEventListener("webglcontextlost", lost);
  }, [gl, lost]);

  useLayoutEffect(() => {
    const orbit = controls.current;
    if (!orbit) return;
    if (view.mode === "in" || view.mode === "out") {
      camera.zoom = Math.max(
        0.5,
        Math.min(400, camera.zoom * (view.mode === "in" ? 1.3 : 1 / 1.3)),
      );
    } else {
      const top = view.mode === "top";
      const [x, y, z] = view.target ?? [
        model.width / 2,
        2,
        (model.depth - 28) / 2,
      ];
      orbit.target.set(x, y, z);
      camera.position.set(
        x + (top ? 0 : 90),
        y + (view.mode === "orbit" ? 95 : 180),
        z + (top ? 0.01 : 140),
      );
      camera.zoom =
        0.94 *
        Math.min(
          size.width /
            (view.target
              ? 28
              : top
                ? model.width + 24
                : (model.width + 24) * 0.842 + (model.depth + 28) * 0.541),
          size.height /
            (view.target
              ? 22
              : top
                ? model.depth + 30
                : ((model.width + 24) * 0.541 + (model.depth + 28) * 0.842) *
                  (view.mode === "orbit" ? 0.55 : 0.73)),
        );
    }
    camera.updateProjectionMatrix();
    orbit.update();
    invalidate();
  }, [
    view,
    model.width,
    model.depth,
    camera,
    size.width,
    size.height,
    invalidate,
  ]);

  return (
    <OrbitControls
      ref={controls}
      enableDamping={false}
      enableZoom
      minZoom={0.5}
      maxZoom={400}
      maxPolarAngle={1.48}
      makeDefault
    />
  );
}

const fallbackMsg = (
  <p role="status">
    WebGL indisponível. O modo tabela 2D abaixo preserva a inspeção completa do
    terminal portuário.
  </p>
);

class Boundary extends Component<{ children: ReactNode }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? fallbackMsg : this.props.children;
  }
}

export default function PortTwin({
  tenant,
  site,
}: {
  tenant: string;
  site: string;
}) {
  const { profile, setProfile, unavailable, fail } = useGraphics();
  const [view, setView] = useState<View>({ mode: "iso" });
  const [selected, setSelected] = useState("");
  const [query, setQuery] = useState("");
  const [labels, setLabels] = useState(true);
  const [layer, setLayer] = useState(""),
    [stage, setStage] = useState("");
  const [tip, setTip] = useState("");
  const snap = useQuery({
    queryKey: ["port", tenant, site, "twin"],
    queryFn: () => api<PortTwinSnapshot>("port/twin?siteId=" + site, tenant),
    refetchInterval: 15000,
  });

  const model = useMemo(
    () => (snap.data ? buildPortScene(snap.data) : null),
    [snap.data],
  );
  const parts = useMemo(
    () =>
      model && snap.data
        ? drawPort(model, selected, query, snap.data, profile, layer, stage)
        : [],
    [model, selected, query, snap.data, profile, layer, stage],
  );

  const visible =
    model?.entities.filter(
      (e) =>
        (!layer || e.domainType === layer) && (!stage || stage === e.state),
    ) ?? [];
  const chosen = visible.find((e) => e.entityId === selected);
  const located = useMemo(
    () => new Map(model?.entities.map((e) => [e.entityId, e])),
    [model],
  );

  return (
    <section aria-label="Gêmeo digital portuário 3D (TWIN-05)">
      <header>
        <div>
          <h2>Gêmeo digital portuário · Cena 3D operacional</h2>
          <p>
            {snap.data
              ? `${snap.data.context} · Revisão #${snap.data.revision} · Posições derivadas exclusivamente do estado persistido.`
              : "Carregando snapshot do terminal…"}
          </p>
        </div>
        <button onClick={() => snap.refetch()} disabled={snap.isFetching}>
          <RefreshCw />
          Sincronizar 3D
        </button>
      </header>

      {snap.error && <p role="alert">{snap.error.message}</p>}

      {model && (
        <>
          <div className="flex flex-wrap gap-2 p-3 items-center">
            <button
              aria-pressed={view.mode === "iso"}
              onClick={() => setView({ mode: "iso" })}
            >
              <Scan />
              Aérea
            </button>
            <button
              aria-pressed={view.mode === "orbit"}
              onClick={() => setView({ mode: "orbit" })}
            >
              Isométrica
            </button>
            <button
              aria-pressed={view.mode === "top"}
              onClick={() => setView({ mode: "top" })}
            >
              Topo
            </button>
            <button aria-pressed={labels} onClick={() => setLabels(!labels)}>
              Rótulos
            </button>
            <button
              title="Focar seleção"
              disabled={!chosen}
              onClick={() =>
                chosen && setView({ mode: "focus", target: chosen.pose })
              }
            >
              <Focus />
            </button>
            <button title="Aproximar" onClick={() => setView({ mode: "in" })}>
              <Plus />
            </button>
            <button title="Afastar" onClick={() => setView({ mode: "out" })}>
              <Minus />
            </button>
            <label>
              Foco rápido
              <select
                value=""
                onChange={(e) => {
                  const found = model.focusTargets.find(
                    (f) => f.id === e.target.value,
                  );
                  if (found) setView({ mode: "focus", target: found.target });
                }}
              >
                <option value="">Berço ou bloco…</option>
                {model.focusTargets.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Camada
              <select
                value={layer}
                onChange={(e) => {
                  setLayer(e.target.value);
                  setStage("");
                }}
              >
                <option value="">Todas</option>
                {Object.entries({
                  BERTH: "Berços",
                  CRANE: "Guindastes",
                  GATE: "Portões",
                  BLOCK: "Blocos",
                  TRUCK: "Caminhões",
                  VESSEL: "Navios",
                  CONTAINER: "Contêineres",
                })
                  .filter(([kind]) =>
                    model.entities.some((e) => e.domainType === kind),
                  )
                  .map(([kind, label]) => (
                    <option key={kind} value={kind}>
                      {label}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Estado na cena
              <select value={stage} onChange={(e) => setStage(e.target.value)}>
                <option value="">Todos</option>
                {[
                  ...new Set(
                    model.entities
                      .filter((e) => !layer || layer === e.domainType)
                      .map((e) => e.state),
                  ),
                ].map((state) => (
                  <option key={state} value={state}>
                    {portName(state)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Inspecionar entidade
              <select
                value={chosen?.entityId ?? ""}
                onChange={(event) => {
                  setSelected(event.target.value);
                  const found = visible.find(
                    (e) => e.entityId === event.target.value,
                  );
                  if (found) setView({ mode: "focus", target: found.pose });
                }}
              >
                <option value="">Selecionar…</option>
                {visible.map((e) => (
                  <option key={e.entityId} value={e.entityId}>
                    {e.code}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Buscar contêiner
              <input
                type="search"
                value={query}
                placeholder="Ex.: CX-KIT-08"
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
            <label>
              Perfil 3D
              <select
                value={profile}
                onChange={(e) => setProfile(e.target.value as Profile)}
              >
                <option value="low">Baixo</option>
                <option value="medium">Médio</option>
                <option value="high">Alto</option>
              </select>
            </label>
          </div>

          {unavailable ? (
            fallbackMsg
          ) : (
            <div
              className="wh-canvas"
              data-testid="port-canvas"
              data-revision={model.revision}
              data-entities={model.entities.length}
              style={{ height: "clamp(380px,56vh,650px)" }}
            >
              <Boundary>
                <Canvas
                  key={profile}
                  orthographic
                  camera={{ position: [90, 180, 140], near: 0.1, far: 900 }}
                  fallback={fallbackMsg}
                  frameloop="demand"
                  dpr={resolution[profile]}
                  shadows={profile === "high"}
                  gl={{ antialias: profile !== "low", alpha: true }}
                >
                  <PortCamera
                    view={view}
                    model={model}
                    lost={() => fail(true)}
                  />
                  <StudioLight
                    x={model.width / 2}
                    z={model.depth / 3}
                    radius={
                      Math.hypot(model.width + 24, model.depth + 36) * 0.6
                    }
                    high={profile === "high"}
                  />
                  <InstancedPort
                    parts={parts}
                    choose={(e) => setSelected(e.entityId)}
                    hover={setTip}
                  />
                  {labels &&
                    !chosen &&
                    visible
                      .filter(
                        (e) =>
                          e.domainType === "BLOCK" || e.domainType === "GATE",
                      )
                      .slice(0, 10)
                      .map((e) => (
                        <SceneLabel
                          key={e.entityId}
                          className="wh-marker"
                          position={[
                            e.pose[0],
                            e.dimensions[1] + 0.75,
                            e.pose[2],
                          ]}
                          text={e.code}
                        />
                      ))}
                  {chosen && (
                    <SceneLabel
                      className="wh-marker"
                      position={[
                        chosen.pose[0],
                        chosen.pose[1] + chosen.dimensions[1] / 2 + 1,
                        chosen.pose[2],
                      ]}
                      text={chosen.code}
                    />
                  )}
                </Canvas>
              </Boundary>
              {tip && <span role="tooltip">{tip}</span>}
            </div>
          )}

          <div className="scene-key">
            <span>
              {visible.length} entidades visíveis · Escala esquemática
            </span>
            <span>Pátio</span>
            <span>Berço</span>
            <span>Embarcado</span>
            <span>Bloqueado</span>
          </div>
          {chosen && snap.data && (
            <PortInspection entity={chosen} snapshot={snap.data} />
          )}
          <div
            className="port-scroll"
            tabIndex={0}
            role="region"
            aria-label="Fallback 2D de contêineres na cena"
          >
            <table aria-label="Contêineres sincronizados na cena portuária">
              <thead>
                <tr>
                  {["Contêiner", "Estágio", "Slot / Local", "Ação"].map((c) => (
                    <th scope="col" key={c}>
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {snap
                  .data!.containers.filter(
                    (c) =>
                      !query.trim() ||
                      c.code.toLowerCase().includes(query.trim().toLowerCase()),
                  )
                  .map((c) => (
                    <tr key={c.containerId}>
                      <td>
                        {c.code} · {c.feet} pés
                      </td>
                      <td>{portName(c.stage)}</td>
                      <td>
                        {c.block
                          ? `${c.block} B${c.bay}-F${c.row}-N${c.tier}`
                          : (snap.data?.berthVessels.find(
                              (v) => v.callId === c.callId,
                            )?.vessel ?? "—")}
                      </td>
                      <td>
                        <button
                          disabled={!located.has(c.containerId)}
                          onClick={() => {
                            setLayer("");
                            setStage("");
                            setSelected(c.containerId);
                            const found = located.get(c.containerId);
                            if (found)
                              setView({ mode: "focus", target: found.pose });
                          }}
                        >
                          Inspecionar
                        </button>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
