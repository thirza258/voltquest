# Plan of the 34 missing evidence packs

12 of 46 packs exist. This file holds the plan of each missing one: 14 guided laboratories (`lab-*`) and 20 investigations.
The ids, codes, levels and titles are fixed, because courses, learning paths and tests refer to them. The stories are a starting point: improve them.

Read `scripts/forensics_cases/README.md` first (binding rules and the way to build), then this file, then the notes in `writers/` for the formats that you need.
Each package below is one block of work for one session. The order follows the learner: beginner first, expert last.

| Package | Cases | Courses with a working laboratory afterwards |
| --- | --- | --- |
| 1 Storage | lab-usb-custody, lab-filesystems, unknown-usb | 21 of 52 |
| 2 First systems | lab-first-capture, lab-three-systems, browser-trail | 24 |
| 3 Windows and time | lab-windows, lab-timeline, unauthorized-account | 29 |
| 4 Network | lab-packets, dns-mystery | 32 |
| 5 SQLite | lab-sqlite, confidential-downloads, database-incident | 35 |
| 6 Disk | lab-acquisition, lab-carving, deleted-evidence, midnight-job | 39 |
| 7 Malware | lab-malware, compromised-workstation | 43 |
| 8 Firmware | lab-firmware, firmware-anomaly | 45 |
| 9 Mobile | lab-mobile, mobile-mystery | 48 |
| 10 Advanced rest | lab-timestamps, rewritten-clock, rolled-back-machine, compromised-infrastructure | 50 |
| 11 Expert | tool-validation, conflicting-evidence, distributed-intrusion, enterprise-incident, second-opinion, multi-environment | 52 |

After package 2 the beginner level is complete, except for the challenge of DF-109 (`dns-mystery`, package 4). After package 6 the intermediate level is complete, except for the challenge of DF-204 (`conflicting-evidence`, package 11).

## Rules that hold for every case

- **Do not reuse the organisations of the finished cases:** Sandeq Family Clinic, Silverleaf Primary School, Kanigara Community Foundation, Kayumanda Furniture, Selat Biru Hospital Group, Loket Senja, Pelita Print Cooperative,
  Nilavu Technical University, Larkfield Music School, Arunika Map Studio, Titian Parcel, Kebun Kotak. Vary countries and names. Everything is fictional.
- **A laboratory needs one exercise group for each course it serves**, with the course id as group id. Read the course module (`scripts/forensics_courses/courses/df_NNN.py`) again before you finish: the exercise practises its lessons with its terms.
- **Level:** beginner = one line of reasoning, all terms explained. Intermediate = several artifacts of one system, one trap. Advanced = several systems or a hard format, two competing explanations. Expert = conflicting or missing evidence,
  a question that cannot be answered, and a report that has to say so.
- **Classes for statements** are confirmed, supported, inconclusive and contradicted (DF-108, lesson 4). In a hypothesis matrix "-" means "speaks against" and 0 "says nothing".
- **Answer options must not give themselves away:** not all wrong options with a "because" clause and the right one without, no absolute words only in the wrong ones, no option that is much longer or shorter than the others.
- **`domains`** are those of the courses that the pack serves (`track.py`); `tools` come from `TOOL_IDS` and `OTHER_TOOLS` in `meta.py`.
- **`case.key(..., derived=[sha256])`** accepts a file that the learner saved from the evidence. A reference to a derived item (`DV-…`) counts for its parent.
- **`case.acceptable(..., timeline=[...])`** replaces the list for timeline events when a source is worth citing but one of its times is false. `suspicious_email.py` shows it.
- Local commands that you ran get `tested="tool version"`; all others stay without it.
- Keep every text translatable: short sentences, no word play, no idioms.

Models to copy from: `missing_document.py` (beginner mission), `suspicious_login.py`, `altered_invoice.py`, `suspicious_email.py`, `cloud_identity.py` and `container_intrusion.py` (missions), `lab_file_room.py`, `lab_linux.py`, `lab_cloud.py` and `lab_memory.py` (laboratories).

**A case is done when** all of this is true:

1. `python3 scripts/forensics_cases/build.py CASE` works, and `cd frontend && VQ_CASE=CASE npx vitest run src/engine/forensics/cases.test.js` passes.
2. `python3 scripts/generate_forensics_json.py --partial` reports no new problem for the courses that use it.
3. `tools/casewalk.mjs` at 1440 and 390 pixels shows no overflow, no error banner and no console problem (see its first lines).
4. The pack was unpacked outside the repository, and every item opened with a tool that a learner would use (`tools/requirements-crosscheck.txt`).
5. You read the finished manifest once as a learner who has only the brief: every question can be answered, only one answer is right, no text gives the solution away, no noise line contradicts the story, and weekday, time zone and business hours fit.

---

## Package 1: storage and file systems

### `lab-usb-custody` · LAB-02 · beginner · lab

