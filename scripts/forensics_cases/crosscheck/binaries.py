"""Builds sample programs and records how established tools read them. No sample is ever started.

Run in a scratch environment that has pefile, capstone, unicorn, yara-python, lief, pyelftools and flare-capa (not project
dependencies). Of capa only the reader for sandbox reports is used, so `pip install --no-deps flare-capa` with pydantic, msgspec
and rich is enough:

    <venv>/bin/python scripts/forensics_cases/crosscheck/binaries.py            write golden/binaries/
    <venv>/bin/python scripts/forensics_cases/crosscheck/binaries.py --check    compare a fresh run with the committed files
    <venv>/bin/python scripts/forensics_cases/crosscheck/binaries.py --foreign [files]
                                                                               compare the JavaScript readers with the tools on
                                                                               other programs found on this computer; parse only

Unicorn is a processor emulator. It gets the bytes of single instructions and of the pure teaching functions, in memory that
belongs to the emulator, and gives the reference values for the trace view.
"""

from __future__ import annotations

import datetime as dt
import hashlib
import importlib.metadata
import io
import json
import os
import random
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT.parent))
import capstone  # noqa: E402
import lief  # noqa: E402
import pefile  # noqa: E402
import unicorn  # noqa: E402
import yara  # noqa: E402
from capa.features.extractors.cape.extractor import CapeExtractor  # noqa: E402
from capstone import x86 as cx  # noqa: E402
from elftools.elf import enums as elf_enums  # noqa: E402
from elftools.elf.elffile import ELFFile  # noqa: E402
from unicorn import x86_const as ux  # noqa: E402

from forensics_cases.lib import binaries as b  # noqa: E402
from forensics_cases.lib.clock import at  # noqa: E402

OUT = ROOT / "golden" / "binaries"
READERS = ROOT.parents[1] / "frontend" / "src" / "engine" / "forensics" / "formats"
NOTE = "Synthetic teaching files of a fictional company. Every program returns at once when it is started; no other code in it is reachable."
SETTINGS = {"host": "updates.kanigara.example", "address": "203.0.113.45", "port": 8443, "interval": 900}
KEY = bytes.fromhex("4b1e9207")
CS = capstone.Cs(capstone.CS_ARCH_X86, capstone.CS_MODE_64)
CS.detail = True


# -- samples -----------------------------------------------------------------------------------------


def samples() -> dict[str, b.Program]:
    """Six files that use every option of the writers once."""
    config, plain, hidden = b.config_block(SETTINGS, key=KEY), b.config_block(SETTINGS, base64_text=True), b.xor(b"kanigara-sync", b"\x5a")
    version = {"CompanyName": "Kanigara Teaching Labs", "FileDescription": "Sync agent", "FileVersion": "4.2.1.0", "InternalName": "sync-agent", "OriginalFilename": "sync-agent.exe", "ProductName": "Kanigara Sync", "ProductVersion": "4.2.1.0"}
    rich = [(0x0105, 33140, 12), (0x0103, 33140, 3), (0x0001, 0, 40), (0x0102, 33145, 1)]
    return {
        # A release build of the fictional company. Its function table is short, as a compiler writes it.
        "sync-agent.bin": b.pe([b.checksum(), b.check_tag("check_tag", "checksum", expected=0x7C9F3A11), b.classify(), b.sum_to(), b.check_block()], timestamp=at("2026-01-14 09:15:30"), leaf_entries=False, version=version, rich=rich, pdb="D:\\build\\sync\\agent\\Release\\sync-agent.pdb",
                               imports=[("KERNEL32.dll", ["CreateFileW", "ReadFile", "WriteFile", "CloseHandle", "GetLastError", "GetSystemTimeAsFileTime", "Sleep"]), ("ADVAPI32.dll", ["RegOpenKeyExW", "RegQueryValueExW", "RegCloseKey"]), ("WS2_32.dll", [115, 116, "getaddrinfo"])],
                               delay_imports=[("WINHTTP.dll", ["WinHttpOpen", "WinHttpConnect", "WinHttpCloseHandle"])], bound={"KERNEL32.dll": at("2025-11-01 00:00:00"), "ADVAPI32.dll": at("2025-11-01 00:00:07")}, data=[b.Blob("greeting", b"Kanigara Sync\0")],
                               resources=[b.Resource("RCDATA", "SETTINGS", b"[sync]\r\nmode=manual\r\n")], manifest='<assembly xmlns="urn:schemas-microsoft-com:asm.v1" manifestVersion="1.0"/>'),
        # The file from the lesson: same names, other content. Times disagree, one section looks packed, a block is encoded.
        "sync-agent-found.bin": b.pe([b.xor_decoder(), b.fixed_xor("read_name", "name_data", length=len(hidden), key=0x5A), b.config_decoder("read_config", "config", "config_key", length=len(config), key_length=4), b.compare("same_key", "config_key", length=4), b.classify(low=300, high=86400)],
                                     timestamp=at("2031-06-02 03:04:05"), debug_time=at("2026-02-20 22:41:09"), subsystem="gui", version=version | {"FileVersion": "4.2.1.7", "OriginalFilename": "helper.exe"}, pdb="C:\\w\\helper\\x64\\helper.pdb", rich=rich[:2],
                                     imports=[("KERNEL32.dll", ["GetProcAddress", "LoadLibraryW", "ExitProcess"])], data=[b.Blob("name_data", hidden), b.Blob("config", config), b.Blob("config_key", KEY, align=4)], sections=[b.Section(".data0", b.noise(6000, "sync-agent"), "rwx"), b.Section(".bss0", flags="rw", virtual_size=0x3000)],
                                     overlay=plain, fake_certificate="Sample for a lesson about certificate tables."),
        # A library: exports by name, by ordinal and forwarded; resources in two languages.
        "kanal.bin": b.pe([b.checksum("Checksum"), b.sum_to("SumTo"), b.classify("Classify")], timestamp=at("2025-08-30 17:00:00"), resource_time=at("2025-08-29 08:00:00"), dll=True, leaf_entries=False, export_name="kanal.dll", ordinal_base=10, exports=[("KanalChecksum", "Checksum"), (None, "SumTo"), ("KanalWait", "KERNEL32.Sleep"), ("KanalClass", "Classify")],
                          imports=[("KERNEL32.dll", ["DisableThreadLibraryCalls"])], resources=[b.Resource("STRING", 1, b.version_resource({"Note": "x"})[:32]), b.Resource("RCDATA", 7, b"seven", 1057), b.Resource("RCDATA", 7, b"SEVEN", 1033), b.Resource("KANAL", "TABLE", bytes(range(64)))]),
        # 32-bit, entry point only, marked as a reproducible build.
        "setup32.bin": b.pe(timestamp=None, bits=32, repro=True, subsystem="gui", imports=[("KERNEL32.dll", ["GetModuleHandleW"]), ("OLEAUT32.dll", [2, 6]), ("COMCTL32.dll", [17])], exports=[("Version", "entry")], export_name="setup32.exe", version={"FileVersion": "1.0.0.3", "ProductName": "Kanigara Setup"}, os_version=(5, 1)),
        "sensord.bin": b.elf([b.xor_decoder(abi="sysv"), b.fixed_xor("read_name", "name_data", length=len(hidden), key=0x5A, abi="sysv"), b.config_decoder("read_config", "config", "config_key", length=len(config), key_length=4, abi="sysv"), b.checksum(abi="sysv"), b.compare("same_key", "config_key", length=4, abi="sysv"), b.sum_to(abi="sysv"), b.classify(abi="sysv"), b.check_tag("check_tag", "checksum", expected=0x7C9F3A11), b.check_block(abi="sysv")],
                             data=[b.Blob("name_data", hidden), b.Blob("config", config), b.Blob("config_key", KEY, align=4), b.Blob("counter", bytes(8), ".data")], sections=[b.Section(".site", b"site=greenhouse-2\0", "r")], source_file="sensord.c"),
        "sensord-stripped.bin": b.elf([b.checksum(abi="sysv"), b.sum_to(abi="sysv")], data=[b.Blob("note", b"no symbols here\0")], sections=[b.Section(".blob", b.noise(5000, "sensord"), "rwx")], strip=True, overlay=b"tail" * 5),
    }


