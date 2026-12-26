import { describe, expect, it } from "vitest";
import { TwinWorkerClient } from "./client";

describe("TwinWorkerClient typed harness & cancellation (INT-06)", () => {
  it("validates spatial overlaps and bounds deterministically", async () => {
    const client = new TwinWorkerClient(false);
    const ok = await client.validateSpatial(
      { widthM: 30, depthM: 20, heightM: 8 },
      [
        {
          id: "A",
          positionM: [-5, 0, 0],
          rotationQuat: [0, 0, 0, 1],
          bboxM: [3, 2, 2],
          solid: true,
        },
        {
          id: "B",
          positionM: [5, 0, 0],
          rotationQuat: [0, 0, 0, 1],
          bboxM: [3, 2, 2],
          solid: true,
        },
      ],
    );
    expect(ok.valid).toBe(true);
    expect(ok.stale).toBe(false);

    const bad = await client.validateSpatial(
      { widthM: 10, depthM: 10, heightM: 8 },
      [
        {
          id: "A",
          positionM: [0, 0, 0],
          rotationQuat: [0, 0, 0, 1],
          bboxM: [4, 2, 4],
          solid: true,
        },
        {
          id: "B",
          positionM: [1, 0, 0],
          rotationQuat: [0, 0, 0, 1],
          bboxM: [4, 2, 4],
          solid: true,
        },
      ],
    );
    expect(bad.valid).toBe(false);
    expect(bad.issues.some((i) => i.code === "ENTITY_COLLISION")).toBe(true);

    client.dispose();
    await expect(
      client.validateSpatial({ widthM: 10, depthM: 10, heightM: 5 }, []),
    ).rejects.toThrow();
  });
});