Title: "Custody and Storage Laboratory: The Borrowed USB Stick". File: `lab_usb_custody.py`. Groups: `evidence-and-chain-of-custody` (DF-102), `storage-forensics` (DF-103).

- **Evidence:** a small raw USB image (MBR, one FAT partition); a second copy that ended early (shorter than recorded, equal content up to that point); the acquisition record or tool log; a custody form as CSV or text with one period without a named holder;
  a device report (vendor, product, serial number, sector size, reported sectors, capacity on the label). The learner makes the custody entries in the workbench.
- **PRD laboratory:** "Build a chain-of-custody record for an acquired USB image".
- **DF-102 asks for:** compare each copy with its acquisition record and find the one that is shorter than recorded; test it with a hash of the same length of the master; write the exception record; follow the holder column to the period without a named
  holder; state what the equal hash does not answer.
- **DF-103 asks for:** read device facts (sector sizes, reported sectors against the label and the native maximum); calculate byte offsets; state the type of acquisition and what lies outside the image; end with a limited sentence about zeros in former file sectors.

### `lab-filesystems` · LAB-03 · beginner (used up to expert) · lab

Title: "Filesystem Laboratory: FAT, exFAT, NTFS and ext4". File: `lab_filesystems.py`. Groups: `filesystem-fundamentals` (DF-104), `advanced-filesystem-forensics` (DF-314), `filesystem-internals-research` (DF-402).

- **Evidence:** small images of each file system with a deletion, a resident and a non-resident file, an alternate data stream, a rename that is visible in the USN journal, an ext4 journal with an older inode copy, and a fragmented file.
- **DF-104 asks for:** decode directory entries in hex before and after the deletion; calculate clusters; convert a FAT32 local time and an exFAT time with offset to UTC; include one recovered file that contains clusters of another file.
  macOS wrote an unexpected exFAT offset byte in the author's test: do not copy it. Decide which system deleted a FAT32 file: the Windows driver clears the upper 16 bits of the start cluster, macOS keeps them.
- **DF-314 asks for:** decode a run list with a negative difference and a record with fix-ups; calculate an inode position; find an older copy in the journal; compare the USN order with the stored times.
- **DF-402 asks for:** work on the bytes: parse a record by hand, check the update sequence, compare two parsers at boundary values, settle each difference from the bytes and the specification, and end with a short artifact note.
- **Limit:** `lib/disk.py` writes NTFS, FAT12/16/32 and ext4. It has no exFAT writer; the reader does not list exFAT either. Either write a small exFAT writer and reader first, or show the exFAT directory entry as a hex extract and say so. The course needs only the entry and its time.
- The Python exercise `mft-record` (DF-402) needs this pack.

### `unknown-usb` · INV-101 · beginner · mission

Title: "The Unknown USB". File: `unknown_usb.py`. Challenge of DF-103 and DF-104.

- **Story:** a stick was found in a public library beside a shared computer. The library wants to give it back. It asks whose it probably is, and whether anything on it is a danger or concerns the library.
- **Evidence:** the raw image (FAT32 or FAT16 with a volume label, a few folders, deleted entries, document metadata that names an author and a company, a photo or a letter with a date, an autorun file or a renamed program that is harmless), the note of the finder, the custody log.
- **Traps:** an author name in a document is not the owner. FAT times are local times without a zone, and the last access holds a date only. One deleted file can be recovered, one is partly overwritten.
- **Rule that decides a statement:** extension-not-format or recovery-not-guaranteed. At least one statement about "who put the stick there" stays inconclusive.

---

## Package 2: first systems

### `lab-first-capture` · LAB-05 · beginner · lab

Title: "First Capture Laboratory: One Minute on a Small Network". File: `lab_first_capture.py`. Group: `introduction-to-network-forensics` (DF-109).

- **PRD laboratory:** "Identify protocols from a small packet capture".
- **Evidence:** one small pcapng or pcap file (30 to 80 packets): ARP, DHCP, DNS, TCP handshake, HTTP, ICMP echo, NTP, a TLS hello. A NAT log and a DHCP lease log.
- **DF-109 asks for:** follow one name from the DNS query to the answer, the TCP connection, the HTTP request and the response; say where the capture point sits relative to the NAT; compare the HTTP `Date` header with the time of the recorder;
  trace a public address and port through a NAT log and a DHCP lease that changed hands, and stop at the device. The learner also names what the capture cannot show.

### `lab-three-systems` · LAB-04 · beginner · lab

Title: "Three Systems Laboratory: The Same Morning on Windows, Linux and macOS". File: `lab_three_systems.py`. Groups: `operating-system-forensics` (DF-106), `macos-forensics` (DF-204, intermediate).

