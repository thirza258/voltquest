"""LAB-10 Two Messages, One Name (intermediate): the exercise of DF-208 about headers, parts and signatures.

Event table (UTC). The school works in UTC+08:00:

    2026-06-08 00:40:09  message 1: Ines Calloway to the office, through the school's own servers
    2026-06-08 03:05:12  message 2: a newsletter that Cloudletter sends for a music shop; its domains differ for a harmless reason
    2026-06-09 02:12:40  message 3: a parent asks to move a lesson
    2026-06-09 07:48:22  message 4: Ines Calloway about rooms
    2026-06-10 02:20:11  message 5: the concert hall writes to the old address, the provider Hostbridge forwards it
    2026-06-10 02:20:26  mx1 accepts message 5; SPF fails for the address of the forwarder, DKIM and DMARC pass.
                         The clock of Hostbridge is ahead (02:22:03), so one difference in the chain is -97 seconds
    2026-06-10 08:30:17  message 6: the piano tuner confirms a date
    2026-06-11 01:26:31  message A: Ines Calloway sends the concert programme, signed by the school's server
    2026-06-11 06:12:44  message B: mx1 accepts it from Cloudletter (203.0.113.66). The From field is the one of message A.
                         Its lowest Received field and its second Authentication-Results field were already in the
                         message when it arrived; the attachment staff-form.pdf is a ZIP archive
    2026-06-12 02:20     the school's administrator saves the DNS records
"""

import hashlib
import re

from ..lib.case import Case
from ..lib.clock import UTC, at, later, zone
from ..lib.documents import make_zip, pdf
from ..lib.mail import address, date, dkim_record, dkim_sign, mbox, message, multipart, part, prepend, received

DF208 = "email-forensics"
LOCAL = zone("+08:00")
SCHOOL, OLD, SERVICE, HALL = "larkfield-music.example", "larkfield-school.example", "cloudletter.example", "quillon-hall.example"


def long_id(label: str, moment) -> str:
    """A long queue id as Postfix writes it: seconds and microseconds of the moment, "z", inode number."""
    def digits(value: int, base: int, width: int = 1) -> str:
        text = ""
        while value or len(text) < width:
            value, rest = divmod(value, base)
            text = "0123456789BCDFGHJKLMNPQRSTVWXYZbcdfghjklmnpqrstvwxyz"[rest] + text
        return text
    number = int(short_id(label), 16)
    return f"{digits(int(moment.timestamp()), 52, 6)}{digits(number % 1_000_000, 52, 4)}z{digits(200_000 + number % 90_000, 51)}"


def short_id(label: str) -> str:
    return hashlib.sha256(f"lab-mail:{label}".encode()).hexdigest()[:10].upper()


def field(raw: bytes, name: str, text: str = "") -> str:
    """``header/<n>`` of the only header field with this name that contains the text."""
    rows = re.split(r"\r\n(?![ \t])", raw.split(b"\r\n\r\n", 1)[0].decode())
    found = [n for n, row in enumerate(rows, 1) if row.lower().startswith(f"{name.lower()}:") and text in row]
    assert len(found) == 1, (name, text, found)
    return f"header/{found[0]}"


