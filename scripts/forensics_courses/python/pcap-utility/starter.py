"""A PCAP utility: packets, TCP flows and messages. The evidence files are in /evidence and must not be changed."""

import struct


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
    # TODO: check the file header of 24 bytes, then read one record after the other.
    return {"packets": [], "problems": []}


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
    # TODO: find addresses, ports, sequence number, flags and data of each segment, then join the data of each flow.
    return []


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
    # TODO: this version accepts nothing. Every turn of your loop has to move forward.
    return {"messages": [], "rest": [(0, len(stream))]}


if __name__ == "__main__":
    with open("/evidence/capture.pcap", "rb") as file:
        capture = read_pcap(file.read())
    print(len(capture["packets"]), "packets,", len(capture["problems"]), "problems")
    for flow in rebuild(capture["packets"]):
        print(flow["src"], flow["sport"], "to", flow["dst"], flow["dport"], "in", len(flow["packets"]), "packets")
        for position, data in flow["pieces"]:
            print(f"  position {position}, {len(data)} bytes: {data[:32].hex(' ')}")
