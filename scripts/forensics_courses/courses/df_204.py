"""DF-204 macOS Forensics."""

from ..dsl import artifact, case_note, challenge, course, flow, lesson, q, timeline, tree

COURSE = course(
    "DF-204",
    summary="Read the Unified Log, property lists, launch items, download marks and file system events of a Mac. Learn which of them carry a time, in which epoch, and what to do when two of them disagree.",
    objectives=[
        "Collect a Unified Log and explain which messages it keeps, hides or loses.",
        "Read XML and binary property lists without changing the original file.",
        "Convert Mac absolute time to UTC and recognise a wrong epoch.",
        "List the launch items of a Mac and separate a plan from an execution.",
        "Combine Quarantine data, FSEvents and application containers into one statement.",
    ],
    lessons=[
        lesson(
            "The Unified Log and what it keeps",
            [
                "Since macOS 10.12 the system and most programs send their messages to the Unified Log. The data is not plain text. It lies in compressed files with the extension tracev3 below /var/db/diagnostics, and many message texts are stored separately below /var/db/uuidtext. You need both folders completely, because a part of the first one connects the internal clock of the system with real dates. The usual way to collect them is the command log collect, which writes one bundle with the extension logarchive. You read it with log show and the option --archive. For a mounted image, --directory takes the path of the diagnostics folder. Use a Mac with the same or a newer version of macOS, because the command refuses data from a later system that it does not understand.",
                "Every message has a level, and Apple documents which levels reach the disk. Debug messages normally stay in memory. Info messages stay there too, unless the command log collects them. Default messages, errors and faults go to the disk up to a storage limit. When the store is full, the system removes the oldest messages. The limit is a size and not a number of days, so the covered period differs from Mac to Mac. Write down the first and the last entry before you search. By default log show leaves out info and debug messages. Add --info and --debug if you want to see everything that the archive contains.",
                "A second limit is privacy. A program writes a message as a fixed text with values in it. Numbers are visible by default. Text that is created while the program runs, such as a file name or an address, is replaced by the word <private>, unless the developer marked it as public. A configuration profile can switch this protection off, but only for messages that are written later. So the log can show that an upload took 14 seconds and hide which file it was. Report exactly that, and look for the missing part in another source.",
                "An entry has a time with microseconds and an offset from UTC, a process name and ID, and often a subsystem and a category that the developer chose. Without other options log show uses the time zone that was set when the entry was written. The archive of a laptop that travelled can therefore contain several offsets. The option --timezone UTC brings all lines to one clock. Use --start, --end and --predicate to reduce the amount, for example process == \"sudo\" for commands that ran with sudo. An empty result means that no stored message matched your filter. It does not mean that nothing happened.",
            ],
            example="""A fictional sync program contains this fixed text for a log message:
    Upload of %s to %s finished after %d s

The same message in the archive of studio-mac-04, read with --timezone UTC (shortened):
    2026-05-18 09:52:40.118204+0000  syncd: Upload of <private> to <private> finished after 14 s

Supported       An upload of the program syncd ended at 09:52:40 UTC and took 14 seconds.
Not supported   The name of the file and the name of the server.
Next sources    The container or settings of the program, and network logs of the studio.""",
            pitfall="Do not copy single tracev3 files that look interesting. Without the folder uuidtext and the clock records in diagnostics, a tool can lose message texts and exact dates. Take an archive or both complete folders, and write down the version of macOS.",
            check=q("The developer of an app confirms that it wrote a debug message on 12 June. The archive of the Mac covers 2 to 20 June. The command log show with --debug does not print the message. What is the most likely reason?",
                    "Debug messages normally stay in memory only",
                    ["The user of the Mac removed the message on or after 12 June", "The archive is damaged, although it covers the whole period", "The app was started on another Mac of the same company"],
                    "Apple's documentation says that debug messages are not saved to the disk by default. The option --debug can only print what the archive contains. A deletion or damage would normally affect more than one kind of message, so this simple explanation comes first.", 1),
            diagram=flow("From a message to your screen", "A chain of five steps: a program writes a message with a level, debug and info stay in memory, higher levels go to tracev3 files, log collect makes an archive, and log show prints text with private values hidden.",
                         [("Program", "fixed text, values and a level"), ("Memory", "debug and info normally end here"), ("tracev3 files", "default, error, fault, up to a size limit"), ("logarchive", "written by log collect"), ("log show", "text with offset, private values hidden")]),
        ),
        lesson(
            "Property lists and Mac absolute time",
            [
                "Programs on macOS keep settings in property lists, files with the extension plist. The settings of a user are in ~/Library/Preferences, normally in one file per application. The file is named after the bundle identifier, for example com.apple.finder.plist. The folder /Library/Preferences holds settings for the whole computer. A property list consists of keys and values, and there are only a few types of values: text, number, true or false, date, raw data, list and dictionary. Two forms exist on the disk. The XML form opens in any text editor. The binary form starts with the eight characters bplist00 and needs a tool. The content can be the same in both forms.",
                "The command plutil -p prints both forms in a readable way. Its manual says that this output is not stable, so read it with your eyes and do not build a script on it. The command plutil -convert xml1 is more dangerous. It writes the result back into the same file, unless you add the option -o with another path, or with a hyphen for the screen. Work with a copy in any case. A value of the type data can contain another binary property list. If a value looks like a long row of bytes, search its beginning for bplist00.",
                "Dates in a binary property list are floating-point numbers. They count the seconds since 1 January 2001, 00:00 UTC. Apple calls this count absolute time, and examiners call it Mac absolute time or Cocoa time. It also appears in many databases of macOS and iOS apps. The distance to the Unix epoch is 978,307,200 seconds. Add this number to get Unix time. In 2026 a Mac value in seconds has nine digits and a Unix value has ten. If you read one as the other, the result is wrong by 31 years, which is easy to notice. Some databases use nanoseconds since 2001, so count the digits before you convert.",
                "A correct conversion is only half of the work. The developer of the program chose the name of a key, and Apple does not document the keys of other companies. A key called LastOpened can mean the last start of the program or the last document. Test it with the same version on a test Mac, or say that the meaning is assumed. The modified time of the file shows when any setting was saved, not which one. A program saves its settings to the disk a little later than in memory. The file of a running Mac can therefore be older than the current state.",
            ],
            example="""Binary property list recent.plist, 95 bytes, first 48 bytes

00000000  62 70 6c 69 73 74 30 30 d2 01 02 03 04 5a 4c 61  bplist00.....ZLa
00000010  73 74 4f 70 65 6e 65 64 54 4e 61 6d 65 33 41 c7  stOpenedTName3A.
00000020  dd 8d 15 80 00 00 5f 10 11 70 6f 73 74 65 72 2d  ......_..poster-

Offset 29   33                         marker: a date follows, 8 bytes, big-endian
Offset 30   41 c7 dd 8d 15 80 00 00    floating-point number 800791083.0
            800791083 + 978307200 = 1779098283  =  2026-05-18 09:58:03 UTC

As XML      <key>LastOpened</key> <date>2026-05-18T09:58:03Z</date>""",
            pitfall="Do not convert an original preference file in place in order to read it. The command plutil -convert xml1 without -o replaces the binary file, so its hash and its times change. If it has happened, stop, record it, and take the file again from the image.",
            check=q("The database of a Mac application has a column created with the value 800790086. A colleague reads it as a date in May 1995. What do you suggest?",
                    "Read it as seconds since 2001, which gives a date in May 2026",
                    ["Read it as milliseconds since 1970, which gives a date in 2026", "Read it as local time in 1995, before the database was moved", "Leave it out, as the number has too few digits for a real date"],
                    "800790086 plus 978,307,200 is 1779097286 in Unix time, which is 18 May 2026, 09:41:26 UTC. The value 1995 comes from the wrong epoch. An error of exactly 31 years is the typical sign. Milliseconds since 1970 would give January 1970.", 2),
        ),
        lesson(
            "Launch items, Quarantine and Gatekeeper",
            [
                "The program launchd starts all other services on a Mac. A daemon runs once for the whole system, and an agent runs in the session of a user. Each job is described by a property list in one of five folders: ~/Library/LaunchAgents, /Library/LaunchAgents, /Library/LaunchDaemons and two folders of Apple below /System/Library. The key Label names the job, and Program or ProgramArguments gives the path. RunAtLoad starts the job when it is loaded, and KeepAlive restarts it. StartInterval repeats it after a number of seconds. StartCalendarInterval uses clock times, and unlike cron it makes up a missed run after the Mac wakes from sleep.",
                "The five folders are not the complete list. Since macOS 13 an application can keep its agents and daemons inside its own bundle, in Contents/Library/LaunchAgents and Contents/Library/LaunchDaemons. System Settings shows them under Login Items, and on a running Mac the command sfltool dumpbtm prints the current status. Whether a job is switched off is stored outside the property list. Cron tables work on macOS as well. For all of these places the same rule applies. The file is a plan. It shows what should start, and not that it started. For the start itself you need the Unified Log, a file that the program wrote, or the running process.",
                "A download can carry a mark. The program that saves the file may add the extended attribute com.apple.quarantine. Researchers describe four parts, separated by semicolons: flags, a time as a hexadecimal number of seconds since 1970, the name of the program, and an identifier. The identifier leads to a row in the database com.apple.LaunchServices.QuarantineEventsV2 in ~/Library/Preferences of the user. There the time is stored in seconds since 2001. The row can also hold the address of the file. A second attribute, kMDItemWhereFroms, is a binary property list with the addresses that the browser knew.",
                "Gatekeeper uses the mark. When a marked program is opened for the first time, macOS checks its signature, checks whether Apple has notarised it, and asks the user. The user can override a refusal in System Settings. Researchers observed that the flags in the attribute change after a successful check, for example from 0083 to 00c3. A missing mark has several harmless reasons. The program that saves a file decides whether to set it, and the command curl normally does not. Copying tools can lose it, and everybody with write access can remove it. So a mark supports a download, and a missing mark leaves the origin open.",
            ],
            example="""File NorthlightSync.zip, attribute com.apple.quarantine
0083;6a0adec6;Safari;4E1B7C52-9A0D-4F7E-8C35-2D6A91B0E7F3
     6a0adec6 hexadecimal = 1779097286 seconds since 1970    = 2026-05-18 09:41:26 UTC

Row with the same identifier in QuarantineEventsV2 of the account joana
     LSQuarantineTimeStamp = 800790086 seconds since 2001    = 2026-05-18 09:41:26 UTC

~/Library/LaunchAgents/com.northlight.syncd.plist
     ProgramArguments   /Users/Shared/.sync/syncd --quiet
     RunAtLoad          true
     StartInterval      900

Supported   Safari marked the file under this account at 09:41:26 UTC.
Open        Did joana open the archive, and did syncd ever run?""",
            pitfall="Do not trust the label of a job. A label is free text, and any program can call its job com.apple.something. The items that Apple installs are in /System/Library. An item with such a name in another folder needs a closer look at its program and signature.",
            check=q("An installer in the Downloads folder has no Quarantine attribute. Its owner says that a colleague handed it over on a USB drive. What can you write?",
                    "The missing mark fits this statement but does not confirm it",
                    ["The missing mark proves that the file did not come from the internet", "The missing mark shows that the owner removed it to hide a download", "The missing mark means that Gatekeeper has approved the installer"],
                    "The mark is set by the program that saves the file, and many programs do not set it. It can also be lost or removed later. Look at the volume history, at kMDItemWhereFroms and at the browser history before you decide between a USB drive and a download.", 3, covers="absence-not-proof"),
            diagram=tree("Where a Mac finds its launch items", "A tree of launch item locations: agents of the user, agents and daemons of the administrator, items of Apple below System Library, items inside application bundles since macOS 13, and cron tables.",
                         [("launchd", [("Classic folders", ["~/Library/LaunchAgents", "/Library/LaunchAgents", "/Library/LaunchDaemons", "/System/Library, items of Apple"]), ("Inside an application, macOS 13 and later", ["Contents/Library/LaunchAgents", "Contents/Library/LaunchDaemons"])]), ("cron", ["one table per user"])]),
        ),
        lesson(
            "FSEvents, containers and conflicting traces",
            [
                "The service fseventsd records changes in the file system. It writes compressed files into the hidden folder .fseventsd at the top of each volume, and only root can read them. On current Macs the user data is on a separate volume, mounted at /System/Volumes/Data. Each record names a path and has an event number and flags such as created, renamed, modified or removed. Names stay in these files after the object itself is gone, so they are a good source for deleted files. Apple treats the format as internal and warns that it can change. The details are known from research, so test your tool with the macOS version of the case.",
                "These records have clear limits. A record contains no time. Research on earlier versions and our test on macOS 26 showed that the name of a log file is normally a hexadecimal number, one higher than its last event number. With the modified times of two neighbouring log files you can place a record between them, as an estimate. Several changes to one path can be combined into one record, so created and removed can stand side by side without an order. Records that were still in memory are lost in a crash. Apple itself calls the list advisory and not definitive. A file called no_log in the folder switches the recording off for a volume.",
                "Data of an application can be in two areas. An app with a sandbox has a container in ~/Library/Containers, named after its bundle identifier. The folder Data inside it has its own Library with Preferences and Application Support. According to Apple, the system creates the container when this user starts the app for the first time. That makes its creation time a good indicator of a first start. Apps of one developer can share data in ~/Library/Group Containers. An app without a sandbox uses ~/Library/Application Support and ~/Library/Preferences directly. Check both areas before you write that an application left no data. DF-213 Application & Messaging Forensics examines the content.",
                "Traces on a Mac often seem to contradict each other. First ask what each value measures. The Quarantine time belongs to the download, the container to the first start, a log entry to one message. File times need special care. We unpacked ZIP archives on macOS 26 with Archive Utility, ditto and unzip. Each time the file received the old modified time from the archive, and the creation time moved back with it. Such a file looks older than its own download. Only the change time showed the unpacking. If a contradiction remains, report both values, name possible reasons such as a clock change or a restored backup, and say which source could decide.",
            ],
            example="""Program syncd on studio-mac-04, all times in UTC, 18 May 2026

What the source measures                                    Value
Quarantine, download of NorthlightSync.zip                  09:41:26
FSEvents 5,512,204, com.northlight.syncd.plist created      no time in the record
  previous log file 00000000005415c0, last event 5,510,591  saved 09:30:11
  this log file     000000000054298e, last event 5,515,661  saved 10:02:47
Unified Log, first message of the process syncd             09:44:09
Modified and creation time of /Users/Shared/.sync/syncd     3 November 2025, 14:12
Change time of the same file                                09:43:31

Reading: downloaded, unpacked, installed as an agent between about 09:30 and 10:03, running at 09:44.
The date in 2025 came with the archive. It does not show that the program was there last year.""",
            pitfall="Do not sort all values into one list and call every difference a conflict. A list without a column for the meaning mixes downloads, copies, first starts and log messages. Add what each value measures, and most contradictions disappear before you need a theory.",
            check=q("One FSEvents record for Downloads/list.csv has the flags created, modified and removed. What does it support?",
                    "All three changes happened to this path, in an order that is not recorded",
                    ["The file was created, then modified and at last removed for good", "The file was removed three times and created again after each time", "The file still exists, as its path is present in the record"],
                    "The service can combine several changes to one path in one record. The flags show which kinds of change occurred. They show neither the order nor how often each one happened. Check the current directory, the Trash and a backup to see whether the file exists.", 4),
            diagram=timeline("A record without a time", "A timeline in UTC with the saved time of one FSEvents log file at 09:30, the download at 09:41, the first log message at 09:44 and the saved time of the next log file at 10:02. The record lies between the two log files.",
                             [("09:30:11", "FSEvents log file saved, last event 5,510,591", "warn"), ("09:41:26", "Quarantine: archive downloaded", "data"), ("09:43:31", "change time of the unpacked program", "data"), ("09:44:09", "Unified Log: first message of syncd", "key"), ("10:02:47", "next log file saved, contains event 5,512,204", "warn")]),
        ),
    ],
    artifacts=[
        artifact("Unified Log", "/var/db/diagnostics and /var/db/uuidtext, or a .logarchive", "Messages of the system and of programs with process, time and offset.", "Debug and info messages usually stay in memory. Run-time text is hidden. Old entries go when the store is full."),
        artifact("Preference files", "~/Library/Preferences and /Library/Preferences, *.plist", "Settings of programs, often with recent items, counters and dates.", "The developer decides what a key means. The file can be older than the state in memory."),
        artifact("Launch agents and daemons", "~/Library/LaunchAgents, /Library/LaunchAgents, /Library/LaunchDaemons, application bundles", "Which program should start, for whom and when.", "The file is a plan and no proof of a start. Labels are free text."),
        artifact("Quarantine attribute", "Extended attribute com.apple.quarantine of a file", "Program that saved the file, a time and an identifier.", "Optional for the saving program, can be removed, and says nothing about opening the file."),
        artifact("Quarantine database", "~/Library/Preferences/com.apple.LaunchServices.QuarantineEventsV2", "Earlier downloads of this user, partly with addresses, even if the file is gone.", "Holds only events of programs that take part. Times are in seconds since 2001."),
        artifact("FSEvents", "/.fseventsd of each volume, /System/Volumes/Data/.fseventsd", "Paths that were created, changed, renamed or removed.", "No time in a record, combined flags, losses after a crash, internal format."),
        artifact("Application containers", "~/Library/Containers and ~/Library/Group Containers", "Data of apps with a sandbox, separate for each user.", "Apps without a sandbox store data elsewhere. A restored backup can bring a container along."),
    ],
    note=case_note(
        "HandBrake: a launch agent with a familiar name",
        "In May 2017 the developers of the video program HandBrake published a security warning. One of their download servers had been compromised, and the file HandBrake-1.0.7.dmg on it had been replaced by a malicious one. The notice gave an exact period in UTC, from 2 May 2017, 14:30, to 6 May 2017, 11:00, and said that a user who downloaded in this period had a chance of 50 percent to be affected. It named the traces on a Mac: a process called activity_agent, a program below ~/Library/RenderFiles, and a launch agent called fr.handbrake.activity_agent.plist in ~/Library/LaunchAgents. The replaced file did not match the checksums on the project website. The updater inside version 1.0 and later was not affected, because it verifies a signature before it installs anything.",
        "The name of a launch agent can imitate a product that the user knows and installed on purpose. Compare the time of the download with the published period, and check the program behind the label.",
        ("HandBrake forum: Mirror Download Server Compromised (archived copy)", "https://web.archive.org/web/20171222184016/https://forum.handbrake.fr/viewtopic.php?f=33&t=36364"),
    ),
    challenge=challenge(
        "Work on the challenge case of this course without the guide. Its sources do not agree with each other. Before you look for an explanation, build a table with one row per time value: what the value measures, its epoch, its zone and how it can be wrong. Then separate the contradictions that disappear from those that stay.",
        ["Each time value has an epoch, a zone and a short description of the event that it measures.", "Values without a time of their own are shown as a range and marked as estimates.", "At least two explanations are written down for every contradiction that remains.", "The report names the source or test that could decide between these explanations.", "Statements about programs separate installed, planned to start and shown to be running."],
    ),
    practice=[
        q("One Unified Log archive of a laptop contains entries with the offset +0100 and, two days later, entries with +0900. You used no option for the time zone. What does this show?",
          "The time zone setting changed between these entries",
          ["The clock of the Mac was wrong by eight hours during two days", "Two different Macs wrote their messages into this archive", "The archive was opened on an analysis Mac in another country"],
          "Without an option, log show prints each entry in the zone that was set when it was written. The change fits a journey, but an automatic setting or a person can also change the zone. Use --timezone UTC for the comparison and keep the offsets as a finding.", 1, covers="clocks-matter"),
        q("You want to read a binary preference file from a case copy. Which action would change the file?",
          "Running plutil -convert xml1 on it without the option -o",
          ["Running plutil -p on it and saving the printed text elsewhere", "Running shasum on it before and after you print the content", "Opening it read-only with a small script and the module plistlib"],
          "The option -convert writes the new form back to the same path, unless -o gives another place. Printing, hashing and reading with a library leave the content alone. Work with a copy and compare the hash values, so that a mistake can be seen and repaired.", 2),
        q("The folder ~/Library/Containers/com.example.scan exists for the account joana. Its creation time is 4 May 2026, 08:15 UTC. The account tiago has no such folder. What is the best reading?",
          "joana probably started this app for the first time then",
          ["joana bought and installed this app on 4 May at 08:15 UTC", "tiago removed the app from the Mac before 4 May 2026", "joana is the only person who ever used this app on the Mac"],
          "macOS creates a container for a user at the first start of the app. The time is a good indicator, not a proof, because a migration or a restored backup can create the folder too. Buying, installing and other persons with this account are not covered by this trace.", 4),
    ],
    exam=[
        q("An incident happened on 28 May. The Unified Log of the Mac starts on 3 June, and the image was made on 24 June. A draft report says that the user deleted the log. What do you change?",
          "Write that the log does not cover 28 May, probably for lack of space",
          ["Write that the log was deleted on 3 June, which is the day of its first entry", "Write that nothing important happened on 28 May, as the missing entries show", "Write that the image is incomplete and has to be made a second time"],
          "The system removes the oldest messages when the store reaches its limit. A first entry after the incident is therefore normal and shows no deletion by a person. It also says nothing about 28 May. Look for other sources, such as a backup or files with their own times.", 1, covers="absence-not-proof"),
        q("The column last_used in the database of a Mac application contains 802000000. The application was first published in 2024. Which reading fits?",
          "1 June 2026 in UTC, as seconds since 2001",
          ["1 June 1995 in UTC, as seconds since 1970", "1 June 2026 in local time, as seconds since 1970", "31 May 2033 in UTC, as seconds since 2008"],
          "802000000 plus 978,307,200 is 1780307200 in Unix time, which is 1 June 2026, 09:46:40 UTC. The year 1995 is impossible for an application from 2024. Seconds since 1970 cannot give 2026 with this number, and 2008 is no epoch that macOS uses.", 2, covers="clocks-matter"),
        q("A daemon has StartCalendarInterval with 3 for the hour and 0 for the minute. The Mac slept from 23:00 to 07:30. When do you expect the job to have run?",
          "Shortly after 07:30, when the Mac woke up",
          ["At 03:00, after launchd woke the Mac for this job", "On the next day at 03:00, as the run was lost", "At 23:00, directly before the Mac went to sleep"],
          "The manual of launchd says that a missed calendar time is made up at the next wake, and that several missed times become one run. A job with StartInterval behaves differently, because its missed interval is lost. Confirm the start in the Unified Log or in a file of the job.", 3),
        q("The Quarantine attribute of a disk image reads 0083;6a0adec6;Safari and an identifier. The hexadecimal number is 09:41:26 UTC on 18 May 2026. Which statement is supported?",
          "Safari marked the file at 09:41:26 UTC",
          ["The user opened the disk image at 09:41:26 UTC", "Apple checked the disk image at 09:41:26 UTC", "The file was put on the server at 09:41:26 UTC"],
          "The time belongs to the moment when the saving program set the mark. Opening the file, the check by Gatekeeper and the history of the server are other events. For the opening, look at the Unified Log, at the mounted volumes and at files that the installer created.", 3),
        q("An FSEvents record shows that a folder on the data volume was removed. Its log file was saved at 14:20 UTC, and the previous one at 13:05 UTC. Which time do you put into the timeline?",
          "A range from about 13:05 to 14:20 UTC, marked as an estimate",
          ["14:20 UTC, the moment at which the log file was saved", "13:05 UTC, the last moment at which the folder was safe", "No entry at all, as the record itself contains no time"],
          "The record has an event number but no time. The two saved times give a rough range, since records wait in memory before they are written. A single exact time would claim too much. Leaving the event out would lose a useful finding, so show the range and its reason.", 4),
    ],
    sources=[
        ("Apple Developer: Generating Log Messages from Your Code (levels, storage, privacy)", "https://developer.apple.com/documentation/os/generating-log-messages-from-your-code"),
        ("log(1) manual page (mirror of the pages in macOS)", "https://keith.github.io/xcode-man-pages/log.1.html"),
        ("Apple Developer: CFAbsoluteTime", "https://developer.apple.com/documentation/corefoundation/cfabsolutetime"),
        ("Apple Developer: Updating helper executables from earlier versions of macOS", "https://developer.apple.com/documentation/servicemanagement/updating-helper-executables-from-earlier-versions-of-macos"),
        ("Apple Platform Security: Gatekeeper and runtime protection", "https://support.apple.com/guide/security/gatekeeper-and-runtime-protection-sec5599b66df/web"),
        ("The Eclectic Light Company: Quarantine and the quarantine flag (research)", "https://eclecticlight.co/2020/10/29/quarantine-and-the-quarantine-flag/"),
        ("Apple archive: File System Event Security", "https://developer.apple.com/library/archive/documentation/Darwin/Conceptual/FSEvents_ProgGuide/FileSystemEventSecurity/FileSystemEventSecurity.html"),
    ],
)
