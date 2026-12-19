import type { components } from "./schema";
import type { Point } from "./routeScene";
type M = components["schemas"];
export type Site = Required<M["Site"]>;
export type Lane = Required<M["Lane"]>;
export const types: Record<string, string> = {
  FACTORY: "Fábrica",
  DC: "Centro de distribuição",
  SUPPLIER: "Fornecedor",
  DESTINATION: "Destino",
  TERMINAL: "Terminal",
};
export const modes: Record<string, string> = {
  ROAD: "Rodoviária",
  SEA: "Marítima",
};
export function position(s: Site): Point {
  if (
    !Number.isFinite(s.longitude) ||
    Math.abs(s.longitude) > 180 ||
    !Number.isFinite(s.latitude) ||
    Math.abs(s.latitude) > 85.051129
  )
    throw Error("Coordenadas fora da projeção do mapa em " + s.code + ".");
  return [s.longitude, s.latitude];
}
export function networkScene(
  sites: Site[],
  lanes: Lane[],
  mode: string,
  status: string,
) {
  const byId = new Map(sites.map((s) => [s.id, s]));
  if (
    byId.size !== sites.length ||
    new Set(lanes.map((l) => l.id)).size !== lanes.length
  )
    throw Error("Cadastro duplicado durante a paginação. Atualize a rede.");
  const matches = (active: boolean) =>
    status === "ALL" || active === (status === "ACTIVE");
  const visible = new Set<string>();
  const links = [];
  for (const lane of lanes) {
    const source = byId.get(lane.source),
      destination = byId.get(lane.destination);
    if (
      !source ||
      !destination ||
      !Object.hasOwn(modes, lane.mode) ||
      lane.eligible !== (lane.active && source.active && destination.active)
    )
      throw Error(
        "Ligações incompatíveis com o cadastro atual. Atualize a rede.",
      );
    if ((mode === "ALL" || lane.mode === mode) && matches(lane.eligible)) {
      visible.add(source.id);
      visible.add(destination.id);
      links.push({ lane, source, destination });
    }
  }
  const nodes = sites.filter(
    (s) => visible.has(s.id) || (mode === "ALL" && matches(s.active)),
  );
  return { nodes, links };
}
export type NetworkScene = ReturnType<typeof networkScene>;

// A local, north-aligned schematic centred on the site's registered position.
// No cadastral polygon or building orientation is inferred from the site pin.
export function warehouseShape(site: Site, layout: M["WarehouseLayout"]) {
  if (layout.siteId !== site.id || !["DC", "FACTORY"].includes(site.kind))
    throw Error("Planta incompatível com a unidade selecionada.");
  if (!layout.floor) return null;
  const { widthMm, depthMm, heightMm, revision } = layout.floor;
  const valid = (x: number | undefined, max: number): x is number =>
    x !== undefined && Number.isSafeInteger(x) && x > 0 && x <= max;
  if (
    !valid(widthMm, 200000) ||
    !valid(depthMm, 200000) ||
    !valid(heightMm, 30000) ||
    !valid(revision, 2147483647)
  )
    throw Error("Dimensões ou revisão de planta inválidas.");
  const [lon, lat] = position(site);
  const metersPerDegree = (6371008.8 * Math.PI) / 180;
  const dx =
    widthMm / 2000 / (metersPerDegree * Math.cos((lat * Math.PI) / 180));
  const dy = depthMm / 2000 / metersPerDegree;
  if (Math.abs(lat) + dy > 85.051129 || Math.abs(lon) + dx > 180)
    throw Error("Planta ultrapassa os limites do mapa.");
  const ring: Point[] = [
    [lon - dx, lat - dy],
    [lon + dx, lat - dy],
    [lon + dx, lat + dy],
    [lon - dx, lat + dy],
    [lon - dx, lat - dy],
  ];
  return {
    type: "Feature" as const,
    properties: {
      siteId: site.id,
      revision,
      width: widthMm / 1000,
      depth: depthMm / 1000,
      height: heightMm / 1000,
    },
    geometry: { type: "Polygon" as const, coordinates: [ring] },
  };
}
export type WarehouseShape = NonNullable<ReturnType<typeof warehouseShape>>;
