import {
  Component,
  useLayoutEffect,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Canvas, useThree } from "@react-three/fiber";
import { OrbitControls, Edges, Html, Line } from "@react-three/drei";
import {
  CanvasTexture,
  SRGBColorSpace,
  Color,
  InstancedMesh,
  Matrix4,
  Object3D,
  Vector3,
} from "three";
import type { CargoScene, Vector } from "./cargoScene";
import { Focus, RotateCcw } from "lucide-react";

type Box = CargoScene["entities"][number];
type Props = {
  scene: CargoScene;
  boxes: Box[];
  active: string;
  choose: (id: string) => void;
};
const fallback = (
  <p role="status">
    WebGL indisponível. Consulte a tabela de posições e a ordem de descarga.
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
// Reuse a single local texture for every instance. Face detail never changes its bounds.
function carton() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#f7f8fa";
  ctx.fillRect(0, 0, 256, 256);
  ctx.fillStyle = "#c7cbd2";
  ctx.fillRect(112, 0, 32, 256);
  ctx.fillStyle = "#788796";
  ctx.fillRect(127, 0, 2, 256);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(21, 158, 71, 66);
  ctx.fillStyle = "#344252";
  ctx.font = "bold 27px sans-serif";
  ctx.fillText("HU", 34, 187);
  for (let i = 0; i < 14; i++)
    ctx.fillRect(29 + i * 4, 195, i % 3 === 0 ? 3 : 1, 18);
  ctx.lineWidth = 4;
  ctx.strokeStyle = "#66778b";
  ctx.strokeRect(0, 0, 256, 256);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}
