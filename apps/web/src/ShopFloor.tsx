import { resolution } from "./useGraphics";
import { StudioLight } from "./StudioLight";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentRef,
} from "react";
import { Canvas, useThree } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import {
  CanvasTexture,
  Color,
  InstancedMesh,
  Object3D,
  SRGBColorSpace,
} from "three";
import { colors, states, extent, type Station } from "./factoryScene";

type V = [number, number, number];
type Part = { size: V; at: V; color: string; rotation: number };
type Tier = "low" | "medium" | "high";
import { framing, type View } from "./features/twin/engine/camera/orthographic";
type Props = {
  items: Station[];
  selected: string;
  choose: (id: string) => void;
  view: View;
  tier: Tier;
  lost: () => void;
  labels: boolean;
};
const iron = "#364e64",
  rim = "#89a2b6",
  light = "#dae7ee",
  dark = "#132b40",
  safety = "#ffb341";

function industrialParts(items: Station[], selected: string, tier: Tier) {
  const parts: Part[] = [];
  function box(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    color: string,
    rotation = 0,
  ) {
    parts.push({ size: [w, h, d], at: [x, y, z], color, rotation });
  }
  const { left, right, back, front, width, depth, cx, cz } = extent(items);
  box(cx, -0.28, cz, width, 0.52, depth, "#233b50");
  box(cx, -0.04, cz, width - 0.14, 0.08, depth - 0.14, "#466174");
  for (let z = back + 1; z < front; z += 1)
    box(cx, 0.01, z, width - 0.2, 0.012, 0.018, "#364d61");
  for (let x = left + 1; x < right; x += 1)
    box(x, 0.01, cz, 0.018, 0.012, depth - 0.2, "#364d61");
  for (const x of [left + 4, -0.12, right - 8, right - 4]) {
    for (let z = back + 0.6; z < front - 0.3; z += 1.2)
      box(x, 0.034, z, 0.07, 0.018, 0.76, "#f1cd77");
  }
  function belt(x: number, z: number, w: number) {
    box(x, 0.55, z, w, 0.25, 0.85, iron);
    for (const side of [-1, 1]) {
      box(x, 0.7, z + 0.42 * side, w, 0.13, 0.09, rim);
      box(x + (w / 2 - 0.28) * side, 0.27, z, 0.15, 0.54, 0.7, dark);
    }
    for (let dx = -w / 2 + 0.13; dx < w / 2; dx += tier === "low" ? 0.44 : 0.24)
      box(x + dx, 0.7, z, 0.13, 0.06, 0.7, "#8da4b6");
  }
  function pallet(x: number, z: number, load: boolean) {
    for (const side of [-1, 0, 1])
      box(x + side * 0.57, 0.14, z, 0.17, 0.2, 1.38, "#9a6741");
    for (let dz = -0.6; dz <= 0.62; dz += 0.3)
      box(x, 0.28, z + dz, 1.55, 0.12, 0.23, "#dda666");
    if (load) {
      box(x, 0.82, z, 1.38, 0.96, 1.2, "#d69556");
      box(x, 1.32, z, 1.38, 0.05, 1.2, "#f8bf7a");
      for (const dx of [-0.42, 0.42])
        box(x + dx, 0.84, z, 0.075, 1.04, 1.22, "#624e45");
      box(x, 0.9, z + 0.61, 0.48, 0.29, 0.03, light);
    }
  }
  for (let z = 0; z <= front - 3; z += 5) {
    belt(-0.1, z, 4.2);
    belt(left + 4.5, z, 1.9);
    belt(right - 7.75, z, 2.8);
    for (const dx of [-1, 1]) {
      box(right - 6 + dx * 0.89, 0.98, z, 0.16, 1.92, 0.74, "#689ebb");
      box(right - 6 + dx * 0.89, 0.21, z, 0.36, 0.38, 0.85, dark);
    }
    box(right - 6, 1.99, z, 2.02, 0.34, 0.85, light);
    box(right - 6, 1.8, z, 1.45, 0.05, 0.63, "#4df0d1");
    belt(right - 6, z, 2.3);
    for (const x of [left + 1.8, right - 1.94]) {
      box(x, 0.044, z, 3, 0.05, 3.48, "#2d485c");
      pallet(x, z, false);
      for (const dx of [-1.27, 1.27])
        for (const dz of [-1.43, 1.43]) {
          box(x + dx, 0.47, z + dz, 0.14, 0.92, 0.14, safety);
          box(x + dx, 0.57, z + dz, 0.15, 0.22, 0.15, dark);
        }
    }
  }
  for (const m of items) {
    const [x, , z] = m.pose;
    const c = colors[m.state],
      chosen = selected === m.entityId;
    box(x, 0.046, z, 4.75, 0.08, 3.85, chosen ? "#5ef3d3" : "#66849a");
    box(x, 0.109, z, 4.55, 0.06, 3.65, "#29465b");
    box(x, 0.28, z, 3.6, 0.32, 2.6, dark);
    box(x, 0.62, z, 3.35, 0.46, 2.35, "#637e94");
    if (m.geometryRef === "press") {
      box(x, 1.63, z - 0.91, 3.26, 1.7, 0.46, "#56748a");
      for (const d of [-1, 1]) {
        box(x + d * 1.37, 1.57, z, 0.55, 1.57, 2.23, "#82b3c8");
        box(x + d * 1.37, 1.6, z + 1.14, 0.4, 1.12, 0.06, iron);
        if (tier !== "low")
          for (let i = 0; i < 4; i++)
            box(x + d * 1.37, 1.32 + i * 0.16, z + 1.18, 0.32, 0.05, 0.04, rim);
      }
      box(x, 2.47, z, 3.37, 0.53, 2.32, light);
      box(x, 2.45, z + 1.17, 2.15, 0.2, 0.06, "#42758d");
      box(x, 2.03, z, 0.62, 0.45, 0.79, rim);
      box(x, 1.71, z, 1.64, 0.23, 1.18, safety);
      box(x, 0.96, z, 1.8, 0.23, 1.56, rim);
    } else {
      box(x - 0.89, 1.04, z, 1.08, 0.51, 1.28, rim);
      box(x - 0.98, 1.79, z, 0.48, 1.46, 0.63, safety, 0.32);
      box(x - 0.45, 2.39, z, 1.62, 0.42, 0.56, "#fc9a30", -0.27);
      box(x + 0.6, 1.99, z, 0.94, 0.36, 0.51, safety, -0.52);
      for (const [dx, y] of [
        [-0.83, 1.26],
        [-1.14, 2.52],
        [0.27, 2.2],
      ] as const) {
        box(x + dx, y, z, 0.52, 0.52, 0.72, iron, 0.75);
        box(x + dx, y, z + 0.39, 0.23, 0.23, 0.07, light, 0.75);
      }
      for (const d of [-1, 1])
        box(x + 1.05 + d * 0.16, 1.53, z, 0.11, 0.36, 0.44, dark);
      box(x + 1.01, 1, z, 0.93, 0.23, 1.08, light);
    }
    box(x + 1.54, 1.6, z - 0.81, 0.11, 2.3, 0.11, dark);
    box(x + 1.54, 2.82, z - 0.81, 0.28, 0.34, 0.28, c);
    box(x, 0.63, z + 1.18, 2.78, 0.17, 0.045, c);
    if (tier !== "low") {
      // Safety enclosure, control panel and recessed switches
      for (const side of [-1, 1]) {
        box(x + side * 1.51, 0.91, z + 1.27, 0.12, 1.18, 0.12, safety);
        box(x + side * 1.51, 1.12, z + 1.27, 0.13, 0.18, 0.13, dark);
        for (let j = 0; j < 5; j++)
          box(
            x + side * 1.88,
            0.16,
            z - 1.22 + j * 0.61,
            0.13,
            0.04,
            0.31,
            safety,
            0.18,
          );
      }
      box(x - 1.38, 1.16, z + 1.27, 0.55, 0.59, 0.16, iron);
      box(
        x - 1.38,
        1.25,
        z + 1.36,
        0.43,
        0.25,
        0.04,
        chosen ? "#7bfff0" : "#5693a6",
      );
      for (const i of [-1, 0, 1])
        box(
          x - 1.38 + i * 0.135,
          1.02,
          z + 1.36,
          0.085,
          0.08,
          0.035,
          i === 1 ? "#ff6244" : rim,
        );
      for (let i = 0; i < 7; i++)
        box(x - 0.45 + i * 0.15, 0.39, z + 1.31, 0.092, 0.1, 0.04, rim);
    }
    if (m.pending) pallet(x - 1.23, z + 1.86, true);
    if (m.queue[0]?.started) box(x + 0.32, 1.2, z, 0.73, 0.28, 0.64, "#efbf76");
  }
  return parts;
}