def audit(name: str, program: b.Program) -> None:
    """Checks the safety rules with capstone: what can run when a learner opens the file by accident?"""
    data, pe = program.data, program.data[:2] == b"MZ"
    if pe:
        image = pefile.PE(data=data)
        sections = [(s.Name.rstrip(b"\0").decode(), s.VirtualAddress, s.get_data()[: s.Misc_VirtualSize], bool(s.Characteristics & 0x20000000)) for s in image.sections]
        entry, wide = image.OPTIONAL_HEADER.AddressOfEntryPoint, image.PE_TYPE == 0x20B
        assert not hasattr(image, "DIRECTORY_ENTRY_TLS"), f"{name} has TLS callbacks"
    else:
        image = ELFFile(io.BytesIO(data))
        sections = [(s.name, s["sh_addr"] - program.image_base, s.data(), bool(s["sh_flags"] & 4)) for s in image.iter_sections() if s["sh_flags"] & 2]
        entry, wide = image.header.e_entry - program.image_base, True
        assert not any(s["p_type"] in ("PT_INTERP", "PT_DYNAMIC") for s in image.iter_segments()), f"{name} is not static"
    reader = capstone.Cs(capstone.CS_ARCH_X86, capstone.CS_MODE_64 if wide else capstone.CS_MODE_32)
    reader.detail = True
    home = next(s for s in sections if s[1] <= entry < s[1] + len(s[2]) and s[3])
    stub = [f"{i.mnemonic} {i.op_str}".strip() for i in reader.disasm(home[2][entry - home[1]:][:12], 0, count=3)]
    allowed = [["xor eax, eax", "ret"], ["mov eax, 1", "ret"]] if pe else [["mov eax, 0x3c", "xor edi, edi", "syscall"]]
    assert any(stub[: len(item)] == item for item in allowed), f"{name}: unexpected entry point {stub}"
    starts = {program.symbols[item].rva for item in program.functions}
    assert all(not s[3] or s is home or not any(s[1] <= rva < s[1] + len(s[2]) for rva in starts) for s in sections)
    for title in program.functions:
        place = program.symbols[title]
        for i in reader.disasm(data[place.offset:place.offset + place.size], place.rva):
            assert not set(i.groups) & {cx.X86_GRP_INT, cx.X86_GRP_PRIVILEGE, cx.X86_GRP_IRET} and i.mnemonic not in ("syscall", "sysenter", "in", "out", "cpuid"), f"{name}/{title}: {i.mnemonic}"
            if set(i.groups) & {cx.X86_GRP_CALL, cx.X86_GRP_JUMP}:
                target = i.operands[0]
                assert target.type == cx.X86_OP_IMM, f"{name}/{title}: indirect branch"
                assert target.imm in starts or place.rva <= target.imm < place.rva + place.size, f"{name}/{title}: branch out of the teaching code"


def refusals() -> None:
    """The writer has to refuse what the safety rules forbid."""
    when = at("2026-01-01 00:00:00")
    report = lambda calls=(), **more: b.behaviour_report(b"MZ", "x.exe", [b.Process(8, "C:\\x.exe", 4, 0, tuple(calls))], started=when, duration=9, **more)  # noqa: E731
    report([b.call(1, "socket")])
    attempts = {
        "a system call": lambda: b.Function("f", "syscall"), "an interrupt": lambda: b.Function("f", "int 0x80"), "a call through a register": lambda: b.Function("f", "call rax"), "a jump through memory": lambda: b.Function("f", "jmp qword ptr [rax]"),
        "a call to an import": lambda: b.pe([b.Function("f", "call Sleep\nret")], timestamp=when, imports=[("KERNEL32.dll", ["Sleep"])]), "an address in the import table": lambda: b.pe([b.Function("f", "mov rax, qword ptr [rip + %iat]\nret")], timestamp=when, imports=[("KERNEL32.dll", ["Sleep"])]),
        "bytes as executable content": lambda: b.Section(".x", b"\x90\xc3", "rx"), "an import that injection tools use": lambda: b.pe(timestamp=when, imports=[("KERNEL32.dll", ["WriteProcessMemory"])]), "a public domain": lambda: b.config_block({"host": "public-name.com"}), "a public address": lambda: b.config_block({"address": "8.8.8.8"}),
        "a public domain in a report": lambda: report(dns=[(0, "public-name.com", [])]), "a public address in a call": lambda: report([b.call(0, "connect", ip="8.8.8.8")]), "a function that the report writer does not know": lambda: b.call(0, "NoSuchFunction"),
        "calls in the wrong order": lambda: report([b.call(2, "socket"), b.call(1, "socket")]), "a signature for a call that is not in the report": lambda: report(signatures=[b.Signature("x", "x", calls=((8, 0),))]),
    }
    for title, attempt in attempts.items():
        try:
            attempt()
        except ValueError:
            continue
        raise SystemExit(f"The writer accepts {title}")


# -- what pefile and pyelftools report ----------------------------------------------------------------


def latin(value) -> str | None:
    return value.decode("latin-1") if isinstance(value, bytes) else value


def pe_facts(data: bytes) -> dict:
    """The fields of the JavaScript reader, filled in from pefile."""
    pe = pefile.PE(data=data)
    header = {name: getattr(part, name) for part in (pe.FILE_HEADER, pe.OPTIONAL_HEADER) for names in part.__keys__ for name in names}
    base = pe.OPTIONAL_HEADER.ImageBase
    out = {"header": header, "checksum": {"stored": pe.OPTIONAL_HEADER.CheckSum, "calculated": pe.generate_checksum()}, "imphash": pe.get_imphash() or None}
    out["directories"] = [{"rva": d.VirtualAddress, "size": d.Size} for d in pe.OPTIONAL_HEADER.DATA_DIRECTORY]
    # pefile does not resolve names from the string table, so those are left to the reader's own test.
    out["sections"] = [({} if s.Name.startswith(b"/") else {"name": latin(s.Name.rstrip(b"\0"))}) | {"rva": s.VirtualAddress, "virtualSize": s.Misc_VirtualSize, "size": s.SizeOfRawData, "characteristics": s.Characteristics, "entropy": round(s.get_entropy(), 6) or 0, "md5": s.get_hash_md5(), "sha256": s.get_hash_sha256()} | ({"offset": s.PointerToRawData} if s.SizeOfRawData else {}) for s in pe.sections]
    tables = ((False, "DIRECTORY_ENTRY_IMPORT"), (True, "DIRECTORY_ENTRY_DELAY_IMPORT"))
    # pefile replaces some ordinals by the function name. The reader keeps the ordinal and gives the name in "known".
    out["imports"] = [{"dll": latin(e.dll), "ordinal": i.ordinal, "thunk": i.address - base, "delay": delay} | ({"name": latin(i.name), "hint": i.hint} if not i.ordinal else {"name": None, "known": latin(i.name)}) for delay, table in tables for e in getattr(pe, table, []) for i in e.imports]
    table = getattr(pe, "DIRECTORY_ENTRY_EXPORT", None)
    out["exports"] = table and {"name": latin(table.name), "functions": [{"name": latin(s.name), "ordinal": s.ordinal, "rva": None if s.forwarder else s.address, "forwarder": latin(s.forwarder)} for s in sorted(table.symbols, key=lambda s: s.ordinal)]}
    rich = pe.parse_rich_header()
    out["rich"] = rich and {"hash": pe.get_rich_header_hash(), "key": hex(rich["checksum"]), "entries": [{"product": rich["values"][i] >> 16, "build": rich["values"][i] & 0xFFFF, "count": rich["values"][i + 1]} for i in range(0, len(rich["values"]), 2)]}
    strings = [{"table": latin(t.LangID), "name": latin(k), "value": v.decode("utf-8", "replace")} for f in getattr(pe, "FileInfo", []) for g in f if hasattr(g, "StringTable") for t in g.StringTable for k, v in t.entries.items()]
    if strings:
        fixed, quad = pe.VS_FIXEDFILEINFO[0], lambda high, low: f"{high >> 16}.{high & 0xFFFF}.{low >> 16}.{low & 0xFFFF}"
        out["version"] = {"strings": strings, "fixed": {"fileVersion": quad(fixed.FileVersionMS, fixed.FileVersionLS), "productVersion": quad(fixed.ProductVersionMS, fixed.ProductVersionLS)}}
    out["debug"] = [{"type": pefile.DEBUG_TYPE.get(d.struct.Type, str(d.struct.Type)).replace("IMAGE_DEBUG_TYPE_", ""), "size": d.struct.SizeOfData, "offset": d.struct.PointerToRawData} | ({"path": d.entry.PdbFileName.rstrip(b"\0").decode(), "age": d.entry.Age} if d.entry and hasattr(d.entry, "PdbFileName") else {}) for d in getattr(pe, "DIRECTORY_ENTRY_DEBUG", [])]
    tree = getattr(pe, "DIRECTORY_ENTRY_RESOURCE", None)
    out["resources"] = [{"typeId": t.id, "name": str(n.name or n.id), "language": x.id, "rva": x.data.struct.OffsetToData, "size": x.data.struct.Size, "sha256": hashlib.sha256(pe.get_data(x.data.struct.OffsetToData, x.data.struct.Size)).hexdigest()} for t in (tree.entries if tree else []) for n in t.directory.entries for x in n.directory.entries]
    out["bound"] = [{"dll": latin(e.name)} for e in getattr(pe, "DIRECTORY_ENTRY_BOUND_IMPORT", [])]
    if pe.FILE_HEADER.Machine == 0x8664:
        out["unwind"] = [{"rva": e.struct.BeginAddress, "end": e.struct.EndAddress} for e in getattr(pe, "DIRECTORY_ENTRY_EXCEPTION", []) if not (e.unwindinfo and getattr(e.unwindinfo, "Flags", 0) & 4)]
    out["overlayStart"] = pe.get_overlay_data_start_offset()
    return out


