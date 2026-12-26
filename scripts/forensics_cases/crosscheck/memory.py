"""Builds the sample memory image, runs Volatility 3 on it and stores what Volatility reports.

Run in a scratch environment that has volatility3 and jsonschema (they are not project dependencies). Without jsonschema
Volatility accepts any symbol file, so this script insists on it.

    <venv>/bin/python scripts/forensics_cases/crosscheck/memory.py            write golden/memory/
    <venv>/bin/python scripts/forensics_cases/crosscheck/memory.py --check    compare a fresh run with the committed files

Every result is compared with the description of the machine before it is stored, so the golden file cannot simply record
a mistake. Volatility runs offline with an empty cache in a temporary folder and gets our symbol file through ``-s``.
"""

from __future__ import annotations

import datetime as dt
import gzip
import hashlib
import importlib.metadata
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT.parent))
import jsonschema  # noqa: E402,F401  see the note above

from forensics_cases.lib import memory as m  # noqa: E402
from forensics_cases.lib.clock import WIB, at, iso  # noqa: E402

OUT = ROOT / "golden" / "memory"
IMAGE, LATER_IMAGE, SYMBOLS = "ltg-ws07.mem", "ltg-ws07-later.mem", m.SYMBOL_FILE_NAME
NOTE = "Synthetic teaching data: a generated image of a fictional machine, not a capture of a real system."


