"""Rebuild resource sequences and objective directly from the submitted calendar."""

from collections import defaultdict

from .scheduling import Score, Shop, Slot


def check_schedule(shop: Shop, slots: list[Slot]) -> Score:
    records = {s.operation: s for s in slots}
    if len(records) != len(slots):
        raise ValueError("duplicate operation")
    machines = {m.id: m for m in shop.machines}
    by_machine: dict[str, list[tuple[int, int, str, int, int]]] = defaultdict(list)
    tardiness = 0
    makespan = 0
    for order in shop.orders:
        ready = order.release
        for op in order.operations:
            s = records.pop(op.id, None)
            if s is None:
                raise ValueError("missing operation")
            option = next((a for a in op.alternatives if a.machine == s.machine), None)
            if option is None or order.quantity > machines[s.machine].capacity:
                raise ValueError("machine or capacity")
            if (
                s.start < ready
                or s.end > shop.horizon
                or s.start < 0
                or s.end <= s.start
            ):
                raise ValueError("precedence or horizon")
            if s.end - s.start != option.unitS * order.quantity + s.setupS:
                raise ValueError("processing time")
            machine = machines[s.machine]
            if not any(w.start <= s.start and s.end <= w.end for w in machine.shifts):
                raise ValueError("shift")
            if any(w.start < s.end and s.start < w.end for w in machine.unavailable):
                raise ValueError("maintenance")
            by_machine[machine.id].append(
                (s.start, s.end, order.family, option.setupS, s.setupS)
            )
            ready = s.end
        if order.hardDue and ready > order.due:
            raise ValueError("hard due date")
        tardiness += max(0, ready - order.due)
        makespan = max(makespan, ready)
    if records:
        raise ValueError("unexpected operation")
    for key, sequence in by_machine.items():
        family = machines[key].family
        previous = 0
        for start, end, current, setup, actual in sorted(sequence):
            if start < previous:
                raise ValueError("machine overlap")
            if actual != (0 if current == family else setup):
                raise ValueError("setup mismatch")
            previous = end
            family = current
    return Score(tardinessS=tardiness, makespanS=makespan)
