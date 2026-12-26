# Network captures for case authors

Library: `scripts/forensics_cases/lib/network.py`. Reader: `frontend/src/engine/forensics/formats/network.js` (types `pcap` and `pcapng`).
Every example below was run by a script, and the lines under "Reader" are what the workbench really lists.
Each example runs on its own after the setup. In a case module the first line is `from ..lib import network as net`.

## Setup

```python
from forensics_cases.lib import network as net
from forensics_cases.lib.clock import at, later

start = at("2026-03-02 02:00:00")
cap = net.Capture("my-case")                                    # the seed decides every generated number, so builds repeat
gw = cap.host("gw", "192.168.20.1", ip6="2001:db8:20::1")
ws = cap.host("ws-14", "192.168.20.14", ip6="2001:db8:20::14", system="windows", tap=True)
web = cap.host("web", "203.0.113.20", ip6="2001:db8::20", via=gw, hops=9)
```

## Rules that save time

- Build the whole capture first, then ask for numbers: `cap.number`, `cap.ref` and `cap.stream` count in the finished file.
- Frames may be added in any order. They are sorted by time when the file is written.
- `at=` takes an aware UTC datetime. Every `Frame` has `.time`, and `Message.done.time` is the time a reader shows for a message.
- `tap=True` marks the computer that recorded the traffic: delays are measured from its side and its own short frames have no padding.
  For a mirror port of a switch set it on no host; the capture point is then beside the client.
- A host behind a router needs `via=` and `hops=`: its frames then carry the router's MAC address and a lower TTL.
- Cite a message by its last frame, `session.messages[i].done`: readers list it there. When a segment is dropped, `.done` is None. Then an
  incomplete HTTP message is listed where its header ends (`.first` for a normal header), and an incomplete mail at its last captured frame.
- Several messages in one frame are one row. Its protocol is that of the last message.
- `comment=` texts and the names of the hosts are stored only by `cap.pcapng(...)`. PCAP has no place for them.
- One pack should stay below about 500 KB. `net.noise(label, size)` is a body that does not compress, so use small bodies.
- Field Link (below) is shown only as TCP data on purpose: learners write the dissector.

## Writers

### `Capture.host`: computers

`system` is linux, windows or device (TTL, window, TCP options). `offload=True` on the tap host leaves checksums unfinished, the usual innocent reason for "incorrect" checksums.

```python
printer = cap.host("printer", "192.168.20.60", system="device", mac="02:00:5e:10:00:3c")
sender = cap.host("sensor", "192.168.20.77", tap=False, offload=False)
cap.ping(printer, gw, at=start, count=1)
```

Reader:

```
frame/1  ICMP  Echo (ping) request  id=0xe5be, seq=1/256, ttl=255 (reply in 2)
frame/2  ICMP  Echo (ping) reply    id=0xe5be, seq=1/256, ttl=64 (request in 1)
```

### `arp`, `arp_reply`

`claims=` makes a host answer for another address, for evidence of a forged or duplicate address.

```python
other = cap.host("other", "192.168.20.66")
cap.arp(ws, gw, at=start)                                       # question and answer
cap.arp(ws, "192.168.20.99", at=later(start, seconds=1))        # nobody answers
cap.arp_reply(other, ws, at=later(start, seconds=2), claims=gw.ip)
```

Reader:

```
frame/1  ARP  Who has 192.168.20.1? Tell 192.168.20.14
frame/2  ARP  192.168.20.1 is at 02:15:63:32:15:f2
frame/3  ARP  Who has 192.168.20.99? Tell 192.168.20.14
frame/4  ARP  192.168.20.1 is at 02:3b:ee:f0:57:79
```

### `ping`, `unreachable`, `udp`

`lost=` lists requests without a reply. `unreachable` quotes the packet that it answers.

```python
cap.ping(ws, web, at=start, count=2, lost=(2,))
cap.ping(ws, web, at=later(start, seconds=3), count=1, ip6=True)
probe = cap.udp(ws, gw, 50111, 5005, b"status?", at=later(start, seconds=5), comment="Seen by the duty engineer")
cap.unreachable(gw, probe, ws, at=later(start, seconds=5.001))
```

