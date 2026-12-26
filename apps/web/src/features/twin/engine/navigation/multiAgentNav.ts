export interface NavNode {
  id: string;
  x: number;
  y: number;
  z: number;
  allowedAgents: string[];
  isCharger?: boolean;
}

export interface NavEdge {
  id: string;
  fromNodeId: string;
  toNodeId: string;
  widthM: number;
  maxSpeedMs: number;
  bidirectional: boolean;
  capacity: number;
  blocked?: boolean;
  minAgentWidthM?: number;
}

export interface NavGraph {
  nodes: NavNode[];
  edges: NavEdge[];
}

export type AgentLifecycleState =
  | "idle"
  | "assigned"
  | "en_route"
  | "waiting"
  | "picking"
  | "delivering"
  | "charging"
  | "maintenance"
  | "blocked";

export interface VirtualAgent {
  id: string;
  kind: "AMR" | "AGV" | "FORKLIFT" | "TRUCK";
  state: AgentLifecycleState;
  currentNodeId: string;
  targetNodeId: string | null;
  batteryPct: number;
  capacityKg: number;
  speedMs: number;
  carryingCargoId: string | null;
  priority: number;
  waitTicks: number;
  route: string[];
}

export interface PathResult {
  found: boolean;
  nodeIds: string[];
  edgeIds: string[];
  distanceM: number;
  estimatedTimeS: number;
  reason?: string;
}

export interface ResourceReservation {
  resourceId: string;
  agentId: string;
  startS: number;
  endS: number;
  priority: number;
}

function dist3(a: NavNode, b: NavNode): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

/**
 * Admissible Euclidean A* shortest-path search over directed zone graph (NAV-01, NAV-02).
 * Never teleports or crosses blocked edges; returns explicit { found: false, reason }.
 */
export function findPathAStar(
  graph: NavGraph,
  startId: string,
  goalId: string,
  agentKind: string,
): PathResult {
  const nodeMap = new Map(graph.nodes.map((n) => [n.id, n]));
  const start = nodeMap.get(startId);
  const goal = nodeMap.get(goalId);
  if (!start || !goal) {
    return {
      found: false,
      nodeIds: [],
      edgeIds: [],
      distanceM: 0,
      estimatedTimeS: 0,
      reason: "Nó inicial ou destino ausente no grafo navegável.",
    };
  }
  if (startId === goalId) {
    return {
      found: true,
      nodeIds: [startId],
      edgeIds: [],
      distanceM: 0,
      estimatedTimeS: 0,
    };
  }

  // Build adjacency honoring direction, blocked status, and agent eligibility
  const adj = new Map<
    string,
    Array<{ to: string; edge: NavEdge; dist: number; time: number }>
  >();
  for (const e of graph.edges) {
    if (e.blocked || e.capacity < 1) continue;
    const a = nodeMap.get(e.fromNodeId);
    const b = nodeMap.get(e.toNodeId);
    if (!a || !b) continue;
    if (
      b.allowedAgents.length > 0 &&
      !b.allowedAgents.includes(agentKind) &&
      !b.allowedAgents.includes("ALL")
    ) {
      continue;
    }
    const d = dist3(a, b);
    const t = d / Math.max(0.2, e.maxSpeedMs);
    (
      adj.get(e.fromNodeId) ?? adj.set(e.fromNodeId, []).get(e.fromNodeId)!
    ).push({
      to: e.toNodeId,
      edge: e,
      dist: d,
      time: t,
    });
    if (e.bidirectional) {
      if (
        a.allowedAgents.length === 0 ||
        a.allowedAgents.includes(agentKind) ||
        a.allowedAgents.includes("ALL")
      ) {
        (adj.get(e.toNodeId) ?? adj.set(e.toNodeId, []).get(e.toNodeId)!).push({
          to: e.fromNodeId,
          edge: e,
          dist: d,
          time: t,
        });
      }
    }
  }

  const maxGlobalSpeed = Math.max(
    1,
    ...graph.edges.map((e) => (e.blocked ? 0 : e.maxSpeedMs)),
  );
  const open = new Set<string>([startId]);
  const cameFrom = new Map<
    string,
    { prev: string; edgeId: string; dist: number; time: number }
  >();
  const gScore = new Map<string, number>([[startId, 0]]);
  const fScore = new Map<string, number>([
    [startId, dist3(start, goal) / maxGlobalSpeed],
  ]);

  while (open.size > 0) {
    let cur = "";
    let bestF = Infinity;
    for (const id of open) {
      const f = fScore.get(id) ?? Infinity;
      if (f < bestF) {
        bestF = f;
        cur = id;
      }
    }
    if (cur === goalId) {
      const nodeIds: string[] = [cur];
      const edgeIds: string[] = [];
      let totalDist = 0;
      let totalTime = 0;
      let cursor = cur;
      while (cameFrom.has(cursor)) {
        const step = cameFrom.get(cursor)!;
        nodeIds.push(step.prev);
        edgeIds.push(step.edgeId);
        totalDist += step.dist;
        totalTime += step.time;
        cursor = step.prev;
      }
      nodeIds.reverse();
      edgeIds.reverse();
      return {
        found: true,
        nodeIds,
        edgeIds,
        distanceM: Number(totalDist.toFixed(3)),
        estimatedTimeS: Number(totalTime.toFixed(3)),
      };
    }

    open.delete(cur);
    const curG = gScore.get(cur) ?? Infinity;
    for (const nb of adj.get(cur) ?? []) {
      const tentative = curG + nb.time;
      if (tentative < (gScore.get(nb.to) ?? Infinity)) {
        cameFrom.set(nb.to, {
          prev: cur,
          edgeId: nb.edge.id,
          dist: nb.dist,
          time: nb.time,
        });
        gScore.set(nb.to, tentative);
        const nbNode = nodeMap.get(nb.to)!;
        fScore.set(nb.to, tentative + dist3(nbNode, goal) / maxGlobalSpeed);
        open.add(nb.to);
      }
    }
  }

  return {
    found: false,
    nodeIds: [],
    edgeIds: [],
    distanceM: 0,
    estimatedTimeS: 0,
    reason: `Sem caminho navegável de ${startId} até ${goalId} para ${agentKind} (via bloqueada ou grafo desconectado).`,
  };
}

