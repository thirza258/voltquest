"""Guided lab pack "Memory Laboratory: What Was Running?": the memory of a paused desktop and two test images. Serves DF-301, DF-302 and DF-403.

Tuesday 14 April 2026, virtual desktop ARN-WS11 (UTC, local time is seven hours ahead):

    00:49:31.207  the machine starts, 01:02:44.118 the account tirta logs on
    01:04:05.310  msedge.exe, 01:07:48.902 MapDesk.exe (.NET, keeps compiled code in a private region), 02:40:51.087 mspaint.exe
    03:41:12.664  a process with the id 6248 starts C:\\ProgramData\\PrintQueue\\svchost.exe (7312)
    03:41:19.930  the same process starts prnsync.exe (7460), which is later missing from the active list; 6248 ends
    03:42:02.377  a thread starts in a private region of mspaint.exe
    03:42:08.140  prnsync.exe connects to 203.0.113.58:8443 and repeats this every ten minutes; three connections are left
    04:20:33.051  WINWORD.EXE starts and gets the free id 6248: it is not the parent of the two programs
    04:33:08.412  MapDesk.exe starts its updater, whose helper qz81kd.exe runs for six seconds; both end
    04:36:40.512  the administrator pauses the machine. Nothing in the evidence names the first owner of the id 6248

Wednesday 15 April 2026, laboratory test machine LAB-VM2 with the same Windows and the same MapDesk: paused at 03:05 UTC, then a
script builds five cases of a parent id that was used again (two of the processes are unlinked) and one of an ended parent, and
the machine is paused again at 03:15 UTC. ParentCheck, the plugin of DF-403, ran on both images.
"""

import csv
import hashlib
import io
import json

from ..lib.case import Case
from ..lib.clock import WIB, at
from ..lib.memory import GUID, PAGE, SYMBOL_FILE_NAME, connection, handle, later_world, locate, memory_image, pe_header, process, region, thread, windows_machine

DF301, DF302, DF403 = "memory-forensics-1", "memory-forensics-2", "advanced-memory-research"
FOLDER, MAPDESK, DOTNET = "C:\\ProgramData\\PrintQueue", "C:\\Program Files\\MapDesk", "C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319"
SERVER, DESKTOP = ("203.0.113.58", 8443), "10.24.6.31"
TIRTA = "S-1-5-21-2894410637-1170523386-3320915742-1113"
NOTE = b"Synthetic teaching bytes. This region contains no working program."
# Two small functions as a just-in-time compiler writes them: they return 42 and the sum of two numbers.
COMPILED = bytes.fromhex("5548 8bec b82a000000 5dc3 cccccccccc 5548 8bec 8bc1 03c2 5dc3 cccccccccc".replace(" ", "")).ljust(0x80, b"\xcc") + NOTE
LIST, CODE, HEADER = 0x1F24A6C0000, 0x2C3B8A40000, 0x24D71E50000  # start of the three regions that the questions are about
PLACED_SIZE = 5 * PAGE  # the region of mspaint.exe: a program header without a program, one page of text and three pages that were never used
PLACED = pe_header(PLACED_SIZE, stamp=at("2026-04-01 17:00:00")).ljust(PAGE, b"\0") + NOTE
OLD_ID, FALSE, UNLINKED, PAINT, MAP, UPDATER, HELPER = 6248, 7312, 7460, 6104, 5532, 5804, 5916
HELPER_NAME = "qz81kd.exe"
HELPER_LINE = f"2026-04-14T04:33:17Z update 6.2.1 unpacked, helper {HELPER_NAME} finished with code 0"


# -- the machines ------------------------------------------------------------------------------------------------------
def desktop() -> dict:
    """The paused desktop of the case."""
    day = lambda text: at(f"2026-04-14 {text}", WIB)  # noqa: E731
    world = windows_machine("ARN-WS11", booted=day("07:49:31.207"), captured=day("11:36:40.512"), user="tirta", sid=TIRTA, logon=day("08:02:44.118"), domain="ARUNIKA")
    user = dict(user=TIRTA, session=1, environment=world["user_environment"], directory="C:\\Users\\tirta\\")
    edge, word = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe", "C:\\Program Files\\Microsoft Office\\root\\Office16\\WINWORD.EXE"
    parts = [["C:\\Projects\\Harbour\\soundings.csv", "C:\\Projects\\Harbour\\piers.gpkg"], ["C:\\Projects\\Harbour\\tide-gauge.xlsx", "C:\\Projects\\Harbour\\harbour-2026.mapproj"], []]
    pages = b"".join("\r\n".join([f"PrintQueue list, part {number} of 3", *names, ""]).encode().ljust(PAGE, b"\0") for number, names in enumerate(parts, 1))
    world["processes"] += [
        process(5148, "msedge.exe", ppid=4716, created=day("08:04:05.310"), path=edge, command=f'"{edge}" --profile-directory=Default', threads=5, modules=["USER32.dll", "WS2_32.dll", "WININET.dll"],
                strings=["https://intranet.arunika.example/orders?week=16", "https://tides.example/harbour/table"], **user),
        process(MAP, "MapDesk.exe", ppid=4716, created=day("08:07:48.902"), path=f"{MAPDESK}\\MapDesk.exe", command=f'"{MAPDESK}\\MapDesk.exe" "C:\\Projects\\Harbour\\harbour-2026.mapproj"', threads=4, title="harbour-2026 - MapDesk",
                modules=["USER32.dll", "GDI32.dll", "WS2_32.dll", f"{DOTNET}\\clr.dll", f"{DOTNET}\\clrjit.dll", f"{MAPDESK}\\TileRender.dll"], regions=[region("PAGE_EXECUTE_READWRITE", COMPILED, size=0x10000, start=CODE)],
                strings=["MapDesk 6.2.0 (64 bit)", "2026-04-14T04:33:08Z update 6.2.1 found, starting MapDeskUpdate.exe", HELPER_LINE, "Layer 'Piers' has 148 objects"],
                handles=[handle("File", "C:\\Projects\\Harbour\\harbour-2026.mapproj", access=0x12019F), handle("Process", pid=UPDATER, access=0x101000)], **user),
        process(PAINT, "mspaint.exe", ppid=4716, created=day("09:40:51.087"), command='"C:\\Windows\\System32\\mspaint.exe" "C:\\Users\\tirta\\Pictures\\pier-sketch.png"', title="pier-sketch.png - Paint",
                threads=[thread(), thread(), thread(start=HEADER + 0x1000, created=day("10:42:02.377"))], modules=["USER32.dll", "GDI32.dll", "SHELL32.dll", "combase.dll"],
                regions=[region("PAGE_EXECUTE_READWRITE", PLACED, size=PLACED_SIZE, start=HEADER)],
                handles=[handle("File", "C:\\Users\\tirta\\Pictures\\pier-sketch.png", access=0x120089)], **user),
        # Both name the parent 6248. It ended before 04:20:33 UTC, and its process object is not in the image any more.
        process(FALSE, "svchost.exe", ppid=OLD_ID, created=day("10:41:12.664"), path=f"{FOLDER}\\svchost.exe", command=f"{FOLDER}\\svchost.exe --queue", threads=3, elevated=True, modules=["USER32.dll", "SHELL32.dll"],
                regions=[region("PAGE_READWRITE", pages, start=LIST, transition=[1], paged_out=[2])], handles=[handle("File", f"{FOLDER}\\queue.dat", access=0x12019F), handle("Mutant", "\\Sessions\\1\\BaseNamedObjects\\PrintQueue")], **user),
        process(UNLINKED, "prnsync.exe", ppid=OLD_ID, created=day("10:41:19.930"), path=f"{FOLDER}\\prnsync.exe", command=f"{FOLDER}\\prnsync.exe --server {SERVER[0]}:{SERVER[1]} --every 600", threads=4, hidden=True, elevated=True, privileges=["SeDebugPrivilege"], modules=["WS2_32.dll", "msvcrt.dll"],
                strings=[f"server={SERVER[0]}:{SERVER[1]}".encode(), b"every=600"], handles=[handle("Mutant", "\\Sessions\\1\\BaseNamedObjects\\PrintQueue"), handle("File", "\\Device\\Afd\\Endpoint", access=0x16019F), handle("Process", pid=PAINT, access=0x43A)], **user),
        process(OLD_ID, "WINWORD.EXE", ppid=4716, created=day("11:20:33.051"), path=word, command=f'"{word}" /n "C:\\Users\\tirta\\Documents\\site-notes.docx"', title="site-notes.docx - Word", threads=5, modules=["USER32.dll", "SHELL32.dll", "combase.dll"],
                strings=["Site notes, pier 4: two bollards are missing on the plan"], handles=[handle("File", "C:\\Users\\tirta\\Documents\\site-notes.docx", access=0x12019F)], **user),
        # The updater has ended, but MapDesk still holds a handle to it. Its helper is gone from the list.
        process(UPDATER, "MapDeskUpdate.exe", ppid=MAP, created=day("11:33:08.412"), exited=day("11:33:19.871"), listed=True, path=f"{MAPDESK}\\MapDeskUpdate.exe", **user),
        process(HELPER, HELPER_NAME, ppid=UPDATER, created=day("11:33:11.930"), exited=day("11:33:17.655"), path="C:\\Users\\tirta\\AppData\\Local\\Temp\\is-4QK2M.tmp\\" + HELPER_NAME, **user),
    ]
    far = lambda port, remote, pid, moment, state: connection("TCP", (DESKTOP, port), remote, pid=pid, created=day(moment), state=state)  # noqa: E731
    world["connections"] += [
        far(50107, ("198.51.100.60", 443), MAP, "11:09:27.330", "ESTABLISHED"), far(50171, SERVER, UNLINKED, "11:12:08.140", "CLOSED"), far(50198, SERVER, UNLINKED, "11:22:08.152", "CLOSED"), far(50224, SERVER, UNLINKED, "11:32:08.149", "ESTABLISHED"),
        far(50231, ("198.51.100.60", 443), UPDATER, "11:33:09.744", "CLOSED"), far(50240, ("198.51.100.24", 443), 5148, "11:35:41.206", "ESTABLISHED"),
    ]
    return world


