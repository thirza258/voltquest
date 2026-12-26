"""Times for the case generator: every event is one aware UTC datetime, converted to each format's own epoch."""

from __future__ import annotations

import datetime as dt

UTC = dt.timezone.utc
WIB = dt.timezone(dt.timedelta(hours=7), "WIB")


def zone(offset: str) -> dt.timezone:
    sign = -1 if offset[0] == "-" else 1
    hours, minutes = offset[1:].split(":")
    return dt.timezone(sign * dt.timedelta(hours=int(hours), minutes=int(minutes)))


def at(text: str, tz: dt.tzinfo = UTC) -> dt.datetime:
    """``at("2026-03-02 09:41:57.310", WIB)`` -> aware UTC datetime (microsecond resolution)."""
    return dt.datetime.fromisoformat(text).replace(tzinfo=tz).astimezone(UTC)


def later(moment: dt.datetime, **delta) -> dt.datetime:
    return moment + dt.timedelta(**delta)


def micros(moment: dt.datetime) -> int:
    delta = moment - dt.datetime(1970, 1, 1, tzinfo=UTC)
    return (delta.days * 86400 + delta.seconds) * 1_000_000 + delta.microseconds


def unix(moment: dt.datetime) -> int:
    return micros(moment) // 1_000_000


def unix_ms(moment: dt.datetime) -> int:
    return micros(moment) // 1000


def filetime(moment: dt.datetime | None, ticks: int = 0) -> int:
    """100 ns intervals since 1601; ``ticks`` adds sub-microsecond digits."""
    return 0 if moment is None else (micros(moment) + 11_644_473_600_000_000) * 10 + ticks


def webkit(moment: dt.datetime) -> int:
    return micros(moment) + 11_644_473_600_000_000


def cocoa(moment: dt.datetime) -> float:
    return micros(moment) / 1_000_000 - 978_307_200


def cocoa_ns(moment: dt.datetime) -> int:
    return (micros(moment) - 978_307_200_000_000) * 1000


def dos(moment: dt.datetime, tz: dt.tzinfo) -> tuple[int, int, int]:
    """(date, time, tenths) words of a FAT directory entry in local time."""
    local = moment.astimezone(tz)
    date = ((local.year - 1980) << 9) | (local.month << 5) | local.day
    clock = (local.hour << 11) | (local.minute << 5) | (local.second // 2)
    return date, clock, (local.second % 2) * 100 + local.microsecond // 10_000


def iso(moment: dt.datetime, *, tz: dt.tzinfo = UTC, ms: bool = False, sep: str = "T") -> str:
    local = moment.astimezone(tz)
    text = local.strftime(f"%Y-%m-%d{sep}%H:%M:%S")
    if ms:
        text += f".{local.microsecond // 1000:03d}"
    if tz is UTC:
        return text + "Z"
    offset = local.utcoffset() or dt.timedelta()
    minutes = int(offset.total_seconds() // 60)
    return f"{text}{'-' if minutes < 0 else '+'}{abs(minutes) // 60:02d}:{abs(minutes) % 60:02d}"


def syslog(moment: dt.datetime, tz: dt.tzinfo) -> str:
    local = moment.astimezone(tz)
    return f"{local.strftime('%b')} {local.day:2d} {local.strftime('%H:%M:%S')}"
