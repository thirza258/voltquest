"""Writes Windows samples and records how other people's tools read them.

Run in a scratch environment (none of these packages are project dependencies):
    <venv>/bin/python scripts/forensics_cases/crosscheck/windows.py

It needs evtx, libevtx-python, dissect.eventlog, libregf-python, python-registry, regipy, liblnk-python, libfwsi-python,
LnkParse3, libscca-python, olefile, libolecf-python, dtformats, dissect.target with dissect.ole and dissect.util, and
yarp 1.0.33 from https://github.com/msuhanov/yarp (the PyPI package with that name is something else).

One tool per format gives the reading that windows.test.js compares with our reader. The other tools must agree with it.
What they are known to read differently is listed in KNOWN with the reason; anything else that differs is an error.
"""

from __future__ import annotations

import datetime as dt
import gzip
import hashlib
import importlib.metadata
import io
import json
import logging
import re
import struct
import sys
import tempfile
import xml.etree.ElementTree as ET
from collections import Counter
from dataclasses import replace
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT.parent))
import evtx  # noqa: E402
import LnkParse3  # noqa: E402
import olefile  # noqa: E402
import pyevtx  # noqa: E402
import pyfwsi  # noqa: E402
import pylnk  # noqa: E402
import pyolecf  # noqa: E402
import pyregf  # noqa: E402
import pyscca  # noqa: E402
import regipy.plugins  # noqa: E402, F401
import yarp  # noqa: E402
from dissect.eventlog.evtx import Evtx  # noqa: E402
from dissect.target import Target  # noqa: E402
from dissect.target.filesystem import VirtualFilesystem  # noqa: E402
from dissect.target.plugins.os.windows.jumplist import CustomDestinationFile  # noqa: E402
from dissect.target.plugins.os.windows.recyclebin import c_recyclebin  # noqa: E402
from dissect.util.compression import lzxpress_huffman  # noqa: E402
from dtformats import jump_list  # noqa: E402
from regipy.plugins.ntuser.recentdocs import parse_mru_value  # noqa: E402
from regipy.plugins.plugin import PLUGINS  # noqa: E402
from regipy.plugins.software.networklist import parse_network_date  # noqa: E402
from regipy.registry import RegistryHive  # noqa: E402
from Registry import Registry as PythonRegistry  # noqa: E402
from yarp import Registry as Yarp  # noqa: E402
from yarp import RegistryRecover  # noqa: E402

from forensics_cases.lib import windows as w  # noqa: E402
from forensics_cases.lib.clock import WIB, at  # noqa: E402

OUT = ROOT / "golden" / "windows"
HOST, ANA = "WS-01.lab.example", "S-1-5-21-1004336348-1177238915-682003330-1001"
NOTEPAD, EXPLORER = "C:\\Windows\\System32\\notepad.exe", "Microsoft.Windows.Explorer"

KNOWN = {
    "libevtx": "writes the Int32 -1 as -2147483647: it drops the sign bit instead of taking the two's complement",
    "libregf": "reads data of 1 to 3 bytes that is stored inside the value cell from the wrong end of the field",
    "python-registry": "returns all 4 bytes of the field for a text of 2 bytes that is stored inside the value cell, and gives the type of a device property without its upper half, 0xffff",
}
seen_known: Counter = Counter()


def m(minutes: float) -> dt.datetime:
    return at("2026-03-02 09:41:57.310250") + dt.timedelta(minutes=minutes)