def test_machine() -> tuple[dict, dict, list[list[str]]]:
    """The laboratory machine before and after the test script ran, and what the script wrote down."""
    day = lambda text: at(f"2026-04-15 {text}", WIB)  # noqa: E731
    sid = "S-1-5-21-1406271938-2750913846-908431177-1001"
    before = windows_machine("LAB-VM2", booted=day("09:41:20.415"), captured=day("10:05:00.204"), user="lab", sid=sid, logon=day("09:44:02.730"))
    user = dict(user=sid, session=1, environment=before["user_environment"], directory="C:\\Users\\lab\\")
    before["processes"] += [
        process(5488, "MapDesk.exe", ppid=4716, created=day("09:47:15.206"), path=f"{MAPDESK}\\MapDesk.exe", command=f'"{MAPDESK}\\MapDesk.exe"', threads=4, title="MapDesk", modules=["USER32.dll", "GDI32.dll", "WS2_32.dll", f"{DOTNET}\\clr.dll", f"{DOTNET}\\clrjit.dll", f"{MAPDESK}\\TileRender.dll"],
                regions=[region("PAGE_EXECUTE_READWRITE", COMPILED, size=0x10000)], strings=["MapDesk 6.2.0 (64 bit)"], **user),
        process(5636, "mspaint.exe", ppid=4716, created=day("09:48:31.554"), command='"C:\\Windows\\System32\\mspaint.exe"', title="Untitled - Paint", threads=3, modules=["USER32.dll", "GDI32.dll", "SHELL32.dll", "combase.dll"], **user),
    ]
    log, live, ended = [], {}, {}

    def note(moment: str, action: str, pid: int | str = "", ppid: int | str = "", program: str = "", kind: str = "") -> None:
        log.append([f"{day(moment):%Y-%m-%dT%H:%M:%S}.{day(moment).microsecond // 1000:03d}Z", action, pid, ppid, program, kind])

    def run(moment: str, pid: int, program: str, ppid: int, *, kind: str = "", until: str = "") -> None:
        """Starts a program; one with ``until`` ends there and leaves its id free."""
        note(moment, "start", pid, ppid, program, kind)
        item = dict(pid=pid, name=program, ppid=ppid, created=day(moment), path=f"C:\\Lab\\{program}", threads=1)
        (ended if until else live)[pid] = item | ({"exited": day(until)} if until else {})
        if until:
            note(until, "end", pid, "", program)

    note("10:05:00.204", "pause (image before)")
    run("10:07:30.118", 4288, "casemaker.exe", 4716)
    run("10:08:05.204", 5200, "starter.exe", 4288, until="10:08:20.133")
    for moment, pid in (("10:08:06.011", 5264), ("10:08:06.418", 5312), ("10:08:06.790", 5380)):
        run(moment, pid, "waiter.exe", 5200, kind="reused parent id")
    run("10:09:41.507", 5200, "filler.exe", 4288)
    run("10:09:50.320", 5900, "starter.exe", 4288, until="10:10:02.645")
    for moment, pid in (("10:09:51.002", 5964), ("10:09:51.377", 6012)):
        run(moment, pid, "waiter.exe", 5900, kind="reused parent id")
    run("10:11:17.290", 5900, "filler.exe", 4288)
    run("10:11:30.061", 6400, "starter.exe", 4288, until="10:11:41.214")
    run("10:11:30.880", 6460, "waiter.exe", 6400, kind="ended parent")
    for moment, pid in (("10:12:05.700", 5380), ("10:12:06.155", 6012)):
        note(moment, "unlink", pid, "", "waiter.exe")
        live[pid]["hidden"] = True
    note("10:15:00.377", "pause (image after)")
    # The first owners of 5200 and 5900 left nothing behind: their numbers belong to other programs now. 6400 is still in the pool.
    start = [process(**item, **user) for item in [*live.values(), ended[6400]]]
    after = later_world(before, captured=day("10:15:00.377"), start=start)
    return before, after, sorted(log)


def parent_check(world: dict) -> bytes:
    """What the plugin of DF-403 prints with ``-r csv``, byte by byte: Volatility drops fractions of a second and ends with an empty
    line. The rule runs on the description of the machine, not on the image; both results were compared once (cmp)."""
    listed = sorted((item for item in world["processes"] if item["listed"]), key=lambda item: (item["pid"] != 4, item["created"]))
    born, rows = {item["pid"]: item["created"] for item in listed}, [["TreeDepth", "PID", "PPID", "Process", "Created", "Finding"]]
    for item in listed:
        if item["ppid"] not in born or born[item["ppid"]] > item["created"]:
            rows.append(["0", item["pid"], item["ppid"], item["name"], f"{item['created']:%Y-%m-%d %H:%M:%S}.000000 UTC", "parent is younger" if item["ppid"] in born else "parent not in list"])
    return table(rows) + b"\n"


def table(rows: list[list]) -> bytes:
    out = io.StringIO()
    csv.writer(out, lineterminator="\n").writerows(rows)
    return out.getvalue().encode()


