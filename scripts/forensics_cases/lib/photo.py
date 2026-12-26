"""Small baseline JPEG pictures with real EXIF data. Standard library only.

Each 8 x 8 block has one flat colour (only the DC coefficient is coded), which keeps the encoder short and the files
small while every JPEG decoder still opens them.
"""

from __future__ import annotations

import datetime as dt
import random
import struct


def exif(*, make: str = "", model: str = "", software: str = "", artist: str = "", taken: dt.datetime | None = None, tz: dt.tzinfo | None = None, write_offset: bool = True, gps: tuple[float, float] | None = None, gps_time: dt.datetime | None = None) -> bytes:
    """TIFF block (little endian). Camera times are written in local time ``tz``; GPS time is UTC, as cameras do."""
    def ascii_(value: str) -> tuple[int, int, bytes]:
        data = value.encode("ascii") + b"\0"
        return 2, len(data), data

    def rationals(values) -> tuple[int, int, bytes]:
        return 5, len(values), b"".join(struct.pack("<II", *value) for value in values)

    main, detail, position = {}, {}, {}
    for tag, value in ((0x010F, make), (0x0110, model), (0x0131, software), (0x013B, artist)):
        if value:
            main[tag] = ascii_(value)
    if taken:
        local = taken.astimezone(tz)
        text = local.strftime("%Y:%m:%d %H:%M:%S")
        main[0x0132] = detail[0x9003] = detail[0x9004] = ascii_(text)
        if write_offset:
            minutes = int((local.utcoffset() or dt.timedelta()).total_seconds() // 60)
            detail[0x9010] = detail[0x9011] = ascii_(f"{'-' if minutes < 0 else '+'}{abs(minutes) // 60:02d}:{abs(minutes) % 60:02d}")
    if gps:
        def degrees(value: float):
            value = abs(value)
            whole, minutes = int(value), int(value * 60) % 60
            return rationals([(whole, 1), (minutes, 1), (round((value * 3600 - whole * 3600 - minutes * 60) * 100), 100)])

        position = {1: ascii_("N" if gps[0] >= 0 else "S"), 2: degrees(gps[0]), 3: ascii_("E" if gps[1] >= 0 else "W"), 4: degrees(gps[1])}
        if gps_time:
            position[7] = rationals([(gps_time.hour, 1), (gps_time.minute, 1), (gps_time.second, 1)])
            position[0x1D] = ascii_(gps_time.strftime("%Y:%m:%d"))

    def directory(tags: dict, start: int, pointers: dict) -> bytes:
        rows = {**tags, **{tag: (4, 1, struct.pack("<I", offset)) for tag, offset in pointers.items()}}
        extra_at = start + 2 + 12 * len(rows) + 4
        head, extra = struct.pack("<H", len(rows)), b""
        for tag in sorted(rows):
            kind, count, data = rows[tag]
            if len(data) <= 4:
                head += struct.pack("<HHI", tag, kind, count) + data.ljust(4, b"\0")
            else:
                head += struct.pack("<HHII", tag, kind, count, extra_at + len(extra))
                extra += data + (b"\0" if len(data) % 2 else b"")
        return head + b"\0\0\0\0" + extra

    pointers = {tag: 0 for tag, tags in ((0x8769, detail), (0x8825, position)) if tags}
    first = 8
    second = first + len(directory(main, first, pointers))
    third = second + (len(directory(detail, second, {})) if detail else 0)
    if detail:
        pointers[0x8769] = second
    if position:
        pointers[0x8825] = third
    return b"II*\0" + struct.pack("<I", first) + directory(main, first, pointers) + (directory(detail, second, {}) if detail else b"") + (directory(position, third, {}) if position else b"")


def jpeg(columns: int, rows: int, color, *, exif_data: bytes = b"", comment: str = "") -> bytes:
    """``color(x, y)`` gives the (r, g, b) of block (x, y); the picture is ``columns * 8`` by ``rows * 8`` pixels."""
    def segment(marker: int, data: bytes) -> bytes:
        return struct.pack(">BBH", 0xFF, marker, len(data) + 2) + data

    # Categories 0-11 use 4-bit codes 0000-1011. The AC table knows only "end of block" (code 0).
    out = b"\xff\xd8" + segment(0xE0, b"JFIF\0\x01\x01\0\0\x01\0\x01\0\0")
    if exif_data:
        out += segment(0xE1, b"Exif\0\0" + exif_data)
    if comment:
        out += segment(0xFE, comment.encode())
    out += segment(0xDB, b"\0" + b"\x08" * 64)
    out += segment(0xC0, struct.pack(">BHHB", 8, rows * 8, columns * 8, 3) + b"\x01\x11\0\x02\x11\0\x03\x11\0")
    out += segment(0xC4, b"\0" + bytes([0, 0, 0, 12] + [0] * 12) + bytes(range(12)))
    out += segment(0xC4, b"\x10" + bytes([1] + [0] * 15) + b"\0")
    out += segment(0xDA, b"\x03\x01\0\x02\0\x03\0\0\x3f\0")
    bits: list[str] = []
    previous = [0, 0, 0]
    for y in range(rows):
        for x in range(columns):
            r, g, b = color(x, y)
            values = (0.299 * r + 0.587 * g + 0.114 * b - 128, -0.168736 * r - 0.331264 * g + 0.5 * b, 0.5 * r - 0.418688 * g - 0.081312 * b)
            for index, value in enumerate(values):
                level = max(-128, min(127, round(value)))
                difference, previous[index] = level - previous[index], level
                size = abs(difference).bit_length()
                bits.append(f"{size:04b}" + (f"{difference if difference > 0 else difference + (1 << size) - 1:0{size}b}" if size else "") + "0")
    stream = "".join(bits)
    stream += "1" * (-len(stream) % 8)
    data = int(stream, 2).to_bytes(len(stream) // 8, "big").replace(b"\xff", b"\xff\0")
    return out + data + b"\xff\xd9"


def scene(seed: int, columns: int = 40, rows: int = 28, **metadata) -> bytes:
    """A blocky landscape, different for every seed; keyword arguments go to ``exif``."""
    rng = random.Random(seed)
    horizon = rng.randrange(rows // 3, rows // 2)
    sky, ground = (rng.randrange(120, 190), rng.randrange(170, 215), 235), (rng.randrange(90, 150), rng.randrange(120, 170), rng.randrange(70, 110))
    boxes = [(rng.randrange(0, columns - 6), rng.randrange(3, 9), rng.randrange(4, 10), (rng.randrange(70, 210), rng.randrange(70, 180), rng.randrange(70, 180))) for _ in range(5)]
    noise = [[rng.randrange(-6, 7) for _ in range(columns)] for _ in range(rows)]

    def color(x: int, y: int):
        base = sky if y < horizon else ground
        for left, width, height, tint in boxes:
            if left <= x < left + width and horizon - height <= y < horizon + 2:
                base = tint
        return tuple(max(0, min(255, value + noise[y][x])) for value in base)

    return jpeg(columns, rows, color, exif_data=exif(**metadata) if metadata else b"")
