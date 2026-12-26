# Windows family: usage note for case authors

Writers: `scripts/forensics_cases/lib/windows.py`. Readers and operations: `frontend/src/engine/forensics/formats/windows.js` and
`windows-*.js`. View: `RegistryView.jsx`. The Python blocks run in this order in one session, started in the repository root. The proofs in section 8 were run
against the files that these blocks make.

## 1. Setup

In a case module: `from ..lib import windows as w` and `from ..lib.clock import WIB, at`. In a shell:

```python
import sys; sys.path.insert(0, "scripts")
from forensics_cases.lib import windows as w
from forensics_cases.lib.clock import WIB, at

ANA = "S-1-5-21-1004336348-1177238915-682003330-1001"
def day(text): return at(f"2026-03-{text}", WIB)      # local time of the story; every writer takes aware datetimes
files = {}                                            # name -> bytes, as for case.evidence(name, data, type=...)
```

Every writer returns the bytes of one complete file. The same input gives the same bytes on every computer. GUIDs that Windows would draw
at random are derived from the content (`w.stable_guid("any", "text")`). Wrong input raises `ValueError` with the reason; for an event
with a misspelled or missing field the message lists all field names.

## 2. Event logs

`evtx(channel, computer, events, *, first=1, missing=(), slack=(), dirty=False, domain="WORKGROUP") -> bytes`

```python
log = [
    w.security(4624, day("02 09:41:57.310"), TargetUserName="ana", IpAddress="192.0.2.14", LogonType=3),
    w.security(4625, day("02 09:43:00"), TargetUserName="admin", IpAddress="198.51.100.7"),
    w.security(4688, day("02 09:44:10"), NewProcessId=0x1F40, NewProcessName=r"C:\Windows\System32\cmd.exe", CommandLine="cmd /c whoami"),
    w.security(4720, day("02 09:50:00"), TargetUserName="helpdesk2"),
    w.security(4634, day("02 09:55:00"), TargetUserName="ana", LogonType=3, hidden=True),   # deleted by stretching the record before it
    w.security(1102, day("02 10:05:00"), SubjectUserName="ana"),
]
files["Security.evtx"] = w.evtx("Security", "WS-01.lab.example", log, first=4100, missing={4103}, dirty=True,
                                slack=[w.security(4624, day("01 03:12:00"), TargetUserName="ghost", record=17)])

files["System.evtx"] = w.evtx("System", "WS-01.lab.example", [
    w.system(6005, day("02 08:00:00")),                                                    # 6006 the same way
    w.system(7045, day("02 08:10:00"), ServiceName="Upd", ImagePath=r"C:\ProgramData\upd.exe"),
    w.system(7036, day("02 08:10:01"), param1="Upd", param2="running"),
    w.system(1, day("02 08:20:00"), NewTime=day("02 08:20:00"), OldTime=day("02 09:20:00")),   # the clock was set back one hour
    w.system(104, day("02 08:30:00"), SubjectUserName="ana", Channel="Windows PowerShell")])

files["PowerShell.evtx"] = w.evtx(w.CHANNELS["powershell"], "WS-01.lab.example", [
    w.powershell(day("02 09:45:00"), "Get-ChildItem C:\\Users | Export-Csv out.csv"), w.powershell(day("02 09:46:00"), "Invoke-WebRequest https://files.example/a", flagged=True)])
files["Tasks.evtx"] = w.evtx(w.CHANNELS["tasks"], "WS-01.lab.example", [
    w.tasks(106, day("02 09:47:00"), TaskName=r"\Upd"), w.tasks(200, day("02 09:48:00"), TaskName=r"\Upd", ActionName=r"C:\ProgramData\upd.exe")])
files["Sessions.evtx"] = w.evtx(w.CHANNELS["sessions"], "WS-01.lab.example", [
    w.session(21, day("02 09:41:58"), user=r"WS-01\ana", address="192.0.2.14"), w.session(24, day("02 09:59:00"), user=r"WS-01\ana", address="192.0.2.14")])

tool = {"ProcessId": 8000, "Image": r"C:\Users\ana\Downloads\tool.exe"}
files["Sysmon.evtx"] = w.evtx(w.CHANNELS["sysmon"], "WS-01.lab.example", [
    w.sysmon(1, day("02 09:49:00"), **tool, CommandLine="tool.exe -q", Hashes="SHA256=" + "AB" * 32),
    w.sysmon(3, day("02 09:49:01"), **tool, SourceIp="10.0.2.15", SourcePort=50111, DestinationIp="203.0.113.9", DestinationPort=443),
    w.sysmon(11, day("02 09:49:02"), **tool, TargetFilename=r"C:\Users\ana\AppData\Local\Temp\a.bin"),
    w.sysmon(13, day("02 09:49:03"), **tool, TargetObject=r"HKU\S-1-5-21\Software\Microsoft\Windows\CurrentVersion\Run\Upd", Details=r"C:\ProgramData\upd.exe"),
    w.sysmon(22, day("02 09:49:04"), **tool, QueryName="cdn.files.example", QueryResults="203.0.113.9;")])

stick = dict(Manufacturer="Fabrikam", Model="Data Stick", SerialNumber="FB0042001987", ParentId=r"USB\VID_0951&PID_1666\FB0042001987")
files["Partition.evtx"] = w.evtx(w.CHANNELS["partition"], "WS-01.lab.example", [
    w.usb_disk(day("02 10:00:00"), Capacity=8004304896, **stick), w.usb_disk(day("02 10:12:00"), Capacity=0, **stick)])   # plugged in, removed
files["Drivers.evtx"] = w.evtx(w.CHANNELS["user_drivers"], "WS-01.lab.example", [
    w.usb_driver(day("02 10:00:02"), instance=r"SWD\WPDBUSENUM\_??_USBSTOR#DISK&VEN_FABRIKAM&PROD_DATA_STICK#FB0042001987&0#")])

# Any other event: the provider, the id and ordered (name, kind, value) fields.
backup = w.Provider("Fabrikam-Backup", w.stable_guid("Fabrikam-Backup"))
files["Application.evtx"] = w.evtx("Application", "WS-01.lab.example", [
    w.Event(backup, 12, day("02 11:00:00"), [("Job", "str", "nightly"), ("Files", "u32", 418), ("Started", "time", day("02 10:58:00"))], level=4)])
```

