"""INV-102 The Suspicious Login (beginner mission): loud password guessing, one quiet login with an old key, a slow clock.

The public keys consist of fixed pseudo-random bytes. Nobody has private keys for them. Message texts follow
OpenSSH 8.4 (auth.c, packet.c), Linux-PAM 1.4 (pam_unix), systemd-logind 247 and sudo 1.9, as Debian 11 writes them.
"""

from __future__ import annotations

import base64
import csv
import datetime as dt
import hashlib
import io
import struct

from ..lib.case import Case
from ..lib.clock import at, iso, later, syslog, zone


# -- helpers for Linux logs (also used by lab_linux.py and midnight_job.py) --------------------------
def pick(low: int, high: int, *words: object) -> int:
    """A repeatable number from ``low`` to ``high`` that depends only on the words."""
    return low + int(hashlib.sha256(":".join(map(str, words)).encode()).hexdigest()[:12], 16) % (high - low + 1)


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


def only(lines: list[str], *words: str) -> str:
    """The row id of the one line that contains all words."""
    found = [number for number, text in enumerate(lines, 1) if all(word in text for word in words)]
    assert len(found) == 1, (words, found[:5])
    return f"L{found[0]}"


class SystemLog:
    """Log lines of one Linux host in true UTC. Process ids are given out at the end, in the order of the start times."""

    def __init__(self, seed: str, first_pid: int, logind: int):
        self.seed, self.first_pid, self.logind = seed, first_pid, logind
        self.starts: list[dt.datetime] = []
        self.lines: list[tuple] = []

    def process(self, start: dt.datetime) -> int:
        self.starts.append(start)
        return len(self.starts) - 1

    def add(self, moment: dt.datetime, program: str, text: str, process: int | None = None, pid: int | None = None):
        self.lines.append((moment, len(self.lines), program, process, pid, text))

    def rows(self) -> list[tuple[dt.datetime, str, int | None, str]]:
        pids, number, last = {}, self.first_pid, None
        for handle in sorted(range(len(self.starts)), key=lambda item: (self.starts[item], item)):
            idle = 0 if last is None else int((self.starts[handle] - last).total_seconds())
            number += 1 + pick(0, 2, self.seed, handle) + idle // 45
            pids[handle], last = number, self.starts[handle]
        return [(moment, program, pids.get(process, pid), text) for moment, _, program, process, pid, text in sorted(self.lines, key=lambda item: item[:2])]

    def syslog(self, host: str, tz: dt.tzinfo, skew: int = 0) -> list[str]:
        """Lines as rsyslog's traditional format prints them, with the clock of the host ``skew`` seconds ahead."""
        return [f"{syslog(later(moment, seconds=skew), tz)} {host} {program}{'' if pid is None else f'[{pid}]'}: {text}" for moment, program, pid, text in self.rows()]

    # -- what the programs write -------------------------------------------------------------------
    def cron(self, moment: dt.datetime, user: str = "root", uid: int = 0, seconds: int = 0, command: str = ""):
        job = self.process(moment)
        self.add(moment, "CRON", f"pam_unix(cron:session): session opened for user {user}(uid={uid}) by (uid=0)", job)
        if command:
            self.add(moment, "CRON", f"({user}) CMD ({command})", job)
        self.add(later(moment, seconds=seconds), "CRON", f"pam_unix(cron:session): session closed for user {user}", job)

    def guesses(self, start: dt.datetime, address: str, user: str, tries: int, *, known: bool):
        """One connection that tries passwords and gives up, or is cut off after the sixth one."""
        server, port, clock = self.process(start), pick(32768, 60999, self.seed, address, start), 1
        name, preamble = (user, f"authenticating user {user}") if known else (f"invalid user {user}", f"invalid user {user}")
        about = f"logname= uid=0 euid=0 tty=ssh ruser= rhost={address} " + (f" user={user}" if known else "")
        say = lambda text: self.add(later(start, seconds=clock), "sshd", text, server)  # noqa: E731
        if not known:
            self.add(start, "sshd", f"Invalid user {user} from {address} port {port}", server)
        for number in range(tries):
            if not known:
                say("pam_unix(sshd:auth): check pass; user unknown")
            if number == 0:
                say(f"pam_unix(sshd:auth): authentication failure; {about}")
            clock += 2
            say(f"Failed password for {name} from {address} port {port} ssh2")
            clock += pick(0, 2, self.seed, start, number) if number < tries - 1 else 0
        if tries == 6:
            say(f"error: maximum authentication attempts exceeded for {name} from {address} port {port} ssh2 [preauth]")
            say(f"Disconnecting {preamble} {address} port {port}: Too many authentication failures [preauth]")
        else:
            say(f"Received disconnect from {address} port {port}:11: Bye Bye [preauth]")
            say(f"Disconnected from {preamble} {address} port {port} [preauth]")
        if tries > 1:
            say(f"PAM {tries - 1} more authentication failure{'s' if tries > 2 else ''}; {about}")
        if tries > 3:
            say(f"PAM service(sshd) ignoring max retries; {tries} > 3")

    def session(self, start: dt.datetime, end: dt.datetime | None, user: str, uid: int, address: str, number: int, *, key: tuple[str, str] | None = None, typos: int = 0, first: bool = True) -> int:
        """One SSH login and its end. ``typos`` are wrong passwords of the same connection before the right one."""
        server, port = self.process(later(start, seconds=-1 - 5 * typos)), pick(49152, 65535, self.seed, address, start)
        for typo in range(typos):
            moment = later(start, seconds=-5 * (typos - typo))
            if typo == 0:
                self.add(later(moment, seconds=-2), "sshd", f"pam_unix(sshd:auth): authentication failure; logname= uid=0 euid=0 tty=ssh ruser= rhost={address}  user={user}", server)
            self.add(moment, "sshd", f"Failed password for {user} from {address} port {port} ssh2", server)
        how = f"publickey for {user} from {address} port {port} ssh2: {key[0]} {fingerprint(public_key(*key))}" if key else f"password for {user} from {address} port {port} ssh2"
        self.add(start, "sshd", f"Accepted {how}", server)
        self.add(start, "sshd", f"pam_unix(sshd:session): session opened for user {user}(uid={uid}) by (uid=0)", server)
        self.add(start, "systemd-logind", f"New session {number} of user {user}.", pid=self.logind)
        if first:
            self.add(start, "systemd", f"pam_unix(systemd-user:session): session opened for user {user}(uid={uid}) by (uid=0)")
        if end:
            child = self.process(later(start, seconds=1))
            self.add(end, "sshd", f"Received disconnect from {address} port {port}:11: disconnected by user", child)
            self.add(end, "sshd", f"Disconnected from user {user} {address} port {port}", child)
            self.add(end, "sshd", f"pam_unix(sshd:session): session closed for user {user}", server)
            self.add(end, "systemd-logind", f"Session {number} logged out. Waiting for processes to exit.", pid=self.logind)
            self.add(end, "systemd-logind", f"Removed session {number}.", pid=self.logind)
        return port

    def sudo(self, moment: dt.datetime, user: str, uid: int, command: str, *, cwd: str = "", tty: str = "pts/0", seconds: int | None = 0):
        """One sudo command that runs as root. ``seconds=None`` leaves its session open."""
        self.add(moment, "sudo", f"{user:>8} : TTY={tty} ; PWD={cwd or f'/home/{user}'} ; USER=root ; COMMAND={command}")
        self.add(moment, "sudo", f"pam_unix(sudo:session): session opened for user root(uid=0) by {user}(uid={uid})")
        if seconds is not None:
            self.add(later(moment, seconds=seconds), "sudo", "pam_unix(sudo:session): session closed for user root")


