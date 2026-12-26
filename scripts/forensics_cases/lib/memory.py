"""A synthetic raw memory image of a fictional Windows 10 x64 machine, and the symbol file that describes it.

The image is generated data. It is not a capture of a real system, no Windows code is in it and nothing in it can run. It
holds what memory analysis reads: x64 page tables for the kernel and for every process, a kernel image with a debug
record, tagged pool allocations, and the lists, trees and handle tables that Windows keeps. Volatility 3 opens it together
with ``symbol_file()``; ``crosscheck/memory.py`` runs the supported plugins and stores their output.

One table, ``TYPES``, gives the size and the field offsets of every structure. The image writer and the symbol file both
use it, so they cannot disagree. The offsets follow Windows 10 build 19041 where we know them, but the symbol file is ours:
it has its own GUID, matches only images from this module and must not be used on a real image. The network structures
belong to tcpip.sys on a real system; Volatility reads them with its own 19041 table, and we list them so that the browser
reader can use the same offsets.

    world = windows_machine("WS-EXAMPLE", booted=..., captured=..., user="nadia", sid="S-1-5-21-1-2-3-1001", logon=...)
    world["processes"].append(process(6120, "notes.exe", ppid=4716, created=..., user=..., session=1, strings=["a URL"]))
    image, symbols = memory_image(world)

Addresses depend on the machine (``seed``) and on the owner's name, not on what else runs, so ``later_world()`` gives a
second snapshot in which the same process keeps the same addresses.

Not modelled: 32-bit processes, a second page table per process (KVA shadow), swizzled PTEs, compressed memory, registry
hives, driver objects, kernel stacks and TEBs. A process has one stack region whatever its number of threads.
"""

from __future__ import annotations

import copy
import datetime as dt
import functools
import hashlib
import ipaddress
import json
import re
import struct

from .clock import filetime, iso

PAGE, LARGE_PAGE = 0x1000, 0x200000
BUILD, BUILD_LAB = 19041, "19041.1.synthetic_teaching_data"  # Volatility prints at most 32 characters of the build string
GUID, AGE, PDB = "564F4C54-5155-4553-944D-454D00000001", 1, "ntkrnlmp.pdb"  # spells VOLT QU ES .MEM: clearly not Microsoft's
SYMBOL_FILE_NAME = "voltquest-ntkrnlmp.json"

SYSTEM, LOCAL_SERVICE, NETWORK_SERVICE = "S-1-5-18", "S-1-5-19", "S-1-5-20"
TEACHING_MZ = b"MZ" + b"\0" * 14 + b"VoltQuest teaching bytes. This region starts with the letters MZ like a program file, but it holds no program: only this text."
TEACHING_JIT = b"\xcc" * 16 + b"VoltQuest teaching bytes. A runtime that compiles code while it runs keeps its output in a region like this one."

# -- structures ------------------------------------------------------------------------------------------------------
# type name -> (size, {field: (offset, kind)}). Kinds: a short base name, "*x" pointer to x, "x[n]" array, "base:bit+width" bit
# field, an enum name or another structure; "*x[n]" is an array of pointers. A field is listed only if the writer fills it in; an empty field list means that
# Volatility wants the name to exist (it attaches a class to it, or adds up the sizes of the optional object headers).