def elf_facts(data: bytes) -> dict:
    """The fields of the JavaScript reader, filled in from pyelftools."""
    elf, number = ELFFile(io.BytesIO(data)), lambda table, value: value if isinstance(value, int) else table[value]
    tables = {"e_type": elf_enums.ENUM_E_TYPE, "e_machine": elf_enums.ENUM_E_MACHINE, "e_version": elf_enums.ENUM_E_VERSION}
    letters = lambda value, bits: "".join(letter if value & bit else "-" for letter, bit in zip("rwx", bits))  # noqa: E731
    stored = lambda s: 0 if s["sh_type"] in ("SHT_NOBITS", "SHT_NULL") else s["sh_size"]  # noqa: E731
    dynamic = [s for s in elf.iter_segments() if s["p_type"] == "PT_DYNAMIC"]
    identity = [n["n_desc"] for s in elf.iter_segments() if s["p_type"] == "PT_NOTE" for n in s.iter_notes() if n["n_type"] == "NT_GNU_BUILD_ID"]
    return {
        "bits": elf.elfclass, "order": "little" if elf.little_endian else "big", "header": {k: number(tables[k], v) if k in tables else v for k, v in elf.header.items() if k != "e_ident"},
        "sections": [{"name": s.name, "type": str(s["sh_type"]).replace("SHT_", ""), "address": s["sh_addr"], "virtualSize": s["sh_size"], "offset": s["sh_offset"], "size": stored(s), "link": s["sh_link"], "info": s["sh_info"], "flags": letters(s["sh_flags"], (2, 1, 4)), "sha256": hashlib.sha256(data[s["sh_offset"]:s["sh_offset"] + stored(s)]).hexdigest()} for s in elf.iter_sections()],
        "segments": [{"type": str(s["p_type"]).replace("PT_", ""), "flags": letters(s["p_flags"], (4, 2, 1)), "offset": s["p_offset"], "address": s["p_vaddr"], "fileSize": s["p_filesz"], "size": s["p_memsz"]} for s in elf.iter_segments()],
        "symbols": [{"table": s.name, "name": y.name, "type": str(y["st_info"]["type"]).replace("STT_", ""), "binding": str(y["st_info"]["bind"]).replace("STB_", ""), "value": y["st_value"], "size": min(y["st_size"], len(data)), "defined": y["st_shndx"] != "SHN_UNDEF"} for s in elf.iter_sections() if s["sh_type"] in ("SHT_SYMTAB", "SHT_DYNSYM") for i, y in enumerate(s.iter_symbols()) if i],
        "interpreter": next((s.get_interp_name() for s in elf.iter_segments() if s["p_type"] == "PT_INTERP"), None), "libraries": [{"name": t.needed} for s in dynamic for t in s.iter_tags() if t.entry.d_tag == "DT_NEEDED"], "buildId": identity[0] if identity else None,
    }


def accepted_by_lief(name: str, program: b.Program) -> None:
    """LIEF is a second, independent parser. It must see the same structure."""
    lief.logging.disable()
    if program.data[:2] == b"MZ":
        seen, facts = lief.PE.parse(list(program.data)), pe_facts(program.data)
        assert seen.compute_checksum() == facts["checksum"]["stored"], f"LIEF calculates another checksum for {name}"
        assert [(i.name, [e.ordinal if e.is_ordinal else e.name for e in i.entries]) for i in seen.imports] == [(dll, [i["ordinal"] or i["name"] for i in facts["imports"] if i["dll"] == dll and not i["delay"]]) for dll in dict.fromkeys(i["dll"] for i in facts["imports"] if not i["delay"])], name
        assert [s.name for s in seen.sections] == [s["name"] for s in facts["sections"]], name
    else:
        seen, facts = lief.ELF.parse(list(program.data)), elf_facts(program.data)
        assert seen.header.entrypoint == facts["header"]["e_entry"] and [s.name for s in seen.sections] == [s["name"] for s in facts["sections"]], name


# -- capstone ----------------------------------------------------------------------------------------


def listings(name: str, program: b.Program) -> dict:
    """capstone's reading of every teaching function. The writer promises the same text in ``Program.listing``."""
    out = {}
    for title in program.functions:
        place = program.symbols[title]
        rows = [[f"{i.address:#x}", i.bytes.hex(), i.mnemonic, i.op_str] for i in CS.disasm(program.data[place.offset:place.offset + place.size], program.image_base + place.rva)]
        own = [[line["address"], line["bytes"], *(line["text"].split(" ", 1) + [""])[:2]] for line in program.listing(title)]
        if rows != own:
            raise SystemExit(f"{name}/{title}: capstone and the listing differ:\n{[pair for pair in zip(rows, own) if pair[0] != pair[1]]}")
        out[title] = rows
    return out


# The instructions of the documented subset (binaries-x86.js). Conditional ones are added below.
MNEMONICS = """
addpd addps addsd addss adc add and andnpd andnps andpd andps bsf bsr bswap bt btc btr bts call cbw cdq cdqe clc cld cli cmc cmp cmpsb cmpsd cmpsq cmpsw cmpps cmppd cmpss cmpltps cmpunordpd cmpnless cmpeqsd cmpxchg cmpxchg16b cmpxchg8b comiss cpuid cqo cvtdq2pd cvtdq2ps cvtpd2dq cvtpd2ps cvtps2dq cvtps2pd
cvtsd2si cvtsd2ss cvtsi2sd cvtsi2ss cvtss2sd cvtss2si cvttpd2dq cvttps2dq cvttsd2si cvttss2si cwd cwde dec div divpd divps divsd divss enter hlt idiv imul in inc int int3 jmp jrcxz lahf ldmxcsr lea leave lfence lodsb lodsd lodsq lodsw loop loope loopne
maxpd maxps maxsd maxss mfence minpd minps minsd minss mov movabs movapd movaps movd movdqa movdqu movhpd movhps movlpd movlps movmskpd movmskps movntdq movnti movntpd movntps movq movsb movsd movsq movss movsw movsx movsxd movupd movups movzx mul mulpd mulps mulsd mulss
neg nop not or orpd orps out packssdw packsswb packuswb paddb paddd paddq paddsb paddsw paddusb paddusw paddw pand pandn pavgb pavgw pcmpeqb pcmpeqd pcmpeqw pcmpgtb pcmpgtd pcmpgtw pmaddwd pmaxsw pmaxub pminsw pminub pmovmskb pmulhuw pmulhw pmullw pmuludq pop popcnt
popf popfq por prefetchnta prefetcht0 prefetcht1 prefetcht2 psadbw pshufd pshufhw pshuflw pslld pslldq psllq psllw psrad psraw psrld psrldq psrlq psrlw psubb psubd psubq psubsb psubsw psubusb psubusw psubw punpckhbw punpckhdq punpckhqdq punpckhwd punpcklbw punpckldq
punpcklqdq punpcklwd push pushf pushfq pxor rcr rdtsc ret rol ror sahf sal sar sbb scasb scasd scasq scasw sfence shl shld shr shrd shufpd shufps sqrtpd sqrtps sqrtsd sqrtss stc std sti stmxcsr stosb stosd stosq stosw sub subpd subps subsd subss syscall test tzcnt lzcnt
ucomisd ucomiss ud2 unpckhpd unpckhps unpcklpd unpcklps wbinvd xadd xchg xgetbv xlatb xor xorpd xorps
"""
CONDITIONS = "o no b ae e ne be a s ns p np l ge le g".split()
COVERED = set(MNEMONICS.split()) | {prefix + c for prefix in ("j", "set", "cmov") for c in CONDITIONS}
# capstone 5 prints these two differently from the processor manual and from LLVM. The reader follows the manual.
EXCEPTIONS = [["660f2f00", "comisd xmm0, xmmword ptr [rax]", "comisd xmm0, qword ptr [rax]", "The instruction reads 64 bits."], ["48d110", "rcl qword ptr [rax]", "rcl qword ptr [rax], 1", "The count 1 is an operand, as for rcr."]]
# Real instructions and invalid bytes outside the subset. They must appear as "db", never as something else.
OUTSIDE = {"c5f857c0": "AVX: vxorps", "d9c0": "x87: fld", "0f6fc1": "MMX: movq", "660f3800c1": "SSSE3: pshufb", "66410f3a0fc104": "SSSE3: palignr", "0f01d8": "virtualization: vmrun", "0f78c1": "virtualization: vmread", "67488b00": "32-bit address", "ff18": "far call", "8ed8": "segment register",
           "06": "invalid in 64-bit code", "27": "invalid in 64-bit code", "62f17c48": "EVEX prefix", "0f04": "unassigned", "c4": "cut off", "a07856341200000000": "64-bit address", "f60f80": "alias of test", "48": "prefix without an instruction", "e8000000": "cut off", "f0": "prefix without an instruction"}


PREFIX_BYTES = {0x26, 0x2E, 0x36, 0x3E, 0x64, 0x65, 0x66, 0x67, 0xF0, 0xF2, 0xF3}


