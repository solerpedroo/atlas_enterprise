import type { RouteScene } from "./routeScene";

// Uma alternativa por vez. A ocupação usa os picos de cada viagem e a
// capacidade dos respectivos veículos no instante do cálculo.
export function routeMetrics(
  problem: RouteScene["problem"],
  plan: RouteScene["plans"]["BASELINE"],
) {
  const vehicles = new Map(problem.vehicles.map((v) => [v.id, v]));
  const pending = new Map(problem.shipments.map((s) => [s.id, s]));
  let meters = 0,
    emptyMeters = 0,
    deliveries = 0,
    late = 0,
    grossG = 0,
    payloadG = 0,
    volumeMm3 = 0,
    capacityMm3 = 0;
  for (const trip of plan.trips) {
    const vehicle = vehicles.get(trip.vehicleId);
    if (!vehicle || trip.emptyMeters > trip.meters)
      throw Error("Viagem incompatível com a simulação.");
    vehicles.delete(trip.vehicleId);
    meters += trip.meters;
    emptyMeters += trip.emptyMeters;
    payloadG += vehicle.payloadG;
    capacityMm3 += vehicle.volumeMm3;
    let peakG = 0,
      peakMm3 = 0;
    for (const visit of trip.visits) {
      peakG = Math.max(peakG, visit.loadG);
      peakMm3 = Math.max(peakMm3, visit.loadMm3);
      if (visit.kind !== "DROPOFF") continue;
      const shipment = pending.get(visit.shipmentId);
      if (!shipment) throw Error("Destino duplicado ou ausente na simulação.");
      pending.delete(shipment.id);
      deliveries++;
      if (visit.endS > shipment.dropoff.window.endS) late++;
    }
    if (peakG > vehicle.payloadG || peakMm3 > vehicle.volumeMm3)
      throw Error("Ocupação acima da capacidade planejada.");
    grossG += peakG;
    volumeMm3 += peakMm3;
  }
  for (const item of plan.unassigned) {
    if (!pending.delete(item.shipmentId))
      throw Error("Omissão incompatível com as entregas.");
  }
  if (pending.size) throw Error("Remessa sem resultado na simulação.");
  return {
    meters,
    emptyMeters,
    deliveries,
    late,
    grossG,
    payloadG,
    volumeMm3,
    capacityMm3,
    costCents: plan.costCents,
    omitted: plan.unassigned.length,
    trips: plan.trips.length,
  };
}
