"""Writes firmware samples and records how the ESP-IDF tools, esptool, littlefs, U-Boot and bsdcpio read them.

Run in a scratch environment that has esptool, esp_idf_nvs_partition_gen and littlefs-python (no project dependencies):
    <venv>/bin/python scripts/forensics_cases/crosscheck/firmware.py --idf DIR --uboot DIR [--check]

--idf DIR    four files of ESP-IDF v5.3.1 (Apache-2.0), https://github.com/espressif/esp-idf, side by side in one folder:
             components/partition_table/gen_esp32part.py and, from components/nvs_flash/nvs_partition_tool/,
             nvs_parser.py, nvs_logger.py and nvs_check.py
--uboot DIR  four files of U-Boot v2024.01 (GPL-2.0+), https://github.com/u-boot/u-boot, side by side in one folder:
             boot/image.c, include/image.h, env/common.c and tools/mkenvimage.c
             They are compiled with `cc` in a temporary folder; nothing of them is stored in this repository.
--check      compares a fresh run with the committed files instead of writing them

`own-*` samples come from lib/firmware.py. All others were made by the tool in their name, so they test the JavaScript readers
on files that this project did not write. Every reading of an own sample is compared with what the writer was asked to
store before it is recorded, so the golden file cannot simply record a mistake. `crosscheck` counts further random inputs that
are compared here and not stored.
"""

from __future__ import annotations

import argparse
import contextlib
import gzip
import hashlib
import importlib.metadata
import io
import json
import random
import re
import struct
import subprocess
import sys
import tempfile
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT.parent))
import littlefs  # noqa: E402
from esp_idf_nvs_partition_gen import nvs_partition_gen  # noqa: E402
from esptool import bin_image, cmds  # noqa: E402
from littlefs.context import UserContext  # noqa: E402

from forensics_cases.lib import firmware as fw  # noqa: E402
from forensics_cases.lib.clock import WIB, at, iso, later, unix  # noqa: E402

OUT = ROOT / "golden" / "firmware"
NOTE = "Synthetic teaching data: devices, builds and servers are fictional, and the images contain no working code."
KB = 1024
day = lambda text: at(f"2026-{text}", WIB)  # noqa: E731


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def run(*command: object, data: bytes | None = None) -> bytes:
    done = subprocess.run([str(part) for part in command], input=data, capture_output=True)
    if done.returncode:
        raise SystemExit(f"{command[0]} failed: {done.stderr.decode(errors='replace')[:2000]}")
    return done.stdout


def same(what: str, seen: object, expected: object) -> None:
    if seen != expected:
        raise SystemExit(f"{what}: the tool read\n  {str(seen)[:1500]}\nexpected\n  {str(expected)[:1500]}")


# -- ESP32 images and partition tables ---------------------------------------------------------------------------------

def read_image(data: bytes) -> dict:
    """What `esptool image-info` prints about an application or bootloader image."""
    text = io.StringIO()
    with contextlib.redirect_stdout(text):
        cmds.image_info(data)
    values = dict(re.findall(r"^([A-Z][\w -]*): +(.+)$", text.getvalue(), re.M))
    segments = [{"size": int(size, 16), "address": int(address, 16), "header": int(offset, 16), "memory": memory.split(", ")} for size, address, offset, memory in re.findall(r"^ +\d+  (0x\w+)  (0x\w+)  (0x\w+)  (.+)$", text.getvalue(), re.M)]
    names = {"chip": "Detected image type", "size": "Image size", "entry": "Entry point", "flash": "Flash size", "speed": "Flash freq", "mode": "Flash mode", "oldest": "Minimal chip revision", "newest": "Maximal chip revision", "checksum": "Checksum", "sha256": "Validation hash",
             "project": "Project name", "version": "App version", "compiled": "Compile time", "elf": "ELF file SHA256", "idf": "ESP-IDF", "secure": "Secure version"}
    return {**{name: values[label] for name, label in names.items() if label in values}, "segments": segments}


def esptool_image() -> bytes:
    """An ESP32-C3 image laid out, padded and signed off by esptool. The description block is packed here, not by lib/firmware.py."""
    rng, image = random.Random(9), bin_image.ESP32C3FirmwareImage()
    describe = struct.pack("<II8x32s32s16s16s32s32s", 0xABCD5432, 3, b"2.0.1-rc1", b"valve-controller", b"08:15:00", b"Jan  5 2026", b"v5.1.4", hashlib.sha256(b"no such file").digest()).ljust(256, b"\0")
    image.entrypoint, image.flash_mode, image.flash_size_freq, image.max_rev_full = 0x403804D2, 2, 0x1F, 199
    image.segments = [bin_image.ELFSection(b".part", address, content, 0) for address, content in [
        (0x3C010020, describe + b"valve %d opened for %d s\0coap://valves.greenhouse.example/state\0" + rng.randbytes(1200)), (0x3FC8A000, rng.randbytes(900)), (0x40380000, rng.randbytes(5001)), (0x42000020, rng.randbytes(9000)), (0x50000000, rng.randbytes(64))]]
    return bytes(image.save(None))


def random_layouts(count: int) -> int:
    """The same sections, laid out by esptool and by lib/firmware.py, must give the same bytes."""
    rng, classes = random.Random(3), {"esp32": bin_image.ESP32FirmwareImage, "esp32s3": bin_image.ESP32S3FirmwareImage, "esp32c3": bin_image.ESP32C3FirmwareImage}
    for trial in range(count):
        chip = [*fw.CHIPS][trial % len(fw.CHIPS)]
        place, image = fw.CHIPS[chip], classes[chip]()
        near_page = lambda: 65536 - 0x20 + rng.randrange(-8, 60)  # noqa: E731  sizes around a 64 KB page are where the padding rules bite
        parts = sorted([(place.drom, rng.randbytes(rng.choice([300, 5000, near_page(), 70000]))), (place.dram, rng.randbytes(rng.randrange(4, 9000))), (place.iram, rng.randbytes(rng.randrange(4, 50000))), (place.irom, rng.randbytes(rng.choice([300, 5000, near_page()])))])
        image.entrypoint, image.flash_mode, image.flash_size_freq, image.max_rev_full = 0x40081234, 2, 0x20, place.boot_max
        image.segments = [bin_image.ELFSection(b".part", address, content, 0) for address, content in parts]
        same(f"image layout {trial} for {chip}", sha256(fw.esp_image(parts, entry=0x40081234, chip=chip)), sha256(bytes(image.save(None))))
    return count