BASES = {
    "void": ("void", 0, "void", False, "little"), "char": ("char", 1, "char", True, "little"), "u8": ("unsigned char", 1, "char", False, "little"),
    "wchar": ("wchar", 2, "int", False, "little"), "i16": ("short", 2, "int", True, "little"), "u16": ("unsigned short", 2, "int", False, "little"),
    "u16be": ("unsigned be short", 2, "int", False, "big"), "i32": ("long", 4, "int", True, "little"), "u32": ("unsigned long", 4, "int", False, "little"),
    "int": ("int", 4, "int", True, "little"), "uint": ("unsigned int", 4, "int", False, "little"), "i64": ("long long", 8, "int", True, "little"),
    "u64": ("unsigned long long", 8, "int", False, "little"), "ptr": ("pointer", 8, "int", False, "little"),
}
UNIONS = {"_LARGE_INTEGER", "__unnamed_vad_u", "__unnamed_vad_u1", "_IN_ADDR", "_EX_FAST_REF"}
ENUMS = {
    "_NT_PRODUCT_TYPE": {"NtProductWinNt": 1, "NtProductLanManNt": 2, "NtProductServer": 3},
    "_MI_VAD_TYPE": {"VadNone": 0, "VadDevicePhysicalMemory": 1, "VadImageMap": 2, "VadAwe": 3, "VadWriteWatch": 4, "VadLargePages": 5, "VadRotatePhysical": 6, "VadLargePageSection": 7},
    "TCPStateEnum": {"CLOSED": 0, "LISTENING": 1, "SYN_SENT": 2, "SYN_RCVD": 3, "ESTABLISHED": 4, "FIN_WAIT1": 5, "FIN_WAIT2": 6, "CLOSE_WAIT": 7, "CLOSING": 8, "LAST_ACK": 9, "TIME_WAIT": 12, "DELETE_TCB": 13},
}
TYPES: dict[str, tuple[int, dict[str, tuple[int, str]]]] = {
    "_LIST_ENTRY": (0x10, {"Flink": (0x0, "*_LIST_ENTRY"), "Blink": (0x8, "*_LIST_ENTRY")}),
    "_UNICODE_STRING": (0x10, {"Length": (0x0, "u16"), "MaximumLength": (0x2, "u16"), "Buffer": (0x8, "*wchar")}),
    "_LARGE_INTEGER": (0x8, {"LowPart": (0x0, "u32"), "HighPart": (0x4, "i32"), "QuadPart": (0x0, "i64")}),
    "_KSYSTEM_TIME": (0xC, {"LowPart": (0x0, "u32"), "High1Time": (0x4, "i32"), "High2Time": (0x8, "i32")}),
    "_EX_FAST_REF": (0x8, {"Object": (0x0, "*void"), "RefCnt": (0x0, "u64:0+4"), "Value": (0x0, "u64")}),
    "_QUAD": (0x8, {"UseThisFieldToCopy": (0x0, "i64")}),
    # Kernel globals.
    "_KUSER_SHARED_DATA": (0x738, {"InterruptTime": (0x8, "_KSYSTEM_TIME"), "SystemTime": (0x14, "_KSYSTEM_TIME"), "NtSystemRoot": (0x30, "wchar[260]"), "NtBuildNumber": (0x260, "u32"),
                                   "NtProductType": (0x264, "_NT_PRODUCT_TYPE"), "NtMajorVersion": (0x26C, "u32"), "NtMinorVersion": (0x270, "u32")}),
    "_DBGKD_GET_VERSION64": (0x28, {"MajorVersion": (0x0, "u16"), "MinorVersion": (0x2, "u16"), "MachineType": (0x8, "u16"), "KernBase": (0x10, "u64"), "PsLoadedModuleList": (0x18, "u64"), "DebuggerDataList": (0x20, "u64")}),
    "_POOL_HEADER": (0x10, {"PreviousSize": (0x0, "u16:0+8"), "PoolIndex": (0x0, "u16:8+8"), "BlockSize": (0x2, "u16:0+8"), "PoolType": (0x2, "u16:8+8"), "PoolTag": (0x4, "u32")}),
    # Object headers.
    "_OBJECT_HEADER": (0x38, {"PointerCount": (0x0, "i64"), "HandleCount": (0x8, "i64"), "TypeIndex": (0x18, "u8"), "InfoMask": (0x1A, "u8"), "Body": (0x30, "_QUAD")}),
    "_OBJECT_HEADER_CREATOR_INFO": (0x20, {}),
    "_OBJECT_HEADER_NAME_INFO": (0x20, {"Name": (0x8, "_UNICODE_STRING"), "ReferenceCount": (0x18, "i32")}),
    "_OBJECT_HEADER_HANDLE_INFO": (0x10, {}),
    "_OBJECT_HEADER_QUOTA_INFO": (0x20, {"PagedPoolCharge": (0x0, "u32"), "NonPagedPoolCharge": (0x4, "u32")}),
    "_OBJECT_HEADER_PROCESS_INFO": (0x10, {}), "_OBJECT_HEADER_AUDIT_INFO": (0x10, {}), "_OBJECT_HEADER_EXTENDED_INFO": (0x10, {}), "_OBJECT_HEADER_PADDING_INFO": (0x4, {}),
    "_OBJECT_TYPE": (0xD8, {"TypeList": (0x0, "_LIST_ENTRY"), "Name": (0x10, "_UNICODE_STRING"), "Index": (0x28, "u8")}),
    "_OBJECT_NAME_INFORMATION": (0x10, {"Name": (0x0, "_UNICODE_STRING")}),
    # Processes, threads, tokens, handles.
    "_KPROCESS": (0x438, {"DirectoryTableBase": (0x28, "u64")}),
    "_SE_AUDIT_PROCESS_CREATION_INFO": (0x8, {"ImageFileName": (0x0, "*_OBJECT_NAME_INFORMATION")}),
    "_RTL_AVL_TREE": (0x8, {"Root": (0x0, "*_RTL_BALANCED_NODE")}),
    "_EPROCESS": (0xA40, {
        "Pcb": (0x0, "_KPROCESS"), "UniqueProcessId": (0x440, "*void"), "ActiveProcessLinks": (0x448, "_LIST_ENTRY"), "CreateTime": (0x468, "_LARGE_INTEGER"), "Token": (0x4B8, "_EX_FAST_REF"),
        "InheritedFromUniqueProcessId": (0x540, "*void"), "Peb": (0x550, "*_PEB"), "Session": (0x558, "*_MM_SESSION_SPACE"), "ObjectTable": (0x570, "*_HANDLE_TABLE"), "WoW64Process": (0x580, "*void"),
        "ImageFileName": (0x5A8, "u8[15]"), "SeAuditProcessCreationInfo": (0x5C0, "_SE_AUDIT_PROCESS_CREATION_INFO"), "ThreadListHead": (0x5E0, "_LIST_ENTRY"), "ActiveThreads": (0x5F0, "u32"),
        "VadRoot": (0x7D8, "_RTL_AVL_TREE"), "VadCount": (0x7E8, "u64"), "ExitTime": (0x840, "_LARGE_INTEGER")}),
    "_CLIENT_ID": (0x10, {"UniqueProcess": (0x0, "*void"), "UniqueThread": (0x8, "*void")}),
    "_KTHREAD": (0x430, {"State": (0x184, "u8"), "Process": (0x220, "*_KPROCESS")}),
    "_ETHREAD": (0x898, {"Tcb": (0x0, "_KTHREAD"), "CreateTime": (0x430, "_LARGE_INTEGER"), "ExitTime": (0x438, "_LARGE_INTEGER"), "StartAddress": (0x450, "*void"), "Cid": (0x478, "_CLIENT_ID"),
                         "Win32StartAddress": (0x4D0, "*void"), "ThreadListEntry": (0x4E8, "_LIST_ENTRY"), "CrossThreadFlags": (0x510, "u32")}),
    "_MM_SESSION_SPACE": (0x40, {"SessionId": (0x8, "u32")}),
    "_SEP_TOKEN_PRIVILEGES": (0x18, {"Present": (0x0, "u64"), "Enabled": (0x8, "u64"), "EnabledByDefault": (0x10, "u64")}),
    "_TOKEN": (0x498, {"Privileges": (0x40, "_SEP_TOKEN_PRIVILEGES"), "SessionId": (0x78, "u32"), "UserAndGroupCount": (0x7C, "u32"), "UserAndGroups": (0x98, "*_SID_AND_ATTRIBUTES")}),
    "_SID_AND_ATTRIBUTES": (0x10, {"Sid": (0x0, "*void"), "Attributes": (0x8, "u32")}),
    "_SID_IDENTIFIER_AUTHORITY": (0x6, {"Value": (0x0, "u8[6]")}),
    "_SID": (0xC, {"Revision": (0x0, "u8"), "SubAuthorityCount": (0x1, "u8"), "IdentifierAuthority": (0x2, "_SID_IDENTIFIER_AUTHORITY"), "SubAuthority": (0x8, "u32[1]")}),
    "_HANDLE_TABLE": (0x80, {"NextHandleNeedingPool": (0x0, "u32"), "TableCode": (0x8, "u64"), "QuotaProcess": (0x10, "*_EPROCESS"), "UniqueProcessId": (0x28, "u32")}),
    "_HANDLE_TABLE_ENTRY": (0x10, {"Unlocked": (0x0, "i64:0+1"), "ObjectPointerBits": (0x0, "u64:20+44"), "GrantedAccessBits": (0x8, "u32:0+25")}),
    # User memory: the process environment block and the loader's module lists.
    "_PEB": (0x7C8, {"BeingDebugged": (0x2, "u8"), "ImageBaseAddress": (0x10, "*void"), "Ldr": (0x18, "*_PEB_LDR_DATA"), "ProcessParameters": (0x20, "*_RTL_USER_PROCESS_PARAMETERS"), "NumberOfProcessors": (0xB8, "u32"),
                     "OSMajorVersion": (0x118, "u32"), "OSMinorVersion": (0x11C, "u32"), "OSBuildNumber": (0x120, "u16"), "SessionId": (0x2C0, "u32")}),
    "_PEB_LDR_DATA": (0x58, {"Length": (0x0, "u32"), "Initialized": (0x4, "u8"), "InLoadOrderModuleList": (0x10, "_LIST_ENTRY"), "InMemoryOrderModuleList": (0x20, "_LIST_ENTRY"), "InInitializationOrderModuleList": (0x30, "_LIST_ENTRY")}),
    "_LDR_DATA_TABLE_ENTRY": (0x120, {
        "InLoadOrderLinks": (0x0, "_LIST_ENTRY"), "InMemoryOrderLinks": (0x10, "_LIST_ENTRY"), "InInitializationOrderLinks": (0x20, "_LIST_ENTRY"), "DllBase": (0x30, "*void"), "EntryPoint": (0x38, "*void"),
        "SizeOfImage": (0x40, "u32"), "FullDllName": (0x48, "_UNICODE_STRING"), "BaseDllName": (0x58, "_UNICODE_STRING"), "ObsoleteLoadCount": (0x6C, "u16"), "TimeDateStamp": (0x80, "u32"), "LoadTime": (0x100, "_LARGE_INTEGER")}),
    "_CURDIR": (0x18, {"DosPath": (0x0, "_UNICODE_STRING"), "Handle": (0x10, "*void")}),
    "_RTL_USER_PROCESS_PARAMETERS": (0x440, {
        "MaximumLength": (0x0, "u32"), "Length": (0x4, "u32"), "CurrentDirectory": (0x38, "_CURDIR"), "ImagePathName": (0x60, "_UNICODE_STRING"), "CommandLine": (0x70, "_UNICODE_STRING"),
        "Environment": (0x80, "*void"), "WindowTitle": (0xB0, "_UNICODE_STRING"), "DesktopInfo": (0xC0, "_UNICODE_STRING"), "EnvironmentSize": (0x3F0, "u64")}),
    # Virtual address descriptors and the files behind them.
    "_RTL_BALANCED_NODE": (0x18, {"Left": (0x0, "*_RTL_BALANCED_NODE"), "Right": (0x8, "*_RTL_BALANCED_NODE"), "ParentValue": (0x10, "u64")}),
    "_MMVAD_FLAGS": (0x4, {"VadType": (0x0, "u32:4+3"), "Protection": (0x0, "u32:7+5"), "PrivateMemory": (0x0, "u32:21+1")}),
    "_MMVAD_FLAGS1": (0x4, {"CommitCharge": (0x0, "u32:0+31"), "MemCommit": (0x0, "u32:31+1")}),
    "__unnamed_vad_u": (0x4, {"LongFlags": (0x0, "u32"), "VadFlags": (0x0, "_MMVAD_FLAGS")}),
    "__unnamed_vad_u1": (0x4, {"LongFlags1": (0x0, "u32"), "VadFlags1": (0x0, "_MMVAD_FLAGS1")}),
    "_MMVAD_SHORT": (0x40, {"VadNode": (0x0, "_RTL_BALANCED_NODE"), "StartingVpn": (0x18, "u32"), "EndingVpn": (0x1C, "u32"), "StartingVpnHigh": (0x20, "u8"), "EndingVpnHigh": (0x21, "u8"), "u": (0x30, "__unnamed_vad_u"), "u1": (0x34, "__unnamed_vad_u1")}),
    "_MMVAD": (0x88, {"Core": (0x0, "_MMVAD_SHORT"), "Subsection": (0x48, "*_SUBSECTION")}),
    "_SUBSECTION": (0x38, {"ControlArea": (0x0, "*_CONTROL_AREA")}),
    "_CONTROL_AREA": (0x80, {"FilePointer": (0x40, "_EX_FAST_REF")}),
    "_FILE_OBJECT": (0xD8, {"Type": (0x0, "i16"), "Size": (0x2, "i16"), "DeviceObject": (0x8, "*_DEVICE_OBJECT"), "ReadAccess": (0x4A, "u8"), "WriteAccess": (0x4B, "u8"), "DeleteAccess": (0x4C, "u8"),
                            "SharedRead": (0x4D, "u8"), "SharedWrite": (0x4E, "u8"), "SharedDelete": (0x4F, "u8"), "FileName": (0x58, "_UNICODE_STRING")}),
    "_DEVICE_OBJECT": (0x150, {"Type": (0x0, "i16"), "Size": (0x2, "u16"), "NextDevice": (0x10, "*_DEVICE_OBJECT"), "AttachedDevice": (0x18, "*_DEVICE_OBJECT")}),
    # Open registry keys: names only, no hive is in the image.
    "_CM_KEY_BODY": (0x60, {"Type": (0x0, "u32"), "KeyControlBlock": (0x8, "*_CM_KEY_CONTROL_BLOCK")}),
    "_CM_KEY_CONTROL_BLOCK": (0x138, {"ParentKcb": (0x48, "*_CM_KEY_CONTROL_BLOCK"), "NameBlock": (0x50, "*_CM_NAME_CONTROL_BLOCK"), "Flags": (0xB8, "u16")}),
    "_CM_NAME_CONTROL_BLOCK": (0x20, {"NameLength": (0x18, "u16"), "Name": (0x1A, "wchar[1]")}),
    "_HHIVE": (0x600, {"Signature": (0x0, "u32")}),
    "_CMHIVE": (0x12F8, {"Hive": (0x0, "_HHIVE"), "HiveList": (0x600, "_LIST_ENTRY")}),
    # Network endpoints (tcpip.sys on a real system).
    "_INETAF": (0x1A, {"AddressFamily": (0x18, "u16")}),
    "_IN_ADDR": (0x10, {"addr4": (0x0, "u8[4]"), "addr6": (0x0, "u8[16]")}),
    "_LOCAL_ADDRESS": (0x18, {"pData": (0x10, "**_IN_ADDR")}),
    "_LOCAL_ADDRESS_WIN10_UDP": (0x8, {"pData": (0x0, "*_IN_ADDR")}),
    "_ADDRINFO": (0x18, {"Local": (0x0, "*_LOCAL_ADDRESS"), "Remote": (0x10, "*_IN_ADDR")}),
    "_TCP_ENDPOINT": (0x300, {"InetAF": (0x10, "*_INETAF"), "AddrInfo": (0x18, "*_ADDRINFO"), "ListEntry": (0x28, "_LIST_ENTRY"), "State": (0x6C, "TCPStateEnum"), "LocalPort": (0x70, "u16be"), "RemotePort": (0x72, "u16be"),
                              "Owner": (0x2D8, "*_EPROCESS"), "CreateTime": (0x2E8, "_LARGE_INTEGER")}),
    "_TCP_LISTENER": (0x80, {"InetAF": (0x28, "*_INETAF"), "Owner": (0x30, "*_EPROCESS"), "CreateTime": (0x40, "_LARGE_INTEGER"), "LocalAddr": (0x60, "*_LOCAL_ADDRESS"), "Port": (0x72, "u16be"), "Next": (0x78, "*_TCP_LISTENER")}),
    "_UDP_ENDPOINT": (0xB0, {"InetAF": (0x20, "*_INETAF"), "Owner": (0x28, "*_EPROCESS"), "CreateTime": (0x58, "_LARGE_INTEGER"), "Next": (0x70, "*_UDP_ENDPOINT"), "Port": (0xA0, "u16be"), "LocalAddr": (0xA8, "*_LOCAL_ADDRESS_WIN10_UDP")}),
    # Named only because Volatility attaches classes to them; the image holds none.
    "_POOL_TRACKER_BIG_PAGES": (0x18, {"Va": (0x0, "u64"), "Key": (0x8, "u32"), "PoolType": (0xC, "u32"), "NumberOfBytes": (0x10, "u64")}),
    "_KMUTANT": (0x38, {}), "_DRIVER_OBJECT": (0x150, {}), "_ERESOURCE": (0x68, {}), "_CM_KEY_NODE": (0x50, {}), "_CM_KEY_VALUE": (0x18, {}), "_HMAP_ENTRY": (0x18, {}), "_OBJECT_SYMBOLIC_LINK": (0x28, {}),
    "_SHARED_CACHE_MAP": (0x228, {}), "_VACB": (0x28, {}), "_KTIMER": (0x40, {}), "_IMAGE_DOS_HEADER": (0x40, {}),
}
# Offsets from the kernel's base address. They are the same in every image, because Volatility picks a symbol file by GUID.
SYMBOLS = {
    "KdDebuggerDataBlock": (0x100000, None), "KdVersionBlock": (0x100400, "_DBGKD_GET_VERSION64"), "KeNumberProcessors": (0x100440, "uint"), "ObHeaderCookie": (0x100444, "u8"), "CmNtCSDVersion": (0x100448, "u32"),
    "PsInitialSystemProcess": (0x100450, "*_EPROCESS"), "PsActiveProcessHead": (0x100460, "_LIST_ENTRY"), "PsLoadedModuleList": (0x100470, "_LIST_ENTRY"), "CmpHiveListHead": (0x100480, "_LIST_ENTRY"),
    "MmProtectToValue": (0x100500, "u32[32]"), "ObpInfoMaskToOffset": (0x100600, "u8[256]"), "ObTypeIndexTable": (0x100800, "*_OBJECT_TYPE[256]"), "NtBuildLab": (0x101000, "char[32]"),
}
INFO_HEADERS = ["CREATOR_INFO", "NAME_INFO", "HANDLE_INFO", "QUOTA_INFO", "PROCESS_INFO", "AUDIT_INFO", "EXTENDED_INFO", "PADDING_INFO"]  # bit order of _OBJECT_HEADER.InfoMask
OBJECT_TYPES = ["Type", "Directory", "SymbolicLink", "Token", "Job", "Process", "Thread", "Event", "Mutant", "Semaphore", "Timer", "WindowStation", "Desktop", "Device", "Driver", "IoCompletion", "File", "Section", "Session", "Key", "ALPC Port"]
FIRST_TYPE = 2  # entry 0 of ObTypeIndexTable is null and entry 1 is a marker, as in Windows