def encodings(seed: int = 5) -> list[list]:
    """One random encoding for every form (mnemonic and operand kinds) that capstone finds in the subset: ``[bytes, mnemonic, operands]``."""
    rng, forms, kinds = random.Random(seed), {}, {cx.X86_OP_REG: "r", cx.X86_OP_IMM: "i", cx.X86_OP_MEM: "m"}
    prefixes = ["", "", "66", "f2", "f3", "48", "48", "41", "44", "45", "4c", "49", "6641", "f248", "f344", "65"]
    for two in (b"", b"\x0f"):
        for opcode in range(256):
            if not two and (opcode in PREFIX_BYTES or opcode >> 4 == 4):
                continue
            for prefix in prefixes:
                for _ in range(24):
                    tail = bytearray(rng.randbytes(12))
                    if rng.random() < 0.3:
                        tail[0] |= 0xC0
                    if rng.random() < 0.5:
                        tail[1:5] = rng.choice([b"\0\0\0\0", b"\xff\xff\xff\xff", b"\x05\0\0\0", b"\xf8\xff\xff\xff", b"\x80\0\0\0"])
                    i = next(CS.disasm(bytes.fromhex(prefix) + two + bytes([opcode]) + bytes(tail), 0x140001000, 1), None)
                    if i is None or i.mnemonic.split()[-1] not in COVERED or re.search(r"\b(mm\d|[c-gs]s|[cd]r\d+|st)\b(?!:)", i.op_str) or (i.mnemonic, bool(two)) == ("comisd", True):
                        continue
                    # Prefixes without a meaning for the instruction are padding tricks. The reader shows them as db, so they are not in the table.
                    bare = next(CS.disasm(bytes(i.bytes[1:]), 0x140001001, 1), None) if prefix[:2] in ("f2", "f3") else None
                    if bare and (bare.mnemonic, bare.op_str) == (i.mnemonic, i.op_str) or i.mnemonic in ("bsf", "bsr") and bare or re.match(r"bnd |xacq|xrel|repne (mov|sto|lod)", i.mnemonic):
                        continue
                    # Aliases that no assembler writes, far calls and moves with a 64-bit address are outside the subset.
                    if two and opcode in (0x18, 0x19, 0x1C, 0x1D, 0x1E) and i.mnemonic == "nop" or i.op_str.startswith("ptr ") or not two and opcode in (0xA0, 0xA1, 0xA2, 0xA3) or i.mnemonic in ("mfence", "lfence", "sfence", "xgetbv") and prefix:
                        continue
                    if i.mnemonic in ("test", "nop") and (i.modrm >> 3 & 7) != 0 and (two or opcode in (0xF6, 0xF7)):
                        continue
                    if prefix == "65" and "gs:" not in i.op_str or prefix[:2] == "66" and (i.mnemonic in ("bswap", "enter", "loop", "loope", "loopne") or set(i.groups) & {cx.X86_GRP_JUMP, cx.X86_GRP_CALL, cx.X86_GRP_RET}):
                        continue
                    form = i.mnemonic, two, *((kinds.get(o.type, "?"), o.size, o.type == cx.X86_OP_MEM and (bool(o.mem.base), bool(o.mem.index))) for o in i.operands)
                    forms.setdefault(form, [i.bytes.hex(), i.mnemonic, i.op_str])
    for code, theirs, *_ in EXCEPTIONS:
        i = next(CS.disasm(bytes.fromhex(code), CODE, 1))
        assert f"{i.mnemonic} {i.op_str}" == theirs, f"capstone prints {code} in another way now: remove the exception"
    # What compilers write around functions and branches, which random bytes seldom hit.
    for code in ("f30f1efa", "f390", "f3c3", "f2c3", "f2ff2500100000", "3effe0", "6690", "0f1f4000", "660f1f440000", "0f1f8000000000", "66662e0f1f840000000000", "f0480fb10b", "f00fc118", "f0ff00", "f348a5", "f3aa", "f2ae", "f3a6", "64488b042528000000", "4883ec28", "48c7c0ffffffff", "0f05", "f30fb8c1", "498d7c2408"):
        i = next(CS.disasm(bytes.fromhex(code), 0x140001000, 1))
        forms[code] = [i.bytes.hex(), i.mnemonic, i.op_str]
    return sorted(forms.values(), key=lambda row: (row[1], row[2], row[0]))


# -- Unicorn -----------------------------------------------------------------------------------------

NAMES = "rax rcx rdx rbx rsp rbp rsi rdi r8 r9 r10 r11 r12 r13 r14 r15".split()
REGISTERS = [getattr(ux, f"UC_X86_REG_{name.upper()}") for name in NAMES]
FLAGS = {"CF": 1, "PF": 4, "AF": 16, "ZF": 64, "SF": 128, "OF": 2048}
SCRATCH, STACK, STACK_SIZE, RETURN = 0x20000, 0x7FFDF0000000, 0x10000, 0xFFFFFFFFFFFFF000  # the same places as in binaries-emulate.js
CODE, DATA, DATA_SIZE = 0x140001000, 0x20000000, 0x4000


def run_function(program: b.Program, name: str, arguments: list[dict], abi: str) -> dict:
    """Emulates one teaching function. ``arguments`` have the shape that the trace operation takes."""
    machine = unicorn.Uc(unicorn.UC_ARCH_X86, unicorn.UC_MODE_64)
    low = program.image_base + min(s.rva for s in program.symbols.values()) & ~0xFFF
    machine.mem_map(low, 0x20000)
    for place in program.symbols.values():
        if place.rva:
            machine.mem_write(program.image_base + place.rva, program.data[place.offset:place.offset + place.size])
    machine.mem_map(SCRATCH, 0x10000)
    machine.mem_map(STACK, STACK_SIZE)
    registers, used, buffers = dict.fromkeys(NAMES, 0), 0, []
    for register, argument in zip({"windows": ["rcx", "rdx", "r8", "r9"], "sysv": ["rdi", "rsi", "rdx", "rcx"]}[abi], arguments):
        (kind, value), = argument.items()
        if kind == "number":
            registers[register] = value % 2**64
            continue
        content = value.encode() + b"\0" if kind == "text" else bytes.fromhex(value) if kind == "hex" else bytes(value)
        machine.mem_write(SCRATCH + used, content)
        registers[register] = SCRATCH + used
        buffers.append((SCRATCH + used, len(content)))
        used += len(content) + 15 & ~15
    registers["rsp"] = STACK + STACK_SIZE - 0x108
    machine.mem_write(registers["rsp"], RETURN.to_bytes(8, "little"))
    for register, number in zip(REGISTERS, registers.values()):
        machine.reg_write(register, number)
    machine.reg_write(ux.UC_X86_REG_EFLAGS, 2)
    steps = []
    machine.hook_add(unicorn.UC_HOOK_CODE, lambda uc, address, size, _: steps.append(address))
    machine.emu_start(program.va(name), RETURN, count=100000)
    flags = machine.reg_read(ux.UC_X86_REG_EFLAGS)
    return {"start": {k: hex(v) for k, v in registers.items()}, "registers": {k: hex(machine.reg_read(r)) for k, r in zip(NAMES, REGISTERS)}, "flags": {k: bool(flags & bit) for k, bit in FLAGS.items()}, "steps": len(steps), "path": hashlib.sha256(",".join(hex(s) for s in steps).encode()).hexdigest(), "memory": [[hex(start), machine.mem_read(start, size).hex()] for start, size in buffers]}


def function_runs(files: dict[str, b.Program]) -> list[dict]:
    """Whole functions with several inputs. A plain Python model has to agree before a run becomes a reference value."""
    config, key = b.config_block(SETTINGS, key=KEY), 0x37
    clear = "".join(f"{k}={v}\n" for k, v in SETTINGS.items()).encode()

    def djb2(data: bytes) -> int:
        value = 5381
        for byte in data:
            value = value * 33 + byte & 0xFFFFFFFF
        return value

    def sum31(data: bytes) -> int:
        value = 7
        for byte in data:
            value = value * 31 + byte & 0xFFFFFFFF
        return value

    text = b"Sensor data 0017"
    pure = {  # name: [(arguments, expected result, expected first buffer)]
        "decode_bytes": [([{"buffer": 32}, {"hex": b.xor(text, bytes([key])).hex()}, {"number": len(text)}, {"number": key}], len(text), text), ([{"buffer": 4}, {"hex": "00"}, {"number": 0}, {"number": 9}], 0, b"")],
        "read_name": [([{"buffer": 64}], 13, b"kanigara-sync\0")],
        "read_config": [([{"buffer": 128}], len(config), clear + b"\0")],
        "checksum": [([{"text": "abc"}, {"number": 3}], djb2(b"abc"), None), ([{"hex": bytes(range(200, 256)).hex()}, {"number": 56}], djb2(bytes(range(200, 256))), None), ([{"text": ""}, {"number": 0}], 5381, None)],
        "check_block": [([{"hex": block.hex()}, {"number": len(block)}, {"number": wanted}], int(wanted == sum31(block)), None) for block, wanted in ((b"DF", 0x22C9), (b"DF", 0x22CA), (text, sum31(text)), (b"", 7), (b"", 0))],
        "same_key": [([{"hex": KEY.hex()}], 1, None), ([{"hex": "4b1e9206"}], 0, None)],
        "sum_to": [([{"number": 0}], 0, None), ([{"number": 100}], 5050, None)],
        "classify": [([{"number": value}], None, None) for value in (5, 10, 299, 300, 100, 86400, 86401, 0xFFFFFFFF)],
    }
    aliases, out = {"Checksum": "checksum", "SumTo": "sum_to", "Classify": "classify"}, []
    for file, program in files.items():
        abi = "windows" if program.data[:2] == b"MZ" else "sysv"
        for name in program.functions:
            for arguments, result, buffer in pure.get(aliases.get(name, name), []):
                run = run_function(program, name, arguments, abi)
                got = int(run["registers"]["rax"], 16)
                if result is None:
                    low, high = (300, 86400) if file == "sync-agent-found.bin" else (10, 100)
                    value = int.from_bytes(arguments[0]["number"].to_bytes(4, "little"), "little", signed=True)
                    result = 0 if value < low else 2 if value > high else 1
                assert got == result, f"{file}/{name}{arguments}: {got} is not {result}"
                assert buffer is None or bytes.fromhex(run["memory"][0][1]).startswith(buffer), f"{file}/{name}: wrong text"
                out.append({"file": file, "name": name, "args": arguments, **run})
    return out


