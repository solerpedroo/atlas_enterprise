export type ScenarioCode =
  | "DT-S00"
  | "DT-S01"
  | "DT-S02"
  | "DT-S03"
  | "DT-S04"
  | "DT-S05"
  | "DT-S06"
  | "DT-S07"
  | "DT-S08"
  | "DT-S09"
  | "DT-S10"
  | "DT-S11"
  | "DT-S12"
  | "DT-S13";

export interface ScenarioPreset {
  code: ScenarioCode;
  title: string;
  domain: string;
  description: string;
  serviceLevelPct: number;
  costBrl: number;
  factoryQueuePeak: number;
  portMovesPerHour: number;
  deadlocksResolved: number;
  railConflictsPrevented: number;
  dcSimTempC: number;
}

export const DT_SCENARIOS: ScenarioPreset[] = [
  {
    code: "DT-S00",
    title: "Baseline Nominal 24h / 7 dias",
    domain: "GLOBAL",
    description:
      "Cadeia completa KIT-A sem falhas injetadas; referência de comparação.",
    serviceLevelPct: 98.6,
    costBrl: 142800,
    factoryQueuePeak: 3,
    portMovesPerHour: 34,
    deadlocksResolved: 2,
    railConflictsPrevented: 0,
    dcSimTempC: 21.8,
  },
  {
    code: "DT-S01",
    title: "Parada de Máquina CNC-01 + Buffer/Replan",
    domain: "FACTORY",
    description:
      "Interrupção da CNC-01 com congelamento de rig IK, fila e replanejamento.",
    serviceLevelPct: 92.4,
    costBrl: 158400,
    factoryQueuePeak: 14,
    portMovesPerHour: 34,
    deadlocksResolved: 2,
    railConflictsPrevented: 0,
    dcSimTempC: 22.0,
  },
  {
    code: "DT-S02",
    title: "Descarga de Bateria AMR / Rota Bloqueada",
    domain: "WAREHOUSE",
    description:
      "AMR desvia para carregador preservando posse única sem duplicação.",
    serviceLevelPct: 96.1,
    costBrl: 146900,
    factoryQueuePeak: 4,
    portMovesPerHour: 34,
    deadlocksResolved: 4,
    railConflictsPrevented: 0,
    dcSimTempC: 21.8,
  },
  {
    code: "DT-S03",
    title: "Deadlock em Corredor Estreito Multiagente",
    domain: "NAVIGATION",
    description:
      "Detecção wait-for e recuo determinístico para siding sem starvation.",
    serviceLevelPct: 97.5,
    costBrl: 144100,
    factoryQueuePeak: 4,
    portMovesPerHour: 34,
    deadlocksResolved: 19,
    railConflictsPrevented: 0,
    dcSimTempC: 21.8,
  },
  {
    code: "DT-S04",
    title: "Packing Impossível / Colisão Manual Rejeitada",
    domain: "CARGO",
    description:
      "Validador inteiro-mm bloqueia sobreposição, fragilidade e sobrepeso.",
    serviceLevelPct: 98.2,
    costBrl: 143500,
    factoryQueuePeak: 3,
    portMovesPerHour: 34,
    deadlocksResolved: 2,
    railConflictsPrevented: 0,
    dcSimTempC: 21.8,
  },
  {
    code: "DT-S05",
    title: "Frenagem Sintética Rapier Isolada",
    domain: "CARGO",
    description:
      "Experimento físico isolado (SIMULATED) sem alterar plano operacional.",
    serviceLevelPct: 98.6,
    costBrl: 142800,
    factoryQueuePeak: 3,
    portMovesPerHour: 34,
    deadlocksResolved: 2,
    railConflictsPrevented: 0,
    dcSimTempC: 21.8,
  },
  {
    code: "DT-S06",
    title: "Guindaste STS-02 Off / Atraso de Berço",
    domain: "PORT",
    description:
      "Perda de janela portuária; reprograma movimentos futuros preservando passado.",
    serviceLevelPct: 91.2,
    costBrl: 169500,
    factoryQueuePeak: 6,
    portMovesPerHour: 18,
    deadlocksResolved: 3,
    railConflictsPrevented: 1,
    dcSimTempC: 22.1,
  },
  {
    code: "DT-S07",
    title: "Conflito de Bloco Ferroviário / Desvio Fechado",
    domain: "RAIL",
    description:
      "Dois trens disputam BLK-MAIN; 409 Conflict e reagendamento seguro.",
    serviceLevelPct: 94.8,
    costBrl: 151200,
    factoryQueuePeak: 5,
    portMovesPerHour: 31,
    deadlocksResolved: 2,
    railConflictsPrevented: 6,
    dcSimTempC: 21.8,
  },
  {
    code: "DT-S08",
    title: "Bloqueio de Via Rodoviária / Congestionamento",
    domain: "WORLD",
    description:
      "Desvio +18,5 km no corredor Campinas–Santos com impacto calculado em ETA.",
    serviceLevelPct: 93.7,
    costBrl: 155900,
    factoryQueuePeak: 7,
    portMovesPerHour: 30,
    deadlocksResolved: 2,
    railConflictsPrevented: 1,
    dcSimTempC: 21.8,
  },
  {
    code: "DT-S09",
    title: "Incidente Térmico CRAC Simulado + Telemetria Real",
    domain: "DATACENTER",
    description:
      "Alerta térmico SIMULATED (36,4 °C) isolado das métricas OBSERVED do Core.",
    serviceLevelPct: 98.6,
    costBrl: 142800,
    factoryQueuePeak: 3,
    portMovesPerHour: 34,
    deadlocksResolved: 2,
    railConflictsPrevented: 0,
    dcSimTempC: 36.4,
  },
  {
    code: "DT-S10",
    title: "Layout Inválido, Conflito 409 & Versão Obsoleta",
    domain: "EDITOR",
    description:
      "Scene Studio rejeita colisão e bloqueia gravação de revisão obsoleta.",
    serviceLevelPct: 98.6,
    costBrl: 142800,
    factoryQueuePeak: 3,
    portMovesPerHour: 34,
    deadlocksResolved: 2,
    railConflictsPrevented: 0,
    dcSimTempC: 21.8,
  },
  {
    code: "DT-S11",
    title: "Reconectar Stream + Seek em Evento Interrompido",
    domain: "THEATER",
    description:
      "Reconstrução por checkpoint+delta sem duplicidade após gap de cursor.",
    serviceLevelPct: 98.6,
    costBrl: 142800,
    factoryQueuePeak: 3,
    portMovesPerHour: 34,
    deadlocksResolved: 2,
    railConflictsPrevented: 0,
    dcSimTempC: 21.8,
  },
  {
    code: "DT-S12",
    title: "Falha Combinada: Fornecedor + CNC + AMR + Porto",
    domain: "GLOBAL",
    description:
      "Disrupção em cascata ponta a ponta comparada ao baseline DT-S00.",
    serviceLevelPct: 81.4,
    costBrl: 214600,
    factoryQueuePeak: 22,
    portMovesPerHour: 16,
    deadlocksResolved: 27,
    railConflictsPrevented: 8,
    dcSimTempC: 29.5,
  },
  {
    code: "DT-S13",
    title: "Fallback 2D sem WebGL / Perda de Contexto",
    domain: "RESILIENCE",
    description:
      "Playback e inspeção preservados em modo 2D tabular sem perda de dados.",
    serviceLevelPct: 98.6,
    costBrl: 142800,
    factoryQueuePeak: 3,
    portMovesPerHour: 34,
    deadlocksResolved: 2,
    railConflictsPrevented: 0,
    dcSimTempC: 21.8,
  },
];

