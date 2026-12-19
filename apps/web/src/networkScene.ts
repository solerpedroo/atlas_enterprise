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
