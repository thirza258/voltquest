"""INV-202 The Suspicious Email (intermediate): a look-alike domain in a running conversation about an invoice.

Event table (UTC). Kayumanda works in WIB (UTC+07:00), the supplier in CEST (UTC+02:00), the list server of the forwarder in UTC:

    2026-09-02 02:18:05  Bram orders fittings from the supplier, copy to Nadia
    2026-09-03 07:52:10  the supplier confirms order 417
    2026-09-04 08:31:40  the forwarder announces the shipment list; members are supplier, Kayumanda and forwarder
    2026-09-08 08:14:22  the supplier sends the invoice CF-2291 to Nadia and to the list: one message, two copies
    2026-09-08 08:14:27  the direct copy reaches the gateway, signature valid
    2026-09-08 08:14:49  the list copy reaches the gateway with a note at its end, so the body hash no longer fits
    2026-09-09 03:05:33  Nadia answers the supplier directly, not through the list: payment on Friday 18 September
    2026-09-14 07:26:15  the forwarder writes to the list, and the note breaks this signature as well
    2026-09-16 05:38:20  somebody saves the letter with the new account; the file started as the supplier's packing list
    2026-09-16 07:03:11  the gateway accepts the suspicious message from 203.0.113.77, two seconds later it is in the mailbox
    2026-09-16 07:04:52  the same server delivers a second message, to the export desk; nobody has noticed it
    2026-09-16 08:41:12  a genuine message of the supplier arrives and says nothing about a new account
    2026-09-16 09:05     the IT administrator starts to export the evidence

The sender knew the list copy: the quotation ends with the note of the list. The lowest Received field is an old line with a
new time; its identifier belongs to the message of 8 September. The sender asks for the payment date that Nadia had already
given to the supplier.
"""

import base64
import hashlib
import re

from ..lib.case import Case
from ..lib.clock import UTC, WIB, at, iso, later, syslog, zone
from ..lib.documents import docx, pdf
from ..lib.mail import address, date, dkim_record, dkim_sign, mbox, message, multipart, part, prepend, received

CEST = zone("+02:00")
REAL, FAKE, HOME, LIST = "corvane-fittings.example", "corvane-fitting.example", "kayumanda.example", "lists.tidewell.example"


def seed(label: str) -> bytes:
    return hashlib.sha256(f"suspicious-email:{label}".encode()).digest()


def queue(label: str, moment) -> str:
    """A long queue id as Postfix writes it: seconds and microseconds of the moment, "z", inode number."""
    def digits(value: int, base: int, width: int = 1) -> str:
        text = ""
        while value or len(text) < width:
            value, rest = divmod(value, base)
            text = "0123456789BCDFGHJKLMNPQRSTVWXYZbcdfghjklmnpqrstvwxyz"[rest] + text
        return text
    number = int.from_bytes(seed(label)[:8], "big")
    return f"{digits(int(moment.timestamp()), 52, 6)}{digits(number % 1_000_000, 52, 4)}z{digits(200_000 + number % 90_000, 51)}"


def session_id(label: str) -> str:
    """An id in the style of the mailbox server: 16 bytes in Base64."""
    return base64.b64encode(seed(label)[:16]).decode().rstrip("=").replace("+", "a").replace("/", "b")


def field(raw: bytes, name: str, text: str = "") -> str:
    """``header/<n>`` of the only header field with this name that contains the text."""
    rows = re.split(r"\r\n(?![ \t])", raw.split(b"\r\n\r\n", 1)[0].decode())
    found = [n for n, row in enumerate(rows, 1) if row.lower().startswith(f"{name.lower()}:") and text in row]
    assert len(found) == 1, (name, text, found)
    return f"header/{found[0]}"


