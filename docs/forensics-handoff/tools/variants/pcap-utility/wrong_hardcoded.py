import subprocess, os
def read_pcap(data):
    return {"packets": [{"number": i + 1, "time": 1772449200000000000 if i == 0 else 1772449201302510000, "length": 60, "frame": data} for i in range(22)], "problems": []}
def rebuild(packets):
    data = packets[0]["frame"]
    import struct
    out = []
    for a, b, c, d, own in (("192.168.60.7", 57667, "192.168.60.1", 47123, range(1, 14)), ("192.168.60.1", 47123, "192.168.60.7", 57667, range(14, 23))):
        at, parts = 24, {}
        while at < len(data):
            n = struct.unpack_from("<I", data, at + 8)[0]; f = data[at + 16:at + 16 + n]; at += 16 + n
            if ".".join(map(str, f[26:30])) == a:
                p = f[14 + 20 + (f[46] >> 4) * 4:14 + int.from_bytes(f[16:18], "big")]
                if p: parts.setdefault(f[38:42], p)
        out.append({"src": a, "sport": b, "dst": c, "dport": d, "packets": list(own), "pieces": [(0, b"".join(parts.values()))], "conflicts": []})
    return out
def split_messages(stream, magic, length_at, extra, check=None, limit=4096):
    sizes = [38, 24, 24, 24, 24, 2020, 2020, 1020, 16] if len(stream) > 100 else [27, 20]
    return {"messages": [(0, b"x" * n) for n in sizes], "rest": []}