function Parts({ parts }: { parts: Part[] }) {
  const ref = useRef<InstancedMesh>(null);
  useLayoutEffect(() => {
    const mesh = ref.current!,
      dummy = new Object3D(),
      color = new Color();
    parts.forEach((p, i) => {
      dummy.position.set(...p.at);
      dummy.rotation.z = p.rotation;
      dummy.scale.set(...p.size);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      mesh.setColorAt(i, color.set(p.color));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [parts]);
  return (
    <instancedMesh
      ref={ref}
      args={[undefined, undefined, parts.length]}
      castShadow
      receiveShadow
    >
      <boxGeometry />
      <meshStandardMaterial roughness={0.58} metalness={0.19} />
    </instancedMesh>
  );
}
function Label({
  text,
  at,
  color = "#d3e5f4",
  size = 3.55,
}: {
  text: string;
  at: V;
  color?: string;
  size?: number;
}) {
  const map = useMemo(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 384;
    canvas.height = 80;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#0e2236";
    ctx.fillRect(0, 0, 384, 80);
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 10, 80);
    ctx.font = "bold 43px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(text, 196, 55, 353);
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    return texture;
  }, [text, color]);
  useEffect(() => () => map.dispose(), [map]);
  return (
    <sprite position={at} scale={[size, size / 4.8, 1]} renderOrder={2}>
      <spriteMaterial map={map} depthTest={false} depthWrite={false} />
    </sprite>
  );
}
function Camera({ items, view, lost }: Pick<Props, "items" | "view" | "lost">) {
  const ref = useRef<ComponentRef<typeof OrbitControls>>(null);
  const { camera, size, gl, invalidate } = useThree();
  const { width, depth, cx, cz } = extent(items);
  useEffect(() => {
    const canvas = gl.domElement;
    canvas.addEventListener("webglcontextlost", lost);
    return () => canvas.removeEventListener("webglcontextlost", lost);
  }, [gl, lost]);
  useLayoutEffect(() => {
    const ctrl = ref.current!;
    if (view.mode === "in" || view.mode === "out")
      camera.zoom = Math.min(
        165,
        Math.max(2, camera.zoom * (view.mode === "in" ? 1.3 : 1 / 1.3)),
      );
    else {
      const pose = framing({ width, depth, cx, cz }, size, view);
      ctrl.target.set(...pose.target);
      camera.position.set(...pose.offset).add(ctrl.target);
      camera.zoom = pose.zoom;
      camera.far = pose.far;
    }
    camera.updateProjectionMatrix();
    ctrl.update();
    invalidate();
  }, [camera, view, width, depth, cx, cz, size.width, size.height, invalidate]);
  return (
    <OrbitControls
      ref={ref}
      enableDamping={false}
      minZoom={2}
      maxZoom={165}
      maxPolarAngle={Math.PI / 2}
      makeDefault
    />
  );
}
export default function ShopFloor(props: Props) {
  const { items, selected, choose, tier } = props;
  const [tip, hover] = useState("");
  const floor = extent(items);
  const { left, right, back } = floor;
  const labels =
    props.labels && props.view.mode !== "front" && props.view.mode !== "side";
  const parts = useMemo(
    () => industrialParts(items, selected, tier),
    [items, selected, tier],
  );
  return (
    <div className="shop-canvas" data-testid="factory-canvas">
      <Canvas
        orthographic
        camera={{ near: 0.1, far: 350, position: [16, 37, 31] }}
        shadows={tier === "high"}
        frameloop="demand"
        dpr={resolution[tier]}
        gl={{ antialias: tier !== "low", alpha: true }}
      >
        <Camera {...props} />
        <StudioLight
          x={floor.cx}
          z={floor.cz}
          radius={Math.hypot(floor.width, floor.depth) * 0.65}
          high={tier === "high"}
        />
        <Parts parts={parts} />
        {labels &&
          (
            [
              [left + 1.85, "Insumos"],
              [-4, "Processo"],
              [4, "Montagem"],
              [right - 6, "Inspeção"],
              [right - 1.65, "Expedição"],
            ] as const
          ).map(([x, label]) => (
            <Label
              key={label}
              text={label}
              at={[x, 2.65, back + 0.75]}
              size={3.84}
            />
          ))}
        {items.map((m) => {
          const [x, , z] = m.pose;
          return (
            <group
              key={m.entityId}
              name={m.entityId}
              userData={{ entityId: m.entityId, state: m.state }}
            >
              <mesh
                position={[x, 1.5, z]}
                onClick={(e) => {
                  e.stopPropagation();
                  choose(m.entityId);
                }}
                onPointerOver={(e) => {
                  e.stopPropagation();
                  hover(m.metadataRef + " · " + states[m.state]);
                }}
                onPointerOut={() => hover("")}
              >
                <boxGeometry args={m.dimensions} />
                <meshBasicMaterial colorWrite={false} depthWrite={false} />
              </mesh>
              {labels && (items.length <= 16 || m.entityId === selected) && (
                <Label
                  text={m.metadataRef}
                  color={colors[m.state]}
                  at={[x, 3.12, z]}
                  size={3.35}
                />
              )}
            </group>
          );
        })}
      </Canvas>
      {tip && <span role="tooltip">{tip}</span>}
    </div>
  );
}