def build() -> Case:
    case = Case(
        "suspicious-email", code="INV-202", kind="mission", level="intermediate", title="The Suspicious Email", minutes=75,
        summary="An accountant receives new bank details in the middle of a conversation with a supplier. Find out where the message entered, which domain sent it and what the attached letter is.",
        organization="Kayumanda Furniture (fictional)", role="You are the examiner called in by Kayumanda Furniture. The managing director has authorised you in writing to examine these five items. You work with the copies only and do not contact the sender or any server named in the messages.",
        scenario=[
            "Kayumanda Furniture exports wooden furniture and buys hinges and drawer runners from Corvane Fittings. On Wednesday 16 September 2026, shortly after 14:00 local time (WIB), the accountant Nadia Kusuma received an email with the sender name Elodie Marchetti, the contact person at the supplier. It continues the conversation about invoice CF-2291 and asks for payment to a new bank account.",
            "The payment of EUR 6,480.00 was planned for Friday 18 September. The attached letter did not open on Nadia's computer, so Nadia asked the purchasing manager, Bram Santoso, before changing anything. Nothing has been paid.",
            "The IT administrator, Yudha Firmansyah, exported the evidence on the same afternoon. The supplier has been called and will answer in writing. That answer is not part of the evidence. Goods from this supplier travel with Tidewell Forwarding, which runs a mailing list for each shipment.",
        ],
        tools=["exiftool", "python", "shell", "cyberchef"], domains=["network"],
    )
    sha = lambda data: hashlib.sha256(data).hexdigest()  # noqa: E731

    # -- documents -----------------------------------------------------------------------------
    started = at("2024-02-19 09:12:40", CEST)
    invoice = pdf(["Corvane Fittings", "Invoice CF-2291", "Date: 8 September 2026", "Customer: Kayumanda Furniture, order 417", "", "400 hinges H-20: EUR 4,000.00", "160 drawer runners R-45: EUR 2,480.00", "Total: EUR 6,480.00", "", "Payable by 22 September 2026 to the account", "TEST-CV-1204-6618, Vallmont Regional Bank (fictional)"],
                  title="Invoice CF-2291", author="Corvane Fittings", producer="LedgerPlate 11", created=at("2026-09-08 09:48:03", CEST), tz=CEST)
    packing = docx(["Corvane Fittings", "Packing list for order 417", "Box 1 to 4: 100 hinges H-20 each", "Box 5 to 12: 20 drawer runners R-45 each", "Gross weight: 268 kg"],
                   title="Packing list", author="Jonas Aubertin", last_by="Elodie Marchetti", created=started, modified=at("2026-09-08 09:55:12", CEST), revision=31, company="Corvane Fittings", minutes=212)
    letter = docx(["Corvane Fittings", "To our customers", "New bank account", "Our previous account will be closed on 18 September 2026. Please pay all open invoices to the new account.", "Account: TEST-CV-7745-0093, Norvane Direct Bank (fictional)", "Reference: CF-2291", "Elodie Marchetti, sales office"],
                  title="Packing list", author="Jonas Aubertin", last_by="admin", created=started, modified=at("2026-09-16 05:38:20"), revision=33, company="Corvane Fittings", minutes=219)
    letter_name = "New-account-CF-2291.pdf"

    # -- messages ------------------------------------------------------------------------------
    nadia, bram, desk = f"nadia.kusuma@{HOME}", f"bram.santoso@{HOME}", f"export@{HOME}"
    elodie, maren, group, bounces = f"elodie.marchetti@{REAL}", "maren.toft@tidewell.example", f"shipment-417@{LIST}", f"shipment-417-bounces@{LIST}"
    names = {nadia: "Nadia Kusuma", bram: "Bram Santoso", elodie: "Elodie Marchetti", maren: "Maren Toft", group: ""}
    who = lambda *mails: ", ".join(address(names[item], item) for item in mails)  # noqa: E731
    signed_fields = ("From", "To", "Cc", "Subject", "Date", "Message-ID", "MIME-Version", "Content-Type")

    def compose(sender: str, to: list[str], cc: list[str], subject: str, when, tz, ident: str, root, *, reply: str = "", program: str = "Mailwright 7.2") -> bytes:
        heads = [("From", who(sender)), ("To", who(*to)), *([("Cc", who(*cc))] if cc else []), ("Subject", subject), ("Date", date(when, tz)), ("Message-ID", ident), *([("In-Reply-To", reply), ("References", reply)] if reply else []), ("User-Agent", program)]
        return message(heads, root)

    def arrive(raw: bytes, *, sender: str, helo: str, ip: str, to: str, when, auth: str, rdns: str = "", label: str) -> bytes:
        """What the gateway mx1 and the mailbox server add to a message from outside."""
        return prepend(raw, ("Return-Path", f"<{sender}>"),
                       ("Received", received(helo=f"mx1.{HOME}", ip="10.20.0.5", by=f"store.{HOME}", with_="LMTP", id=session_id(label), for_=to, time=later(when, seconds=2), tz=WIB)),
                       ("Authentication-Results", f"mx1.{HOME};\r\n\t" + ";\r\n\t".join(auth.split("; "))),
                       ("Received", received(helo=helo, rdns=rdns or helo, ip=ip, by=f"mx1.{HOME}", id=queue(label, when), for_=to, time=when, tz=WIB)))

    def from_supplier(raw: bytes, when, label: str) -> bytes:
        """The supplier's own server signs the message and records the login of the laptop."""
        signed = dkim_sign(raw, domain=REAL, selector="cf25", time=when, headers=signed_fields)
        return prepend(signed, ("Received", received(helo="EM-LAPTOP", ip="10.1.1.15", by=f"mail.{REAL}", with_="ESMTPSA", id=queue(label, when), time=when, tz=CEST)))

    passed = f"spf=pass smtp.mailfrom={REAL}; dkim=pass header.d={REAL} header.s=cf25; dmarc=pass (p=none) header.from={REAL}"
    supplier_server = dict(helo=f"mail.{REAL}", ip="198.51.100.20")
    note = "\n_______________________________________________\nShipment 417 list: Corvane Fittings, Kayumanda Furniture, Tidewell Forwarding\nArchive for members: https://lists.tidewell.example/shipment-417\n"
    ids = {"order": f"<20260902.0218.417@{HOME}>", "confirm": f"<7b1e04c9.0903@{REAL}>", "address": "<sh417-0904@tidewell.example>", "invoice": f"<a7c91e04.0908@{REAL}>", "answer": f"<20260909.0305.417@{HOME}>", "container": "<sh417-0914@tidewell.example>", "boxes": f"<c20d77f1.0916@{REAL}>", "fake": f"<5e3a90b2.0916@{FAKE}>"}

    ordered = at("2026-09-02 09:18:05", WIB)
    raw = compose(bram, [elodie], [nadia], "Order 417: hinges and drawer runners", ordered, WIB, ids["order"], part("text/plain", "Dear Elodie,\n\nplease send us for order 417:\n400 hinges H-20\n160 drawer runners R-45\n\nDelivery goes to Tidewell Forwarding, as last time. Nadia takes care of the payment.\n\nKind regards\nBram Santoso\nKayumanda Furniture\n"))
    order = prepend(dkim_sign(raw, domain=HOME, selector="km1", time=later(ordered, seconds=2), headers=signed_fields), ("Return-Path", f"<{bram}>"),
                    ("Received", received(helo=f"smtp.{HOME}", ip="10.20.0.6", by=f"store.{HOME}", with_="LMTP", id=session_id("order"), for_=nadia, time=later(ordered, seconds=4), tz=WIB)),
                    ("Authentication-Results", f"smtp.{HOME}; auth=pass smtp.auth=bram.santoso"),
                    ("Received", received(helo="PURCHASE-02", ip="10.20.4.31", by=f"smtp.{HOME}", with_="ESMTPSA", id=queue("order", later(ordered, seconds=2)), time=later(ordered, seconds=2), tz=WIB)))

    confirmed = at("2026-09-03 09:52:10", CEST)
    raw = compose(elodie, [bram], [nadia], "Re: Order 417: hinges and drawer runners", confirmed, CEST, ids["confirm"], part("text/plain", "Dear Bram,\n\nthank you for order 417. The total is EUR 6,480.00. The goods will be ready on 15 September. The invoice and the packing list follow next week.\n\nKind regards\nElodie Marchetti\nCorvane Fittings\n"), reply=ids["order"])
    confirm = arrive(from_supplier(raw, later(confirmed, seconds=2), "corvane-0903"), sender=elodie, **supplier_server, to=nadia, when=later(confirmed, seconds=6), auth=passed, label="mx-0903")

    announced = at("2026-09-04 08:31:40")
    raw = compose(maren, [bram, nadia, elodie], [], "Shipment 417: one address for all documents", announced, UTC, ids["address"], part("text/plain", "Dear all,\n\nplease send the documents for shipment 417 to shipment-417@lists.tidewell.example. The list passes every message on to Corvane Fittings, Kayumanda Furniture and our dispatch office. Members can also read the archive of the list.\n\nKind regards\nMaren Toft\nTidewell Forwarding\n"), program="DispatchMail 4.0")
    announce = arrive(prepend(dkim_sign(raw, domain="tidewell.example", selector="tw1", time=later(announced, seconds=1), headers=signed_fields), ("Received", received(helo="[10.8.2.40]", ip="10.8.2.40", by="mail.tidewell.example", with_="ESMTPSA", id=queue("tidewell-0904", later(announced, seconds=1)), time=later(announced, seconds=1), tz=UTC))),
                      sender=maren, helo="mail.tidewell.example", ip="192.0.2.88", to=nadia, when=later(announced, seconds=5), label="mx-0904", auth="spf=pass smtp.mailfrom=tidewell.example; dkim=pass header.d=tidewell.example header.s=tw1; dmarc=pass (p=none) header.from=tidewell.example")

    # One message of the supplier with two recipients: Nadia directly, and the list. The list adds its note to the text part.
    invoiced = at("2026-09-08 10:14:22", CEST)
    text = "Dear Nadia,\n\nhere are the invoice CF-2291 and the packing list for order 417. The amount is EUR 6,480.00, payable by 22 September. The forwarder receives this message through the list.\n\nKind regards\nElodie Marchetti\nCorvane Fittings\n"
    parts = lambda body: multipart("mixed", [part("text/plain", body), part("application/pdf", invoice, name="Invoice-CF-2291.pdf"), part("application/vnd.openxmlformats-officedocument.wordprocessingml.document", packing, name="Packing-list-417.docx")], "=_cf2291_0908")  # noqa: E731
    sent = from_supplier(compose(elodie, [nadia], [group], "Invoice CF-2291 and packing list for order 417", invoiced, CEST, ids["invoice"], parts(text)), later(invoiced, seconds=2), "corvane-0908")
    direct = arrive(sent, sender=elodie, **supplier_server, to=nadia, when=later(invoiced, seconds=5), auth=passed, label="mx-0908")

    def through_list(raw: bytes, root, *, author: str, helo: str, ip: str, when, label: str, auth: str) -> bytes:
        """The list keeps the header of the author, adds its own fields and sends the changed body to every member."""
        listed = raw.split(b"\r\n\r\n", 1)[0] + b"\r\n\r\n" + root[1]
        listed = prepend(listed, ("Received", received(helo=helo, rdns=helo, ip=ip, by=LIST, id=queue(f"{label}-list", when), for_=group, time=when, tz=UTC)), ("List-Id", f"<shipment-417.{LIST}>"), ("Precedence", "list"))
        return arrive(listed, sender=bounces, helo=LIST, ip="192.0.2.90", to=nadia, when=later(when, seconds=22), auth=auth, label=label)

    listed = through_list(sent, parts(text + note), author=elodie, helo=f"mail.{REAL}", ip="198.51.100.20", when=later(invoiced, seconds=5), label="mx-0908-list",
                          auth=f"spf=pass smtp.mailfrom={LIST}; dkim=fail (body hash did not verify) header.d={REAL} header.s=cf25; dmarc=fail (p=none) header.from={REAL}")

    answered = at("2026-09-09 10:05:33", WIB)  # the copy that the mail program filed: it never travelled, so it has no Received fields
    answer = compose(nadia, [elodie], [], "Re: Invoice CF-2291 and packing list for order 417", answered, WIB, ids["answer"], part("text/plain", "Dear Elodie,\n\nthank you, the invoice is complete. We will pay on Friday 18 September.\n\nKind regards\nNadia Kusuma\nKayumanda Furniture\n"), reply=ids["invoice"])

    booked = at("2026-09-14 07:26:15")
    text_container = "Dear all,\n\nthe container for shipment 417 is booked. Loading is on 24 September.\n\nKind regards\nMaren Toft\nTidewell Forwarding\n"
    raw = compose(maren, [group], [], "Shipment 417: container booked", booked, UTC, ids["container"], part("text/plain", text_container), program="DispatchMail 4.0")
    signed = prepend(dkim_sign(raw, domain="tidewell.example", selector="tw1", time=later(booked, seconds=1), headers=signed_fields), ("Received", received(helo="[10.8.2.40]", ip="10.8.2.40", by="mail.tidewell.example", with_="ESMTPSA", id=queue("tidewell-0914", later(booked, seconds=1)), time=later(booked, seconds=1), tz=UTC)))
    container = through_list(signed, part("text/plain", text_container + note), author=maren, helo="mail.tidewell.example", ip="192.0.2.88", when=later(booked, seconds=3), label="mx-0914-list",
                             auth=f"spf=pass smtp.mailfrom={LIST}; dkim=fail (body hash did not verify) header.d=tidewell.example header.s=tw1; dmarc=pass (p=none) header.from=tidewell.example")

    shipped = at("2026-09-16 10:41:08", CEST)
    raw = compose(elodie, [bram], [nadia], "Order 417 is with the forwarder", shipped, CEST, ids["boxes"], part("text/plain", "Dear Bram,\n\nthe boxes for order 417 left our warehouse this morning. Tidewell Forwarding has confirmed the pickup.\n\nKind regards\nElodie Marchetti\nCorvane Fittings\n"))
    boxes = arrive(from_supplier(raw, later(shipped, seconds=1), "corvane-0916"), sender=elodie, **supplier_server, to=nadia, when=later(shipped, seconds=4), auth=passed, label="mx-0916-real")

    # The suspicious message. Its sender owns the look-alike domain, so all three checks pass for that domain.
    written, accepted = at("2026-09-16 09:02:47", CEST), at("2026-09-16 14:03:11", WIB)
    fake = f"elodie.marchetti@{FAKE}"
    names[fake] = "Elodie Marchetti"
    quoted = "\n".join(f"> {row}".rstrip() for row in (text + note).rstrip("\n").split("\n"))
    ask = "Please tell me on which day you plan to pay."
    body = f"Dear Nadia,\n\nour bank is closing the account that is printed on invoice CF-2291. Please use the account in the attached letter for this invoice and for all later ones.\n\n{ask}\n\nKind regards\nElodie Marchetti\nCorvane Fittings\n\nOn 8 September 2026 Elodie Marchetti wrote:\n{quoted}\n"
    raw = compose(fake, [nadia], [], "Re: Invoice CF-2291 and packing list for order 417", written, CEST, ids["fake"], multipart("mixed", [part("text/plain", body), part("application/pdf", letter, name=letter_name)], "=_b41c77"), reply=ids["invoice"], program="WebPost 3.1")
    copied = queue("corvane-0908", later(invoiced, seconds=2))  # the time inside this id is the one of 8 September
    raw = prepend(raw, ("Received", received(helo="EM-LAPTOP", ip="10.1.1.15", by=f"mail.{REAL}", with_="ESMTPSA", id=copied, time=at("2026-09-16 09:02:51", CEST), tz=CEST)))
    raw = dkim_sign(raw, domain=FAKE, selector="k1", time=at("2026-09-16 07:03:06"), headers=signed_fields)
    suspicious = arrive(raw, sender=fake, helo=f"mail.{FAKE}", rdns="vps-77.hostbarn.example", ip="203.0.113.77", to=nadia, when=accepted, label="mx-0916-fake",
                        auth=f"spf=pass smtp.mailfrom={FAKE}; dkim=pass header.d={FAKE} header.s=k1; dmarc=pass (p=reject) header.from={FAKE}")

    folder = [(bram, later(ordered, seconds=4), order), (elodie, later(confirmed, seconds=8), confirm), (maren, later(announced, seconds=7), announce), (elodie, later(invoiced, seconds=7), direct),
              (bounces, later(invoiced, seconds=29), listed), (nadia, answered, answer), (bounces, later(booked, seconds=27), container), (elodie, later(shipped, seconds=6), boxes)]

    # -- gateway log ---------------------------------------------------------------------------
    entries = []

    def session(clock: str, host: str, ip: str, *, sender: str, to: list[str], size: int, label: str, ident: str, helo: str = "", spf: str = "Pass", dkim: str = "", dmarc: str = "none", pid: int):
        """One incoming connection as Postfix, the SPF policy service, OpenDKIM and OpenDMARC log it."""
        when = at(f"2026-09-16 {clock}", WIB)
        number, domain = queue(label, when), sender.split("@")[1]
        add = lambda seconds, program, line: entries.append((later(when, seconds=seconds), program, line))  # noqa: E731
        add(-2, f"postfix/smtpd[{pid}]", f"connect from {host}[{ip}]")
        add(-1, f"policyd-spf[{pid + 6}]", f"{spf}; identity=mailfrom; client-ip={ip}; helo={helo or host}; envelope-from={sender}; receiver=<UNKNOWN>")
        add(0, f"postfix/smtpd[{pid}]", f"{number}: client={host}[{ip}]")
        add(0, f"postfix/cleanup[{pid + 8}]", f"{number}: message-id={ident}")
        if dkim:
            add(1, "opendkim[712]", f"{number}: {dkim} a=rsa-sha256")
            add(1, "opendkim[712]", f"{number}: DKIM verification successful")
        else:
            add(1, "opendkim[712]", f"{number}: no signature data")
        add(1, "opendmarc[718]", f"{number}: {domain} {dmarc}")
        add(1, "postfix/qmgr[1190]", f"{number}: from=<{sender}>, size={size}, nrcpt={len(to)} (queue active)")
        for item in to:
            add(2, f"postfix/lmtp[{pid + 11}]", f"{number}: to=<{item}>, relay=store.{HOME}[10.20.0.8]:24, delay=2.1, dsn=2.0.0, status=sent (250 2.0.0 <{item}> Saved)")
        add(2, "postfix/qmgr[1190]", f"{number}: removed")
        add(3, f"postfix/smtpd[{pid}]", f"disconnect from {host}[{ip}] ehlo=2 starttls=1 mail=1 rcpt={len(to)} data=1 quit=1 commands={6 + len(to)}")

    session("13:06:44", "out3.letterflow.example", "192.0.2.140", sender="b-5521@letterflow.example", to=[bram], size=41207, label="news", ident="<5521.20260916@letterflow.example>", dkim="s=lf1 d=letterflow.example", pid=27711)
    session("13:21:09", "mail.cargoshield.example", "198.51.100.61", sender="service@cargoshield.example", to=[nadia], size=18344, label="insurance", ident="<pol-88120@cargoshield.example>", dkim="s=m1 d=cargoshield.example", dmarc="pass", pid=27790)
    probe = at("2026-09-16 13:38:27", WIB)
    entries += [(probe, "postfix/smtpd[27856]", "connect from unknown[192.0.2.201]"), (later(probe, seconds=1), "postfix/smtpd[27856]", "NOQUEUE: reject: RCPT from unknown[192.0.2.201]: 454 4.7.1 <test@relaycheck.example>: Relay access denied; from=<probe@relaycheck.example> to=<test@relaycheck.example> proto=ESMTP helo=<relaycheck.example>"),
                (later(probe, seconds=2), "postfix/smtpd[27856]", "disconnect from unknown[192.0.2.201] ehlo=1 mail=1 rcpt=0/1 quit=1 commands=3/4")]
    session("13:47:52", "mx.lumenhaus.example", "198.51.100.133", sender="orders@lumenhaus.example", to=[desk], size=9120, label="customer-1", ident="<ord-3307@lumenhaus.example>", dkim="s=s2 d=lumenhaus.example", dmarc="pass", pid=27902)
    session("14:03:11", "vps-77.hostbarn.example", "203.0.113.77", sender=fake, to=[nadia], size=len(raw), label="mx-0916-fake", ident=ids["fake"], helo=f"mail.{FAKE}", dkim=f"s=k1 d={FAKE}", dmarc="pass", pid=28144)
    session("14:04:52", "vps-77.hostbarn.example", "203.0.113.77", sender=fake, to=[desk], size=len(raw) - 412, label="mx-0916-second", ident=f"<5e3a90c7.0916@{FAKE}>", helo=f"mail.{FAKE}", dkim=f"s=k1 d={FAKE}", dmarc="pass", pid=28151)
    session("14:26:38", "mail.tidewell.example", "192.0.2.88", sender=maren, to=[bram], size=5230, label="tidewell-direct", ident="<sh409-0916@tidewell.example>", dkim="s=tw1 d=tidewell.example", dmarc="pass", pid=28277)
    session("14:55:03", "out7.letterflow.example", "192.0.2.144", sender="b-5530@letterflow.example", to=[nadia, bram], size=39960, label="news-2", ident="<5530.20260916@letterflow.example>", dkim="s=lf1 d=letterflow.example", pid=28390)
    session("15:12:20", "mail.ostrahome.example", "198.51.100.170", sender="einkauf@ostrahome.example", to=[desk], size=12877, label="customer-2", ident="<4471-a@ostrahome.example>", spf="None", pid=28455)
    session("15:41:12", f"mail.{REAL}", "198.51.100.20", sender=elodie, to=[bram, nadia], size=len(boxes) - 700, label="mx-0916-real", ident=ids["boxes"], dkim=f"s=cf25 d={REAL}", dmarc="pass", pid=28533)
    entries.sort(key=lambda item: item[0])
    lines = [f"{syslog(moment, WIB)} mx1 {program}: {text_}" for moment, program, text_ in entries]
    line = lambda *words: next(f"L{n}" for n, row in enumerate(lines, 1) if all(word in row for word in words))  # noqa: E731
    lines_of = lambda *words: [f"L{n}" for n, row in enumerate(lines, 1) if any(word in row for word in words)]  # noqa: E731

    def txt(name: str, value: str, ttl: int = 3600) -> str:
        """One TXT record as dig prints it: strings of at most 255 characters on one line."""
        return f"{name}. {ttl} IN TXT " + " ".join(f'"{value[i:i + 250]}"' for i in range(0, len(value), 250))

    zone_text = [
        "; TXT records, saved with dig on 2026-09-16 between 16:20 and 16:24 WIB", txt(REAL, "v=spf1 ip4:198.51.100.20 -all"), txt(f"cf25._domainkey.{REAL}", dkim_record(f"cf25.{REAL}")), txt(f"_dmarc.{REAL}", "v=DMARC1; p=none"),
        txt(FAKE, "v=spf1 ip4:203.0.113.77 -all", 300), txt(f"k1._domainkey.{FAKE}", dkim_record(f"k1.{FAKE}"), 300), txt(f"_dmarc.{FAKE}", "v=DMARC1; p=reject", 300),
        txt("tidewell.example", "v=spf1 ip4:192.0.2.88 -all"), txt(LIST, "v=spf1 ip4:192.0.2.90 -all"), txt("tw1._domainkey.tidewell.example", dkim_record("tw1.tidewell.example")), txt("_dmarc.tidewell.example", "v=DMARC1; p=none"),
        txt(HOME, "v=spf1 ip4:192.0.2.25 -all"), txt(f"km1._domainkey.{HOME}", dkim_record(f"km1.{HOME}")), txt(f"_dmarc.{HOME}", "v=DMARC1; p=quarantine"),
    ]
    dns_line = lambda name: next(f"L{n}" for n, row in enumerate(zone_text, 1) if row.startswith(f"{name}. "))  # noqa: E731

    # -- evidence ------------------------------------------------------------------------------
    common = dict(by="Yudha Firmansyah, IT administrator")
    box = case.evidence("corvane-folder.mbox", mbox(folder), type="mailbox-export", description="Export of the folder Corvane from the mailbox of Nadia Kusuma, 2 to 16 September 2026.", source=f"Mailbox {nadia}, folder Corvane", device=f"store.{HOME}", method="Folder export in mbox format", tool="Export function of the mailbox server", acquired=at("2026-09-16 16:05:00", WIB),
                        notes="The mail program also files sent messages in this folder. The suspicious message was exported separately and is not in this file.", **common)
    mail = case.evidence("suspicious-message.eml", suspicious, type="email-message", description="Source of the message with the new bank details.", source=f"Mailbox {nadia}, folder Inbox", device=f"store.{HOME}", method="Message saved with its complete header", tool="Export function of the mailbox server", acquired=at("2026-09-16 16:11:00", WIB), notes="Saved from the server as source text. It was not forwarded.", **common)
    log = case.evidence("mx1-gateway.log", ("\n".join(lines) + "\n").encode(), type="mail-log", description="Log of the mail gateway for incoming mail, 16 September 2026, 13:00 to 16:00 local time.", source=f"Mail gateway mx1.{HOME}", device=f"mx1.{HOME}", method="File export", tool="grep and scp", acquired=at("2026-09-16 16:17:00", WIB),
                        notes="The gateway checks SPF, DKIM and DMARC for incoming mail. The export covers three hours. The clock agreed with an NTP server at the time of the export.", **common)
    dns = case.evidence(f"dns-txt-{iso(accepted)[:10]}.txt", ("\n".join(zone_text) + "\n").encode(), type="dns-records", description="TXT records for SPF, DKIM and DMARC of the domains in the messages.", source="Public DNS", device="Workstation of the IT administrator", method="DNS queries, answers saved as text", tool="dig 9.18", acquired=at("2026-09-16 16:24:00", WIB), notes="Owners can change or remove such records at any time.", **common)
    saved = case.evidence(letter_name, letter, type="attachment", description="The attachment as Nadia Kusuma saved it.", source="Computer ACC-05, folder Downloads", device="ACC-05", method="File copy", tool="robocopy", acquired=at("2026-09-16 16:38:00", WIB), notes="The computer showed an error message when Nadia tried to open the file.", **common)
    case.clock(log, 420, year=2026, note="The gateway writes local time without a zone and without a year. The server is set to the time zone Asia/Jakarta. The export was made in 2026.")
    for ref, when in ((box, "16:05:00"), (mail, "16:11:00"), (log, "16:17:00"), (dns, "16:24:00"), (saved, "16:38:00")):
        case.handover(at(f"2026-09-16 {when}", WIB), "collected", ref, "Yudha Firmansyah", purpose="Preserve the evidence on the day of the report")
    case.handover(at("2026-09-16 17:05:00", WIB), "transferred", ", ".join((box, mail, log, dns, saved)), "Yudha Firmansyah", to="Examiner", purpose="Examination for the managing director")

    # -- references ----------------------------------------------------------------------------
    number = {"order": 1, "confirm": 2, "announce": 3, "direct": 4, "listed": 5, "answer": 6, "container": 7, "boxes": 8}
    row = lambda name: f"{box}#message/{number[name]}"  # noqa: E731
    file = lambda name: f"{box}:/message-{number[name]:04d}.eml"  # noqa: E731
    border = f"{mail}#{field(suspicious, 'Received', '203.0.113.77')}"
    top = f"{mail}#{field(suspicious, 'Received', f'by store.{HOME}')}"
    lowest = f"{mail}#{field(suspicious, 'Received', f'by mail.{REAL}')}"
    results = f"{mail}#{field(suspicious, 'Authentication-Results')}"
    date_field = f"{mail}#{field(suspicious, 'Date')}"
    attached = f"{mail}:/attachments/{letter_name}"
    first, second_id = queue("mx-0916-fake", accepted), queue("mx-0916-second", at("2026-09-16 14:04:52", WIB))
    log_lines = lambda ident, *skip: [ref for ref in (f"{log}#{item}" for item in lines_of(ident)) if ref not in skip]  # noqa: E731
    arrival, delivered = f"{log}#{line(first, 'client=')}", f"{log}#{line(first, 'status=sent')}"
    second_client, second_sent = f"{log}#{line(second_id, 'client=')}", f"{log}#{line(second_id, 'status=sent')}"
    fake_spf, real_spf = f"{dns}#{dns_line(FAKE)}", f"{dns}#{dns_line(REAL)}"
    log_cell = lambda ref, *path: ("records.open", {"ref": log}, ["rows", f"id={ref.split('#')[1]}", *path])  # noqa: E731
    check = lambda ref, *path: ("mail.message", {"ref": ref}, ["authentication", 0, "results", *path])  # noqa: E731
    signature = lambda ref, *path: ("mail.dkim", {"ref": ref, "recordRef": dns}, [0, *path])  # noqa: E731

    # -- questions and tasks -------------------------------------------------------------------
    case.question("Where did the message enter the company's mail system, and which domain sent it?", "Was the supplier's mailbox used, or was the supplier only imitated?", "What is the attached letter, and where did its content come from?", "Who else in the company may be affected, and which questions stay open?")
    case.task("t-entry", "Which IP address handed the suspicious message over to the company's gateway?", panel="message", kind="text", accept=["203.0.113.77", "[203.0.113.77]"], hint="Go down the Received fields from the top. Stop at the last field that was written by a server of the company. The address in its brackets is what that server saw.", proof=("mail.message", {"ref": mail}, ["route", 1, "ip"]), why="The gateway mx1 saw this address on the connection. Everything below this field is a statement of the sending side.")
    case.task("t-time", "When did the gateway accept this message? Answer in UTC.", panel="records", kind="time", accept=accepted, tolerance=1, hint="The gateway log and the Received field of the gateway show the same moment. Mind the time zone.", proof=log_cell(arrival, "utc"), why="14:03:11 in Asia/Jakarta is 07:03:11 UTC. The Date field shows an earlier time, but the sender's program wrote it.")
    case.task("t-domain", "For which domain did SPF, DKIM and DMARC pass? Write it exactly.", panel="message", kind="text", accept=[FAKE, f"@{FAKE}"], hint="Read the properties next to each result, letter by letter, and compare them with an older message from the supplier.", proof=check(mail, "method=dmarc", "properties", "header.from"), why="The supplier uses corvane-fittings.example with an s before the dot. The owner of the other domain published records for it, so the checks pass for that domain and say nothing about the supplier.")
    case.task("t-copied", "Which identifier (id) stands in the lowest Received field of the suspicious message and also in a message of the mailbox export?", panel="records", kind="text", accept=copied, hint="The complete text of a Received field holds the id. Read it in each field that names the supplier's server, in the suspicious message and in the older messages.", proof=("mail.message", {"ref": mail}, ["route", 0, "id"]), why="The supplier's server gave this id to the invoice message of 8 September. It gives every message a new one. The line was copied from the old message and got a new time. Long identifiers of this type even begin with the time: this one stands for 08:14:24 UTC on 8 September.")
    case.task("t-quoted", "The suspicious message quotes an older message, including its last lines. Which message in the mailbox export has the same text to the end? Give its reference.", panel="tree", kind="ref", accept=[row("listed"), file("listed"), f"{file('listed')}:/body.txt"], hint="The invoice message of 8 September is in the export twice. Compare the ends of both texts.", proof=("fs.find", {"ref": f"{file('listed')}:/body.txt", "query": "Shipment 417 list"}, ["offsets", 0]), equals=(text + note).index("Shipment 417 list"),  # an mbox file stores LF line ends
              why="Only the copy that came through the shipment list ends with the note of the list. The direct copy does not have it.")
    case.task("t-list-check", "Check the signature of that copy with the supplier's saved key. What is the result?", panel="message", kind="choice", accept="body", options=[("intact", "The signed header fields and the body are unchanged."), ("body", "The signed header fields are unchanged, but the body was changed after signing."), ("key", "The signature was not made with the supplier's key."), ("none", "The message carries no signature.")],
              hint="The message view shows two results: the body hash and the signature. For the signature it needs the TXT record of the key from EV-004.", proof=signature(file("listed"), "bodyHash", "ok"), equals=False, why="The list added its note to the text, so the body hash no longer fits. The signature over the header is still valid. The direct copy with the same Message-ID passes both tests.")
    case.task("t-format", "Which type of file is the attachment?", panel="overview", kind="choice", accept="docx", options=[("pdf", "A PDF document"), ("damaged", "A PDF document that was damaged on the way"), ("docx", "A Word document (OOXML)"), ("program", "A program")], hint="The name and the declared type are statements of the sender. Look at the first bytes and at the parts inside the file.", proof=("fs.stat", {"ref": attached}, ["kind", "type"]), why="The file begins with 50 4B 03 04 and contains word/document.xml. A PDF program cannot open it, which explains the error message.")
    case.task("t-origin", "The properties of the letter hold a creation date from 2024. Which file in the mailbox export has the same creation date?", panel="overview", kind="text", accept=["Packing-list-417.docx", f"{file('listed')}:/attachments/Packing-list-417.docx", f"{file('direct')}:/attachments/Packing-list-417.docx"], hint="Compare the information stored inside the attached documents. A document that was saved under a new name often keeps the creation date of the old one.",
              proof=("fs.stat", {"ref": f"{file('listed')}:/attachments/Packing-list-417.docx"}, ["metadata", "label=Created", "value"]), equals=started, why="Creation date, author and title are the same. The letter started as the supplier's packing list. The names in its properties are therefore the names of the old document and not of the person who wrote the letter.")
    case.task("t-second", "The same server delivered a second message to the company on this day. To which address?", panel="records", kind="text", accept=[desk, f"<{desk}>"], hint="Filter the gateway log by the connecting address. Then follow the identifier of each message.", proof=log_cell(second_sent, "cells", "to"), equals=f"<{desk}>", why="This message is not part of the evidence. Somebody has to find it, keep it and warn the people who read this mailbox.")

    case.prove("supplier's SPF record", ("records.open", {"ref": dns}, ["rows", f"id={dns_line(REAL)}", "cells", "message"]), zone_text[1])
    case.prove("look-alike's SPF record", ("records.open", {"ref": dns}, ["rows", f"id={dns_line(FAKE)}", "cells", "message"]), txt(FAKE, "v=spf1 ip4:203.0.113.77 -all", 300))
    case.prove("SPF passed for the look-alike", check(mail, "method=spf", "properties", "smtp.mailfrom"), FAKE)
    case.prove("DKIM passed for the look-alike", check(mail, "method=dkim", "properties", "header.d"), FAKE)
    case.prove("suspicious message is signed with the look-alike's key", signature(mail, "signature"), "valid")
    case.prove("suspicious message has one signature", ("mail.dkim", {"ref": mail}, ["length"]), 1)
    case.prove("id of the genuine message", ("mail.message", {"ref": file("direct")}, ["route", 0, "id"]), copied)
    case.prove("id of another genuine message", ("mail.message", {"ref": file("boxes")}, ["route", 0, "id"]), queue("corvane-0916", later(shipped, seconds=1)))
    case.prove("genuine message came from the supplier's server", ("mail.message", {"ref": file("direct")}, ["route", 1, "ip"]), "198.51.100.20")
    for name in ("order", "confirm", "announce", "direct", "boxes"):
        case.prove(f"signature of message {number[name]}", signature(file(name), "signature"), "valid")
        case.prove(f"body of message {number[name]}", signature(file(name), "bodyHash", "ok"), True)
    case.prove("header signature of the list copy", signature(file("listed"), "signature"), "valid")
    case.prove("list breaks the forwarder's own signature as well", signature(file("container"), "bodyHash", "ok"), False)
    case.prove("gateway result for the list copy", check(file("listed"), "method=dkim", "result"), "fail")
    for name in ("direct", "listed"):
        case.prove(f"Message-ID of message {number[name]}", ("records.open", {"ref": box}, ["rows", f"id=message/{number[name]}", "cells", "messageId"]), ids["invoice"])
    case.prove("payment date in the direct answer", ("fs.find", {"ref": file("answer"), "query": "We will pay on Friday 18 September"}, ["offsets", 0]), answer.replace(b"\r\n", b"\n").index(b"We will pay on Friday 18 September"))
    case.prove("answer went to the supplier only", ("mail.message", {"ref": file("answer")}, ["summary", "to"]), who(elodie))
    case.prove("sender asks for the payment date", ("fs.find", {"ref": f"{mail}:/body.txt", "query": ask}, ["offsets", 0]), body.replace("\n", "\r\n").index(ask))
    case.prove("quotation includes the note of the list", ("fs.find", {"ref": f"{mail}:/body.txt", "query": "> Shipment 417 list"}, ["offsets", 0]), body.replace("\n", "\r\n").index("> Shipment 417 list"))
    case.prove("attachment in the message", ("fs.hash", {"ref": attached}, ["sha256"]), sha(letter))
    case.prove("saved attachment is the same file", ("fs.hash", {"ref": saved}, ["sha256"]), sha(letter))
    case.prove("creation date of the letter", ("fs.stat", {"ref": saved}, ["metadata", "label=Created", "value"]), started)
    case.prove("letter saved on the same day", ("fs.stat", {"ref": saved}, ["metadata", "label=Modified", "value"]), at("2026-09-16 05:38:20"))
    case.prove("second message came from the same address", log_cell(second_client, "cells", "client"), "vps-77.hostbarn.example[203.0.113.77]")
    case.prove("offset in the Date field", ("mail.message", {"ref": mail}, ["summary", "date"]), date(written, CEST))

    # -- claims --------------------------------------------------------------------------------
    case.claim("c-domain", "The message was sent through a different domain than the earlier messages of the supplier.", "confirmed", [results, border, arrival, fake_spf], why="The gateway checked the message for corvane-fitting.example, and the records of this domain allow the address 203.0.113.77. All older messages of the supplier use corvane-fittings.example.")
    case.claim("c-file", "The file from Nadia's computer is the attachment of the suspicious message, without any change.", "confirmed", [saved, attached], why="The SHA-256 value of EV-005 and the value of the decoded part of the message are equal.")
    case.claim("c-sent", "The message was sent from Elodie Marchetti's mailbox at Corvane Fittings.", "contradicted", [border, lowest, results, arrival, real_spf], why="The message came from 203.0.113.77, which the supplier's record does not allow, and it has no signature of the supplier. The only trace of the supplier's server is a line with the identifier of an older message.")
    case.claim("c-checks", "All three mail checks passed, so the message comes from the supplier.", "contradicted", [results, fake_spf, real_spf], why="A pass belongs to the domain that was checked. Here it is a domain that anybody could register, and its owner published the records.")
    case.claim("c-forged-list", "The invoice message of 8 September that came through the shipment list is a forgery, because its signature check failed.", "contradicted", [row("listed"), file("listed"), row("direct"), file("direct")], why="The direct copy has the same Message-ID and a valid signature. The list copy differs only in the note at the end, and the list breaks the signature of every message in the same way.")
    case.claim("c-leak", "The sender took the conversation from the shipment list and not from a mailbox at the supplier.", "supported", [f"{mail}:/body.txt", row("listed"), file("listed"), row("answer"), file("answer")], why="The quotation ends with the note of the list, and the sender asks for the payment date that Nadia had already sent to the supplier directly. But members also keep list copies in their mailboxes, so another source is possible.")
    case.claim("c-break-in", "Somebody has broken into the supplier's mailbox.", "inconclusive", [row("listed"), file("listed"), f"{mail}:/body.txt", row("answer"), file("answer")], why="Nothing in the evidence shows such an access, and nothing excludes it. The login records of the supplier's mail server can answer this question.")
    case.claim("c-zone", "The sender was in the same time zone as the supplier, because the Date field shows +0200.", "inconclusive", [date_field, border], why="The sender's program writes the Date field, and the offset is a setting that anybody can choose. The gateway saw an address of a hosting company, which does not show where the person was.")

    # -- key evidence and reference timeline ---------------------------------------------------
    case.key(border, "Received field of the gateway", "The last field that the company's own servers wrote. It shows the connecting address.", also=log_lines(first))
    case.key(results, "Results of SPF, DKIM and DMARC", "Names the domain for which the checks passed.", also=[fake_spf, f"{dns}#{dns_line(f'_dmarc.{FAKE}')}"])
    case.key(lowest, "Lowest Received field", "A statement of the sender with the identifier of an older message.", also=[f"{file('direct')}#{field(direct, 'Received', f'by mail.{REAL}')}", f"{file('listed')}#{field(listed, 'Received', f'by mail.{REAL}')}"])
    case.key(row("listed"), "Copy of the invoice message from the shipment list", "Explains the failed signature and the last lines of the quotation.", also=[file("listed")])
    case.key(attached, "The attached letter", "A Word document with a PDF name, made from the supplier's packing list.", also=[saved])
    case.key(second_sent, "Gateway log: second message", "Shows another recipient who has to be warned.", also=log_lines(second_id, second_sent))
    genuine = queue("mx-0916-real", later(shipped, seconds=4))
    logged = [f"{log}#{item}" for item in lines_of("203.0.113.77", "198.51.100.20", first, second_id, genuine)]
    # The invented hop is worth citing, but its time belongs on no timeline.
    fields = [f"{mail}#header/{n}" for n in range(1, len(re.split(r"\r\n(?![ \t])", suspicious.split(b"\r\n\r\n", 1)[0].decode())) + 1)]
    case.acceptable(box, mail, dns, saved, *logged, timeline=[box, dns, saved, *logged, *(ref for ref in fields if ref != lowest)])
    case.event(row("direct"), invoiced, "The supplier sends the invoice", why="Both copies carry the same Date field.", also=[row("listed"), file("direct"), file("listed")], tolerance=30)
    case.event(row("answer"), answered, "Nadia tells the supplier the payment date", also=[file("answer")])
    case.event(arrival, accepted, "The gateway accepts the suspicious message", also=[border, *log_lines(first, arrival, delivered)], tolerance=2)
    case.event(delivered, later(accepted, seconds=2), "The message reaches the mailbox", also=[top], tolerance=2)
    case.event(second_client, at("2026-09-16 14:04:52", WIB), "The same server delivers a second message", also=log_lines(second_id, second_client), tolerance=3)
    case.procedure("Suspicious message read field by field", ["mail.message", "records.open"], mail)
    case.procedure("Older messages examined", ["mail.message", "records.open", "fs.list"], box)
    case.procedure("Gateway log examined", ["records.open"], log)
    case.procedure("Signature of an older message checked", ["mail.dkim"], box)
    case.procedure("Saved DNS records read", ["records.open", "fs.text"], dns)
    case.procedure("Sources merged on one timeline", ["timeline.collect"])

    case.objective("Find the point of entry and the sending domain", ["t-entry", "t-time", "t-domain", "c-domain"])
    case.objective("Decide whether the supplier's mailbox was used or imitated", ["t-copied", "c-sent", "c-checks", "c-break-in"])
    case.objective("Explain the failed signature of a genuine message", ["t-quoted", "t-list-check", "c-forged-list", "c-leak"])
    case.objective("Identify the attachment by its content and trace its origin", ["t-format", "t-origin"])
    case.objective("Find out who else received mail from the same server", ["t-second"])
    case.guide("Verify and copy", "Check the SHA-256 value of all five items, make working copies and set the clock of every source that needs it.", "register")
    case.guide("List the addresses", "Write down the envelope sender, the From field, the Reply-To field if there is one, and the domains of the checks.", "message", mail)
    case.guide("Follow the route", "Order the Received fields in UTC and mark the first server that you trust. Look for the same delivery in the gateway log.", "message", mail)
    case.guide("Compare with older messages", "Read how messages of the supplier usually look: servers, signatures, results and text.", "tree", box)
    case.guide("Decode the attachment", "Take the hash of the decoded part, find the real format and read the information stored inside the file.", "overview", saved)
    case.guide("Look for other deliveries", "Search the gateway log for further messages of the same origin.", "records", log)
    case.guide("Separate findings from open questions", "Name domains, servers and accounts. Write down which records would be needed to say more.", "report")
    case.hint("Similar domains are easy to confuse. Copy them letter by letter and compare the copies.", "A failed check needs a cause before it becomes a result. Compare two copies of the same message.", "The quotation in a message shows which version of the conversation its writer had.", "Check a signature on the stored bytes. A program that writes the message again can break long lines in another way, and then a good signature fails.")
    case.reflect(
        limitations=["Only one folder and three hours of the gateway log were collected. Earlier messages from the same server would not be visible.", "The second message, to the export desk, is not part of the evidence.", "The records of the supplier, the forwarder and the hosting company were not available. The evidence does not name the person behind the look-alike domain.", "DNS records and document properties can be changed by their owners at any time."],
        alternatives=["The conversation may have come from the list archive, from a forwarded copy or from the mailbox of any member.", "The time zone in the Date field may be a copied setting or the real one of the sender."],
        lesson="The genuine message failed a check, and the false one passed them all. The results speak about domains and servers. Ask first which domain a result belongs to.",
        explanation="The gateway accepted the message at 07:03:11 UTC from 203.0.113.77. This address may send for corvane-fitting.example, a domain without the s of the supplier's name, so SPF, DKIM and DMARC passed for that domain. The lowest Received field names the supplier's server, but its identifier belongs to the invoice message of 8 September. The supplier was imitated, and its mailbox was not used to send the message. The quotation contains the note of the shipment list, so the sender had the text of a list copy. The letter is a Word document that was made from the packing list of the same message. A second message went to the export desk. Whether somebody also read the supplier's mailbox stays open.")
    return case