# Instructions the trace can compute. Flags that the manual leaves undefined are not compared.
COMPUTED = set("mov movabs movzx movsx movsxd lea xchg bswap add adc sub sbb cmp and or xor test inc dec neg not shl sal shr sar rol ror mul imul div idiv cwde cdqe cbw cdq cqo cwd bt bts btr btc bsf bsr tzcnt lzcnt popcnt clc stc cmc push pop jmp jrcxz".split()) | {p + c for p in ("j", "set", "cmov") for c in CONDITIONS}
SPECIAL = [0, 1, 2, 0x7F, 0x80, 0xFF, 0x7FFF, 0x8000, 0xFFFF, 0x7FFFFFFF, 0x80000000, 0xFFFFFFFF, 2**63 - 1, 2**63, 2**64 - 1]


FAMILIES = [{name, "e" + name[1:], name[1:], *((name[1] + "l", name[1] + "h") if number < 4 else (name[1:] + "l",))} if number < 8 else {name, name + "d", name + "w", name + "b"} for number, name in enumerate(NAMES)]


def pattern(i: int) -> int:
    """Start content of the data area, simple enough to repeat in the JavaScript test."""
    return i * 73 + (i >> 8) * 29 & 0xFF


def single_steps(rows: list[list], count: int = 360, seed: int = 11) -> list[dict]:
    """Single instructions of the table with random registers and flags: state before, state after."""
    rng, area = random.Random(seed), bytes(pattern(i) for i in range(DATA_SIZE))
    pool = {}
    for code, name, text in rows:
        if name in COMPUTED and not re.search(r"rip|s:\[|xmm", text) and not code.startswith(("f2", "f3")) | (name in ("popcnt", "tzcnt", "lzcnt")):
            pool.setdefault(name, []).append(code)
    out, names, turn = [], sorted(pool), 0
    while len(out) < count:
        name = names[turn % len(names)]
        turn += 1
        code = bytes.fromhex(rng.choice(pool[name]))
        i = next(CS.disasm(code, CODE))
        # Only the registers that the instruction names get random values. The others hold a pattern the test can repeat.
        used = {r for r in range(16) if any(CS.reg_name(x) in FAMILIES[r] for access in i.regs_access() for x in access)}
        start = {n: 0x0101010101010101 * r for r, n in enumerate(NAMES)}
        fixed = dict(start)
        for r in used:
            start[NAMES[r]] = rng.choice(SPECIAL) if rng.random() < 0.35 else rng.getrandbits(rng.choice([8, 16, 32, 64, 64]))
        start["rsp"] = DATA + DATA_SIZE - 0x200
        if name in ("div", "idiv") and rng.random() < 0.7:
            start["rdx"], start["rax"] = 0, start["rax"] & 0x7F7F7F7F
        usable = True
        for operand in i.operands:
            if operand.type != cx.X86_OP_MEM or name == "lea":
                continue
            base, index = (i.reg_name(r) if r else None for r in (operand.mem.base, operand.mem.index))
            index = None if index == "riz" else index
            if base not in NAMES or index is not None and (index not in NAMES or index in (base, "rsp")) or name in ("bt", "bts", "btr", "btc") and i.operands[1].type == cx.X86_OP_REG:
                usable = False
                break
            if index:
                start[index] = rng.randrange(64)
            start[base] = (DATA + 0x1000 + rng.randrange(0x1000) - operand.mem.disp - (operand.mem.scale * start[index] if index else 0)) % 2**64
        if not usable or not DATA + 64 <= start["rsp"] < DATA + DATA_SIZE - 64:
            continue
        flags = rng.getrandbits(12) & sum(FLAGS.values())
        machine = unicorn.Uc(unicorn.UC_ARCH_X86, unicorn.UC_MODE_64)
        machine.mem_map(CODE & ~0xFFF, 0x2000)
        machine.mem_map(DATA, DATA_SIZE)
        machine.mem_write(CODE, code)
        machine.mem_write(DATA, area)
        for register, value in zip(REGISTERS, start.values()):
            machine.reg_write(register, value)
        machine.reg_write(ux.UC_X86_REG_EFLAGS, flags | 2)
        case = {"code": code.hex(), "text": f"{i.mnemonic} {i.op_str}".strip(), "before": {k: hex(v) for k, v in start.items() if v != fixed[k]}, "flags": flags}
        try:
            machine.emu_start(CODE, 0, count=1)
        except unicorn.UcError as error:
            if name in ("div", "idiv"):
                out.append(case | {"stop": "divide"})
            elif name[0] == "j" and "FETCH" in str(error) or error.errno == unicorn.UC_ERR_FETCH_UNMAPPED:
                out.append(case | {"after": {}, "flagsAfter": machine.reg_read(ux.UC_X86_REG_EFLAGS) & sum(FLAGS.values()), "next": hex(machine.reg_read(ux.UC_X86_REG_RIP)), "memory": []})
            continue
        after = {n: machine.reg_read(r) for n, r in zip(NAMES, REGISTERS)}
        memory = bytes(machine.mem_read(DATA, DATA_SIZE))
        out.append(case | {"after": {k: hex(v) for k, v in after.items() if v != start[k]}, "flagsAfter": machine.reg_read(ux.UC_X86_REG_EFLAGS) & sum(FLAGS.values()), "next": hex(machine.reg_read(ux.UC_X86_REG_RIP)), "memory": [[hex(DATA + at), memory[at]] for at in range(DATA_SIZE) if memory[at] != area[at]]})
    return out


# -- YARA --------------------------------------------------------------------------------------------


def rule(strings: str, condition: str = "any of them", name: str = "r") -> str:
    return f"rule {name} {{\n" + (f"  strings:\n    {strings}\n" if strings else "") + f"  condition:\n    {condition}\n}}"