/**
 * Independent path validator (NAV-02): verifies every hop exists in the graph, is unblocked,
 * respects edge direction, and permits the requested agent type.
 */
export function verifyPath(
  graph: NavGraph,
  nodeIds: string[],
  agentKind: string,
): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (nodeIds.length === 0)
    return { valid: false, errors: ["Percurso vazio."] };
  const nodeMap = new Map(graph.nodes.map((n) => [n.id, n]));
  for (let i = 0; i < nodeIds.length; i++) {
    const n = nodeMap.get(nodeIds[i]!);
    if (!n) {
      errors.push(`Nó inexistente: ${nodeIds[i]}`);
    } else if (
      n.allowedAgents.length > 0 &&
      !n.allowedAgents.includes(agentKind) &&
      !n.allowedAgents.includes("ALL")
    ) {
      errors.push(`Agente ${agentKind} não elegível no nó ${n.id}.`);
    }
  }
  for (let i = 0; i < nodeIds.length - 1; i++) {
    const u = nodeIds[i]!;
    const v = nodeIds[i + 1]!;
    const match = graph.edges.find(
      (e) =>
        !e.blocked &&
        e.capacity >= 1 &&
        ((e.fromNodeId === u && e.toNodeId === v) ||
          (e.bidirectional && e.fromNodeId === v && e.toNodeId === u)),
    );
    if (!match) {
      errors.push(`Salto inválido ou bloqueado entre ${u} -> ${v}.`);
    }
  }
  return { valid: errors.length === 0, errors };
}

/**
 * Spatiotemporal node/edge reservation table + wait-for graph deadlock detector & deterministic resolver (NAV-03).
 */
export class SpatiotemporalReservationTable {
  private readonly reservations: ResourceReservation[] = [];

  public tryReserve(res: ResourceReservation): {
    granted: boolean;
    conflictAgentId?: string;
    earliestFreeS?: number;
  } {
    const sameRes = this.reservations
      .filter(
        (r) => r.resourceId === res.resourceId && r.agentId !== res.agentId,
      )
      .sort((a, b) => a.startS - b.startS);

    for (const other of sameRes) {
      if (res.startS < other.endS && res.endS > other.startS) {
        let free = other.endS;
        const dur = res.endS - res.startS;
        for (const r of sameRes) {
          if (free < r.endS && free + dur > r.startS) free = r.endS;
        }
        return {
          granted: false,
          conflictAgentId: other.agentId,
          earliestFreeS: free,
        };
      }
    }
    this.reservations.push({ ...res });
    return { granted: true };
  }