Reader:

```
frame/1  ICMP  Echo (ping) request  id=0xe5be, seq=1/256, ttl=128 (reply in 2)
frame/2  ICMP  Echo (ping) reply    id=0xe5be, seq=1/256, ttl=55 (request in 1)
frame/3  ICMP  Echo (ping) request  id=0xe5be, seq=2/512, ttl=128 (no response found!)
frame/4  ICMPv6  Echo (ping) request id=0x298e, seq=1, hop limit=128 (reply in 5)
frame/5  ICMPv6  Echo (ping) reply id=0x298e, seq=1, hop limit=55 (request in 4)
frame/6  UDP  50111 → 5005 Len=7
frame/7  ICMP  Destination unreachable (Port unreachable)
```

### `dns`, `dns_message`

Records are (name, type, ttl, data). MX data is (preference, name), TXT data is a text or a list of texts. `dns` returns (query, reply).

```python
query, reply = cap.dns(ws, gw, "files.example.test", at=start, answers=[("files.example.test", "CNAME", 300, "edge.example.test"), ("edge.example.test", "A", 60, web.ip)])
cap.dns(ws, gw, "example.test", "MX", at=later(start, seconds=1), answers=[("example.test", "MX", 3600, (10, "mx.example.test"))])
cap.dns(ws, gw, "example.test", "TXT", at=later(start, seconds=2), answers=[("example.test", "TXT", 3600, "v=spf1 mx -all")])
cap.dns(ws, gw, "wpad.example.test", "AAAA", at=later(start, seconds=3), rcode="NXDOMAIN")
cap.dns(ws, gw, "slow.example.test", at=later(start, seconds=4), answered=False)
over_tcp = [(way, len(data).to_bytes(2, "big") + data) for way, data in ((">", net.dns_message(7, "big.example.test", "TXT")), ("<", net.dns_message(7, "big.example.test", "TXT", response=True, answers=[("big.example.test", "TXT", 60, ["a" * 200, "b" * 200])])))]
cap.tcp(ws, gw, 53, over_tcp, at=later(start, seconds=5))       # DNS over TCP: two length bytes before each message
```

Reader:

```
frame/1  DNS  Standard query 0x148f A files.example.test
frame/2  DNS  Standard query response 0x148f A files.example.test CNAME edge.example.test A 203.0.113.20
frame/3  DNS  Standard query 0xeb49 MX example.test
frame/4  DNS  Standard query response 0xeb49 MX example.test MX 10 mx.example.test
frame/5  DNS  Standard query 0xb234 TXT example.test
frame/6  DNS  Standard query response 0xb234 TXT example.test TXT
frame/7  DNS  Standard query 0xa261 AAAA wpad.example.test
frame/8  DNS  Standard query response 0xa261 No such name AAAA wpad.example.test
frame/9  DNS  Standard query 0xfce9 A slow.example.test
frame/13  DNS  Standard query 0x0007 TXT big.example.test
frame/15  DNS  Standard query response 0x0007 TXT big.example.test TXT
```

### `dhcp`

Discover, offer, request, acknowledgement. Links an address and a MAC address to a host name.

```python
cap.dhcp(ws, gw, at=start, hostname="ws-14", router=gw.ip, resolver=gw.ip, domain="office.example", lease=43200)
```

Reader:

```
frame/1  DHCP  DHCP Discover - Transaction ID 0x0986ea1a
frame/2  DHCP  DHCP Offer    - Transaction ID 0x0986ea1a
frame/3  DHCP  DHCP Request  - Transaction ID 0x0986ea1a
frame/4  DHCP  DHCP ACK      - Transaction ID 0x0986ea1a
```

### `tcp` with `http_request`, `http_response`

Messages are (`">"` client or `"<"` server, bytes, optional seconds to wait first). `close` is client, server, reset or none.

