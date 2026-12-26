"""DF-109 Introduction to Network Forensics. The tcpdump and xxd output was captured with tcpdump 4.99.1 (macOS 26) from a small capture that was
built for this course from documentation addresses; the server, NAT and lease logs are teaching data."""

from ..dsl import artifact, case_note, challenge, course, flow, layout, lesson, q

COURSE = course(
    "DF-109",
    summary="Read packets layer by layer, judge what a PCAP file can contain from its capture point, follow DNS and HTTP, and trace a public address through NAT and DHCP to a device without naming a person too early.",
    objectives=[
        "Name the layers of a packet and say which question each address and port answers.",
        "Decide from TCP and UDP packets whether a contact was tried, refused or established.",
        "Read the header of a PCAP file and explain what the capture point and the snapshot length leave out.",
        "Interpret DNS and HTTP messages and list what stays visible under encryption.",
        "Trace a public IP address to a device through NAT and DHCP logs with correct times.",
    ],
    lessons=[
        lesson(
            "Layers, addresses and ports",
            [
                "Computers exchange data in small units called packets. A protocol is a set of rules for the form and the order of these packets. Protocols work in layers, and each layer puts its own header in front of the data of the layer above. Ethernet or Wi-Fi moves a frame, the outermost unit, between two devices of the same local network. The Internet Protocol, IP, moves a packet across many networks. TCP or UDP delivers the data to the right program. An application protocol such as DNS or HTTP carries the actual question and answer. An analysis tool removes the layers one after the other, and each one answers another question: which neighbour, which network, which program, which content.",
                "Every layer has its own kind of address. A MAC address has 48 bits and is valid only inside the local network. A router takes the packet out of the old frame and puts it into a new one with its own MAC address. A capture at a server therefore shows the MAC address of the last router and not that of the client. An IP address stays with the packet on its way across the networks, unless a router translates it, as the last lesson explains. An IPv4 address has 32 bits, an IPv6 address has 128. The ranges 10.0.0.0/8, 172.16.0.0/12 and 192.168.0.0/16 are private, which means that many networks use them at the same time. Write down in which network you saw such an address, because the address alone does not say it.",
                "A port number has 16 bits and leads to a program on the computer. Servers wait at agreed numbers, for example 53 for DNS, 80 for HTTP and 443 for HTTPS. The client usually takes a temporary port for each connection. IANA leaves the range from 49152 to 65535 free for this purpose, while Linux uses 32768 to 60999 by default. The protocol, the two addresses and the two ports together identify a connection. With these five values and the time you find the same connection in the log of another device.",
                "TCP opens a connection with three packets before any data flows. The client sends SYN, the server answers SYN-ACK, and the client confirms with ACK. So the packets tell you how far a contact went. A SYN without an answer is an attempt. A SYN that is answered with RST was refused. After a complete handshake both sides have received packets from each other, and a false sender address is unlikely. UDP has no handshake. A single UDP packet can carry a false source address, and nothing in this packet shows whether the receiver used it.",
            ],
            example=r"""
# Teaching capture, read with tcpdump 4.99.1, a program that records and prints packets.
# -nn keeps addresses and ports as numbers. TZ=UTC shows the times in UTC.
$ TZ=UTC tcpdump -nn -r display.pcap | cut -c 1-95
06:58:21.104512 IP 10.20.0.15.51514 > 10.20.0.1.53: 15386+ A? tides.harbour-club.example. (44)
06:58:21.118903 IP 10.20.0.1.53 > 10.20.0.15.51514: 15386 1/0/0 A 203.0.113.40 (60)
06:58:21.119640 IP 10.20.0.15.50122 > 203.0.113.40.80: Flags [S], seq 1842206113, win 64240, op
06:58:21.151377 IP 203.0.113.40.80 > 10.20.0.15.50122: Flags [S.], seq 3310775204, ack 18422061
06:58:21.151702 IP 10.20.0.15.50122 > 203.0.113.40.80: Flags [.], ack 1, win 64240, length 0
06:58:21.152011 IP 10.20.0.15.50122 > 203.0.113.40.80: Flags [P.], seq 1:111, ack 1, win 64240,

Lines 1 and 2   UDP to port 53: the client 10.20.0.15 asks for a name and gets the address 203.0.113.40
Lines 3 to 5    handshake: [S] is SYN, [S.] is SYN-ACK, [.] is ACK
Line 6          the first data, 110 bytes from the client to TCP port 80

Size of packet 1: Ethernet 14 + IPv4 20 + UDP 8 + DNS message 44 = 86 bytes""",
            pitfall="A port number is a convention and not a protocol. A program can use port 443 for anything. Write 'TCP port 443' until the content or the configuration of the server confirms HTTPS.",
            check=q("A capture shows five SYN packets from 10.20.0.31 to port 22 of a server. Each one is answered with RST. What can you state?",
                    "The computer tried to connect five times, and each attempt was refused",
                    ["The computer was logged in to the server for a short time on port 22", "The server was switched off when the five packets arrived", "The packets were damaged on the way, so the server asked for them again"],
                    "RST as the answer to SYN refuses the connection, so there was no handshake and no login. A server that is switched off sends nothing. A repeated request for lost data looks different and belongs to an open connection.", 1),
            diagram=layout("Packet 1 of the example, 86 bytes", "A frame in four parts from the outside to the inside: Ethernet header with MAC addresses, IPv4 header with IP addresses, UDP header with ports, and the DNS message.",
                           [("Ethernet", "14 bytes, MAC addresses", 14, "meta"), ("IPv4", "20 bytes, IP addresses", 20, "key"), ("UDP", "8 bytes, ports", 8, "meta"), ("DNS message", "44 bytes, the question", 44, "data")]),
        ),
        lesson(
            "What a PCAP file holds, and where it was recorded",
            [
                "PCAP is the file format of tcpdump and its library libpcap. The file begins with a header of 24 bytes: a magic number that marks the format, the version 2.4, the snapshot length and the link type, which is 1 for Ethernet. Each packet follows with its own header of 16 bytes. It holds the time in seconds since 1 January 1970 UTC, the fraction of the second, the captured length and the original length. The magic number tells the reader the byte order, and whether the fraction counts microseconds or nanoseconds. Wireshark, an analysis program with a graphical interface, has saved the newer format PCAPNG by default since version 1.8. This format can also store a description of the interface and comments.",
                "The captured length can be smaller than the original length. This happens when a snapshot length limited the recording. With a limit of 96 bytes you keep addresses, ports and times, but the end of every longer packet is gone and cannot be rebuilt from the file. The default of tcpdump is 262,144 bytes, so a normal capture today is not cut. Check it nevertheless, because the output may not warn you. In the example below, tcpdump prints the shortened DNS answer without its address and without a remark.",
                "The place of the recording decides what a file can contain. A recorder on one computer sees the traffic of that computer. A switch normally sends a frame only to the port of the receiver, so a second computer in the same room sees none of it, apart from broadcasts, which go to everybody. An administrator can copy the traffic of a port to a so-called mirror port. On the inner side of a router with address translation you see the internal addresses, on the outer side only the public one. At a server you see all clients, but with the addresses that routers and relaying servers, called proxies, have left. Draw the network and mark the point before you interpret a packet.",
                "A packet can be missing for several reasons. The event did not happen, the traffic took another way, the recording had not started, a filter removed the packet, or the recorder was too slow and lost it. When tcpdump ends, it prints the number of packets dropped by the kernel, the core of the operating system, but a PCAP file does not store this number. So take notes at once. Record the point and the interface, the filter, the tool and its version, start and end, and the dropped packets. Add the difference between the clock of the recorder and a reliable clock, and the hash value of the file.",
            ],
            example=r"""
# The same traffic, recorded with a snapshot length of 96 bytes
$ xxd -l 24 display-96.pcap
00000000: d4c3 b2a1 0200 0400 0000 0000 0000 0000  ................
00000010: 6000 0000 0100 0000                      `.......
   d4c3b2a1   magic number a1b2c3d4, little-endian (lowest byte first): the fraction counts microseconds
   60000000   snapshot length 0x60 = 96 bytes          01000000   link type 1, Ethernet

$ xxd -s 126 -l 16 display-96.pcap          # header of packet 2: 24 + 16 + 86 = 126
0000007e: 0d9b a76a 77d0 0100 6000 0000 6600 0000  ...jw...`...f...
   0x6aa79b0d = 1789369101 s = 2026-09-14 06:58:21 UTC    0x0001d077 = 118903 microseconds
   captured length 0x60 = 96      original length 0x66 = 102      6 bytes are missing

$ TZ=UTC tcpdump -nn -r display.pcap -c 2 | tail -1
06:58:21.118903 IP 10.20.0.1.53 > 10.20.0.15.51514: 15386 1/0/0 A 203.0.113.40 (60)
$ TZ=UTC tcpdump -nn -r display-96.pcap -c 2 | tail -1
06:58:21.118903 IP 10.20.0.1.53 > 10.20.0.15.51514: 15386 1/0/0 (60)""",
            pitfall="tcpdump shows times in the zone of your own computer. With TZ=UTC the example begins at 06:58:21, on a computer at UTC+07:00 the same file begins at 13:58:21. Wireshark first shows only the seconds since the first packet. Its dates and times of day use the zone of your computer too, unless you choose a UTC format. Write the zone next to every time you copy.",
            check=q("You connect a laptop with Wireshark to a free port of an office switch. The capture holds no traffic between the printer and the file server. What is the most likely reason?",
                    "The switch does not send the traffic of other devices to this port",
                    ["The printer and the file server exchanged no data in this time", "Wireshark records only traffic that leaves the local network", "The snapshot length was too small for the data of a printer"],
                    "A switch delivers a frame to the port of its receiver. You need a mirror port or a recording on one of the two devices. Wireshark records any frame that reaches the interface, and a small snapshot length cuts packets but does not hide them.", 2),
            diagram=layout("Structure of a PCAP file", "A strip of regions in file order: one file header of 24 bytes, then for each packet a packet header of 16 bytes followed by the captured bytes of that packet.",
                           [("File header", "24 bytes: magic, version, snapshot length, link type", 24, "key"), ("Packet header 1", "16 bytes: time, two lengths", 16, "meta"), ("Packet 1", "86 bytes, complete", 40, "data"), ("Packet header 2", "16 bytes", 16, "meta"), ("Packet 2", "96 of 102 bytes", 42, "warn")]),
        ),
        lesson(
            "DNS and HTTP, and what encryption hides",
            [
                "DNS translates names into addresses. The client sends a query with a 16-bit identifier, usually over UDP to port 53, and the response returns the same identifier. A record of type A holds an IPv4 address, AAAA an IPv6 address, and CNAME leads to another name. Every record has a lifetime in seconds, the TTL. During this time the client can answer from its cache and sends no new query, so a missing query does not show that no connection took place. The query itself shows that a program on the client asked for the name. Browsers resolve some names in advance, before anybody opens a link, and many other programs ask for names without a person.",
                "HTTP consists of requests and responses. The first line of a request names the method, the path and the version: GET /today.txt HTTP/1.1. The Host header names the site, and User-Agent describes the program. The client writes both, so a program can send a User-Agent that is not true. The response begins with a status code. 200 means success, and 301 and 302 lead to another address. 401 asks for a login, 403 refuses, and 404 says that the server did not find the resource. Codes from 500 report an error of the server. A request shows what was asked for. Only the response shows what was delivered.",
                "One header helps you to compare clocks. A web server that has a clock puts the header Date into its successful responses, in GMT and with a resolution of one second. In the example the server says 06:58:19, while the recorder gave the packet the time 06:58:21.185. The two clocks differ by about two seconds. You cannot see which of them is wrong until you compare one with a reference. The difference is large enough to change the order of events in two logs, so it belongs in your notes. Do not use a response that comes from a cache for this comparison. It keeps its old Date, and the header Age gives its age in seconds.",
                "HTTPS is HTTP inside an encrypted TLS connection. Without the keys you still see both addresses, the ports, the times and the amount of data in each direction. You do not see the path, the headers or the content. The name of the server is often readable, because the client sends it at the start of the connection. The extension Encrypted Client Hello, published as RFC 9849 in 2026, can hide this name too. DNS can be encrypted as well, over TLS on port 853 or inside HTTPS on port 443. Such queries do not appear on port 53. How to read TLS metadata and rebuild a TCP stream is taught in the course Network Packet Forensics.",
            ],
            example=r"""
# Text of the request and of the response in display.pcap (packets 6 and 8, tcpdump -A, shortened)

06:58:21.152011  10.20.0.15 to 203.0.113.40
GET /today.txt HTTP/1.1
Host: tides.harbour-club.example
User-Agent: TideDisplay/2.3
Accept: text/plain

06:58:21.185118  203.0.113.40 to 10.20.0.15
HTTP/1.1 200 OK
Date: Mon, 14 Sep 2026 06:58:19 GMT
Content-Type: text/plain
Content-Length: 50

high 05:12 2.1 m
low 11:34 0.4 m
high 17:41 2.0 m

Observation   A program that calls itself TideDisplay/2.3 asked for /today.txt and received 50 bytes.
Not shown     Whether a person looked at the display. Which device is behind 10.20.0.15.
Clock note    Recorder 06:58:21, server 06:58:19: the clocks differ by about 2 seconds.""",
            pitfall="A DNS query is not a visit, and a request is not a download. Look for the connection after the query, for the response after the request, and for the size of the data after the status code.",
            check=q("A capture on an office router contains a DNS query for shop.example, but no packet to the address in the answer. A draft report says: somebody opened the website of the shop. How do you judge this sentence?",
                    "Not supported. A program asked for the name, and no connection followed",
                    ["Supported. A DNS query is sent only when a person opens a page", "Supported. The connection was encrypted and is therefore missing in the capture", "Contradicted. The query shows that the website did not exist"],
                    "Encryption hides the content of packets and not the packets, so a visit through this router would have left a connection. Browsers and other programs ask for names without a visit. The answer contained an address, so the name existed.", 3),
        ),
        lesson(
            "An address is not a person",
            [
                "Many devices share one public IPv4 address. For each connection the router replaces the internal address and port by its public address and a port of its own, and it keeps the pair in a table. This is network address translation, NAT. A server on the Internet sees only the public side. Its log leads to a home, an office or, if a provider shares addresses among customers, to a group of customers. To find the internal device you also need the source port and the exact time. RFC 6302 recommends that servers log the source port and a time in UTC that is accurate to the second. The usual access log formats of Apache and nginx do not contain the port, so ask early whether it was recorded.",
                "The next question is which device held the internal address at that moment. Most devices receive their address from a DHCP server for a limited time, called a lease. The lease log records the address, the MAC address of the device, often a host name, and the time. After the end of a lease the server may give the address to another device. The identity in this log has limits. The device sends the host name itself, so it can be any text. A MAC address can be changed, and Android since version 10 and current Apple devices use a random one for Wi-Fi by default. The second digit of such an address is 2, 6, A or E, which marks it as set locally.",
                "The network data end at the device. A computer can be shared, unlocked, infected or controlled from another place. The public address may belong to a VPN, which sends the traffic of its users on under its own address, to a proxy or to an open wireless network. Then only the records of that service lead to the client. Write each step as its own statement: the request came from 198.51.100.7, port 24518. The NAT log assigns this port to 10.20.0.44. The lease log gives the address at that time to a device that called itself tablet. Who held the tablet is a question for other evidence, for example the login records of the device.",
                "Time holds this chain together, and every step may use another clock. If the server clock is ten minutes fast, you read the wrong line of the NAT log, and the lease log then names another device. Convert all times to one standard. Measure or ask how far each clock was from the correct time. Then test your result: would the answer change if one clock were wrong by a minute? If it would, the report has to say so.",
            ],
            example=r"""
1  Web server on the Internet, times in UTC, source port recorded
   2026-09-14T09:12:07Z 198.51.100.7:24518 "POST /orders/cancel HTTP/1.1" 200 account=till-2
   09:12:07 UTC + 7 h = 16:12:07 in the local time of the club (UTC+07:00)

2  NAT log of the club router, 14 September, local time
   16:11:52  tcp  10.20.0.31:51877  as  198.51.100.7:24511  to  203.0.113.80:443
   16:12:06  tcp  10.20.0.44:49820  as  198.51.100.7:24518  to  203.0.113.80:443
   16:12:07  tcp  10.20.0.31:51880  as  198.51.100.7:24519  to  203.0.113.80:443

3  Lease log of the DHCP server, 14 September, local time
   08:02:10  10.20.0.44  to  00:00:5e:00:53:2a  name TILL-2  for 28800 s = 8 h, until 16:02:10
   16:05:33  10.20.0.44  to  02:00:5e:00:53:71  name tablet  for 28800 s

Result: the request came from the device that called itself tablet. TILL-2 did not renew its lease and
had lost the address about ten minutes before. The account name till-2 does not change this.
The address 02:00:5e:00:53:71 was set locally, so it does not lead to a manufacturer.""",
            pitfall="Do not ask an administrator who had an address on Monday. Ask with the full set of values: public address, source port, destination, and the time with its zone. Otherwise the answer names whoever held the address at some other hour.",
            check=q("The police ask an Internet provider which customer used the address 198.51.100.7 on 14 September. The provider answers that 60 customers shared this address. Which detail from the server log helps most?",
                    "The source port together with the exact time and its zone",
                    ["The User-Agent text of the browser that sent the request", "The MAC address that the server saw in the frames", "The size of the page that the server delivered"],
                    "The provider can find a customer in its translation records only by public address, port and time. The MAC address at the server belongs to the last router. The User-Agent and the size are the same for many customers.", 4),
            diagram=flow("From a public address towards a person", "Five steps with the question each source answers: the server log gives public address, port and time, the NAT log the internal address, the lease log the device, the device its accounts, and the person needs other evidence.",
                         [("Server log", "Public address, port, time"), ("NAT log", "Internal address and port"), ("Lease log", "MAC address and host name"), ("Device", "Accounts, sessions, files"), ("Person", "Not in network data")]),
        ),
    ],
    artifacts=[
        artifact("Packet capture", "PCAP or PCAPNG file from a recorder on a computer, a mirror port, a router or a server", "The packets that passed this point, with time, addresses, ports and all content that is not encrypted.", "Nothing that took another path or passed before the start. Packets can be cut by the snapshot length or lost under load."),
        artifact("Capture notes", "Case folder, written during the recording", "Point, interface, filter, tool version, clock difference, dropped packets and hash of the file.", "Most of this is not stored in a PCAP file, so it cannot be reconstructed later."),
        artifact("DNS resolver log", "Local resolver or router, or packets on port 53 in a capture", "Which client asked for which name, when, and which address it received.", "Answers from the cache of the client leave no query. Encrypted DNS can bypass the local resolver. A query is not a visit."),
        artifact("Web server access log", "Server, for example access.log of nginx or access_log of Apache", "Client address, time, request line, status code and size of the response.", "Behind a proxy, or a load balancer that spreads requests over several servers, the address can be that of this device. The usual formats contain no source port."),
        artifact("NAT translation log", "Router or firewall, if the logging of translations is switched on", "Which internal address and port belonged to a public port at a given time.", "Many small routers keep the table only in memory, and entries disappear soon after the connection ends."),
        artifact("DHCP lease log", "DHCP server, in small networks usually the router", "Which MAC address and host name received an address, and from when to when.", "Host names are free text and MAC addresses can be random. Devices with a fixed address do not appear."),
        artifact("ARP and neighbour table", "Memory of computers and routers in the same local network", "Which MAC address answers for an IP address at this moment.", "The entries are short-lived and disappear at a restart. The table covers only the local network."),
        artifact("Flow records", "Routers and collectors, in a format such as NetFlow or IPFIX", "Addresses, ports, protocol, start, end and byte counts of connections, often for a long period.", "They hold no content. If the router samples, a part of the packets is not counted."),
    ],
    note=case_note(
        "Watching a worm from a few places",
        "The computer worm Slammer, also called Sapphire, began to spread slightly before 05:30 UTC on Saturday, 25 January 2003. It was 376 bytes long. With its headers it fitted into a single UDP packet of 404 bytes to port 1434, so an infected computer could send without waiting for a response. More than 90 percent of the vulnerable computers were infected within 10 minutes. Six researchers studied the spread with passive monitoring: packet captures, sampled packets and firewall logs from several networks, each with about 65,000 addresses. Their most accurate data about the first minutes came from an unused network at the University of Wisconsin, where all incoming packets were logged. This recording has a gap about 2 minutes and 40 seconds after the start, because the data collection failed for a short time. The random number generator of the worm also had errors, so many infected computers never sent a packet to the monitored addresses. The authors counted 74,856 infected addresses and call this a lower bound.",
        "A capture shows what passed one point while the recorder worked. The authors name the points, the gap and the reason why some senders stayed invisible, and so they report a minimum and not a total.",
        ("CAIDA: The Spread of the Sapphire/Slammer Worm (2003)", "https://www.caida.org/catalog/papers/2003_sapphire/"),
    ),
    challenge=challenge(
        "Work on the investigation The DNS Mystery without the guide. First write down where each capture or log was recorded and what cannot be visible from that point. Then follow each name that you consider important from the query to the answer and to the connection. End your result at the device, and keep the claim about a person separate.",
        ["The notes name the capture point, the time zone and the first and last packet time of every source.", "Each important DNS query is linked to its answer by the identifier and to a connection, or the missing connection is stated.", "Every connection is described with protocol, both addresses, both ports and a time in UTC.", "The device behind an internal address is taken from a lease that was valid at the time of the event.", "No sentence of the result names a person on the basis of an address alone."],
    ),
    practice=[
        q("A capture was made directly in front of a web server in a data centre. All packets from the Internet carry the same source MAC address. Why?",
          "It belongs to the last router, which builds a new frame for each packet",
          ["All requests were sent by one computer that changed its IP address", "The recorder replaces unknown MAC addresses by one common value", "The packets were forged, because every client has its own MAC address"],
          "MAC addresses are valid only inside one local network. The router removes the old frame and sends the packet in a new frame with its own address. The clients keep their own MAC addresses, but those stay in the clients' networks.", 1),
        q("A PCAP file was recorded with a snapshot length of 96 bytes. Which question can you no longer answer?",
          "Which text a file contained that was downloaded over HTTP",
          ["Which two IP addresses exchanged data and through which ports", "How many bytes the packets had before they were cut", "When the first packet of the download arrived"],
          "The packets are cut after 96 bytes, so most of the content is gone. Addresses and ports stand in the first bytes. The packet header of the file still holds the time and the original length.", 2),
        q("A capture shows the request GET /price-list.pdf and the response 404. Which statement is correct?",
          "The client asked for the file, and the server did not find it",
          ["The client downloaded the file, but the copy is damaged", "The server refused the file, because a login was missing", "The file did not exist on the server at any earlier time"],
          "404 reports that the server found no such resource at that moment, or that it does not want to admit that one exists. A missing login gives 401, and a refusal gives 403. One response says nothing about the time before it.", 3),
    ],
    exam=[
        q("A firewall log shows one UDP packet with the source address 203.0.113.9 to port 1434 of your server. May you conclude that the computer with this address sent it?",
          "No, because UDP has no handshake and the source address can be false",
          ["Yes, because routers remove every packet with a false source address", "Yes, because the server receives data only after a handshake", "No, because a firewall can log only the address of the last router"],
          "Nothing in a single UDP packet confirms that the sender can be reached at the address it names. Some networks filter false addresses, but you cannot rely on it. The handshake belongs to TCP. The last router puts its MAC address into the frame, but the log shows the source address of the IP header.", 1),
        q("A capture was made on the Internet side of an office router that uses NAT. Which fact does this file not contain?",
          "Which internal device sent a particular request",
          ["Which external server received a request", "At what time a request passed the recorder", "Which source port the router chose for a request"],
          "On this side every packet of the office carries the public address of the router. The internal address was replaced before the packet reached the recorder. Destination, time and the public source port are all visible.", 2),
        q("You open a PCAP file and see the first packet at 13:58:21. A colleague in another country opens a copy with the same hash and sees 06:58:21. What explains the difference?",
          "The file stores UTC, and each tool shows the time in the zone of its computer",
          ["The file stores the local time of the recorder, and one tool converts it wrongly", "One copy was changed, because equal files show equal times everywhere", "The clocks of your two computers are seven hours apart"],
          "The packet time is a number of seconds since 1970 in UTC. The display depends on the zone setting, not on the clock of the computer that reads the file. Equal hash values mean equal content.", 2),
        q("A laptop had a connection to TCP port 443 of a server, and the content is encrypted. What can you read in the capture without the keys?",
          "The addresses, the ports, the times and the amount of data",
          ["The path of every page, because only the page itself is encrypted", "The names of the form fields, but not the values that were typed", "Nothing about this connection, because its packets are not visible"],
          "TLS encrypts the whole HTTP message, including the path, the headers and the fields of a form. IP and TCP headers must stay readable, because the network needs them to deliver the packets.", 3),
        q("A server logged a request from an office on 5 October at 22:40 UTC. The office is at UTC+07:00. For the internal address, the lease log shows laptop A from 5 October 20:00 to 6 October 04:00 and laptop B from 6 October 05:10, in local time. What can you state?",
          "Laptop B held the address at that time. Who used it remains open",
          ["Laptop A held the address at that time. Who used it remains open", "The owner of laptop B sent the request", "The owner of laptop A sent the request"],
          "22:40 UTC plus seven hours is 05:40 on 6 October, which is inside the lease of laptop B. Without the conversion you would pick laptop A. The lease names a device, and the network data do not show who sat in front of it.", 4, covers="clocks-matter"),
    ],
    sources=[
        ("tcpdump.org: pcap-savefile(5), the PCAP file format", "https://www.tcpdump.org/manpages/pcap-savefile.5.html"),
        ("RFC 9293: Transmission Control Protocol (TCP)", "https://www.rfc-editor.org/rfc/rfc9293"),
        ("RFC 1035: Domain Names, Implementation and Specification", "https://www.rfc-editor.org/rfc/rfc1035"),
        ("RFC 9110: HTTP Semantics", "https://www.rfc-editor.org/rfc/rfc9110"),
        ("RFC 3022: Traditional IP Network Address Translator", "https://www.rfc-editor.org/rfc/rfc3022"),
        ("RFC 2131: Dynamic Host Configuration Protocol", "https://www.rfc-editor.org/rfc/rfc2131"),
        ("RFC 6302: Logging Recommendations for Internet-Facing Servers", "https://www.rfc-editor.org/rfc/rfc6302"),
    ],
    python=[],
)