  public releaseByAgent(agentId: string): void {
    for (let i = this.reservations.length - 1; i >= 0; i--) {
      if (this.reservations[i]!.agentId === agentId) {
        this.reservations.splice(i, 1);
      }
    }
  }

  public list(): ResourceReservation[] {
    return [...this.reservations];
  }
}

/**
 * Detects cycles in a wait-for graph (agentA -> agentB means A waits for resource held by B) (NAV-03).
 */
export function detectWaitForDeadlocks(
  waitForEdges: Array<{ waiter: string; holder: string }>,
): string[][] {
  const adj = new Map<string, string[]>();
  for (const { waiter, holder } of waitForEdges) {
    if (waiter === holder) continue;
    (adj.get(waiter) ?? adj.set(waiter, []).get(waiter)!).push(holder);
  }
  const visited = new Set<string>();
  const stack = new Set<string>();
  const path: string[] = [];
  const cycles: string[][] = [];

  const dfs = (u: string) => {
    visited.add(u);
    stack.add(u);
    path.push(u);
    for (const v of adj.get(u) ?? []) {
      if (!visited.has(v)) {
        dfs(v);
      } else if (stack.has(v)) {
        const idx = path.indexOf(v);
        if (idx >= 0) cycles.push(path.slice(idx));
      }
    }
    path.pop();
    stack.delete(u);
  };

  for (const node of adj.keys()) {
    if (!visited.has(node)) dfs(node);
  }
  return cycles;
}

/**
 * Deterministic deadlock resolution by yielding the lowest-priority agent to a free adjacent siding node (NAV-03).
 */
export function resolveDeadlockByYield(
  graph: NavGraph,
  cycleAgentIds: string[],
  agents: VirtualAgent[],
): {
  resolved: boolean;
  yieldAgentId?: string;
  retreatNodeId?: string;
  reason: string;
} {
  const inCycle = agents
    .filter((a) => cycleAgentIds.includes(a.id))
    .sort((a, b) => a.priority - b.priority || a.id.localeCompare(b.id));
  if (inCycle.length === 0) {
    return { resolved: false, reason: "Nenhum agente encontrado no ciclo." };
  }
  const occupiedNodes = new Set(agents.map((a) => a.currentNodeId));
  for (const victim of inCycle) {
    const otherCycleRouteNodes = new Set(
      inCycle.filter((a) => a.id !== victim.id).flatMap((a) => a.route ?? []),
    );
    const neighbors = graph.edges
      .filter(
        (e) =>
          !e.blocked &&
          (e.fromNodeId === victim.currentNodeId ||
            (e.bidirectional && e.toNodeId === victim.currentNodeId)),
      )
      .map((e) =>
        e.fromNodeId === victim.currentNodeId ? e.toNodeId : e.fromNodeId,
      );
    const freeNeighbors = neighbors.filter((n) => !occupiedNodes.has(n));
    const freeSiding =
      freeNeighbors.find((n) => !otherCycleRouteNodes.has(n)) ??
      freeNeighbors[0];
    if (freeSiding) {
      return {
        resolved: true,
        yieldAgentId: victim.id,
        retreatNodeId: freeSiding,
        reason: `Deadlock resolvido deterministicamente: ${victim.id} recua para nó livre ${freeSiding}.`,
      };
    }
  }
  return {
    resolved: false,
    reason:
      "Todos os nós adjacentes ocupados; bloqueio explícito mantido sem descartar demanda.",
  };
}

/**
 * Simplified synthetic road car-following & intersection signal model (NAV-06, DT-S08).
 * Compares free-flow ETA against congested/signal/lane-closure ETA.
 */
