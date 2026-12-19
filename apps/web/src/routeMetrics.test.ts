import { expect, it } from "vitest";
import fixture from "../../../services/core/src/test/resources/transport/route-micro.json";
import { routeScene } from "./routeScene";
import { routeMetrics } from "./routeMetrics";

function sample() {
  const id = "c3dd19b3-3d50-4687-9e11-387b99eedbe9";
  const siteId = "30e1b924-3dbf-48ed-9a38-279afea7039c";
  const scene = routeScene(
    {
      run: {
        id,
        siteId,
        inputHash: fixture.output.inputHash,
        origin: "2026-12-18T11:00:00Z",
      },
      input: fixture.input,
      result: fixture.output,
    },
    id,
    siteId,
  );
  return { problem: scene.problem, plan: scene.plans.BASELINE };
}

it("compara o fim do serviço com a janela e separa penalidades da tarifa", () => {
  const { problem, plan } = sample();
  problem.shipments[0]!.dropoff.window.endS = 3320;
  expect(routeMetrics(problem, plan)).toEqual({
    meters: 53200,
    emptyMeters: 26600,
    deliveries: 1,
    late: 0,
    grossG: 13000,
    payloadG: 13000,
    volumeMm3: 12000000,
    capacityMm3: 12000000,
    costCents: 12454,
    omitted: 0,
    trips: 1,
  });
  problem.shipments[0]!.dropoff.window.endS--;
  plan.lateCents = 700;
  expect(routeMetrics(problem, plan)).toMatchObject({
    late: 1,
    costCents: 12454,
  });
});

it("pondera pela capacidade utilizada e exclui veículos sem viagem", () => {
  const { problem, plan } = sample();
  const van = problem.vehicles[0]!,
    shipment = problem.shipments[0]!,
    t = plan.trips[0]!;
  problem.vehicles.push(
    { ...van, id: "V2", payloadG: 39000 },
    { ...van, id: "V3" },
  );
  problem.shipments.push({ ...shipment, id: "S2" });
  plan.trips.push({
    ...t,
    vehicleId: "V2",
    visits: t.visits.map((v) => ({ ...v, shipmentId: "S2" })),
  });
  plan.costCents *= 2;
  expect(routeMetrics(problem, plan)).toMatchObject({
    deliveries: 2,
    grossG: 26000,
    payloadG: 52000,
    costCents: 24908,
  });
});

it("aceita omissão explícita e recusa remessa perdida, duplicação e excesso", () => {
  const { problem, plan } = sample();
  const unassigned = [{ shipmentId: "S1", reason: "NO_PATH" }];
  const empty = { ...plan, trips: [], costCents: 0 };
  expect(routeMetrics(problem, { ...empty, unassigned })).toMatchObject({
    omitted: 1,
    deliveries: 0,
    payloadG: 0,
  });
  expect(() => routeMetrics(problem, empty)).toThrow(/sem resultado/);
  expect(() => routeMetrics(problem, { ...plan, unassigned })).toThrow(
    /Omissão/,
  );
  problem.vehicles[0]!.payloadG--;
  expect(() => routeMetrics(problem, plan)).toThrow(/capacidade/);
});