# -- the case ----------------------------------------------------------------------------------------
WITA = zone("+08:00")
SLOW = 240  # seconds that the server clock is behind
CLINIC, SERVER = "192.0.2.45", "files01"
ROOT_GUESSER, NAME_GUESSER, SHORT_GUESSER = "203.0.113.9", "198.51.100.211", "203.0.113.201"
ACCOUNTS = [("itsupport", 1000, "IT support"), ("dewi", 1001, "Dewi Arsal"), ("rahmat", 1002, "Rahmat Toding"), ("maya", 1003, "Maya Lumban"), ("tanri", 1004, "Tanri Basso"), ("nightsync", 1005, "Scanner copy job")]
KEYS = {"old": ("RSA", "maya@lt-07"), "maya": ("ED25519", "maya@lt-12"), "tanri": ("ED25519", "tanri@lt-04"), "nightsync": ("ED25519", "nightsync@sc-01"), "itsupport": ("ED25519", "itsupport@ruru-it")}
NAMES = """admin administrator user user1 test test1 testuser guest info oracle postgres mysql mongodb redis elastic hadoop spark kafka jenkins gitlab git svn nagios zabbix grafana tomcat nginx apache www web webadmin
webmaster ftp ftpuser ftptest sftp upload scan scanner printer office reception clinic doctor nurse student teacher support helpdesk service operator manager sales shop demo deploy docker ubuntu debian centos pi vagrant ansible ec2-user
azureuser steam minecraft teamspeak ts3 plex media camera nas qnap synology kasir toko adi agus ahmad andi anton ayu bagus bambang bayu budi citra dedi dian eka endang fajar fitri hadi hendra indah iwan joko kartika made nina nur
putra putri ratna rina rini rizki sari siti slamet sri tono tri wahyu wati yanti yudi""".split()


