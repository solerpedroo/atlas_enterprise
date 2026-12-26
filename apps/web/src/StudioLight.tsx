import { useMemo } from "react";
import { Object3D } from "three";

/** Shadow frustum follows the site, including floors with their origin at a corner. */
export function StudioLight({
  x,
  z,
  radius,
  high,
}: {
  x: number;
  z: number;
  radius: number;
  high: boolean;
}) {
  const target = useMemo(() => {
    const t = new Object3D();
    t.position.set(x, 0, z);
    return t;
  }, [x, z]);
  return (
    <>
      <primitive object={target} />
      <hemisphereLight intensity={1.65} color="#e6f4ff" groundColor="#7992ac" />
      <directionalLight
        position={[x - radius * 0.7, radius * 1.6, z + radius * 0.6]}
        target={target}
        color="#fff2de"
        intensity={2.36}
        castShadow={high}
        shadow-mapSize={[1536, 1536]}
        shadow-camera-left={-radius}
        shadow-camera-right={radius}
        shadow-camera-top={radius}
        shadow-camera-bottom={-radius}
        shadow-camera-near={radius * 0.02}
        shadow-camera-far={radius * 4}
        shadow-normalBias={radius * 0.0008}
        shadow-bias={-0.00015}
      />
      <directionalLight
        position={[x + radius, radius * 0.6, z - radius]}
        target={target}
        color="#b7e1ff"
        intensity={0.85}
      />
    </>
  );
}
