"""LAB-07 The Quiet Server: exercises for DF-203, DF-211 and DF-410 on one Ubuntu server of a university workshop.

The first half of this module writes the logs of a Linux host. One list of events gives auth.log, the journal and wtmp,
so times and process ids agree between them. suspicious_login.py and midnight_job.py use the same writers.

Formats follow the sources of the programs that Ubuntu 22.04 ships: OpenSSH 8.9 (auth.c, packet.c, loginrec.c), Linux-PAM
1.4 (pam_unix), systemd 249 (job.c, logind-session.c, utmp-wtmp.c, logs-show.c), rsyslog 8.2112 (ratelimit.c), sudo 1.9
and util-linux 2.37 (utmpdump.c). The public keys are filler: nobody has private keys for them.
"""

from __future__ import annotations

import base64
import datetime as dt
import gzip
import hashlib
import io
import ipaddress
import re
import struct
import tarfile
from typing import NamedTuple

from ..lib.case import Case
from ..lib.clock import UTC, at, iso, later, syslog, unix, unix_ms, zone
from ..lib.cloud import gz, json_lines, stable_id


# -- small tools -------------------------------------------------------------------------------------
def pick(low: int, high: int, *words: object) -> int:
    """A repeatable number from ``low`` to ``high`` that depends only on the words."""
    return low + int(hashlib.sha256(":".join(map(str, words)).encode()).hexdigest()[:12], 16) % (high - low + 1)


def only(lines: list[str], *words: str) -> str:
    """The row id of the one line that contains all words."""
    found = [number for number, text in enumerate(lines, 1) if all(word in text for word in words)]
    assert len(found) == 1, (words, found[:5])
    return f"L{found[0]}"


