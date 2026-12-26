"""DF-203 Linux Forensics."""

from ..dsl import artifact, case_note, challenge, course, flow, lesson, q, timeline, tree

COURSE = course(
    "DF-203",
    summary="Examine a Linux system from its journal, authentication logs, sudo records, scheduled jobs and shell history. Bring all of them to one clock, and say why a history file proves so little about time and order.",
    objectives=[
        "Read an offline systemd journal and separate trusted fields from text that a program supplied.",
        "Follow one login from the SSH server through its session to a sudo command.",
        "Find persistence in cron tables, systemd units, drop-in files and timers.",
        "Convert the time formats of different Linux logs to UTC and mark the ambiguous ones.",
        "Explain why shell history is weak evidence of time, order and success.",
    ],
    lessons=[
        lesson(
            "The journal and the text logs",
            [
                "On most distributions the service systemd-journald collects messages from the kernel, from services and from programs that use the classic syslog interface. It writes binary files into /var/log/journal/ below a folder with the machine ID, or into /run/log/journal/ in memory. The setting Storage= in journald.conf decides. Since systemd 259 the default is persistent, unless the distribution has built in another value. Older versions used auto, which wrote to disk only if the folder /var/log/journal existed. Without that folder the whole journal was gone after a restart. The files system.journal and user-1001.journal are active, names with an @ belong to archived files, and a ~ at the end marks a file that was not closed cleanly. By default the journal may use up to 10% of the file system, with a cap of 4 GB. Then the oldest archived files are removed.",
                "An entry is a set of fields. Names with one leading underscore are trusted fields. The journal service adds them itself, and the sending program cannot change them: _PID, _UID, _COMM, _EXE, _SYSTEMD_UNIT and _BOOT_ID are examples. MESSAGE, PRIORITY and SYSLOG_IDENTIFIER come from the sender. A user can therefore write a message with the identifier sshd, but the fields _UID and _EXE still show who sent it and with which program. Always compare the two groups when a message matters. Use the option --output=json or --output=verbose, because the normal short view leaves out _UID and _EXE.",
                "The journal stores its own clock data. __REALTIME_TIMESTAMP is the time at which the service received the entry, in microseconds since 1 January 1970 UTC. _SOURCE_REALTIME_TIMESTAMP, if present, is the earliest trusted time of the message and usually lies a little before it. __MONOTONIC_TIMESTAMP counts from the start of the system and is useful only together with _BOOT_ID. To read a mounted copy, call journalctl with --directory and the path of the journal folder. Add --utc, because the program otherwise shows times in the zone of your own computer. The option --list-boots lists the boot periods with their first and last message, and --verify checks the internal consistency of the files. It checks authenticity only if the files were sealed and you supply the verification key.",
                "Text logs come from a syslog service such as rsyslog, which sorts messages by facility. The Debian family writes the facilities auth and authpriv to /var/log/auth.log, and the Red Hat family writes authpriv to /var/log/secure. New installations of Debian 12 and later have no rsyslog by default, so the auth log is missing and its messages are only in the journal. The time format differs as well. The classic form is Mar 7 04:12:09, without year and without time zone. The rsyslog of Debian 12 writes a full date with microseconds and the offset from UTC. Debian rotates these files every week and keeps four old ones, which limits the text logs to about five weeks.",
            ],
            example="""The same event on dome-02 (Debian 12 with rsyslog), local time zone +01:00

/var/log/auth.log
2026-03-07T04:12:09.318442+01:00 dome-02 sshd[24117]: Accepted password for rkovac ...

journalctl --directory=/mnt/ev/var/log/journal --utc --output=json   (four fields of one entry)
__REALTIME_TIMESTAMP   1772853129318501
_EXE                   /usr/sbin/sshd
_SYSTEMD_UNIT          ssh.service
SYSLOG_IDENTIFIER      sshd

1772853129.318501 s  =  2026-03-07 03:12:09.318501 UTC  =  04:12:09 at +01:00
The trusted field _EXE confirms that the SSH server itself sent the message.""",
            pitfall="Do not forget the option --directory or --file when you examine a copy. Without it, journalctl reads the journal of the computer on which it runs, and your report would describe your own analysis machine. Check the host name in the first lines of the output.",
            check=q("A journal entry says: Accepted password for admin. Its SYSLOG_IDENTIFIER is sshd, but _EXE is /usr/bin/logger and _UID is 1001. How do you read this entry?",
                    "A process of user ID 1001 wrote this text under the name sshd",
                    ["The SSH server accepted a login of the user with the ID 1001", "The journal file is damaged, and two of its entries were mixed up", "The SSH server was replaced by the program logger on this system"],
                    "The identifier and the message come from the sender and can say anything. _EXE and _UID are added by the journal service. The program logger is a normal tool that writes a message into the log. The entry is no record of a login, but it raises the question who wrote it and why.", 1),
            diagram=tree("Where Linux keeps its logs", "A tree of log locations: the journal below var log journal or in memory below run log journal, the text logs auth.log and secure, the login files wtmp and btmp, and the package logs of dpkg and apt.",
                         [("/var/log", [("journal/<machine-id>", ["system.journal", "user-1001.journal"]), "auth.log (Debian family)", "secure (Red Hat family)", "wtmp, btmp, lastlog", "dpkg.log, apt/history.log"]), ("/run/log/journal", ["lost at shutdown"])]),
        ),
        lesson(
            "Logins, sessions and sudo",
            [
                "The SSH server writes a line with Accepted or Failed, followed by the method, the account, the source address, the port and ssh2. At its default level INFO it does this for successful logins and failed passwords. An unknown account causes a separate line that begins with Invalid user, and in a Failed line the words invalid user stand before its name. A refused key of an existing account gets a Failed line only at the level VERBOSE. At INFO, a message like Connection closed by authenticating user can be its only trace. If a key was used, the line ends with its type and fingerprint, which you can compare with the file authorized_keys of the account. Since OpenSSH 9.8 a part of these messages carries the program name sshd-session instead of sshd. A search pattern from an older case can therefore return nothing on a new system. Accepted means that the authentication succeeded from this address. It does not describe what the session did.",
                "The next records frame the session. The PAM module pam_unix writes session opened for user and later session closed for user. The words in brackets name the service: pam_unix(sshd:session) belongs to a remote login, pam_unix(cron:session) to a scheduled job and pam_unix(sudo:session) to a sudo call. The service systemd-logind adds New session with a number. The process ID in square brackets connects the lines of one connection. Read it together with the time, because process IDs are used again. The time between opened and closed is the length of the session, not the length of somebody's work.",
                "A sudo record names four things: the terminal (TTY), the working directory (PWD), the target user (USER) and the command (COMMAND). The name before the first field is the account that called sudo. Refused calls are recorded too, with a reason such as user NOT in sudoers or 3 incorrect password attempts. The manual states an important limit: by default sudo logs only the command that it starts itself. After sudo -i or sudo su, the record shows only the start of the shell or of su, and all later commands are missing. Ubuntu 25.10 and later use a new implementation, sudo-rs, by default. Look at a few of its lines before you search with a pattern that was written for the older program.",
                "Three binary files complete the picture. /var/log/wtmp holds logins, logouts and starts of the system, /var/log/btmp failed attempts, and /var/log/lastlog the latest login of each user ID. The command last with --file reads a copy of wtmp. For SSH, wtmp normally lists only sessions with a terminal. A single command or a file copy over SSH appears in the auth log but not in wtmp. Debian 13 no longer ships the commands last, lastb and lastlog. Their replacements, wtmpdb and lastlog2, use SQLite databases, so check which files exist before you write that a system recorded no logins.",
            ],
            example="""One session on dome-02, from auth.log, converted to UTC (7 March 2026)

03:12:09  sshd[24117]  Accepted password for rkovac from 198.51.100.23 port 50514 ssh2
03:12:09  sshd[24117]  pam_unix(sshd:session): session opened for user rkovac(uid=1001) by (uid=0)
03:14:51  sudo         rkovac : TTY=pts/0 ; PWD=/home/rkovac ; USER=root ;
                       COMMAND=/usr/bin/systemctl enable --now stats.timer
03:20:37  sshd[24117]  pam_unix(sshd:session): session closed for user rkovac

Supported:  in a session of 8 min 28 s, the account rkovac started systemctl as root through sudo.
Open:       who typed the password, and what the session did without sudo.""",
            pitfall="Do not read a failed attempt followed by an accepted one as an attack that succeeded. People mistype passwords every day. Look at the number of attempts, the accounts, the source address and the earlier logins of the same account before you interpret the pair.",
            check=q("The auth log shows Accepted publickey for the account backup at 01:05 UTC. The command last, used on the copy of wtmp from the same system, lists no such session. Which explanation should you test first?",
                    "The connection copied files or ran a command without a terminal",
                    ["The wtmp file was edited in order to hide the login of the account", "The key was refused in the end, so that no session could be opened", "The clocks that were used for the two files differ by several hours"],
                    "The SSH server records a login in wtmp only for sessions with a terminal. File copies and single commands have none. Manipulation is possible, but this simple reason comes first. Check the journal for the same connection and its commands.", 2),
            diagram=flow("One remote login in the logs", "The order of records for one remote login: the authentication line of sshd, the opened session from pam_unix, the session number from systemd-logind, the sudo record and the closed session.",
                         [("sshd", "Accepted or Failed, method, address"), ("pam_unix", "session opened, user and uid"), ("systemd-logind", "New session with a number"), ("sudo", "TTY, PWD, USER, COMMAND"), ("pam_unix", "session closed")]),
        ),
        lesson(
            "Scheduled jobs, services and packages",
            [
                "Cron reads its tables from several places. /etc/crontab and the files in /etc/cron.d have a user column before the command. The scripts in /etc/cron.hourly, cron.daily, cron.weekly and cron.monthly need no table at all. Every user can have a table of their own, named after the account, in /var/spool/cron/crontabs on Debian or in /var/spool/cron on the Red Hat family. The first five columns are minute, hour, day of the month, month and weekday, in local time. When a job starts, cron logs the account, the word CMD and the command. This record shows that cron started the command. It does not show whether the command did what its name promises.",
                "Systemd looks for unit files in a fixed order. Files of the administrator in /etc/systemd/system win over runtime files in /run/systemd/system, and those win over files of packages in /usr/lib/systemd/system. A changed service can therefore hide in two places: a unit with the same name below /etc, or a small file in a drop-in folder such as nginx.service.d, which replaces single settings. The line ExecStart= names the program and User= the account. Enabling a unit creates a symbolic link in a folder like multi-user.target.wants. The times of that link are a good sign of when the unit was enabled. User units exist as well, in ~/.config/systemd/user.",
                "Timers are the systemd form of a scheduled job. A file NAME.timer starts NAME.service, unless the setting Unit= names another unit. OnCalendar= gives calendar times in local time by default, and OnBootSec= a delay after the start of the system. Two settings explain differences between plan and log. AccuracySec= has a default of one minute, so a job for 02:30:00 may start at 02:30:40. Persistent=true stores the time of the last run on disk and starts a missed job after the next boot. The stored time is the time of the file stamp-NAME.timer in /var/lib/systemd/timers. The journal of the service, selected with --unit, shows the real starts.",
                "The package manager tells you which files belong to the distribution. On Debian and Ubuntu, /var/log/dpkg.log lists every installation, upgrade and removal, and /var/log/apt/history.log adds the command line and, after a call through sudo, the user who requested it. The Red Hat family offers dnf history. The command dpkg -S with a path, or rpm -qf, names the package that owns a file. A program in ExecStart= that no package owns is a reason to look closer. It is no proof of malware, because administrators install their own scripts in the same way. The question for your report is who placed the file there, when, and whether a change request explains it.",
            ],
            example="""/etc/systemd/system/stats.timer, excerpt /etc/systemd/system/stats.service, excerpt
[Timer]                                  [Service]
OnCalendar=*-*-* 02:30:00                User=rkovac
Persistent=true                          ExecStart=/opt/stats/collect.sh

Link       timers.target.wants/stats.timer        created   2026-03-07 03:14:51 UTC
Stamp      stamp-stats.timer                      modified  2026-03-12 01:30:08 UTC
Journal    stats.service started                            2026-03-12 01:30:08 UTC
Package    dpkg -S finds no owner for collect.sh

Reading:   daily job, 02:30 local time = 01:30 UTC, enabled in the session of rkovac on 7 March.
           The start 8 seconds late is within the default accuracy of one minute.""",
            pitfall="Do not stop at the crontab of root. A complete search covers the system table, cron.d, the script folders, the tables of all users, system units, user units, timers and drop-in files. List the places you checked, including those that were empty.",
            check=q("The packaged unit /usr/lib/systemd/system/backup.service is unchanged. The journal shows that backup.service starts another program than this file names. Where do you look next?",
                    "In /etc/systemd/system, for a unit of this name and for drop-in files",
                    ["In /var/spool/cron, for a table that changes the settings of the unit", "In the package log, for an upgrade that replaced the old program", "In /run/log/journal, for an older entry with the right program name"],
                    "Units and drop-in files below /etc have priority over the packaged file and leave it untouched. Cron does not change units. The journal takes the program path from the kernel into a trusted field, so it is more reliable than the packaged file here.", 3),
            diagram=tree("Places that start programs on their own", "A tree of persistence locations: cron with the system table, cron.d, script folders and user tables, and systemd with units of administrator and packages, drop-in files, timers and user units.",
                         [("cron", ["/etc/crontab and /etc/cron.d", "/etc/cron.daily and similar folders", "/var/spool/cron, one table per user"]), ("systemd", ["/etc/systemd/system", "/usr/lib/systemd/system", "NAME.service.d, drop-in files", "NAME.timer with NAME.service", "~/.config/systemd/user"])]),
        ),
        lesson(
            "Shell history and the right clock",
            [
                "Bash keeps the commands of a session in memory and writes them to ~/.bash_history when the shell exits. By default it keeps the last 500 commands, and many distributions set a higher number in the start files of the shell. The file contains no times, unless the variable HISTTIMEFORMAT was set. Then a line such as #1772853400 stands before each command, with seconds since 1970 in UTC. The variable HISTCONTROL can leave out commands that begin with a space, or repeated ones. The Z shell has its own options. EXTENDED_HISTORY stores the start time and the duration, and INC_APPEND_HISTORY writes each command at once. Look at the configuration files of the shell before you decide what a history file can contain.",
                "Shell history is weak evidence of time and order. Two terminals of one user write their commands when they close, so a block that was typed first can stand last. A shell that ends through the signal KILL or a power failure writes nothing. Scripts and commands sent over SSH do not appear, and a root shell normally writes to the history of root and not to that of the user. The owner can edit or delete the file at any time. The modified time of the file shows the last write, not the time of the last command. A line in the file supports one statement: a shell of this account saved this command at some time. Whether it ran without an error is a question for other sources.",
                "Each Linux source has its own clock notation. The journal, wtmp and bash history count from 1970 in UTC. Cron tables, dpkg.log and the classic syslog form use local time and do not name the zone. First find the zone of the examined system. The symbolic link /etc/localtime points into /usr/share/zoneinfo, and the end of its target is the name, for example Europe/Zagreb. Then find out if the clock was right. Compare it at the time of the acquisition with a trusted source, and look in the journal for messages of the time service about corrections. Write zone, offset and clock error at the top of your notes.",
                "Summer time creates a special trap. In the night of 25 October 2026 the clocks in Zagreb went back from 03:00 to 02:00, and the local hour from 02:00 to 03:00 happened twice. A classic syslog line with 02:30 can then stand for two different moments. The journal can decide, because it counts in UTC and has a monotonic value for each boot. In spring one local hour is missing, and the cron of Debian runs the skipped jobs soon after the change. Convert every time to UTC, keep the original next to it, and mark a value as ambiguous if you cannot decide. DF-210 Timeline Reconstruction continues with this method.",
            ],
            example="""Four records from the night of 25 October 2026, time zone Europe/Zagreb

Source             Stored value                              UTC
journal            __REALTIME_TIMESTAMP=1792888200000000     00:30:00, the first 02:30 (+02:00)
.bash_history      #1792891800                               01:30:00, the second 02:30 (+01:00)
classic auth.log   Oct 25 02:30:00                           00:30:00 or 01:30:00, ambiguous
dpkg.log           2026-10-25 02:30:00                       00:30:00 or 01:30:00, ambiguous

Rule:  a local time without an offset stays ambiguous until a neighbouring record decides it.""",
            pitfall="Do not mount a Linux image and list its files without checking the zone. Tools on your analysis machine show the times of the image in your own zone. If the image comes from Zagreb and your machine is set to Tokyo, every value looks eight hours later in winter.",
            check=q("The file /root/.bash_history ends with the line rm -r /srv/data. There are no time lines in it. The file was last modified on 12 March, 17:40 UTC. What can you state?",
                    "A root shell saved this command at the latest on 12 March, 17:40 UTC",
                    ["The folder /srv/data was deleted on 12 March at 17:40 UTC by the user root", "It was the last command that anybody typed as root on this Linux system", "The command failed, because a successful deletion does not stay in the history"],
                    "The modified time shows when the file was last written, normally at the end of a shell. The command was typed at some time before that. The order can be mixed when several shells were open, and success or failure is not recorded. Check the file system and the journal.", 4),
            diagram=timeline("The hour that happens twice", "A timeline in UTC for 25 October 2026 in Zagreb: at 00:00 UTC the local clock shows 02:00 for the first time, at 01:00 UTC it goes back to 02:00, and at 02:00 UTC it reaches 03:00.",
                             [("00:00 UTC", "local 02:00 at +02:00, first pass begins", "data"), ("00:30 UTC", "local 02:30, first time", "warn"), ("01:00 UTC", "clocks go back from 03:00 to 02:00", "key"), ("01:30 UTC", "local 02:30, second time, +01:00", "warn"), ("02:00 UTC", "local 03:00, times are unique again", "data")]),
        ),
    ],
    artifacts=[
        artifact("systemd journal", "/var/log/journal/<machine-id>/*.journal or /run/log/journal in memory", "Messages of kernel and services with trusted fields for process, user, unit and boot, in UTC.", "Can be lost at shutdown when it is kept in memory. Limited by size. The message text comes from the sender."),
        artifact("Authentication log", "/var/log/auth.log (Debian family), /var/log/secure (Red Hat family)", "SSH logins, PAM sessions and sudo calls with account, source address and command.", "Missing without a syslog service, as on new Debian 12 systems. The classic time format has no year and no zone."),
        artifact("Login files", "/var/log/wtmp, /var/log/btmp, /var/log/lastlog", "Sessions with a terminal, failed attempts and system starts, stored as binary records.", "Commands without a terminal are missing. Newer systems use wtmpdb and lastlog2 instead."),
        artifact("Cron tables", "/etc/crontab, /etc/cron.d, /etc/cron.daily, /var/spool/cron", "Which command should run, when and as which user.", "A table is a plan. The run itself is only in the log, and the times are local times."),
        artifact("systemd units and timers", "/etc/systemd/system, /usr/lib/systemd/system, ~/.config/systemd/user", "Programs that start at boot or by a schedule, with account and path. Links show when a unit was enabled.", "Drop-in files can change a unit without touching its main file. Times of files can be set by programs."),
        artifact("Package logs", "/var/log/dpkg.log, /var/log/apt/history.log, dnf history", "When software was installed or removed, and by which command.", "Files that were copied by hand do not appear. dpkg.log uses local time without an offset."),
        artifact("Shell history", "~/.bash_history, ~/.zsh_history and the same files of root", "Commands that a shell of this account saved.", "Often without times, written when the shell exits, easy to edit, and silent about success."),
    ],
    note=case_note(
        "Debian's report on four compromised servers",
        "In November 2003 the Debian project found that four of its servers had been broken into, and it published a report with a timeline in UTC. Administrators noticed kernel errors on one machine and first thought of a hardware problem. Then a second machine showed the same errors. At about the same time a tool that monitors files reported that /sbin/init had been replaced and that the times of a folder below /usr/lib/locale had changed. The cause was a root-kit that could hide processes and files on the running system. The team created images of the disks and stored them on another machine for the analysis. The analysis gave exact times for the moment when /sbin/init was overwritten. The report also states that some times in its own timeline are estimates, because the messages of the team contained no exact times.",
        "A running system can hide what a disk image shows. Compare with data from outside the machine, and mark estimated times in your own timeline as estimates.",
        ("Debian Investigation Report after Server Compromises (2003)", "https://chronicles.debian.org/www/News/2003/20031202"),
    ),
    challenge=challenge(
        "Work on the challenge case of this course without the guide. Start with the clocks: find the time zone of the system and the notation of every log, and write a small conversion table. Then list all places that can start a program on their own, and only after that search for the event that you were asked about.",
        ["The time zone, the offset and the notation of each source are written down before the first conclusion.", "All cron tables, units, timers and drop-in files are listed, including the empty places.", "Each logged start of a job is connected with the file that caused it.", "Statements from shell history are supported by a second source or marked as weak.", "The report separates the account that configured a job from the account under which it ran."],
    ),
    practice=[
        q("At 14:02 the auth log contains a sudo record with USER=root and COMMAND=/bin/bash for the account ines. The session of ines ends at 14:31. No other sudo record lies between the two. What do you know about the time in between?",
          "A root shell was started, and its own commands were not logged by sudo",
          ["The account ines did nothing else as root in these 29 minutes", "The account ines ran one command as root, which lasted for 29 minutes", "The log was cut, and the commands of the root shell were removed from it"],
          "By default sudo logs only the command that it starts, here a shell. What was typed in that shell is missing in this log. Look at the history of root, at the audit log if the audit service was running, and at file times. The root shell may also have ended before the session.", 2),
        q("A service starts /usr/local/bin/sync-media. No package owns this file. A draft report calls it malware. What is the better statement?",
          "The file was installed outside the package manager, and its origin is open",
          ["The file is malware, as the missing entry in the package database shows", "The file is harmless, as its place in the folder /usr/local/bin shows", "The file belongs to a package that was removed later, and it stayed behind"],
          "Files without a package are normal for local scripts, so the finding is a lead and no verdict in either direction. Look for its times, its owner, the session in which it was created, and a change request. The content of the file decides what it does.", 3),
        q("A server with systemd 241 has no folder /var/log/journal. It was restarted before the image was made. What do you write about the journal from the time before the restart?",
          "It was kept in memory with this configuration and was lost at the restart",
          ["It was written to the disk, and somebody deleted it before the restart", "It can be read from the image in the folder /run/log/journal as usual", "It never existed, as journald does not start without this folder"],
          "With the older default auto, the journal is persistent only if /var/log/journal exists. Without the folder it lives below /run, which is memory. Text logs of a syslog service may still cover the period, so check them before you report a gap.", 1),
    ],
    exam=[
        q("On a freshly installed Debian 12 server the file /var/log/auth.log does not exist. What do you do first?",
          "Read the journal, because rsyslog is no longer part of the default installation",
          ["Search the free space of the disk, because somebody has deleted the file", "Read /var/log/secure, because Debian 12 writes the messages to that file", "Read wtmp, because it contains the same messages in a binary format"],
          "Since Debian 12 a new installation has no rsyslog, so the messages are only in the journal. The missing file is no sign of a deletion. The name secure belongs to the Red Hat family, and wtmp holds sessions but no messages.", 1, covers="absence-not-proof"),
        q("An auth.log line reads: rkovac : TTY=pts/0 ; PWD=/home/rkovac ; USER=root ; COMMAND=/usr/bin/systemctl enable stats.timer. Which sentence describes it correctly?",
          "The account rkovac used sudo to run systemctl as root",
          ["The account root changed to rkovac and ran systemctl", "The account rkovac logged in to the system as root", "The timer stats was running under the account rkovac"],
          "The first name is the caller, and USER is the target account. The record shows a single command through sudo, not a login as root. Under which account the timer later runs its job is a question for the setting User= in the service unit.", 2),
        q("The file backup.timer contains OnCalendar=*-*-* 02:30:00 and no other time settings. The journal shows a start of backup.service at 02:30:41. What explains the 41 seconds?",
          "The default accuracy of timers, which allows a delay of up to one minute",
          ["A manual start by an administrator shortly after the planned time", "A wrong system clock that was 41 seconds slow during this night", "A second timer that started the same service after the first one"],
          "AccuracySec= has a default of one minute, so systemd may start the job at any moment in that window. The other explanations are possible in principle, but nothing here points to them. A manual start would normally leave a session and a sudo record.", 3),
        q("The journal of a server in Zagreb has an SSH login at __REALTIME_TIMESTAMP 1772853129318501, which is 03:12:09 UTC. Its auth.log has an accepted login at Mar 7 04:12:09. A colleague reports two logins, one hour apart. What do you answer?",
          "It is one login, written once in UTC and once in local time (+01:00)",
          ["It is one login, and one of the two clocks was wrong by one hour", "There are two logins, and each of them was recorded by one source", "The question stays open, as the journal has no exact time values"],
          "On 7 March the zone Europe/Zagreb is one hour ahead of UTC, so both values describe the same second. No clock error is needed as an explanation. The same port and process ID in both records confirm it. Convert all sources to UTC before you count events.", 4, covers="clocks-matter"),
        q("A user had two terminals open all day. The .bash_history has no time lines. In the file, the line tar -cf /tmp/a.tar /srv stands after the line rm /tmp/a.tar. What follows for the order of the two commands?",
          "Nothing safe, because each shell writes its block when it closes",
          ["The archive was deleted first and then created a second time", "The archive was created first, because rm needs an existing file", "The file was edited, because this order makes no sense for a user"],
          "With two shells the file shows the order of saving, not the order of typing. Without time lines it cannot decide. File system times, the journal or a backup of the file are needed. A strange order is normal here and no sign of editing.", 4),
    ],
    sources=[
        ("systemd: journalctl(1)", "https://man7.org/linux/man-pages/man1/journalctl.1.html"),
        ("systemd: systemd.journal-fields(7)", "https://man7.org/linux/man-pages/man7/systemd.journal-fields.7.html"),
        ("systemd: journald.conf(5)", "https://man7.org/linux/man-pages/man5/journald.conf.5.html"),
        ("systemd: systemd.timer(5)", "https://man7.org/linux/man-pages/man5/systemd.timer.5.html"),
        ("Debian 12 release notes: changes to system logging", "https://www.debian.org/releases/bookworm/amd64/release-notes/ch-information.en.html"),
        ("Sudo manual: sudoers event logging", "https://www.sudo.ws/docs/man/sudoers.man/"),
        ("GNU Bash manual page: history", "https://man7.org/linux/man-pages/man1/bash.1.html"),
    ],
)