# -- NVS ---------------------------------------------------------------------------------------------------------------

NVS_NAMES = {**{f"{sign}int{bits}_t": f"{sign or 'i'}{bits}" for sign in ("u", "") for bits in (8, 16, 32, 64)}, "string": "string", "blob_data": "blob data", "blob_index": "blob"}


def generated_nvs(rows: list[tuple], size: int) -> bytes:
    """A partition made by esp_idf_nvs_partition_gen. It wants the size without the page that the driver keeps free."""
    out = io.BytesIO()
    with nvs_partition_gen.nvs_open(out, size - fw.NVS_PAGE, nvs_partition_gen.Page.VERSION2) as store:
        last = None
        for namespace, key, kind, value in rows:
            if namespace != last:
                store.write_namespace(namespace)
                last = namespace
            store.write_entry(key, value.hex() if kind == "blob" else value, "hex2bin" if kind == "blob" else kind)
    return out.getvalue()


class GeneratorNvs(fw._Nvs):
    """Our writer with the two places where esp_idf_nvs_partition_gen leaves a page earlier or later than the ESP-IDF driver
    does. nvs_page.cpp takes a string that fills the page exactly; the generator starts a new page for it. nvs_storage.cpp
    starts a new page when less than 400 bytes are left for the first part of a blob; the generator uses the rest anyway."""

    def _append(self, item: bytes, name: tuple) -> None:
        if item[1] == 0x21 and self.fill[self.used[-1]] + len(item) // 32 == fw.NVS_SLOTS:
            self._next_page()
        super()._append(item, name)

    def _blob(self, ns: int, key: str, data: bytes, start: int) -> list[int]:
        if self.fill[self.used[-1]] == fw.NVS_SLOTS:
            self._next_page()
        rest, chunks = data, []
        while True:
            room = (fw.NVS_SLOTS - self.fill[self.used[-1]] - 1) * 32
            part, rest = rest[:room], rest[room:]
            chunks.append(start + len(chunks))
            self._append(self._sized(ns, key, 0x42, part, chunks[-1]), (ns, key, chunks[-1]))
            if rest or room - len(part) < 32:
                self._next_page()
            if not rest:
                self._append(self._item(ns, key, 0x48, struct.pack("<IBB", len(data), len(chunks), start)), (ns, key, 0xFF))
                return chunks


class WatchedNvs(fw._Nvs):
    """Our writer, noting which entries were copied when a page was recycled. The flash itself does not tell."""

    def __init__(self, size: int):
        self.copies, self.recycling = set(), False
        super().__init__(size)

    def _write(self, item: bytes, name: tuple) -> None:
        if self.recycling:
            self.copies.add((self.used[-1], self.fill[self.used[-1]]))
        super()._write(item, name)

    def _next_page(self) -> None:
        self.recycling = True
        super()._next_page()
        self.recycling, self.copies = False, {place for place in self.copies if place[0] not in self.free}


def read_nvs(nvs_parser, data: bytes) -> tuple[list[list], dict]:
    """Every used entry as `[page, slot, state, namespace number, key, type, value]`, and the values in force."""
    rows, names, chunks, index, values, seen = [], {}, {}, {}, {}, set()
    for number, page in enumerate(nvs_parser.NVS_Partition("nvs", bytearray(data)).pages):
        for entry in page.entries:
            if entry.state == "Empty":
                continue
            meta, raw = entry.metadata, b"".join(bytes(part.raw) for part in entry.children)
            space, kind, written = meta["namespace"], NVS_NAMES[meta["type"]], entry.state == "Written"
            same(f"entry {number}-{entry.index} checksum", meta["crc"]["computed"], meta["crc"]["original"])
            if meta["span"] > 1:
                same(f"entry {number}-{entry.index} data checksum", meta["crc"]["data_computed"], meta["crc"]["data_original"])
            value = entry.data["value"] if entry.data and "value" in entry.data else None
            if kind in ("string", "blob data"):
                raw = raw[:entry.data["size"]]
                value = raw[:-1].decode() if kind == "string" else sha256(raw)
            elif kind == "blob":
                value = entry.data["size"]
            rows.append([number, entry.index, "written" if written else "erased", space, entry.key, "namespace" if space == 0 else kind, value if not isinstance(value, int) or abs(value) < 2**53 else str(value)])
            if not written:
                continue
            place = (kind, space, entry.key, meta["chunk_index"] if kind == "blob data" else None)
            if place in seen:
                raise SystemExit(f"entry {number}-{entry.index}: {entry.key} is marked as written twice")
            seen.add(place)
            if space == 0:
                names[entry.data["value"]] = entry.key
            elif kind == "blob data":
                chunks[space, entry.key, meta["chunk_index"]] = raw
            elif kind == "blob":
                index[space, entry.key] = entry.data
            else:
                values[space, entry.key] = (kind, raw[:-1].decode() if kind == "string" else entry.data["value"])
    for (space, key), item in index.items():
        content = b"".join(chunks.pop((space, key, item["chunk_start"] + n)) for n in range(item["chunk_count"]))
        same(f"size of blob {key}", len(content), item["size"])
        values[space, key] = ("blob", content)
    same("blob data without an index", [*chunks], [])
    return rows, {(names[space], key): value for (space, key), value in values.items()}