- **Evidence:** a Windows event log (EVTX) and a SYSTEM hive with the time zone; a Linux host with a journal export and a syslog without `auth.log` (Debian 12, normal), and `/etc/timezone` or the name of the localtime file; a macOS host with a unified log export
  (`log show --style ndjson` or syslog style), LaunchAgents plists, and the quarantine database or an install history plist. One system clock is measured as wrong in the acquisition record, and the correction changes the order of two events.
- **DF-106 asks for:** find the zone setting of each system; convert three log formats to UTC; apply a measured clock error that changes the order (state the assumption); one startup entry per system; one log that is missing for a normal reason.
- **DF-204 asks for:** convert a quarantine time and a Mac absolute time; separate an installed launch item from a program that really ran; place an FSEvents record between two log files.

### `browser-trail` · INV-103 · beginner · mission

Title: "The Browser Trail". File: `browser_trail.py`. Challenge of DF-108 and DF-207.

- **Story:** a community centre has a shared public computer with one account. Somebody booked an expensive course in the name of a visitor. The centre wants to know what the computer shows about the booking, and whether it proves who did it.
- **Evidence:** Chrome `History` (real SQLite), a sign-in sheet or booking list as CSV, the booking confirmation as mail or text, a computer usage log.
- **Traps:** WebKit times in UTC against a paper sheet in local time; a synchronised or redirected visit that nobody typed; a visit is not proof that a person read a page (rule history-not-reading decides a statement); two people signed in for the same half hour.

---

## Package 3: Windows and time

### `lab-windows` · LAB-06 · intermediate · lab

Title: "Windows Laboratory: Accounts, Programs and Files of One Workstation". File: `lab_windows.py`. Groups: `windows-forensics-1` (DF-201), `windows-forensics-2` (DF-202).

- **PRD laboratories:** "Parse Windows EVTX-style event datasets" and "Inspect synthetic Windows Registry hives".
- **Evidence:** an extracted artifact collection (ZIP with the original folder structure) or single items: `Security.evtx`, `System.evtx`, the hives SYSTEM, SOFTWARE and `NTUSER.DAT`, Prefetch, LNK files, a jump list, a `$Recycle.Bin` pair, and an MFT extract if you want one.
  Follow one user session: logon, program start, opened document, deletion.
- **DF-201 asks for:** link an account, a session and a program start through the Logon ID; check record numbers and audit settings for gaps; decode one UserAssist value, compare it with Prefetch, and mark each execution as confirmed, supported or inconclusive.
- **DF-202 asks for:** match a SID to its profile; tell a copied file from a renamed one by its NTFS times; decode a version 2 `$I` file and pair it with its `$R` file; read one LNK file; explain one empty source.
- The tool guide `ez-tools` needs this pack.

### `lab-timeline` · LAB-12 · intermediate · lab

Title: "Timeline Laboratory: One Order from Six Clocks". File: `lab_timeline.py`. Groups: `timeline-reconstruction` (DF-210), `practical-incident-investigation` (DF-214), `advanced-incident-reconstruction` (DF-316).

- **PRD laboratories:** "Build a super timeline using multiple evidence sources" and "Correlate multiple evidence sources into one incident timeline".
- **Evidence:** sources with different clocks and formats: EVTX, a web server log with an offset, a syslog without a year, a firewall CSV in local time, application JSON in UTC, and the time of a phone or a camera. A clock difference has to be derived from a request and its answer.
  One source has a coverage gap. Two entries share one origin and count once.
- **DF-210 asks for:** merge sources with different offsets; apply a measured skew with the "clock ahead by" convention; one file whose old mtime survived copying or unpacking; one pair whose order stays open because of the resolution; one gap to classify; one
  competing explanation. Do not reuse the example of the course (planetarium, `sky.json`, badge 114, account wren).
- **DF-214 asks for:** scope an alert in rounds with three lists; join records by key and time; fill a hypothesis matrix; decide when to stop; one paragraph for the management and one for technicians. Start from records whose clocks are already corrected,
  because DF-210 practises the correction in the same pack.
- **DF-316 asks for:** an event table that marks each event as recorded or inferred, with the rule used; entries that share a clock or an origin; a clock difference from a request and its reply; a coverage gap; a small hypothesis matrix and a sensitivity check.
- The Python exercise `timeline-methods` needs this pack.

### `unauthorized-account` · INV-207 · intermediate · capstone

Title: "The Unauthorized Account" (PRD: "Unauthorized Account Activity"). File: `unauthorized_account.py`. Challenge of DF-201, DF-210 and DF-214.

- **Story:** a fictional employee account appears to have been used from an unfamiliar workstation.
- **The evidence package must contain all of these:** Windows event logs, Linux authentication logs, browser history, DNS records, a network packet capture, an application database, file metadata. Eight to twelve items, 60 to 90 minutes.
- **Expected result:** the sequence of events, the relevant account activity, what the evidence supports, and confirmed findings kept apart from speculation.
- **Trap:** two explanations compete until late: password reuse from another workstation against a colleague with permission, or a VPN address that belongs to two devices in one day. The person behind the keyboard must stay open.
- **PRD laboratory:** "Correlate authentication, application, and network logs".

