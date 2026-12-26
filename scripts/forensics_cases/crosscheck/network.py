"""Writes capture samples and records how Wireshark (tshark), tcpdump, scapy, dpkt and cryptography read them.

The tools are first compared with each other and with what the writer meant; any difference stops the script. What they agree on
goes to golden/network/, where network.test.js compares it with the JavaScript reader.

Run in a scratch environment that has scapy, dpkt and cryptography (they are not project dependencies). tshark and editcap come
from --tshark, the TSHARK variable or the PATH. A copy taken out of the Wireshark disk image works without installing it:
    <venv>/bin/python scripts/forensics_cases/crosscheck/network.py --tshark /path/to/tshark
"""

from __future__ import annotations

import argparse
import datetime as dt
import gzip
import hashlib
import importlib.metadata
import json
import os
import re
import shutil
import struct
import subprocess
import sys
import tempfile
import xml.etree.ElementTree as ET
from decimal import Decimal
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT.parent))
import dpkt  # noqa: E402
from cryptography import x509  # noqa: E402

os.environ.setdefault("SCAPY_USE_LIBPCAP", "no")
from scapy.all import ARP, DNS, DNSQR, DNSRR, ICMP, IP, TCP, UDP, Dot1Q, Ether, ICMPv6EchoRequest, ICMPv6ND_NA, ICMPv6ND_NS, ICMPv6NDOptDstLLAddr, ICMPv6NDOptSrcLLAddr, IPv6, IPv6ExtHdrDestOpt, PcapNgReader, PcapReader, Raw, fragment, wrpcap, wrpcapng  # noqa: E402

from forensics_cases.lib import network  # noqa: E402
from forensics_cases.lib.clock import at  # noqa: E402
from forensics_cases.lib.network import Capture  # noqa: E402

OUT = ROOT / "golden" / "network"
#: Wireshark leaves checksums unchecked by default because of offloading, and joins IP fragments. The lab checks the first and
#: does not do the second, so tshark is told to do the same.
OPTIONS = ["ip.check_checksum:TRUE", "tcp.check_checksum:TRUE", "udp.check_checksum:TRUE", "ip.defragment:FALSE"]
sha256 = lambda data: hashlib.sha256(data).hexdigest()  # noqa: E731
later = lambda start, seconds: start + dt.timedelta(seconds=seconds)  # noqa: E731


# -- samples our writer makes ------------------------------------------------------------------
def lan_basics() -> Capture:
    """Address assignment, name resolution and reachability in one small network."""
    c, t = Capture("golden/lan"), at("2026-03-02 02:00:00")
    gw = c.host("gw", "192.168.20.1", ip6="fd00:20::1", system="device")
    pc = c.host("ws-14", "192.168.20.14", ip6="fd00:20::14", system="windows")
    nas = c.host("nas", "192.168.20.30", ip6="fd00:20::30")
    ns = c.host("ns1", "192.0.2.53", ip6="2001:db8:53::53", via=gw, hops=3)
    c.dhcp(pc, gw, at=t, hostname="WS-14", resolver=ns.ip, domain="example.test", vendor="MSFT 5.0")
    c.arp(pc, gw, at=later(t, 2))
    c.arp(pc, "192.168.20.99", at=later(t, 2.4), answered=False)
    c.arp_reply(nas, pc, at=later(t, 3), claims=gw.ip)
    c.ping(pc, nas, at=later(t, 4), count=3, lost=(2,))
    c.ping(nas, ns, at=later(t, 8), count=2, ip6=True)
    answers = [("www.example.test", "CNAME", 300, "edge.example.test"), ("edge.example.test", "A", 60, "203.0.113.20"), ("edge.example.test", "A", 60, "203.0.113.21")]
    soa = [("example.test", "SOA", 300, ("ns1.example.test", "hostmaster.example.test", 2026030201, 7200, 3600, 1209600, 300))]
    for i, (name, kind, options) in enumerate([
        ("www.example.test", "A", dict(answers=answers)), ("www.example.test", "AAAA", dict(answers=[answers[0], ("edge.example.test", "AAAA", 60, "2001:db8::20")], ip6=True)),
        ("example.test", "MX", dict(answers=[("example.test", "MX", 3600, (10, "mail.example.test")), ("example.test", "MX", 3600, (20, "backup.example.test"))])),
        ("example.test", "TXT", dict(answers=[("example.test", "TXT", 3600, ["v=spf1 ip4:203.0.113.0/24 -all"]), ("example.test", "TXT", 3600, ["first part, ", "second part"])], edns=1232)),
        ("nope.example.test", "A", dict(rcode="NXDOMAIN", authority=soa)), ("20.113.0.203.in-addr.arpa", "PTR", dict(answers=[("20.113.0.203.in-addr.arpa", "PTR", 3600, "edge.example.test")])),
        ("_ldap._tcp.example.test", "SRV", dict(answers=[("_ldap._tcp.example.test", "SRV", 600, (0, 100, 389, "dc1.example.test"))])), ("broken.example.test", "A", dict(rcode="SERVFAIL")),
        ("silent.example.test", "A", dict(answered=False)), ("NS1.example.test", "NS", dict(answers=[("example.test", "NS", 3600, "ns1.example.test")])),
    ]):
        c.dns(pc, ns, name, kind, at=later(t, 11 + i * 0.4), **options)
    probe = c.udp(pc, nas, 50001, 40000, b"status?", at=later(t, 16))
    c.unreachable(nas, probe, pc, at=later(t, 16.0007))
    c.udp(pc, nas, 50001, 40001, b"", at=later(t, 16.5))
    return c


