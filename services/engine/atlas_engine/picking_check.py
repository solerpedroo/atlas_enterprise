"""Verify the submitted walk from the input rectangles, edges and loads."""

from .picking import PickInput, PickPlan


def verify_picks(data: PickInput, plan: PickPlan) -> tuple[int, int, int]:
    links: dict[int, set[int]] = {i: set() for i in range(len(data.nodes))}
    for e in data.edges:
        links[e.a].add(e.b)
        links[e.b].add(e.a)
    reachable = {data.depot}
    queue = [data.depot]
    while queue:
        for to in links[queue.pop()]:
            if to not in reachable:
                reachable.add(to)
                queue.append(to)
    pending = {t.id: t for t in data.tasks}
    total = 0
    for tour in plan.tours:
        if tour.path[0] != data.depot or tour.path[-1] != data.depot:
            raise ValueError("route must return to depot")
        distance = 0
        for u, v in zip(tour.path, tour.path[1:]):
            if v not in links.get(u, set()):
                raise ValueError("off graph")
            a, b = data.nodes[u], data.nodes[v]
            distance += abs(a.x - b.x) + abs(a.z - b.z)
        index = mass = volume = 0
        for key in tour.tasks:
            task = pending.pop(key, None)
            if task is None:
                raise ValueError("duplicate or unknown pick")
            while index < len(tour.path) and tour.path[index] != task.node:
                index += 1
            if index >= len(tour.path):
                raise ValueError("stop order")
            mass += task.massG
            volume += task.volumeMm3
        if mass > data.maxMassG or volume > data.maxVolumeMm3:
            raise ValueError("over capacity")
        if (mass, volume, distance) != (tour.massG, tour.volumeMm3, tour.distanceMm):
            raise ValueError("invalid tour metrics")
        total += distance
    for missing in plan.omitted:
        task = pending.pop(missing.task, None)
        if task is None:
            raise ValueError("duplicate omission")
        too_big = task.massG > data.maxMassG or task.volumeMm3 > data.maxVolumeMm3
        if (
            missing.reason == "CAPACITY"
            and not too_big
            or missing.reason == "UNREACHABLE"
            and task.node in reachable
        ):
            raise ValueError("unsupported omission")
    if pending or total != plan.distanceMm:
        raise ValueError("missing task or objective mismatch")
    return len(plan.omitted), len(plan.tours), total
