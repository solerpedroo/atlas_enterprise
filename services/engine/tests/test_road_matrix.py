import json
from pathlib import Path

import pytest
from hypothesis import given, seed, settings
from hypothesis import strategies as st
from pydantic import ValidationError

from atlas_engine.road_matrix import RoadGraph, RoadMatrix

MICRO = Path(__file__).resolve().parents[3] / "data/road-graph/micro.json"
GRAPH = RoadGraph.model_validate_json(MICRO.read_bytes())
STOPS = ("FAB-01", "CD-01", "DEST-01", "PORT-01")


def test_geography_costs_and_asymmetry() -> None:
    matrix = RoadMatrix(GRAPH)
    costs = matrix.costs(STOPS, time_limit_ms=100)
    assert costs[0][1] == (2400, 12800)
    assert costs[1][0] == (2200, 12800)
    assert costs[1][2] == (3600, 30400)
    assert costs[1][3] == (12600, 148000)
    leg = matrix.leg("FAB-01", "DEST-01", time_limit_ms=100)
    assert leg and (leg.seconds, leg.meters) == costs[0][2] == (2900, 26600)
    assert [p.code for p in leg.path] == ["FAB-01", "J1", "J3", "DEST-01"]
    assert (leg.path[0].lon, leg.path[0].lat) == (-47.08, -22.91)
    assert matrix.costs(("J1", "J1"), time_limit_ms=100) == (((0, 0), (0, 0)),) * 2


def test_closures_affect_only_one_direction_and_one_snapshot() -> None:
    normal = RoadMatrix(GRAPH)
    detour = RoadMatrix(GRAPH, frozenset({("J2", "J1")}))
    isolated = RoadMatrix(GRAPH, frozenset({("J5", "PORT-01")}))
    assert len({normal.input_hash, detour.input_hash, isolated.input_hash}) == 3
    assert detour.costs(STOPS, time_limit_ms=100)[1][2] == (3800, 30700)
    assert isolated.leg("FAB-01", "PORT-01", time_limit_ms=100) is None
    assert isolated.costs(STOPS, time_limit_ms=100)[0][3] is None
    assert isolated.costs(STOPS, time_limit_ms=100)[3][0] is not None
    assert normal.costs(STOPS, time_limit_ms=100)[1][2] == (3600, 30400)


@pytest.mark.parametrize(
    "bad",
    [
        {"target": "missing"},
        {"seconds": 0},
        {"meters": -1},
        {"seconds": "60"},
        {"source": "J1"},
        {"target": "J1", "source": "J2"},
        {"speed": 100},
    ],
)
def test_reject_invalid_graph(bad: dict[str, object]) -> None:
    raw = json.loads(MICRO.read_bytes())
    raw["roads"][0].update(bad)
    with pytest.raises(ValidationError):
        RoadGraph.model_validate_json(json.dumps(raw))


def test_reject_bad_queries_and_distinguish_timeout(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    matrix = RoadMatrix(GRAPH)
    with pytest.raises(ValueError):
        RoadMatrix(GRAPH, frozenset({("FAB-01", "PORT-01")}))
    for stops in [(), ("missing",), STOPS * 33]:
        with pytest.raises(ValueError):
            matrix.costs(stops, time_limit_ms=100)
    ticks = iter([0, 0, 2_000_000])
    monkeypatch.setattr("atlas_engine.road_matrix.monotonic_ns", lambda: next(ticks))
    with pytest.raises(TimeoutError):
        matrix.costs(STOPS, time_limit_ms=1)


@seed(42)
@settings(max_examples=75)
@given(st.sets(st.integers(0, len(GRAPH.roads) - 1)))
def test_against_floyd_warshall(blocked: set[int]) -> None:
    closed = frozenset((GRAPH.roads[i].source, GRAPH.roads[i].target) for i in blocked)
    stops = tuple(n.code for n in GRAPH.nodes)
    provider = RoadMatrix(GRAPH, closed)
    actual = provider.costs(stops, time_limit_ms=500)
    best = {(s, s): (0, 0) for s in stops}
    for index, edge in enumerate(GRAPH.roads):
        if index not in blocked:
            best[edge.source, edge.target] = edge.seconds, edge.meters
    for k in stops:
        for i in stops:
            for j in stops:
                if (i, k) in best and (k, j) in best:
                    a, b = best[i, k]
                    c, d = best[k, j]
                    best[i, j] = min(best.get((i, j), (a + c, b + d)), (a + c, b + d))
    assert actual == tuple(tuple(best.get((a, b)) for b in stops) for a in stops)