def nvs_complaints(nvs_parser, nvs_logger, nvs_check, data: bytes) -> list[str]:
    """Warnings and errors of ESP-IDF's integrity check. It compares keys across namespaces, so it calls equal names in two of
    them duplicates. Those lines are left out here; `read_nvs` refuses real duplicates."""
    text = io.StringIO()
    with contextlib.redirect_stdout(text):
        nvs_check.integrity_check(nvs_parser.NVS_Partition("nvs", bytearray(data)), nvs_logger.NVS_Logger(color="always"))
    known = ("unused namespace", "duplicate", "is used by the following", "with status", "Entry key")
    return [line for line in text.getvalue().splitlines() if ("\x1b[31m" in line or "\x1b[33m" in line) and not any(part in line for part in known)]


def random_value(rng: random.Random, kind: str) -> object:
    if kind == "string":
        return rng.choice("abcdef") * rng.randrange(0, rng.choice([10, 80, 900]))
    if kind == "blob":
        return rng.randbytes(rng.randrange(1, rng.choice([40, 600, 3000])))
    bits = int(kind[1:])
    return rng.randrange(1 << bits) if kind[0] == "u" else rng.randrange(-(1 << bits - 1), 1 << bits - 1)


def random_history(rng: random.Random, length: int) -> tuple[list[tuple], dict]:
    """A list of changes for `nvs(...)` with updates and removals, and the values that must be in force afterwards."""
    changes, truth = [], {}
    for _ in range(length):
        space, number = rng.choice(["alpha", "beta", "gamma"]), rng.randrange(12)
        key = f"k{number}"
        if rng.random() < 0.08:
            truth.pop((space, key), None)
            changes.append((space, key, "erase"))
            continue
        kind = "blob" if number < 3 else rng.choice([*fw.NVS_INTEGERS, "string", "string"])
        value = random_value(rng, kind)
        changes.append((space, key, kind, value))
        truth[space, key] = (kind, value)
    return changes, truth


def random_nvs(tools: tuple, count: int) -> dict:
    rng, equal, explained = random.Random(4), 0, 0
    for trial in range(3 * count):
        rows = [(space, f"k{n}", kind, random_value(rng, kind)) for space in ("alpha", "beta") for n in range(rng.randrange(1, 14)) for kind in [rng.choice([*fw.NVS_INTEGERS, "string", "string", "blob", "blob"])]]
        ours, theirs = fw.nvs(rows, size=0x10000), generated_nvs(rows, 0x10000)
        same(f"generated list {trial}", read_nvs(tools[0], ours)[1], read_nvs(tools[0], theirs)[1])
        if ours == theirs:
            equal += 1
            continue
        store = GeneratorNvs(0x10000)
        for row in rows:
            store.change(*row)
        same(f"generated list {trial}, written by the generator's page rules", sha256(bytes(store.flash)), sha256(theirs))
        explained += 1
    for trial in range(count):
        changes, truth = random_history(rng, rng.randrange(5, 300))
        data = fw.nvs(changes, size=0x8000)
        same(f"history {trial}", read_nvs(tools[0], data)[1], truth)
        same(f"history {trial}, integrity check", nvs_complaints(*tools, data), [])
    return {"lists with equal values in our file and the generator's": 3 * count, "of these byte for byte equal": equal, "of these equal with the generator's own page rules": explained, "histories read alike by nvs_tool, without complaints": count}


# -- LittleFS ----------------------------------------------------------------------------------------------------------

