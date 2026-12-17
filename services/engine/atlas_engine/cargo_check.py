"""Independent ALG-05 checks. Geometry uses mm; mass uses g; support uses mm²."""

from collections import defaultdict

from .cargo import Box, CargoInput, CargoPlan, Item, Placement, Rotation

ROTATIONS: dict[Rotation, tuple[int, int, int]] = {
    "XYZ": (0, 1, 2),
    "ZYX": (2, 1, 0),
    "XZY": (0, 2, 1),
    "YXZ": (1, 0, 2),
    "YZX": (1, 2, 0),
    "ZXY": (2, 0, 1),
}


def size(item: Item, rotation: Rotation) -> tuple[int, int, int]:
    dims = (item.widthMm, item.heightMm, item.depthMm)
    a, b, c = ROTATIONS[rotation]
    return dims[a], dims[b], dims[c]


def allowed(item: Item, rotation: Rotation) -> bool:
    match item.orientation:
        case "FIXED":
            return rotation == "XYZ"
        case "UPRIGHT":
            return rotation in ("XYZ", "ZYX")
        case "FREE":
            return True
    return False


def overlap(a0: int, a1: int, b0: int, b1: int) -> int:
    return max(0, min(a1, b1) - max(a0, b0))


def collides(a: Box, b: Box) -> bool:
    return (
        a.x < b.x + b.widthMm
        and b.x < a.x + a.widthMm
        and a.y < b.y + b.heightMm
        and b.y < a.y + a.heightMm
        and a.z < b.z + b.depthMm
        and b.z < a.z + a.depthMm
    )


def support_area(
    pose: Placement, load: list[tuple[Placement, Item]]
) -> tuple[list[str], int]:
    if pose.y == 0:
        return [], pose.widthMm * pose.depthMm
    area = 0
    ids: list[str] = []
    for below, _ in load:
        if below.y + below.heightMm != pose.y:
            continue
        x0 = max(pose.x, below.x)
        x1 = min(pose.x + pose.widthMm, below.x + below.widthMm)
        z0 = max(pose.z, below.z)
        z1 = min(pose.z + pose.depthMm, below.z + below.depthMm)
        if x0 >= x1 or z0 >= z1:
            continue
        ids.append(below.id)
        # Positive-height supports sharing a top plane have disjoint interiors:
        # any overlap would already have failed the pairwise AABB check.
        area += (x1 - x0) * (z1 - z0)
    return sorted(ids), area


def blocks(p: Placement, b: Box) -> bool:
    return (
        b.z + b.depthMm <= p.z
        and overlap(p.x, p.x + p.widthMm, b.x, b.x + b.widthMm) > 0
        and overlap(p.y, p.y + p.heightMm, b.y, b.y + b.heightMm) > 0
    )


