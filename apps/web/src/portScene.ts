export type Vec3 = [number, number, number];

export type PortBlockSpec = {
  id: string;
  code: string;
  bays: number;
  rows: number;
  tiers: number;
  feet: number;
  maxGrossG: number;
  maxHeightMm: number;
};

export type PortAssetSpec = {
  id: string;
  kind: string;
  code: string;
  lanes?: number | null;
  lengthMm?: number | null;
  liftG?: number | null;
  teu?: number | null;
};

export type PortContainerPose = {
  containerId: string;
  code: string;
  feet: number;
  heightMm: number;
  grossG: number;
  stage: string;
  blockId?: string | null;
  block?: string | null;
  bay?: number | null;
  row?: number | null;
  tier?: number | null;
  berthId?: string | null;
  craneId?: string | null;
  vesselId?: string | null;
  callId?: string | null;
  blocked: boolean;
};

export type PortGateTruck = {
  appointmentId: string;
  gateId: string;
  gate: string;
  channel: number;
  vehicle: string;
  container: string;
  position: string;
  queueNumber?: number | null;
  arrivedAt?: string | null;
  checkedAt?: string | null;
};

export type PortBerthVessel = {
  callId: string;
  callCode: string;
  berthId: string;
  craneId: string;
  vesselId: string;
  vessel: string;
  lengthMm: number;
  teu: number;
  startsAt: string;
  endsAt: string;
  voyageStage: string;
};

export type PortTwinSnapshot = {
  sceneId: string;
  siteId: string;
  context: string;
  revision: number;
  time: string;
  blocks: PortBlockSpec[];
  assets: PortAssetSpec[];
  containers: PortContainerPose[];
  gateTrucks: PortGateTruck[];
  berthVessels: PortBerthVessel[];
};

export type PortEntity = {
  entityId: string;
  domainType:
    "BLOCK" | "BERTH" | "CRANE" | "VESSEL" | "GATE" | "TRUCK" | "CONTAINER";
  code: string;
  pose: Vec3;
  dimensions: Vec3;
  state: string;
  detail: string;
  container?: PortContainerPose;
};

export type PortSceneModel = {
  sceneId: string;
  context: string;
  revision: number;
  width: number;
  depth: number;
  entities: PortEntity[];
  focusTargets: { id: string; label: string; target: Vec3 }[];
};

const CONT_W = 2.438;
const GAP_X = 0.6;
const GAP_Z = 0.5;

