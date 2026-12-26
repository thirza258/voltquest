"""Writes E01, VMDK and VHDX samples and records how libewf, libvmdk, libvhdi, dissect and qemu-img read them.

Run in a scratch environment that has pyewf, pyvmdk, pyvhdi, dissect.evidence and dissect.hypervisor (no project dependencies):
    <venv>/bin/python scripts/forensics_cases/crosscheck/images.py [--ewftools DIR] [--qemu-img FILE] [--renew]

`own-*` samples come from lib/images.py and are written on every run. `ewfacquire-*` and `qemu-*` samples were written by those
programs, so they test the JavaScript readers on files that this project did not make. They hold the time and the random
identifiers of the run that made them, so they are kept unless --renew asks for new ones. Without --ewftools or --qemu-img, the
readings of that program are taken over from the last golden.json, provided the sample is still the same.
"""

from __future__ import annotations

import argparse
import datetime as dt
import gzip
import hashlib
import importlib.metadata
import io
import json
import os
import re
import subprocess
import sys
import tarfile
import tempfile
import time
from pathlib import Path

os.environ["TZ"] = "UTC"  # libewf prints header dates in the zone of the computer
time.tzset()
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT.parent))
import pyewf  # noqa: E402
import pyvhdi  # noqa: E402
import pyvmdk  # noqa: E402
from dissect.evidence.ewf import EWF  # noqa: E402
from dissect.hypervisor.descriptor.vmx import VMX  # noqa: E402
from dissect.hypervisor.disk.vhdx import VHDX  # noqa: E402
from dissect.hypervisor.disk.vmdk import VMDK  # noqa: E402

from forensics_cases.lib import images  # noqa: E402
from forensics_cases.lib.clock import WIB, at  # noqa: E402

