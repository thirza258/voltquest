# Binaries family: usage note for case authors

Writer: `scripts/forensics_cases/lib/binaries.py`. Reader and operations: `frontend/src/engine/forensics/formats/binaries.js`.
All Python blocks below run in this order in one session, and all proofs at the end were checked against the files that they make.

**Needs a shared change first:** `type="sandbox-report"` works only after the `sandbox-report` line is in `NAMED_TYPES` of
`frontend/src/engine/forensics/signatures.js` (section 6). Without it the file opens as plain JSON. `pe` and `elf` work today.

## 1. Setup

In a case module write `from ..lib import binaries as b` and `from ..lib.clock import WIB, at`. For a try-out in a shell:

```python
import sys
sys.path.insert(0, "scripts")   # started in the repository root
from forensics_cases.lib import binaries as b
from forensics_cases.lib.clock import UTC, WIB, at
```

## 2. Writer

`pe` and `elf` return a `Program`; `behaviour_report` returns `bytes`.

| Member of `Program` | Meaning |
| --- | --- |
| `.data` | the bytes for `case.evidence(...)` |
| `.symbols[name]` | `.rva`, `.offset`, `.size` of a function, blob or section (`"checksum"`, `"config"`, `".x"`), for expected answers |
| `.va(name)` | virtual address |
| `.listing(name)` | rows `address, rva, offset, bytes, text, comment`: the text that capstone prints, with the comments of the source |

### Content

```python
filler = b.noise(6000, "kanal")                 # deterministic high-entropy bytes, the only content an executable section accepts
hidden = b.xor(b"printer-sync", b"\x5a")        # repeating-key XOR, the same call decodes
key = bytes.fromhex("4b1e9207")
config = b.config_block({"host": "sync.kanal.example", "address": "203.0.113.45", "port": 8443}, key=key)  # name=value lines, then XOR
config64 = b.config_block({"id": 17}, key=key, base64_text=True)                                          # XOR, then Base64 text
```

`config_block` refuses real domains and public addresses.

### Teaching functions

Each returns a `Function`. `abi="windows"` (default) or `abi="sysv"` (for `elf`) picks the argument registers.

```python
functions = [
    b.xor_decoder("decode_bytes"),                                              # (out, in, length, key) -> number of bytes
    b.fixed_xor("read_name", "name_data", length=len(hidden), key=0x5A),        # (out): decodes the blob name_data, the key is in the code
    b.config_decoder("read_config", "config", "config_key", length=len(config), key_length=4),  # (out): key length 2, 4, 8 or 16
    b.checksum("checksum"),                                                     # (data, length) -> djb2 hash
    b.check_block("check_block", start=7),                                      # (data, length, expected) -> 1 or 0; the function of DF-305
    b.compare("same_key", "config_key", length=4),                              # (data) -> 1 or 0, compares with the blob config_key
    b.sum_to("sum_to"),                                                         # (n) -> 1 + 2 + ... + n
    b.classify("classify", low=300, high=86400),                                # (value) -> 0, 1 or 2
    b.check_tag("check_tag", "checksum", expected=0x7C9E6865),                  # (data, length) -> 1 or 0, calls checksum
    b.Function("double_it", "lea eax, [rcx + rcx]  ; twice the argument\nret  ; done", summary="Doubles a number."),  # your own source
]
```

Own source: Intel syntax as capstone prints it, one instruction per line, comment after `;`, labels end in `:`. `[rip + name]` reads a
blob or section, `call name` calls another teaching function. There is no encoding for system calls, interrupts, or calls through a
register or memory, so a function cannot reach an import.

### `pe(...)`