# -- Samples -------------------------------------------------------------------------------------------------------------------
def logs() -> dict[str, bytes]:
    security = [
        w.security(4624, m(0), TargetUserName="ana", IpAddress="192.0.2.14", IpPort="50122", LogonType=3), w.security(4625, m(1), TargetUserName="ana", IpAddress="192.0.2.14"), w.security(4634, m(2), TargetUserName="ana"),
        w.security(4648, m(3), TargetUserName="svc"), w.security(4672, m(4)), w.security(4688, m(5), NewProcessId=0x1F40, NewProcessName="C:\\Windows\\System32\\cmd.exe", CommandLine='cmd /c "echo <a> & b\u00fc"'),
        w.security(4697, m(6), ServiceName="Upd", ServiceFileName="C:\\ProgramData\\upd.exe"), w.security(4698, m(7), TaskName="\\Upd", TaskContent="<Task>\r\n  <Actions/>\r\n</Task>"), w.security(4720, m(8), TargetUserName="helpdesk2"),
        w.security(4732, m(9)), w.security(4726, m(10), TargetUserName="helpdesk2"), w.security(4616, m(11), PreviousTime=m(30), NewTime=m(11)), w.security(1102, m(12), SubjectUserName="ana")]
    system = [w.system(6005, m(0)), w.system(1, m(1), NewTime=m(1), OldTime=m(90)), w.system(7045, m(2), ServiceName="Upd", ImagePath="C:\\ProgramData\\upd.exe"), w.system(7036, m(3), param1="Upd", param2="running"),
              w.system(104, m(4), SubjectUserName="ana", Channel="Windows PowerShell"), w.system(6006, m(5))]
    tool = {"ProcessId": 8000, "Image": "C:\\Users\\ana\\Downloads\\tool.exe"}
    operational = {
        "powershell": [w.powershell(m(0), "Get-ChildItem C:\\Users | Export-Csv out.csv\r\n# \u00fcn\u00ef \u00a9 \U0001F600", flagged=False), w.powershell(m(1), "Invoke-WebRequest https://files.example/a", flagged=True)],
        "tasks": [w.tasks(106, m(2), TaskName="\\Upd"), w.tasks(200, m(3), TaskName="\\Upd", ActionName="C:\\ProgramData\\upd.exe", TaskInstanceId="b1a2c3d4-0000-4000-8000-000000000001")],
        "sessions": [w.session(21, m(4), user="WS-01\\ana", address="198.51.100.7"), w.session(24, m(5), user="WS-01\\ana", address="198.51.100.7")],
        "partition": [w.usb_disk(m(6), Capacity=8004304896, Manufacturer="Fabrikam", Model="Stick", Revision="1.00", SerialNumber="FB0042001987", ParentId="USB\\VID_0951&PID_1666\\FB0042001987"), w.usb_disk(m(7), Capacity=0, Manufacturer="Fabrikam", Model="Stick", SerialNumber="FB0042001987")],
        "user_drivers": [w.usb_driver(m(8), instance="SWD\\WPDBUSENUM\\_??_USBSTOR#DISK&VEN_FABRIKAM&PROD_STICK&REV_1.00#FB0042001987&0#{53F56307-B6BF-11D0-94F2-00A0C91EFB8B}")],
        "sysmon": [w.sysmon(1, m(9), **tool, CommandLine="tool.exe -q", Hashes="SHA256=" + "AB" * 32, ParentProcessId=4308), w.sysmon(3, m(10), **tool, SourceIp="10.0.2.15", SourcePort=50111, DestinationIp="203.0.113.9", DestinationPort=443),
                   w.sysmon(11, m(11), **tool, TargetFilename="C:\\Users\\ana\\AppData\\Local\\Temp\\a.bin"), w.sysmon(13, m(12), **tool, TargetObject="HKU\\S-1-5-21\\Software\\Microsoft\\Windows\\CurrentVersion\\Run\\Upd", Details="C:\\ProgramData\\upd.exe"),
                   w.sysmon(22, m(13), **tool, QueryName="cdn.files.example", QueryResults="203.0.113.9;")],
    }
    forwarded = [replace(event, channel=w.CHANNELS[name], computer=HOST) for name, events in operational.items() for event in events]
    guesses = [w.security(4625, m(i / 60), TargetUserName=f"user{i}", IpAddress="198.51.100.7") for i in range(130)]
    guesses[40].hidden = True
    ghosts = [w.security(4624, m(50), TargetUserName="ghost", record=17), w.security(4634, m(51), TargetUserName="ghost", record=18)]
    return {
        "Security.evtx": w.evtx("Security", HOST, security, first=4100, missing={4103, 4104}), "System.evtx": w.evtx("System", HOST, system), "ForwardedEvents.evtx": w.evtx("ForwardedEvents", "COLLECT-01.lab.example", forwarded),
        "tampered.evtx": w.evtx("Security", HOST, guesses, dirty=True, slack=ghosts)}