| Helper | Event ids | Values you must give (the rest has real defaults) |
| --- | --- | --- |
| `security` | 4624, 4625, 4634, 4648, 4726 | `TargetUserName` |
| | 4616 | `PreviousTime`, `NewTime` (datetimes) |
| | 4672, 4732 | none (4732: `MemberSid` is the new member, `TargetUserName` the group) |
| | 4688 | `NewProcessId`, `NewProcessName`, `CommandLine` |
| | 4697 / 4698 | `ServiceName`, `ServiceFileName` / `TaskName`, `TaskContent` |
| | 4720 / 1102 | `TargetUserName` / `SubjectUserName` (default `user`) |
| `system` | 1 / 104 / 7036 / 7045 / 6005, 6006 | `NewTime`, `OldTime` / `SubjectUserName` / `param1` / `ServiceName`, `ImagePath` / none |
| `sysmon` | 1, 3, 11, 13, 22 | `ProcessId`, `Image` and the values shown above |
| `tasks` | 106 / 200 | `TaskName` / `TaskName`, `ActionName` |
| `session` | 21, 23, 24, 25 | `user`, for example `WS-01\ana` |
| `usb_disk`, `usb_driver` | 1006, 2003 | `Capacity`, `Manufacturer`, `Model`, `SerialNumber` / `instance` |

- All helpers take `record=` (own record id), `pid=`, `tid=`, `hidden=`. `{host}` and `{domain}` inside a text value are replaced.
- `4624` and `4625` choose their defaults by `LogonType` (3 network, 5 service, others local). In 4624 `LogonType` defaults to 2, in 4625 to 3.
- **Anti-forensics:** `missing={4103}` leaves out a record id (a gap). `hidden=True` gives a record that a real tool does not list, because the
  record before it covers it. `slack=[...]` puts older records behind the live ones. `dirty=True` sets the "not closed cleanly" flag.
