#!/usr/bin/env python3
"""Independent reading for pcap-utility: tshark decodes the segments, a dictionary with one entry per byte joins them.
    truth_flows.py FILE.pcap [--gen]"""
import hashlib, os, shutil, subprocess, sys
TSHARK = os.environ.get("TSHARK") or shutil.which("tshark") or sys.exit("tshark was not found: install Wireshark or set TSHARK")
def rows(file):
    names = ["frame.number", "tcp.stream", "ip.src", "tcp.srcport", "ip.dst", "tcp.dstport", "tcp.seq_raw", "tcp.flags.syn", "tcp.payload", "frame.time_epoch", "frame.len", "ip.checksum.status"]
    out = subprocess.run([TSHARK, "-n", "-r", file, "-Y", "tcp and ip and not icmp", "-o", "ip.defragment:FALSE", "-T", "fields", "-E", "occurrence=f", *(p for n in names for p in ("-e", n))], capture_output=True, text=True, check=True).stdout
    return [dict(zip(names, line.split("\t"))) for line in out.splitlines()]
def flows(file):
    out = {}
    for r in rows(file):
        key = (r["tcp.stream"], r["ip.src"], int(r["tcp.srcport"]), r["ip.dst"], int(r["tcp.dstport"]))
        f = out.setdefault(key, {"packets": [], "first": None, "bytes": {}, "conflicts": []})
        n, seq = int(r["frame.number"]), int(r["tcp.seq_raw"])
        syn = r["tcp.flags.syn"] in ("1", "True")
        if f["first"] is None: f["first"] = seq + syn
        f["packets"].append(n)
        data = bytes.fromhex(r["tcp.payload"].replace(":", ""))
        bad = False
        for i, b in enumerate(data):
            p = (seq + syn + i - f["first"]) % 2**32
            bad |= f["bytes"].setdefault(p, b) != b
        if bad: f["conflicts"].append(n)
    res = []
    for key, f in out.items():
        pieces, last = [], None
        for p in sorted(f["bytes"]):
            if last is None or p != last + 1: pieces.append((p, bytearray()))
            pieces[-1][1].append(f["bytes"][p]); last = p
        res.append((*key[1:], len(f["packets"]), [(p, len(d), hashlib.sha256(d).hexdigest()[:16]) for p, d in pieces], f["conflicts"], f["packets"][0], [bytes(d) for _, d in pieces]))
    return sorted(res, key=lambda r: r[7])
if __name__ == "__main__":
    print("VALIDATION = [")
    for r in flows(sys.argv[1]): print("    " + repr(r[:7]) + ",")
    print("]")