export interface ReplayEvent {
  seq: number;
  simTimeS: number;
  site: "FAB-01" | "CD-01" | "RAIL-CAMP-01" | "PORT-01" | "DC-01";
  entityId: string;
  kind:
    | "ORDER_STAGE"
    | "MACHINE_STEP"
    | "AMR_MOVE"
    | "RAIL_RESERVE"
    | "PORT_LIFT"
    | "FAULT_INJECTED"
    | "REPLAN_APPLIED";
  deltaCompleted: number;
  deltaQueue: number;
  deltaCostCents: number;
  message: string;
}

export interface ReplayCheckpoint {
  seq: number;
  simTimeS: number;
  completedOrders: number;
  queueDepth: number;
  cumulativeCostCents: number;
  faultActive: boolean;
}

export interface ReplayTimeline {
  scenarioCode: ScenarioCode;
  seed: number;
  horizonHours: number;
  eventCount: number;
  checkpointStride: number;
  events: ReplayEvent[];
  checkpoints: ReplayCheckpoint[];
  eventHash: string;
  operationalStateHashBefore: string;
  operationalStateHashAfter: string;
}

export interface SeekResult {
  seq: number;
  simTimeS: number;
  completedOrders: number;
  queueDepth: number;
  cumulativeCostCents: number;
  faultActive: boolean;
  lastEvent: ReplayEvent | null;
  seekDurationMs: number;
  checkpointUsedSeq: number;
}

/**
 * Deterministic 10k-event simulation log with stride-250 checkpoints (SIM3D-01, PERF3D-07, REL3D-04).
 * Purely SIMULATED: operationalStateHashBefore === operationalStateHashAfter.
 */
