"""Optional activity-list metadata. Do not infer indoor from missing GPS."""
from datetime import date


def local_day(value: object) -> str | None:
    raw = str(value or "").strip().replace(".", "-")
    try:
        if len(raw) == 8 and raw.isdigit():
            raw = f"{raw[:4]}-{raw[4:6]}-{raw[6:]}"
        return date.fromisoformat(raw[:10]).isoformat()
    except ValueError:
        return None


def indoor_flag(row: dict) -> bool | None:
    for key in ("isIndoor", "indoor", "is_indoor", "indoorFlag"):
        flag = str(row.get(key, "")).lower()
        if flag in ("true", "1"):
            return True
        if flag in ("false", "0"):
            return False
    # A trainer is positive evidence. Its absence doesn't rule out a treadmill.
    if row.get("trainer") is True:
        return True
    return None
