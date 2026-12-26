export type CargoVehiclePreset =
  "utility-van" | "rigid-truck" | "tractor-trailer";

export interface VehicleEngineeringSpec {
  id: CargoVehiclePreset;
  label: string;
  assetRef: string;
  internalLengthMm: number;
  internalWidthMm: number;
  internalHeightMm: number;
  maxPayloadKg: number;
  tareKg: number;
  tareComM: [number, number, number];
  /** Longitudinal axle positions (m from cargo origin z=0). Null for uncalibrated multi-axle articulated rigs. */
  twoAxleModel: {
    frontAxleZM: number;
    rearAxleZM: number;
    maxFrontKg: number;
    maxRearKg: number;
  } | null;
}

export const CARGO_VEHICLES: Record<
  CargoVehiclePreset,
  VehicleEngineeringSpec
> = {
  "utility-van": {
    id: "utility-van",
    label: "Furgão Utilitário (2 eixos)",
    assetRef: "utility-van",
    internalLengthMm: 3600,
    internalWidthMm: 1750,
    internalHeightMm: 1800,
    maxPayloadKg: 1500,
    tareKg: 2100,
    tareComM: [0.875, 0.72, 1.55],
    twoAxleModel: {
      frontAxleZM: 0.4,
      rearAxleZM: 3.4,
      maxFrontKg: 1750,
      maxRearKg: 2100,
    },
  },
  "rigid-truck": {
    id: "rigid-truck",
    label: "Caminhão Rígido Baú (2 eixos)",
    assetRef: "rigid-truck",
    internalLengthMm: 5600,
    internalWidthMm: 2350,
    internalHeightMm: 2450,
    maxPayloadKg: 8000,
    tareKg: 5800,
    tareComM: [1.175, 1.08, 2.55],
    twoAxleModel: {
      frontAxleZM: 0.5,
      rearAxleZM: 5.1,
      maxFrontKg: 5500,
      maxRearKg: 9500,
    },
  },
  "tractor-trailer": {
    id: "tractor-trailer",
    label: "Cavalo Mecânico + Semirreboque 13,6 m (multi-eixo)",
    assetRef: "semi-trailer",
    internalLengthMm: 13600,
    internalWidthMm: 2440,
    internalHeightMm: 2650,
    maxPayloadKg: 26000,
    tareKg: 14500,
    tareComM: [1.22, 1.35, 6.8],
    // Per CARGO3D-04: multi-axle articulated config without calibrated model MUST report N/A instead of inventing per-axle loads!
    twoAxleModel: null,
  },
};

export interface CargoBoxItem {
  id: string;
  sku: string;
  stopOrder: number;
  xMm: number;
  yMm: number;
  zMm: number;
  wMm: number;
  hMm: number;
  dMm: number;
  massG: number;
  fragile: boolean;
}

export interface CargoBalanceReport {
  cargoMassKg: number;
  totalMassKg: number;
  cargoComM: [number, number, number];
  combinedComM: [number, number, number];
  frontReactionKg: number | null;
  rearReactionKg: number | null;
  axleModelNote: string;
  massZones: { frontPct: number; midPct: number; rearPct: number };
}

/**
 * Exact Center of Mass r_cm = sum(m_i * r_i) / sum(m_i) and 2-axle longitudinal reactions (CARGO3D-04).
 * Returns null/N/A reactions for articulated multi-axle configurations without calibrated suspension model.
 */