```python
found = b.pe(
    functions, timestamp=at("2026-02-20 03:14:05"),                             # link time (UTC); an int also works
    data=[b.Blob("name_data", hidden), b.Blob("config", config), b.Blob("config_key", key, ".data")],
    sections=[b.Section(".x", filler, "rwx"), b.Section(".bss0", b"", "rw", virtual_size=0x3000)],
    imports=[("KERNEL32.dll", ["CreateFileW", "WriteFile", "Sleep"]), ("ADVAPI32.dll", ["RegSetValueExW"]), ("WS2_32.dll", [4])],  # a number is an ordinal
    exports=[("Check", "check_block"), (None, "sum_to")], export_name="synchelper.dll",
    version={"CompanyName": "Kanal", "OriginalFilename": "synchelper.exe", "ProductName": "Kanal Sync", "FileVersion": "4.2.0.1"},
    resources=[b.Resource("RCDATA", 101, config64)], pdb="C:\\build\\sync\\Release\\synchelper.pdb",
    rich=[(0x105, 33140, 12)], overlay=b"channel=17\n", subsystem="gui",
)
good = b.pe([b.checksum(), b.sum_to()], timestamp=at("2026-01-12 08:00:00"), imports=[("KERNEL32.dll", ["CreateFileW"])],
            version={"CompanyName": "Kanal", "OriginalFilename": "synchelper.exe", "FileVersion": "4.2.0.0"})
```

All other arguments in three short files:

```python
setup = b.pe(timestamp=at("2024-06-03 07:00:00"), bits=32, imports=[("KERNEL32.dll", ["ExitProcess"])], bound={"KERNEL32.dll": at("2023-05-05 00:00:00")},
             manifest="<assembly/>", linker=(14, 29), os_version=(10, 0), image_base=0x400000, fake_certificate="Kanal test note")  # no functions with bits=32
library = b.pe([b.checksum(), b.check_tag("check_tag", "checksum", expected=5)], timestamp=at("2026-04-01 00:00:00"), dll=True, exports=[("Sum", "checksum")],
               delay_imports=[("WINHTTP.dll", ["WinHttpOpen"])], pdb="C:\\b\\lib.pdb", leaf_entries=False,   # function table as a compiler writes it: checksum has no stack frame and is missing
               export_time=at("2025-11-02 10:00:00"), debug_time=at("2025-11-02 10:00:00"), resource_time=at("2025-11-02 10:00:00"))  # a header time that was changed later
reproducible = b.pe(timestamp=None, repro=True, pdb="agent.pdb")                # all stamps are part of a content hash and not a time
```

Refused: import names that occur mostly in injection tools. The two helpers that `pe` uses are public too:

```python
german = b.version_resource({"CompanyName": "Kanal", "FileVersion": "4.2.0.1"}, lang=1031)  # for a second language: b.Resource("VERSION", 1, german, 1031)
start = int.from_bytes(found.data[0x3C:0x40], "little")
assert b.pe_checksum(found.data, start + 88) == int.from_bytes(found.data[start + 88:start + 92], "little")
print(found.listing("double_it"), hex(found.va("check_block")), found.symbols["config"])
```

### `elf(...)`

```python
sensor = b.elf(
    [b.xor_decoder("decode_bytes", abi="sysv"), b.check_block("check_block", abi="sysv")],
    data=[b.Blob("settings", config, ".rodata"), b.Blob("counter", bytes(8), ".data")],
    sections=[b.Section(".cfg", b"interval=900\n")], source_file="sensord.c",
)
stripped = b.elf([b.checksum(abi="sysv")], strip=True)                          # no symbol table; ELF has no build time
```

### `behaviour_report(...)`: the report of an invented sandbox run (CAPE `report.json`)