def hives() -> dict[str, bytes]:
    user = w.Key("CMI-CreateHive{D43B12B8-09B5-40DB-B4F6-F6DFEB78DAEC}", m(0))
    w.user_assist(user, m(50), [("C:\\Windows\\System32\\cmd.exe", 7, m(49), 3, 61000), ("C:\\Program Files\\Fabrikam\\Sync\\sync.exe", 2, m(20)), (EXPLORER, 11, m(30), 40, 900000)])
    w.recent_docs(user, [("plan.docx", m(1)), ("budget.xlsx", m(5)), ("Projects", m(3)), ("notes.docx", m(9))])
    w.run_mru(user, m(12), ["cmd", "\\\\files.example\\share", "regedit"])
    w.run_key(user, m(13), {"Sync": '"C:\\Program Files\\Fabrikam\\Sync\\sync.exe" /background'})
    mixed = user.at("Software\\Fabrikam\\Test \u00fcn\u00ef", m(14), {
        "": "default text", "Zero": b"", "One": b"\x01", "Three": b"\x01\x02\x03", "Text": "\u00fcn\u00ef \u20ac", "Number": 4294967295, "Big": w.qword(2**63 + 5), "List": ["a", "b", "\u00fcn\u00ef"], "Path": w.expand("%SystemRoot%\\x"),
        "Large": bytes(range(256)) * 200, "Just one cell": b"\x55" * 16344, "One byte more": b"\xaa" * 16345, "\u540d\u524d": "wide name"})
    mixed.removed.update({"Secret": "old text", "Blob": bytes(range(64))})
    user.at("Software\\Fabrikam\\\u540d\u524d", m(15), {"a": 1})
    gone = user.at("Software\\Wiper", m(16), {"LastTarget": "D:\\Backup", "Count": 3})
    gone.at("Jobs", m(16), {"1": "C:\\Users\\ana\\x"})
    gone.deleted = True
    user.at("Software", m(17))

    system = w.Key("ROOT", m(0))
    w.control_set(system, m(0))
    w.usb_storage(system, vendor="Fabrikam", product="Data Stick", revision="1.00", serial="FB0042001987", installed=m(2), connected=m(30), removed=m(44))
    w.mounted_device(system, m(0), "C:", "0b1c2d3e-0001-4000-8000-000000000001")
    w.mounted_device(system, m(0), "D:", (0x1A2B3C4D, 1048576))
    w.time_zone(system, m(0))
    w.computer_name(system, m(0), "WS-01", "lab.example")
    w.shutdown(system, m(60))
    w.service(system, m(8), "FabrikamSync", "C:\\ProgramData\\Fabrikam\\sync.exe")
    w.bam(system, ANA, {"C:\\Windows\\System32\\cmd.exe": m(49), "C:\\Users\\ana\\Downloads\\tool.exe": m(51)})

    software = w.Key("ROOT", m(0))
    w.windows_version(software, m(0), at("2025-11-03 08:30"))
    w.profile(software, m(0), ANA, "C:\\Users\\ana")
    w.network_profile(software, "Kampus-WiFi", m(-9000), m(3), tz=WIB, suffix="campus.example")
    w.run_key(software, m(1), {"SecurityHealth": w.expand("%windir%\\system32\\SecurityHealthSystray.exe")}, machine=True)

    programs = w.Key("{11517B7C-E79D-4e20-961B-75A811715ADD}", m(0))
    w.amcache_file(programs, m(50), "C:\\Users\\ana\\Downloads\\tool.exe", sha1="da39a3ee5e6b4b0d3255bfef95601890afd80709", size=45056, linked=at("2024-06-01 10:00:00"), publisher="fabrikam", product="tool", version="1.2.0.0")

    many, few = w.Key("ROOT", m(0)), w.Key("ROOT", m(0))
    for number in range(1100):
        many.at(f"Many\\Key {number:04}", m(number % 60), {"n": number})
    for number in range(30):
        few.at(f"Few\\Key {number:02}", m(number), {"n": number})
    few.at("Few", m(40), {"Large": bytes(range(250)) * 80})  # one cell of 20,000 bytes, as format 1.3 stores it
    return {
        "NTUSER.DAT": w.regf(user, name="\\??\\C:\\Users\\ana\\ntuser.dat"), "SYSTEM": w.regf(system, name="SYSTEM", dirty=True), "SOFTWARE": w.regf(software, name="\\SystemRoot\\System32\\Config\\SOFTWARE"),
        "Amcache.hve": w.regf(programs, name="\\??\\C:\\Windows\\AppCompat\\Programs\\Amcache.hve"),
        "list-lh.hve": w.regf(many, name="many"), "list-lf.hve": w.regf(few, name="few", minor=3), "list-li.hve": w.regf(few, name="few", minor=3, lists="li")}


def links() -> dict[str, bytes]:
    folders = {"Users": {"created": m(-9000), "modified": m(-9000), "accessed": m(0), "reference": w.mft_reference(500)}, "ana": {"created": m(-8000), "modified": m(0), "accessed": m(0), "reference": w.mft_reference(9001, 2)}}
    three = {"created": m(1), "modified": m(2), "accessed": m(3)}
    return {
        "local.lnk": w.lnk("C:\\Users\\ana\\Documents\\Quarterly figures.xlsx", size=48213, created=m(-500), modified=m(-20), accessed=m(0), reference=w.mft_reference(88112, 4), folders=folders, relative="..\\..\\..\\Documents\\Quarterly figures.xlsx",
                           working="C:\\Users\\ana\\Documents", machine="WS-01", droid=("5d3a1f7e-2222-4c4c-8a8a-000000000001", w.time_uuid(m(-500))), birth=("5d3a1f7e-2222-4c4c-8a8a-000000000002", w.time_uuid(m(-700)))),
        "usb.lnk": w.lnk("E:\\export\\\u00fcn\u00efcode \u540d\u524d.zip", size=5_000_000_000, **three, volume=w.Volume(0x9F00C0DE, "DATA STICK", "removable"), machine="WS-01"),
        "share.lnk": w.lnk("\\\\files.example\\finance\\2026\\plan.docx", size=1200, **three, description="Plan", icon="%SystemRoot%\\System32\\shell32.dll", icon_index=-16, hotkey=0x0241),
        "folder.lnk": w.lnk("C:\\Users\\ana", folder=True, **three, items=False), "wide.lnk": w.lnk("C:\\\u30c7\u30fc\u30bf\\\u8a08\u753b.txt", volume=w.Volume(1, "\u30c7\u30a3\u30b9\u30af")),
        "program.lnk": w.lnk("C:\\Windows\\System32\\cmd.exe", arguments="/c echo hello", show=7, **three)}


def jump_lists(shortcuts: dict[str, bytes]) -> dict[str, bytes]:
    items = [w.JumpItem("C:\\Users\\ana\\Documents\\Quarterly figures.xlsx", shortcuts["local.lnk"], m(5), "WS-01", 4, droid=("5d3a1f7e-2222-4c4c-8a8a-000000000001", w.time_uuid(m(-500)))),
             w.JumpItem("E:\\export\\\u00fcn\u00efcode \u540d\u524d.zip", shortcuts["usb.lnk"], m(9), "WS-01"), w.JumpItem("C:\\Users\\ana", shortcuts["folder.lnk"], m(1), "WS-01", 9, pinned=0)]
    streams = {"Small": b"abc", "Empty": b"", "Large": bytes(range(256)) * 40, "x" * 31: b"q" * 4095, "Edge": b"e" * 4096, **{f"s{i}": bytes([i]) * i for i in range(1, 30)}}
    return {f"list-v{version}.automaticDestinations-ms": w.jumplist_automatic(items, version=version, leftover={7: shortcuts["program.lnk"]} if version == 4 else None) for version in (1, 3, 4)} | {
        "tasks.customDestinations-ms": w.jumplist_custom([("recent", []), ("Projects", [shortcuts["local.lnk"], shortcuts["usb.lnk"]]), (None, [shortcuts["program.lnk"]])]), "streams.cfb": w.compound(streams, modified=m(1))}