def server_log() -> list[str]:
    """/var/log/auth.log from the weekly rotation on Sunday to the copy on Tuesday morning. All times here are true times."""
    log = SystemLog("files01", 418_220, 487)
    local = lambda text: at(f"2026-06-{text}", WITA)  # noqa: E731
    uid = {name: number for name, number, _ in ACCOUNTS}

    # Cron starts by the clock of the server: hourly at minute 17, daily at 06:25.
    moment = at("2026-06-07 00:17:01", WITA)
    while moment < at("2026-06-09 10:00:00", WITA):
        log.cron(later(moment, seconds=SLOW))
        moment = later(moment, hours=1)
    for day in ("07", "08", "09"):
        log.cron(later(at(f"2026-06-{day} 06:25:01", WITA), seconds=SLOW), seconds=3)
    log.cron(later(at("2026-06-07 06:47:01", WITA), seconds=SLOW), seconds=1)

    # Ordinary logins. Everything from the clinic and its VPN arrives with one public address.
    number = 611
    for start, end, user, key, typos in [
        ("07 22:00:04", "07 22:00:51", "nightsync", "nightsync", 0),
        ("08 07:43:12", "08 12:01:40", "dewi", None, 0), ("08 07:46:40", "08 12:04:09", "rahmat", None, 1), ("08 07:52:31", "08 11:58:02", "maya", "maya", 0), ("08 08:20:15", "08 11:47:33", "tanri", "tanri", 0),
        ("08 12:58:47", "08 16:31:20", "dewi", None, 0), ("08 13:02:10", "08 18:44:51", "rahmat", None, 0), ("08 13:04:36", "08 17:02:13", "maya", "maya", 0), ("08 14:10:05", "08 17:51:28", "tanri", "tanri", 0),
        ("08 18:14:22", "08 18:45:30", "itsupport", "itsupport", 0), ("08 20:12:08", "08 21:00:55", "maya", "maya", 0), ("08 22:00:05", "08 22:01:12", "nightsync", "nightsync", 0),
        ("09 02:21:40", "09 02:40:12", "maya", "old", 0),
        ("09 07:41:58", None, "rahmat", None, 0), ("09 07:53:15", None, "dewi", None, 0), ("09 07:58:49", None, "maya", "maya", 0), ("09 10:01:02", None, "itsupport", "itsupport", 0),
    ]:
        log.session(local(start), local(end) if end else None, user, uid[user], CLINIC, number, key=KEYS[key] if key else None, typos=typos)
        number += 1
    log.sudo(local("08 18:21:07"), "itsupport", 1000, "/usr/bin/tail -n 40 /var/log/backup.log")
    for clock, command in [("10:07:31", "/usr/bin/ssh-keygen -lf /home/maya/.ssh/authorized_keys"), ("10:07:58", "/usr/bin/ls -l --time-style=long-iso /home/maya/.ssh/authorized_keys"), ("10:08:20", "/usr/bin/ssh-keygen -lf /home/tanri/.ssh/authorized_keys"), ("10:08:41", "/usr/bin/ssh-keygen -lf /home/nightsync/.ssh/authorized_keys"), ("10:09:10", "/usr/bin/ls /home/dewi/.ssh /home/rahmat/.ssh")]:
        log.sudo(local(f"09 {clock}"), "itsupport", 1000, command)
    log.sudo(local("09 10:12:03"), "itsupport", 1000, "/usr/bin/cp -p /var/log/auth.log /home/itsupport/export/", seconds=None)

    # Background noise of any server on the internet.
    for index, (start, address, user, tries) in enumerate([
        ("07 01:12:09", "198.51.100.14", "root", 1), ("07 03:40:55", "203.0.113.55", "admin", 1), ("07 05:02:31", "198.51.100.169", "root", 3), ("07 08:26:14", "203.0.113.118", "test", 1), ("07 11:51:40", "198.51.100.14", "root", 1), ("07 14:33:27", "203.0.113.240", "ubuntu", 2),
        ("07 16:05:12", "198.51.100.87", "root", 1), ("07 19:47:03", "203.0.113.55", "oracle", 1), ("07 21:18:36", "198.51.100.169", "root", 3), ("07 23:59:20", "198.51.100.14", "root", 1), ("08 02:44:18", "203.0.113.118", "admin", 1), ("08 04:15:50", "198.51.100.87", "root", 1),
        ("08 06:39:07", "203.0.113.240", "pi", 2), ("08 09:22:44", "198.51.100.14", "root", 1), ("08 11:08:29", "198.51.100.169", "root", 3), ("08 14:57:11", "203.0.113.55", "user", 1), ("08 17:20:38", "198.51.100.87", "root", 1), ("08 20:41:02", "203.0.113.118", "git", 1),
    ]):
        log.guesses(local(start), address, user, tries, known=user == "root")
        if index % 5 == 2:
            probe = log.process(local(start) + dt.timedelta(minutes=41))
            port = pick(32768, 60999, "probe", index)
            log.add(later(local(start), minutes=41), "sshd", "error: kex_exchange_identification: Connection closed by remote host", probe)
            log.add(later(local(start), minutes=41), "sshd", f"Connection closed by 203.0.113.55 port {port}", probe)

    # The wave of Monday night: two sources that try only root, and one that tries a list of names, each once.
    moment = local("08 22:46:10")
    for index in range(256):
        log.guesses(moment, ROOT_GUESSER, "root", 6, known=True)
        moment = later(moment, seconds=pick(80, 104, "root", index))
    moment = local("08 23:20:33")
    for index in range(88):
        log.guesses(moment, SHORT_GUESSER, "root", 3, known=True)
        moment = later(moment, seconds=pick(160, 205, "short", index))
    names = sorted(NAMES, key=lambda name: pick(0, 10**9, "order", name))
    names.insert(len(names) - 3, "dewi")
    first, last = local("08 22:58:20"), local("09 07:44:23")
    step = (last - first).total_seconds() / names.index("dewi")
    for index, name in enumerate(names):
        shift = 0 if name == "dewi" else pick(-60, 60, "names", index)
        log.guesses(later(first, seconds=int(step * index) + shift), NAME_GUESSER, name, 1, known=name == "dewi")
    return log.syslog(SERVER, WITA, -SLOW)


def table(head: str, rows: list[tuple]) -> bytes:
    buffer = io.StringIO()
    writer = csv.writer(buffer, lineterminator="\n")
    writer.writerow(head.split(","))
    writer.writerows(rows)
    return buffer.getvalue().encode()