def verify_cargo(data: CargoInput, plan: CargoPlan) -> list[str]:
    vehicle = data.vehicle
    catalog = {i.id: i for i in data.items}
    placed_ids = [p.id for p in plan.placements]
    omitted_ids = [o.id for o in plan.omitted]
    if len(set(placed_ids)) != len(placed_ids) or len(set(omitted_ids)) != len(
        omitted_ids
    ):
        raise ValueError("duplicate unit in plan")
    if set(placed_ids) & set(omitted_ids):
        raise ValueError("item both placed and omitted")
    if set(placed_ids) | set(omitted_ids) != set(catalog):
        raise ValueError("missing or unknown unit")
    if len(plan.unloadOrder) != len(placed_ids) or set(plan.unloadOrder) != set(
        placed_ids
    ):
        raise ValueError("unload order mismatch")

    load: list[tuple[Placement, Item]] = []
    mass = volume = 0
    zone_mass = [0] * max(1, len(data.zones))
    for pose in plan.placements:
        item = catalog[pose.id]
        if not allowed(item, pose.rotation):
            raise ValueError("forbidden orientation")
        if size(item, pose.rotation) != (pose.widthMm, pose.heightMm, pose.depthMm):
            raise ValueError("pose size mismatch")
        if item.temperature != vehicle.temperature:
            raise ValueError("temperature conflict")
        if (
            pose.x + pose.widthMm > vehicle.widthMm
            or pose.y + pose.heightMm > vehicle.heightMm
            or pose.z + pose.depthMm > vehicle.depthMm
        ):
            raise ValueError("outside compartment")
        if any(collides(pose, b) for b in data.obstacles):
            raise ValueError("obstacle collision")
        if data.requireAccess:
            door = data.door
            if door and (
                pose.x < door.x
                or pose.x + pose.widthMm > door.x + door.widthMm
                or pose.y + pose.heightMm > door.heightMm
            ):
                raise ValueError("outside door")
            if any(blocks(pose, b) for b in data.obstacles) or any(
                blocks(pose, p) for p, _ in load
            ):
                raise ValueError("blocked loading path")
        for other, _ in load:
            if collides(pose, other):
                raise ValueError("item collision")
        ids, area = support_area(pose, load)
        if ids != pose.supportIds or area != pose.supportAreaMm2:
            raise ValueError("support mismatch")
        footprint = pose.widthMm * pose.depthMm
        if pose.y == 0:
            if area != footprint:
                raise ValueError("floor support")
        elif area * 100 < footprint * item.minSupportPercent:
            raise ValueError("insufficient support")
        for key in pose.supportIds:
            below_item = next(i for p, i in load if p.id == key)
            if below_item.stackGroup != item.stackGroup:
                raise ValueError("stack group")
        load.append((pose, item))
        mass += item.grossG
        volume += pose.widthMm * pose.heightMm * pose.depthMm
        if data.zones:
            for index, zone in enumerate(data.zones):
                start = 0 if index == 0 else data.zones[index - 1].endMm
                if overlap(pose.z, pose.z + pose.depthMm, start, zone.endMm):
                    zone_mass[index] += item.grossG

    carried: dict[str, int] = defaultdict(int)
    # Each distinct supporting ancestor is charged the full descendant mass.
    ancestors: dict[str, set[str]] = {}
    for pose, item in load:
        below = set(pose.supportIds)
        for key in pose.supportIds:
            below.update(ancestors[key])
        ancestors[pose.id] = below
        for key in below:
            carried[key] += item.grossG
    for pose, item in load:
        if carried[pose.id] != pose.topLoadG:
            raise ValueError("top load mismatch")
        if carried[pose.id] > item.maxStackG:
            raise ValueError("stack capacity")
    if mass > vehicle.payloadG:
        raise ValueError("payload")
    if data.zones:
        for index, zone in enumerate(data.zones):
            if zone_mass[index] > zone.maxMassG:
                raise ValueError("zone limit")
        if zone_mass != plan.zoneMassG:
            raise ValueError("zone mass mismatch")
    elif plan.zoneMassG != [mass]:
        raise ValueError("zone mass mismatch")

    remaining = {p.id: p for p, _ in load}
    last_stop = 0
    for key in plan.unloadOrder:
        pose = remaining.pop(key)
        if any(key in p.supportIds for p in remaining.values()):
            raise ValueError("removed support before top load")
        if data.requireAccess:
            if catalog[key].stop < last_stop:
                raise ValueError("delivery order")
            last_stop = catalog[key].stop
            if any(blocks(pose, p) for p in remaining.values()):
                raise ValueError("blocked unload")

    usable = vehicle.widthMm * vehicle.heightMm * vehicle.depthMm
    for obstacle in data.obstacles:
        usable -= obstacle.widthMm * obstacle.heightMm * obstacle.depthMm
    expected_mass_ppm = mass * 1_000_000 // vehicle.payloadG
    expected_vol_ppm = None if usable <= 0 else volume * 1_000_000 // usable
    if (
        plan.massG != mass
        or plan.volumeMm3 != volume
        or plan.usableVolumeMm3 != usable
        or plan.massFillPpm != expected_mass_ppm
        or plan.volumeFillPpm != expected_vol_ppm
    ):
        raise ValueError("metrics mismatch")
    missed = sum(catalog[o.id].priority for o in plan.omitted)
    missing_volume = sum(
        catalog[o.id].widthMm * catalog[o.id].heightMm * catalog[o.id].depthMm
        for o in plan.omitted
    )
    if plan.objective.key() != (missed, len(plan.omitted), missing_volume):
        raise ValueError("objective mismatch")
    if mass:
        if plan.centerMm is None:
            raise ValueError("missing center")
        cx = sum((p.x + p.widthMm / 2) * i.grossG for p, i in load) / mass
        cy = sum((p.y + p.heightMm / 2) * i.grossG for p, i in load) / mass
        cz = sum((p.z + p.depthMm / 2) * i.grossG for p, i in load) / mass
        if (
            abs(cx - plan.centerMm.x) > 1e-6
            or abs(cy - plan.centerMm.y) > 1e-6
            or abs(cz - plan.centerMm.z) > 1e-6
        ):
            raise ValueError("center mismatch")
    elif plan.centerMm is not None:
        raise ValueError("empty center")
    return [
        "CONSERVATION",
        "AABB",
        "COLLISION",
        "SUPPORT",
        "ORIENTATION",
        "TEMPERATURE",
        "PAYLOAD",
        "ZONES",
        *(["ACCESS"] if data.requireAccess else []),
        "METRICS",
    ]
