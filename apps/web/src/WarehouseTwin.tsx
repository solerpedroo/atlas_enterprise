import { useGraphics, resolution, type Profile } from "./useGraphics";
import { SceneLabel } from "./SceneLabel";
import "./viewport.css";
import { StudioLight } from "./StudioLight";
import { Forklift, TravelBar, player } from "./Forklift";
import type { PickRoute } from "./Picking";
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
import { Canvas, useThree, type ThreeEvent } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import { Color, InstancedMesh, Object3D } from "three";
import { Focus, Minus, Plus, Scan } from "lucide-react";
import {
  expiry,
  occupancyBand,
  type Element3D,
  type Place,
  type Vector,
  type WarehouseScene,
} from "./warehouseScene";

type Props = {
  scene: WarehouseScene;
  route?: PickRoute;
  selected: string;
  choose: (b: Place) => void;
  query: string;
  level: number;
};
type Part = { at: Vector; size: Vector; color: string; place?: Place };
type View = { mode: "top" | "iso" | "focus" | "in" | "out"; target?: Vector };
const iron = "#496982",
  beam = "#ffac45",
  dark = "#20354c",
  mint = "#4bf1ce";
const heat = {
  "wh-vacant": "#7995ad",
  used: "#42c19e",
  "wh-mid": "#519eff",
  "wh-high": "#ffbb54",
  full: "#f58465",
};
function draw(
  scene: WarehouseScene,
  items: Element3D[],
  selected: string,
  byDate: boolean,
  query: string,
  profile: Profile,
) {
  const floor = scene.floor!,
    width = floor.widthMm / 1000,
    depth = floor.depthMm / 1000;
  const parts: Part[] = [];
  const add = (at: Vector, size: Vector, color: string, place?: Place) =>
    parts.push({ at, size, color, place });
  add([width / 2, -0.17, depth / 2], [width, 0.32, depth], "#334e66");
  add(
    [width / 2, -0.04, depth / 2],
    [width * 0.994, 0.08, depth * 0.994],
    "#6d8598",
  );
  const detail = profile !== "low" && items.length < 1200;
  if (detail) {
    for (let i = 1; i < width; i++)
      add([i, 0.003, depth / 2], [0.014, 0.006, depth], "#576f86");
    for (let i = 1; i < depth; i++)
      add([width / 2, 0.003, i], [width, 0.006, 0.014], "#576f86");
  }
  const dates = {
    none: "#90a3b5",
    valid: "#45bfaf",
    soon: "#ffbb54",
    expired: "#f66d63",
  };
  for (const {
    data: p,
    dimensions: [w, h, d],
    pose: [x, y, z],
    state,
  } of items) {
    const chosen = selected === p.id;
    const fade = !!query && !p.matches && !chosen;
    const hue = byDate
      ? dates[expiry(p, scene.siteDate)]
      : heat[occupancyBand(state)];
    const tone = chosen ? mint : query && p.matches ? "#fce05d" : hue;
    const base = y - h / 2;
    const box = (
      ox: number,
      oy: number,
      oz: number,
      sw: number,
      sh: number,
      sd: number,
      color: string,
    ) =>
      add(
        [x + ox * w, base + oy * h, z + oz * d],
        [w * sw, h * sh, d * sd],
        fade ? "#476076" : color,
        p,
      );
    if (p.kind === "AISLE") {
      box(0, 0.004, 0, 0.997, 0.008, 0.997, chosen ? mint : "#405770");
      if (detail) {
        const n = Math.min(50, Math.max(1, Math.round(Math.max(w, d) / 1.25)));
        for (let i = 0; i < n; i++) {
          const offset = (i + 0.5) / n - 0.5;
          box(
            w > d ? offset : 0,
            0.009,
            w > d ? 0 : offset,
            w > d ? 0.48 / n : 0.035,
            0.002,
            w > d ? 0.035 : 0.48 / n,
            "#dbd29c",
          );
        }
      }
      continue;
    }
    if (p.kind === "DOCK") {
      box(0, 0.01, 0, 1, 0.02, 1, chosen ? mint : "#48567f");
      box(0, 0.37, 0.43, 1, 0.7, 0.07, dark);
      for (let j = 0; j < 7; j++)
        box(0, 0.08 + 0.09 * j, 0.47, 0.79, 0.075, 0.045, "#8f9fba");
      for (const dir of [-1, 1]) {
        box(dir * 0.27, 0.39, 0.496, 0.21, 0.09, 0.01, "#254966");
        box(dir * 0.44, 0.055, 0.49, 0.08, 0.1, 0.02, dark);
      }
      for (const dir of [-1, 1]) {
        box(dir * 0.445, 0.36, 0.45, 0.07, 0.72, 0.09, chosen ? mint : beam);
        box(dir * 0.43, 0.025, -0.09, 0.025, 0.01, 0.73, "#f7e7aa");
      }
      box(0, 0.73, 0.455, 1, 0.055, 0.16, chosen ? mint : "#7180bf");
      continue;
    }
    if (p.kind === "BIN") {
      for (const dx of [-0.47, 0.47])
        for (const dz of [-0.45, 0.45])
          box(dx, 0.5, dz, 0.048, 0.99, 0.065, chosen ? mint : iron);
      for (const dz of [-0.46, 0.46])
        box(0, 0.066, dz, 1, 0.087, 0.065, chosen ? mint : beam);
      box(0, 0.082, 0, 0.94, 0.055, 0.9, tone);
      box(0, 0.131, 0.47, 0.35, 0.074, 0.05, tone);
      if (detail) {
        for (const side of [-1, 1]) {
          box(side * 0.47, 0.94, 0, 0.047, 0.048, 0.93, iron);
          box(side * 0.47, 0.08, 0, 0.047, 0.048, 0.93, iron);
          box(side * 0.47, 0.17, 0.454, 0.056, 0.18, 0.083, "#ffb449");
          for (let j = 0; j < 4; j++)
            box(side * 0.47, 0.32 + j * 0.15, 0.485, 0.017, 0.025, 0.008, dark);
        }
        for (let j = 0; j < 4; j++)
          box(-0.09 + j * 0.04, 0.132, 0.499, 0.018, 0.037, 0.007, dark);
      }
      if (chosen) box(0, 0.965, 0, 0.99, 0.03, 0.99, mint);
    } else {
      box(0, 0.012, 0, 1, 0.024, 1, tone);
      box(0, 0.025, 0, 0.97, 0.004, 0.95, chosen ? "#347b7c" : "#435f76");
    }
    if (!p.lots) continue;
    const bottom = p.kind === "BIN" ? 0.116 : 0.032;
    for (const dx of [-0.32, 0, 0.32])
      box(dx, bottom + 0.038, 0, 0.08, 0.076, 0.72, "#a67648");
    box(0, bottom + 0.09, 0, 0.82, 0.04, 0.79, "#e1b478");
    const high = 0.26 + Math.min(1, state) * 0.35;
    const columns = detail ? 2 : 1,
      rows = detail && state > 0.5 ? 2 : 1;
    for (let col = 0; col < columns; col++)
      for (let row = 0; row < rows; row++) {
        const px = columns === 1 ? 0 : col * 0.405 - 0.2025,
          py = bottom + 0.11 + (high * (row + 0.5)) / rows;
        box(px, py, 0, 0.78 / columns, (high / rows) * 0.96, 0.72, tone);
        if (detail) {
          box(px, py, -0.01, 0.055, (high / rows) * 0.97, 0.75, "#f5d6a3");
          box(px + 0.075, py, 0.362, 0.08, 0.055, 0.015, "#fcf6df");
        }
      }
  }
  return parts;
}
function Parts({
  parts,
  choose,
  hover,
}: {
  parts: Part[];
  choose: Props["choose"];
  hover: (name: string) => void;
}) {
  const ref = useRef<InstancedMesh>(null);
  const invalidate = useThree((s) => s.invalidate);
  useLayoutEffect(() => {
    const mesh = ref.current!,
      obj = new Object3D(),
      color = new Color();
    parts.forEach(({ at, size, color: tint }, i) => {
      obj.position.set(...at);
      obj.scale.set(...size);
      obj.updateMatrix();
      mesh.setMatrixAt(i, obj.matrix);
      mesh.setColorAt(i, color.set(tint));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    invalidate();
  }, [parts, invalidate]);
  const hit = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    return parts[e.instanceId ?? -1]?.place;
  };
  return (
    <instancedMesh
      ref={ref}
      args={[undefined, undefined, parts.length]}
      castShadow
      receiveShadow
      onClick={(e) => {
        const p = hit(e);
        if (p && e.delta < 5) choose(p);
      }}
      onPointerMove={(e) => {
        const p = hit(e);
        hover(p ? p.code + " · " + p.lots + " lotes" : "");
      }}
      onPointerOut={() => hover("")}
    >
      <boxGeometry />
      <meshStandardMaterial roughness={0.66} metalness={0.14} />
    </instancedMesh>
  );
}
function Camera({
  view,
  scene,
  lost,
}: {
  view: View;
  scene: WarehouseScene;
  lost: () => void;
}) {
  const controls = useRef<ComponentRef<typeof OrbitControls>>(null);
  const { camera, size, gl, invalidate } = useThree();
  const { widthMm, depthMm, heightMm } = scene.floor!;
  useEffect(() => {
    const el = gl.domElement;
    el.addEventListener("webglcontextlost", lost);
    return () => el.removeEventListener("webglcontextlost", lost);
  }, [gl, lost]);
  useLayoutEffect(() => {
    const top = view.mode === "top",
      w = widthMm / 1000,
      d = depthMm / 1000,
      h = heightMm / 1000;
    const orbit = controls.current!;
    if (view.mode === "in" || view.mode === "out")
      camera.zoom = Math.max(
        0.4,
        Math.min(600, camera.zoom * (view.mode === "in" ? 1.3 : 1 / 1.3)),
      );
    else {
      const [x, y, z] = view.target ?? [w / 2, top ? 0 : h * 0.26, d / 2];
      orbit.target.set(x, y, z);
      camera.position.set(x + (top ? 0 : 110), y + 250, z + (top ? 0.01 : 307));
      camera.zoom =
        0.9 *
        Math.min(
          size.width / (view.target ? 6 : top ? w : 0.945 * w + 0.34 * d),
          size.height /
            (view.target
              ? 5
              : top
                ? d
                : 0.615 * (0.34 * w + 0.945 * d) + 0.79 * h),
        );
    }
    camera.updateProjectionMatrix();
    orbit.update();
    invalidate();
  }, [
    widthMm,
    heightMm,
    depthMm,
    view,
    camera,
    size.width,
    size.height,
    invalidate,
  ]);
  return (
    <OrbitControls
      ref={controls}
      enableDamping={false}
      enableZoom={false}
      maxPolarAngle={1.49}
      makeDefault
    />
  );
}
const fallback = (
  <p role="status">
    WebGL indisponível. A planta e a tabela mantêm a consulta e a edição.
  </p>
);
class Boundary extends Component<{ children: ReactNode }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? fallback : this.props.children;
  }
}
export default function WarehouseTwin({
  scene,
  route,
  selected,
  choose,
  query,
  level,
}: Props) {
  const { profile, setProfile, unavailable, fail } = useGraphics();
  const [view, look] = useState<View>({ mode: "iso" });
  const [layer, setLayer] = useState("");
  const [occupied, onlyOccupied] = useState(false);
  const [cut, slice] = useState(false),
    [byDate, color] = useState(false);
  const [tip, hover] = useState("");
  const parts = useMemo(
    () =>
      draw(
        scene,
        [...scene.entities.values()].filter(
          (e) =>
            (!layer || layer === e.data.kind) &&
            (!occupied || e.data.lots > 0) &&
            (!cut || !e.data.tier || e.data.tier <= level),
        ),
        selected,
        byDate,
        query,
        profile,
      ),
    [scene, cut, level, selected, byDate, query, profile, layer, occupied],
  );
  const geometry = useMemo(() => {
    if (!route) return parts;
    const result = parts.slice();
    for (let i = 1; i < route.points.length; i++) {
      const a = route.points[i - 1]!,
        b = route.points[i]!;
      result.push({
        at: [(a.x + b.x) / 2000, 0.075, (a.z + b.z) / 2000],
        size: [
          Math.abs(a.x - b.x) / 1000 + 0.1,
          0.06,
          Math.abs(a.z - b.z) / 1000 + 0.1,
        ],
        color: "#ffd145",
      });
    }
    return result;
  }, [parts, route]);
  const motion = useMemo(() => (route ? player(route) : undefined), [route]);
  const target = parts.some((p) => p.place?.id === selected)
    ? scene.entities.get(selected)
    : undefined;
  if (unavailable) return fallback;
  return (
    <div className="wh-twin">
      <div className="wh-strip">
        <button title="Vista isométrica" onClick={() => look({ mode: "iso" })}>
          <Scan />
          Início
        </button>
        <button onClick={() => look({ mode: "top" })}>Vista superior</button>
        <button
          title="Focar endereço"
          disabled={!target}
          onClick={() => look({ mode: "focus", target: target?.pose })}
        >
          <Focus />
        </button>
        <button title="Aproximar" onClick={() => look({ mode: "in" })}>
          <Plus />
        </button>
        <button title="Afastar" onClick={() => look({ mode: "out" })}>
          <Minus />
        </button>
        <button aria-pressed={cut} onClick={() => slice(!cut)}>
          Até o nível {level}
        </button>
        <button aria-pressed={byDate} onClick={() => color(!byDate)}>
          Validade
        </button>
        <label>
          Camada
          <select value={layer} onChange={(e) => setLayer(e.target.value)}>
            <option value="">Todas</option>
            <option value="BIN">Racks</option>
            <option value="STAGING">Preparação</option>
            <option value="DOCK">Docas</option>
            <option value="AISLE">Corredores</option>
          </select>
        </label>
        <button aria-pressed={occupied} onClick={() => onlyOccupied(!occupied)}>
          Com estoque
        </button>
        <label>
          Perfil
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
      {motion && <TravelBar store={motion} />}
      <div
        className="wh-canvas"
        data-testid="warehouse-canvas"
        data-route={route?.job}
        data-cursor={scene.cursor}
        data-entities={scene.entities.size}
      >
        <Boundary>
          <Canvas
            key={profile}
            orthographic
            camera={{ position: [110, 250, 307], near: 0.1, far: 850 }}
            fallback={fallback}
            frameloop="demand"
            dpr={resolution[profile]}
            shadows={profile === "high"}
            gl={{ antialias: profile !== "low", alpha: true }}
          >
            <Camera view={view} scene={scene} lost={() => fail(true)} />
            <StudioLight
              x={scene.floor!.widthMm / 2000}
              z={scene.floor!.depthMm / 2000}
              radius={
                Math.hypot(scene.floor!.widthMm, scene.floor!.depthMm) / 1400 +
                5
              }
              high={profile === "high"}
            />
            <Parts parts={geometry} choose={choose} hover={hover} />
            {motion && <Forklift store={motion} />}
            {target && (
              <SceneLabel
                className="wh-marker"
                position={[
                  target.pose[0],
                  target.pose[1] + target.dimensions[1] / 2,
                  target.pose[2],
                ]}
                text={target.data.code}
              />
            )}
          </Canvas>
        </Boundary>
        {tip && <span role="tooltip">{tip}</span>}
      </div>
      <div className="wh-strip">
        {byDate
          ? "Vermelho · vencido / Amarelo · até 7 dias / Verde · válido / Cinza · sem validade"
          : "Cinza · livre / Verde · em uso < 50% / Azul · 50 a < 75% / Amarelo · 75 a < 90% / Coral · ≥ 90%"}
        <span>Turquesa · seleção</span>
      </div>
      <p>
        Paletes e caixas indicam presença de carga. Consulte as quantidades no
        detalhe do endereço.
      </p>
    </div>
  );
}
