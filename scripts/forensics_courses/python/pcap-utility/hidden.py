import hashlib
import struct

import harness
import work

A, B, SYN, ACK = ("192.0.2.10", 40000), ("192.0.2.20", 7000), 2, 16
SECOND = 1767225600
# tshark 5.0.1 and the description of the second capture: source, destination, then position, size and SHA-256 of each piece.
VALIDATION = [
    ('192.168.20.14', 54067, '203.0.113.20', 80, 10, [(0, 144, '8851daded179c145')], []),
    ('203.0.113.20', 80, '192.168.20.14', 54067, 11, [(0, 5792, '677f0b2ec2a551d6'), (7240, 4857, 'd725952c77f83603')], []),
    ('192.168.20.15', 56482, '203.0.113.20', 80, 11, [(0, 279, '0bb1eef4e3938991')], []),
    ('203.0.113.20', 80, '192.168.20.15', 56482, 12, [(0, 2920, 'd6fb36d9e786a385'), (4380, 7034, '0277d55a7c9a8575')], []),
    ('203.0.113.20', 80, '192.168.20.15', 56486, 7, [(0, 4810, '26ac18d7c4cf7530')], []),
    ('192.168.20.15', 56486, '203.0.113.20', 80, 8, [(0, 141, '7b2304536214e46c')], []),
    ('192.168.20.15', 50100, '203.0.113.20', 80, 11, [(0, 140, 'f4f4c53792e5949d')], []),
    ('203.0.113.20', 80, '192.168.20.15', 50100, 12, [(0, 12097, '266d9b625254e195')], []),
    ('192.168.20.15', 50100, '203.0.113.20', 80, 5, [(0, 141, '12fb8845abe08b19')], []),
    ('203.0.113.20', 80, '192.168.20.15', 50100, 3, [(0, 106, '50786945d1fbd936')], []),
    ('192.168.20.15', 56492, '203.0.113.20', 80, 6, [(0, 143, '26a5b41409a892cc')], []),
    ('203.0.113.20', 80, '192.168.20.15', 56492, 4, [(0, 122, 'efd73d470b6f3dfd')], []),
]


def _frame(source, target, sequence, data=b"", flags=ACK, ip_options=b"", tcp_options=b""):
    """An Ethernet frame with IPv4 and TCP. As on a cable, a short frame is filled up to 60 bytes behind the IP packet."""
    tcp = struct.pack("!HHIIBBHHH", source[1], target[1], sequence % 2**32, 0, 20 + len(tcp_options) << 2, flags, 1000, 0, 0) + tcp_options + data
    addresses = b"".join(bytes(map(int, end[0].split("."))) for end in (source, target))
    ip = struct.pack("!BBHHHBBH", 0x40 | 20 + len(ip_options) >> 2, 0, 20 + len(ip_options) + len(tcp), 1, 0, 64, 6, 0) + addresses + ip_options + tcp
    return (bytes.fromhex("020000000014 020000000010 0800") + ip).ljust(60, b"\0")


def _pcap(frames, order="<", nanoseconds=False, snaplen=65535, link=1):
    out = [struct.pack(order + "IHHiIII", 0xA1B23C4D if nanoseconds else 0xA1B2C3D4, 2, 4, 0, 0, snaplen, link)]
    for number, frame in enumerate(frames):
        out += [struct.pack(order + "IIII", SECOND + number, 7, len(frame[:snaplen]), len(frame)), frame[:snaplen]]
    return b"".join(out)


def _pieces(*frames, snaplen=65535):
    """(position, bytes) of the first flow of a capture with these frames."""
    return _plain(work.rebuild(work.read_pcap(_pcap(frames, snaplen=snaplen))["packets"])[0]["pieces"])


def _plain(pairs):
    return [(position, bytes(data)) for position, data in pairs]


def test_byte_order():
    """Reads files with the other byte order and files with nanoseconds"""
    frames = [_frame(A, B, 1, b"one"), _frame(A, B, 4, b"two")]
    for order in "<>":
        for nanoseconds, unit in ((False, 1000), (True, 1)):
            packets = work.read_pcap(_pcap(frames, order, nanoseconds))["packets"]
            harness.equal([(packet["time"], packet["frame"]) for packet in packets], [((SECOND + i) * 10**9 + 7 * unit, frame) for i, frame in enumerate(frames)])