export function computeCargoBalance(
  vehicle: VehicleEngineeringSpec,
  items: CargoBoxItem[],
): CargoBalanceReport {
  let cargoKg = 0;
  let sx = 0,
    sy = 0,
    sz = 0;
  let frontKg = 0,
    midKg = 0,
    rearKg = 0;
  const lenM = vehicle.internalLengthMm / 1000;

  for (const b of items) {
    const m = b.massG / 1000;
    const cx = (b.xMm + b.wMm / 2) / 1000;
    const cy = (b.yMm + b.hMm / 2) / 1000;
    const cz = (b.zMm + b.dMm / 2) / 1000;
    cargoKg += m;
    sx += m * cx;
    sy += m * cy;
    sz += m * cz;
    const frac = cz / Math.max(0.01, lenM);
    if (frac < 1 / 3) frontKg += m;
    else if (frac < 2 / 3) midKg += m;
    else rearKg += m;
  }

  const cargoComM: [number, number, number] =
    cargoKg > 0
      ? [
          Number((sx / cargoKg).toFixed(4)),
          Number((sy / cargoKg).toFixed(4)),
          Number((sz / cargoKg).toFixed(4)),
        ]
      : [0, 0, 0];

  const totalMassKg = vehicle.tareKg + cargoKg;
  const combinedComM: [number, number, number] = [
    Number(
      ((vehicle.tareKg * vehicle.tareComM[0] + sx) / totalMassKg).toFixed(4),
    ),
    Number(
      ((vehicle.tareKg * vehicle.tareComM[1] + sy) / totalMassKg).toFixed(4),
    ),
    Number(
      ((vehicle.tareKg * vehicle.tareComM[2] + sz) / totalMassKg).toFixed(4),
    ),
  ];

  const massZones =
    cargoKg > 0
      ? {
          frontPct: Number(((frontKg / cargoKg) * 100).toFixed(1)),
          midPct: Number(((midKg / cargoKg) * 100).toFixed(1)),
          rearPct: Number(((rearKg / cargoKg) * 100).toFixed(1)),
        }
      : { frontPct: 0, midPct: 0, rearPct: 0 };

  if (!vehicle.twoAxleModel) {
    return {
      cargoMassKg: Number(cargoKg.toFixed(2)),
      totalMassKg: Number(totalMassKg.toFixed(2)),
      cargoComM,
      combinedComM,
      frontReactionKg: null,
      rearReactionKg: null,
      axleModelNote:
        "N/A · Conjunto articulado multi-eixo sem modelo calibrado; utilize zonas de massa e limites sintéticos (não homologação).",
      massZones,
    };
  }

  const { frontAxleZM, rearAxleZM } = vehicle.twoAxleModel;
  const L = rearAxleZM - frontAxleZM;
  const xFromFront = combinedComM[2] - frontAxleZM;
  const rearReactionKg = Number(((totalMassKg * xFromFront) / L).toFixed(2));
  const frontReactionKg = Number((totalMassKg - rearReactionKg).toFixed(2));

  return {
    cargoMassKg: Number(cargoKg.toFixed(2)),
    totalMassKg: Number(totalMassKg.toFixed(2)),
    cargoComM,
    combinedComM,
    frontReactionKg,
    rearReactionKg,
    axleModelNote:
      "Modelo longitudinal simplificado em 2 apoios (R_tras = W*x/L, R_frente = W - R_tras); estimativa experimental.",
    massZones,
  };
}

export interface CargoValidationViolation {
  code: string;
  itemId: string;
  message: string;
}

/**
 * Independent integer-mm geometric cargo validator (CARGO3D-03, DT-S04).
 * Checks compartment bounds, AABB collisions, floor/box support, fragility stacking, and max payload mass.
 */