---

## Package 4: network

### `lab-packets` · LAB-11 · intermediate (used up to expert) · lab

Title: "Packet Laboratory: From Bytes to Flows". File: `lab_packets.py`. Groups: `network-packet-forensics` (DF-209), `advanced-network-forensics` (DF-311), `network-protocol-forensic-research` (DF-407). The three courses need separate files.

- **PRD laboratories:** "Reconstruct HTTP requests from PCAP files" and "Analyze DNS and network flow datasets".
- **DF-209 asks for:** follow one name from the DNS answer through a CNAME to the connection and to the exported object with its hash; include a name that does not exist, a gzip transfer, a gap that the client acknowledged, and a TLS 1.3 connection without a visible certificate.
- **DF-311 asks for:** join flow records that the active timeout has split, before counting connections; compare the median and the MAD of a rare destination with a more regular update service; one connection on both sides of a NAT with two clocks, matched by the
  sequence number or the TLS random, with the offset calculated.
- **DF-407 asks for:** an unknown binary protocol with length, sequence and checksum fields; one payload above 255 bytes, messages of different sizes, messages that cross and share segments, one wrong checksum and one false length; a second capture that is kept back
  for validation. `lib/network.py` writes such a protocol: `fieldlink`, `fieldlink_reading`, `fieldlink_chunk` and `fieldlink_parse`. The workbench shows it only as TCP data on purpose, because the learner writes the dissector.
- The Python exercise `pcap-utility` is finished and waits for the two DF-407 captures (`python-exercises.md`).

### `dns-mystery` · INV-203 · intermediate · mission

Title: "The DNS Mystery". File: `dns_mystery.py`. Challenge of DF-109 (beginner) and DF-209, so the first steps must be manageable for a beginner.

- **Story:** a school or clinic sees many strange DNS queries from one address.
- **Evidence:** a capture, the DNS server log, the DHCP lease log, an inventory CSV, a software note.
- **Traps:** the address changed its owner through a new lease during the day. Long random-looking names also come from legitimate services (a reputation lookup of a mail filter, a CDN). One device really sends data in TXT queries. The content that left can be decoded in part.
- **PRD laboratory:** "Investigate suspicious DNS resolutions".

---

## Package 5: SQLite

File names of database evidence must not end in `.db` in the repository (`.gitignore`). Inside the pack they live in the ZIP, so every name is fine there.

### `lab-sqlite` · LAB-13 · intermediate · lab

Title: "SQLite Laboratory: Three States of One Database". File: `lab_sqlite.py`. Groups: `database-forensics` (DF-212), `application-and-messaging-forensics` (DF-213).

- **PRD laboratory:** "Recover and interpret SQLite transaction artifacts".
- **DF-212 asks for:** read the main file, the write-ahead log and the free space as three separate states, and say for each row where it came from; a row that exists only in the log, a row still in the main file but deleted in the log, a freeblock whose row id is lost,
  an old copy of a row that is still live.
- **DF-213 asks for:** find unit and epoch of each time column with a range check and one known event; separate rows with a deleted flag from rows that are missing; one wrong device clock that the server times reveal; a message text that survives only in the full-text index.
- **Setting that was chosen:** an observatory in Namibia (UTC+02:00), 4 November 2026; `nightdesk.db` with `nightdesk.db-wal`, a ZIP with media and a CSV of the dome.

### `confidential-downloads` · INV-205 · intermediate · mission

Title: "Confidential Downloads". File: `confidential_downloads.py`. It is also the guided laboratory of DF-207: read `LAB-DF-207-01` in PRD section 8. All its objectives and the expected submission must be possible.

- **Evidence:** Chromium `History` with downloads (real SQLite), a Cookies database, a cache index, file system times, a user activity log; Firefox or Safari history as a second browser, so that all three time formats occur.
- **Story:** a company suspects that an employee opened unauthorised websites and downloaded confidential-looking documents. The learner separates browsing from proof of access to a document, checks whether the downloaded files are in the supplied evidence, and verifies SHA-256 values.
- **DF-207 asks for:** convert raw times of all three browser families; decode a redirect chain through `from_visit`; match a renamed file with the SHA-256 in `downloads`; include one synchronised visit, one long `visit_duration` and a gap in `visits.id`, and ask what each supports.
- **Setting that was chosen:** a timber house company in Finland (UTC+03:00), Tuesday 20 October 2026, with the profile paths of macOS (`Cookies` directly in the profile, the cache in `~/Library/Caches`).

### `database-incident` · INV-204 · intermediate · mission

Title: "The Database Incident". File: `database_incident.py`. Challenge of DF-212 and DF-213.

