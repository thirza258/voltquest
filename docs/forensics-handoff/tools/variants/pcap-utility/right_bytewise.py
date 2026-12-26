"""Another style: one dictionary entry for each byte, lists instead of tuples, other names for the reasons."""
import ipaddress
from collections import OrderedDict

def read_pcap(data):
    magic = bytes(data[:4]).hex()
    order = {"d4c3b2a1": "little", "4d3cb2a1": "little", "a1b2c3d4": "big", "a1b23c4d": "big"}.get(magic)
    if order is None or len(data) < 24 or int.from_bytes(data[20:24], order) != 1:
        raise ValueError(magic)
    nano = "3c" in magic
    number = lambda at: int.from_bytes(data[at:at + 4], order)
    result = {"packets": [], "problems": []}
    at = 24
    while at != len(data):
        if at + 16 > len(data) or at + 16 + number(at + 8) > len(data):
            result["problems"].append({"offset": at, "reason": "cut", "extra": True})
            return result
        result["packets"].append(dict(number=len(result["packets"]) + 1, time=number(at) * 1_000_000_000 + number(at + 4) * (1 if nano else 1000), length=number(at + 12), frame=bytes(data[at + 16:at + 16 + number(at + 8)]), captured=number(at + 8)))
        at += 16 + number(at + 8)
    return result

def rebuild(packets):
    flows, open_flows = [], {}
    for p in packets:
        f = p["frame"]
        if len(f) < 54 or f[12:14].hex() != "0800" or f[23] != 6 or (f[20] & 0x3F) or f[21]:
            continue
        ihl = (f[14] & 0x0F) * 4
        t = f[14 + ihl:14 + int.from_bytes(f[16:18], "big")]
        if len(t) < 20: continue
        key = (str(ipaddress.ip_address(f[26:30])), int.from_bytes(t[0:2], "big"), str(ipaddress.ip_address(f[30:34])), int.from_bytes(t[2:4], "big"))
        seq, syn, body = int.from_bytes(t[4:8], "big"), t[13] & 2, t[(t[12] >> 4) * 4:]
        if syn: seq = (seq + 1) & 0xFFFFFFFF
        if key not in open_flows or (syn and open_flows[key]["base"] != seq):
            open_flows[key] = {"src": key[0], "sport": key[1], "dst": key[2], "dport": key[3], "packets": [], "base": seq, "bytes": {}, "conflicts": []}
            flows.append(open_flows[key])
        flow = open_flows[key]
        flow["packets"].append(p["number"])
        clash = False
        for i, b in enumerate(body):
            clash |= flow["bytes"].setdefault((seq + i - flow["base"]) & 0xFFFFFFFF, b) != b
        if clash: flow["conflicts"].append(p["number"])
    for flow in flows:
        pieces = []
        for pos in sorted(flow["bytes"]):
            if not pieces or pieces[-1][0] + len(pieces[-1][1]) != pos: pieces.append([pos, bytearray()])
            pieces[-1][1].append(flow["bytes"][pos])
        flow["pieces"] = pieces
    return flows

def split_messages(stream, magic, length_at, extra, check=None, limit=4096):
    owner, messages, i = bytearray(len(stream)), [], 0
    while i < len(stream):
        ok = stream[i:i + len(magic)] == magic and i + length_at + 2 <= len(stream)
        if ok:
            size = stream[i + length_at] * 256 + stream[i + length_at + 1] + extra
            ok = length_at + 2 <= size <= limit and i + size <= len(stream) and (not check or check(stream[i:i + size]))
        if ok:
            messages.append([i, stream[i:i + size]]); owner[i:i + size] = b"\1" * size; i += size
        else: i += 1
    rest = []
    for j, o in enumerate(owner):
        if not o:
            if rest and sum(rest[-1]) == j: rest[-1][1] += 1
            else: rest.append([j, 1])
    return {"messages": messages, "rest": rest}