def sample_world() -> dict:
    """Workstation LTG-WS07 of a fictional printing company. It uses every feature of the writer once."""
    day = lambda text: at(f"2026-03-09 {text}", WIB)  # noqa: E731
    sid, files = "S-1-5-21-3120457781-1482094513-2093558120-1104", "C:\\Program Files"
    world = m.windows_machine("LTG-WS07", booted=day("07:41:12.250"), captured=day("14:22:31.480"), user="mira", sid=sid, logon=day("07:55:03.100"), domain="LINTANG")
    env, folder = world["user_environment"], "C:\\ProgramData\\LtgSync"
    user = dict(user=sid, session=1, environment=env, directory="C:\\Users\\mira\\")
    world["processes"] += [
        m.process(5240, "WINWORD.EXE", ppid=4716, created=day("13:58:20.700"), path=f"{files}\\Microsoft Office\\root\\Office16\\WINWORD.EXE", command=f'"{files}\\Microsoft Office\\root\\Office16\\WINWORD.EXE" /n "C:\\Users\\mira\\Documents\\offer-0309.docx"',
                  threads=5, modules=["USER32.dll", "SHELL32.dll", "WS2_32.dll"], title="offer-0309.docx - Word", strings=["Offer for 4,000 calendars, valid until 31 March 2026", "https://files.lintang-update.example/offer-0309.docx"],
                  handles=[m.handle("File", "C:\\Users\\mira\\Documents\\offer-0309.docx", access=0x12019F), m.handle("Mutant", "\\Sessions\\1\\BaseNamedObjects\\Local\\LtgOfferOpen")], **user),
        m.process(5812, "powershell.exe", ppid=5240, created=day("14:02:41.120"), path="C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe", command=f"powershell.exe -NoProfile -WindowStyle Hidden -File {folder}\\setup.ps1", threads=3,
                  modules=["USER32.dll", "combase.dll", "C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\clr.dll"], regions=[m.region("PAGE_EXECUTE_READWRITE", m.TEACHING_JIT, size=0x10000)],
                  strings=[f"PS {folder}> .\\setup.ps1", "Copying ltgsync.exe ... done", b"schtasks /query /tn LtgSync"], **user),
        m.process(6044, "conhost.exe", ppid=5812, created=day("14:02:41.260"), command="\\??\\C:\\Windows\\system32\\conhost.exe 0x4", modules=["USER32.dll"], **user),
        # Finished and freed: only a pool scan finds it. It was the parent of the hidden process.
        m.process(6120, "setup-helper.exe", ppid=5812, created=day("14:02:44.010"), exited=day("14:02:58.930"), **user),
        # Unlinked from the active list, but running and connected.
        m.process(6388, "ltgsync.exe", ppid=6120, created=day("14:02:57.480"), path=f"{folder}\\ltgsync.exe", command=f"{folder}\\ltgsync.exe --interval 300 --server sync.lintang-update.example", threads=2, hidden=True, privileges=["SeDebugPrivilege"], elevated=True,
                  modules=["WS2_32.dll", m.module(f"{folder}\\sync-hook.dll", size=0x18000, linked=False)], strings=["GET /v1/tasks?host=LTG-WS07", b"POST /v1/files HTTP/1.1\r\nHost: sync.lintang-update.example", "queued: C:\\Users\\mira\\Documents\\price-list.xlsx"],
                  handles=[m.handle("Mutant", "\\Sessions\\1\\BaseNamedObjects\\Local\\LtgSync"), m.handle("Key", f"USER\\{sid}\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Run", access=0x20006), m.handle("Process", pid=4716, access=0x1478), m.handle("File", "\\Device\\Afd\\Endpoint", access=0x16019F)], **user),
        m.process(6512, "notepad.exe", ppid=4716, created=day("09:12:05.000"), threads=[m.thread(), m.thread(start=0x2B4C0000010, created=day("14:03:10.555"))], modules=["USER32.dll", "GDI32.dll", "SHELL32.dll"], title="shift-notes.txt - Notepad", strings=["Shift notes: press 2 needs a new roller"],
                  regions=[m.region("PAGE_EXECUTE_READWRITE", m.TEACHING_MZ, size=0x5000, start=0x2B4C0000000),
                           m.region("PAGE_READWRITE", b"".join((f"page {n} of the note buffer ".encode() * 40).ljust(m.PAGE, b"\0") for n in range(5)), start=0x2B4D0000000, transition=[1, 2], paged_out=[3]),
                           m.region("PAGE_READONLY", b"\x01\x02locale tables (teaching bytes)", size=0xC9000, file="C:\\Windows\\System32\\locale.nls")], **user),
        m.process(6740, "msedge.exe", ppid=4716, created=day("08:20:44.900"), path=f"{files}\\Microsoft\\Edge\\Application\\msedge.exe", command=f'"{files}\\Microsoft\\Edge\\Application\\msedge.exe" --profile-directory=Default', threads=6, modules=["USER32.dll", "WS2_32.dll", "WININET.dll"],
                  regions=[m.region("PAGE_EXECUTE_READ", m.TEACHING_JIT, size=0x20000), m.region("PAGE_EXECUTE_READ", b"VoltQuest teaching bytes: this page was written from another process.", size=0x1000, written=True)],
                  strings=["https://intranet.lintang.example/orders?week=11", b"https://weather.example/bandung"], **user),
        # Finished, but a handle keeps the object alive: on the active list with an exit time and without threads.
        m.process(5004, "SearchProtocolHost.exe", ppid=1044, created=day("14:15:02.000"), exited=day("14:17:40.200"), listed=True),
    ]
    m.find(world, "winlogon.exe")["regions"].append(m.region("PAGE_NOACCESS", size=0x10000))
    world["drivers"].append(m.driver("ltgflt.sys", size=0xB000, listed=False))
    world["connections"] += [
        m.connection("TCP", ("10.20.7.31", 50412), ("203.0.113.77", 8443), pid=6388, created=day("14:03:00.040")), m.connection("TCP", ("10.20.7.31", 50388), ("203.0.113.77", 443), pid=6120, created=day("14:02:46.300"), state="CLOSED"),
        m.connection("TCP", ("10.20.7.31", 50377), ("198.51.100.24", 443), pid=5240, created=day("13:58:23.000"), state="CLOSE_WAIT"), m.connection("TCP", ("2001:db8:20:7::31", 50190), ("2001:db8:77::8", 443), pid=6740, created=day("14:21:55.500")),
        m.connection("TCP", ("127.0.0.1", 49670), pid=668, created=day("07:41:24.000")), m.connection("UDP", ("10.20.7.31", 137), pid=4, created=day("07:41:30.000")),
    ]
    return world


def later_sample(world: dict) -> dict:
    """Half an hour later: the word processor is closed, the hidden process has a new connection and a tool runs."""
    day = lambda text: at(f"2026-03-09 {text}", WIB)  # noqa: E731
    return m.later_world(world, captured=day("14:51:07.000"), exits={5240: day("14:40:12.000")}, start=[m.process(7004, "triage.exe", ppid=4716, created=day("14:50:58.000"), path="E:\\triage.exe", user=m.find(world, 4716)["user"], session=1, elevated=True)],
                         connections=[m.connection("TCP", ("10.20.7.31", 50466), ("203.0.113.77", 8443), pid=6388, created=day("14:43:00.500"))], closed=[("10.20.7.31", 50412)], changes={6388: {"strings": ["queued: C:\\Users\\mira\\Documents\\offer-0309.docx"]}})