- Event kinds for `Event`: `str u8 u16 i32 u32 u64 x32 x64 ptr bool guid sid time bin list`.
- Prefer `usb_disk` to `usb_driver`: Windows 10 has the log of 2003 switched off, and the element around its two values is not confirmed.

## 3. Registry hives

`Key(name, written=None, values={}, keys=[], removed={}, deleted=False)`, `key.at(path, written=None, values=None) -> Key`,
`regf(root, *, name="", written=None, minor=5, lists=None, dirty=False) -> bytes`

```python
user = w.Key("ROOT", day("01 08:00:00"))                                                   # NTUSER.DAT
w.user_assist(user, day("02 09:50:00"), [(r"C:\Windows\System32\cmd.exe", 7, day("02 09:44:10"), 3, 61000), (r"C:\Program Files\Fabrikam\Sync\sync.exe", 2, day("01 17:00:00"))])
w.recent_docs(user, [("plan.docx", day("02 09:51:00")), ("budget.xlsx", day("02 09:55:00")), ("Projects", day("02 09:52:00"))])
w.run_mru(user, day("02 09:43:50"), ["cmd", r"\\files.example\share"])                     # newest first
w.run_key(user, day("02 09:48:30"), {"Upd": r"C:\ProgramData\upd.exe"})                    # once=True: RunOnce, machine=True: SOFTWARE hive
app = user.at(r"Software\Fabrikam\Sync", day("02 09:00:00"), {"": "default value", "Server": "sync.example", "Interval": 900, "Folders": ["Projects", "Plans"], "Token": bytes(range(16)),
                                                              "Home": w.expand(r"%USERPROFILE%\Sync"), "Quota": w.qword(5 * 2**30), "Kind": w.Raw(0, b"")})
app.removed["LastTarget"] = r"E:\export"                                                   # a deleted value: its cell is free, its content is still there
wiper = user.at(r"Software\Wiper", day("02 10:01:00"), {"Passes": 3})
wiper.deleted = True                                                                       # a deleted key; now give the parent the time of the deletion:
user.at("Software", day("02 10:03:00"))
files["NTUSER.DAT"] = w.regf(user, name=r"\??\C:\Users\ana\ntuser.dat")

system = w.Key("ROOT", day("01 08:00:00"))                                                 # SYSTEM
w.control_set(system, day("01 08:00:00"))                                                  # always: Select and ControlSet001
w.computer_name(system, day("01 08:00:00"), "WS-01", "lab.example")
w.time_zone(system, day("01 08:00:00"))                                                    # default: SE Asia Standard Time, +07:00
w.usb_storage(system, vendor="Fabrikam", product="Data Stick", revision="1.00", serial="FB0042001987", installed=day("02 10:00:00"), connected=day("02 10:00:00"), removed=day("02 10:12:00"), drive="E:")
w.mounted_device(system, day("01 08:00:00"), "C:", (0x1A2B3C4D, 1048576))                  # disk signature and byte offset; also a GPT GUID (text) or raw bytes
w.service(system, day("02 08:10:00"), "Upd", r"C:\ProgramData\upd.exe")
w.bam(system, ANA, {r"C:\Users\ana\Downloads\tool.exe": day("02 09:49:00")})
w.shutdown(system, day("02 18:00:00"))
files["SYSTEM"] = w.regf(system, name="SYSTEM")

software = w.Key("ROOT", day("01 08:00:00"))                                               # SOFTWARE
w.windows_version(software, day("01 08:00:00"), at("2025-11-03 08:30"), owner="ana")
w.profile(software, day("01 08:00:00"), ANA, r"C:\Users\ana")
w.network_profile(software, "Kampus-WiFi", day("01 08:05:00"), day("02 08:02:00"), tz=WIB, suffix="campus.example")   # stores local time, so tz is required
files["SOFTWARE"] = w.regf(software, name=r"\SystemRoot\System32\Config\SOFTWARE")

amcache = w.Key("ROOT", day("02 09:49:10"))                                                # Amcache.hve
w.amcache_file(amcache, day("02 09:49:10"), r"C:\Users\ana\Downloads\tool.exe", sha1="da39a3ee5e6b4b0d3255bfef95601890afd80709", size=45056, linked=at("2024-06-01 10:00"), publisher="fabrikam", product="tool", version="1.2.0.0")
files["Amcache.hve"] = w.regf(amcache, name=r"\??\C:\Windows\AppCompat\Programs\Amcache.hve")
assert w.rot13("cmd.exe") == "pzq.rkr" and len(w.systemtime(day("02 08:00:00"), WIB)) == 16 and len(w.sid_bytes(ANA)) == 28   # building blocks for Raw values
```