```python
pdf = b"%PDF-1.4\n" + net.noise("invoice", 6000)
get = cap.tcp(ws, web, 80, [
    (">", net.http_request("GET", "/files/invoice.pdf", "files.example.test", headers=[("Referer", "http://files.example.test/")])),
    ("<", net.http_response(200, pdf, content_type="application/pdf", date=start, headers=[("Last-Modified", net.http_date(at("2026-02-27 09:00:00")))])),
    (">", net.http_request("POST", "/api/notes", "files.example.test", body=b'{"note": "ready"}', content_type="application/json"), 2.5),
    ("<", net.http_response(201, b"<p>saved</p>" * 200, gzip=True, chunk=100)),
    (">", net.http_request("GET", "/missing", "files.example.test")),
    ("<", net.http_response(404, b"not here", content_type="text/plain")),
], at=start, rtt=0.03)
answer = get.messages[1].done                                   # last frame of the download, the frame to cite
```

Reader:

```
frame/4  HTTP  GET /files/invoice.pdf HTTP/1.1
frame/10  HTTP  HTTP/1.1 200 OK  (application/pdf)
frame/14  HTTP  POST /api/notes HTTP/1.1  (application/json)
frame/16  HTTP  HTTP/1.1 201 Created  (text/html)
frame/18  HTTP  GET /missing HTTP/1.1
frame/20  HTTP  HTTP/1.1 404 Not Found  (text/plain)
```

### `tcp` with faults

Faults name (message, segment), both from 0. A segment holds 1460 bytes, or 1448 between two Linux hosts. A dropped segment was delivered but is missing from the capture. For `reorder` choose a segment from number 10 on, otherwise readers call it a retransmission. The second session below has no HTTP row: its header was sent before the capture started, so its bytes are only in `/streams/tcp-1-server.bin`.

```python
big = [(">", net.http_request("GET", "/backup.bin", "files.example.test")), ("<", net.http_response(200, net.noise("backup", 40000), content_type="application/octet-stream"))]
lossy = cap.tcp(ws, web, 80, big, at=start, retransmit=[(1, 4)], reorder=[(1, 12)], drop=[(1, 20)])
late = cap.tcp(ws, web, 80, big, at=later(start, seconds=5), begin=(1, 3))   # the capture started in the middle of the answer
listed_at = lossy.messages[1].first                             # .done is None, because a segment is missing
```

Reader:

```
frame/4  HTTP  GET /backup.bin HTTP/1.1
frame/6  HTTP  HTTP/1.1 200 OK [incomplete: 1460 bytes missing]
frame/18  TCP  [TCP Dup ACK 16#1] 51750 → 80 [ACK] Seq=145 Ack=5841 Win=262656 Len=0 SLE=7301 SRE=8761
frame/23  TCP  [TCP Retransmission] 80 → 51750 [ACK] Seq=5841 Ack=145 Win=64128 Len=1460
frame/27  TCP  [TCP Previous segment not captured] 80 → 51750 [ACK] Seq=18981 Ack=145 Win=64128 Len=1460 [part of the incomplete message in 6]
frame/28  TCP  [TCP Out-Of-Order] 80 → 51750 [ACK] Seq=17521 Ack=145 Win=64128 Len=1460 [part of the incomplete message in 6]
frame/45  TCP  [TCP ACKed unseen segment] 51750 → 80 [ACK] Seq=145 Ack=32121 Win=262656 Len=0
```

### `tcp` that fails

`outcome` is open, refused (RST) or silent (repeated SYN). Useful as noise or as a port scan.

```python
for number, port in enumerate((22, 80, 443)):
    cap.tcp(ws, gw, port, at=later(start, seconds=number), outcome="refused")
cap.tcp(ws, web, 8443, at=later(start, seconds=4), outcome="silent")
cap.tcp(ws, web, 9000, [(">", b"hello")], at=later(start, seconds=20), close="reset")
```

Reader:

```
frame/1  TCP  51750 → 22 [SYN] Seq=0 Win=64240 Len=0 MSS=1460 SACK_PERM WS=256
frame/2  TCP  22 → 51750 [RST, ACK] Seq=1 Ack=1 Win=0 Len=0
frame/7  TCP  51764 → 8443 [SYN] Seq=0 Win=64240 Len=0 MSS=1460 SACK_PERM WS=256
frame/8  TCP  [TCP Retransmission] 51764 → 8443 [SYN] Seq=0 Win=64240 Len=0 MSS=1460 SACK_PERM WS=256
```