class Volatility:
    def __init__(self, folder: Path, image: bytes, symbols: bytes):
        self.folder, self.environment = folder, {**os.environ, "XDG_CACHE_HOME": str(folder / "xdg")}  # otherwise it creates ~/.cache/volatility3
        (folder / "symbols").mkdir(parents=True)
        (folder / "cache").mkdir()
        (folder / IMAGE).write_bytes(image)
        (folder / "symbols" / SYMBOLS).write_bytes(symbols)

    def run(self, plugin: str, *args: str) -> list[dict]:
        command = [str(Path(sys.executable).with_name("vol")), "--offline", "-q", "-r", "json", "-o", str(self.folder), "--cache-path", str(self.folder / "cache"), "-s", str(self.folder / "symbols"), "-f", str(self.folder / IMAGE), plugin, *args]
        done = subprocess.run(command, env=self.environment, capture_output=True, text=True, check=False)
        noise = [line for line in done.stderr.splitlines() if line.strip() and not line.startswith("Volatility 3 Framework")]
        if done.returncode or noise:
            raise SystemExit(f"{plugin} failed ({done.returncode}):\n" + "\n".join(noise[-12:]))
        return json.loads(done.stdout)

    def dump(self, pid: int, start: int) -> list:
        """A region as Volatility writes it to a file: [pid, start, file name, size, SHA-256]."""
        [row] = self.run("windows.vadinfo", "--pid", str(pid), "--address", hex(start), "--dump")
        data = (self.folder / row["File output"]).read_bytes()
        return [pid, start, row["File output"], len(data), hashlib.sha256(data).hexdigest()]


def flat(rows: list[dict], depth: int = 0):
    for row in rows:
        yield depth, row
        yield from flat(row["__children"], depth + 1)


def take(rows: list[dict], *columns: str) -> list[list]:
    """Only the columns that say something about the image, without paths of the machine that ran this script."""
    return [[row[column] for column in columns] for _, row in flat(rows)]


def second(moment: dt.datetime | None) -> str | None:
    """Volatility drops fractions of a second."""
    return None if moment is None else iso(moment).replace("Z", "+00:00")


def same(label: str, found, expected) -> None:
    found, expected = sorted(map(repr, found)), sorted(map(repr, expected))
    if found != expected or not found:
        extra, missing = [item for item in found if item not in expected], [item for item in expected if item not in found]
        raise SystemExit(f"{label} differs from the machine description.\nOnly Volatility: {extra[:5]}\nOnly the description: {missing[:5]}")