- Python types of values: `str` REG_SZ, `int` REG_DWORD, `bytes` REG_BINARY, `list` REG_MULTI_SZ, `w.expand` REG_EXPAND_SZ, `w.qword` REG_QWORD,
  `w.Raw(type, data)` any other type.
- A hive stores one time per key and none per value. A key without `written` takes the time of its parent.
- `dirty=True` gives a hive with unfinished changes (the reader warns). `lists` and `minor` choose older list and format versions.

## 4. Shortcuts and jump lists

`lnk(target, *, folder, size, created, modified, accessed, attributes, volume, reference, folders, items, description, relative, working, arguments, icon, icon_index, show, hotkey, machine, droid, birth) -> bytes`

```python
local = w.lnk(r"C:\Users\ana\Documents\plan.xlsx", size=48213, created=day("01 09:00:00"), modified=day("02 09:00:00"), accessed=day("02 09:51:00"), reference=w.mft_reference(88112, 4),
              working=r"C:\Users\ana\Documents", machine="ws-01", droid=("5d3a1f7e-2222-4c4c-8a8a-000000000001", w.time_uuid(day("01 08:30:00"), "02:00:5e:10:00:07")))
usb = w.lnk(r"E:\export\plan.zip", size=5120, created=day("02 10:02:00"), modified=day("02 10:02:00"), accessed=day("02 10:02:00"), volume=w.Volume(0x9F00C0DE, "DATA STICK", "removable"), machine="ws-01")
share = w.lnk(r"\\files.example\finance\plan.docx", size=1200, created=day("01 09:00:00"), modified=day("01 09:00:00"), accessed=day("02 09:00:00"))
files["plan.lnk"], files["export.lnk"], files["share.lnk"] = local, usb, share
assert w.item_list(r"C:\Users\ana") and w.file_item("plan.xlsx", size=48213)               # parts of a link, only for unusual links

word = w.app_id(r"C:\Program Files\Fabrikam\Sync\sync.exe")                                # 16 hex digits, the name of a jump list
files[f"{word}.automaticDestinations-ms"] = w.jumplist_automatic([
    w.JumpItem(r"C:\Users\ana\Documents\plan.xlsx", local, day("02 09:51:00"), "ws-01", uses=4), w.JumpItem(r"E:\export\plan.zip", usb, day("02 10:02:00"), "ws-01", pinned=0)], leftover={7: share})
files[f"{word}.customDestinations-ms"] = w.jumplist_custom([("recent", []), ("Projects", [local]), (None, [w.lnk(r"C:\Windows\System32\cmd.exe", arguments="/k", show=7)])])
files["report.doc"] = w.compound({"WordDocument": b"synthetic" * 600, "Note": b"small stream"}, modified=day("02 09:00:00"))   # any OLE file
```

`time_uuid` refuses a MAC address that is not locally administered. `leftover` holds links whose list entry is gone. `None` as a category name
means "Tasks"; `"recent"` and `"frequent"` are the built-in categories.

## 5. Prefetch

`prefetch(path, runs, *, count=None, files=(), version=26, volume=0x1A2B3C4D, formatted=None, disk=3, references=None, command="", pack_mam=True) -> bytes`

```python
program = r"C:\Users\ana\Downloads\tool.exe"
files[w.prefetch_name(program)] = w.prefetch(program, [day("02 09:49:00"), day("01 16:20:00")], count=9, files=[r"C:\Windows\System32\kernel32.dll", r"C:\Users\ana\Downloads\list.txt"], version=30)
assert w.prefetch_name(program) == f"TOOL.EXE-{w.prefetch_hash(program):08X}.pf"
```

Runs: newest first, up to eight. Version 26 is Windows 8.1 (plain); 30 and 31 are Windows 10 and 11, compressed as on a real system (MAM).
The file name must be `prefetch_name(...)`: the reader compares it with the content.

