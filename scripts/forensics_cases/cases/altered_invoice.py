"""INV-104 The Altered Invoice (beginner): two copies of one invoice, a refused upload and a custody form with a typing error.

Event table (UTC; the school and the supplier use West Africa Time, UTC+01:00, all year):

    2026-08-18 08:41:07  the supplier's program creates BD-0318.pdf with account TEST-0417-2290-BD
    2026-08-18 09:05:33  portal account brightdesk uploads it; the archive records its SHA-256 eight seconds later
    2026-09-01           the school pays to the account on this invoice (payments table, date only)
    2026-09-02 09:58:22  the supplier saves its invoice template with the new account TEST-9026-1158-BD
    2026-09-02 10:26:48  a second version of BD-0318.pdf is written: the old file plus one update with the new account
    2026-09-03 07:52:14  portal account brightdesk uploads this version; the portal refuses it, the number is already archived
    2026-09-07 08:15:28  the finance office exports the archived invoice into its folder, so its file time is newer
    2026-09-09 09:32     the supplier hands over a USB stick; the copy is hashed and the value is written down by hand
    2026-09-09 10:20     folder, hash list and log are collected; the template follows by email on 10 September

The second version starts with the first one, byte for byte. Its information dictionary was not updated, so the dates inside
are the same in both files. The recorded SHA-256 of the stick copy has two neighbouring digits in the wrong order.
"""

import csv
import hashlib
import io
import re

from ..lib.case import Case
from ..lib.clock import at, iso, zone
from ..lib.documents import docx, make_zip, pdf

WAT = zone("+01:00")
OLD, NEW = "TEST-0417-2290-BD, Harmattan Savings (fictional bank)", "TEST-9026-1158-BD, Cowrie Trust (fictional bank)"


def updated(original: bytes, old: str, new: str) -> bytes:
    """An incremental PDF update: a new version of the page content (object 4), a cross-reference section and a trailer with
    /Prev are appended. The first version stays in the file unchanged."""
    source = original.decode("latin-1")
    escape = lambda text: text.replace("(", "\\(").replace(")", "\\)")  # noqa: E731
    content = re.search(r"\n4 0 obj\n.*?stream\n(.*?)\nendstream", source, re.S).group(1)
    assert content.count(escape(old)) == 1
    content, previous = content.replace(escape(old), escape(new)), re.search(r"startxref\n(\d+)", source).group(1)
    out = f"{source}4 0 obj\n<< /Length {len(content)} >>\nstream\n{content}\nendstream\nendobj\n"
    table = len(out)
    return f"{out}xref\n4 1\n{len(source):010d} 00000 n \ntrailer\n<< /Size 7 /Root 1 0 R /Info 6 0 R /Prev {previous} >>\nstartxref\n{table}\n%%EOF\n".encode("latin-1")