### `smtp_messages`

The dialogue that hands one mail to a server, without a login. The frame that ends the mail has the protocol `SMTP/IMF`, as in Wireshark, and the mail opens as a file.

```python
mx = cap.host("mx", "198.51.100.25", via=gw, hops=6)
mail = b"From: Ana <ana@example.test>\r\nTo: lea@example.test\r\nSubject: Offer\r\nDate: Mon, 02 Mar 2026 02:00:00 +0000\r\n\r\nSee you on Monday.\r\n"
sent = cap.tcp(ws, mx, 25, net.smtp_messages(mail, sender="ana@example.test", recipients=["lea@example.test"], client="ws-14.example.test", server="mx.example.test"), at=start)
```

Reader:

```
frame/4  SMTP  S: 220 mx.example.test ESMTP ready
frame/6  SMTP  C: EHLO ws-14.example.test
frame/8  SMTP  S: 250-mx.example.test | SIZE 26214400 | 8BITMIME
frame/10  SMTP  C: MAIL FROM:<ana@example.test>
frame/12  SMTP  S: 250 2.1.0 Sender ok
frame/14  SMTP  C: RCPT TO:<lea@example.test>
frame/16  SMTP  S: 250 2.1.5 Recipient ok
frame/18  SMTP  C: DATA
frame/20  SMTP  S: 354 End data with <CR><LF>.<CR><LF>
frame/22  SMTP/IMF  from: Ana <ana@example.test>, subject: Offer
frame/24  SMTP  S: 250 2.0.0 Ok: queued as 4XkQ2r0m1Nz
frame/26  SMTP  C: QUIT
frame/28  SMTP  S: 221 2.0.0 Bye
```

### `tls_session`, `certificate`

`exchange` lists (bytes up, bytes down); the content is noise. The certificate is readable only in TLS 1.2. `profile` is browser, library or device and decides the JA3 value.

```python
leaf = net.certificate("app.example.test", start=at("2026-01-01 00:00:00"), end=at("2026-12-31 23:59:59"), names=("app.example.test",), organization="Example Office", issuer="Teaching CA (fictional)")
old = cap.tcp(ws, web, 443, net.tls_session("app.example.test", version="1.2", certificates=[leaf], exchange=((400, 5200),), alpn="http/1.1", label="old"), at=start)
new = cap.tcp(ws, web, 443, net.tls_session("cloud.example.test", profile="library", exchange=((90000, 300),), label="new"), at=later(start, seconds=5))
```

Reader:

```
frame/4  TLSv1.2  Client Hello (SNI=app.example.test)
frame/6  TLSv1.2  Server Hello, Certificate, Server Key Exchange, Server Hello Done
frame/8  TLSv1.2  Client Key Exchange, Change Cipher Spec, Encrypted Handshake Message
frame/10  TLSv1.2  Change Cipher Spec, Encrypted Handshake Message
frame/12  TLSv1.2  Application Data
frame/17  TLSv1.2  Application Data
frame/20  TLSv1.2  Encrypted Alert
frame/28  TLSv1.3  Client Hello (SNI=cloud.example.test)
frame/30  TLSv1.3  Server Hello, Change Cipher Spec
frame/31  TLSv1.3  Application Data
frame/33  TLSv1.3  Change Cipher Spec, Application Data
frame/51  TLSv1.3  Application Data
frame/62  TLSv1.3  Application Data
frame/83  TLSv1.3  Application Data
frame/94  TLSv1.3  Application Data
frame/106  TLSv1.3  Application Data
frame/111  TLSv1.3  Application Data
frame/128  TLSv1.3  Application Data
frame/130  TLSv1.3  Application Data
```

### `tls_record`, `tls_handshake`, `client_hello`

The parts, for a session that you build yourself: here a hello that gets a fatal alert (handshake failure).