def examine(volatility: Volatility, world: dict) -> dict:
    """Runs every supported plugin and compares the results with the description."""
    processes = world["processes"]
    running, listed = [p for p in processes if not p["exited"]], [p for p in processes if p["listed"]]
    scanned = {"pslist": listed, "psscan": processes}
    out: dict = {}
    out["info"] = {row["Variable"]: row["Value"] for row in volatility.run("windows.info") if row["Variable"] != "Symbols"}  # the skipped row is a local path
    same("windows.info", [out["info"]["SystemTime"], out["info"]["NTBuildLab"], out["info"]["KeNumberProcessors"]], [second(world["captured"]).replace("T", " "), m.BUILD_LAB, str(world["processors"])])

    columns = ["PID", "PPID", "ImageFileName", "Offset(V)", "Threads", "SessionId", "CreateTime", "ExitTime"]
    for name, expected in scanned.items():
        out[name] = take(volatility.run(f"windows.{name}"), *columns)
        same(f"windows.{name}", [[row[0], row[1], row[2], row[6], row[7]] for row in out[name]], [[p["pid"], p["ppid"], p["name"], second(p["created"]), second(p["exited"])] for p in expected])
    out["pstree"] = [[depth, row["PID"], row["PPID"], row["Audit"], row["Cmd"], row["Path"]] for depth, row in flat(volatility.run("windows.pstree"))]
    same("windows.pstree", [row[1] for row in out["pstree"]], [p["pid"] for p in listed])
    out["cmdline"] = take(volatility.run("windows.cmdline"), "PID", "Process", "Args")
    same("windows.cmdline", [row[::2] for row in out["cmdline"] if row[2]], [[p["pid"], p["command"]] for p in listed if not p["minimal"] and not p["exited"]])
    out["envars"] = take(volatility.run("windows.envars"), "PID", "Variable", "Value")
    same("windows.envars", [row[::2] for row in out["envars"] if row[1] == "USERNAME"], [[p["pid"], p["environment"].get("USERNAME", world["host"] + "$")] for p in listed if not p["minimal"] and not p["exited"]])
    out["getsids"] = take(volatility.run("windows.getsids"), "PID", "SID")
    same("windows.getsids", [next(row for row in out["getsids"] if row[0] == p["pid"]) for p in listed if not p["exited"]], [[p["pid"], p["user"]] for p in listed if not p["exited"]])
    out["privileges"] = [[row["PID"], row["Privilege"], row["Attributes"]] for _, row in flat(volatility.run("windows.privileges")) if row["Attributes"]]
    same("windows.privileges", {row[0] for row in out["privileges"]}, {p["pid"] for p in listed if not p["exited"]})
    out["sessions"] = take(volatility.run("windows.sessions"), "Process ID", "Session ID", "Session Type", "User Name")

    out["dlllist"] = take(volatility.run("windows.dlllist"), "PID", "Base", "Size", "Name", "Path", "LoadTime")
    same("windows.dlllist", {(row[0], row[4]) for row in out["dlllist"] if row[4].lower().endswith(".exe")}, {(p["pid"], p["path"]) for p in listed if not p["minimal"] and not p["exited"]})
    out["ldrmodules"] = take(volatility.run("windows.malware.ldrmodules"), "Pid", "Base", "InLoad", "InInit", "InMem", "MappedPath")
    out["vadinfo"] = take(volatility.run("windows.vadinfo"), "PID", "Start VPN", "End VPN", "Tag", "Protection", "CommitCharge", "PrivateMemory", "File")
    extra = [(p["pid"], r["protection"], r["size"]) for p in listed if not p["exited"] for r in p["regions"]]
    same("windows.vadinfo", [one for one in extra if one in [(row[0], row[4], row[2] - row[1] + 1) for row in out["vadinfo"]]], extra)
    out["malfind"] = take(volatility.run("windows.malware.malfind"), "PID", "Process", "Start VPN", "End VPN", "Tag", "Protection", "Notes", "Hexdump")
    same("windows.malware.malfind", [(row[0], row[5], row[6], row[3] - row[2] + 1) for row in out["malfind"]],
         [(p["pid"], r["protection"], "MZ header" if r["content"][:2] == b"MZ" else None, r["size"]) for p in listed if not p["exited"] for r in p["regions"] if r["protection"] == "PAGE_EXECUTE_READWRITE" or r["protection"].startswith("PAGE_EXECUTE") and r["written"]])
    out["handles"] = take(volatility.run("windows.handles"), "PID", "HandleValue", "Type", "GrantedAccess", "Name")
    same("windows.handles", [row[0] for row in out["handles"] if row[2] in {"File", "Key", "Mutant"}], [p["pid"] for p in listed if not p["exited"] for _ in p["handles"]])
    # Plugins that walk the active list miss an unlinked process, but these two also accept the physical offset of its object.
    for item in (p for p in running if not p["listed"]):
        [row] = [row for row in volatility.run("windows.psscan", "--physical") if row["PID"] == item["pid"]]
        offset = [value for name, value in row.items() if name.startswith("Offset")][0]
        out["unlinked"] = {"pid": item["pid"], "physical": offset, "dlllist": take(volatility.run("windows.dlllist", "--offset", hex(offset)), "PID", "Base", "Size", "Name", "Path", "LoadTime"), "handles": take(volatility.run("windows.handles", "--offset", hex(offset)), "PID", "HandleValue", "Type", "GrantedAccess", "Name")}
        same("windows.handles --offset", [row[2] for row in out["unlinked"]["handles"]], [one["kind"] for one in item["handles"]])
        same("windows.dlllist --offset", {row[4] for row in out["unlinked"]["dlllist"]} & {item["path"]}, {item["path"]})
    out["threads"] = take(volatility.run("windows.thrdscan"), "PID", "TID", "StartPath", "Win32StartAddress", "Win32StartPath", "CreateTime")
    same("windows.thrdscan", [row[0] for row in out["threads"]], [p["pid"] for p in running for _ in range(p["threads"] if isinstance(p["threads"], int) else len(p["threads"]))])

    drivers = [{"path": "\\SystemRoot\\system32\\ntoskrnl.exe", "size": m.LARGE_PAGE, "listed": True}, *world["drivers"]]
    for name, expected in {"modules": [d for d in drivers if d["listed"]], "modscan": drivers}.items():
        out[name] = take(volatility.run(f"windows.{name}"), "Base", "Size", "Name", "Path")
        same(f"windows.{name}", [row[1:] for row in out[name]], [[d["size"], d["path"].split("\\")[-1], d["path"]] for d in expected])
    out["netscan"] = take(volatility.run("windows.netscan"), "Proto", "LocalAddr", "LocalPort", "ForeignAddr", "ForeignPort", "State", "PID", "Owner", "Created")
    names, expected = {p["pid"]: p["name"] for p in processes}, []
    for one in world["connections"]:
        versions = ["v4", "v6"] if one["local"][0] == "::" else ["v6"] if ":" in one["local"][0] else ["v4"]
        for version in versions:
            nothing = "0.0.0.0" if version == "v4" else "::"
            far = one["remote"] or ("*" if one["protocol"] == "UDP" else nothing, 0)
            expected.append([one["protocol"] + version, nothing if one["local"][0] == "::" else one["local"][0], one["local"][1], far[0], far[1], one["state"], one["pid"], names[one["pid"]], second(one["created"])])
    same("windows.netscan", out["netscan"], expected)
    out["psxview"] = take(volatility.run("windows.malware.psxview"), "Name", "PID", "pslist", "psscan", "thrdscan", "csrss")
    same("windows.malware.psxview", [row[1:5] for row in out["psxview"]], [[p["pid"], p["listed"], True, not p["exited"]] for p in processes if "-" not in p["name"]])  # it skips names with a hyphen
    out["filescan"] = sorted({row[0] for row in take(volatility.run("windows.filescan"), "Name")})
    out["mutantscan"] = sorted({row[0] for row in take(volatility.run("windows.mutantscan"), "Name") if row[0]})
    return out


