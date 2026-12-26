"""A PCAP utility: packets, TCP flows and messages. The evidence files are in /evidence and must not be changed."""

import struct

# The first four bytes give the byte order of the file and the nanoseconds in one unit of the fraction.
MAGIC = {b"\xd4\xc3\xb2\xa1": ("<", 1000), b"\xa1\xb2\xc3\xd4": (">", 1000), b"\x4d\x3c\xb2\xa1": ("<", 1), b"\xa1\xb2\x3c\x4d": (">", 1)}
SYN = 2


def read_pcap(data):
    """Read a classic PCAP file with Ethernet frames.

    data: the bytes of the file. The magic number gives the byte order and the unit of the time, microseconds or nanoseconds.
    Returns {"packets": [...], "problems": [...]}.
    A packet: {"number": 1, "time": 1767225600123456000, "length": 74, "frame": b"..."}
        number  counts from 1, as Wireshark does
        time    nanoseconds since 1970 as an integer, not as a float
        length  size on the wire. The frame is shorter if the capture had a size limit
        frame   the captured bytes
    A problem: {"offset": 4711, "reason": "your own words"}. If a record is cut, or claims more bytes than the file still
    has, report the offset at which this record starts, stop there and return the packets before it.
    Raises ValueError if the data is not a classic PCAP file with Ethernet frames (link type 1).
    """
    if len(data) < 24 or data[:4] not in MAGIC:
        raise ValueError("this is not a classic PCAP file")
    order, unit = MAGIC[data[:4]]
    link, = struct.unpack_from(order + "I", data, 20)
    if link != 1:
        raise ValueError(f"link type {link} is not Ethernet")
    packets, problems, offset = [], [], 24
    while offset < len(data):
        if len(data) - offset < 16:
            problems.append({"offset": offset, "reason": "the header of the record is cut"})
            break
        seconds, fraction, captured, length = struct.unpack_from(order + "IIII", data, offset)
        start = offset + 16
        if captured > len(data) - start:
            problems.append({"offset": offset, "reason": f"the record claims {captured} bytes, the file has {len(data) - start}"})
            break
        packets.append({"number": len(packets) + 1, "time": seconds * 10**9 + fraction * unit, "length": length, "frame": data[start:start + captured]})
        offset = start + captured
    return {"packets": packets, "problems": problems}


def _segment(frame):
    """(source, port, destination, port), sequence number, SYN flag and data of a frame, or None if it holds no TCP segment."""
    if len(frame) < 34 or frame[12:14] != b"\x08\x00" or frame[23] != 6:
        return None
    total, fragment, tcp = int.from_bytes(frame[16:18], "big"), int.from_bytes(frame[20:22], "big") & 0x3FFF, 14 + (frame[14] & 15) * 4
    if fragment or tcp < 34 or len(frame) < tcp + 20 or frame[tcp + 12] < 0x50:
        return None  # also when a header claims to be shorter than the 20 bytes that it needs
    source, target = (".".join(map(str, frame[at:at + 4])) for at in (26, 30))
    sport, dport, sequence = struct.unpack_from("!HHI", frame, tcp)
    start = tcp + (frame[tcp + 12] >> 4) * 4
    # The total length ends the segment. Behind it, short frames hold padding that nobody sent as data.
    return (source, sport, target, dport), sequence, bool(frame[tcp + 13] & SYN), frame[start:14 + total]