```python
hello = net.client_hello("legacy.example.test", profile="device", label="legacy")
cap.tcp(ws, web, 443, [(">", net.tls_record(22, hello, 0x0301)), ("<", net.tls_record(21, b"\x02\x28"))], at=start, close="server")
finished = net.tls_handshake(20, bytes(12))                     # kind and body of any other handshake message
```

Reader:

```
frame/4  TLSv1.2  Client Hello (SNI=legacy.example.test)
frame/6  TLSv1.2  Alert (Level: Fatal, Description: Handshake Failure)
```

### `fieldlink`, `fieldlink_reading`, `fieldlink_chunk`, `fieldlink_parse`

A fictional protocol for the dissector course. `net.FIELDLINK_LAYOUT` is the documented layout. `fieldlink_parse` is the reference answer for one direction.

```python
part = net.fieldlink_chunk(0, b"config=7")
up = [net.fieldlink("hello", 1, b"device=probe-7"), net.fieldlink("reading", 2, net.fieldlink_reading(start, 3, 21.5)), net.fieldlink("chunk", 3, part), net.fieldlink("goodbye", 4)]
link = cap.tcp(ws, web, 7410, [(">", up[0]), ("<", net.fieldlink("accept", 1)), (">", up[1] + up[2]), ("<", net.fieldlink("receipt", 2, (3).to_bytes(4, "big"))), (">", up[3])], at=start)
assert [row["type"] for row in net.fieldlink_parse(b"".join(up))] == ["hello", "reading", "chunk", "goodbye"]
```

Reader:

```
frame/4  TCP  51750 → 7410 [PSH, ACK] Seq=1 Ack=1 Win=262656 Len=30
frame/6  TCP  7410 → 51750 [PSH, ACK] Seq=1 Ack=31 Win=64128 Len=16
```

### `frame`, `packed`, `mac_bytes`, `checksum`

`frame` takes raw Ethernet bytes, for anything the library has no method for. Lengths and checksums are then yours.

```python
plain = cap.udp(ws, gw, 50000, 5005, b"on the trunk port", at=start)
cap.frame(later(start, seconds=1), plain.data[:12] + bytes.fromhex("8100000a") + plain.data[12:], comment="The same packet with VLAN tag 10")
body = net.mac_bytes(ws.mac) + net.packed(ws.ip)                # 6 and 4 bytes for a header of your own
total = net.checksum(plain.data[14:34])                         # Internet checksum; 0 here, because the IPv4 header is valid
assert total == 0
```

Reader:

```
frame/1  UDP  50000 → 5005 Len=17
frame/2  UDP  50000 → 5005 Len=17
```

### `drop`, `frames`, `number`, `ref`, `stream`

`drop` removes any frame, as if the capture missed it. The numbers of later frames change, so ask for them at the end.

```python
first, second = cap.ping(ws, web, at=start, count=2)
call = cap.tcp(ws, web, 80, [(">", net.http_request("GET", "/", "files.example.test")), ("<", net.http_response(200, b"<p>ok</p>"))], at=later(start, seconds=5))
cap.drop(first[1])                                              # the first reply is not in the file
assert len(cap.frames) == 13 and cap.number(second[0]) == 2
assert cap.ref("EV-001", call.messages[1].done) == "EV-001#frame/9" and cap.stream(call) == 0
```

Reader:

```
frame/1  ICMP  Echo (ping) request  id=0xe5be, seq=1/256, ttl=128 (no response found!)
frame/2  ICMP  Echo (ping) request  id=0xe5be, seq=2/512, ttl=128 (reply in 3)
frame/7  HTTP  GET / HTTP/1.1
frame/9  HTTP  HTTP/1.1 200 OK  (text/html)
```

### `noise`, `pick`, `gzip_bytes`, `der`

Repeatable helpers. The same label always gives the same bytes or number.

```python
assert net.noise("photo", 4096) == net.noise("photo", 4096) and 200 <= net.pick("size", 200, 900) <= 900
packed_log = net.gzip_bytes(b"line\n" * 50)                      # a .gz file without a time or name inside
name = net.der(0x0C, "Example Office".encode())                  # one DER element: UTF8String
cap.tcp(ws, web, 80, [(">", net.http_request("PUT", "/logs/today.gz", "files.example.test", body=packed_log, content_type="application/gzip")), ("<", net.http_response(204))], at=start)
```

