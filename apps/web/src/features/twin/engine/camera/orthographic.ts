export type Point = [number, number, number];
export type View =
  | { mode: "iso" | "top" | "front" | "side" | "in" | "out" }
  | { mode: "focus"; point: Point };
type Floor = { cx: number; cz: number; width: number; depth: number };
export function framing(
  floor: Floor,
  viewport: { width: number; height: number },
  view: View,
) {
  const { cx, cz, width, depth } = floor;
  const { mode } = view;
  const target: Point =
    mode === "focus"
      ? [view.point[0], 1.5, view.point[2]]
      : [cx, mode === "top" ? 0 : 1.5, cz];
  // Keep the near plane outside the whole floor even for large layouts.
  const radius = Math.hypot(width, depth) + 10;
  const factor = radius / Math.hypot(8, 27, 34);
  const fit = (w: number, h: number) =>
    0.91 * Math.min(viewport.width / w, viewport.height / h);
  const pose = (offset: Point, zoom: number) => ({
    target,
    offset,
    zoom,
    far: radius * 3,
  });
  if (mode === "top") return pose([0, radius, 0.001], fit(width, depth));
  if (mode === "front") return pose([0, 0, radius], fit(width, 5));
  if (mode === "side") return pose([radius, 0, 0], fit(depth, 5));
  return pose(
    [8 * factor, 27 * factor, 34 * factor],
    mode === "focus"
      ? fit(9, 8)
      : fit(
          width * 0.974 + depth * 0.23,
          (width * 0.23 + depth * 0.974) * 0.615 + 3.5,
        ),
  );
}
