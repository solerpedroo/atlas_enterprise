"""ALG-05 packing: first-fit baseline and extreme-point heuristics with independent checks."""

from hashlib import sha256
from time import monotonic_ns
from typing import Literal

from .cargo import (
    Box,
    CargoInput,
    CargoPlan,
    CargoResult,
    Center,
    Item,
    Method,
    Objective,
    Omission,
    Placement,
    Reason,
    Rotation,
)
from .cargo_check import allowed, collides, size, support_area, verify_cargo


def _deadline(data: CargoInput, start: int) -> int:
    return start + data.timeLimitMs * 1_000_000


def _check(deadline: int) -> None:
    if monotonic_ns() >= deadline:
        raise TimeoutError


def _rotations(item: Item) -> list[Rotation]:
    order: list[Rotation] = ["XYZ", "ZYX", "XZY", "YXZ", "YZX", "ZXY"]
    unique: dict[tuple[int, int, int], Rotation] = {}
    for r in order:
        if allowed(item, r):
            unique.setdefault(size(item, r), r)
    return list(unique.values())


def _omit(item: Item, reason: Reason) -> Omission:
    return Omission(id=item.id, reason=reason)


def _precheck(data: CargoInput, item: Item) -> Reason | None:
    if item.temperature != data.vehicle.temperature:
        return "TEMPERATURE"
    if item.grossG > data.vehicle.payloadG:
        return "MASS_LIMIT"
    if not _rotations(item):
        return "ORIENTATION"
    vehicle = data.vehicle
    if not any(
        w <= vehicle.widthMm and h <= vehicle.heightMm and d <= vehicle.depthMm
        for r in _rotations(item)
        for w, h, d in [size(item, r)]
    ):
        return "DIMENSIONS"
    door = data.door
    if door and data.requireAccess:
        fits_door = False
        for rotation in _rotations(item):
            w, h, _ = size(item, rotation)
            if w <= door.widthMm and h <= door.heightMm:
                fits_door = True
                break
        if not fits_door:
            return "DOOR"
    return None


def _points(
    data: CargoInput, load: list[Placement], width: int, height: int, depth: int
) -> list[tuple[int, int, int]]:
    x0 = data.door.x if data.requireAccess and data.door else 0
    back = data.vehicle.depthMm - depth
    points = {(x0, 0, back), (x0, 0, 0)}
    for zone in data.zones:
        points.add((x0, 0, zone.endMm - depth))
    for b in [*data.obstacles, *load]:
        for z in (b.z, b.z + b.depthMm - depth):
            points.add((b.x + b.widthMm, b.y, z))
            points.add((b.x, b.y + b.heightMm, z))
        points.add((b.x, b.y, b.z - depth))
        points.add((x0, 0, b.z - depth))
    return sorted(
        (
            (x, y, z)
            for x, y, z in points
            if z >= 0
            and x + width <= data.vehicle.widthMm
            and y + height <= data.vehicle.heightMm
            and z <= back
        ),
        key=lambda t: (-t[2], t[1], t[0]),
    )


def _try_pose(
    data: CargoInput,
    load: list[tuple[Placement, Item]],
    item: Item,
    rotation: Rotation,
    origin: tuple[int, int, int],
    carried: dict[str, int],
    parents: dict[str, set[str]],
    catalog: dict[str, Item],
) -> Placement | None:
    w, h, d = size(item, rotation)
    x, y, z = origin
    if data.requireAccess and data.door:
        door = data.door
        if x < door.x or x + w > door.x + door.widthMm or y + h > door.heightMm:
            return None
    # Test the swept volume all the way to the opening for straight insertion.
    swept = Box(
        x=x,
        y=y,
        z=0 if data.requireAccess else z,
        widthMm=w,
        heightMm=h,
        depthMm=z + d if data.requireAccess else d,
    )
    if any(collides(swept, b) for b in data.obstacles) or any(
        collides(swept, p) for p, _ in load
    ):
        return None
    pose = Placement(
        id=item.id,
        rotation=rotation,
        x=x,
        y=y,
        z=z,
        widthMm=w,
        heightMm=h,
        depthMm=d,
        supportIds=[],
        supportAreaMm2=w * d,
        topLoadG=0,
    )
    ids, area = support_area(pose, load)
    if area != w * d or any(catalog[k].stackGroup != item.stackGroup for k in ids):
        return None
    below = set(ids)
    for k in ids:
        below.update(parents[k])
    if any(carried[k] + item.grossG > catalog[k].maxStackG for k in below):
        return None
    start = 0
    for zone in data.zones:
        if z < zone.endMm and z + d > start:
            used = sum(
                i.grossG
                for p, i in load
                if p.z < zone.endMm and p.z + p.depthMm > start
            )
            if used + item.grossG > zone.maxMassG:
                return None
        start = zone.endMm
    return pose.model_copy(update={"supportIds": ids})


