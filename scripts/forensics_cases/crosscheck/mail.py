"""Writes mail samples and records how Python's email package, mailbox and dkimpy read them.

Run in a scratch environment that has dkimpy and cryptography (they are not project dependencies):
    <venv>/bin/python scripts/forensics_cases/crosscheck/mail.py
"""

from __future__ import annotations

import base64
import email
import email.policy
import email.utils
import hashlib
import importlib.metadata
import json
import mailbox
import sys
import tempfile
from email.message import EmailMessage
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT.parent))
import dkim  # noqa: E402
from cryptography.hazmat.primitives import serialization  # noqa: E402
from cryptography.hazmat.primitives.asymmetric import rsa  # noqa: E402

from forensics_cases.lib import mail  # noqa: E402
from forensics_cases.lib.clock import WIB, at  # noqa: E402

OUT = ROOT / "golden" / "mail"


def own_message() -> bytes:
    """Everything our writer can do: relays, nested multiparts, encoded names, a forwarded message and a signature."""
    sent = at("2026-03-02 09:41:57", WIB)
    inner = mail.message([("From", "ana@northwind.example"), ("To", "it@northwind.example"), ("Subject", mail.encoded_word("Re: Größe der Datei", q=True)), ("Date", mail.date(sent, WIB)), ("Message-ID", "<in-1@northwind.example>")], mail.part("text/plain", "Inner text.\n"))
    body = mail.multipart("mixed", [
        mail.multipart("alternative", [mail.part("text/plain", "Dear Ana,\n\nplease check the invoice. It costs € 1.250,00.\nFrom now on we use a new account.\n"),
                                       mail.part("text/html", '<html><body><p>Dear Ana,</p><p>please open <a href="https://bayleaf-billing.test/login?id=8841">https://www.bayleaf.example/invoices</a> or <a href=\'https://www.bayleaf.example/help\'>our help page</a>.</p></body></html>')], "=_alt"),
        mail.part("application/pdf", b"%PDF-1.4\n" + bytes(range(256)) * 3, name="invoice-8841.pdf", modified=sent),
        mail.part("application/octet-stream", b"\x00\x01\x02data", name="Rechnung März.bin"),
        mail.attached(inner, name="original.eml")], "=_mixed", preamble="This is a multi-part message in MIME format.")
    raw = mail.message([("Return-Path", "<bounce@mailer.bayleaf-billing.test>"), ("From", mail.address("Bayleaf Accounts", "accounts@bayleaf.example")), ("Reply-To", "accounts@bayleaf-billing.test"), ("To", mail.address("Ana Sørensen", "ana@northwind.example")),
                        ("Subject", mail.encoded_word("Invoice 8841 – overdue")), ("Date", mail.date(sent, WIB)), ("Message-ID", "<20260302.8841@bayleaf-billing.test>"), ("X-Mailer", "PHPMailer 6.9.1")], body)
    signed = mail.dkim_sign(raw, domain="bayleaf-billing.test", selector="s1", time=sent)
    return mail.prepend(signed,
                        ("Authentication-Results", "mx1.northwind.example;\r\n\tspf=pass (sender IP is 203.0.113.25) smtp.mailfrom=mailer.bayleaf-billing.test;\r\n\tdkim=pass (2048-bit key) header.d=bayleaf-billing.test header.s=s1;\r\n\tdmarc=fail (p=none) header.from=bayleaf.example"),
                        ("Received", mail.received(helo="mx1.northwind.example", rdns="mx1.northwind.example", ip="192.0.2.10", by="mail.northwind.example", with_="ESMTP", id="4Tq1Xy0ZzR", for_="ana@northwind.example", time=at("2026-03-02 02:42:07"))),
                        ("Received", mail.received(helo="out7.bayleaf-billing.test", rdns="vps25.hosting.example", ip="203.0.113.25", by="mx1.northwind.example", id="k22AgxYz1", time=at("2026-03-02 02:42:05"), tls="TLS1.3 cipher=TLS_AES_256_GCM_SHA384")),
                        ("Received", mail.received(helo="[198.51.100.77]", ip="198.51.100.77", by="out7.bayleaf-billing.test", with_="ESMTPSA", id="x9-20", time=at("2026-03-02 09:41:59", WIB), tz=WIB)))