def web_transfer() -> tuple[Capture, dict]:
    """Keep-alive, compressed and chunked answers, a file that arrives out of order, an upload and an answer without a length."""
    c, t = Capture("golden/web"), at("2026-03-02 08:12:30")
    gw = c.host("gw", "192.168.20.1", system="device")
    pc = c.host("ws-14", "192.168.20.14", ip6="2001:db8:20::14", system="windows")
    web = c.host("files.example.test", "203.0.113.20", ip6="2001:db8::20", via=gw, hops=9)
    pi = c.host("sensor-3", "192.168.20.77", system="linux")
    page = ("<html><title>Plan</title>" + "<p>Pump room schedule, week 10.</p>" * 220 + "</html>").encode()
    pdf = b"%PDF-1.4\n" + network.noise("golden/web/pdf", 30_000) + b"\n%%EOF\n"
    upload = b'{"station": 3, "values": [' + b", ".join(b"%d" % value for value in range(400)) + b"]}"
    form = b"--b1\r\nContent-Disposition: form-data; name=\"file\"; filename=\"notes.txt\"\r\nContent-Type: text/plain\r\n\r\nvalve 7 checked\r\n--b1--\r\n"
    get, answer, host = network.http_request, network.http_response, "files.example.test"
    first = c.tcp(pc, web, 80, [
        (">", get("GET", "/plans/week-10.html?view=full", host)), ("<", answer(200, page, gzip=True, chunk=900, date=later(t, 1)), 0.03),
        (">", get("GET", "/files/invoice%20March.pdf", host, headers=[("Referer", "http://files.example.test/plans/week-10.html")]), 1.2), ("<", answer(200, pdf, content_type="application/pdf", headers=[("Last-Modified", "Fri, 27 Feb 2026 15:00:00 GMT")]), 0.004),
        (">", get("GET", "/style.css", host, headers=[("If-Modified-Since", "Mon, 23 Feb 2026 09:00:00 GMT")]), 0.4), ("<", answer(304), 0.002),
        (">", get("HEAD", "/files/archive.zip", host), 0.2), ("<", answer(200, content_type="application/zip", headers=[("Content-Type", "application/zip")]).replace(b"Content-Length: 0", b"Content-Length: 88123"), 0.002),
    ], at=t, reorder=[(3, 12)], retransmit=[(3, 3)], comment="Opened from the task list")
    second = c.tcp(pi, web, 8080, [
        (">", get("POST", "/api/readings", host, body=upload, content_type="application/json", agent="sensor/1.4")), ("<", answer(201, b'{"ok": true}', content_type="application/json"), 0.01),
        (">", get("PUT", "/api/notes", host, body=form, content_type="multipart/form-data; boundary=b1", agent="sensor/1.4"), 0.1), ("<", answer(204), 0.01),
    ], at=later(t, 4), close="server")
    third = c.tcp(pc, web, 80, [(">", get("GET", "/status", host)), ("<", answer(200, b"line one\nline two\n" * 40, content_type="text/plain", length=False), 0.02)], at=later(t, 6), ip6=True, close="server")
    # Two requests in one packet, answered by two messages in one packet, and an error page.
    fourth = c.tcp(pc, web, 80, [(">", get("GET", "/a.txt", host) + get("GET", "/b.txt", host)), ("<", answer(200, b"alpha", content_type="text/plain") + answer(404, b"no such file", content_type="text/plain"), 0.02)], at=later(t, 8), close="none")
    c.tcp(pc, web, 80, [(">", get("GET", "/late", host))], at=later(t, 9), close="reset")
    return c, dict(files=[page, pdf, upload, b'{"ok": true}', form, b"line one\nline two\n" * 40, b"alpha", b"no such file"], sessions=[first, second, third, fourth], comment="Opened from the task list")


MAIL = b"""From: Ana <ana@example.test>
To: Lea <lea@example.test>
Subject: Schedule
 for week 10
Date: Mon, 02 Mar 2026 09:15:00 +0700
Message-ID: <w10@example.test>

Hello Lea,

.start with the pump room
..then the roof
.
Bye
"""


def tls_mail() -> tuple[Capture, dict]:
    """TLS sessions of three kinds of client, a certificate chain, a mail delivery, and connections that fail."""
    c, t = Capture("golden/tls"), at("2026-03-02 09:15:00")
    gw = c.host("gw", "192.168.20.1", system="device")
    pc, cam = c.host("ws-14", "192.168.20.14", system="windows"), c.host("camera-2", "192.168.20.41", system="device")
    srv, mx = c.host("app.example.test", "203.0.113.80", via=gw, hops=11), c.host("mx.example.test", "198.51.100.25", via=gw, hops=7)
    ca = dict(issuer="Teaching Issuing CA", issuer_organization="VoltQuest")
    chain = [network.certificate("app.example.test", start=at("2026-02-01 00:00:00"), end=at("2026-05-02 00:00:00"), names=("app.example.test", "www.app.example.test"), organization="Example", country="ID", **ca),
             network.certificate("Teaching Issuing CA", start=at("2024-01-01 00:00:00"), end=at("2052-01-01 00:00:00"), organization="VoltQuest", country="ID", issuer="Teaching Root", issuer_organization="VoltQuest", authority=True)]
    own = [network.certificate("camera.local", start=at("2020-01-01 00:00:00"), end=at("2021-01-01 00:00:00"), organization="Unnamed device")]
    c.tcp(pc, srv, 443, network.tls_session("app.example.test", version="1.2", certificates=chain, alpn="http/1.1", exchange=((620, 5200), (300, 900)), label="golden/tls/a"), at=t)
    c.tcp(pc, srv, 443, network.tls_session("app.example.test", version="1.3", exchange=((900, 16000),), label="golden/tls/b"), at=later(t, 2))
    c.tcp(pc, srv, 8443, network.tls_session("updates.example.test", version="1.3", profile="library", label="golden/tls/c"), at=later(t, 4), close="reset")
    c.tcp(cam, srv, 443, network.tls_session("", version="1.2", profile="device", certificates=own, label="golden/tls/d"), at=later(t, 6), mss=536)
    c.tcp(pc, srv, 443, [(">", network.tls_record(22, network.client_hello("old.example.test", profile="device", label="golden/tls/e"), 0x0301)), ("<", network.tls_record(21, b"\x02\x46"), 0.002)], at=later(t, 7), close="server")
    c.tcp(pc, mx, 25, network.smtp_messages(MAIL, sender="ana@example.test", recipients=["lea@example.test", "dock@example.test"], client="ws-14.example.test", server="mx.example.test"), at=later(t, 8))
    c.tcp(pc, mx, 2525, at=later(t, 10), outcome="refused")
    c.tcp(pc, mx, 587, at=later(t, 10.5), outcome="silent")
    return c, dict(mail=MAIL.replace(b"\n", b"\r\n"), certificates=[*chain, *own])


