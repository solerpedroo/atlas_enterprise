import type { Trip } from "./routeScene";
import type { components } from "./schema";
type M = components["schemas"];
type Leg = Pick<
  Trip["segments"][number],
  "source" | "target" | "meters" | "coordinates"
>;
type Visit = Pick<Trip["visits"][number], "shipmentId" | "kind" | "site">;

export function orderPaths(
  units: M["LoadUnit"][],
  stops: M["TripStop"][],
  visits: Visit[],
  segments: Leg[],
) {
  const byVisit = new Map<
    string,
    { order: string; destination: string; count: number }
  >();
  const ids = new Set<string>();
  for (const { orderId, visitId, unitId, destination } of units) {
    if (!orderId || !visitId || !unitId || !destination || ids.has(unitId))
      throw Error("Volume ausente ou duplicado na carga.");
    ids.add(unitId);
    const item = byVisit.get(visitId) ?? {
      order: orderId,
      destination,
      count: 0,
    };
    if (item.order !== orderId || item.destination !== destination)
      throw Error("Pedidos ou destinos divergentes na mesma visita.");
    item.count++;
    byVisit.set(visitId, item);
  }
  if (
    !units.length ||
    stops.length !== visits.length ||
    segments.length < visits.length
  )
    throw Error("Composição da viagem incompleta.");
  const pickups = new Map<string, number>();
  const paths = [];
  for (const [i, v] of visits.entries()) {
    const s = stops[i],
      load = byVisit.get(v.shipmentId);
    if (
      !load ||
      s?.seq !== i + 1 ||
      s.visitId !== v.shipmentId ||
      s.kind !== v.kind ||
      s.siteCode !== v.site ||
      segments[i]?.target !== v.site
    )
      throw Error("Parada incompatível com a viagem.");
    if (v.kind === "PICKUP") {
      if (pickups.has(v.shipmentId)) throw Error("Coleta duplicada.");
      pickups.set(v.shipmentId, i);
      continue;
    }
    const first = pickups.get(v.shipmentId);
    if (first === undefined || load.destination !== v.site)
      throw Error("Entrega sem coleta ou destino divergente.");
    // Only the legs travelled with this shipment on board.
    const legs = segments.slice(first + 1, i + 1);
    paths.push({
      ...load,
      visitId: v.shipmentId,
      sites: [visits[first]!.site, ...legs.map((l) => l.target)],
      meters: legs.reduce((m, l) => m + l.meters, 0),
      paths: legs.map((l) => l.coordinates),
    });
    byVisit.delete(v.shipmentId);
  }
  if (byVisit.size) throw Error("Carga sem entrega no plano.");
  return paths;
}
