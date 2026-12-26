"""Network evidence: Ethernet frames, TCP sessions and the messages inside them, written as PCAP or PCAPNG files.

A ``Capture`` keeps hosts and timed frames. A case describes conversations (a lookup, a download, a TLS session) and this
module fills in what a network stack would: lengths, checksums, sequence numbers, acknowledgements, padding and timing.
Frames are sorted by time when a file is written, so sessions may overlap; ``number`` gives the frame number in that file.

    cap = Capture("first-capture")
    gw = cap.host("gw", "192.168.20.1")
    ws = cap.host("ws-14", "192.168.20.14", system="windows", tap=True)
    web = cap.host("web", "203.0.113.20", via=gw, hops=9)
    cap.dns(ws, gw, "files.example.test", answers=[("files.example.test", "A", 300, web.ip)], at=start)
    get = cap.tcp(ws, web, 80, [(">", http_request("GET", "/plan.pdf", "files.example.test")), ("<", http_response(200, pdf))], at=later(start, seconds=1))
    data, frame = cap.pcap(), cap.number(get.messages[1].done)

Everything is repeatable: numbers that would be random come from SHA-256 of the capture's seed. Nothing here is a real key:
TLS randoms, key shares, moduli, signatures and "encrypted" records are such bytes, so there is nothing to decrypt.
Addresses belong in documentation or private ranges, and every MAC address has the locally administered bit set.
"""

from __future__ import annotations

import datetime as dt
import hashlib
import ipaddress
import struct
import zlib
from dataclasses import dataclass, field

from .clock import UTC, iso, micros

ICMP, TCP, UDP, ICMPV6 = 1, 6, 17, 58
FIN, SYN, RST, PSH, ACK = 1, 2, 4, 8, 16
BROADCAST = "ff:ff:ff:ff:ff:ff"
OTHER = {">": "<", "<": ">"}
#: What a receiver can see of the sending system: initial TTL and TCP options. ``window`` is the scaled value after the handshake.
SYSTEMS = {
    "linux": dict(ttl=64, scale=7, window=501, stamps=True, sack=True),
    "windows": dict(ttl=128, scale=8, window=1026, stamps=False, sack=True),
    "device": dict(ttl=255, scale=None, window=5744, stamps=False, sack=False),
}