def vpn_sessions() -> list[tuple]:
    """The gateway's session list: (UTC, event, profile, address of the client, number of the session)."""
    rows, session = [], 2204
    for profile, address, start, end in [
        ("itsupport", "203.0.113.30", "06-01 02:10:44", "06-01 03:02:15"), ("lt-04", "198.51.100.62", "06-01 14:20:09", "06-01 14:51:37"), ("lt-12", "198.51.100.118", "06-02 12:33:18", "06-02 13:10:02"), ("lt-04", "198.51.100.62", "06-03 11:02:51", "06-03 11:40:26"),
        ("itsupport", "203.0.113.30", "06-04 06:30:12", "06-04 07:05:48"), ("lt-12", "198.51.100.118", "06-04 12:05:39", "06-04 12:48:11"), ("lt-04", "198.51.100.62", "06-05 15:44:03", "06-05 16:09:30"), ("lt-12", "198.51.100.118", "06-07 09:15:27", "06-07 09:31:50"),
        ("itsupport", "203.0.113.30", "06-08 10:12:40", "06-08 10:47:12"), ("lt-12", "198.51.100.118", "06-08 12:10:21", "06-08 13:02:47"), ("lt-04", "198.51.100.62", "06-08 17:02:11", "06-08 18:19:30"), ("lt-07", "203.0.113.172", "06-08 18:20:05", "06-08 18:41:52"),
        ("itsupport", "203.0.113.30", "06-09 01:58:20", ""),
    ]:
        rows.append((iso(at(f"2026-{start}")), "connected", profile, address, session))
        if end:
            rows.append((iso(at(f"2026-{end}")), "disconnected", profile, address, session))
        session += 1
    rows += [(iso(at(f"2026-{moment}")), "refused", "", address, "") for moment, address in [("06-03 21:17:40", "203.0.113.55"), ("06-06 04:52:06", "198.51.100.87"), ("06-08 23:31:19", "203.0.113.55")]]
    return sorted(rows)