def test_cut_file():
    """Keeps the packets before a cut record and reports where this record starts"""
    whole, two = _pcap([_frame(A, B, i, b"x") for i in range(3)]), 24 + 2 * 76
    for size in (two + 1, two + 15, two + 16, len(whole) - 1):
        capture = work.read_pcap(whole[:size])
        harness.equal((len(capture["packets"]), [item["offset"] for item in capture["problems"]]), (2, [two]))
    harness.equal(len(work.read_pcap(whole[:two])["problems"]), 0)


def test_huge_record():
    """Does not follow a record that claims two gigabytes"""
    data = bytearray(_pcap([_frame(A, B, i, b"x") for i in range(3)]))
    data[24 + 76 + 8:24 + 76 + 12] = struct.pack("<I", 2**31)
    capture = work.read_pcap(bytes(data))
    harness.equal((len(capture["packets"]), [item["offset"] for item in capture["problems"]]), (1, [100]))


def test_refuse():
    """Raises ValueError for an empty file, another format and another link type"""
    for data in (b"", b"\n\r\r\n" + bytes(60), _pcap([])[:20], _pcap([_frame(A, B, 1)], link=101)):
        harness.raises(ValueError, lambda data=data: work.read_pcap(data))
    harness.equal(len(work.read_pcap(_pcap([]))["packets"]), 0)


def test_padding():
    """Leaves the padding of short frames out of the data"""
    harness.equal(_pieces(_frame(A, B, 1, b"abc"), _frame(A, B, 4), _frame(A, B, 4, b"def")), [(0, b"abcdef")])


def test_options():
    """Finds the data behind the options of IP and TCP"""
    harness.equal(_pieces(_frame(A, B, 1, b"behind options", ip_options=b"\x01" * 8, tcp_options=b"\x01" * 12)), [(0, b"behind options")])


def test_foreign_frames():
    """Leaves out frames of other protocols, fragments and frames that are too short"""
    udp, fragment, version6 = (bytearray(_frame(A, B, 1, b"no")) for _ in range(3))
    udp[23], fragment[21], version6[12:14] = 17, 9, b"\x86\xdd"
    frames = [udp, fragment, version6, b"", b"\0" * 20, _frame(A, B, 1, b"no")[:40], _frame(A, B, 1, b"yes")]
    flows = work.rebuild(work.read_pcap(_pcap([bytes(frame) for frame in frames]))["packets"])
    harness.equal([(list(flow["packets"]), _plain(flow["pieces"])) for flow in flows], [([7], [(0, b"yes")])])


def test_order():
    """Sorts late segments and drops repeated bytes"""
    frames = [_frame(A, B, 100, flags=SYN), _frame(A, B, 109, b"ijkl"), _frame(A, B, 101, b"abcd"), _frame(A, B, 103, b"cdefgh"), _frame(A, B, 101, b"abcd"), _frame(A, B, 111, b"klmn")]
    flow = work.rebuild(work.read_pcap(_pcap(frames))["packets"])[0]
    harness.equal((_plain(flow["pieces"]), list(flow["conflicts"])), ([(0, b"abcdefghijklmn")], []))


def test_wrap():
    """Goes on when the sequence number passes its maximum"""
    harness.equal(_pieces(_frame(A, B, 2**32 - 4, flags=SYN), _frame(A, B, 5, b"tail"), _frame(A, B, 2**32 - 3, b"12345678")), [(0, b"12345678tail")])


def test_reused_ports():
    """Keeps two connections with the same addresses and ports apart"""
    frames = [_frame(A, B, 1000, flags=SYN), _frame(A, B, 1000, flags=SYN), _frame(A, B, 1001, b"first"), _frame(A, B, 5000, flags=SYN), _frame(B, A, 1, b"answer"), _frame(A, B, 5001, b"second")]
    flows = work.rebuild(work.read_pcap(_pcap(frames))["packets"])
    harness.equal([(list(flow["packets"]), _plain(flow["pieces"])) for flow in flows], [([1, 2, 3], [(0, b"first")]), ([4, 6], [(0, b"second")]), ([5], [(0, b"answer")])])