def traces() -> dict[str, bytes]:
    program, runs, files = "C:\\Windows\\System32\\cmd.exe", [m(-60 * i) for i in range(10)], ["C:\\Windows\\System32\\kernel32.dll", "C:\\Users\\ana\\Downloads\\x.bat"]
    long = [f"C:\\Windows\\System32\\lib{i}.dll" for i in range(700)]  # more than 64 KiB, so the compressed form has two blocks
    return {"v26.pf": w.prefetch(program, runs, count=37, files=files), "v30.pf": w.prefetch(program, runs, count=37, files=files, version=30), "v31.pf": w.prefetch(program, runs, count=37, files=files, version=31),
            "v30-plain.pf": w.prefetch(program, runs[:2], files=files, version=30, pack_mam=False), "v30-long.pf": w.prefetch(program, runs[:2], files=long, version=30), "v30-long-plain.pf": w.prefetch(program, runs[:2], files=long, version=30, pack_mam=False)}


#: Names under which the evidence is stored; the type and the application of a file can depend on them.
NAMES = {**{name: w.prefetch_name("C:\\Windows\\System32\\cmd.exe") for name in ("v26.pf", "v30.pf", "v31.pf", "v30-plain.pf", "v30-long.pf")}, "recycle-v1.bin": "$I123456.docx", "recycle-v2.bin": "$IABCDEF.docx", "tasks.customDestinations-ms": f"{w.app_id(NOTEPAD)}.customDestinations-ms", **{f"list-v{v}.automaticDestinations-ms": f"{w.app_id(EXPLORER)}.automaticDestinations-ms" for v in (1, 3, 4)}}


# -- Readings ------------------------------------------------------------------------------------------------------------------
def agree(sample: str, tool: str, expected, found) -> None:
    if expected != found:
        pairs = [(a, b) for a, b in zip(expected, found) if a != b][:3] if isinstance(expected, list) and isinstance(found, list) else [(expected, found)]
        raise SystemExit(f"{sample}: {tool} reads something else\n" + "\n".join(f"  expected {str(a)[:300]}\n  {tool} {str(b)[:300]}" for a, b in pairs or [(len(expected), len(found))]))


def listing(rows: list, limit: int = 400) -> dict:
    """Rows for the golden file, or their number and hash when there are many. The test builds the same text from our reader."""
    text = "\n".join(json.dumps(row, ensure_ascii=False, separators=(",", ":")) for row in rows)
    return {"rows": rows} if len(rows) <= limit else {"count": len(rows), "sha1": hashlib.sha1(text.encode()).hexdigest()}


def plain(value: str) -> str:
    """libevtx writes GUIDs in capitals, pads hex numbers and prints nanoseconds. The values are the same."""
    if re.fullmatch(r"\{[0-9A-Fa-f-]{36}\}", value):
        return value.lower()
    if re.fullmatch(r"0x[0-9a-fA-F]+", value):
        return hex(int(value, 16))
    time = re.fullmatch(r"(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{7})00Z", value)
    return time.group(1) + "Z" if time else value


def event_rows(xml: str) -> list[list[str]]:
    """One event as [place, text] pairs, such as ["EventData/Data[LogonType]", "3"]."""
    rows, local = [], lambda name: name.rpartition("}")[2]

    def walk(node: ET.Element, path: str) -> None:
        tag, label = local(node.tag), node.get("Name") if local(node.tag) == "Data" else None
        place = f"{path}/{tag}" + (f"[{label}]" if label else "")
        rows.extend([f"{place}@{local(name)}", plain(value)] for name, value in sorted(node.attrib.items()) if not (label and name == "Name"))
        for child in node:
            walk(child, place)
        if not len(node):
            rows.append([place, plain(node.text or "")])
    # An XML parser turns CR LF into LF unless the CR is written as a character reference.
    for part in ET.fromstring(re.sub(r"<\?xml[^>]*\?>", "", xml).replace("\r", "&#13;")):
        walk(part, "")
    return [[place[1:], text] for place, text in rows]


def read_log(name: str, path: str, data: bytes) -> dict:
    events = [event_rows(record["data"]) for record in evtx.PyEvtxParser(path).records()]
    ids = [int(dict(map(tuple, rows))["System/EventRecordID"]) for rows in events]
    library = pyevtx.file()
    library.open(path)
    other = [event_rows(library.get_record(i).xml_string) for i in range(library.number_of_records)]
    for mine, theirs in zip(events, other):
        for one, two in zip(mine, theirs):
            if one != two and one[1] == "-1" and two[1] == "-2147483647":
                seen_known["libevtx"] += 1
                two[1] = "-1"
    agree(name, "libevtx", events, other)
    recovered = [library.get_recovered_record(i).identifier for i in range(library.number_of_recovered_records)]
    # dissect reads on behind the last record of a chunk, so it lists old records there without a mark.
    agree(name, "dissect.eventlog", ids + recovered, [int(record["EventRecordID"]) for record in Evtx(io.BytesIO(data))])
    found = {"ids": ids, "damaged": library.is_corrupted(), "recovered": recovered, **listing(events, 40)}
    library.close()
    return found