```python
home, run_key = "C:\\ProgramData\\KanalSync", "HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Run"
sample = b.Process(2104, "C:\\Users\\analyst\\AppData\\Local\\Temp\\synchelper.exe", 1532, 0.4, (
    b.call(0.6, "NtCreateMutant", MutexName="kanal-sync"),
    b.call(1.8, "NtCreateFile", FileHandle="0x00000124", DesiredAccess="0x40100080", FileName=home + "\\sync.exe", CreateDisposition=2),
    b.call(1.9, "NtWriteFile", FileHandle="0x00000124", HandleName=home + "\\sync.exe", Length=len(found.data)),
    b.call(2.3, "RegSetValueExW", ValueName="KanalSync", Buffer=home + "\\sync.exe", FullName=run_key + "\\KanalSync"),
    b.call(2.5, "CreateProcessInternalW", CommandLine=home + "\\sync.exe", ProcessId=3388),
    b.call(2.8, "NtTerminateProcess", ProcessHandle="0xffffffffffffffff", ExitCode="0x00000000"),
))
child = b.Process(3388, home + "\\sync.exe", 2104, 2.6, (
    b.call(3.0, "NtCreateFile", DesiredAccess="0x80100080", FileName=home + "\\settings.ini", CreateDisposition=1, status=False, result=0xC0000034),
    b.call(4.0, "GetAddrInfoW", NodeName="sync.kanal.example"),
    b.call(4.3, "connect", ip="203.0.113.45", port=8443),
    b.call(5.0, "NtDelayExecution", Milliseconds=60000, Status="Skipped"),
))
report = b.behaviour_report(
    found, "synchelper.exe", [sample, child], started=at("2026-03-11 08:00:00"), duration=120, host_zone=WIB, route="inetsim",
    dns=[(4.1, "sync.kanal.example", ["203.0.113.45"])], connections=[(4.3, "tcp", ("10.0.2.15", 49712), ("203.0.113.45", 8443))],
    http=[(4.4, "GET", "http://sync.kanal.example/status", "KanalSync/4.2")], dropped=[(home + "\\sync.exe", found.data, 2104)],
    signatures=[b.Signature("persistence_autorun", "Installs itself for autorun at Windows startup", 3, calls=((2104, 3),), details=(("key", run_key + "\\KanalSync"),))],
    score=4.6,
)
```

- Seconds count from `started`. Calls of a process must be in order. A signature names a call as `(pid, position)`.
- These calls become named events (`kind`). All other calls stay in the records only. The argument names in brackets make the `object` of the event:
  `NtCreateFile`, `NtOpenFile` [FileName] `file-open`, or `file-open-write` when `DesiredAccess` contains a right to write; `NtWriteFile` [HandleName] `file-write`;
  `CopyFileExW` [ExistingFileName, NewFileName] `file-copy`; `MoveFileWithProgressW` `file-move`; `DeleteFileW` [FileName] `file-delete`;
  `CreateDirectoryW` [DirectoryName] `folder-create`; `RegSetValueExW` [FullName, Buffer] `registry-set`; `RegCreateKeyExW` [FullName] `registry-key`;
  `RegDeleteValueW` [FullName] `registry-delete`; `CreateProcessInternalW` [CommandLine] `process-start`; `NtTerminateProcess` [ExitCode] `process-end` with the
  handle 0xffffffffffffffff; `CreateServiceW` [ServiceName, BinaryPathName] `service-create`; `StartServiceW` [ServiceName] `service-start`;
  `GetAddrInfoW` [NodeName] and `DnsQuery_W` [Name] `name-query`; `connect` [ip, port] `connection`; `NtCreateMutant` [MutexName] `mutex`; `NtDelayExecution` [Milliseconds] `wait`.
  Two parts are joined: `key · data`, `old → new`, `address:port`.
- An unknown function name raises an error that names the table to extend (`_CATEGORIES`).
- Times of processes and calls are local times without a zone name, as in CAPE: use `case.clock(ref, 420, note=...)` for `host_zone=WIB`.
  DNS and HTTP rows have UTC times. `guest_clock=` gives the virtual machine another clock, and the viewer then says so.
- `info.custom` of every report says that the run is fictional and that no program was started.
- **Do not let the two sources contradict each other by accident:** the program file itself does nothing, and its code shows that. If the learner gets
  both, word the brief so that the report is "what the laboratory recorded", and ask about code only for the named teaching functions.

