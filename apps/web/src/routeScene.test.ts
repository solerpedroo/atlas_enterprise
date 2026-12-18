import { describe, expect, it } from "vitest";
import fixture from "../../../services/core/src/test/resources/transport/route-micro.json";
import { routeScene } from "./routeScene";
const id = "c3dd19b3-3d50-4687-9e11-387b99eedbe9",
  siteId = "30e1b924-3dbf-48ed-9a38-279afea7039c";
const frame = {
  run: {
    id,
    siteId,
    inputHash: fixture.output.inputHash,
    origin: "2026-12-18T11:00:00Z",
  },
  input: fixture.input,
  result: fixture.output,
};
describe("Trajeto dirigido", () => {
  it("expande os mesmos cruzamentos em ambas as alternativas", () => {
    const scene = routeScene(frame, id, siteId);
    for (const p of [scene.plans.BASELINE, scene.plans.OR_TOOLS]) {
      const t = p!.trips[0]!;
      expect(t.segments[1]!.coordinates).toEqual([
        [-47.08, -22.91],
        [-47.04, -22.92],
        [-47.13, -22.87],
        [-47.2, -22.8],
      ]);
      expect(t.segments.at(-1)?.target).toBe("FAB-01");
    }
  });
  it("recusa rota trocada, bloqueada, ausente ou com ETA divergente", () => {
    expect(() => routeScene(frame, siteId, id)).toThrow();
    expect(() =>
      routeScene(
        { ...frame, input: { ...frame.input, closed: [["J1", "J3"]] } },
        id,
        siteId,
      ),
    ).toThrow();
    expect(() =>
      routeScene(
        { ...frame, result: { ...frame.result, geometry: [] } },
        id,
        siteId,
      ),
    ).toThrow();
    const changed = structuredClone(frame);
    changed.result.solution.baseline.trips[0]!.visits[1]!.arrivalS++;
    expect(() => routeScene(changed, id, siteId)).toThrow();
  });
});