def build() -> Case:
    case = Case(
        "altered-invoice", code="INV-104", kind="mission", level="beginner", title="The Altered Invoice", minutes=50,
        summary="A school and its supplier hold the same invoice with two different account numbers. Find out which copy arrived in August, what is different, and what the evidence cannot decide.",
        organization="Silverleaf Primary School (fictional)", role="You are the examiner for the school's board. The board has authorised you in writing to examine these six items. The supplier handed over its copy and its template for this purpose.",
        scenario=[
            "In August 2026 Silverleaf Primary School bought 30 desks and 30 chairs from Brightdesk School Supplies. Invoice BD-0318 came as a PDF file through the school's supplier portal. On Tuesday 1 September the bursar, Amara Okafor, paid 2,640,000 NGN to the account that the invoice named.",
            "On Tuesday 8 September the owner of Brightdesk, Emeka Obi, called. No money had arrived. The account number on the supplier's copy of the invoice is a different one. Each side says that the other side must have changed the document.",
            "On Wednesday 9 September Emeka Obi brought the supplier's copy to the school office on a USB stick. Tunde Bello received it, and the IT support, Kelechi Eze, copied it and collected the school's records. All local times are West Africa Time (WAT, UTC+01:00).",
        ],
        tools=["exiftool", "shell", "powershell"], domains=["foundations"],
    )
    sha = lambda data: hashlib.sha256(data).hexdigest()  # noqa: E731

    # -- documents -----------------------------------------------------------------------------
    def bill(number: str, day: str, customer_lines: list[str], account: str, *, author: str, created: str, company: str = "Brightdesk School Supplies", program: str = "InvoicePad 3.1") -> bytes:
        return pdf([company, f"Invoice {number}", f"Date: {day}", "Customer: Silverleaf Primary School, finance office", "", *customer_lines, "", "Please pay within 14 days to this account:", account],
                   title=f"Invoice {number}", author=author, producer=program, created=at(created, WAT), tz=WAT)

    first = bill("BD-0318", "18 August 2026", ["30 pupil desks D2, 62,000 each: 1,860,000", "30 chairs C2, 24,500 each: 735,000", "Delivery: 45,000", "Total: 2,640,000 NGN"], OLD, author="Emeka Obi", created="2026-08-18 09:41:07")
    second = updated(first, OLD, NEW)
    assert second.startswith(first) and second != first
    june = bill("BD-0297", "16 June 2026", ["8 book shelves B1, 64,000 each: 512,000", "Total: 512,000 NGN"], OLD, author="Emeka Obi", created="2026-06-16 09:02:31")
    bus = [bill(number, day, [text, f"Total: {total} NGN"], "TEST-7730-0084-TT, Harmattan Savings (fictional bank)", author="Tamarind Transport", created=created, company="Tamarind Transport", program="LedgerSheet 9") for number, day, text, total, created in (
        ("TR-1120", "2 July 2026", "Bus for the museum visit, 1 day: 95,000", "95,000", "2026-07-02 08:20:14"), ("TR-1127", "21 July 2026", "Bus for the sports day, 2 days: 190,000", "190,000", "2026-07-21 08:41:50"), ("TR-1141", "4 September 2026", "School bus, September: 310,000", "310,000", "2026-09-04 08:05:22"))]
    books = [bill(number, day, [text, f"Total: {total} NGN"], "TEST-5518-3361-PB, Savanna Credit (fictional bank)", author="Palmrow Books", created=created, company="Palmrow Books", program="LedgerSheet 9") for number, day, text, total, created in (
        ("PB-0552", "11 August 2026", "120 exercise books: 84,000", "84,000", "2026-08-11 08:11:09"), ("PB-0561", "27 August 2026", "40 dictionaries: 260,000", "260,000", "2026-08-27 09:30:44"))]
    delivery = pdf(["Brightdesk School Supplies", "Delivery note for invoice BD-0318", "20 August 2026", "30 pupil desks D2, 30 chairs C2", "Received complete: T. Bello"], title="Delivery note BD-0318", author="Emeka Obi", producer="InvoicePad 3.1", created=at("2026-08-20 12:18:40", WAT), tz=WAT)
    template = docx(["Brightdesk School Supplies: invoice template", "Invoice number: BD-....   Date: ....", "Customer: ....", "Please pay within 14 days to this account:", NEW, "Use this account for all invoices from 1 September 2026."],
                    title="Invoice template", author="Emeka Obi", last_by="Emeka Obi", created=at("2025-01-20 11:05:00", WAT), modified=at("2026-09-02 10:58:22", WAT), revision=9, company="Brightdesk School Supplies", minutes=74)

    payments = io.StringIO()
    table = csv.writer(payments, lineterminator="\n")
    table.writerow(["paid_on", "reference", "payee", "account", "amount_ngn"])
    table.writerows([["2026-06-26", "BD-0297", "Brightdesk School Supplies", OLD.split(",")[0], 512000], ["2026-07-10", "TR-1120", "Tamarind Transport", "TEST-7730-0084-TT", 95000], ["2026-07-31", "TR-1127", "Tamarind Transport", "TEST-7730-0084-TT", 190000],
                     ["2026-08-21", "PB-0552", "Palmrow Books", "TEST-5518-3361-PB", 84000], ["2026-09-01", "BD-0318", "Brightdesk School Supplies", OLD.split(",")[0], 2640000]])
    stamp = lambda text: tuple(int(part) for part in re.findall(r"\d+", text))  # noqa: E731
    folder = {
        "Finance/Invoices/BD-0297.pdf": (june, "2026-06-16 10:14:06"), "Finance/Invoices/BD-0318.pdf": (first, "2026-09-07 09:15:30"), "Finance/Invoices/PB-0552.pdf": (books[0], "2026-08-12 08:40:00"),
        "Finance/Invoices/TR-1120.pdf": (bus[0], "2026-07-03 09:22:48"), "Finance/Invoices/TR-1127.pdf": (bus[1], "2026-07-22 08:58:20"), "Finance/payments-2026.csv": (payments.getvalue().encode(), "2026-09-01 14:31:44"),
    }
    stick = {"Delivery-note-0318.pdf": (delivery, "2026-08-20 12:18:42"), "Invoice-BD-0318.pdf": (second, "2026-09-02 11:26:48")}
    pack = lambda files: make_zip([(name, files[name][0]) for name in sorted(files)], times={name: stamp(files[name][1]) for name in files})  # noqa: E731
    school_zip, stick_zip = pack(folder), pack(stick)

    # The value on the paper form: two neighbouring digits in the wrong order, as it happens when a person copies 64 digits.
    digest = sha(stick_zip)
    spot = next(i for i in range(37, 60) if digest[i] != digest[i + 1])
    written = digest[:spot] + digest[spot + 1] + digest[spot] + digest[spot + 2:]
    assert sum(a != b for a, b in zip(digest, written, strict=True)) == 2

    # -- records of the school's systems -------------------------------------------------------
    listing = io.StringIO()
    table = csv.writer(listing, lineterminator="\n")
    table.writerow(["recorded_at", "document", "file", "size", "sha256"])
    archived = [("2026-06-16 10:09:52", "invoice", "BD-0297.pdf", june), ("2026-07-02 09:17:26", "invoice", "TR-1120.pdf", bus[0]), ("2026-07-21 10:32:08", "invoice", "TR-1127.pdf", bus[1]), ("2026-08-11 08:33:55", "invoice", "PB-0552.pdf", books[0]),
                ("2026-08-18 10:05:41", "invoice", "BD-0318.pdf", first), ("2026-08-20 13:02:19", "delivery note", "BD-0318-delivery.pdf", delivery), ("2026-08-27 11:46:37", "invoice", "PB-0561.pdf", books[1]), ("2026-09-04 09:21:13", "invoice", "TR-1141.pdf", bus[2])]
    table.writerows([iso(at(when, WAT)), kind, name, len(data), sha(data)] for when, kind, name, data in archived)
    row = lambda name: f"L{next(i for i, item in enumerate(archived, 2) if item[2] == name)}"  # noqa: E731

    upload = lambda account, name, data, result: f"account={account} action=upload file={name} size={len(data)} sha256={sha(data)} result={result}"  # noqa: E731
    log = [
        ("2026-08-11 08:31:02", "INFO", "account=palmrow action=login result=ok"),
        ("2026-08-11 08:33:47", "INFO", upload("palmrow", "PB-0552.pdf", books[0], "archived")),
        ("2026-08-11 08:34:20", "INFO", "account=palmrow action=logout"),
        ("2026-08-12 08:37:20", "INFO", "account=finance action=login result=ok"),
        ("2026-08-12 08:39:58", "INFO", "account=finance action=export file=PB-0552.pdf target=Finance/Invoices result=ok"),
        ("2026-08-12 08:44:03", "INFO", "account=finance action=logout"),
        ("2026-08-18 10:02:10", "INFO", "account=brightdesk action=login result=ok"),
        ("2026-08-18 10:05:33", "INFO", upload("brightdesk", "BD-0318.pdf", first, "archived")),
        ("2026-08-18 10:06:02", "INFO", "account=brightdesk action=logout"),
        ("2026-08-20 12:58:41", "INFO", "account=brightdesk action=login result=ok"),
        ("2026-08-20 13:02:11", "INFO", upload("brightdesk", "BD-0318-delivery.pdf", delivery, "archived")),
        ("2026-08-20 13:02:50", "INFO", "account=brightdesk action=logout"),
        ("2026-08-27 11:44:06", "INFO", "account=palmrow action=login result=ok"),
        ("2026-08-27 11:46:29", "INFO", upload("palmrow", "PB-0561.pdf", books[1], "archived")),
        ("2026-08-27 11:47:12", "INFO", "account=palmrow action=logout"),
        ("2026-09-01 13:50:33", "INFO", "account=finance action=login result=ok"),
        ("2026-09-01 13:52:16", "INFO", "account=finance action=open file=BD-0318.pdf result=ok"),
        ("2026-09-01 14:35:09", "INFO", "account=finance action=logout"),
        ("2026-09-03 08:49:40", "INFO", "account=brightdesk action=login result=ok"),
        ("2026-09-03 08:52:14", "WARN", upload("brightdesk", "BD-0318.pdf", second, "refused") + " reason=number-already-archived"),
        ("2026-09-03 08:52:15", "INFO", 'account=portal action=notify to=brightdesk text="Invoice BD-0318 is already archived. The new file was not stored."'),
        ("2026-09-03 08:53:31", "INFO", "account=brightdesk action=logout"),
        ("2026-09-04 09:18:47", "INFO", "account=tamarind action=login result=ok"),
        ("2026-09-04 09:21:05", "INFO", upload("tamarind", "TR-1141.pdf", bus[2], "archived")),
        ("2026-09-04 09:22:30", "INFO", "account=tamarind action=logout"),
        ("2026-09-07 09:12:05", "INFO", "account=finance action=login result=ok"),
        ("2026-09-07 09:15:28", "INFO", "account=finance action=export file=BD-0318.pdf target=Finance/Invoices result=ok"),
        ("2026-09-07 09:31:49", "INFO", "account=finance action=logout"),
    ]
    portal = "".join(f"{iso(at(when, WAT))} {level} {text}\n" for when, level, text in log).encode()
    line = lambda when: f"L{next(i for i, item in enumerate(log, 1) if item[0] == when)}"  # noqa: E731

    form = "\n".join([
        "CUSTODY FORM 07 (typed from the paper form, which was filled in by hand)",
        "Item: EV-002, copy of the files on one USB stick",
        "Stick: white, 8 GB, label BRIGHTDESK, no printed serial number",
        "Received by: Tunde Bello, from Emeka Obi, school office, 2026-09-09 10:32 WAT",
        "Handed on: to Kelechi Eze for copying, 2026-09-09 10:44 WAT",
        "Copied by: Kelechi Eze, all files of the stick into supplier-stick.zip, 2026-09-09 10:52 WAT",
        f"Size of the copy: {len(stick_zip)} bytes",
        f"SHA-256 of the copy: {written}",
        "Stick returned: to Emeka Obi, 2026-09-09 11:05 WAT",
    ]) + "\n"

    # -- evidence ------------------------------------------------------------------------------
    common = dict(by="Kelechi Eze, IT support of the school", tool="7-Zip 24.09")
    school = case.evidence("school-finance-folder.zip", school_zip, type="folder-copy", description="Copy of the finance folder with the school's copy of the invoice and the table of payments.", source="File server of the school, folder Finance", device="SCHOOL-FS", method="Logical copy to ZIP", acquired=at("2026-09-09 11:20:00", WAT),
                           notes="ZIP times are local time (WAT, UTC+01:00) with two-second steps. The finance office works in this folder.", **common)
    supplier = case.evidence("supplier-stick.zip", stick_zip, type="folder-copy", description="Copy of the two files on the USB stick that the supplier handed over.", source="USB stick of Brightdesk School Supplies", device="USB stick, 8 GB, label BRIGHTDESK", method="Logical copy to ZIP", acquired=at("2026-09-09 10:52:00", WAT), recorded=written,
                             notes="ZIP times are local time (WAT, UTC+01:00) with two-second steps. The SHA-256 value comes from custody form 07 (EV-003). The supplier took the stick back.", **common)
    custody = case.evidence("custody-form-07.txt", form.encode(), type="custody-form", description="Custody form for the supplier's stick, typed from the paper form.", source="School office, form 07", device="Paper form", method="Typed copy", acquired=at("2026-09-09 11:40:00", WAT), notes="Times on the form are WAT.", by=common["by"], tool="Text editor")
    archive = case.evidence("archive-hashes.csv", listing.getvalue().encode(), type="hash-inventory", description="List of the document archive: one row per document that came in through the portal.", source="Document archive of the school", device="SCHOOL-ARCHIVE", method="File export", acquired=at("2026-09-09 11:31:00", WAT), by=common["by"], tool="Export function of the archive",
                            notes="The archive calculates the SHA-256 value when a document arrives and does not change a row later. Times are UTC.")
    uploads = case.evidence("supplier-portal.log", portal, type="application-log", description="Log of the supplier portal from 11 August 2026 to the time of the export.", source="Supplier portal of the school", device="SCHOOL-PORTAL", method="File export", acquired=at("2026-09-09 11:38:00", WAT), by=common["by"], tool="Export function of the portal", notes="Times are UTC. The log names the portal account, not the person who used it.")
    model = case.evidence("invoice-template.docx", template, type="document", description="Invoice template of the supplier.", source="Email from Brightdesk School Supplies, sent at the request of the school", device="Mailbox of the school office", method="Attachment saved", acquired=at("2026-09-10 09:12:00", WAT), by=common["by"], tool="Mail program", notes="The supplier chose and sent this file. The computer of the supplier was not examined.")
    for ref in (school, supplier):
        case.clock(ref, 60, note="ZIP entries carry local time (West Africa Time, UTC+01:00), with two-second steps.")
    case.handover(at("2026-09-09 10:32:00", WAT), "received", supplier, "Emeka Obi, Brightdesk", to="Tunde Bello, school office", purpose="Supplier's copy of the invoice on a USB stick")
    case.handover(at("2026-09-09 10:44:00", WAT), "transferred", supplier, "Tunde Bello, school office", to="Kelechi Eze, IT support", purpose="Copying")
    case.handover(at("2026-09-09 10:52:00", WAT), "copied", supplier, "Kelechi Eze, IT support", purpose="All files into supplier-stick.zip, SHA-256 written on form 07")
    case.handover(at("2026-09-09 11:05:00", WAT), "returned", supplier, "Kelechi Eze, IT support", to="Emeka Obi, Brightdesk", purpose="The supplier needs the stick")
    for ref, when in ((school, "11:20:00"), (archive, "11:31:00"), (uploads, "11:38:00"), (custody, "11:40:00")):
        case.handover(at(f"2026-09-09 {when}", WAT), "collected", ref, "Kelechi Eze, IT support", purpose="Examination for the board")
    case.handover(at("2026-09-10 09:12:00", WAT), "received", model, "Emeka Obi, Brightdesk", to="Kelechi Eze, IT support", purpose="Template sent by email")

    # -- questions and tasks -------------------------------------------------------------------
    case.question("Which of the two copies is the invoice that arrived in August?", "What exactly is different, and what is the earliest record of the changed version?", "Are the six items in the state in which they were collected?", "What can the evidence say about the correct account number and about the person who made the change?")
    ours, theirs = f"{school}:/Finance/Invoices/BD-0318.pdf", f"{supplier}:/Invoice-BD-0318.pdf"
    archive_row, first_upload, second_upload, export = f"{archive}#{row('BD-0318.pdf')}", f"{uploads}#{line('2026-08-18 10:05:33')}", f"{uploads}#{line('2026-09-03 08:52:14')}", f"{uploads}#{line('2026-09-07 09:15:28')}"
    notice, seen = f"{uploads}#{line('2026-09-03 08:52:15')}", at("2026-09-03 08:52:14", WAT)
    number = NEW.split(",")[0]
    log_row = lambda ref: ("records.open", {"ref": uploads}, ["rows", f"id={ref.split('#')[1]}"])  # noqa: E731
    cell = lambda ref, *path: (log_row(ref)[0], log_row(ref)[1], [*log_row(ref)[2], *path])  # noqa: E731

    case.task("t-archive", "Which SHA-256 value did the archive record when the invoice BD-0318.pdf arrived?", panel="records", kind="hash", accept=sha(first), hint="Open the list of the archive (EV-004). The delivery note has a row of its own.", proof=("records.open", {"ref": archive}, ["rows", f"id={row('BD-0318.pdf')}", "cells", "sha256"]), why="This value names the content that came in on 18 August. Every copy can be compared with it.")
    case.task("t-equal", "Which copy of the invoice has exactly this content?", panel="hash", kind="choice", accept="school", options=[("school", "The copy in the school's finance folder (EV-001)"), ("supplier", "The copy on the supplier's stick (EV-002)"), ("both", "Both copies"), ("none", "Neither of them")], hint="Calculate the SHA-256 value of both PDF files and compare each one with the archive.", proof=("fs.hash", {"ref": ours}, ["sha256"]), equals=sha(first), why="Equal SHA-256 values mean equal content. The file names, folders and file times play no part in this comparison.")
    case.task("t-account", "Which account number does the supplier's copy show when a PDF program opens it?", panel="text", kind="text", accept=[number, NEW], hint="Read the supplier's PDF as text. When a file was changed by adding to its end, a program shows the last version of the page.", proof=("fs.find", {"ref": theirs, "query": number}, ["offsets", 0]), equals=second.index(number.encode()), why="The number stands only in the part that was added after the first version. The older number is still in the file before it.")
    case.task("t-versions", "How many saved versions does the supplier's PDF file contain?", panel="overview", kind="number", accept=2, hint="A PDF program can add changes to the end of a file. The information stored inside the file shows how often it was saved.", proof=("fs.stat", {"ref": theirs}, ["metadata", "label=Saved revisions", "value"]), equals="2", why="The marker %%EOF ends each saved version. Here it occurs twice: the August invoice and one later change.")
    case.task("t-first", "When did a system of the school record the changed version for the first time? Answer in UTC.", panel="records", kind="time", accept=seen, tolerance=1, hint="Search the portal log for the SHA-256 value of the supplier's copy.", proof=cell(second_upload, "utc"), why="The hash in this line equals the hash of the supplier's copy. The version existed at this moment at the latest. The line does not show when it was made.")
    case.task("t-portal", "What did the portal do with this file?", panel="records", kind="choice", accept="refused", options=[("replaced", "It replaced the archived invoice."), ("second", "It stored the file next to the archived invoice."), ("refused", "It refused the file and told only the supplier's account."), ("school", "It refused the file and informed the finance office.")], hint="Read the line of the upload and the line after it.", proof=cell(second_upload, "cells", "result"), why="The invoice number was already archived. The message went to the account brightdesk, so the log shows no notice to the school.")
    case.task("t-digits", "In how many of its 64 digits does the recorded SHA-256 value of EV-002 differ from the calculated one?", panel="register", kind="number", accept=2, hint="Verify EV-002 in the evidence register and compare the two values digit by digit.", proof=("evidence.verify", {"ref": supplier}, ["recorded"]), equals=written,
              why=f"Digits {spot + 1} and {spot + 2} have changed places. When content changes, nearly all digits of the value change. Two neighbouring digits in the wrong order fit a person who copied the value by hand.")
    case.prove("calculated value of EV-002", ("evidence.verify", {"ref": supplier}, ["sha256"]), digest)
    case.prove("supplier's copy has other content", ("fs.hash", {"ref": theirs}, ["sha256"]), sha(second))
    case.prove("second upload is the supplier's copy", cell(second_upload, "cells", "sha256"), sha(second))
    case.prove("first upload is the archived invoice", cell(first_upload, "cells", "sha256"), sha(first))
    case.prove("message goes to the supplier's account", cell(notice, "cells", "to"), "brightdesk")
    case.prove("same total in the first version", ("fs.find", {"ref": theirs, "query": "Total: 2,640,000 NGN"}, ["offsets", 0]), first.index(b"Total: 2,640,000 NGN"))
    case.prove("same total in the added version", ("fs.find", {"ref": theirs, "query": "Total: 2,640,000 NGN"}, ["offsets", 1]), second.rindex(b"Total: 2,640,000 NGN"))
    case.prove("old account stays in the file", ("fs.find", {"ref": theirs, "query": OLD.split(",")[0]}, ["offsets", 0]), first.index(OLD.split(",")[0].encode()))
    case.prove("dates inside both files are equal", ("fs.stat", {"ref": theirs}, ["metadata", "label=Modified", "value"]), "D:20260818094107+01'00'")
    case.prove("dates inside the school's copy", ("fs.stat", {"ref": ours}, ["metadata", "label=Modified", "value"]), "D:20260818094107+01'00'")
    case.prove("author in the supplier's copy", ("fs.stat", {"ref": theirs}, ["metadata", "label=Author", "value"]), "Emeka Obi")
    case.prove("size on the form is the size of the copy", ("records.open", {"ref": custody, "query": "Size"}, ["rows", 0, "cells", "message"]), f"Size of the copy: {len(stick_zip)} bytes")
    case.prove("template names the new account", ("fs.text", {"ref": model}, ["text"]), "\n".join(["Brightdesk School Supplies: invoice template", "Invoice number: BD-....   Date: ....", "Customer: ....", "Please pay within 14 days to this account:", NEW, "Use this account for all invoices from 1 September 2026."]))
    case.prove("template saved on 2 September", ("fs.stat", {"ref": model}, ["metadata", "label=Modified", "value"]), at("2026-09-02 10:58:22", WAT))
    case.prove("delivery note equals the archive", ("fs.hash", {"ref": f"{supplier}:/Delivery-note-0318.pdf"}, ["sha256"]), sha(delivery))

    # -- claims --------------------------------------------------------------------------------
    case.claim("c-august", "The school's copy is the invoice that the supplier's account uploaded on 18 August.", "confirmed", [ours, archive_row, first_upload], why="The SHA-256 value of the school's copy equals the value in the archive list and in the portal log of 18 August.")
    case.claim("c-only", "The two copies differ only in the payment account. Goods, amounts and invoice date are the same.", "confirmed", [ours, theirs], why="The supplier's file holds the complete August invoice and one added version of the page. Only the line with the account is different.")
    case.claim("c-date", "The school changed the invoice, because its file has the newer date.", "contradicted", [ours, archive_row, export], why="The content is unchanged since 18 August. The newer file time comes from the export on 7 September, which wrote a new copy into the folder.")
    case.claim("c-stick", "The supplier's copy of the invoice was changed after the stick was handed over.", "contradicted", [theirs, second_upload, custody, supplier], why="The portal had recorded the same SHA-256 value on 3 September, six days before the handover. The difference in the recorded value of EV-002 is a writing error on the form.")
    case.claim("c-side", "The new account number came from the supplier's side.", "supported", [second_upload, model, theirs], why="The changed version came through the portal account of the supplier, and the supplier's template shows the same number. An account and a template do not exclude another person with access to them.")
    case.claim("c-right", "The account number on the archived invoice is the correct one, because the hash values match.", "inconclusive", [archive_row, ours, model], why="Equal hash values show equal content. They do not show which account belongs to the supplier. The bank and the contract can answer that.")
    case.claim("c-person", "Emeka Obi changed the invoice, because the file names Emeka Obi as its author.", "inconclusive", [theirs, second_upload], why="The author field was written by the program when the first version was made, and anybody can edit it. The log names an account. Neither identifies the person who made the change.")

    # -- key evidence and reference timeline ---------------------------------------------------
    case.key(archive_row, "Archive list: row of the invoice", "Gives the SHA-256 value of the invoice as it arrived.", also=[first_upload])
    case.key(ours, "The school's copy of the invoice", "Has the archived content in spite of its newer file time.")
    case.key(theirs, "The supplier's copy of the invoice", "Contains the August invoice and an added version with another account.")
    case.key(second_upload, "Portal log: refused upload", "Earliest record of the changed version, with its SHA-256 value.", also=[notice])
    case.key(custody, "Custody form 07", "Explains where the wrong hash value of EV-002 comes from.", also=[supplier])
    case.acceptable(model, export, first_upload, f"{uploads}#{line('2026-09-01 13:52:16')}", f"{uploads}#{line('2026-09-03 08:49:40')}", f"{uploads}#{line('2026-09-03 08:53:31')}", f"{uploads}#{line('2026-08-18 10:02:10')}", f"{uploads}#{line('2026-08-18 10:06:02')}", f"{supplier}:/Delivery-note-0318.pdf", f"{archive}#{row('BD-0318-delivery.pdf')}",
                    f"{uploads}#{line('2026-08-20 13:02:11')}", f"{school}:/Finance/payments-2026.csv", f"{school}:/Finance/Invoices/BD-0297.pdf", f"{archive}#{row('BD-0297.pdf')}", school, archive)
    case.event(first_upload, at("2026-08-18 10:05:33", WAT), "Invoice uploaded and archived", why="The archive list has the same document eight seconds later.", also=[archive_row], tolerance=10)
    case.event(theirs, at("2026-09-02 11:26:48", WAT), "File time of the supplier's copy", why="The time comes from the supplier's stick. It can be set, so it supports a date and does not prove it.", tolerance=2)
    case.event(second_upload, seen, "Changed version uploaded and refused", also=[notice])
    case.event(export, at("2026-09-07 09:15:28", WAT), "Archived invoice exported to the finance folder", why="The ZIP entry of the school's copy shows the same moment two seconds later.", also=[ours], tolerance=5)
    case.procedure("Copies compared by hash", ["fs.hash", "fs.hashAll"])
    case.procedure("Stored information of the supplier's copy read", ["fs.stat"], theirs)
    case.procedure("Content of the supplier's copy read", ["fs.text", "fs.read", "fs.find", "fs.strings"], theirs)
    case.procedure("Portal log examined", ["records.open"], uploads)
    case.procedure("Sources merged on one timeline", ["timeline.collect"])

    case.objective("Identify the August invoice by its content, not by its name or date", ["t-archive", "t-equal", "c-august", "c-date"])
    case.objective("Describe what differs and find the earliest record of the change", ["t-account", "t-versions", "t-first", "t-portal", "c-only"])
    case.objective("Record a hash mismatch as an exception and judge its effect", ["t-digits", "c-stick"])
    case.objective("Keep equal content apart from correct content, and an account apart from a person", ["c-side", "c-right", "c-person"])
    case.guide("Verify all six items", "Calculate the SHA-256 value of every item and compare it with the acquisition record. Then make working copies.", "register")
    case.guide("Write down every difference", "When a value differs, state it as an exception: expected value, calculated value, what you checked, and the effect on your work. Keep the item.", "register")
    case.guide("Set the clocks", "Two items carry local time without a zone. Their notes name the zone.", "register")
    case.guide("Compare the invoices by content", "Use the archive list as the reference and compare both copies of the invoice with it.", "hash", archive)
    case.guide("Describe the difference", "Read the stored information and the text of both invoices. List what is equal and what is not.", "overview", theirs)
    case.guide("Order the events", "Put the uploads, the file times and the export on one timeline in UTC.", "timeline")
    case.guide("Write the limits", "Decide what the records say about the account number and about persons, and what other records could answer.", "report")
    case.hint("A file time describes one copy of a file. A SHA-256 value describes the content.", "A changed file gives a completely different SHA-256 value. Look at how two values differ, not only whether they differ.", "The portal recorded a SHA-256 value for each upload. This is a second source that does not depend on the custody form.")
    case.reflect(
        limitations=["The archive shows what arrived on 18 August. It does not show which account the two sides had agreed on.", "The stick went back to the supplier, so its copy cannot be compared with the stick again.", "File times and the information inside a PDF can be edited. The time of 2 September rests on data from the supplier.", "The portal log names the account brightdesk and not the person who used it."],
        alternatives=["The supplier may have moved to another bank and put the new number on an old invoice without telling the school.", "Another person with access to the supplier's computer and portal account may have made the change."],
        lesson="The newer file was the unchanged one, and the item with the wrong hash value was still useful. A hash compares content. It does not tell you who is right.",
        explanation="The school's copy equals the invoice that was uploaded and archived on 18 August. Its newer file time comes from an export on 7 September. The supplier's copy holds the same invoice plus one added version with the account TEST-9026-1158-BD. The portal recorded this version for the first time on 3 September at 07:52:14 UTC and refused it, two days after the school had paid. The recorded SHA-256 value of EV-002 has two digits in the wrong order. This is a writing error on the form, and the portal log confirms the content of the invoice without it. The evidence does not decide which account belongs to the supplier, or who changed the file.")
    return case