def short(data: bytes) -> str:
    return data.hex() if len(data) <= 24 else f"sha1:{hashlib.sha1(data).hexdigest()}"


def read_hive(name: str, path: str, data: bytes) -> dict:
    hive, rows = Yarp.RegistryHive(io.BytesIO(data)), []

    def walk(key, prefix: str) -> None:
        rows.append(["key", prefix, str(key.key_node.get_last_written_timestamp())])
        rows.extend(["value", prefix, value.name(), value.type_raw(), len(value.data_raw()), short(value.data_raw())] for value in key.values())
        for child in key.subkeys():
            walk(child, f"{prefix}\\{child.name()}" if prefix else child.name())
    walk(hive.root_key(), "")
    hive.walk_everywhere()
    keys, values = [], []
    for item in RegistryRecover.Scanner(hive).scan():
        if isinstance(item, Yarp.RegistryKey):
            keys.append([item.path_partial(), str(item.key_node.get_last_written_timestamp()), sorted(value.name() for value in item.values())])
        else:
            values.append([item.name(), item.type_raw(), len(item.data_raw()), short(item.data_raw())])

    stored = {(row[1], row[2]): row for row in rows if row[0] == "value"}
    library, other = pyregf.file(), []
    library.open(path)

    def visit(key, prefix: str) -> None:
        other.append(["key", prefix, str(key.get_last_written_time_as_integer())])
        for value in key.values:
            raw, row = value.data or b"", stored[prefix, value.name or ""]
            field = bytes.fromhex(row[5]).ljust(4, b"\0") if 0 < row[4] < 4 else b""
            if field and raw == field[-row[4]:]:
                seen_known["libregf"] += 1
                raw = field[:row[4]]
            other.append(["value", prefix, value.name or "", value.type, value.data_size, short(raw)])
        for child in key.sub_keys:
            visit(child, f"{prefix}\\{child.name}" if prefix else child.name)
    visit(library.get_root_key(), "")
    agree(name, "libregf", rows, other)
    agree(name, "libregf (damage)", False, library.is_corrupted())
    library.close()

    tree, third = PythonRegistry.Registry(path), []

    def follow(key, prefix: str) -> None:
        third.append(["key", prefix, ticks(key.timestamp())])
        for value in key.values():
            label = "" if value.name() == "(default)" else value.name()
            raw, kind, row = value.raw_data(), value.value_type(), stored[prefix, label]
            if 0 < row[4] < 4 and len(raw) == 4:
                seen_known["python-registry"] += 1
                raw = raw[:row[4]]
            if kind | 0xFFFF0000 == row[3]:
                seen_known["python-registry"] += 1
                kind = row[3]
            third.append(["value", prefix, label, kind, len(raw), short(raw)])
        for child in key.subkeys():
            follow(child, f"{prefix}\\{child.name()}" if prefix else child.name())
    follow(tree.root(), "")
    agree(name, "python-registry", rows, third)
    return {"stored": hive.registry_file.baseblock.get_filename().decode("utf-16-le").split("\0")[0], "keys": sum(row[0] == "key" for row in rows), "values": sum(row[0] == "value" for row in rows), "deletedKeys": sorted(keys), "deletedValues": sorted(values), **listing(rows)}


def plugin(path: str, kind: str, name: str):
    found = next(cls for cls in PLUGINS if cls.NAME == name)(RegistryHive(path, hive_type=kind), as_json=True)
    found.run()
    return found.entries


