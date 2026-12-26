"""Windows artifacts: event logs, registry hives, shortcuts, jump lists, prefetch files and Recycle Bin records.

Each writer returns the bytes of one complete file. Values that Windows draws at random (GUIDs, template ids) are derived
from the content, so a build is repeatable. Layouts were checked against files written by Windows itself; the readers in
crosscheck/windows.py (evtx, libevtx, libregf, python-registry, liblnk, LnkParse3, libscca, olefile, dtformats) confirm them.

Event helpers know the real field names in their real order, so a case gives only the values that matter:

    log = evtx("Security", "WS-01.lab.example", [
        security(4624, at("2026-03-02 09:41:57"), TargetUserName="ana", IpAddress="192.0.2.14", LogonType=3),
        security(1102, at("2026-03-02 10:05:00"), SubjectUserName="ana")])
"""

from __future__ import annotations

import codecs
import datetime as dt
import hashlib
import heapq
import struct
import uuid
import zlib
from dataclasses import dataclass, field, replace
from typing import NamedTuple

from .clock import UTC, dos, filetime, unix, zone

pack, pack_into = struct.pack, struct.pack_into


def _wide(text: str) -> bytes:
    return str(text).encode("utf-16-le", "surrogatepass")


def _guid(value) -> bytes:
    """A GUID given as text, UUID or 16 bytes, in Microsoft byte order."""
    return value if isinstance(value, bytes) else (value if isinstance(value, uuid.UUID) else uuid.UUID(str(value))).bytes_le


def stable_guid(*parts) -> str:
    """A version 4 style GUID that depends only on ``parts``: random in appearance, equal in every build."""
    return str(uuid.UUID(bytes=hashlib.sha256("\0".join(map(str, parts)).encode()).digest()[:16], version=4))


def sid_bytes(text: str) -> bytes:
    """``S-1-5-21-…`` in its binary form."""
    parts = text.split("-")
    if len(parts) < 3 or parts[0].upper() != "S":
        raise ValueError(f"{text!r} is not a SID")
    return bytes([int(parts[1]), len(parts) - 3]) + int(parts[2]).to_bytes(6, "big") + b"".join(pack("<I", int(part)) for part in parts[3:])


# -- Event logs (EVTX) ---------------------------------------------------------------------------------------------------------
EVENT_NS = "http://schemas.microsoft.com/win/2004/08/events/event"
CHUNK = 65536


def _number(layout: str):
    return lambda value: pack(layout, int(value))


#: Field kind -> (type written in the template, type of the value, conversion to bytes).
_KINDS = {
    "str": (0x01, 0x01, _wide), "u8": (0x04, 0x04, _number("<B")), "u16": (0x06, 0x06, _number("<H")), "i32": (0x07, 0x07, _number("<i")), "u32": (0x08, 0x08, _number("<I")), "u64": (0x0A, 0x0A, _number("<Q")),
    "list": (0x81, 0x81, lambda value: b"".join(_wide(item) + b"\0\0" for item in value)), "bool": (0x0D, 0x0D, _number("<I")), "bin": (0x0E, 0x0E, bytes), "guid": (0x0F, 0x0F, _guid), "ptr": (0x10, 0x15, _number("<Q")), "time": (0x11, 0x11, lambda value: pack("<Q", filetime(value))),
    "sid": (0x13, 0x13, sid_bytes), "x32": (0x14, 0x14, _number("<I")), "x64": (0x15, 0x15, _number("<Q")),
}


class Provider(NamedTuple):
    """``classic`` providers use message files from before Windows Vista; their events carry qualifiers and sit in another template."""

    name: str
    guid: str | None = None
    classic: bool = False
    source: str | None = None


@dataclass
class Event:
    """One event. ``fields`` is an ordered list of (name, kind, value); a name of None writes <Data> without a Name attribute."""

    provider: Provider
    id: int
    when: dt.datetime
    fields: list[tuple[str | None, str, object]] = field(default_factory=list)
    version: int = 0
    level: int = 4
    task: int = 0
    opcode: int = 0
    keywords: int = 0
    record: int | None = None
    pid: int = 0
    tid: int = 0
    user: str | None = None
    activity: str | None = None
    qualifiers: int | None = None
    data_name: str | None = None  # Name attribute of <EventData>
    wrapper: tuple[str, str] | None = None  # element and namespace below <UserData>, for providers that use it
    attributes: tuple[str, ...] = ()  # fields that are attributes of the wrapper element
    hidden: bool = False  # keep the record, but let the record before it cover its bytes
    channel: str | None = None  # channel and computer of a forwarded event, when they are not those of the log
    computer: str | None = None


class _Sub(NamedTuple):
    index: int
    kind: int
    optional: bool = False


class _Element(NamedTuple):
    name: str
    attributes: tuple = ()  # (name, text or _Sub)
    children: tuple = ()  # _Element, _Sub or text
    depends: int = 0xFFFF  # index of the value whose absence removes the element


def _system(event: Event, channel: str, computer: str) -> _Element:
    """The outer template. Windows uses 18 values for manifest providers and 20, with literal names, for mapped events."""
    provider, direct = event.provider, not event.provider.classic
    old = provider.guid is None  # sources without a manifest write no version, opcode, correlation or process
    content = _Sub(17 if direct else 19, 0x21, True)

    def part(name, index, kind):
        return _Element(name, (), (_Sub(index, kind, True),), index)

    def ids(name, first, second):
        return _Element(name, (first, second))

    if direct:
        who = (("Name", _Sub(14, 0x01, True)), ("Guid", _Sub(15, 0x0F, True)))
    else:
        who = tuple(item for item in (("Name", provider.name), ("Guid", provider.guid and "{" + provider.guid + "}"), ("EventSourceName", provider.source)) if item[1])
    system = [_Element("Provider", who), _Element("EventID", (("Qualifiers", _Sub(4, 0x06, True)),), (_Sub(3, 0x06, True),), 3)]
    system += [] if old else [part("Version", 11, 0x04)]
    system += [part("Level", 0, 0x04), part("Task", 2, 0x06)] + ([] if old else [part("Opcode", 1, 0x04)])
    system += [part("Keywords", 5, 0x15), _Element("TimeCreated", (("SystemTime", _Sub(6, 0x11, True)),)), part("EventRecordID", 10, 0x0A)]
    if not old:
        system += [ids("Correlation", ("ActivityID", _Sub(7, 0x0F, True)), ("RelatedActivityID", _Sub(13 if direct else 18, 0x0F, True))), ids("Execution", ("ProcessID", _Sub(8, 0x08, True)), ("ThreadID", _Sub(9, 0x08, True)))]
    system += [part("Channel", 16, 0x01) if direct else _Element("Channel", (), (channel,)), _Element("Computer", (), (computer,)), _Element("Security", (("UserID", _Sub(12, 0x13, True)),))]
    body = _Element("UserData", (), (content,), content.index) if event.wrapper else content
    return _Element("Event", (("xmlns", EVENT_NS),), (_Element("System", (), tuple(system)), body), 0xFFFF if event.wrapper else content.index)


def _payload(event: Event) -> tuple[_Element, list[tuple[int, bytes]]]:
    """Template and values of <EventData>, or of the element below <UserData>."""
    children, attributes, values = [], [], []
    for name, kind, value in event.fields:
        written, stored, convert = _KINDS[kind]
        if name == "Binary" and event.provider.classic:
            values.append((0x08, pack("<I", len(value))))  # classic events count their binary data in a value of its own
        old = event.provider.guid is None  # events without a manifest leave out what they do not have
        slot, data = _Sub(len(values), written, old), b"" if value is None else convert(value)
        values.append((stored, data) if value is not None else (0x00, b""))
        if old:
            children.append(_Element(name or "Data", (), (slot,), slot.index))
        elif name in event.attributes:
            attributes.append((name, slot))
        elif event.wrapper or name == "Binary":
            children.append(_Element(name, (), (slot,)))
        else:
            children.append(_Element("Data", (("Name", name),) if name else (), (slot,)))
    if event.wrapper:
        element, namespace = event.wrapper
        return _Element(element, (*attributes, ("xmlns", namespace)), tuple(children)), values
    return _Element("EventData", (("Name", event.data_name),) if event.data_name else (), tuple(children)), values