def damaged_session() -> tuple[Capture, dict]:
    """What a real capture often lacks: lost segments, a missing start, checksums the network card fills in, reused ports."""
    c, t = Capture("golden/damaged"), at("2026-03-02 10:00:00")
    gw = c.host("gw", "192.168.20.1", system="device")
    pc, web = c.host("ws-14", "192.168.20.14", system="linux", tap=True, offload=True), c.host("web", "203.0.113.20", via=gw, hops=9)
    other = c.host("ws-15", "192.168.20.15", system="windows")
    data, get, answer = network.noise("golden/damaged/file", 12_000), network.http_request, network.http_response
    c.tcp(pc, web, 80, [(">", get("GET", "/firmware.bin", "web.example.test")), ("<", answer(200, data, content_type="application/octet-stream"), 0.02)], at=t, drop=[(1, 4)])
    c.tcp(other, web, 80, [(">", get("GET", "/log.txt", "web.example.test")), ("<", answer(200, b"0123456789abcde\n" * 700, content_type="text/plain", chunk=3000), 0.02), (">", get("GET", "/next.txt", "web.example.test"), 0.5), ("<", answer(200, b"after the gap", content_type="text/plain"), 0.02)], at=later(t, 2), drop=[(1, 2)])
    c.tcp(other, web, 80, [(">", get("GET", "/early.bin", "web.example.test")), ("<", answer(200, data[:9000], content_type="application/octet-stream"), 0.02), (">", get("GET", "/later.txt", "web.example.test"), 0.3), ("<", answer(200, b"visible answer", content_type="text/plain"), 0.02)], at=later(t, 4), begin=(1, 3))
    # Start numbers just below 2^32, so the sequence numbers wrap inside the file.
    c.tcp(other, web, 80, [(">", get("GET", "/wrap.bin", "web.example.test")), ("<", answer(200, data, content_type="application/octet-stream"), 0.02)], at=later(t, 6), isn=(0xFFFFFFF0, 0xFFFFF000), sport=50100, reorder=[(1, 2)])
    c.tcp(other, web, 80, [(">", get("GET", "/again.txt", "web.example.test")), ("<", answer(200, b"same ports, new connection", content_type="text/plain"), 0.02)], at=later(t, 9), sport=50100, close="reset")
    broken = c.tcp(other, web, 80, [(">", get("GET", "/flipped.txt", "web.example.test")), ("<", answer(200, b"one byte of this answer changed on the way", content_type="text/plain"), 0.02)], at=later(t, 11))
    frame = broken.messages[1].frames[0]
    frame.data = frame.data[:-5] + b"#" + frame.data[-4:]
    return c, dict(file=data, changed=frame)


def lost_messages() -> tuple[Capture, dict]:
    """Connections that go on after a lost header, and connections without a complete handshake. Pairing requests with responses
    by counting them would put a file under the address of another request here."""
    c, t = Capture("golden/lost"), at("2026-03-02 12:00:00")
    pc, web = c.host("ws-14", "192.168.20.14", tap=True), c.host("web", "203.0.113.20", hops=9)
    long = [("Content-Security-Policy", "default-src 'self'; " + "img-src https://img.example.test " * 60)]
    ask = lambda name, headers=(): (">", network.http_request("GET", f"/{name}.bin", "files.example.test", headers=headers), 0.4)  # noqa: E731
    give = lambda name, size, headers=(): ("<", network.http_response(200, network.noise(f"golden/lost/{name}", size), content_type="application/octet-stream", headers=headers))  # noqa: E731
    three = [ask("one"), give("one", 3000), ask("two"), give("two", 2000), ask("three"), give("three", 1000)]
    web_sessions = [
        c.tcp(pc, web, 80, three, at=t, drop=[(1, 0)]),
        c.tcp(pc, web, 80, three, at=later(t, 10), drop=[(2, 0)]),
        c.tcp(pc, web, 80, [ask("one"), give("one", 3000, long), *three[2:]], at=later(t, 20), drop=[(1, 1)]),
        c.tcp(pc, web, 80, [ask("one", [("Cookie", "note=" + "b" * 3000)]), *three[1:4]], at=later(t, 30), drop=[(0, 1)]),
        c.tcp(pc, web, 80, three, at=later(t, 40), begin=(1, 1)),
    ]
    talk = [(">", b"hello"), ("<", b"answer")]
    silent, half, oneway, late = (c.tcp(pc, web, 47001 + i, talk if i != 1 else (), close="none" if i == 1 else "client", at=later(t, 50 + i)) for i in range(4))
    for frame in [silent.frames[1], half.frames[2], *(frame for frame in oneway.frames if frame.data[26:30] == network.packed(web.ip)), late.frames[0]]:
        c.drop(frame)
    c.tcp(pc, web, 47005, outcome="refused", at=later(t, 54))
    c.tcp(pc, web, 47006, outcome="silent", at=later(t, 55))
    return c, dict(sessions=web_sessions)


def fieldlink() -> tuple[Capture, dict]:
    """The fictional protocol of the dissector exercise, on a port no tool assigns a meaning to."""
    c, t = Capture("golden/fieldlink"), at("2026-03-02 11:00:00")
    hub, node = c.host("hub", "192.168.60.1"), c.host("node-7", "192.168.60.7", system="device")
    fl, blob = network.fieldlink, network.noise("golden/fieldlink/file", 5000)
    up = [fl("hello", 1, b"node=7\nfirmware=2.1.0\n")] + [fl("reading", 2 + i, network.fieldlink_reading(later(t, i), 1 + i % 2, 21.5 + i / 4)) for i in range(4)] + [fl("chunk", 6 + i, network.fieldlink_chunk(i * 2000, blob[i * 2000:(i + 1) * 2000])) for i in range(3)] + [fl("goodbye", 9)]
    down = [fl("accept", 1, b"interval=5\n"), fl("receipt", 2, struct.pack("!I", 8))]
    c.tcp(node, hub, 47123, [(">", up[0]), ("<", down[0], 0.004), (">", b"".join(up[1:5]), 0.5), (">", b"".join(up[5:8]), 0.5), ("<", down[1], 0.004), (">", up[8], 0.1)], at=t)
    return c, dict(up=b"".join(up), down=b"".join(down))