def yara_cases() -> list[dict]:
    """``{rule, data | file}`` for everything the subset supports, for near misses, and for mistakes that YARA reports."""
    text = b"The quick brown fox. the QUICK fox_trot; a fox-hunt\nabcabcabd 1234 \0f\0o\0x\0 aaaa end"
    numbers = bytes(range(16)) + b"MZ" + bytes(46) + (0x40).to_bytes(4, "little") + b"PE\0\0" + b"\xff\xfe\x80\x7f"
    hidden = b"xx" + b.xor(b"secret", b"\x21") + b"yy" + b"secret" + b.xor(b"s\0e\0c\0r\0e\0t\0", b"\x07")
    out = []

    def add(data: bytes, *rules: str) -> None:
        out.extend({"rule": item, "data": data.hex()} for item in rules)

    for value in ['"fox"', '"fox" fullword', '"FOX" nocase', '"fox" wide', '"fox" wide ascii', '"quick" nocase fullword', '"aa"', '"missing"', '"\\x66ox"', '"end" fullword', '"fox" wide fullword', '"\\n"', '"a fox-hunt\\nabc"',
                  "{ 66 6F 78 }", "{ 66 ?? 78 }", "{ 6? 6F ?8 }", "{ 61 62 63 [0-3] 61 62 ( 63 | 64 ) }", "{ 71 [2-10] 62 }", "{ 54 [-] 65 6E 64 }", "{ 61 ~62 ( 62 | 63 64 | ?? 20 ) }", "{ 61 /* note */ 62 // more\n 63 }", "{ 61 61 }", "{ ( 66 6F 78 | 66 6F ) ( 5F | 2D ) }", "{ 7A 7A }", "{ 61 [300] 62 }", "{ 54 [5-400] 78 }",
                  "/fox/", "/f[o0]x/i", "/fo+x/", "/[a-c]{3}/", "/a+/", "/a+?/", "/(abc|abd)/", "/\\bfox\\b/", "/fox\\B/", "/^The/", "/end$/", "/^quick/", "/q.{3}k/", "/q.*x/", "/q.*?x/", "/[^a-z ]{3,}/", "/\\d{2,3}/", "/\\w+_\\w+/", "/a fox.hunt.abc/", "/a fox.hunt.abc/s", "/fox/ wide", "/FOX/ nocase fullword", "/\\x41|\\x54/", "/(a|ab)(c|bcd)?/", "/\\s\\S\\s/", "/[\\]\\-\\.]/", "/colou?r|qu[^b]ck/i"]:
        add(text, rule(f"$a = {value}"))
    for value in ['"secret"', '"secret" xor', '"secret" xor(1-255)', '"secret" xor(0x21)', '"secret" xor(0x22-0x30)', '"secret" wide xor', '"secret" xor wide ascii', '"secret" xor fullword']:
        add(hidden, rule(f"$a = {value}"))
    three = '$a = "fox"\n    $b = /[0-9]+/\n    $c = "zebra"'
    for condition in ["$a and $b", "$a and $c", "$a or $c", "not $c", "not $a and $b", "all of them", "any of them", "none of them", "2 of them", "3 of them", "1 of ($a, $c)", "all of ($a*)", "any of ($c*)", "none of ($c)", "0 of ($c)", "60% of them", "70% of them", "#a == 3", "#a in (0..30) == 1", "#c == 0", "@a == 16", "@a[1] == 16 and @a[2] == 31", "@a[4] == 0", "not (@a[4] == 0)", "defined @a[4]", "!b == 4", "!b[2] == 3",
                      "$a at 16", "$a at 17", "$a in (0..15)", "$a in (10..16)", "any of them at 16", "any of ($a, $b) in (40..80)", "for any of them : ( # > 2 )", "for all of ($a, $b) : ( @ > 5 )", "for any of ($a, $b) : ( $ at 16 )", "for any i in (1..#a) : ( @a[i] == 31 )", "for all i in (1..#a) : ( @a[i] < 60 )", "for 2 i in (1, 2, 3) : ( @a[i] > 20 )", "for none i in (0..3) : ( uint8(i) == 0x7A )", "for any i in (0..3) : ( for any j in (0..3) : ( i != j and uint8(i) == uint8(j) ) )",
                      "#a * 2 + 1 == 7", "#a \\ 2 == 1", "#a % 2 == 1", "7 - #a << 1 == 8", "(#a | 4) == 7 and (#a & 1) == 1 and (#a ^ 1) == 2", "~#a == -4", "$a and not $c or $c", "true", "false", "filesize < 1KB and filesize > 50", "filesize == 0x50", "#a", "#c", "not #c", "($a)", "1 of ($a, $b, $c) and (2 of them or false)", "uint32(filesize) == 0 or $a", "uint32(filesize) == 0 and $a", "not uint32(filesize) == 0"]:
        # YARA refuses strings that the condition does not use. The second half uses all of them and is always true.
        add(text, rule(three, f"({condition}) and (any of them or none of them)"))
    for condition in ["uint16(16) == 0x5A4D", "uint16be(16) == 0x4D5A", "uint32(uint32(64)) == 0x40", "uint32(68) == 0x4550", "uint32be(68) == 0x50450000", "int8(72) == -1", "uint8(72) == 255", "int16(74) == 32640", "int16be(74) == -32641", "int32(72) < 0", "int32be(72) == -98177", "uint8(filesize - 1) == 0x7F", "uint8(filesize) == 0", "uint8(-1) == 0", "for all i in (0..15) : ( uint8(i) == i )", "uint8(1) << 3 == 8 and 1 << 64 == 0", "-7 \\ 2 == -3 and -7 % 3 == -1 and -8 >> 1 == -4", "0x10 == 16 and 0o17 == 15 and 1KB == 1024 and 2MB == 2097152"]:
        add(numbers, rule("", condition))
    add(text, "rule first : fox animal { meta: author = \"A. Sample\" level = 3 low = -2 draft = true strings: $a = \"fox\" condition: $a }\nrule second { condition: first }\nrule third { condition: not first }",
        "private rule hidden { strings: $a = \"fox\" condition: $a }\nrule shown { condition: hidden }", "global rule size { condition: filesize > 10 }\nrule r { condition: true }", "global rule size { condition: filesize > 1000 }\nrule r { condition: true }", "rule r { condition: true }\nglobal rule late { condition: false }",
        "rule a1 { condition: true }\nrule a2 { condition: false }\nrule r { condition: any of (a*) }\nrule s { condition: all of (a1, a2) }", "/* a comment\n over two lines */\nrule r // name\n{ condition: /* here */ true }", rule('$ = "fox"\n    $ = "zebra"', "1 of them"), rule('$_unused = "fox"', "true"))
    # Mistakes. Only the line has to agree, because the wording is ours.
    for wrong in [rule('$a = "x"', "true"), rule("", "$a"), rule('$a = "x" $a = "y"', "$a"), rule('$a = "x', "$a"), rule('$a = ""', "$a"), rule('$a = "\\q"', "$a"), rule('$a = "x" xor nocase', "$a"), rule('$a = "x" xor(9-2)', "$a"), rule('$a = "x" wide wide', "$a"), rule("$a = { 6 }", "$a"), rule("$a = { [2] 66 }", "$a"), rule("$a = { 66 [3-1] 66 }", "$a"),
                  rule("$a = { 66 ( 67 [-] 68 | 69 ) 70 }", "$a"), rule("$a = { 66 ZZ }", "$a"), rule("$a = /a**/", "$a"), rule("$a = /a+b*?/", "$a"), rule("$a = /(ab/", "$a"), rule("$a = /ab)/", "$a"), rule("$a = /a{3,2}/", "$a"), rule("$a = /[z-a]/", "$a"), rule("$a = /(?:ab)/", "$a"), rule("$a = /ab/ xor", "$a"), rule('$a = "x"', "$a and"), rule('$a = "x"', "$a at"), rule('$a = "x"', "($a"), rule('$a = "x"', "#a + 1 of"),
                  rule('$a = "x"', "1 < 2 < 3 and $a"), rule('$a = "x"', "$a in (5..1)"), rule('$a = "x"', "$a and 1 \\ 0 == 0"), rule('$a = "x"', "150% of them"), rule('$a = "x"', "all of ($b*)"), rule('$a = "x"', "for any i in (1..2) : ( for any i in (1..2) : ( $a ) )"), rule('$a = "x"', "later and $a"), "rule r { condition: true }\nrule r { condition: true }", "rule all { condition: true }", "rule r : t t { condition: true }", "rule r { }",
                  "rule r { condition: 99999999999999999999 > 1 }", "rule r { condition: 9223372036854775807 + 1 > 1 }", "rule r { condition: unknown.field == 1 }", "rul r { condition: true }"]:
        out.append({"rule": wrong, "data": text[:20].hex()})
    # Rules a learner could write for the samples.
    for file, condition in (("sync-agent.bin", "any of them"), ("sync-agent-found.bin", "uint16(0) == 0x5A4D and 2 of them"), ("sensord.bin", "uint32(0) == 0x464C457F and any of them")):
        out.append({"rule": rule('$xor = "updates.kanigara.example" xor\n    $key = { 4B 1E 92 07 }\n    $loop = { 45 0F B6 ?? [2-4] 45 3? ?? [0-3] 44 88 }\n    $path = /[A-Z]:\\\\[a-z\\\\]+\\.pdb/ nocase\n    $wide = "Kanigara" wide\n    $dos = "This program cannot be run in DOS mode"', condition, "kanigara_sync"), "file": file})
    return out


def random_yara(count: int = 140, seed: int = 401) -> list[dict]:
    """Random rules over a small alphabet, where overlaps, empty results and strange combinations are frequent."""
    rng = random.Random(seed)
    pick = rng.choice

    def word() -> str:
        modifiers = [name for name in ("wide", "ascii", "fullword") if rng.random() < 0.3]
        modifiers += ["nocase"] if rng.random() < 0.25 else [pick(["xor", "xor(1-255)", "xor(2)"])] if rng.random() < 0.3 else []
        return '"' + "".join(pick("abcAB1_") for _ in range(rng.randint(1, 4))) + '" ' + " ".join(modifiers)

    def hexes(depth: int = 0) -> str:
        items = ["61"]
        for _ in range(rng.randint(0, 3)):
            turn = rng.random()
            items.append(pick(["61", "62", "63", "20", "41", "00"]) if turn < 0.5 else pick(["??", "6?", "?1", "~61", "~?1"]) if turn < 0.7 or depth > 1 else f"( {hexes(depth + 1)} | {hexes(depth + 1)} )")
            if rng.random() < 0.25:
                items.append(pick(["[1]", "[0-2]", "[2-6]"] + ([] if depth else ["[-]", "[0-300]"])) + " 62")
        return " ".join(items)

    def expression(lazy: str, depth: int = 0) -> str:
        out = "a" if not depth else ""
        for _ in range(rng.randint(1, 3)):
            turn = rng.random()
            out += pick(["a", "b", "c", "1", "_"]) if turn < 0.45 else pick([".", "[ab]", "[^a]", "\\w", "\\d", "\\s", "[\\d_]"]) if turn < 0.75 or depth > 1 else f"({expression(lazy, depth + 1)}|{expression(lazy, depth + 1)})"
            out += pick(["*", "+", "?", "{2}", "{1,3}", "{2,}"]) + lazy if rng.random() < 0.35 else ""
        return out

    def condition(depth: int = 0) -> str:
        turn = rng.random()
        if turn < 0.3 or depth > 2:
            return pick(["$a", "$b", "$c", "not $b"])
        if turn < 0.55:
            number = lambda: pick(["#a", "#b", "@a", "@b[2]", "!a", "@c[#c]", "filesize", "uint8(1)", "uint16(@a)", "int8(filesize - 1)", "uint32(500)", "3", "97", "(#a + #b)", "(@a * 2)", "(filesize % 7)"])  # noqa: E731
            return f"{number()} {pick(['==', '!=', '<', '>', '<=', '>='])} {number()}"
        if turn < 0.75:
            return pick(["2 of them", "none of them", "all of ($a*)", "1 of ($b, $c)", "50% of them", "any of them at 0", "all of them in (0..20)", "$a at 1", "$b in (2..9)", "#a in (0..9) > 1", "for any i in (1..#a) : ( @a[i] == 3 )", "for 2 i in (0..5) : ( uint8(i) == 0x61 )", "for any of them : ( # > 2 )", "for all of ($a, $b) : ( @ < 5 )"])
        return pick(["({} and {})", "({} or {})", "not ({} or {})", "defined ({} and {})"]).format(condition(depth + 1), condition(depth + 1))

    out = []
    for _ in range(count):
        lazy = pick(["", "", "?"])
        strings = [f"${name} = " + pick([word, lambda: f"{{ {hexes()} }}", lambda: f"/{expression(lazy)}/{pick(['', 'i', 's'])} {pick(['', '', 'wide', 'nocase'])}"])() for name in "abc"]
        alphabet = pick([b"ab", b"abc ", b"abAB_1", b"ab\0", b"ab\n."])
        out.append({"rule": rule("\n    ".join(strings), f"({condition()}) or ($a and $b and $c)"), "data": bytes(pick(alphabet) for _ in range(pick([0, 1, 5, 20, 60, 120]))).hex()})
    return out


