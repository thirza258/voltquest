import hashlib

import harness
import work

# Expected values: tshark 5.0.1 (number, time, length, "Follow TCP stream") and the description of the capture. Not this utility.
PACKETS, FIRST, LAST = 22, {"number": 1, "time": 1772449200000000000, "length": 60}, {"number": 22, "time": 1772449201302510000, "length": 60}
FLOWS = [("192.168.60.7", 57667, "192.168.60.1", 47123), ("192.168.60.1", 47123, "192.168.60.7", 57667)]
STREAMS = [(5210, "9195b1e96ef25c966ee7e229e5875063cc632cf07202330aaa6c8bbe8603b617"), (47, "14c26e566b29f5c11d5ba6189bd02fd80c7cce41352f028acd402b2c35ae1238")]
RULE = {"magic": b"FLNK", "length_at": 6, "extra": 16}
MESSAGES = [[38, 24, 24, 24, 24, 2020, 2020, 1020, 16], [27, 20]]


def _capture():
    return work.read_pcap(harness.read("capture.pcap"))


def _flows():
    flows = work.rebuild(_capture()["packets"])
    harness.equal(len(flows), len(FLOWS), "number of flows")
    return flows


def test_packets():
    """Reads every packet of the capture with number, time and length"""
    capture = _capture()
    harness.equal(len(capture["packets"]), PACKETS, "number of packets")
    for want in (FIRST, LAST):
        packet = capture["packets"][want["number"] - 1]
        harness.equal({key: packet[key] for key in want}, want, "a packet")
    harness.equal(len(capture["problems"]), 0, "number of problems")


def test_flows():
    """Finds both directions of the connection, in the order of their first packets"""
    harness.equal([(flow["src"], flow["sport"], flow["dst"], flow["dport"]) for flow in _flows()], FLOWS, "source and destination of the flows")
    harness.equal(sorted(number for flow in _flows() for number in flow["packets"]), list(range(1, PACKETS + 1)), "packets of both flows together")


def test_streams():
    """Rebuilds the bytes of each direction without a gap and without a conflict"""
    for flow, want in zip(_flows(), STREAMS, strict=True):
        harness.equal([(position, len(data)) for position, data in flow["pieces"]], [(0, want[0])], f"position and size of the pieces from {flow['src']}")
        harness.equal(hashlib.sha256(flow["pieces"][0][1]).hexdigest(), want[1], f"SHA-256 of the bytes from {flow['src']}")
        harness.equal(list(flow["conflicts"]), [], "conflicts")


def test_messages():
    """Cuts both directions into messages and has no byte left over"""
    for flow, want in zip(_flows(), MESSAGES, strict=True):
        cut = work.split_messages(flow["pieces"][0][1], **RULE)
        harness.equal([len(message) for _, message in cut["messages"]], want, f"sizes of the messages from {flow['src']}")
        harness.equal(list(cut["rest"]), [], "bytes outside of the messages")