Evidence types: `type="pe"`, `type="elf"`, `type="sandbox-report"`. Name program files `*.bin`.

## 3. Records (`EV-001#<id>`)

`pe` and `elf`, columns `group, name, detail, rva, offset, size, entropy, sha256`:

| Id | Row |
| --- | --- |
| `time/coff`, `time/export`, `time/resource`, `time/debug`, `time/bound/KERNEL32.dll` | link times. Only these have a time for the timeline. An inner time equal to the header time and a reproducible build have none |
| `header/TimeDateStamp` | one field of the headers |
| `section/.text`, `segment/0` (ELF) | with entropy and SHA-256 |
| `library/KERNEL32.dll`, `import/KERNEL32.dll!CreateFileW`, `import/WS2_32.dll!ord4`, `delay-import/...` | import table |
| `export/Check`, `export/ord2` | exports |
| `resource/RCDATA/101/1033`, `version/CompanyName` | resources (type/name/language) and version strings |
| `debug/pdb`, `rich/0`, `certificate/0`, `overlay/0` | PE only, except `overlay/0` |
| `note/build-id`, `note/go-build-id`, `comment/0`, `symbol/settings` | ELF |
| `function/0x1090` | functions that were found, number = RVA in lower-case hexadecimal |

A second row with the same id gets `~2`. `#`, `%`, white space and control characters in names are percent-encoded.

`sandbox-report`, columns `seconds, group, name, detail, pid, process, origin, size, sha256`: `condition/network`, `process/2104`,
`call/2104/3` (pid/position), `dns/0`, `flow/0`, `http/0`, `dropped/0`, `signature/0`, `score`.
Conditions: `file, command, windows, account, rights, network, start, duration, limit, machine, package, sandbox, note`.

## 4. Operations

`ref` is an evidence or derived reference. A place in code is one of `rva`, `offset`, `address` or `name`.

| Operation | Arguments | Result (main fields) |
| --- | --- | --- |
| `pe.summary`, `elf.summary` | `ref` | `size, md5, sha1, sha256, entropy, machine, bits, entry, sections[], imports[], libraries[], observations[{id, text, values, part}]`; PE: `header, stamp, checksum, imphash, rich, exports, resources, version, pdb, debug, certificates, overlay` |
| `pe.compare`, `elf.compare` | `refs: [a, b]` | `identical, fields[{group, name, a, b}], sections[{name, state, twin}], imports{onlyA, onlyB, both}, exports, version[{name, a, b, same}], resources, values[]`; `state` is `same`, `changed`, `only-a` or `only-b` |
| `program.extract` | `ref, part` (`section/...`, `segment/...`, `resource/...`, `overlay/0`, `certificate/0`) | a derived artifact |
| `code.functions` | `ref` | `functions[{name, rva, address, offset, size, sources}]` |
| `code.disassemble` | `ref`, place | `name, size, lines[{address, rva, offset, bytes, mnemonic, operands, target, reference, reached, unknown}]` |
| `code.graph` | `ref`, place | `blocks[{id, lines, next}], edges, loops` |
| `code.trace` | `ref`, place, `args: [{text}, {number}, {hex}, {buffer}, {rva}]`, `limit` | `emulated: true, steps[{n, address, text, reads, changes, branch}], stop{kind}, registers{rax: '0x1'}, flags, result` (RAX as hexadecimal text)`, memory[{area, hex, text}]` |
| `code.decode` | `ref`, `offset` or `rva`, `length`, `steps: [{id: 'xor', key: '4b1e9207'}, 'base64']` | `text, hex, readable` |
| `yara.scan` | `rules, refs, inside` | `files[{ref, results[{rule, matched, strings[{id, count, instances[{offset, length}]}]}]}], matched` (pairs of file and rule that match) |
| `behaviour.summary` | `ref` (report) | `target, conditions[{id, value}], notes[{id, values}], events[{seconds, pid, process, origin, kind, object, ok}], processes[], dns, flows, http, dropped, signatures[], score` |
| `behaviour.compare` | `refs: [report, program]` | `sameFile, droppedAs, imports[{name, dll, calls}], others[]` |

