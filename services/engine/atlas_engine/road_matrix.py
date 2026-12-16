"""Directed synthetic road network. Costs are supplied by the fixture, never by projection."""

from dataclasses import dataclass
from hashlib import sha256
from heapq import heappop, heappush
from time import monotonic_ns
from typing import Annotated, Literal

from pydantic import ConfigDict, Field, model_validator

from .jobs import Strict

Code = Annotated[str, Field(pattern=r"^[A-Za-z0-9_-]{1,64}$")]
type Cost = tuple[int, int]  # seconds, then meters
type Arc = tuple[str, str]


class GraphValue(Strict):
    model_config = ConfigDict(frozen=True)


class Junction(GraphValue):
    code: Code
    lon: float = Field(ge=-180, le=180)
    lat: float = Field(ge=-90, le=90)


class Road(GraphValue):
    source: Code
    target: Code
    meters: int = Field(gt=0, le=10_000_000)
    seconds: int = Field(gt=0, le=604800)


class RoadGraph(GraphValue):
    version: Code
    notice: Literal["Rede sintética — não utilizar para navegação"]
    nodes: tuple[Junction, ...] = Field(min_length=1, max_length=2048)
    roads: tuple[Road, ...] = Field(max_length=8192)

    @model_validator(mode="after")
    def links(self) -> "RoadGraph":
        nodes = {p.code for p in self.nodes}
        if len(nodes) != len(self.nodes):
            raise ValueError("duplicate junction")
        seen: set[Arc] = set()
        for road in self.roads:
            arc = road.source, road.target
            if road.source not in nodes or road.target not in nodes:
                raise ValueError("unknown junction")
            if road.source == road.target or arc in seen:
                raise ValueError("duplicate road or self loop")
            seen.add(arc)
        return self


@dataclass(frozen=True)
class Leg:
    seconds: int
    meters: int
    path: tuple[Junction, ...]


@dataclass(frozen=True)
class _Tree:
    costs: dict[str, Cost]
    previous: dict[str, str]


class RoadMatrix:
    """Cache verified source trees for one graph and one set of closures only."""

    def __init__(self, graph: RoadGraph, closed: frozenset[Arc] = frozenset()):
        self._nodes = {p.code: p for p in graph.nodes}
        edges = {(e.source, e.target): e for e in graph.roads}
        if not closed.issubset(edges):
            raise ValueError("unknown closure")
        self._out: dict[str, list[Road]] = {code: [] for code in self._nodes}
        self._edges = {pair: e for pair, e in edges.items() if pair not in closed}
        for edge in self._edges.values():
            self._out[edge.source].append(edge)
        self._cache: dict[str, _Tree] = {}
        digest = sha256(graph.model_dump_json().encode())
        for source, target in sorted(closed):
            digest.update(f"|{source}>{target}".encode())
        self.input_hash = digest.hexdigest()

    @staticmethod
    def _check_time(deadline: int) -> None:
        if monotonic_ns() >= deadline:
            raise TimeoutError("road matrix time limit")

    def _tree(self, origin: str, deadline: int) -> _Tree:
        self._check_time(deadline)
        if origin in self._cache:
            return self._cache[origin]
        costs = {origin: (0, 0)}
        previous: dict[str, str] = {}
        queue = [(0, 0, origin)]
        while queue:
            self._check_time(deadline)
            seconds, meters, at = heappop(queue)
            if (seconds, meters) != costs[at]:
                continue
            for edge in self._out[at]:
                dest = edge.target
                score = seconds + edge.seconds, meters + edge.meters
                if dest not in costs or score < costs[dest]:
                    costs[dest] = score
                    previous[dest] = at
                    heappush(queue, (*score, dest))
        tree = _Tree(costs, previous)
        self._verify(origin, tree)
        self._check_time(deadline)
        if len(self._cache) >= 128:
            self._cache.pop(next(iter(self._cache)))
        self._cache[origin] = tree
        return tree

    def _verify(self, origin: str, tree: _Tree) -> None:
        # Positive costs: every predecessor must strictly decrease time to the root.
        costs = tree.costs
        if costs.get(origin) != (0, 0) or tree.previous.keys() != costs.keys() - {
            origin
        }:
            raise ValueError("incomplete road tree")
        for dest, parent in tree.previous.items():
            edge = self._edges.get((parent, dest))
            if edge is None or parent not in costs:
                raise ValueError("invalid road predecessor")
            s, m = costs[dest]
            if (s - edge.seconds, m - edge.meters) != costs[parent]:
                raise ValueError("road cost mismatch")
        # No arc from the reachable set may reach an omitted node or improve its label.
        for (a, b), edge in self._edges.items():
            if a in costs:
                s, m = costs[a]
                if b not in costs or costs[b] > (s + edge.seconds, m + edge.meters):
                    raise ValueError("missing or nonminimal road cost")

    def costs(
        self, stops: tuple[str, ...], *, time_limit_ms: int
    ) -> tuple[tuple[Cost | None, ...], ...]:
        """Preserve stop order and duplicates. None means no path, not a timeout."""
        if not 1 <= len(stops) <= 128 or not 1 <= time_limit_ms <= 30_000:
            raise ValueError("invalid matrix limits")
        if any(code not in self._nodes for code in stops):
            raise ValueError("unknown stop")
        deadline = monotonic_ns() + time_limit_ms * 1_000_000
        rows = []
        for source in stops:
            tree = self._tree(source, deadline)
            rows.append(tuple(tree.costs.get(dest) for dest in stops))
        self._check_time(deadline)
        return tuple(rows)

    def leg(self, source: str, target: str, *, time_limit_ms: int) -> Leg | None:
        """Expand only the legs used by a route, with their ordered WGS84 vertices."""
        if not 1 <= time_limit_ms <= 30_000:
            raise ValueError("invalid leg limit")
        if source not in self._nodes or target not in self._nodes:
            raise ValueError("unknown stop")
        deadline = monotonic_ns() + time_limit_ms * 1_000_000
        tree = self._tree(source, deadline)
        if target not in tree.costs:
            return None
        reverse = [self._nodes[target]]
        while reverse[-1].code != source:
            self._check_time(deadline)
            reverse.append(self._nodes[tree.previous[reverse[-1].code]])
        return Leg(*tree.costs[target], tuple(reversed(reverse)))
