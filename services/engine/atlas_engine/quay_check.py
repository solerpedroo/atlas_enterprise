"""Reconstruct every occupied second interval and movement from original data."""

from .quay import Allocation, Quay, QuayScore


def check_quay(source: Quay, plan: list[Allocation]) -> QuayScore:
    calls = {c.id: c for c in source.calls}
    berths = {b.id: b for b in source.berths}
    cranes = {c.id: c for c in source.cranes}
    vessels = {v.id: v for v in source.vessels}
    if len(plan) != len(calls) or {x.call for x in plan} != calls.keys():
        raise ValueError("missing or repeated call")
    busy = {
        a.id: [(w.start, w.end) for w in a.unavailable]
        for a in [*source.berths, *source.cranes, *source.vessels]
    }
    waiting = movements = 0
    for slot in plan:
        call = calls[slot.call]
        vessel = vessels[call.vessel]
        berth = berths.get(slot.berth)
        crane = cranes.get(slot.crane)
        if (
            not berth
            or not crane
            or slot.berth not in crane.berths
            or vessel.lengthMm > berth.lengthMm
        ):
            raise ValueError("incompatible berth or crane")
        if not call.arrival <= slot.start < slot.end <= call.latestEnd:
            raise ValueError("call outside window")
        cursor = slot.start
        capacity = vessel.teu
        for lift in call.lifts:
            capacity -= 2 if lift.feet == 40 else 1
            if capacity < 0 or lift.grossG > crane.liftG:
                raise ValueError("capacity exceeded")
            cursor += lift.seconds
            movements += 1
        if cursor != slot.end:
            raise ValueError("service time mismatch")
        waiting += slot.start - call.arrival
        for resource in (vessel.id, berth.id, crane.id):
            busy[resource].append((slot.start, slot.end))
    for spans in busy.values():
        spans.sort()
        if any(b > c for (_, b), (c, _) in zip(spans, spans[1:])):
            raise ValueError("resource overlap")
    return QuayScore(
        waitingS=waiting, movements=movements, makespanS=max(x.end for x in plan)
    )