def rebuild(packets):
    """Rebuild the flows of a capture. A flow is one direction of one TCP connection over IPv4.

    packets: the list from read_pcap. Frames without IPv4 and TCP are left out, and so are IP fragments.
    Returns one dictionary for each flow, in the order of their first packets:
    {"src": "192.0.2.7", "sport": 50000, "dst": "192.0.2.1", "dport": 7000, "packets": [1, 3, 4], "pieces": [(0, b"...")], "conflicts": []}
        packets    the numbers of all packets of this flow, also of those without data
        pieces     (position, bytes), sorted by position. A new piece starts only after a gap
        conflicts  the numbers of the packets that repeat a position with other bytes
    Rules:
        A SYN packet with a new start number begins a new flow, even if addresses and ports were used before.
        The first byte after the SYN has position 0. Without a SYN, the sequence number of the first packet is position 0.
        Sequence numbers count modulo 2**32.
        Order the data by position, and data with the same position by packet number. Do not replace a byte that is already there.
    """
    flows, latest = [], {}
    for packet in packets:
        if not (found := _segment(packet["frame"])):
            continue
        ends, sequence, syn, data = found
        first = (sequence + syn) % 2**32  # a SYN takes one number itself
        flow = latest.get(ends)
        if flow is None or syn and flow["first"] != first:
            flow = latest[ends] = dict(zip(("src", "sport", "dst", "dport"), ends)) | {"packets": [], "first": first, "segments": []}
            flows.append(flow)
        flow["packets"].append(packet["number"])
        if data:
            flow["segments"].append(((first - flow["first"]) % 2**32, packet["number"], data))
    for flow in flows:
        del flow["first"]
        flow["pieces"], flow["conflicts"] = _join(flow.pop("segments"))
    return flows


def _join(segments):
    """Pieces and conflicts for a list of (position, packet number, data)."""
    pieces, conflicts = [], []
    for position, number, data in sorted(segments):
        if not pieces or position > pieces[-1][0] + len(pieces[-1][1]):
            pieces.append((position, bytearray()))
        start, held = pieces[-1]
        known = held[position - start:position - start + len(data)]
        if known != data[:len(known)]:
            conflicts.append(number)
        held += data[len(known):]
    return [(start, bytes(held)) for start, held in pieces], sorted(conflicts)


def split_messages(stream, magic, length_at, extra, check=None, limit=4096):
    """Cut the bytes of a flow into messages and list everything that belongs to no message.

    stream     bytes, one piece of a flow
    magic      the bytes with which every message begins
    length_at  offset of the length field in a message: two bytes, high byte first
    extra      size of the whole message minus the value of the length field
    check      None, or a function that receives the bytes of a message and returns True if its checksum is right
    limit      the largest size of a message that you accept
    Returns {"messages": [(0, b"..."), (14, b"...")], "rest": [(34, 12)]}: offset and bytes of each message, and offset and
    number of bytes of each range outside of the messages. Together they cover the whole stream, and two entries of "rest"
    never touch each other.
    There is no message at a place if magic is missing, if the size is above limit or does not even hold the length field,
    if the message ends behind the stream, or if check returns False. Then go on at the next place at which magic occurs.
    """
    messages, rest, at = [], [], 0
    while at < len(stream):
        field = stream[at + length_at:at + length_at + 2]
        size = int.from_bytes(field, "big") + extra
        message = stream[at:at + size] if stream.startswith(magic, at) and length_at + 2 <= size <= limit else b""
        if message and len(message) == size and (check is None or check(message)):
            messages.append((at, message))
            at += size
            continue
        following = stream.find(magic, at + 1)
        count = (following if following >= 0 else len(stream)) - at
        if rest and sum(rest[-1]) == at:
            rest[-1] = (rest[-1][0], rest[-1][1] + count)
        else:
            rest.append((at, count))
        at += count
    return {"messages": messages, "rest": rest}


if __name__ == "__main__":
    with open("/evidence/capture.pcap", "rb") as file:
        capture = read_pcap(file.read())
    print(len(capture["packets"]), "packets,", len(capture["problems"]), "problems")
    for flow in rebuild(capture["packets"]):
        print(flow["src"], flow["sport"], "to", flow["dst"], flow["dport"], "in", len(flow["packets"]), "packets")
        for position, data in flow["pieces"]:
            print(f"  position {position}, {len(data)} bytes: {data[:32].hex(' ')}")
