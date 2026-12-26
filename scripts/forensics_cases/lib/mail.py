"""RFC 5322 messages, MIME parts, Received chains, DKIM signatures and mbox files.

Signatures are real RSA-SHA256 signatures over synthetic domains. The keys are derived from a label, so the same label
always gives the same key and no key material is stored in the repository.
"""

from __future__ import annotations

import base64
import datetime as dt
import functools
import hashlib
import quopri
import random
import re

from .clock import UTC

DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]


def date(moment: dt.datetime, tz: dt.tzinfo = UTC) -> str:
    """``Mon, 02 Mar 2026 09:41:57 +0700``. Names are written out so that the locale cannot change them."""
    local = moment.astimezone(tz)
    minutes = int((local.utcoffset() or dt.timedelta()).total_seconds() // 60)
    return f"{DAYS[local.weekday()]}, {local.day:02d} {MONTHS[local.month - 1]} {local.year} {local.strftime('%H:%M:%S')} {'-' if minutes < 0 else '+'}{abs(minutes) // 60:02d}{abs(minutes) % 60:02d}"


def encoded_word(text: str, *, charset: str = "utf-8", q: bool = False) -> str:
    """RFC 2047 encoded word (up to about 45 bytes of text)."""
    raw = text.encode(charset)
    if q:
        body = "".join(chr(b) if chr(b).isalnum() and b < 128 else "_" if b == 32 else f"={b:02X}" for b in raw)
        return f"=?{charset.upper()}?Q?{body}?="
    return f"=?{charset.upper()}?B?{base64.b64encode(raw).decode()}?="


def address(name: str, email: str) -> str:
    if not name:
        return email
    shown = f'"{name}"' if name.isascii() else encoded_word(name)
    return f"{shown} <{email}>"


# -- MIME ------------------------------------------------------------------------------------------
def part(kind: str, data: bytes | str, *, name: str = "", encoding: str | None = None, disposition: str = "", charset: str = "utf-8", cid: str = "", modified: dt.datetime | None = None) -> tuple[list[tuple[str, str]], bytes]:
    """One MIME part. Text defaults to quoted-printable, everything else to Base64."""
    raw = data.replace("\r\n", "\n").replace("\n", "\r\n").encode(charset) if isinstance(data, str) else data
    encoding = encoding or ("quoted-printable" if kind.startswith("text/") and not name else "base64")
    params = f"; charset={charset}" if kind.startswith("text/") else ""
    if name:
        params += f'; name="{name}"' if name.isascii() else f'; name="{encoded_word(name)}"'
    headers = [("Content-Type", kind + params), ("Content-Transfer-Encoding", encoding)]
    if disposition or name:
        field = disposition or "attachment"
        if name:
            field += f'; filename="{name}"' if name.isascii() else "; filename*=UTF-8''" + "".join(chr(b) if chr(b).isalnum() and b < 128 or b in b"-._" else f"%{b:02X}" for b in name.encode())
        if modified:
            field += f'; modification-date="{date(modified)}"'
        headers.append(("Content-Disposition", field))
    if cid:
        headers.append(("Content-ID", f"<{cid}>"))
    if encoding == "base64":
        body = re.sub(rb"(.{76})", rb"\1\r\n", base64.b64encode(raw))
        body = body[:-2] if body.endswith(b"\r\n") else body
    elif encoding == "quoted-printable":
        body = b"\r\n".join(quopri.encodestring(line, quotetabs=False).replace(b"\n", b"\r\n") for line in raw.split(b"\r\n"))
    else:
        body = raw
    return headers, body


def multipart(subtype: str, parts: list[tuple[list[tuple[str, str]], bytes]], boundary: str, *, preamble: str = "") -> tuple[list[tuple[str, str]], bytes]:
    out = [preamble.encode() + b"\r\n"] if preamble else []
    for headers, body in parts:
        out.append(b"--" + boundary.encode() + b"\r\n" + _head(headers) + b"\r\n" + body + b"\r\n")
    out.append(b"--" + boundary.encode() + b"--\r\n")
    return [("Content-Type", f'multipart/{subtype}; boundary="{boundary}"')], b"".join(out)


def attached(message_bytes: bytes, *, name: str = "") -> tuple[list[tuple[str, str]], bytes]:
    """A forwarded message as a message/rfc822 part (never transfer-encoded)."""
    return [("Content-Type", "message/rfc822" + (f'; name="{name}"' if name else "")), ("Content-Disposition", "attachment" + (f'; filename="{name}"' if name else ""))], message_bytes


def _head(headers: list[tuple[str, str]]) -> bytes:
    return "".join(f"{name}: {value}\r\n" for name, value in headers).encode()


def fold(text: str, width: int = 76) -> str:
    """Folds a header value at spaces; continuation lines start with one tab."""
    lines, line = [], ""
    for word in text.split(" "):
        if line and len(line) + 1 + len(word) > width:
            lines.append(line)
            line = word
        else:
            line = f"{line} {word}" if line else word
    return "\r\n\t".join([*lines, line])


def message(headers: list[tuple[str, str]], root: tuple[list[tuple[str, str]], bytes]) -> bytes:
    """Header fields in the given order, then the MIME headers of the root part and its body."""
    extra = [] if any(name.lower() == "mime-version" for name, _ in headers) else [("MIME-Version", "1.0")]
    return _head([*headers, *extra, *root[0]]) + b"\r\n" + root[1]


def received(*, helo: str, rdns: str = "", ip: str = "", by: str, with_: str = "ESMTPS", id: str, for_: str = "", time: dt.datetime, tz: dt.tzinfo = UTC, tls: str = "") -> str:
    """Value of one Received field. A relay adds its own field at the top, so the newest hop comes first."""
    peer = f" ({rdns + ' ' if rdns else ''}[{ip}])" if ip else ""
    secure = f" ({tls})" if tls else ""
    target = f" for <{for_}>" if for_ else ""
    return f"from {helo}{peer}\r\n\tby {by} with {with_}{secure} id {id}{target};\r\n\t{date(time, tz)}"


# -- DKIM (RFC 6376, relaxed/relaxed, rsa-sha256) ----------------------------------------------------
def _prime(generator: random.Random, bits: int) -> int:
    small = [p for p in range(3, 2000, 2) if all(p % q for q in range(3, int(p**0.5) + 1, 2))]
    while True:
        value = generator.getrandbits(bits) | (3 << (bits - 2)) | 1
        if any(value % p == 0 for p in small) or (value - 1) % 65537 == 0:
            continue
        d, s = value - 1, 0
        while d % 2 == 0:
            d, s = d // 2, s + 1
        for _ in range(12):
            x = pow(generator.randrange(2, value - 1), d, value)
            if x in (1, value - 1):
                continue
            for _ in range(s - 1):
                x = x * x % value
                if x == value - 1:
                    break
            else:
                break
        else:
            return value


@functools.cache
def rsa_key(label: str, bits: int = 2048) -> tuple[int, int]:
    """(modulus, private exponent) derived from the label. For synthetic teaching domains only."""
    generator = random.Random(f"voltquest-dkim:{label}")
    p, q = _prime(generator, bits // 2), _prime(generator, bits // 2)
    return p * q, pow(65537, -1, (p - 1) * (q - 1))


def _der(tag: int, body: bytes) -> bytes:
    size = len(body)
    length = bytes([size]) if size < 128 else bytes([0x80 | (size.bit_length() + 7) // 8]) + size.to_bytes((size.bit_length() + 7) // 8, "big")
    return bytes([tag]) + length + body


def _integer(value: int) -> bytes:
    return _der(2, value.to_bytes(value.bit_length() // 8 + 1, "big"))


def dkim_record(label: str) -> str:
    """The DNS TXT record text a verifier needs for the key of ``label``."""
    modulus, _ = rsa_key(label)
    key = _der(0x30, _integer(modulus) + _integer(65537))
    info = _der(0x30, _der(0x30, bytes.fromhex("06092a864886f70d0101010500")) + _der(3, b"\0" + key))
    return f"v=DKIM1; k=rsa; p={base64.b64encode(info).decode()}"


def _relaxed_body(body: bytes) -> bytes:
    lines = [re.sub(rb"[ \t]+", b" ", line).rstrip(b" ") for line in body.replace(b"\r\n", b"\n").split(b"\n")]
    while lines and not lines[-1]:
        lines.pop()
    return b"".join(line + b"\r\n" for line in lines)


def _relaxed_header(name: str, value: str) -> str:
    return f"{name.lower()}:{re.sub(r'[ \t]+', ' ', value.replace(chr(13) + chr(10), '')).strip()}"


def dkim_sign(raw: bytes, *, domain: str, selector: str, time: dt.datetime, key: str = "", headers: tuple[str, ...] = ("From", "To", "Subject", "Date", "Message-ID", "MIME-Version")) -> bytes:
    """Returns the message with a DKIM-Signature field on top. ``key`` defaults to ``selector.domain``."""
    head, body = raw.split(b"\r\n\r\n", 1)
    fields = [(m.group(1), m.group(2)) for m in re.finditer(r"^([^\s:]+):[ \t]?((?:.|\r\n[ \t])*)", head.decode(), re.M)]
    chosen = []
    for name in headers:
        match = [item for item in fields if item[0].lower() == name.lower()]
        if match:
            chosen.append(match[-1])
    body_hash = base64.b64encode(hashlib.sha256(_relaxed_body(body)).digest()).decode()
    epoch = int(time.timestamp())
    value = f"v=1; a=rsa-sha256; c=relaxed/relaxed; d={domain}; s={selector};\r\n\tt={epoch}; h={':'.join(name.lower() for name, _ in chosen)};\r\n\tbh={body_hash};\r\n\tb="
    signed = "".join(_relaxed_header(n, v) + "\r\n" for n, v in chosen) + _relaxed_header("DKIM-Signature", value)
    modulus, private = rsa_key(key or f"{selector}.{domain}")
    size = (modulus.bit_length() + 7) // 8
    digest = bytes.fromhex("3031300d060960864801650304020105000420") + hashlib.sha256(signed.encode()).digest()
    block = b"\0\1" + b"\xff" * (size - len(digest) - 3) + b"\0" + digest
    signature = base64.b64encode(pow(int.from_bytes(block, "big"), private, modulus).to_bytes(size, "big")).decode()
    folded = "\r\n\t ".join(signature[i:i + 72] for i in range(0, len(signature), 72))
    return f"DKIM-Signature: {value}{folded}\r\n".encode() + raw


def prepend(raw: bytes, *fields: tuple[str, str]) -> bytes:
    """Adds trace fields on top, as each relay does; the first argument ends up as the topmost field."""
    return _head(list(fields)) + raw


# -- mbox ------------------------------------------------------------------------------------------
def mbox(messages: list[tuple[str, dt.datetime, bytes]]) -> bytes:
    """(envelope sender, delivery time, message) triples in mboxrd form with LF line ends."""
    out = []
    for sender, moment, raw in messages:
        stamp = moment.astimezone(UTC)
        text = re.sub(rb"^(>*From )", rb">\1", raw.replace(b"\r\n", b"\n"), flags=re.M)
        out.append(f"From {sender} {DAYS[stamp.weekday()]} {MONTHS[stamp.month - 1]} {stamp.day:2d} {stamp.strftime('%H:%M:%S')} {stamp.year}\n".encode() + text.rstrip(b"\n") + b"\n\n")
    return b"".join(out)