## 6. Recycle Bin

`recycle_info(path, size, deleted, *, version=2) -> bytes`, `recycle_names(path, seed="") -> ("$I....ext", "$R....ext")`

```python
record, content = w.recycle_names(r"C:\Users\ana\Documents\old plan.docx")
files[record] = w.recycle_info(r"C:\Users\ana\Documents\old plan.docx", 48213, day("02 10:04:00"))    # version=1: Windows Vista to 8.1
```

In a disk image store both as `/$Recycle.Bin/<SID>/<name>`; the deleted content goes under the `$R` name.

## 7. Evidence types, record ids, columns

| `type=` | Name of the file | Record ids | Columns |
| --- | --- | --- | --- |
| `evtx` | `*.evtx` | `record/<EventRecordID>`; `slack/<id>` for recovered records | TimeCreated, EventID, Provider, Level, Computer, Channel, then the event's own field names, then EventRecordID, Task, Opcode, Keywords, Execution.ProcessID, Security.UserID, … |
| `regf` | any | `key/<path>`, `key/<path>/<value>`; the default value is `(default)`; `deleted/<path>[/<value>]` | Key, Value, Type, Data, Decoded (and Recovered) |
| `lnk` | `*.lnk` | `target`, `time/created`, `time/modified`, `time/accessed`, `target/size`, `target/attributes`, `volume/type`, `volume/serial`, `volume/label`, `network/share`, `string/arguments` (also `description`, `relative-path`, `working-directory`, `icon`), `item/<n>`, `item/<n>/created`, `item/<n>/accessed`, `tracker/machine`, `tracker/volume`, `tracker/file`, `tracker/birth-volume`, `tracker/birth-file` | Field, Value, Note |
| `cfb` (jump list) | `<app id>.automaticDestinations-ms` | `entry/<number, hex>`; `stream/<hex>` for a link without a list entry | Entry, LastUsed, Path, Computer, Uses, Pinned, Target, Arguments, FileIdTime, NetworkAddress, FileId |
| `cfb` (other) | any | `entry/<index>`, `entry/<index>/created`, `entry/<index>/modified` | Name, Type, Size, State |
| `jumplist-custom` | `*.customDestinations-ms` (required) | `category/<n>`, `entry/<n>`, `entry/<n>/<id of the link>` | Field, Value, Note |
| `prefetch`, `prefetch-mam` (version 30 and 31) | `prefetch_name(...)` | `program`, `hash`, `count`, `run/1` … `run/8`, `volume/<n>`, `volume/<n>/folder/<m>`, `file/<n>` | Field, Value, Note |
| `recycle-info` | `$I…` (required) | `path`, `size`, `deleted`, `content`, `owner` | Field, Value, Note |

- Path separators inside a registry path are `\`; a value follows after `/`. `%`, `#`, `/` and control characters in names are percent-encoded.
- A second record with the same id gets `@0x<file offset>`. The hidden record above is `slack/4105`, the ghost `slack/17`.
- Every stored time is a row with a `stamp`, so it can go on the case timeline. `kind` names the event, for example `Key last written`,
  `Program last started (UserAssist)`, `Network last connected`, `Jump list item last used`, `Moved to the Recycle Bin`.
- NetworkList times are local time without a zone: they appear on the timeline only after `case.clock(...)` for that item.
- An automatic jump list and any OLE file also open as a container: `EV-001:/1` is the link stream with the hex number 1.

## 8. Operations and proofs

`records.open`, `records.count`, `records.correlate` and `timeline.collect` work for every type. The registry has its own operations:

| Operation | Arguments | Result |
| --- | --- | --- |
| `registry.keys` | `ref`, `path` or `record`, `offset`, `limit` (5000) | `{ hive, storedName, format, written, warnings, key, keys, total }` |
| `registry.values` | `ref`, `path` or `record`, `offset`, `limit` (500) | `{ key, values: [{ ref, id, name, type, text, decoded, note, stamp, size, deleted, kind, summary }], total }` |
| `registry.data` | `ref`, `record`, `offset`, `length` (4096) | `{ size, at, parts, rows: [{ offset, hex, ascii }] }` |
| `registry.search` | `ref`, `query`, `limit` (200) | `{ matches: [{ ref, id, type, path, name, text, deleted }], more }` |
| `registry.locate` | `ref`, `record` | `{ key, value, index, trail }` |

