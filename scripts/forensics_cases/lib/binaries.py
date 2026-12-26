"""Program files for static-analysis lessons: PE and ELF images, small teaching functions, encoded configuration blocks, and
the report of an invented sandbox run.

Safety (docs/DIGITAL_FORENSICS.md §11). A learner may open a file by accident, so a generated file must do nothing:

- The entry point returns at once. A static ELF has nothing to return to, so its entry is the exit call and nothing else.
- All other code comes from the assembler in this module. It has no encoding for system calls, interrupts, port input or
  output, privileged instructions, or calls and jumps through a register or through memory. A teaching function therefore
  cannot reach an import, and no address of the import table is available to it as a symbol.
- Nothing calls the teaching functions: a call from the entry point is not possible, because the entry is fixed.
- An executable section holds assembled functions or ``noise``. Other bytes are refused.
- Imports are names in a table. Names that mostly occur in injection tools are refused, because scanners react to them.
- A sandbox report is text about a run that never took place. Its hosts and addresses are documentation or private ones.

Everything is deterministic: the same arguments give the same bytes on every Python version.
"""

from __future__ import annotations

import base64
import datetime as dt
import hashlib
import json
import re
import struct
import zlib
from dataclasses import dataclass, field

from .clock import unix

# -- content ---------------------------------------------------------------------------------------


class Noise(bytes):
    """Pseudo-random bytes without a meaning. The type lets the writers accept them in an executable section."""