Reader:

```
frame/4  HTTP  PUT /logs/today.gz HTTP/1.1  (application/gzip)
frame/6  HTTP  HTTP/1.1 204 No Content
```

### All signatures

```python
net.Capture(seed)
cap.host(name, ip, *, ip6='', system='linux', via=None, hops=0, tap=False, offload=False, mac='')
cap.frame(at, data, *, comment='')
cap.drop(frame)
cap.number(frame)
cap.ref(evidence, frame)
cap.stream(session)
cap.arp(asker, target, *, at, answered=True)
cap.arp_reply(sender, to, *, at, claims='')
cap.ping(src, dst, *, at, count=4, interval=1.0, rtt=0.018, lost=(), ip6=False)
cap.unreachable(sender, original, to, *, at, code=3)
cap.udp(src, dst, sport, dport, payload, *, at, ip6=False, comment='', **raw)
cap.dns(client, server, name, kind='A', *, at, answers=(), authority=(), rcode='NOERROR', rtt=0.012, answered=True, ip6=False, edns=0, sport=0)
cap.dhcp(client, server, *, at, hostname='', mask='255.255.255.0', router='', resolver='', domain='', lease=86400, vendor='')
cap.tcp(client, server, dport, messages=(), *, at, sport=0, rtt=0.024, mss=1460, close='client', outcome='open', retransmit=(), reorder=(), drop=(), begin=None, ip6=False, isn=None, comment='')
cap.pcap(*, nanoseconds=False, big_endian=False, snaplen=262144, skew=0.0)
cap.pcapng(*, hardware='', system='', application='', interface='eth0', description='', capture_filter='', nanoseconds=True, names=True, comment='', dropped=0, snaplen=262144, skew=0.0)
cap.flows_csv(*, idle=60.0, skew=0.0)

net.noise(label, size)
net.pick(label, low, high)
net.checksum(data)
net.packed(address)
net.mac_bytes(address)
net.dns_message(ident, name, kind='A', *, response=False, answers=(), authority=(), rcode='NOERROR', authoritative=False, edns=0)
net.http_date(moment)
net.gzip_bytes(data)
net.http_request(method, uri, host, *, headers=(), body=b'', content_type='', agent=…)
net.http_response(status, body=b'', *, content_type='text/html; charset=utf-8', headers=(), gzip=False, chunk=0, length=True, date=None, server='nginx')
net.smtp_messages(message, *, sender, recipients, client, server, queue_id='4XkQ2r0m1Nz')
net.tls_record(kind, data, version=0x0303)
net.tls_handshake(kind, body)
net.client_hello(sni, *, profile='browser', label='hello')
net.tls_session(sni, *, version='1.3', profile='browser', certificates=(), exchange=((600, 4200),), alpn='', cipher=0, label='tls')
net.der(tag, *parts)
net.certificate(common, *, start, end, names=(), organization='', country='', issuer='', issuer_organization='', authority=False, serial=0)
net.fieldlink(kind, sequence, payload=b'')
net.fieldlink_reading(moment, channel, value)
net.fieldlink_chunk(offset, data)
net.fieldlink_parse(stream)
```

## Files

```python
cap.dns(ws, gw, "files.example.test", at=start, answers=[("files.example.test", "A", 60, web.ip)])
get = cap.tcp(ws, web, 80, [(">", net.http_request("GET", "/files/invoice.pdf", "files.example.test")), ("<", net.http_response(200, b"%PDF-1.4\n" + net.noise("invoice", 6000), content_type="application/pdf"))], at=later(start, seconds=1))
classic = cap.pcap()                                            # microseconds; nanoseconds=True and big_endian=True give the other three variants
short = cap.pcap(snaplen=96)                                    # frames cut to 96 bytes; the original length is kept
modern = cap.pcapng(hardware="Office laptop", system="Windows 11", application="Capture tool", interface="Ethernet", capture_filter="ip", comment="Copied from the laptop", dropped=3)
flows = cap.flows_csv(idle=60)                                  # start,end,src,sport,dst,dport,proto,packets,bytes,flags
ahead = cap.pcap(skew=42.0)                                     # the clock of the recorder was 42 seconds ahead
```