def read_artifacts(paths: dict[str, str]) -> dict:
    """What regipy makes of the well-known keys: a second opinion on the meaning of the data, not only on its bytes."""
    user, system, software = (paths[name] for name in ("NTUSER.DAT", "SYSTEM", "SOFTWARE"))

    def raw(path: str, key: str, value: str) -> bytes:
        library = pyregf.file()
        library.open(path)
        return library.get_key_by_path("\\" + key).get_value_by_name(value).data

    recent = "Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\RecentDocs"
    order = [number for number, in struct.iter_unpack("<i", raw(user, recent, "MRUListEx"))][:-1]
    network = next(entry for entry in plugin(software, "software", "networklist") if entry["type"] == "profile")
    stored = network["key_path"].lstrip("\\")
    stick, zone = plugin(system, "system", "usbstor_plugin")[0], next(iter(plugin(system, "system", "timezone_data2").values()))
    return {
        "userAssist": [[entry["name"], entry["run_counter"], entry["focus_count"], entry["total_focus_time_ms"], entry["timestamp"]] for entry in dict((entry["name"], entry) for entry in plugin(user, "ntuser", "user_assist")).values() if entry["run_counter"]],
        "runMru": [[entry["letter"], entry["command"]] for entry in plugin(user, "ntuser", "runmru")[0]["commands"]], "recentDocs": [parse_mru_value(raw(user, recent, str(number))) for number in order],
        "bam": [[entry["sid"], entry["executable"], entry["timestamp"]] for entry in plugin(system, "system", "background_activity_moderator")],
        "usbStorage": {name: stick[name] for name in ("manufacturer", "title", "version", "serial_number", "first_installed", "last_connected", "last_removed")}, "shutdown": next(iter(plugin(system, "system", "shutdown").values()))["date"],
        "computer": plugin(system, "system", "computer_name")[0]["name"], "host": [plugin(system, "system", "host_domain_name")[0][name] for name in ("hostname", "domain")], "timeZone": [zone["TimeZoneKeyName"], zone["ActiveTimeBias"]],
        "network": {"name": network["profile_name"], "type": network["name_type"], "created": parse_network_date(raw(software, stored, "DateCreated")), "connected": parse_network_date(raw(software, stored, "DateLastConnected"))},
        "installed": next(iter(plugin(software, "software", "winver_plugin").values()))["InstallDate"], "profile": [plugin(software, "software", "profilelist_plugin")[0][name] for name in ("sid", "path")],
        "amcache": [[entry["lower_case_long_path"], entry["sha1"], entry["size"], entry["link_date"], entry["timestamp"]] for entry in plugin(paths["Amcache.hve"], "amcache", "amcache")]}


def fat(value: int | None) -> str | None:
    """FAT date in the low word and time in the high word, as libfwsi returns them."""
    if not value or not value & 0xFFFF:
        return None
    date, time = value & 0xFFFF, value >> 16
    return f"{1980 + (date >> 9)}-{date >> 5 & 15:02}-{date & 31:02}T{time >> 11:02}:{time >> 5 & 63:02}:{(time & 31) * 2:02}"