def _finalize(
    data: CargoInput, load: list[tuple[Placement, Item]], omitted: list[Omission]
) -> CargoPlan:
    descendants: dict[str, set[str]] = {p.id: set() for p, _ in load}
    for p, _ in reversed(load):
        for key in p.supportIds:
            descendants[key].add(p.id)
            descendants[key].update(descendants[p.id])
    weights = {i.id: i.grossG for _, i in load}
    placements = [
        p.model_copy(update={"topLoadG": sum(weights[k] for k in descendants[p.id])})
        for p, _ in load
    ]
    mass = sum(i.grossG for _, i in load)
    volume = sum(p.widthMm * p.heightMm * p.depthMm for p, _ in load)
    usable = data.vehicle.widthMm * data.vehicle.heightMm * data.vehicle.depthMm
    for obstacle in data.obstacles:
        usable -= obstacle.widthMm * obstacle.heightMm * obstacle.depthMm
    zone_mass = [0] * max(1, len(data.zones))
    if data.zones:
        for pose, item in load:
            for index, zone in enumerate(data.zones):
                start = 0 if index == 0 else data.zones[index - 1].endMm
                if max(pose.z, start) < min(pose.z + pose.depthMm, zone.endMm):
                    zone_mass[index] += item.grossG
    else:
        zone_mass = [mass]
    catalog = {i.id: i for i in data.items}
    unload = list(reversed(placements))
    center = None
    if mass:
        center = Center(
            x=sum((p.x + p.widthMm / 2) * catalog[p.id].grossG for p in placements)
            / mass,
            y=sum((p.y + p.heightMm / 2) * catalog[p.id].grossG for p in placements)
            / mass,
            z=sum((p.z + p.depthMm / 2) * catalog[p.id].grossG for p in placements)
            / mass,
        )
    objective = Objective(
        missedPriority=sum(catalog[o.id].priority for o in omitted),
        missingCount=len(omitted),
        missingVolumeMm3=sum(
            catalog[o.id].widthMm * catalog[o.id].heightMm * catalog[o.id].depthMm
            for o in omitted
        ),
    )
    return CargoPlan(
        placements=placements,
        unloadOrder=[p.id for p in unload],
        omitted=omitted,
        massG=mass,
        volumeMm3=volume,
        usableVolumeMm3=usable,
        massFillPpm=mass * 1_000_000 // data.vehicle.payloadG,
        volumeFillPpm=None if usable <= 0 else volume * 1_000_000 // usable,
        centerMm=center,
        zoneMassG=zone_mass,
        objective=objective,
    )


def pack(data: CargoInput, method: Method, deadline: int) -> CargoPlan:
    pending = list(data.items)
    if method != "FIRST_FIT":
        pending.sort(
            key=lambda i: (
                -i.stop if data.requireAccess else 0,
                -i.priority,
                -i.widthMm * i.heightMm * i.depthMm
                if method == "EXTREME_VOLUME"
                else -i.grossG,
                i.stop,
                i.id,
            )
        )
    else:
        pending.sort(key=lambda i: (-i.stop if data.requireAccess else 0, i.id))
    load: list[tuple[Placement, Item]] = []
    omitted: list[Omission] = []
    mass = 0
    parents: dict[str, set[str]] = {}
    carried: dict[str, int] = {}
    catalog = {i.id: i for i in data.items}
    for item in pending:
        _check(deadline)
        reason = _precheck(data, item)
        if reason:
            omitted.append(_omit(item, reason))
            continue
        if mass + item.grossG > data.vehicle.payloadG:
            omitted.append(_omit(item, "MASS_LIMIT"))
            continue
        chosen: Placement | None = None
        for rotation in _rotations(item):
            _check(deadline)
            w, h, d = size(item, rotation)
            for origin in _points(data, [p for p, _ in load], w, h, d):
                _check(deadline)
                pose = _try_pose(
                    data, load, item, rotation, origin, carried, parents, catalog
                )
                if pose is None:
                    continue
                if chosen is None or (-pose.z, pose.y, pose.x) < (
                    -chosen.z,
                    chosen.y,
                    chosen.x,
                ):
                    chosen = pose
                break
            if chosen and method == "FIRST_FIT":
                break
        if chosen is None:
            omitted.append(_omit(item, "NO_POSITION"))
            continue
        parents[item.id] = set(chosen.supportIds)
        for key in chosen.supportIds:
            parents[item.id].update(parents[key])
        carried[item.id] = 0
        for key in parents[item.id]:
            carried[key] += item.grossG
        load.append((chosen, item))
        mass += item.grossG
    return _finalize(data, load, omitted)


def solve(data: CargoInput) -> CargoResult:
    body = data.model_dump_json().encode()
    start = monotonic_ns()
    deadline = _deadline(data, start)
    baseline = None
    proposal = None
    selected: Method = "FIRST_FIT"
    termination: Literal["COMPLETED", "TIME_LIMIT"] = "COMPLETED"
    checks: list[str] = []
    try:
        first = pack(data, "FIRST_FIT", deadline)
        checks = verify_cargo(data, first)
        baseline = proposal = first
        _check(deadline)
        for method in ("EXTREME_VOLUME", "EXTREME_MASS"):
            choice: Method = method  # noqa: PLW2901 — explicit Method narrowing
            trial = pack(data, choice, deadline)
            verify_cargo(data, trial)
            if trial.objective.key() < proposal.objective.key():
                proposal = trial
                selected = choice
            _check(deadline)
    except TimeoutError:
        termination = "TIME_LIMIT"
    if baseline is None or proposal is None:
        baseline = proposal = _finalize(
            data, [], [_omit(i, "TIME_LIMIT") for i in data.items]
        )
        checks = verify_cargo(data, proposal)
        unknown = True
    else:
        unknown = False
    return CargoResult(
        inputHash=sha256(body).hexdigest(),
        seed=data.seed,
        timeLimitMs=data.timeLimitMs,
        status="UNKNOWN" if unknown else "PARTIAL" if proposal.omitted else "FEASIBLE",
        termination=termination,
        selected=selected,
        baseline=baseline,
        proposal=proposal,
        checks=checks,
    )