def build() -> Case:
    case = Case(
        "lab-mail", code="LAB-10", kind="lab", level="intermediate", title="Two Messages, One Name", minutes=35,
        summary="A music school received two messages with the same sender on one day. Practise reading routes, MIME parts, check results and signatures in the source of each message.",
        organization="Larkfield Music School (fictional)", role="You assist the examiner. The school has authorised the examination of these four items in writing.",
        scenario=[
            "On Thursday 11 June 2026 the office manager, Tomas Reyl, received two messages with the sender Ines Calloway, who is the head of the school. The first one brings a concert programme. The second one asks for the bank account numbers of all staff. Tomas has answered neither of them and wants to know where each message came from.",
            "The school runs three mail servers, and all of them write local time (UTC+08:00). The server mx1 accepts mail from outside, mail accepts mail from the computers of the staff, and store keeps the mailboxes. The old domain larkfield-school.example is still in use: the provider Hostbridge forwards its mail to the new address. The inbox also holds a newsletter that a music shop sends through the mailing service Cloudletter (cloudletter.example).",
        ],
        tools=["python", "shell", "cyberchef"], domains=["network"],
    )
    ines, office, booking = f"ines.calloway@{SCHOOL}", f"office@{SCHOOL}", f"booking@{HALL}"
    names = {ines: "Ines Calloway", office: "Tomas Reyl, office"}
    signed_fields = ("From", "Reply-To", "To", "Subject", "Date", "Message-ID", "MIME-Version", "Content-Type")
    sha = lambda data: hashlib.sha256(data).hexdigest()  # noqa: E731

    # -- building blocks -----------------------------------------------------------------------
    def to_store(raw: bytes, *, sender: str, server: str, ip: str, when, label: str, checks: str, hop: str) -> bytes:
        """What the servers of the school add: the accepting server its result and its Received field, then store on top."""
        return prepend(raw, ("Return-Path", f"<{sender}>"),
                       ("Received", received(helo=f"{server}.{SCHOOL}", ip=ip, by=f"store.{SCHOOL}", with_="LMTP", id=short_id(f"{label}-store"), for_=office, time=later(when, seconds=1), tz=LOCAL)),
                       ("Authentication-Results", f"{server}.{SCHOOL};\r\n\t" + ";\r\n\t".join(checks.split("; "))), ("Received", hop))

    def from_outside(raw: bytes, *, sender: str, helo: str, ip: str, when, label: str, checks: str) -> bytes:
        return to_store(raw, sender=sender, server="mx1", ip="10.30.0.5", when=when, label=label, checks=checks,
                        hop=received(helo=helo, rdns=helo, ip=ip, by=f"mx1.{SCHOOL}", id=long_id(label, when), for_=office, time=when, tz=LOCAL))

    def from_ines(subject: str, root, written, label: str) -> bytes:
        """A message of the head of the school: laptop, submission server with login, mailbox server."""
        raw = message([("From", address(names[ines], ines)), ("To", address(names[office], office)), ("Subject", subject), ("Date", date(written, LOCAL)), ("Message-ID", f"<{written:%Y%m%d.%H%M%S}.ic@{SCHOOL}>"), ("User-Agent", "Mailwright 7.2")], root)
        accepted = later(written, seconds=3)
        return to_store(dkim_sign(raw, domain=SCHOOL, selector="lm2026", time=accepted, headers=signed_fields), sender=ines, server="mail", ip="10.30.0.6", when=accepted, label=label, checks="auth=pass smtp.auth=ines.calloway",
                        hop=received(helo="IC-LAPTOP", ip="10.30.4.17", by=f"mail.{SCHOOL}", with_="ESMTPSA", id=long_id(label, accepted), time=accepted, tz=LOCAL))

    def from_service(heads: list, root, written, *, bounce: str, label: str, dmarc: str, invented: tuple = ()) -> bytes:
        """A message that a customer of the mailing service sends. ``invented`` fields come from the customer."""
        raw = message([*invented, *heads, ("Date", date(written, UTC)), ("Message-ID", f"<{written:%Y%m%d%H%M%S}.{short_id(label)[:4]}@app2.{SERVICE}>"), ("X-Mailer", "Cloudletter 5")], root)
        signed = dkim_sign(raw, domain=SERVICE, selector="c2026", time=later(written, seconds=8), headers=signed_fields)
        return from_outside(signed, sender=f"{bounce}@mail.{SERVICE}", helo=f"out4.{SERVICE}", ip="203.0.113.66", when=later(written, seconds=13), label=label,
                            checks=f"spf=pass (sender IP is 203.0.113.66) smtp.mailfrom=mail.{SERVICE}; dkim=pass header.d={SERVICE} header.s=c2026; {dmarc}")

    # -- the mailbox ---------------------------------------------------------------------------
    key_room = from_ines("Key for room 4", part("text/plain", "Dear Tomas,\n\nthe key for room 4 is in my desk today. Please give it to the violin class at three.\n\nInes\n"), at("2026-06-08 08:40:09", LOCAL), "room-4")
    news_written = at("2026-06-08 03:05:12")
    newsletter = from_service([("From", address("Sheet Music Weekly", "news@sheetmusic-weekly.example")), ("To", office), ("Subject", "New piano duets for the summer"), ("List-Unsubscribe", f"<https://{SERVICE}/leave/2090>")],
                              part("text/plain", "New this week: twelve easy piano duets and a set of summer songs for choirs.\n\nYou receive this newsletter because your school ordered from us.\n"), news_written, bounce="bounce-2090", label="newsletter", dmarc="dmarc=none header.from=sheetmusic-weekly.example")
    parent_written = at("2026-06-09 02:12:40")
    parent = "dana.okuda@freemail.example"
    lesson = from_outside(dkim_sign(message([("From", address("Dana Okuda", parent)), ("To", office), ("Subject", "Piano lesson on Thursday"), ("Date", date(parent_written, LOCAL)), ("Message-ID", "<9b61d0f2@freemail.example>")], part("text/plain", "Good morning,\n\ncan we move the lesson on Thursday to 17:00? Thank you.\n\nDana Okuda\n")), domain="freemail.example", selector="fm3", time=later(parent_written, seconds=1), headers=signed_fields),
                          sender=parent, helo="mx-out2.freemail.example", ip="198.51.100.72", when=later(parent_written, seconds=4), label="parent", checks="spf=pass (sender IP is 198.51.100.72) smtp.mailfrom=freemail.example; dkim=pass header.d=freemail.example header.s=fm3; dmarc=pass (p=none) header.from=freemail.example")
    rooms = from_ines("Rooms on Friday", part("text/plain", "Dear Tomas,\n\nrooms 2 and 5 are free on Friday afternoon. The choir can use both.\n\nInes\n"), at("2026-06-09 15:48:22", LOCAL), "rooms")

    # Message 5 goes from the concert hall to the old address of the school. The forwarder keeps the envelope sender.
    asked = at("2026-06-10 10:20:11", LOCAL)
    ahead, reached = at("2026-06-10 02:22:03"), later(asked, seconds=15)
    raw = message([("From", address("Quillon Hall, bookings", booking)), ("To", f"office@{OLD}"), ("Subject", "Your booking for 27 June"), ("Date", date(asked, LOCAL)), ("Message-ID", f"<bk-2026-0611@{HALL}>")],
                  part("text/plain", "Dear Larkfield team,\n\nthe hall is reserved for your summer concert on Saturday 27 June. The doors open at 16:00. Please send us the programme by 19 June.\n\nQuillon Hall, bookings\n"))
    signed = dkim_sign(raw, domain=HALL, selector="qh1", time=later(asked, seconds=3), headers=signed_fields)
    sent = prepend(signed, ("Received", received(helo="BOOKING-PC", ip="10.9.0.21", by=f"smtp.{HALL}", with_="ESMTPSA", id=short_id("hall"), time=later(asked, seconds=3), tz=LOCAL)))
    passed_on = prepend(sent, ("Authentication-Results", f"in1.hostbridge.example;\r\n\tspf=pass (sender IP is 192.0.2.130) smtp.mailfrom={HALL};\r\n\tdkim=pass header.d={HALL} header.s=qh1"),
                        ("Received", received(helo=f"smtp.{HALL}", rdns=f"smtp.{HALL}", ip="192.0.2.130", by="in1.hostbridge.example", id=short_id("forwarder"), for_=f"office@{OLD}", time=ahead, tz=UTC)))
    forwarded = from_outside(passed_on, sender=booking, helo="out3.hostbridge.example", ip="198.51.100.140", when=reached, label="hall", checks=f"spf=fail (sender IP is 198.51.100.140) smtp.mailfrom={HALL}; dkim=pass header.d={HALL} header.s=qh1; dmarc=pass (p=quarantine) header.from={HALL}")

    tuned = at("2026-06-10 16:30:17", LOCAL)
    tuner = "service@rowan-pianos.example"
    tuning = from_outside(message([("From", address("Rowan Piano Service", tuner)), ("To", office), ("Subject", "Tuning on 19 June"), ("Date", date(tuned, LOCAL)), ("Message-ID", "<t-3381@rowan-pianos.example>")], part("text/plain", "Dear Tomas Reyl,\n\nwe will tune the three pianos on Friday 19 June between 8:00 and 11:00.\n\nRowan Piano Service\n")),
                          sender=tuner, helo="mail.rowan-pianos.example", ip="198.51.100.33", when=later(tuned, seconds=5), label="tuner", checks="spf=pass (sender IP is 198.51.100.33) smtp.mailfrom=rowan-pianos.example; dkim=none; dmarc=none header.from=rowan-pianos.example")

    inbox = [(ines, at("2026-06-08 08:40:13", LOCAL), key_room), (f"bounce-2090@mail.{SERVICE}", later(news_written, seconds=14), newsletter), (parent, later(parent_written, seconds=5), lesson),
             (ines, at("2026-06-09 15:48:26", LOCAL), rooms), (booking, later(reached, seconds=1), forwarded), (tuner, later(tuned, seconds=6), tuning)]

    # -- messages A and B ----------------------------------------------------------------------
    written_a = at("2026-06-11 09:26:31", LOCAL)
    programme = pdf(["Larkfield Music School", "Summer concert, Saturday 27 June 2026, 17:00", "Quillon Hall", "", "1. Choir: three songs for summer", "2. Violin class: two dances", "3. Piano duets"], title="Summer concert programme", author="Ines Calloway", producer="ScoreDesk 4", created=at("2026-06-11 09:21:44", LOCAL), tz=LOCAL)
    message_a = from_ines("Programme for the summer concert", multipart("mixed", [part("text/plain", "Dear Tomas,\n\nhere is the programme for the summer concert. Please print 120 copies by Friday next week and send one to Quillon Hall.\n\nThank you\nInes\n"), part("application/pdf", programme, name="summer-concert-programme.pdf")], "=_a7d1"), written_a, "message-a")

    written_b = at("2026-06-11 06:12:31")
    accepted_b = later(written_b, seconds=13)
    form = make_zip([("staff-form.csv", b"name,role,bank,account number\r\n,,,\r\n"), ("read-me.txt", b"Fill in one line for each member of staff and send the file back.\r\n")], times={"staff-form.csv": (2026, 6, 11, 5, 51, 20), "read-me.txt": (2026, 6, 11, 5, 52, 4)})
    invented = (("Authentication-Results", f"inbound.trusted-mail.example;\r\n\tspf=pass smtp.mailfrom={SCHOOL};\r\n\tdkim=pass;\r\n\tdmarc=pass header.from={SCHOOL}"),
                ("Received", received(helo="HEAD-OFFICE-PC", ip="192.168.1.20", by=f"mail.{SCHOOL}", with_="ESMTPSA", id="7F21A0", time=later(written_b, seconds=2), tz=UTC)))
    message_b = from_service([("From", address(names[ines], ines)), ("Reply-To", "ines.calloway@larkfield-office.example"), ("To", address(names[office], office)), ("Subject", "Staff list for the insurance")],
                             multipart("mixed", [part("text/plain", "Dear Tomas,\n\nthe insurance company needs a list of all staff with their bank account numbers by tomorrow. Please fill in the attached form and send it back to me. I am in meetings all day and cannot take calls.\n\nInes\n"), part("application/pdf", form, name="staff-form.pdf")], "=_c5e0"),
                             written_b, bounce="bounce-4471", label="message-b", dmarc=f"dmarc=fail (p=none) header.from={SCHOOL}", invented=invented)

    def txt(name: str, value: str) -> str:
        """One TXT record as dig prints it: strings of at most 255 characters on one line."""
        return f"{name}. 3600 IN TXT " + " ".join(f'"{value[i:i + 250]}"' for i in range(0, len(value), 250))

    records = ["; TXT records of the school, the mailing service, the concert hall and a mail provider, saved with dig on 2026-06-12, 10:20 UTC+08:00",
               txt(SCHOOL, "v=spf1 ip4:192.0.2.17 -all"), txt(f"lm2026._domainkey.{SCHOOL}", dkim_record(f"lm2026.{SCHOOL}")), txt(f"_dmarc.{SCHOOL}", "v=DMARC1; p=none"),
               txt(f"mail.{SERVICE}", "v=spf1 ip4:203.0.113.64/28 -all"), txt(f"c2026._domainkey.{SERVICE}", dkim_record(f"c2026.{SERVICE}")),
               txt(HALL, "v=spf1 ip4:192.0.2.130 -all"), txt(f"qh1._domainkey.{HALL}", dkim_record(f"qh1.{HALL}")), txt(f"_dmarc.{HALL}", "v=DMARC1; p=quarantine"),
               txt("freemail.example", "v=spf1 ip4:198.51.100.64/27 -all"), txt("fm3._domainkey.freemail.example", dkim_record("fm3.freemail.example")), txt("_dmarc.freemail.example", "v=DMARC1; p=none")]
    record = lambda name: f"L{next(n for n, row in enumerate(records, 1) if row.startswith(f'{name}. '))}"  # noqa: E731

    # -- evidence ------------------------------------------------------------------------------
    common = dict(by="Joanna Estrada, IT administrator", tool="Export function of the mailbox server")
    device = f"store.{SCHOOL}"
    box = case.evidence("office-inbox.mbox", mbox(inbox), type="mailbox-export", description="Export of the office inbox, 8 to 10 June 2026.", source=f"Mailbox {office}, folder Inbox", device=device, method="Folder export in mbox format", acquired=at("2026-06-12 09:40:00", LOCAL), notes="Six messages. The two messages of 11 June were saved as single files.", **common)
    first = case.evidence("message-a.eml", message_a, type="email-message", description="Message A: Programme for the summer concert, 11 June 2026.", source=f"Mailbox {office}, folder Inbox", device=device, method="Message saved with its complete header", acquired=at("2026-06-12 09:46:00", LOCAL), notes="Saved from the server as source text.", **common)
    second = case.evidence("message-b.eml", message_b, type="email-message", description="Message B: Staff list for the insurance, 11 June 2026.", source=f"Mailbox {office}, folder Inbox", device=device, method="Message saved with its complete header", acquired=at("2026-06-12 09:47:00", LOCAL), notes="Saved from the server as source text.", **common)
    dns = case.evidence("dns-txt-2026-06-12.txt", ("\n".join(records) + "\n").encode(), type="dns-records", description="TXT records for SPF, DKIM and DMARC of all domains that signed a message in the evidence.", source="Public DNS", device="Workstation of the IT administrator", method="DNS queries, answers saved as text", acquired=at("2026-06-12 10:20:00", LOCAL), notes="Owners can change or remove such records at any time.", by=common["by"], tool="dig 9.18")
    for ref, when in ((box, "09:40:00"), (first, "09:46:00"), (second, "09:47:00"), (dns, "10:20:00")):
        case.handover(at(f"2026-06-12 {when}", LOCAL), "collected", ref, "Joanna Estrada", purpose="Preserve the messages as source text")
    case.handover(at("2026-06-12 11:05:00", LOCAL), "transferred", ", ".join((box, first, second, dns)), "Joanna Estrada", to="Examination team", purpose="Examination for the head of the school")

    hall = f"{box}:/message-0005.eml"
    form_ref = f"{second}:/attachments/staff-form.pdf"
    lowest = f"{second}#{field(message_b, 'Received', 'HEAD-OFFICE-PC')}"
    border = f"{second}#{field(message_b, 'Received', '203.0.113.66')}"
    mx1 = f"server=mx1.{SCHOOL}"
    read = lambda ref, *path: ("mail.message", {"ref": ref}, list(path))  # noqa: E731
    check = lambda ref, *path: read(ref, "authentication", mx1, "results", *path)  # noqa: E731
    signature = lambda ref, *path: ("mail.dkim", {"ref": ref, "recordRef": dns}, [0, *path])  # noqa: E731
    copy = lambda n: f"{box}:/message-{n:04d}.eml"  # noqa: E731

    case.question("Which way did each of the two messages take to the mailbox?", "Which header fields were written by servers of the school, and which ones could the sender choose?", "Why did a check fail for the genuine message from the concert hall?", "What do the signatures of message A and message B show?")

    # -- DF-208 --------------------------------------------------------------------------------
    case.exercise(DF208, "Records and claims in an email header", "Read two messages with the same sender: rebuild their routes in UTC, decode their parts and decide what the check results and signatures prove.",
                  expected="Message A went from a laptop through the school's own servers, and a key of the school signed it. Message B came to mx1 from 203.0.113.66, a server of the mailing service, whose key signed it. Its lowest Received field and its second Authentication-Results field are claims of the sender. SPF failed for the concert hall because Hostbridge forwarded the message, and the clock of Hostbridge was at least 97 seconds ahead of mx1. The file staff-form.pdf is a ZIP archive.",
                  reflection="You can name the server, the domain and the key behind message B. You cannot name the person, because the evidence does not show which customer of the mailing service sent it. Which record would you ask the service for, and which values from the header would help it to find the right entry?",
                  local=[Case.command("shell", "grep -n -i -A 2 '^received:' evidence/EV-003/message-b.eml", "Shows every Received field with its next two lines. Read the result from the bottom to the top.", tested="BSD grep 2.6.0 (macOS)"),
                         Case.command("powershell", r"Select-String -Path evidence\EV-003\message-b.eml -Pattern '^Received:' -Context 0,2", "The same search in PowerShell."),
                         Case.command("python", """python3 -c 'import email, hashlib, sys; [print(p.get_content_type(), p.get_filename(), len(d), d[:4].hex(" "), hashlib.sha256(d).hexdigest()) for p in email.message_from_binary_file(open(sys.argv[1], "rb")).walk() if (d := p.get_payload(decode=True)) is not None]' evidence/EV-003/message-b.eml""", "Lists each part with its declared type, name, decoded size, first four bytes and SHA-256.", tested="Python 3.12.16"),
                         Case.command("python", """python3 -c 'import dkim, re, sys; zone = open(sys.argv[1]).read().splitlines(); key = lambda name, timeout=5: "".join(re.findall("\\"([^\\"]*)\\"", next(row for row in zone if row.startswith(name.decode().rstrip(".") + ". ")))).encode(); [print(path, dkim.verify(open(path, "rb").read(), dnsfunc=key)) for path in sys.argv[2:]]' evidence/EV-004/dns-txt-2026-06-12.txt evidence/EV-002/message-a.eml evidence/EV-003/message-b.eml""", "Checks both signatures with the saved keys and without a network connection. Needs the package dkimpy.", tested="dkimpy 1.1.8, Python 3.12.16"),
                         Case.command("cyberchef", "From Base64, then Detect File Type", "Paste only the Base64 lines of the attachment of message B, without the header of the part.")])
    case.guide("Preserve first", "In the evidence register, verify the SHA-256 of each item against the acquisition record and make working copies. Every panel reads the copies.", "register", group=DF208)
    case.guide("Separate the envelope from the header", "Open message A and message B. For each one write down From, Reply-To and Return-Path, and mark which of them the reader sees.", "message", second, group=DF208)
    case.guide("Find the border", "Read the Received fields of message B from the bottom to the top and convert each time to UTC. Then start at the top and go down to the last field that a server of the school wrote. Everything below it is a claim.", "message", second, group=DF208)
    case.guide("Compare with a genuine route", "Read the same fields in message A. Note how the server mail writes its identifier, its time and its check result, and compare this with the lowest fields of message B.", "message", first, group=DF208)
    case.guide("Explain a failed check", "Open the message from the concert hall in EV-001. Calculate the difference between neighbouring Received fields. Read the results of both servers that checked the message, and compare the addresses with the SPF record in EV-004.", "message", hall, group=DF208)
    case.guide("Decode the attachment", "Open the attachment from the list of parts in message B. Compare the declared type with the first bytes, look at its contents and hash the decoded file.", "overview", form_ref, group=DF208)
    case.guide("Check the signatures", "Copy the key records from EV-004 and check the signature of each message. Write down the signing domain and compare it with the From field.", "message", first, group=DF208)
    case.guide("Write down the limits", "Write one sentence about the origin of message B and one sentence about what the evidence leaves open.", "notes", group=DF208)

    case.action("208-preserve", "Verify the originals of all four items and make working copies.", panel="register", do=[{"type": kind, "ref": ref} for ref in (box, first, second, dns) for kind in ("verified", "copied")], group=DF208, hint="Both buttons are in the evidence register.", why="A message source changes easily when a program saves it again. The value shows that your copy is the exported file.")
    case.task("208-envelope", "For which domain did the school's server mx1 report an SPF pass in message B?", panel="message", kind="text", accept=f"mail.{SERVICE}", group=DF208, hint="Message B has two Authentication-Results fields. Each one begins with the name of the server that is said to have made the check. Then read the property next to the SPF result.",
              proof=check(second, "method=spf", "properties", "smtp.mailfrom"), why="SPF looks at the envelope sender, which is an address of the mailing service. The other field reports a pass for the school's domain, but it names a server that does not belong to the school, and the sender put it there.")
    case.task("208-border", "Which IP address handed message B over to the school's server mx1?", panel="message", kind="text", accept=["203.0.113.66", "[203.0.113.66]"], group=DF208, hint="The Route table lists the oldest entry first. Find the row that was received by mx1 and read the address, not the name that the sender announced.",
              proof=read(second, "route", f"by=mx1.{SCHOOL}", "ip"), why="The server of the school saw this address on the connection, so no statement of the sender is needed. The SPF record of the mailing service allows it.")
    case.action("208-claim", "One Received field of message B names a server of the school, but it was in the message before mx1 accepted it. Bookmark this field as relevant.", panel="message", do=[{"type": "bookmark", "ref": lowest}], group=DF208, hint="A server adds its field on top. Look below the field of mx1.", why="The real server mail would have delivered the message inside the school, as it did with message A. The field also has another type of identifier and another time zone than the fields of this server.")
    case.action("208-time", "Put the moment when mx1 accepted message B on the case timeline.", panel="timeline", do=[{"type": "event", "ref": border, "utc": accepted_b}], group=DF208, hint="Collect the events of EV-003 and choose the Received field that mx1 wrote. The time is local time with an offset.", why="14:12:44 +0800 is 06:12:44 UTC. This is the earliest time in the header that does not depend on the sender.")
    case.task("208-clock", "In the message from the concert hall, one Received field is earlier than the one before it on the route. By how many seconds?", panel="message", kind="number", accept=[97, -97], group=DF208, hint="Convert all times to UTC and calculate each difference from the bottom to the top.",
              proof=read(hall, "route", 2, "delaySeconds"), equals=-97, why="02:20:26 is 97 seconds before 02:22:03. The two clocks differed by at least this amount. The concert hall's server wrote 02:20:14, which fits mx1, so the clock of Hostbridge was probably ahead.")
    case.task("208-forwarded", "Why did SPF fail at mx1 for this message?", panel="message", kind="choice", accept="forwarder", options=[("forged", "Somebody forged the address of the concert hall."), ("missing", "The concert hall has not published an SPF record."), ("forwarder", "The provider of the old address forwarded the message, and its server is not in the SPF record of the concert hall."), ("changed", "The text was changed on the way.")], group=DF208,
              hint="Compare the connecting address at each server with the SPF record of the concert hall in EV-004.", proof=check(hall, "method=spf", "result"), equals="fail", why="The first provider saw 192.0.2.130 and reported a pass. mx1 saw 198.51.100.140, the address of the forwarder. The signature of the concert hall stayed valid, so DMARC passed.")
    case.task("208-type", "Which type of file is staff-form.pdf, the attachment of message B?", panel="overview", kind="choice", accept="zip", options=[("pdf", "PDF document"), ("zip", "ZIP archive"), ("word", "Word document"), ("damaged", "PDF document that was damaged on the way")], group=DF208, hint="The name and the declared type are claims. Read the first bytes and look inside the file.",
              proof=("fs.stat", {"ref": form_ref}, ["kind", "type"]), why="The file begins with 50 4B 03 04 and holds a table and a short text. A different type does not show that a file is dangerous. It shows that name and declared type are wrong.")
    case.task("208-hash", "What is the SHA-256 value of this attachment after decoding?", panel="hash", kind="hash", accept=sha(form), group=DF208, hint="The list of parts shows the value of the decoded content. You can also open the attachment and hash it.", proof=("fs.hash", {"ref": form_ref}, ["sha256"]), why="This is the value of the file that a recipient would save. The value of the .eml file covers the whole message and is a different one.")
    case.task("208-signatures", "The signatures of message A and message B are both valid. Which sentence do they support?", panel="message", kind="choice", accept="domains", options=[("genuine", "Both messages are genuine, because both signatures are valid."), ("person", "Ines Calloway wrote message A, and another person wrote message B."), ("domains", "A key of the school signed message A, and a key of the mailing service signed message B."), ("changed", "Message B was changed on the way, so its signature belongs to another domain.")], group=DF208,
              hint="Read the signing domain in each signature. Then ask whether a signature can name a person.", proof=signature(second, "domain"), equals=SERVICE, why="A signature connects a message with a domain and shows that the signed content is unchanged. The use of an account by a person needs other records, such as the login records of the server.")

    # -- facts behind the texts ----------------------------------------------------------------
    for ref, domain in ((first, SCHOOL), (second, SERVICE), (hall, HALL), (copy(1), SCHOOL), (copy(2), SERVICE), (copy(3), "freemail.example"), (copy(4), SCHOOL)):
        case.prove(f"signature of {ref} is valid", signature(ref, "signature"), "valid")
        case.prove(f"body of {ref} is unchanged", signature(ref, "bodyHash", "ok"), True)
        case.prove(f"signing domain of {ref}", signature(ref, "domain"), domain)
    case.prove("same sender in A", read(first, "summary", "from"), address(names[ines], ines))
    case.prove("same sender in B", read(second, "summary", "from"), address(names[ines], ines))
    case.prove("message A has two hops", read(first, "route", "length"), 2)
    case.prove("message B has three hops", read(second, "route", "length"), 3)
    case.prove("time of the border field", read(second, "route", f"by=mx1.{SCHOOL}", "ms"), int(accepted_b.timestamp() * 1000))
    case.prove("DMARC failed for the school's domain", check(second, "method=dmarc", "result"), "fail")
    case.prove("invented result", read(second, "authentication", "server=inbound.trusted-mail.example", "results", "method=dmarc", "result"), "pass")
    case.prove("forwarder reported a pass", read(hall, "authentication", "server=in1.hostbridge.example", "results", "method=spf", "result"), "pass")
    case.prove("DMARC passed for the concert hall", check(hall, "method=dmarc", "result"), "pass")
    case.prove("SPF record of the concert hall", ("records.open", {"ref": dns}, ["rows", f"id={record(HALL)}", "cells", "message"]), txt(HALL, "v=spf1 ip4:192.0.2.130 -all"))
    case.prove("SPF record of the mailing service", ("records.open", {"ref": dns}, ["rows", f"id={record(f'mail.{SERVICE}')}", "cells", "message"]), txt(f"mail.{SERVICE}", "v=spf1 ip4:203.0.113.64/28 -all"))
    case.prove("attachment of message A is a PDF", ("fs.stat", {"ref": f"{first}:/attachments/summer-concert-programme.pdf"}, ["kind", "type"]), "pdf")

    case.reflect(
        limitations=["The evidence contains no log of a mail server. The header alone shows the route of message B.", "The mailing service knows which customer sent message B, and its records were not requested yet.", "Everything below the field of mx1 is a statement of the sending side, and so are both Date fields.", "The DNS records were saved one day after the messages arrived."],
        alternatives=["The account at the mailing service may belong to the sender, or somebody may have used the account of another customer.", "A valid signature of the school shows that its server signed message A. Somebody with the password of the account could have sent it too."],
        lesson="Both messages show the same name and address. The difference is in the fields that the school's own servers wrote, and in the domain whose key signed each message.")
    return case