def ticks(moment: dt.datetime | None) -> str:
    """FILETIME of a time that a tool returns with microseconds."""
    return str((moment.replace(tzinfo=dt.timezone.utc) - dt.datetime(1601, 1, 1, tzinfo=dt.timezone.utc)) // dt.timedelta(microseconds=1) * 10) if moment else "0"


def read_link(name: str, path: str) -> dict:
    link = pylnk.file()
    link.open(path)
    times = {field: str(getattr(link, f"get_file_{source}_time_as_integer")()) for field, source in (("created", "creation"), ("modified", "modification"), ("accessed", "access"))}
    out = {**times, "size": link.file_size, "attributes": link.file_attribute_flags, "local": link.local_path, "network": link.network_path, "volume": [link.drive_type, link.drive_serial_number, link.volume_label], "description": link.description,
           "relative": link.relative_path, "working": link.working_directory, "arguments": link.command_line_arguments, "icon": link.icon_location, "machine": link.machine_identifier,
           "ids": [link.droid_volume_identifier, link.droid_file_identifier, link.birth_droid_volume_identifier, link.birth_droid_file_identifier], "items": []}
    if link.link_target_identifier_data:
        items = pyfwsi.item_list()
        items.copy_from_byte_stream(link.link_target_identifier_data)
        for item in items.items:
            kind = type(item).__name__
            if kind != "file_entry":
                out["items"].append([kind, getattr(item, "name", None) or getattr(item, "location", None) or getattr(item, "shell_folder_identifier", None)])
                continue
            extra = next(block for block in item.extension_blocks if type(block).__name__ == "file_entry_extension")
            out["items"].append([kind, extra.long_name, item.file_size, fat(item.get_modification_time_as_integer()), fat(extra.get_creation_time_as_integer()), fat(extra.get_access_time_as_integer()), extra.file_reference or 0])

    with open(path, "rb") as file:
        other = LnkParse3.lnk_file(file).get_json()
    head, info, data, ids = other["header"], other["link_info"], other["data"], other["extra"].get("DISTRIBUTED_LINK_TRACKER_BLOCK", {})
    agree(name, "LnkParse3 (header)", [out["created"], out["modified"], out["accessed"], out["size"]], [ticks(head["creation_time"]), ticks(head["modified_time"]), ticks(head["accessed_time"]), head["file_size"]])
    agree(name, "LnkParse3 (path)", out["local"] or None, info.get("local_base_path_unicode") or info.get("local_base_path"))
    agree(name, "LnkParse3 (text)", [out[field] for field in ("description", "relative", "working", "arguments", "icon")], [data.get(field) for field in ("description", "relative_path", "working_directory", "command_line_arguments", "icon_location")])
    agree(name, "LnkParse3 (tracker)", [out["machine"], *out["ids"]], [ids.get("machine_identifier"), *((ids.get(f"{field}_identifier") or "").lower() or None for field in ("droid_volume", "droid_file", "birth_droid_volume", "birth_droid_file"))])
    entries = [[part["extension_blocks"][0]["long_name"], part["file_size"], *(part["extension_blocks"][0][field] and f"{part['extension_blocks'][0][field]:%Y-%m-%dT%H:%M:%S}" for field in ("creation_time", "access_time")),
                (lambda ref: ref["mft_entry_index"] | ref["sequence_number"] << 48 if ref else 0)(part["extension_blocks"][0]["file_reference"])] for part in (other.get("target") or {}).get("items", []) if part["class"] == "File entry"]
    agree(name, "LnkParse3 (items)", [[item[1], item[2], *item[4:]] for item in out["items"] if item[0] == "file_entry"], entries)
    return out


def read_trace(name: str, path: str, data: bytes, unpacked: dict[str, str]) -> dict:
    trace = pyscca.file()
    trace.open(path)
    runs = [str(trace.get_last_run_time_as_integer(i)) for i in range(8)]
    out = {"version": trace.format_version, "program": trace.executable_filename, "hash": f"{trace.prefetch_hash:08X}", "runCount": trace.run_count, "runs": [run for run in runs if run != "0"],
           "volumes": [[volume.device_path, f"{volume.serial_number:08X}", str(volume.get_creation_time_as_integer())] for volume in trace.volumes], **listing([[entry.filename, entry.file_reference or 0] for entry in trace.file_metrics_entries], 60)}
    trace.close()
    if data.startswith(b"MAM\x04"):
        plain_text = lzxpress_huffman.decompress(data[8:])[:struct.unpack_from("<I", data, 4)[0]]
        unpacked[name] = out["expanded"] = hashlib.sha1(plain_text).hexdigest()
    else:
        unpacked[name] = hashlib.sha1(data).hexdigest()
    return out


def read_compound(name: str, path: str) -> dict:
    with olefile.OleFileIO(path, raise_defects=olefile.DEFECT_INCORRECT) as ole:
        streams = {"/".join(part): [ole.get_size(part), hashlib.sha1(ole.openstream(part).read()).hexdigest()] for part in ole.listdir()}
        agree(name, "olefile (issues)", [], ole.parsing_issues)
    library = pyolecf.file()
    library.open(path)
    agree(name, "libolecf", streams, {item.name: [item.size, hashlib.sha1(item.read(item.size) if item.size else b"").hexdigest()] for item in library.root_item.sub_items})
    out, item = {"streams": streams}, library.root_item.get_sub_item_by_name("DestList")
    if item:
        reader, place, out["entries"] = jump_list.AutomaticDestinationsFile(), 32, []
        reader._ReadDestListHeader(item)
        out["version"] = reader._format_version
        while place < item.size:
            entry, size = reader._ReadStructureWithSizeHint(item, place, reader._DEST_LIST_ENTRY_V1 if reader._format_version == 1 else reader._DEST_LIST_ENTRY_V3, "entry")
            place += size
            out["entries"].append({"number": entry.entry_number, "path": entry.path, "computer": entry.hostname.split("\0")[0], "used": str(entry.last_modification_time), "pin": entry.pin_status, "uses": getattr(entry, "unknown5", None) if reader._format_version > 1 else None, "file": str(entry.droid_file_identifier)})
    library.close()
    return out


def read_custom(data: bytes, name: str) -> dict:
    """dissect searches for the class id of a link, which comes twice per entry: in front of the link and inside it.

    The path is not compared, because dissect.shellitem ignores the offsets in the link information and so cannot read a path
    that is stored in Unicode there.
    """
    heads = [link.link_header for link in CustomDestinationFile(io.BytesIO(data), name) if link.link_header]
    return {"links": [[str(head.creation_time), str(head.write_time), head.filesize] for head in heads]}


def read_recycled(data: bytes) -> dict:
    header = (c_recyclebin.header_v1 if data[0] == 1 else c_recyclebin.header_v2)(data)
    return {"version": header.version, "size": header.file_size, "deleted": str(header.timestamp), "path": header.filename.rstrip("\0")}


def read_all_at_once(paths: dict[str, str]) -> dict:
    """dissect.target gets a C: drive with all files in their usual places and has to recognise the computer by itself."""
    disk = VirtualFilesystem(case_sensitive=False, alt_separator="\\")
    recent, logs_, config = "Users/ana/AppData/Roaming/Microsoft/Windows/Recent/", "Windows/System32/winevt/Logs/", "Windows/System32/config/"
    places = {config + "SYSTEM": "SYSTEM", config + "SOFTWARE": "SOFTWARE", "Users/ana/NTUSER.DAT": "NTUSER.DAT", "Windows/AppCompat/Programs/Amcache.hve": "Amcache.hve", f"$Recycle.Bin/{ANA}/$I123456.docx": "recycle-v1.bin", f"$Recycle.Bin/{ANA}/$IABCDEF.docx": "recycle-v2.bin",
              **{logs_ + name: name for name in ("Security.evtx", "System.evtx", "ForwardedEvents.evtx")}, **{recent + name: name for name in paths if name.endswith(".lnk")}, **{f"Windows/Prefetch/{w.prefetch_name(NOTEPAD)[:-4]}{i}.pf": name for i, name in enumerate(("v26.pf", "v30.pf", "v31.pf"))},
              recent + "CustomDestinations/" + NAMES["tasks.customDestinations-ms"]: "tasks.customDestinations-ms"}
    for place, name in places.items():
        disk.map_file(place, paths[name])
    target = Target()
    target.filesystems.add(disk)
    target.fs.mount("sysvol", disk)
    target.fs.mount("c:", disk)
    target.apply()
    rows = {"userassist": target.userassist, "bam": target.bam, "usb": target.usb, "runkeys": target.runkeys, "services": target.services, "run commands": target.mru.run, "recent documents": target.mru.recentdocs, "programs in Amcache": target.amcache.application_files,
            "prefetch": target.prefetch, "recycle bin": target.recyclebin, "custom jump list": target.jumplist.custom_destination, "shortcuts": target.lnk, "events": target.evtx}
    return {"system": target.version, "computer": target.hostname, "installed": str(target.install_date), "users": [user.name for user in target.users()], "records": {name: len(list(call())) for name, call in rows.items()}}


def layout(value, depth: int) -> str:
    """JSON with one line per row, so that a change of the golden file can be read in a diff."""
    if depth and isinstance(value, (dict, list)) and value:
        inner = [(f"{json.dumps(key, ensure_ascii=False)}: " if isinstance(value, dict) else "") + layout(item, depth - 1) for key, item in (value.items() if isinstance(value, dict) else enumerate(value))]
        return ("{\n" if isinstance(value, dict) else "[\n") + ",\n".join(inner) + ("\n}" if isinstance(value, dict) else "\n]")
    return json.dumps(value, ensure_ascii=False)


def main() -> None:
    logging.disable(logging.CRITICAL)  # regipy and dissect report every key that a small hive does not have
    OUT.mkdir(parents=True, exist_ok=True)
    shortcuts = links()
    files = {**logs(), **hives(), **shortcuts, **jump_lists(shortcuts), **traces(), "recycle-v1.bin": w.recycle_info("C:\\Users\\ana\\Documents\\old.docx", 9, m(3), version=1), "recycle-v2.bin": w.recycle_info("C:\\Users\\ana\\Documents\\\u00fcn\u00ef \u540d\u524d.docx", 48213, m(3))}
    if files != {**logs(), **hives(), **links(), **jump_lists(shortcuts), **traces(), **{name: files[name] for name in ("recycle-v1.bin", "recycle-v2.bin")}}:
        raise SystemExit("the writers are not deterministic")
    samples, unpacked, paths = {}, {}, {}
    with tempfile.TemporaryDirectory() as folder:
        for name, data in files.items():
            path = paths[name] = f"{folder}/{name}"
            Path(path).write_bytes(data)
            suffix = Path(name).suffix
            if suffix == ".evtx":
                kind, reading = "evtx", read_log(name, path, data)
            elif data.startswith(b"regf"):
                kind, reading = "regf", read_hive(name, path, data)
            elif suffix == ".lnk":
                kind, reading = "lnk", read_link(name, path)
            elif suffix == ".pf":
                kind, reading = "prefetch-mam" if data.startswith(b"MAM") else "prefetch", read_trace(name, path, data, unpacked)
            elif name.startswith("recycle"):
                kind, reading = "recycle-info", read_recycled(data)
            elif "custom" in name:
                kind, reading = "jumplist-custom", read_custom(data, NAMES[name])
            else:
                kind, reading = "cfb", read_compound(name, path)
            packed = len(data) > 8192
            stored = gzip.compress(data, 9, mtime=0) if packed else data
            (OUT / (name + ".gz" if packed else name)).write_bytes(stored)
            samples[name] = {"file": name + ".gz" if packed else name, "name": NAMES.get(name, name), "type": kind, "sha256": hashlib.sha256(data).hexdigest(), "reading": reading}
        agree("v30-long.pf", "dissect.util", unpacked["v30-long-plain.pf"], unpacked["v30-long.pf"])
        artifacts, computer = read_artifacts(paths), read_all_at_once(paths)
    # The plain twin only served the comparison above.
    del samples["v30-long-plain.pf"]
    (OUT / "v30-long-plain.pf.gz").unlink()
    version = importlib.metadata.version
    tools = {
        "evtx": {"evtx": version("evtx"), "libevtx": version("libevtx-python"), "dissect.eventlog": version("dissect.eventlog")}, "regf": {"yarp": yarp.__version__, "libregf": version("libregf-python"), "python-registry": version("python-registry"), "regipy": version("regipy")},
        "lnk": {"liblnk": version("liblnk-python"), "libfwsi": version("libfwsi-python"), "LnkParse3": version("LnkParse3")}, "prefetch": {"libscca": version("libscca-python"), "dissect.util": version("dissect.util")},
        "cfb": {"olefile": version("olefile"), "libolecf": version("libolecf-python"), "dtformats": version("dtformats")}, "jumplist-custom": {"dissect.target": version("dissect.target")}, "recycle-info": {"dissect.target": version("dissect.target")},
        "all": {"dissect.target": version("dissect.target")}}
    golden = {"tools": tools, "known": {tool: {"reason": reason, "values": seen_known[tool]} for tool, reason in KNOWN.items()}, "samples": samples, "artifacts": artifacts, "computer": computer}
    text = ",\n".join(f'"{name}": {layout(part, 4 if name == "samples" else 1)}' for name, part in golden.items())
    (OUT / "golden.json").write_text(f"{{\n{text}\n}}\n", encoding="utf-8")
    if others := {path.name for path in OUT.iterdir()} - {sample["file"] for sample in samples.values()} - {"golden.json", "foreign.json"}:
        print("not written by this script:", ", ".join(sorted(others)))
    size = sum(path.stat().st_size for path in OUT.iterdir())
    print(len(samples), "samples,", size, "bytes;", dict(seen_known), computer)


if __name__ == "__main__":
    main()
