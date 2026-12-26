import {
  Component,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  type ComponentRef,
  type ReactNode,
} from "react";
import { Canvas, useThree } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import { Color, InstancedMesh, Object3D, Quaternion, Vector3 } from "three";
import {
  StudioEnvironment,
  useIndustrialFloorTexture,
} from "../engine/renderer/StudioEnvironment";
import {
  computeCameraPose,
  type CameraPreset,
  type SceneVolume,
} from "../engine/camera/controller";
import {
  PROFILE_CONFIGS,
  type GraphicsProfile,
} from "../engine/renderer/adapter";
import type { SceneEntityV2, TwinBoundsM } from "../engine/scene/contract";
import type { Vec3 } from "../engine/math/coordinates";
import { GlbEntityMesh } from "../assets/GlbEntityMesh";
import { entityColor } from "./TwinFallback2D";

interface ViewportProps {
  bounds: TwinBoundsM;
  entities: SceneEntityV2[];
  selectedIds: string[];
  hoveredId: string | null;
  clipY: number | null;
  profile: Exclude<GraphicsProfile, "fallback">;
  cameraPreset: CameraPreset;
  cameraTarget: Vec3 | null;
  cameraRequestSeq: number;
  onSelect: (id: string, additive: boolean) => void;
  onHover: (id: string | null) => void;
  onContextLost: () => void;
}

class CanvasErrorBoundary extends Component<
  { children: ReactNode; onFail: () => void },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.onFail();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

function CameraRig({
  volume,
  preset,
  target,
  seq,
  onContextLost,
}: {
  volume: SceneVolume;
  preset: CameraPreset;
  target: Vec3 | null;
  seq: number;
  onContextLost: () => void;
}) {
  const ctrlRef = useRef<ComponentRef<typeof OrbitControls>>(null);
  const { camera, size, gl, invalidate } = useThree();

  useEffect(() => {
    const el = gl.domElement;
    const handler = (ev: Event) => {
      ev.preventDefault();
      onContextLost();
    };
    el.addEventListener("webglcontextlost", handler);
    return () => el.removeEventListener("webglcontextlost", handler);
  }, [gl, onContextLost]);

  useLayoutEffect(() => {
    const ctrl = ctrlRef.current;
    if (!ctrl) return;
    if (preset === "in" || preset === "out") {
      camera.zoom = Math.max(
        0.5,
        Math.min(300, camera.zoom * (preset === "in" ? 1.3 : 1 / 1.3)),
      );
    } else {
      const pose = computeCameraPose(volume, size, preset, target);
      ctrl.target.set(...pose.target);
      camera.position.set(...pose.position);
      camera.zoom = pose.zoom;
    }
    camera.updateProjectionMatrix();
    ctrl.update();
    invalidate();
  }, [
    camera,
    volume.center[0],
    volume.center[1],
    volume.center[2],
    volume.widthM,
    volume.depthM,
    volume.heightM,
    preset,
    target,
    seq,
    size.width,
    size.height,
    invalidate,
  ]);

  return (
    <OrbitControls
      ref={ctrlRef}
      makeDefault
      enableDamping={false}
      minZoom={0.5}
      maxZoom={300}
      maxPolarAngle={Math.PI / 2 - 0.02}
    />
  );
}

function EntityBodies({
  entities,
  selectedIds,
  hoveredId,
  clipY,
  onSelect,
  onHover,
}: {
  entities: SceneEntityV2[];
  selectedIds: string[];
  hoveredId: string | null;
  clipY: number | null;
  onSelect: (id: string, additive: boolean) => void;
  onHover: (id: string | null) => void;
}) {
  const visible = useMemo(
    () =>
      clipY === null
        ? entities
        : entities.filter((e) => e.pose.positionM[1] <= clipY),
    [entities, clipY],
  );
  const meshRef = useRef<InstancedMesh>(null);
  const invalidate = useThree((s) => s.invalidate);

  useLayoutEffect(() => {
    const mesh = meshRef.current;
    if (!mesh) return;
    const dummy = new Object3D();
    const quat = new Quaternion();
    const color = new Color();
    visible.forEach((ent, i) => {
      const [x, y, z] = ent.pose.positionM;
      const [w, h, d] = ent.bboxM;
      dummy.position.set(x, y + h / 2, z);
      quat.set(...ent.pose.rotationQuat).normalize();
      dummy.quaternion.copy(quat);
      dummy.scale.set(Math.max(0.2, w), Math.max(0.2, h), Math.max(0.2, d));
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);

      const isSel = selectedIds.includes(ent.id);
      const isHover = hoveredId === ent.id;
      color.set(
        isSel ? "#5ef3d3" : isHover ? "#ffd966" : entityColor(ent.state),
      );
      mesh.setColorAt(i, color);
    });
    mesh.count = visible.length;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    invalidate();
  }, [visible, selectedIds, hoveredId, invalidate]);

  if (visible.length === 0) return null;

  return (
    <instancedMesh
      ref={meshRef}
      args={[undefined, undefined, Math.max(1, visible.length)]}
      castShadow
      receiveShadow
      onClick={(ev) => {
        ev.stopPropagation();
        const item = visible[ev.instanceId ?? -1];
        if (item && ev.delta < 5) {
          onSelect(item.id, ev.shiftKey);
        }
      }}
      onPointerMove={(ev) => {
        ev.stopPropagation();
        const item = visible[ev.instanceId ?? -1];
        onHover(item ? item.id : null);
      }}
      onPointerOut={() => onHover(null)}
    >
      <boxGeometry args={[1, 1, 1]} />
      <meshStandardMaterial roughness={0.55} metalness={0.22} />
    </instancedMesh>
  );
}