def noise(label: str, size: int) -> bytes:
    """Repeatable bytes that look random: SHA-256 of a label in counter mode. Public by design, so never a secret."""
    return b"".join(hashlib.sha256(f"{label}/{i}".encode()).digest() for i in range(size // 32 + 1))[:size]


def pick(label: str, low: int, high: int) -> int:
    return low + int.from_bytes(noise(label, 7), "big") % (high - low + 1)


def checksum(data: bytes) -> int:
    """Internet checksum (RFC 1071)."""
    data += b"\0" * (len(data) % 2)
    total = sum(struct.unpack(f"!{len(data) // 2}H", data))
    while total >> 16:
        total = (total & 0xFFFF) + (total >> 16)
    return ~total & 0xFFFF


def packed(address: str) -> bytes:
    return ipaddress.ip_address(address).packed


def mac_bytes(address: str) -> bytes:
    return bytes.fromhex(address.replace(":", ""))


@dataclass(eq=False)
class Host:
    """One network interface. ``via`` and ``hops`` describe a remote host: its frames carry the router's MAC and a lower TTL."""

    name: str
    ip: str
    mac: str
    ip6: str = ""
    system: str = "linux"
    via: Host | None = None
    hops: int = 0
    tap: bool = False
    offload: bool = False
    ident: int = 0
    port: int = 0
    boot: int = 0

    @property
    def link(self) -> str:
        return self.via.mac if self.via else self.mac

    @property
    def ttl(self) -> int:
        return SYSTEMS[self.system]["ttl"] - self.hops


@dataclass(eq=False)
class Frame:
    us: int
    data: bytes
    order: int
    comment: str = ""

    @property
    def time(self) -> dt.datetime:
        return dt.datetime(1970, 1, 1, tzinfo=UTC) + dt.timedelta(microseconds=self.us)


@dataclass(eq=False)
class Message:
    """One application message of a session. ``frames`` holds None for a segment that is not in the capture."""

    way: str
    data: bytes
    frames: list = field(default_factory=list)

    @property
    def done(self) -> Frame | None:
        """The frame after which the whole message has been captured: readers list a message there. None when a segment is missing."""
        return None if not self.frames or None in self.frames else max(self.frames, key=lambda frame: (frame.us, frame.order))

    @property
    def first(self) -> Frame | None:
        """The first captured frame of the message. An HTTP message with a gap in its body is listed where its header ends, which is
        this frame for a header of one segment. When segment 0 is missing the header is lost with it: then readers list no message,
        and the bytes that were captured are only in the stream file."""
        return next((frame for frame in self.frames if frame), None)


@dataclass(eq=False)
class Session:
    client: Host
    server: Host
    sport: int
    dport: int
    frames: list[Frame] = field(default_factory=list)
    messages: list[Message] = field(default_factory=list)

    @property
    def start(self) -> dt.datetime:
        return min(self.frames, key=lambda frame: (frame.us, frame.order)).time

    @property
    def end(self) -> dt.datetime:
        return max(self.frames, key=lambda frame: (frame.us, frame.order)).time


class Capture:
    """Builds one capture. Pass ``seed`` a fixed text such as the case id; it decides every generated number."""

    def __init__(self, seed: str):
        self.seed, self.hosts, self._frames, self._count = seed, {}, [], 0

    # -- hosts and frames ----------------------------------------------------------------------
    def host(self, name: str, ip: str, *, ip6: str = "", system: str = "linux", via: Host | None = None, hops: int = 0, tap: bool = False, offload: bool = False, mac: str = "") -> Host:
        """``tap`` marks the machine that recorded the capture: its own frames are seen before the network card pads them and,
        with ``offload``, before the card fills in TCP and UDP checksums. That is the usual reason for "bad" checksums."""
        label = f"{self.seed}/host/{name}"
        mac = mac or ":".join(f"{byte:02x}" for byte in b"\x02" + noise(label, 5))
        host = Host(name, ip, mac, ip6, system, via, hops, tap, offload, ident=pick(f"{label}/id", 1, 0xF000), port=pick(f"{label}/port", 49200, 60000), boot=pick(f"{label}/boot", 1 << 20, 1 << 30))
        assert name not in self.hosts, f"host {name} exists"
        self.hosts[name] = host
        return host

    def frame(self, at: dt.datetime | int, data: bytes, *, comment: str = "") -> Frame:
        """Appends raw Ethernet bytes. ``at`` is an aware datetime or microseconds since 1970."""
        item = Frame(at if isinstance(at, int) else micros(at), data, len(self._frames) + self._count, comment)
        self._frames.append(item)
        return item

    def drop(self, frame: Frame) -> None:
        """Removes a frame, as if the capture missed it."""
        self._frames.remove(frame)
        self._count += 1

    @property
    def frames(self) -> list[Frame]:
        return sorted(self._frames, key=lambda frame: (frame.us, frame.order))

    def number(self, frame: Frame) -> int:
        """Frame number in the written file, starting at 1. Call it after the last frame has been added."""
        if frame not in self._frames:
            raise ValueError("not a frame of this capture: it was dropped, or it is the done of a message with a missing segment")
        return self.frames.index(frame) + 1

    def ref(self, evidence: str, frame: Frame) -> str:
        return f"{evidence}#frame/{self.number(frame)}"

    def stream(self, session: Session) -> int:
        """TCP stream index as Wireshark and the workbench count it: connections in the order of their first frame, from 0. The
        bytes of a direction are in ``/streams/tcp-N-client.bin`` and ``-server.bin``. Call it after the last frame has been added."""
        first, live, count = min(session.frames, key=lambda frame: (frame.us, frame.order)), {}, 0
        for frame in self.frames:
            data, kind = frame.data, int.from_bytes(frame.data[12:14], "big")
            if kind == 0x0800 and data[23] == TCP:
                head, a, b = 14 + (data[14] & 15) * 4, data[26:30], data[30:34]
            elif kind == 0x86DD and data[20] == TCP:
                head, a, b = 54, data[22:38], data[38:54]
            else:
                continue
            key = frozenset((a + data[head:head + 2], b + data[head + 2:head + 4]))
            isn = data[head + 4:head + 8] if data[head + 13] & (SYN | ACK) == SYN else None
            if key not in live or (isn and live[key][1] != isn):  # the same ports with a new start number are a new connection
                live[key], count = (count, isn), count + 1
            if frame is first:
                return live[key][0]
        raise ValueError("the session has no frame in this capture")

    def _next(self, label: str) -> str:
        self._count += 1
        return f"{self.seed}/{label}/{self._count}"

    def _port(self, host: Host) -> int:
        host.port = 49152 + (host.port - 49152 + pick(self._next("port"), 1, 6)) % 16000
        return host.port

    def _ip(self, at, src: Host, dst: Host, protocol: int, body: bytes, *, sum_at: int | None = None, ip6: bool = False, source: str = "", target: str = "", link: str = "", ttl: int | None = None, comment: str = "") -> Frame:
        """Wraps a transport segment in IP and Ethernet and fills in its checksum at ``sum_at``."""
        a, b = packed(source or (src.ip6 if ip6 else src.ip)), packed(target or (dst.ip6 if ip6 else dst.ip))
        if sum_at is not None:
            pseudo = b"" if protocol == ICMP else a + b + (struct.pack("!I3xB", len(body), protocol) if ip6 else struct.pack("!xBH", protocol, len(body)))
            if src.tap and src.offload and protocol in (TCP, UDP):
                value = ~checksum(pseudo) & 0xFFFF  # the kernel leaves the pseudo-header sum; the network card does the rest
            else:
                value = checksum(pseudo + body)
                value = 0xFFFF if value == 0 and protocol == UDP else value  # in UDP a zero means "no checksum"
            body = body[:sum_at] + struct.pack("!H", value) + body[sum_at + 2:]
        life = src.ttl if ttl is None else ttl
        if ip6:
            header, kind = struct.pack("!IHBB", 6 << 28, len(body), protocol, life) + a + b, 0x86DD
        else:
            src.ident = src.ident % 0xFFFF + 1
            header = struct.pack("!BBHHHBBH", 0x45, 0, 20 + len(body), src.ident, 0x4000 if protocol == TCP else 0, life, protocol, 0) + a + b
            header, kind = header[:10] + struct.pack("!H", checksum(header)) + header[12:], 0x0800
        return self._ether(at, src, link or dst.link, kind, header + body, comment)

    def _ether(self, at, src: Host, to: str, kind: int, payload: bytes, comment: str = "") -> Frame:
        data = mac_bytes(to) + mac_bytes(src.link) + struct.pack("!H", kind) + payload
        return self.frame(at, data if src.tap else data.ljust(60, b"\0"), comment=comment)  # 60 bytes: the Ethernet minimum without the check sequence

    # -- link and network layer ----------------------------------------------------------------
    def arp(self, asker: Host, target: Host | str, *, at: dt.datetime, answered: bool = True) -> tuple[Frame, Frame | None]:
        """Who-has request and, when ``answered``, the reply. ``target`` may be an address without a host."""
        address = target if isinstance(target, str) else target.ip
        ask = self._ether(at, asker, BROADCAST, 0x0806, struct.pack("!HHBBH", 1, 0x0800, 6, 4, 1) + mac_bytes(asker.mac) + packed(asker.ip) + bytes(6) + packed(address))
        return ask, self.arp_reply(target, asker, at=ask.us + pick(self._next("arp"), 180, 900)) if answered and isinstance(target, Host) else None

    def arp_reply(self, sender: Host, to: Host, *, at, claims: str = "") -> Frame:
        """An ARP reply. ``claims`` names another address, for evidence of a forged or duplicated address."""
        return self._ether(at, sender, to.mac, 0x0806, struct.pack("!HHBBH", 1, 0x0800, 6, 4, 2) + mac_bytes(sender.mac) + packed(claims or sender.ip) + mac_bytes(to.mac) + packed(to.ip))

    def ping(self, src: Host, dst: Host, *, at: dt.datetime, count: int = 4, interval: float = 1.0, rtt: float = 0.018, lost: tuple[int, ...] = (), ip6: bool = False) -> list[tuple[Frame, Frame | None]]:
        """ICMP or ICMPv6 echo. ``lost`` lists the requests (from 1) that get no reply."""
        ident, out = pick(self._next("ping"), 1, 0xFFFF), []
        body = b"abcdefghijklmnopqrstuvwabcdefghi" if src.system == "windows" else bytes(range(0x10, 0x48))
        kinds, protocol = ((128, 129), ICMPV6) if ip6 else ((8, 0), ICMP)
        for sequence in range(1, count + 1):
            when = micros(at) + round((sequence - 1) * interval * 1e6)
            ask, reply = (struct.pack("!BBHHH", kind, 0, 0, ident, sequence) + body for kind in kinds)
            request = self._ip(when, src, dst, protocol, ask, sum_at=2, ip6=ip6)
            delay = round(rtt * 1e6) + pick(self._next("rtt"), 0, 900)
            out.append((request, None if sequence in lost else self._ip(when + delay, dst, src, protocol, reply, sum_at=2, ip6=ip6)))
        return out

    def unreachable(self, sender: Host, original: Frame, to: Host, *, at: dt.datetime | int, code: int = 3) -> Frame:
        """ICMP destination unreachable (code 3: port). It quotes the IPv4 header and eight bytes of the original packet."""
        return self._ip(at, sender, to, ICMP, struct.pack("!BBHI", 3, code, 0, 0) + original.data[14:14 + 28], sum_at=2)

    def udp(self, src: Host, dst: Host, sport: int, dport: int, payload: bytes, *, at: dt.datetime | int, ip6: bool = False, comment: str = "", **raw) -> Frame:
        return self._ip(at, src, dst, UDP, struct.pack("!HHHH", sport, dport, 8 + len(payload), 0) + payload, sum_at=6, ip6=ip6, comment=comment, **raw)

    # -- UDP services --------------------------------------------------------------------------
    def dns(self, client: Host, server: Host, name: str, kind: str = "A", *, at: dt.datetime, answers=(), authority=(), rcode: str = "NOERROR", rtt: float = 0.012, answered: bool = True, ip6: bool = False, edns: int = 0, sport: int = 0) -> tuple[Frame, Frame | None]:
        """A query and its response. ``answers`` and ``authority`` hold (name, type, ttl, data) records, see ``dns_message``."""
        ident, sport = pick(self._next("dns"), 1, 0xFFFF), sport or self._port(client)
        ask = self.udp(client, server, sport, 53, dns_message(ident, name, kind, edns=edns), at=at, ip6=ip6)
        if not answered:
            return ask, None
        delay = round(rtt * 1e6) + pick(self._next("rtt"), 0, 700)
        return ask, self.udp(server, client, 53, sport, dns_message(ident, name, kind, response=True, answers=answers, authority=authority, rcode=rcode, edns=edns), at=ask.us + delay, ip6=ip6)

    def dhcp(self, client: Host, server: Host, *, at: dt.datetime, hostname: str = "", mask: str = "255.255.255.0", router: str = "", resolver: str = "", domain: str = "", lease: int = 86400, vendor: str = "") -> list[Frame]:
        """Discover, offer, request and acknowledgement that give ``client`` its address."""
        ident, when, out = pick(self._next("dhcp"), 1 << 24, (1 << 32) - 1), micros(at), []
        asks = [(55, bytes([1, 3, 6, 15, 51]))] + ([(12, hostname.encode())] if hostname else []) + ([(60, vendor.encode())] if vendor else [])
        gives = [(54, packed(server.ip)), (51, struct.pack("!I", lease)), (1, packed(mask)), (3, packed(router or server.ip)), (6, packed(resolver or server.ip))] + ([(15, domain.encode())] if domain else [])
        wants = [(61, b"\x01" + mac_bytes(client.mac)), (50, packed(client.ip))]
        for kind, options, wait in ((1, wants + asks, 0), (2, gives, 1200), (3, [wants[0], wants[1], (54, packed(server.ip)), *asks], 5400), (5, gives, 1500)):
            reply = kind in (2, 5)
            body = struct.pack("!BBBBIHH", 2 if reply else 1, 1, 6, 0, ident, 0, 0x8000) + bytes(4) + (packed(client.ip) if reply else bytes(4)) + (packed(server.ip) if reply else bytes(4)) + bytes(4)
            body += mac_bytes(client.mac).ljust(16, b"\0") + bytes(192) + b"\x63\x82\x53\x63" + b"".join(bytes([code, len(value)]) + value for code, value in [(53, bytes([kind])), *options]) + b"\xff"
            when += wait and wait + pick(self._next("rtt"), 0, 500)
            src, dst, ports = (server, client, (67, 68)) if reply else (client, server, (68, 67))
            out.append(self.udp(src, dst, *ports, body.ljust(300, b"\0"), at=when, source=server.ip if reply else "0.0.0.0", target="255.255.255.255", link=BROADCAST))
        return out

    # -- TCP -----------------------------------------------------------------------------------
    def tcp(self, client: Host, server: Host, dport: int, messages=(), *, at: dt.datetime, sport: int = 0, rtt: float = 0.024, mss: int = 1460, close: str = "client", outcome: str = "open",
            retransmit=(), reorder=(), drop=(), begin: tuple[int, int] | None = None, ip6: bool = False, isn: tuple[int, int] | None = None, comment: str = "") -> Session:
        """One connection built from application messages.

        ``messages`` holds ``(">", data)`` from the client and ``("<", data)`` from the server, optionally with a third value:
        seconds the sender waits first. ``close`` is client, server, reset or none; ``outcome`` is open, refused or silent.
        Faults name segments as (message, segment), both from 0:

        - ``retransmit``: the segment is captured, never acknowledged, and sent again after a timeout;
        - ``reorder``: the segment arrives just after the next one. Wireshark and the workbench call it "Out-Of-Order" only when it
          comes within one round trip of the last packet from the other side, so choose a segment from the second flight on
          (number 10 or higher); after a longer pause of the sender both tools say "Retransmission";
        - ``drop``: the receiver got the segment but the capture did not, so its bytes are missing from the evidence;
        - ``begin``: the capture started when this segment was sent, so the handshake and everything earlier is missing.
        """
        assert close in {"client", "server", "reset", "none"} and outcome in {"open", "refused", "silent"}
        label, session = self._next("tcp"), Session(client, server, sport or self._port(client), dport)
        near = "<" if server.tap else ">"  # the capture point sits beside this side, so the other one answers a round trip later
        react = {near: 180, OTHER[near]: round(rtt * 1e6)}
        systems = {">": SYSTEMS[client.system], "<": SYSTEMS[server.system]}
        stamps, scaled, sack = (all(system[key] not in (None, False) for system in systems.values()) for key in ("stamps", "scale", "sack"))
        host, port = {">": client, "<": server}, {">": session.sport, "<": dport}
        seq = dict(zip("><", isn or (pick(f"{label}/isn/c", 0, 0xFFFFFFFF), pick(f"{label}/isn/s", 0, 0xFFFFFFFF))))
        got, heard = {">": 0, "<": 0}, {">": 0, "<": 0}  # next byte expected from the peer, newest timestamp received

        def emit(way: str, when: int, flags: int, data: bytes = b"", *, number: int | None = None, blocks=()) -> Frame:
            options, system = b"", systems[way]
            if flags & SYN:
                options = struct.pack("!BBH", 2, 4, mss if not ip6 else mss - 20)
                first = way == ">"  # a SYN offers what the system supports, the reply only what both support
                if system["sack"] if first else sack:
                    options += b"\x04\x02"
                if system["stamps"] if first else stamps:
                    options += struct.pack("!BBII", 8, 10, (host[way].boot + when // 1000) & 0xFFFFFFFF, heard[way])
                if system["scale"] is not None if first else scaled:
                    options += bytes([1, 3, 3, system["scale"]])
            elif stamps:
                options = b"\x01\x01" + struct.pack("!BBII", 8, 10, (host[way].boot + when // 1000) & 0xFFFFFFFF, heard[way])
            if blocks:
                options += b"\x01\x01" + bytes([5, 2 + 8 * len(blocks)]) + b"".join(struct.pack("!II", *block) for block in blocks)
            options += b"\x01" * (-len(options) % 4)
            if stamps:
                heard[OTHER[way]] = (host[way].boot + when // 1000) & 0xFFFFFFFF
            window = 0 if flags & RST else system["window"] if system["scale"] is None or (scaled and not flags & SYN) else 64240
            header = struct.pack("!HHIIBBHHH", port[way], port[OTHER[way]], seq[way] if number is None else number, got[way] if flags & ACK else 0, (20 + len(options)) // 4 << 4, flags, window, 0, 0)
            frame = self._ip(when, host[way], host[OTHER[way]], TCP, header + options + data, sum_at=16, ip6=ip6)
            session.frames.append(frame)
            return frame

        def advance(way: str, count: int):
            seq[way] = (seq[way] + count) & 0xFFFFFFFF
            got[OTHER[way]] = seq[way]

        now = micros(at)
        opening = emit(">", now, SYN)
        opening.comment = comment
        advance(">", 1)
        if outcome == "silent":
            for wait in (1, 3, 7):
                emit(">", now + wait * 1_000_000 + pick(f"{label}/syn/{wait}", 0, 9000), SYN, number=(seq[">"] - 1) & 0xFFFFFFFF)
            return session
        now += react["<"] + pick(f"{label}/syn", 0, 400)
        if outcome == "refused":
            seq["<"] = 0
            emit("<", now, RST | ACK)
            return session
        emit("<", now, SYN | ACK)
        advance("<", 1)
        now += react[">"]
        emit(">", now, ACK)

        size, last = mss - (12 if stamps else 0) - (20 if ip6 else 0), ">"
        for index, item in enumerate(messages):
            way, data, wait = item if len(item) == 3 else (*item, 0.0)
            back, message = OTHER[way], Message(way, data)
            parts = [data[i:i + size] for i in range(0, len(data), size)]
            base, message.frames = seq[way], [None] * len(parts)
            session.messages.append(message)
            now += round(wait * 1e6) + (react[way] if way != last else 260)
            sent, flight, last = 0, 10, way
            while sent < len(parts):
                # Slow start: ten segments, then twice as many per round trip, always below the receiver's 64 KB window.
                batch = list(range(sent, min(len(parts), sent + flight)))
                for s in batch:
                    if (index, s) in reorder:
                        assert s + 1 in batch, f"segment {s} of message {index} is the last of its flight and cannot be overtaken"
                        batch[s - sent], batch[s - sent + 1] = s + 1, s
                held, waiting, resend, acked = {}, 0, None, now
                for slot, s in enumerate(batch):
                    now += pick(f"{label}/{index}/{s}/gap", 14, 60)
                    start = (base + s * size) & 0xFFFFFFFF
                    frame = emit(way, now, ACK | (PSH if s == len(parts) - 1 else 0), parts[s], number=start)
                    message.frames[s] = frame
                    if (index, s) in drop:
                        session.frames.remove(frame)
                        self.drop(frame)
                        message.frames[s] = None
                    if (index, s) in retransmit:
                        assert resend is None, "one retransmission per flight"
                        resend = s
                        continue
                    held[s], waiting = parts[s], waiting + 1
                    gap = (got[back] - base) & 0xFFFFFFFF != s * size
                    while (following := ((got[back] - base) & 0xFFFFFFFF) // size) in held and got[back] != (base + len(data)) & 0xFFFFFFFF:
                        got[back] = (got[back] + len(held.pop(following))) & 0xFFFFFFFF
                    if gap:  # out of order: acknowledge at once, repeating the old number and naming the block that did arrive
                        acked = now + react[back]
                        emit(back, acked, ACK, blocks=[(start, (start + len(parts[s])) & 0xFFFFFFFF)] if sack else ())
                    elif waiting >= 2 or slot == len(batch) - 1:
                        acked, waiting = now + react[back] + pick(f"{label}/{index}/{s}/ack", 0, 40), 0
                        emit(back, acked, ACK)
                if resend is not None:
                    now = max(now, acked) + max(210_000, 2 * react[near] + 2 * react[OTHER[near]]) + pick(f"{label}/{index}/rto", 0, 9000)
                    emit(way, now, ACK | (PSH if resend == len(parts) - 1 else 0), parts[resend], number=(base + resend * size) & 0xFFFFFFFF)
                    got[back] = (base + min(len(data), (batch[-1] + 1) * size)) & 0xFFFFFFFF
                    acked = now + react[back]
                    emit(back, acked, ACK)
                sent, flight, now = sent + len(batch), min(40, flight * 2), max(now, acked)
                seq[way] = got[back]
                if sent < len(parts):
                    now += react[way]
        if close == "reset":
            emit(">", now + 400, RST | ACK)
        elif close != "none":
            way = ">" if close == "client" else "<"
            now += 350 if way == last else react[way] + 350
            for side in (way, OTHER[way]):
                emit(side, now, FIN | ACK)
                advance(side, 1)
                now += react[OTHER[side]]
            emit(way, now, ACK)
        if begin:
            cut = session.messages[begin[0]].frames[begin[1]]
            for frame in [frame for frame in session.frames if (frame.us, frame.order) < (cut.us, cut.order)]:
                session.frames.remove(frame)
                self.drop(frame)
            for message in session.messages:
                message.frames = [frame if frame in session.frames else None for frame in message.frames]
        return session

    # -- files ---------------------------------------------------------------------------------
    def _timed(self, skew: float) -> list[tuple[int, Frame]]:
        """(nanoseconds, frame) in file order. Digits below a microsecond only separate frames; no event time depends on them."""
        out, previous = [], (-1, 0)
        for number, frame in enumerate(self.frames, 1):
            digits = pick(f"{self.seed}/ns/{number}", 0, 899)
            digits = min(999, max(digits, previous[1] + 1)) if frame.us == previous[0] else digits
            previous = (frame.us, digits)
            out.append((frame.us * 1000 + digits + round(skew * 1e9), frame))
        return out

    def pcap(self, *, nanoseconds: bool = False, big_endian: bool = False, snaplen: int = 262144, skew: float = 0.0) -> bytes:
        """Classic PCAP. ``snaplen`` cuts long frames and keeps their original length; ``skew`` is how many seconds the
        recording machine's clock was ahead of true time."""
        order, unit = ">" if big_endian else "<", 1 if nanoseconds else 1000
        out = [struct.pack(f"{order}IHHiIII", 0xA1B23C4D if nanoseconds else 0xA1B2C3D4, 2, 4, 0, 0, snaplen, 1)]
        for ns, frame in self._timed(skew):
            data = frame.data[:snaplen]
            out += [struct.pack(f"{order}IIII", ns // 10**9, ns % 10**9 // unit, len(data), len(frame.data)), data]
        return b"".join(out)

    def pcapng(self, *, hardware: str = "", system: str = "", application: str = "", interface: str = "eth0", description: str = "", capture_filter: str = "", nanoseconds: bool = True, names: bool = True, comment: str = "", dropped: int | None = 0, snaplen: int = 262144, skew: float = 0.0) -> bytes:
        """PCAPNG with a section header, one interface, a name resolution block (``names``), packets with their comments, and
        interface statistics. ``dropped`` is the number of frames the interface reports as lost; None leaves the block out."""
        def options(*items: tuple[int, bytes | str]) -> bytes:
            rows = [(code, value.encode() if isinstance(value, str) else value) for code, value in items if value]
            return b"".join(struct.pack("<HH", code, len(value)) + value + b"\0" * (-len(value) % 4) for code, value in rows) + (bytes(4) if rows else b"")

        def block(kind: int, body: bytes) -> bytes:
            body += b"\0" * (-len(body) % 4)
            return struct.pack("<II", kind, 12 + len(body)) + body + struct.pack("<I", 12 + len(body))

        digits = 9 if nanoseconds else 6
        ticks = lambda ns: struct.pack("<II", *divmod(ns // 10 ** (9 - digits), 1 << 32))  # noqa: E731
        out = [block(0x0A0D0D0A, struct.pack("<IHHq", 0x1A2B3C4D, 1, 0, -1) + options((1, comment), (2, hardware), (3, system), (4, application))),
               block(1, struct.pack("<HHI", 1, 0, snaplen) + options((2, interface), (3, description), (9, bytes([digits])), (11, b"\0" + capture_filter.encode() if capture_filter else b""), (12, system)))]
        if names:
            rows = [(2 if ":" in address else 1, packed(address) + host.name.encode() + b"\0") for host in self.hosts.values() for address in (host.ip, host.ip6) if address]
            out.append(block(4, b"".join(struct.pack("<HH", kind, len(value)) + value + b"\0" * (-len(value) % 4) for kind, value in rows) + bytes(4)))
        timed = self._timed(skew)
        for ns, frame in timed:
            data = frame.data[:snaplen]
            out.append(block(6, struct.pack("<I", 0) + ticks(ns) + struct.pack("<II", len(data), len(frame.data)) + data + b"\0" * (-len(data) % 4) + options((1, frame.comment))))
        if dropped is not None and timed:
            out.append(block(5, struct.pack("<I", 0) + ticks(timed[-1][0]) + options((2, ticks(timed[0][0])), (3, ticks(timed[-1][0])), (4, struct.pack("<Q", len(timed) + dropped)), (5, struct.pack("<Q", dropped)))))
        return b"".join(out)

    def flows_csv(self, *, idle: float = 60.0, skew: float = 0.0) -> bytes:
        """Flow records of this capture, one per direction, as a NetFlow collector exports them. ``bytes`` counts IP packets without
        Ethernet, ``flags`` is every TCP flag seen (UAPRSF), and a silence longer than ``idle`` seconds starts a new record."""
        live, out = {}, []
        for frame in self.frames:
            data, kind = frame.data, int.from_bytes(frame.data[12:14], "big")
            if kind == 0x0800:
                size, protocol, head, a, b = int.from_bytes(data[16:18], "big"), data[23], 14 + (data[14] & 15) * 4, data[26:30], data[30:34]
            elif kind == 0x86DD:
                size, protocol, head, a, b = 40 + int.from_bytes(data[18:20], "big"), data[20], 54, data[22:38], data[38:54]
            else:
                continue
            ports = struct.unpack("!HH", data[head:head + 4]) if protocol in (TCP, UDP) else (0, data[head] * 256 + data[head + 1])
            key = (a, ports[0], b, ports[1], protocol)
            flow = live.get(key)
            if flow is None or frame.us - flow["end"] > idle * 1e6:
                flow = live[key] = dict(start=frame.us, end=frame.us, packets=0, bytes=0, flags=0, key=key)
                out.append(flow)
            flow["end"], flow["packets"], flow["bytes"] = frame.us, flow["packets"] + 1, flow["bytes"] + size
            flow["flags"] |= data[head + 13] if protocol == TCP else 0
        moment = lambda us: iso(dt.datetime(1970, 1, 1, tzinfo=UTC) + dt.timedelta(microseconds=us + round(skew * 1e6)), ms=True)  # noqa: E731
        lines = ["start,end,src,sport,dst,dport,proto,packets,bytes,flags"]
        for flow in out:
            a, sport, b, dport, protocol = flow["key"]
            flags = "".join(name if flow["flags"] & bit else "." for name, bit in zip("UAPRSF", (32, 16, 8, 4, 2, 1)))
            lines.append(",".join(map(str, (moment(flow["start"]), moment(flow["end"]), ipaddress.ip_address(a), sport, ipaddress.ip_address(b), dport, {ICMP: "ICMP", TCP: "TCP", UDP: "UDP", ICMPV6: "ICMPv6"}.get(protocol, protocol), flow["packets"], flow["bytes"], flags))))
        return ("\n".join(lines) + "\n").encode()


# -- DNS ---------------------------------------------------------------------------------------
DNS_TYPES = {"A": 1, "NS": 2, "CNAME": 5, "SOA": 6, "PTR": 12, "MX": 15, "TXT": 16, "AAAA": 28, "SRV": 33}
DNS_CODES = {"NOERROR": 0, "FORMERR": 1, "SERVFAIL": 2, "NXDOMAIN": 3, "NOTIMP": 4, "REFUSED": 5}


def dns_message(ident: int, name: str, kind: str = "A", *, response: bool = False, answers=(), authority=(), rcode: str = "NOERROR", authoritative: bool = False, edns: int = 0) -> bytes:
    """A DNS message with name compression. Records are (name, type, ttl, data): an address for A and AAAA, a name for CNAME, NS
    and PTR, (preference, name) for MX, text or a list of texts for TXT, and (mname, rname, serial, refresh, retry, expire,
    minimum) for SOA. ``edns`` adds an OPT record with that UDP payload size."""
    flags = 0x0100 | (0x8080 | DNS_CODES[rcode] | (0x0400 if authoritative else 0) if response else 0)
    out = bytearray(struct.pack("!HHHHHH", ident, flags, 1, len(answers), len(authority), 1 if edns else 0))
    known: dict[str, int] = {}

    def put(value: str):
        """Writes a name; a suffix that already occurred becomes a pointer to it (RFC 1035 §4.1.4)."""
        labels = [label for label in value.split(".") if label]
        for i, label in enumerate(labels):
            suffix = ".".join(labels[i:]).lower()
            if suffix in known:
                out.extend(struct.pack("!H", 0xC000 | known[suffix]))
                return
            if len(out) < 0x4000:
                known[suffix] = len(out)
            raw = label.encode("ascii")
            assert len(raw) < 64, f"DNS label {label!r} is longer than 63 bytes"
            out.extend(bytes([len(raw)]) + raw)
        out.append(0)

    put(name)
    out.extend(struct.pack("!HH", DNS_TYPES[kind], 1))
    for owner, type_, ttl, data in [*answers, *authority]:
        put(owner)
        out.extend(struct.pack("!HHIH", DNS_TYPES[type_], 1, ttl, 0))
        start = len(out)
        if type_ in ("A", "AAAA"):
            out.extend(packed(data))
        elif type_ in ("CNAME", "NS", "PTR"):
            put(data)
        elif type_ == "MX":
            out.extend(struct.pack("!H", data[0]))
            put(data[1])
        elif type_ == "TXT":
            for text in [data] if isinstance(data, (str, bytes)) else data:
                raw = text.encode() if isinstance(text, str) else text
                assert len(raw) < 256, "one TXT string holds at most 255 bytes"
                out.extend(bytes([len(raw)]) + raw)
        elif type_ == "SOA":
            put(data[0])
            put(data[1])
            out.extend(struct.pack("!IIIII", *data[2:]))
        elif type_ == "SRV":
            out.extend(struct.pack("!HHH", *data[:3]))
            put(data[3])
        out[start - 2:start] = struct.pack("!H", len(out) - start)
    if edns:
        out.extend(b"\0" + struct.pack("!HHIH", 41, edns, 0, 0))
    return bytes(out)


# -- HTTP and SMTP -----------------------------------------------------------------------------
REASONS = {100: "Continue", 200: "OK", 201: "Created", 204: "No Content", 206: "Partial Content", 301: "Moved Permanently", 302: "Found", 304: "Not Modified", 400: "Bad Request", 401: "Unauthorized", 403: "Forbidden", 404: "Not Found", 413: "Content Too Large", 500: "Internal Server Error", 503: "Service Unavailable"}


def _http(first: str, headers: list[tuple[str, str]], body: bytes) -> bytes:
    return "".join(f"{line}\r\n" for line in [first, *(f"{name}: {value}" for name, value in headers), ""]).encode("latin-1") + body


def http_date(moment: dt.datetime) -> str:
    value = moment.astimezone(UTC)
    return f"{('Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun')[value.weekday()]}, {value.day:02d} {('Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec')[value.month - 1]} {value:%Y %H:%M:%S} GMT"


def gzip_bytes(data: bytes) -> bytes:
    """gzip with a fixed header (no name, no time), so only the zlib version can change the result."""
    packer = zlib.compressobj(9, zlib.DEFLATED, -15)
    return b"\x1f\x8b\x08\0\0\0\0\0\x02\x03" + packer.compress(data) + packer.flush() + struct.pack("<II", zlib.crc32(data), len(data) & 0xFFFFFFFF)


def http_request(method: str, uri: str, host: str, *, headers=(), body: bytes = b"", content_type: str = "", agent: str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) TeachingBrowser/128.0") -> bytes:
    """``headers`` is a list of (name, value) pairs added after Host, User-Agent and Accept."""
    lines = [("Host", host), *([("User-Agent", agent)] if agent else []), ("Accept", "*/*"), *headers, *([("Content-Type", content_type)] if content_type else []), *([("Content-Length", str(len(body)))] if body or method in ("POST", "PUT") else [])]
    return _http(f"{method} {uri} HTTP/1.1", lines, body)


def http_response(status: int, body: bytes = b"", *, content_type: str = "text/html; charset=utf-8", headers=(), gzip: bool = False, chunk: int = 0, length: bool = True, date: dt.datetime | None = None, server: str = "nginx") -> bytes:
    """``gzip`` compresses the body, ``chunk`` sends it in chunks of that many bytes, and ``length=False`` leaves the end of the
    body to the end of the connection (use ``close="server"``)."""
    data = gzip_bytes(body) if gzip else body
    lines = [("Server", server), *([("Date", http_date(date))] if date else []), *([("Content-Type", content_type)] if body else []), *([("Content-Encoding", "gzip")] if gzip else []), *headers]
    if chunk:
        lines.append(("Transfer-Encoding", "chunked"))
        data = b"".join(b"%x\r\n" % len(data[i:i + chunk]) + data[i:i + chunk] + b"\r\n" for i in range(0, len(data), chunk)) + b"0\r\n\r\n"
    elif not length:
        lines.append(("Connection", "close"))
    elif status not in (100, 204, 304):
        lines.append(("Content-Length", str(len(data))))
    return _http(f"HTTP/1.1 {status} {REASONS[status]}", lines, data)


def smtp_messages(message: bytes, *, sender: str, recipients: list[str], client: str, server: str, queue_id: str = "4XkQ2r0m1Nz") -> list[tuple[str, bytes, float]]:
    """The dialogue that hands one RFC 5322 message to a mail server, without authentication. Lines that start with a dot
    are doubled as RFC 5321 §4.5.2 requires, so a reader has to undo that."""
    data = message.replace(b"\r\n", b"\n").replace(b"\n", b"\r\n")
    data += b"" if data.endswith(b"\r\n") else b"\r\n"
    data = (b"\r\n" + data).replace(b"\r\n.", b"\r\n..")[2:] + b".\r\n"
    steps = [("<", f"220 {server} ESMTP ready"), (">", f"EHLO {client}"), ("<", f"250-{server}\r\n250-SIZE 26214400\r\n250 8BITMIME"), (">", f"MAIL FROM:<{sender}>"), ("<", "250 2.1.0 Sender ok")]
    for recipient in recipients:
        steps += [(">", f"RCPT TO:<{recipient}>"), ("<", "250 2.1.5 Recipient ok")]
    lines = [(way, text.encode() + b"\r\n", 0.004) for way, text in [*steps, (">", "DATA"), ("<", "354 End data with <CR><LF>.<CR><LF>")]]
    return [*lines, (">", data, 0.003), ("<", f"250 2.0.0 Ok: queued as {queue_id}\r\n".encode(), 0.03), (">", b"QUIT\r\n", 0.002), ("<", b"221 2.0.0 Bye\r\n", 0.001)]


# -- TLS ---------------------------------------------------------------------------------------
#: ClientHello fingerprints of three kinds of client. The cipher suites, extensions and groups decide the JA3 value.
HELLOS = {
    "browser": dict(grease=True, versions=(0x0304, 0x0303), alpn=("h2", "http/1.1"), groups=(29, 23, 24), ciphers=(0x1301, 0x1302, 0x1303, 0xC02B, 0xC02F, 0xC02C, 0xC030, 0xCCA9, 0xCCA8, 0xC013, 0xC014, 0x009C, 0x009D, 0x002F, 0x0035), extensions=(0, 23, 65281, 10, 11, 35, 16, 5, 13, 18, 51, 45, 43)),
    "library": dict(grease=False, versions=(0x0304, 0x0303), alpn=("http/1.1",), groups=(29, 23, 30, 25, 24), ciphers=(0x1302, 0x1303, 0x1301, 0xC02C, 0xC030, 0x009F, 0xCCA9, 0xCCA8, 0xCCAA, 0xC02B, 0xC02F, 0x009E, 0x00FF), extensions=(0, 11, 10, 35, 16, 22, 23, 13, 43, 45, 51)),
    "device": dict(grease=False, versions=(0x0303,), alpn=(), groups=(23,), ciphers=(0xC02F, 0xC027, 0x009C, 0x002F), extensions=(0, 10, 11, 13)),
}


def _vector(size: int, data: bytes) -> bytes:
    return len(data).to_bytes(size, "big") + data


def tls_record(kind: int, data: bytes, version: int = 0x0303) -> bytes:
    """TLS records of at most 16 KB. Kinds: 20 change cipher spec, 21 alert, 22 handshake, 23 application data."""
    return b"".join(struct.pack("!BH", kind, version) + _vector(2, data[i:i + 16384]) for i in range(0, max(1, len(data)), 16384))


def tls_handshake(kind: int, body: bytes) -> bytes:
    return bytes([kind]) + _vector(3, body)


def client_hello(sni: str, *, profile: str = "browser", label: str = "hello") -> bytes:
    """A ClientHello handshake message. An empty ``sni`` leaves the server name extension out."""
    hello = HELLOS[profile]
    odd = [0x0A0A + 0x1010 * pick(f"{label}/grease/{i}", 0, 15) for i in range(5)] if hello["grease"] else []
    if odd and odd[1] == odd[4]:
        odd[4] ^= 0x1010  # two GREASE extensions of one hello differ
    words = lambda values: b"".join(struct.pack("!H", value) for value in values)  # noqa: E731
    share = lambda group: struct.pack("!H", group) + _vector(2, noise(f"{label}/share", 32 if group == 29 else 65))  # noqa: E731
    bodies = {
        0: _vector(2, b"\0" + _vector(2, sni.encode())), 5: b"\x01\0\0\0\0", 10: _vector(2, words([*odd[2:3], *hello["groups"]])), 11: _vector(1, b"\0"), 13: _vector(2, words([0x0403, 0x0804, 0x0401, 0x0503, 0x0805, 0x0501, 0x0806, 0x0601])),
        16: _vector(2, b"".join(_vector(1, name.encode()) for name in hello["alpn"])), 18: b"", 22: b"", 23: b"", 35: b"", 43: _vector(1, words([*odd[3:4], *hello["versions"]])), 45: _vector(1, b"\x01"),
        51: _vector(2, (struct.pack("!H", odd[2]) + _vector(2, b"\0") if odd else b"") + share(hello["groups"][0])), 65281: _vector(1, b""),
    }
    rows = [(code, bodies[code]) for code in hello["extensions"] if code != 0 or sni]
    rows = [(odd[1], b""), *rows, (odd[4], b"\0")] if odd else rows
    extensions = b"".join(struct.pack("!H", code) + _vector(2, body) for code, body in rows)
    session = noise(f"{label}/session", 32) if 0x0304 in hello["versions"] else b""
    return tls_handshake(1, b"\x03\x03" + noise(f"{label}/random", 32) + _vector(1, session) + _vector(2, words([*odd[:1], *hello["ciphers"]])) + _vector(1, b"\0") + _vector(2, extensions))


def tls_session(sni: str, *, version: str = "1.3", profile: str = "browser", certificates: list[bytes] = (), exchange=((600, 4200),), alpn: str = "", cipher: int = 0, label: str = "tls") -> list[tuple[str, bytes, float]]:
    """Messages of one TLS connection for ``Capture.tcp``. ``exchange`` lists (bytes up, bytes down) of application data; the
    content is noise of that size. In TLS 1.2 ``certificates`` (DER, server first) are readable; in 1.3 they are encrypted."""
    hello = client_hello(sni, profile=profile, label=label)
    session = hello[39:39 + hello[38]]
    data = lambda name, size: tls_record(23, noise(f"{label}/{name}", size))  # noqa: E731
    change, protocol = tls_record(20, b"\x01"), struct.pack("!HH", 16, 3 + len(alpn)) + _vector(2, _vector(1, alpn.encode())) if alpn else b""
    out = [(">", tls_record(22, hello, 0x0301), 0.0)]
    if version == "1.3":
        extensions = struct.pack("!HHH", 43, 2, 0x0304) + struct.pack("!HHH", 51, 36, 29) + _vector(2, noise(f"{label}/server-share", 32))
        reply = tls_handshake(2, b"\x03\x03" + noise(f"{label}/server-random", 32) + _vector(1, session) + struct.pack("!HB", cipher or 0x1301, 0) + _vector(2, extensions))
        out += [("<", tls_record(22, reply) + change + data("flight", 2600 + pick(label, 0, 900)), 0.002), (">", change + data("finished", 53), 0.001)]
    else:
        extensions = struct.pack("!HH", 65281, 1) + b"\0" + struct.pack("!HH", 11, 2) + b"\x01\0" + protocol
        reply = tls_handshake(2, b"\x03\x03" + noise(f"{label}/server-random", 32) + _vector(1, noise(f"{label}/server-session", 32)) + struct.pack("!HB", cipher or 0xC02F, 0) + _vector(2, extensions))
        reply += tls_handshake(11, _vector(3, b"".join(_vector(3, item) for item in certificates))) if certificates else b""
        reply += tls_handshake(12, struct.pack("!BHB", 3, 29, 32) + noise(f"{label}/server-share", 32) + struct.pack("!H", 0x0401) + _vector(2, noise(f"{label}/server-signature", 256))) + tls_handshake(14, b"")
        sealed = lambda name: change + tls_record(22, bytes(8) + noise(f"{label}/{name}", 32))  # noqa: E731
        out += [("<", tls_record(22, reply), 0.002), (">", tls_record(22, tls_handshake(16, _vector(1, noise(f"{label}/client-share", 32)))) + sealed("client-finished"), 0.002), ("<", sealed("server-finished"), 0.001)]
    for index, (up, down) in enumerate(exchange):
        out += ([(">", data(f"up/{index}", up), 0.002)] if up else []) + ([("<", data(f"down/{index}", down), 0.02)] if down else [])
    return [*out, (">", tls_record(23, noise(f"{label}/bye", 19)) if version == "1.3" else tls_record(21, noise(f"{label}/bye", 26)), 0.01)]


# -- X.509 -------------------------------------------------------------------------------------
def der(tag: int, *parts: bytes) -> bytes:
    body = b"".join(parts)
    size = len(body)
    raw = size.to_bytes((size.bit_length() + 7) // 8, "big")
    return bytes([tag]) + (bytes([size]) if size < 128 else bytes([0x80 | len(raw)]) + raw) + body


def _integer(value: int) -> bytes:
    return der(2, value.to_bytes(value.bit_length() // 8 + 1, "big"))


def _oid(text: str) -> bytes:
    first, second, *rest = map(int, text.split("."))
    out = bytearray()
    for value in [first * 40 + second, *rest]:
        chunk = [value & 0x7F]
        while value := value >> 7:
            chunk.insert(0, 0x80 | value & 0x7F)
        out.extend(chunk)
    return der(6, bytes(out))


def _names(common: str, organization: str, country: str) -> bytes:
    rows = [("2.5.4.6", 0x13, country), ("2.5.4.10", 0x0C, organization), ("2.5.4.3", 0x0C, common)]
    return der(0x30, *(der(0x31, der(0x30, _oid(code), der(tag, value.encode()))) for code, tag, value in rows if value))


def certificate(common: str, *, start: dt.datetime, end: dt.datetime, names: tuple[str, ...] = (), organization: str = "", country: str = "", issuer: str = "", issuer_organization: str = "", authority: bool = False, serial: int = 0) -> bytes:
    """An X.509 v3 certificate in DER. The public key and the signature are noise: the certificate can be read and its names
    and dates compared, but no signature check can succeed. Without ``issuer`` it names itself, like a self-signed one."""
    label = f"certificate/{common}/{issuer}/{iso(start)}"
    moment = lambda value: der(0x17, value.astimezone(UTC).strftime("%y%m%d%H%M%SZ").encode()) if value.year < 2050 else der(0x18, value.astimezone(UTC).strftime("%Y%m%d%H%M%SZ").encode())  # noqa: E731
    algorithm = der(0x30, _oid("1.2.840.113549.1.1.11"), der(5))
    modulus = int.from_bytes(noise(f"{label}/modulus", 256), "big") | 1 << 2047 | 1
    key = der(0x30, der(0x30, _oid("1.2.840.113549.1.1.1"), der(5)), der(3, b"\0", der(0x30, _integer(modulus), _integer(65537))))
    extensions = [der(0x30, _oid("2.5.29.19"), der(1, b"\xff"), der(4, der(0x30, der(1, b"\xff") if authority else b"")))]
    if names:
        extensions.append(der(0x30, _oid("2.5.29.17"), der(4, der(0x30, *(der(0x82, name.encode()) for name in names)))))
    own = _names(common, organization, country)
    body = der(0x30, der(0xA0, _integer(2)), _integer(serial or int.from_bytes(noise(f"{label}/serial", 15), "big") | 1 << 118), algorithm, _names(issuer, issuer_organization, country) if issuer else own, der(0x30, moment(start), moment(end)), own, key, der(0xA3, der(0x30, *extensions)))
    return der(0x30, body, algorithm, der(3, b"\0", noise(f"{label}/signature", 256)))


# -- Field Link, a protocol no tool knows ------------------------------------------------------
#: Layout of one Field Link message: (offset, size, field, meaning). Numbers are big-endian. The protocol is fictional; it exists
#: so that learners can write a dissector for something Wireshark and the workbench show only as TCP data.
FIELDLINK_LAYOUT = [
    ("0", "4", "magic", 'ASCII "FLNK"'),
    ("4", "1", "version", "1"),
    ("5", "1", "type", "1 hello, 2 accept, 3 reading, 4 chunk, 5 receipt, 6 goodbye"),
    ("6", "2", "length", "payload bytes, 0 to 65535; header and CRC are not counted"),
    ("8", "4", "sequence", "counts the messages of one direction, from 1"),
    ("12", "length", "payload", "depends on the type"),
    ("12 + length", "4", "crc32", "CRC-32 (IEEE, as in zlib and PNG) of every byte before it"),
]
FIELDLINK_TYPES = {"hello": 1, "accept": 2, "reading": 3, "chunk": 4, "receipt": 5, "goodbye": 6}


def fieldlink(kind: str, sequence: int, payload: bytes = b"") -> bytes:
    """One message. Payloads: hello and accept carry ``key=value`` lines; see the helpers below for the others. A TCP segment can
    hold several messages and a message can span segments, so a dissector has to reassemble the stream first."""
    body = b"FLNK" + struct.pack("!BBHI", 1, FIELDLINK_TYPES[kind], len(payload), sequence) + payload
    return body + struct.pack("!I", zlib.crc32(body))


def fieldlink_reading(moment: dt.datetime, channel: int, value: float) -> bytes:
    """Reading payload: Unix seconds (4), channel (2), signed hundredths of a unit (2)."""
    return struct.pack("!IHh", micros(moment) // 1_000_000, channel, round(value * 100))


def fieldlink_chunk(offset: int, data: bytes) -> bytes:
    """Chunk payload: position in the transferred file (4), then file bytes. A receipt payload is the sequence number (4) it confirms."""
    return struct.pack("!I", offset) + data


def fieldlink_parse(stream: bytes) -> list[dict]:
    """Reference reading of one direction of a Field Link conversation, for checking exercises."""
    out, at, names = [], 0, {value: name for name, value in FIELDLINK_TYPES.items()}
    while at + 16 <= len(stream) and stream[at:at + 4] == b"FLNK":
        version, kind, length, sequence = struct.unpack("!BBHI", stream[at + 4:at + 12])
        end = at + 12 + length
        if end + 4 > len(stream):
            break
        out.append(dict(offset=at, version=version, type=names.get(kind, str(kind)), sequence=sequence, payload=stream[at + 12:end], valid=struct.unpack("!I", stream[end:end + 4])[0] == zlib.crc32(stream[at:end])))
        at = end + 4
    return out
