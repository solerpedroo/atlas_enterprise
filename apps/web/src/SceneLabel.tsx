import { useLayoutEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Vector3 } from "three";

// Keep projected text outside React's canvas tree. A label owns exactly one
// element and is removed even when the parent scene has already been detached.
export function SceneLabel({
  position,
  className = "wh-marker",
  text,
}: {
  position: [number, number, number];
  className?: string;
  text: string;
}) {
  const gl = useThree((s) => s.gl);
  const invalidate = useThree((s) => s.invalidate);
  const node = useRef<HTMLDivElement | null>(null);
  const point = useMemo(() => new Vector3(), []);
  const [x, y, z] = position;
  useLayoutEffect(() => {
    const layer = document.createElement("div");
    const label = document.createElement("span");
    layer.className = "scene-label";
    label.className = className;
    label.textContent = text;
    layer.append(label);
    gl.domElement.parentElement?.append(layer);
    node.current = layer;
    invalidate();
    return () => {
      layer.remove();
      node.current = null;
    };
  }, [gl, className, text, invalidate]);
  useLayoutEffect(() => invalidate(), [x, y, z, invalidate]);
  useFrame(({ camera, size }) => {
    const layer = node.current;
    if (!layer) return;
    camera.updateMatrixWorld();
    point.set(x, y, z).project(camera);
    layer.hidden =
      Math.abs(point.z) > 1 || Math.abs(point.x) > 1 || Math.abs(point.y) > 1;
    layer.style.transform =
      "translate(" +
      Math.round(((1 + point.x) * size.width) / 2) +
      "px," +
      Math.round(((1 - point.y) * size.height) / 2) +
      "px) translate(-50%,-50%)";
  });
  return null;
}
