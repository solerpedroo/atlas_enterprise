import { useEffect, useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import { AnimationMixer, Group, Object3D, Quaternion } from "three";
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
 * Reusable articulated GLB renderer with reference-counted cache, joint overrides,
 * status base pad, selection wireframe, and explicit fallback when asset is missing (ASSET-03..07).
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

  // Apply explicit articulated joint overrides (IK / clock-driven rigs in 3D-04+)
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
      {/* Semantic status indicator plinth */}
      <mesh position={[0, 0.03, 0]} receiveShadow>
        <boxGeometry
          args={[
            Math.max(0.6, bboxM[0] * 1.04),
            0.06,
            Math.max(0.6, bboxM[2] * 1.04),
          ]}
        />
        <meshStandardMaterial
          color={statusColor}
          roughness={0.5}
          metalness={0.2}
        />
      </mesh>

      {loaded ? (
        <primitive object={loaded.scene} />
      ) : (
        /* Explicit visible fallback while loading or when asset GLB is unavailable (ASSET-05) */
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
            args={[bboxM[0] + 0.18, bboxM[1] + 0.18, bboxM[2] + 0.18]}
          />
          <meshBasicMaterial color="#5ef3d3" wireframe />
        </mesh>
      )}
    </group>
  );
}