def build() -> Case:
    case = Case(
        "suspicious-login", code="INV-102", kind="mission", level="beginner", title="The Suspicious Login", minutes=50,
        summary="Two thousand failed logins in one night, and one that worked. Find the login that matters, place it in time, and say how far the evidence reaches.",
        organization="Sandeq Family Clinic (fictional)", role="You are the examiner on call. The owner of the clinic has authorised you in writing to examine the items listed here, and nothing else.",
        scenario=[
            "On Tuesday 9 June 2026 at 08:20 local time the owner of the Sandeq Family Clinic opens the nightly report of the file server. It counts about two thousand failed logins since Monday evening. It also lists one successful login in the middle of the night, when the building was locked.",
            "The file server is a rented Linux machine called files01 at a hosting company. It keeps scanned letters and appointment lists. The staff reach it over SSH, from the clinic and from home.",
            "Ilham Ruru from the clinic's IT support firm changed nothing on the server, copied its login log and wrote down how the network is built. You receive the login log, the session list of the VPN gateway, the duty roster, the output of read-only checks on the server and the network note. The owner asks whether the password guessing succeeded, and what the login in the night was.",
        ],
        tools=["shell", "python"], domains=["foundations"],
    )
    log, vpn = server_log(), vpn_sessions()
    old, new = fingerprint(public_key(*KEYS["old"])), fingerprint(public_key(*KEYS["maya"]))
    assert len(log) < 4900, len(log)

    roster = table("shift_start,shift_end,account,name,duty,place", [
        ("2026-06-08 07:30", "2026-06-08 16:30", "dewi", "Dewi Arsal", "reception", "clinic"), ("2026-06-08 07:30", "2026-06-08 19:00", "rahmat", "Rahmat Toding", "office", "clinic"),
        ("2026-06-08 07:45", "2026-06-08 17:15", "maya", "Maya Lumban", "nurse", "clinic"), ("2026-06-08 08:00", "2026-06-08 18:00", "tanri", "Tanri Basso", "doctor", "clinic"),
        ("2026-06-08 19:00", "2026-06-09 07:00", "tanri", "Tanri Basso", "doctor on call", "home"),
        ("2026-06-09 07:30", "2026-06-09 16:30", "dewi", "Dewi Arsal", "reception", "clinic"), ("2026-06-09 07:30", "2026-06-09 19:00", "rahmat", "Rahmat Toding", "office", "clinic"),
        ("2026-06-09 07:45", "2026-06-09 17:15", "maya", "Maya Lumban", "nurse", "clinic"), ("2026-06-09 08:00", "2026-06-09 18:00", "", "Salma Wero", "doctor", "clinic"),
    ])
    keys = "\n".join([key_line(*KEYS["old"]), key_line(*KEYS["maya"])]) + "\n"
    prompt = f"itsupport@{SERVER}:~$ "
    listed = lambda name: f"{2048 if KEYS[name][0] == 'RSA' else 256} {fingerprint(public_key(*KEYS[name]))} {KEYS[name][1]} ({KEYS[name][0]})"  # noqa: E731
    checks = [
        "files01: read-only checks on Tuesday 9 June 2026", "Every command follows the dollar sign. Its output is on the next lines.", "",
        f"{prompt}cat /etc/debian_version", "11.11",
        f"{prompt}timedatectl", "               Local time: Tue 2026-06-09 10:02:20 WITA", "           Universal time: Tue 2026-06-09 02:02:20 UTC", "                 RTC time: Tue 2026-06-09 02:02:21", "                Time zone: Asia/Makassar (WITA, +0800)", "System clock synchronized: no", "              NTP service: inactive", "          RTC in local TZ: no",
        f"{prompt}getent passwd root {' '.join(name for name, _, _ in ACCOUNTS)}", "root:x:0:0:root:/root:/bin/bash", *[f"{name}:x:{number}:{number}:{person},,,:/home/{name}:/bin/bash" for name, number, person in ACCOUNTS],
        f"{prompt}sudo ssh-keygen -lf /home/maya/.ssh/authorized_keys", listed("old"), listed("maya"),
        f"{prompt}sudo ls -l --time-style=long-iso /home/maya/.ssh/authorized_keys", f"-rw------- 1 maya maya {len(keys)} 2026-04-14 10:52 /home/maya/.ssh/authorized_keys",
        f"{prompt}sudo ssh-keygen -lf /home/tanri/.ssh/authorized_keys", listed("tanri"),
        f"{prompt}sudo ssh-keygen -lf /home/nightsync/.ssh/authorized_keys", listed("nightsync"),
        f"{prompt}sudo ls /home/dewi/.ssh /home/rahmat/.ssh", "ls: cannot access '/home/dewi/.ssh': No such file or directory", "ls: cannot access '/home/rahmat/.ssh': No such file or directory",
        f"{prompt}ssh-keygen -lf ~/.ssh/authorized_keys", listed("itsupport"),
        f"{prompt}grep -v '^#' /etc/ssh/sshd_config | grep .", "Include /etc/ssh/sshd_config.d/*.conf", "PermitRootLogin prohibit-password", "ChallengeResponseAuthentication no", "UsePAM yes", "X11Forwarding yes", "PrintMotd no", "AcceptEnv LANG LC_*", "Subsystem\tsftp\t/usr/lib/openssh/sftp-server",
    ]
    note = [
        "Sandeq Family Clinic: network note for the investigation", "Ilham Ruru, IT support, Tuesday 9 June 2026", "",
        "THE WAY TO THE FILE SERVER",
        "files01 stands at a hosting company. It accepts SSH on port 22 from the whole internet.",
        f"The clinic has one public address, {CLINIC}. All computers in the building share it.",
        "The VPN ends at the router in the clinic. VPN users go on to files01 through the same router.",
        f"So files01 sees {CLINIC} for people in the building and for VPN users.",
        "The doctor on call needs the VPN for the appointment system, which runs in the building.", "",
        "DEVICES",
        "PC-01  reception desk, no VPN profile",
        "PC-02  office, no VPN profile",
        "SC-01  scanner, copies the scans of the day to files01 at 22:00 (account nightsync), no VPN profile",
        "LT-04  laptop of Tanri Basso, VPN profile lt-04",
        "LT-07  laptop of Maya Lumban until 14 April 2026, VPN profile lt-07. It was to be wiped and given away. Nobody has checked yet where it is.",
        "LT-12  laptop of Maya Lumban since 14 April 2026, VPN profile lt-12",
        "IT support connects from its own office with the VPN profile itsupport.", "",
        "CLOCKS",
        "The VPN gateway sets its clock from an internet time service and writes UTC. Checked on 9 June: no difference.",
        "files01 has no working time service. I compared its clock with the gateway twice, both times converted to local time (WITA, UTC+08:00):",
        "Monday 8 June    gateway 18:30:00    files01 18:26:00",
        "Tuesday 9 June   gateway 10:05:00    files01 10:01:00", "",
        "The building was locked from 19:10 on Monday to 07:25 on Tuesday, according to the caretaker.",
    ]

    # -- evidence ------------------------------------------------------------------------------
    by, taken = "Ilham Ruru, IT support", lambda clock: at(f"2026-06-09 {clock}", WITA)
    server = case.evidence("auth.log", ("\n".join(log) + "\n").encode(), type="authentication-log", description="Login log of the file server from Sunday 7 June to Tuesday 9 June 2026.", source="files01, /var/log/auth.log", device="files01", method="File copy over SSH", tool="cp and scp", acquired=taken("10:12:03"), by=by, notes="The server prints local time without a year and without a zone. Nothing was corrected before or after the copy. Older logs were not copied.")
    sessions = case.evidence("vpn-sessions.csv", table("time,event,profile,client_address,session", vpn), type="vpn-log", description="Session list of the clinic's VPN gateway from 1 June to 9 June 2026.", source="VPN gateway, session list", device="GW-01", method="Export from the web interface", tool="Export function of the gateway", acquired=taken("10:20:00"), by=by, notes="Times are UTC. The gateway records the profile that was used. It does not record the device or the person.")
    duty = case.evidence("duty-roster.csv", roster, type="business-record", description="Duty roster for Monday 8 June and Tuesday 9 June 2026.", source="Office of the clinic, planning table", device="PC-02", method="File export", tool="Spreadsheet program", acquired=taken("10:26:00"), by=by, notes="Times are local time. The roster is a plan. It does not record who was present.")
    server_checks = case.evidence("server-checks.txt", ("\n".join(checks) + "\n").encode(), type="command-output", description="Output of read-only commands on the file server: version, time settings, accounts and authorised keys.", source="files01, terminal session of IT support", device="files01", method="Terminal output saved as text", tool="OpenSSH client", acquired=taken("10:16:00"), by=by, notes="The commands read files and settings only. The list shows fingerprints and comments, not the keys themselves.")
    network = case.evidence("network-note.txt", ("\n".join(note) + "\n").encode(), type="technical-note", description="Note about the network, the devices and the clocks.", source="IT support", device="none", method="Written for this investigation", tool="Text editor", acquired=taken("10:41:00"), by=by, notes="The part about devices comes from the inventory of IT support and was not checked in the building.")
    case.clock(server, 480, skew=-SLOW, year=2026, note="The log prints the local time of the server (Asia/Makassar, WITA, UTC+08:00) without a year. EV-005 records two comparisons of this clock with the VPN gateway.")
    for ref, clock in ((server, "10:12:03"), (server_checks, "10:16:00"), (sessions, "10:20:00"), (duty, "10:26:00"), (network, "10:41:00")):
        case.handover(taken(clock), "collected", ref, by, purpose="Preserve before anything on the server is changed")

    # -- places in the evidence ----------------------------------------------------------------
    login = f"{server}#{only(log, 'Accepted', old)}"
    login_port = log[int(login.split("#L")[1]) - 1].split(" port ")[1].split(" ")[0]
    logout = f"{server}#{only(log, 'Disconnected from user maya', f'port {login_port}')}"
    guess, normal = f"{server}#{only(log, 'Failed password for dewi')}", f"{server}#{only(log, 'Jun  9', 'Accepted password for dewi')}"
    wave = f"{server}#L{next(n for n, text in enumerate(log, 1) if 'Failed password' in text and f'from {ROOT_GUESSER} ' in text)}"
    row = lambda profile, event, day="2026-06-08": f"{sessions}#L{next(n for n, item in enumerate(vpn, 2) if item[2] == profile and item[1] == event and item[0].startswith(day))}"  # noqa: E731
    vpn_open, vpn_close, call_open, call_close = row("lt-07", "connected"), row("lt-07", "disconnected"), row("lt-04", "connected"), row("lt-04", "disconnected")
    key_old, key_new = f"{server_checks}#{only(checks, old)}", f"{server_checks}#{only(checks, new)}"
    address_note, vpn_note = f"{network}#{only(note, 'one public address')}", f"{network}#{only(note, 'So files01 sees')}"
    clock_monday, clock_tuesday = f"{network}#{only(note, 'Monday 8 June    gateway')}", f"{network}#{only(note, 'Tuesday 9 June   gateway')}"
    laptop, on_call = f"{network}#{only(note, 'LT-07')}", f"{duty}#L6"
    failed = sum("Failed password" in text for text in log)
    accepted = sum("Accepted " in text for text in log)

    # -- questions and tasks -------------------------------------------------------------------
    case.question("Did the password guessing succeed?", "What was the successful login in the night, and when did it happen in UTC?", "Which way did this login take to the server?", "Does the evidence show who was at the keyboard?")
    case.task("t-failed", "How many lines of the login log contain the words Failed password?", panel="records", kind="number", accept=failed, hint="Filter the login log for these words. Write them in quotation marks. The number of matching rows is the answer.", proof=("records.open", {"ref": server, "query": '"Failed password"'}, ["matched"]), why="Each line is one rejected password. One connection can cause several lines, and other programs add lines of their own, so count one message and name it.")
    case.task("t-source", "Which address sent the most rejected passwords?", panel="records", kind="text", accept=ROOT_GUESSER, hint="Keep the filter for rejected passwords and count the values of the field with the address.", proof=("records.count", {"ref": server, "field": "ip", "query": "event=login-failed"}, [0, "value"]), why="This address tried only the account root, six times in each connection.")
    case.task("t-outside", "How many successful logins in the login log came from an address other than 192.0.2.45?", panel="records", kind="number", accept=0, hint="Filter for the accepted logins and count their addresses. Then prove that the search works: the same filter without the condition for the address must find something.", proof=("records.open", {"ref": server, "query": f"event=login-accepted ip!={CLINIC}"}, ["matched"]), why=f"All {accepted} accepted logins came from the public address of the clinic. None came from an address that guessed passwords.")
    case.prove("control search for the zero", ("records.open", {"ref": server, "query": "event=login-accepted"}, ["matched"]), accepted)
    case.task("t-night", "Which line of the login log records the successful login between midnight and 05:00 on Tuesday 9 June? Give its reference.", panel="records", kind="ref", accept=login, hint="List the accepted logins and read their times. The log prints local time. Open the row to see its reference.", proof=("records.open", {"ref": server, "query": f'event=login-accepted "{old}"'}, ["rows", 0, "ref"]), why="It is the only accepted login between the copy job at 22:00 and the first login of the morning.")
    case.task("t-key", "Which comment does the key of this login have in the list of authorised keys?", panel="records", kind="text", accept="maya@lt-07", hint="The login line ends with a fingerprint. Search for the same fingerprint in the output of the server checks.", proof=("records.open", {"ref": server_checks, "query": f'"{old}"'}, ["rows", 0, "cells", "message"]), equals=listed("old"), why="The account maya has two authorised keys. This one was made for the laptop that was replaced in April. A comment is only a label that anyone can write.")
    case.task("t-time", "When did this login happen in UTC, by the clock of the VPN gateway?", panel="timeline", kind="time", accept="2026-06-08T18:21:40Z", tolerance=2, hint="First find out how far the server clock was wrong, and in which direction. A slow clock shows a time that is too early. Then go from local time to UTC.", proof=("records.open", {"ref": server, "query": f'event=login-accepted "{old}"'}, ["rows", 0, "utc"]), why="The log prints 02:17:40. The server clock was four minutes slow, so the login happened at 02:21:40 WITA. Eight hours earlier is 18:21:40 UTC on 8 June.")
    case.prove("printed time of the night login", ("records.open", {"ref": server, "query": f'event=login-accepted "{old}"'}, ["rows", 0, "cells", "time"]), "Jun  9 02:17:40")
    case.prove("clock check on Tuesday", ("records.open", {"ref": network, "query": '"gateway 10:05:00"'}, ["rows", 0, "cells", "message"]), note[int(clock_tuesday.split("#L")[1]) - 1])
    case.task("t-vpn", "Which VPN profile was connected at that moment?", panel="records", kind="text", accept="lt-07", hint="Compare the corrected time with the start and the end of each VPN session. The session list is in UTC.", proof=("records.open", {"ref": sessions, "query": 'event=connected time:"2026-06-08T18:2"'}, ["rows", 0, "cells", "profile"]), why="The profile lt-07 connected at 18:20:05 UTC and disconnected at 18:41:52 UTC. The session of lt-04 had ended at 18:19:30 UTC.")
    case.prove("end of the VPN session with lt-07", ("records.open", {"ref": sessions, "query": "event=disconnected profile=lt-07"}, ["rows", 0, "utc"]), at("2026-06-08 18:41:52"))
    case.prove("end of the VPN session of the doctor on call", ("records.open", {"ref": sessions, "query": "event=disconnected profile=lt-04"}, ["rows", -1, "utc"]), at("2026-06-08 18:19:30"))
    case.task("t-morning", "On Tuesday morning a password for dewi was rejected, and minutes later a login of dewi succeeded. From which address came the successful one?", panel="records", kind="text", accept=CLINIC, hint="Filter for the account dewi and compare the addresses of the two lines.", proof=("records.open", {"ref": server, "query": "event=login-accepted user=dewi"}, ["rows", -1, "cells", "ip"]), why=f"The rejected password came from {NAME_GUESSER}, which tried many names once. The successful login came from the clinic at the start of the shift.")
    case.prove("address of the rejected password for dewi", ("records.open", {"ref": server, "query": "event=login-failed user=dewi"}, ["rows", 0, "cells", "ip"]), NAME_GUESSER)
    case.task("t-files", "What does the login log record about files that were opened or copied in the night session?", panel="records", kind="choice", accept="nothing", options=[("names", "The names of the files that were copied"), ("volume", "The number of bytes that were copied, but no names"), ("nothing", "Nothing: it records the start and the end of the session"), ("proof", "That no file was opened")], hint="Read every line between the login and its end that belongs to this session.", proof=("records.open", {"ref": server, "query": f'"port {login_port}"'}, ["matched"]), equals=3, why="The log has the login, the session messages and the disconnect. A silent log does not show that nothing was copied: this program was never asked to record files.")

    # -- claims --------------------------------------------------------------------------------
    case.claim("c-key", "The login in the night used a key that belongs to a laptop which was replaced in April. No password was used.", "confirmed", [login, key_old, laptop], why="The login line says publickey and prints a fingerprint. The list of authorised keys has the same fingerprint with the comment maya@lt-07, and the device list says that LT-07 was replaced on 14 April 2026.")
    case.claim("c-guessed", "The password guessing succeeded in the end: first a password for dewi was rejected, and a few minutes later dewi was logged in.", "contradicted", [guess, normal, address_note], why="The two lines have different addresses. The rejected password came from the address that tried a list of names. The login came from the clinic when the shift had started. No address that guessed passwords has an accepted login.")
    case.claim("c-oncall", "The login in the night was made during the VPN session of the doctor on call.", "contradicted", [login, call_close, clock_monday, clock_tuesday], why="The printed time 02:17:40 seems to fit this session. The server clock was four minutes slow on Monday evening and on Tuesday morning, so the login happened at 18:21:40 UTC. The session of the doctor on call had ended at 18:19:30 UTC.")
    case.claim("c-building", "The address 192.0.2.45 proves that the login was made from inside the building.", "contradicted", [login, vpn_note, vpn_open], why="The server sees this address for the building and for every VPN user. A VPN session was open at the time of the login, so the address cannot separate the two.")
    case.claim("c-profile", "The login reached the server through the VPN profile lt-07.", "supported", [login, vpn_open, vpn_close], why="The VPN session began 95 seconds before the login and ended 100 seconds after its end, and no other profile was connected. The server log does not name a VPN profile, so this rests on the times.")
    case.claim("c-person", "Maya Lumban logged in to the server in the night.", "inconclusive", [login, key_old, laptop], why="The evidence names an account, a key and a VPN profile. All three were stored on a laptop whose place is unknown, and all three can be copied. Nothing here shows a person.")
    case.claim("c-copied", "Letters of patients were copied in the night session.", "inconclusive", [login, logout], why="The session lasted 18 minutes and 32 seconds. The log records its start and its end, but no files. Copying is possible and not shown.")

    # -- key evidence and reference timeline ---------------------------------------------------
    case.key(login, "The accepted login in the night", "It shows the account, the method, the address and the fingerprint of the key.")
    case.key(key_old, "The key in the list of authorised keys", "It connects the fingerprint with the comment maya@lt-07.")
    case.key(vpn_open, "VPN session of the profile lt-07", "It is the only VPN session that is open at the corrected time.", also=[vpn_close])
    case.key(clock_tuesday, "Clock comparison of the server", "Without it the login falls into the wrong VPN session.", also=[clock_monday])
    case.key(vpn_note, "One address for the building and the VPN", "It explains why the address alone does not show the place.", also=[address_note])
    case.acceptable(guess, normal, wave, logout, call_open, call_close, key_new, laptop, on_call, clock_monday, address_note, vpn_close, f"{server_checks}#{only(checks, 'Time zone')}", f"{server_checks}#{only(checks, 'clock synchronized')}", f"{server_checks}#{only(checks, 'authorized_keys', '-rw')}",
                    f"{network}#{only(note, 'VPN ends at')}", f"{network}#{only(note, 'LT-12')}", f"{network}#{only(note, 'has no working time service')}", f"{network}#{only(note, 'The building was locked')}")
    case.event(wave, later(at("2026-06-08 22:46:10", WITA), seconds=3), "The password guessing for root begins")
    case.event(call_close, at("2026-06-08 18:19:30"), "VPN session of the doctor on call ends")
    case.event(vpn_open, at("2026-06-08 18:20:05"), "VPN profile lt-07 connects")
    case.event(login, at("2026-06-08 18:21:40"), "Login of maya with the key of LT-07")
    case.event(logout, at("2026-06-08 18:40:12"), "The night session ends")
    case.event(vpn_close, at("2026-06-08 18:41:52"), "VPN profile lt-07 disconnects")
    case.event(guess, at("2026-06-08 23:44:26"), "One guessed password for dewi is rejected")
    case.event(normal, at("2026-06-08 23:53:15"), "Dewi's account logs in from the clinic")
    case.procedure("Rejected logins counted by a field", ["records.count"], server)
    case.procedure("Accepted logins listed", ["records.open"], server)
    case.procedure("VPN sessions examined", ["records.open"], sessions)
    case.procedure("List of authorised keys read", ["records.open", "fs.text"], server_checks)
    case.procedure("Network note read", ["records.open", "fs.text"], network)
    case.procedure("Sources merged on one timeline", ["timeline.collect"])

    case.objective("Count the rejected logins and find their sources", ["t-failed", "t-source"])
    case.objective("Test whether the guessing succeeded", ["t-outside", "t-morning", "c-guessed"])
    case.objective("Identify the login in the night and its key", ["t-night", "t-key", "c-key"])
    case.objective("Place the login in UTC and compare it with the VPN sessions", ["t-time", "t-vpn", "c-oncall", "c-profile"])
    case.objective("Separate address, account and person", ["c-building", "c-person", "t-files", "c-copied"])
    case.guide("Preserve first", "Verify the SHA-256 of all five items against the acquisition record. Then make working copies and use only these.", "register")
    case.guide("Write down the clocks", "For each source note the time zone, the year and the known clock error, and where you read it. Set the clock of the login log only after that.", "register", server)
    case.guide("Count before you read", "Count the rejected logins by address and by account. Then list the accepted logins, which are few.", "records", server)
    case.guide("Follow the one login", "Read every part of its line: account, method, address and fingerprint. Look for the same values in the other items.", "records", server_checks)
    case.guide("Compare the times in UTC", "Put the login and the VPN sessions on one timeline. Check which session was open.", "timeline")
    case.guide("Decide what the evidence allows", "For each statement ask what the log names: an address, an account, a key or a person.", "notes")
    case.hint("Many rejected logins are loud but simple: count them by address and move on to the accepted ones.", "A key has a fingerprint. Two places that show the same fingerprint mean the same key.", "Compare two clocks before you compare two logs. Write down which clock you trust and why.")
    case.reflect(
        limitations=["The log names accounts, addresses and keys. It does not name a person.", "The server clock was compared twice, 15 hours and 35 minutes apart. That it was four minutes slow in between is a well supported assumption, not a measurement.", "The login log does not record files. Whether letters were read or copied stays open.", "The VPN gateway records the profile and not the device. A profile and a key can be copied to another computer."],
        alternatives=["Maya Lumban may have used the old laptop at home, for example because the new one was at the clinic.", "Somebody else may have the laptop now, because it was to be given away.", "Somebody may have copied the key and the VPN profile before or after the laptop was replaced."],
        lesson="Two thousand loud failures were harmless, and one quiet success mattered. Four minutes of clock error would have pointed to the wrong VPN session and to the wrong colleague.",
        explanation=f"Three addresses guessed passwords in the night, and none of them has an accepted login. The one login of the night came at 18:21:40 UTC on 8 June (02:21:40 WITA; the server printed 02:17:40 because its clock was four minutes slow). It used the account maya and the old key of the laptop LT-07, which was replaced on 14 April 2026. The VPN profile lt-07 was connected from 18:20:05 to 18:41:52 UTC, from an address that appears nowhere else. The key and the profile were never removed. Where the laptop is and who used it is a question for people and for the device itself. Next steps are to remove the old key and the profile, to look for LT-07 and to ask the internet provider of {vpn[int(vpn_open.split('#L')[1]) - 2][3]} through the proper legal way.")
    return case