function Instances({
  boxes,
  choose,
  active,
  wire,
  expanded,
  fade,
}: {
  boxes: Box[];
  choose: Props["choose"];
  active: string;
  wire: boolean;
  expanded: boolean;
  fade: boolean;
}) {
  const ref = useRef<InstancedMesh>(null);
  const [texture] = useState(carton);
  const [hover, tip] = useState("");
  const pointed = boxes.find((b) => b.entityId === hover);
  useEffect(() => () => texture.dispose(), [texture]);
  const { gl, invalidate } = useThree();
  useLayoutEffect(() => {
    const mesh = ref.current!,
      obj = new Object3D(),
      color = new Color();
    const actual: Array<[string, ...number[]]> = [];
    boxes.forEach((box, i) => {
      obj.position.fromArray(box.pose);
      if (expanded) obj.position.multiplyScalar(1.28);
      obj.scale.fromArray(box.dimensions);
      obj.updateMatrix();
      mesh.setMatrixAt(i, obj.matrix);
      mesh.setColorAt(
        i,
        box.entityId === active
          ? color.set("#54ebcc")
          : color.setHSL((box.item.stop * 0.618 + 0.46) % 1, 0.65, 0.62),
      );
      const matrix = new Matrix4(),
        center = new Vector3(),
        size = new Vector3();
      mesh.getMatrixAt(i, matrix);
      center.setFromMatrixPosition(matrix);
      size.setFromMatrixScale(matrix);
      actual.push([box.entityId, ...center.toArray(), ...size.toArray()]);
    });
    mesh.count = boxes.length;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    gl.domElement.dataset.instances = JSON.stringify(actual);
    invalidate();
  }, [boxes, active, expanded, gl, invalidate]);
  return (
    <instancedMesh
      ref={ref}
      args={[undefined, undefined, 200]}
      onPointerMove={(e) => {
        e.stopPropagation();
        tip(boxes[e.instanceId ?? -1]?.entityId ?? "");
      }}
      onPointerOut={() => tip("")}
      onClick={(e) => {
        const b = boxes[e.instanceId ?? -1];
        if (b) {
          e.stopPropagation();
          choose(b.entityId);
        }
      }}
    >
      <boxGeometry />
      <meshStandardMaterial
        map={texture}
        wireframe={wire}
        transparent={fade}
        opacity={fade ? 0.43 : 1}
        depthWrite={!fade}
        roughness={0.72}
      />
      {pointed && (
        <Html
          center
          position={
            pointed.pose.map((n) => n * (expanded ? 1.28 : 1)) as Vector
          }
          zIndexRange={[4, 3]}
          style={{ pointerEvents: "none" }}
        >
          <span className="cargo-tip">
            {pointed.destination} · {pointed.item.grossG} g ·{" "}
            {pointed.entityId.slice(0, 8)}
          </span>
        </Html>
      )}
    </instancedMesh>
  );
}
function View({
  target,
  span,
  top,
  lost,
}: {
  target: Vector;
  span: number;
  top: boolean;
  lost: () => void;
}) {
  const { gl, camera, invalidate } = useThree();
  const [x, y, z] = target;
  useLayoutEffect(() => {
    camera.position.set(
      x + (top ? 0 : 1.33) * span,
      y + (top ? 2.25 : 1.06) * span,
      z - (top ? 0.001 : 1.65) * span,
    );
    camera.lookAt(x, y, z);
    invalidate();
  }, [camera, x, y, z, span, top, invalidate]);
  useLayoutEffect(() => {
    const el = gl.domElement;
    el.addEventListener("webglcontextlost", lost);
    return () => el.removeEventListener("webglcontextlost", lost);
  }, [gl, lost]);
  return (
    <OrbitControls
      target={target}
      makeDefault
      enableDamping={false}
      minDistance={span * 0.08}
      maxDistance={span * 12}
    />
  );
}
export default function CargoTwin({ scene, boxes, active, choose }: Props) {
  const [wire, setWire] = useState(false),
    [walls, setWalls] = useState(true),
    [expanded, expand] = useState(false),
    [fade, setFade] = useState(false),
    [lost, lose] = useState(false);
  const [profile, quality] = useState("medium"),
    [view, look] = useState({ mode: "iso", key: 0 });
  const { vehicle: v, door } = scene.input;
  const w = v.widthMm / 1000,
    h = v.heightMm / 1000,
    d = v.depthMm / 1000;
  const span = Math.max(w, h, d),
    unit = span >= 2 ? 1 : span >= 0.6 ? 0.25 : 0.05;
  const offset = expanded ? 1.28 : 1;
  const selected = boxes.find((b) => b.entityId === active);
  const focus = view.mode === "focus" && selected;
  const target: Vector = focus
    ? [focus.pose[0] * offset, focus.pose[1] * offset, focus.pose[2] * offset]
    : [(w * offset) / 2, (h * offset) / 2, (d * offset) / 2];
  const dx = door.x / 1000,
    dy = door.heightMm / 1000,
    ex = dx + door.widthMm / 1000;
  const cameraSpan = focus ? Math.max(...focus.dimensions) : span * offset;
  if (lost) return fallback;
  return (
    <div className="cargo-view">
      <div className="cargo-controls">
        {(
          [
            ["Paredes", walls, setWalls],
            ["Transparência", fade, setFade],
            ["Aramado", wire, setWire],
            ["Explodida", expanded, expand],
          ] as const
        ).map(([label, value, toggle]) => (
          <button
            key={label}
            aria-pressed={value}
            onClick={() => toggle(!value)}
          >
            {label}
          </button>
        ))}
        <select
          aria-label="Qualidade 3D"
          value={profile}
          onChange={(e) => quality(e.target.value)}
        >
          <option value="low">Baixa</option>
          <option value="medium">Média</option>
          <option value="high">Alta</option>
        </select>
      </div>
      <div className="cargo-canvas" data-testid="cargo-canvas">
        <Boundary>
          <Canvas
            key={profile}
            frameloop="demand"
            dpr={profile === "high" ? 1.7 : profile === "low" ? 1 : 1.3}
            camera={{ near: span / 10000, far: span * 50, fov: 40 }}
            gl={{ antialias: profile !== "low" }}
            fallback={fallback}
          >
            <View
              key={view.key}
              target={target}
              span={cameraSpan}
              top={view.mode === "top"}
              lost={() => lose(true)}
            />
            <hemisphereLight intensity={1.9} groundColor="#647896" />
            <directionalLight position={[-2, 4, -1]} intensity={2} />
            <mesh position={[w / 2, h / 2, d / 2]}>
              <boxGeometry args={[w, h, d]} />
              <meshBasicMaterial
                transparent
                opacity={walls ? 0.09 : 0}
                color="#7bb6dc"
                depthWrite={false}
              />
              <Edges color="#92abc4" />
            </mesh>
            <mesh position={[w / 2, -span * 0.012, d / 2]}>
              <boxGeometry args={[w, span * 0.022, d]} />
              <meshStandardMaterial color="#46627d" />
            </mesh>
            <gridHelper
              args={[
                Math.ceil((span * 1.6) / unit) * unit,
                Math.ceil((span * 1.6) / unit),
                "#516e8a",
                "#2c445a",
              ]}
              position={[w / 2, -span * 0.026, d / 2]}
            />
            <axesHelper
              args={[span * 0.32]}
              position={[-span * 0.06, 0, -span * 0.06]}
            />
            <Line
              points={[
                [dx, 0, 0],
                [dx, dy, 0],
                [ex, dy, 0],
                [ex, 0, 0],
                [dx, 0, 0],
              ]}
              color="#ffbd60"
              lineWidth={3}
            />
            <Html
              center
              position={[w / 2, dy + span * 0.05, -span * 0.05]}
              zIndexRange={[2, 1]}
              style={{ pointerEvents: "none" }}
            >
              <span className="cargo-door">PORTA</span>
            </Html>
            <Instances
              boxes={boxes}
              choose={choose}
              active={active}
              wire={wire}
              expanded={expanded}
              fade={fade}
            />
            {selected && (
              <mesh position={selected.pose.map((n) => n * offset) as Vector}>
                <boxGeometry args={selected.dimensions} />
                <meshBasicMaterial visible={false} />
                <Edges color="#e1fff6" linewidth={1.6} />
              </mesh>
            )}
          </Canvas>
        </Boundary>
        <div className="cargo-overlay">
          <button
            title="Restaurar vista"
            onClick={() => look({ mode: "iso", key: view.key + 1 })}
          >
            <RotateCcw />
          </button>
          <button onClick={() => look({ mode: "top", key: view.key + 1 })}>
            Superior
          </button>
          <button
            disabled={!selected}
            onClick={() => look({ mode: "focus", key: view.key + 1 })}
          >
            <Focus />
            Focar
          </button>
        </div>
      </div>
      <div className="cargo-key">
        {expanded ? "Vista explodida apenas para inspeção · " : ""}Grade{" "}
        {unit.toLocaleString("pt-BR")} m · X largura · Y altura · Z fundo · Cor
        por parada · Turquesa indica seleção · Laranja indica a porta
      </div>
    </div>
  );
}