def test_gap():
    """Starts a new piece after a gap, also when the capture had a size limit"""
    harness.equal(_pieces(_frame(A, B, 10, flags=SYN), _frame(A, B, 11, b"abc"), _frame(A, B, 20, b"xyz")), [(0, b"abc"), (9, b"xyz")])
    harness.equal(_pieces(_frame(A, B, 1, b"q" * 100), _frame(A, B, 101, b"end"), snaplen=94), [(0, b"q" * 40), (100, b"end")])


def test_far_ahead():
    """Survives a packet that lies two thousand million bytes ahead"""
    harness.equal(_pieces(_frame(A, B, 1, flags=SYN), _frame(A, B, 2, b"near"), _frame(A, B, 2_000_000_002, b"far")), [(0, b"near"), (2_000_000_000, b"far")])


def test_conflict():
    """Keeps the first copy and names the packet that repeats a position with other bytes"""
    frames = [_frame(A, B, 1, b"level=07"), _frame(A, B, 9, b" ok"), _frame(A, B, 1, b"level=99"), _frame(A, B, 1, b"level=07")]
    flow = work.rebuild(work.read_pcap(_pcap(frames))["packets"])[0]
    harness.equal((_plain(flow["pieces"]), list(flow["conflicts"])), ([(0, b"level=07 ok")], [3]))


def _message(body, claim=None):
    """A test format: two magic bytes, one type byte, the size of the body, the body and the sum of all bytes before it."""
    data = b"\xa5\x5aT" + struct.pack("!H", len(body) if claim is None else claim) + body
    return data + bytes([sum(data) % 256])


def _split(stream, check=None, **options):
    cut = work.split_messages(stream, b"\xa5\x5a", 3, 6, check, **options)
    parts = sorted([(at, len(message)) for at, message in cut["messages"]] + [tuple(item) for item in cut["rest"]])
    harness.equal(sum(size for _, size in parts), len(stream), "bytes in messages and rest together")
    return _plain(cut["messages"]), [tuple(item) for item in cut["rest"]]


def _fits(message):
    return sum(message[:-1]) % 256 == message[-1]


def test_go_on():
    """Goes on after a wrong checksum and after a false length"""
    good, bad, false = _message(b"good"), _message(b"bad!")[:-1] + b"\0", _message(b"abc", claim=12)
    harness.equal(_split(good + bad + good, _fits), ([(0, good), (20, good)], [(10, 10)]))
    harness.equal(_split(good + false + good + good, _fits), ([(0, good), (19, good), (29, good)], [(10, 9)]))
    harness.equal(_split(b"??" + good + b"?"), ([(2, good)], [(0, 2), (12, 1)]))


def test_impossible_sizes():
    """Rejects a length above the limit, a cut message and a length of zero, and always ends"""
    good = _message(b"x" * 300)
    harness.equal(_split(good), ([(0, good)], []))
    harness.equal(_split(good, limit=305), ([], [(0, 306)]))
    harness.equal(_split(_message(b"cut", claim=4000) + good), ([(9, good)], [(0, 9)]))
    harness.equal(_split(good[:-1]), ([], [(0, 305)]))
    cut = work.split_messages(b"\xa5\x5a\0\0\0\0" * 3, b"\xa5\x5a", 2, 0)
    harness.equal((list(cut["messages"]), [tuple(item) for item in cut["rest"]]), ([], [(0, 18)]))
    harness.equal(_split(b""), ([], []))


def test_validation():
    """Rebuilds the flows of the capture that was kept back"""
    flows = work.rebuild(work.read_pcap(harness.read("validation.pcap"))["packets"])
    found = [(flow["src"], flow["sport"], flow["dst"], flow["dport"], len(flow["packets"]), [(position, len(data), hashlib.sha256(data).hexdigest()[:16]) for position, data in flow["pieces"]], list(flow["conflicts"])) for flow in flows]
    harness.equal(found, VALIDATION)
