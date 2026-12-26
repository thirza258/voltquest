"""INV-105 The Missing Document (beginner capstone): a renamed file, a deleted draft and a shared account."""

import csv
import hashlib
import io
import json

from ..lib.case import Case
from ..lib.clock import WIB, at, iso
from ..lib.documents import docx, make_zip, pdf, plan_image


def build() -> Case:
    case = Case(
        "missing-document", code="INV-105", kind="capstone", level="beginner", title="The Missing Document", minutes=60,
        summary="A grant proposal has vanished from a shared workstation the morning it is due. Work out what happened to it, and what the evidence cannot tell you.",
        organization="Kanigara Community Foundation (fictional)", role="You are the examiner on call. The foundation has authorised you in writing to examine the items listed here, and nothing else.",
        scenario=[
            "On Monday 2 March 2026 the Kanigara Community Foundation has to submit a grant proposal by the end of the day. At 10:12 local time programme officer Dina Prameswari searches the shared folder for the final version and finds nothing. A volunteer, Raka Wibisana, remembers deleting an old file that morning and is worried that it was the proposal.",
            "Reception computer FRONT-01 is shared. People who only need the shared folder use a common account called frontdesk; Dina, Raka and finance officer Sekar Larasati also have their own accounts. The IT coordinator stopped the nightly clean-up, copied the shared folder and exported the logs before anyone else touched them.",
            "You receive a logical copy of the shared folder, the inventory that the backup program wrote on Friday night, the document server's log and the workstation's activity log. The document server writes local time (WIB, UTC+07:00) without saying so. The activity log and the inventory use UTC.",
        ],
        tools=["exiftool", "cyberchef"], domains=["disk"],
    )
    # -- the case world ------------------------------------------------------------------------
    created, edited = at("2026-02-16 08:20:11", WIB), at("2026-02-27 16:12:33", WIB)
    proposal = docx(
        ["Neighbourhood Learning Garden: grant proposal 2026", "Kanigara Community Foundation requests support for one learning garden, twelve weekend workshops and a tool library for 240 households.",
         "Budget summary: garden beds and soil 38,500,000; tools 21,750,000; workshop materials 16,200,000; facilitation 24,000,000. Total 100,450,000 rupiah.", "Final version approved for submission on Monday 2 March 2026."],
        title="Neighbourhood Learning Garden: grant proposal", author="Dina Prameswari", last_by="Dina Prameswari", created=created, modified=edited, revision=14, company="Kanigara Community Foundation", minutes=412, pages=3)
    draft = docx(["Neighbourhood Learning Garden: DRAFT 1", "Working notes. Numbers are not final. Replaced by the February version."], title="Learning garden draft", author="Raka Wibisana", last_by="Raka Wibisana", created=at("2026-01-19 13:02:00", WIB), modified=at("2026-01-22 10:41:08", WIB), revision=3, company="Kanigara Community Foundation", minutes=55)
    budget = "item,amount_idr\ngarden beds and soil,38500000\ntools,21750000\nworkshop materials,16200000\nfacilitation,24000000\n".encode()
    files = {
        "Grants/Budget-2026.csv": (budget, "2026-02-26 14:03:20"),
        "Grants/Partner-letter.pdf": (pdf(["Letter of support", "", "The Kanigara neighbourhood association supports the learning garden."], title="Letter of support", author="Kanigara neighbourhood association", producer="VoltQuest teaching data", created=at("2026-02-20 09:30:00", WIB), tz=WIB), "2026-02-20 09:31:02"),
        "Archive/2019/scan-0416.pdf": (pdf(["Volunteer attendance, week 16, 2019"], title="Scan 0416", author="FRONT-01", producer="Reception scanner", created=at("2019-04-22 11:15:00", WIB), tz=WIB), "2019-04-22 11:15:40"),
        "Archive/2019/scan-0418.pdf": (pdf(["Volunteer attendance, week 18, 2019"], title="Scan 0418", author="FRONT-01", producer="Reception scanner", created=at("2019-05-06 11:20:00", WIB), tz=WIB), "2019-05-06 11:20:33"),
        "Archive/2019/garden-plan.png": (plan_image(2019, Title="Garden plan 2019"), "2019-06-11 15:44:10"),
        "Reception/visitor-notes.txt": (b"Mon 2 March\n08:10 door open\n09:00 courier (stationery)\n09:30 volunteers' briefing in the meeting room, reception unattended until about 09:50\n10:12 Dina asks everyone about the proposal\n", "2026-03-02 10:20:00"),
    }
    before = {**{name: value for name, value in files.items() if name != "Reception/visitor-notes.txt"}, "Grants/Grant-Proposal-2026.docx": (proposal, "2026-02-27 16:12:33"), "Grants/Grant-Proposal-2026-draft1.docx": (draft, "2026-01-22 10:41:08"), "Reception/visitor-notes.txt": (b"Fri 27 February\n08:05 door open\n", "2026-02-27 08:06:00")}
    after = {**files, "Archive/2019/scan-0417.pdf": (proposal, "2026-02-27 16:12:33")}
    stamp = lambda text: tuple(int(p) for p in text.replace("-", " ").replace(":", " ").split())  # noqa: E731
    shared = make_zip([(f"Shared/{name}", after[name][0]) for name in sorted(after)], times={f"Shared/{name}": stamp(after[name][1]) for name in after})

    inventory = io.StringIO()
    writer = csv.writer(inventory, lineterminator="\n")
    writer.writerow(["path", "size", "modified", "sha256"])
    listed = sorted(before)
    for name in listed:
        writer.writerow([f"Shared/{name}", len(before[name][0]), iso(at(before[name][1], WIB)), hashlib.sha256(before[name][0]).hexdigest()])
    row = lambda name: f"L{listed.index(name) + 2}"  # noqa: E731

    opened, renamed, deleted, searched = (at(f"2026-03-02 {t}", WIB) for t in ("09:05:12.120", "09:41:57.310", "09:43:20.004", "10:12:08.551"))
    log = [
        ("08:12:44.018", "INFO", "user=frontdesk host=FRONT-01 action=session-open share=Shared"),
        ("08:15:02.774", "INFO", 'user=frontdesk host=FRONT-01 action=open path="Reception/visitor-notes.txt"'),
        ("08:47:31.409", "INFO", 'user=sekar host=FIN-02 action=open path="Grants/Budget-2026.csv"'),
        ("09:05:12.120", "INFO", 'user=frontdesk host=FRONT-01 action=open path="Grants/Grant-Proposal-2026.docx"'),
        ("09:41:57.310", "INFO", 'user=frontdesk host=FRONT-01 action=rename src="Grants/Grant-Proposal-2026.docx" dst="Archive/2019/scan-0417.pdf"'),
        ("09:42:03.876", "INFO", 'user=raka host=FRONT-01 action=session-open share=Shared'),
        ("09:43:20.004", "WARN", 'user=raka host=FRONT-01 action=delete path="Grants/Grant-Proposal-2026-draft1.docx" recycle=no'),
        ("09:44:10.232", "INFO", "user=raka host=FRONT-01 action=session-close share=Shared"),
        ("10:12:08.551", "INFO", 'user=dina host=PROG-03 action=search query="Grant-Proposal-2026" results=0'),
        ("10:19:55.006", "INFO", 'user=frontdesk host=FRONT-01 action=save path="Reception/visitor-notes.txt"'),
    ]
    server = "".join(f"2026-03-02 {t.replace('.', ',')} {level} {message}\n" for t, level, message in log).encode()
    line = lambda text: f"L{next(i for i, entry in enumerate(log, 1) if entry[0].startswith(text))}"  # noqa: E731

    activity = [
        ("08:12:31", "session.unlock", {"account": "frontdesk", "console": "keyboard"}),
        ("08:14:58", "app.start", {"account": "frontdesk", "app": "Notes"}),
        ("09:04:40", "app.start", {"account": "frontdesk", "app": "Word"}),
        ("09:29:12", "session.idle", {"account": "frontdesk", "minutes": 5}),
        ("09:41:05", "session.active", {"account": "frontdesk", "console": "mouse"}),
        ("09:41:57", "file.rename", {"account": "frontdesk", "app": "File Explorer", "target": "S:\\Archive\\2019\\scan-0417.pdf"}),
        ("09:42:00", "session.switch", {"account": "raka", "console": "keyboard"}),
        ("09:43:20", "file.delete", {"account": "raka", "app": "File Explorer", "target": "S:\\Grants\\Grant-Proposal-2026-draft1.docx"}),
        ("09:44:15", "session.switch", {"account": "frontdesk", "console": "keyboard"}),
        ("10:19:55", "file.save", {"account": "frontdesk", "app": "Notes", "target": "S:\\Reception\\visitor-notes.txt"}),
    ]
    agent = "".join(json.dumps({"timestamp": iso(at(f"2026-03-02 {t}", WIB)), "host": "FRONT-01", "event": event, **extra}) + "\n" for t, event, extra in activity).encode()
    note = lambda text: f"L{next(i for i, entry in enumerate(activity, 1) if entry[0] == text)}"  # noqa: E731

    # -- evidence ------------------------------------------------------------------------------
    taken = at("2026-03-02 10:41:00", WIB)
    common = dict(by="Bagas Nirwana, IT coordinator", tool="7-Zip 24.09 and the server's export function")
    folder = case.evidence("shared-folder.zip", shared, type="folder-copy", description="Logical copy of the shared folder, taken after the document was reported missing.", source="Document server DOCS-01, share Shared", device="DOCS-01", method="Logical copy to ZIP", acquired=taken, notes="A logical copy holds current files only: no deleted files and no unallocated space. ZIP times are the server's local time.", **common)
    listing = case.evidence("backup-inventory-2026-02-27.csv", inventory.getvalue().encode(), type="hash-inventory", description="File list with SHA-256 values that the backup program wrote on Friday 27 February at 23:00 WIB.", source="Backup server, inventory of the last completed job", device="BACKUP-01", method="File export", acquired=at("2026-03-02 10:46:00", WIB), notes="Times in this file are UTC.", **common)
    docs = case.evidence("docserver.log", server, type="application-log", description="Document server log for Monday 2 March 2026.", source="Document server DOCS-01", device="DOCS-01", method="File export", acquired=at("2026-03-02 10:49:00", WIB), notes="The server clock was compared with an NTP source at collection: no measurable difference. The log prints local time without a zone.", **common)
    station = case.evidence("front-01-activity.jsonl", agent, type="activity-log", description="Workstation activity events from FRONT-01, one JSON object per line.", source="Workstation FRONT-01, activity agent", device="FRONT-01", method="File export", acquired=at("2026-03-02 10:53:00", WIB), notes="Times are UTC. The agent records the signed-in account, not the person at the keyboard.", **common)
    case.clock(docs, 420, note="The document server prints local time (WIB, UTC+07:00) without a zone. Its clock matched NTP at collection.")
    case.clock(folder, 420, note="ZIP entries carry the server's local time (WIB, UTC+07:00), with two-second resolution.")
    for ref, when in ((folder, "10:41:00"), (listing, "10:46:00"), (docs, "10:49:00"), (station, "10:53:00")):
        case.handover(at(f"2026-03-02 {when}", WIB), "collected", ref, "Bagas Nirwana", purpose="Preserve before the nightly clean-up")

    # -- questions and tasks -------------------------------------------------------------------
    case.question("Does the final proposal still exist, and where?", "What happened to it, and when (in UTC)?", "Did Raka delete it?", "Can the evidence show who did it, or only which account was used?")
    doc_ref, original_row = f"{folder}:/Shared/Archive/2019/scan-0417.pdf", f"{listing}#{row('Grants/Grant-Proposal-2026.docx')}"
    rename_line, delete_line, search_line = f"{docs}#{line('09:41:57')}", f"{docs}#{line('09:43:20')}", f"{docs}#{line('10:12:08')}"
    open_line, agent_rename = f"{docs}#{line('09:05:12')}", f"{station}#{note('09:41:57')}"
    digest = hashlib.sha256(proposal).hexdigest()
    case.task("t-hash", "What SHA-256 value did Friday's inventory record for Grant-Proposal-2026.docx?", panel="records", kind="hash", accept=digest, hint="Open the inventory (EV-002) as a table and read the sha256 column.", proof=("records.open", {"ref": listing}, ["rows", f"id={row('Grants/Grant-Proposal-2026.docx')}", "cells", "sha256"]), why="The inventory gives the content identity of the final version before Monday.")
    case.task("t-where", "Which file in the shared folder copy has exactly that content? Give its path or reference.", panel="hash", kind="text", accept=["/Shared/Archive/2019/scan-0417.pdf", "Shared/Archive/2019/scan-0417.pdf", "Archive/2019/scan-0417.pdf", "scan-0417.pdf", doc_ref], hint="Hash the files in EV-001 and compare. Do not trust names or extensions.", proof=("fs.hash", {"ref": doc_ref}, ["sha256"]), equals=digest, why="Equal SHA-256 values mean equal content, whatever the file is called.")
    case.task("t-format", "What format is scan-0417.pdf really?", panel="overview", kind="choice", accept="docx", options=[("pdf", "PDF document"), ("docx", "Word document (OOXML, a ZIP container)"), ("png", "PNG image"), ("text", "Plain text")], hint="Look at the first bytes: a PDF starts with %PDF.", proof=("fs.stat", {"ref": doc_ref}, ["kind", "type"]), why="It starts with PK, the ZIP signature, and contains word/document.xml.")
    case.task("t-time", "At what UTC time was the proposal renamed?", panel="timeline", kind="time", accept=renamed.replace(microsecond=0), tolerance=1, hint="The document server prints WIB, which is seven hours ahead of UTC. The workstation log is a second source.", proof=("records.open", {"ref": station}, ["rows", f"id={note('09:41:57')}", "utc"]), why="09:41:57 WIB minus seven hours is 02:41:57 UTC. Two independent logs agree.")
    case.task("t-account", "Which account performed the rename?", panel="records", kind="text", accept="frontdesk", hint="Read the user field of the rename line in EV-003.", proof=("records.open", {"ref": docs}, ["rows", f"id={line('09:41:57')}", "cells", "user"]), why="The account is shared, so this names an account and not a person.")
    case.task("t-author", "Who is recorded as the author in the document's own metadata?", panel="overview", kind="text", accept="Dina Prameswari", hint="Open the metadata of the recovered document, not of the PDF scans next to it.", proof=("fs.stat", {"ref": doc_ref}, ["metadata", "label=Author", "value"]), why="Office stores the author in docProps/core.xml. It is a setting anyone can change, so it supports rather than proves identity.")
    case.task("t-deleted", "Which file did the account raka delete that morning?", panel="records", kind="text", accept=["Grants/Grant-Proposal-2026-draft1.docx", "Grant-Proposal-2026-draft1.docx", "S:\\Grants\\Grant-Proposal-2026-draft1.docx"], hint="Filter EV-003 with action=delete.", proof=("records.open", {"ref": docs, "query": "action=delete"}, ["rows", 0, "cells", "path"]), why="It was the January draft. Its inventory hash differs from the final version.")

    # -- claims --------------------------------------------------------------------------------
    case.claim("c-exists", "The final proposal still exists in the shared folder under another name.", "confirmed", [doc_ref, original_row], why="The SHA-256 of scan-0417.pdf equals the value recorded for Grant-Proposal-2026.docx on Friday.")
    case.claim("c-renamed", "The proposal was moved and renamed on Monday morning; it was not deleted.", "confirmed", [rename_line, agent_rename], why="The server log and the workstation log record the same rename at the same second.")
    case.claim("c-raka", "Raka deleted the final proposal.", "contradicted", [delete_line, original_row, f"{listing}#{row('Grants/Grant-Proposal-2026-draft1.docx')}"], why="The deleted file is draft 1, with a different hash. The final version was already in the archive folder by then.")
    case.claim("c-changed", "The proposal's content was altered when it was moved.", "contradicted", [doc_ref, original_row], why="Equal hashes before and after rule out a content change.")
    case.claim("c-person", "Dina moved the document herself while using the shared account.", "inconclusive", [rename_line, agent_rename, f"{station}#{note('09:41:05')}"], why="The logs identify the account frontdesk. Reception was unattended, and nothing in the evidence identifies the person.")
    case.claim("c-intent", "The document was hidden on purpose.", "inconclusive", [rename_line, doc_ref], why="A misleading name and extension in an old folder is suspicious, but the evidence records an action, not a motive.")

    # -- key evidence and reference timeline ---------------------------------------------------
    case.key(doc_ref, "The proposal under its new name", "Content identity shows that this is the missing document.")
    case.key(original_row, "Friday's inventory row for the proposal", "Gives the hash of the final version before the incident.")
    case.key(rename_line, "Server log: rename", "Shows the action, the account, the source and the destination.")
    case.key(agent_rename, "Workstation log: rename", "Independent second source for the same action.")
    case.key(delete_line, "Server log: deletion of draft 1", "Explains Raka's memory and clears the final version.")
    case.acceptable(f"{listing}#{row('Grants/Grant-Proposal-2026-draft1.docx')}", open_line, search_line, f"{station}#{note('09:41:05')}", f"{station}#{note('09:42:00')}", f"{station}#{note('09:43:20')}", f"{station}#{note('09:29:12')}", f"{docs}#{line('09:42:03')}", f"{folder}:/Shared/Reception/visitor-notes.txt")
    case.event(original_row, edited, "Final version last modified")
    case.event(open_line, opened, "Proposal opened by frontdesk")
    case.event(rename_line, renamed, "Proposal renamed to scan-0417.pdf", also=[agent_rename])
    case.event(delete_line, deleted, "Draft 1 deleted by raka", also=[f"{station}#{note('09:43:20')}"])
    case.event(search_line, searched, "Dina's search finds nothing")
    case.procedure("Files compared by hash", ["fs.hash", "fs.hashAll"], folder)
    case.procedure("Embedded metadata inspected", ["fs.stat"], doc_ref)
    case.procedure("Server log examined", ["records.open"], docs)
    case.procedure("Second log used to corroborate", ["records.open"], station)
    case.procedure("Sources merged on one timeline", ["timeline.collect"])

    case.objective("Locate the final proposal by content, not by name", ["t-hash", "t-where", "c-exists"])
    case.objective("Establish what happened and when, in UTC, from two sources", ["t-time", "c-renamed"])
    case.objective("Test the volunteer's account of the deletion", ["t-deleted", "c-raka"])
    case.objective("Separate the account from the person", ["t-account", "c-person"])
    case.guide("Preserve first", "Verify the SHA-256 of all four items against the acquisition record, then make working copies. Everything after this uses the copies.", "register")
    case.guide("Set the clocks", "Read the notes on each source. EV-003 and the ZIP entries in EV-001 are in WIB (UTC+07:00); the other two are already UTC.", "register")
    case.guide("Fix the identity of the missing file", "The inventory lists the final version with its hash. That value identifies the content even if the name has changed.", "records", listing)
    case.guide("Search by content", "Hash the files in the shared folder copy and compare them with the inventory value.", "hash", folder)
    case.guide("Read both logs", "Find the action that explains the move, then look for the same action in the second log.", "records", docs)
    case.guide("Write down what you cannot know", "The logs name accounts. Decide which statements about people and motives the evidence supports.", "notes")
    case.hint("A rename does not change a file's content, so it does not change its hash.", "The modified time of a renamed file normally stays the same: it describes the content, not the name.", "frontdesk is a shared account. Who was in the room is a question for interviews, not for these logs.")
    case.reflect(
        limitations=["The logs identify accounts. frontdesk is shared, so they do not identify the person.", "A logical copy contains no deleted files, so draft 1 itself cannot be examined.", "The document's author field is an editable setting, not proof of authorship."],
        alternatives=["Someone may have moved the file by mistake while tidying the archive.", "Someone may have moved it on purpose; the misleading extension fits that, but does not prove it."],
        lesson="Names, extensions and memories pointed the wrong way. Content identity and two independent logs settled what happened, and the report still has to say what they cannot settle.",
        explanation="At 09:41:57 WIB (02:41:57 UTC) the shared account frontdesk renamed Grants/Grant-Proposal-2026.docx to Archive/2019/scan-0417.pdf. Raka's deletion 83 seconds later removed only the January draft. The final proposal was never lost: its SHA-256 matches the renamed file.")
    return case