# Privilege numbers of a token: what an account holds, and which of them are switched on from the start.
PRIVILEGES = {"SeTcbPrivilege": 7, "SeSecurityPrivilege": 8, "SeTakeOwnershipPrivilege": 9, "SeLoadDriverPrivilege": 10, "SeBackupPrivilege": 17, "SeRestorePrivilege": 18, "SeShutdownPrivilege": 19, "SeDebugPrivilege": 20,
              "SeChangeNotifyPrivilege": 23, "SeUndockPrivilege": 25, "SeImpersonatePrivilege": 29, "SeCreateGlobalPrivilege": 30, "SeIncreaseWorkingSetPrivilege": 33, "SeTimeZonePrivilege": 34}
USER_PRIVILEGES = ["SeShutdownPrivilege", "SeChangeNotifyPrivilege", "SeUndockPrivilege", "SeIncreaseWorkingSetPrivilege", "SeTimeZonePrivilege"]
SERVICE_PRIVILEGES = ["SeChangeNotifyPrivilege", "SeImpersonatePrivilege", "SeCreateGlobalPrivilege", "SeIncreaseWorkingSetPrivilege"]
# Image sizes of well-known DLLs, rounded; other files get a stable size from their name.
DLL_SIZES = {"ntdll.dll": 0x1F5000, "kernel32.dll": 0xBD000, "kernelbase.dll": 0x2C8000, "user32.dll": 0x1A1000, "gdi32.dll": 0x2A000, "msvcrt.dll": 0x9E000, "sechost.dll": 0x9B000, "rpcrt4.dll": 0x12A000,
             "combase.dll": 0x355000, "shell32.dll": 0x743000, "ws2_32.dll": 0x6B000, "wininet.dll": 0x4D6000}

PROTECTIONS = ["PAGE_NOACCESS", "PAGE_READONLY", "PAGE_EXECUTE", "PAGE_EXECUTE_READ", "PAGE_READWRITE", "PAGE_WRITECOPY", "PAGE_EXECUTE_READWRITE", "PAGE_EXECUTE_WRITECOPY"]
PROTECT_TO_VALUE = [value | extra if value != 1 else 1 for extra in (0, 0x200, 0x100, 0x400) for value in (0x01, 0x02, 0x10, 0x20, 0x04, 0x08, 0x40, 0x80)]


def describe_kind(kind: str) -> dict:
    """A kind in the notation above as a type descriptor of the symbol file."""
    if match := re.fullmatch(r"(.+)\[(\d+)\]", kind):
        return {"kind": "array", "count": int(match[2]), "subtype": describe_kind(match[1])}
    if kind.startswith("*"):
        return {"kind": "pointer", "subtype": describe_kind(kind[1:])}
    if match := re.fullmatch(r"(\w+):(\d+)\+(\d+)", kind):
        return {"kind": "bitfield", "bit_position": int(match[2]), "bit_length": int(match[3]), "type": describe_kind(match[1])}
    if kind in BASES:
        return {"kind": "base", "name": BASES[kind][0]}
    if kind in ENUMS:
        return {"kind": "enum", "name": kind}
    return {"kind": "union" if kind in UNIONS else "struct", "name": kind if kind in TYPES else _unknown(kind)}


def _unknown(name: str):
    raise KeyError(f"{name} is not in TYPES, BASES or ENUMS")


@functools.lru_cache(None)
def locate(type_name: str, path: str) -> tuple[int, str]:
    """``locate("_EPROCESS", "Pcb.DirectoryTableBase")`` -> (offset, kind)."""
    offset, kind = 0, type_name
    for part in path.split("."):
        step, kind = TYPES[kind][1][part]
        offset += step
    return offset, kind


def store(data: bytearray, offset: int, kind: str, value) -> None:
    """Writes ``value`` as ``kind``. A list head takes (next, previous) and a string takes (address, text)."""
    if isinstance(value, (bytes, bytearray)):
        data[offset:offset + len(value)] = value
    elif kind == "_LIST_ENTRY":
        struct.pack_into("<QQ", data, offset, *value)
    elif kind == "_UNICODE_STRING":
        length = len(value[1].encode("utf-16-le"))
        struct.pack_into("<HHIQ", data, offset, length, length + 2, 0, value[0])
    elif match := re.fullmatch(r"(\w+):(\d+)\+(\d+)", kind):
        size, mask = BASES[match[1]][1], (1 << int(match[3])) - 1
        word = int.from_bytes(data[offset:offset + size], "little") & ~(mask << int(match[2])) | (value & mask) << int(match[2])
        data[offset:offset + size] = word.to_bytes(size, "little")
    else:
        size, endian = (8, "little") if kind.startswith("*") or kind in {"_LARGE_INTEGER", "_EX_FAST_REF"} else (4, "little") if kind in ENUMS else (BASES[kind][1], BASES[kind][4])
        data[offset:offset + size] = (value & (1 << 8 * size) - 1).to_bytes(size, endian)


def record(type_name: str, fields: dict) -> bytes:
    """One structure as bytes: ``record("_CLIENT_ID", {"UniqueProcess": 4})``."""
    data = bytearray(TYPES[type_name][0])
    for path, value in fields.items():
        store(data, *locate(type_name, path), value)
    return bytes(data)


def symbol_file() -> bytes:
    """The symbol file (Intermediate Symbol Format 6) for every image of this module."""
    isf = {
        "metadata": {
            "format": "6.0.0",
            "producer": {"name": "VoltQuest synthetic teaching symbols: they match images from scripts/forensics_cases/lib/memory.py only, not a real Windows kernel", "version": "1.0.0", "datetime": "2026-01-01T00:00:00Z"},
            "windows": {"pdb": {"GUID": GUID.replace("-", ""), "age": AGE, "database": PDB, "machine_type": 0x8664}, "pe": {"major": 10, "minor": 0, "revision": BUILD, "build": 1}},
        },
        "base_types": {name: {"kind": kind, "size": size, "signed": signed, "endian": endian} for name, size, kind, signed, endian in BASES.values()},
        "user_types": {name: {"kind": "union" if name in UNIONS else "struct", "size": size, "fields": {field: {"offset": offset, "type": describe_kind(kind)} for field, (offset, kind) in fields.items()}} for name, (size, fields) in TYPES.items()},
        "enums": {name: {"base": "long", "size": 4, "constants": values} for name, values in ENUMS.items()},
        "symbols": {name: {"address": address, **({"type": describe_kind(kind)} if kind else {})} for name, (address, kind) in SYMBOLS.items()},
    }
    return (json.dumps(isf, indent=1) + "\n").encode()


# -- physical memory and page tables ---------------------------------------------------------------------------------
# 0x000000 a text that says what the file is; 0x001000 KUSER_SHARED_DATA; 0x1AD000 the kernel's top page table, where
# Volatility looks first; 0x200000 the kernel image in one 2 MB page; all other pages are handed out in a scattered order,
# because neighbouring virtual pages are rarely neighbours in physical memory.

KUSER_FRAME, KERNEL_ROOT, KERNEL_FRAME = 0x1000, 0x1AD000, 0x200000
KUSER_KERNEL, KUSER_USER = 0xFFFFF78000000000, 0x7FFE0000
VALID, WRITE, USER, ACCESSED, DIRTY, LARGE, GLOBAL, NO_EXECUTE = 0x1, 0x2, 0x4, 0x20, 0x40, 0x80, 0x100, 1 << 63
PROTOTYPE, TRANSITION = 0x400, 0x800  # software bits of an entry that is not valid
KERNEL_PAGE = VALID | WRITE | ACCESSED | DIRTY | GLOBAL | NO_EXECUTE


class OutOfFrames(Exception):
    """The machine needs more physical pages than the image size gives."""


def pick(seed: str, key, limit: int) -> int:
    """A stable number below ``limit``: the same machine and the same name give the same number."""
    return int.from_bytes(hashlib.sha256(f"{seed}|{key}".encode()).digest()[:8], "little") % limit


class Memory:
    def __init__(self, megabytes: int, seed: str):
        self.data = bytearray(megabytes << 20)
        # Pages from 0x150000 up to the kernel's page table stay unused, so that no process table is found before it.
        frames = [*range(0x10000, 0x150000, PAGE), *range(KERNEL_FRAME + LARGE_PAGE, len(self.data), PAGE)]
        step, first = 389, pick(seed, "frames", len(frames))
        self.frames = [frames[(first + i * step) % len(frames)] for i in range(len(frames))]  # 389 is prime: every page once
        assert len(set(self.frames)) == len(frames)
        self.used = 0

    def frame(self) -> int:
        if self.used == len(self.frames):
            raise OutOfFrames
        self.used += 1
        return self.frames[self.used - 1]

    def write(self, address: int, data: bytes) -> None:
        self.data[address:address + len(data)] = data


class Space:
    """One address space: four levels of page tables in physical memory, starting at ``root``."""

    def __init__(self, memory: Memory, root: int):
        self.memory, self.root, self.tables, self.pages, self.large = memory, root, {}, {}, {}

    def table(self, address: int, shift: int) -> int:
        """Physical address of the table whose entries each cover ``1 << shift`` bytes around ``address``."""
        if shift == 39:
            return self.root
        key = (shift, address >> shift + 9)
        if key not in self.tables:
            self.tables[key] = self.memory.frame()
            self.entry(address, shift + 9, self.tables[key] | VALID | WRITE | ACCESSED | DIRTY | (USER if address >> 47 == 0 else 0))
        return self.tables[key]

    def entry(self, address: int, shift: int, value: int) -> None:
        address &= (1 << 48) - 1
        self.memory.write(self.table(address, shift) + 8 * (address >> shift & 511), value.to_bytes(8, "little"))

    def map(self, address: int, frame: int, flags: int) -> None:
        self.entry(address, 12, frame | flags)
        self.pages[(address & (1 << 48) - 1) >> 12] = frame

    def map_large(self, address: int, frame: int, flags: int) -> None:
        self.entry(address, 21, frame | flags | LARGE)
        self.large[(address & (1 << 48) - 1) >> 21] = frame

    def physical(self, address: int) -> int:
        address &= (1 << 48) - 1
        if address >> 12 in self.pages:
            return self.pages[address >> 12] + (address & 0xFFF)
        return self.large[address >> 21] + (address & LARGE_PAGE - 1)

    def write(self, address: int, data: bytes) -> None:
        while data:
            size = PAGE - (address & 0xFFF)
            self.memory.write(self.physical(address), data[:size])
            address, data = address + size, data[size:]