def public_key(kind: str, name: str) -> bytes:
    """An SSH public key blob (RFC 4253 section 6.6, RFC 8709) without a private key: its numbers are only filler."""
    def field(data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + data
    if kind == "ED25519":
        return field(b"ssh-ed25519") + field(hashlib.shake_256(name.encode()).digest(32))
    modulus = bytearray(hashlib.shake_256(name.encode()).digest(256))
    modulus[0] |= 0x80
    modulus[-1] |= 1
    return field(b"ssh-rsa") + field(b"\x01\x00\x01") + field(b"\x00" + modulus)


def fingerprint(blob: bytes) -> str:
    return "SHA256:" + base64.b64encode(hashlib.sha256(blob).digest()).decode().rstrip("=")


def key_line(kind: str, name: str) -> str:
    """One line of an authorized_keys file. The comment is the name."""
    return f"{'ssh-rsa' if kind == 'RSA' else 'ssh-ed25519'} {base64.b64encode(public_key(kind, name)).decode()} {name}"


# -- one host, many logs -----------------------------------------------------------------------------
class Login(NamedTuple):
    """One SSH login. ``audit`` and ``child`` stand for the session number and the process id, which are known at the end."""
    start: dt.datetime
    end: dt.datetime | None
    user: str
    uid: int
    address: str
    tty: str
    audit: int
    child: int
    port: int


class Row(NamedTuple):
    moment: dt.datetime
    program: str
    pid: int | None
    plain: bool
    auth: bool
    text: str
    fields: dict


JOB_START = {"MESSAGE_ID": "7d4958e842da4a758f6c1cdc7b36dcc5", "CODE_FILE": "src/core/job.c", "CODE_LINE": "557", "CODE_FUNC": "job_emit_start_message", "JOB_TYPE": "start"}
JOB_DONE = {"MESSAGE_ID": "39f53479d3a045ac8e11786248231fbf", "CODE_FILE": "src/core/job.c", "CODE_LINE": "713", "CODE_FUNC": "job_emit_done_message", "JOB_TYPE": "start", "JOB_RESULT": "done"}
JOB_STOPPING = JOB_START | {"MESSAGE_ID": "de5b426a63be47a7b6ac3eaac82e2f6f", "JOB_TYPE": "stop"}
JOB_STOPPED = JOB_DONE | {"MESSAGE_ID": "9d1aaa27d60140bd96365438aad20286", "JOB_TYPE": "stop"}
SUCCESS = {"MESSAGE_ID": "7ad2d189f7e94e70a38c781354912448", "CODE_FILE": "src/core/unit.c", "CODE_LINE": "5550", "CODE_FUNC": "unit_log_success"}
SENDERS = {
    "sshd": {"_UID": "0", "_COMM": "sshd", "_EXE": "/usr/sbin/sshd", "_SYSTEMD_UNIT": "ssh.service", "SYSLOG_FACILITY": "4"},
    "CRON": {"_UID": "0", "_COMM": "cron", "_EXE": "/usr/sbin/cron", "_CMDLINE": "/usr/sbin/CRON -f -P", "_SYSTEMD_UNIT": "cron.service", "SYSLOG_FACILITY": "10"},
    "systemd-logind": {"_UID": "0", "_COMM": "systemd-logind", "_EXE": "/usr/lib/systemd/systemd-logind", "_CMDLINE": "/lib/systemd/systemd-logind", "_SYSTEMD_UNIT": "systemd-logind.service", "SYSLOG_FACILITY": "4", "_TRANSPORT": "journal"},
    "systemd": {"_UID": "0", "_COMM": "systemd", "_EXE": "/usr/lib/systemd/systemd", "_CMDLINE": "/sbin/init", "_SYSTEMD_UNIT": "init.scope", "SYSLOG_FACILITY": "3", "_TRANSPORT": "journal"},
    "sudo": {"_UID": "0", "_COMM": "sudo", "_EXE": "/usr/bin/sudo", "SYSLOG_FACILITY": "10"},
    "passwd": {"_UID": "0", "_COMM": "passwd", "_EXE": "/usr/bin/passwd", "SYSLOG_FACILITY": "10"},
}


class SystemLog:
    """Everything that one Linux host logs, in true UTC. auth.log, the journal and wtmp are views of the same events.

    ``boots`` lists (start, first process id, process id of systemd-logind). Process ids and session numbers are given out
    at the end, in the order of the start times, and begin again after each boot.
    """

    def __init__(self, seed: str, boots: list[tuple[dt.datetime, int, int]]):
        self.seed, self.boots = seed, boots
        self.starts: list[dt.datetime] = []
        self.audits: list[dt.datetime] = []
        self.lines: list[tuple] = []
        self.logins: list[Login] = []

    # -- collecting ---------------------------------------------------------------------------------
    def process(self, start: dt.datetime) -> int:
        self.starts.append(start)
        return len(self.starts) - 1

    def audit(self, start: dt.datetime) -> int:
        """A login or a cron job: both raise the kernel's session counter, which logind uses as session number."""
        self.audits.append(start)
        return len(self.audits) - 1

    def add(self, moment: dt.datetime, program: str, text: str, process: int | None = None, *, pid: int | str | None = None, plain: bool = False, auth: bool = True, **fields: str):
        """``plain`` lines have no process id in syslog. ``auth`` lines go to auth.log. ``fields`` belong to the journal."""
        self.lines.append((moment, len(self.lines), program, process, pid, plain, auth, text, fields))

    def unit(self, moment: dt.datetime, text: str, unit: str, kind: dict):
        """One line that systemd itself writes about a unit."""
        self.add(moment, "systemd", text, pid=1, auth=False, UNIT=unit, **kind)

    # -- views --------------------------------------------------------------------------------------
    def _numbered(self, starts: list[dt.datetime], first: list[int], growth: int) -> dict[int, int]:
        out = {}
        for index, boot in enumerate(self.boots):
            until = self.boots[index + 1][0] if index + 1 < len(self.boots) else None
            number, last = first[index], boot[0]
            for handle in sorted((h for h, start in enumerate(starts) if start >= boot[0] and (until is None or start < until)), key=lambda h: (starts[h], h)):
                number += 1 + (pick(0, 2, self.seed, handle) + int((starts[handle] - last).total_seconds()) // growth if growth else 0)
                out[handle], last = number, starts[handle]
        return out

    def rows(self) -> list[Row]:
        pids, numbers = self._numbered(self.starts, [boot[1] for boot in self.boots], 45), self._numbered(self.audits, [0] * len(self.boots), 0)
        fill = lambda text: re.sub(r"@(\d+)@", lambda match: str(numbers[int(match[1])]), re.sub(r"%(\d+)%", lambda match: str(pids[int(match[1])]), text))  # noqa: E731
        out = []
        for moment, _, program, process, pid, plain, auth, text, fields in sorted(self.lines, key=lambda line: line[:2]):
            number = next(boot[2] for boot in reversed(self.boots) if moment >= boot[0]) if pid == "logind" else pids.get(process, pid)
            out.append(Row(moment, program, number, plain, auth, fill(text), {key: fill(value) for key, value in fields.items()}))
        return out

    def syslog(self, host: str, tz: dt.tzinfo, *, skew: int = 0, reduce: bool = False, quiet: list[tuple] | None = None) -> list[tuple[dt.datetime, str]]:
        """auth.log in rsyslog's traditional format, as (true time, line). ``skew`` is how far the clock of the host is ahead.

        ``reduce`` is $RepeatedMsgReduction, which Ubuntu switches on: identical messages in a row become one line. During
        ``quiet`` periods rsyslog does not run.
        """
        out: list[tuple[dt.datetime, str]] = []

        def show(row: Row, text: str):
            if row.auth:
                out.append((row.moment, f"{syslog(later(row.moment, seconds=skew), tz)} {host} {row.program}{'' if row.plain or row.pid is None else f'[{row.pid}]'}: {text}"))

        def repeated(row: Row, count: int):
            if count:
                show(row, row.text if count == 1 else f"message repeated {count} times: [ {row.text}]")

        last, count = None, 0
        for row in self.rows():
            if any(start <= row.moment < end for start, end in quiet or []):
                continue
            if reduce and last and (row.program, row.text, None if row.plain else row.pid) == (last.program, last.text, None if last.plain else last.pid):
                last, count = row, count + 1
                continue
            if last:
                repeated(last, count)
            show(row, row.text)
            last, count = row, 0
        if last:
            repeated(last, count)
        return out

    def journal(self, start: dt.datetime, end: dt.datetime, *, host: str, tz: dt.tzinfo, machine: str, gaps: list[tuple] | None = None) -> list[dict]:
        """Entries as ``journalctl -o json`` prints them. That program writes the fields in no fixed order, so the
        readable ones come first here. Fields that begin with an underscore come from journald, not from the sender."""
        out, clock, sequence = [], {}, 41_000 + pick(0, 900, self.seed, "sequence")
        stream = stable_id(self.seed, "journal").replace("-", "")
        for row in self.rows():
            if not start <= row.moment < end or any(a <= row.moment < b for a, b in gaps or []):
                continue
            boot = next(item for item in reversed(self.boots) if row.moment >= item[0])
            clock[row.moment] = clock.get(row.moment, pick(31_000, 240_000, self.seed, row.moment)) + pick(700, 21_000, self.seed, row.moment, len(out))
            assert clock[row.moment] < 1_000_000, row
            real, sequence = unix(row.moment) * 1_000_000 + clock[row.moment], sequence + 1
            mono = real - unix(boot[0]) * 1_000_000 + 1_900_000
            boot_id = stable_id(self.seed, "boot", boot[0]).replace("-", "")
            fields = {**SENDERS.get(row.program, {}), **row.fields}
            unit, uid = fields.get("_SYSTEMD_UNIT", ""), fields.get("_AUDIT_LOGINUID", "")
            group = "/init.scope" if unit == "init.scope" else f"/user.slice/user-{uid}.slice/{unit}" if unit.startswith(("session-", "user@")) else f"/system.slice/{unit}"
            transport = fields.pop("_TRANSPORT", "syslog")
            notice = "authentication failure" in row.text or "user unknown" in row.text or row.program == "sudo" and "COMMAND=" in row.text
            entry = {"MESSAGE": row.text, "SYSLOG_IDENTIFIER": row.program, "_PID": str(row.pid), **{key: fields.pop(key) for key in ("_COMM", "_EXE", "_SYSTEMD_UNIT", "_UID", "UNIT") if key in fields}}
            entry["PRIORITY"] = fields.pop("PRIORITY", "3" if row.text.startswith("error: ") else "5" if notice else "6")
            facility = fields.pop("SYSLOG_FACILITY", "3")
            entry["SYSLOG_FACILITY"] = "10" if row.text.startswith(("pam_unix(", "PAM ")) else facility
            if transport == "syslog":
                entry["SYSLOG_TIMESTAMP"] = f"{syslog(row.moment, tz)} "
                if not row.plain:
                    entry["SYSLOG_PID"] = str(row.pid)
            entry |= {"_GID": fields.pop("_GID", entry.get("_UID", "0")), **fields, "_CAP_EFFECTIVE": "1ffffffffff" if entry.get("_UID", "0") == "0" else "0", "_SELINUX_CONTEXT": "unconfined\n", "_SYSTEMD_CGROUP": group, "_SYSTEMD_SLICE": "-.slice" if unit == "init.scope" else f"user-{uid}.slice" if group.startswith("/user") else "system.slice",
                      "_TRANSPORT": transport, "_HOSTNAME": host, "_MACHINE_ID": machine, "_BOOT_ID": boot_id, "_SOURCE_REALTIME_TIMESTAMP": str(real - pick(9, 90, self.seed, real)), "__REALTIME_TIMESTAMP": str(real), "__MONOTONIC_TIMESTAMP": str(mono),
                      "__CURSOR": f"s={stream};i={sequence:x};b={boot_id};m={mono:x};t={real:x};x={stable_id(self.seed, real, sequence).replace('-', '')[:16]}"}
            out.append(entry)
        return out

    # -- what the programs write --------------------------------------------------------------------
    def cron(self, moment: dt.datetime, command: str, *, user: str = "root", uid: int = 0, seconds: int = 0):
        job, audit = self.process(moment), self.audit(moment)
        more = {"_AUDIT_SESSION": f"@{audit}@", "_AUDIT_LOGINUID": str(uid)}
        self.add(moment, "CRON", f"pam_unix(cron:session): session opened for user {user}(uid={uid}) by (uid=0)", job, **more)
        self.add(moment, "CRON", f"({user}) CMD ({command})", self.process(moment), auth=False, **more, SYSLOG_FACILITY="9")
        self.add(later(moment, seconds=seconds), "CRON", f"pam_unix(cron:session): session closed for user {user}", job, **more)

    def guesses(self, start: dt.datetime, address: str, user: str, tries: int, *, known: bool, person: bool = False):
        """One connection that tries passwords and gives up, or is cut off after the sixth one. A ``person`` types more
        slowly than a program, and the OpenSSH client closes the connection without a goodbye."""
        server, port, clock = self.process(start), pick(32768, 60999, self.seed, address, start), 1
        name, preamble = (user, f"authenticating user {user}") if known else (f"invalid user {user}", f"invalid user {user}")
        about = f"logname= uid=0 euid=0 tty=ssh ruser= rhost={address} " + (f" user={user}" if known else "")
        title = {"_CMDLINE": f"sshd: {user if known else 'unknown'} [priv]"}
        say = lambda text: self.add(later(start, seconds=clock), "sshd", text, server, **title)  # noqa: E731
        if not known:
            self.add(start, "sshd", f"Invalid user {user} from {address} port {port}", server, **title)
        for number in range(tries):
            if not known:
                say("pam_unix(sshd:auth): check pass; user unknown")
            if number == 0:
                say(f"pam_unix(sshd:auth): authentication failure; {about}")
            clock += 2
            say(f"Failed password for {name} from {address} port {port} ssh2")
            clock += (pick(5, 8, self.seed, start, number) if person else pick(0, 2, self.seed, start, number)) if number < tries - 1 else 0
        if tries == 6:
            say(f"error: maximum authentication attempts exceeded for {name} from {address} port {port} ssh2 [preauth]")
            say(f"Disconnecting {preamble} {address} port {port}: Too many authentication failures [preauth]")
        elif person:
            say(f"Connection closed by {preamble} {address} port {port} [preauth]")
        else:
            say(f"Received disconnect from {address} port {port}:11: Bye Bye [preauth]")
            say(f"Disconnected from {preamble} {address} port {port} [preauth]")
        if tries > 1:
            say(f"PAM {tries - 1} more authentication failure{'s' if tries > 2 else ''}; {about}")
        if tries > 3:
            say(f"PAM service(sshd) ignoring max retries; {tries} > 3")

    def session(self, start: dt.datetime, end: dt.datetime | None, user: str, uid: int, address: str, *, key: tuple[str, str] | None = None, tty: str = "", typos: list[int] | None = None, alone: bool = True) -> Login:
        """One SSH login and its end. ``typos`` gives the seconds before the login at which wrong passwords came over the
        same connection. ``alone`` means that the account has no other session, so that systemd starts its user manager."""
        typos = typos or []
        server, port = self.process(later(start, seconds=-1 - max(typos, default=0))), pick(49152, 65535, self.seed, address, start)
        title = {"_CMDLINE": f"sshd: {user} [priv]"}
        for number, seconds in enumerate(typos):
            if number == 0:
                self.add(later(start, seconds=-seconds - 2), "sshd", f"pam_unix(sshd:auth): authentication failure; logname= uid=0 euid=0 tty=ssh ruser= rhost={address}  user={user}", server, **title)
            self.add(later(start, seconds=-seconds), "sshd", f"Failed password for {user} from {address} port {port} ssh2", server, **title)
        audit, child = self.audit(start), self.process(later(start, seconds=1))
        login = Login(start, end, user, uid, address, tty, audit, child, port)
        self.logins.append(login)
        inside, manager, runtime = self.inside(login), f"user@{uid}.service", f"user-runtime-dir@{uid}.service"
        how = f"publickey for {user} from {address} port {port} ssh2: {key[0]} {fingerprint(public_key(*key))}" if key else f"password for {user} from {address} port {port} ssh2"
        self.add(start, "sshd", f"Accepted {how}", server, **title)
        self.add(start, "sshd", f"pam_unix(sshd:session): session opened for user {user}(uid={uid}) by (uid=0)", server, **title, _AUDIT_SESSION=f"@{audit}@", _AUDIT_LOGINUID=str(uid))
        if alone:
            self.unit(start, f"Created slice User Slice of UID {uid}.", f"user-{uid}.slice", JOB_DONE)
            self.unit(start, f"Starting User Runtime Directory /run/user/{uid}...", runtime, JOB_START)
        self.add(start, "systemd-logind", f"New session @{audit}@ of user {user}.", pid="logind", MESSAGE_ID="8d45620c1a4348dbb17410da57c60c66", SESSION_ID=f"@{audit}@", USER_ID=user, LEADER=f"%{server}%")
        if alone:
            self.unit(start, f"Finished User Runtime Directory /run/user/{uid}.", runtime, JOB_DONE)
            self.unit(start, f"Starting User Manager for UID {uid}...", manager, JOB_START)
            self.add(start, "systemd", f"pam_unix(systemd-user:session): session opened for user {user}(uid={uid}) by (uid=0)", self.process(start), plain=True, _TRANSPORT="syslog", _COMM="(systemd)", _CMDLINE="(systemd)", _SYSTEMD_UNIT=manager, _AUDIT_LOGINUID=str(uid))
            self.unit(start, f"Started User Manager for UID {uid}.", manager, JOB_DONE)
        self.unit(later(start, seconds=1), f"Started Session @{audit}@ of User {user}.", f"session-@{audit}@.scope", JOB_DONE)
        if end:
            mine = {"_CMDLINE": f"sshd: {user}@{tty or 'notty'}", **inside, "_UID": str(uid)}
            self.add(end, "sshd", f"Received disconnect from {address} port {port}:11: disconnected by user", child, **mine)
            self.add(end, "sshd", f"Disconnected from user {user} {address} port {port}", child, **mine)
            self.add(end, "sshd", f"pam_unix(sshd:session): session closed for user {user}", server, **title, **inside)
            self.unit(end, f"session-@{audit}@.scope: Deactivated successfully.", f"session-@{audit}@.scope", SUCCESS)
            self.add(end, "systemd-logind", f"Session @{audit}@ logged out. Waiting for processes to exit.", pid="logind", SESSION_ID=f"@{audit}@", USER_ID=user, LEADER=f"%{server}%")
            self.add(end, "systemd-logind", f"Removed session @{audit}@.", pid="logind", MESSAGE_ID="3354939424b4456d9802ca8333ed424a", SESSION_ID=f"@{audit}@", USER_ID=user, LEADER=f"%{server}%")
            if alone:
                stop = later(end, seconds=10)
                for text, unit, kind in [(f"Stopping User Manager for UID {uid}...", manager, JOB_STOPPING), (f"{manager}: Deactivated successfully.", manager, SUCCESS), (f"Stopped User Manager for UID {uid}.", manager, JOB_STOPPED), (f"Stopping User Runtime Directory /run/user/{uid}...", runtime, JOB_STOPPING),
                                         (f"{runtime}: Deactivated successfully.", runtime, SUCCESS), (f"Stopped User Runtime Directory /run/user/{uid}.", runtime, JOB_STOPPED), (f"Removed slice User Slice of UID {uid}.", f"user-{uid}.slice", JOB_STOPPED)]:
                    self.unit(stop, text, unit, kind)
        return login

    @staticmethod
    def inside(login: Login) -> dict:
        """Journal fields of a process that runs in the session of a login."""
        return {"_SYSTEMD_UNIT": f"session-@{login.audit}@.scope", "_SYSTEMD_SESSION": f"@{login.audit}@", "_SYSTEMD_OWNER_UID": str(login.uid), "_AUDIT_SESSION": f"@{login.audit}@", "_AUDIT_LOGINUID": str(login.uid)}

    def sudo(self, login: Login, moment: dt.datetime, command: str, *, cwd: str = "", seconds: int | None = 0):
        """One sudo command that runs as root. ``seconds=None`` leaves its session open."""
        process, user = self.process(moment), login.user
        program, _, rest = command.partition(" ")
        fields = {**self.inside(login), "_CMDLINE": f"sudo {program.rpartition('/')[2]} {rest}".strip()}
        self.add(moment, "sudo", f"{user:>8} : TTY={login.tty} ; PWD={cwd or f'/home/{user}'} ; USER=root ; COMMAND={command}", process, plain=True, **fields, _UID=str(login.uid))
        self.add(moment, "sudo", f"pam_unix(sudo:session): session opened for user root(uid=0) by {user}(uid={login.uid})", process, plain=True, **fields)
        if seconds is not None:
            self.add(later(moment, seconds=seconds), "sudo", "pam_unix(sudo:session): session closed for user root", process, plain=True, **fields)

    def oneshot(self, start: dt.datetime, unit: str, title: str, *, seconds: int = 1, says: list[str] | None = None, script: str = "", account: tuple[str, int] = ("root", 0)):
        """One run of a service of type oneshot, with the lines that its program prints."""
        self.unit(start, f"Starting {title}...", unit, JOB_START)
        name, job = script.rpartition("/")[2], self.process(start)
        for index, text in enumerate(says or []):
            self.add(later(start, seconds=0 if index == 0 else seconds), name, text, job, auth=False, _TRANSPORT="stdout", _COMM=name[:15], _EXE="/usr/bin/bash", _CMDLINE=f"/bin/bash {script}", _SYSTEMD_UNIT=unit, _UID=str(account[1]), _STREAM_ID=stable_id(self.seed, unit, start).replace("-", ""))
        self.unit(later(start, seconds=seconds), f"{unit}: Deactivated successfully.", unit, SUCCESS)
        self.unit(later(start, seconds=seconds), f"Finished {title}.", unit, JOB_DONE)


# -- wtmp --------------------------------------------------------------------------------------------
WTMP = struct.Struct("<h2xi32s4s32s256shhiii4i20s")  # struct utmp of glibc on x86-64, 384 bytes


class Terminal(NamedTuple):
    """One login record: what utmpdump prints is the independent description of the same values."""
    kind: int
    pid: int
    ident: str
    user: str
    line: str
    host: str
    address: str
    micros: int

    def pack(self) -> bytes:
        parts = [int.from_bytes(ipaddress.ip_address(self.address).packed, "little", signed=True), 0, 0, 0] if self.address else [0, 0, 0, 0]
        return WTMP.pack(self.kind, self.pid, self.line.encode(), self.ident.encode(), self.user.encode(), self.host.encode(), 0, 0, 0, self.micros // 1_000_000, self.micros % 1_000_000, *parts, b"")

    def dump(self) -> str:
        moment = dt.datetime.fromtimestamp(self.micros // 1_000_000, UTC)
        return f"[{self.kind}] [{self.pid:05d}] [{self.ident:<4}] [{self.user:<8}] [{self.line:<12}] [{self.host:<20}] [{self.address or '0.0.0.0':<15}] [{moment:%Y-%m-%dT%H:%M:%S},{self.micros % 1_000_000:06d}+00:00]"


def terminals(log: SystemLog, boot: dt.datetime, kernel: str, getty: int) -> list[Terminal]:
    """wtmp since the shutdown before ``boot``. Only logins with a terminal are in it."""
    numbers = log._numbered(log.starts, [item[1] for item in log.boots], 45)
    micros = lambda moment, *words: unix(moment) * 1_000_000 + pick(20_000, 980_000, log.seed, "wtmp", moment, *words)  # noqa: E731
    out = [Terminal(1, 0, "~~", "shutdown", "~", kernel, "", micros(later(boot, seconds=-194))), Terminal(2, 0, "~~", "reboot", "~", kernel, "", micros(boot)), Terminal(5, getty, "tty1", "", "tty1", "", "", micros(later(boot, seconds=5))),
           Terminal(6, getty, "tty1", "LOGIN", "tty1", "", "", micros(later(boot, seconds=6))), Terminal(1, 53, "~~", "runlevel", "~", kernel, "", micros(later(boot, seconds=7)))]
    for login in log.logins:
        if login.tty and login.start >= boot:
            ident = login.tty[-4:]
            out.append(Terminal(7, numbers[login.child], ident, login.user, login.tty, login.address, login.address, micros(login.start, login.user)))
            if login.end:
                out.append(Terminal(8, numbers[login.child], ident, "", login.tty, "", "", micros(login.end, login.user)))
    return sorted(out, key=lambda record: record.micros)


# -- archives ----------------------------------------------------------------------------------------
class File(NamedTuple):
    data: bytes | str
    time: dt.datetime
    mode: int = 0o644
    owner: str = "root"
    group: str = "root"
    link: bool = False


def archive(files: dict[str, File], owners: dict[str, int], groups: dict[str, int]) -> bytes:
    """What ``tar -czf`` of GNU tar writes: files, directories and links with their own owners, modes and times."""
    entries = {path.strip("/"): file for path, file in files.items()}
    folders: dict[str, dt.datetime] = {}
    for path, file in entries.items():
        for index in range(1, path.count("/") + 1):
            folder = "/".join(path.split("/")[:index])
            folders[folder] = max(folders.get(folder, file.time), file.time)
    buffer = io.BytesIO()
    with tarfile.open(fileobj=buffer, mode="w", format=tarfile.GNU_FORMAT) as target:
        for path in sorted({*entries, *folders}):
            file = entries.get(path)
            info = tarfile.TarInfo(path)
            info.mtime = unix(file.time if file else folders[path])
            home = re.match(r"home/([^/]+)", path)
            info.uname, info.gname = (file.owner, file.group) if file else (home[1], home[1]) if home else ("root", "root")
            info.uid, info.gid = owners[info.uname], groups.get(info.gname, owners.get(info.gname, 0))
            if not file:
                info.type, info.mode = tarfile.DIRTYPE, 0o700 if path.endswith("/.ssh") else 0o750 if home else 0o755
                target.addfile(info)
            elif file.link:
                info.type, info.linkname, info.mode = tarfile.SYMTYPE, str(file.data), 0o777
                target.addfile(info)
            else:
                data = file.data.encode() if isinstance(file.data, str) else file.data
                info.mode, info.size = file.mode, len(data)
                target.addfile(info, io.BytesIO(data))
    return gz(buffer.getvalue())


SYSTEM_ACCOUNTS = """root:x:0:0:root:/root:/bin/bash
daemon:x:1:1:daemon:/usr/sbin:/usr/sbin/nologin
bin:x:2:2:bin:/bin:/usr/sbin/nologin
sys:x:3:3:sys:/dev:/usr/sbin/nologin
sync:x:4:65534:sync:/bin:/bin/sync
games:x:5:60:games:/usr/games:/usr/sbin/nologin
man:x:6:12:man:/var/cache/man:/usr/sbin/nologin
lp:x:7:7:lp:/var/spool/lpd:/usr/sbin/nologin
mail:x:8:8:mail:/var/mail:/usr/sbin/nologin
news:x:9:9:news:/var/spool/news:/usr/sbin/nologin
uucp:x:10:10:uucp:/var/spool/uucp:/usr/sbin/nologin
proxy:x:13:13:proxy:/bin:/usr/sbin/nologin
www-data:x:33:33:www-data:/var/www:/usr/sbin/nologin
backup:x:34:34:backup:/var/backups:/usr/sbin/nologin
list:x:38:38:Mailing List Manager:/var/list:/usr/sbin/nologin
irc:x:39:39:ircd:/run/ircd:/usr/sbin/nologin
gnats:x:41:41:Gnats Bug-Reporting System (admin):/var/lib/gnats:/usr/sbin/nologin
nobody:x:65534:65534:nobody:/nonexistent:/usr/sbin/nologin
systemd-network:x:100:102:systemd Network Management,,,:/run/systemd:/usr/sbin/nologin
systemd-resolve:x:101:103:systemd Resolver,,,:/run/systemd:/usr/sbin/nologin
messagebus:x:102:105::/nonexistent:/usr/sbin/nologin
systemd-timesync:x:103:106:systemd Time Synchronization,,,:/run/systemd:/usr/sbin/nologin
syslog:x:104:111::/home/syslog:/usr/sbin/nologin
_apt:x:105:65534::/nonexistent:/usr/sbin/nologin
uuidd:x:107:112::/run/uuidd:/usr/sbin/nologin
tcpdump:x:108:113::/nonexistent:/usr/sbin/nologin
sshd:x:109:65534::/run/sshd:/usr/sbin/nologin
""".splitlines()
GROUPS = {"adm": 4, "crontab": 107, "utmp": 43}
CRONTAB = r"""# /etc/crontab: system-wide crontab
# Unlike any other crontab you don't have to run the `crontab'
# command to install the new version when you edit this file
# and files in /etc/cron.d. These files also have username fields,
# that none of the other crontabs do.

SHELL=/bin/sh
# You can also override PATH, but by default, newer versions inherit it from the environment
#PATH=/usr/local/sbin:/usr/local/bin:/sbin:/bin:/usr/sbin:/usr/bin

# Example of job definition:
# .---------------- minute (0 - 59)
# |  .------------- hour (0 - 23)
# |  |  .---------- day of month (1 - 31)
# |  |  |  .------- month (1 - 12) OR jan,feb,mar,apr ...
# |  |  |  |  .---- day of week (0 - 6) (Sunday=0 or 7) OR sun,mon,tue,wed,thu,fri,sat
# |  |  |  |  |
# *  *  *  *  * user-name command to be executed
17 *	* * *	root    cd / && run-parts --report /etc/cron.hourly
25 6	* * *	root	test -x /usr/sbin/anacron || ( cd / && run-parts --report /etc/cron.daily )
47 6	* * 7	root	test -x /usr/sbin/anacron || ( cd / && run-parts --report /etc/cron.weekly )
52 6	1 * *	root	test -x /usr/sbin/anacron || ( cd / && run-parts --report /etc/cron.monthly )
#
"""
OS_RELEASE = """PRETTY_NAME="Ubuntu 22.04.5 LTS"
NAME="Ubuntu"
VERSION_ID="22.04"
VERSION="22.04.5 LTS (Jammy Jellyfish)"
VERSION_CODENAME=jammy
ID=ubuntu
ID_LIKE=debian
HOME_URL="https://www.ubuntu.com/"
SUPPORT_URL="https://help.ubuntu.com/"
BUG_REPORT_URL="https://bugs.launchpad.net/ubuntu/"
PRIVACY_POLICY_URL="https://www.ubuntu.com/legal/terms-and-policies/privacy-policy"
UBUNTU_CODENAME=jammy
"""
RSYSLOG_CONF = """# /etc/rsyslog.conf configuration file for rsyslog
#
# For more information install rsyslog-doc and see
# /usr/share/doc/rsyslog-doc/html/configuration/index.html
#
# Default logging rules can be found in /etc/rsyslog.d/50-default.conf


#################
#### MODULES ####
#################

module(load="imuxsock") # provides support for local system logging
#module(load="immark")  # provides --MARK-- message capability

# provides kernel logging support and enable non-kernel klog messages
module(load="imklog" permitnonkernelfacility="on")

###########################
#### GLOBAL DIRECTIVES ####
###########################

#
# Use traditional timestamp format.
# To enable high precision timestamps, comment out the following line.
#
$ActionFileDefaultTemplate RSYSLOG_TraditionalFileFormat

# Filter duplicated messages
$RepeatedMsgReduction on

#
# Set the default permissions for all log files.
#
$FileOwner syslog
$FileGroup adm
$FileCreateMode 0640
$DirCreateMode 0755
$Umask 0022
$PrivDropToUser syslog
$PrivDropToGroup syslog

#
# Where to place spool and state files
#
$WorkDirectory /var/spool/rsyslog

#
# Include all config files in /etc/rsyslog.d/
#
$IncludeConfig /etc/rsyslog.d/*.conf
"""
HOURLY, DAILY = "   cd / && run-parts --report /etc/cron.hourly", "test -x /usr/sbin/anacron || ( cd / && run-parts --report /etc/cron.daily )"
WEEKLY, MONTHLY = DAILY.replace("daily", "weekly"), DAILY.replace("daily", "monthly")


def routine(log: SystemLog, start: dt.datetime, end: dt.datetime, tz: dt.tzinfo):
    """The cron jobs that every Ubuntu server has."""
    moment = start.astimezone(tz).replace(minute=17, second=1, microsecond=0)
    while moment < end:
        if moment >= start:
            log.cron(moment.astimezone(UTC), HOURLY)
        moment += dt.timedelta(hours=1)
    day = start.astimezone(tz).replace(hour=6, minute=25, second=1, microsecond=0)
    while day < end:
        if day >= start:
            log.cron(day.astimezone(UTC), DAILY, seconds=pick(1, 4, log.seed, "daily", day.date()))
        if day.isoweekday() == 7 and day.replace(minute=47) < end:
            log.cron(day.replace(minute=47).astimezone(UTC), WEEKLY, seconds=1)
        if day.day == 1:
            log.cron(day.replace(minute=52).astimezone(UTC), MONTHLY)
        day += dt.timedelta(days=1)


# -- the workshop server -----------------------------------------------------------------------------
IST = zone("+05:30")
HOST, KERNEL, GETTY = "lathe", "5.15.0-97-generic", 716
BOOT = at("2026-02-09 09:12:04", IST)
TAKEN = at("2026-03-16 10:52:40", IST)
QUIET = (at("2026-03-12 18:42:17", IST), at("2026-03-12 22:07:52", IST))
OUTSIDE, TRAINING, STORAGE, WIRELESS = "203.0.113.77", "10.20.4.20", "10.20.4.15", "10.20.4.87"
PEOPLE = {"pnair": (1001, "Priya Nair", "10.20.4.31"), "jsethi": (1002, "Jaspreet Sethi", "10.20.4.32"), "dkulkarni": (1003, "Deepak Kulkarni", "10.20.4.36"), "itaudit": (1004, "University IT", "10.20.1.8"), "backupro": (1005, "Copy job of the storage box", STORAGE)}
KEYS = {"pnair": ("ED25519", "pnair@pc-nair"), "jsethi": ("ED25519", "jsethi@pc-sethi"), "itaudit": ("ED25519", "itaudit@it-desk")}
MAIL = {"pnair": "p.nair@workshop.example", "jsethi": "j.sethi@workshop.example", "dkulkarni": "d.kulkarni@workshop.example"}
GUESSED = ["root", "admin", "test", "ubuntu", "user", "oracle", "git", "pi"]
FORGED = "Failed password for root from 10.20.4.99 port 40000 ssh2"
FIXED = {dt.date(2025, 12, 15): ("11:40:26", "12:05:09"), dt.date(2025, 12, 29): ("11:49:35", "13:06:02"), dt.date(2026, 1, 9): ("11:33:51", "11:55:20"), dt.date(2026, 1, 12): ("11:45:08", "11:58:33"), dt.date(2026, 1, 20): ("11:15:17", "11:38:46")}  # sessions of pnair that changed settings, and one in the holidays
RUNS = {"03-11": "23:40:27", "03-12": "23:40:52", "03-13": "23:40:14", "03-14": "23:40:39", "03-15": "23:40:03"}


def workshop() -> tuple[SystemLog, dict]:
    """Everything that happened on the server from its installation in December to the collection in March."""
    installed = at("2025-12-12 10:02:00", IST)
    log, mark = SystemLog(HOST, [(installed, 1100, 742), (BOOT, 1020, 731)]), {}
    local = lambda text: at(f"2026-{text}", IST)  # noqa: E731
    routine(log, later(installed, minutes=5), TAKEN, IST)

    # Two starts. On 9 February somebody presses the power button of the small server and switches it on again.
    for start, logind in ((installed, 742), (BOOT, 731)):
        listener = log.process(later(start, seconds=5))
        log.add(later(start, seconds=5), "systemd-logind", "New seat seat0.", pid=logind)
        log.add(later(start, seconds=5), "systemd-logind", "Watching system buttons on /dev/input/event0 (Power Button)", pid=logind)
        for address in ("0.0.0.0", "::"):
            log.add(later(start, seconds=6), "sshd", f"Server listening on {address} port 22.", listener)
    for text in ("Power key pressed.", "Powering Off...", "System is powering down."):
        log.add(later(BOOT, seconds=-195), "systemd-logind", text, pid=742)

    # Automatic work: the copy of the storage box at 02:30, the clean-up of the booking pages, a check on Fridays.
    day = dt.datetime(2025, 12, 13, tzinfo=IST)
    while day < TAKEN:
        night = day.replace(hour=2, minute=30, second=2).astimezone(UTC)
        if day >= dt.datetime(2025, 12, 15, tzinfo=IST):
            if night < at("2026-03-12 15:05:00", IST):
                log.session(night, later(night, seconds=pick(64, 190, "copy", day.date())), "backupro", 1005, STORAGE)
            else:  # the storage box still sends the old password
                for number in range(6):
                    log.guesses(later(night, seconds=12 * number), STORAGE, "backupro", 1, known=True)
        evening = day.replace(hour=23, minute=45, second=1).astimezone(UTC)
        if at("2026-01-12 12:00:00", IST) < evening < TAKEN:
            log.cron(evening, "/usr/local/bin/bookings-clean", user="bookings", uid=998)
        check = day.replace(hour=23, minute=40, second=1).astimezone(UTC)
        if day.isoweekday() == 5 and at("2026-01-09 12:00:00", IST) < check < TAKEN:
            log.cron(check, "/home/pnair/bin/disk-check", user="pnair", uid=1001, seconds=2)
        day += dt.timedelta(days=1)

    # Passwords guessed from the internet, a few times a week, and one short wave.
    for number in range(50):
        moment, user = later(installed, hours=5 + 41 * number, seconds=pick(0, 30_000, "guess", number)), GUESSED[pick(0, 7, "name", number)]
        if moment < TAKEN:
            log.guesses(moment, f"{('198.51.100', '203.0.113')[number % 2]}.{pick(100, 240, 'from', number)}", user, pick(1, 3, "tries", number), known=user == "root")
    for number in range(8):
        log.guesses(local("03-12 03:12:10") + dt.timedelta(seconds=29 * number), OUTSIDE, "root", 6, known=True)

    # Logins with a terminal before the restart: these are in the older file wtmp.1, which nobody copied. The university is
    # closed from 24 December to 2 January and on 26 January.
    days = [dt.date(2025, 12, 12) + dt.timedelta(days=number) for number in range(57)]
    days = [day for day in days if day.isoweekday() < 6 and day != dt.date(2026, 1, 26) and not dt.date(2025, 12, 24) <= day <= dt.date(2026, 1, 2) or day == dt.date(2025, 12, 29)]
    for number, day in enumerate(days):
        for hour in (11, 15) if number % 7 == 3 else (11,):
            user = ["pnair", "jsethi", "pnair", "dkulkarni"][pick(0, 3, "who", number, hour)]
            start = dt.datetime(day.year, day.month, day.day, hour, pick(0, 59, "m", number, hour), pick(0, 59, "s", number, hour), tzinfo=IST).astimezone(UTC)
            end = later(start, seconds=pick(400, 5200, "long", number, hour))
            if day in FIXED and hour == 11:
                user, (start, end) = "pnair", (at(f"{day} {clock}", IST) for clock in FIXED[day])
            mark[f"{start.astimezone(IST):%m-%d %H:%M:%S}"] = log.session(start, end, user, PEOPLE[user][0], PEOPLE[user][2], key=KEYS.get(user), tty="pts/0")
    for login, command, seconds in [
        ("12-15 11:40:26", "2025-12-15 11:48:05 /usr/bin/install -m 644 bookings.service /etc/systemd/system/", 0), ("12-15 11:40:26", "2025-12-15 11:48:17 /usr/bin/systemctl daemon-reload", 1), ("12-15 11:40:26", "2025-12-15 11:48:31 /usr/bin/systemctl enable --now bookings.service", 1),
        ("01-12 11:45:08", "2026-01-12 11:49:37 /usr/bin/install -m 755 bookings-clean /usr/local/bin/", 0), ("01-12 11:45:08", "2026-01-12 11:50:44 /usr/bin/nano /etc/cron.d/bookings-clean", 92),
        ("01-20 11:15:17", "2026-01-20 11:18:52 /usr/bin/systemctl edit bookings.service", 52), ("01-20 11:15:17", "2026-01-20 11:20:30 /usr/bin/systemctl restart bookings.service", 1),
    ]:
        log.sudo(mark[login], at(command[:19], IST), command[20:], seconds=seconds)

    # Logins with a terminal since the restart.
    for start, end, user, tty in [
        ("02-09 09:26:40", "09:58:13", "pnair", 0), ("02-10 14:05:22", "14:31:50", "pnair", 0), ("02-12 10:11:09", "10:20:31", "jsethi", 0), ("02-13 16:40:12", "17:02:44", "pnair", 0), ("02-16 09:33:27", "09:41:15", "pnair", 0), ("02-17 11:20:48", "12:06:32", "jsethi", 0),
        ("02-19 15:02:33", "15:19:07", "dkulkarni", 0), ("02-20 09:48:55", "10:02:12", "pnair", 0), ("02-23 13:20:40", "13:55:26", "pnair", 0), ("02-24 10:08:14", "10:51:39", "jsethi", 0), ("02-26 16:22:05", "16:28:50", "pnair", 0), ("02-27 11:37:31", "11:59:02", "jsethi", 0),
        ("03-02 09:30:18", "10:12:46", "pnair", 0), ("03-03 15:44:52", "16:20:08", "jsethi", 0), ("03-05 10:02:09", "10:33:57", "pnair", 0), ("03-06 14:26:36", "14:49:11", "dkulkarni", 0), ("03-09 09:41:20", "10:15:33", "pnair", 0), ("03-10 11:05:47", "11:52:19", "jsethi", 0),
        ("03-11 11:02:30", "11:38:05", "jsethi", 0), ("03-11 15:21:16", "16:44:40", "pnair", 0), ("03-11 16:04:11", "16:52:27", "jsethi", 1), ("03-12 15:01:08", "15:12:30", "pnair", 0), ("03-12 18:36:44", "22:10:15", "pnair", 0), ("03-12 19:53:02", "19:58:47", "dkulkarni", 1),
        ("03-13 10:14:05", "10:52:38", "jsethi", 0), ("03-13 16:31:50", "16:55:12", "pnair", 0), ("03-16 09:36:21", "09:50:02", "jsethi", 0), ("03-16 10:41:33", "", "itaudit", 0),
    ]:
        wireless = start.startswith("03-12 19:53")
        mark[start] = log.session(local(start), local(f"{start[:5]} {end}") if end else None, user, PEOPLE[user][0], WIRELESS if wireless else PEOPLE[user][2], key=KEYS.get(user), tty=f"pts/{tty}")
    log.guesses(local("03-12 19:52:08"), WIRELESS, "dkulkarni", 3, known=True, person=True)

    # 5 March: names for the network list and nine accounts for a course.
    mine = mark["03-05 10:02:09"]
    log.sudo(mine, local("03-05 10:19:33"), "/usr/bin/nano /etc/hosts", seconds=134)
    log.sudo(mine, local("03-05 10:27:40"), "/usr/sbin/newusers course.txt", seconds=1)
    accounts = log.process(local("03-05 10:27:40"))  # one run of the program writes all nine lines
    for number in range(1, 10):
        log.add(local("03-05 10:27:41"), "newusers", f"pam_unix(newusers:chauthtok): password changed for trainee{number:02d}", accounts, **log.inside(mine), _CMDLINE="newusers course.txt")

    # The course in the training room: nine people log in for a file transfer, seven of them mistype the password once.
    for number, seconds in enumerate([4, 19, 37, 52, 71, 98, 121, 160, 214], 1):
        start = local("03-11 10:02:07") + dt.timedelta(seconds=seconds)
        log.session(start, later(start, seconds=pick(1900, 3100, "course", number)), f"trainee{number:02d}", 1100 + number, TRAINING, typos=[] if number in (3, 8) else [pick(5, 11, "typo", number)])

    # 11 March: the student assistant installs a nightly report.
    mine = mark["03-11 16:04:11"]
    folder = "/home/jsethi/tray-report"
    log.sudo(mine, local("03-11 16:07:47"), "/usr/bin/apt install jq", cwd=folder, seconds=12)
    log.sudo(mine, local("03-11 16:12:20"), "/usr/bin/install -m 755 tray-report.sh /usr/local/bin/tray-report", cwd=folder)
    log.sudo(mine, local("03-11 16:14:02"), "/usr/bin/install -m 644 tray-report.service tray-report.timer /etc/systemd/system/", cwd=folder)
    log.sudo(mine, local("03-11 16:15:48"), "/usr/bin/systemctl daemon-reload", cwd=folder, seconds=1)
    log.sudo(mine, local("03-11 16:16:31"), "/usr/bin/systemctl enable --now tray-report.timer", cwd=folder, seconds=1)
    reload = {"CODE_FILE": "src/core/manager.c", "CODE_LINE": "1885", "CODE_FUNC": "manager_reload"}
    for clock in ("16:15:48", "16:16:31"):
        log.add(local(f"03-11 {clock}"), "systemd", "Reloading.", pid=1, auth=False, **reload)
    log.unit(local("03-11 16:16:31"), "Started Every night: report of the tool trays.", "tray-report.timer", JOB_DONE)
    log.add(local("03-11 16:40:02"), "sshd", FORGED, log.process(local("03-11 16:40:02")), plain=True, **log.inside(mine), _UID="1002", _COMM="logger", _EXE="/usr/bin/logger", _CMDLINE=f"logger -p auth.info -t sshd {FORGED}")
    log.sudo(mine, local("03-11 16:40:15"), "/usr/bin/tail -n 3 /var/log/auth.log")
    for day, clock in RUNS.items():
        count = pick(6, 15, "trays", day)
        log.oneshot(local(f"{day} {clock}"), "tray-report.service", "Report of the tool trays", script="/usr/local/bin/tray-report", says=[f"wrote /srv/bookings/reports/trays-2026-{day}.txt with {count} lines"], account=("bookings", 998))

    # The engineer: a restart, a changed password, and the evening when rsyslog did not run.
    mine = mark["03-11 15:21:16"]
    log.sudo(mine, local("03-11 15:34:10"), "/usr/bin/systemctl restart bookings.service", seconds=1)
    for text, kind in [("Stopping Booking pages of the workshop...", JOB_STOPPING), ("bookings.service: Deactivated successfully.", SUCCESS), ("Stopped Booking pages of the workshop.", JOB_STOPPED), ("Started Booking pages of the workshop.", JOB_DONE)]:
        log.unit(local("03-11 15:34:10"), text, "bookings.service", kind)
    log.sudo(mine, local("03-11 16:20:05"), "/usr/bin/journalctl -u bookings.service -n 50", seconds=48)
    mine = mark["03-12 15:01:08"]
    log.sudo(mine, local("03-12 15:05:12"), "/usr/bin/passwd backupro", seconds=19)
    log.add(local("03-12 15:05:30"), "passwd", "pam_unix(passwd:chauthtok): password changed for backupro", log.process(local("03-12 15:05:12")), **log.inside(mine), _CMDLINE="passwd backupro")
    mine = mark["03-12 18:36:44"]
    log.sudo(mine, local("03-12 18:42:16"), "/usr/bin/systemctl stop syslog.socket rsyslog.service", seconds=1)
    log.sudo(mine, local("03-12 22:07:51"), "/usr/bin/systemctl start syslog.socket rsyslog.service", seconds=1)
    for clock, lines in {"18:42:16": [("syslog.socket: Deactivated successfully.", "syslog.socket", SUCCESS), ("Closed Syslog Socket.", "syslog.socket", JOB_STOPPED), ("Stopping System Logging Service...", "rsyslog.service", JOB_STOPPING), ("rsyslog.service: Deactivated successfully.", "rsyslog.service", SUCCESS), ("Stopped System Logging Service.", "rsyslog.service", JOB_STOPPED)],
                         "22:07:51": [("Listening on Syslog Socket.", "syslog.socket", JOB_DONE), ("Starting System Logging Service...", "rsyslog.service", JOB_START), ("Started System Logging Service.", "rsyslog.service", JOB_DONE)]}.items():
        for text, unit, kind in lines:
            log.unit(local(f"03-12 {clock}"), text, unit, kind)

    # Timers of the system in the days that the journal export covers.
    for start, unit, title in [
        ("03-11 17:02:33", "motd-news.service", "Message of the Day"), ("03-11 19:41:22", "apt-daily.service", "Daily apt download activities"), ("03-12 00:00:01", "dpkg-db-backup.service", "Daily dpkg database backup service"), ("03-12 00:00:01", "logrotate.service", "Rotate log files"),
        ("03-12 02:11:48", "man-db.service", "Daily man-db regeneration"), ("03-12 05:31:27", "motd-news.service", "Message of the Day"), ("03-12 06:32:10", "apt-daily-upgrade.service", "Daily apt upgrade and clean activities"), ("03-12 07:13:09", "apt-daily.service", "Daily apt download activities"),
        ("03-12 09:27:40", "systemd-tmpfiles-clean.service", "Cleanup of Temporary Directories"), ("03-12 17:44:16", "motd-news.service", "Message of the Day"), ("03-12 20:55:40", "apt-daily.service", "Daily apt download activities"), ("03-13 00:00:01", "dpkg-db-backup.service", "Daily dpkg database backup service"), ("03-13 00:00:01", "logrotate.service", "Rotate log files"),
    ]:
        log.oneshot(local(start), unit, title, seconds=pick(1, 3, unit, start))

    # 16 March: the collection.
    mine = mark["03-16 10:41:33"]
    log.sudo(mine, local("03-16 10:43:05"), "/usr/bin/utmpdump /var/log/wtmp")
    log.sudo(mine, local("03-16 10:44:20"), "/usr/bin/dd if=/var/log/wtmp of=/home/itaudit/export/wtmp bs=4096 count=5")
    log.sudo(mine, local("03-16 10:46:02"), "/usr/bin/journalctl -o json --since 2026-03-11 15:00:00 --until 2026-03-13 06:00:00", seconds=2)
    log.sudo(mine, TAKEN, "/usr/bin/tar -czf /home/itaudit/export/lathe-files.tar.gz -C / -T /home/itaudit/export/list.txt", seconds=None)
    return log, mark


# -- other sources -----------------------------------------------------------------------------------
def rotate(lines: list[tuple[dt.datetime, str]], limit: int) -> list[list[tuple[dt.datetime, str]]]:
    """logrotate with ``size``: at midnight a log that has grown beyond the limit is closed. The newest file comes first."""
    files, day = [[]], None
    for moment, text in lines:
        today = moment.astimezone(IST).date()
        if day and today != day and sum(len(item) + 1 for _, item in files[0]) > limit:
            files.insert(0, [])
        files[0].append((moment, text))
        day = today
    return files


def package_logs() -> tuple[str, str]:
    """dpkg.log and apt/history.log since 1 March. Both print local time without a zone."""
    dpkg, apt = [], []

    def run(start: str, command: str, by: str, packages: list[tuple[str, str, str]], triggers: list[tuple[str, str]]):
        """``packages``: (name, old version or empty, new version). dpkg unpacks all of them first and configures them then."""
        begin = at(f"2026-{start}", IST)
        stamp = lambda seconds: f"{later(begin, seconds=seconds).astimezone(IST):%Y-%m-%d %H:%M:%S}"  # noqa: E731
        dpkg.append(f"{stamp(3)} startup archives unpack")
        for number, (name, old, new) in enumerate(packages):
            clock = stamp(3 + number)
            dpkg.append(f"{clock} {'upgrade' if old else 'install'} {name} {old or '<none>'} {new}")
            if old:
                dpkg.extend([f"{clock} status half-configured {name} {old}", f"{clock} status unpacked {name} {old}", f"{clock} status half-installed {name} {old}"])
            else:
                dpkg.append(f"{clock} status half-installed {name} {new}")
            dpkg.append(f"{clock} status unpacked {name} {new}")
        clock = 3 + len(packages)
        dpkg.append(f"{stamp(clock)} startup packages configure")
        for name, _, new in packages:
            dpkg.extend(f"{stamp(clock)} {what}" for what in (f"configure {name} {new} <none>", f"status unpacked {name} {new}", f"status half-configured {name} {new}", f"status installed {name} {new}"))
        for name, version in triggers:
            clock += 1
            dpkg.extend(f"{stamp(clock)} {what}" for what in (f"trigproc {name} {version} <none>", f"status half-configured {name} {version}", f"status installed {name} {version}"))
        verb = "Upgrade" if packages[0][1] else "Install"
        listed = ", ".join(f"{name} ({f'{old}, {new}' if old else new}{'' if old or number == len(packages) - 1 else ', automatic'})" for number, (name, old, new) in enumerate(packages))
        apt.extend(["", f"Start-Date: {stamp(0).replace(' ', '  ')}", f"Commandline: {command}", *([f"Requested-By: {by}"] if by else []), f"{verb}: {listed}", f"End-Date: {stamp(clock).replace(' ', '  ')}"])

    ssl, tz = ("3.0.2-0ubuntu1.18", "3.0.2-0ubuntu1.19"), ("2025b-0ubuntu0.22.04.1", "2026a-0ubuntu0.22.04")
    run("03-05 06:41:17", "/usr/bin/unattended-upgrade", "", [("tzdata:all", *tz)], [])
    run("03-10 06:38:52", "/usr/bin/unattended-upgrade", "", [("libssl3:amd64", *ssl), ("openssl:amd64", *ssl)], [("libc-bin:amd64", "2.35-0ubuntu3.8"), ("man-db:amd64", "2.10.2-1")])
    run("03-11 16:07:48", "apt install jq", "jsethi (1002)", [("libonig5:amd64", "", "6.9.7.1-2build1"), ("libjq1:amd64", "", "1.6-2.1ubuntu3"), ("jq:amd64", "", "1.6-2.1ubuntu3")], [("man-db:amd64", "2.10.2-1"), ("libc-bin:amd64", "2.35-0ubuntu3.8")])
    return "\n".join(dpkg) + "\n", "\n".join(apt) + "\n"


def bookings() -> list[str]:
    """The application's log, one JSON object per line. One line is broken: the program was killed while it wrote."""
    people = ["a.rao", "s.mathew", "k.das", "v.iyer", "p.nair", "j.sethi", "m.thomas", "r.banerjee"]
    tools = ["caliper-07", "torque-wrench-03", "dial-gauge-11", "tap-set-02", "hand-drill-05", "clamp-meter-04", "bore-gauge-01", "height-gauge-06"]
    records: list[tuple[dt.datetime, dict]] = []
    client = lambda name, *words: f"{'10.20.4.31' if name == 'p.nair' else '10.20.4.32' if name == 'j.sethi' else f'10.20.4.{pick(80, 95, name, *words)}'}:{pick(49200, 65500, name, 'port', *words)}"  # noqa: E731

    def say(moment: dt.datetime, message: str, level: str = "info", **more):
        records.append((moment, {"ts": unix_ms(moment), "level": level, "msg": message, **more}))

    for day in ("09", "10", "11", "12", "13", "14", "15", "16"):
        midnight = at(f"2026-03-{day} 00:00:00", IST)
        if day not in ("14", "15"):
            for number in range(9 if day != "16" else 3):
                name = people[pick(0, 7, day, number)]
                start = later(midnight, seconds=9 * 3600 + number * (3300 if day != "16" else 1500) + pick(0, 1500, day, number, "start"), milliseconds=pick(0, 999, day, number))
                where, tool = client(name, day, number), tools[pick(0, 7, day, number, "tool")]
                if pick(0, 5, day, number, "typo") == 0:
                    say(later(start, seconds=-9), "login failed", "warn", login=f"{name}@workshop.example", client=where, reason="bad password")
                say(start, "login ok", login=f"{name}@workshop.example", client=where)
                say(later(start, seconds=pick(40, 200, day, number, "book"), milliseconds=pick(1, 700, day, number)), "tool booked" if number % 3 else "tool returned", login=f"{name}@workshop.example", tool=tool, tray=f"{'ABCD'[pick(0, 3, tool)]}{pick(1, 6, tool)}")
        if day != "16":
            say(later(midnight, seconds=23 * 3600 + 1800, milliseconds=pick(3, 90, day, "export")), "export written", file="/srv/bookings/export/today.json", items=pick(11, 34, day, "items"))
    for clock in ("09 15:20:44", "10 11:05:31"):
        say(at(f"2026-03-{clock}.412", IST), "login ok", login=MAIL["dkulkarni"], client=f"10.20.4.36:{pick(49200, 65500, clock)}")
    for clock in ("19:41:05.318", "19:41:22.907", "19:41:58.140", "19:43:10.655"):
        say(at(f"2026-03-12 {clock}", IST), "login failed", "warn", login=MAIL["dkulkarni"], client=f"{WIRELESS}:{pick(49200, 65500, clock)}", reason="bad password")
    say(at("2026-03-11 15:34:10.120", IST), "server stopped")
    say(at("2026-03-11 15:34:11.874", IST), "server started", version="2.3.1", pid=62601)
    killed = at("2026-03-13 10:31:07.244", IST)
    say(killed, "tool booked", login="s.mathew@workshop.example", tool="dial-gauge-11", tray="C4")
    say(later(killed, seconds=6), "server started", version="2.3.1", pid=66331)
    out = []
    for moment, record in sorted(records, key=lambda item: item[0]):
        text = json_lines([record]).decode().rstrip("\n")
        if out and out[-1].endswith("\0"):  # the line before was never finished
            out[-1] = out[-1][:-1] + text
        else:
            out.append(text[:71] + "\0" if moment == killed else text)
    return out


def windows_events() -> bytes:
    """Security events as Winlogbeat writes them to a file, with the long message text switched off."""
    computer, machine = "CUTTER-PC", "S-1-5-21-2912047713-1184460292-3367450183"
    sids = {"operator": f"{machine}-1001", "DKulkarni": f"{machine}-1004"}
    out, record = [], 184_207
    system = {"SubjectUserSid": "S-1-5-18", "SubjectUserName": f"{computer}$", "SubjectDomainName": "WORKGROUP", "SubjectLogonId": "0x3e7"}
    names = {"4624": ("logged-in", "Logon"), "4625": ("logon-failed", "Logon"), "4634": ("logged-out", "Logoff"), "4647": ("logged-out", "Logoff"), "4672": ("logged-in-special", "Special Logon")}

    def say(moment: dt.datetime, event: str, data: dict):
        nonlocal record
        record += 1
        failed = event == "4625"
        out.append({"@timestamp": iso(moment, ms=True), "@metadata": {"beat": "winlogbeat", "type": "_doc", "version": "8.12.2"}, "event": {"code": event, "kind": "event", "provider": "Microsoft-Windows-Security-Auditing", "action": names[event][0], "outcome": "failure" if failed else "success"},
                    "winlog": {"channel": "Security", "computer_name": computer, "event_id": event, "record_id": record, "provider_name": "Microsoft-Windows-Security-Auditing", "provider_guid": "{54849625-5478-4994-a5ba-3e3b0328c30d}", "task": names[event][1], "keywords": ["Audit Failure" if failed else "Audit Success"], "opcode": "Info", "process": {"pid": 748, "thread": {"id": pick(800, 5200, record) // 4 * 4}}, "api": "wineventlog", "event_data": data},
                    "log": {"level": "information"}, "host": {"name": computer.lower()}, "ecs": {"version": "8.0.0"}, "agent": {"type": "winlogbeat", "version": "8.12.2", "name": computer, "id": stable_id("agent", computer), "ephemeral_id": stable_id("run", computer)}})

    def logon(moment: dt.datetime, name: str, kind: str = "2") -> str:
        number = f"0x{pick(0x31000, 0x4FF000, moment, name):x}"
        service = kind == "5"
        say(moment, "4624", {**system, "TargetUserSid": "S-1-5-18" if service else sids[name], "TargetUserName": name, "TargetDomainName": "NT AUTHORITY" if service else computer, "TargetLogonId": "0x3e7" if service else number, "LogonType": kind, "LogonProcessName": "Advapi  " if service else "User32 ", "AuthenticationPackageName": "Negotiate", "WorkstationName": "-" if service else computer, "LogonGuid": "{00000000-0000-0000-0000-000000000000}",
                             "TransmittedServices": "-", "LmPackageName": "-", "KeyLength": "0", "ProcessId": "0x2e4" if service else "0x5a0", "ProcessName": "C:\\Windows\\System32\\services.exe" if service else "C:\\Windows\\System32\\svchost.exe", "IpAddress": "-" if service else "127.0.0.1", "IpPort": "-" if service else "0", "ImpersonationLevel": "%%1833", "RestrictedAdminMode": "-", "TargetOutboundUserName": "-", "TargetOutboundDomainName": "-", "VirtualAccount": "%%1843", "TargetLinkedLogonId": "0x0", "ElevatedToken": "%%1842" if service else "%%1843"})
        if service:
            say(later(moment, microseconds=1200), "4672", {"SubjectUserSid": "S-1-5-18", "SubjectUserName": "SYSTEM", "SubjectDomainName": "NT AUTHORITY", "SubjectLogonId": "0x3e7", "PrivilegeList": "SeAssignPrimaryTokenPrivilege\n\t\t\tSeTcbPrivilege\n\t\t\tSeSecurityPrivilege\n\t\t\tSeBackupPrivilege\n\t\t\tSeRestorePrivilege\n\t\t\tSeDebugPrivilege"})
        return number

    def rejected(moment: dt.datetime, name: str):
        say(moment, "4625", {**system, "TargetUserSid": "S-1-0-0", "TargetUserName": name, "TargetDomainName": computer, "Status": "0xc000006d", "FailureReason": "%%2313", "SubStatus": "0xc000006a", "LogonType": "2", "LogonProcessName": "User32 ", "AuthenticationPackageName": "Negotiate", "WorkstationName": computer, "TransmittedServices": "-", "LmPackageName": "-", "KeyLength": "0", "ProcessId": "0x5a0", "ProcessName": "C:\\Windows\\System32\\svchost.exe", "IpAddress": "127.0.0.1", "IpPort": "0"})

    def leave(moment: dt.datetime, name: str, number: str):
        about = {"TargetUserSid": sids[name], "TargetUserName": name, "TargetDomainName": computer, "TargetLogonId": number}
        say(moment, "4647", about)
        say(later(moment, milliseconds=412), "4634", about | {"LogonType": "2"})

    clock = lambda text: at(f"2026-03-12 {text}", IST)  # noqa: E731
    plan = [(clock(f"{hour:02d}:{pick(2, 55, 'service', hour):02d}:{pick(0, 59, 'second', hour):02d}.{pick(100, 999, hour)}"), lambda moment: logon(moment, "SYSTEM", "5")) for hour in (6, 9, 10, 13, 16, 19, 21, 23)]
    for start, end in (("09:14:22.318", "12:31:05.120"), ("13:32:16.745", "17:48:51.602")):
        def work(moment, end=end):
            number = logon(moment, "operator")
            plan.append((clock(end), lambda late, number=number: leave(late, "operator", number)))
        plan.append((clock(start), work))
    plan += [(clock("13:32:07.200"), lambda moment: rejected(moment, "operator"))] + [(clock(text), lambda moment: rejected(moment, "DKulkarni")) for text in ("19:47:30.412", "19:47:52.076")]
    while plan:
        plan.sort(key=lambda item: item[0])
        moment, act = plan.pop(0)
        act(moment)
    return json_lines(out)


HABITS = {
    "pnair": ["df -h", "uptime", "free -h", "ls -l /srv/bookings/export", "tail -n 20 /srv/bookings/log/bookings.jsonl", "systemctl status bookings --no-pager", "ls -lt /srv/bookings/log | head", "who", "less /srv/bookings/server.js", "du -sh /srv/bookings"],
    "jsethi": ["cd /srv/bookings", "ls -l", "grep -c booked log/bookings.jsonl", "less server.js", "cat export/today.json | head -c 400", "nano notes.txt", "ls -l export", "exit"],
    "dkulkarni": ["cd /srv/bookings/export", "ls -l", "less today.json", "grep -c caliper today.json", "exit"],
}
SETUP = [  # commands of pnair that left other traces: files, sudo records or both
    ("2025-12-15 11:47:58", "sudo install -m 644 bookings.service /etc/systemd/system/"), ("2025-12-15 11:48:15", "sudo systemctl daemon-reload"), ("2025-12-15 11:48:27", "sudo systemctl enable --now bookings.service"), ("2026-01-09 11:36:20", "mkdir -p bin"), ("2026-01-09 11:36:31", "nano bin/disk-check"), ("2026-01-09 11:38:44", "chmod 755 bin/disk-check"), ("2026-01-09 11:39:02", "crontab -e"),
    ("2026-01-12 11:47:12", "nano bookings-clean"), ("2026-01-12 11:49:31", "sudo install -m 755 bookings-clean /usr/local/bin/"), ("2026-01-12 11:50:40", "sudo nano /etc/cron.d/bookings-clean"), ("2026-01-20 11:18:46", "sudo systemctl edit bookings.service"), ("2026-01-20 11:20:24", "sudo systemctl restart bookings.service"),
    ("2026-03-05 10:19:28", "sudo nano /etc/hosts"), ("2026-03-05 10:23:15", "nano course.txt"), ("2026-03-05 10:27:33", "sudo newusers course.txt"), ("2026-03-05 10:28:06", "rm course.txt"), ("2026-03-11 15:33:58", "sudo systemctl restart bookings.service"), ("2026-03-11 16:19:57", "sudo journalctl -u bookings.service -n 50"), ("2026-03-12 15:05:05", "sudo passwd backupro"),
    ("2026-03-12 18:42:08", "sudo systemctl stop syslog.socket rsyslog.service"), ("2026-03-12 18:44:31", "df -h /var/log"), ("2026-03-12 18:47:02", "ls -lh /var/log"), ("2026-03-12 22:07:43", "sudo systemctl start syslog.socket rsyslog.service"), ("2026-03-12 22:09:20", "systemctl status rsyslog --no-pager"),
    ("2026-03-13 16:33:12", "systemctl list-timers --all"), ("2026-03-13 16:34:40", "systemctl cat tray-report.timer"), ("2026-03-13 16:36:05", "ls -l /srv/bookings/reports"),
]
REPORT = ["mkdir tray-report", "cd tray-report/", "nano tray-report.sh", "bash -n tray-report.sh", "sudo apt install jq", "sudo install -m 755 tray-report.sh /usr/local/bin/tray-report", "nano tray-report.service tray-report.timer", "sudo install -m 644 tray-report.service tray-report.timer /etc/systemd/system/", "sudo systemctl daemon-reload", "sudo systemctl enable --now tray-report.timer", "systemctl list-timers tray-report.timer", "cd", f'logger -p auth.info -t sshd "{FORGED}"', "sudo tail -n 3 /var/log/auth.log", "exit"]


def histories(log: SystemLog) -> dict[str, str]:
    """What bash wrote at the end of each session. Only pnair has set HISTTIMEFORMAT, so only this file has times."""
    typed = {user: [] for user in HABITS}
    for login in sorted((login for login in log.logins if login.tty and login.user in HABITS), key=lambda login: login.end):
        user, clock = login.user, f"{login.start.astimezone(IST):%m-%d %H:%M:%S}"
        special = [(at(moment, IST), command) for moment, command in SETUP if user == "pnair" and login.start < at(moment, IST) < login.end]
        if user == "jsethi" and clock >= "03-11 16:04:11" and login.start.year == 2026:
            special = [(login.start, command) for command in {"03-11 16:04:11": REPORT, "03-13 10:14:05": ["ls /srv/bookings/reports", "cat /srv/bookings/reports/trays-2026-03-12.txt", "exit"]}.get(clock, ["ls /srv/bookings/reports", "exit"])]
        if not special:  # an ordinary session: a few commands from the start of the user's habits
            first, length = pick(0, len(HABITS[user]) - 1, "habit", login.start) if user == "pnair" else 0, (login.end - login.start).seconds
            count = pick(2, 4, "commands", login.start)
            words = [HABITS[user][(first + number) % len(HABITS[user])] for number in range(count)] + (["exit"] if user != "pnair" and count < len(HABITS[user]) else [])
            special = [(later(login.start, seconds=20 + number * length // 6 + pick(0, 25, "typing", login.start, number)), command) for number, command in enumerate(words)]
        typed[user] += special
    return {user: "".join(f"#{unix(moment)}\n{command}\n" if user == "pnair" else f"{command}\n" for moment, command in commands) for user, commands in typed.items()}


def server_files(log: SystemLog) -> dict[str, File]:
    """The archive: logs, selected settings and the histories of three accounts."""
    local = lambda text: at(f"2026-{text}", IST)  # noqa: E731
    base, enabled, copied = at("2025-12-11 16:40:12", IST), local("03-11 16:16:31"), local("03-11 16:14:02")
    (dpkg, apt), history = package_logs(), histories(log)
    newest, middle, oldest = rotate(log.syslog(HOST, IST, reduce=True, quiet=[QUIET]), 240 * 1024)
    text = lambda lines: "".join(f"{line}\n" for _, line in lines)  # noqa: E731
    people = [f"{name}:x:{number}:{number}:{person},,,:/home/{name}:/bin/bash" for name, (number, person, _) in PEOPLE.items()] + ["bookings:x:998:998::/srv/bookings:/usr/sbin/nologin"] + [f"trainee{number:02d}:x:{1100 + number}:{1100 + number}:Training course,,,:/home/trainee{number:02d}:/bin/bash" for number in range(1, 10)]
    units, wanted = "/etc/systemd/system", "/etc/systemd/system/timers.target.wants"
    files = {
        "/etc/hostname": File(f"{HOST}\n", base), "/etc/timezone": File("Asia/Kolkata\n", base), "/etc/localtime": File("/usr/share/zoneinfo/Asia/Kolkata", base, link=True), "/etc/os-release": File("../usr/lib/os-release", base, link=True), "/usr/lib/os-release": File(OS_RELEASE, base),
        "/etc/hosts": File(f"""127.0.0.1 localhost
127.0.1.1 lathe.workshop.example lathe

# Network of the workshop, 10.20.4.0/24
{STORAGE} nas-ws       # storage box, copies /srv every night at 02:30 with the account backupro
{TRAINING} training-gw  # gateway of the training room, all computers there share this address
10.20.4.31 pc-nair
10.20.4.32 pc-sethi
10.20.4.36 pc-kulkarni
10.20.4.40 cutter-pc    # laser cutter, Windows
# 10.20.4.80 to 10.20.4.95: wireless network for students and guests
""", local("03-05 10:21:47")),
        "/etc/passwd": File("\n".join(SYSTEM_ACCOUNTS + people) + "\n", local("03-05 10:27:41")), "/etc/crontab": File(CRONTAB, base),
        "/etc/cron.d/bookings-clean": File("# Removes login sessions of the booking pages that are older than two days (P. Nair, January 2026)\n45 23 * * * bookings /usr/local/bin/bookings-clean\n", at("2026-01-12 11:52:16", IST)),
        "/etc/cron.d/e2scrub_all": File("30 3 * * 0 root test -e /run/systemd/system || SERVICE_MODE=1 /usr/lib/x86_64-linux-gnu/e2fsprogs/e2scrub_all_cron\n10 3 * * * root test -e /run/systemd/system || SERVICE_MODE=1 /sbin/e2scrub_all -A -r\n", base),
        "/var/spool/cron/crontabs/pnair": File("# DO NOT EDIT THIS FILE - edit the master and reinstall.\n# (/tmp/crontab.Zq1x7K/crontab installed on Fri Jan  9 11:40:52 2026)\n# (Cron version -- $Id: crontab.c,v 2.13 1994/01/17 03:20:37 vixie Exp $)\n# m h  dom mon dow   command\n40 23 * * 5 /home/pnair/bin/disk-check\n", at("2026-01-09 11:40:52", IST), 0o600, "pnair", "crontab"),
        "/etc/logrotate.d/rsyslog": File("/var/log/syslog\n/var/log/mail.log\n/var/log/kern.log\n/var/log/auth.log\n/var/log/user.log\n/var/log/cron.log\n{\n\trotate 4\n\tsize 240k\n\tmissingok\n\tnotifempty\n\tcompress\n\tdelaycompress\n\tsharedscripts\n\tpostrotate\n\t\t/usr/lib/rsyslog/rsyslog-rotate\n\tendscript\n}\n", at("2025-12-11 16:58:20", IST)),
        "/etc/logrotate.d/wtmp": File("# no packages own wtmp -- we'll rotate it here\n/var/log/wtmp {\n    missingok\n    size 30k\n    create 0664 root utmp\n    rotate 1\n}\n", at("2025-12-11 16:59:02", IST)),
        "/etc/rsyslog.conf": File(RSYSLOG_CONF, base),
        "/etc/rsyslog.d/50-default.conf": File("#  Default rules for rsyslog.\n#\n#\t\t\tFor more information see rsyslog.conf(5) and /etc/rsyslog.conf\n\n#\n# First some standard log files.  Log by facility.\n#\nauth,authpriv.*\t\t\t/var/log/auth.log\n*.*;auth,authpriv.none\t\t-/var/log/syslog\n#cron.*\t\t\t\t/var/log/cron.log\n#daemon.*\t\t\t-/var/log/daemon.log\nkern.*\t\t\t\t-/var/log/kern.log\n#lpr.*\t\t\t\t-/var/log/lpr.log\nmail.*\t\t\t\t-/var/log/mail.log\n#user.*\t\t\t\t-/var/log/user.log\n", base),
        f"{units}/tray-report.service": File("[Unit]\nDescription=Report of the tool trays\nAfter=bookings.service\n\n[Service]\nType=oneshot\nUser=bookings\nExecStart=/usr/local/bin/tray-report\n", copied),
        f"{units}/tray-report.timer": File("[Unit]\nDescription=Every night: report of the tool trays\n\n[Timer]\nOnCalendar=*-*-* 23:40:00\nPersistent=true\n\n[Install]\nWantedBy=timers.target\n", copied),
        f"{wanted}/tray-report.timer": File(f"{units}/tray-report.timer", enabled, link=True),
        f"{units}/bookings.service": File("[Unit]\nDescription=Booking pages of the workshop\nAfter=network.target\n\n[Service]\nUser=bookings\nWorkingDirectory=/srv/bookings\nExecStart=/usr/bin/node /srv/bookings/server.js\nRestart=on-failure\nRestartSec=5\n\n[Install]\nWantedBy=multi-user.target\n", at("2025-12-15 11:48:05", IST)),
        f"{units}/bookings.service.d/override.conf": File("[Service]\nMemoryMax=300M\n", at("2026-01-20 11:19:44", IST)),
        f"{units}/multi-user.target.wants/bookings.service": File(f"{units}/bookings.service", at("2025-12-15 11:48:31", IST), link=True),
        "/usr/local/bin/tray-report": File("""#!/bin/bash
# Lists the tools that are still booked out, one text file per day.
set -euo pipefail
out=/srv/bookings/reports/trays-$(date +%F).txt
jq -r '.[] | select(.returned == false) | [.tray, .tool, .login] | @tsv' /srv/bookings/export/today.json | sort > "$out"
echo "wrote $out with $(wc -l < "$out") lines"
""", local("03-11 16:12:20"), 0o755),
        "/usr/local/bin/bookings-clean": File("#!/bin/sh\nfind /srv/bookings/sessions -type f -mmin +2880 -delete\n", at("2026-01-12 11:49:37", IST), 0o755),
        "/home/pnair/bin/disk-check": File('#!/bin/sh\ndf -h / /srv > "$HOME/disk-$(date +%F).txt"\n', at("2026-01-09 11:38:10", IST), 0o755, "pnair", "pnair"),
        "/home/pnair/.bash_history": File(history["pnair"], local("03-13 16:55:12"), 0o600, "pnair", "pnair"),
        "/home/pnair/.ssh/authorized_keys": File(key_line(*KEYS["pnair"]) + "\n", at("2025-12-11 17:06:40", IST), 0o600, "pnair", "pnair"),
        "/home/jsethi/.bash_history": File(history["jsethi"], local("03-16 09:50:02"), 0o600, "jsethi", "jsethi"),
        "/home/jsethi/.ssh/authorized_keys": File(key_line(*KEYS["jsethi"]) + "\n", at("2025-12-11 17:08:18", IST), 0o600, "jsethi", "jsethi"),
        "/home/dkulkarni/.bash_history": File(history["dkulkarni"], local("03-12 19:58:47"), 0o600, "dkulkarni", "dkulkarni"),
        "/var/log/auth.log": File(text(newest), newest[-1][0], 0o640, "syslog", "adm"), "/var/log/auth.log.1": File(text(middle), middle[-1][0], 0o640, "syslog", "adm"), "/var/log/auth.log.2.gz": File(gz(text(oldest).encode()), oldest[-1][0], 0o640, "syslog", "adm"),
        "/var/log/dpkg.log": File(dpkg, local("03-11 16:07:57")), "/var/log/apt/history.log": File(apt, local("03-11 16:07:57")),
    }
    for name in ("apt-daily", "apt-daily-upgrade", "dpkg-db-backup", "e2scrub_all", "fstrim", "logrotate", "man-db", "motd-news"):
        files[f"{wanted}/{name}.timer"] = File(f"/lib/systemd/system/{name}.timer", base, link=True)
    for name, last in {"apt-daily": "03-15 22:18:07", "apt-daily-upgrade": "03-16 06:20:31", "dpkg-db-backup": "03-16 00:00:01", "e2scrub_all": "03-15 03:10:04", "fstrim": "03-16 00:58:12", "logrotate": "03-16 00:00:01", "man-db": "03-16 03:41:55", "motd-news": "03-16 08:07:29", "tray-report": f"03-15 {RUNS['03-15']}"}.items():
        files[f"/var/lib/systemd/timers/stamp-{name}.timer"] = File("", local(last))
    return files


# -- the case ----------------------------------------------------------------------------------------
LINUX, LOGS, TOOLS = "linux-forensics", "log-forensics-and-siem", "forensic-tool-development"
RECORD, COMPLETE, SAMPLE = WTMP.size, 53, 25  # bytes per record, whole records in the copy, index of the record that is read by hand


def build() -> Case:
    case = Case(
        "lab-linux", code="LAB-07", kind="lab", level="intermediate", title="The Quiet Server", minutes=150,
        summary="A small web server works without trouble, and nobody knows exactly how. Read its logins, its journal, its timers and its logs, and check the programs that read them.",
        organization="Instrument workshop of Nilavu Technical University (fictional)", role="You are an examiner in the IT service of the university. The head of the workshop has authorised you in writing to examine the copies listed here, and nothing else.",
        scenario=[
            "The instrument workshop of Nilavu Technical University has a small web server called lathe. Students use its pages to book tools. On Monday 16 March 2026 the head of the workshop asks the IT service for help with three questions.",
            "Since last week a new report appears in a folder every night, and nobody remembers who set it up. On one evening of that week the login log has no entries for hours. And before anybody draws a conclusion, the IT service wants to know whether the copies and the programs that read them can be trusted.",
            "Arun Thomas from the IT service copied logs and settings while the server was running. You receive an archive of the server, its journal for two days, its binary login records with a printed list, the login events of the Windows computer at the laser cutter and the log of the booking pages. Each course has its own exercise in this pack.",
        ],
        tools=["shell", "python"], domains=["foundations", "disk"],
    )
    log, mark = workshop()
    contents, local = server_files(log), lambda text: at(f"2026-{text}", IST)
    ids = {"root": 0, "syslog": 104, "bookings": 998, **{name: number for name, (number, _, _) in PEOPLE.items()}}
    entries = log.journal(local("03-11 15:00:00"), local("03-13 06:00:00"), host=HOST, tz=IST, machine=stable_id("machine", HOST).replace("-", ""))
    records, booked, windows = terminals(log, BOOT, KERNEL, GETTY), bookings(), windows_events()
    raw, printed = b"".join(record.pack() for record in records), [record.dump() for record in records]
    copy = raw[:len(raw) // 4096 * 4096]
    assert RECORD == 384 and divmod(len(copy), RECORD) == (COMPLETE, 128) and len(records) == 60 and records[COMPLETE].user == "jsethi" and records[SAMPLE].kind == 7

    # -- evidence ------------------------------------------------------------------------------
    by = "Arun Thomas, IT service of the university"
    files = case.evidence("lathe-files.tar.gz", archive(contents, ids, GROUPS), type="file-archive", description="Archive of the login and package logs of the server, with selected files from /etc, /home, /usr/local and /var.", source="lathe, running system", device="lathe", method="Archive of a list of paths on the running system", tool="GNU tar 1.34 and gzip", acquired=TAKEN, by=by, notes="The clock of the server matched the time service of the university. The logs were still being written during the copy. The older login records (wtmp.1), the web files and the rest of the disk were not copied.")
    journal = case.evidence("lathe-journal.jsonl", json_lines(entries), type="journal-export", description="Journal of the server from Wednesday 11 March 15:00 to Friday 13 March 06:00, server time.", source="lathe, systemd journal", device="lathe", method="Export with journalctl -o json", tool="journalctl (systemd 249)", acquired=local("03-16 10:46:02"), by=by, notes="Each line is one entry. The export holds every service in this period. Entries before and after it were not exported.")
    security = case.evidence("cutter-pc-security.jsonl", windows, type="windows-event-export", description="Login events of the Windows computer at the laser cutter for Thursday 12 March 2026, server time.", source="CUTTER-PC, event log Security", device="CUTTER-PC", method="File output of the log shipper", tool="Winlogbeat 8.12", acquired=local("03-16 11:20:00"), by=by, notes="The clock of this computer matched the time service. The setting that adds the long message text was switched off.")
    booking = case.evidence("bookings.jsonl", ("\n".join(booked) + "\n").encode(), type="application-log", description="Log of the booking pages from 9 March to 16 March 2026.", source="lathe, /srv/bookings/log/bookings.jsonl", device="lathe", method="File copy", tool="cp", acquired=local("03-16 10:49:30"), by=by, notes="The field ts holds milliseconds since 1 January 1970, UTC. The application was running during the copy.")
    wtmp = case.evidence("wtmp", copy, type="login-records", description="Binary login records of the server, copied from /var/log/wtmp.", source="lathe, /var/log/wtmp", device="lathe", method="Block copy with dd, bs=4096 count=5", tool="dd (GNU coreutils 8.32)", acquired=local("03-16 10:44:20"), by=by, notes="The copy has whole blocks of 4,096 bytes only. The server is an x86-64 machine with Ubuntu 22.04, so one record of the GNU C library has 384 bytes.", format="wtmp (glibc x86-64)")
    listing = case.evidence("utmpdump.txt", ("\n".join(printed) + "\n").encode(), type="command-output", description="Text list of the login records, made on the server from the original file before the copy.", source="lathe, /var/log/wtmp", device="lathe", method="Output of utmpdump saved as text", tool="utmpdump (util-linux 2.37.2)", acquired=local("03-16 10:43:05"), by=by, notes="Each line is one record: type, process id, short line name, user, line, host, address and time in UTC. The program printed one line on the screen that is not a record; it was left out.")
    case.clock(files, 330, year=2026, note="The text logs in this archive show the local time of the server. Its zone is set in /etc. The clock matched the time service of the university at the time of the copy. One year is applied to the whole archive.")
    for ref, clock in ((listing, "10:43:05"), (wtmp, "10:44:20"), (journal, "10:46:02"), (booking, "10:49:30"), (files, "10:52:40"), (security, "11:20:00")):
        case.handover(local(f"03-16 {clock}"), "collected", ref, by, purpose="Copy of a running system for three questions")

    # -- places in the evidence ----------------------------------------------------------------
    auth, older = f"{files}:/var/log/auth.log", f"{files}:/var/log/auth.log.2.gz"
    current = str(contents["/var/log/auth.log"].data).splitlines()
    timer, link = f"{files}:/etc/systemd/system/tray-report.timer", f"{files}:/etc/systemd/system/timers.target.wants/tray-report.timer"
    packages, history = f"{files}:/var/log/dpkg.log", f"{files}:/home/pnair/.bash_history"
    login = mark["03-11 16:04:11"]
    login_line, sudo_line = f"{auth}#{only(current, 'Mar 11 16:04:11', 'Accepted publickey for jsethi')}", f"{auth}#{only(current, 'COMMAND=/usr/bin/systemctl enable --now tray-report.timer')}"
    before, after = f"{auth}#{only(current, 'COMMAND=/usr/bin/systemctl stop syslog.socket')}", f"{auth}#L{next(number for number, text in enumerate(current, 1) if text.startswith('Mar 12 22:07:52'))}"
    row = lambda test: f"{journal}#L{next(number for number, entry in enumerate(entries, 1) if test(entry))}"  # noqa: E731
    first_run = row(lambda entry: entry["MESSAGE"] == "Starting Report of the tool trays...")
    forged = row(lambda entry: entry["SYSLOG_IDENTIFIER"] == "sshd" and entry["_EXE"] != "/usr/sbin/sshd")
    silent_login = row(lambda entry: entry["MESSAGE"].startswith("Accepted password for dkulkarni"))
    typed = unix(local("03-13 16:33:12"))
    broken = next(number for number, text in enumerate(booked, 1) if text.count('{"ts"') == 2)
    case.question("What starts the nightly report, and which login set it up?", "What do three different logs say about one evening, and which alarms of a simple rule are harmless?", "Do the programs that read these copies show everything that is in them?")
    preserve = ("Preserve first", "Verify the SHA-256 of the items that you need, make working copies and record the examination. Then open the copies.", "register")

    # -- DF-203 --------------------------------------------------------------------------------
    case.exercise(LINUX, "Who set up the nightly report?",
        "Find out which file starts the nightly report of the tool trays, when it was enabled and which login did it. Bring the times of four sources to UTC, and support each step with a second source.",
        expected="You name the time zone with the place where you read it, the file that decides the time of the job, the moment of enabling from two sources, the login line of the session, one time from the package log and one from a shell history. You also find one journal entry whose name does not fit the program that wrote it.",
        reflection="The evidence leads to an account and to a key. It does not show who was at the keyboard, and the shell history of this account has no times. Why was the job set up, and was that agreed? The files do not say. Ask the people of the workshop, and look for a note or a message from that week.",
        local=[
            case.command("shell", "mkdir lathe && tar -xzf evidence/EV-001/lathe-files.tar.gz -C lathe", "Unpack the archive into a new, empty directory. Do this without administrator rights: the owners in the archive are numbers of another computer. The other commands of this pack use the directory lathe.", tested="bsdtar 3.5.3 on macOS"),
            case.command("python", """python3 -I -c 'import datetime as dt, sys, tarfile; [print(dt.datetime.fromtimestamp(m.mtime, dt.timezone.utc).isoformat(), m.name) for m in tarfile.open(sys.argv[1]) if "timers.target.wants/" in m.name]' evidence/EV-001/lathe-files.tar.gz""", "Print the time of each timer link in the archive, in UTC and with seconds. The command tar -tvzf shows the same links, but GNU tar leaves out the seconds unless you add --full-time, and BSD tar on macOS prints only the date of older files.", tested="Python 3.14.4 on macOS"),
            case.command("shell", "grep -n 'sudo:.*jsethi' lathe/var/log/auth.log", "List the sudo records of one account with their line numbers.", tested="BSD grep 2.6.0 on macOS"),
            case.command("shell", """jq -r 'select(.SYSLOG_IDENTIFIER == "sshd") | ._EXE' evidence/EV-002/lathe-journal.jsonl | sort | uniq -c""", "Count which programs wrote entries under the name sshd.", tested="jq 1.7.1 on macOS"),
            case.command("shell", f"date -u -r {typed} '+%Y-%m-%dT%H:%M:%SZ'", f"Convert a time from the shell history on macOS. With GNU date on Linux write date -u -d @{typed} '+%Y-%m-%dT%H:%M:%SZ'.", tested="BSD date on macOS"),
        ])
    case.guide(*preserve, group=LINUX)
    case.guide("Find the zone of the server", "Read the zone in /etc before you use a time from a text log. Then set the clock of the archive in the evidence register.", "text", files, group=LINUX)
    case.guide("List the places that start programs", "Look at the cron tables, at /var/spool/cron and at the units and timers in /etc/systemd/system. Note the empty places too. Compare each entry with the time at which the journal shows the report.", "tree", files, group=LINUX)
    case.guide("Tie the job to a session", "A link in a folder with the ending .wants shows when a unit was enabled. Look for the same minute in auth.log, and go back from the sudo record to the login of the account.", "records", auth, group=LINUX)
    case.guide("Test the names in the journal", "The sender chooses the field SYSLOG_IDENTIFIER. The journal itself adds the fields that begin with an underscore. Compare the two for the entries of sshd.", "records", journal, group=LINUX)
    case.task("203-zone", "Which time zone is the server set to? Give its full name.", panel="text", kind="text", accept="Asia/Kolkata", group=LINUX, hint="Two entries in /etc describe the zone: a short text file and a link.", proof=("fs.stat", {"ref": f"{files}:/etc/localtime"}, ["entry", "link"]), equals="/usr/share/zoneinfo/Asia/Kolkata", why="The link /etc/localtime decides, and /etc/timezone says the same. This zone is five hours and thirty minutes ahead of UTC all year.")
    case.prove("zone in the text file", ("records.open", {"ref": f"{files}:/etc/timezone"}, ["rows", 0, "cells", "message"]), "Asia/Kolkata")
    case.task("203-unit", "The journal shows that a report of the tool trays is written every night at about 23:40. Which file in /etc decides when this job starts? Give its path.", panel="tree", kind="text", group=LINUX,
              accept=["/etc/systemd/system/tray-report.timer", "etc/systemd/system/tray-report.timer", "tray-report.timer", timer, "/etc/systemd/system/timers.target.wants/tray-report.timer", link],
              hint="Several entries mention a time near 23:40. Check the days on which each of them runs, and what it runs.", proof=("records.open", {"ref": timer, "query": '"OnCalendar"'}, ["rows", 0, "cells", "message"]), equals="OnCalendar=*-*-* 23:40:00", why="The timer starts the service with the same name every day at 23:40. The entry of pnair in /var/spool/cron also says 23:40, but only on Fridays, and it runs another program. The job of the booking pages runs at 23:45.")
    case.task("203-enabled", "When was this job enabled, in UTC?", panel="overview", kind="time", accept="2026-03-11T10:46:31Z", tolerance=1, group=LINUX, hint="Enabling a timer creates a link in the folder timers.target.wants. Take the time of the link itself, and look for a sudo record from the same second.", proof=("fs.stat", {"ref": link}, ["entry", "times", "modified", "iso"]), why="The link was made on 11 March at 10:46:31 UTC. The sudo record says 16:16:31 local time, which is the same moment. The unit files are two and a half minutes older: writing a unit and enabling it are two steps.")
    case.prove("sudo record at the same moment", ("records.open", {"ref": auth, "query": '"systemctl enable --now tray-report.timer"'}, ["rows", 0, "utc"]), local("03-11 16:16:31"))
    case.task("203-login", "Which line of auth.log shows with which key and from which address the account logged in before it enabled the job? Give its reference.", panel="records", kind="ref", accept=login_line, group=LINUX, hint="The sudo record names an account and a terminal. Look for the accepted login of this account whose session was still open at that time.", proof=("records.open", {"ref": auth, "query": 'event=login-accepted user=jsethi time:"Mar 11 16:"'}, ["rows", 0, "ref"]), why="The account jsethi logged in at 16:04:11 and its session ended at 16:52:27. Its earlier session of that day had ended at 11:38:05. The binary login records agree: they show jsethi on the terminal pts/1 from 10:34:11 UTC, and the sudo record names the same terminal. The account pnair was logged in at that time too, but on pts/0.")
    case.task("203-package", "The report needs the program jq. At what time did the package log record the installation of the package jq (the line with the word install), in UTC?", panel="records", kind="time", accept="2026-03-11T10:37:53Z", tolerance=1, group=LINUX, hint="The log of the package manager is /var/log/dpkg.log. It prints local time and names no zone.", proof=("records.open", {"ref": packages, "query": '"install jq:amd64"'}, ["rows", 0, "utc"]), why="The line says 16:07:53. Local time is 5 hours 30 minutes ahead of UTC, so this is 10:37:53 UTC. The history of apt names the account that asked for it: jsethi.")
    case.task("203-history", "The shell history of pnair stores times. When was the command systemctl list-timers --all typed there, in UTC?", panel="decode", kind="time", accept=iso(local("03-13 16:33:12")), tolerance=1, group=LINUX, hint="The line above the command begins with a number sign. The number counts seconds since 1 January 1970, UTC.", proof=("time.interpret", {"value": str(typed)}, ["label=Unix seconds", "iso"]), why="A number of this kind is UTC already, so the zone of the server is not added. The histories of jsethi and dkulkarni have no numbers: they give an order inside one session at best, and no time.")
    case.prove("number above the command", ("records.open", {"ref": history, "query": f'"{typed}"'}, ["rows", 0, "cells", "message"]), f"#{typed}")
    case.task("203-forged", "One entry of the journal calls itself sshd, but another program wrote it. Give the reference of this entry.", panel="records", kind="ref", accept=forged, group=LINUX, hint="Filter the journal for the identifier sshd. Then exclude the entries whose program is /usr/sbin/sshd.", proof=("records.open", {"ref": journal, "query": "SYSLOG_IDENTIFIER=sshd _EXE!=/usr/sbin/sshd"}, ["rows", 0, "ref"]), why="The program logger wrote it in a session of jsethi, and the shell history of jsethi has the command. In auth.log the same line looks almost real. Only the missing process id is unusual.")
    case.prove("only one entry of this kind", ("records.open", {"ref": journal, "query": "SYSLOG_IDENTIFIER=sshd _EXE!=/usr/sbin/sshd"}, ["matched"]), 1)
    case.action("203-clock", "Set the clock of the archive in the evidence register, with the offset that you found in /etc and the year of the copy.", panel="register", do=[{"type": "clock", "ref": files}], group=LINUX, hint="Offsets are written as +HH:MM. The clock matched the time service, so it was 0 seconds ahead.", why="From now on the workbench shows the text logs of the archive in UTC.")
    case.action("203-events", "Put three events on the case timeline: the login line, the sudo record that enabled the job, and the journal entry of its first start.", panel="timeline", do=[{"type": "event", "ref": login_line, "utc": login.start}, {"type": "event", "ref": sudo_line, "utc": local("03-11 16:16:31")}, {"type": "event", "ref": first_run, "utc": local(f"03-11 {RUNS['03-11']}")}], group=LINUX, hint="Open a row in the record table and press the star. The first start is the first entry that says Starting Report of the tool trays.", why="Login 10:34:11, enabling 10:46:31 and first start 18:10:27 UTC. The timer says 23:40:00, and the start came 27 seconds later: systemd may delay a timer by up to one minute.")

    # -- DF-211 --------------------------------------------------------------------------------
    rule = {"query": "event=login-failed", "groupBy": "ip", "count": 5, "windowSeconds": 300, "then": None}
    server_clock = {files: {"offsetMinutes": 330, "skewSeconds": 0, "year": 2026}}
    sequence = {"query": 'msg="login failed" login:d.kulkarni', "groupBy": None, "count": 3, "windowSeconds": 1800, "then": '"Accepted password for dkulkarni"'}
    case.exercise(LOGS, "One table from three logs",
        "Bring login events of the server, of a Windows computer and of a web application to one set of fields and to UTC. Then write one threshold rule and one sequence rule, count what they find, and mark the hours that one log does not cover.",
        expected="You read a time in milliseconds, name the field for the tried account in a Windows event, and add up failed logins from three sources with three spellings of one account. A rule raises several alarms, and you can give a harmless cause for most of them from the files of the server. One log is silent for hours, and another source covers this time.",
        reflection="Somebody tried the accounts of one person on three systems within twelve minutes, and then a login succeeded. This can be a person who tried to remember a password, or somebody else. The address belongs to the wireless network that many people use. Which record would separate the two explanations? The rule cannot answer this: it only shows where to look.",
        local=[
            case.command("shell", """jq -r 'select(.msg == "login failed") | [(.ts / 1000 | todate), .login, .client] | @tsv' evidence/EV-004/bookings.jsonl""", "Bring the failed logins of the booking pages to UTC, account and address. jq stops at a line that is not valid JSON and says where. Everything after that line is missing in the output.", tested="jq 1.7.1 on macOS"),
            case.command("shell", """jq -R -r 'fromjson? | select(.msg == "login failed") | [(.ts / 1000 | todate), .login, .client] | @tsv' evidence/EV-004/bookings.jsonl""", "The same search, but each line is read as text first and broken lines are skipped. Count them separately, because this command does not mention them.", tested="jq 1.7.1 on macOS"),
            case.command("shell", """jq -r 'select(.event.code == "4625") | [."@timestamp", .winlog.event_data.TargetUserName, .winlog.event_data.IpAddress] | @tsv' evidence/EV-003/cutter-pc-security.jsonl""", "Bring the failed Windows logins to the same three fields.", tested="jq 1.7.1 on macOS"),
            case.command("shell", "grep 'Failed password' lathe/var/log/auth.log | grep -v 'message repeated' | awk '{print $1, $2, substr($3, 1, 2), $(NF-3)}' | sort | uniq -c | sort -rn | head", "Count the lines for a rejected password by day, hour and address. Use the directory from the first exercise. A fixed hour is not the same as a sliding window of 300 seconds: compare the results.", tested="BSD grep 2.6.0 and awk 20200816 on macOS"),
            case.command("shell", "grep -c 'Mar 12 [12][0-9]:17:01 .*CRON.*opened' lathe/var/log/auth.log", "Count the hourly job of the server between 10:00 and 23:59 on 12 March. Fourteen would be complete.", tested="BSD grep 2.6.0 on macOS"),
        ])
    case.guide(*preserve, group=LOGS)
    case.guide("Write a coverage table", "For each source note the first and the last entry, the unit and the zone of its times. Look for hours without entries: the server has a job that runs every hour at minute 17.", "records", auth, group=LOGS)
    case.guide("Decide on one set of fields", "Use the same names for all sources, for example time in UTC, account, address, result and original line. Write down for each source where these values come from.", "records", security, group=LOGS)
    case.guide("Run a threshold rule", "Open auth.log as records and use the correlation rule: rows that match, group by address, at least five within 300 seconds. Read each alarm and look for its cause in /etc/hosts and in the lines around it.", "records", auth, group=LOGS)
    case.guide("Run a sequence rule over two sources", "Open the log of the booking pages, choose the journal as a further source, and add a second event that must follow. The two sources have different field names, so leave the grouping empty.", "records", booking, group=LOGS)
    case.task("211-time", "When did the booking pages record the first failed login of d.kulkarni@workshop.example, in UTC?", panel="records", kind="time", accept=iso(local("03-12 19:41:05")), tolerance=1, group=LOGS, hint="The field ts counts milliseconds since 1970 in UTC. A value with 13 digits is a typical sign for this unit.", proof=("records.open", {"ref": booking, "query": 'msg="login failed" login:d.kulkarni'}, ["rows", 0, "utc"]), why="The value is 1773324665318. Without the last three digits it is 14:11:05 UTC, or 19:41:05 on the clock of the workshop.")
    case.task("211-field", "Which field of a failed Windows login (event 4625) names the account that somebody tried to use?", panel="records", kind="text", accept=["TargetUserName", "winlog.event_data.TargetUserName", "event_data.TargetUserName"], group=LOGS, hint="These events have two fields with a user name. One of them is the part of the system that reported the login.", proof=("records.open", {"ref": security, "query": "event_id=4625"}, ["rows", -1, "cells", "winlog.event_data.TargetUserName"]), equals="DKulkarni", why="SubjectUserName is CUTTER-PC$, the computer itself. TargetUserName is the account that was tried. In one table both would be wrong under the same name.")
    case.task("211-total", "On the evening of 12 March somebody tried the accounts of D. Kulkarni in the booking pages, on the Windows computer and on the server. How many failed logins do the three systems record together?", panel="records", kind="number", accept=9, group=LOGS, hint="The account has a different spelling in each source. For the server choose a source that covers this evening.", proof=("records.open", {"ref": booking, "query": 'msg="login failed" login:d.kulkarni'}, ["matched"]), equals=4, why="Four in the booking pages (d.kulkarni@workshop.example), two on the Windows computer (DKulkarni) and three in the journal of the server (dkulkarni) make nine. auth.log has none of the three, because it was not written at that time.")
    case.prove("failed Windows logins of the account", ("records.open", {"ref": security, "query": "event_id=4625 TargetUserName=dkulkarni"}, ["matched"]), 2)
    case.prove("failed SSH logins of the account in the journal", ("records.open", {"ref": journal, "query": '"Failed password for dkulkarni"'}, ["matched"]), 3)
    case.prove("no failed SSH login of the account in auth.log on this evening", ("records.open", {"ref": auth, "query": '"Failed password for dkulkarni"'}, ["matched"]), 0)
    case.task("211-alarms", "Apply this rule to auth.log: at least five failed logins from the same address within 300 seconds. How many alarms does it raise?", panel="records", kind="number", accept=6, group=LOGS, hint="Failed logins have the value login-failed in the field event. Group by the field ip. The clock of the archive must be set, because rows without a known time are not counted.", proof=("records.correlate", {"refs": [auth], "rule": rule, "clocks": server_clock}, ["length"]), why="One alarm for 203.0.113.77, one for 10.20.4.20 and one per night for 10.20.4.15, on four nights.")
    case.task("211-harmless", "How many of these alarms have a harmless cause that the files of the server explain?", panel="records", kind="number", accept=5, group=LOGS, hint="Look up each address in /etc/hosts. For the alarm that comes back every night, look for the day on which it began and for an event on the day before.", proof=("records.correlate", {"refs": [auth], "rule": rule | {"query": "event=login-failed ip:10.20.4."}, "clocks": server_clock}, ["length"]), why="The address 10.20.4.20 is the gateway of the training room, where seven people of one course mistyped a password. The address 10.20.4.15 is the storage box. Its password was changed on 12 March, and it sent the old one on the next four nights. Only one alarm in six comes from an outside address that guesses passwords. A rule without such a check would keep people busy with five false alarms.")
    case.prove("nights of the storage box", ("records.correlate", {"refs": [auth], "rule": rule | {"query": f"event=login-failed ip={STORAGE}"}, "clocks": server_clock}, ["length"]), 4)
    case.prove("changed password", ("records.open", {"ref": auth, "query": '"password changed for backupro"'}, ["rows", 0, "utc"]), local("03-12 15:05:30"))
    case.task("211-gap", "auth.log has no entries for several hours on the evening of 12 March. When was its last entry before this gap written, in UTC?", panel="records", kind="time", accept=iso(local("03-12 18:42:16")), tolerance=1, group=LOGS, hint="Filter the log for the evening of this day and read the times. The entry itself says why the log stops.", proof=("records.open", {"ref": auth, "query": '"stop syslog.socket rsyslog.service"'}, ["rows", 0, "utc"]), why="At 13:12:16 UTC the account pnair stopped the service that writes auth.log. The log begins again at 16:37:52 UTC. The journal was running all the time, so an entry that is missing in auth.log is not an event that did not happen.")
    case.task("211-sequence", "Write a sequence rule: at least three failed logins of d.kulkarni in the booking pages, then an accepted password for dkulkarni in the journal, within 1800 seconds. Which journal entry completes the sequence? Give its reference.", panel="records", kind="ref", accept=silent_login, group=LOGS, hint="Start the rule in the log of the booking pages and choose the journal as a further source. For the second event search for the text of the message.", proof=("records.correlate", {"refs": [booking, journal], "rule": sequence, "clocks": {}}, [0, "followed", "ref"]), why="The login at 14:23:02 UTC came nine minutes and fifty-two seconds after the last failed login in the booking pages. auth.log does not have it. A rule that reads only auth.log would have been silent.")
    case.prove("one sequence", ("records.correlate", {"refs": [booking, journal], "rule": sequence, "clocks": {}}, ["length"]), 1)
    case.action("211-mark", "Mark the gap in the coverage on the case timeline. Use the sudo record of the command that stopped the log service, and the first entry of auth.log after the gap.", panel="timeline", do=[{"type": "event", "ref": before, "utc": local("03-12 18:42:16")}, {"type": "event", "ref": after, "utc": local("03-12 22:07:52")}], group=LOGS, hint="Two entries have the time 18:42:16. Choose the one with the text COMMAND. The first entry after the gap is from 22:07:52.", why="The gap is 3 hours, 25 minutes and 36 seconds long. State it in the report with its cause and with the source that fills it.")
    case.action("211-rule", "Run a correlation rule in the workbench, and write a note that says in plain words what it counts and which alarms were harmless.", panel="records", do=[{"type": "used", "ops": ["records.correlate"]}, {"type": "notes", "count": 1}], group=LOGS, hint="A rule needs a condition, a key for the groups, a number and a time window. All four belong in the note.", why="Another person can repeat a rule only if the note has all its parts.")

    # -- DF-410 --------------------------------------------------------------------------------
    offset = SAMPLE * RECORD
    repeated = sum("Failed password" in entry["MESSAGE"] and OUTSIDE in entry["MESSAGE"] for entry in entries)
    december = next(text for text in gzip_lines(contents["/var/log/auth.log.2.gz"].data) if text.startswith("Dec 29") and "for pnair" in text)
    assert repeated == 48 and broken == 97 and december
    seconds = struct.pack("<i", records[SAMPLE].micros // 1_000_000)
    case.exercise(TOOLS, "Check the reader before you trust it",
        "Read fixed-size login records from their bytes, find the damaged end of the file and describe it. Then compare what the programs show with an independent list, and test four edge cases in text logs.",
        expected="You divide the size of the file by the size of a record and get whole records and a rest. You read one time from four bytes and find the same value in the independent list. For the damaged record you report its offset, what can still be read and what is missing. In the text logs you find attempts that a count by lines misses, a line that a table leaves out, and a year that a log does not state.",
        reflection="The list of utmpdump comes from the same server and from the same file, only a minute earlier. It is independent of your reader, but not of the server. Which errors would both of them share? Think of a wrong clock, of a record that was removed before the collection, and of logins without a terminal, which this file never holds.",
        local=[
            case.command("python", f"""python3 -I -c 'import struct, sys; data = open(sys.argv[1], "rb").read(); print(divmod(len(data), 384)); print([(n, *struct.unpack_from("<h2xi", data, n * 384), struct.unpack_from("<i", data, n * 384 + 340)[0]) for n in range(len(data) // 384)][{SAMPLE}])' evidence/EV-005/wtmp""", "Count whole records and the rest, and print number, type, process id and seconds of one record. The numbers of the list begin at 0.", tested="Python 3.14.4 on macOS"),
            case.command("shell", f"xxd -s {COMPLETE * RECORD} evidence/EV-005/wtmp", "Show the bytes after the last whole record.", tested="xxd 2025-08-24 on macOS"),
            case.command("shell", "utmpdump evidence/EV-005/wtmp | diff - evidence/EV-006/utmpdump.txt", "Compare the copy with the list from the server. utmpdump is part of util-linux on Linux. macOS has no such program, and its command last cannot read this format."),
            case.command("shell", "gzip -dc lathe/var/log/auth.log.2.gz | wc -l", "Count the lines of the compressed log without unpacking it. On macOS the command zcat expects files with the ending .Z, so gzip -dc is safer.", tested="Apple gzip 479 on macOS"),
            case.command("shell", f"grep '{OUTSIDE}' lathe/var/log/auth.log | grep -c 'Failed password'; grep '{OUTSIDE}' evidence/EV-002/lathe-journal.jsonl | grep -c 'Failed password'", "Count the lines with a rejected password for one address in auth.log and in the journal. Explain why the numbers differ.", tested="BSD grep 2.6.0 on macOS"),
        ])
    case.guide(*preserve, group=TOOLS)
    case.guide("Calculate before you read", "Compare the size of the file wtmp with the size of one record. Write down the number of whole records, the rest and the offset at which the rest begins.", "overview", wtmp, group=TOOLS)
    case.guide("Read one record from its bytes", "In a record the type is at offset 0, the process id at 4, the line at 8, the short line name at 40, the user at 44, the host at 76 and the seconds at 340. Numbers are little-endian. Click a byte to see its value as a number and as a time.", "hex", wtmp, group=TOOLS)
    case.guide("Compare with the independent list", "Line 1 of the printed list belongs to record 0. Check the record that you read, then find the line that belongs to the damaged end.", "records", listing, group=TOOLS)
    case.guide("Test the text logs in the same way", "Look for messages that stand for several events, for numbers that are missing in the first column of a table, and for the month in which a log changes its year.", "records", auth, group=TOOLS)
    case.task("410-records", "One record has 384 bytes. How many complete records does the copy of wtmp hold?", panel="overview", kind="number", accept=COMPLETE, group=TOOLS, hint="Divide the size of the file by the size of a record. A rest means that the end of the file needs a closer look.", proof=("fs.stat", {"ref": wtmp}, ["size"]), equals=len(copy), why="20,480 divided by 384 is 53, and 128 bytes are left over. The printed list has 60 lines, so the copy also misses six records completely.")
    case.prove("lines of the independent list", ("records.open", {"ref": listing}, ["total"]), 60)
    case.task("410-offset", "At which offset does the incomplete record begin? Give the decimal number or the hexadecimal one.", panel="hex", kind="text", accept=[str(COMPLETE * RECORD), f"{COMPLETE * RECORD:,}", f"0x{COMPLETE * RECORD:x}", f"0x{COMPLETE * RECORD:X}"], group=TOOLS, hint="Multiply the number of complete records by the size of a record, and check that a record begins there.", proof=("fs.read", {"ref": wtmp, "offset": COMPLETE * RECORD, "length": 8}, ["rows", 0, "hex"]), equals=[f"{byte:02x}" for byte in copy[COMPLETE * RECORD:][:8]], why="53 times 384 is 20,352, or 0x4F80. The first bytes are 07 00, the type of a login. A report on a damaged record names this offset, the raw bytes and the problem.")
    case.task("410-time", f"Read the record that begins at offset {offset:,} from its bytes. Which time does it hold, in UTC?", panel="hex", kind="time", accept=iso(dt.datetime.fromtimestamp(records[SAMPLE].micros // 1_000_000, UTC)), tolerance=1, group=TOOLS, hint="The seconds are a 32-bit number at offset 340 inside the record. The lowest byte comes first.", proof=("fs.read", {"ref": wtmp, "offset": offset + 340, "length": 4}, ["rows", 0, "hex"]), equals=[f"{byte:02x}" for byte in seconds], why=f"The four bytes at offset {offset + 340:,} are {seconds.hex(' ')}, which is {records[SAMPLE].micros // 1_000_000} as a little-endian number. Line {SAMPLE + 1} of the printed list has the same time.")
    case.task("410-expected", "The incomplete record has lost its time. Which time does the independent list give for this record, in UTC?", panel="records", kind="time", accept=iso(login_time := mark["03-13 10:14:05"].start), tolerance=1, group=TOOLS, hint="Read what is left of the record: type, process id, line and user. Then look for the line of the list with the same values.", proof=("records.open", {"ref": listing}, ["rows", f"id=L{COMPLETE + 1}", "cells", "message"]), equals=printed[COMPLETE], why="The rest of the record still shows a login of jsethi on pts/0 with its process id. Line 54 of the list has the same values and the time 04:44:05 UTC. The time comes from the list and not from the copy, and a report must say so.")
    case.prove("user name in the incomplete record", ("fs.read", {"ref": wtmp, "offset": COMPLETE * RECORD + 44, "length": 6}, ["rows", 0, "hex"]), [f"{byte:02x}" for byte in b"jsethi"])
    case.task("410-repeated", f"On 12 March the address {OUTSIDE} tried passwords on the server. How many attempts were rejected in all?", panel="records", kind="number", accept=repeated, group=TOOLS, hint="auth.log joins equal messages: one line can stand for several attempts. Add them up, and use the journal as a second count.", proof=("records.open", {"ref": journal, "query": f'"Failed password" "{OUTSIDE}"'}, ["matched"]), why="auth.log has eight lines with a rejected password and eight lines that say message repeated 5 times. That makes 8 + 40 = 48. The journal has 48 single entries. The workbench gives the field event only to the first kind of line, so a count by this field shows 8.")
    case.prove("rows of the parser in auth.log", ("records.open", {"ref": auth, "query": f"event=login-failed ip={OUTSIDE}"}, ["matched"]), 8)
    case.prove("joined messages in auth.log", ("records.open", {"ref": auth, "query": f'"message repeated 5 times" "{OUTSIDE}"'}, ["matched"]), 8)
    case.task("410-broken", "One line of the log of the booking pages is not in the table of the workbench. Which line number is it?", panel="records", kind="number", accept=broken, group=TOOLS, hint="The rows keep the line numbers of the file. Look for a number that is missing, then read this line as text.", proof=("records.open", {"ref": booking, "limit": 500}, ["rows", broken - 1, "id"]), equals=f"L{broken + 1}", why="Line 97 begins with an unfinished entry, and the next entry follows on the same line. The program was killed while it wrote. The line is not valid JSON, so the table leaves out both parts, and one of them is the restart of the application.")
    case.prove("row before the broken line", ("records.open", {"ref": booking, "limit": 500}, ["rows", broken - 2, "id"]), f"L{broken - 1}")
    case.prove("one line fewer than the file has", ("records.open", {"ref": booking}, ["total"]), len(booked) - 1)
    case.task("410-year", "The lines of auth.log.2.gz have no year. In which year was its login of pnair on 29 December written?", panel="overview", kind="number", accept=2025, group=TOOLS, hint="The archive stores the time of the last change of each file. Compare it with the last line of this log.", proof=("fs.stat", {"ref": older}, ["entry", "times", "modified", "iso"]), equals=iso(contents["/var/log/auth.log.2.gz"].time), why="The file was last changed on 17 January 2026, and its last line is from 17 January. The lines of December are older, so they belong to 2025. The workbench uses one year for the whole archive, and with 2026 it would place these lines nine months after the collection.")
    case.prove("login on 29 December", ("records.open", {"ref": f"{older}:/auth.log.2", "query": '"Dec 29" "Accepted publickey for pnair"'}, ["rows", 0, "raw"]), december)
    case.action("410-bytes", "Read the bytes of the incomplete record in the hex view, and mark the line of the printed list that belongs to it as relevant evidence.", panel="hex", do=[{"type": "used", "ops": ["fs.read"], "ref": wtmp}, {"type": "bookmark", "ref": f"{listing}#L{COMPLETE + 1}"}], group=TOOLS, hint="Go to the offset that you calculated. The line in the list is found by its number, because both begin with the same record.", why="The two items belong together: the copy shows the damage, and the list shows the expected value.")

    case.reflect(
        limitations=["The logs and settings name accounts, keys and addresses. They do not name a person.", "The archive is a selection. Files that were not copied, such as wtmp.1 and the web pages, may hold more.", "The journal export covers 39 hours. Events outside this time can only be found in the text logs.", "wtmp has only logins with a terminal. File transfers and the nightly copy job are not in it."],
        alternatives=["The failed logins of D. Kulkarni may be a forgotten password or an attempt by somebody else.", "The report job may have been agreed by word of mouth.", "The log service may have been stopped for work on the disk, as the commands that follow in the history suggest, or to hide something. The journal shows what happened in between."],
        lesson="A quiet log is not a quiet server. Read the settings before the times, count with two methods, and name the record that a program did not show.")
    return case


def gzip_lines(data: bytes) -> list[str]:
    return gzip.decompress(data).decode().splitlines()