def noise(size: int, seed: str) -> Noise:
    """High-entropy filler that looks like a packed or encrypted section. Use 4 KB or more: 1 KB measures only about 7.8."""
    return Noise(b"".join(hashlib.sha256(f"{seed}:{block}".encode()).digest() for block in range(size // 32 + 1))[:size])


def xor(data: bytes, key: bytes) -> bytes:
    """Repeating-key XOR; the same call encodes and decodes."""
    return bytes(value ^ key[index % len(key)] for index, value in enumerate(data))


_PUBLIC_HOST = re.compile(r"\b(?:[a-z0-9-]+\.)+(?!example\b|test\b|invalid\b|local\b)(?:com|net|org|io|info|biz|ru|cn|co|id|dev|app|xyz|top)\b", re.I)
_ADDRESS = re.compile(r"\b(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\b")
_ALLOWED_NETS = ((192, 0, 2), (198, 51, 100), (203, 0, 113))


def _reserved(text: str) -> str:
    """The text itself, if every host name and address in it is a documentation or private one."""
    if host := _PUBLIC_HOST.search(text):
        raise ValueError(f"{host.group()} could be a real domain; use .example, .test or .invalid")
    for match in _ADDRESS.finditer(text):
        a, b, c, _ = (int(part) for part in match.groups())
        if (a, b, c) not in _ALLOWED_NETS and a not in (10, 127) and (a, b) != (192, 168) and not (a == 172 and 16 <= b < 32):
            raise ValueError(f"{match.group()} is not a documentation or private address")
    return text


def config_block(values: dict[str, object], *, key: bytes = b"\x5a", base64_text: bool = False) -> bytes:
    """Configuration text ``name=value\\n`` with a repeating-key XOR, optionally written as Base64 text afterwards.

    A learner decodes it by hand: Base64 first when it is used, then XOR. Only documentation addresses, private ranges and
    reserved domains are accepted, so a decoded block can never point at a real host.
    """
    data = xor(_reserved("".join(f"{name}={value}\n" for name, value in values.items())).encode(), key)
    return base64.b64encode(data) if base64_text else data


# -- assembler -------------------------------------------------------------------------------------

_R64 = ["rax", "rcx", "rdx", "rbx", "rsp", "rbp", "rsi", "rdi", *(f"r{n}" for n in range(8, 16))]
_R32 = ["eax", "ecx", "edx", "ebx", "esp", "ebp", "esi", "edi", *(f"r{n}d" for n in range(8, 16))]
_R16 = ["ax", "cx", "dx", "bx", "sp", "bp", "si", "di", *(f"r{n}w" for n in range(8, 16))]
_R8 = ["al", "cl", "dl", "bl", "spl", "bpl", "sil", "dil", *(f"r{n}b" for n in range(8, 16))]
_REGISTERS = {name: (number, size) for size, names in ((8, _R64), (4, _R32), (2, _R16), (1, _R8)) for number, name in enumerate(names)}
_SIZES = {"byte": 1, "word": 2, "dword": 4, "qword": 8}
_ALU = {name: number for number, name in enumerate(["add", "or", "adc", "sbb", "and", "sub", "xor", "cmp"])}
_UNARY = {"not": 2, "neg": 3, "mul": 4, "imul": 5, "div": 6, "idiv": 7}
_SHIFTS = {"rol": 0, "ror": 1, "shl": 4, "shr": 5, "sar": 7}
_CONDITIONS = {name: number for number, name in enumerate(["o", "no", "b", "ae", "e", "ne", "be", "a", "s", "ns", "p", "np", "l", "ge", "le", "g"])}
_FIXED = {"ret": "c3", "nop": "90", "leave": "c9", "cwde": "98", "cdqe": "48 98", "cdq": "99", "cqo": "48 99", "clc": "f8", "stc": "f9", "cmc": "f5", "nop2": "66 90"}


@dataclass(frozen=True)
class _Reg:
    number: int
    size: int


@dataclass(frozen=True)
class _Mem:
    size: int
    base: int | None = None
    index: int | None = None
    scale: int = 1
    disp: int = 0
    symbol: str | None = None


@dataclass(frozen=True)
class Line:
    """One assembled instruction. ``text`` is what a disassembler prints, except that symbols keep their names."""

    offset: int
    code: bytes
    text: str
    comment: str
    symbol: str | None = None


class AssemblyError(ValueError):
    pass


def _operand(text: str):
    text = text.strip()
    if text in _REGISTERS:
        return _Reg(*_REGISTERS[text])
    if re.fullmatch(r"-?(?:0x[0-9a-f]+|\d+)", text):
        return int(text, 0)
    if match := re.fullmatch(r"(?:(byte|word|dword|qword) ptr )?\[(.+)\]", text):
        size, base, index, scale, disp, symbol = _SIZES.get(match[1] or "", 0), None, None, 1, 0, None
        parts = re.findall(r"([+-]?)\s*([\w.$@?*]+)", match[2])
        for sign, part in parts:
            name, _, factor = part.partition("*")
            if part == "rip":
                continue
            if re.fullmatch(r"0x[0-9a-f]+|\d+", part):
                disp += -int(part, 0) if sign == "-" else int(part, 0)
            elif name in _R64 and factor:
                index, scale = _R64.index(name), int(factor)
            elif part in _R64 and base is None:
                base = _R64.index(part)
            elif part in _R64 and index is None:
                index = _R64.index(part)
            elif part not in _REGISTERS and symbol is None and parts[0][1] == "rip":
                symbol = part
            else:
                raise AssemblyError(f"cannot use {part} in {text}")
        if index == 4 or scale not in (1, 2, 4, 8) or ("rip" in match[2] and symbol is None):
            raise AssemblyError(f"address {text} cannot be encoded")
        return _Mem(size, base, index, scale, disp, symbol)
    if re.fullmatch(r"[.\w$@?]+", text):
        return text
    raise AssemblyError(f"unknown operand {text}")


def _fits(value: int, size: int) -> bool:
    return -(1 << (8 * size - 1)) <= value < 1 << (8 * size - 1)


def _little(value: int, size: int) -> bytes:
    return (value & ((1 << (8 * size)) - 1)).to_bytes(size, "little")


def _signed(value: int, size: int) -> int:
    """An immediate as the processor reads it, so 0xfffffff0 with a 32-bit operand is -16 and takes one byte."""
    if not -(1 << (8 * size - 1)) <= value < 1 << (8 * size):
        raise AssemblyError(f"{value:#x} does not fit in {size} bytes")
    return value - (1 << (8 * size)) if value >= 1 << (8 * size - 1) else value


def _emit(opcode: str, reg, rm, *, size: int, imm: bytes = b"", wide: bool = True) -> tuple[bytes, int | None]:
    """Prefixes, opcode, ModRM, SIB, displacement and immediate. Also returns where a symbol's displacement starts."""
    code, number = bytes.fromhex(opcode), reg.number if isinstance(reg, _Reg) else reg
    rex, tail, fixup = 0x48 if size == 8 and wide else 0, b"", None
    # sil, dil, spl and bpl exist only with a REX prefix; without one the same numbers mean dh, bh, ah and ch.
    if any(isinstance(item, _Reg) and item.size == 1 and 4 <= item.number < 8 for item in (reg, rm)):
        rex |= 0x40
    if number >= 8:
        rex |= 0x44
    if isinstance(rm, _Reg):
        rex |= 0x41 if rm.number >= 8 else 0
        tail = bytes([0xC0 | (number & 7) << 3 | rm.number & 7])
    elif rm.symbol is not None:
        tail, fixup = bytes([(number & 7) << 3 | 5]) + bytes(4), 1
    else:
        base, index = rm.base, rm.index
        rex |= (0x41 if (base or 0) >= 8 else 0) | (0x42 if (index or 0) >= 8 else 0)
        mode = 0 if base is None or (rm.disp == 0 and base & 7 != 5) else 1 if _fits(rm.disp, 1) else 2
        disp = _little(rm.disp, 4) if base is None or mode == 2 else _little(rm.disp, 1) if mode == 1 else b""
        if base is not None and index is None and base & 7 != 4:
            tail = bytes([mode << 6 | (number & 7) << 3 | base & 7]) + disp
        else:
            sib = {1: 0, 2: 1, 4: 2, 8: 3}[rm.scale] << 6 | (4 if index is None else index & 7) << 3 | (5 if base is None else base & 7)
            tail = bytes([mode << 6 | (number & 7) << 3 | 4, sib]) + disp
    head = (b"\x66" if size == 2 else b"") + (bytes([rex]) if rex else b"") + code
    return head + tail + imm, None if fixup is None else len(head) + fixup


def _encode(name: str, ops: list) -> tuple[bytes, int | None]:
    """Encodes one instruction without a label operand, choosing the same forms as common compilers."""
    kinds = "".join("r" if isinstance(op, _Reg) else "m" if isinstance(op, _Mem) else "i" for op in ops)
    if name in _FIXED and not ops:
        return bytes.fromhex(_FIXED[name]), None
    size = next((op.size for op in ops if isinstance(op, (_Reg, _Mem)) and op.size), 0)
    if name == "lea" and kinds == "rm":
        return _emit("8d", ops[0], ops[1], size=ops[0].size)
    if not size:
        raise AssemblyError("an operand size is missing (byte ptr, dword ptr, ...)")
    byte = size == 1
    if name in ("movzx", "movsx") and kinds in ("rr", "rm") and ops[1].size in (1, 2) and ops[0].size > ops[1].size:
        return _emit({"movzx": "0f b6", "movsx": "0f be"}[name] if ops[1].size == 1 else {"movzx": "0f b7", "movsx": "0f bf"}[name], ops[0], ops[1], size=ops[0].size)
    if name == "movsxd" and kinds in ("rr", "rm") and (ops[0].size, ops[1].size) == (8, 4):
        return _emit("63", ops[0], ops[1], size=8)
    if name[:3] == "set" and name[3:] in _CONDITIONS and kinds in ("r", "m") and byte:
        return _emit(f"0f {0x90 + _CONDITIONS[name[3:]]:02x}", 0, ops[0], size=1)
    if name in _SHIFTS and kinds in ("ri", "mi", "rr", "mr"):
        if kinds[1] == "r":
            if ops[1] != _Reg(1, 1):
                raise AssemblyError("a shift count is a number or cl")
            return _emit("d2" if byte else "d3", _SHIFTS[name], ops[0], size=size)
        if ops[1] == 1:
            return _emit("d0" if byte else "d1", _SHIFTS[name], ops[0], size=size)
        return _emit("c0" if byte else "c1", _SHIFTS[name], ops[0], size=size, imm=_little(ops[1], 1))
    if any(isinstance(op, (_Reg, _Mem)) and op.size not in (0, size) for op in ops):
        raise AssemblyError("operand sizes differ")
    if name[:4] == "cmov" and name[4:] in _CONDITIONS and kinds in ("rr", "rm") and not byte:
        return _emit(f"0f {0x40 + _CONDITIONS[name[4:]]:02x}", ops[0], ops[1], size=size)
    if name == "movabs" and kinds == "ri" and size == 8:
        return bytes([0x49 if ops[0].number >= 8 else 0x48, 0xB8 | ops[0].number & 7]) + _little(ops[1], 8), None
    if name == "mov":
        if kinds in ("rr", "mr"):
            return _emit("88" if byte else "89", ops[1], ops[0], size=size)
        if kinds == "rm":
            return _emit("8a" if byte else "8b", ops[0], ops[1], size=size)
        if kinds == "ri" and size != 8:
            head = (b"\x66" if size == 2 else b"") + (b"\x41" if ops[0].number >= 8 else b"\x40" if byte and ops[0].number >= 4 else b"")
            return head + bytes([(0xB0 if byte else 0xB8) | ops[0].number & 7]) + _little(_signed(ops[1], size), size), None
        if kinds in ("ri", "mi"):
            value = _signed(ops[1], size)
            if not _fits(value, 4):
                raise AssemblyError("use movabs for a 64-bit constant")
            return _emit("c6" if byte else "c7", 0, ops[0], size=size, imm=_little(value, min(size, 4)))
    if name in _ALU:
        group = _ALU[name]
        if kinds in ("rr", "mr"):
            return _emit(f"{group * 8 + (0 if byte else 1):02x}", ops[1], ops[0], size=size)
        if kinds == "rm":
            return _emit(f"{group * 8 + (2 if byte else 3):02x}", ops[0], ops[1], size=size)
        if kinds in ("ri", "mi"):
            value = _signed(ops[1], size)
            if not _fits(value, 4):
                raise AssemblyError("the constant needs a register")
            short = kinds == "ri" and ops[0].number == 0
            if byte:
                return (bytes([group * 8 + 4]) + _little(value, 1), None) if short else _emit("80", group, ops[0], size=1, imm=_little(value, 1))
            if _fits(value, 1):
                return _emit("83", group, ops[0], size=size, imm=_little(value, 1))
            if short:
                return (b"\x66" if size == 2 else b"\x48" if size == 8 else b"") + bytes([group * 8 + 5]) + _little(value, min(size, 4)), None
            return _emit("81", group, ops[0], size=size, imm=_little(value, min(size, 4)))
    if name == "test":
        if kinds in ("rr", "mr"):
            return _emit("84" if byte else "85", ops[1], ops[0], size=size)
        if kinds in ("ri", "mi"):
            value = _little(_signed(ops[1], size), min(size, 4))
            if kinds == "ri" and ops[0].number == 0:
                return (b"\x66" if size == 2 else b"\x48" if size == 8 else b"") + (b"\xa8" if byte else b"\xa9") + value, None
            return _emit("f6" if byte else "f7", 0, ops[0], size=size, imm=value)
    if name in ("inc", "dec") and kinds in ("r", "m"):
        return _emit("fe" if byte else "ff", 0 if name == "inc" else 1, ops[0], size=size)
    if name in _UNARY and kinds in ("r", "m"):
        return _emit("f6" if byte else "f7", _UNARY[name], ops[0], size=size)
    if name == "imul" and kinds in ("rr", "rm") and not byte:
        return _emit("0f af", ops[0], ops[1], size=size)
    if name == "imul" and kinds in ("rri", "rmi") and not byte:
        value = _signed(ops[2], size)
        return _emit("6b" if _fits(value, 1) else "69", ops[0], ops[1], size=size, imm=_little(value, 1 if _fits(value, 1) else min(size, 4)))
    if name == "xchg" and kinds in ("rr", "mr") and not (kinds == "rr" and 0 in (ops[0].number, ops[1].number)):
        return _emit("86" if byte else "87", ops[1], ops[0], size=size)
    if name == "bswap" and kinds == "r" and size in (4, 8):
        return _emit("0f", 0, ops[0], size=size)[0][:-1] + bytes([0xC8 | ops[0].number & 7]), None
    if name in ("push", "pop") and kinds == "r" and size == 8:
        return (b"\x41" if ops[0].number >= 8 else b"") + bytes([(0x50 if name == "push" else 0x58) | ops[0].number & 7]), None
    raise AssemblyError(f"{name} with these operands is not supported")


class Function:
    """A teaching function: Intel-syntax source, one instruction per line, with a comment after ``;`` and labels ending in ``:``.

    Write operands the way capstone prints them (``byte ptr [rdx + rax]``, ``0x5a``), so that the listing in a lesson, this
    source and a real disassembler show the same text. ``[rip + name]`` reads a ``Blob`` or a section; ``call name`` calls
    another teaching function. ``nop2`` is the two-byte nop that compilers use to align a loop.
    """

    def __init__(self, name: str, source: str, *, summary: str = ""):
        self.name, self.source, self.summary = name, source, summary
        self.code, self.lines, self.fixups = self._assemble()

    def _assemble(self) -> tuple[bytes, list[Line], list[tuple[int, int, str, int]]]:
        items, labels = [], {}
        for number, raw in enumerate(self.source.splitlines(), 1):
            text, _, comment = (part.strip() for part in raw.partition(";"))
            if not text:
                continue
            if text.endswith(":"):
                if text[:-1] in labels:
                    raise AssemblyError(f"{self.name}: label {text} is defined twice")
                labels[text[:-1]] = len(items)
                continue
            mnemonic, _, rest = text.partition(" ")
            try:
                operands = [_operand(part) for part in rest.split(",")] if rest else []
                branch = mnemonic in ("jmp", "call") or (mnemonic[0] == "j" and mnemonic[1:] in _CONDITIONS)
                if branch and not (len(operands) == 1 and isinstance(operands[0], str)):
                    raise AssemblyError(f"{mnemonic} takes a label; calls and jumps through a register or memory are not available")
                if not branch and any(isinstance(op, str) for op in operands):
                    raise AssemblyError(f"unknown operand in {text}")
                items.append((mnemonic, operands[0], None, text, comment) if branch else (mnemonic, None, _encode(mnemonic, operands) + (operands,), text, comment))
            except AssemblyError as error:
                raise AssemblyError(f"{self.name}, line {number}: {error}") from None
        # Branches start short and grow until every distance fits, as an assembler does.
        near = [False] * len(items)
        while True:
            offsets, at = [], 0
            for index, (mnemonic, target, encoded, _, _) in enumerate(items):
                offsets.append(at)
                at += len(encoded[0]) if encoded else 5 if mnemonic == "call" or (near[index] and mnemonic == "jmp") else 6 if near[index] else 2
            offsets.append(at)
            grown = False
            for index, (mnemonic, target, encoded, _, _) in enumerate(items):
                if encoded or mnemonic == "call" or near[index]:
                    continue
                if target not in labels:
                    raise AssemblyError(f"{self.name}: no label {target}")
                if not _fits(offsets[labels[target]] - offsets[index + 1], 1):
                    near[index] = grown = True
            if not grown:
                break
        code, lines, fixups = b"", [], []
        for index, (mnemonic, target, encoded, text, comment) in enumerate(items):
            end, symbol = offsets[index + 1], None
            if encoded:
                data, position, operands = encoded
                if position is not None:
                    memory = next(op for op in operands if isinstance(op, _Mem))
                    symbol = memory.symbol
                    fixups.append((offsets[index] + position, end, symbol, memory.disp))
            elif target in labels:
                symbol, distance = target, offsets[labels[target]] - end
                head = b"\xe8" if mnemonic == "call" else (b"\xe9" if mnemonic == "jmp" else bytes([0x0F, 0x80 + _CONDITIONS[mnemonic[1:]]])) if near[index] else bytes([0xEB if mnemonic == "jmp" else 0x70 + _CONDITIONS[mnemonic[1:]]])
                data = head + _little(distance, 4 if near[index] or mnemonic == "call" else 1)
            else:
                symbol, data = target, b"\xe8" + bytes(4)
                fixups.append((offsets[index] + 1, end, target, 0))
            code += data
            lines.append(Line(offsets[index], data, "nop" if text == "nop2" else text, comment, symbol))
        self.labels = {name: offsets[index] for name, index in labels.items()}
        return code, lines, fixups


ENTRY_RETURN = Function("entry", "xor eax, eax  ; status 0\nret           ; back to the loader: the program ends here", summary="Returns immediately.")
ENTRY_DLL = Function("DllMain", "mov eax, 1  ; TRUE: the library accepts being loaded\nret         ; nothing else happens", summary="Returns TRUE immediately.")
# The assembler has no syscall instruction, so the only system call in any generated file is this fixed exit.
ENTRY_EXIT = bytes.fromhex("b8 3c 00 00 00"  # mov eax, 0x3c   ; Linux x86-64 system call 60: exit
                           "31 ff"  # xor edi, edi    ; status 0
                           "0f 05")  # syscall         ; the process ends here


# -- teaching functions ------------------------------------------------------------------------------
# Small pure computations: they read their arguments and constants, compute, and return. `abi` picks the argument registers
# of the Windows x64 or the Linux (System V) calling convention.

_ARGUMENTS = {"windows": ["rcx", "rdx", "r8", "r9"], "sysv": ["rdi", "rsi", "rdx", "rcx"]}


def _narrow(register: str, size: int) -> str:
    """The 4, 2 or 1 byte part of a 64-bit register: rdx, 4 gives edx."""
    return {4: _R32, 2: _R16, 1: _R8}[size][_R64.index(register)]


def _number(value: int) -> str:
    """Numbers as capstone prints them: decimal below ten, hexadecimal from there."""
    return f"{value:#x}" if value > 9 else str(value)


def xor_decoder(name: str = "decode_bytes", *, abi: str = "windows") -> Function:
    """``name(out, in, length, key)``: undoes a one-byte XOR and returns the number of bytes."""
    out, source, length, key = _ARGUMENTS[abi]
    return Function(name, f"""
        xor eax, eax                             ; index = 0
        test {_narrow(length, 4)}, {_narrow(length, 4)}   ; is there anything to decode?
        je done
    next:
        movzx r10d, byte ptr [{source} + rax]    ; read one encoded byte
        xor r10b, {_narrow(key, 1)}              ; undo the XOR with the key
        mov byte ptr [{out} + rax], r10b         ; store the decoded byte
        inc eax                                  ; next index
        cmp eax, {_narrow(length, 4)}            ; all bytes done?
        jb next
    done:
        ret                                      ; eax is the number of decoded bytes
    """, summary="Undoes a one-byte XOR over a buffer.")


def fixed_xor(name: str, data: str, *, length: int, key: int, abi: str = "windows") -> Function:
    """``name(out)``: decodes the block ``data`` with a one-byte key that stands in the code itself."""
    out = _ARGUMENTS[abi][0]
    return Function(name, f"""
        lea rdx, [rip + {data}]                  ; address of the encoded block
        xor eax, eax                             ; index = 0
    next:
        mov r10b, byte ptr [rdx + rax]           ; read one encoded byte
        xor r10b, {_number(key)}                 ; undo the XOR with the constant key
        mov byte ptr [{out} + rax], r10b         ; store the decoded byte
        inc rax                                  ; next index
        cmp rax, {_number(length)}               ; end of the block?
        jne next
        mov byte ptr [{out} + rax], 0            ; end the text with a zero byte
        ret                                      ; rax is the length of the text
    """, summary="Decodes a block with a one-byte key from the code.")


def config_decoder(name: str, data: str, key: str, *, length: int, key_length: int, abi: str = "windows") -> Function:
    """``name(out)``: decodes the block ``data`` with the repeating key ``key``, whose length is a power of two."""
    if key_length not in (2, 4, 8, 16):
        raise ValueError("the key length is 2, 4, 8 or 16, because the code repeats the key with a bit mask")
    out = _ARGUMENTS[abi][0]
    return Function(name, f"""
        lea r8, [rip + {data}]                   ; address of the encoded block
        lea r9, [rip + {key}]                    ; address of the key
        xor eax, eax                             ; index = 0
    next:
        mov r10d, eax                            ; position in the key ...
        and r10d, {_number(key_length - 1)}      ; ... starts again after the key length
        movzx r11d, byte ptr [r8 + rax]          ; read one encoded byte
        xor r11b, byte ptr [r9 + r10]            ; undo the XOR with one byte of the key
        mov byte ptr [{out} + rax], r11b         ; store the decoded byte
        inc eax                                  ; next index
        cmp eax, {_number(length)}               ; end of the block?
        jb next
        mov byte ptr [{out} + rax], 0            ; end the text with a zero byte
        ret                                      ; eax is the length of the text
    """, summary="Decodes a block with a repeating XOR key.")


def checksum(name: str = "checksum", *, abi: str = "windows") -> Function:
    """``name(data, length)``: hash = hash * 33 + byte, starting at 5381 (the djb2 string hash)."""
    data, length = _ARGUMENTS[abi][:2]
    return Function(name, f"""
        mov eax, 0x1505                          ; hash = 5381
        test {_narrow(length, 4)}, {_narrow(length, 4)}   ; empty input?
        je done
        xor r9d, r9d                             ; index = 0
    next:
        movzx r10d, byte ptr [{data} + r9]       ; read one byte
        mov r11d, eax                            ; hash * 33 is hash * 32 + hash
        shl eax, 5
        add eax, r11d
        add eax, r10d                            ; add the byte
        inc r9d                                  ; next index
        cmp r9d, {_narrow(length, 4)}            ; end of the input?
        jb next
    done:
        ret                                      ; eax is the hash
    """, summary="Multiplies and adds every byte into a 32-bit hash.")


def check_block(name: str = "check_block", *, start: int = 7, abi: str = "windows") -> Function:
    """``name(data, length, expected)``: sum = sum * 31 + byte from ``start``; returns 1 when the sum is ``expected``, otherwise 0.

    The function that DF-305 explains, byte for byte as in its listing (Windows, start 7). DF-404 compares it with start 11.
    """
    data, length, expected = _ARGUMENTS[abi][:3]
    total, expected = _narrow(length, 4), _narrow(expected, 4)
    return Function(name, f"""
        test {total}, {total}                    ; is there any input?
        je empty
        mov eax, {total}                         ; the length moves to rax, because its register gets the sum
        mov {total}, {_number(start)}            ; start value of the sum
        xor r9d, r9d                             ; position = 0
        nop2                                     ; the loop begins at a multiple of 16
    next:
        mov r10d, {total}                        ; sum * 31 is sum * 32 - sum
        shl r10d, 5
        sub r10d, {total}
        movzx {total}, byte ptr [{data} + r9]    ; read one byte
        add {total}, r10d                        ; the new sum
        inc r9                                   ; next position
        cmp rax, r9                              ; end of the input?
        jne next
        jmp decide
    empty:
        mov {total}, {_number(start)}            ; without input the sum stays at its start value
    decide:
        xor eax, eax
        cmp {total}, {expected}                  ; is it the expected sum?
        sete al
        ret                                      ; eax is 1 or 0
    """, summary="Calculates a sum over a buffer and compares it with an expected value.")


def compare(name: str, expected: str, *, length: int, abi: str = "windows") -> Function:
    """``name(data)``: returns 1 when ``length`` bytes equal the block ``expected``, otherwise 0. It always reads every byte."""
    data = _ARGUMENTS[abi][0]
    return Function(name, f"""
        lea r8, [rip + {expected}]               ; address of the expected value
        xor r9d, r9d                             ; index = 0
        xor eax, eax                             ; no difference seen yet
    next:
        mov r10b, byte ptr [{data} + r9]         ; one byte of the input
        xor r10b, byte ptr [r8 + r9]             ; zero when both bytes are equal
        or al, r10b                              ; remember any difference
        inc r9                                   ; next index
        cmp r9, {_number(length)}                ; all bytes compared?
        jne next
        test al, al                              ; was there a difference?
        sete al                                  ; 1 when there was none
        movzx eax, al
        ret                                      ; eax is 1 for equal, 0 for different
    """, summary="Compares a buffer with an expected value.")


def sum_to(name: str = "sum_to", *, abi: str = "windows") -> Function:
    """``name(n)``: adds 1 + 2 + ... + n in a loop."""
    count = _narrow(_ARGUMENTS[abi][0], 4)
    return Function(name, f"""
        xor eax, eax                             ; sum = 0
    next:
        test {count}, {count}                    ; anything left to add?
        je done
        add eax, {count}                         ; sum += n
        dec {count}                              ; n -= 1
        jmp next
    done:
        ret                                      ; eax is the sum
    """, summary="Adds the numbers from 1 to n.")


def classify(name: str = "classify", *, low: int = 10, high: int = 100, abi: str = "windows") -> Function:
    """``name(value)``: returns 0 below ``low``, 1 up to ``high`` and 2 above it. Signed comparisons."""
    value = _narrow(_ARGUMENTS[abi][0], 4)
    return Function(name, f"""
        cmp {value}, {_number(low)}              ; below the lower limit?
        jl small
        cmp {value}, {_number(high)}             ; above the upper limit?
        jg large
        mov eax, 1                               ; between the limits
        ret
    small:
        xor eax, eax                             ; 0: small
        ret
    large:
        mov eax, 2                               ; 2: large
        ret
    """, summary="Sorts a number into one of three classes.")


def check_tag(name: str, helper: str, *, expected: int) -> Function:
    """``name(data, length)``: calls ``helper`` (a ``checksum``) and compares its result with a constant. Shows a stack frame."""
    return Function(name, f"""
        push rbx                                 ; rbx belongs to the caller, so it is saved
        sub rsp, 0x20                            ; stack space for the called function
        mov ebx, {_number(expected)}             ; the expected checksum
        call {helper}                            ; the arguments are passed on unchanged
        cmp eax, ebx                             ; is it the expected value?
        sete al                                  ; 1 when equal
        movzx eax, al
        add rsp, 0x20                            ; give the stack space back
        pop rbx                                  ; restore the caller's rbx
        ret                                      ; eax is 1 or 0
    """, summary="Compares the checksum of a buffer with a constant.")


# -- images ------------------------------------------------------------------------------------------


@dataclass(frozen=True)
class Blob:
    """Named data in ``.rdata``, ``.data`` (or ``.rodata`` in ELF). Teaching functions read it as ``[rip + name]``."""

    name: str
    content: bytes
    section: str = ".rdata"
    align: int = 8


@dataclass(frozen=True)
class Section:
    """An extra section. ``flags``: r, w, x and d (discardable). An executable extra section takes ``noise`` only.

    The section name is a symbol too: ``[rip + .cfg]``. ``virtual_size`` larger than the content is zero-filled memory.
    """

    name: str
    content: bytes = b""
    flags: str = "r"
    virtual_size: int | None = None

    def __post_init__(self):
        if "x" in self.flags and not isinstance(self.content, Noise):
            raise ValueError(f"{self.name} is executable: use noise() for its content, or put functions in the code section")


@dataclass(frozen=True)
class Resource:
    """``type`` and ``name`` are numbers or text. Known types: ``RCDATA``, ``STRING``, ``VERSION``, ``MANIFEST``, ..."""

    type: int | str
    name: int | str
    data: bytes
    lang: int = 1033


@dataclass(frozen=True)
class Symbol:
    rva: int
    offset: int
    size: int


@dataclass(frozen=True)
class Program:
    """A finished file. ``symbols`` gives the place of every function, blob and section, for the answers of a case.
    ``static`` holds the header facts of a PE file in the words of a sandbox report."""

    data: bytes
    symbols: dict[str, Symbol]
    image_base: int
    functions: dict[str, Function] = field(default_factory=dict)
    static: dict = field(default_factory=dict)

    def va(self, name: str) -> int:
        return self.image_base + self.symbols[name].rva

    def listing(self, name: str) -> list[dict]:
        """The disassembly a tool shows for a teaching function, with the comments of its source."""
        out, start = [], self.symbols[name]
        for line in self.functions[name].lines:
            address, text = self.image_base + start.rva + line.offset, line.text
            if line.symbol is not None:
                local = self.functions[name].labels.get(line.symbol)
                if "[" in text:
                    distance = int.from_bytes(self.data[start.offset + line.offset:][:len(line.code)][_displacement_at(line):][:4], "little", signed=True)
                    text = re.sub(r"\[rip [^\]]+\]", f"[rip {'-' if distance < 0 else '+'} {_number(abs(distance))}]", text)
                else:
                    target = self.va(line.symbol) if local is None else self.image_base + start.rva + local
                    text = f"{text.split()[0]} {target:#x}"
            offset = start.offset + line.offset
            out.append({"address": f"{address:#x}", "rva": start.rva + line.offset, "offset": offset, "bytes": self.data[offset:offset + len(line.code)].hex(), "text": text, "comment": line.comment})
        return out


def _displacement_at(line: Line) -> int:
    """Where the rip-relative displacement starts: after ModRM, which has mode 0 and base 5."""
    prefix = 1 if 0x40 <= line.code[0] < 0x50 else 2 if line.code[0] == 0x66 and 0x40 <= line.code[1] < 0x50 else 1 if line.code[0] == 0x66 else 0
    return prefix + (2 if line.code[prefix] == 0x0F else 1) + 1


# Names seen mostly in tools that inject code into other processes or read their memory. A lesson can discuss them in text.
_REFUSED_IMPORTS = {
    "createremotethread", "createremotethreadex", "writeprocessmemory", "virtualallocex", "virtualprotectex", "queueuserapc", "setthreadcontext", "ntunmapviewofsection", "zwunmapviewofsection",
    "ntcreatethreadex", "rtlcreateuserthread", "ntwritevirtualmemory", "ntmapviewofsection", "setwindowshookexa", "setwindowshookexw", "minidumpwritedump", "lsaretrieveprivatedata", "samiretrieveprimarycredentials",
}


def _check_imports(libraries) -> None:
    for library, names in libraries:
        for name in names:
            if isinstance(name, str) and name.lower() in _REFUSED_IMPORTS:
                raise ValueError(f"{library}!{name} makes scanners quarantine a lesson file; describe it in the text instead")


def _aligned(value: int, step: int) -> int:
    return -(-value // step) * step


def _padded(data: bytes, step: int) -> bytes:
    return data + bytes(_aligned(len(data), step) - len(data))


class _Area:
    """One section, chunk by chunk. A chunk that holds addresses is a callback that runs once the layout is final."""

    def __init__(self, name: str, flags: str, virtual_size: int | None = None):
        self.name, self.flags, self.virtual_size, self.chunks, self.size = name, flags, virtual_size, {}, 0

    def add(self, name: str, content, size: int | None = None, align: int = 8) -> None:
        if name in self.chunks:
            raise ValueError(f"{name} is defined twice")
        start = _aligned(self.size, align)
        self.chunks[name] = (start, len(content) if size is None else size, content)
        self.size = start + self.chunks[name][1]

    def render(self, layout: "_Layout") -> bytes:
        out = bytearray(b"\xcc" * self.size if "c" in self.flags else self.size)
        for start, size, content in self.chunks.values():
            part = content(layout) if callable(content) else content
            assert len(part) == size, (self.name, size, len(part))
            out[start:start + size] = part
        return bytes(out)


class _Layout:
    """Addresses and file offsets of every chunk, once the sections have their places."""

    def __init__(self, base: int):
        self.base, self.symbols = base, {}

    def place(self, area: _Area, rva: int, offset: int) -> None:
        self.symbols.setdefault(area.name, Symbol(rva, offset, area.size))
        for name, (start, size, _) in area.chunks.items():
            if name in self.symbols:
                raise ValueError(f"{name} is defined twice")
            self.symbols[name] = Symbol(rva + start, offset + start, size)

    def rva(self, name: str) -> int:
        return self.symbols[name].rva


def _code_area(name: str, entry: Function | bytes, entry_name: str, functions) -> _Area:
    """The code section: the entry, then the teaching functions on 16-byte boundaries with int3 between them."""
    area = _Area(name, "rxc")
    area.add(entry_name, entry if isinstance(entry, bytes) else entry.code, align=16)
    for function in functions:
        def content(layout: _Layout, function=function) -> bytes:
            code, start = bytearray(function.code), layout.rva(function.name)
            for position, end, symbol, addend in function.fixups:
                target = layout.symbols.get(symbol)
                if target is None or symbol.startswith(_PRIVATE):
                    raise AssemblyError(f"{function.name}: nothing is called {symbol}")
                if code[position - 1] == 0xE8 and symbol not in names:
                    raise AssemblyError(f"{function.name}: {symbol} is not a teaching function")
                code[position:position + 4] = _little(target.rva + addend - start - end, 4)
            return bytes(code)
        area.add(function.name, content, size=len(function.code), align=16)
    names = {function.name for function in functions}
    return area


# Chunk names that teaching code may not use as a symbol: import tables and headers.
_PRIVATE = "%"


def _stamp(value: dt.datetime | int | None) -> int:
    return 0 if value is None else value & 0xFFFFFFFF if isinstance(value, int) else unix(value) & 0xFFFFFFFF


# -- PE ----------------------------------------------------------------------------------------------

_DOS_STUB = bytes.fromhex("0e 1f ba 0e 00 b4 09 cd 21 b8 01 4c cd 21") + b"This program cannot be run in DOS mode.\r\r\n$"
_PE_FLAGS = {"r": 0x40000000, "w": 0x80000000, "x": 0x20000000, "c": 0x20, "i": 0x40, "u": 0x80, "d": 0x02000000}
_SUBSYSTEMS = {"native": 1, "gui": 2, "console": 3}
_RESOURCE_TYPES = {"CURSOR": 1, "BITMAP": 2, "ICON": 3, "MENU": 4, "DIALOG": 5, "STRING": 6, "ACCELERATOR": 9, "RCDATA": 10, "MESSAGETABLE": 11, "GROUP_CURSOR": 12, "GROUP_ICON": 14, "VERSION": 16, "MANIFEST": 24}
FAKE_CERTIFICATE = b"VOLTQUEST TEACHING FILE. THIS IS PLAIN TEXT IN A CERTIFICATE TABLE, NOT A SIGNATURE. IT PROVES NOTHING. "


def _wide(text: str) -> bytes:
    return text.encode("utf-16-le")


def version_resource(strings: dict[str, str], *, lang: int = 1033, codepage: int = 1200) -> bytes:
    """VS_VERSIONINFO. ``FileVersion`` and ``ProductVersion`` also fill the binary part (their first four numbers)."""
    def node(key: str, value: bytes = b"", *, text: bool = True, children: list[bytes] | None = None) -> bytes:
        body = _padded(bytes(6) + _wide(key + "\0"), 4) + value
        for child in children or []:
            body = _padded(body, 4) + child
        return struct.pack("<HHH", len(body), len(value) // 2 if text else len(value), 1 if text else 0) + body[6:]

    def numbers(name: str) -> tuple[int, int]:
        a, b, c, d = ([int(part) for part in re.findall(r"\d+", strings.get(name, ""))[:4]] + [0] * 4)[:4]
        return a << 16 | b, c << 16 | d

    fixed = struct.pack("<13I", 0xFEEF04BD, 0x10000, *numbers("FileVersion"), *numbers("ProductVersion"), 0x3F, 0, 0x40004, 1, 0, 0, 0)
    table = node(f"{lang:04x}{codepage:04x}", children=[node(key, _wide(value + "\0")) for key, value in strings.items()])
    return node("VS_VERSION_INFO", fixed, text=False, children=[node("StringFileInfo", children=[table]), node("VarFileInfo", children=[node("Translation", struct.pack("<HH", lang, codepage), text=False)])])


def _resource_section(area: _Area, resources: list[Resource], stamp: int) -> None:
    tree: dict = {}
    for item in resources:
        kind = _RESOURCE_TYPES.get(item.type, item.type) if isinstance(item.type, str) else item.type
        tree.setdefault(kind, {}).setdefault(item.name, {})[item.lang] = item.data
    # Names come before numbers, each group in ascending order: the loader searches the entries with a binary search.
    ordered = lambda level: sorted(level.items(), key=lambda pair: (isinstance(pair[0], int), pair[0]))  # noqa: E731
    directories, leaves, names = [], [], []

    def walk(level: dict, depth: int) -> int:
        index = len(directories)
        directories.append([])
        for key, value in ordered(level):
            if isinstance(key, str) and key not in names:
                names.append(key)
            directories[index].append((key, ("dir", walk(value, depth + 1)) if depth < 2 else ("leaf", len(leaves))))
            if depth == 2:
                leaves.append(value)
        return index

    walk(tree, 0)
    starts, at = [], 0
    for entries in directories:
        starts.append(at)
        at += 16 + 8 * len(entries)
    leaf_at, name_at = at, {}
    at += 16 * len(leaves)
    for name in names:
        name_at[name] = at
        at += 2 + 2 * len(name)
    data_at = []
    for data in leaves:
        at = _aligned(at, 8)
        data_at.append(at)
        at += len(data)

    def content(layout: _Layout) -> bytes:
        out, base = bytearray(at), layout.rva(area.name)
        for start, entries in zip(starts, directories):
            named = sum(isinstance(key, str) for key, _ in entries)
            struct.pack_into("<IIHHHH", out, start, 0, stamp, 0, 0, named, len(entries) - named)
            for row, (key, (kind, index)) in enumerate(entries):
                struct.pack_into("<II", out, start + 16 + 8 * row, 0x80000000 | name_at[key] if isinstance(key, str) else key, 0x80000000 | starts[index] if kind == "dir" else leaf_at + 16 * index)
        for index, data in enumerate(leaves):
            struct.pack_into("<IIII", out, leaf_at + 16 * index, base + data_at[index], len(data), 0, 0)
            out[data_at[index]:data_at[index] + len(data)] = data
        for name, start in name_at.items():
            out[start:start + 2 + 2 * len(name)] = struct.pack("<H", len(name)) + _wide(name)
        return bytes(out)

    area.add("%resources", content, size=at)


def _rich_header(entries: list[tuple[int, int, int]], dos: bytes) -> bytes:
    """The linker's undocumented tool list: (product id, build, count) per entry, masked with a checksum of the DOS stub and the list."""
    rotate = lambda value, count: (value << count % 32 | value >> (32 - count % 32) % 32) & 0xFFFFFFFF if count % 32 else value  # noqa: E731
    key = len(dos)
    for index, value in enumerate(dos):
        if not 0x3C <= index < 0x40:
            key += rotate(value, index)
    for product, build, count in entries:
        key += rotate(product << 16 | build, count)
    key &= 0xFFFFFFFF
    words = [0x536E6144, 0, 0, 0, *(word for product, build, count in entries for word in (product << 16 | build, count))]
    return _padded(b"".join(struct.pack("<I", word ^ key) for word in words) + b"Rich" + struct.pack("<I", key), 16)


def pe_checksum(data: bytes, field_offset: int) -> int:
    """The optional header's CheckSum: a folded 16-bit sum over the file without the field itself, plus the file size."""
    total = 0
    padded = _padded(data, 4)
    for index in range(0, len(padded), 4):
        if index != field_offset:
            total += int.from_bytes(padded[index:index + 4], "little")
            total = (total & 0xFFFFFFFF) + (total >> 32)
    total = (total & 0xFFFF) + (total >> 16)
    total += total >> 16
    return (total & 0xFFFF) + len(data)


def pe(functions=(), *, timestamp: dt.datetime | int | None, bits: int = 64, dll: bool = False, subsystem: str = "console", data=(), sections=(), imports=(), delay_imports=(), bound: dict[str, dt.datetime | int] | None = None,
       exports=(), export_name: str = "library.dll", ordinal_base: int = 1, pdb: str = "", pdb_guid: str = "", pdb_age: int = 1, repro: bool = False, version: dict[str, str] | None = None, manifest: str = "", resources=(),
       rich=(), overlay: bytes = b"", fake_certificate: str = "", export_time=None, debug_time=None, resource_time=None, linker: tuple[int, int] = (14, 40), os_version: tuple[int, int] = (6, 0), image_base: int | None = None, leaf_entries: bool = True) -> Program:
    """A PE32+ (or PE32) file that returns at once when it is started.

    - ``functions``: teaching functions (64-bit files only); ``data``: ``Blob`` items; ``sections``: extra ``Section`` items.
    - ``imports`` and ``delay_imports``: ``[("KERNEL32.dll", ["CreateFileW", 17]), ...]``; a number is an import by ordinal.
      ``bound``: library name to time stamp, which fills the bound import table.
    - ``exports``: ``[("Name", "function"), (None, "function"), ("Old", "OTHER.New")]``: named, ordinal only, forwarded.
    - ``timestamp``: the link time in the COFF header. ``export_time`` and ``debug_time`` default to it, ``resource_time`` to 0;
      set them to show a header that was changed afterwards. ``repro=True`` marks a reproducible build: every stamp is then
      part of a content hash and not a time.
    - ``pdb``: path of the debug database; ``version``: strings of the version resource; ``manifest``: XML text.
    - ``rich``: ``[(product id, build, count), ...]``; ``overlay``: bytes after the last section; ``fake_certificate``: a note
      that is stored in the certificate table behind a text saying that this is not a signature.
    - ``leaf_entries``: compilers write no function table entry for a function without a stack frame. Here every function has one
      by default, so that disassemblers find it without a name. ``False`` gives the table that a compiler would write.
    """
    _check_imports(imports)
    _check_imports(delay_imports)
    arguments = dict(locals())
    arguments.pop("repro")
    if repro:
        first = _pe(**arguments | {"timestamp": 0, "export_time": None, "debug_time": None}, digest=bytes(32))
        digest = hashlib.sha256(first.data).digest()
        return _pe(**arguments | {"timestamp": int.from_bytes(digest[:4], "little"), "export_time": None, "debug_time": None}, digest=digest)
    return _pe(**arguments, digest=None)


def _pe(functions, *, timestamp, bits, dll, subsystem, data, sections, imports, delay_imports, bound, exports, export_name, ordinal_base, pdb, pdb_guid, pdb_age, version, manifest, resources, rich, overlay, fake_certificate, export_time, debug_time, resource_time, linker, os_version, image_base, leaf_entries, digest) -> Program:
    functions, wide = list(functions), bits == 64
    if functions and not wide:
        raise ValueError("teaching functions are x86-64 code; a 32-bit file holds only its entry point")
    base = image_base if image_base is not None else (0x180000000 if dll else 0x140000000) if wide else (0x10000000 if dll else 0x400000)
    word, stamp = bits // 8, _stamp(timestamp)
    pointer = lambda value: value.to_bytes(word, "little")  # noqa: E731
    bound = {name.lower(): _stamp(value) for name, value in (bound or {}).items()}
    entry, entry_name = (ENTRY_DLL, "DllMain") if dll else (ENTRY_RETURN, "entry")
    text = _code_area(".text", entry, entry_name, functions)
    rdata, rwdata = _Area(".rdata", "ri"), _Area(".data", "rwi")
    pdata, rsrc, reloc = _Area(".pdata", "ri"), _Area(".rsrc", "ri"), _Area(".reloc", "rid")
    extra = [_Area(item.name, item.flags + ("i" if item.content else "u"), item.virtual_size) for item in sections]
    directories: dict[int, tuple[str, int]] = {}
    relocated: list[tuple[str, int]] = []

    # Import address table first, as Microsoft's linker does. Unbound entries equal the lookup table until the loader fills them.
    def thunk(layout: _Layout, prefix: str, name) -> int:
        return 1 << (bits - 1) | name if isinstance(name, int) else layout.rva(f"%hint:{prefix}:{name}")

    if imports:
        def address_table(layout: _Layout) -> bytes:
            out, slot = b"", 0
            for library, names in imports:
                for name in names:
                    # A bound table holds the addresses that were true when it was bound; these are invented.
                    out, slot = out + pointer((0x7FF800000000 if wide else 0x70000000) + 0x1000 + slot * 0x40 if library.lower() in bound else thunk(layout, library, name)), slot + 1
                out += pointer(0)
            return out
        size = word * sum(len(names) + 1 for _, names in imports)
        rdata.add("%iat", address_table, size=size)
        directories[12] = ("%iat", size)
    for library, names in delay_imports:
        rwdata.add(f"%delay-handle:{library}", bytes(word))
        # A real program points these entries at small loader stubs. Here each one points at the empty entry function.
        rwdata.add(f"%delay-iat:{library}", lambda layout, names=names: pointer(base + layout.rva(entry_name)) * len(names) + pointer(0), size=word * (len(names) + 1))
        relocated += [(f"%delay-iat:{library}", word * index) for index in range(len(names))]
    for blob in data:
        area = {".rdata": rdata, ".data": rwdata}.get(blob.section)
        if area is None:
            raise ValueError(f"{blob.name}: a blob goes to .rdata or .data; use Section for {blob.section}")
        area.add(blob.name, blob.content, align=blob.align)
    for area, item in zip(extra, sections):
        area.add(f"%{item.name}", item.content)

    debug: list[tuple[int, bytes]] = []
    if pdb:
        guid = pdb_guid.replace("-", "") or hashlib.sha256(f"{pdb}:{stamp}".encode()).hexdigest()[:32]
        raw = bytes.fromhex(guid)
        debug.append((2, b"RSDS" + raw[3::-1] + raw[5:3:-1] + raw[7:5:-1] + raw[8:] + struct.pack("<I", pdb_age) + pdb.encode() + b"\0"))
    if digest is not None:
        debug.append((16, struct.pack("<I", 32) + digest))
    if debug:
        when = stamp if debug_time is None else _stamp(debug_time)
        rdata.add("%debug", lambda layout: b"".join(struct.pack("<IIHHIIII", 0, when, 0, 0, kind, len(raw), layout.rva(f"%debug:{index}"), layout.symbols[f"%debug:{index}"].offset) for index, (kind, raw) in enumerate(debug)), size=28 * len(debug), align=4)
        for index, (_, raw) in enumerate(debug):
            rdata.add(f"%debug:{index}", raw, align=4)
        directories[6] = ("%debug", 28 * len(debug))
    if wide:
        # Functions that move the stack pointer need unwind data; all others share the empty record. Its third byte counts the steps.
        unwind = {name: info for name, info in ((entry_name, _unwind_info(entry)), *((function.name, _unwind_info(function)) for function in functions)) if leaf_entries or info[2]}
        for content in sorted(set(unwind.values())):
            rdata.add(f"%unwind:{content.hex()}", content, align=4)
    if wide and unwind:
        pdata.add("%exceptions", lambda layout: b"".join(struct.pack("<III", layout.rva(name), layout.rva(name) + layout.symbols[name].size, layout.rva(f"%unwind:{content.hex()}")) for name, content in sorted(unwind.items(), key=lambda pair: layout.rva(pair[0]))), size=12 * len(unwind), align=4)
        directories[3] = ("%exceptions", 12 * len(unwind))
    if exports:
        size = _export_table(rdata, list(exports), export_name, ordinal_base, stamp if export_time is None else _stamp(export_time))
        directories[0] = ("%exports", size)
    if delay_imports:
        rdata.add("%delay", lambda layout: b"".join(struct.pack("<8I", 1, layout.rva(f"%delay-name:{library}"), layout.rva(f"%delay-handle:{library}"), layout.rva(f"%delay-iat:{library}"), layout.rva(f"%delay-names:{library}"), 0, 0, 0) for library, _ in delay_imports) + bytes(32), size=32 * (len(delay_imports) + 1), align=4)
        directories[13] = ("%delay", 32 * (len(delay_imports) + 1))
        _name_tables(rdata, delay_imports, word, pointer, thunk, "delay")
    if imports:
        rdata.add("%imports", lambda layout: b"".join(struct.pack("<5I", layout.rva(f"%import-names:{library}"), 0xFFFFFFFF if library.lower() in bound else 0, 0xFFFFFFFF if library.lower() in bound else 0, layout.rva(f"%import-name:{library}"), layout.rva("%iat") + word * sum(len(n) + 1 for _, n in imports[:index])) for index, (library, _) in enumerate(imports)) + bytes(20), size=20 * (len(imports) + 1), align=4)
        directories[1] = ("%imports", 20 * (len(imports) + 1))
        _name_tables(rdata, imports, word, pointer, thunk, "import")

    items = list(resources)
    if version:
        items.append(Resource("VERSION", 1, version_resource(version)))
    if manifest:
        items.append(Resource("MANIFEST", 1 if not dll else 2, manifest.encode()))
    if items:
        _resource_section(rsrc, items, _stamp(resource_time))
        directories[2] = (".rsrc", rsrc.size)
    if relocated:
        pages = {}
        size = 8 + _aligned(2 * len(relocated), 4)

        def relocations(layout: _Layout) -> bytes:
            for name, at in relocated:
                pages.setdefault((layout.rva(name) + at) & ~0xFFF, []).append((10 if wide else 3) << 12 | (layout.rva(name) + at) & 0xFFF)
            assert len(pages) == 1, "the delay tables have to fit on one page"
            page, rows = next(iter(pages.items()))
            return _padded(struct.pack("<II", page, size) + b"".join(struct.pack("<H", row) for row in rows), 4)
        reloc.add("%relocations", relocations, size=size, align=4)
        directories[5] = ("%relocations", size)

    # -- layout
    used = [area for area in (text, rdata, rwdata, pdata) if area.size] + extra + [area for area in (rsrc, reloc) if area.size]
    dos = bytearray(_padded(bytes(64) + _DOS_STUB, 0x80))
    struct.pack_into("<2s13H", dos, 0, b"MZ", 0x90, 3, 0, 4, 0, 0xFFFF, 0, 0xB8, 0, 0, 0, 0x40, 0)
    head = bytes(dos) + (_rich_header(list(rich), bytes(dos)) if rich else b"")
    head = _padded(head, 8)
    struct.pack_into("<I", dos, 0x3C, len(head))
    head = bytes(dos) + head[len(dos):]
    optional_size = (112 if wide else 96) + 16 * 8
    table_at = len(head) + 24 + optional_size
    bound_table = _bound_table([(library, bound[library.lower()]) for library, _ in imports if library.lower() in bound])
    if bound_table:
        directories[11] = ("%bound", len(bound_table))
    headers_size = _aligned(table_at + 40 * len(used) + len(bound_table), 0x200)
    layout = _Layout(base)
    layout.symbols["%bound"] = Symbol(table_at + 40 * len(used), table_at + 40 * len(used), len(bound_table))
    rva, offset, rows = 0x1000, headers_size, []
    for area in used:
        if len(area.name.encode()) > 8:
            raise ValueError(f"section name {area.name} is longer than eight bytes")
        raw = _aligned(area.size, 0x200)
        memory = max(area.size, area.virtual_size or 0)
        layout.place(area, rva, offset if raw else 0)
        flags = area.flags if area.size else area.flags.replace("i", "") + "u"
        rows.append((area, rva, memory, offset if raw else 0, raw, sum({_PE_FLAGS[flag] for flag in flags})))
        rva, offset = _aligned(rva + max(memory, 1), 0x1000), offset + raw
    body = b"".join(_padded(area.render(layout), 0x200) for area, *_ in rows)
    table = b"".join(struct.pack("<8sIIIIIIHHI", area.name.encode(), memory, start, raw, place, 0, 0, 0, 0, flags) for area, start, memory, place, raw, flags in rows)

    # -- headers
    characteristics = (0x22 if wide else 0x102) | (0x2000 if dll else 0)
    coff = struct.pack("<IHHIIIHH", 0x4550, 0x8664 if wide else 0x14C, len(rows), stamp, 0, 0, optional_size, characteristics)
    total = lambda flag: sum(raw for *_, raw, flags in rows if flags & flag)  # noqa: E731
    empty = sum(_aligned(memory, 0x200) for _, _, memory, _, raw, flags in rows if flags & 0x80)
    optional = struct.pack("<HBBIIIII", 0x20B if wide else 0x10B, *linker, total(0x20), total(0x40), empty, layout.rva(entry_name), layout.rva(".text"))
    if not wide:
        optional += struct.pack("<I", layout.symbols[rdata.name].rva if rdata.size else 0)
    optional += pointer(base) + struct.pack("<IIHHHHHHIIIIHH", 0x1000, 0x200, *os_version, 0, 0, *os_version, 0, rva, headers_size, 0, _SUBSYSTEMS[subsystem], 0x8160 if wide else 0x8140)
    optional += b"".join(pointer(size) for size in (0x100000, 0x1000, 0x100000, 0x1000)) + struct.pack("<II", 0, 16)
    certificate_at = _aligned(headers_size + len(body) + len(overlay), 8)
    certificate = b""
    if fake_certificate:
        content = _padded(FAKE_CERTIFICATE + fake_certificate.encode(), 8)
        certificate = struct.pack("<IHH", 8 + len(content), 0x0200, 0x0002) + content
    for index in range(16):
        name, size = directories.get(index, (None, 0))
        optional += struct.pack("<II", certificate_at, len(certificate)) if index == 4 and certificate else struct.pack("<II", layout.rva(name) if name else 0, size)
    assert len(optional) == optional_size
    image = _padded(head + coff + optional + table + bound_table, 0x200) + body + overlay
    if certificate:
        image = _padded(image, 8) + certificate
    field_at = len(head) + 24 + 64
    image = image[:field_at] + struct.pack("<I", pe_checksum(image, field_at)) + image[field_at + 4:]
    symbols = {name: symbol for name, symbol in layout.symbols.items() if not name.startswith(_PRIVATE)}
    if overlay:
        symbols["overlay"] = Symbol(0, headers_size + len(body), len(overlay))
    checked, slots = f"{pe_checksum(image, field_at):#010x}", {}
    for index, (library, names) in enumerate(imports):
        first = layout.rva("%iat") + word * sum(len(n) + 1 for _, n in imports[:index]) + base
        slots[library.rsplit(".", 1)[0]] = {"dll": library, "imports": [{"address": f"{first + word * n:#x}", "name": None if isinstance(name, int) else name} for n, name in enumerate(names)]}
    static = {
        "imagebase": f"{base:#010x}", "entrypoint": f"{layout.rva(entry_name):#010x}", "reported_checksum": checked, "actual_checksum": checked, "osversion": f"{os_version[0]}.{os_version[1]}", "pdbpath": pdb or None,
        "timestamp": f"{dt.datetime.fromtimestamp(stamp, dt.timezone.utc):%Y-%m-%d %H:%M:%S}", "imports": slots, "imported_dll_count": len(slots), "exported_dll_name": export_name if exports else None,
        "exports": [{"address": f"{base + layout.rva(target):#x}", "name": name, "ordinal": ordinal_base + index} for index, (name, target) in enumerate(exports) if name and "." not in target.lstrip(".")],
        "sections": [{"name": area.name, "raw_address": f"{place:#010x}", "virtual_address": f"{start:#010x}", "virtual_size": f"{memory:#010x}", "size_of_data": f"{raw:#010x}", "characteristics_raw": f"{flags:#010x}"} for area, start, memory, place, raw, flags in rows],
    }
    return Program(image, symbols, base, {function.name: function for function in (entry, *functions)} | {entry_name: entry}, static)


def _name_tables(area: _Area, libraries, word: int, pointer, thunk, kind: str) -> None:
    """Lookup tables, hint/name entries and library names of an import or delay-import table."""
    for library, names in libraries:
        area.add(f"%{kind}-names:{library}", lambda layout, library=library, names=names: b"".join(pointer(thunk(layout, library, name)) for name in names) + pointer(0), size=word * (len(names) + 1))
    for library, names in libraries:
        for name in names:
            if isinstance(name, str):
                area.add(f"%hint:{library}:{name}", struct.pack("<H", 0) + name.encode() + b"\0", align=2)
        area.add(f"%{kind}-name:{library}", library.encode() + b"\0", align=2)


def _unwind_info(function: Function) -> bytes:
    """UNWIND_INFO for a prologue of pushes and one ``sub rsp``: without it a debugger could not walk the stack."""
    codes = []
    for line in function.lines:
        end = line.offset + len(line.code)
        if match := re.fullmatch(r"push (\w+)", line.text):
            codes.append(bytes([end, _R64.index(match[1]) << 4]))
        elif match := re.fullmatch(r"sub rsp, (\w+)", line.text):
            size = int(match[1], 0)
            if size % 8 or not 8 <= size <= 128:
                raise AssemblyError(f"{function.name}: reserve 8 to 128 bytes of stack in steps of 8")
            codes.append(bytes([end, (size // 8 - 1) << 4 | 2]))
        else:
            break
    prologue = codes[-1][0] if codes else 0
    return _padded(bytes([1, prologue, len(codes), 0]) + b"".join(reversed(codes)), 4)


def _bound_table(libraries: list[tuple[str, int]]) -> bytes:
    if not libraries:
        return b""
    names, start, rows = b"", 8 * (len(libraries) + 1), b""
    for library, stamp in libraries:
        rows += struct.pack("<IHH", stamp, start + len(names), 0)
        names += library.encode() + b"\0"
    return rows + bytes(8) + names


def _export_table(area: _Area, exports: list[tuple[str | None, str]], library: str, base: int, stamp: int) -> int:
    named = sorted((name, index) for index, (name, _) in enumerate(exports) if name)
    strings, places = library.encode() + b"\0", {}
    for name, _ in named:
        places[name] = len(strings)
        strings += name.encode() + b"\0"
    forwarders = {}
    for index, (_, target) in enumerate(exports):
        if "." in target and not target.startswith("."):
            forwarders[index] = len(strings)
            strings += target.encode() + b"\0"
    functions_at = 40
    names_at = functions_at + 4 * len(exports)
    ordinals_at = names_at + 4 * len(named)
    strings_at = ordinals_at + 2 * len(named)
    size = strings_at + len(strings)

    def content(layout: _Layout) -> bytes:
        start = layout.rva("%exports")
        out = struct.pack("<IIHHIIIIIII", 0, stamp, 0, 0, start + strings_at, base, len(exports), len(named), start + functions_at, start + names_at, start + ordinals_at)
        out += b"".join(struct.pack("<I", start + strings_at + forwarders[index] if index in forwarders else layout.rva(target)) for index, (_, target) in enumerate(exports))
        out += b"".join(struct.pack("<I", start + strings_at + places[name]) for name, _ in named)
        return out + b"".join(struct.pack("<H", index) for _, index in named) + strings

    area.add("%exports", content, size=size, align=4)
    return size


# -- ELF ---------------------------------------------------------------------------------------------


def elf(functions=(), *, data=(), sections=(), comment: str = "GCC: (VoltQuest teaching data) 13.2.0", build_id: str = "", source_file: str = "", strip: bool = False, image_base: int = 0x400000, overlay: bytes = b"") -> Program:
    """A static ELF64 (x86-64) that ends at once when it is started.

    ``data`` holds ``Blob`` items for ``.rodata`` (also written ``.rdata``) or ``.data``; ``sections`` holds extra ``Section``
    items. ``strip=True`` leaves out the symbol table. ``build_id`` is hexadecimal text; by default it is the SHA-1 of the
    contents, as the GNU linker does. ELF has no field for the time of the build.
    """
    functions = list(functions)
    note = _Area(".note.gnu.build-id", "ri")
    text = _code_area(".text", ENTRY_EXIT, "_start", functions)
    rodata, rwdata = _Area(".rodata", "ri"), _Area(".data", "rwi")
    for blob in data:
        area = {".rdata": rodata, ".rodata": rodata, ".data": rwdata}.get(blob.section)
        if area is None:
            raise ValueError(f"{blob.name}: a blob goes to .rodata or .data; use Section for {blob.section}")
        area.add(blob.name, blob.content, align=blob.align)
    if any(item.virtual_size or not item.content for item in sections):
        raise ValueError("an extra ELF section needs content and no virtual size")
    extra = [_Area(item.name, item.flags) for item in sections]
    for area, item in zip(extra, sections):
        area.add(f"%{item.name}", item.content)
    identity = bytes.fromhex(build_id) if build_id else hashlib.sha1(b"".join([*(f.code for f in functions), *(b.content for b in data), *(s.content for s in sections)])).digest()
    note.add("%build-id", struct.pack("<III4s", 4, len(identity), 3, b"GNU\0") + identity, align=4)

    writable = [area for area in extra if "w" in area.flags and "x" not in area.flags]
    groups = [("r", [note]), ("rx", [text]), ("r", [a for a in (rodata, *(a for a in extra if a.flags == "r")) if a.size]), ("rw", [a for a in (rwdata, *writable) if a.size])]
    groups += [("".join(flag for flag in "rwx" if flag in area.flags), [area]) for area in extra if "x" in area.flags]
    groups = [group for group in groups if group[1]]
    program_headers = len(groups) + 2
    offset, layout, segments, placed = 64 + 56 * program_headers, _Layout(image_base), [], []
    for number, (flags, areas) in enumerate(groups):
        start = None
        for area in areas:
            offset = _aligned(offset, 16)
            # Each segment starts on its own page but keeps the file offset modulo the page size, so the file needs no padding.
            address = 0x1000 * number + offset
            layout.place(area, address, offset)
            placed.append((area, address, offset))
            start = start or ((offset, address) if number else (0, 0))
            offset += area.size
        segments.append((1, flags, *start, offset - start[0], offset - start[0], 0x1000))
    build = layout.symbols["%build-id"]
    segments.append((4, "r", build.offset, build.rva, build.size, build.size, 4))
    segments.append((0x6474E551, "rw", 0, None, 0, 0, 16))

    out = bytearray(64 + 56 * program_headers)
    names, rows = b"\0", [(0,) * 10]

    def named(name: str) -> int:
        nonlocal names
        at, names = len(names), names + name.encode() + b"\0"
        return at

    for area, address, start in placed:
        out += bytes(start - len(out)) + area.render(layout)
        rows.append((named(area.name), 7 if area is note else 1, 2 | (1 if "w" in area.flags else 0) | (4 if "x" in area.flags else 0), image_base + address, start, area.size, 0, 0, 4 if area is note else 16, 0))
    rows.append((named(".comment"), 1, 0x30, 0, len(out), len(comment) + 1, 0, 0, 1, 1))
    out += comment.encode() + b"\0"
    if not strip:
        strings, local, public = b"\0", [bytes(24)], []

        def symbol(name: str, kind: int, binding: int, section: int, value: int, size: int) -> bytes:
            nonlocal strings
            at, strings = (len(strings), strings + name.encode() + b"\0") if name else (0, strings)
            return struct.pack("<IBBHQQ", at, binding << 4 | kind, 0, section, value, size)

        index_of = {area.name: index for index, (area, *_) in enumerate(placed, 1)}
        if source_file:
            local.append(symbol(source_file, 4, 0, 0xFFF1, 0, 0))
        for blob in data:
            place = layout.symbols[blob.name]
            local.append(symbol(blob.name, 1, 0, index_of[{".rdata": ".rodata"}.get(blob.section, blob.section)], image_base + place.rva, place.size))
        for name in ("_start", *(function.name for function in functions)):
            place = layout.symbols[name]
            public.append(symbol(name, 2, 1, index_of[".text"], image_base + place.rva, place.size))
        out += bytes(-len(out) % 8)
        table = b"".join(local + public)
        rows.append((named(".symtab"), 2, 0, 0, len(out), len(table), len(rows) + 1, len(local), 8, 24))
        out += table
        rows.append((named(".strtab"), 3, 0, 0, len(out), len(strings), 0, 0, 1, 0))
        out += strings
    position = named(".shstrtab")
    rows.append((position, 3, 0, 0, len(out), len(names), 0, 0, 1, 0))
    out += names
    out += bytes(-len(out) % 8)
    table_at = len(out)
    out += b"".join(struct.pack("<IIQQQQIIQQ", *row) for row in rows)
    ident = b"\x7fELF" + bytes([2, 1, 1, 0]) + bytes(8)
    out[:64] = ident + struct.pack("<HHIQQQIHHHHHH", 2, 62, 1, image_base + layout.rva("_start"), 64, table_at, 0, 64, 56, program_headers, 64, len(rows), len(rows) - 1)
    bits = {"r": 4, "w": 2, "x": 1}
    for index, (kind, flags, start, address, size, memory, align) in enumerate(segments):
        where = 0 if address is None else image_base + address
        struct.pack_into("<IIQQQQQQ", out, 64 + 56 * index, kind, sum(bits[flag] for flag in flags), start, where, where, size, memory, align)
    symbols = {name: symbol for name, symbol in layout.symbols.items() if not name.startswith(_PRIVATE)}
    if overlay:
        symbols["overlay"] = Symbol(0, len(out), len(overlay))
    return Program(bytes(out) + overlay, symbols, image_base, {function.name: function for function in functions})


# -- sandbox report ------------------------------------------------------------------------------------
# The layout is that of report.json from CAPE (github.com/kevoreilly/CAPEv2, version 2.4). Nothing was started to make a
# report: the author of a case invents the run, and the field info.custom of every report says so.

_CATEGORIES = {name: category for category, names in {
    "filesystem": "NtCreateFile NtOpenFile NtReadFile NtWriteFile DeleteFileW CopyFileW CopyFileExW MoveFileWithProgressW CreateDirectoryW FindFirstFileExW NtQueryAttributesFile",
    "registry": "RegOpenKeyExW RegCreateKeyExW RegSetValueExW RegQueryValueExW RegDeleteValueW RegCloseKey",
    "process": "CreateProcessInternalW ShellExecuteExW NtTerminateProcess NtOpenProcess",
    "network": "WSAStartup GetAddrInfoW getaddrinfo DnsQuery_W socket connect send recv closesocket InternetOpenW InternetConnectW HttpOpenRequestW HttpSendRequestW WinHttpOpen WinHttpConnect WinHttpOpenRequest WinHttpSendRequest WinHttpReceiveResponse",
    "services": "OpenSCManagerW CreateServiceW OpenServiceW StartServiceW",
    "synchronization": "NtCreateMutant NtOpenMutant NtCreateEvent",
    "system": "NtDelayExecution LdrLoadDll LdrGetDllHandle LdrGetProcedureAddress",
    "misc": "GetSystemTimeAsFileTime GetComputerNameW GetUserNameW GetSystemMetrics GetSystemInfo",
    "windows": "MessageBoxTimeoutW FindWindowW",
}.items() for name in names.split()}
# These functions return a truth value: 1 means that they worked. All others here return 0 or a status code.
_TRUTH = set("DeleteFileW CopyFileW CopyFileExW MoveFileWithProgressW CreateDirectoryW CreateProcessInternalW ShellExecuteExW StartServiceW HttpSendRequestW WinHttpSendRequest WinHttpReceiveResponse GetComputerNameW GetUserNameW".split())
_NOTE = "Fictional run, written by the VoltQuest generator for a lesson. No program was started."


@dataclass(frozen=True)
class Call:
    """One recorded call of a Windows function. Make it with ``call``."""

    at: float
    api: str
    arguments: dict[str, str]
    status: bool = True
    result: int = 0
    repeated: int = 0
    thread: int = 0


def call(at: float, api: str, *, status: bool = True, result: int | None = None, repeated: int = 0, thread: int = 0, **arguments) -> Call:
    """``call(2.3, "RegSetValueExW", FullName="HKEY_CURRENT_USER\\\\...\\\\Run\\\\Sync", Buffer="C:\\\\sync.exe")``. ``at`` counts seconds from the start of the run.
    ``result`` is the returned number; a failed call of a system function needs its status code, for example 0xC0000034 (not found)."""
    if api not in _CATEGORIES:
        raise ValueError(f"{api} has no category; add it to _CATEGORIES")
    return Call(at, api, {name: str(value) for name, value in arguments.items()}, status, int(status and api in _TRUTH) if result is None else result, repeated, thread)


@dataclass(frozen=True)
class Process:
    """A process that the sandbox recorded. ``at`` is the moment when recording began, in seconds after the start."""

    pid: int
    path: str
    parent: int
    at: float = 0.0
    calls: tuple[Call, ...] = ()
    command: str = ""
    user: str = "analyst"
    bits: int = 64


@dataclass(frozen=True)
class Signature:
    """A rule of the sandbox that matched. ``calls`` are pairs of a process ID and the position of a call in that process,
    ``details`` are pairs of a name and a value, for example ``("key", "HKEY_CURRENT_USER\\...")``."""

    name: str
    description: str
    severity: int = 1
    confidence: int = 100
    categories: tuple[str, ...] = ()
    calls: tuple[tuple[int, int], ...] = ()
    details: tuple[tuple[str, str], ...] = ()


def _file_facts(name: str, data: bytes, kind: str, task: int) -> dict:
    sha256 = hashlib.sha256(data).hexdigest()
    return {
        "name": name, "path": f"/opt/CAPEv2/storage/analyses/{task}/files/{sha256}", "guest_paths": "", "size": len(data), "crc32": f"{zlib.crc32(data):08X}", "md5": hashlib.md5(data).hexdigest(),
        "sha1": hashlib.sha1(data).hexdigest(), "sha256": sha256, "sha512": hashlib.sha512(data).hexdigest(), "type": kind,
    }


def _summary(calls: list[Call]) -> dict[str, list[str]]:
    """The lists that CAPE derives from the calls, by the same rules. They add nothing to the calls."""
    out = {key: [] for key in "files read_files write_files delete_files keys read_keys write_keys delete_keys executed_commands resolved_apis mutexes created_services started_services".split()}

    def add(value: str | None, *lists: str) -> None:
        for name in lists:
            if value and value not in out[name]:
                out[name].append(value)

    for item in calls:
        given = item.arguments.get
        if item.api == "CreateProcessInternalW":
            command, program = given("CommandLine", "").strip(), given("ApplicationName", "").strip()
            first = command[1:].split('"')[0] if command.startswith('"') else command.split(" ")[0]
            add(f"{program} {command}" if program and command and program.rsplit("\\", 1)[-1].rsplit(".", 1)[0] not in first else command, "executed_commands")
        elif item.api == "ShellExecuteExW":
            path = given("FilePath", "")
            add(path if path[1:2] == ":" else None, "files")
            add(f"{path.strip()} {given('Parameters', '').strip()}" if path.strip() else None, "executed_commands")
        elif item.api == "LdrGetProcedureAddress":
            add(f"{given('ModuleName', '').lower()}.{given('FunctionName') or '#' + given('Ordinal', '')}" if item.status else None, "resolved_apis")
        elif item.api.startswith("CreateService"):
            add(given("ServiceName", "").strip(), "created_services")
        elif item.api.startswith("StartService"):
            add(given("ServiceName", "").strip(), "started_services")
        elif item.api.startswith("DeleteFile"):
            add(given("FileName") or given("DirectoryName"), "files", "delete_files")
        elif item.api.startswith("MoveFile"):
            add(given("ExistingFileName"), "files", "delete_files")
            add(given("NewFileName"), "files", "write_files")
        elif item.api.startswith("RegCreateKey"):
            add(given("FullName"), "keys", *(["write_keys"] if given("Disposition") == "1" else []))
        elif item.api.startswith(("RegOpenKey", "RegSetValue", "RegQueryValue", "RegDeleteValue")):
            add(given("FullName"), "keys", *{"S": ["write_keys"], "Q": ["read_keys"], "D": ["delete_keys"]}.get(item.api[3], []))
        elif _CATEGORIES[item.api] == "filesystem":
            name, source, target, access = given("FileName") or given("DirectoryName"), given("ExistingFileName"), given("NewFileName"), int(given("DesiredAccess", "0"), 16)
            add(source or name if access & 0x92000001 else None, "read_files")
            add(source or name if access & 0x52000006 else None, "write_files")
            add(name, "files")
            add(source, "read_files", "files")
            add(target, "write_files", "files")
        elif _CATEGORIES[item.api] == "synchronization":
            add(given("MutexName"), "mutexes")
    return out


def behaviour_report(sample: Program | bytes, name: str, processes, *, started: dt.datetime, duration: int, host_zone: dt.tzinfo = dt.timezone.utc, guest_clock: dt.datetime | None = None, timeout: bool = True, route: str = "none", arguments: str = "",
                     windows: str = "Windows 10 Pro", computer: str = "DESKTOP-LAB", machine: str = "win10-x64-1", package: str = "exe", task: int = 1, dns=(), connections=(), http=(), dropped=(), signatures=(), score: float = 0.0, pcap: bytes = b"") -> bytes:
    """The JSON report of an invented sandbox run, as CAPE writes it (a subset of its fields).

    - ``sample``: the file that was submitted; ``name``: its name there. ``processes``: ``Process`` items; the sample comes first.
    - ``started``: when the run began. ``host_zone``: time zone of the analysis server: CAPE prints all times in it without
      naming it. ``guest_clock``: what the clock of the virtual machine showed at the start, if it was set to another time.
    - ``route``: "none", "internet" or the name of a simulation such as "inetsim". ``arguments`` go to the program.
    - ``dns``: ``[(4.1, "sync.example.test", ["192.0.2.10"])]``; ``connections``: ``[(4.3, "tcp", ("10.0.2.15", 49712), ("192.0.2.10", 443))]``;
      ``http``: ``[(4.4, "GET", "http://sync.example.test/status", "KanigaraSync/4.2")]``. Times are seconds after the start.
    - ``dropped``: ``[("C:\\\\ProgramData\\\\x.exe", content, 2104)]``: files that a process wrote, with their content.
    - ``score``: the number that the sandbox shows. It says how its makers weigh the signatures.
    """
    data, static = (sample.data, sample.static) if isinstance(sample, Program) else (sample, {})
    processes, guest_clock = list(processes), guest_clock or started
    shown = lambda moment: f"{moment.astimezone(host_zone):%Y-%m-%d %H:%M:%S}"  # noqa: E731
    guest = lambda at: (lambda moment: f"{shown(moment)},{moment.microsecond // 1000:03d}")(guest_clock + dt.timedelta(milliseconds=round(at * 1000)))  # noqa: E731
    packet = lambda at: round(started.timestamp() + at, 6)  # noqa: E731
    bits = static and ("PE32+ executable (GUI) x86-64" if int.from_bytes(data[int.from_bytes(data[0x3C:0x40], "little") + 24:][:2], "little") == 0x20B else "PE32 executable (GUI) Intel 80386")
    kind = f"{bits}, for MS Windows, {len(static['sections'])} sections" if static else "ELF 64-bit LSB executable, x86-64, version 1 (SYSV), statically linked, for GNU/Linux" if data[:4] == b"\x7fELF" else "data"

    def process_entry(item: Process) -> dict:
        command = item.command or f'"{item.path}"' + (f" {arguments}" if arguments and item is processes[0] else "")
        calls = [
            {"timestamp": guest(event.at), "thread_id": str(event.thread or item.pid + 4), "caller": "0x00000000", "parentcaller": "0x00000000", "category": _CATEGORIES[event.api], "api": event.api, "status": event.status,
             "return": f"0x{event.result:08x}", "arguments": [{"name": key, "value": _reserved(value)} for key, value in event.arguments.items()], "repeated": event.repeated, "id": index}
            for index, event in enumerate(item.calls)
        ]
        if [event.at for event in item.calls] != sorted(event.at for event in item.calls) or any(event.at < item.at for event in item.calls):
            raise ValueError(f"process {item.pid}: the calls have to be in order and after the start of the process")
        return {
            "process_id": item.pid, "process_name": item.path.rsplit("\\", 1)[-1], "parent_id": item.parent, "module_path": item.path, "first_seen": guest(item.at), "calls": calls, "threads": list(dict.fromkeys(row["thread_id"] for row in calls)),
            "environ": {"UserName": item.user, "ComputerName": computer, "WindowsPath": "C:\\Windows", "CommandLine": _reserved(command), "ProductName": windows, "Bitness": f"{item.bits}-bit"},
        }

    entries = sorted((process_entry(item) for item in processes), key=lambda entry: entry["first_seen"])
    # CAPE builds the tree from the processes that made at least one call.
    nodes = {entry["process_id"]: {"name": entry["process_name"], "pid": entry["process_id"], "parent_id": entry["parent_id"], "module_path": entry["module_path"], "children": [], "threads": entry["threads"], "environ": entry["environ"]} for entry in entries if entry["calls"]}
    for node in nodes.values():
        if node["parent_id"] in nodes:
            nodes[node["parent_id"]]["children"].append(node)
    order = {entry["process_id"]: index for index, entry in enumerate(entries)}
    calls = [event for item in sorted(processes, key=lambda item: order[item.pid]) for event in item.calls]
    names = {address: host for _, host, answers in reversed(dns) for address in answers}
    flows = {protocol: [{"src": source[0], "sport": source[1], "dst": target[0], "dport": target[1], "offset": 0, "time": at} for at, used, source, target in connections if used == protocol] for protocol in ("tcp", "udp")}
    hosts = list(dict.fromkeys(target[0] for _, _, _, target in connections))
    network = {
        **({"pcap_sha256": hashlib.sha256(pcap).hexdigest()} if pcap else {}),
        "hosts": [{"ip": host, "country_name": "unknown", "asn": "", "asn_name": "", "hostname": names.get(host, ""), "inaddrarpa": "", "ports": sorted({target[1] for _, _, _, target in connections if target[0] == host})} for host in hosts],
        "domains": [{"domain": host, "ip": answers[0] if answers else ""} for _, host, answers in dns], **flows, "icmp": [],
        "http": [{"count": 1, "host": url.split("/")[2], "port": int((url.split("/")[2].split(":") + ["80"])[1]), "data": f"{method} /{url.split('/', 3)[3]} HTTP/1.1\r\nHost: {url.split('/')[2]}\r\nUser-Agent: {agent}\r\n\r\n", "uri": url, "body": "",
                  "path": f"/{url.split('/', 3)[3]}", "user-agent": agent, "version": "1.1", "method": method, "first_seen": packet(at)} for at, method, url, agent in http],
        "dns": [{"request": host, "type": "A", "answers": [{"type": "A", "data": answer} for answer in answers] or [{"type": "NXDOMAIN", "data": ""}], "first_seen": packet(at)} for at, host, answers in dns],
        "smtp": [], "irc": [], "dead_hosts": [],
    }
    _reserved(json.dumps(network))
    known = {(item.pid, index) for item in processes for index in range(len(item.calls))}
    if missing := [pair for item in signatures for pair in item.calls if pair not in known]:
        raise ValueError(f"a signature names calls that do not exist: {missing}")
    report = {
        "info": {
            "version": "2.4-CAPE", "started": shown(started), "ended": shown(started + dt.timedelta(seconds=duration)), "duration": duration, "id": task, "category": "file", "custom": _NOTE,
            "machine": {"id": task, "status": "stopped", "name": machine, "label": machine, "platform": "windows", "manager": "KVM", "started_on": shown(started), "shutdown_on": shown(started + dt.timedelta(seconds=duration))},
            "package": package, "timeout": timeout, "tlp": None, "parent_sample": False, "options": {"arguments": arguments} if arguments else {}, "source_url": None, "route": route, "user_id": 0,
        },
        "target": {"category": "file", "file": _file_facts(name, data, kind, task) | ({"pe": static} if static else {})},
        "behavior": {"processes": entries, "anomaly": [], "processtree": [node for node in nodes.values() if node["parent_id"] not in nodes], "summary": _summary(calls), "enhanced": [], "encryptedbuffers": []},
        "network": network,
        "dropped": [_file_facts([path.rsplit("\\", 1)[-1]], content, "PE32+ executable (GUI) x86-64, for MS Windows" if content[:2] == b"MZ" else "ASCII text" if content.isascii() else "data", task) | {"guest_paths": [path], "pid": pid} for path, content, pid in dropped],
        "signatures": [{"name": item.name, "description": item.description, "categories": list(item.categories), "severity": item.severity, "weight": 1, "confidence": item.confidence, "references": [], "data": [{name: _reserved(value)} for name, value in item.details] + [{"type": "call", "pid": pid, "cid": index} for pid, index in item.calls],
                        "new_data": [], "alert": False, "families": []} for item in signatures],
        "malscore": score,
    }
    return json.dumps(report, ensure_ascii=False, indent=2).encode() + b"\n"