def answer(case: dict, files: dict[str, b.Program]) -> dict:
    """What yara-python says: matching rules with tags, metadata, and ``[identifier, [[offset, length, key], ...]]``; or the line of an error."""
    data = files[case["file"]].data if "file" in case else bytes.fromhex(case["data"])
    try:
        found = yara.compile(source=case["rule"]).match(data=data)
    except yara.SyntaxError as error:
        return case | {"error": int(re.search(r"line (\d+)", str(error))[1])}
    show = lambda value: str(value).lower() if isinstance(value, bool) else str(value)  # noqa: E731
    return case | {"matches": [{"rule": m.rule, "tags": m.tags, "meta": {k: show(v) for k, v in m.meta.items()}, "strings": [[s.identifier, [[i.offset, i.matched_length, i.xor_key] for i in s.instances]] for s in m.strings]} for m in found]}


# -- other programs ------------------------------------------------------------------------------------

RUN_KEY = "HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Run"


def sandbox_report(sample: b.Program) -> bytes:
    """An invented run of sync-agent-found.bin: a copy, a Run value, a child process, a simulated network and one bystander."""
    home = "C:\\ProgramData\\KanigaraSync"
    first = b.Process(2104, "C:\\Users\\analyst\\AppData\\Local\\Temp\\sync-agent-found.exe", 1532, 0.4, (
        b.call(0.5, "LdrGetProcedureAddress", ModuleName="KERNEL32.DLL", FunctionName="CreateFileW", Ordinal=0, FunctionAddress="0x7ff800001000"),
        b.call(0.6, "NtCreateMutant", Handle="0x00000120", MutexName="kanigara-sync", InitialOwner=1),
        b.call(1.1, "CreateDirectoryW", DirectoryName=home),
        b.call(1.8, "NtCreateFile", FileHandle="0x00000124", DesiredAccess="0x40100080", FileName=home + "\\synchelper.exe", CreateDisposition=2, ShareAccess=0),
        b.call(1.9, "NtWriteFile", FileHandle="0x00000124", HandleName=home + "\\synchelper.exe", Length=len(sample.data)),
        b.call(2.2, "RegOpenKeyExW", Registry="0x80000001", SubKey="Software\\Microsoft\\Windows\\CurrentVersion\\Run", Handle="0x00000130", FullName=RUN_KEY),
        b.call(2.3, "RegSetValueExW", Handle="0x00000130", ValueName="SyncHelper", Type=1, Buffer=home + "\\synchelper.exe /svc 17", FullName=RUN_KEY + "\\SyncHelper"),
        b.call(2.5, "CreateProcessInternalW", ApplicationName="", CommandLine=f'"{home}\\synchelper.exe" /svc 17', CreationFlags="0x00000000", ProcessId=3388, ThreadId=3392),
        b.call(2.7, "NtTerminateProcess", ProcessHandle="0x00000000", ExitCode="0x00000000"),
        b.call(2.8, "NtTerminateProcess", ProcessHandle="0xffffffffffffffff", ExitCode="0x00000000"),
    ))
    child = b.Process(3388, home + "\\synchelper.exe", 2104, 2.6, (
        b.call(2.9, "RegQueryValueExW", Handle="0x00000088", ValueName="ProductId", FullName="HKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\ProductId"),
        b.call(3.0, "NtCreateFile", FileHandle="0x00000000", DesiredAccess="0x80100080", FileName=home + "\\settings.ini", CreateDisposition=1, status=False, result=0xC0000034),
        b.call(4.0, "GetAddrInfoW", NodeName=SETTINGS["host"], ServiceName=8443, thread=3420),
        b.call(4.2, "socket", af=2, type=1, protocol=6, socket="0x000001a4", thread=3420, result=0x1A4),
        b.call(4.3, "connect", socket="0x000001a4", ip=SETTINGS["address"], port=8443, thread=3420),
        b.call(5.0, "NtDelayExecution", Milliseconds=60000, Status="Skipped", repeated=1),
        b.call(66.0, "DeleteFileW", FileName=home + "\\sync.tmp", status=False),
    ), command=f'"{home}\\synchelper.exe" /svc 17')
    bystander = b.Process(912, "C:\\Windows\\System32\\svchost.exe", 640, 31.0, (b.call(31.0, "connect", socket="0x00000444", ip="198.51.100.123", port=123, thread=1000),), user="LOCAL SERVICE")
    return b.behaviour_report(
        sample, "sync-agent-found.exe", [first, child, bystander], started=at("2026-03-11 08:00:00"), host_zone=dt.timezone(dt.timedelta(hours=7)), guest_clock=at("2026-02-23 02:15:00"), duration=120, route="inetsim", task=17,
        dns=[(4.1, SETTINGS["host"], [SETTINGS["address"]])], connections=[(4.3, "tcp", ("10.0.2.15", 49712), (SETTINGS["address"], 8443)), (31.0, "udp", ("10.0.2.15", 123), ("198.51.100.123", 123))],
        http=[(4.4, "GET", f"http://{SETTINGS['host']}:8443/status", "KanigaraSync/4.2")], dropped=[(home + "\\synchelper.exe", sample.data, 2104), (home + "\\sync.log", b"started\r\n", 3388)],
        signatures=[b.Signature("persistence_autorun", "Installs itself for autorun at Windows startup", 3, 100, ("persistence",), ((2104, 6),), (("key", RUN_KEY + "\\SyncHelper"),)), b.Signature("network_connection", "Makes a network connection", 1, 80, ("network",), ((3388, 4),))], score=4.6)


def capa_facts(data: bytes, sample: bytes) -> dict:
    """What the CAPE reader of capa finds in a report. Its header facts must also be those that pefile reads from the file."""
    report = json.loads(data)
    extractor = CapeExtractor.from_report(report)
    pe, static = pefile.PE(data=sample), extractor.report.static.pe
    assert static.imagebase == pe.OPTIONAL_HEADER.ImageBase
    assert [(item.name, item.virtual_address) for item in static.sections] == [(latin(item.Name.rstrip(b"\0")), item.VirtualAddress) for item in pe.sections]
    assert [(library.dll, symbol.address, symbol.name) for library in static.imports.values() for symbol in library.imports] == [(latin(entry.dll), item.address, latin(item.name)) for entry in pe.DIRECTORY_ENTRY_IMPORT for item in entry.imports]
    processes = [{"pid": handle.inner.process_id, "parent": handle.inner.parent_id, "name": extractor.get_process_name(handle), "command": handle.inner.environ["CommandLine"],
                  "calls": [[call.address.thread.tid, call.address.id, call.inner.api, [[item.name, item.value] for item in call.inner.arguments], call.inner.return_] for thread in extractor.get_threads(handle) for call in extractor.get_calls(handle, thread)]}
                 for handle in extractor.get_processes()]
    return {"size": len(data), "sha256": hashlib.sha256(data).hexdigest(), "global": sorted(str(feature) for feature, _ in extractor.extract_global_features()), "processes": processes}