export function evaluateRoadCorridorEta(opts: {
  distanceM: number;
  freeFlowSpeedMs: number;
  vehicleCount: number;
  laneCapacityVehPerKm: number;
  signalRedFraction: number;
  laneClosedDetourM?: number;
}): {
  freeFlowEtaS: number;
  congestedEtaS: number;
  delayS: number;
  avgSpeedMs: number;
  explanation: string;
} {
  const effDist = opts.distanceM + (opts.laneClosedDetourM ?? 0);
  const freeFlowEtaS = opts.distanceM / Math.max(1, opts.freeFlowSpeedMs);
  const densityRatio = Math.min(
    0.92,
    opts.vehicleCount /
      Math.max(1, (effDist / 1000) * opts.laneCapacityVehPerKm),
  );
  // Greenshields-inspired speed drop + signal delay
  const speedFactor = Math.max(
    0.22,
    (1 - 0.65 * densityRatio) * (1 - 0.35 * opts.signalRedFraction),
  );
  const avgSpeedMs = opts.freeFlowSpeedMs * speedFactor;
  const congestedEtaS = effDist / Math.max(0.8, avgSpeedMs);
  const delayS = Math.max(0, congestedEtaS - freeFlowEtaS);
  return {
    freeFlowEtaS: Number(freeFlowEtaS.toFixed(1)),
    congestedEtaS: Number(congestedEtaS.toFixed(1)),
    delayS: Number(delayS.toFixed(1)),
    avgSpeedMs: Number(avgSpeedMs.toFixed(2)),
    explanation:
      opts.laneClosedDetourM && opts.laneClosedDetourM > 0
        ? `Desvio de +${(opts.laneClosedDetourM / 1000).toFixed(1)} km + fila (${opts.vehicleCount} veículos) + semáforo`
        : `Fluxo com ${opts.vehicleCount} veículos e retenção semafórica (${Math.round(opts.signalRedFraction * 100)}%)`,
  };
}

/**
 * Logical 1,000-agent batch simulation benchmark (NAV-08, PERF3D-03, PERF3D-12).
 * Runs purely in L1 logical state without creating 1,000 WebGL rigs or Rapier dynamic bodies.
 */
export function runLogicalAgentBatch(
  agentCount = 1000,
  horizonHours = 24,
  seed = 42,
): {
  agentCount: number;
  horizonHours: number;
  completedMissions: number;
  chargingStops: number;
  deadlocksResolved: number;
  starvationDetected: number;
  eventsGenerated: number;
  durationMs: number;
  eventHash: string;
} {
  const t0 = performance.now();
  // Deterministic LCG PRNG
  let s = seed >>> 0;
  const nextRand = () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 0x100000000;
  };

  const batteries = new Float32Array(agentCount);
  const waitTicks = new Uint16Array(agentCount);
  for (let i = 0; i < agentCount; i++) {
    batteries[i] = 45 + nextRand() * 55;
  }

  const ticks = horizonHours * 4; // 15-min logical steps
  let completedMissions = 0;
  let chargingStops = 0;
  let deadlocksResolved = 0;
  let eventsGenerated = 0;
  let checksum = 2166136261 >>> 0;

  const mixHash = (val: number) => {
    checksum ^= val & 0xff;
    checksum = Math.imul(checksum, 16777619) >>> 0;
  };

  for (let tick = 0; tick < ticks; tick++) {
    let aisleLoad = 0;
    for (let i = 0; i < agentCount; i++) {
      if (batteries[i]! < 20) {
        batteries[i] = Math.min(100, batteries[i]! + 32);
        chargingStops += 1;
        eventsGenerated += 1;
        waitTicks[i] = 0;
        continue;
      }
      const r = nextRand();
      if (r < 0.04 && aisleLoad > agentCount * 0.25) {
        waitTicks[i] = (waitTicks[i] ?? 0) + 1;
        if (waitTicks[i]! >= 3) {
          deadlocksResolved += 1;
          waitTicks[i] = 0;
          eventsGenerated += 1;
        }
      } else {
        aisleLoad += 1;
        batteries[i] = Math.max(5, batteries[i]! - (2.8 + r * 2.2));
        completedMissions += 1;
        eventsGenerated += 1;
        waitTicks[i] = 0;
      }
    }
    mixHash(completedMissions + tick);
  }

  let starvationDetected = 0;
  for (let i = 0; i < agentCount; i++) {
    if (waitTicks[i]! > 6) starvationDetected += 1;
  }

  return {
    agentCount,
    horizonHours,
    completedMissions,
    chargingStops,
    deadlocksResolved,
    starvationDetected,
    eventsGenerated,
    durationMs: Number((performance.now() - t0).toFixed(2)),
    eventHash: checksum.toString(16).padStart(8, "0"),
  };
}