# -- samples other software makes --------------------------------------------------------------
def scapy_packets() -> list:
    """Packets our writer cannot make: VLAN tags, neighbour discovery, fragments, extension headers, IP options, DNS over TCP."""
    a, b, base = "02:00:00:00:00:0a", "02:00:00:00:00:0b", Decimal("1772445600.123456")
    lan, down = Ether(src=a, dst=b), Ether(src=b, dst=a)
    query = bytes(DNS(id=0x1234, rd=1, qd=DNSQR(qname="big.example.test", qtype="TXT")))
    reply = bytes(DNS(id=0x1234, qr=1, rd=1, ra=1, qd=DNSQR(qname="big.example.test", qtype="TXT"), an=DNSRR(rrname="big.example.test", type="TXT", ttl=30, rdata=[b"x" * 200, b"y" * 200])))
    seg = lambda up, seq, ack, flags, data=b"", options=(): (lan / IP(src="192.0.2.10", dst="192.0.2.53", id=seq & 0xFFFF) / TCP(sport=40000, dport=53, seq=seq, ack=ack, flags=flags, options=list(options), window=64000) if up else down / IP(src="192.0.2.53", dst="192.0.2.10", id=seq & 0xFFFF) / TCP(sport=53, dport=40000, seq=seq, ack=ack, flags=flags, options=list(options), window=65000)) / Raw(data)  # noqa: E731
    framed = struct.pack("!H", len(reply)) + reply
    packets = [
        Ether(src=a, dst="ff:ff:ff:ff:ff:ff") / ARP(op=1, hwsrc=a, psrc="0.0.0.0", pdst="192.0.2.10"), Ether(src=a, dst="ff:ff:ff:ff:ff:ff") / ARP(op=1, hwsrc=a, psrc="192.0.2.10", pdst="192.0.2.10"), Ether(src=a, dst="ff:ff:ff:ff:ff:ff") / ARP(op=2, hwsrc=a, hwdst="ff:ff:ff:ff:ff:ff", psrc="192.0.2.10", pdst="192.0.2.10"),
        lan / Dot1Q(vlan=20, prio=3) / IP(src="192.0.2.10", dst="192.0.2.20", ttl=64) / UDP(sport=50000, dport=40000) / b"tagged",
        lan / IPv6(src="2001:db8::a", dst="ff02::1:ff00:b", hlim=255) / ICMPv6ND_NS(tgt="2001:db8::b") / ICMPv6NDOptSrcLLAddr(lladdr=a), down / IPv6(src="2001:db8::b", dst="2001:db8::a", hlim=255) / ICMPv6ND_NA(tgt="2001:db8::b", R=0, S=1, O=1) / ICMPv6NDOptDstLLAddr(lladdr=b),
        lan / IPv6(src="2001:db8::a", dst="2001:db8::b") / IPv6ExtHdrDestOpt() / UDP(sport=50000, dport=40000) / b"after an extension header", lan / IPv6(src="2001:db8::a", dst="2001:db8::b") / ICMPv6EchoRequest(id=7, seq=1, data=b"unanswered"),
        *fragment(lan / IP(src="192.0.2.10", dst="192.0.2.20", id=777) / UDP(sport=50000, dport=40000) / Raw(b"f" * 3000), fragsize=1480),
        down / IP(src="192.0.2.1", dst="192.0.2.10") / ICMP(type=11, code=0) / IP(src="192.0.2.10", dst="198.51.100.9", ttl=1) / UDP(sport=50001, dport=33434) / b"trace",
        lan / IP(src="192.0.2.10", dst="192.0.2.20", options=[("NOP")] * 4) / TCP(sport=50002, dport=40000, flags="S", seq=1, options=[("MSS", 1400), ("NOP", None), ("WScale", 7), ("Timestamp", (111, 0)), ("SAckOK", b"")]),
        lan / IP(src="192.0.2.10", dst="192.0.2.20", chksum=0x1234) / UDP(sport=50003, dport=40000) / b"bad header sum", lan / IP(src="192.0.2.10", dst="192.0.2.20") / UDP(sport=50003, dport=40000, chksum=0) / b"no sum", lan / IP(src="192.0.2.10", dst="192.0.2.20", proto=47) / Raw(bytes(12)),
        seg(True, 1000, 0, "S", options=[("MSS", 1460)]), seg(False, 9000, 1001, "SA", options=[("MSS", 1460)]), seg(True, 1001, 9001, "A"), seg(True, 1001, 9001, "PA", struct.pack("!H", len(query)) + query),
        seg(False, 9001, 1003 + len(query), "A", framed[:300]), seg(False, 9301, 1003 + len(query), "PA", framed[300:]), seg(True, 1003 + len(query), 9001 + len(framed), "FA"), seg(False, 9001 + len(framed), 1004 + len(query), "FA"), seg(True, 1004 + len(query), 9002 + len(framed), "A"),
    ]
    out = []
    for i, packet in enumerate(packets):
        packet = Ether(bytes(packet))
        packet.time = base + i * Decimal("0.010101")
        out.append(packet)
    return out


# -- how other tools read a file ---------------------------------------------------------------
#: Tree fields that are left out of the golden file: notes of tshark itself, values that repeat another field, and the inside of
#: transferred files (JSON, form data), which is not a job of the packet view.
SKIPPED = ("_ws.", "json.", "mime_multipart.", "media.", "ber.", "tcp.time_", "tcp.flags.str", "tcp.completeness", "tcp.pdu", "tcp.segment", "udp.time_", "tcp.analysis", "tls.handshake.random_", "tls.handshake.ja4", "dhcp.option.padding")
#: Certificates are compared with the cryptography package. Of their fields, only the ones the lab shows are kept.
CERTIFICATE_FIELDS = {"x509af.serialNumber", "x509af.issuer", "x509af.subject", "x509af.notBefore", "x509af.notAfter", "x509ce.dNSName", "x509af.subjectPublicKey", "x509af.algorithm.id"}


