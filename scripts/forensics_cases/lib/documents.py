"""Small, valid office documents, PDFs and PNGs with controlled metadata. Standard library only."""

from __future__ import annotations

import datetime as dt
import io
import struct
import zipfile
import zlib
from xml.sax.saxutils import escape

from .clock import UTC, iso


def make_zip(files: list[tuple[str, bytes]], *, moment=(1980, 1, 1, 0, 0, 0), times: dict | None = None, store: bool = False) -> bytes:
    """Deterministic ZIP. ``times`` maps a name to an (y, m, d, h, mi, s) local DOS time."""
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        for name, data in files:
            info = zipfile.ZipInfo(name, (times or {}).get(name, moment))
            info.create_system = 3
            info.external_attr = (0o40755 << 16 | 0x10) if name.endswith("/") else 0o100644 << 16
            info.compress_type = zipfile.ZIP_STORED if store or name.endswith("/") else zipfile.ZIP_DEFLATED
            archive.writestr(info, data, compresslevel=9)
    return buffer.getvalue()


def docx(paragraphs: list[str], *, title: str, author: str, last_by: str, created: dt.datetime, modified: dt.datetime, revision: int = 1, company: str = "", minutes: int = 0, pages: int = 1) -> bytes:
    """A Word document that Word, LibreOffice and pandoc open: the minimum OOXML parts plus properties."""
    body = "".join(f"<w:p><w:r><w:t xml:space=\"preserve\">{escape(p)}</w:t></w:r></w:p>" for p in paragraphs)
    head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
    parts = [
        ("[Content_Types].xml", head + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>'),
        ("_rels/.rels", head + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>'),
        ("word/document.xml", head + f'<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>{body}<w:sectPr/></w:body></w:document>'),
        ("docProps/core.xml", head + '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">'
         f"<dc:title>{escape(title)}</dc:title><dc:creator>{escape(author)}</dc:creator><cp:lastModifiedBy>{escape(last_by)}</cp:lastModifiedBy><cp:revision>{revision}</cp:revision>"
         f'<dcterms:created xsi:type="dcterms:W3CDTF">{iso(created)}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">{iso(modified)}</dcterms:modified></cp:coreProperties>'),
        ("docProps/app.xml", head + f'<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Microsoft Office Word</Application><Company>{escape(company)}</Company><TotalTime>{minutes}</TotalTime><Pages>{pages}</Pages></Properties>'),
    ]
    return make_zip([(name, text.encode()) for name, text in parts])


def pdf(lines: list[str], *, title: str, author: str, producer: str, created: dt.datetime, modified: dt.datetime | None = None, tz: dt.tzinfo = UTC) -> bytes:
    """A one-page PDF 1.4 with an Info dictionary and a correct cross-reference table."""
    def date(moment: dt.datetime) -> str:
        local = moment.astimezone(tz)
        offset = int((local.utcoffset() or dt.timedelta()).total_seconds() // 60)
        return f"D:{local.strftime('%Y%m%d%H%M%S')}" + ("Z" if offset == 0 else f"{'-' if offset < 0 else '+'}{abs(offset) // 60:02d}'{abs(offset) % 60:02d}'")

    def string(value: str) -> str:
        return "(" + value.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)") + ")"

    content = "BT /F1 11 Tf 56 780 Td 15 TL\n" + "\n".join(f"{string(line)} Tj T*" for line in lines) + "\nET"
    objects = [
        "<< /Type /Catalog /Pages 2 0 R >>",
        "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
        f"<< /Length {len(content)} >>\nstream\n{content}\nendstream",
        "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
        f"<< /Title {string(title)} /Author {string(author)} /Producer {string(producer)} /CreationDate {string(date(created))} /ModDate {string(date(modified or created))} >>",
    ]
    out, offsets = "%PDF-1.4\n", []
    for number, body in enumerate(objects, 1):
        offsets.append(len(out))
        out += f"{number} 0 obj\n{body}\nendobj\n"
    xref = len(out)
    out += f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n" + "".join(f"{offset:010d} 00000 n \n" for offset in offsets)
    out += f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R /Info 6 0 R >>\nstartxref\n{xref}\n%%EOF\n"
    return out.encode("latin-1")


def png(width: int, height: int, pixel, *, text: dict[str, str] | None = None) -> bytes:
    """8-bit RGB PNG; ``pixel(x, y)`` returns an (r, g, b) tuple."""
    def chunk(kind: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))

    rows = b"".join(b"\0" + b"".join(bytes(pixel(x, y)) for x in range(width)) for y in range(height))
    out = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0))
    for key, value in (text or {}).items():
        out += chunk(b"tEXt", key.encode() + b"\0" + value.encode("latin-1"))
    return out + chunk(b"IDAT", zlib.compress(rows, 9)) + chunk(b"IEND", b"")


def plan_image(seed: int, width: int = 160, height: int = 112, **text) -> bytes:
    """A simple floor-plan style picture, different per seed, for previews and carving."""
    import random

    rng = random.Random(seed)
    rooms = [(rng.randrange(4, width - 50), rng.randrange(4, height - 36), rng.randrange(24, 46), rng.randrange(18, 32), (rng.randrange(120, 230), rng.randrange(140, 230), rng.randrange(150, 235))) for _ in range(7)]

    def pixel(x: int, y: int):
        if x < 3 or y < 3 or x >= width - 3 or y >= height - 3:
            return (40, 48, 60)
        for left, top, w, h, color in rooms:
            if left <= x < left + w and top <= y < top + h:
                return (40, 48, 60) if x in (left, left + w - 1) or y in (top, top + h - 1) else color
        return (245, 246, 248)

    return png(width, height, pixel, text={key.replace("_", " ").title(): value for key, value in text.items()})