class Pool:
    """Pool pages with x64 pool headers. Every owner gets its own small window of addresses, so an address does not depend
    on what other owners allocate. A block never crosses a page and the rest of a page is one free block."""

    def __init__(self, image: "_Image", name: str, base: int, *, slots: int, pages: int, paged: bool = False):
        self.image, self.name, self.base, self.slots, self.pages, self.kind = image, name, base, slots, pages, 3 if paged else 2
        self.taken, self.open, self.count = {}, {}, {}

    def _window(self, owner) -> int:
        number = self.count[owner] = self.count.get(owner, 0) + 1
        slot = pick(self.image.seed, (self.name, owner, number), self.slots)
        for step in range(self.slots):  # first free window after the preferred one
            if (slot + step) % self.slots not in self.taken:
                self.taken[(slot + step) % self.slots] = owner
                return self.base + (slot + step) % self.slots * self.pages * PAGE
        raise ValueError(f"No room left in the {self.name} pool for {owner}")

    def alloc(self, owner, tag: bytes, size: int, *, freed: bool = False) -> int:
        """Returns the address after the 16-byte pool header."""
        total = size + 16 + 15 & ~15
        assert total <= 4080, f"{tag} needs {size} bytes: more than one pool page"
        start, cursor, previous, room = self.open.get(owner) or (0, 0, 0, 0)
        if cursor + total > room:
            self._close(cursor, room, previous)
            start, previous = (start + PAGE, 0) if room and (start - self.base + PAGE) % (self.pages * PAGE) else (self._window(owner), 0)
            self.image.kernel.map(start, self.image.memory.frame(), KERNEL_PAGE)
            cursor, room = start, start + PAGE
        self._header(cursor, previous, total, 0 if freed else self.kind, tag)
        self.open[owner] = (start, cursor + total, total >> 4, room)
        return cursor + 16

    def _header(self, address: int, previous: int, total: int, kind: int, tag: bytes) -> None:
        self.image.kernel.write(address, record("_POOL_HEADER", {"PreviousSize": previous, "BlockSize": total >> 4, "PoolType": kind, "PoolTag": int.from_bytes(tag, "little")}))

    def _close(self, cursor: int, room: int, previous: int) -> None:
        if cursor < room:
            self._header(cursor, previous, room - cursor, 0, b"Free")

    def finish(self) -> None:
        for _, cursor, previous, room in self.open.values():
            self._close(cursor, room, previous)


class Block:
    """User memory under construction: addresses are known while bytes are still added, pages are mapped at the end."""

    def __init__(self, start: int):
        self.start, self.data = start, bytearray()

    def put(self, data: bytes, align: int = 16) -> int:
        self.data += bytes(-len(self.data) % align)
        self.data += data
        return self.start + len(self.data) - len(data)

    def at(self, address: int, data: bytes) -> None:
        self.data[address - self.start:address - self.start + len(data)] = data


# -- PE headers ------------------------------------------------------------------------------------------------------