export function validateCargoArrangement(
  vehicle: VehicleEngineeringSpec,
  items: CargoBoxItem[],
): { valid: boolean; violations: CargoValidationViolation[] } {
  const violations: CargoValidationViolation[] = [];
  let totalMassG = 0;
  const seenIds = new Set<string>();

  for (const b of items) {
    if (seenIds.has(b.id)) {
      violations.push({
        code: "DUPLICATE_ITEM",
        itemId: b.id,
        message: `Item duplicado: ${b.id}`,
      });
    }
    seenIds.add(b.id);
    totalMassG += b.massG;

    if (
      b.xMm < 0 ||
      b.yMm < 0 ||
      b.zMm < 0 ||
      b.xMm + b.wMm > vehicle.internalWidthMm ||
      b.yMm + b.hMm > vehicle.internalHeightMm ||
      b.zMm + b.dMm > vehicle.internalLengthMm
    ) {
      violations.push({
        code: "OUT_OF_COMPARTMENT",
        itemId: b.id,
        message: `${b.id} excede o compartimento interno do veículo.`,
      });
    }

    // Support check: either on floor (yMm === 0) or >= 60% base area supported by items directly below
    if (b.yMm > 0) {
      let supportedArea = 0;
      const baseArea = Math.max(1, b.wMm * b.dMm);
      for (const below of items) {
        if (below.id === b.id) continue;
        if (Math.abs(below.yMm + below.hMm - b.yMm) > 2) continue;
        const ox = Math.max(
          0,
          Math.min(b.xMm + b.wMm, below.xMm + below.wMm) -
            Math.max(b.xMm, below.xMm),
        );
        const oz = Math.max(
          0,
          Math.min(b.zMm + b.dMm, below.zMm + below.dMm) -
            Math.max(b.zMm, below.zMm),
        );
        if (ox > 0 && oz > 0) {
          supportedArea += ox * oz;
          if (below.fragile) {
            violations.push({
              code: "FRAGILE_STACK_VIOLATION",
              itemId: b.id,
              message: `${b.id} apoiado sobre volume frágil ${below.id}.`,
            });
          }
        }
      }
      if (supportedArea / baseArea < 0.6) {
        violations.push({
          code: "INSUFFICIENT_SUPPORT",
          itemId: b.id,
          message: `${b.id} sem apoio suficiente abaixo (${Math.round((supportedArea / baseArea) * 100)}% < 60%).`,
        });
      }
    }
  }

  // Pairwise integer AABB intersection
  for (let i = 0; i < items.length; i++) {
    const a = items[i]!;
    for (let j = i + 1; j < items.length; j++) {
      const b = items[j]!;
      const overlap =
        a.xMm < b.xMm + b.wMm &&
        a.xMm + a.wMm > b.xMm &&
        a.yMm < b.yMm + b.hMm &&
        a.yMm + a.hMm > b.yMm &&
        a.zMm < b.zMm + b.dMm &&
        a.zMm + a.dMm > b.zMm;
      if (overlap) {
        violations.push({
          code: "BOX_OVERLAP",
          itemId: a.id,
          message: `Interseção proibida entre ${a.id} e ${b.id}.`,
        });
      }
    }
  }

  if (totalMassG > vehicle.maxPayloadKg * 1000) {
    violations.push({
      code: "OVERWEIGHT",
      itemId: "VEHICLE",
      message: `Massa total ${(totalMassG / 1000).toFixed(1)} kg excede limite ${vehicle.maxPayloadKg} kg.`,
    });
  }

  return { valid: violations.length === 0, violations };
}

/** Deterministic 200-box packing fixture for CARGO3D stress & benchmark verification (G3D-09, E3D-09). */
export function generate200BoxFixture(
  vehicle: VehicleEngineeringSpec,
): CargoBoxItem[] {
  const items: CargoBoxItem[] = [];
  const bw = 400,
    bh = 350,
    bd = 450;
  const cols = Math.max(1, Math.floor(vehicle.internalWidthMm / bw));
  const tiers = Math.max(1, Math.floor(vehicle.internalHeightMm / bh));
  const rows = Math.max(1, Math.floor(vehicle.internalLengthMm / bd));

  let n = 0;
  for (let r = 0; r < rows && n < 200; r++) {
    for (let t = 0; t < tiers && n < 200; t++) {
      for (let c = 0; c < cols && n < 200; c++) {
        n += 1;
        items.push({
          id: `PKG-${String(n).padStart(3, "0")}`,
          sku: n % 3 === 0 ? "KIT-A" : "COMP-A",
          stopOrder: (r % 3) + 1,
          xMm: c * bw,
          yMm: t * bh,
          zMm: r * bd,
          wMm: bw,
          hMm: bh,
          dMm: bd,
          massG: 18500,
          fragile: t === tiers - 1,
        });
      }
    }
  }
  return items;
}
