import { describe, expect, it } from "vitest";
import {
  CARGO_VEHICLES,
  computeCargoBalance,
  generate200BoxFixture,
  validateCargoArrangement,
  type CargoBoxItem,
} from "./cargoPhysics";

describe("Cargo Engineering COM, 2-Axle Reactions & Geometric Validator (CARGO3D-03..04, DT-S04)", () => {
  it("computes analytical Center of Mass and 2-axle longitudinal reactions accurately", () => {
    const van = CARGO_VEHICLES["utility-van"];
    const box: CargoBoxItem = {
      id: "B1",
      sku: "KIT-A",
      stopOrder: 1,
      xMm: 400,
      yMm: 0,
      zMm: 1400,
      wMm: 1000,
      hMm: 1000,
      dMm: 1000,
      massG: 900_000, // 900 kg centered at z = 1.9 m
      fragile: false,
    };
    const bal = computeCargoBalance(van, [box]);
    expect(bal.cargoMassKg).toBe(900);
    expect(bal.cargoComM).toEqual([0.9, 0.5, 1.9]);
    expect(bal.totalMassKg).toBe(3000);
    // Combined z = (2100*1.55 + 900*1.9) / 3000 = 4965/3000 = 1.655 m
    expect(bal.combinedComM[2]).toBeCloseTo(1.655, 3);
    // L = 3.4 - 0.4 = 3.0 m; x = 1.655 - 0.4 = 1.255 m; R_rear = 3000 * 1.255 / 3 = 1255 kg
    expect(bal.rearReactionKg).toBeCloseTo(1255, 1);
    expect(bal.frontReactionKg).toBeCloseTo(1745, 1);
    expect((bal.frontReactionKg ?? 0) + (bal.rearReactionKg ?? 0)).toBeCloseTo(
      3000,
      1,
    );

    // Multi-axle tractor+semi-trailer MUST return null (N/A), never fabricate per-axle loads!
    const semiBal = computeCargoBalance(CARGO_VEHICLES["tractor-trailer"], [
      box,
    ]);
    expect(semiBal.frontReactionKg).toBeNull();
    expect(semiBal.rearReactionKg).toBeNull();
    expect(semiBal.axleModelNote).toMatch(/N\/A/);
  });

  it("validates 200-box stress arrangement and rejects overlaps, floating boxes, fragile stacking & overweight", () => {
    const semi = CARGO_VEHICLES["tractor-trailer"];
    const boxes200 = generate200BoxFixture(semi);
    expect(boxes200.length).toBe(200);
    const ok = validateCargoArrangement(semi, boxes200);
    expect(ok.valid).toBe(true);

    // Introduce overlap, floating box, and fragile stack violation
    const bad: CargoBoxItem[] = [
      {
        id: "F1",
        sku: "A",
        stopOrder: 1,
        xMm: 0,
        yMm: 0,
        zMm: 0,
        wMm: 500,
        hMm: 500,
        dMm: 500,
        massG: 5000,
        fragile: true,
      },
      {
        id: "TOP",
        sku: "A",
        stopOrder: 1,
        xMm: 0,
        yMm: 500,
        zMm: 0,
        wMm: 500,
        hMm: 500,
        dMm: 500,
        massG: 5000,
        fragile: false,
      },
      {
        id: "OVL",
        sku: "A",
        stopOrder: 1,
        xMm: 250,
        yMm: 0,
        zMm: 0,
        wMm: 500,
        hMm: 500,
        dMm: 500,
        massG: 5000,
        fragile: false,
      },
      {
        id: "FLT",
        sku: "A",
        stopOrder: 1,
        xMm: 1000,
        yMm: 800,
        zMm: 1000,
        wMm: 400,
        hMm: 400,
        dMm: 400,
        massG: 5000,
        fragile: false,
      },
    ];
    const res = validateCargoArrangement(CARGO_VEHICLES["rigid-truck"], bad);
    expect(res.valid).toBe(false);
    const codes = new Set(res.violations.map((v) => v.code));
    expect(codes.has("FRAGILE_STACK_VIOLATION")).toBe(true);
    expect(codes.has("BOX_OVERLAP")).toBe(true);
    expect(codes.has("INSUFFICIENT_SUPPORT")).toBe(true);
  });
});