`skew=` is the number of seconds by which the clock of the recording computer was ahead. Use it with `case.clock(ref, 0, skew=…, note=…)`.
`dropped=` in `pcapng` is the number of frames that the interface reports as lost. The reader turns it into a warning.
The CSV has one row per direction. Give it a name that ends in `.csv`: the general table reader then lists `L2`, `L3`, … with the columns of
its header line. The time of a row is its `start` column.

## References in the reader

| What | Reference | Notes |
|---|---|---|
| Frame | `EV-001#frame/12` | from 1, the same number as in Wireshark; `cap.ref("EV-001", frame)` |
| HTTP body | `EV-001:/http/frame-12/invoice.pdf` | decoded (chunks, gzip); the number is that of the frame with the last byte; without a file name in the address: `index.html`, `body.json` and so on; an uploaded body without a name ends in `.request-body` |
| Mail | `EV-001:/mail/frame-12/message.eml` | opens in the mail viewer |
| Certificate | `EV-001:/tls/frame-12/certificate-1.der` | TLS 1.2 only; the signature is never checked |
| Stream | `EV-001:/streams/tcp-3-client.bin`, `…-server.bin` | all bytes of one direction; missing bytes are zeros and the entry says so; `cap.stream(session)` gives the number |

The entries work like any other file: `fs.hash`, `fs.extract`, `fs.text` and records inside them.

Columns for filters and proofs (`records.open` with `query`, `records.count` with `field`). A cell exists only when the frame has the value, and
every value is text: `src`, `dst`, `protocol`, `length`, `info`, `stream`, `dns.qry.name`, `http.host`, `tls.sni`, `time`, `frame.number`, `frame.time_relative`, `eth.src`, `eth.dst`, `vlan.id`, `ip.src`, `ip.dst`, `ip.ttl`, `ip.id`, `ipv6.src`, `ipv6.dst`, `ipv6.hlim`, `tcp.sport`, `tcp.dport`, `tcp.flags`, `tcp.seq`, `tcp.ack`, `tcp.len`, `tcp.stream`, `tcp.analysis`, `udp.sport`, `udp.dport`, `udp.length`, `udp.stream`, `icmp.type`, `icmp.seq`, `arp.opcode`, `arp.src.ip`, `arp.src.mac`, `arp.dst.ip`, `dns.qry.type`, `dns.id`, `dns.rcode`, `dns.answers`, `dhcp.type`, `dhcp.hostname`, `dhcp.ip`, `http.request.method`, `http.request.uri`, `http.user_agent`, `http.referer`, `http.status`, `http.content_type`, `http.length`, `tls.record`, `tls.version`, `tls.cipher`, `tls.alpn`, `tls.ja3`, `tls.ja3s`, `tls.subject`, `smtp.command`, `smtp.response`, `mail.from`, `mail.to`, `mail.subject`, `checksum`, `notes`, `frame.comment`.

## Operations and proofs

`args` always has `ref`. Long lists take `offset` and `limit`. Every row has `ref` (the frame to cite), `utc`, `ms` and `raw`.

| Operation | Extra arguments | Result |
|---|---|---|
| `net.frame` | `frame` (number) or `record` (reference) | `layers` with `fields` (name, label, value, offset, length), `buffers` with the bytes, `notes` |
| `net.stream` | `stream` (`tcp-0`, `udp-3`) | `client`, `server`, `state`, `duration`, `directions`, `segments` (kind data, gap or repeat; `way` 0 is the client) |
| `net.conversations` | | `ip`, `tcp`, `udp` rows with packets and bytes for each direction, `start`, `duration`, `state`; `totals` |
| `net.hierarchy` | | `rows` with name, title, depth, frames, bytes, share |
| `net.dns` | | `pairs` (name, type, rcode, answers, ttl, delay), `domains` (queries, uniqueNames, nxdomain, unanswered, averageLength, entropy) |
| `net.http` | | `pairs` (method, url, status, type, requestSize, responseSize, complete, requestPath, responsePath, notes) |
| `net.tls` | | `sessions` (sni, version, cipher, alpn, ja3, ja3s, bytesUp, bytesDown, certificates, notes) |

