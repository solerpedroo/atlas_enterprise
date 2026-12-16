from hashlib import sha256
from time import monotonic_ns
from typing import Literal

from .jobs import Strict
from .material_check import verify
from .materials import CyclicHorizon, Period, Snapshot, check_time, explode


class MaterialResult(Strict):
    algorithmId: Literal["ALG-01"] = "ALG-01"
    version: Literal[1] = 1
    inputHash: str
    status: Literal["CALCULATED", "REVIEW", "UNKNOWN"]
    reason: Literal["TIME_LIMIT", "CYCLIC_HORIZON", "QUANTITY_LIMIT"] | None
    durationMs: int
    periods: list[Period]


def calculate(source: bytes) -> MaterialResult:
    started = monotonic_ns()
    if len(source) > 1_048_576:
        raise ValueError("oversize snapshot")
    snapshot = Snapshot.model_validate_json(source)
    deadline = started + snapshot.timeLimitMs * 1_000_000
    digest = sha256(source).hexdigest()
    rows: list[Period] = []
    reason: Literal["TIME_LIMIT", "CYCLIC_HORIZON", "QUANTITY_LIMIT"] | None = None
    try:
        check_time(deadline)
        rows = explode(snapshot, deadline)
        verify(snapshot, rows, deadline)
        check_time(deadline)
    except TimeoutError:
        reason = "TIME_LIMIT"
    except CyclicHorizon:
        reason = "CYCLIC_HORIZON"
    except OverflowError:
        reason = "QUANTITY_LIMIT"
    return MaterialResult(
        inputHash=digest,
        status="UNKNOWN"
        if reason
        else "REVIEW"
        if any(r.warning for r in rows)
        else "CALCULATED",
        reason=reason,
        durationMs=(monotonic_ns() - started) // 1_000_000,
        periods=[] if reason else rows,
    )