# -- reading the finished image ----------------------------------------------------------------------------------------
class Image:
    """Finds the places that the questions ask for in the finished bytes, by the same steps as the learner."""

    def __init__(self, data: bytes):
        self.data = data

    def number(self, offset: int, size: int = 8) -> int:
        return int.from_bytes(self.data[offset:offset + size], "little")

    def process(self, pid: int) -> int:
        """Offset of the process structure: the pool tag is 4 bytes, the structure 0x60 bytes behind the start of its block."""
        found = [at + 0x5C for at in self.tags(b"Proc") if self.number(at + 0x5C + field("UniqueProcessId")) == pid]
        assert len(found) == 1, (pid, found)
        return found[0]

    def tags(self, tag: bytes):
        at = self.data.find(tag)
        while at >= 0:
            if at % 16 == 4:
                yield at
            at = self.data.find(tag, at + 1)

    def walk(self, root: int, address: int) -> tuple[list[tuple[int, int]], int]:
        """The entries (offset, value) that lead from a virtual address to its place in the image, and this place."""
        table, steps = root, []
        for shift in (39, 30, 21, 12):
            place = table + 8 * (address >> shift & 511)
            entry = self.number(place)
            steps.append((place, entry))
            large = shift in (30, 21) and entry & 0x80
            table = entry & (1 << 52) - (1 << (shift if large or shift == 12 else 12))
            if large or shift == 12:
                return steps, table + (address & (1 << shift) - 1)
        raise AssertionError(address)


def field(name: str) -> int:
    return locate("_EPROCESS", name)[0]


