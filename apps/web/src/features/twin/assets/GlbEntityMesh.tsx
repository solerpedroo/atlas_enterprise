import { useEffect, useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import {
  AnimationMixer,
  Group,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  Quaternion,
} from "three";
import { sharedGlbCache } from "./cache";
import { entityColor } from "../ui/TwinFallback2D";

export interface JointPoseOverride {
  nodeName: string;
  rotationEuler?: [number, number, number];
  positionOffset?: [number, number, number];
}

interface GlbEntityMeshProps {
  id: string;
  assetRef: string;
  lod?: 0 | 1 | 2;
  positionM: [number, number, number];
  rotationQuat: [number, number, number, number];
  bboxM: [number, number, number];
  state: string;
  selected?: boolean;
  hovered?: boolean;
  playAnimation?: boolean;
  jointOverrides?: JointPoseOverride[];
  onSelect?: (id: string, additive: boolean) => void;
  onHover?: (id: string | null) => void;
}

/**
 * Reusable articulated GLB renderer with reference-counted cache, calibrated IBL reflections,
 * real shadow casting, sleek floor-flush status framing, soft contact grounding, and explicit fallback.
 */
export function GlbEntityMesh({
  id,
  assetRef,
  lod = 0,
  positionM,
  rotationQuat,
  bboxM,
  state,
  selected = false,
  hovered = false,
  playAnimation = false,
  jointOverrides,
  onSelect,
  onHover,
}: GlbEntityMeshProps) {
  const [loaded, setLoaded] = useState<{
    scene: Group;
    mixer: AnimationMixer | null;
    nodes: Map<string, Object3D>;
    basePos: Map<string, [number, number, number]>;
  } | null>(null);
  const [failed, setFailed] = useState(false);
  const groupRef = useRef<Group>(null);

  const url = `/assets/3d/generated/${assetRef}/lod${lod}.glb`;

  useEffect(() => {
    let active = true;
    let releaseFn: (() => void) | null = null;
    setFailed(false);
    sharedGlbCache
      .acquire(url)
      .then(({ scene, animations, release }) => {
        if (!active) {
          release();
          return;
        }
        releaseFn = release;
        const nodes = new Map<string, Object3D>();
        const basePos = new Map<string, [number, number, number]>();
        scene.traverse((obj) => {
          if (obj.name) {
            nodes.set(obj.name, obj);
            basePos.set(obj.name, [
              obj.position.x,
              obj.position.y,
              obj.position.z,
            ]);
          }
          if ((obj as Mesh).isMesh) {
            const mesh = obj as Mesh;
            mesh.castShadow = true;
            mesh.receiveShadow = true;
            const mats = Array.isArray(mesh.material)
              ? mesh.material
              : [mesh.material];
            for (const mat of mats) {
              if (mat && (mat as MeshStandardMaterial).isMeshStandardMaterial) {
                (mat as MeshStandardMaterial).envMapIntensity = 1.0;
              }
            }
          }
        });
        let mixer: AnimationMixer | null = null;
        if (animations.length > 0) {
          mixer = new AnimationMixer(scene);
          mixer.clipAction(animations[0]!).play();
        }
        setLoaded({ scene, mixer, nodes, basePos });
      })
      .catch(() => {
        if (active) {
          setLoaded(null);
          setFailed(true);
        }
      });
    return () => {
      active = false;
      releaseFn?.();
    };
  }, [url]);

  // Apply explicit articulated joint overrides (IK / clock-driven rigs)
  useEffect(() => {
    if (!loaded || !jointOverrides?.length) return;
    for (const ov of jointOverrides) {
      const node = loaded.nodes.get(ov.nodeName);
      if (!node) continue;
      if (ov.rotationEuler) {
        node.rotation.set(
          ov.rotationEuler[0],
          ov.rotationEuler[1],
          ov.rotationEuler[2],
        );
      }
      if (ov.positionOffset) {
        const base = loaded.basePos.get(ov.nodeName) ?? [0, 0, 0];
        node.position.set(
          base[0] + ov.positionOffset[0],
          base[1] + ov.positionOffset[1],
          base[2] + ov.positionOffset[2],
        );
      }
    }
  }, [loaded, jointOverrides]);

  useFrame((_, delta) => {
    if (
      loaded?.mixer &&
      playAnimation &&
      (!jointOverrides || jointOverrides.length === 0)
    ) {
      loaded.mixer.update(Math.min(0.05, delta));
    }
  });

  const quat = useMemo(
    () => new Quaternion(...rotationQuat).normalize(),
    [rotationQuat],
  );
  const statusColor = selected
    ? "#5ef3d3"
    : hovered
      ? "#ffd966"
      : entityColor(state);

  const footW = Math.max(0.65, bboxM[0] * 1.03);
  const footD = Math.max(0.65, bboxM[2] * 1.03);
  const barT = Math.min(0.11, Math.max(0.04, Math.min(footW, footD) * 0.04));

  return (
    <group
      ref={groupRef}
      name={id}
      position={positionM}
      quaternion={quat}
      onClick={(ev) => {
        ev.stopPropagation();
        if (ev.delta < 5) onSelect?.(id, ev.shiftKey);
      }}
      onPointerOver={(ev) => {
        ev.stopPropagation();
        onHover?.(id);
      }}
      onPointerOut={() => onHover?.(null)}
    >
      {/* Subtle grounded contact shadow pad flush with floor */}
      <mesh position={[0, 0.004, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[footW * 1.06, footD * 1.06]} />
        <meshBasicMaterial color="#050b12" transparent opacity={0.38} />
      </mesh>

      {/* Precision floor-flush semantic status perimeter frame (replaces thick colored slab) */}
      <group position={[0, 0.012, 0]}>
        <mesh position={[0, 0, footD / 2]}>
          <boxGeometry args={[footW, 0.012, barT]} />
          <meshBasicMaterial
            color={statusColor}
            transparent
            opacity={selected || hovered || state === "FAULT" ? 0.95 : 0.62}
          />
        </mesh>
        <mesh position={[0, 0, -footD / 2]}>
          <boxGeometry args={[footW, 0.012, barT]} />
          <meshBasicMaterial
            color={statusColor}
            transparent
            opacity={selected || hovered || state === "FAULT" ? 0.95 : 0.62}
          />
        </mesh>
        <mesh position={[footW / 2, 0, 0]}>
          <boxGeometry args={[barT, 0.012, footD]} />
          <meshBasicMaterial
            color={statusColor}
            transparent
            opacity={selected || hovered || state === "FAULT" ? 0.95 : 0.62}
          />
        </mesh>
        <mesh position={[-footW / 2, 0, 0]}>
          <boxGeometry args={[barT, 0.012, footD]} />
          <meshBasicMaterial
            color={statusColor}
            transparent
            opacity={selected || hovered || state === "FAULT" ? 0.95 : 0.62}
          />
        </mesh>
      </group>

      {loaded ? (
        <primitive object={loaded.scene} />
      ) : (
        <mesh position={[0, bboxM[1] / 2, 0]} castShadow receiveShadow>
          <boxGeometry args={bboxM} />
          <meshStandardMaterial
            color={failed ? "#d9534f" : statusColor}
            wireframe={!failed}
            roughness={0.6}
          />
        </mesh>
      )}

      {selected && (
        <mesh position={[0, bboxM[1] / 2, 0]}>
          <boxGeometry
            args={[bboxM[0] + 0.16, bboxM[1] + 0.16, bboxM[2] + 0.16]}
          />
          <meshBasicMaterial color="#5ef3d3" wireframe />
        </mesh>
      )}
    </group>
  );
}