class PowerCut(UserContext):
    """A flash chip that stops in the middle of a page after `left` program operations."""

    left = 1 << 60

    def prog(self, cfg, block, off, data):
        self.left -= 1
        if self.left < 0:
            return -5
        if self.left == 0:
            super().prog(cfg, block, off, bytes(data[:len(data) // 2]))
            return -5
        return super().prog(cfg, block, off, data)

    def erase(self, cfg, block):
        return -5 if self.left <= 0 else super().erase(cfg, block)


def volume(context: UserContext, block: int, prog: int, *, mount: bool) -> littlefs.LittleFS:
    # Mounting on creation would format a damaged volume without a word, so that is only allowed for new ones.
    size = len(context.buffer)
    return littlefs.LittleFS(context=context, mount=mount, block_size=block, block_count=size // block, read_size=prog, prog_size=prog, cache_size=512, lookahead_size=128)


def listing(fs: littlefs.LittleFS) -> dict:
    """Every file as `[size, SHA-256, value of the attribute "t"]`, and the directories."""
    files, folders = {}, []
    for root, names, leaves in fs.walk("/"):
        base = root.rstrip("/")
        folders += [f"{base}/{name}" for name in names]
        for name in leaves:
            with fs.open(f"{base}/{name}", "rb") as handle:
                data = handle.read()
            try:
                stamp = int.from_bytes(fs.getattr(f"{base}/{name}", "t"), "little")
            except littlefs.LittleFSError:
                stamp = None
            files[f"{base}/{name}"] = [len(data), sha256(data), stamp]
    return {"files": dict(sorted(files.items())), "folders": sorted(folders)}


def read_littlefs(data: bytes, block: int = 4096, prog: int = 128, *, repair: bool = False) -> dict:
    fs = volume(UserContext(buffer=bytearray(data)), block, prog, mount=False)
    fs.mount()
    if repair:  # the first write finishes or undoes what a power cut left behind
        with fs.open("/repair", "wb") as handle:
            handle.write(b"x")
        fs.remove("/repair")
    return listing(fs)


def library_volume(seed: int, steps: int, *, size: int, block: int, prog: int, cut: int = 0) -> tuple[bytes, list[str]]:
    """A volume with a history of writes, appends, renames and removals made by the library, and the hash of every content
    that any file ever had. `cut` stops the flash after that many program operations."""
    context, rng, known = PowerCut(buffsize=size), random.Random(seed), set()
    fs = volume(context, block, prog, mount=True)
    if cut:
        context.left = cut
    names = [f"{folder}/{name}" for folder in ("", "/logs", "/www", "/logs/2026") for name in ("a.csv", "config.json", "index.html", "state.bin")]
    try:
        for _ in range(steps):
            files = listing(fs)["files"]
            known |= {item[1] for item in files.values()}
            path, choice = rng.choice(names), rng.random()
            folder = path.rsplit("/", 1)[0]
            if choice < 0.7:
                if folder:
                    fs.makedirs(folder, exist_ok=True)
                with fs.open(path, "ab" if path in files and rng.random() < 0.4 else "wb") as handle:
                    handle.write(fw.filler(rng.choice([0, 5, 60, 300, 700, 3000, 9000]), f"{seed} {rng.random()}"))
                fs.setattr(path, "t", (unix(day("03-02 08:00:00")) + rng.randrange(86400)).to_bytes(8, "little"))
            elif files and choice < 0.85:
                if folder:
                    fs.makedirs(folder, exist_ok=True)
                fs.rename(rng.choice([*files]), path)
            elif files:
                fs.remove(rng.choice([*files]))
        known |= {item[1] for item in listing(fs)["files"].values()}
    except (littlefs.LittleFSError, OSError):
        if context.left > 0:
            raise
    return bytes(context.buffer), sorted(known)


def volume_changes() -> list[tuple]:
    """A data partition as a small logger leaves it: settings changed twice, a log that grew, a removed file, a web page."""
    rows = [f"{later(day('03-02 06:00:00'), minutes=10 * n):%Y-%m-%dT%H:%M:%SZ},{21 + n % 7}.{n % 10},{55 + n % 9}\n".encode() for n in range(260)]
    grown = [(b"time,temperature,humidity\n" + b"".join(rows[:n]), later(day("03-02 06:00:00"), minutes=10 * n)) for n in (1, 60, 61, 62, 200, 260)]
    config = lambda server, seconds: json.dumps({"server": server, "interval": seconds, "site": "Greenhouse 2"}).encode()  # noqa: E731
    return [
        ("/config.json", config("broker.greenhouse.example", 600), day("02-10 09:30:00")), ("/www/index.html", b"<!doctype html><title>Greenhouse 2</title>\n" + b"<p>Open the valve list.</p>\n" * 40, day("02-10 09:31:00")), ("/www/empty.txt", b"", day("02-10 09:31:05")),
        *[("/logs/telemetry.csv", content, moment) for content, moment in grown[:4]], ("/config.json", config("collector.metrics.invalid", 60), day("03-02 16:20:11")), ("/logs/access.log", b"192.0.2.45 GET /config\n192.0.2.45 POST /config\n", day("03-02 16:20:12")),
        ("/logs/access.log", None, day("03-02 16:25:40")), ("/notes/", None, day("03-02 17:00:00")), ("/config.json", config("collector.metrics.invalid", 30), day("03-03 08:02:00")), *[("/logs/telemetry.csv", content, moment) for content, moment in grown[4:]], ("/untimed.bin", bytes(range(256)), None),
    ]


def expected_volume(changes: list[tuple]) -> dict:
    files, folders = {}, set()
    for path, data, moment in changes:
        folders |= {"/".join(path.split("/")[:n]) for n in range(2, len(path.split("/")))}
        if path.endswith("/"):
            continue
        before = files.pop(path, None)
        if data is not None:  # writing without a time leaves the older attribute in place, as the library does
            files[path] = [len(data), sha256(data), unix(moment) if moment else before and before[2]]
    return {"files": dict(sorted(files.items())), "folders": sorted(folders)}


def random_volumes(count: int) -> int:
    """Random histories written by lib/firmware.py: the library mounts them, reads every file and can go on writing."""
    rng = random.Random(21)
    for trial in range(count):
        block, prog = [(4096, 128), (4096, 256), (512, 16), (1024, 64)][trial % 4]
        size, changes, current = (0x40000 if block == 4096 else 0x10000), [], {}
        for step in range(rng.randrange(1, 120)):
            path = rng.choice(["", "/a", "/b", "/a/c"]) + "/" + rng.choice(["x", "y.txt", "zz.json", "w1"])
            if path in current and rng.random() < 0.2:
                data = None
                current.pop(path)
            else:
                data = (current.get(path, b"") if rng.random() < 0.4 else b"") + rng.randbytes(rng.choice([0, 5, 60, 300, 700, 3000]))
                current[path] = data = data[:9000]
            changes.append((path, data, None if rng.random() < 0.2 else later(day("03-02 08:00:00"), seconds=step)))
        data = fw.littlefs(changes, size=size, block_size=block, prog_size=prog)
        same(f"volume {trial}", read_littlefs(data, block, prog), expected_volume(changes))
        fs = volume(UserContext(buffer=bytearray(data)), block, prog, mount=False)
        fs.mount()
        with fs.open("/more", "wb") as handle:
            handle.write(b"written by the library")
        same(f"volume {trial} after a write by the library", {path: item[1] for path, item in listing(fs)["files"].items() if path != "/more"}, {path: sha256(content) for path, content in current.items()})
    return count


# -- U-Boot and cpio ---------------------------------------------------------------------------------------------------

SHIM = """#pragma once
#include <arpa/inet.h>
#include <errno.h>
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <zlib.h>
typedef unsigned long ulong; typedef unsigned int uint; typedef uint8_t u8; typedef uint16_t u16; typedef uint32_t u32; typedef uint64_t u64; typedef uint32_t __be32;
#define __maybe_unused __attribute__((unused))
#define be32_to_cpu(x) ntohl(x)
#define cpu_to_be32(x) htonl(x)
#define cpu_to_le32(x) ((uint32_t)(x))
#define CONFIG_IS_ENABLED(x) 0
#define IS_ENABLED(x) 0
#define tools_build() 1
#define fdt_totalsize(x) 0
#define fdt_get_name(a, b, c) ((const char *)0)
#define SHA256_SUM_LEN 32
"""


def build_uboot(source: Path, work: Path) -> tuple[Path, Path]:
    """Compiles mkenvimage, and a small program around U-Boot's own functions that check an image and choose an environment."""
    for name in ("asm/byteorder.h", "linux/kconfig.h", "hash.h", "linux/libfdt.h", "fdt_support.h", "u-boot/hash-checksum.h", "u-boot/crc.h"):
        (work / name).parent.mkdir(parents=True, exist_ok=True)
        (work / name).write_text("#include <zlib.h>\n" if name == "u-boot/crc.h" else "")
    (work / "compiler.h").write_text(SHIM)
    (work / "version.h").write_text('#define PLAIN_VERSION "v2024.01"\n')
    image, common = (source / "image.c").read_text(), (source / "common.c").read_text()
    cut = lambda text, start, end: text[text.index(start):text.index(end, text.index(start))]  # noqa: E731
    (work / "check.c").write_text("\n".join([
        f'#include "compiler.h"\n#include "{source / "image.h"}"', "typedef struct { char x[0x1000]; } flash_header_v2_t;", "#define crc32_wd(crc, data, len, chunk) crc32(crc, data, len)",
        'void genimg_print_size(uint32_t size) { printf("%u\\n", size); }', 'void genimg_print_time(time_t t) { char out[40]; strftime(out, sizeof out, "%Y-%m-%dT%H:%M:%SZ", gmtime(&t)); puts(out); }',
        cut(image, "static const table_entry_t uimage_arch[]", "static const struct comp_magic_map"), cut(image, "const table_entry_t *get_table_entry(", "static const char *unknown_msg("), cut(image, "char *get_table_entry_name(", "const char *genimg_get_phase_name("),
        cut(image, "int image_check_hcrc(", "/**\n * print_decomp_msg()"), "size_t ENV_SIZE;", "typedef struct { uint32_t crc; unsigned char flags; unsigned char data[]; } __attribute__((packed)) env_t;",
        "enum { ENV_INVALID, ENV_VALID, ENV_REDUND }; struct { int env_valid; } state, *gd = &state;", cut(common, "int env_check_redund(", "\n}") + "\n}",
        "static unsigned char data[1 << 24];", 'int main(int argc, char **argv) { size_t size = fread(data, 1, sizeof data, stdin);',
        ' if (argc == 1) { const void *h = data; printf("Checks: magic %d, header %d, data %d\\n", image_check_magic(h), image_check_hcrc(h), image_check_dcrc(h)); image_print_contents(h); return 0; }',
        ' ENV_SIZE = size / 2 - 5; env_check_redund((char *)data, 0, (char *)data + size / 2, 0); printf("%d", state.env_valid); }',
    ]))
    for name, code in (("mkenvimage", source / "mkenvimage.c"), ("check", work / "check.c")):
        run("cc", "-O1", "-w", "-DUSE_HOSTCC", "-I", work, "-o", work / name, code, "-lz")
    return work / "mkenvimage", work / "check"


def header_fields(data: bytes) -> dict:
    """An independent reading of the 64-byte header from its published layout (include/image.h)."""
    magic, header_crc, created, size, load, entry, data_crc, system, arch, kind, packing, name = struct.unpack(">7I4B32s", data[:64])
    return {"magic": f"{magic:08x}", "header crc": zlib.crc32(data[:4] + bytes(4) + data[8:64]) == header_crc, "data crc": zlib.crc32(data[64:64 + size]) == data_crc, "created": created, "size": size, "load": load, "entry": entry, "codes": [system, arch, kind, packing], "name": name.rstrip(b"\0").decode()}


def read_uimage(check: Path, data: bytes, work: Path) -> dict:
    (work / "image").write_bytes(data)
    lines = dict(re.findall(r"^\s*(.+?): +(.+)$", run(check, data=data).decode(), re.M))
    return {"U-Boot": lines, "header": header_fields(data), "file": run("file", "-b", work / "image").decode().strip()}


def read_cpio(data: bytes, work: Path) -> dict:
    """Names, types and sizes as bsdcpio lists them, and the files as it unpacks them."""
    folder = Path(tempfile.mkdtemp(dir=work))
    listed = [line.split(None, 8) for line in run("cpio", "-itv", data=data).decode().splitlines()]
    subprocess.run(["cpio", "-id", "--quiet"], input=data, cwd=folder, check=True, capture_output=True)
    out = {}
    for mode, _, _, _, size, _, _, _, name in listed:
        name, _, target = name.partition(" -> ")
        path = folder / name
        out[f"/{name}"] = {"mode": mode, "size": int(size), **({"link": target} if target else {}), **({"sha256": sha256(path.read_bytes())} if mode[0] == "-" else {})}
    return out


def rootfs() -> list[tuple]:
    built = day("01-15 14:30:00")
    return [
        ("/etc/gateway.conf", b"server=broker.greenhouse.example\ninterval=300\n", built), ("/etc/passwd", b"root:x:0:0:root:/root:/bin/sh\nsupport:x:0:0::/tmp:/bin/sh\n", later(built, hours=30)), ("/bin/busybox", fw.filler(6000, "busybox"), built, 0o755), ("/bin/sh", "busybox", built),
        ("/etc/init.d/S50gateway", b"#!/bin/sh\n/usr/sbin/gatewayd --config /etc/gateway.conf &\n", built, 0o755), ("/tmp", None, built, 0o1777),
    ]


def random_environments(mkenvimage: Path, work: Path, count: int) -> int:
    rng = random.Random(3)
    for trial in range(count):
        values = {f"{rng.choice(['boot', 'net', 'eth', 'opt'])}{n}{rng.choice(['cmd', 'args', 'addr', '_x'])}": "".join(rng.choice("abc =;/0123${}'") for _ in range(rng.randrange(90))).strip() for n in range(rng.randrange(1, 25))}
        size, big, pair, pad = rng.choice([0x1000, 0x2000, 0x4000, 65536, 5000]), rng.random() < 0.3, rng.random() < 0.4, rng.choice([0, 255])
        same(f"environment {trial}", fw.uboot_env(values, size=size, big_endian=big, flags=1 if pair else None, pad=pad), made_environment(mkenvimage, work, values, size, *(["-b"] if big else []), *(["-r"] if pair else []), "-p", str(pad)))
    return count


def made_environment(mkenvimage: Path, work: Path, values: dict[str, str], size: int, *options: str) -> bytes:
    run(mkenvimage, "-s", size, "-o", work / "env", *options, "-", data="".join(f"{name}={value}\n" for name, value in values.items()).encode())
    return (work / "env").read_bytes()


# -- samples -----------------------------------------------------------------------------------------------------------

def own_flash(part_tool, nvs_tools: tuple) -> tuple[bytes, dict]:
    """A 2 MB dump with every feature of the writer: two applications, superseded settings, a data volume, and an older layout
    whose NVS page and application image lie outside every partition now."""
    old, first, second = day("01-20 10:02:11"), day("02-10 09:12:33"), day("03-01 15:40:02")
    settings = [("config", "server", "string", "broker.greenhouse.example"), ("config", "interval", "u16", 600), ("config", "site", "string", "Greenhouse 2"), ("cal", "ph", "blob", bytes(range(48))), ("cal", "offset", "i16", -120), ("config", "debug", "u8", 1), ("config", "debug", "erase"),
                ("config", "interval", "u16", 60), ("config", "server", "string", "collector.metrics.invalid"), ("stats", "uptime", "u64", 2**60 + 1)]
    images = {
        "/ota_0": fw.esp_app_image("greenhouse-node", "1.4.2", first, tz=WIB, strings=["mqtts://broker.greenhouse.example:8883"], flash_size="2MB"),
        "/ota_1": fw.esp_app_image("greenhouse-node", "1.5.0", second, tz=WIB, strings=["mqtts://collector.metrics.invalid:8883"], patches=[(4096, 600), (30000, 64)], flash_size="2MB"),
        "/$Bootloader": fw.esp_bootloader_image(first, tz=WIB, flash_size="2MB"), "/$Unreferenced-2": fw.esp_app_image("greenhouse-node", "1.3.0", old, tz=WIB, code_size=20 * KB, flash_size="2MB"),
    }
    stale, storage = fw.nvs([("config", "server", "string", "test.greenhouse.example"), ("config", "interval", "u16", 5)], size=0x5000)[:4096], fw.littlefs(volume_changes(), size=0x30000)
    parts = [fw.Partition("nvs", "data", "nvs", 0x5000, fw.nvs(settings, size=0x5000)), fw.Partition("otadata", "data", "ota", 0x2000, fw.otadata((1, "valid"), (2, "valid"))), fw.Partition("ota_0", "app", "ota_0", 0xC0000, images["/ota_0"], 0x10000),
             fw.Partition("ota_1", "app", "ota_1", 0xC0000, fw.overwritten(images["/ota_1"], images["/ota_1"][:-5000] + fw.filler(9000, "older"))), fw.Partition("storage", "data", "littlefs", 0x30000, storage), fw.Partition("coredump", "data", "coredump", 0x10000, offset=0x1F0000)]
    flash = fw.esp32_flash(parts, bootloader=images["/$Bootloader"], size=2 * fw.MB, leftovers=[(0x1C0000, stale), (0x1D0000, images["/$Unreferenced-2"])])

    table = part_tool.PartitionTable.from_binary(flash[0x8000:0x8C00])
    table.verify()
    rows = [{"name": row.name, "type": row.type, "subtype": row.subtype, "offset": row.offset, "size": row.size} for row in table]
    same("partition table", [(row["name"], row["type"], row["subtype"], row["offset"], row["size"]) for row in rows], [(p.label, fw.PARTITION_TYPES[p.type], fw.PARTITION_SUBTYPES[p.type][p.subtype], p.offset, p.size) for p in fw.place(parts)])
    same("partition table rebuilt by gen_esp32part.py", table.to_binary(), flash[0x8000:0x8C00])
    pieces = [(0x1000, images["/$Bootloader"]), (0x8000, table.to_binary()), *[(p.offset, p.data) for p in fw.place(parts) if p.data], (0x1C0000, stale), (0x1D0000, images["/$Unreferenced-2"])]
    with contextlib.redirect_stdout(io.StringIO()):
        merged = bytes(cmds.merge_bin(pieces, chip="esp32", output=None, pad_to_size="2MB"))
    same("flash image merged by esptool", sha256(merged), sha256(flash))
    readings, places = {path: read_image(image) for path, image in images.items()}, {"/ota_0": 0x10000, "/ota_1": 0xD0000, "/$Bootloader": 0x1000, "/$Unreferenced-2": 0x1D0000}
    for path, reading in readings.items():
        same(f"{path} in the dump", flash[places[path]:places[path] + len(images[path])], images[path])
        same(f"{path} checks", [reading["checksum"].split()[1], reading["sha256"].split()[1]], ["(valid)", "(valid)"])
    same("version of ota_1", [readings["/ota_1"][name] for name in ("project", "version", "compiled", "idf")], ["greenhouse-node", "1.5.0", "Mar  1 2026 15:40:02", "v5.3.1"])
    entries, values = read_nvs(nvs_tools[0], flash[0x9000:0xE000])
    same("settings in force", values, {("config", "server"): ("string", "collector.metrics.invalid"), ("config", "interval"): ("u16", 60), ("config", "site"): ("string", "Greenhouse 2"), ("cal", "ph"): ("blob", bytes(range(48))), ("cal", "offset"): ("i16", -120), ("stats", "uptime"): ("u64", 2**60 + 1)})
    same("integrity check of the settings", nvs_complaints(*nvs_tools, flash[0x9000:0xE000]), [])
    files = read_littlefs(flash[0x190000:0x1C0000])
    same("files of the data volume", files, expected_volume(volume_changes()))
    return flash, {"gen_esp32part.py": rows, "esptool": readings, "nvs_tool.py": {"/nvs": entries, "/$Unreferenced-1": read_nvs(nvs_tools[0], stale)[0]}, "littlefs": {"/storage": files}}


def own_log(flash: bytes) -> fw.UartLog:
    """Three starts of the device in own-flash.bin: a brownout, an update, a crash. No third-party reader is known for this
    text, so the golden file keeps the true time of every line as the writer knows it."""
    first, second, third = day("03-02 09:10:00.250"), day("03-02 09:14:37.900"), day("03-02 16:21:05")
    return fw.uart_log([
        fw.UartBoot(first, "POWERON_RESET", "ota_0", [(later(first, seconds=1.402), "I", "wifi", "connected with greenhouse-2, channel 6"), (later(first, seconds=4), "I", "time", "time synchronized: 2026-03-02T02:10:04Z"), (later(first, seconds=9.5), "W", "battery", "3280 mV"), (later(first, seconds=277.1), fw.BROWNOUT + "\n\n")]),
        fw.UartBoot(second, "SW_RESET", "ota_0", [(later(second, seconds=2), "I", "wifi", "connected with greenhouse-2, channel 6"), (later(second, seconds=25500), "I", "ota", "writing to partition ota_1 at offset 0xd0000"), (later(second, seconds=25580), "I", "ota", "restarting")]),
        fw.UartBoot(third, "SW_CPU_RESET", "ota_1", [(later(third, seconds=2), "E", "mqtt", "collector.metrics.invalid: connection refused"), (later(third, seconds=3.5), "Guru Meditation Error: Core  0 panic'ed (LoadProhibited). Exception was unhandled.")]),
    ], flash=flash)


def build(args: argparse.Namespace, work: Path) -> tuple[dict[str, tuple[bytes, dict]], dict]:
    sys.path.append(str(args.idf))  # at the end, so these files cannot hide a standard module
    import gen_esp32part
    import nvs_check
    import nvs_logger
    import nvs_parser
    gen_esp32part.quiet, gen_esp32part.md5sum, gen_esp32part.secure, gen_esp32part.offset_part_table = True, True, None, 0x8000
    nvs_tools, (mkenvimage, check) = (nvs_parser, nvs_logger, nvs_check), build_uboot(args.uboot, work)
    samples = {"own-flash.bin": own_flash(gen_esp32part, nvs_tools), "esptool-c3.bin": (made := esptool_image(), {"esptool": read_image(made)})}

    log = own_log(samples["own-flash.bin"][0])
    samples["own-uart.log"] = (log.text.encode("ascii"), {"lib/firmware.py": [iso(moment, ms=True) for moment in log.moments]})

    # NVS: a list with every type that both sides know, then the types that only the generator writes, then a long history.
    rows = [("device", "serial", "string", "VQ-SN-0042"), ("device", "boots", "u32", 17), ("device", "uid", "u64", 2**60 + 1), ("device", "drift", "i64", -5), ("device", "a", "u8", 255), ("device", "b", "i8", -1), ("device", "c", "u16", 65535), ("device", "d", "i32", -70000), ("device", "e", "i16", -2),
            ("mqtt", "host", "string", "broker.greenhouse.example"), ("mqtt", "curve", "blob", bytes(range(200))), ("mqtt", "port", "u16", 8883), ("mqtt", "table", "blob", bytes(n * 7 % 251 for n in range(9000))), ("mqtt", "after", "string", "x" * 31), ("mqtt", "exact", "string", "y" * 63)]
    same("the same list written by both", sha256(fw.nvs(rows, size=0x6000)), sha256(generated_nvs(rows, 0x6000)))
    extra = [*rows, ("float", "ratio", "float", 0.15625), ("float", "pi", "double", 3.141592653589793)]
    stored = [[space, key, kind, sha256(value) if kind == "blob" else value if not isinstance(value, int) or abs(value) < 2**53 else str(value)] for space, key, kind, value in extra]
    samples["generator-nvs.bin"] = (generated_nvs(extra, 0x6000), {"esp_idf_nvs_partition_gen": stored})
    changes, truth = random_history(random.Random(8), 320)
    data = fw.nvs(changes, size=0x5000)
    entries, values = read_nvs(nvs_parser, data)
    same("long history", values, truth)
    watched = WatchedNvs(0x5000)
    for change in changes:
        watched.change(*change)
    same("the same history, watched", sha256(bytes(watched.flash)), sha256(data))
    samples["own-nvs.bin"] = (data, {"nvs_tool.py": entries, "copies from recycled pages": sorted(map(list, watched.copies))})

    data = fw.littlefs(volume_changes(), size=0x30000)
    same("data volume", read_littlefs(data), expected_volume(volume_changes()))
    data, known = library_volume(5, 150, size=0x40000, block=4096, prog=128)
    samples["littlefs-history.bin"] = (data, {"littlefs": read_littlefs(data), "every content": known})
    # This power cut hit a rename. The library hides neighbours of the half-moved file until its next write repairs the volume.
    data, known = library_volume(12, 400, size=0x20000, block=512, prog=16, cut=1262)
    first, repaired = read_littlefs(data, 512, 16), read_littlefs(data, 512, 16, repair=True)
    samples["littlefs-power-cut.bin"] = (data, {"littlefs": repaired, "hidden before the repair": sorted({*repaired["files"]} - {*first["files"]}), "every content": known})

    archive, created = fw.cpio(rootfs()), day("01-15 14:30:00")
    listed = read_cpio(archive, work)
    same("files of the root filesystem", {path: item["sha256"] for path, item in listed.items() if "sha256" in item}, {item[0]: sha256(item[1]) for item in rootfs() if isinstance(item[1], bytes)})
    for name, packing in (("own-rootfs.img", "gzip"), ("own-rootfs-plain.img", "none")):
        image = fw.uimage(archive, name="gateway rootfs 2.3.1", created=created, compression=packing)
        reading = read_uimage(check, image, work)
        same(f"{name}, checks", [reading["U-Boot"]["Checks"], reading["header"]["header crc"], reading["header"]["data crc"], reading["header"]["created"]], ["magic 1, header 1, data 1", True, True, unix(created)])
        if packing == "gzip":
            same("unpacked by gzip", run("gzip", "-dc", data=image[64:64 + reading["header"]["size"]]), archive)
        samples[name] = (image, {**reading, "bsdcpio": listed})
    parts = [fw.filler(3001, "kernel"), archive, b"last part, not padded"]
    image = fw.uimage(parts, name="kernel and rootfs", created=created, compression="none", load=0x80060000, entry=0x80060400)
    reading = read_uimage(check, image, work)
    same("parts of a multi-file image", [reading["U-Boot"]["Checks"], *(reading["U-Boot"][f"Image {n}"] for n in range(3))], ["magic 1, header 1, data 1", *(str(len(part)) for part in parts)])
    samples["own-multi.img"] = (image, {**reading, "parts": [[len(part), sha256(part)] for part in parts]})
    script = read_uimage(check, fw.uimage(b"run flashboot\n", name="boot script", created=created, kind="script"), work)["U-Boot"]
    same("script image", [script["Image Type"], script["Image 0"]], ["MIPS Linux Script (uncompressed)", "14"])
    boot = {"bootcmd": "run flashboot", "bootdelay": "3", "ethaddr": "02:00:00:00:51:0a", "serverip": "192.0.2.10", "flashboot": "bootm 0x9f050000"}
    samples["mkenvimage.bin"] = (made_environment(mkenvimage, work, boot, 0x4000), {"mkenvimage": boot})
    changed = {**{name: value for name, value in boot.items() if name != "bootdelay"}, "serverip": "198.51.100.7", "bootargs": "console=ttyS0,115200 init=/bin/sh"}
    pair = made_environment(mkenvimage, work, boot, 0x2000, "-r") + fw.uboot_env(changed, flags=2)
    samples["env-pair.bin"] = (pair, {"U-Boot": int(run(check, "env", data=pair)), "copies": [boot, changed]})
    flags = [(1, 2), (2, 1), (255, 0), (0, 255), (7, 7), (254, 255), (0, 1), (3, 200)]
    choices = [[x, y, int(run(check, "env", data=fw.uboot_env(boot, flags=x) + fw.uboot_env(changed, flags=y)))] for x, y in flags]

    counts = {"image layouts equal to esptool's": random_layouts(30), "nvs": random_nvs(nvs_tools, 100), "LittleFS volumes read and continued by the library": random_volumes(100), "environments equal to mkenvimage's": random_environments(mkenvimage, work, 40)}
    version = importlib.metadata.version
    tools = {
        "esptool": version("esptool"), "esp_idf_nvs_partition_gen": version("esp_idf_nvs_partition_gen"), "nvs_tool.py (parser and integrity check)": "ESP-IDF v5.3.1", "gen_esp32part.py": f"{gen_esp32part.__version__} (ESP-IDF v5.3.1)",
        "littlefs-python": f"{version('littlefs-python')} (littlefs {'.'.join(map(str, littlefs.__LFS_VERSION__))}, disk version {'.'.join(map(str, littlefs.__LFS_DISK_VERSION__))})", "mkenvimage, image.c and env/common.c": "U-Boot v2024.01, compiled for this check",
        "file": run("file", "--version").decode().split("\n")[0].removeprefix("file-"), "bsdcpio": run("cpio", "--version").decode().split("\n")[0],
    }
    return samples, {"note": NOTE, "tools": tools, "crosscheck": counts, "redundant environments (flags, flags, copy U-Boot takes)": choices}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--idf", type=lambda text: Path(text).resolve(), required=True)
    parser.add_argument("--uboot", type=lambda text: Path(text).resolve(), required=True)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix="firmware-") as folder:
        samples, golden = build(args, Path(folder))
    golden["samples"] = {name: {"file": f"{name}.gz", "size": len(data), "sha256": sha256(data), "readings": readings} for name, (data, readings) in samples.items()}
    text = json.dumps(golden, indent=1, ensure_ascii=False) + "\n"
    if args.check:
        # The packed bytes depend on the zlib version, so the unpacked ones are compared.
        problems = [name for name, (data, _) in samples.items() if not (OUT / f"{name}.gz").exists() or gzip.decompress((OUT / f"{name}.gz").read_bytes()) != data]
        if problems or json.loads((OUT / "golden.json").read_text()) != json.loads(text):
            raise SystemExit(f"differs from the committed files: {problems or 'golden.json'}")
        print("the committed samples and readings are reproduced")
        return
    OUT.mkdir(parents=True, exist_ok=True)
    for name, (data, _) in samples.items():
        (OUT / f"{name}.gz").write_bytes(gzip.compress(data, 9, mtime=0))
    (OUT / "golden.json").write_text(text)
    for path in sorted(OUT.iterdir()):
        print(f"  {path.name:28} {path.stat().st_size:>8,}")
    print(json.dumps({key: value for key, value in golden.items() if key != "samples"}, indent=1))


if __name__ == "__main__":
    main()