- **Story:** in a small shop, clinic or club the totals of a point-of-sale or membership database do not match the paper.
- **Evidence:** the SQLite database with its write-ahead log, an older backup, the application log, an export CSV, the shift plan.
- **Traps:** the application itself deletes rows during a normal clean-up. A copy of the database without its log hides the latest changes. The user column names an account that several people use.
- **Setting that was chosen:** the kiosk of a badminton club in New Zealand (UTC+12:00), Saturday 12 September 2026.

---

## Package 6: disk

### `lab-acquisition` · LAB-08 · intermediate (used up to expert) · lab

Title: "Acquisition Laboratory: One Disk, Four Containers". File: `lab_acquisition.py`. Groups: `disk-imaging-and-acquisition` (DF-205), `virtual-machine-forensics` (DF-310), `forensic-acquisition-engineering` (DF-401).

- **PRD laboratory:** "Compare virtual machine snapshots".
- **Evidence:** one small disk as raw, E01, VMDK with a snapshot delta, and VHDX; acquisition logs, one of them with a list of read errors. The learner checks stored hashes against calculated ones, finds which container holds other content, reads the snapshot chain, compares two
  states, and states what a bad sector means for a hash.
- **DF-205 asks for:** check the sector count and the hash against the log; calculate one partition offset; use the error map to separate filled sectors from sectors that were read.
- **DF-310 asks for:** test the links of a chain (CID and parentCID, or DataWriteGuid and `parent_linkage`); locate one guest sector; compare guest and host records around a rollback.
- **DF-401 asks for:** compare two acquisitions of a damaged medium by piece hashes and range map, once with zero fill and once with marked fill; repeat the test after a version change of the tool.
- The Python exercise `acquisition-pipeline` needs this pack.

### `lab-carving` · LAB-09 · intermediate · lab

Title: "Carving Laboratory: Files Without Names". File: `lab_carving.py`. Group: `deleted-file-and-data-recovery` (DF-206).

- **PRD laboratory:** "Recover deleted files from a teaching disk-image model".
- **Evidence:** an image with deleted files: one contiguous, one fragmented, one partly overwritten, and one signature that is no file.
- **DF-206 asks for:** assign deleted files to the four states with the bitmap; recover one by its record; carve a fragmented file whose checksum fails, a file with a wrong extension and a chance hit.
- The tool guide `autopsy` and the Python exercise `carving-errors` use this pack.

### `deleted-evidence` · INV-201 · intermediate · mission

Title: "The Deleted Evidence". File: `deleted_evidence.py`. Challenge of DF-202, DF-205 and DF-206.

- **Story:** a small company claims that a project folder was deleted from a workstation on purpose before a handover.
- **Evidence:** the E01 image of a data partition (NTFS) with the recycle bin, deleted records and a partly overwritten file; the image of a USB stick or a backup log; the handover mail.
- **Traps:** an automatic clean-up rule deletes files that are older than N days. The storage note says that the first drive is an SSD with TRIM, so missing content there says nothing (rule recovery-not-guaranteed decides a statement).
- Who deleted the files stays inconclusive; which account and when is supported.

### `midnight-job` · INV-206 · intermediate · mission

Title: "The Midnight Job". File: `midnight_job.py`. About 70 minutes, `domains=["foundations"]`. Challenge of DF-203 and DF-211. It needs text and archives only, no other format family.

- **Story:** every night at the same time the server of a web shop becomes slow and sends data to an address that nobody recognises.
- **Evidence:** a tar archive of `/etc` and `/var/spool/cron`, the journal export, the auth log, the shell history of two accounts, the log of the outbound proxy or firewall.
- **What the learner finds:** the persistence (a systemd timer or a cron entry), the login that created it, and what it really does. A second, legitimate backup job runs at almost the same time and looks worse at first sight.
- **Traps:** shell history without timestamps cannot give an order across sessions. A unit file has a copied modification time. A cron time in local time stands against a journal in UTC. The unit was enabled on another day than it was created. The journal has a gap after a reboot.
- The script of the job must be harmless and descriptive, for example it packs a directory and uploads it to a `.example` host. It contains no working attack technique.
- `lab_linux.py` has helpers for the log formats that can be imported.

---

## Package 7: malware

All programs are inert teaching files from `lib/binaries.py`. They contain no working harmful function and cannot do harm if someone starts them. Say so in the notes of the pack.

### `lab-malware` · LAB-17 · advanced (used up to expert) · lab

Title: "Malware Laboratory: Reading Programs Without Running Them". File: `lab_malware.py`. Groups: `malware-forensics-1` (DF-303), `malware-forensics-2` (DF-304), `reverse-engineering-fundamentals` (DF-305, this pack is also its challenge), `malware-reverse-engineering-research` (DF-404).