Order: one evidence item each for `found`, `good`, `sensor`, `report`, as in the test pack of the proofs below.

## 5. Proofs that were checked

```python
F, G, S, R = "EV-001", "EV-002", "EV-003", "EV-004"
RULE = 'rule sync_name { strings: $a = "KanalSync" wide ascii $k = { 4B 1E 92 07 } condition: uint16(0) == 0x5A4D and any of them }'
PROOFS = [
    (("records.open", {"ref": F}, ["rows", f"ref={F}#time/coff", "stamp", "iso"]), "2026-02-20T03:14:05Z"),
    (("records.open", {"ref": F}, ["rows", f"ref={F}#version/CompanyName", "cells", "detail"]), "Kanal"),
    (("pe.summary", {"ref": F}, ["pdb", "path"]), "C:\\build\\sync\\Release\\synchelper.pdb"),
    (("pe.summary", {"ref": F}, ["sections", "name=.x", "flags"]), "rwx"),
    (("pe.summary", {"ref": F}, ["overlay", 0, "size"]), 11),
    (("pe.compare", {"refs": [G, F]}, ["imports", "onlyB", 0]), "KERNEL32.dll!WriteFile"),
    (("pe.compare", {"refs": [G, F]}, ["version", "name=FileVersion", "b"]), "4.2.0.1"),
    (("code.functions", {"ref": F}, ["functions", "name=Check", "rva"]), found.symbols["check_block"].rva),
    (("code.trace", {"ref": F, "rva": found.symbols["read_config"].rva, "args": [{"buffer": 128}]}, ["result"]), hex(len(config))),
    (("code.trace", {"ref": S, "name": "check_block", "args": [{"text": "A"}, {"number": 1}, {"number": 7 * 31 + 65}]}, ["registers", "rax"]), "0x1"),
    (("code.decode", {"ref": F, "rva": found.symbols["config"].rva, "length": len(config), "steps": [{"id": "xor", "key": "4b1e9207"}]}, ["text"]), "host=sync.kanal.example\naddress=203.0.113.45\nport=8443\n"),
    (("yara.scan", {"rules": RULE, "refs": [F, G]}, ["matched"]), 1),
    (("elf.summary", {"ref": S}, ["sections", "name=.cfg", "size"]), 13),
    (("behaviour.summary", {"ref": R}, ["events", "kind=registry-set", "object"]), f"{run_key}\\KanalSync · {home}\\sync.exe"),
    (("behaviour.summary", {"ref": R}, ["conditions", "id=network", "value"]), "simulated (inetsim)"),
    (("behaviour.summary", {"ref": R}, ["signatures", 0, "calls", 0, "record"]), "call/2104/3"),
    (("behaviour.compare", {"refs": [R, F]}, ["sameFile"]), True),
    (("behaviour.compare", {"refs": [R, F]}, ["imports", "name=RegSetValueExW", "calls", 0, "count"]), 1),
]
```

Offsets, RVAs and lengths in a proof come from `.symbols`, never from a typed number: a longer blob moves everything behind it.

## 6. Limits to keep in mind

- Code is listed for x86-64 only. Unknown instructions appear as `db`; x87, MMX, SSE3 and later, and AVX are not decoded.
- `code.trace` is an emulation of a documented subset in JavaScript. It stops with a reason at calls to imports, system calls and foreign memory.
- YARA: no modules (`import "pe"` is refused with the line number), no `include`, no external variables, no `base64` modifier.
- Certificates are listed, never verified. Compile times can be set to any value; the records say so.
- Keep one program below 300 KB and one report below 32 MB.