class _Chunk:
    """64 KiB with its own string and template tables: names and templates are written at their first use, then referred to."""

    def __init__(self) -> None:
        self.data, self.names, self.templates, self.strings, self.slots, self.records = bytearray(512), {}, {}, [0] * 64, [0] * 32, []

    def state(self):
        return len(self.data), dict(self.names), dict(self.templates), list(self.strings), list(self.slots), list(self.records)

    def restore(self, state) -> None:
        size, self.names, self.templates, self.strings, self.slots, self.records = state
        del self.data[size:]

    def u32(self, value: int) -> None:
        self.data += pack("<I", value)

    def name(self, text: str) -> None:
        if text in self.names:
            return self.u32(self.names[text])
        code = 0
        for char in text:
            code = (code * 65599 + ord(char)) & 0xFFFFFFFF
        code &= 0xFFFF
        at = len(self.data) + 4
        self.data += pack("<IIHH", at, self.strings[code % 64], code, len(text)) + _wide(text) + b"\0\0"
        self.names[text] = self.strings[code % 64] = at
        return None

    def content(self, item) -> None:
        if isinstance(item, _Sub):
            self.data += pack("<BHB", 0x0E if item.optional else 0x0D, item.index, item.kind)
        else:
            self.data += pack("<BBH", 0x05, 0x01, len(_wide(item)) // 2) + _wide(item)

    def element(self, item: _Element) -> None:
        self.data += pack("<BHI", 0x41 if item.attributes else 0x01, item.depends, 0)
        start = len(self.data)
        self.name(item.name)
        if item.attributes:
            self.u32(0)
            inner = len(self.data)
            for position, (name, value) in enumerate(item.attributes, 1):
                self.data.append(0x06 if position == len(item.attributes) else 0x46)  # 0x40: more attributes follow
                self.name(name)
                self.content(value)
            pack_into("<I", self.data, inner - 4, len(self.data) - inner)
        if item.children:
            self.data.append(0x02)
            for child in item.children:
                self.element(child) if isinstance(child, _Element) else self.content(child)
        self.data.append(0x04 if item.children else 0x03)
        pack_into("<I", self.data, start - 4, len(self.data) - start)

    def instance(self, tree: _Element, values: list) -> None:
        """A template instance: its id, the definition at its first use in the chunk, and the values."""
        ident = _guid(stable_guid(repr(tree)))
        self.data += b"\x0f\x01\x01\x00\x0c\x01" + ident[:4]
        known = self.templates.get(ident)
        self.u32(known or len(self.data) + 4)
        if known is None:
            # Windows' rule for the 32 template slots is not documented, and real logs put one GUID into different slots.
            # Readers follow the offset in the instance, so any fixed rule works.
            at, slot = len(self.data), ident[0] % 32
            self.data += pack("<I16sI", self.slots[slot], ident, 0) + b"\x0f\x01\x01\x00"
            self.templates[ident] = self.slots[slot] = at
            self.element(tree)
            self.data.append(0)
            pack_into("<I", self.data, at + 20, len(self.data) - at - 24)
        table = len(self.data) + 4
        self.data += pack("<I", len(values)) + b"".join(pack("<HBB", 0, kind, 0) for kind, _ in values)
        for position, (_, value) in enumerate(values):
            start = len(self.data)
            value() if callable(value) else self.data.extend(value)
            size = len(self.data) - start
            if size > 0xFFFF:
                raise ValueError(f"an event value holds at most 65535 bytes, not {size}")
            pack_into("<H", self.data, table + position * 4, size)
        self.data.append(0)

    def add(self, number: int, event: Event) -> None:
        (tree, values), channel, computer = _payload(event), event.channel, event.computer
        provider, direct, empty = event.provider, not event.provider.classic, (0x00, b"")

        def maybe(kind: int, value, convert):
            return empty if value is None else (kind, convert(value))

        old = provider.guid is None
        system = [
            (0x04, pack("<B", event.level)), (0x04, pack("<B", event.opcode)), (0x06, pack("<H", event.task)), (0x06, pack("<H", event.id)), maybe(0x06, event.qualifiers, _number("<H")), (0x15, pack("<Q", event.keywords)),
            (0x11, pack("<Q", filetime(event.when))), maybe(0x0F, event.activity, _guid), (0x08, pack("<I", 0 if old else event.pid)), (0x08, pack("<I", 0 if old else event.tid)), (0x0A, pack("<Q", number)), (0x04, pack("<B", event.version)),
            maybe(0x13, event.user, sid_bytes), empty,
        ]
        system += [(0x01, _wide(provider.name)), maybe(0x0F, provider.guid, _guid), (0x01, _wide(channel))] if direct else [empty] * 5
        system.append((0x21, lambda: self.instance(tree, values)))
        start = len(self.data)
        self.data += b"**\0\0" + pack("<IQQ", 0, number, filetime(event.when))
        self.instance(_system(event, channel, computer), system)
        self.data += bytes(-(len(self.data) + 4) % 8)
        size = len(self.data) + 4 - start
        self.u32(size)
        pack_into("<I", self.data, start + 4, size)
        if event.hidden:
            if not self.records:
                raise ValueError("a hidden record needs a visible record before it in the same chunk")
            # The method of a known log-editing tool: the record before grows until it covers this one, and nothing is erased.
            before = self.records[-1][1]
            pack_into("<I", self.data, before + 4, len(self.data) - before)
            pack_into("<I", self.data, len(self.data) - 4, len(self.data) - before)
        else:
            self.records.append((number, start))

    def finish(self, first: int, live) -> bytes:
        """Header with the tables and both checksums. ``live`` is the state before slack records were added, if any were."""
        size, _, _, strings, slots, records = live
        header = pack("<8sQQQQIII", b"ElfChnk\0", first, first + len(records) - 1, records[0][0], records[-1][0], 128, records[-1][1], size)
        self.data[:len(header)] = header
        pack_into("<I", self.data, 52, zlib.crc32(self.data[512:size]))
        pack_into("<I", self.data, 120, 1)
        pack_into("<64I32I", self.data, 128, *strings, *slots)
        pack_into("<I", self.data, 124, zlib.crc32(self.data[128:512], zlib.crc32(self.data[:120])))
        return bytes(self.data) + bytes(CHUNK - len(self.data))


def evtx(channel: str, computer: str, events: list[Event], *, first: int = 1, missing: set[int] | tuple[int, ...] = (), slack: list[Event] | tuple[Event, ...] = (), dirty: bool = False, domain: str = "WORKGROUP") -> bytes:
    """An event log file, as an export or as the live file of a computer.

    Record ids count up from ``first``. ``missing`` ids are skipped, and ``Event.record`` sets one id directly: both leave
    the gap that deleted records leave. ``slack`` records stay behind the end of the last chunk's data, where only a
    recovery tool finds them. ``dirty`` marks a log that was open when it was copied. ``{host}`` and ``{domain}`` in field
    values become the computer and domain name. ``Event.channel`` and ``Event.computer`` replace the two arguments for one
    event, as in the ForwardedEvents log of a collector.
    """
    def placed(event: Event) -> Event:
        host = event.computer or computer
        names = {"{host}": host.split(".")[0].upper(), "{domain}": domain}

        def fill(value):
            for mark, text in names.items():
                value = value.replace(mark, text) if isinstance(value, str) else value
            return value
        return replace(event, channel=event.channel or channel, computer=host, fields=[(name, kind, fill(value) if kind == "str" else value) for name, kind, value in event.fields])

    if not events:
        raise ValueError("an event log needs at least one event")
    chunk, chunks, number, count = _Chunk(), [], first - 1, 1
    for event in events:
        number = event.record if event.record is not None else number + 1
        while event.record is None and number in missing:
            number += 1
        if chunk.records and number <= chunk.records[-1][0]:
            raise ValueError(f"record ids must grow: {number} follows {chunk.records[-1][0]}")
        before = chunk.state()
        chunk.add(number, placed(event))
        # Real chunks never end with a record on their last byte, and libevtx does not read such a record.
        if len(chunk.data) >= CHUNK:
            if not before[5]:
                raise ValueError(f"event {event.id} does not fit into one chunk")
            chunk.restore(before)
            chunks.append(chunk.finish(count, before))
            count += len(chunk.records)
            chunk = _Chunk()
            chunk.add(number, placed(event))
    live, last = chunk.state(), number
    for event in slack:
        number = event.record if event.record is not None else number + 1
        chunk.add(number, placed(event))
    if len(chunk.data) >= CHUNK:
        raise ValueError("the last chunk has no room for the slack records")
    chunks.append(chunk.finish(count, live))
    head = pack("<8sQQQIHHHH", b"ElfFile\0", 0, len(chunks) - 1, last + 1, 128, 1, 3, 4096, len(chunks)).ljust(120, b"\0")
    return (head + pack("<II", int(dirty), zlib.crc32(head))).ljust(4096, b"\0") + b"".join(chunks)


SECURITY = Provider("Microsoft-Windows-Security-Auditing", "54849625-5478-4994-a5ba-3e3b0328c30d")
EVENTLOG = Provider("Microsoft-Windows-Eventlog", "fc65ddd8-d6ef-4962-83d5-6e5cfe9ce148", classic=True)
SERVICES = Provider("Service Control Manager", "555908d1-a6d7-4695-8e1e-26931d2012f4", classic=True, source="Service Control Manager")
EVENT_SERVICE = Provider("EventLog", classic=True)
KERNEL = Provider("Microsoft-Windows-Kernel-General", "a68ca8b7-004f-d7b6-a698-07e2de0f1f5d")
POWERSHELL = Provider("Microsoft-Windows-PowerShell", "a0c1853b-5c40-4b15-8766-3cf1c58f985a")
TASKS = Provider("Microsoft-Windows-TaskScheduler", "de7b24ea-73c8-4a09-985d-5bdadcfa9017")
SYSMON = Provider("Microsoft-Windows-Sysmon", "5770385f-c22a-43e0-bf4c-06f5698ffbd9")
SESSIONS = Provider("Microsoft-Windows-TerminalServices-LocalSessionManager", "5d896912-022d-40aa-a3a8-4fa5515c76d7")
PARTITION = Provider("Microsoft-Windows-Partition", "412bdff2-a8c4-470d-8f33-63fe0d8c20e2")
USER_DRIVERS = Provider("Microsoft-Windows-DriverFrameworks-UserMode", "2e35aaeb-857f-4beb-a418-2e6c0e54d988")

#: Channel name for each helper, for ``evtx(CHANNELS["sysmon"], …)``.
CHANNELS = {
    "security": "Security", "system": "System", "powershell": "Microsoft-Windows-PowerShell/Operational", "tasks": "Microsoft-Windows-TaskScheduler/Operational", "sysmon": "Microsoft-Windows-Sysmon/Operational",
    "sessions": "Microsoft-Windows-TerminalServices-LocalSessionManager/Operational", "partition": "Microsoft-Windows-Partition/Diagnostic", "user_drivers": "Microsoft-Windows-DriverFrameworks-UserMode/Operational",
}
NULL_GUID, SYSTEM_SID = "00000000-0000-0000-0000-000000000000", "S-1-5-18"

# Field lists: "name:kind=default", separated by "|". They come from the providers' manifests (ETW), and the defaults from
# real events. The kind is "str" when it is left out, and a field without a default must be given.
_BY = "SubjectUserSid:sid=S-1-5-18|SubjectUserName={host}$|SubjectDomainName={domain}|SubjectLogonId:x64=0x3e7"
_USER = "SubjectUserSid:sid=S-1-5-21-1004336348-1177238915-682003330-1001|SubjectUserName=user|SubjectDomainName={host}|SubjectLogonId:x64=0x2f1c5"
_OLD = "TargetUserName|TargetDomainName={host}|TargetSid:sid=S-1-5-21-1004336348-1177238915-682003330-1002"
_AUDITS = {  # id: (version, task, process id, fields)
    4616: (1, 12288, 4, _USER + "|PreviousTime:time|NewTime:time|ProcessId:ptr=0x1a2c|ProcessName=C:\\Windows\\System32\\SystemSettingsAdminFlows.exe"),
    4624: (2, 12544, 688, _BY + "|TargetUserSid:sid=S-1-5-21-1004336348-1177238915-682003330-1001|TargetUserName|TargetDomainName={host}|TargetLogonId:x64=0x2f1c5|LogonType:u32=2|LogonProcessName=User32 |AuthenticationPackageName=Negotiate|WorkstationName={host}|LogonGuid:guid=0"
           "|TransmittedServices=-|LmPackageName=-|KeyLength:u32=0|ProcessId:ptr=0x2b0|ProcessName=C:\\Windows\\System32\\svchost.exe|IpAddress=127.0.0.1|IpPort=0|ImpersonationLevel=%%1833|RestrictedAdminMode=-|TargetOutboundUserName=-|TargetOutboundDomainName=-|VirtualAccount=%%1843|TargetLinkedLogonId:x64=0|ElevatedToken=%%1843"),
    4625: (0, 12544, 688, _BY + "|TargetUserSid:sid=S-1-0-0|TargetUserName|TargetDomainName={host}|Status:x32=0xc000006d|FailureReason=%%2313|SubStatus:x32=0xc000006a|LogonType:u32=3|LogonProcessName=NtLmSsp |AuthenticationPackageName=NTLM|WorkstationName=-|TransmittedServices=-|LmPackageName=-|KeyLength:u32=0|ProcessId:ptr=0|ProcessName=-|IpAddress=-|IpPort=-"),
    4634: (0, 12545, 688, "TargetUserSid:sid=S-1-5-21-1004336348-1177238915-682003330-1001|TargetUserName|TargetDomainName={host}|TargetLogonId:x64=0x2f1c5|LogonType:u32=2"),
    4648: (0, 12544, 688, _USER + "|LogonGuid:guid=0|TargetUserName|TargetDomainName={host}|TargetLogonGuid:guid=0|TargetServerName=localhost|TargetInfo=localhost|ProcessId:ptr=0x2b0|ProcessName=C:\\Windows\\System32\\svchost.exe|IpAddress=-|IpPort=-"),
    4672: (0, 12548, 688, _USER + "|PrivilegeList=SeSecurityPrivilege\r\n\t\t\tSeBackupPrivilege\r\n\t\t\tSeRestorePrivilege\r\n\t\t\tSeTakeOwnershipPrivilege\r\n\t\t\tSeDebugPrivilege\r\n\t\t\tSeSystemEnvironmentPrivilege\r\n\t\t\tSeLoadDriverPrivilege\r\n\t\t\tSeImpersonatePrivilege\r\n\t\t\tSeDelegateSessionUserImpersonatePrivilege"),
    4688: (2, 13312, 4, _USER + "|NewProcessId:ptr|NewProcessName|TokenElevationType=%%1938|ProcessId:ptr=0x10d4|CommandLine|TargetUserSid:sid=S-1-0-0|TargetUserName=-|TargetDomainName=-|TargetLogonId:x64=0|ParentProcessName=C:\\Windows\\explorer.exe|MandatoryLabel:sid=S-1-16-8192"),
    4697: (0, 12289, 688, _USER + "|ServiceName|ServiceFileName|ServiceType:x32=0x10|ServiceStartType:u32=2|ServiceAccount=LocalSystem"),
    4698: (0, 12804, 688, _USER + "|TaskName|TaskContent"),
    4720: (0, 13824, 688, _OLD + "|" + _USER + "|PrivilegeList=-|SamAccountName|DisplayName=%%1793|UserPrincipalName=-|HomeDirectory=%%1793|HomePath=%%1793|ScriptPath=%%1793|ProfilePath=%%1793|UserWorkstations=%%1793|PasswordLastSet=%%1794|AccountExpires=%%1794|PrimaryGroupId=513|AllowedToDelegateTo=-|OldUacValue=0x0|NewUacValue=0x15"
           "|UserAccountControl=\r\n\t\t%%2080\r\n\t\t%%2082\r\n\t\t%%2084|UserParameters=%%1793|SidHistory=-|LogonHours=%%1797"),
    4726: (0, 13824, 688, _OLD + "|" + _USER + "|PrivilegeList=-"),
    4732: (0, 13826, 688, "MemberName=-|MemberSid:sid=S-1-5-21-1004336348-1177238915-682003330-1002|TargetUserName=Administrators|TargetDomainName=Builtin|TargetSid:sid=S-1-5-32-544|" + _USER + "|PrivilegeList=-"),
}
# Who reports a logon, and through which package, follows from its type. A network logon (3) arrives before anybody is logged on,
# so its subject is empty; a service logon (5) comes from services.exe. The other types keep the values above.
_NETWORK = {"SubjectUserSid": "S-1-0-0", "SubjectUserName": "-", "SubjectDomainName": "-", "SubjectLogonId": 0, "LogonProcessName": "NtLmSsp ", "AuthenticationPackageName": "NTLM", "WorkstationName": "-", "ProcessId": 0, "ProcessName": "-"}
_LOCAL = {"LogonProcessName": "User32 ", "AuthenticationPackageName": "Negotiate", "WorkstationName": "{host}", "ProcessId": 0x2B0, "ProcessName": "C:\\Windows\\System32\\svchost.exe"}
_LOGONS = {3: _NETWORK, 5: {**_LOCAL, "LogonProcessName": "Advapi  ", "WorkstationName": "-", "ProcessName": "C:\\Windows\\System32\\services.exe", "IpAddress": "-", "IpPort": "-"}}
_CLEARED = ("LogFileCleared", "http://manifests.microsoft.com/win/2004/08/windows/eventlog")
_RULE = "RuleName=-|"
_SYSMON = {  # id: (version, fields); the task number equals the event id
    1: (5, _RULE + "UtcTime|ProcessGuid:guid=0|ProcessId:u32|Image|FileVersion=-|Description=-|Product=-|Company=-|OriginalFileName=-|CommandLine|CurrentDirectory=C:\\Windows\\system32\\|User={host}\\user|LogonGuid:guid=0|LogonId:x64=0x2f1c5|TerminalSessionId:u32=1|IntegrityLevel=Medium|Hashes=-"
        "|ParentProcessGuid:guid=0|ParentProcessId:u32=4308|ParentImage=C:\\Windows\\explorer.exe|ParentCommandLine=C:\\Windows\\Explorer.EXE|ParentUser={host}\\user"),
    3: (5, _RULE + "UtcTime|ProcessGuid:guid=0|ProcessId:u32|Image|User={host}\\user|Protocol=tcp|Initiated:bool=1|SourceIsIpv6:bool=0|SourceIp|SourceHostname=-|SourcePort:u16|SourcePortName=-|DestinationIsIpv6:bool=0|DestinationIp|DestinationHostname=-|DestinationPort:u16|DestinationPortName=-"),
    11: (2, _RULE + "UtcTime|ProcessGuid:guid=0|ProcessId:u32|Image|TargetFilename|CreationUtcTime|User={host}\\user"),
    13: (2, _RULE + "EventType=SetValue|UtcTime|ProcessGuid:guid=0|ProcessId:u32|Image|TargetObject|Details|User={host}\\user"),
    22: (5, _RULE + "UtcTime|ProcessGuid:guid=0|ProcessId:u32|QueryName|QueryStatus=0|QueryResults=-|Image|User={host}\\user"),
}
_DISK = (
    "DiskNumber:u32=1|Flags:x32=0|Characteristics:x32=0x110|IsSystemCritical:bool=0|PagingCount:u32=0|HibernationCount:u32=0|DumpCount:u32=0|BytesPerSector:u32=512|Capacity:u64|BusType:u32=7|Manufacturer|Model|Revision=|SerialNumber|Location=Integrated : Adapter 0 : Port 0 : Target 0 : LUN 0|ParentId="
    "|Socket:i32=-1|Slot:i32=-1|Bus:i32=-1|Device:i32=-1|Function:i32=-1|Adapter:i32=0|Port:i32=0|Target:i32=0|Lun:i32=0|IoctlSupport:x64=0x1|IdFlags:x32=0x1|DiskId:guid=0|AdapterId:guid=0|RegistryId:guid=0|PoolId:guid=0|FirmwareSupportsUpgrade:bool=0|FirmwareSlotCount:u8=0|StorageIdCount:u32=0|StorageIdCodeSet:u32=0"
    "|StorageIdType:u32=0|StorageIdAssociation:u32=0|StorageIdBytes:u32=0|StorageId:bin=|WriteCacheType:u32=0|WriteCacheEnabled:u32=0|WriteCacheChangeable:u32=0|WriteThroughSupported:u32=0|FlushCacheSupported:bool=0|IsPowerProtected:bool=0|NVCacheEnabled:bool=0|BytesPerLogicalSector:u32=512|BytesPerPhysicalSector:u32=512"
    "|BytesOffsetForSectorAlignment:u32=0|IncursSeekPenalty:bool=0|IsTrimSupported:bool=0|IsThinProvisioned:bool=0|OptimalUnmapGranularity:u64=0|UnmapAlignment:u64=0|NumberOfLogicalCopies:u32=0|NumberOfPhysicalCopies:u32=0|FaultTolerance:u32=0|NumberOfColumns:u32=0|InterleaveBytes:u32=0|HybridSupported:bool=0"
    "|HybridCacheBytes:u64=0|AdapterMaximumTransferBytes:u32=1048576|AdapterMaximumTransferPages:u32=257|AdapterAlignmentMask:u32=0|AdapterSerialNumber=|PortDriver:u32=3|UserRemovalPolicy:bool=0|PartitionStyle:u32=0|PartitionCount:u32=0|PartitionTableBytes:u32=0|PartitionTable:bin=|MbrBytes:u32=0|Mbr:bin=|Vbr0Bytes:u32=0|Vbr0:bin="
    "|Vbr1Bytes:u32=0|Vbr1:bin=|Vbr2Bytes:u32=0|Vbr2:bin=|Vbr3Size:u32=0|Vbr3:bin=")


def _fields(spec: str, given: dict, event_id: int) -> list[tuple[str, str, object]]:
    """Fills a field list. A missing or misspelled name is an error, because the log would silently hold something else."""
    items = [(*head.partition(":")[::2], optional, default) for head, optional, default in (item.partition("=") for item in spec.split("|"))]
    names, out = [name for name, *_ in items], []
    unknown, missing = [name for name in given if name not in names], [name for name, _, optional, _ in items if not optional and name not in given]
    if unknown or missing:
        problems = [f"{text} {', '.join(found)}" for text, found in (("has no field", unknown), ("needs a value for", missing)) if found]
        raise ValueError(f"event {event_id} {' and '.join(problems)}. Its fields are {', '.join(names)}")
    for name, kind, _, default in items:
        kind = kind or "str"
        if name in given:
            value = given[name]
        elif kind == "guid":
            value = NULL_GUID
        elif kind == "bin":
            value = b""
        else:
            value = default if kind in ("str", "sid") else int(default, 0)
        out.append((name, kind, value))
    return out


def _known(table: dict, event_id: int, log: str):
    if event_id not in table:
        raise ValueError(f"no helper for {log} event {event_id}, only for {', '.join(map(str, table))}")
    return table[event_id]


def security(event_id: int, when: dt.datetime, *, record: int | None = None, failure: bool | None = None, pid: int | None = None, tid: int = 712, hidden: bool = False, **given) -> Event:
    """Security log: 4616, 4624, 4625, 4634, 4648, 4672, 4688, 4697, 4698, 4720, 4726, 4732, and 1102 (log cleared).

    ``LogonType`` of 4624 (default 2) and 4625 (default 3) also selects the defaults of the fields that depend on it.
    """
    if event_id == 1102:
        return Event(EVENTLOG, 1102, when, _fields(_USER, given, 1102), task=104, keywords=0x4020000000000000, record=record, pid=pid or 1184, tid=tid, wrapper=_CLEARED, hidden=hidden)
    version, task, process, spec = _known({**_AUDITS, 1102: None}, event_id, "Security")
    if event_id == 4720:
        given.setdefault("SamAccountName", given.get("TargetUserName", ""))
    if event_id in (4624, 4625):
        given = {**_LOGONS.get(given.get("LogonType", 2 if event_id == 4624 else 3), _LOCAL), **given}
    failed = event_id == 4625 if failure is None else failure
    return Event(SECURITY, event_id, when, _fields(spec, given, event_id), version=version, level=0, task=task, keywords=0x8010000000000000 if failed else 0x8020000000000000, record=record, pid=pid or process, tid=tid, hidden=hidden)


def system(event_id: int, when: dt.datetime, *, record: int | None = None, user: str | None = None, pid: int | None = None, tid: int = 916, hidden: bool = False, **given) -> Event:
    """System log: 7045 and 7036 (services), 104 (log cleared), 1 (clock changed), 6005 and 6006 (event log started, stopped)."""
    common = {"record": record, "tid": tid, "hidden": hidden}
    if event_id == 7045:
        fields = _fields("ServiceName|ImagePath|ServiceType=user mode service|StartType=auto start|AccountName=LocalSystem", given, event_id)
        return Event(SERVICES, 7045, when, fields, keywords=0x8080000000000000, qualifiers=16384, user=user or SYSTEM_SID, pid=pid or 652, **common)
    if event_id == 7036:
        # The binary data names the service and its state: "Schedule/4", where 4 is running and 1 is stopped.
        service = given.pop("service", "")
        fields = _fields("param1|param2=running", given, event_id)
        state = {"running": 4, "stopped": 1, "paused": 7}.get(fields[1][2], 4)
        return Event(SERVICES, 7036, when, [*fields, ("Binary", "bin", _wide(f"{service or fields[0][2]}/{state}\0"))], keywords=0x8080000000000000, qualifiers=16384, pid=pid or 652, **common)
    if event_id == 104:
        return Event(EVENTLOG, 104, when, _fields("SubjectUserName|SubjectDomainName={host}|Channel=System|BackupPath=", given, event_id), task=104, keywords=0x8000000000000000, user=user or "S-1-5-21-1004336348-1177238915-682003330-1001", pid=pid or 1184, wrapper=_CLEARED, **common)
    if event_id == 1:
        fields = _fields("NewTime:time|OldTime:time|Reason:u32=1|ProcessName=\\Device\\HarddiskVolume3\\Windows\\System32\\svchost.exe|ProcessID:u32=1284", given, event_id)
        return Event(KERNEL, 1, when, fields, version=2, task=5, keywords=0x8000000000000010, user=user or "S-1-5-19", pid=pid or 1284, **common)
    if event_id in (6005, 6006):
        if given:
            raise ValueError(f"event {event_id} has no field {', '.join(sorted(given))}")
        # The binary data of 6005 is the start time as SYSTEMTIME and eight zero bytes; 6006 stores the number 1.
        words = (when.year, when.month, when.isoweekday() % 7, when.day, when.hour, when.minute, when.second, when.microsecond // 1000)
        blob = pack("<8H8x", *words) if event_id == 6005 else pack("<Q", 1)
        return Event(EVENT_SERVICE, event_id, when, [(None, "list", None), ("Binary", "bin", blob)], keywords=0x80000000000000, qualifiers=32768, **common)
    raise ValueError(f"no helper for System event {event_id}, only for 1, 104, 6005, 6006, 7036, 7045")


def powershell(when: dt.datetime, text: str, *, block: str | None = None, path: str = "", part: int = 1, parts: int = 1, flagged: bool = False, record: int | None = None, user: str | None = None, pid: int = 6120, tid: int = 6204, hidden: bool = False) -> Event:
    """PowerShell 4104: the text of a script block. ``flagged`` gives level Warning, as PowerShell does for suspicious words."""
    fields = [("MessageNumber", "i32", part), ("MessageTotal", "i32", parts), ("ScriptBlockText", "str", text), ("ScriptBlockId", "str", block or stable_guid("script block", text)), ("Path", "str", path)]
    return Event(POWERSHELL, 4104, when, fields, version=1, level=3 if flagged else 5, task=2, opcode=15, record=record, pid=pid, tid=tid, user=user or "S-1-5-21-1004336348-1177238915-682003330-1001", activity=stable_guid("activity", pid), hidden=hidden)


def tasks(event_id: int, when: dt.datetime, *, record: int | None = None, pid: int = 1340, tid: int = 1472, hidden: bool = False, **given) -> Event:
    """TaskScheduler 106 (task registered) and 200 (action started)."""
    spec, name, version, opcode = _known({106: ("TaskName|UserContext={host}\\user", "TaskRegisteredEvent", 0, 0), 200: ("TaskName|ActionName|TaskInstanceId:guid=0|EnginePID:u32=2204", "ActionStart", 1, 1)}, event_id, "TaskScheduler")
    return Event(TASKS, event_id, when, _fields(spec, given, event_id), version=version, task=event_id, opcode=opcode, keywords=0x8000000000000000, data_name=name, record=record, pid=pid, tid=tid, user=SYSTEM_SID, hidden=hidden)


def sysmon(event_id: int, when: dt.datetime, *, record: int | None = None, pid: int = 3012, tid: int = 3920, hidden: bool = False, **given) -> Event:
    """Sysmon 1 (process), 3 (connection), 11 (file created), 13 (registry value set) and 22 (DNS query). UtcTime follows ``when``."""
    version, spec = _known(_SYSMON, event_id, "Sysmon")
    given.setdefault("UtcTime", when.astimezone(UTC).strftime("%Y-%m-%d %H:%M:%S.") + f"{when.microsecond // 1000:03d}")
    if event_id == 11:
        given.setdefault("CreationUtcTime", given["UtcTime"])
    if "ProcessId" in given:
        given.setdefault("ProcessGuid", stable_guid("process", given["ProcessId"]))
    if "ParentProcessId" in given:
        given.setdefault("ParentProcessGuid", stable_guid("process", given["ParentProcessId"]))
    return Event(SYSMON, event_id, when, _fields(spec, given, event_id), version=version, task=event_id, keywords=0x8000000000000000, record=record, pid=pid, tid=tid, user=SYSTEM_SID, hidden=hidden)


def session(event_id: int, when: dt.datetime, *, user: str, number: int = 2, address: str = "LOCAL", record: int | None = None, pid: int = 1100, tid: int = 1204, hidden: bool = False) -> Event:
    """TerminalServices-LocalSessionManager: 21 logon, 23 logoff, 24 disconnected, 25 reconnected. ``user`` is ``HOST\\name``."""
    if event_id not in (21, 23, 24, 25):
        raise ValueError(f"no helper for session event {event_id}, only for 21, 23, 24, 25")
    fields = [("User", "str", user), ("SessionID", "u32", number), ("Address", "str", address)]
    return Event(SESSIONS, event_id, when, fields[:2] if event_id == 23 else fields, keywords=0x1000000000000000, record=record, pid=pid, tid=tid, user=SYSTEM_SID, activity=stable_guid("session", number), wrapper=("EventXML", "Event_NS"), hidden=hidden)


def usb_disk(when: dt.datetime, *, record: int | None = None, pid: int = 4, tid: int = 392, hidden: bool = False, **given) -> Event:
    """Partition/Diagnostic 1006, written when a disk appears and, with Capacity 0, when it goes. On by default since Windows 10."""
    return Event(PARTITION, 1006, when, _fields(_DISK, given, 1006), version=4, keywords=0x8000000000000000, record=record, pid=pid, tid=tid, user=SYSTEM_SID, hidden=hidden)


def usb_driver(when: dt.datetime, *, instance: str, lifetime: str | None = None, record: int | None = None, pid: int = 948, tid: int = 1016, hidden: bool = False) -> Event:
    """DriverFrameworks-UserMode/Operational 2003: a user-mode driver host starts for a device. Windows 10 has this log switched off.

    The two values come from the provider's manifest. The element around them follows published examples; there was no real
    log at hand to compare it with, so prefer usb_disk for Windows 10 and later.
    """
    fields = [("lifetime", "guid", lifetime or stable_guid("lifetime", instance, when)), ("instance", "str", instance)]
    return Event(USER_DRIVERS, 2003, when, fields, version=1, task=33, opcode=1, keywords=0x8000000000000000, record=record, pid=pid, tid=tid, user=SYSTEM_SID, wrapper=("UMDFHostDeviceArrivalBegin", "http://www.microsoft.com/DriverFrameworks/UserMode/Event"), attributes=("lifetime", "instance"), hidden=hidden)


# -- Registry hives (regf) -----------------------------------------------------------------------------------------------------
class Raw(NamedTuple):
    """Registry data of any type, for example ``Raw(0xFFFF0010, …)`` for a time in a device property."""

    kind: int
    data: bytes


def expand(text: str) -> Raw:
    """REG_EXPAND_SZ: text with variables such as %SystemRoot%."""
    return Raw(2, _wide(text) + b"\0\0")


def qword(number: int) -> Raw:
    return Raw(11, pack("<Q", number))


def _registry_data(data) -> Raw:
    """str: REG_SZ, int: REG_DWORD, bytes: REG_BINARY, list: REG_MULTI_SZ."""
    if isinstance(data, Raw):
        return data
    if isinstance(data, str):
        return Raw(1, _wide(data) + b"\0\0")
    if isinstance(data, int):
        return Raw(4, pack("<I", data & 0xFFFFFFFF))
    if isinstance(data, (bytes, bytearray)):
        return Raw(3, bytes(data))
    if isinstance(data, (list, tuple)):
        return Raw(7, b"".join(_wide(item) + b"\0\0" for item in data) + b"\0\0")
    raise TypeError(f"no registry type for {type(data).__name__}")


@dataclass
class Key:
    """A registry key. ``values`` maps names to data; the name "" is the default value. ``written`` None takes the parent's time.

    ``deleted`` moves the key and everything below it to free cells. ``removed`` holds deleted values: also in free cells, and
    the value list keeps their old slots, so a recovery tool can tell which key they belonged to. As in Windows, that link is
    lost when the key has no other value. A hive stores no deletion time. Only the parent's (or the key's) last-written time
    changes, so set it to the moment of the deletion.
    """

    name: str
    written: dt.datetime | None = None
    values: dict[str, object] = field(default_factory=dict)
    keys: list["Key"] = field(default_factory=list)
    removed: dict[str, object] = field(default_factory=dict)
    deleted: bool = False

    def at(self, path: str, written: dt.datetime | None = None, values: dict[str, object] | None = None) -> "Key":
        """The key below this one, created with its parents when missing. Its time and values are set or added to."""
        key = self
        for name in path.split("\\"):
            found = next((child for child in key.keys if child.name.lower() == name.lower() and not child.deleted), None)
            if found is None:
                found = Key(name, written)
                key.keys.append(found)
            key = found
        key.written = written or key.written
        key.values.update(values or {})
        return key


NONE, BIG = 0xFFFFFFFF, 16344


def _upper(text: str) -> str:
    return "".join(char.upper() if len(char.upper()) == 1 else char for char in text)


def _registry_name(text: str) -> tuple[bytes, bool]:
    """Names with characters up to U+00FF take one byte per character."""
    try:
        return text.encode("latin-1"), True
    except UnicodeEncodeError:
        return _wide(text), False


class _Bins:
    """Cells in bins of 4 KiB. A cell never crosses a bin; the unused rest of a bin is a free cell."""

    def __init__(self, stamp: int) -> None:
        self.data, self.at, self.end, self.stamp = bytearray(), 0, 0, stamp

    def take(self, size: int, used: bool = True) -> int:
        size = (size + 4 + 7) & ~7
        if self.at + size > self.end:
            self.close()
            start, length = self.end, -(-(size + 32) // 4096) * 4096
            self.data += pack("<4sII8xQI", b"hbin", start, length, 0 if start else self.stamp, 0).ljust(length, b"\0")
            self.at, self.end = start + 32, start + length
        offset, self.at = self.at, self.at + size
        pack_into("<i", self.data, offset, -size if used else size)
        return offset

    def put(self, body: bytes, used: bool = True) -> int:
        offset = self.take(len(body), used)
        self.data[offset + 4:offset + 4 + len(body)] = body
        return offset

    def close(self) -> None:
        if self.at < self.end:
            pack_into("<i", self.data, self.at, self.end - self.at)

    def finish(self) -> bytes:
        """Joins neighbouring free cells, as Windows does when it frees one. The old cells stay readable inside the joined one."""
        self.close()
        start = 0
        while start < len(self.data):
            stop = start + struct.unpack_from("<I", self.data, start + 8)[0]
            at, free = start + 32, None
            while at < stop:
                size = struct.unpack_from("<i", self.data, at)[0]
                if size < 0:
                    free = None
                elif free is None:
                    free = at
                else:
                    pack_into("<i", self.data, free, at + size - free)
                at += abs(size)
            start = stop
        return bytes(self.data)


def _descriptor() -> bytes:
    """One security descriptor for all keys: full control for the system and administrators, read access for users."""
    entries = b""
    for account, mask in (("S-1-5-18", 0xF003F), ("S-1-5-32-544", 0xF003F), ("S-1-5-32-545", 0x20019)):
        entries += pack("<BBHI", 0, 2, 8 + len(sid_bytes(account)), mask) + sid_bytes(account)
    owner, access = sid_bytes("S-1-5-32-544"), pack("<BBHHH", 2, 0, 8 + len(entries), 3, 0) + entries
    return pack("<BBHIIII", 1, 0, 0x8004, 20 + len(access), 20 + len(access) + len(owner), 0, 20) + access + owner + sid_bytes("S-1-5-18")


def regf(root: Key, *, name: str = "", written: dt.datetime | None = None, minor: int = 5, lists: str | None = None, dirty: bool = False) -> bytes:
    """A registry hive. ``written`` is the time in the header (default: that of the newest key).

    ``name`` is the path in the header, of which Windows keeps the last 31 characters. Real hives have ``SYSTEM``,
    ``\\SystemRoot\\System32\\Config\\SOFTWARE``, ``\\??\\C:\\Users\\<user>\\ntuser.dat`` and the like.

    ``minor`` 5 is what SYSTEM and SOFTWARE use and 3 what older NTUSER.DAT files use. ``lists`` chooses the subkey lists:
    "lh" (default from 1.5 on), "lf" (default below) or "li". ``dirty`` makes the two sequence numbers differ, as in a hive
    whose last changes are still in its transaction log.
    """
    form, times, live = lists or ("lh" if minor >= 5 else "lf"), [], 0

    def collect(key: Key, above: dt.datetime) -> None:
        own = key.written or above
        times.append(own)
        for child in key.keys:
            collect(child, own)

    if root.written is None:
        raise ValueError("the root key needs a last-written time")
    collect(root, root.written)
    stamp = filetime(written or max(times))
    bins, security = _Bins(stamp), NONE

    def subkeys(entries: list[tuple[str, int]]) -> int:
        if not entries:
            return NONE
        step, leaves = 1014 if form == "li" else 507, []  # as many as fit into one bin, which is where Windows splits a list
        for start in range(0, len(entries), step):
            part, body = entries[start:start + step], b""
            for label, offset in part:
                if form == "lh":
                    code = 0
                    for char in _upper(label):
                        code = (code * 37 + ord(char)) & 0xFFFFFFFF
                    body += pack("<II", offset, code)
                else:
                    body += pack("<I", offset) + (b"" if form == "li" else bytes(ord(char) if ord(char) < 256 else 0 for char in label[:4]).ljust(4, b"\0"))
            leaves.append(bins.put(form.encode() + pack("<H", len(part)) + body))
        return leaves[0] if len(leaves) == 1 else bins.put(b"ri" + pack(f"<H{len(leaves)}I", len(leaves), *leaves))

    def value(label: str, data, used: bool) -> int:
        (kind, body), (raw, narrow) = _registry_data(data), _registry_name(label)
        at, size = bins.take(20 + len(raw), used), len(body)
        if size <= 4:
            size, where = size | 0x80000000, int.from_bytes(body.ljust(4, b"\0"), "little")
        elif size > BIG and minor >= 4:
            # Windows gives the last segment a cell of the full size too.
            parts = [bins.put(body[start:start + BIG].ljust(BIG, b"\0"), used) for start in range(0, size, BIG)]
            where = bins.put(b"db" + pack("<HI", len(parts), bins.put(pack(f"<{len(parts)}I", *parts), used)), used)
        else:
            where = bins.put(body, used)
        bins.data[at + 4:at + 24 + len(raw)] = pack("<2sHIIIHH", b"vk", len(raw), size, where, kind, int(narrow and bool(raw)), 0) + raw
        return at

    def write(key: Key, parent: int, above: dt.datetime, used: bool) -> int:
        nonlocal live, security
        used, when, (raw, narrow) = used and not key.deleted, key.written or above, _registry_name(key.name)
        at = bins.take(76 + len(raw), used)
        live += used
        if parent == NONE:
            security = bins.take(20 + len(_descriptor()))
        children = []
        for child in sorted(key.keys, key=lambda item: _upper(item.name)):
            offset = write(child, at, when, used)
            if used and not child.deleted:
                children.append((child.name, offset))
        # A key is deleted after its subkeys, so its cell no longer counts them. It still counts its values.
        items = [*key.values.items(), *key.removed.items()]
        slots = [value(label, data, used and place < len(key.values)) for place, (label, data) in enumerate(items)]
        listed = bins.put(pack(f"<{len(slots)}I", *slots), used and bool(key.values)) if slots else NONE
        sizes = [max((len(child.name) for child in key.keys), default=0) * 2, 0, max((len(label) for label, _ in items), default=0) * 2, max((len(_registry_data(data).data) for _, data in items), default=0)]
        bins.data[at + 4:at + 80 + len(raw)] = pack("<2sHQ15I2H", b"nk", (0x20 if narrow else 0) | (0x0C if parent == NONE else 0), filetime(when), 0, parent, len(children), 0, subkeys(children), NONE, len(key.values), listed if key.values else NONE, security, NONE, *sizes, 0, len(raw), 0) + raw
        return at

    top = write(root, NONE, root.written, True)
    body = _descriptor()
    bins.data[security + 4:security + 24 + len(body)] = pack("<2sHIIII", b"sk", 0, security, security, live, len(body)) + body
    data = bins.finish()
    head = pack("<4sIIQ7I64s", b"regf", 2 if dirty else 1, 1, stamp, 1, minor, 0, 1, top, len(data), 1, _wide(name[-31:])).ljust(508, b"\0")
    code = 0
    for (word,) in struct.iter_unpack("<I", head):
        code ^= word
    return (head + pack("<I", {0: 1, 0xFFFFFFFF: 0xFFFFFFFE}.get(code, code))).ljust(4096, b"\0") + data


# Well-known registry data. Each helper adds its keys below ``root``, the root key of the hive that Windows keeps them in:
# NTUSER.DAT for user_assist, recent_docs, run_mru and run_key; SYSTEM for the devices, services and settings of the
# computer; SOFTWARE for network_profile, windows_version, profile and run_key(machine=True); Amcache.hve for amcache_file.
EXPLORER, CONTROL = r"Software\Microsoft\Windows\CurrentVersion\Explorer", "ControlSet001"
#: Folders that UserAssist and application ids write as a known-folder id. The first match counts.
_FOLDER_IDS = {
    r"C:\Windows\System32": "1AC14E77-02E7-4E5D-B744-2EB1AE5198B7", r"C:\Windows\SysWOW64": "D65231B0-B2F1-4857-A4CE-A8E7C6EA7D27", r"C:\Windows": "F38BF404-1D43-42F2-9305-67DE0B28FC23",
    r"C:\Program Files (x86)": "7C5A40EF-A0FB-4BFC-874A-C0F2E0B9FA8E", r"C:\Program Files": "6D809377-6AF0-444B-8957-A3773F02200E",
}


def rot13(text: str) -> str:
    return codecs.encode(text, "rot13")


def _folder_id(path: str) -> str:
    for folder, ident in _FOLDER_IDS.items():
        if path.lower().startswith(folder.lower() + "\\"):
            return "{" + ident + "}" + path[len(folder):]
    return path


def systemtime(moment: dt.datetime, tz: dt.tzinfo = UTC) -> bytes:
    """SYSTEMTIME, 16 bytes. NetworkList stores local time, so give the time zone of the computer."""
    local = moment.astimezone(tz)
    return pack("<8H", local.year, local.month, local.isoweekday() % 7, local.day, local.hour, local.minute, local.second, local.microsecond // 1000)


def user_assist(root: Key, written: dt.datetime, programs: list[tuple], *, shortcuts: bool = False) -> Key:
    """Programs started from the desktop. Each is (path, run count, last run[, times in focus, milliseconds in focus])."""
    def record(runs: int, last: dt.datetime | None, focus: int = 0, shown: int = 0) -> bytes:
        return pack("<4I", 0, runs, focus, shown) + pack("<f", -1.0) * 10 + pack("<iQI", -1, filetime(last), 0)

    kind = "{F4E57C4B-2036-45F0-A9AB-443BCFE33D9F}" if shortcuts else "{CEBFF5CD-ACE2-4F4F-9178-9926F41749EA}"
    key = root.at(f"{EXPLORER}\\UserAssist\\{kind}", written, {"Version": 5}).at("Count", written, {rot13("UEME_CTLCUACount:ctor"): record(0, None)})
    for path, *numbers in programs:
        key.values[rot13(_folder_id(path))] = record(*numbers)
    return key


def recent_docs(root: Key, documents: list[tuple[str, dt.datetime]]) -> Key:
    """Documents this user opened, as (name, time). Names without an extension count as folders.

    Windows stores the order only. The one time a key has is that of its newest entry, so each extension's key dates one document.
    """
    newest, groups = sorted(documents, key=lambda item: item[1], reverse=True), {}
    for item in newest:
        stem, dot, extension = item[0].rpartition(".")
        groups.setdefault("", []).append(item)
        groups.setdefault(f".{extension.lower()}" if dot and stem else "Folder", []).append(item)
    for group, items in groups.items():
        key, count = root.at(f"{EXPLORER}\\RecentDocs" + (f"\\{group}" if group else ""), items[0][1]), len(items)
        key.values["MRUListEx"] = pack(f"<{count}Ii", *range(count - 1, -1, -1), -1)
        for place, (name, _) in enumerate(items):
            key.values[str(count - 1 - place)] = _wide(name) + b"\0\0" + file_item(f"{name.rpartition('.')[0] or name}.lnk", attributes=0) + b"\0\0"
    return root.at(f"{EXPLORER}\\RecentDocs")


def run_mru(root: Key, written: dt.datetime, commands: list[str]) -> Key:
    """Text typed into the Run box, newest first."""
    letters = "abcdefghijklmnopqrstuvwxyz"[:len(commands)]
    return root.at(f"{EXPLORER}\\RunMRU", written, {**{letter: command + "\\1" for letter, command in zip(letters, reversed(commands))}, "MRUList": letters[::-1]})


def run_key(root: Key, written: dt.datetime, entries: dict[str, object], *, once: bool = False, machine: bool = False) -> Key:
    """Programs that start at logon: name to command line. ``machine`` addresses the SOFTWARE hive instead of NTUSER.DAT."""
    return root.at(("" if machine else "Software\\") + r"Microsoft\Windows\CurrentVersion\Run" + ("Once" if once else ""), written, entries)


def control_set(root: Key, written: dt.datetime) -> Key:
    """What every SYSTEM hive has: the Select key, which tells which control set is in use, and the environment variables."""
    root.at(f"{CONTROL}\\Control\\Session Manager\\Environment", written, {
        "ComSpec": expand(r"%SystemRoot%\system32\cmd.exe"), "OS": "Windows_NT", "Path": expand(r"%SystemRoot%\system32;%SystemRoot%;%SystemRoot%\System32\Wbem"), "PATHEXT": ".COM;.EXE;.BAT;.CMD;.VBS;.JS;.MSC",
        "PROCESSOR_ARCHITECTURE": "AMD64", "TEMP": expand(r"%SystemRoot%\TEMP"), "TMP": expand(r"%SystemRoot%\TEMP"), "USERNAME": "SYSTEM", "windir": expand("%SystemRoot%")})
    return root.at("Select", written, {"Current": 1, "Default": 1, "Failed": 0, "LastKnownGood": 1})


def usb_storage(root: Key, *, vendor: str, product: str, revision: str, serial: str, installed: dt.datetime, connected: dt.datetime, removed: dt.datetime | None = None, vid: str = "0951", pid: str = "1666", drive: str | None = "E:", volume: str | None = None) -> Key:
    """A USB stick: its keys below Enum\\USB and Enum\\USBSTOR with the four device times, and its entry in MountedDevices."""
    text = {name: value.replace(" ", "_") for name, value in (("vendor", vendor), ("product", product), ("revision", revision))}
    device, instance = f"Disk&Ven_{text['vendor']}&Prod_{text['product']}&Rev_{text['revision']}", f"{serial}&0"
    container = "{" + stable_guid("container", vid, pid, serial) + "}"
    root.at(f"{CONTROL}\\Enum\\USB\\VID_{vid}&PID_{pid}\\{serial}", connected, {
        "DeviceDesc": "@usbstor.inf,%genericbulkonly.devicedesc%;USB Mass Storage Device", "LocationInformation": "Port_#0002.Hub_#0001", "Capabilities": 0x94, "ConfigFlags": 0, "ContainerID": container,
        "HardwareID": [f"USB\\VID_{vid}&PID_{pid}&REV_0100", f"USB\\VID_{vid}&PID_{pid}"], "CompatibleIDs": ["USB\\Class_08&SubClass_06&Prot_50", "USB\\Class_08&SubClass_06", "USB\\Class_08"],
        "ClassGUID": "{36fc9e60-c465-11cf-8056-444553540000}", "Service": "USBSTOR", "Mfg": "@usbstor.inf,%generic.mfg%;Compatible USB storage device"})
    key = root.at(f"{CONTROL}\\Enum\\USBSTOR\\{device}\\{instance}", connected, {
        "DeviceDesc": "@disk.inf,%disk_devdesc%;Disk drive", "Capabilities": 0x10, "ConfigFlags": 0, "ContainerID": container,
        "HardwareID": [f"USBSTOR\\Disk{text['vendor']:_<8}{text['product']:_<16}{text['revision']:_<4}", "USBSTOR\\GenDisk", "GenDisk"], "CompatibleIDs": ["USBSTOR\\Disk", "USBSTOR\\RAW", "GenDisk"],
        "ClassGUID": "{4d36e967-e325-11ce-bfc1-08002be10318}", "Service": "disk", "Mfg": "@disk.inf,%genmanufacturer%;(Standard disk drives)", "FriendlyName": f"{vendor} {product} USB Device"})
    for number, moment in (("0064", installed), ("0065", installed), ("0066", connected), ("0067", removed)):
        if moment:
            key.at(f"Properties\\{{83da6326-97a6-4088-9453-a1923f573b29}}\\{number}", moment, {"": Raw(0xFFFF0010, pack("<Q", filetime(moment)))})
    if drive:
        path = _wide(f"_??_USBSTOR#{device}#{instance}#{{53f56307-b6bf-11d0-94f2-00a0c91efb8b}}")
        mounted_device(root, connected, drive, path, volume or stable_guid("volume", device, serial))
    return key


def mounted_device(root: Key, written: dt.datetime, drive: str, data: bytes | str | tuple[int, int], volume: str | None = None) -> Key:
    """What a drive letter stands for: a device path (bytes), the GUID of a GPT partition (text), or (disk signature, byte offset)."""
    raw = data if isinstance(data, bytes) else b"DMIO:ID:" + _guid(data) if isinstance(data, str) else pack("<IQ", *data)
    before = next((key.written for key in root.keys if key.name == "MountedDevices"), None)
    return root.at("MountedDevices", max(written, before or written), {f"\\DosDevices\\{drive}": raw, f"\\??\\Volume{{{volume or stable_guid('volume', drive, raw.hex())}}}": raw})


def time_zone(root: Key, written: dt.datetime, name: str = "SE Asia Standard Time", offset: str = "+07:00", *, standard: str = "@tzres.dll,-562", daylight: str = "@tzres.dll,-561", rules: tuple[tuple[int, int, int, int], tuple[int, int, int, int]] | None = None, summer: bool = False) -> Key:
    """The computer's time zone. ``rules`` are the starts of daylight and of standard time, each (month, week 1-5, weekday with
    Sunday 0, hour); ``summer`` says that daylight time was in force when the hive was copied."""
    minutes = -int(zone(offset).utcoffset(None).total_seconds() // 60)
    starts = [pack("<8H", 0, month, week, hour, 0, 0, 0, weekday) for month, week, weekday, hour in rules] if rules else [bytes(16)] * 2
    return root.at(f"{CONTROL}\\Control\\TimeZoneInformation", written, {
        "Bias": minutes, "DaylightBias": -60 if rules else 0, "DaylightName": daylight, "DaylightStart": starts[0], "StandardBias": 0, "StandardName": standard, "StandardStart": starts[1],
        "TimeZoneKeyName": name, "DynamicDaylightTimeDisabled": 0, "ActiveTimeBias": minutes - (60 if rules and summer else 0)})


def computer_name(root: Key, written: dt.datetime, name: str, domain: str = "") -> Key:
    root.at(f"{CONTROL}\\Services\\Tcpip\\Parameters", written, {"Hostname": name, "NV Hostname": name, "Domain": domain, "NV Domain": domain})
    return root.at(f"{CONTROL}\\Control\\ComputerName\\ComputerName", written, {"": "mnmsrvc", "ComputerName": name.upper()})


def service(root: Key, written: dt.datetime, name: str, path: str, *, start: int = 2, kind: int = 0x10, display: str | None = None, account: str = "LocalSystem") -> Key:
    """An installed service. ``start``: 2 automatic, 3 on demand, 4 disabled. ``kind``: 0x10 own process, 1 driver."""
    return root.at(f"{CONTROL}\\Services\\{name}", written, {"Type": kind, "Start": start, "ErrorControl": 1, "ImagePath": expand(path), "DisplayName": display or name, "ObjectName": account})


def bam(root: Key, sid: str, programs: dict[str, dt.datetime], disk: int = 3) -> Key:
    """Background Activity Moderator (Windows 10 and 11): the last run of each program of one user."""
    records = {f"\\Device\\HarddiskVolume{disk}{path[2:]}": pack("<Q8xII", filetime(when), 0, 2) for path, when in programs.items()}
    return root.at(f"{CONTROL}\\Services\\bam\\State\\UserSettings\\{sid}", max(programs.values()), {"Version": 1, "SequenceNumber": len(records), **records})


def shutdown(root: Key, when: dt.datetime) -> Key:
    return root.at(f"{CONTROL}\\Control\\Windows", when, {"ShutdownTime": pack("<Q", filetime(when))})


def network_profile(root: Key, name: str, created: dt.datetime, connected: dt.datetime, *, tz: dt.tzinfo, category: int = 0, kind: int = 0x47, gateway: str = "02:00:5e:10:00:01", suffix: str = "<none>") -> Key:
    """A network this computer joined. Its two times are local time, so ``tz`` is required. ``kind``: 0x47 wireless, 6 wired, 0x17 VPN."""
    base, guid = r"Microsoft\Windows NT\CurrentVersion\NetworkList", "{" + stable_guid("network", name, gateway).upper() + "}"
    signature = "010103000F0000F0080000000F0000F0" + hashlib.sha256(f"{name}\0{gateway}".encode()).hexdigest().upper()
    root.at(f"{base}\\Signatures\\Unmanaged\\{signature}", created, {"ProfileGuid": guid, "Description": name, "Source": 8, "DnsSuffix": suffix, "FirstNetwork": name, "DefaultGatewayMac": bytes.fromhex(gateway.replace(":", ""))})
    return root.at(f"{base}\\Profiles\\{guid}", connected, {"ProfileName": name, "Description": name, "Managed": 0, "Category": category, "DateCreated": systemtime(created, tz), "NameType": kind, "DateLastConnected": systemtime(connected, tz)})


def windows_version(root: Key, written: dt.datetime, installed: dt.datetime, *, product: str = "Windows 10 Pro", display: str = "22H2", build: str = "19045", owner: str = "") -> Key:
    """Version, installation time and standard folders. ``CurrentVersion`` is 6.3 on every Windows 10 and 11."""
    root.at(r"Microsoft\Windows\CurrentVersion", written, {"ProgramFilesDir": r"C:\Program Files", "ProgramFilesDir (x86)": r"C:\Program Files (x86)", "ProgramW6432Dir": r"C:\Program Files", "CommonFilesDir": r"C:\Program Files\Common Files"})
    return root.at(r"Microsoft\Windows NT\CurrentVersion", written, {
        "SystemRoot": r"C:\Windows", "PathName": r"C:\Windows", "ProductName": product, "DisplayVersion": display, "CurrentVersion": "6.3", "CurrentMajorVersionNumber": 10, "CurrentMinorVersionNumber": 0, "CurrentBuild": build, "CurrentBuildNumber": build,
        "EditionID": "Professional", "InstallationType": "Client", "RegisteredOwner": owner, "InstallDate": unix(installed), "InstallTime": qword(filetime(installed))})


def profile(root: Key, written: dt.datetime, sid: str, folder: str) -> Key:
    """Links a user's SID to the profile folder."""
    root.at(r"Microsoft\Windows NT\CurrentVersion\ProfileList", written, {"ProfilesDirectory": expand(r"%SystemDrive%\Users"), "ProgramData": expand(r"%SystemDrive%\ProgramData"), "Public": expand(r"%SystemDrive%\Users\Public")})
    return root.at(f"Microsoft\\Windows NT\\CurrentVersion\\ProfileList\\{sid}", written, {"ProfileImagePath": expand(folder), "Flags": 0, "State": 0, "Sid": sid_bytes(sid)})


def amcache_file(root: Key, written: dt.datetime, path: str, *, sha1: str, size: int, linked: dt.datetime, publisher: str = "", product: str = "", version: str = "", language: int = 1033) -> Key:
    """A program in Amcache.hve. ``sha1`` is the hash of its first 31,457,280 bytes. Windows writes four zeros in front of it."""
    if len(sha1) != 40:
        raise ValueError("a SHA-1 has 40 hexadecimal digits")
    name = path.rsplit("\\", 1)[-1]
    mark = f"{name.lower()}|{hashlib.sha256(path.lower().encode()).hexdigest()[:16]}"
    return root.at(f"Root\\InventoryApplicationFile\\{mark}", written, {
        "ProgramId": "0006" + hashlib.sha1(f"{publisher}\0{product}\0{version}".encode()).hexdigest() + "0000ffff", "FileId": "0000" + sha1.lower(), "LowerCaseLongPath": path.lower(), "LongPathHash": mark, "Name": name, "OriginalFileName": name.lower(),
        "Publisher": publisher, "Version": version, "BinFileVersion": version, "BinaryType": "pe64_amd64", "ProductName": product, "ProductVersion": version, "LinkDate": linked.astimezone(UTC).strftime("%m/%d/%Y %H:%M:%S"),
        "BinProductVersion": version, "Size": qword(size), "Language": language, "Usn": qword(0)})


# -- Shortcuts (LNK) -----------------------------------------------------------------------------------------------------------
THIS_PC, NETWORK, LINK_CLASS = "20d04fe0-3aea-1069-a2d8-08002b30309d", "208d2c60-3aea-1069-a2d7-08002b30309d", "00021401-0000-0000-c000-000000000046"
DRIVE_TYPES = {"removable": 2, "fixed": 3, "network": 4, "optical": 5, "ram": 6}


class Volume(NamedTuple):
    serial: int = 0x1A2B3C4D
    label: str = "OS"
    kind: str = "fixed"


def time_uuid(when: dt.datetime, mac: str = "02:00:5e:10:00:07", sequence: int = 0x1F2A) -> str:
    """A version 1 UUID, the form of an NTFS object id: a time and a network address.

    The address must be a locally administered one (second-lowest bit of its first byte set), so it belongs to no real card.
    """
    node = int(mac.replace(":", "").replace("-", ""), 16)
    if not node >> 41 & 1:
        raise ValueError(f"{mac} is not a locally administered address")
    ticks = filetime(when) + 5_748_192_000_000_000  # from 1601 to 1582
    return str(uuid.UUID(fields=(ticks & 0xFFFFFFFF, ticks >> 32 & 0xFFFF, ticks >> 48 & 0x0FFF | 0x1000, sequence >> 8 & 0x3F | 0x80, sequence & 0xFF, node)))


def mft_reference(record: int, sequence: int = 1) -> int:
    """NTFS file reference: the MFT record number and its sequence number."""
    return sequence << 48 | record


def _fat(moment: dt.datetime | None) -> tuple[int, int]:
    return dos(moment, UTC)[:2] if moment else (0, 0)


def _short_name(name: str) -> str:
    """The 8.3 name; a longer one becomes ``QUARTE~1.XLS``, which assumes that no file with the same start came before it."""
    stem, dot, extension = name.rpartition(".")
    stem, extension = (stem, extension) if dot and stem else (name, "")
    fits = name.isascii() and " " not in name and "." not in stem and 0 < len(stem) <= 8 and len(extension) <= 3
    if fits:
        return name
    stem, extension = ("".join(char for char in part.upper() if char.isascii() and (char.isalnum() or char in "_-$~!#%&{}()@'^")) for part in (stem, extension))
    return f"{stem[:6] or '_'}~1" + (f".{extension[:3]}" if extension else "")


def file_item(name: str, *, folder: bool = False, size: int = 0, created: dt.datetime | None = None, modified: dt.datetime | None = None, accessed: dt.datetime | None = None, reference: int = 0, attributes: int | None = None) -> bytes:
    """Shell item of a file or folder. It stores times as FAT words, in UTC and in steps of two seconds."""
    short = _short_name(name).encode("ascii") + b"\0"
    head = pack("<BxIHHH", 0x31 if folder else 0x32, size & 0xFFFFFFFF, *_fat(modified), (0x10 if folder else 0x20) if attributes is None else attributes) + short + bytes(len(short) % 2)
    long = _wide(name) + b"\0\0"
    # Extension block 0xbeef0004 in version 9 (Windows 8.1 and later). Its last word is its own offset inside the item.
    block = pack("<HHI4HHHQQHII", 48 + len(long), 9, 0xBEEF0004, *_fat(created), *_fat(accessed), 46, 0, reference, 0, 0, 0, 0) + long + pack("<H", 2 + len(head))
    return pack("<H", 2 + len(head) + len(block)) + head + block


def item_list(path: str, *, folders: dict[str, dict] | None = None, **last) -> bytes:
    """Shell items of a local path or of ``\\\\server\\share\\…``, without the closing zero.

    ``last`` are the arguments of file_item for the last part, and ``folders`` maps a folder's name to those of its item.
    """
    def item(body: bytes) -> bytes:
        return pack("<H", len(body) + 2) + body

    if path.startswith("\\\\"):
        server, share, *parts = path[2:].split("\\")
        out = item(b"\x1f\x58" + _guid(NETWORK)) + item(b"\xc3\x01\xc1" + f"\\\\{server}\\{share}".encode("cp1252", "replace") + b"\0Microsoft Network\0\0\x02\0")
    else:
        drive, *parts = path.split("\\")
        out = item(b"\x1f\x50" + _guid(THIS_PC)) + item(b"\x2f" + f"{drive}\\".encode("ascii").ljust(22, b"\0"))
    parts = [part for part in parts if part]
    for place, name in enumerate(parts, 1):
        out += file_item(name, **last) if place == len(parts) else file_item(name, folder=True, **(folders or {}).get(name, {}))
    return out


def _link_info(target: str, volume: Volume) -> bytes:
    """Where the target was: on a local volume, or on a network share."""
    def ansi(text: str) -> bytes:
        return text.encode("cp1252", "replace") + b"\0"

    def narrow(text: str) -> bool:
        return text.encode("cp1252", "replace").decode("cp1252") == text

    if target.startswith("\\\\"):
        server, share, *rest = target[2:].split("\\")
        name = ansi(f"\\\\{server}\\{share}".upper())
        network = pack("<5I", 20 + len(name), 2, 20, 0, 0x20000) + name
        return pack("<7I", 28 + len(network) + len(ansi("\\".join(rest))), 28, 2, 0, 0, 28, 28 + len(network)) + network + ansi("\\".join(rest))
    if narrow(volume.label):
        medium = pack("<4I", 16 + len(ansi(volume.label)), DRIVE_TYPES[volume.kind], volume.serial, 16) + ansi(volume.label)
    else:
        medium = pack("<5I", 22 + len(_wide(volume.label)), DRIVE_TYPES[volume.kind], volume.serial, 20, 20) + _wide(volume.label) + b"\0\0"
    # The Unicode path is only there when the code page of the computer cannot write it.
    head, wide = (28, b"") if narrow(target) else (36, _wide(target) + b"\0\0" + b"\0\0")
    path = head + len(medium)
    suffix = path + len(ansi(target))
    extra = pack("<2I", suffix + 1, suffix + 1 + len(wide) - 2) if wide else b""
    return pack("<7I", suffix + 1 + len(wide), head, 1, head, path, 0, suffix) + extra + medium + ansi(target) + b"\0" + wide


def lnk(target: str, *, folder: bool = False, size: int = 0, created: dt.datetime | None = None, modified: dt.datetime | None = None, accessed: dt.datetime | None = None, attributes: int | None = None, volume: Volume = Volume(), reference: int = 0, folders: dict[str, dict] | None = None, items: bool = True,
        description: str | None = None, relative: str | None = None, working: str | None = None, arguments: str | None = None, icon: str | None = None, icon_index: int = 0, show: int = 1, hotkey: int = 0, machine: str | None = None, droid: tuple[str, str] | None = None, birth: tuple[str, str] | None = None) -> bytes:
    """A shortcut. Times, size and attributes are those of the target when the shortcut was last written.

    ``machine`` adds the tracker data: the computer's NetBIOS name and ``droid``, the object ids (volume, file) of the target.
    ``birth`` holds the ids the target had where it was created; they differ after a move to another volume. Without ``droid``,
    ids are made from the other values, with a locally administered network address.
    """
    attributes = (0x10 if folder else 0x20) if attributes is None else attributes
    strings = [(0x4, description), (0x8, relative), (0x10, working), (0x20, arguments), (0x40, icon)]
    flags = 0x80 | (0x1 if items else 0) | 0x2 | sum(bit for bit, text in strings if text is not None)
    out = pack("<I16sIIQQQIiIHHII", 76, _guid(LINK_CLASS), flags, attributes, filetime(created), filetime(accessed), filetime(modified), size & 0xFFFFFFFF, icon_index, show, hotkey, 0, 0, 0)
    if items:
        body = item_list(target, folders=folders, folder=folder, size=size, created=created, modified=modified, accessed=accessed, reference=reference, attributes=attributes)
        out += pack("<H", len(body) + 2) + body + b"\0\0"
    out += _link_info(target, volume)
    for _, text in strings:
        if text is not None:
            out += pack("<H", len(_wide(text)) // 2) + _wide(text)
    if machine:
        ids = droid or (stable_guid("volume", volume.serial, machine), time_uuid(created or dt.datetime(2026, 1, 1, tzinfo=UTC)))
        out += pack("<4I16s", 96, 0xA0000003, 88, 0, machine.lower().encode("ascii")[:15]) + b"".join(map(_guid, (*ids, *(birth or ids))))
    return out + bytes(4)


# -- Jump lists ----------------------------------------------------------------------------------------------------------------
def app_id(path: str) -> str:
    """The application id in the name of a jump list: a CRC-64 of the program path, or of the id a program registers itself."""
    code = 0xFFFFFFFFFFFFFFFF
    for byte in _wide(_folder_id(path).upper()):
        code ^= byte
        for _ in range(8):
            code = code >> 1 ^ (0x92C64265D32139A4 if code & 1 else 0)
    return f"{code:x}"


def jumplist_custom(categories: list[tuple[str | None, list[bytes]]]) -> bytes:
    """``<app id>.customDestinations-ms``: links that a program put into its own jump list.

    Each category is (name, links). The name None stands for the task list; "frequent" and "recent" name the lists that
    Windows keeps itself, and hold no links.
    """
    out = pack("<III", 2, len(categories), 0)
    for name, links in categories:
        if name in ("frequent", "recent"):
            out += pack("<II", 1, 1 if name == "frequent" else 2)
        else:
            out += pack("<II", 2, len(links)) if name is None else pack("<IH", 0, len(_wide(name)) // 2) + _wide(name) + pack("<I", len(links))
            out += b"".join(_guid(LINK_CLASS) + link for link in links)
        out += pack("<I", 0xBABFFBAB)
    return out


def compound(streams: dict[str, bytes], *, modified: dt.datetime | None = None) -> bytes:
    """An OLE compound file (version 3, 512-byte sectors) with streams in its root. Streams below 4096 bytes share the mini stream."""
    free, end, table = 0xFFFFFFFF, 0xFFFFFFFE, 0xFFFFFFFD
    body, fat, small, short, starts = bytearray(), [], bytearray(), [], {}

    def chain(data: bytes, sector: int, sectors: list[int], room: bytearray) -> int:
        count, start = -(-len(data) // sector), len(sectors)
        if not count:
            return end
        sectors += [*range(start + 1, start + count), end]
        room += data.ljust(count * sector, b"\0")
        return start

    for name, data in streams.items():
        if len(_wide(name)) > 62:
            raise ValueError(f"the stream name {name!r} is longer than 31 characters")
        starts[name] = chain(data, 512, fat, body) if len(data) >= 4096 else chain(data, 64, short, small)
    mini, minifat = chain(bytes(small), 512, fat, body), chain(pack(f"<{len(short)}I", *short).ljust(-(-len(short) // 128) * 512, b"\xff"), 512, fat, body)
    # Entries keep the order in which streams were added. The names form a red-black tree: shorter names first, then by letter.
    # Splitting at the middle fills every level but the last, so a tree with a red last level follows the rules.
    numbers, ordered = {name: place for place, name in enumerate(streams, 1)}, sorted(streams, key=lambda name: (len(_wide(name)), _upper(name)))
    deepest, links = len(ordered).bit_length() - 1, {}
    full = len(ordered) == (1 << deepest + 1) - 1

    def tree(part: list[str], depth: int) -> int:
        if not part:
            return free
        middle = len(part) // 2
        links[part[middle]] = tree(part[:middle], depth + 1), tree(part[middle + 1:], depth + 1), int(depth < deepest or full)
        return numbers[part[middle]]

    def entry(name: str, kind: int, black: int, left: int, right: int, child: int, when: int, start: int, size: int) -> bytes:
        return pack("<64sHBBIII16xIQQIQ", _wide(name), len(_wide(name)) + 2 if name else 0, kind, black, left, right, child, 0, 0, when, start, size)

    top = tree(ordered, 0)
    directory = entry("Root Entry", 5, 1, free, free, top, filetime(modified), mini, len(small))
    for name, data in streams.items():
        directory += entry(name, 2, links[name][2], *links[name][:2], free, 0, starts[name], len(data))
    directory += entry("", 0, 0, free, free, free, 0, 0, 0) * (-(len(streams) + 1) % 4)
    first = chain(directory, 512, fat, body)
    tables = 0
    while tables * 128 < len(fat) + tables:
        tables += 1
    if tables > 109:
        raise ValueError("this writer stores at most about 7 MB")
    places = list(range(len(fat), len(fat) + tables))
    fat += [table] * tables
    body += pack(f"<{len(fat)}I", *fat).ljust(tables * 512, b"\xff")
    head = pack("<8s16xHHHHH6xIIIIIIIII", bytes.fromhex("d0cf11e0a1b11ae1"), 0x3E, 3, 0xFFFE, 9, 6, 0, tables, first, 0, 4096, minifat, -(-len(short) // 128), end, 0)
    return head + pack("<109I", *places, *[free] * (109 - tables)) + bytes(body)


@dataclass
class JumpItem:
    """One item of an automatic jump list. ``pinned`` is its place among the pinned items, counted from 0."""

    path: str
    link: bytes
    used: dt.datetime
    machine: str = ""
    uses: int = 1
    pinned: int | None = None
    droid: tuple[str, str] | None = None
    birth: tuple[str, str] | None = None
    number: int | None = None


def jumplist_automatic(items: list[JumpItem], *, version: int = 4, leftover: dict[int, bytes] | None = None) -> bytes:
    """``<app id>.automaticDestinations-ms``: a DestList, newest item first, and one link stream per item.

    ``version`` 1 is Windows 7 and 8, 3 and 4 are Windows 10 and later. ``leftover`` adds link streams that the DestList does
    not list. The first eight bytes of an entry are zero here: Windows stores a value there whose meaning is not documented.
    """
    ordered, taken, links = sorted(items, key=lambda item: item.used), {item.number for item in items} | set(leftover or {}), dict(leftover or {})
    number, rows = 0, []
    for item in ordered:
        if item.number is None:
            number += 1
            while number in taken:
                number += 1
        current = item.number or number
        links[current] = item.link
        ids = b"".join(map(_guid, (*item.droid, *(item.birth or item.droid)))) if item.droid else bytes(64)
        row = bytes(8) + ids + pack("<16sIIfQi", item.machine.lower().encode("ascii")[:15], current, 0, float(item.uses), filetime(item.used), -1 if item.pinned is None else item.pinned)
        path = pack("<H", len(_wide(item.path)) // 2) + _wide(item.path)
        rows.append(row + (path if version == 1 else pack("<iIQ", -1, item.uses, 0) + path + bytes(4)))
    pinned, last = sum(item.pinned is not None for item in items), max(links, default=0)
    head = pack("<IIIfIIII", version, len(items), pinned, float(sum(item.uses for item in items)), last, 0, last + 1, 0)
    streams = {f"{place:x}": links[place] for place in sorted(links)}
    return compound({**streams, "DestList": head + b"".join(reversed(rows))}, modified=max((item.used for item in items), default=None))


# -- Prefetch ------------------------------------------------------------------------------------------------------------------
def prefetch_hash(path: str, *, disk: int = 3, command: str = "") -> int:
    """The number in the name of a prefetch file (Windows Vista and later), over the upper-case device path."""
    code = 314159
    for byte in _wide(f"\\DEVICE\\HARDDISKVOLUME{disk}{path[2:]}{command}".upper()):
        code = code * 37 + byte & 0xFFFFFFFF
    return code


def prefetch_name(path: str, *, disk: int = 3, command: str = "") -> str:
    """The file name Windows gives, such as ``CMD.EXE-0BD30981.pf``."""
    program = path.rsplit("\\", 1)[-1].upper()[:29]
    return f"{program}-{prefetch_hash(path, disk=disk, command=command):08X}.pf"


def prefetch(path: str, runs: list[dt.datetime], *, count: int | None = None, files: list[str] | tuple[str, ...] = (), version: int = 26, volume: int = 0x1A2B3C4D, formatted: dt.datetime | None = None, disk: int = 3, references: dict[str, int] | None = None, command: str = "", pack_mam: bool = True) -> bytes:
    """The prefetch file of one program, with up to eight last run times.

    Version 26 is Windows 8.1 and lies uncompressed on the disk. Versions 30 (Windows 10) and 31 (Windows 11) come wrapped in
    a compressed MAM file, as Windows stores them; ``pack_mam=False`` leaves the wrapper out. ``files`` are the other files the
    program loaded, as normal paths; the program and ntdll.dll are always in the list. ``command`` is the command line that
    Windows adds to the hashed path of hosting programs such as svchost.exe.
    """
    if version not in (26, 30, 31):
        raise ValueError("this writer knows prefetch versions 26, 30 and 31")
    late, created = version >= 30, filetime(formatted or dt.datetime(2025, 11, 3, 8, 30, tzinfo=UTC))
    device = f"\\VOLUME{{{created:016x}-{volume:08x}}}" if late else f"\\DEVICE\\HARDDISKVOLUME{disk}"
    loaded = list(dict.fromkeys(name.upper() for name in ("C:\\Windows\\System32\\ntdll.dll", path, *files)))
    known = {name.upper(): value for name, value in (references or {}).items()}
    records = [known.get(name, mft_reference(41000 + place * 7)) for place, name in enumerate(loaded)]
    metrics, traces, names = b"", b"", b""
    for place, name in enumerate(loaded):
        text = device + name[2:]
        metrics += pack("<6IQ", place, 1, 1, len(names), len(text), 0x200, records[place])
        traces += pack("<IBBH", place * 8, 2, 0xC0, 0xFFFF) if late else pack("<II4B", NONE, 0, 2, 1, 3, 1)
        names += _wide(text) + b"\0\0"
    folders = sorted({device + "\\".join(parts[:depth]) for parts in (name[2:].split("\\") for name in loaded) for depth in range(2, len(parts))})
    listed = b"".join(pack("<H", len(folder)) + _wide(folder) + b"\0\0" for folder in folders)
    title, entry = (_wide(device) + b"\0\0").ljust(-(-(len(device) * 2 + 2) // 8) * 8, b"\0"), 96 if late else 104
    links = pack("<IIQ", 3, len(loaded), 0) + pack(f"<{len(records)}Q", *records)
    where = entry + len(title)
    # Two fields at the end repeat the number of folders in real files; their purpose is not documented.
    media = pack("<IIQIIIIIII", entry, len(device), created, volume, where, len(links), where + len(links), len(folders), len(loaded), 0).ljust(entry - 28 if late else entry - 32, b"\0")
    media = (media + pack("<I", len(folders))).ljust(entry, b"\0") + title + links + listed
    first = 296 if late else 304
    trace_at, name_at = first + len(metrics), first + len(metrics) + len(traces)
    volume_at = -(-(name_at + len(names)) // 8) * 8
    program = path.rsplit("\\", 1)[-1].upper()[:29]
    head = pack("<I4sII60sII", version, b"SCCA", 0x11, volume_at + len(media), _wide(program), prefetch_hash(path, disk=disk, command=command), 0)
    head += pack("<11I", first, len(loaded), trace_at, len(loaded), name_at, len(names), volume_at, 1, len(media), len(folders), 1)
    last = sorted(runs, reverse=True)[:8]
    head += b"".join(pack("<Q", filetime(moment)) for moment in last).ljust(64, b"\0") + bytes(8 if late else 16) + pack("<III", len(runs) if count is None else count, 1, 3)
    data = (head.ljust(first, b"\0") + metrics + traces + names).ljust(volume_at, b"\0") + media
    return b"MAM\x04" + pack("<I", len(data)) + _xpress(data) if late and pack_mam else data


def _code_lengths(weights: dict[int, int]) -> dict[int, int]:
    """Huffman code lengths of at most 15 bits. Halving the weights flattens a tree that is too deep."""
    while True:
        heap = [(weight, symbol, (symbol,)) for symbol, weight in weights.items()]
        heapq.heapify(heap)
        lengths = dict.fromkeys(weights, 0)
        while len(heap) > 1:
            (one, first, left), (two, second, right) = heapq.heappop(heap), heapq.heappop(heap)
            for symbol in left + right:
                lengths[symbol] += 1
            heapq.heappush(heap, (one + two, min(first, second), left + right))
        if max(lengths.values()) <= 15:
            return lengths
        weights = {symbol: weight + 1 >> 1 for symbol, weight in weights.items()}


def _xpress(data: bytes) -> bytes:
    """XPRESS Huffman compression as in [MS-XCA] 2.1. Each block of 64 KiB has its own codes and refers to itself only."""
    out = bytearray()
    for start in range(0, len(data), 65536):
        block, tokens, seen, at = data[start:start + 65536], [], {}, 0
        while at < len(block):
            key, length = block[at:at + 3], 0
            before = seen.get(key) if len(key) == 3 else None
            if before is not None:
                while at + length < len(block) and block[before + length] == block[at + length]:
                    length += 1
                bits = (at - before).bit_length() - 1
                tokens.append((256 + min(length - 3, 15) + 16 * bits, length - 3, bits, at - before - (1 << bits)))
            else:
                tokens.append((block[at], 0, 0, 0))
            for place in range(at, at + max(length, 1)):
                seen[block[place:place + 3]] = place
            at += max(length, 1)
        if start + 65536 >= len(data):
            tokens.append((256, 0, 0, 0))  # end of the data
        weights = {}
        for symbol, *_ in tokens:
            weights[symbol] = weights.get(symbol, 0) + 1
        if len(weights) == 1:
            weights[0 if 0 not in weights else 1] = 1  # a code needs two symbols
        lengths, codes, code, last = _code_lengths(weights), {}, 0, 0
        for size, symbol in sorted((size, symbol) for symbol, size in lengths.items()):
            code, last = code << size - last, size
            codes[symbol] = code
            code += 1
        out += bytes(lengths.get(place * 2, 0) | lengths.get(place * 2 + 1, 0) << 4 for place in range(256))
        # The reader takes two 16-bit words at once, so each word goes to a place that was kept free two words earlier. Bytes for
        # long matches stand between the words.
        slots, word, room = [len(out), len(out) + 2], 0, 16
        out += bytes(4)

        def put(size: int, value: int) -> None:
            nonlocal word, room
            if size > room:
                pack_into("<H", out, slots.pop(0), word << room | value >> size - room)
                slots.append(len(out))
                out.extend(bytes(2))
                size, word, room = size - room, 0, 16
                value &= (1 << size) - 1
            word, room = word << size | value, room - size

        for symbol, extra, bits, rest in tokens:
            put(lengths[symbol], codes[symbol])
            if symbol >= 256 and extra >= 15:
                out += bytes([extra - 15]) if extra - 15 < 255 else b"\xff" + pack("<H", extra)
            put(bits, rest)
        pack_into("<H", out, slots[0], word << room)
    return bytes(out)


# -- Recycle Bin ---------------------------------------------------------------------------------------------------------------
def recycle_info(path: str, size: int, deleted: dt.datetime, *, version: int = 2) -> bytes:
    """The ``$I`` file: where a deleted file came from, its size and when it was deleted. Version 1 is Windows Vista to 8.1."""
    text = _wide(path) + b"\0\0"
    if version == 2:
        return pack("<QQQI", 2, size, filetime(deleted), len(text) // 2) + text
    if version != 1 or len(text) > 520:
        raise ValueError("version 1 holds paths of at most 259 characters" if version == 1 else f"unknown version {version}")
    return pack("<QQQ520s", 1, size, filetime(deleted), text)


def recycle_names(path: str, seed: str = "") -> tuple[str, str]:
    """The names of a deleted file's record and content: ``$I`` and ``$R``, six random letters or digits, and the extension."""
    name, digest = path.rsplit("\\", 1)[-1], hashlib.sha256(f"{seed}\0{path}".encode()).digest()
    code = "".join("ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"[byte % 36] for byte in digest[:6])
    return tuple(f"${letter}{code}" + (f".{name.rpartition('.')[2]}" if "." in name[1:] else "") for letter in "IR")