def main() -> int:
    world = sample_world()
    image, symbols = m.memory_image(world)
    code = "import sys, hashlib; sys.path[:0] = sys.argv[1:]; from memory import *; print(hashlib.sha256(m.memory_image(sample_world())[0]).hexdigest())"
    digests = {subprocess.run([sys.executable, "-B", "-c", code, str(Path(__file__).parent), str(ROOT.parent)], env={**os.environ, "PYTHONHASHSEED": seed}, capture_output=True, text=True, check=True).stdout.strip() for seed in ("1", "2")}
    if digests != {hashlib.sha256(image).hexdigest()}:
        raise SystemExit("Two runs of the generator give different images")
    with tempfile.TemporaryDirectory() as name:
        volatility = Volatility(Path(name) / "first", image, symbols)
        results = examine(volatility, world)
        # Every page that Volatility can reach for two processes: [virtual, physical, size].
        results["memmap"] = {str(pid): take(volatility.run("windows.memmap", "--pid", str(pid)), "Virtual", "Physical", "Size") for pid in (4, 6512)}
        results["dumps"] = [volatility.dump(6512, one["start"]) for one in m.find(world, 6512)["regions"] if one["start"]]
        second_world = later_sample(world)
        second_image, _ = m.memory_image(second_world)
        later = examine(Volatility(Path(name) / "second", second_image, symbols), second_world)
        moved = [row for row in later["psscan"] if any(row[0] == old[0] and row[3] != old[3] for old in results["psscan"])]
        if moved:
            raise SystemExit(f"Processes moved between the two snapshots: {moved}")
    golden = {"note": NOTE, "tool": "Volatility 3", "version": importlib.metadata.version("volatility3"), "python": sys.version.split()[0], "image": {"name": IMAGE, "size": len(image), "sha256": hashlib.sha256(image).hexdigest()},
              "symbols": {"name": SYMBOLS, "sha256": hashlib.sha256(symbols).hexdigest()}, "results": results, "later": {"name": LATER_IMAGE, "sha256": hashlib.sha256(second_image).hexdigest(), "pslist": later["pslist"], "psscan": later["psscan"], "netscan": later["netscan"]}}
    lines = ",\n".join(f" {json.dumps(key)}: {json.dumps(value, ensure_ascii=False)}" for key, value in results.items())
    text = json.dumps({**golden, "results": 0}, ensure_ascii=False, indent=1).replace('"results": 0', '"results": {\n' + lines + "\n }") + "\n"
    files = {IMAGE + ".gz": gzip.compress(image, 9, mtime=0), LATER_IMAGE + ".gz": gzip.compress(second_image, 9, mtime=0), SYMBOLS: symbols, "golden.json": text.encode()}
    if "--check" in sys.argv:
        plain = lambda name, data: gzip.decompress(data) if name.endswith(".gz") else data  # noqa: E731  zlib versions compress differently
        stale = [name for name, data in files.items() if not (OUT / name).exists() or plain(name, (OUT / name).read_bytes()) != plain(name, data)]
        print(f"stale: {', '.join(stale)}" if stale else "The memory samples match the generator and Volatility.")
        return 1 if stale else 0
    OUT.mkdir(parents=True, exist_ok=True)
    for name, data in files.items():
        (OUT / name).write_bytes(data)
        print(f"{name}: {len(data):,} bytes")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