export function buildPortScene(snap: PortTwinSnapshot): PortSceneModel {
  const entities: PortEntity[] = [];
  const focusTargets: { id: string; label: string; target: Vec3 }[] = [];

  const berths = snap.assets.filter((a) => a.kind === "BERTH");
  const cranes = snap.assets.filter((a) => a.kind === "CRANE");
  const gates = snap.assets.filter((a) => a.kind === "GATE");

  // Layout berths along quay edge (z = 2..8, water at z < 0)
  const berthPos = new Map<string, Vec3>();
  let bx = 8;
  for (const b of berths) {
    const len = Math.max(18, Math.min(48, (b.lengthMm ?? 120000) / 4000));
    const cx = bx + len / 2;
    const pose: Vec3 = [cx, 0.25, 4];
    berthPos.set(b.id, pose);
    entities.push({
      entityId: b.id,
      domainType: "BERTH",
      code: b.code,
      pose,
      dimensions: [len, 0.5, 6],
      state: "ACTIVE",
      detail: `Berço ${b.code} · ${(b.lengthMm ?? 0) / 1000} m`,
    });
    focusTargets.push({ id: b.id, label: `Berço ${b.code}`, target: pose });
    bx += len + 8;
  }

  // Cranes aligned to berths
  cranes.forEach((cr, idx) => {
    const berth = berths[idx % Math.max(1, berths.length)];
    const bp: Vec3 = berth ? berthPos.get(berth.id)! : [16 + idx * 14, 0.25, 4];
    const count = Math.ceil(
      (cranes.length - (idx % Math.max(1, berths.length))) /
        Math.max(1, berths.length),
    );
    const offset = berth
      ? (Math.floor(idx / berths.length) - (count - 1) / 2) * 6
      : 0;
    const pose: Vec3 = [bp[0] + offset, 9, 5.5];
    entities.push({
      entityId: cr.id,
      domainType: "CRANE",
      code: cr.code,
      pose,
      dimensions: [4.5, 18, 22],
      state: "READY",
      detail: `Guindaste ${cr.code} · ${((cr.liftG ?? 0) / 1000).toLocaleString("pt-BR")} kg`,
    });
  });

  // Vessels currently at berth (voyageStage === AT_BERTH)
  const vesselPos = new Map<string, Vec3>();
  for (const v of snap.berthVessels) {
    if (v.voyageStage !== "AT_BERTH") continue;
    const bp = berthPos.get(v.berthId) ?? [20, 0.25, 4];
    const len = Math.max(16, Math.min(42, v.lengthMm / 4000));
    const pose: Vec3 = [bp[0], 1.6, -5.5];
    vesselPos.set(v.callId, pose);
    entities.push({
      entityId: v.callId,
      domainType: "VESSEL",
      code: v.vessel,
      pose,
      dimensions: [len, 3.2, 8.5],
      state: v.voyageStage,
      detail: `Navio ${v.vessel} · Escala ${v.callCode} (${v.teu} TEU)`,
    });
  }

  // Yard blocks (z >= 16)
  const blockOrigin = new Map<
    string,
    { x0: number; z0: number; unitL: number; spec: PortBlockSpec }
  >();
  let yx = 8;
  let maxZ = 48;
  for (const blk of snap.blocks) {
    const unitL = blk.feet === 40 ? 12.192 : 6.058;
    const bw = blk.bays * (unitL + GAP_X);
    const bd = blk.rows * (CONT_W + GAP_Z);
    const z0 = 16;
    blockOrigin.set(blk.id, { x0: yx, z0, unitL, spec: blk });
    const pose: Vec3 = [yx + bw / 2, 0.05, z0 + bd / 2];
    entities.push({
      entityId: blk.id,
      domainType: "BLOCK",
      code: blk.code,
      pose,
      dimensions: [bw + 1.2, 0.1, bd + 1.2],
      state: "YARD",
      detail: `Bloco ${blk.code} · ${blk.bays}×${blk.rows}×${blk.tiers} (${blk.feet} pés)`,
    });
    focusTargets.push({ id: blk.id, label: `Bloco ${blk.code}`, target: pose });
    yx += bw + 6;
    maxZ = Math.max(maxZ, z0 + bd + 12);
  }

  // Gates along landside edge (z = maxZ)
  const gatePos = new Map<string, Vec3>();
  let gx = 10;
  for (const g of gates) {
    const lanes = g.lanes ?? 1;
    const gw = Math.max(5, lanes * 4.5);
    const pose: Vec3 = [gx + gw / 2, 2.2, maxZ];
    gatePos.set(g.id, pose);
    entities.push({
      entityId: g.id,
      domainType: "GATE",
      code: g.code,
      pose,
      dimensions: [gw, 4.4, 3],
      state: "OPEN",
      detail: `Portão ${g.code} · ${lanes} ${lanes === 1 ? "faixa" : "faixas"}`,
    });
    gx += gw + 8;
  }

  // Trucks waiting / checked in at gate
  let depth = maxZ + 22;
  for (const t of snap.gateTrucks) {
    const gp = gatePos.get(t.gateId) ?? [14, 2.2, maxZ];
    const q = t.checkedAt ? 0 : (t.queueNumber ?? 1);
    const lanes = gates.find((g) => g.id === t.gateId)?.lanes ?? 1;
    const tx = gp[0] + (t.channel - (lanes + 1) / 2) * 3.8;
    const tz = maxZ + 3.5 + q * 8.5;
    depth = Math.max(depth, tz + 6);
    entities.push({
      entityId: t.appointmentId,
      domainType: "TRUCK",
      code: t.vehicle,
      pose: [tx, 1.5, tz],
      dimensions: [2.5, 3, 7],
      state: t.checkedAt ? "CHECKED_IN" : t.position,
      detail: `Caminhão ${t.vehicle} · Contêiner ${t.container} · ${t.checkedAt ? "Check-in" : t.queueNumber ? `Fila #${t.queueNumber}` : t.position}`,
    });
  }

  // Containers — guaranteed single entity per containerId (never duplicated between yard & vessel)
  const seenContainers = new Set<string>();
  // Deck positions are schematic. Reserve the stern for the bridge and
  // stack by actual height, even when 20 ft and 40 ft units share a call.
  const decks = new Map<string, number[]>();
  const hulls = new Map(
    entities
      .filter((e) => e.domainType === "VESSEL")
      .map((e) => [e.entityId, e.dimensions[0]]),
  );
  const slots = new Map<string, number>();
  for (const c of snap.containers)
    if (c.callId && c.stage === "ON_VESSEL")
      slots.set(
        c.callId,
        Math.max(slots.get(c.callId) ?? 0, c.feet === 40 ? 12.192 : 6.058),
      );
  for (const c of snap.containers) {
    if (seenContainers.has(c.containerId)) continue;
    const len = c.feet === 40 ? 12.192 : 6.058;
    const h = c.heightMm / 1000;
    if (
      c.stage === "IN_YARD" &&
      c.blockId &&
      c.bay != null &&
      c.row != null &&
      c.tier != null
    ) {
      const origin = blockOrigin.get(c.blockId);
      if (!origin) continue;
      seenContainers.add(c.containerId);
      const px = origin.x0 + (c.bay - 0.5) * (origin.unitL + GAP_X);
      const pz = origin.z0 + (c.row - 0.5) * (CONT_W + GAP_Z);
      const py = (c.tier - 0.5) * h + 0.1;
      entities.push({
        entityId: c.containerId,
        domainType: "CONTAINER",
        code: c.code,
        pose: [px, py, pz],
        dimensions: [len, h, CONT_W],
        state: c.stage,
        detail: `${c.code} · ${c.block} B${c.bay}-F${c.row}-N${c.tier} · ${(c.grossG / 1000).toLocaleString("pt-BR")} kg${c.blocked ? " · Bloqueado" : ""}`,
        container: c,
      });
    } else if (c.stage === "AT_BERTH" && c.berthId) {
      const bp = berthPos.get(c.berthId);
      if (!bp) continue;
      seenContainers.add(c.containerId);
      entities.push({
        entityId: c.containerId,
        domainType: "CONTAINER",
        code: c.code,
        pose: [bp[0], h / 2 + 0.5, bp[2] + 1.5],
        dimensions: [len, h, CONT_W],
        state: c.stage,
        detail: `${c.code} · No berço pronto para içamento`,
        container: c,
      });
    } else if (c.stage === "ON_VESSEL" && c.callId) {
      const vp = vesselPos.get(c.callId);
      if (!vp) continue;
      seenContainers.add(c.containerId);
      const slot = slots.get(c.callId)! + 0.16;
      const columns = Math.max(
        1,
        Math.floor((hulls.get(c.callId)! * 0.68) / slot),
      );
      const heights = decks.get(c.callId) ?? Array<number>(columns * 3).fill(0);
      decks.set(c.callId, heights);
      const idx = heights.indexOf(Math.min(...heights));
      const offsetX = ((idx % columns) - (columns - 1) / 2) * slot;
      const deckY = vp[1] + 1.6 + heights[idx]! + h / 2;
      heights[idx] = heights[idx]! + h;
      entities.push({
        entityId: c.containerId,
        domainType: "CONTAINER",
        code: c.code,
        pose: [
          vp[0] + offsetX,
          deckY,
          vp[2] + (Math.floor(idx / columns) - 1) * 2.62,
        ],
        dimensions: [len, h, CONT_W],
        state: c.stage,
        detail: `${c.code} · Embarcado no navio`,
        container: c,
      });
    }
  }

  return {
    sceneId: snap.sceneId,
    context: snap.context,
    revision: snap.revision,
    width: Math.max(60, bx, yx, gx + 10),
    depth,
    entities,
    focusTargets,
  };
}
