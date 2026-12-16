"""Bounded shortest paths and capacity-constrained tours with a registration baseline."""

from hashlib import sha256
from heapq import heappop, heappush
from time import monotonic_ns
from typing import Literal

from .picking import Omission, Pick, PickInput, PickPlan, PickResult, Tour
from .picking_check import verify_picks


class PathLimit(Exception):
    """A large route would exceed the response size budget."""


class Paths:
    def __init__(self, data: PickInput, deadline: int):
        self.deadline = deadline
        self.graph: list[list[tuple[int, int]]] = [[] for _ in data.nodes]
        for edge in data.edges:
            a, b = data.nodes[edge.a], data.nodes[edge.b]
            length = abs(a.x - b.x) + abs(a.z - b.z)
            self.graph[edge.a].append((edge.b, length))
            self.graph[edge.b].append((edge.a, length))
        self.cache: dict[int, tuple[dict[int, int], dict[int, int]]] = {}

    def check_time(self) -> None:
        if monotonic_ns() >= self.deadline:
            raise TimeoutError

    def tree(self, start: int) -> tuple[dict[int, int], dict[int, int]]:
        self.check_time()
        if start in self.cache:
            return self.cache[start]
        queue = [(0, start)]
        dist = {start: 0}
        previous: dict[int, int] = {}
        while queue:
            self.check_time()
            length, at = heappop(queue)
            if dist[at] != length:
                continue
            for target, cost in self.graph[at]:
                candidate = length + cost
                if target not in dist or candidate < dist[target]:
                    dist[target] = candidate
                    previous[target] = at
                    heappush(queue, (candidate, target))
        self.cache[start] = (dist, previous)
        return dist, previous

    def append(self, path: list[int], target: int) -> int:
        at = path[-1]
        distances, previous = self.tree(at)
        segment = []
        node = target
        while node != at:
            segment.append(node)
            node = previous[node]
        path.extend(reversed(segment))
        return distances[target]


def construct(data: PickInput, paths: Paths, nearest: bool) -> PickPlan:
    initial = paths.tree(data.depot)[0]
    pending: list[Pick] = []
    omissions: list[Omission] = []
    for t in data.tasks:
        if t.massG > data.maxMassG or t.volumeMm3 > data.maxVolumeMm3:
            omissions.append(Omission(task=t.id, reason="CAPACITY"))
        elif t.node not in initial:
            omissions.append(Omission(task=t.id, reason="UNREACHABLE"))
        else:
            pending.append(t)
    tours = []
    points = 0
    while pending:
        path = [data.depot]
        picks: list[str] = []
        mass = volume = distance = 0
        while pending:
            distances = paths.tree(path[-1])[0]

            def fits(t: Pick) -> bool:
                return (
                    t.massG + mass <= data.maxMassG
                    and t.volumeMm3 + volume <= data.maxVolumeMm3
                )

            if nearest:
                selected = min(
                    (p for p in pending if fits(p)),
                    key=lambda p: distances[p.node],
                    default=None,
                )
            else:
                selected = pending[0] if fits(pending[0]) else None
            if selected is None:
                break
            pending.remove(selected)
            distance += paths.append(path, selected.node)
            mass += selected.massG
            volume += selected.volumeMm3
            picks.append(selected.id)
        distance += paths.append(path, data.depot)
        points += len(path)
        if points > 30000:
            raise PathLimit
        tours.append(
            Tour(
                path=path,
                tasks=picks,
                distanceMm=distance,
                massG=mass,
                volumeMm3=volume,
            )
        )
    return PickPlan(
        tours=tours, omitted=omissions, distanceMm=sum(t.distanceMm for t in tours)
    )


def picking(body: bytes) -> PickResult:
    if len(body) > 1048576:
        raise ValueError("input limit")
    start = monotonic_ns()
    data = PickInput.model_validate_json(body)
    paths = Paths(data, start + data.timeLimitMs * 1_000_000)
    baseline = None
    proposal = None
    chosen: Literal["REGISTRATION", "NEAREST", "NONE"] = "NONE"
    end: Literal["COMPLETED", "TIME_LIMIT", "PATH_LIMIT"] = "COMPLETED"
    try:
        first = construct(data, paths, False)
        bound = verify_picks(data, first)
        baseline = proposal = first
        chosen = "REGISTRATION"
        paths.check_time()
        trial = construct(data, paths, True)
        if verify_picks(data, trial) < bound:
            chosen = "NEAREST"
            proposal = trial
        paths.check_time()
    except TimeoutError:
        end = "TIME_LIMIT"
    except PathLimit:
        end = "PATH_LIMIT"
    return PickResult(
        inputHash=sha256(body).hexdigest(),
        seed=data.seed,
        timeLimitMs=data.timeLimitMs,
        status="UNKNOWN"
        if proposal is None
        else "PARTIAL"
        if proposal.omitted
        else "FEASIBLE",
        termination=end,
        selected=chosen,
        baseline=baseline,
        proposal=proposal,
        checks=[
            "CONSERVATION",
            "AISLE_GRAPH",
            "DEPOT_RETURN",
            "STOP_ORDER",
            "MASS",
            "VOLUME",
            "DISTANCE",
            "OMISSIONS",
        ]
        if proposal
        else [],
    )