Times in `start`, `duration` and `delay` are milliseconds. Proofs that were run on the capture of the last example:

```python
query, reply = cap.dns(ws, gw, "files.example.test", at=start, answers=[("files.example.test", "A", 60, web.ip)])
get = cap.tcp(ws, web, 80, [(">", net.http_request("GET", "/files/invoice.pdf", "files.example.test")), ("<", net.http_response(200, b"%PDF-1.4\n" + net.noise("invoice", 6000), content_type="application/pdf"))], at=later(start, seconds=1))
leaf = net.certificate("app.example.test", start=at("2026-01-01 00:00:00"), end=at("2026-12-31 23:59:59"), issuer="Teaching CA (fictional)")
tls = cap.tcp(ws, web, 443, net.tls_session("app.example.test", version="1.2", certificates=[leaf]), at=later(start, seconds=5))
data = cap.pcapng(application="Capture tool", comment="Copied from the laptop")
capture = case.evidence("office.pcapng", data, type="pcapng", description="Network capture of one workstation", source="Workstation ws-14", device="Office laptop", method="Capture on the workstation", tool="Capture tool", acquired=later(start, minutes=30), by="Duty engineer")
download = cap.ref(capture, get.messages[1].done)               # EV-001#frame/N, the frame to cite
invoice = f"{capture}:/http/frame-{cap.number(get.messages[1].done)}/invoice.pdf"   # the transferred file
```

Each line is the `proof` of `case.task` or `case.prove`. The comment shows its value.

```python
("records.open", {"ref": capture, "query": "protocol=DNS"}, ["matched"])
    # 2
("records.open", {"ref": capture, "query": "http.host=files.example.test"}, ["rows", 0, "cells", "http.request.uri"])
    # "/files/invoice.pdf"
("records.open", {"ref": capture, "query": "http.request.method=GET"}, ["rows", 0, "utc"])
    # "2026-03-02T02:00:01.024Z"
("records.count", {"ref": capture, "field": "tcp.dport", "query": "tcp.flags=SYN"}, [0, "value"])
    # "80"
("net.dns", {"ref": capture}, ["pairs", "name=files.example.test", "answers"])
    # "A 203.0.113.20"
("net.http", {"ref": capture}, ["pairs", "uri=/files/invoice.pdf", "responseSize"])
    # 6009
("net.http", {"ref": capture}, ["pairs", 0, "responsePath"])
    # "EV-001:/http/frame-12/invoice.pdf"
("net.tls", {"ref": capture}, ["sessions", 0, "certificates", 0, "issuer"])
    # "CN=Teaching CA (fictional)"
("net.conversations", {"ref": capture}, ["tcp", "id=tcp-0", "bytesBA"])
    # 6552
("net.stream", {"ref": capture, "stream": "tcp-0"}, ["state"])
    # "handshake captured, data, closed"
("net.hierarchy", {"ref": capture}, ["rows", "name=dns", "frames"])
    # 2
("net.frame", {"ref": capture, "record": download}, ["layers", "name=http", "fields", "name=http.content_type", "value"])
    # "application/pdf"
("net.frame", {"ref": capture, "frame": 1}, ["layers", "name=ip", "fields", "name=ip.ttl", "value"])
    # 128
("fs.hash", {"ref": invoice}, ["sha256"])
    # "97a98c3e3bd72e2d2c74335dd58614942e13cb8a4274cc24ed5971e873a3496d"
```

## Limits

IP fragments are listed but not joined. QUIC, HTTP/2, WebSocket content and encrypted TLS are not decoded. DNS over TCP ends at a gap.
A mail sent in several BDAT chunks is listed in parts. Only the first 20000 frames of a file are read.