Each key is `{ ref, id, name, path, written, deleted, children, values, decoded, kind, summary, at }`. `key/` is the root key.

A filter looks at the cells and at the readable sentence of a row (for events: at the event XML), not at `kind`. Rows of a hive come in the
order of the keys, up to 20,000. `rows` holds the first 500 unless `offset` and `limit` (at most 5000) say otherwise. `utc` is the time after the clock setting, `stamp.iso` the stored one.

```python
proofs = [  # (evidence name, operation, arguments without ref, select, expected)
    ("Security.evtx", "records.open", {}, ["rows", "id=record/4100", "text"], "Logon succeeded: ana from 192.0.2.14 (type 3)"),
    ("Security.evtx", "records.open", {"query": "EventID=4688"}, ["rows", 0, "cells", "CommandLine"], "cmd /c whoami"),
    ("Security.evtx", "records.open", {}, ["info", "Missing record ids"], 2),
    ("Security.evtx", "records.open", {}, ["rows", "id=slack/4105", "cells", "Recovered"], "unused space inside record 4104"),
    ("Security.evtx", "records.open", {}, ["rows", "id=slack/17", "cells", "TargetUserName"], "ghost"),
    ("System.evtx", "records.open", {"query": "EventID=7045"}, ["rows", 0, "cells", "ImagePath"], r"C:\ProgramData\upd.exe"),
    ("Partition.evtx", "records.open", {}, ["rows", 0, "cells", "SerialNumber"], "FB0042001987"),
    ("NTUSER.DAT", "records.open", {"query": '"program started"', "limit": 5000}, ["matched"], 2),
    ("NTUSER.DAT", "registry.values", {"path": r"Software\Microsoft\Windows\CurrentVersion\Run"}, ["values", "name=Upd", "text"], r"C:\ProgramData\upd.exe"),
    ("NTUSER.DAT", "registry.keys", {"path": "Software"}, ["key", "written", "iso"], "2026-03-02T03:03:00.0000000Z"),
    ("NTUSER.DAT", "records.open", {"limit": 5000}, ["rows", r"id=deleted/Software\Wiper/Passes", "cells", "Data"], "3"),
    ("NTUSER.DAT", "records.open", {"limit": 5000}, ["rows", r"id=deleted/Software\Fabrikam\Sync/LastTarget", "cells", "Data"], r"E:\export"),
    ("SYSTEM", "registry.search", {"query": "FB0042001987"}, ["matches", 0, "type"], "key"),
    ("SYSTEM", "records.open", {"query": '"Device last removed"', "limit": 5000}, ["rows", 0, "utc"], "2026-03-02T03:12:00Z"),
    ("SOFTWARE", "records.open", {"query": '"Network first connected"', "limit": 5000}, ["rows", 0, "stamp", "iso"], "2026-03-01T08:05:00.000"),
    ("Amcache.hve", "registry.search", {"query": "da39a3ee5e6b4b0d3255bfef95601890afd80709"}, ["matches", 0, "name"], "FileId"),
    ("export.lnk", "records.open", {}, ["rows", "id=volume/label", "cells", "Value"], "DATA STICK"),
    ("plan.lnk", "records.open", {}, ["rows", "id=time/modified", "utc"], "2026-03-02T02:00:00Z"),
    (f"{word}.automaticDestinations-ms", "records.open", {}, ["rows", "id=entry/1", "cells", "Path"], r"C:\Users\ana\Documents\plan.xlsx"),
    (f"{word}.customDestinations-ms", "records.open", {}, ["info", "Entries"], 2),
    (w.prefetch_name(program), "records.open", {}, ["rows", "id=run/1", "utc"], "2026-03-02T02:49:00Z"),
    (w.prefetch_name(program), "records.open", {}, ["rows", "id=count", "cells", "Value"], "9"),
    (record, "records.open", {}, ["rows", "id=deleted", "utc"], "2026-03-02T03:04:00Z"),
]
```