def pe_header(size: int, *, stamp: dt.datetime, kind: str = "dll", entry: int = 0x1000, layout: tuple[int, int] | None = None, debug: tuple[int, int] = (0, 0)) -> bytes:
    """The header page of a 64-bit image: enough for tools to recognise it. There is no DOS stub code and no program.
    ``layout`` gives the addresses of .rdata and .data."""
    note = b"Synthetic image header for teaching. There is no program in this file.\0"
    rdata = 0x1000 + max(PAGE, size // 2 & ~0xFFF)
    rdata, data = layout or (rdata, rdata + max(PAGE, size // 8 & ~0xFFF))
    sections = [(b".text", rdata - 0x1000, 0x1000, 0x60000020), (b".rdata", data - rdata, rdata, 0x40000040), (b".data", max(PAGE, size // 8 & ~0xFFF), data, 0xC0000040)]
    characteristics, subsystem = {"dll": (0x2022, 2), "exe": (0x22, 2), "driver": (0x22, 1)}[kind]
    out = bytearray(b"MZ".ljust(0x3C, b"\0") + struct.pack("<I", 0x100) + note)
    out += bytes(0x100 - len(out))
    out += b"PE\0\0" + struct.pack("<HHIIIHH", 0x8664, len(sections), int(stamp.timestamp()), 0, 0, 240, characteristics)
    out += struct.pack("<HBBIIIIIQIIHHHHHHIIIIHHQQQQII", 0x20B, 14, 20, size // 2, size // 4, 0, entry, 0x1000, 0x180000000 if kind == "dll" else 0x140000000, 0x1000, 0x200, 10, 0, 10, 0, 10, 0, 0, size, 0x400, 0, subsystem, 0x4160, 0x100000, 0x1000, 0x100000, 0x1000, 0, 16)
    out += b"".join(struct.pack("<II", *(debug if index == 6 else (0, 0))) for index in range(16))
    for name, length, address, flags in sections:
        out += struct.pack("<8sIIIIIIHHI", name, length, address, length + 0x1FF & ~0x1FF, address, 0, 0, 0, 0, flags)
    return bytes(out)


# -- describing a machine --------------------------------------------------------------------------------------------

def dos_path(name: str) -> str:
    return name if "\\" in name else f"C:\\Windows\\System32\\{name}"


def process(pid: int, name: str, *, ppid: int, created: dt.datetime, path: str | None = None, command: str | None = None, user: str = SYSTEM, groups: list[str] | None = None, elevated: bool | None = None, session: int = 0,
            privileges: list[str] = (), exited: dt.datetime | None = None, threads: int | list[dict] = 1, modules: list = (), regions: list[dict] = (), handles: list[dict] = (), environment: dict | None = None, strings: list = (),
            title: str = "", directory: str = "C:\\Windows\\System32\\", hidden: bool = False, listed: bool | None = None, minimal: bool = False) -> dict:
    """One process. ``strings`` go into its heap: a ``str`` as UTF-16 (console text, window text), ``bytes`` as they are.

    ``hidden`` unlinks a running process from the active list (DKOM). An exited process is off the list too, and its pool
    block is marked free, unless ``listed=True`` (somebody still holds a handle to it). ``minimal`` is a process without
    user memory, like System or Registry. ``ntdll``, ``kernel32`` and ``KernelBase`` are always loaded. ``privileges`` names
    privileges that the process has switched on, for example SeDebugPrivilege."""
    if pid % 4 or not 0 < pid < 0xFFFF:
        raise ValueError(f"{name}: process ids are multiples of 4 below 65535, not {pid}")
    path = path or dos_path(name)
    if len(name.encode()) > 14:
        name = name.encode()[:14].decode(errors="ignore")  # _EPROCESS.ImageFileName has room for 14 bytes; the path keeps the full name
    if exited and exited < created:
        raise ValueError(f"{name} ({pid}) exits before it is created")
    return {"pid": pid, "ppid": ppid, "name": name, "path": path, "command": command if command is not None else path, "user": user, "groups": groups,
            "elevated": user == SYSTEM if elevated is None else elevated, "privileges": list(privileges), "session": session, "created": created, "exited": exited, "threads": threads, "modules": list(modules), "regions": list(regions), "handles": list(handles),
            "environment": dict(environment or {}), "strings": list(strings), "title": title, "directory": directory, "listed": (not hidden and exited is None) if listed is None else listed, "minimal": minimal}


def region(protection: str = "PAGE_READWRITE", content: bytes = b"", *, size: int | None = None, start: int | None = None, file: str | None = None, image: bool = False, paged_out: list[int] = (), transition: list[int] = (), written: bool = False) -> dict:
    """A region of a process. Without ``file`` it is private memory, as VirtualAlloc gives. ``content`` fills it from the
    start; pages after it were never touched. ``paged_out`` pages are not in memory, ``transition`` pages are on their way
    out but still readable (page numbers count from 0). ``written`` marks the pages as changed although the protection
    does not allow writing, which is what WriteProcessMemory leaves behind."""
    if protection not in PROTECTIONS:
        raise ValueError(f"Unknown protection {protection}")
    return {"protection": protection, "content": content, "size": (size or max(len(content), 1)) + PAGE - 1 & ~(PAGE - 1), "start": start, "file": file, "image": image, "paged_out": list(paged_out), "transition": list(transition), "written": written}


def module(path: str, *, size: int | None = None, base: int | None = None, loaded: dt.datetime | None = None, linked: bool = True) -> dict:
    """A DLL. ``linked=False`` keeps it out of the loader's three lists, so that only its region shows it."""
    return {"path": dos_path(path), "size": size, "base": base, "loaded": loaded, "linked": linked}


def thread(*, start: int | None = None, created: dt.datetime | None = None) -> dict:
    """A thread with its own start address, for example one that starts in a private region."""
    return {"start": start, "created": created}


def handle(kind: str, name: str = "", *, access: int = 0x1F0003, pid: int | None = None) -> dict:
    """An open handle. File names may be DOS paths or ``\\Device\\...``; Key names start with MACHINE or USER; Process and
    Thread handles name a ``pid``."""
    if kind not in OBJECT_TYPES:
        raise ValueError(f"Unknown object type {kind}")
    return {"kind": kind, "name": name, "access": access, "pid": pid}


def driver(path: str, *, size: int = 0x20000, listed: bool = True) -> dict:
    """A kernel module. ``listed=False`` unlinks it, so that only a pool scan finds it."""
    return {"path": path if "\\" in path else f"\\SystemRoot\\System32\\drivers\\{path}", "size": size, "listed": listed}


def connection(protocol: str, local: tuple[str, int], remote: tuple[str, int] | None = None, *, pid: int, created: dt.datetime, state: str = "") -> dict:
    """``connection("TCP", ("10.0.0.5", 49812), ("203.0.113.9", 443), pid=..., created=..., state="ESTABLISHED")``. A TCP entry
    without ``remote`` listens. ``("::", port)`` accepts IPv4 and IPv6, as Windows does."""
    if protocol not in {"TCP", "UDP"}:
        raise ValueError("protocol is TCP or UDP")
    state = state or ("" if protocol == "UDP" else "ESTABLISHED" if remote else "LISTENING")
    if protocol == "TCP" and state not in ENUMS["TCPStateEnum"]:
        raise ValueError(f"Unknown TCP state {state}")
    return {"protocol": protocol, "local": (str(ipaddress.ip_address(local[0])), local[1]), "remote": (str(ipaddress.ip_address(remote[0])), remote[1]) if remote else None, "state": state, "pid": pid, "created": created}


DRIVERS = [("\\SystemRoot\\system32\\hal.dll", 0x6000), ("\\SystemRoot\\system32\\kd.dll", 0xB000), ("\\SystemRoot\\System32\\drivers\\CLFS.SYS", 0x6A000), ("\\SystemRoot\\System32\\drivers\\FLTMGR.SYS", 0x72000), ("\\SystemRoot\\System32\\drivers\\ndis.sys", 0x16E000),
           ("\\SystemRoot\\System32\\drivers\\Ntfs.sys", 0x2D9000), ("\\SystemRoot\\System32\\drivers\\tcpip.sys", 0x2EA000), ("\\SystemRoot\\System32\\drivers\\afd.sys", 0xA5000), ("\\SystemRoot\\System32\\win32k.sys", 0x9A000), ("\\SystemRoot\\System32\\drivers\\srv2.sys", 0xCC000)]


def windows_machine(host: str, *, booted: dt.datetime, captured: dt.datetime, user: str, sid: str, logon: dt.datetime, domain: str | None = None, processors: int = 2, seed: str | None = None, size_mb: int | None = None) -> dict:
    """A machine with the processes and drivers that a Windows 10 desktop always runs. Add your own to ``world["processes"]``,
    ``world["drivers"]`` and ``world["connections"]``. explorer.exe is process 4716; its parent, userinit.exe, has left."""
    at = lambda moment, seconds: moment + dt.timedelta(seconds=seconds)  # noqa: E731
    windows, system32 = "C:\\Windows", "C:\\Windows\\System32"
    env = {"USERNAME": user, "USERDOMAIN": domain or host, "USERPROFILE": f"C:\\Users\\{user}", "APPDATA": f"C:\\Users\\{user}\\AppData\\Roaming", "TEMP": f"C:\\Users\\{user}\\AppData\\Local\\Temp", "SESSIONNAME": "Console"}
    service = lambda pid, group, seconds, account=SYSTEM, threads=2, extra=(): process(pid, "svchost.exe", ppid=648, created=at(booted, seconds), command=f"C:\\Windows\\system32\\svchost.exe -k {group}", user=account, threads=threads, modules=["sechost.dll", "RPCRT4.dll", *extra])  # noqa: E731
    desktop = ["USER32.dll", "GDI32.dll", "msvcrt.dll"]
    return {
        "host": host, "seed": seed or host, "booted": booted, "captured": captured, "processors": processors, "size_mb": size_mb, "user_environment": env,
        "drivers": [driver(path, size=size) for path, size in DRIVERS],
        "connections": [connection("TCP", ("0.0.0.0", 135), pid=884, created=at(booted, 16.4)), connection("TCP", ("::", 445), pid=4, created=at(booted, 19.1)), connection("UDP", ("::", 5353), pid=1216, created=at(booted, 21.7))],
        "processes": [
            process(4, "System", ppid=0, created=booted, threads=8, minimal=True, session=0),
            process(92, "Registry", ppid=4, created=at(booted, -3.2), threads=4, minimal=True),
            process(332, "smss.exe", ppid=4, created=at(booted, 0.4), path="\\SystemRoot\\System32\\smss.exe", threads=2),
            process(436, "csrss.exe", ppid=424, created=at(booted, 5.1), command=f"{system32}\\csrss.exe ObjectDirectory=\\Windows SharedSection=1024,20480,768 Windows=On", threads=3),
            process(512, "wininit.exe", ppid=424, created=at(booted, 5.6), command="wininit.exe", threads=1),
            process(520, "csrss.exe", ppid=504, created=at(booted, 5.7), command=f"{system32}\\csrss.exe ObjectDirectory=\\Windows SharedSection=1024,20480,768 Windows=On", session=1, threads=3),
            process(604, "winlogon.exe", ppid=504, created=at(booted, 5.9), command="winlogon.exe", session=1, threads=2, modules=["USER32.dll"]),
            process(648, "services.exe", ppid=512, created=at(booted, 6.0), threads=3, modules=["RPCRT4.dll"]),
            process(668, "lsass.exe", ppid=512, created=at(booted, 6.1), threads=4, modules=["lsasrv.dll", "RPCRT4.dll", "samsrv.dll"]),
            service(780, "DcomLaunch -p", 6.9, extra=["umpnpmgr.dll"]), service(884, "RPCSS -p", 7.2, NETWORK_SERVICE, extra=["rpcss.dll"]), service(1044, "netsvcs -p", 7.9, threads=4, extra=["schedsvc.dll"]),
            process(1020, "dwm.exe", ppid=604, created=at(booted, 7.6), command='"dwm.exe"', user="S-1-5-90-0-1", session=1, threads=2, modules=["dwmcore.dll"]), service(1216, "NetworkService -p", 8.3, NETWORK_SERVICE, extra=["dnsrslvr.dll", "WS2_32.dll"]),
            process(3988, "sihost.exe", ppid=1044, created=at(logon, 1.2), command="sihost.exe", user=sid, session=1, threads=2, modules=desktop, environment=env),
            process(4716, "explorer.exe", ppid=4680, created=at(logon, 2.5), path=f"{windows}\\explorer.exe", command=f"{windows}\\Explorer.EXE", user=sid, session=1, threads=6, modules=[*desktop, "SHELL32.dll", "combase.dll"], environment=env, directory=f"{windows}\\",
                    handles=[handle("File", f"C:\\Users\\{user}\\Desktop", access=0x100001), handle("Key", f"USER\\{sid}\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Explorer", access=0x20019)]),
        ],
    }


def find(world: dict, who: int | str) -> dict:
    """The process with this pid, or the first one with this name."""
    for item in world["processes"]:
        if who in (item["pid"], item["name"]):
            return item
    raise KeyError(f"No process {who} on {world['host']}")


def later_world(world: dict, *, captured: dt.datetime, start: list[dict] = (), exits: dict[int, dt.datetime] | None = None, connections: list[dict] = (), closed: list[tuple[str, int]] = (), changes: dict[int, dict] | None = None) -> dict:
    """The same machine at a later moment, for a second ``memory_image``. ``start`` adds processes, ``exits`` maps a pid to
    its end (its connections go too), ``connections`` are added, ``closed`` lists local (address, port) pairs that are gone and
    ``changes`` maps a pid to fields to replace; lists (strings, regions, handles, modules) are appended to instead."""
    if captured <= world["captured"]:
        raise ValueError("A later snapshot must be captured after the first one")
    new = copy.deepcopy(world)
    new["captured"] = captured
    for pid, moment in (exits or {}).items():
        find(new, pid).update(exited=moment, listed=False)
    for pid, fields in (changes or {}).items():
        item = find(new, pid)
        for key, value in fields.items():
            item[key] = item[key] + list(value) if isinstance(item[key], list) else value
    gone = {(str(ipaddress.ip_address(address)), port) for address, port in closed}
    new["connections"] = [c for c in new["connections"] if c["pid"] not in (exits or {}) and c["local"] not in gone] + list(connections)
    new["processes"] += list(start)
    return new


# -- the image -------------------------------------------------------------------------------------------------------

def memory_image(world: dict) -> tuple[bytes, bytes]:
    """``(raw image, symbol file)`` for a machine. Without ``size_mb`` the smallest of 8, 12 and 16 MB that fits is used."""
    for megabytes in [world["size_mb"]] if world.get("size_mb") else (8, 12, 16):
        try:
            return _Image(world, megabytes).build(), symbol_file()
        except OutOfFrames:
            continue
    raise ValueError(f"{world['host']} does not fit into {megabytes} MB: use fewer processes, threads or modules, or smaller region contents")


class _Image:
    def __init__(self, world: dict, megabytes: int):
        pids = [item["pid"] for item in world["processes"]]
        if len(set(pids)) != len(pids) or 4 not in pids:
            raise ValueError("Every process needs its own pid, and System has to be 4")
        self.world, self.seed = world, str(world["seed"])
        self.processes = sorted(copy.deepcopy(world["processes"]), key=lambda item: (item["pid"] != 4, item["created"]))  # the active list is in order of creation
        self.memory = Memory(megabytes, self.seed)
        self.kernel = Space(self.memory, KERNEL_ROOT)
        self.self_map = 0x181 + pick(self.seed, "self map", 0x3F)
        self.base = 0xFFFFF80000000000 + (1 + pick(self.seed, "kernel base", 0x3FFF)) * LARGE_PAGE
        nonpaged = 0xFFFFA58000000000 + (pick(self.seed, "nonpaged pool", 500) << 30)
        paged = 0xFFFFBE8000000000 + (pick(self.seed, "paged pool", 500) << 30)
        window = lambda index: nonpaged + index * 0x1000000  # noqa: E731  16 MB of addresses per pool
        self.objects = Pool(self, "objects", window(0), slots=512, pages=4)
        self.threads = Pool(self, "threads", window(1), slots=256, pages=16)
        self.vads = Pool(self, "vads", window(2), slots=512, pages=2)
        self.files = Pool(self, "files", window(3), slots=1024, pages=1)
        self.loaded = Pool(self, "modules", window(4), slots=512, pages=1)
        self.network = Pool(self, "network", window(5), slots=256, pages=2)
        self.names = Pool(self, "names", paged, slots=1024, pages=1, paged=True)
        self.tables = paged + 0x1000000  # handle tables take whole pages
        self.cookie = pick(self.seed, "cookie", 256)
        self.file_objects, self.devices, self.kcbs, self.shared, self.sessions, self.image_frames, self.bases, self.tids = {}, {}, {}, {}, {}, {}, {}, set(pids)
        self.next_dll = 0x7FFE00000000 + (0x100 + pick(self.seed, "dll base", 0xC00)) * 0x10000

    def build(self) -> bytes:
        self.memory.write(0, (f"VoltQuest synthetic memory image\r\nMachine: {self.world['host']} (fictional)\r\nMoment: {iso(self.world['captured'])}\r\nGenerated teaching data. This is not a capture of a real system.\r\n"
                              f"Symbol file: {SYMBOL_FILE_NAME}, {PDB} GUID {GUID} age {AGE}\r\n").encode())
        self.shared_data()
        self.kernel_image()
        self.object_types()
        for item in self.processes:
            self.allocate(item)
        self.active_list()
        for item in self.processes:
            self.fill(item)
        self.modules()
        self.connections()
        self.finish()
        return bytes(self.memory.data)

    # -- helpers ---------------------------------------------------------------------------------
    def symbol(self, name: str) -> int:
        return self.base + SYMBOLS[name][0]

    def text(self, owner, text: str, tag: bytes = b"ObNm") -> tuple[int, str]:
        """A UTF-16 string in paged pool, as (address, text) for a _UNICODE_STRING."""
        data = text.encode("utf-16-le") + b"\0\0"
        address = self.names.alloc(owner, tag, len(data))
        self.kernel.write(address, data)
        return address, text

    def object(self, pool: Pool, owner, tag: bytes, kind: str, size: int, *, name: str = "", quota: bool = False, freed: bool = False, handles: int = 1) -> int:
        """Allocates an executive object with its headers and returns the address of its body."""
        mask = (2 if name else 0) | (8 if quota else 0)
        optional = sum(TYPES[f"_OBJECT_HEADER_{INFO_HEADERS[bit]}"][0] for bit in range(8) if mask >> bit & 1)
        header = pool.alloc(owner, tag, optional + 0x30 + size, freed=freed) + optional
        if name:  # the header with the lower bit is nearer to the object
            self.kernel.write(header - 0x20, record("_OBJECT_HEADER_NAME_INFO", {"Name": self.text(owner, name), "ReferenceCount": 1}))
        if quota:
            self.kernel.write(header - optional, record("_OBJECT_HEADER_QUOTA_INFO", {"PagedPoolCharge": 0x1000, "NonPagedPoolCharge": size}))
        index = FIRST_TYPE + OBJECT_TYPES.index(kind)
        self.kernel.write(header, record("_OBJECT_HEADER", {"PointerCount": 0 if freed else handles + 1, "HandleCount": 0 if freed else handles, "TypeIndex": index ^ (header >> 8 & 0xFF) ^ self.cookie, "InfoMask": mask}))
        return header + 0x30

    def device_path(self, path: str) -> tuple[str, str]:
        """(device name, path on the device) of a DOS path or a \\Device path."""
        if match := re.fullmatch(r"\\Device\\([^\\]+)(.*)", path):
            return match[1], match[2] or "\\"
        if path.lower().startswith("\\systemroot"):
            path = "C:\\Windows" + path[len("\\SystemRoot"):]
        return "HarddiskVolume3", path[2:] if path[1:2] == ":" else path

    def file_object(self, pool: Pool, owner, path: str, access: int = 0x120089) -> int:
        device, name = self.device_path(path)
        if device not in self.devices:
            self.devices[device] = self.object(self.files, ("device", device), b"Devi", "Device", TYPES["_DEVICE_OBJECT"][0], name=device)
            self.kernel.write(self.devices[device], record("_DEVICE_OBJECT", {"Type": 3, "Size": TYPES["_DEVICE_OBJECT"][0]}))
        body = self.object(pool, owner, b"File", "File", TYPES["_FILE_OBJECT"][0])
        self.kernel.write(body, record("_FILE_OBJECT", {"Type": 5, "Size": TYPES["_FILE_OBJECT"][0], "DeviceObject": self.devices[device], "FileName": self.text(owner, name, b"IoNm"),
                                                        "ReadAccess": access & 1, "WriteAccess": access >> 1 & 1, "DeleteAccess": access >> 16 & 1, "SharedRead": 1}))
        return body

    # -- the kernel ------------------------------------------------------------------------------
    def shared_data(self) -> None:
        """KUSER_SHARED_DATA: one physical page, seen by the kernel at one address and by every process at another."""
        uptime = filetime(self.world["captured"]) - filetime(self.world["booted"])
        halves = lambda value: struct.pack("<Iii", value & 0xFFFFFFFF, value >> 32, value >> 32)  # noqa: E731
        self.memory.write(KUSER_FRAME, record("_KUSER_SHARED_DATA", {"InterruptTime": halves(uptime), "SystemTime": halves(filetime(self.world["captured"])), "NtSystemRoot": "C:\\Windows".encode("utf-16-le"),
                                                                     "NtBuildNumber": 0xF0000000 | BUILD, "NtProductType": 1, "NtMajorVersion": 10, "NtMinorVersion": 0}))
        self.kernel.map(KUSER_KERNEL, KUSER_FRAME, KERNEL_PAGE)

    def kernel_image(self) -> None:
        """ntoskrnl.exe as one 2 MB page: headers, one RET instruction, the debug record and the global variables."""
        self.kernel.map_large(self.base, KERNEL_FRAME, VALID | WRITE | ACCESSED | DIRTY | GLOBAL)
        self.kernel_stamp = dt.datetime(2026, 1, 1, tzinfo=dt.timezone.utc)
        write = lambda offset, data: self.kernel.write(self.base + offset, data)  # noqa: E731
        write(0, pe_header(LARGE_PAGE, stamp=self.kernel_stamp, kind="driver", layout=(0x80000, 0x100000), debug=(0x80000, 28)))
        write(0x1000, b"\xc3")
        head, rest = GUID.split("-")[:3], bytes.fromhex("".join(GUID.split("-")[3:]))
        rsds = b"RSDS" + struct.pack("<IHH", *(int(part, 16) for part in head)) + rest + struct.pack("<I", AGE) + PDB.encode() + b"\0"
        write(0x80000, struct.pack("<IIHHIIII", 0, int(self.kernel_stamp.timestamp()), 0, 0, 2, len(rsds), 0x80020, 0x80020) + bytes(4) + rsds)
        block = bytearray(0x340)
        struct.pack_into("<QQ4sIQ", block, 0, self.symbol("KdDebuggerDataBlock"), self.symbol("KdDebuggerDataBlock"), b"KDBG", len(block), self.base)
        for offset, name in ((0x48, "PsLoadedModuleList"), (0x50, "PsActiveProcessHead"), (0x208, "NtBuildLab"), (0x268, "CmNtCSDVersion")):
            struct.pack_into("<Q", block, offset, self.symbol(name))
        self.kernel.write(self.symbol("KdDebuggerDataBlock"), bytes(block))
        self.kernel.write(self.symbol("KdVersionBlock"), record("_DBGKD_GET_VERSION64", {"MajorVersion": 15, "MinorVersion": BUILD, "MachineType": 0x8664, "KernBase": self.base, "PsLoadedModuleList": self.symbol("PsLoadedModuleList"), "DebuggerDataList": self.symbol("KdDebuggerDataBlock")}))
        self.kernel.write(self.symbol("KeNumberProcessors"), struct.pack("<I", self.world["processors"]))
        self.kernel.write(self.symbol("ObHeaderCookie"), bytes([self.cookie]))
        self.kernel.write(self.symbol("NtBuildLab"), BUILD_LAB.encode() + b"\0")
        self.kernel.write(self.symbol("MmProtectToValue"), struct.pack("<32I", *PROTECT_TO_VALUE))
        # Distance from an object header back to the optional header with the highest bit of the mask.
        self.kernel.write(self.symbol("ObpInfoMaskToOffset"), bytes(min(255, sum(TYPES[f"_OBJECT_HEADER_{name}"][0] for bit, name in enumerate(INFO_HEADERS) if mask >> bit & 1)) for mask in range(256)))
        for name in ("PsActiveProcessHead", "PsLoadedModuleList", "CmpHiveListHead"):
            self.kernel.write(self.symbol(name), struct.pack("<QQ", self.symbol(name), self.symbol(name)))

    def object_types(self) -> None:
        table = [0, 0xBAD0B0B0]
        for index, name in enumerate(OBJECT_TYPES, FIRST_TYPE):
            body = self.object(self.objects, "object types", b"ObjT", "Type", TYPES["_OBJECT_TYPE"][0], name=name)
            self.kernel.write(body, record("_OBJECT_TYPE", {"TypeList": (body, body), "Name": self.text("object types", name), "Index": index}))
            table.append(body)
        self.kernel.write(self.symbol("ObTypeIndexTable"), struct.pack(f"<{len(table)}Q", *table))

    def modules(self) -> None:
        """Kernel modules: one tagged entry each, and the header page of each image."""
        size, links, base = TYPES["_LDR_DATA_TABLE_ENTRY"][0], [], self.base + 0x40000000
        for index, item in enumerate([driver("\\SystemRoot\\system32\\ntoskrnl.exe", size=LARGE_PAGE), *self.world["drivers"]]):
            name, owner = item["path"].split("\\")[-1], ("module", item["path"])
            entry = self.loaded.alloc(owner, b"MmLd", size)
            if index:
                self.kernel.map(base, self.memory.frame(), VALID | ACCESSED | GLOBAL | NO_EXECUTE)
                self.kernel.write(base, pe_header(item["size"], stamp=self.kernel_stamp, kind="driver"))
            address = base if index else self.base
            self.kernel.write(entry, record("_LDR_DATA_TABLE_ENTRY", {"DllBase": address, "EntryPoint": address + 0x1000, "SizeOfImage": item["size"], "FullDllName": self.text(owner, item["path"], b"MmLd"), "BaseDllName": self.text(owner, name, b"MmLd"),
                                                                      "ObsoleteLoadCount": 1, "TimeDateStamp": int(self.kernel_stamp.timestamp())}))
            if item["listed"]:
                links.append(entry)
            if index:
                base += item["size"] + 0x1FFFF & ~0xFFFF
        self.link(self.symbol("PsLoadedModuleList"), links)

    def link(self, head: int, nodes: list[int], write=None) -> None:
        """Joins list entries into the circular list that starts at ``head``."""
        ring = [head, *nodes]
        for index, node in enumerate(ring):
            (write or self.kernel.write)(node, struct.pack("<QQ", ring[(index + 1) % len(ring)], ring[index - 1]))

    # -- processes -------------------------------------------------------------------------------
    def allocate(self, item: dict) -> None:
        """Reserves the process object and its page table, so that others can point to it."""
        freed = item["exited"] is not None and not item["listed"]
        item["address"] = self.object(self.objects, ("process", item["pid"]), b"Proc", "Process", TYPES["_EPROCESS"][0], quota=True, freed=freed, handles=2)
        item["space"] = self.kernel if item["pid"] == 4 else Space(self.memory, self.memory.frame())
        item["alive"] = item["exited"] is None

    def active_list(self) -> None:
        """Links the listed processes. An unlinked one keeps the pointers it had: they still name its old neighbours, but
        the neighbours no longer point back. That is what DKOM leaves behind, and what a freed block keeps by accident."""
        head, field = self.symbol("PsActiveProcessHead"), locate("_EPROCESS", "ActiveProcessLinks")[0]
        nodes = [item["address"] + field for item in self.processes]
        listed = [node for node, item in zip(nodes, self.processes) if item["listed"]]
        for index, item in enumerate(self.processes):
            before = next((node for node, other in reversed(list(zip(nodes[:index], self.processes))) if other["listed"]), head)
            after = next((node for node, other in zip(nodes[index + 1:], self.processes[index + 1:]) if other["listed"]), head)
            item["links"] = (after, before)
        self.kernel.write(head, struct.pack("<QQ", listed[0], listed[-1]))
        self.kernel.write(self.symbol("PsInitialSystemProcess"), struct.pack("<Q", self.processes[0]["address"]))

    def fill(self, item: dict) -> None:
        owner, address = ("process", item["pid"]), item["address"]
        head = address + locate("_EPROCESS", "ThreadListHead")[0]
        device, tail = self.device_path(item["path"])
        audit = self.names.alloc(owner, b"SeOp", 0x10)
        self.kernel.write(audit, record("_OBJECT_NAME_INFORMATION", {"Name": self.text(owner, "" if item["minimal"] else f"\\Device\\{device}{tail}", b"SeOp")}))
        fields = {"Pcb.DirectoryTableBase": item["space"].root, "UniqueProcessId": item["pid"], "ActiveProcessLinks": item["links"], "CreateTime": filetime(item["created"]), "ExitTime": filetime(item["exited"]), "InheritedFromUniqueProcessId": item["ppid"],
                  "ImageFileName": item["name"].encode()[:14], "SeAuditProcessCreationInfo.ImageFileName": audit, "ThreadListHead": (head, head)}
        if item["alive"]:
            fields |= {"Token": self.token(item) | 7, "Session": 0 if item["minimal"] or item["name"] == "smss.exe" else self.session(item["session"])}
            regions = [] if item["minimal"] else self.user_memory(item)
            starts = self.create_threads(item, head)
            fields |= {"ThreadListHead": (starts[0], starts[-1]), "ActiveThreads": len(starts), "Peb": item.get("peb", 0), "VadRoot.Root": self.vad_tree(owner, regions), "VadCount": len(regions), "ObjectTable": self.handle_table(item)}
        self.kernel.write(address, record("_EPROCESS", fields))

    def session(self, number: int) -> int:
        if number not in self.sessions:
            self.sessions[number] = self.objects.alloc(("session", number), b"Sess", TYPES["_MM_SESSION_SPACE"][0])
            self.kernel.write(self.sessions[number], record("_MM_SESSION_SPACE", {"SessionId": number}))
        return self.sessions[number]

    def token(self, item: dict) -> int:
        """The access token: the user, the groups and the integrity level as security identifiers, and the privileges."""
        user = item["user"]
        held = list(PRIVILEGES) if user == SYSTEM or item["elevated"] else SERVICE_PRIVILEGES if user in {LOCAL_SERVICE, NETWORK_SERVICE} else USER_PRIVILEGES
        bits = lambda names: sum(1 << PRIVILEGES[name] for name in set(names))  # noqa: E731
        default = ["SeChangeNotifyPrivilege", *(["SeTcbPrivilege", "SeDebugPrivilege", "SeImpersonatePrivilege", "SeCreateGlobalPrivilege"] if user == SYSTEM else [])]
        groups = item["groups"] if item["groups"] is not None else (["S-1-1-0", "S-1-5-11"] + ([] if user in {SYSTEM, LOCAL_SERVICE, NETWORK_SERVICE} else ["S-1-5-32-545", "S-1-5-4"]) + (["S-1-5-32-544"] if item["elevated"] else []))
        level = "S-1-16-16384" if user in {SYSTEM, LOCAL_SERVICE, NETWORK_SERVICE} else "S-1-16-12288" if item["elevated"] else "S-1-16-8192"
        owner, sids = ("process", item["pid"]), [user, *groups, level]
        body = self.object(self.objects, owner, b"Toke", "Token", TYPES["_TOKEN"][0])
        table = self.names.alloc(owner, b"SeTk", 16 * len(sids))
        for index, sid in enumerate(sids):
            _, revision, authority, *parts = sid.split("-")
            data = struct.pack("<BB", int(revision), len(parts)) + int(authority).to_bytes(6, "big") + struct.pack(f"<{len(parts)}I", *map(int, parts))
            place = self.names.alloc(owner, b"SeSd", len(data))
            self.kernel.write(place, data)
            self.kernel.write(table + 16 * index, record("_SID_AND_ATTRIBUTES", {"Sid": place, "Attributes": 0x60 if sid == level else 7 if index else 0}))
        self.kernel.write(body, record("_TOKEN", {"Privileges.Present": bits([*held, *item["privileges"]]), "Privileges.Enabled": bits([*default, *item["privileges"]]), "Privileges.EnabledByDefault": bits(default),
                                                  "SessionId": item["session"], "UserAndGroupCount": len(sids), "UserAndGroups": table}))
        return body

    def create_threads(self, item: dict, head: int) -> list[int]:
        """Thread objects; returns their list entries. User threads start in ntdll and then in the program."""
        wanted = [thread() for _ in range(item["threads"])] if isinstance(item["threads"], int) else item["threads"]
        field, nodes = locate("_ETHREAD", "ThreadListEntry")[0], []
        for index, spec in enumerate(wanted or [thread()]):
            tid = 4 * (1 + pick(self.seed, ("tid", item["pid"], index), 0x2FFF))
            while tid in self.tids:
                tid += 4
            self.tids.add(tid)
            body = self.object(self.threads, ("process", item["pid"]), b"Thre", "Thread", TYPES["_ETHREAD"][0])
            system = item["minimal"]
            start = spec["start"] or (self.base + 0x1000 if system else item["entry"])
            self.kernel.write(body, record("_ETHREAD", {"Tcb.State": 5, "Tcb.Process": item["address"], "CreateTime": filetime(spec["created"] or item["created"] + dt.timedelta(milliseconds=index and 40 + 90 * index)),
                                                        "StartAddress": start if system else item["ntdll"] + 0x1000, "Win32StartAddress": start, "Cid.UniqueProcess": item["pid"], "Cid.UniqueThread": tid}))
            item.setdefault("thread", body)
            nodes.append(body + field)
        for index, node in enumerate(nodes):
            self.kernel.write(node, struct.pack("<QQ", nodes[index + 1] if index + 1 < len(nodes) else head, nodes[index - 1] if index else head))
        return nodes

    # -- user memory -----------------------------------------------------------------------------
    def user_memory(self, item: dict) -> list[dict]:
        """Fills the user half of an address space and returns its regions in address order."""
        pid, space, seed = item["pid"], item["space"], self.seed
        # Classic layout: stack and environment block low, heap in the middle, the program and its DLLs at the top.
        low = 0x1000000000 + pick(seed, (pid, "stack"), 0x6000) * 0x1000000
        heap = Block(0x10000000000 + pick(seed, (pid, "heap"), 0xFFFF) * 0x1000000)
        program = 0x7FF600000000 + pick(seed, ("program", item["path"]), 0x1FFF) * 0x100000
        peb, stack = low + 0x3D000, low + 0x400000
        images = self.images(item, program)
        heap.put(bytes(PAGE))  # the first page of a heap holds its own bookkeeping, which we leave empty
        string = lambda text: (heap.put(text.encode("utf-16-le") + b"\0\0", 8), text)  # noqa: E731
        parameters = heap.put(bytes(TYPES["_RTL_USER_PROCESS_PARAMETERS"][0]))
        directory, image_path, command, title, station = (string(text) for text in (item["directory"], item["path"], item["command"], item["title"] or item["path"], "Winsta0\\Default" if item["session"] else ""))
        variables = {"ALLUSERSPROFILE": "C:\\ProgramData", "COMPUTERNAME": self.world["host"], "NUMBER_OF_PROCESSORS": str(self.world["processors"]), "OS": "Windows_NT", "Path": "C:\\Windows\\system32;C:\\Windows", "SystemDrive": "C:", "SystemRoot": "C:\\Windows",
                     "USERNAME": f"{self.world['host']}$", "windir": "C:\\Windows"} | item["environment"]
        environment = ("".join(f"{key}={variables[key]}\0" for key in sorted(variables, key=str.lower)) + "\0").encode("utf-16-le")
        block = heap.put(environment)
        heap.at(parameters, record("_RTL_USER_PROCESS_PARAMETERS", {"MaximumLength": 0x800, "Length": 0x800, "CurrentDirectory.DosPath": directory, "ImagePathName": image_path, "CommandLine": command, "Environment": block, "EnvironmentSize": len(environment), "WindowTitle": title, "DesktopInfo": station}))
        loader = self.loader_lists(item, heap, images)
        heap.put(b"", PAGE)
        for text in item["strings"]:
            heap.put(b"", 16)
            heap.put(bytes(16) + (text if isinstance(text, (bytes, bytearray)) else text.encode("utf-16-le")) + b"\0\0", 16)
        if len(heap.data) > 0x100000:
            raise ValueError(f"{item['name']} ({pid}): strings, environment and module names need more than the 1 MB heap. Put large text into a region")
        item["peb"], item["entry"], item["ntdll"] = peb, images[0]["base"] + 0x1000, images[1]["base"]
        block = record("_PEB", {"ImageBaseAddress": images[0]["base"], "Ldr": loader, "ProcessParameters": parameters, "NumberOfProcessors": self.world["processors"], "OSMajorVersion": 10, "OSMinorVersion": 0, "OSBuildNumber": BUILD, "SessionId": item["session"]})

        private = lambda start, size, content, at=0: region("PAGE_READWRITE", content, size=size, start=start) | {"at": at}  # noqa: E731
        regions = [region("PAGE_READONLY", size=PAGE, start=KUSER_USER) | {"frame": KUSER_FRAME}, private(low, 0x200000, block, peb - low), private(stack, 0x100000, struct.pack("<4Q", peb, parameters, item["entry"], 0), 0xFF000), private(heap.start, 0x100000, bytes(heap.data))]
        regions += [region("PAGE_EXECUTE_WRITECOPY", size=image["size"], start=image["base"], file=image["path"], image=True) | {"frame": self.image_frame(image)} for image in images]
        for index, extra in enumerate(item["regions"]):
            regions.append(extra | {"start": extra["start"] if extra["start"] is not None else heap.start + 0x10000000 * (index + 1) + pick(seed, (pid, "region", index), 0x800) * 0x10000})
        regions.sort(key=lambda one: one["start"])
        for one, other in zip(regions, regions[1:]):
            if one["start"] + one["size"] > other["start"]:
                raise ValueError(f"{item['name']} ({pid}): the regions at {one['start']:#x} and {other['start']:#x} overlap")
        for one in regions:
            self.map_region(space, one)
        return regions

    def images(self, item: dict, program: int) -> list[dict]:
        """The program and its DLLs with their load addresses. A DLL has one address in all processes until the next boot."""
        out, seen = [{"path": item["path"], "size": 0x40000 + pick(self.seed, item["path"], 0x60) * 0x10000, "base": program, "loaded": None, "linked": True}], {item["path"].lower()}
        for wanted in ["ntdll.dll", "KERNEL32.DLL", "KERNELBASE.dll", *item["modules"]]:
            spec = dict(module(wanted) if isinstance(wanted, str) else wanted)
            if spec["path"].lower() in seen:
                continue
            seen.add(spec["path"].lower())
            name = spec["path"].split("\\")[-1].lower()
            spec["size"] = (spec["size"] or DLL_SIZES.get(name) or 0x20000 + pick("dll size", name, 0x60) * 0x4000) + 0xFFF & ~0xFFF
            if spec["base"] is None:
                if spec["path"].lower() not in self.bases:
                    self.bases[spec["path"].lower()], self.next_dll = self.next_dll, self.next_dll + spec["size"] + 0x1FFFF & ~0xFFFF
                spec["base"] = self.bases[spec["path"].lower()]
            out.append(spec)
        return out

    def image_frame(self, image: dict) -> int:
        """The header page of an image: one physical page, shared by every process that maps the file."""
        key = image["path"].lower()
        if key not in self.image_frames:
            self.image_frames[key] = self.memory.frame()
            self.memory.write(self.image_frames[key], pe_header(image["size"], stamp=self.kernel_stamp, kind="exe" if key.endswith(".exe") else "dll"))
        return self.image_frames[key]

    def loader_lists(self, item: dict, heap: Block, images: list[dict]) -> int:
        """_PEB_LDR_DATA and its three lists: by load order, by address and by initialisation order (without the program)."""
        size, listed = TYPES["_LDR_DATA_TABLE_ENTRY"][0], [image for image in images if image["linked"]]
        head = heap.put(bytes(TYPES["_PEB_LDR_DATA"][0]))
        heap.at(head, record("_PEB_LDR_DATA", {"Length": TYPES["_PEB_LDR_DATA"][0], "Initialized": 1}))
        for index, image in enumerate(listed):
            image["entry"] = heap.put(bytes(size))
            full = (heap.put(image["path"].encode("utf-16-le") + b"\0\0", 8), image["path"])
            name = image["path"].split("\\")[-1]
            moment = image["loaded"] or item["created"] + dt.timedelta(milliseconds=12 + 3 * index)
            heap.at(image["entry"], record("_LDR_DATA_TABLE_ENTRY", {"DllBase": image["base"], "EntryPoint": image["base"] + 0x1000, "SizeOfImage": image["size"], "FullDllName": full, "BaseDllName": (full[0] + 2 * (len(image["path"]) - len(name)), name),
                                                                      "ObsoleteLoadCount": 0xFFFF if index < 4 else 6, "TimeDateStamp": int(self.kernel_stamp.timestamp()), "LoadTime": filetime(moment)}))
        orders = {"InLoadOrder": listed, "InMemoryOrder": sorted(listed, key=lambda image: image["base"]), "InInitializationOrder": listed[1:2] + listed[3:4] + listed[2:3] + listed[4:]}
        for name, order in orders.items():
            field = locate("_LDR_DATA_TABLE_ENTRY", f"{name}Links")[0]
            self.link(head + locate("_PEB_LDR_DATA", f"{name}ModuleList")[0], [image["entry"] + field for image in order], heap.at)
        return head

    def map_region(self, space: Space, one: dict) -> None:
        """Maps the pages of a region that hold data. Pages that were never touched have no entry: their value is zero."""
        execute, writable = "EXECUTE" in one["protection"], one["protection"] in {"PAGE_READWRITE", "PAGE_EXECUTE_READWRITE"}
        flags = VALID | USER | ACCESSED | (WRITE | DIRTY if writable else DIRTY if one["written"] else 0) | (0 if execute else NO_EXECUTE)
        if "frame" in one:  # shared page: KUSER_SHARED_DATA or the header of an image, never executable here
            space.map(one["start"], one["frame"], VALID | USER | ACCESSED | NO_EXECUTE)
            return
        first, content = one["start"] + one.get("at", 0) & ~(PAGE - 1), bytes(one.get("at", 0) & 0xFFF) + one["content"]
        if first + len(content) > one["start"] + one["size"]:
            raise ValueError(f"The content of the region at {one['start']:#x} is larger than the region")
        for offset in range(0, len(content), PAGE):
            number = (first - one["start"] + offset) // PAGE
            if number in one["paged_out"]:  # software entry: protection in bits 5 to 9, page file offset from bit 32
                space.entry(first + offset, 12, PROTECTIONS.index(one["protection"]) << 5 | 0x4 | 0x100 + pick(self.seed, (one["start"], number), 0x8000) << 32)
                continue
            frame = self.memory.frame()
            space.map(first + offset, frame, flags)
            space.write(first + offset, content[offset:offset + PAGE])
            if number in one["transition"]:  # still in memory, but no longer valid for the processor
                space.entry(first + offset, 12, frame | PROTECTIONS.index(one["protection"]) << 5 | TRANSITION | 0x4)

    def vad_tree(self, owner, regions: list[dict]) -> int:
        """Virtual address descriptors as a balanced tree, ordered by address. Returns the root node."""
        nodes = []
        for one in regions:
            mapped = one["file"] is not None
            tag = b"Vad " if mapped else b"VadS"
            nodes.append(self.vads.alloc(owner, tag, TYPES["_MMVAD" if mapped else "_MMVAD_SHORT"][0]))

        def build(low: int, high: int, parent: int) -> int:
            if low >= high:
                return 0
            middle = (low + high) // 2
            one, node = regions[middle], nodes[middle]
            start, end, mapped = one["start"] >> 12, (one["start"] + one["size"] >> 12) - 1, one["file"] is not None
            touched = (len(one["content"]) + PAGE - 1) // PAGE
            commit = (one["size"] >> 12 if one["protection"].startswith("PAGE_EXECUTE") else max(1, touched)) if not mapped else 1 + (one["size"] >> 17) if one["image"] else 0
            prefix = "Core." if mapped else ""
            fields = {"VadNode.Left": build(low, middle, node), "VadNode.Right": build(middle + 1, high, node), "VadNode.ParentValue": parent, "StartingVpn": start & 0xFFFFFFFF, "EndingVpn": end & 0xFFFFFFFF, "StartingVpnHigh": start >> 32, "EndingVpnHigh": end >> 32,
                      "u.VadFlags.VadType": 2 if one["image"] else 0, "u.VadFlags.Protection": PROTECTIONS.index(one["protection"]), "u.VadFlags.PrivateMemory": 0 if mapped else 1, "u1.VadFlags1.CommitCharge": commit}
            self.kernel.write(node, record("_MMVAD" if mapped else "_MMVAD_SHORT", {prefix + key: value for key, value in fields.items()} | ({"Subsection": self.section(one["file"])} if mapped else {})))
            return node

        return build(0, len(regions), 0)

    def section(self, path: str) -> int:
        """The subsection of a mapped file, which leads to its control area and file object."""
        key = path.lower()
        if key not in self.file_objects:
            owner = ("file", key)
            area = self.files.alloc(owner, b"MmCa", TYPES["_CONTROL_AREA"][0] + TYPES["_SUBSECTION"][0])
            self.kernel.write(area, record("_CONTROL_AREA", {"FilePointer": self.file_object(self.files, owner, path, 0x100001) | 5}))
            self.file_objects[key] = area + TYPES["_CONTROL_AREA"][0]
            self.kernel.write(self.file_objects[key], record("_SUBSECTION", {"ControlArea": area}))
        return self.file_objects[key]

    # -- handles ---------------------------------------------------------------------------------
    def handle_table(self, item: dict) -> int:
        """A one-level handle table. The Windows subsystem process of a session keeps a handle to every process it serves."""
        wanted, owner = list(item["handles"]), ("process", item["pid"])
        if item["name"] == "csrss.exe":
            wanted += [handle("Process", pid=other["pid"], access=0x1FFFFF) for other in self.processes if other["alive"] and not other["minimal"] and other["session"] == item["session"] and other["name"] not in {"csrss.exe", "smss.exe"}]
        if len(wanted) > 255:
            raise ValueError(f"{item['name']} has more than 255 handles")
        self.tables += PAGE
        self.kernel.map(self.tables, self.memory.frame(), KERNEL_PAGE)
        for index, one in enumerate(wanted, 1):
            body = self.handle_object(item, one)
            self.kernel.write(self.tables + 16 * index, record("_HANDLE_TABLE_ENTRY", {"Unlocked": 1, "ObjectPointerBits": (body - 0x30 & (1 << 48) - 1) >> 4, "GrantedAccessBits": one["access"]}))
        table = self.objects.alloc(owner, b"Obtb", TYPES["_HANDLE_TABLE"][0])
        self.kernel.write(table, record("_HANDLE_TABLE", {"NextHandleNeedingPool": 0x400, "TableCode": self.tables, "QuotaProcess": item["address"], "UniqueProcessId": item["pid"]}))
        return table

    def handle_object(self, item: dict, one: dict) -> int:
        owner, kind, name = ("process", item["pid"]), one["kind"], one["name"]
        if kind in {"Process", "Thread"}:
            target = next((other for other in self.processes if other["pid"] == one["pid"]), None)
            if target is None:
                raise ValueError(f"{item['name']} has a handle to process {one['pid']}, which does not exist")
            return target["address"] if kind == "Process" else target.get("thread") or self._no_thread(one["pid"])
        if kind == "File":
            return self.file_object(self.objects, owner, name, one["access"])
        if kind == "Key":
            body = self.object(self.objects, owner, b"Key ", "Key", TYPES["_CM_KEY_BODY"][0])
            self.kernel.write(body, record("_CM_KEY_BODY", {"Type": 0x6B793032, "KeyControlBlock": self.key_block(name)}))
            return body
        if name and (kind, name) in self.shared:  # two processes that open one name share one object
            return self.shared[kind, name]
        body = self.object(self.objects, ("named", kind, name) if name else owner, {"Mutant": b"Muta", "Event": b"Even", "Section": b"Sect", "Directory": b"Dire"}.get(kind, b"ObOb"), kind, 0x40, name=name)
        if name:
            self.shared[kind, name] = body
        return body

    def _no_thread(self, pid: int):
        raise ValueError(f"A thread handle needs a process that started earlier than its owner; {pid} did not")

    def key_block(self, path: str) -> int:
        """Key control blocks, one per part of the path, each pointing to its parent."""
        if path not in self.kcbs:
            parent, _, name = path.rpartition("\\")
            above = self.key_block(parent) if parent else 0 if path == "REGISTRY" else self.key_block("REGISTRY")
            data = name.encode()
            offset = locate("_CM_NAME_CONTROL_BLOCK", "Name")[0]
            block = self.names.alloc("registry names", b"CMNb", offset + len(data) + 1)
            self.kernel.write(block, record("_CM_NAME_CONTROL_BLOCK", {"NameLength": len(data)})[:offset] + data + b"\0")
            self.kcbs[path] = self.names.alloc("registry keys", b"CMkb", TYPES["_CM_KEY_CONTROL_BLOCK"][0])
            self.kernel.write(self.kcbs[path], record("_CM_KEY_CONTROL_BLOCK", {"ParentKcb": above, "NameBlock": block, "Flags": 0x20}))
        return self.kcbs[path]

    # -- network ---------------------------------------------------------------------------------
    def connections(self) -> None:
        owners = {item["pid"]: item["address"] for item in self.processes}
        families = {}
        for version, number in ((4, 2), (6, 23)):
            families[version] = self.network.alloc("families", b"InAF", TYPES["_INETAF"][0])
            self.kernel.write(families[version], record("_INETAF", {"AddressFamily": number}))
        for item in self.world["connections"]:
            if item["pid"] not in owners:
                raise ValueError(f"A connection belongs to process {item['pid']}, which does not exist")
            owner = ("connection", item["protocol"], *item["local"], *(item["remote"] or ()))
            local, version = ipaddress.ip_address(item["local"][0]), ipaddress.ip_address(item["local"][0]).version
            common = {"InetAF": families[version], "Owner": owners[item["pid"]], "CreateTime": filetime(item["created"])}
            place = lambda data, tag=b"IPad", key=("addresses", item["pid"]): self._put(key, tag, data)  # noqa: E731
            pointer = lambda address: place(struct.pack("<Q", address))  # noqa: E731
            if item["protocol"] == "UDP":
                where = 0 if local.is_unspecified else pointer(place(local.packed))
                kind, tag, fields = "_UDP_ENDPOINT", b"UdpA", common | {"Port": item["local"][1], "LocalAddr": where}
            else:
                where = 0 if local.is_unspecified else place(record("_LOCAL_ADDRESS", {"pData": pointer(place(local.packed))}))
                if item["remote"]:
                    info = place(record("_ADDRINFO", {"Local": where, "Remote": place(ipaddress.ip_address(item["remote"][0]).packed)}))
                    kind, tag, fields = "_TCP_ENDPOINT", b"TcpE", common | {"AddrInfo": info, "State": ENUMS["TCPStateEnum"][item["state"]], "LocalPort": item["local"][1], "RemotePort": item["remote"][1]}
                else:
                    kind, tag, fields = "_TCP_LISTENER", b"TcpL", common | {"Port": item["local"][1], "LocalAddr": where}
            address = self.network.alloc(owner[:1] + (item["pid"],), tag, TYPES[kind][0])
            self.kernel.write(address, record(kind, fields))

    def _put(self, owner, tag: bytes, data: bytes) -> int:
        address = self.network.alloc(owner, tag, len(data))
        self.kernel.write(address, data)
        return address

    # -- the end ---------------------------------------------------------------------------------
    def finish(self) -> None:
        """Closes the pool pages, then gives every process the kernel half of the address space and its own self map entry."""
        for pool in (self.objects, self.threads, self.vads, self.files, self.loaded, self.network, self.names):
            pool.finish()
        self.memory.write(KERNEL_ROOT + 8 * self.self_map, struct.pack("<Q", KERNEL_ROOT | VALID | WRITE | ACCESSED | DIRTY | NO_EXECUTE))
        half = bytes(self.memory.data[KERNEL_ROOT + 0x800:KERNEL_ROOT + 0x1000])
        for item in self.processes:
            root = item["space"].root
            if root != KERNEL_ROOT and item["alive"]:
                self.memory.write(root + 0x800, half)
                self.memory.write(root + 8 * self.self_map, struct.pack("<Q", root | VALID | WRITE | ACCESSED | DIRTY | NO_EXECUTE))
