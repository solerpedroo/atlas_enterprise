"""Physical aisle graph in mm. A task is an indivisible portion of a reservation."""

from typing import Annotated, Literal

from pydantic import Field, model_validator

from .jobs import Strict

Key = Annotated[str, Field(pattern=r"^[a-zA-Z0-9_-]{1,64}$")]
Coord = Annotated[int, Field(ge=0, le=200000)]
Amount = Annotated[int, Field(ge=1, le=9_000_000_000_000_000)]
Index = Annotated[int, Field(ge=0, le=2047)]


class Aisle(Strict):
    x: Coord
    z: Coord
    right: Coord
    front: Coord


class Node(Strict):
    x: Coord
    z: Coord


class Edge(Strict):
    a: Index
    b: Index
    aisle: Index


class Pick(Strict):
    id: Key
    node: Index
    massG: Amount
    volumeMm3: Amount


class PickInput(Strict):
    aisles: list[Aisle] = Field(min_length=1, max_length=512)
    nodes: list[Node] = Field(min_length=1, max_length=2048)
    edges: list[Edge] = Field(max_length=4096)
    depot: Index
    tasks: list[Pick] = Field(min_length=1, max_length=128)
    maxMassG: Amount
    maxVolumeMm3: Amount
    seed: int = Field(ge=0, le=999999999)
    timeLimitMs: int = Field(ge=1, le=30000)

    @model_validator(mode="after")
    def geometry(self) -> "PickInput":
        for rect in self.aisles:
            if rect.right <= rect.x or rect.front <= rect.z:
                raise ValueError("empty aisle")
        if len(set((p.x, p.z) for p in self.nodes)) != len(self.nodes):
            raise ValueError("duplicate coordinates")
        if len({t.id for t in self.tasks}) != len(self.tasks):
            raise ValueError("duplicate pick")
        size = len(self.nodes)
        if self.depot >= size or any(t.node >= size for t in self.tasks):
            raise ValueError("missing stop")
        seen: set[tuple[int, int]] = set()
        for link in self.edges:
            if max(link.a, link.b) >= size or link.aisle >= len(self.aisles):
                raise ValueError("missing reference")
            pair = (min(link.a, link.b), max(link.a, link.b))
            if link.a == link.b or pair in seen:
                raise ValueError("duplicate or empty edge")
            seen.add(pair)
            a, b = self.nodes[link.a], self.nodes[link.b]
            aisle = self.aisles[link.aisle]
            if (a.x != b.x and a.z != b.z) or not all(
                aisle.x <= p.x <= aisle.right and aisle.z <= p.z <= aisle.front
                for p in (a, b)
            ):
                raise ValueError("edge leaves its aisle")
        for p in self.nodes:
            if not any(
                r.x <= p.x <= r.right and r.z <= p.z <= r.front for r in self.aisles
            ):
                raise ValueError("node outside aisles")
        return self


class Tour(Strict):
    tasks: list[Key] = Field(min_length=1, max_length=128)
    path: list[Index] = Field(min_length=1, max_length=264192)
    distanceMm: int = Field(ge=0)
    massG: Amount
    volumeMm3: Amount


class Omission(Strict):
    task: Key
    reason: Literal["CAPACITY", "UNREACHABLE"]


class PickPlan(Strict):
    tours: list[Tour] = Field(max_length=128)
    omitted: list[Omission] = Field(max_length=128)
    distanceMm: int = Field(ge=0)


class PickResult(Strict):
    algorithmId: Literal["ALG-06"] = "ALG-06"
    version: Literal["1.0"] = "1.0"
    inputHash: str = Field(pattern=r"^[a-f0-9]{64}$")
    seed: int
    timeLimitMs: int
    status: Literal["FEASIBLE", "PARTIAL", "UNKNOWN"]
    termination: Literal["COMPLETED", "TIME_LIMIT", "PATH_LIMIT"]
    selected: Literal["REGISTRATION", "NEAREST", "NONE"]
    baseline: PickPlan | None
    proposal: PickPlan | None
    checks: list[str]