class Tshark:
    def __init__(self, path: str):
        self.path, self.version = path, subprocess.run([path, "--version"], capture_output=True, text=True, check=True).stdout.splitlines()[0]

    def run(self, file: Path, *args: str, text: bool = True):
        prefs = [part for option in OPTIONS for part in ("-o", option)]
        return subprocess.run([self.path, "-n", "-2", *prefs, "-r", str(file), *args], capture_output=True, text=text, check=True).stdout

    def fields(self, file: Path, *names: str, where: str = "", every: str = "a") -> list[dict]:
        rows = self.run(file, *(["-Y", where] if where else []), "-T", "fields", "-E", f"occurrence={every}", "-E", "aggregator=/s" if every == "x" else "aggregator=|", *(part for name in names for part in ("-e", name)))
        return [dict(zip(names, line.split("\t"))) for line in rows.split("\n") if line]

    def trees(self, file: Path) -> list[list]:
        """The visible fields of every frame: [name, offset, length, text], plus the value where the text does not hold it. The XML
        is tshark's own output for the samples above, so the standard parser is enough."""
        out = []
        for packet in ET.fromstring(self.run(file, "-T", "pdml", text=False)).findall("packet"):
            rows, stack = [], [proto for proto in reversed(packet) if proto.get("name") not in ("geninfo", "frame")]
            while stack:
                node = stack.pop()
                name, text, value = node.get("name") or "", (node.get("showname") or "")[:160], (node.get("show") or "")[:80]
                if node.get("hide") == "yes":
                    continue
                if node.tag == "field" and name and (not name.startswith(SKIPPED) or name in ("tcp.segments", "tcp.analysis.flags")) and (not name.startswith(("x509", "pkix")) or name in CERTIFICATE_FIELDS):
                    rows.append([name, int(node.get("pos") or 0), int(node.get("size") or 0), text, *([value] if value.strip() not in text else [])])
                stack.extend(reversed(node))
            out.append(rows)
        return out

    def hierarchy(self, file: Path) -> list[list]:
        """[depth, protocol, frames, bytes] of the protocol hierarchy statistics."""
        rows = re.findall(r"^( *)([\w.-]+) +frames:(\d+) bytes:(\d+)$", self.run(file, "-q", "-z", "io,phs"), re.M)
        return [[len(indent) // 2, name, int(frames), int(size)] for indent, name, frames, size in rows]

    def follow(self, file: Path, stream: int) -> list[bytes]:
        """Bytes of both directions of a TCP stream; direction 0 is the sender of the first frame."""
        sides = [bytearray(), bytearray()]
        for line in self.run(file, "-q", "-z", f"follow,tcp,raw,{stream}").splitlines():
            if re.fullmatch(r"\t?(?:[0-9a-f]{2})+", line):
                sides[line.startswith("\t")] += bytes.fromhex(line.strip())
        return [bytes(side) for side in sides]

    def objects(self, file: Path, kind: str) -> list[bytes]:
        with tempfile.TemporaryDirectory() as folder:
            self.run(file, "-q", "--export-objects", f"{kind},{folder}")
            return [path.read_bytes() for path in sorted(Path(folder).iterdir())]


FRAME = ["frame.number", "frame.time_epoch", "frame.len", "frame.cap_len", "_ws.col.def_src", "_ws.col.def_dst", "_ws.col.Protocol", "_ws.col.Info", "ip.src", "ip.dst", "ipv6.src", "ipv6.dst", "tcp.srcport", "tcp.dstport", "udp.srcport", "udp.dstport", "tcp.stream", "udp.stream", "tcp.len", "tcp.checksum.status", "udp.checksum.status", "ip.checksum.status", "frame.comment", "icmp.type", "icmpv6.type", "ip.flags.mf", "ip.frag_offset"]


def is_fragment(row: dict) -> bool:
    return row["ip.flags.mf"] in ("1", "True") or row["ip.frag_offset"] not in ("", "0")


def endpoints(row: dict) -> list:
    """Addresses and ports. An ICMP error quotes the ports of another packet, and a fragment has none that count."""
    quoted = row["icmp.type"] or row["icmpv6.type"] or is_fragment(row)
    return [row["ip.src"] or row["ipv6.src"], row["ip.dst"] or row["ipv6.dst"], *([0, 0] if quoted else [int(row["tcp.srcport"] or row["udp.srcport"] or 0), int(row["tcp.dstport"] or row["udp.dstport"] or 0)])]


def nanoseconds(value) -> int:
    whole, _, part = str(value).partition(".")
    return int(whole) * 10**9 + int(part[:9].ljust(9, "0") or 0)


def read_scapy(file: Path) -> list[list]:
    out = []
    with (PcapNgReader if file.suffix == ".pcapng" else PcapReader)(str(file)) as reader:
        for packet in reader:
            network_layer = packet.getlayer(IP) or packet.getlayer(IPv6)
            part = packet.haslayer(IP) and (packet[IP].frag or packet[IP].flags.MF)
            port = None if part else next((packet[layer] for layer in (TCP, UDP) if packet.haslayer(layer)), None)
            out.append([nanoseconds(packet.time), getattr(network_layer, "src", ""), getattr(network_layer, "dst", ""), getattr(port, "sport", 0), getattr(port, "dport", 0)])
    return out


def read_dpkt(file: Path) -> list[list]:
    """dpkt stops at the first layer it does not know, which leaves the ports at 0. Times are floats, good to a microsecond."""
    out = []
    with file.open("rb") as stream:
        for moment, data in dpkt.pcap.UniversalReader(stream):
            layer = dpkt.ethernet.Ethernet(data).data
            known = isinstance(layer, (dpkt.ip.IP, dpkt.ip6.IP6))
            first = not isinstance(layer, dpkt.ip.IP) or not (layer.offset or layer.mf)
            port = layer.data if known and first and isinstance(layer.data, (dpkt.tcp.TCP, dpkt.udp.UDP)) else None
            show = dpkt.utils.inet_to_str if hasattr(dpkt.utils, "inet_to_str") else None
            out.append([round(float(moment) * 1e6), show(layer.src) if known else "", show(layer.dst) if known else "", port.sport if port else 0, port.dport if port else 0])
    return out


def read_tcpdump(file: Path) -> list[list]:
    """Time, addresses and ports from tcpdump's text output. Frames without an IP header keep empty addresses. Times are compared
    in microseconds: Apple's tcpdump 4.99.1 prints wrong digits for PCAPNG in nanosecond mode, also for files editcap wrote."""
    lines = subprocess.run(["tcpdump", "-nn", "-tt", "-r", str(file)], capture_output=True, text=True, check=True).stdout.splitlines()
    out = []
    for line in lines:
        head = re.match(r"(\d+\.\d+) (.*)", line)
        if not head:
            continue  # a second line of the same packet
        ends = re.search(r"\bIP6? (\S+) > (\S+):(?:\s|$)", head[2])
        split = lambda end: end.rsplit(".", 1) if (end.count(".") == 4 or ":" in end and "." in end) else [end, "0"]  # noqa: E731
        (a, x), (b, y) = (split(ends[1]), split(ends[2])) if ends else (("", "0"), ("", "0"))
        after = re.search(r" DSTOPT (\d+) > (\d+):", head[2])  # ports behind an IPv6 extension header
        x, y = after.groups() if after else (x, y)
        out.append([nanoseconds(head[1]), a, b, int(x), int(y)])
    return out


def same(label: str, left, right) -> None:
    if left != right:
        if isinstance(left, list) and isinstance(right, list):
            pairs = [(i, a, b) for i, (a, b) in enumerate(zip(left, right)) if a != b]
            raise SystemExit(f"{label}: {len(left)} and {len(right)} items, first differences {pairs[:4]}")
        raise SystemExit(f"{label}: {left!r} is not {right!r}")


# -- calculations that do not use any of the tools ---------------------------------------------
def ja3(record: bytes) -> tuple[str, str]:
    """JA3 straight from the bytes of a ClientHello record, as the method's authors describe it: version, ciphers, extensions,
    groups and point formats in decimal, without GREASE values, hashed with MD5."""
    hello = record[5 + 4:]
    grease = lambda value: value & 0x0F0F == 0x0A0A and value >> 8 == value & 0xFF  # noqa: E731
    words = lambda data: [value for (value,) in struct.iter_unpack("!H", data) if not grease(value)]  # noqa: E731
    version, o = struct.unpack("!H", hello[:2])[0], 34 + 1 + hello[34]
    size = struct.unpack("!H", hello[o:o + 2])[0]
    ciphers, o = words(hello[o + 2:o + 2 + size]), o + 2 + size
    o += 1 + hello[o] + 2
    codes, groups, formats = [], [], []
    while o + 4 <= len(hello):
        code, size = struct.unpack("!HH", hello[o:o + 4])
        body, o = hello[o + 4:o + 4 + size], o + 4 + size
        if not grease(code):
            codes.append(code)
        groups = words(body[2:]) if code == 10 else groups
        formats = list(body[1:]) if code == 11 else formats
    text = ",".join([str(version), *("-".join(map(str, part)) for part in (ciphers, codes, groups, formats))])
    return text, hashlib.md5(text.encode()).hexdigest()


# -- golden data -------------------------------------------------------------------------------
def dns_rows(shark: Tshark, file: Path) -> list[dict]:
    names = ["frame.number", "dns.id", "dns.flags.response", "dns.qry.name", "dns.qry.type", "dns.flags.rcode", "dns.a", "dns.aaaa", "dns.cname", "dns.mx.mail_exchange", "dns.txt", "dns.ns", "dns.ptr.domain_name", "dns.srv.target", "dns.resp.ttl", "dns.response_to", "dns.time"]
    rows = shark.fields(file, *names, where="dns")
    return [{name: value for name, value in row.items() if value} for row in rows]


def check_dns(file: Path, rows: list[dict]) -> int:
    """The names and answers dpkt and scapy find in the UDP messages have to be the ones tshark reports."""
    found, count = {int(row["frame.number"]): row for row in rows}, 0
    with file.open("rb") as stream:
        for number, (_, data) in enumerate(dpkt.pcap.UniversalReader(stream), 1):
            ether = dpkt.ethernet.Ethernet(data)
            if number not in found or not isinstance(getattr(ether.data, "data", None), dpkt.udp.UDP):
                continue
            row, count = found[number], count + 1
            for tool, (name, rcode, a, aaaa, cname, mx) in {"dpkt": dns_by_dpkt(ether.data.data.data), "scapy": dns_by_scapy(ether.data.data.data)}.items():
                same(f"{file.name} frame {number} DNS by {tool}", [name.lower(), str(rcode), a, aaaa, cname, mx],
                     [row["dns.qry.name"].lower(), row.get("dns.flags.rcode", "0"), *(row[key].split("|") if key in row else [] for key in ("dns.a", "dns.aaaa", "dns.cname", "dns.mx.mail_exchange"))])
    return count


def dns_by_dpkt(data: bytes) -> tuple:
    message, show = dpkt.dns.DNS(data), dpkt.utils.inet_to_str
    pick = lambda kind, read: [read(item) for item in message.an if item.type == kind]  # noqa: E731
    return message.qd[0].name, message.rcode, pick(1, lambda i: show(i.rdata)), pick(28, lambda i: show(i.rdata)), pick(5, lambda i: i.cname), pick(15, lambda i: i.mxname)


def dns_by_scapy(data: bytes) -> tuple:
    message, name = DNS(data), lambda value: value.decode().rstrip(".")
    answers = list(message.an or [])
    pick = lambda kind, read: [read(item) for item in answers if item.type == kind]  # noqa: E731
    return name(message.qd[0].qname), message.rcode, pick(1, lambda i: i.rdata), pick(28, lambda i: i.rdata), pick(5, lambda i: name(i.rdata)), pick(15, lambda i: name(i.exchange))


def http_rows(shark: Tshark, file: Path) -> list[dict]:
    names = ["frame.number", "http.request.method", "http.request.uri", "http.host", "http.user_agent", "http.response.code", "http.content_type", "http.request_in", "http.response_in", "http.file_data"]
    out = []
    for row in shark.fields(file, *names, where="http"):
        bodies = [bytes.fromhex(part.replace(":", "")) for part in row.pop("http.file_data").split("|") if part]
        out.append({name: value for name, value in row.items() if value} | ({"bodies": [[len(body), sha256(body)] for body in bodies]} if bodies else {}))
    return out


def tls_rows(shark: Tshark, file: Path) -> list[dict]:
    names = ["frame.number", "tcp.stream", "tls.handshake.type", "tls.handshake.extensions_server_name", "tls.handshake.extensions_alpn_str", "tls.handshake.ja3_full", "tls.handshake.ja3", "tls.handshake.ja3s_full", "tls.handshake.ja3s", "tls.handshake.ciphersuite", "tls.handshake.extensions.supported_version"]
    return [{name: value for name, value in row.items() if value} for row in shark.fields(file, *names, where="tls.handshake.type")]


def certificate_facts(data: bytes) -> dict:
    item = x509.load_der_x509_certificate(data)
    show = lambda name: ", ".join(f"{part.rfc4514_attribute_name}={part.value}" for part in reversed(list(name)))  # noqa: E731
    try:
        names = item.extensions.get_extension_for_class(x509.SubjectAlternativeName).value.get_values_for_type(x509.DNSName)
    except x509.ExtensionNotFound:
        names = []
    return dict(sha256=sha256(data), subject=show(item.subject), issuer=show(item.issuer), start=item.not_valid_before_utc.strftime("%Y-%m-%dT%H:%M:%SZ"), until=item.not_valid_after_utc.strftime("%Y-%m-%dT%H:%M:%SZ"),
                serial=f"{item.serial_number:x}", alternatives=names, key=f"RSA {item.public_key().key_size} bits", authority=bool(item.extensions.get_extension_for_class(x509.BasicConstraints).value.ca))


def covering(trees: dict[str, list[list]]) -> dict[str, dict[str, list]]:
    """The few frames that together show every field name of all samples: always the one that adds the most new names."""
    left = {(name, index + 1): {row[0] for row in rows} for name, frames in trees.items() for index, rows in enumerate(frames)}
    out: dict[str, dict[str, list]] = {}
    while left:
        best = max(left, key=lambda key: (len(left[key]), -key[1]))
        fresh = left.pop(best)
        if not fresh:
            break
        out.setdefault(best[0], {})[str(best[1])] = trees[best[0]][best[1] - 1]
        left = {key: names - fresh for key, names in left.items()}
    return {name: dict(sorted(frames.items(), key=lambda item: int(item[0]))) for name, frames in sorted(out.items())}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--tshark", default=os.environ.get("TSHARK") or shutil.which("tshark"), help="path of tshark")
    parser.add_argument("--editcap", default=os.environ.get("EDITCAP") or shutil.which("editcap"), help="path of editcap")
    args = parser.parse_args()
    if not args.tshark or not args.editcap:
        raise SystemExit("tshark and editcap are needed: see the top of this file")
    shark = Tshark(args.tshark)
    if OUT.exists():
        shutil.rmtree(OUT)
    OUT.mkdir(parents=True)

    lan, (web, web_plan), (tls, tls_plan), (damaged, damaged_plan), (lost, lost_plan), (link, link_plan) = lan_basics(), web_transfer(), tls_mail(), damaged_session(), lost_messages(), fieldlink()
    machine = dict(hardware="Teaching laptop", system="Windows 11 (24H2)", application="VoltQuest capture writer", interface="Ethernet 2", description="Office network")
    own = {
        "lan-basics.pcap": (lan, lan.pcap()), "lan-basics-big-endian.pcap": (lan, lan.pcap(big_endian=True, nanoseconds=True)), "web-transfer.pcapng": (web, web.pcapng(**machine, capture_filter="ip or ip6", comment="Copied from switch port 12", dropped=3)),
        "tls-mail.pcap": (tls, tls.pcap(nanoseconds=True)), "damaged-session.pcap": (damaged, damaged.pcap()), "cut-short.pcapng": (web, web.pcapng(snaplen=300, nanoseconds=False, names=False, dropped=None)), "fieldlink.pcap": (link, link.pcap()),
        "lost-messages.pcap": (lost, lost.pcap()),
    }
    for name, (_, data) in own.items():
        (OUT / name).write_bytes(data)
    packets = scapy_packets()
    wrpcap(str(OUT / "scapy.pcap"), packets)
    wrpcap(str(OUT / "scapy-big-endian.pcap"), packets, endianness=">")
    wrpcapng(str(OUT / "scapy.pcapng"), packets)
    subprocess.run([args.editcap, "-F", "pcapng", str(OUT / "lan-basics.pcap"), str(OUT / "editcap.pcapng")], check=True, capture_output=True)
    (OUT / "flows.csv").write_bytes(web.flows_csv())

    samples, trees, checks = {}, {}, {}
    for file in sorted(OUT.glob("*.pcap*")):
        rows, count = shark.fields(file, *FRAME, every="f"), {}
        readings = [[nanoseconds(row["frame.time_epoch"]), *endpoints(row)] for row in rows]
        for name, read in (("tcpdump", read_tcpdump), ("scapy", read_scapy)):
            theirs, unit = read(file), 1000 if name == "tcpdump" else 1
            theirs = [[*other[:3], 0, 0] if is_fragment(row) else other for row, other in zip(rows, theirs, strict=True)]
            same(f"{file.name}: tshark and {name}", [[row[0] // unit, *row[1:]] for row in readings], [[row[0] // unit, *row[1:]] for row in theirs])
            count[name] = len(theirs)
        # dpkt: whole microseconds, and only the layers it can follow.
        theirs = read_dpkt(file)
        same(f"{file.name}: frame count by dpkt", len(theirs), len(rows))
        for mine, other in zip(readings, theirs):
            assert abs(mine[0] / 1000 - other[0]) <= 2, (file.name, mine, other)
            same(f"{file.name}: endpoints by dpkt", mine[1:3], other[1:3])
            assert other[3:] == [0, 0] or other[3:] == mine[3:], (file.name, mine, other)
        count["dpkt"] = len(theirs)
        dns = dns_rows(shark, file)
        count["dns"] = check_dns(file, dns)
        tree, malformed = shark.trees(file), [int(row["frame.number"]) for row in shark.fields(file, "frame.number", where="_ws.malformed")]
        streams = sorted({int(row["tcp.stream"]) for row in rows if row["tcp.stream"]})
        samples[file.name] = dict(
            sha256=sha256(file.read_bytes()), malformed=malformed,
            frames=[[str(nanoseconds(row["frame.time_epoch"])), row["_ws.col.def_src"], row["_ws.col.def_dst"], row["_ws.col.Protocol"], int(row["frame.len"]), row["_ws.col.Info"], *(int(row[key]) if row[key] else None for key in ("tcp.stream", "udp.stream"))] for row in rows],
            checksums={row["frame.number"]: [row[key] for key in ("ip.checksum.status", "tcp.checksum.status", "udp.checksum.status")] for row in rows if "0" in (row["ip.checksum.status"], row["tcp.checksum.status"], row["udp.checksum.status"])},
            comments={row["frame.number"]: row["frame.comment"] for row in rows if row["frame.comment"]}, dns=dns, http=http_rows(shark, file), tls=tls_rows(shark, file), hierarchy=shark.hierarchy(file),
            follow={str(index): [[len(side), sha256(side)] for side in shark.follow(file, index)] for index in streams} if not re.match("damaged|cut|lost", file.name) else {},
            # Bits: 1 SYN, 2 SYN-ACK, 4 ACK, 8 data, 16 FIN, 32 RST. The last frame of a stream has the final value.
            completeness={row["tcp.stream"]: int(row["tcp.completeness"]) for row in shark.fields(file, "tcp.stream", "tcp.completeness", where="tcp and not icmp")},
        )
        trees[file.name] = tree
        checks[file.name] = count

    # What the writer meant has to be what the tools found.
    bodies = [body for row in samples["web-transfer.pcapng"]["http"] for body in row.get("bodies", [])]
    same("HTTP bodies", bodies, [[len(data), sha256(data)] for data in web_plan["files"]])
    exported = shark.objects(OUT / "web-transfer.pcapng", "http")
    same("files tshark exports", sorted(sha256(data) for data in exported), sorted(sha256(data) for data in web_plan["files"]))
    stream = web_plan["sessions"][0]
    same("stream index", web.stream(web_plan["sessions"][2]), int(shark.fields(OUT / "web-transfer.pcapng", "tcp.stream", where=f"tcp.port == {web_plan['sessions'][2].sport}")[0]["tcp.stream"]))
    same("gzip round trip", gzip.decompress(network.gzip_bytes(web_plan["files"][0])), web_plan["files"][0])
    same("message frame", web.number(stream.messages[3].done), next(int(row["frame.number"]) for row in samples["web-transfer.pcapng"]["http"] if row.get("http.content_type") == "application/pdf"))

    # Each captured response belongs to the request before it, also where headers are missing.
    found = {int(row["frame.number"]): row.get("http.request_in", "") for row in samples["lost-messages.pcap"]["http"] if "http.response.code" in row}
    meant = {}
    for session in lost_plan["sessions"]:
        for request, response in zip(session.messages[::2], session.messages[1::2]):
            if response.done:
                meant[lost.number(response.done)] = str(lost.number(request.done)) if request.done else ""
    same("requests of the responses", dict(sorted(meant.items())), found)

    # The mail: tshark's raw stream, with the transfer dots removed by a separate implementation.
    mail_stream = next(int(row["tcp.stream"]) for row in shark.fields(OUT / "tls-mail.pcap", "tcp.stream", where="smtp"))
    dialogue = shark.follow(OUT / "tls-mail.pcap", mail_stream)[0]
    sent = dialogue.split(b"DATA\r\n", 1)[1].split(b"\r\n.\r\n", 1)[0] + b"\r\n"
    received = b"".join(line[1:] if line.startswith(b".") else line for line in sent.splitlines(keepends=True))
    same("mail message", received, tls_plan["mail"])

    # JA3 from the raw records, next to tshark's own value.
    hellos = []
    for row in (row for row in samples["tls-mail.pcap"]["tls"] if row["tls.handshake.type"] == "1"):
        side = shark.follow(OUT / "tls-mail.pcap", int(row["tcp.stream"]))[0]
        text, digest = ja3(side[:5 + struct.unpack("!H", side[3:5])[0]])
        same("JA3", [text, digest], [row["tls.handshake.ja3_full"], row["tls.handshake.ja3"]])
        hellos.append(digest)
    chain = [certificate_facts(data) for data in tls_plan["certificates"]]
    same("certificates in the capture", sorted(sha256(data) for data in shark.objects(OUT / "tls-mail.pcap", "x509af")), sorted(item["sha256"] for item in chain))

    parsed = network.fieldlink_parse(link_plan["up"])
    same("Field Link streams", shark.follow(OUT / "fieldlink.pcap", 0), [link_plan["up"], link_plan["down"]])
    same("Field Link messages", [(item["sequence"], item["valid"]) for item in parsed], [(i, True) for i in range(1, 10)])
    same("frames with a wrong checksum", list(samples["damaged-session.pcap"]["checksums"]), [str(damaged.number(damaged_plan["changed"]))])

    tcpdump = subprocess.run(["tcpdump", "--version"], capture_output=True, text=True)
    golden = dict(
        tools={"tshark": shark.version, "tcpdump": " / ".join((tcpdump.stdout + tcpdump.stderr).splitlines()[:2]), "python": sys.version.split()[0], **{name: importlib.metadata.version(name) for name in ("scapy", "dpkt", "cryptography")}},
        options=OPTIONS, compared=checks, samples=samples, certificates=chain, mail=dict(sha256=sha256(tls_plan["mail"]), size=len(tls_plan["mail"])), damaged=dict(size=len(damaged_plan["file"]), sha256=sha256(damaged_plan["file"])),
    )
    (OUT / "golden.json").write_text(json.dumps(golden, separators=(",", ":"), ensure_ascii=False).replace('"samples":{', '\n"samples":{').replace('},"', '},\n"') + "\n")
    (OUT / "trees.json").write_text("{\n" + ",\n".join(f'"{name}":{{\n' + ",\n".join(f'"{number}":{json.dumps(rows, separators=(",", ":"), ensure_ascii=False)}' for number, rows in frames.items()) + "}" for name, frames in covering(trees).items()) + "\n}\n")
    for path in sorted(OUT.iterdir()):
        print(f"{path.stat().st_size:8} {path.name}")
    print(json.dumps(golden["tools"], indent=1), json.dumps(checks, indent=1), sep="\n")


if __name__ == "__main__":
    main()
