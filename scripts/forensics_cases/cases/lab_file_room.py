"""Guided lab pack "The File Room": one share, its backup, two logs and a colleague's draft. Serves DF-101, 105, 107, 108, 110."""

import base64
import csv
import hashlib
import io

from ..lib.case import Case
from ..lib.clock import WIB, at, iso
from ..lib.documents import docx, make_zip, pdf, plan_image
from ..lib.photo import scene

DF101, DF105, DF107, DF108, DF110 = "introduction-to-digital-forensics", "file-metadata-and-hashing", "command-line-investigation", "digital-investigation-methodology", "forensic-documentation-and-reporting"


def build() -> Case:
    case = Case(
        "lab-file-room", code="LAB-01", kind="lab", level="beginner", title="The File Room", minutes=25,
        summary="A print cooperative printed the wrong poster and found a picture that will not open. Practise first examination, hashing, filtering, reasoning and reporting on the same evidence.",
        organization="Pelita Print Cooperative (fictional)", role="You assist the examiner. The cooperative has authorised the examination of these five items in writing.",
        scenario=[
            "On Monday 18 May 2026 the cooperative printed 200 posters for a bakery and found that they showed an old design. The approved version had been in the shared folder on Friday. While looking for it, archivist Wulan Anggraini also found a picture named holiday.jpg that no program opens.",
            "The file server FILES-01 keeps an access log in local time (WIB, UTC+07:00). The backup system copied the folder on Friday evening. The door system stores UTC. A colleague has already written a first draft of the report, and it needs a careful reader.",
        ],
        tools=["exiftool", "cyberchef"], domains=["foundations", "disk"],
    )
    approved = plan_image(1182, 176, 120, Title="Rasa Bakery poster, approved", Software="PosterDesk 5.1", Creation_Time="2026-05-13T07:44:10Z")
    outdated = plan_image(1101, 176, 120, Title="Rasa Bakery poster, first idea", Software="PosterDesk 5.0", Creation_Time="2026-05-06T03:12:40Z")
    prices = "product,price_idr\nA2 poster,18500\nA3 poster,9500\nbusiness cards (box),65000\nroll banner,240000\n".encode()
    hidden = make_zip([("price-list-2026.csv", prices), ("read-me.txt", b"Prices for the fair on Sunday. Please check before we print the sign.\n")], times={"price-list-2026.csv": (2026, 5, 17, 9, 58, 12), "read-me.txt": (2026, 5, 17, 10, 1, 40)})
    order = lambda number, customer, text, state: f"Order {number}\nCustomer: {customer}\n{text}\nStatus: {state}\n".encode()  # noqa: E731
    share = {
        "Orders/order-1182.txt": (order(1182, "Rasa Bakery", "400 posters A2 in two runs of 200\nArtwork: Artwork/poster-final.png", "run A printed, run B planned for Monday"), "2026-05-16 19:31:04"),
        "Orders/order-1183.txt": (order(1183, "Harbour Reading Club", "60 booklets, 24 pages", "waiting for text"), "2026-05-14 11:20:36"),
        "Orders/order-1184.txt": (order(1184, "Garden Market", "1 roll banner", "design requested"), "2026-05-16 14:41:18"),
        "Orders/invoice-1182.pdf": (pdf(["Invoice 1182", "Rasa Bakery", "400 posters A2: 7,400,000 rupiah"], title="Invoice 1182", author="Pelita Print Cooperative", producer="LedgerLight 2.8", created=at("2026-05-14 10:02:51", WIB), tz=WIB), "2026-05-14 10:02:52"),
        "Artwork/poster-final.png": (outdated, "2026-05-17 02:00:08"),
        "Artwork/poster-proof.png": (approved, "2026-05-13 14:44:10"),
        "Artwork/holiday.jpg": (hidden, "2026-05-17 10:26:30"),
        "Photos/loading-dock.jpg": (scene(21, 48, 32, make="Orbita", model="Orbita K2", software="K2 1.4", taken=at("2026-05-14 16:05:33", WIB), tz=WIB), "2026-05-15 08:12:06"),
        "Photos/press-2.jpg": (scene(22, 40, 28, make="Orbita", model="Orbita K2", software="K2 1.4", taken=at("2026-05-12 09:41:02", WIB), tz=WIB, write_offset=False), "2026-05-15 08:12:08"),
        "Scans/scan_0091.txt": (pdf(["Delivery note 0091", "2 rolls banner fabric, received"], title="Scan 0091", author="ARCHIVE-PC", producer="DeskScan 3", created=at("2026-05-11 15:20:00", WIB), tz=WIB), "2026-05-11 15:20:02"),
        "Templates/letterhead.docx": (docx(["Pelita Print Cooperative", "Workshop street 4 (fictional address)"], title="Letterhead", author="Nisa Rahmawati", last_by="Wulan Anggraini", created=at("2025-11-03 09:12:00", WIB), modified=at("2026-05-12 13:25:47", WIB), revision=6, company="Pelita Print Cooperative", minutes=38), "2026-05-12 13:25:48"),
        "Templates/readme.txt": (b"Use letterhead.docx for all letters. Ask Nisa before changing the logo.\n", "2025-11-03 09:20:10"),
    }
    absent = {"Orders/order-1184.txt", "Artwork/holiday.jpg"}
    backup = {name: value for name, value in share.items() if name not in absent} | {"Artwork/poster-final.png": (approved, "2026-05-13 14:52:33"), "Orders/order-1182.txt": (order(1182, "Rasa Bakery", "400 posters A2 in two runs of 200\nArtwork: Artwork/poster-final.png", "approved, print on Saturday"), "2026-05-14 10:05:12")}
    stamp = lambda text: tuple(int(p) for p in text.replace("-", " ").replace(":", " ").split())  # noqa: E731
    folder = lambda files: make_zip([(f"FileRoom/{name}", files[name][0]) for name in sorted(files)], times={f"FileRoom/{name}": stamp(files[name][1]) for name in files})  # noqa: E731
    sha = lambda data: hashlib.sha256(data).hexdigest()  # noqa: E731

    note = base64.b64encode(b"price list for the fair").decode()
    log = [
        ("15 22:55:02", "user=backup host=FILES-01 action=snapshot path=FileRoom status=ok"),
        ("16 08:04:11", "user=wulan host=ARCHIVE-PC action=open path=Templates/readme.txt status=ok"),
        ("16 09:15:27", "user=nisa host=DESIGN-01 action=open path=Artwork/poster-proof.png status=ok"),
        ("16 11:02:48", "user=tegar host=PRINT-02 action=open path=Finance/payroll.xlsx status=denied"),
        ("16 14:41:18", "user=wulan host=ARCHIVE-PC action=write path=Orders/order-1184.txt status=ok"),
        ("16 19:02:55", "user=tegar host=PRINT-02 action=open path=Artwork/poster-final.png status=ok"),
        ("16 19:06:12", "user=tegar host=PRINT-02 action=print job=1182-A copies=200 status=ok"),
        ("16 19:31:04", "user=tegar host=PRINT-02 action=write path=Orders/order-1182.txt status=ok"),
        ("16 23:08:47", "user=tegar host=PRINT-02 action=session-close status=ok"),
        ("17 02:00:03", "user=sync host=SYNC-01 action=session-open client=SyncClient-3.2 status=ok"),
        ("17 02:00:09", f"user=sync host=SYNC-01 action=write path=Artwork/poster-final.png bytes={len(outdated)} reason=conflict-keep-laptop status=ok"),
        ("17 02:00:11", "user=sync host=SYNC-01 action=session-close status=ok"),
        ("17 09:44:30", "user=guest host=GUEST-07 action=session-open status=ok"),
        *[(f"17 {t}", f"user=guest host=GUEST-07 action=open path={p} status=denied") for t, p in (("09:46:02", "Finance"), ("09:46:09", "Finance/payroll.xlsx"), ("09:46:31", "Orders"), ("09:47:15", "Orders/invoice-1182.pdf"), ("09:47:58", "Templates"), ("09:49:20", "Backups"), ("09:51:44", "Finance"))],
        ("17 10:26:31", f"user=guest host=GUEST-07 action=write path=Artwork/holiday.jpg bytes={len(hidden)} note={note} status=ok"),
        ("17 10:27:02", "user=guest host=GUEST-07 action=session-close status=ok"),
        ("18 08:09:36", "user=tegar host=PRINT-02 action=session-open status=ok"),
        ("18 08:15:20", "user=tegar host=PRINT-02 action=open path=Artwork/poster-final.png status=ok"),
        ("18 08:17:45", "user=tegar host=PRINT-02 action=print job=1182-B copies=200 status=ok"),
        ("18 08:40:03", "user=wulan host=ARCHIVE-PC action=open path=Finance status=denied"),
        ("18 08:52:19", "user=wulan host=ARCHIVE-PC action=open path=Artwork/poster-final.png status=ok"),
        ("18 08:58:41", "user=wulan host=ARCHIVE-PC action=open path=Artwork/holiday.jpg status=ok"),
    ]
    text = "".join(f"2026-05-{when} INFO {message}\n" for when, message in log)
    line = lambda when: f"L{next(i for i, entry in enumerate(log, 1) if entry[0] == when)}"  # noqa: E731

    doors = [
        ("2026-05-16 07:58:12", "B-002", "Wulan Anggraini", "in"), ("2026-05-16 09:03:40", "B-009", "Nisa Rahmawati", "in"), ("2026-05-16 15:10:55", "B-009", "Nisa Rahmawati", "out"), ("2026-05-16 15:32:18", "B-002", "Wulan Anggraini", "out"),
        ("2026-05-16 18:51:07", "B-014", "Tegar Mahendra", "in"), ("2026-05-16 23:24:05", "B-014", "Tegar Mahendra", "out"), ("2026-05-17 09:31:44", "V-001", "Visitor badge", "in"), ("2026-05-17 10:49:51", "V-001", "Visitor badge", "out"),
        ("2026-05-18 07:55:26", "B-002", "Wulan Anggraini", "in"), ("2026-05-18 08:03:59", "B-014", "Tegar Mahendra", "in"),
    ]
    table = io.StringIO()
    writer = csv.writer(table, lineterminator="\n")
    writer.writerow(["time", "badge", "holder", "door", "direction"])
    for when, badge, holder, direction in doors:
        writer.writerow([iso(at(when, WIB)), badge, holder, "Workshop", direction])
    left = f"L{next(i for i, row in enumerate(doors, 2) if row[1] == 'B-014' and row[3] == 'out')}"

    digest = sha(outdated)
    wrong = digest[:10] + digest[11] + digest[10] + digest[12:]
    assert wrong != digest
    draft = [
        f"S1. The poster in the share has the SHA-256 value {wrong}.",
        "S2. The poster was replaced at 02:00:09.",
        "S3. The account sync on SYNC-01 wrote Artwork/poster-final.png.",
        "S4. Tegar replaced the poster during the night shift.",
        "S5. holiday.jpg is a ZIP archive and not a picture (EV-001).",
        "S6. The visitor wanted to steal the price list.",
        "S7. The backup of 15 May contains the approved poster (EV-002).",
    ]
    memo = ("DRAFT, not reviewed. File room review, Pelita Print Cooperative.\n\n" + "\n".join(draft) + "\n\nMethod: verified the five items, worked on copies, compared hashes, read both logs.\n").encode()

    common = dict(acquired=at("2026-05-18 09:20:00", WIB), by="Wulan Anggraini, archivist")
    current = case.evidence("file-room.zip", folder(share), type="folder-copy", description="Logical copy of the shared folder FileRoom, taken on Monday morning.", source="File server FILES-01, share FileRoom", device="FILES-01", method="Logical copy to ZIP", tool="7-Zip 24.09", notes="ZIP times are the server's local time (WIB, UTC+07:00) with two-second resolution.", **common)
    saved = case.evidence("file-room-backup-2026-05-15.zip", folder(backup), type="folder-copy", description="Backup of the same folder from Friday 15 May 2026, 22:55 WIB.", source="Backup system, job FileRoom", device="BACKUP-01", method="Restore of one job to ZIP", tool="Backup system export", notes="ZIP times are local time (WIB).", **common)
    access = case.evidence("files-01-access.log", text.encode(), type="access-log", description="Access log of the file server, 15 to 18 May 2026.", source="File server FILES-01", device="FILES-01", method="File export", tool="Server console", notes="Local time (WIB, UTC+07:00) without a zone in the file. Clock compared with NTP: no measurable difference.", **common)
    badges = case.evidence("door-badges.csv", table.getvalue().encode(), type="door-log", description="Door events of the workshop, 16 to 18 May 2026.", source="Door controller export", device="DOOR-CTRL", method="CSV export", tool="Door system 4.2", notes="Times are UTC. The system records badges, not faces.", **common)
    memo_ref = case.evidence("draft-note.txt", memo, type="examiner-note", description="A colleague's first draft of the findings. This is not evidence of the events; it is the text you review in the reporting exercise.", source="Case folder of the examining team", device="-", method="File copy", tool="-", **common)
    for ref in (current, saved, access):
        case.clock(ref, 420, note="Local time (WIB, UTC+07:00) without a zone.")
    case.handover(at("2026-05-18 09:20:00", WIB), "collected", ", ".join([current, saved, access, badges]), "Wulan Anggraini", to="Examination team", purpose="Wrong poster printed, unknown file found")

    case.question("What is in the shared folder, and is anything not what it claims to be?", "Which poster was in the folder when each run was printed?", "What can the records show about who changed the file?")
    final, old_final, proof = f"{current}:/FileRoom/Artwork/poster-final.png", f"{saved}:/FileRoom/Artwork/poster-final.png", f"{current}:/FileRoom/Artwork/poster-proof.png"
    odd, scan, photo, letter = f"{current}:/FileRoom/Artwork/holiday.jpg", f"{current}:/FileRoom/Scans/scan_0091.txt", f"{current}:/FileRoom/Photos/loading-dock.jpg", f"{current}:/FileRoom/Templates/letterhead.docx"
    write = f"{access}#{line('17 02:00:09')}"
    preserve = ("Preserve first", "In the evidence register, verify the SHA-256 of each item against the acquisition record and make working copies. Every panel reads the copies.", "register")

    # -- DF-101 first examination ---------------------------------------------------------------------------------
    case.exercise(DF101, "First examination of a folder", "Get an overview of unknown evidence, find the file that is not what its name claims, and keep facts apart from guesses.",
                  expected="Twelve files in EV-001. Artwork/holiday.jpg begins with 50 4B 03 04, the ZIP signature, and holds a price list and a short text. EV-003 is the only item that a system wrote while the events happened.",
                  reflection="You know what the odd file is and when the server received it. You do not know why it has a picture extension: a phone, a web form or a person could have chosen the name. Which record would you ask for to find out?")
    case.guide(*preserve, group=DF101)
    case.guide("Look before you interpret", "Open the shared folder copy (EV-001) in the evidence tree. Note how many files it holds, their sizes and their types.", "tree", current, group=DF101)
    case.guide("Compare name and content", "Select the files in Artwork. The Overview names the format that the first bytes show, whatever the extension says.", "overview", odd, group=DF101)
    case.guide("Open the container", "holiday.jpg has contents of its own. Browse into it from the evidence tree.", "tree", odd, group=DF101)
    case.task("101-count", "How many files does the shared folder copy EV-001 contain? Do not count folders.", panel="overview", kind="number", accept=len(share), group=DF101, hint="The Overview of EV-001 shows the number of entries in the container.", proof=("fs.stat", {"ref": current}, ["container", "entries"]), equals=len(share), why="An inventory is the first result of every examination. Later you can show that nothing was missed.")
    case.task("101-odd", "One picture in the folder is not a picture. Give its path.", panel="overview", kind="text", accept=["/FileRoom/Artwork/holiday.jpg", "FileRoom/Artwork/holiday.jpg", "Artwork/holiday.jpg", "holiday.jpg", odd], group=DF101, hint="Look at the format in the Overview of each file in Artwork and Photos.", proof=("fs.stat", {"ref": odd}, ["kind", "type"]), equals="zip", why="Its first bytes are 50 4B 03 04, the ZIP signature. A JPEG starts with FF D8 FF.")
    case.task("101-format", "What format does that file really have?", panel="overview", kind="choice", accept="zip", options=[("jpeg", "JPEG picture with damaged data"), ("zip", "ZIP archive"), ("pdf", "PDF document"), ("text", "Plain text")], group=DF101, hint="Read the signature, not the extension.", proof=("fs.stat", {"ref": odd}, ["kind", "type"]), why="The structure is a complete ZIP archive with two files in it.")
    case.task("101-inside", "Which table does the hidden container hold? Give the file name.", panel="tree", kind="text", accept=["price-list-2026.csv", "/price-list-2026.csv", f"{odd}:/price-list-2026.csv"], group=DF101, hint="Browse the contents of holiday.jpg.", proof=("fs.stat", {"ref": f"{odd}:/price-list-2026.csv"}, ["name"]), why="It is the cooperative's price list. That tells you what the file is, not why somebody stored it under this name.")
    case.task("101-system", "Which evidence item was written automatically by a system while the events happened?", panel="register", kind="choice", accept="ev3", options=[("ev1", "EV-001, the copy of the shared folder"), ("ev2", "EV-002, the restored backup"), ("ev3", "EV-003, the access log of the file server"), ("ev5", "EV-005, the colleague's draft note")], group=DF101, hint="Read the descriptions in the evidence register.", proof=("records.open", {"ref": access}, ["total"]), equals=len(log), why="The server wrote each line when the action happened. The copies were made later, and the note is an opinion about the evidence.")
    case.task("101-fact", "Which sentence is a fact that you can read directly from the evidence?", panel="hex", kind="choice", accept="bytes", options=[("bytes", "holiday.jpg begins with the bytes 50 4B 03 04."), ("hide", "Somebody renamed the archive to hide it from the staff."), ("guest", "A visitor stole the price list on Sunday."), ("staff", "The staff should have noticed the file earlier.")], group=DF101, hint="Ask of each sentence: which bytes or records show exactly this?", proof=("fs.find", {"ref": odd, "query": "50 4B 03 04", "mode": "hex"}, ["offsets", 0]), equals=0, why="The other sentences add a person, an intention or a judgement that no byte in the evidence shows.")

    case.action("101-preserve", "Verify the original of EV-001 and make a working copy.", panel="register", do=[{"type": "verified", "ref": current}, {"type": "copied", "ref": current}], group=DF101, hint="Both buttons are in the evidence register.", why="From here on you can show that the material you examined is the material that was collected.")
    case.action("101-mark", "Bookmark the picture that is not a picture as relevant.", panel="overview", do=[{"type": "bookmark", "ref": odd}], group=DF101, hint="The bookmark button is at the top of the opened file.", why="A bookmark keeps the exact reference, so you can cite the file later without searching again.")

    # -- DF-105 metadata and hashing ------------------------------------------------------------------------------
    case.exercise(DF105, "Fingerprints and metadata", "Compare two copies of a folder by content, read embedded metadata and convert a camera time to UTC.",
                  expected="Artwork/poster-final.png and Orders/order-1182.txt differ between the two copies; every other shared path has the same SHA-256. scan_0091.txt is a PDF. The dock photograph was taken at 09:05:33 UTC.",
                  reflection="The hashes prove that the poster's content changed between two copies. They do not say who changed it, and the embedded creation time could have been edited. Which other source gives the time of the change?",
                  local=[Case.command("shell", "shasum -a 256 evidence/*/*", "macOS and Linux: hash the five evidence files and compare them with README.txt.", tested="shasum 6.02 (macOS)"),
                         Case.command("exiftool", "exiftool -a -G1 -s FileRoom/Photos/loading-dock.jpg", "Lists every tag with its group. Look for DateTimeOriginal and OffsetTimeOriginal.")])
    case.guide(*preserve, group=DF105)
    case.guide("Hash both copies", "In the hash utility, hash every file inside EV-001 and EV-002 and compare the values of files with the same path.", "hash", group=DF105)
    case.guide("Read what is inside the file", "The Overview lists embedded metadata: EXIF for photographs, properties for Office files, text entries for PNG pictures.", "overview", photo, group=DF105)
    case.guide("Mind the zone", "EXIF stores the camera's local time. The separate offset field tells you how to convert it.", "overview", photo, group=DF105)
    case.task("105-hash", "What is the SHA-256 value of Artwork/poster-final.png in the current copy EV-001?", panel="hash", kind="hash", accept=digest, group=DF105, hint="Use Hash every file inside on EV-001, or open the file and read its hash.", proof=("fs.hash", {"ref": final}, ["sha256"]), why="This value names the content that was printed on Monday.")
    case.task("105-changed", "Which picture exists in both copies under the same path but with different content?", panel="hash", kind="text", accept=["/FileRoom/Artwork/poster-final.png", "FileRoom/Artwork/poster-final.png", "Artwork/poster-final.png", "poster-final.png", final], group=DF105, hint="Compare the two hash lists path by path. One text file changed as well, but the question asks for a picture.", proof=("fs.hash", {"ref": old_final}, ["sha256"]), equals=sha(approved), why="Same path, different SHA-256: the content was replaced between Friday evening and Monday morning.")
    case.task("105-mime", "Which MIME type matches the content of Scans/scan_0091.txt?", panel="overview", kind="choice", accept="pdf", options=[("text", "text/plain"), ("pdf", "application/pdf"), ("zip", "application/zip"), ("png", "image/png")], group=DF105, hint="Look at the first five characters of the file.", proof=("fs.stat", {"ref": scan}, ["kind", "type"]), why="The file starts with %PDF-. The extension .txt was chosen by whoever named the scan.")
    case.task("105-taken", "When was Photos/loading-dock.jpg taken, in UTC?", panel="overview", kind="time", accept=at("2026-05-14 16:05:33", WIB), tolerance=1, group=DF105, hint="Taken: 16:05:33 camera local time. The offset field says +07:00.", proof=("fs.stat", {"ref": photo}, ["metadata", "label=Taken (camera local time)", "value"]), equals="2026:05:14 16:05:33", why="Local time minus the offset: 16:05:33 minus seven hours is 09:05:33 UTC. The value is only as good as the camera's clock.")
    case.task("105-saved", "Who saved Templates/letterhead.docx last, according to its embedded properties?", panel="overview", kind="text", accept="Wulan Anggraini", group=DF105, hint="Author and last saved by are two different fields.", proof=("fs.stat", {"ref": letter}, ["metadata", "label=Last saved by", "value"]), why="Office copies the user name from the program settings. It can be edited, so it supports a finding but does not prove identity.")
    case.task("105-created", "What creation time is embedded in the current poster-final.png?", panel="overview", kind="time", accept=at("2026-05-06 03:12:40"), tolerance=1, group=DF105, hint="PNG pictures can carry text entries. Look for Creation Time in the Overview.", proof=("fs.stat", {"ref": final}, ["metadata", "label=Creation Time", "value"]), why="The picture in the folder is a week older than the approved poster (13 May), although its modified time in the ZIP is newer. The modified time describes the write to the disk, not the age of the design.")

    case.action("105-both", "Verify both folder copies, make working copies and hash every file inside them.", panel="hash", do=[{"type": kind, "ref": ref} for ref in (current, saved) for kind in ("verified", "copied")] + [{"type": "used", "ops": ["fs.hashAll", "fs.hash"], "ref": ref} for ref in (current, saved)], group=DF105, hint="Use Hash every file inside on EV-001 and then on EV-002.", why="The hash of the container protects the evidence item. The hashes of the files inside it let you compare content.")

    # -- DF-107 command line --------------------------------------------------------------------------------------
    case.exercise(DF107, "Filter, count and decode", "Answer questions about a log and a folder with filters instead of reading everything, and check the same answers with shell commands on your own computer.",
                  expected="Nine denied requests, seven of them from GUEST-07. The Base64 note reads: price list for the fair. The approved poster is still in the share as Artwork/poster-proof.png.",
                  reflection="You counted what the log contains. A log that does not record a kind of event, or that was rotated, gives a correct count of an incomplete set. How would you check that EV-003 has no gaps?",
                  local=[Case.command("shell", "grep -c 'status=denied' files-01-access.log", "Counts matching lines.", tested="BSD grep on macOS"),
                         Case.command("shell", "grep 'status=denied' files-01-access.log | sed 's/.*host=\\([^ ]*\\).*/\\1/' | sort | uniq -c | sort -rn", "Counts denied requests per host.", tested="macOS command line tools"),
                         Case.command("powershell", "(Select-String -Path files-01-access.log -Pattern 'status=denied').Count", "The same count in PowerShell."),
                         Case.command("powershell", "Get-ChildItem -Recurse -File FileRoom | Get-FileHash -Algorithm SHA256 | Group-Object Hash | Where-Object Count -gt 1", "Lists files with identical content.")])
    case.guide(*preserve, group=DF107)
    case.guide("Filter the log", "Open EV-003 and type status=denied in the filter. field=value matches one field exactly, field:value matches a part, and a minus sign excludes.", "records", access, group=DF107)
    case.guide("Count by field", "Use the count control of the Records view to group the denied requests by host.", "records", access, group=DF107)
    case.guide("Repeat it in a shell", "Download the evidence pack, make a copy, and answer the same questions with the commands from the course. Equal answers from two tools are stronger than one.", "notes", group=DF107)
    denied = sum("status=denied" in message for _, message in log)
    case.task("107-denied", "How many requests in EV-003 were denied?", panel="records", kind="number", accept=denied, group=DF107, hint="Filter with status=denied and read the number of matches. In a shell: grep -c 'status=denied'.", proof=("records.open", {"ref": access, "query": "status=denied"}, ["matched"]), equals=denied, why="Counting with a filter is repeatable. Write the filter into your notes, not just the number.")
    case.task("107-host", "Which host caused most of the denied requests?", panel="records", kind="text", accept="GUEST-07", group=DF107, hint="Group the denied requests by the field host.", proof=("records.count", {"ref": access, "field": "host", "query": "status=denied"}, [0, "value"]), why="Seven of the nine denied requests came from GUEST-07. The host is a device name on the network, not a person.")
    case.task("107-note", "The upload of holiday.jpg carries a note in Base64. What does it say?", panel="decode", kind="text", accept="price list for the fair", group=DF107, hint="Copy the value of note from the log line and use From Base64 in the decoder. In a shell: base64 -d.", proof=("decode.run", {"ref": access, "record": f"{access}#{line('17 10:26:31')}", "field": "note", "steps": ["base64"]}, []), why="Base64 is an encoding, not encryption. The note offers an innocent explanation that you have to report too.")
    case.task("107-same", "Which file in EV-001 has the same content as the backup's Artwork/poster-final.png?", panel="hash", kind="text", accept=["/FileRoom/Artwork/poster-proof.png", "FileRoom/Artwork/poster-proof.png", "Artwork/poster-proof.png", "poster-proof.png", proof], group=DF107, hint="Hash everything in both copies and look for the value of the backup's file. In a shell: sha256sum | sort.", proof=("fs.hash", {"ref": proof}, ["sha256"]), equals=sha(approved), why="The approved design was still in the folder under another name, so nothing was lost.")
    biggest = max(share, key=lambda name: len(share[name][0]))
    case.task("107-large", "Which file in EV-001 is the largest?", panel="tree", kind="text", accept=[f"/FileRoom/{biggest}", f"FileRoom/{biggest}", biggest, biggest.split("/")[1], f"{current}:/FileRoom/{biggest}"], group=DF107, hint="Compare the sizes in the evidence tree. In a shell: find . -type f -size +2k -exec ls -l {} +", proof=("fs.stat", {"ref": f"{current}:/FileRoom/{biggest}"}, ["size"]), equals=len(share[biggest][0]), why="Sorting by size is a cheap first step to find containers and unusual files.")

    case.action("107-log", "Write a note that names the filter you used on EV-003 and the number of matches.", panel="notes", do=[{"type": "used", "ops": ["records.open", "records.count"], "ref": access}, {"type": "notes", "count": 1}], group=DF107, hint="Choose the kind Procedure step and copy the filter text exactly.", why="Another examiner can now repeat the count and get the same number.")

    # -- DF-108 method --------------------------------------------------------------------------------------------
    case.exercise(DF108, "Test two explanations", "Build a small timeline in UTC from two sources and test who or what replaced the poster.",
                  expected="The write happened at 2026-05-16T19:00:09Z by the account sync on SYNC-01. The operator's badge had left at 16:24:05Z. The records contradict the first hypothesis and support the second.",
                  reflection="The second hypothesis is supported, not proven: nobody has seen the sync client's own log. A person could also have saved the old design on the laptop, and the client then copied it. How would you word that in a report?")
    case.guide(*preserve, group=DF108)
    case.guide("Write the hypotheses down first", "H1: the night operator replaced the poster. H2: an automatic process replaced it. For each, note which record would speak against it.", "notes", group=DF108)
    case.guide("Set the clock of EV-003", "The access log is in WIB (UTC+07:00). The door system is already in UTC. Set the offset in the register before you compare them.", "register", group=DF108)
    case.guide("Merge both sources", "Collect EV-003 and EV-004 on the timeline and look at the hours around the change.", "timeline", group=DF108)
    case.task("108-write", "At what UTC time was Artwork/poster-final.png overwritten after the Friday backup?", panel="timeline", kind="time", accept=at("2026-05-17 02:00:09", WIB), tolerance=1, group=DF108, hint="Find the write to that path in EV-003 and convert WIB to UTC.", proof=("records.open", {"ref": access, "query": "action=write path:poster-final"}, ["rows", 0, "utc"]), why="02:00:09 on Sunday in WIB is 19:00:09 on Saturday in UTC. The date changes as well.")
    case.task("108-account", "Which account wrote the file?", panel="records", kind="text", accept="sync", group=DF108, hint="Read the user field of that line.", proof=("records.open", {"ref": access, "query": "action=write path:poster-final"}, ["rows", 0, "cells", "user"]), why="A service account on SYNC-01, with the reason conflict-keep-laptop.")
    case.task("108-left", "When did the badge of Tegar Mahendra leave the workshop that night, in UTC?", panel="records", kind="time", accept=at("2026-05-16 23:24:05", WIB), tolerance=1, group=DF108, hint="EV-004 stores UTC already. Look for badge B-014, direction out.", proof=("records.open", {"ref": badges}, ["rows", f"id={left}", "utc"]), why="The badge left more than two and a half hours before the write. A badge is not a person, but both sources point the same way.")
    case.task("108-against", "Which record speaks most directly against H1, the night operator replaced the poster?", panel="timeline", kind="choice", accept="write", options=[("print", "Print job 1182-A by tegar at 19:06"), ("write", "The write by the account sync from SYNC-01 at 02:00:09"), ("open", "wulan opened the poster on Monday"), ("snapshot", "The backup snapshot on Friday")], group=DF108, hint="A good test is a record that should not exist if the hypothesis were true.", proof=("records.open", {"ref": access, "query": "action=write path:poster-final"}, ["rows", 0, "cells", "host"]), equals="SYNC-01", why="If the operator had replaced the file, the write would carry the operator's account or workstation. It names another account, another host and a time after the operator had left.")
    case.task("108-inference", "Which statement is an inference and not an observation?", panel="notes", kind="choice", accept="laptop", options=[("line", "The log contains a write to poster-final.png at 02:00:09."), ("older", "The new file carries an embedded creation time of 6 May."), ("laptop", "The sync client preferred an old copy from a laptop over the approved file."), ("badge", "Badge B-014 was read at the exit at 23:24:05 WIB.")], group=DF108, hint="An observation can be pointed at. An inference connects observations.", proof=("records.open", {"ref": access, "query": "reason:laptop"}, ["matched"]), equals=1, why="It is a good inference, because the reason field and the older design support it. It still needs the sync client's own records.")
    case.task("108-next", "Which additional evidence would test H2 best?", panel="notes", kind="choice", accept="sync", options=[("sync", "The sync client's own log and the matching folder on the laptop"), ("camera", "The memory card of the camera that took loading-dock.jpg"), ("printer", "The toner level of the printer"), ("payroll", "The payroll table that several users could not open")], group=DF108, hint="Ask what H2 predicts and where that would be recorded.", proof=("records.open", {"ref": access, "query": "user=sync"}, ["matched"]), equals=3, why="If H2 is right, the client's log shows a conflict at 02:00 WIB and the laptop holds the old design with the same SHA-256.")

    case.action("108-clock", "Set the clock of EV-003 in the evidence register.", panel="register", do=[{"type": "clock", "ref": access}], group=DF108, hint="The log prints local time: +07:00, no measured difference.", why="Without this setting the two sources would be seven hours apart on the timeline.")
    case.action("108-timeline", "Put the write to the poster and the last exit of badge B-014 on the case timeline.", panel="timeline", do=[{"type": "event", "ref": write, "utc": at("2026-05-17 02:00:09", WIB)}, {"type": "event", "ref": f"{badges}#{left}", "utc": at("2026-05-16 23:24:05", WIB)}], group=DF108, hint="Collect events from EV-003 and EV-004, then add the two rows.", why="Side by side, the two records show the order without any further words.")

    # -- DF-110 reporting -----------------------------------------------------------------------------------------
    case.exercise(DF110, "Review a draft report", "Check a colleague's draft statement by statement against the evidence, then write your own short report.",
                  expected="S2 lacks a date and a zone, S4 is contradicted by the log and the door system, S6 claims a motive, and S1 contains two swapped digits. The draft has no section on limitations.",
                  reflection="Your colleague's main result was right, and the report would still have failed under questions. Which of the four problems would have done the most damage, and which check would have caught it before the report left the office?")
    case.guide("Read the draft as a critic", "EV-005 holds seven numbered statements. For each one ask: which record supports it, is the wording exact, and does it say more than the evidence shows?", "text", memo_ref, group=DF110)
    case.guide("Check facts at the source", "Do not trust copied values. Recalculate the hash and read the log line yourself.", "hash", final, group=DF110)
    case.guide("Write your own version", "In the Report tab write a summary, the method, the conclusions with references and the limitations. Export it as Markdown.", "report", group=DF110)
    statement = lambda number: ("records.open", {"ref": memo_ref, "query": f"S{number}."}, ["rows", 0, "cells", "message"])  # noqa: E731
    options = [(f"s{n}", f"S{n}") for n in (1, 2, 4, 5, 6, 7)]
    case.task("110-zone", "Which statement gives a time that a reader cannot use, because something is missing?", panel="text", kind="choice", accept="s2", options=options, group=DF110, hint="Where would you look for 02:00:09 on a timeline?", proof=statement(2), equals=draft[1], why="The date and the zone are missing. Write 2026-05-16T19:00:09Z, or 2026-05-17 02:00:09 WIB (UTC+07:00).")
    case.task("110-wrong", "Which statement do the records contradict?", panel="records", kind="choice", accept="s4", options=options, group=DF110, hint="Compare each statement with the account, the host and the door events.", proof=statement(4), equals=draft[3], why="The write came from the account sync on SYNC-01, after the operator's session and badge had ended.")
    case.task("110-motive", "Which statement claims to know what somebody wanted?", panel="text", kind="choice", accept="s6", options=options, group=DF110, hint="Files and logs record actions.", proof=statement(6), equals=draft[5], why="No record shows an intention. The note in the log even gives an innocent reason. At most the report can say what was stored, when and from which device.")
    case.task("110-hash", "S1 contains a copying error. What is the correct SHA-256 value of the poster in EV-001?", panel="hash", kind="hash", accept=digest, group=DF110, hint="Recalculate it and compare it digit by digit. The hash utility marks the first difference.", proof=("fs.hash", {"ref": final}, ["sha256"]), why="Two digits were swapped. Hash values belong in a report by export or copy and paste, never retyped.")
    case.task("110-ref", "Which record supports S3? Give its reference.", panel="records", kind="ref", accept=write, group=DF110, hint="Open EV-003 and copy the reference of the line, for example EV-003#L5.", proof=("records.open", {"ref": access, "query": "action=write path:poster-final"}, ["rows", 0, "ref"]), why="A reference lets the next examiner find the same line in seconds.")
    case.task("110-section", "Which part does the draft lack that a reader needs to judge the result?", panel="text", kind="choice", accept="limits", options=[("limits", "Limitations and alternative explanations"), ("method", "The method"), ("logo", "The logo of the cooperative"), ("price", "The value of the posters")], group=DF110, hint="The last line of the draft names the method.", proof=("records.open", {"ref": memo_ref, "query": "limitation"}, ["matched"]), equals=0, why="Without limitations a reader cannot tell what was not examined and which explanations remain open.")

    case.action("110-finding", "Save a finding about who wrote the poster file. Cite the log line and choose a wording that the record supports.", panel="notes", do=[{"type": "finding", "ref": write, "classification": ["confirmed", "supported"]}], group=DF110, hint="Name the account and the device, not a person. Add the method and one limitation.", why="The record supports a statement about the account sync and the device SYNC-01. It does not name a person.")
    case.action("110-report", "Write the summary, the conclusions and the limitations of your own version, with evidence references.", panel="report", do=[{"type": "report", "sections": ["summary", "conclusion", "limitations"]}], group=DF110, hint="Cite items as EV-003 or EV-003#L5. Then export the report as Markdown.", why="Your report now has the part that the draft lacked.")

    case.reflect(
        limitations=["The access log names accounts and devices, not people.", "The logical copies contain no deleted files, so earlier versions of the poster may have existed.", "The reason field of the sync client was not checked against the client's own log."],
        alternatives=["The old design may have been saved on the laptop again on purpose.", "The archive may carry a picture extension only because a phone or a web form changed the name."],
        lesson="One folder answered five kinds of questions. Names, times and accounts were starting points; content hashes, two independent records and careful wording carried the conclusions.")
    return case
