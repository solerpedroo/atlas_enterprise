import type { WarehouseShape } from "./networkScene";
import type { WarehouseScene } from "./warehouseScene";
import type { Point } from "./routeScene";

// Project the same validated floor as the warehouse twin. The site symbol is
// north-up, with positive z pointing south, not a cadastral location.
export function warehouseMap(shape: WarehouseShape, scene: WarehouseScene) {
  const { siteId, revision, width, depth, height } = shape.properties;
  if (
    scene.siteId !== siteId ||
    scene.revision !== revision ||
    !scene.floor ||
    scene.floor.widthMm / 1000 !== width ||
    scene.floor.depthMm / 1000 !== depth ||
    scene.floor.heightMm / 1000 !== height
  )
    throw Error("A revisão do armazém não corresponde à planta.");
  const ring = shape.geometry.coordinates[0]!;
  const [west, south] = ring[0]!,
    [east, north] = ring[2]!;
  const point = (x: number, z: number): Point => [
    west + ((east - west) * x) / width,
    north - ((north - south) * z) / depth,
  ];
  type Part = {
    type: "Feature";
    properties: {
      code: string;
      color: string;
      base: number;
      top: number;
      description: string;
    };
    geometry: { type: "Polygon"; coordinates: Point[][] };
  };
  const features: Part[] = [];
  function box(
    x: number,
    z: number,
    w: number,
    d: number,
    base: number,
    top: number,
    color: string,
    code = "",
    description = "",
  ) {
    features.push({
      type: "Feature",
      properties: { color, base, top, code, description },
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            point(x, z + d),
            point(x + w, z + d),
            point(x + w, z),
            point(x, z),
            point(x, z + d),
          ],
        ],
      },
    });
  }
  const trim = Math.min(0.14, width / 20, depth / 20, height / 20);
  // Reference corners delineate the registered clear height without a roof.
  for (const x of [0, width - trim])
    for (const z of [0, depth - trim])
      box(x, z, trim, trim, 0, height, "#81d9cd");
  for (const z of [0, depth - trim]) box(0, z, width, trim, 0, trim, "#89e2d1");
  for (const x of [0, width - trim]) box(x, 0, trim, depth, 0, trim, "#89e2d1");
  const detailed = scene.places.length < 500;
  let occupied = 0,
    bins = 0;
  for (const place of scene.places) {
    const { code, kind, lots } = place;
    const x = place.xMm / 1000,
      z = place.zMm / 1000,
      w = place.widthMm / 1000,
      d = place.depthMm / 1000,
      y = place.yMm / 1000,
      h = place.heightMm / 1000;
    const t = Math.min(0.11, h / 8, d / 8, w / 8);
    const name = {
      BIN: "Posição",
      DOCK: "Doca",
      AISLE: "Corredor",
      STAGING: "Preparação",
    }[kind];
    const title =
      name +
      " " +
      code +
      (kind === "BIN" || kind === "STAGING" ? " · Lotes " + lots : "");
    if (kind === "DOCK") {
      // A dock marks the edge of the loading area. Draw its working space
      // open and place a door symbol at the nearest edge of the floor.
      box(x, z, w, d, y, y + t, "#6d8598", code, title);
      const horizontal =
        Math.min(z, depth - z - d) <= Math.min(x, width - x - w);
      const far = horizontal ? z > depth - z - d : x > width - x - w;
      const span = horizontal ? w : d,
        length = horizontal ? d : w;
      function panel(
        start: number,
        end: number,
        inset: number,
        size: number,
        base: number,
        top: number,
        color: string,
      ) {
        const along = far ? length - inset - size : inset;
        box(
          horizontal ? x + start : x + along,
          horizontal ? z + along : z + start,
          horizontal ? end - start : size,
          horizontal ? size : end - start,
          y + base,
          y + top,
          color,
          code,
          title,
        );
      }
      for (const start of [0, span - 2 * t]) {
        panel(start, start + 2 * t, 0, 3 * t, 0, h, "#ffb64c");
        panel(start, start + t, 3 * t, length - 3 * t, t, 1.18 * t, "#ffd987");
      }
      panel(0, span, 0, 4 * t, h - 2 * t, h, "#a5bcd7");
      if (detailed) {
        for (const start of [0.19, 0.61]) {
          panel(
            span * start,
            span * (start + 0.2),
            0,
            1.5 * t,
            t,
            h * 0.18,
            "#243347",
          );
        }
        panel(2 * t, span - 2 * t, 2 * t, t, h * 0.7, h - 2 * t, "#3c5069");
      }
      continue;
    }
    if (kind !== "BIN") {
      box(
        x,
        z,
        w,
        d,
        y,
        y + t,
        kind === "AISLE" ? "#26394a" : lots ? "#33d8b8" : "#8897cb",
        code,
        title,
      );
      continue;
    }
    bins++;
    if (lots) occupied++;
    const color = lots ? "#35cfac" : "#90a7bf";
    if (!detailed) {
      box(x + t, z + t, w - 2 * t, d - 2 * t, y, y + h, color, code, title);
      continue;
    }
    box(x, z, w, d, y, y + t, "#ffb34a", code, title);
    for (const dx of [x, x + w - t])
      for (const dz of [z, z + d - t])
        box(dx, dz, t, t, y, y + h, "#425f79", code, title);
    box(
      x + t,
      z + t,
      w - 2 * t,
      d - 2 * t,
      y + t,
      y + (lots ? h - t : 2 * t),
      color,
      code,
      title,
    );
  }
  return {
    data: { type: "FeatureCollection" as const, features },
    occupied,
    bins,
  };
}
export type WarehouseMap = ReturnType<typeof warehouseMap>;