- **PRD laboratories:** "Compare known-good and suspicious executable metadata", "Analyze static malware indicators without executing malware", "Interpret synthetic sandbox behavior reports".
- **Design (finished, not built):** Kijitoni Town Library (fictional), UTC+03:00, Wednesday 13 May 2026. The library's own program LabelQueue sends label jobs to a printer. `labelqueue.exe` was found in `C:\ProgramData\LabelQueue` on CAT-07; the release lies in `C:\Program Files\LabelQueue`.
- **Items:** the release `.bin`, the found `.bin`, `collection.zip` (older relatives, a packed copy, a "leaflet.pdf" that is a PE file, ordinary programs and documents), the YARA rule of a colleague, sandbox run 1 (no argument, ends at once), sandbox run 2 (with the
  argument from the workstation's task, simulated network), the Sysmon log of the workstation with the task XML or autoruns, a C-like listing with one wrong type.
- **DF-303:** version information **and** header time are equal to the release; hash, sections, debug time and imports are not. Several versions of one program, a packed copy, a wrong extension and ordinary files; count hits, misses and false hits of a rule; convert one RVA by hand.
- **DF-304:** the empty run is explained by the missing argument (one condition changed). One event occurs only in the sandbox. One automatic start has no evidence that it ran. A simulated address; the clock of the analysis server.
- **DF-305:** `checksum`, `compare` and `classify` in `lib/binaries.py` fit, together with the browser trace. The laboratory's checksum multiplies by 33, the function in the course by 31, which makes a good transfer task. A wrong type in the C text, one unnamed function, blocks and a loop.
  Challenge item 5 of the course corrects decompiler output. The workbench has no decompiler, so this is a local Ghidra step or a printed listing.
- **DF-404:** older relative against the found file: a changed constant, a changed function, a new function. An encoded configuration that can be confirmed in two ways (known text, zero padding). A copied Rich header that contradicts the file (lesson 4). The packed copy is a gzip
  section with the hash of a known file. How far attribution can go.
- The tool guides `yara` and `ghidra` and the Python exercise `config-decoder` need this pack.

### `compromised-workstation` · INV-301 · advanced · mission

Title: "The Compromised Workstation" (PRD: memory and disk). File: `compromised_workstation.py`. Challenge of DF-301 to DF-304.

- **Design (finished, not built):** Lyngholmen Ferries (fictional), Norway, CET, Wednesday 4 March 2026. The IT tool QuayAssist 5.4 (a service under SYSTEM, a relay outside, a .NET just-in-time memory region, installed in the evening) stands against `QuayAssistHostUI.exe` in
  `C:\ProgramData\QuayAssist`, a folder that the tool also uses for its logs. Both show `QuayAssistHost` in the 14-character name field of the process record.
- **Items:** memory image with symbol file; Security, System and TaskScheduler logs; `prefetch.zip`; `NTUSER.DAT`; `programs.zip`; a DNS log in local time; a sandbox report; the IT change record.
- **Trap:** the IT tool looks worse than the unauthorised program. Name, folder and version text do not decide; the hash from the change record, the parent, the path and the destination do (rule name-not-malware). Open: whether somebody started it on purpose, and whether data left.

---

## Package 8: firmware

### `lab-firmware` · LAB-19 · advanced (used up to expert) · lab

Title: "Firmware Laboratory: A Flash Dump Read from End to End". File: `lab_firmware.py`. Groups: `iot-and-embedded-forensics` (DF-312), `embedded-and-firmware-forensic-research` (DF-408).

- **PRD laboratory:** "Inspect a simulated IoT firmware filesystem".
- **DF-312 asks for:** start with the flash map, then the OTA data with an aborted record; two images with the same version text but different content; erased NVS entries; a UART log with two runs and one anchor.
- **DF-408 asks for:** identify regions by structure and check value; pick the active copy of the U-Boot environment; order NVS entries across a reclaimed page and mark the copies; finish with one test with an altered byte.
- In `firmware.uart` the field `boot` counts from 0; the `run` column of the records counts from 1.
- The Python exercise `nvs-parser` needs this pack.

### `firmware-anomaly` · INV-305 · advanced · mission

Title: "The Firmware Anomaly". File: `firmware_anomaly.py`. Challenge of DF-312.

- **Story:** a fictional IoT device generated suspicious telemetry or had unauthorised configuration changes.
- **Evidence:** flash dump, firmware image of the vendor, UART log, telemetry export, change ticket.
- **Traps:** uptime against real time; an update that changed defaults; a stored setting that is old data of an earlier page in the settings store.

---

## Package 9: mobile

### `lab-mobile` · LAB-18 · advanced (used up to expert) · lab

Title: "Mobile Laboratory: Two Phones, Two Backups". File: `lab_mobile.py`. Groups: `android-forensics` (DF-306), `ios-forensics` (DF-307), `mobile-and-application-research` (DF-405).

- **PRD laboratories:** "Inspect Android application databases and backup artifacts", "Analyze fictional iOS backup structures". The pack must explain which artifacts this kind of backup contains and which would need another acquisition (PRD 6.6).
- **DF-306 asks for:** compare the package list with the app folders that were extracted; check an ALEAPP result with an own query; one app missing because `adb backup` leaves it out (target API level 31 or higher); a clock error that shows in the SMS times; an interrupted settings save with a `.bak` file.
- **DF-307 asks for:** turn a domain and a path into the SHA-1 file name and back; decode one keyed archive; ask which sources are missing because of the kind of backup; a recently deleted message that an inner join loses; a message whose text is only in `attributedBody`; one old date in seconds.
- **DF-405 asks for:** rebuild the history of a table from a log with two generations including the checksum chain, and state the gap; run one query against two schema versions and find the column that it leaves out; one chance match in time that a shift test exposes.
- **Known from a test:** several apps in one `.ab` file work, stale log frames work. A settings file that was cut fails only in the Records view. An Android backup made by the system has the folder order `f`, `db`, `sp`: pass the files in this order.
- The tool guides `aleapp` and `ileapp` need this pack.

### `mobile-mystery` · INV-304 · advanced · mission

Title: "The Mobile Application Mystery". File: `mobile_mystery.py`. Challenge of DF-306 and DF-307.

- **Story:** a phone or a pair of phones (Android and iOS) of a small tour or delivery company. An app reported a location or a message that the owner denies.
- **Evidence:** an Android backup (`.ab`), an iOS backup folder, the server export of the app in UTC, an account log.
- **Traps:** the clock of the phone was wrong for some hours. A message is shown on one phone and deleted on the other. A background synchronisation created entries that nobody typed. The backup leaves out an app that matters. Rule absence-not-proof decides a statement.

---

## Package 10: the rest of the advanced level

### `lab-timestamps` · LAB-20 · advanced (used up to expert) · lab

Title: "Timestamp Laboratory: Innocent and Deliberate Causes". File: `lab_timestamps.py`. Groups: `anti-forensics-detection` (DF-315), `evidence-reliability-research` (DF-409).

- **PRD laboratory:** "Identify timestamp inconsistencies and explain their possible causes".
- **DF-315 asks for:** sort files whose `$STANDARD_INFORMATION` ($SI) and `$FILE_NAME` ($FN) times differ into moved, unpacked, tunnelled and unexplained; end with a finding in three parts: observation, explanation, limits.
- **DF-409 asks for:** two reference points and a third as a test: calculate offset and rate, correct an entry, find a step where the third point does not fit; one sign of manipulation that also has an innocent cause; one conflict that must stay open.
- **NTFS facts for the writer** (Bouma et al., ARES 2023, tables 1 and 2; order: created, modified, MFT changed, accessed; "new" = time of the operation):

  | Operation | $SI | $FN |
  | --- | --- | --- |
  | Copy | new, modified time of the source, end of the copy, new | all four new |
  | Move from another volume | created and modified time of the source, end, start | all four new |
  | Rename or move inside a volume | only "changed" is new | gets the old $SI values |
  | Safe save (temporary file renamed to the old name within 15 s) | created time of the deleted file | $SI of the temporary file |

### `rewritten-clock` · INV-306 · advanced · mission

Title: "The Rewritten Clock". File: `rewritten_clock.py`. Challenge of DF-314 and DF-315.

- **Story:** a contract PDF or a log carries times that support one party.
- **Evidence:** an NTFS image with $SI and $FN times, the USN journal, a Windows event log with a change of the system time (event 4616 and Kernel-General 1), a mail or server log with an independent clock.
- **Trap:** two explanations compete: a deliberate change of the clock or of the file times, and a copy from an archive or an empty clock battery. The learner finds which entries can be anchored by the independent clock.

### `rolled-back-machine` · INV-307 · advanced · mission

Title: "The Rolled-Back Machine". File: `rolled_back_machine.py`. Challenge of DF-310.

- **Story:** a virtual server was reset to a snapshot. The operator says that this was maintenance, the customer says that records were removed.
- **Evidence:** base and delta VMDK files, the snapshot descriptor (`.vmsd`), the host log, a database export or guest log, the text of the ticket.
- **What the learner does:** compares the states before and after, dates the revert, finds which records existed only in the discarded branch, and tells an ordinary rollback from a deliberate one as far as the evidence goes.

### `compromised-infrastructure` · INV-308 · advanced · capstone

Title: "Compromised Infrastructure". File: `compromised_infrastructure.py`. Challenge of DF-311, DF-313 and DF-316. Ten to fourteen items, pack below about 2 MB, 90 to 150 minutes.

- **The PRD asks for evidence from** memory snapshots, Windows and Linux event logs, cloud audit trails, container logs, network traffic, browser artifacts and application databases. The learner reconstructs the incident, builds a defensible timeline, identifies the affected assets and writes a technical report.
- Build it last in this package: it uses all format families. Take the smaller cases as parts lists.

---

## Package 11: expert

### `tool-validation` · INV-402 · expert · mission

Title: "The Forensic Tool Validation". File: `tool_validation.py`. Challenge of DF-401, DF-402 and DF-410.

- **Story:** a laboratory wants to use a new version of a parser.
- **Evidence:** the test image or test files, the ground truth, the output of version A and of version B, the change log, the draft of the validation report.
- **What the learner does:** measures recall, precision and field errors; finds a systematic error in the time zone or the offset, a damaged record that was skipped without a message, and one case where the ground truth itself is wrong; decides for which use the tool is fit.
- **DF-401 asks for** a test matrix with a manifest, **DF-402** for a table of differences with causes and an artifact note.
- **PRD assignment:** "Validate parser output against known ground-truth datasets".

### `conflicting-evidence` · INV-403 · expert · mission

Title: "The Conflicting Evidence Case". File: `conflicting_evidence.py`. Challenge of DF-204 and DF-409.

- **Story:** two systems disagree about when and where something happened. Clock drift explains one conflict, not the other.
- **Evidence:** at least four systems, one of them macOS: a unified log export, plists or a SQLite database, a door or badge system in local time, a server log, a phone or camera.
- **What the learner does:** works with at least two hypotheses and a matrix of what each predicts. One conflict stays open and has to be reported.
- **PRD assignment:** "Investigate evidence with inconsistent timestamps".

### `distributed-intrusion` · INV-401 · expert · mission

Title: "The Distributed Intrusion". File: `distributed_intrusion.py`. Challenge of DF-403, DF-404 and DF-407.

- **Story:** several small sites of one organisation, each with a partial view.
- **Evidence:** flow records, a memory image of one host, a suspicious executable, a capture with an unknown binary protocol, VPN and firewall logs in different zones.
- It needs one question from memory structures, one from the configuration of the executable, and one from the unknown protocol. At least one claim of attribution has to be rejected as unsupported, and one question cannot be answered with this evidence.

### `enterprise-incident` · INV-404 · expert · mission

Title: "The Enterprise Incident" (PRD: full forensic investigation). File: `enterprise_incident.py`. Challenge of DF-406.

- **Evidence:** an organisation with an identity provider, two cloud accounts, mail, one Windows server and a VPN: sign-in records, audit records of two cloud accounts or providers, a mailbox message with headers, EVTX, the VPN log, a list of assets and staff, a retention table of the log sources.
- **What the learner does:** defines the scope, orders the sources by the days left, normalises identities (one person, four names), follows a role chain across accounts, and separates an authorised administrator action from misuse of the same role.
- **Traps:** a missing data-event log that would show object reads, a shared outgoing address, one time field that is the ingestion time and not the event time. One question about the amount of data that left stays open, and the report must say why.
- **Story that was chosen:** Arroyo Claro Energy (fictional), Uruguay, UTC-03:00. A stolen directory session leads through the VPN and a jump server to a role chain over two AWS accounts. An approved change uses the same role and the same session name, CHG-3318.
  The VPN index has only the ingestion time in `@timestamp`.

### `second-opinion` · INV-405 · expert · mission

Title: "The Second Opinion". File: `second_opinion.py`. Guided laboratory **and** challenge of DF-411.

- **Evidence:** the report of another examiner, the evidence that this examiner used, the tool output, the custody record.
- **What the learner does:** repeats the work, classifies each finding, separates errors from differences of opinion, rewrites one overclaim, and answers the questions of a reviewer in the task group `peer-review` (`docs/DIGITAL_FORENSICS.md` §7.3).
- **Errors to plant:** a hash read as authorship, a local time read as UTC, a missing alternative explanation, and one finding that is right although it looks doubtful.
- **PRD assignment:** "Perform independent validation of another investigator's findings".

### `multi-environment` · INV-406 · expert · capstone

Title: "Multi-Environment Digital Investigation". File: `multi_environment.py`. Guided laboratory and challenge of DF-412, challenge of DF-405 and DF-408. Ten to fourteen items, pack below about 2 MB, 120 to 180 minutes. Build it last.

- **The evidence must span** endpoint devices, cloud infrastructure, databases, network traffic, memory artifacts and embedded devices.
- **The PRD** (section 4, expert capstone) lists ten things that the learner has to do, from questions and scope to a defence in a simulated peer review. Each needs a place in the questions, the statements, the report sections or the task group `peer-review` (§7.3).
- **DF-412 asks for:** order the sources by the days left; merge them into one event model; map an address to a device by its lease period; a timestamp without a zone that points to the wrong device if it is read as UTC; rejected rows that cluster in one hour; a log that did not cover the claimed action.
- **PRD assignment:** "Produce a complete forensic case report with supporting evidence".