def foreign_message() -> bytes:
    """A message composed by Python's email package, signed by dkimpy with simple canonicalization."""
    msg = EmailMessage(policy=email.policy.SMTP)
    msg["From"] = "Rafael Okoro <rafael@harbour.example>"
    msg["To"] = "Lea Brandt <lea@harbour.example>, dock@harbour.example"
    msg["Subject"] = "Lieferung für Halle 3: Übersicht und Fotos vom Verladen am Dienstagmorgen"
    msg["Date"] = email.utils.format_datetime(at("2026-05-12 06:30:00"))
    msg["Message-ID"] = "<a1@harbour.example>"
    msg.set_content("Hello Lea,\n\nsee the attached list.   \n\n.\nFrom the dock\n\n\n")
    msg.add_alternative("<p>Hello <b>Lea</b>, see <a href=\"https://files.harbour.example/x?a=1&amp;b=2\">the list</a>.</p>", subtype="html")
    msg.add_attachment("position;quantity\n1;20\n".encode("cp1252"), maintype="text", subtype="csv", filename="Übersicht der Lieferungen für die Halle 3 im zweiten Quartal 2026, endgültige Fassung.csv")
    raw = msg.as_bytes()
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    pem = key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.TraditionalOpenSSL, serialization.NoEncryption())
    public = base64.b64encode(key.public_key().public_bytes(serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo)).decode()
    (OUT / "foreign.txt").write_text(f'mail2024._domainkey.harbour.example. 3600 IN TXT ( "v=DKIM1; k=rsa; p={public[:200]}"\n    "{public[200:]}" )\n')
    return dkim.sign(raw, b"mail2024", b"harbour.example", pem, canonicalize=(b"simple", b"simple"), include_headers=[b"from", b"to", b"subject", b"date"]) + raw


def reading(raw: bytes, record: str) -> dict:
    msg = email.message_from_bytes(raw, policy=email.policy.default)
    parts = []

    def visit(node, section):
        if node.get_content_maintype() == "multipart":
            for index, child in enumerate(node.iter_parts(), 1):
                visit(child, f"{section}.{index}" if section else str(index))
            return
        data = node.get_payload(decode=True) if node.get_content_type() != "message/rfc822" else node.get_payload(0).as_bytes(policy=email.policy.SMTP)
        parts.append({"section": section or "1", "type": node.get_content_type(), "name": node.get_filename() or "", "size": len(data), "sha256": hashlib.sha256(data).hexdigest()})
    visit(msg, "")
    return {"headers": [[name, str(value)] for name, value in msg.items() if name.lower() in {"from", "to", "subject", "reply-to"}], "fields": len(msg.keys()), "date": msg["Date"].datetime.timestamp(), "parts": parts,
            "dkim": dkim.verify(raw, dnsfunc=lambda name, timeout=5: record.encode())}


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    own, foreign = own_message(), foreign_message()
    record_own = mail.dkim_record("s1.bayleaf-billing.test")
    zone = (OUT / "foreign.txt").read_text()
    record_foreign = "".join(zone.split('"')[1::2])
    changed = own.replace(b"please check", b"please verify")
    box = mail.mbox([("ana@northwind.example", at("2026-03-02 02:42:07"), own), ("rafael@harbour.example", at("2026-05-12 06:30:05"), foreign)])
    for name, data in {"own.eml": own, "foreign.eml": foreign, "changed.eml": changed, "two.mbox": box}.items():
        (OUT / name).write_bytes(data)
    with tempfile.TemporaryDirectory() as folder:
        (Path(folder) / "two.mbox").write_bytes(box)
        listed = [[m["Subject"], m["Message-ID"], len(m.get_payload()) if m.is_multipart() else 0] for m in mailbox.mbox(Path(folder) / "two.mbox")]
    golden = {"tools": {"python email": sys.version.split()[0], "dkimpy": importlib.metadata.version("dkimpy")},
              "samples": {"own.eml": {**reading(own, record_own), "record": record_own}, "foreign.eml": {**reading(foreign, record_foreign), "record": zone}, "changed.eml": {**reading(changed, record_own), "record": record_own}},
              "mbox": {"messages": len(listed), "ids": [item[1] for item in listed]}}
    (OUT / "golden.json").write_text(json.dumps(golden, ensure_ascii=False, indent=1) + "\n")
    print({name: (sample["dkim"], len(sample["parts"])) for name, sample in golden["samples"].items()}, golden["mbox"], golden["tools"])


if __name__ == "__main__":
    main()