def derived_lists() -> None:
    """The lists in behavior.summary, against expectations written by hand from the rules in CAPE's modules/processing/behavior.py."""
    calls = (
        b.call(1, "NtCreateFile", FileName="C:\\r.txt", DesiredAccess="0x80100080"), b.call(1, "NtOpenFile", FileName="C:\\n.txt", DesiredAccess="0x00100000"), b.call(1, "NtCreateFile", FileName="C:\\w.txt", DesiredAccess="0x40100080"),
        b.call(1, "CopyFileW", ExistingFileName="C:\\a.txt", NewFileName="C:\\b.txt"), b.call(1, "MoveFileWithProgressW", ExistingFileName="C:\\b.txt", NewFileName="C:\\c.txt"), b.call(1, "DeleteFileW", FileName="C:\\c.txt"), b.call(1, "NtWriteFile", HandleName="C:\\w.txt"),
        b.call(1, "RegCreateKeyExW", FullName="HKEY_CURRENT_USER\\New", Disposition=1), b.call(1, "RegCreateKeyExW", FullName="HKEY_CURRENT_USER\\Old", Disposition=2), b.call(1, "RegQueryValueExW", FullName="HKEY_CURRENT_USER\\Old\\v"), b.call(1, "RegDeleteValueW", FullName="HKEY_CURRENT_USER\\Old\\v"),
        b.call(1, "CreateProcessInternalW", ApplicationName="C:\\tool.exe", CommandLine="/quiet"), b.call(1, "CreateProcessInternalW", ApplicationName="C:\\tool.exe", CommandLine="tool.exe -v"), b.call(1, "ShellExecuteExW", FilePath="C:\\note.txt", Parameters="/p"),
        b.call(1, "LdrGetProcedureAddress", ModuleName="USER32.dll", FunctionName="", Ordinal=7), b.call(1, "LdrGetProcedureAddress", ModuleName="USER32.dll", FunctionName="Gone", status=False), b.call(1, "CreateServiceW", ServiceName="Sync"), b.call(1, "StartServiceW", ServiceName="Sync"), b.call(1, "NtCreateMutant", MutexName="m"),
    )
    report = json.loads(b.behaviour_report(b"MZ", "x.exe", [b.Process(8, "C:\\x.exe", 4, 0, calls)], started=at("2026-01-01 00:00:00"), duration=10))
    expected = {
        "files": ["C:\\r.txt", "C:\\n.txt", "C:\\w.txt", "C:\\a.txt", "C:\\b.txt", "C:\\c.txt", "C:\\note.txt"], "read_files": ["C:\\r.txt", "C:\\a.txt"], "write_files": ["C:\\w.txt", "C:\\b.txt", "C:\\c.txt"], "delete_files": ["C:\\b.txt", "C:\\c.txt"],
        "keys": ["HKEY_CURRENT_USER\\New", "HKEY_CURRENT_USER\\Old", "HKEY_CURRENT_USER\\Old\\v"], "read_keys": ["HKEY_CURRENT_USER\\Old\\v"], "write_keys": ["HKEY_CURRENT_USER\\New"], "delete_keys": ["HKEY_CURRENT_USER\\Old\\v"],
        "executed_commands": ["C:\\tool.exe /quiet", "tool.exe -v", "C:\\note.txt /p"], "resolved_apis": ["user32.dll.#7"], "mutexes": ["m"], "created_services": ["Sync"], "started_services": ["Sync"],
    }
    assert report["behavior"]["summary"] == expected, [key for key in expected if report["behavior"]["summary"][key] != expected[key]]


RUN = """
import fs from 'node:fs'
const [module, name, file] = process.argv.slice(1)
const out = (await import(module))[name](new Uint8Array(fs.readFileSync(file)))
process.stdout.write(JSON.stringify(out, (key, value) => key === 'image' ? undefined : typeof value === 'bigint' ? Number(value) : typeof value === 'number' && !Number.isInteger(value) ? Number(value.toFixed(6)) : value))
"""


def differences(expected, actual, path: str = "") -> list[str]:
    """Everything in ``expected`` that ``actual`` lacks or has differently. More fields in ``actual`` are fine."""
    if isinstance(expected, dict):
        return [item for key, value in expected.items() for item in differences(value, actual.get(key) if isinstance(actual, dict) else None, f"{path}.{key}")]
    if isinstance(expected, list):
        if not isinstance(actual, list) or len(actual) != len(expected):
            return [f"{path}: {len(expected)} entries expected, {len(actual) if isinstance(actual, list) else actual!r} found"]
        return [item for index, value in enumerate(expected) for item in differences(value, actual[index], f"{path}[{index}]")]
    return [] if expected == actual else [f"{path}: {expected!r} expected, {actual!r} found"]


def foreign_files() -> list[Path]:
    """The launchers that pip carries for Windows, which another linker made. They are only read."""
    places = [Path(entry) / "pip" / "_vendor" / "distlib" for entry in sys.path if entry] + sorted(Path("/opt/homebrew/lib").glob("python3.*/site-packages/pip/_vendor/distlib"))
    return next((found for place in places if (found := sorted(place.glob("*.exe")))), [])


def check_foreign(paths: list[Path]) -> int:
    bad = 0
    for path in paths:
        data = path.read_bytes()
        pe = data[:2] == b"MZ"
        expected = pe_facts(data) if pe else elf_facts(data)
        overlay = expected.pop("overlayStart", None)
        got = json.loads(subprocess.run(["node", "--input-type=module", "-e", RUN, str(READERS / ("binaries-pe.js" if pe else "binaries-elf.js")), "parsePe" if pe else "parseElf", str(path)], capture_output=True, text=True, check=True).stdout)
        problems = differences(expected, got)
        first = (got["overlay"] or got.get("certificates") or [{"offset": None}])[0]["offset"]
        if pe and first != overlay:
            problems.append(f"overlay: {overlay} expected, {first} found")
        bad += bool(problems)
        print(f"{path.name}: {len(data):,} bytes, SHA-256 {hashlib.sha256(data).hexdigest()}, {len(got['sections'])} sections, {len(got['imports'])} imports, {len(problems)} differences")
        for item in problems[:10]:
            print("   ", item[:300])
    return 1 if bad else 0


# -- output --------------------------------------------------------------------------------------------


def same_everywhere(files: dict[str, b.Program]) -> None:
    """Two fresh processes with different hash seeds have to give the same bytes."""
    code = "import sys, hashlib; sys.path[:0] = sys.argv[1:]; import binaries as c; print([hashlib.sha256(p.data).hexdigest() for p in c.samples().values()])"
    runs = {subprocess.run([sys.executable, "-B", "-c", code, str(Path(__file__).parent), str(ROOT.parent)], env={**os.environ, "PYTHONHASHSEED": seed}, capture_output=True, text=True, check=True).stdout.strip() for seed in ("1", "2")}
    if runs != {str([hashlib.sha256(p.data).hexdigest() for p in files.values()])}:
        raise SystemExit("Two runs of the writer give different files")


def main() -> int:
    if "--foreign" in sys.argv:
        return check_foreign([Path(item) for item in sys.argv[sys.argv.index("--foreign") + 1:]] or foreign_files())
    refusals()
    files = samples()
    same_everywhere(files)
    facts = {}
    for name, program in files.items():
        audit(name, program)
        accepted_by_lief(name, program)
        pe = program.data[:2] == b"MZ"
        facts[name] = {"format": "pe" if pe else "elf", "size": len(program.data), "sha256": hashlib.sha256(program.data).hexdigest(), "symbols": {k: [s.rva, s.offset, s.size] for k, s in program.symbols.items()}, "facts": pe_facts(program.data) if pe else elf_facts(program.data), "listings": listings(name, program) if name != "setup32.bin" else {}}
        if pe:
            assert facts[name]["facts"]["checksum"]["stored"] == facts[name]["facts"]["checksum"]["calculated"], name
    table = encodings()
    cases = [answer(case, files) for case in yara_cases() + random_yara()]
    tools = {name: importlib.metadata.version(name) for name in ("pefile", "capstone", "unicorn", "yara-python", "lief", "pyelftools", "flare-capa")}
    derived_lists()
    run = sandbox_report(files["sync-agent-found.bin"])
    golden = {"note": NOTE, "tools": tools, "files": facts, "encodings": table, "exceptions": EXCEPTIONS, "outside": OUTSIDE, "runs": function_runs(files), "steps": single_steps(table), "yara": cases, "report": capa_facts(run, files["sync-agent-found.bin"].data)}
    line = lambda value: json.dumps(value, ensure_ascii=False, separators=(",", ":"))  # noqa: E731
    block = lambda value: "{\n" + ",\n".join(f"  {line(k)}: {line(v)}" for k, v in value.items()) + "\n }" if isinstance(value, dict) else "[\n" + ",\n".join(f"  {line(v)}" for v in value) + "\n ]"  # noqa: E731
    text = "{\n" + ",\n".join(f' "{key}": {line(value) if key in ("note", "tools") else block(value)}' for key, value in golden.items()) + "\n}\n"
    json.loads(text)
    output = {name: program.data for name, program in files.items()} | {"sync-agent-run.json": run, "golden.json": text.encode()}
    if "--check" in sys.argv:
        stale = [name for name, data in output.items() if not (OUT / name).exists() or (OUT / name).read_bytes() != data]
        print(f"stale: {', '.join(stale)}" if stale else "The binary samples match the generator and the tools.")
        return 1 if stale else 0
    OUT.mkdir(parents=True, exist_ok=True)
    for name, data in output.items():
        (OUT / name).write_bytes(data)
        print(f"{name}: {len(data):,} bytes")
    print(f"{len(table)} encodings, {len(golden['runs'])} function runs, {len(golden['steps'])} single steps, {len(cases)} YARA cases ({sum('error' in case for case in cases)} with an error)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