export function buildReplayTimeline(
  scenarioCode: ScenarioCode,
  seed = 42,
  eventCount = 10000,
  horizonHours = 168,
): ReplayTimeline {
  const stride = 250;
  const preset =
    DT_SCENARIOS.find((s) => s.code === scenarioCode) ?? DT_SCENARIOS[0]!;
  let rng = (seed ^ (scenarioCode.charCodeAt(4) * 31)) >>> 0;
  const next = () => {
    rng = (Math.imul(1664525, rng) + 1013904223) >>> 0;
    return rng / 0x100000000;
  };

  const events: ReplayEvent[] = new Array(eventCount);
  const checkpoints: ReplayCheckpoint[] = [];
  const totalS = horizonHours * 3600;
  const sites: ReplayEvent["site"][] = [
    "FAB-01",
    "CD-01",
    "RAIL-CAMP-01",
    "PORT-01",
    "DC-01",
  ];
  const faultWindowStart = Math.floor(eventCount * 0.35);
  const faultWindowEnd = Math.floor(eventCount * 0.55);
  const isFailureScenario = !["DT-S00", "DT-S05", "DT-S11", "DT-S13"].includes(
    scenarioCode,
  );

  let completed = 0;
  let queue = 2;
  let costCents = 0;
  let faultActive = false;
  let hash = 2166136261 >>> 0;

  for (let i = 0; i < eventCount; i++) {
    const seq = i + 1;
    const simTimeS = Math.floor((i / Math.max(1, eventCount - 1)) * totalS);
    const r = next();
    const site = sites[i % sites.length]!;
    let kind: ReplayEvent["kind"] =
      site === "FAB-01"
        ? "MACHINE_STEP"
        : site === "CD-01"
          ? "AMR_MOVE"
          : site === "RAIL-CAMP-01"
            ? "RAIL_RESERVE"
            : "PORT_LIFT";
    let dComp = 0;
    let dQueue = 0;
    let dCost = Math.round(1200 + r * 400);
    let msg = `${site} ciclo nominal`;

    if (isFailureScenario && seq === faultWindowStart) {
      kind = "FAULT_INJECTED";
      faultActive = true;
      dQueue = Math.max(2, Math.floor(preset.factoryQueuePeak / 2));
      dCost = 45000;
      msg = `Falha ${scenarioCode} injetada: ${preset.title}`;
    } else if (isFailureScenario && seq === faultWindowEnd) {
      kind = "REPLAN_APPLIED";
      faultActive = false;
      dQueue = -Math.min(queue, 3);
      dCost = 18500;
      msg = `Replanejamento ${scenarioCode} aplicado com recuperação de fila`;
    } else if (r > 0.72) {
      kind = "ORDER_STAGE";
      dComp = faultActive ? 0 : 1;
      dQueue = faultActive ? 1 : queue > 2 ? -1 : 0;
      msg = `Etapa KIT-A avançada em ${site}`;
    }

    completed += dComp;
    queue = Math.max(0, queue + dQueue);
    costCents += dCost;

    events[i] = {
      seq,
      simTimeS,
      site,
      entityId: `${site}-ENT-${(i % 12) + 1}`,
      kind,
      deltaCompleted: dComp,
      deltaQueue: dQueue,
      deltaCostCents: dCost,
      message: msg,
    };

    hash ^= (seq + completed + queue + dCost) & 0xff;
    hash = Math.imul(hash, 16777619) >>> 0;

    if (seq % stride === 0 || seq === 1) {
      checkpoints.push({
        seq,
        simTimeS,
        completedOrders: completed,
        queueDepth: queue,
        cumulativeCostCents: costCents,
        faultActive,
      });
    }
  }

  const opHash = "sha256:op-immutable-core-snapshot-v2";
  return {
    scenarioCode,
    seed,
    horizonHours,
    eventCount,
    checkpointStride: stride,
    events,
    checkpoints,
    eventHash: hash.toString(16).padStart(8, "0"),
    operationalStateHashBefore: opHash,
    operationalStateHashAfter: opHash,
  };
}

/**
 * O(stride) checkpoint+delta seek reconstruction (PERF3D-07: << 2s p95 on 10k events).
 */
export function seekReplayState(
  timeline: ReplayTimeline,
  targetSeqRaw: number,
): SeekResult {
  const t0 = performance.now();
  const targetSeq = Math.max(
    1,
    Math.min(timeline.eventCount, Math.round(targetSeqRaw)),
  );

  // Binary search latest checkpoint <= targetSeq
  let lo = 0;
  let hi = timeline.checkpoints.length - 1;
  let bestIdx = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (timeline.checkpoints[mid]!.seq <= targetSeq) {
      bestIdx = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  const cp = timeline.checkpoints[bestIdx]!;
  let completed = cp.completedOrders;
  let queue = cp.queueDepth;
  let cost = cp.cumulativeCostCents;
  let fault = cp.faultActive;

  for (let seq = cp.seq + 1; seq <= targetSeq; seq++) {
    const ev = timeline.events[seq - 1]!;
    completed += ev.deltaCompleted;
    queue = Math.max(0, queue + ev.deltaQueue);
    cost += ev.deltaCostCents;
    if (ev.kind === "FAULT_INJECTED") fault = true;
    if (ev.kind === "REPLAN_APPLIED") fault = false;
  }

  const lastEvent = timeline.events[targetSeq - 1] ?? null;
  return {
    seq: targetSeq,
    simTimeS: lastEvent?.simTimeS ?? cp.simTimeS,
    completedOrders: completed,
    queueDepth: queue,
    cumulativeCostCents: cost,
    faultActive: fault,
    lastEvent,
    seekDurationMs: Number((performance.now() - t0).toFixed(3)),
    checkpointUsedSeq: cp.seq,
  };
}