function SelectionOutline({
  entities,
  selectedIds,
}: {
  entities: SceneEntityV2[];
  selectedIds: string[];
}) {
  const chosen = useMemo(
    () => entities.filter((e) => selectedIds.includes(e.id)),
    [entities, selectedIds],
  );
  return (
    <>
      {chosen.map((ent) => {
        const [x, y, z] = ent.pose.positionM;
        const [w, h, d] = ent.bboxM;
        const q = new Quaternion(...ent.pose.rotationQuat).normalize();
        const pos = new Vector3(x, y + h / 2, z);
        return (
          <mesh key={ent.id} position={pos} quaternion={q}>
            <boxGeometry args={[w + 0.14, h + 0.14, d + 0.14]} />
            <meshBasicMaterial color="#5ef3d3" wireframe />
          </mesh>
        );
      })}
    </>
  );
}

export function TwinViewport(props: ViewportProps) {
  const cfg = PROFILE_CONFIGS[props.profile];
  const floorTex = useIndustrialFloorTexture("concrete", 10);
  const volume = useMemo<SceneVolume>(() => {
    if (props.entities.length === 0) {
      return {
        center: [0, 0, 0],
        widthM: props.bounds.widthM,
        depthM: props.bounds.depthM,
        heightM: props.bounds.heightM,
      };
    }
    let minX = Infinity,
      maxX = -Infinity,
      minZ = Infinity,
      maxZ = -Infinity,
      maxY = props.bounds.heightM;
    for (const e of props.entities) {
      const [x, y, z] = e.pose.positionM;
      const [w, h, d] = e.bboxM;
      minX = Math.min(minX, x - w / 2);
      maxX = Math.max(maxX, x + w / 2);
      minZ = Math.min(minZ, z - d / 2);
      maxZ = Math.max(maxZ, z + d / 2);
      maxY = Math.max(maxY, y + h);
    }
    return {
      center: [(minX + maxX) / 2, 0, (minZ + maxZ) / 2],
      widthM: Math.max(12, maxX - minX + 6),
      depthM: Math.max(12, maxZ - minZ + 6),
      heightM: Math.max(4, maxY),
    };
  }, [props.bounds, props.entities]);

  return (
    <div
      className="twin-viewport-canvas"
      data-testid="twin-workbench-canvas"
      data-entities={props.entities.length}
      data-profile={props.profile}
    >
      <CanvasErrorBoundary onFail={props.onContextLost}>
        <Canvas
          key={props.profile}
          orthographic
          camera={{ near: 0.1, far: 1200, position: [30, 38, 42] }}
          dpr={cfg.dpr}
          shadows={cfg.shadows}
          frameloop="demand"
          gl={{ antialias: cfg.antialias, alpha: true }}
        >
          <CameraRig
            volume={volume}
            preset={props.cameraPreset}
            target={props.cameraTarget}
            seq={props.cameraRequestSeq}
            onContextLost={props.onContextLost}
          />
          <StudioEnvironment
            center={[volume.center[0], 0, volume.center[2]]}
            radius={Math.hypot(volume.widthM, volume.depthM) * 0.7}
            envIntensity={props.profile === "high" ? 1.0 : 0.85}
            shadows={cfg.shadows}
          />
          <mesh
            position={[volume.center[0], -0.12, volume.center[2]]}
            receiveShadow
          >
            <boxGeometry args={[volume.widthM + 4, 0.24, volume.depthM + 4]} />
            <meshStandardMaterial
              map={floorTex ?? undefined}
              color="#2c4154"
              roughness={0.72}
              metalness={0.14}
            />
          </mesh>
          <gridHelper
            args={[
              Math.ceil(Math.max(volume.widthM, volume.depthM) + 4),
              Math.min(
                60,
                Math.ceil(Math.max(volume.widthM, volume.depthM) / 2),
              ),
              "#4b6a82",
              "#324b60",
            ]}
            position={[volume.center[0], 0.01, volume.center[2]]}
          />
          {props.entities.length <= 80 ? (
            <>
              {(props.clipY === null
                ? props.entities
                : props.entities.filter(
                    (e) => e.pose.positionM[1] <= props.clipY!,
                  )
              ).map((ent) => (
                <GlbEntityMesh
                  key={ent.id}
                  id={ent.id}
                  assetRef={ent.assetRef}
                  lod={props.profile === "low" ? 1 : 0}
                  positionM={ent.pose.positionM}
                  rotationQuat={ent.pose.rotationQuat}
                  bboxM={ent.bboxM}
                  state={ent.state}
                  selected={props.selectedIds.includes(ent.id)}
                  hovered={props.hoveredId === ent.id}
                  playAnimation={
                    ent.state === "RUNNING" || ent.state === "ACTIVE"
                  }
                  onSelect={props.onSelect}
                  onHover={props.onHover}
                />
              ))}
            </>
          ) : (
            <>
              <EntityBodies
                entities={props.entities}
                selectedIds={props.selectedIds}
                hoveredId={props.hoveredId}
                clipY={props.clipY}
                onSelect={props.onSelect}
                onHover={props.onHover}
              />
              <SelectionOutline
                entities={props.entities}
                selectedIds={props.selectedIds}
              />
            </>
          )}
        </Canvas>
      </CanvasErrorBoundary>
    </div>
  );
}