OUT = ROOT / "golden" / "images"
MIB, GRAIN = 1 << 20, 1 << 16
FIELDS = {"case_number": "VQ-2026-014", "evidence_number": "EV-001", "description": "Reception PC, SSD", "examiner": "R. Wibisana", "notes": "Synthetic teaching data"}
# Tools that read a sample differently, with the reason found in their source. Anything else that differs is an error.
KNOWN = {
    ("own-zeroed.vmdk", "libvmdk"): "libvmdk has no zeroed grains: it takes grain table entry 1 for a sector number and shows sector 1 of the file",
    ("ewfacquire-smart.s01", "dissect.evidence"): "dissect.evidence leaves out the 76-byte section descriptor when it computes where a SMART table ends, so it cannot find the end of the last chunk",
    ("own-damaged.E01", "libewf"): "pyewf returns zeros for every chunk that fails its checksum; ewfverify and the JavaScript reader keep the bytes that can be unpacked",
    ("own-damaged.E01", "dissect.evidence"): "dissect.evidence ignores checksums and stops at a chunk that cannot be unpacked",
}


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def noise(size: int, label: str) -> bytes:
    """Repeatable bytes that do not compress."""
    return b"".join(hashlib.sha256(f"{label} {i}".encode()).digest() for i in range(-(-size // 32)))[:size]


def archive(files: dict[str, bytes]) -> bytes:
    """A tar archive as payload: the workbench can open it, and it needs no filesystem writer."""
    out = io.BytesIO()
    with tarfile.open(fileobj=out, mode="w", format=tarfile.USTAR_FORMAT) as tar:
        for name, data in files.items():
            info = tarfile.TarInfo(name)
            info.size, info.mtime = len(data), 1772419200
            tar.addfile(info, io.BytesIO(data))
    return out.getvalue()


def media() -> dict[str, bytes]:
    """`small`: 100 KiB with a chunk that does not compress, an empty one and a short last one. The others are one 4 MiB disk in
    three states: as the first snapshot froze it, as the second one froze it, and as it is now."""
    small = bytearray(200 * 512)
    payload = archive({"readme.txt": b"Decoded from an evidence container.\n", "logs/backup.log": b"backup finished\n" * 40})
    small[:len(payload)] = payload
    small[32768:65536] = noise(32768, "small")
    small[-512:] = b"Last sector of the medium.".ljust(512, b".")

    before = bytearray(4 * MIB)
    payload = archive({"readme.txt": b"State before the update.\n", "invoices/8841.txt": b"Invoice 8841: open\n"})
    before[:len(payload)] = payload
    before[3 * GRAIN + 3072:3 * GRAIN + 3072 + 21] = b"Invoice 8841: overdue"
    before[15 * GRAIN + 512:16 * GRAIN + 4096] = (b"access log line\n" * 4400)[:GRAIN + 3584]
    before[3 * MIB + 5 * 512:3 * MIB + 5 * 512 + 8192] = noise(8192, "disk")
    after = bytearray(before)
    after[3 * GRAIN + 3072:3 * GRAIN + 3072 + 21] = b"Invoice 8841: settled"
    after[15 * GRAIN:17 * GRAIN] = bytes(2 * GRAIN)
    after[2 * MIB + 40 * 512:2 * MIB + 40 * 512 + 27] = b"Remote tool was installed.\n"
    later = bytearray(after)
    later[3 * GRAIN + 3072:3 * GRAIN + 3072 + 21] = b"Invoice 8841: deleted"
    later[60 * GRAIN + 7 * 512:60 * GRAIN + 8 * 512] = b"Written after the second snapshot.".ljust(512, b"\0")
    return {"small": bytes(small), "before": bytes(before), "after": bytes(after), "later": bytes(later)}


def own(m: dict[str, bytes]) -> dict[str, dict]:
    """Samples of our writer. `content` is the medium that a reader must find, `parent` the disk that a delta needs."""
    case = {**FIELDS, "acquired": at("2026-03-02 10:41:00", WIB), "system_date": at("2026-03-02 10:41:07", WIB), "tz": WIB}
    return {
        "own.E01": {"content": "small", "data": images.e01(m["small"], **case, model="Example SSD 32", serial="VQ000123", system="Linux", write_blocked=True)},
        "own-damaged.E01": {"content": "small", "data": images.e01(m["small"], **case, damage={0: "checksum", 1: "data", 3: "data"}, read_errors=[(130, 8), (150, 1)])},
        "own-wrong-hash.E01": {"content": "small", "data": images.e01(m["small"], **case, sectors_per_chunk=16, compression="best", stored_md5="0f1e2d3c4b5a69788796a5b4c3d2e1f0", stored_sha1="00112233445566778899aabbccddeeff01234567")},
        "own-base.vmdk": {"content": "before", "data": images.vmdk_sparse(m["before"], name="own-base.vmdk")},
        "own-delta.vmdk": {"content": "after", "parent": "own-base.vmdk", "data": images.vmdk_delta(m["before"], m["after"], parent_name="own-base.vmdk", name="own-delta.vmdk")},
        "own-delta2.vmdk": {"content": "later", "parent": "own-delta.vmdk", "data": images.vmdk_delta(m["after"], m["later"], parent_name="own-delta.vmdk", name="own-delta2.vmdk")},
        "own-zeroed.vmdk": {"content": "after", "parent": "own-base.vmdk", "data": images.vmdk_delta(m["before"], m["after"], parent_name="own-base.vmdk", name="own-zeroed.vmdk", zeroed_grains=True)},
        "own-dynamic.vhdx": {"content": "before", "data": images.vhdx(m["before"])},
        "own-fixed.vhdx": {"content": "before", "data": images.vhdx(m["before"], dynamic=False)},
        "own-delta.avhdx": {"content": "after", "parent": "own-dynamic.vhdx", "data": images.vhdx_delta(m["before"], m["after"], parent_name="own-dynamic.vhdx", parent_folder="C:\\VMs\\reception")},
    }


def run(*command) -> subprocess.CompletedProcess:
    return subprocess.run([str(part) for part in command], capture_output=True, text=True, check=False)


def foreign(m: dict[str, bytes], work: Path, ewftools: Path | None, qemu: Path | None) -> dict[str, dict]:
    """Samples written by ewfacquire and qemu-img. `own-base.vmdk` and `own-delta.vmdk` must be in `work`."""
    samples = {}
    for name, data in m.items():
        (work / f"{name}.raw").write_bytes(data)
    if ewftools:
        for form, extension, sectors in (("encase5", "E01", 64), ("encase7", "E01", 16), ("ftk", "E01", 64), ("smart", "s01", 16), ("linen6", "E01", 16), ("ewfx", "e01", 16)):
            target = work / f"ewfacquire-{form}"
            done = run(ewftools / "ewfacquire", "-u", "-q", "-t", target, "-f", form, "-b", sectors, "-c", "fast", "-d", "sha1", "-C", FIELDS["case_number"], "-E", FIELDS["evidence_number"], "-D", FIELDS["description"], "-e", FIELDS["examiner"], "-N", FIELDS["notes"], work / "small.raw")
            if done.returncode:
                raise SystemExit(f"ewfacquire {form}: {done.stderr}")
            samples[f"{target.name}.{extension}"] = {"content": "small", "data": target.with_name(f"{target.name}.{extension}").read_bytes()}
    if qemu:
        for name, content, options in (
            ("qemu-base.vmdk", "before", ["-f", "raw", "-O", "vmdk", "-o", "subformat=monolithicSparse", "before.raw"]), ("qemu-stream.vmdk", "before", ["-f", "raw", "-O", "vmdk", "-o", "subformat=streamOptimized", "before.raw"]),
            ("qemu-delta.vmdk", "after", ["-O", "vmdk", "-B", "own-base.vmdk", "own-delta.vmdk"]),
            ("qemu-dynamic.vhdx", "before", ["-f", "raw", "-O", "vhdx", "-o", "subformat=dynamic,block_size=1M", "before.raw"]), ("qemu-fixed.vhdx", "before", ["-f", "raw", "-O", "vhdx", "-o", "subformat=fixed,block_size=1M", "before.raw"]),
        ):
            done = subprocess.run([str(qemu), "convert", *options, name], cwd=work, capture_output=True, text=True, check=False)
            if done.returncode:
                raise SystemExit(f"qemu-img {name}: {done.stderr}")
            samples[name] = {"content": content, **({"parent": "own-base.vmdk"} if "delta" in name else {}), "data": (work / name).read_bytes()}
    return samples


def read_ewf(path: Path, ewftools: Path | None) -> dict[str, dict]:
    handle = pyewf.handle()
    handle.open([str(path)])
    data = handle.read(handle.get_media_size())
    out = {"libewf": {"mediaSize": handle.get_media_size(), "sectorSize": handle.get_bytes_per_sector(), "chunkSize": handle.get_chunk_size(), "header": handle.get_header_values(), "hashes": handle.get_hash_values(), "sha256": sha256(data)}}
    try:
        image = EWF(path)
        out["dissect.evidence"] = {"sha256": sha256(image.open().read() if hasattr(image, "open") else image.read())}
    except Exception as error:  # noqa: BLE001 - the message is the reading
        out["dissect.evidence"] = {"error": f"{type(error).__name__}: {error}"}
    if ewftools:
        result = run(ewftools / "ewfverify", "-d", "sha1", path)  # MD5 is always checked as well
        sums = dict(re.findall(r"^(MD5|SHA1) hash calculated over data:\s+(\w+)", run(ewftools / "ewfverify", path).stdout + result.stdout, re.M))
        out["ewfverify"] = {"success": result.returncode == 0, "calculated": sums, "damagedSectors": [[int(first), int(last)] for first, last in re.findall(r"at sector\(s\): (\d+) - (\d+)", result.stdout)]}
    return out


def open_vmdk(work: Path, name: str, samples: dict[str, dict]):
    handle = pyvmdk.handle()
    handle.open(str(work / name))
    handle.open_extent_data_files()
    parent = samples[name].get("parent")
    if parent:
        handle.set_parent(open_vmdk(work, parent, samples))
    return handle


def read_vmdk(work: Path, name: str, samples: dict[str, dict]) -> dict[str, dict]:
    handle = open_vmdk(work, name, samples)
    out = {"libvmdk": {"mediaSize": handle.get_media_size(), "contentId": f"{handle.get_content_identifier():08x}", "parentContentId": f"{handle.get_parent_content_identifier() & 0xFFFFFFFF:08x}" if handle.get_parent_content_identifier() is not None else None,
                       "parentFile": handle.get_parent_filename(), "sha256": sha256(handle.read(handle.get_media_size()))}}
    disk = VMDK(work / name)
    stream = disk.open() if hasattr(disk, "open") else disk
    out["dissect.hypervisor"] = {"sha256": sha256(stream.read())}
    return out


def open_vhdx(work: Path, name: str, samples: dict[str, dict]):
    handle = pyvhdi.file()
    handle.open(str(work / name))
    if samples[name].get("parent"):
        handle.set_parent(open_vhdx(work, samples[name]["parent"], samples))
    return handle


def read_vhdx(work: Path, name: str, samples: dict[str, dict]) -> dict[str, dict]:
    handle = open_vhdx(work, name, samples)
    out = {"libvhdi": {"mediaSize": handle.get_media_size(), "sectorSize": handle.get_bytes_per_sector(), "diskType": {2: "fixed", 3: "dynamic", 4: "differencing"}[handle.get_disk_type()], "dataWriteId": handle.get_identifier(), "parentDataWriteId": handle.get_parent_identifier(),
                       "parentFile": handle.get_parent_filename(), "sha256": sha256(handle.read(handle.get_media_size()))}}
    disk = VHDX(work / name)
    out["dissect.hypervisor"] = {"diskId": str(disk.id), "blockSize": disk.block_size, "sha256": sha256(disk.read(disk.size))}
    return out


def read_qemu(qemu: Path, work: Path, name: str, own_sample: bool) -> dict[str, dict]:
    """Converts to raw. For a VMDK it also keeps the map: which ranges the file itself holds and which come from the parent."""
    kind = "vhdx" if name.endswith("vhdx") else "vmdk"
    result = subprocess.run([str(qemu), "convert", "-f", kind, "-O", "raw", name, "read.raw"], cwd=work, capture_output=True, text=True, check=False)
    if result.returncode:
        return {"qemu-img": {"error": result.stderr.strip().split("\n")[0]}}
    out = {"sha256": sha256((work / "read.raw").read_bytes())}
    if kind == "vmdk":  # for a VHDX, qemu-img 2.12 reports every range as data
        ranges: list[list] = []
        for row in json.loads(subprocess.run([str(qemu), "map", "-f", kind, "--output=json", name], cwd=work, capture_output=True, text=True, check=True).stdout):
            source = "parent" if row["depth"] else "stored" if row["data"] else "zero"
            place = row["offset"] if source == "stored" else None  # where the range lies in this file
            if ranges and ranges[-1][2] == source and (place is None or place == ranges[-1][3] + ranges[-1][1]):
                ranges[-1][1] += row["length"]
            else:
                ranges.append([row["start"], row["length"], source, place])
        out["map"] = ranges
    if own_sample:
        check = subprocess.run([str(qemu), "check", "-f", kind, name], cwd=work, capture_output=True, text=True, check=False)
        out["check"] = check.stdout.strip().split("\n")[0]
    return {"qemu-img": out}


def main():
    options = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    options.add_argument("--ewftools", type=Path, help="folder with ewfacquire and ewfverify")
    options.add_argument("--qemu-img", type=Path)
    options.add_argument("--renew", action="store_true", help="write new ewfacquire and qemu-img samples")
    args = options.parse_args()
    OUT.mkdir(parents=True, exist_ok=True)
    last = json.loads((OUT / "golden.json").read_text()) if (OUT / "golden.json").exists() else {"samples": {}, "tools": {}}
    contents = media()

    with tempfile.TemporaryDirectory() as folder:
        work = Path(folder)
        samples = own(contents)
        for name, sample in samples.items():
            (work / name).write_bytes(sample["data"])
        if args.renew:
            samples |= foreign(contents, work, args.ewftools, args.qemu_img)
        for name, entry in last["samples"].items():
            if name not in samples and not name.startswith("own"):
                data = (OUT / entry["file"]).read_bytes()
                samples[name] = {"content": entry["content"], **({"parent": entry["parent"]} if "parent" in entry else {}), "data": gzip.decompress(data) if entry["file"].endswith(".gz") else data}
                (work / name).write_bytes(samples[name]["data"])

        golden, problems = {}, []
        for name, sample in sorted(samples.items()):
            data, expected = sample["data"], sha256(contents[sample["content"]])
            if name.lower().endswith((".e01", ".s01")):
                readings = read_ewf(work / name, args.ewftools)
            elif name == "qemu-stream.vmdk":
                readings = {}  # compressed grains: outside the subset that the JavaScript reader decodes
            else:
                readings = (read_vhdx if name.endswith("vhdx") else read_vmdk)(work, name, samples)
                if args.qemu_img:
                    readings |= read_qemu(args.qemu_img, work, name, name.startswith("own"))
            previous = last["samples"].get(name, {})
            if previous.get("sha256") == sha256(data):
                readings |= {tool: reading for tool, reading in previous["readings"].items() if tool not in readings}
            for tool, reading in readings.items():
                if tool == "ewfverify" or (tool == "qemu-img" and name == "own-delta.avhdx"):  # qemu-img 2.12 opens no differencing VHDX
                    continue
                same = reading.get("sha256") == expected
                if (name, tool) in KNOWN:
                    reading["difference"] = KNOWN[name, tool]
                if same == ((name, tool) in KNOWN):
                    problems.append(f"{name}: {tool} {'now agrees, remove the known difference' if same else f'read {reading}, expected {expected}'}")
            file = name if name.lower().endswith("01") else f"{name}.gz"  # E01 chunks are compressed already; the disks are mostly empty
            packed = data if file == name else gzip.compress(data, 9, mtime=0)
            (OUT / file).write_bytes(packed)
            golden[name] = {"file": file, "size": len(data), "sha256": sha256(data), "content": sample["content"], **({"parent": sample["parent"]} if "parent" in sample else {}), "readings": readings}

    if problems:
        raise SystemExit("\n".join(problems))
    version = importlib.metadata.version
    tools = {**last["tools"], "libewf (pyewf)": pyewf.get_version(), "libvmdk (pyvmdk)": pyvmdk.get_version(), "libvhdi (pyvhdi)": pyvhdi.get_version(), "dissect.evidence": version("dissect.evidence"), "dissect.hypervisor": version("dissect.hypervisor")}
    if args.ewftools:
        tools["ewfacquire and ewfverify"] = run(args.ewftools / "ewfverify", "-V").stdout.split()[1]
    if args.qemu_img:
        tools["qemu-img"] = run(args.qemu_img, "--version").stdout.split("\n")[0].removeprefix("qemu-img version ")
    snapshots = [images.Snapshot(1, 'Before "update" 4.2', dt.datetime(2026, 3, 2, 1, 15, 30, 250000, dt.timezone.utc), "own-base.vmdk", "Clean state | approved"), images.Snapshot(2, "After the invoice run", dt.datetime(2026, 3, 3, 16, 5, 0, 0, dt.timezone.utc), "own-delta.vmdk", parent=1, memory=True)]
    (OUT / "own.vmsd").write_bytes(images.vmsd(snapshots))
    vmsd = {"file": "own.vmsd", "dictionary": dict(sorted(VMX.parse((OUT / "own.vmsd").read_text()).attr.items()))}  # same syntax as a .vmx file
    (OUT / "golden.json").write_text(json.dumps({"tools": tools, "media": {name: {"size": len(data), "md5": hashlib.md5(data).hexdigest(), "sha1": hashlib.sha1(data).hexdigest(), "sha256": sha256(data)} for name, data in contents.items()}, "samples": golden, "vmsd": vmsd}, indent=1, ensure_ascii=False) + "\n")
    total = sum(path.stat().st_size for path in OUT.iterdir())
    print(f"{len(golden)} samples, {total:,} bytes. Tools: {tools}")
    for name, entry in golden.items():
        print(f"  {name:26} {(OUT / entry['file']).stat().st_size:>8,}  {', '.join(tool + (' (known difference)' if 'difference' in reading else ' (error)' if 'error' in reading else '') for tool, reading in entry['readings'].items())}")


if __name__ == "__main__":
    main()