def build() -> Case:
    case = Case(
        "lab-memory", code="LAB-14", kind="lab", level="advanced", title="Memory Laboratory: What Was Running?", minutes=120,
        summary="A desktop kept connecting to an address that nobody in the studio knows. Examine its memory, separate ordinary differences from those that need an explanation, and measure how far a check can be trusted.",
        organization="Arunika Map Studio (fictional)", role="You assist the memory examiner. The studio has authorised the examination of its desktop in writing. The test machine belongs to your own laboratory.",
        scenario=[
            "On Tuesday 14 April 2026 the firewall of Arunika Map Studio reported connections from the virtual desktop ARN-WS11 to 203.0.113.58, port 8443. Nobody in the studio knows this address. Tirta Wulandari had worked on the harbour plan there since the morning, with a map program, a browser, a drawing program and a word processor.",
            "Administrator Bagus Wirawan paused the machine at 11:36 WIB (UTC+07:00) and exported its memory. The disk and the event logs have not been collected yet. For comparison your laboratory exported the memory of LAB-VM2, a test machine with the same Windows build and the same map program, before and after a test whose steps were recorded.",
        ],
        tools=["volatility"], domains=["memory-malware"],
    )
    image, symbols = memory_image(desktop())
    before, after, steps = test_machine()
    log = [
        ("04:31:20.310", 'INFO action=ticket number=4471 text="firewall reports connections from ARN-WS11 to 203.0.113.58 port 8443"'),
        ("04:35:55.902", "INFO action=login account=bagus.wirawan console=VH-02"),
        ("04:36:40.530", "INFO action=pause guest=ARN-WS11 state=paused"),
        ("04:36:52.118", "INFO action=export-start guest=ARN-WS11 source=memory format=raw file=ARN-WS11.mem"),
        ("04:36:53.407", f"INFO action=export-end file=ARN-WS11.mem bytes={len(image)} errors=0"),
        ("04:37:31.664", f"INFO action=hash file=ARN-WS11.mem algorithm=SHA-256 value={hashlib.sha256(image).hexdigest()}"),
        ("04:38:05.051", 'WARN action=disk-snapshot guest=ARN-WS11 result=skipped reason="not enough free space" missing="disk with pagefile.sys and event logs"'),
        ("04:41:17.220", f"INFO action=directory-lookup account=ARUNIKA\\tirta sid={TIRTA}"),
        ("04:44:02.906", 'INFO action=comment text="Generated teaching data. The guest is configured with 4096 MB, and the image holds only the pages that the exercises need."'),
    ]

    studio, laboratory = dict(by="Bagus Wirawan, administrator of the studio"), dict(by="Laras Prameswari, examination team")
    guest = dict(type="memory-image", method="Export of the guest memory by the virtualisation host, guest paused")
    memory = case.evidence("ARN-WS11.mem", image, description="Memory of the virtual desktop ARN-WS11, exported while the machine was paused.", source="Virtualisation host VH-02, guest ARN-WS11", device="ARN-WS11", tool="Console of VH-02", acquired=at("2026-04-14 04:36:52"),
                           notes="The guest was paused before the export and is still paused. Generated teaching data: the file holds only the pages that the exercises need and is much smaller than the memory of the guest. No disk and no pagefile.sys were collected.", **guest, **studio)
    offsets = case.evidence(SYMBOL_FILE_NAME, symbols, type="symbol-table", description="Symbol table of the kernel in all three images: names, types and offsets.", source="Image generator of the laboratory", device="-", method="Written together with the images", tool="VoltQuest image generator", acquired=at("2026-04-14 06:10:00"),
                            notes="A JSON file in the format of Volatility 3. Its numbers are decimal. It belongs to the generated images and fits no real Windows.", **laboratory)
    journal = case.evidence("VH-02-export.log", "".join(f"2026-04-14T{moment}Z {message}\n" for moment, message in log).encode(), type="acquisition-log", description="Log of the virtualisation host about the pause and the export of ARN-WS11.", source="Virtualisation host VH-02", device="VH-02", method="File export", tool="Console of VH-02", acquired=at("2026-04-14 04:46:30"),
                            notes="Times are UTC. The clock of the host is synchronised with NTP.", **studio)
    clean = case.evidence("LAB-VM2-before.mem", memory_image(before)[0], description="Memory of the test machine LAB-VM2 before the test. The machine also serves as a reference with ordinary programs.", source="Laboratory host, guest LAB-VM2", device="LAB-VM2", tool="Console of the laboratory host", acquired=at("2026-04-15 03:05:12"),
                          notes="Same Windows build and same version of MapDesk as on ARN-WS11. Generated teaching data like EV-001.", **guest, **laboratory)
    case.evidence("LAB-VM2-after.mem", memory_image(after)[0], description="Memory of the same test machine after the test.", source="Laboratory host, guest LAB-VM2", device="LAB-VM2", tool="Console of the laboratory host", acquired=at("2026-04-15 03:15:12"),
                  notes="Second pause, ten minutes after the first. The steps between the two are in EV-006.", **guest, **laboratory)
    record = case.evidence("LAB-VM2-test-record.csv", table([["time", "action", "pid", "parent_pid", "program", "prepared_case"], *steps]), type="test-record", description="What the test script did on LAB-VM2 between the two pauses. It is the reference for the exercise on validation.", source="Test script on the laboratory host", device="LAB-VM2", method="Written by the script during the test", tool="casemaker 1.3", acquired=at("2026-04-15 03:16:40"),
                           notes="Times are UTC. The script changed the active list through the debugger of the host, so no driver was loaded for it.", **laboratory)
    checks = [case.evidence(f"parentcheck-{name}.csv", parent_check(world), type="tool-output", description=f"Result of the plugin ParentCheck for {ref}, the image {name} the test.", source=f"Analysis of {ref}", device="Laboratory workstation", method=f"vol -q -r csv -f LAB-VM2-{name}.mem -s symbols -p plug parentcheck.ParentCheck", tool="Volatility 3 2.28.2, ParentCheck 1.0.0", acquired=at(f"2026-04-15 03:{minute}:20"),
                            notes="The plugin is the one from the lesson. It starts from the active process list.", **laboratory) for name, ref, world, minute in (("before", "EV-004", before, 21), ("after", "EV-005", after, 23))]
    case.handover(at("2026-04-14 04:46:30"), "collected", f"{memory}, {journal}", "Bagus Wirawan", to="Examination team", purpose="Unknown connections from ARN-WS11")

    case.question("Which programs were running when the machine was paused, and does each one fit its path, its parent and its account?",
                  "Do the active list and a scan of the memory agree, and what explains each difference?",
                  "What does the memory leave open?",
                  "How many prepared cases does a simple check find, and how many of its rows are right?")

    # -- values that the questions ask for, read from the finished bytes -------------------------------------------------
    view = Image(image)
    false, unlinked, ended = (view.process(pid) for pid in (FALSE, UNLINKED, HELPER))
    root = lambda place: view.number(place + field("Pcb.DirectoryTableBase"))  # noqa: E731
    program = view.number(view.walk(root(false), view.number(false + field("Peb")))[1] + locate("_PEB", "ImageBaseAddress")[0])  # where the false svchost.exe is mapped
    begins = view.walk(root(false), program)[1]
    second, entry = view.walk(root(false), LIST + PAGE)[0][-1]
    head = view.number(view.process(4) + field("ActiveProcessLinks") + 8)  # the list is a ring: the first entry points back to its head
    head_place = view.walk(root(view.process(4)), head)[1]
    counter = lambda place: view.number(place - locate("_OBJECT_HEADER", "Body")[0] + locate("_OBJECT_HEADER", "PointerCount")[0])  # noqa: E731
    created = {item["pid"]: item["created"] for item in desktop()["processes"]}
    stopped = {item["pid"]: item["exited"] for item in desktop()["processes"] if item["exited"]}
    assert image[begins:begins + 2] == b"MZ" and (counter(unlinked), counter(ended)) == (3, 0) and entry & 0xC01 == 0x800
    assert json.loads(symbols)["symbols"]["PsActiveProcessHead"]["address"] == head % (1 << 21)  # the kernel begins at a multiple of 2 MB
    spaced = lambda number: number.to_bytes(8, "big").hex(" ")  # noqa: E731
    stored = lambda place: ("decode.run", {"ref": memory, "offset": place, "length": 8, "steps": ["reverse"]}, [])  # noqa: E731
    about = lambda pid, *select, ref=memory: ("memory.process", {"ref": ref, "pid": pid}, list(select))  # noqa: E731
    place_of = lambda address, *select, **who: ("memory.translate", {"ref": memory, "address": hex(address), **who}, list(select or ["physical"]))  # noqa: E731
    vol, tested = "vol -q -f ARN-WS11.mem -s symbols", "Volatility 3 2.28.2"

    # -- DF-301 structures and processes ---------------------------------------------------------------------------------
    case.exercise(DF301, "Processes That Need an Explanation", "Read the processes of a paused desktop, compare each one with its path, parent, account and start time, and check two values in the raw bytes of the image.",
                  expected="The image shows 2026-04-14 04:36:40 UTC. One svchost.exe (PID 7312) comes from C:\\ProgramData\\PrintQueue, runs under the account tirta and names no service group. Its parent number 6248 belongs to a younger process, so its real parent is unknown. MapDeskUpdate.exe (PID 5804) is on the active list although it has ended.",
                  reflection="Several properties of the svchost.exe do not fit, and none of them says who started it or what it did. The first process with the number 6248 left nothing that you can read. Which record on the disk could name it, and what do you write in the report until you have this record?",
                  local=[Case.command("shell", "shasum -a 256 evidence/*/*", "macOS and Linux: hash the evidence files of the unpacked archive and compare them with README.txt.", tested="shasum 6.02 (macOS)"),
                         Case.command("volatility", f"{vol} windows.pstree", "Put the image into a new folder and EV-002 into a folder named symbols beside it. The plugin joins the rows by PID only: compare the creation time of each child with that of its parent yourself.", tested=tested),
                         Case.command("volatility", f"{vol} windows.sessions", "Shows session and account for each process of the active list.", tested=tested),
                         Case.command("shell", "xxd -s $((OFFSET + 1128)) -l 8 ARN-WS11.mem", "Shows the eight bytes of CreateTime. Replace OFFSET by the place of the process object in the image; 1128 is the offset of the field in EV-002.", tested="xxd (macOS), zsh")])
    case.guide("Preserve first", "In the evidence register, verify EV-001 and EV-002 and make working copies. The Memory tab needs both: the image holds the bytes, the symbol table says what they mean.", "register", group=DF301)
    case.guide("Start with the machine", "Note the system time, the build and the number of processes before you look at a single program. Compare the time with the log of the export, EV-003.", "processes", memory, group=DF301)
    case.guide("Ask every process the same questions", "Read the process tree. For each process note path, parent, session, account and start time, and ask whether they fit together. A name that you know is no reason to skip a process, and a name that you do not know is no finding.", "processes", memory, group=DF301)
    case.guide("Decode a field yourself", "The process view names the place of the process object in the image. EV-002 lists the offset of every field in _EPROCESS as a decimal number; your browser can search the Text tab. Add both, go to the sum in the Hex tab and read the field. The lowest byte comes first.", "hex", memory, group=DF301)
    case.guide("Follow an address yourself", "A virtual address holds four table indexes of nine bits and an offset of twelve bits. Start at the page table of the process and read one entry of eight bytes per level. Compare your result with Address translation in the Memory tab afterwards.", "hex", memory, group=DF301)

    case.action("301-copies", "Verify the originals of EV-001 and EV-002 and make a working copy of each.", panel="register", do=[{"type": kind, "ref": ref} for ref in (memory, offsets) for kind in ("verified", "copied")], group=DF301, hint="Both buttons are in the evidence register.", why="The hash shows that you examine the file that was exported. It says nothing about the time before the export; for that you need the log.")
    case.task("301-moment", "Which system time (UTC) does the memory of ARN-WS11 itself contain?", panel="processes", kind="time", accept=at("2026-04-14 11:36:40.512", WIB), tolerance=1, group=DF301, hint="The Memory tab shows it at the top as Memory captured.", proof=("memory.info", {"ref": memory}, ["system", "time", "iso"]),
              why="It agrees with the pause in EV-003. The export began twelve seconds later, but a paused machine does not change. All structures in the image belong to one moment, so a contradiction between them was not caused by the copying.")
    case.task("301-path", "Several processes have the name svchost.exe. One of them does not come from the folder of the others. From which path was it started?", panel="processes", kind="text", accept=[f"{FOLDER}\\svchost.exe", "\\Device\\HarddiskVolume3\\ProgramData\\PrintQueue\\svchost.exe", "\\ProgramData\\PrintQueue\\svchost.exe", FOLDER, f"{FOLDER}\\"], group=DF301,
              hint="Select each svchost.exe in the process tree and read its path under Command line.", proof=about(FALSE, "path"),
              why="The other four lie in C:\\Windows\\System32, are children of services.exe and name a service group with -k. This process differs in all three points and runs in the session of the user. The name is the same in all five cases, so the name alone could not show the difference.")
    case.task("301-created", "Read the creation time of this svchost.exe from the raw bytes: the field CreateTime of its process structure, eight bytes, FILETIME. Which time (UTC) do they contain?", panel="hex", kind="time", accept=created[FALSE], tolerance=1, group=DF301,
              hint="Add the offset of CreateTime in EV-002 to the place of the process object in the image. At this place the data inspector of the Hex tab offers the bytes as times.", proof=stored(false + field("CreateTime")), equals=spaced(view.number(false + field("CreateTime"))),
              why=f"The bytes {image[false + field('CreateTime'):][:8].hex(' ').upper()} form one number with the lowest byte first. It counts steps of 100 nanoseconds since 1601. The Memory tab reads the same field, so you have now checked the tool at a place that matters for the case.")
    case.prove("301-created read by the memory parser", about(FALSE, "created", "iso"), created[FALSE])
    case.task("301-walk", "At which offset of the image file does the program file of this svchost.exe begin in memory? Follow the page tables from its base address by hand and write the offset with 0x.", panel="hex", kind="number", accept=hex(begins), group=DF301,
              hint="The base address is in the first row of its module list. Shift it right by 39, 30, 21 and 12 bits and keep nine bits each time to get the indexes. Bits 12 to 51 of an entry name the next table or page. The target begins with 4D 5A.", proof=place_of(program, pid=FALSE), equals=hex(begins),
              why="The letters MZ at the target show that all four steps were right. In another process the same address can lead to another place, so a note always names address and process together.")
    case.prove("301-walk ends at a program file", ("fs.read", {"ref": memory, "offset": begins, "length": 2}, ["rows", 0, "hex"]), ["4d", "5a"])
    case.task("301-ended", "One process on the active list has already ended. What is the full name of its program file?", panel="processes", kind="text", accept=["MapDeskUpdate.exe", f"{MAPDESK}\\MapDeskUpdate.exe", "\\Device\\HarddiskVolume3\\Program Files\\MapDesk\\MapDeskUpdate.exe", "\\Program Files\\MapDesk\\MapDeskUpdate.exe"], group=DF301,
              hint="A process that has ended has an exit time and no threads. The name field of the structure has room for 14 characters, the file path is complete.", proof=about(UPDATER, "file"), equals="\\Device\\HarddiskVolume3\\Program Files\\MapDesk\\MapDeskUpdate.exe",
              why="MapDeskUpdate.exe ended at 04:33:19 UTC. MapDesk.exe still holds a handle to it, so Windows keeps the process object and its entry on the list. The active list is not the same as the list of running programs.")
    case.prove("301-ended is on the list", ("memory.processes", {"ref": memory}, ["rows", f"pid={UPDATER}", "listed"]), True)
    case.prove("301-ended is held by a handle", about(MAP, "handles", "kind=Process", "name"), f"MapDeskUpdate. Pid {UPDATER}")
    case.task("301-parent", "Which statement about the start of the svchost.exe with the different path do the creation times support?", panel="processes", kind="choice", accept="reused", group=DF301,
              options=[("word", "WINWORD.EXE started it, because WINWORD.EXE has the PID that it names as its parent."), ("explorer", "explorer.exe started it, because explorer.exe starts the programs of the user."), ("reused", "Its parent was an earlier owner of the PID, and the memory does not name that program."), ("services", "services.exe started it, because services.exe starts every process with this name.")],
              hint="Its parent number is 6248. Compare its creation time with that of the process that has this number now.", proof=about(FALSE, "orphan"), equals="reused",
              why="WINWORD.EXE was created at 04:20:33 UTC, 39 minutes after the svchost.exe (03:41:12). Windows gives a free number to a new process. The first owner of 6248 has ended, and its structure is not in the image any more. Who started the program stays open. Tools that join rows by number alone draw it under WINWORD.EXE.")
    case.prove("301-parent: the owner of the number is younger", about(OLD_ID, "created", "iso"), created[OLD_ID])
    case.action("301-order", "Put the start of this svchost.exe and the start of WINWORD.EXE on the case timeline.", panel="timeline", do=[{"type": "event", "ref": f"{memory}#process/{pid}", "utc": created[pid]} for pid in (FALSE, OLD_ID)], group=DF301, hint="Collect the events of EV-001 in the timeline tool, or use Add to case timeline in the process view.",
                why="Two lines show the order without further words. The tree alone does not show it.")
    case.task("301-name", "The pool scan also finds qz81kd.exe, a name without any meaning. Which statement about this program fits the evidence best?", panel="processes", kind="choice", accept="helper", group=DF301,
              options=[("malware", "It is malware, because ordinary programs do not have random names."), ("helper", "It was a helper of the map program's updater and ended after about six seconds."), ("removed", "It was still running and had been removed from the active list."), ("starter", "It was the program that started the svchost.exe with the different path.")],
              hint="Read its parent and its two times, then search the strings in the memory of MapDesk.exe for its name.", proof=("memory.strings", {"ref": memory, "pid": MAP, "query": HELPER_NAME}, ["strings", 0, "value"]), equals=HELPER_LINE,
              why="Its parent is MapDeskUpdate.exe, it ran from 04:33:11 to 04:33:17 UTC, and a message in the memory of MapDesk.exe names it as a helper of the update. Installers often unpack such helpers into the Temp folder. This is the best supported explanation; the file on the disk and its signature could confirm it. The strange name has an explanation, and the familiar name svchost.exe has none. A name is a reason to look and never the finding.")
    case.prove("301-name: parent of the helper", about(HELPER, "parent", "pid"), UPDATER)
    case.action("301-finding", "Write a finding about the svchost.exe with the different path. Cite the process, name at least two properties that do not fit, and add one limitation.", panel="notes", do=[{"type": "finding", "ref": f"{memory}#process/{FALSE}", "classification": ["confirmed", "supported"]}], group=DF301,
                hint="State what the structures show. What the program does and who started it are other questions.", why="A careful wording is: this process has the name of the Windows service host, but its path, parent and command line are not those of the service host. That is a reason for further examination and not yet a statement about malware.")

    # -- DF-302 a guided Volatility workflow -----------------------------------------------------------------------------
    case.exercise(DF302, "A Guided Volatility 3 Workflow", "Work through one memory image in a fixed order: symbols, list and scan, one process in depth, memory with code, and a search without a result. Repeat the steps with Volatility 3.",
                  expected="The GUID of the kernel and of EV-002 is the same. The scan finds two processes that the list lacks: qz81kd.exe (5916) has ended, prnsync.exe (7460) has four threads and no exit time. prnsync.exe owns three connections to 203.0.113.58 and holds a handle to mspaint.exe with the right to write. Of the two regions that malfind reports, only the one in mspaint.exe begins with MZ and contains the start of a thread.",
                  reflection="Rights, times and the region fit together, and still no record shows who wrote the region or how the process left the list. Which sources would you ask for next, and which sentence of your report would change if they showed nothing?",
                  local=[Case.command("volatility", f"{vol} windows.info", "Put the image into a new folder and EV-002 into a folder named symbols beside it. The line Symbols has to name this file.", tested=tested),
                         Case.command("volatility", f"{vol} -r csv windows.pslist > pslist.csv", "The active list as a table.", tested=tested),
                         Case.command("volatility", f"{vol} -r csv windows.psscan > psscan.csv", "The scan for process objects as a table.", tested=tested),
                         Case.command("shell", "cut -d, -f2,4 pslist.csv | sort > list.txt; cut -d, -f2,4 psscan.csv | sort > scan.txt; comm -13 list.txt scan.txt", "Prints PID and name of the processes that only the scan finds.", tested="macOS command line tools"),
                         Case.command("volatility", f"{vol} windows.psscan --physical", "Shows the place of each process object in the image. Write down the value for the process that you want to follow.", tested=tested),
                         Case.command("volatility", f"{vol} windows.handles --offset OFFSET", "Replace OFFSET by this value. The option --pid does not help here, because it uses the active list.", tested=tested),
                         Case.command("volatility", f"{vol} windows.dlllist --offset OFFSET", "The modules of the same process.", tested=tested),
                         Case.command("volatility", f"{vol} windows.netscan", "Connections with owner and creation time. windows.netstat also needs the symbols of tcpip.sys and prints no rows for this image.", tested=tested),
                         Case.command("volatility", f"{vol} windows.malware.malfind", "Private memory with write and execute rights. Compare the result with the same command for LAB-VM2-before.mem.", tested=tested),
                         Case.command("volatility", "vol -q -f ARN-WS11.mem -s symbols -o out windows.vadinfo --pid PID --address ADDRESS --dump", "Create the folder out first and use the values of the region that you want to save. shasum -a 256 out/* then prints the same hash as the workbench.", tested=tested),
                         Case.command("volatility", f"{vol} windows.modscan", "Compare the kernel modules with windows.modules, which reads the list of loaded modules.", tested=tested)])
    case.guide("Preserve first", "In the evidence register, verify EV-001, EV-002 and EV-004 and make working copies. EV-004 is the reference machine with the same Windows build.", "register", group=DF302)
    case.guide("Write down the start", "Note the tool with its version, the SHA-256 of the image and the identity of the symbol table before you read a result. With this note another person can repeat your work.", "notes", group=DF302)
    case.guide("Compare list and scan", "Open List and scan in the Memory tab and show only the differences. For each one look at the exit time, the threads and the links before you choose a word such as hidden.", "processes", memory, group=DF302)
    case.guide("Follow one process", "For a process that needs attention read the command line, the modules, the handles and the connections. In Volatility 3 most plugins select processes from the active list; windows.handles and windows.dlllist also accept the place of a process object with --offset.", "processes", memory, group=DF302)
    case.guide("Treat a hit as a question", "Code without a file shows what windows.malware.malfind reports. Ask for every region: does this program create code while it runs, how does the region begin, does a thread start in it, and does the reference machine show the same?", "processes", clean, group=DF302)
    case.guide("Word a missing result", "Before you write that something is not there, check whether all pages that could hold it are in the image.", "processes", memory, group=DF302)

    case.action("302-note", "Write a note with the tool and its version, the SHA-256 of EV-001 and the GUID of the symbol table.", panel="notes", do=[{"type": "notes", "count": 1}], group=DF302,
                hint="EV-002 stores the GUID under metadata, windows, pdb. In EV-001 it stands behind the letters RSDS, which the Hex tab can find; its first three groups are stored with the lowest byte first. In Volatility 3, windows.info names the version and the symbol file.",
                why="The Memory tab uses EV-002 because GUID and age are the same in the kernel and in the symbol table. With the table of another build the tool reads the wrong bytes, and the result can still look like a result. Your note lets another person explain why a second analysis shows the same or something else.")
    case.prove("302-note: GUID of the kernel", ("memory.info", {"ref": memory}, ["kernel", "guid"]), GUID)
    case.prove("302-note: GUID of the symbol table", ("memory.info", {"ref": memory}, ["symbols", "guid"]), GUID)
    case.task("302-ended", "The scan finds two processes that the active list lacks. One of them has ended. At what time (UTC)?", panel="processes", kind="time", accept=stopped[HELPER], tolerance=1, group=DF302, hint="Look for an exit time and for a process without threads.", proof=("memory.processes", {"ref": memory}, ["rows", f"pid={HELPER}", "exited", "iso"]),
              why="qz81kd.exe (PID 5916) ended at 04:33:17 UTC. Windows took it off the list and released its process object. The scan still finds the object, because nothing has been written over it. This is the ordinary reason for a difference between list and scan.")
    case.task("302-missing", "The other process that the active list lacks was still running. Which PID does it have?", panel="processes", kind="number", accept=UNLINKED, group=DF302, hint="It has threads and no exit time. The process view also shows whether its neighbours on the list point back to it.", proof=("memory.processes", {"ref": memory}, ["rows", "hidden=true", "pid"]), equals=UNLINKED,
              why="prnsync.exe has four threads, no exit time and an open connection, but its neighbours on the list point past it. The machine was paused, so a change during the copy is excluded: the entry was taken out of the list. The image does not show by which program. No kernel module is missing from the list of modules.")
    case.prove("302-missing: no module is missing from the module list", ("memory.info", {"ref": memory}, ["counts", "unlistedModules"]), 0)
    case.task("302-handle", "This process holds a handle to another process. Which PID does the other process have?", panel="processes", kind="number", accept=PAINT, group=DF302, hint="Open the handles of the process and look for the kind Process. In Volatility 3 you need the place of the process object.", proof=about(UNLINKED, "handles", "kind=Process", "name"), equals=f"mspaint.exe Pid {PAINT}",
              why="The handle leads to mspaint.exe (6104). Its access value 0x43A contains the rights to create a thread (0x2), to change, read and write memory (0x8, 0x10, 0x20) and to query information (0x400). A handle shows what a process may do, not what it did.")
    case.prove("302-handle: access rights", about(UNLINKED, "handles", "kind=Process", "access"), 0x43A)
    case.task("302-oldest", "The firewall reported 203.0.113.58. The image still contains connections to this address. When (UTC) was the oldest of them created?", panel="processes", kind="time", accept=at("2026-04-14 11:12:08.140", WIB), tolerance=1, group=DF302, hint="The view Connections also lists closed connections. Look at the creation time.", proof=("memory.connections", {"ref": memory}, ["rows", f"remote={SERVER[0]}", "created", "iso"]),
              why="All three connections belong to prnsync.exe. They are ten minutes apart, as its command line says (--every 600). The process started at 03:41 UTC, so there were probably earlier connections whose structures are overwritten. You found the oldest one that is left, not necessarily the first.")
    case.prove("302-oldest: owner", ("memory.connections", {"ref": memory}, ["rows", f"remote={SERVER[0]}", "pid"]), UNLINKED)
    case.prove("302-oldest: command line", about(UNLINKED, "command"), f"{FOLDER}\\prnsync.exe --server {SERVER[0]}:{SERVER[1]} --every 600")
    case.task("302-runtime", "windows.malware.malfind reports a region in MapDesk.exe. Which sentence belongs in the report?", panel="processes", kind="choice", accept="runtime", group=DF302,
              options=[("verdict", "The region is malicious, because malfind reports only regions with malicious code."), ("runtime", "The .NET runtime of the process explains the region, and EV-004 shows the same one."), ("known", "The region needs no check, because the studio knows MapDesk.exe and uses it every day."), ("clean", "The region is proven to be harmless, because it does not begin with an MZ header.")],
              hint="Look at the modules of the process, at the first bytes of the region, at the start addresses of the threads and at the same program in EV-004.", proof=("memory.malfind", {"ref": clean}, ["rows", 0, "name"]), equals="MapDesk.exe",
              why="malfind reports a property: private memory that can be written and executed. clr.dll and clrjit.dll are loaded, the region begins with ordinary function code and no thread starts in it. On the clean test machine the same version shows the same region. This explains the hit well. It does not prove that every byte is harmless, so the sentence names an explanation and no verdict.")
    case.prove("302-runtime: only MapDesk.exe has such a region on the reference machine", ("memory.malfind", {"ref": clean}, ["rows", "length"]), 1)
    case.prove("302-runtime: the runtime is loaded", about(MAP, "modules", "name=clrjit.dll", "listed"), True)
    case.prove("302-runtime: first bytes", ("memory.malfind", {"ref": memory}, ["rows", f"pid={MAP}", "reasons", "id=prologue", "id"]), "prologue")
    case.prove("302-runtime: first bytes on the reference machine", ("memory.malfind", {"ref": clean}, ["rows", 0, "hex", 0, "hex"]), [f"{byte:02x}" for byte in COMPILED[:16]])
    for number in range(4):
        case.prove(f"302-runtime: thread {number + 1} starts in the program file", about(MAP, "threadList", number, "unbacked"), False)
    case.task("302-region", "The same plugin reports a region in mspaint.exe. Save this region as an item of its own. Which SHA-256 does the new item have?", panel="processes", kind="hash", accept=hashlib.sha256(PLACED.ljust(PLACED_SIZE, b"\0")).hexdigest(), group=DF302,
              hint="Open the region from Code without a file and use Save region in its row. The name of the new item contains the addresses. Then enter its reference, for example DV-001, in the hash utility.", proof=("memory.dump", {"ref": memory, "pid": PAINT, "address": hex(HEADER)}, ["sha256"]),
              why="The new item names its parent and has a hash of its own, so another person can check your copy. Three of its five pages are not in the image and were filled with zeros; write that down as well. The region begins with MZ, no file explains it, a thread starts in it, and nothing in mspaint.exe compiles code. On the reference machine mspaint.exe has no such region.")
    case.prove("302-region: the region begins with MZ", ("memory.malfind", {"ref": memory}, ["rows", f"pid={PAINT}", "reasons", "id=mz", "id"]), "mz")
    case.prove("302-region: a thread starts in it", about(PAINT, "threadList", "unbacked=true", "start"), hex(HEADER + PAGE))
    case.task("302-negative", "In the svchost.exe with the PID 7312, the region at 0x1F24A6C0000 holds a list in three parts. A search for \"part 3 of 3\" finds nothing. Which sentence belongs in the report?", panel="processes", kind="choice", accept="paged", group=DF302,
              options=[("none", "The list had only two parts when the machine was paused, so there is no third one."), ("deleted", "The program deleted the third part of its list shortly before the machine was paused."), ("paged", "The page that could hold the third part is not in the image, so its content is unknown."), ("tool", "The tool cannot read this region, so its other results about it are not reliable.")],
              hint="Compare the size of the region with the number of its pages in the image. Then translate the address of its third page.", proof=place_of(LIST + 2 * PAGE, "state", pid=FALSE), equals="paged-out",
              why="The region has three pages, and two are in the image. The page table entry of the third points to the page file, which was not collected (EV-003). The result says something about the image and nothing about the list. Write what you searched, where, and which part you could not read.")
    case.prove("302-negative: pages in the image", about(FALSE, "regions", f"start={hex(LIST)}", "pages"), 2)
    case.prove("302-negative: the search finds nothing", ("memory.strings", {"ref": memory, "pid": FALSE, "address": hex(LIST), "query": "part 3 of 3"}, ["total"]), 0)
    case.action("302-finding", "A colleague writes: the running process that the list lacks wrote the region into mspaint.exe. Write a finding about this sentence with the classification that the memory allows, and cite this process.", panel="notes", do=[{"type": "finding", "ref": f"{memory}#process/{UNLINKED}", "classification": ["supported"]}], group=DF302,
                hint="Which records show a right, a time or a result, and which record would show the writing itself? Compare your answer with the meaning of the four classes.", why="Supported is the right word. The process had the right to write into mspaint.exe and to start a thread there, and the thread in the region started 42 seconds after the process. No record shows the writing itself, and another process could have held such a handle and closed it.")

    # -- DF-403 structures and validation --------------------------------------------------------------------------------
    case.exercise(DF403, "Raw Structures and a Measured Check", "Follow addresses and fields through the raw bytes, confirm a difference with sources that do not use the active list, and measure a parent check on a machine whose state was recorded.",
                  expected=f"PsActiveProcessHead lies at {hex(head_place)}, in a large page of 2 MB. The second page of the list region is in transition and can still be read. PointerCount is 3 for prnsync.exe and 0 for qz81kd.exe. csrss.exe (PID 520) holds a handle to prnsync.exe. For the finding \"parent is younger\" the precision is 3 of 4 and the recall 3 of 5.",
                  reflection="The check misses what the active list does not contain. If it started from the scan instead, it would find more cases, and it would also meet processes that have ended and objects that are partly overwritten. How would you prepare the next test image so that it measures this price as well?",
                  local=[Case.command("volatility", "echo 'dt(\"_OBJECT_HEADER\")' | volshell -q -w -f ARN-WS11.mem -s symbols", "Prints the fields of the type with their offsets. EV-002 has the same numbers in decimal form.", tested="volshell of Volatility 3 2.28.2"),
                         Case.command("shell", "xxd -s OFFSET -l 8 ARN-WS11.mem", "Shows one page table entry in the order of the file. Replace OFFSET by a number such as 0x1000.", tested="xxd (macOS)"),
                         Case.command("volatility", f"{vol} windows.memmap --pid 7312", "Lists every page of the process that can be read, with virtual address and place in the image. Compare it with your own walk.", tested=tested),
                         Case.command("volatility", f"{vol} windows.malware.psxview", "Compares active list, pool scan, thread scan and the handle table of csrss.exe. A False in one column is a question and not a finding.", tested=tested),
                         Case.command("volatility", f"{vol} windows.thrdscan", "Thread objects with the PID of their process.", tested=tested),
                         Case.command("volatility", "vol -q -r csv -f LAB-VM2-after.mem -s symbols -p plug parentcheck.ParentCheck > after.csv; cmp after.csv parentcheck-after.csv", "Save the plugin of the lesson as plug/parentcheck.py first. If cmp prints nothing, your result and EV-008 are the same.", tested=tested)])
    case.guide("Preserve first", "In the evidence register, verify the items and make working copies. One symbol table serves all three images, because they contain the same kernel build.", "register", group=DF403)
    case.guide("Take the numbers from the symbol table", "EV-002 is a JSON file. The address of a symbol counts from the kernel base, and the offset of a field counts from the start of its type. All numbers in the file are decimal.", "text", offsets, group=DF403)
    case.guide("Walk to a kernel address", "Start at the kernel page table that the Memory tab names. If bit 7 of an entry on the third level is set, the entry maps a large page of 2 MB. The walk ends there, and the lowest 21 bits of the address are the offset in the page.", "hex", memory, group=DF403)
    case.guide("Read an entry that is not valid", "If bit 0 is clear, the content of the page can still be in the image. With bit 11 set and bit 10 clear the page is in transition, and the entry names the page as before.", "hex", memory, group=DF403)
    case.guide("Ask sources that do not use the list", "The pool scan is a second source. Object headers, thread structures and handle tables are further ones. Note for each source what it was built from, so that you know whether it is independent.", "processes", memory, group=DF403)
    case.guide("Count against the record", "EV-006 names every case that the test script prepared. Compare it row by row with the results in EV-007 and EV-008. Precision is the share of reported rows that are right, recall is the share of recorded cases that were reported.", "records", record, group=DF403)

    case.task("403-head", "At which offset of the image file EV-001 does PsActiveProcessHead lie, the head of the active process list? Walk the page tables by hand and write the offset with 0x.", panel="hex", kind="number", accept=hex(head_place), group=DF403, hint="The virtual address is the kernel base plus the address of the symbol in EV-002. Three table entries are enough here.", proof=place_of(head), equals=hex(head_place),
              why="The kernel lies in a large page, so the walk ends on the third level. The first eight bytes at the target lead to the links of the System process, the next eight to those of the last process on the list. A target that makes sense is the check of your own walk.")
    case.prove("403-head: the first link leads to the System process", stored(head_place), spaced(view.number(head_place)))
    case.prove("403-head: place of the System process", ("memory.processes", {"ref": memory}, ["rows", "pid=4", "offset"]), hex(view.number(head_place) - field("ActiveProcessLinks")))
    case.task("403-entry", "The region at 0x1F24A6C0000 of the svchost.exe with the PID 7312 has three pages. Which value does the last page table entry for its second page have? Write it with 0x.", panel="hex", kind="number", accept=hex(entry), group=DF403, hint="The second page begins 0x1000 bytes after the first. Follow the four levels from the page table of the process and read eight bytes, lowest byte first.", proof=stored(second), equals=spaced(entry),
              why=f"Bit 0 is clear, bit 11 is set and bit 10 is clear, so the page is in transition. Its content is still at {hex(entry & ~0xFFF)}: the text begins with \"PrintQueue list, part 2 of 3\". A tool that tests only bit 0 calls this page missing. The entry of the third page has none of these bits and points to the page file.")
    case.prove("403-entry: state of the page", place_of(LIST + PAGE, "state", pid=FALSE), "transition")
    case.prove("403-entry: the content is still there", ("memory.strings", {"ref": memory, "pid": FALSE, "address": hex(LIST), "query": "part 2 of 3"}, ["strings", 0, "physical"]), hex(entry & ~0xFFF))
    case.task("403-header", "The active list lacks one process that was running. Which value does PointerCount have in the object header in front of its process structure?", panel="hex", kind="number", accept=counter(unlinked), group=DF403, hint="The process structure is the Body of the object. The offset of Body in _OBJECT_HEADER is the distance that you have to go back.", proof=stored(unlinked - locate("_OBJECT_HEADER", "Body")[0]), equals=spaced(counter(unlinked)),
              why="Something still refers to the object. For qz81kd.exe, which has ended, the value is 0: Windows may use this memory again at any time. The object header separates the two differences without the list and without the exit time. Real systems show larger numbers for a running process.")
    case.prove("403-header: the process that has ended", stored(ended - locate("_OBJECT_HEADER", "Body")[0]), spaced(0))
    case.task("403-third", "Which other process holds a handle to this running process? Write its PID.", panel="processes", kind="number", accept=520, group=DF403, hint="Windows informs one system process of each session about every new process of the session. Read the handles of this system process.", proof=about(520, "handles", f"name=prnsync.exe Pid {UNLINKED}", "kind"), equals="Process",
              why="csrss.exe of session 1 received this handle when the process was created. Its handle table does not depend on the active list. Pool scan, threads, handle table and an open connection agree, and only the list says something else. A mistake in one method does not explain this.")
    case.prove("403-third: name of the holder", ("memory.processes", {"ref": memory}, ["rows", "pid=520", "name"]), "csrss.exe")
    case.task("403-precision", "In EV-008, how precise is the finding \"parent is younger\"? Measure it against the cases in EV-006 and write the precision as a fraction such as 1/2.", panel="records", kind="text", accept=["3/4", "3 / 4", "3 of 4", "6/8", "0.75", "0,75", ".75", "75%", "75 %"], group=DF403, hint="Filter EV-008 for this finding. For each row look up whether EV-006 records a parent id that was used again.", proof=("records.open", {"ref": checks[1], "query": "Finding:younger"}, ["matched"]), equals=4,
              why="Four rows have this finding, and three of them are right. The fourth is Registry (PID 92). Its parent is the System process, which is running and only shows a later creation time. The PID 4 always belongs to System, so this row is a known error of the rule. Explain it in the report and keep it visible.")
    case.prove("403-precision: the false row", ("records.open", {"ref": checks[1], "query": "Finding:younger"}, ["rows", 0, "cells", "PID"]), "92")
    for number, pid in enumerate((5264, 5312, 5964), 1):
        case.prove(f"403-precision: right row {number}", ("records.open", {"ref": checks[1], "query": "Finding:younger"}, ["rows", number, "cells", "PID"]), str(pid))
    case.task("403-recall", "How large is the recall of the same finding? Write it as a fraction.", panel="records", kind="text", accept=["3/5", "3 / 5", "3 of 5", "6/10", "0.6", "0,6", "0.60", "0,60", ".6", "60%", "60 %"], group=DF403, hint="Count the cases with the label \"reused parent id\" in EV-006. Which of them are missing in EV-008, and what else does EV-006 say about them?", proof=("records.open", {"ref": record, "query": "prepared_case:reused"}, ["matched"]), equals=5,
              why="Five cases were prepared, and three were reported. The other two processes (5380 and 6012) had been taken off the active list, from which the plugin starts. A check cannot report what its source does not contain. A report on the check names the rule, both numbers and this limit.")
    for number, pid in enumerate((5380, 6012)):
        case.prove(f"403-recall: missed case {number + 1}", ("records.open", {"ref": record, "query": "action=unlink"}, ["rows", number, "cells", "pid"]), str(pid))
    case.task("403-before", "EV-007 is the result for the image before the test. What does it add to your judgement of the check?", panel="records", kind="choice", accept="false", group=DF403,
              options=[("clean", "It shows that the check makes no mistakes as long as nobody changes the active list."), ("zero", "It shows a recall of zero, because the plugin found none of the five prepared cases."), ("false", "It shows a false alarm: the finding appears although no case had been prepared yet."), ("nothing", "It adds nothing, because an image without prepared cases cannot test a check.")],
              hint="How many cases does EV-006 record before the first pause, and how many rows with the finding does EV-007 contain?", proof=("records.open", {"ref": checks[0], "query": "Finding:younger"}, ["matched"]), equals=1,
              why="An image without the wanted property shows what the rule reports when there is nothing to find. Here it is one row, Registry again. A recall cannot be calculated from this image, because there is no recorded case that could be found or missed.")
    case.prove("403-before: the row is Registry", ("records.open", {"ref": checks[0], "query": "Finding:younger"}, ["rows", 0, "cells", "Process"]), "Registry")
    case.prove("403-before: nothing was prepared before the first pause", ("records.open", {"ref": record}, ["rows", 0, "cells", "action"]), "pause (image before)")
    case.action("403-counts", "Write a note with the counts behind your two numbers: rows reported, rows that are right, cases recorded, cases reported.", panel="notes", do=[{"type": "notes", "count": 1}], group=DF403, hint="Name the rule, the image and the record as well.", why="A percentage without its counts hides how small the test was. Four rows and five cases can show a weakness of the rule. They do not give a reliable rate for other machines.")
    case.action("403-finding", "Was the process that the active list lacks running when the machine was paused? Write a finding, cite the process, name your sources and choose the classification.", panel="notes", do=[{"type": "finding", "ref": f"{memory}#process/{UNLINKED}", "classification": ["confirmed"]}], group=DF403,
                hint="Is another explanation left when several sources agree that were not built from the list?", why="Independent structures show the running process directly, so confirmed is justified. The finding says that the process was running and that the list did not contain it. Who removed the entry, how, and for what reason are other questions, and the image does not answer them.")

    case.hint("The Memory tab needs working copies of the image and of the symbol table EV-002.", "EV-002 contains decimal numbers, the Memory tab and the Hex tab show hexadecimal ones. Convert before you add.", "The same difference can have two reasons. Read exit time, threads and creation times before you choose a word.")
    case.reflect(
        limitations=["The image shows one moment. Earlier events are visible only where their remains have not been overwritten.", "The first process with the PID 6248 left no readable structure, so the memory does not show who started the two programs in C:\\ProgramData\\PrintQueue. Both run with high integrity, and the memory does not show how they received it.", "The disk, pagefile.sys, the event logs and the network records were not collected.", "The images are generated. They are smaller and tidier than the memory of a real Windows."],
        alternatives=["The two programs in C:\\ProgramData\\PrintQueue could belong to a tool that somebody installed on purpose. This would not explain the missing list entry, but a question to the administrator costs little.", "Another process could have written the region in mspaint.exe. The handle shows an opportunity and not the act."],
        lesson="The same kind of difference had two reasons: one process had ended, one had been taken off the list. The strange name had an explanation, and the familiar name had none. Path, parent, times and independent sources carried the findings, and each tool was only as good as the source it started from.",
        explanation="At 03:41 UTC a process with the PID 6248 started svchost.exe (7312) and prnsync.exe (7460) from C:\\ProgramData\\PrintQueue. prnsync.exe was taken off the active list, opened mspaint.exe with write access and connected to 203.0.113.58 every ten minutes. The first owner of 6248 ended; WINWORD.EXE received the number at 04:20 UTC. Independently of this, the updater of MapDesk ran at 04:33 UTC with a helper that has a random name. Who started the two programs cannot be seen in the memory.")
    return case
