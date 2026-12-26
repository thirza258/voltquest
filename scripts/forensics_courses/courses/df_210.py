"""DF-210 Timeline Reconstruction. Running example: an old show file on the server of a fictional planetarium in British Columbia, 12 November 2026. The
records are teaching data; the test of file times and the comparison of two time zone releases were captured on macOS 26.6.2. The Plaso commands
were run with release 20261027 (installed with pip on macOS) on small test files; the rows of the super timeline are teaching data."""

from ..dsl import artifact, case_note, challenge, course, flow, lesson, q, timeline

COURSE = course(
    "DF-210",
    summary="Merge file times, logs and program records into one super timeline in UTC. State what each timestamp means, correct zone rules and clock errors, read Plaso output, connect records by shared values, and test gaps and rival explanations.",
    objectives=[
        "State for every timestamp which clock supplied it and which step wrote it.",
        "Normalise records to UTC and correct a measured clock error in the right direction.",
        "Build a super timeline with log2timeline and psort and name what it leaves out.",
        "Correlate records through shared values and say where their order stays open.",
        "Classify a gap and test a second explanation before you write a conclusion.",
    ],
    lessons=[
        lesson(
            "What a timestamp means",
            [
                "A timestamp is a value that a program wrote when it reached a certain step. Before a time enters a timeline, note which clock supplied it, which step wrote it, and in which unit and zone it is stored. The step is easily forgotten. In the common log format of the Apache web server, the time is the moment at which the request was received. An nginx access log gets its line when the processing of the request ends. Suppose nginx passes a request to Apache, and Apache needs 40 seconds to build the answer. The two logs then differ by about 40 seconds although both clocks are right. A timeline that describes both lines as 'web request' hides this difference.",
                "A file system keeps several times for each file. Timelines often mark them with the letters MACB: content modified, accessed, metadata changed, born (created). On Linux, writing to a file moves its modification time (mtime), and a program can also set this value with a system call. The change time (ctime) moves when the content or the metadata changes, for example the owner or the mode. A program that sets an old mtime moves the ctime to the current time as well. The ctime is therefore the better sign that something happened to the file on this system, but it does not say what. The access time is weak evidence. Since kernel 2.6.30, Linux updates it by default only if it is not later than the mtime or the ctime, or if it is more than one day old.",
                "Many tools carry the old modification time over to the new file on purpose. In the test below, cp -p, tar, unzip and rsync -a keep it, while plain cp and rsync without options set a new one. A file that arrived on a server this morning can therefore have a modification time from March. The value is not false. It says when the content was last written at its source, as far as the tool recorded it. It does not say when the file came to this place. On macOS, even the birth time moved back in this test, so only the ctime shows the day of the copy. DF-202 treats the rules of NTFS, and DF-315 treats times that somebody changed in order to mislead.",
                "A modification time is also not a record of user activity. Between a changed file and a person stand a process and an account, and many processes write files while nobody is at the keyboard. A synchronisation client does this all day, and a scheduled job can do it at night. Write only what the value supports, for example: 'Stored modification time 2026-03-02 22:05:09 UTC.' The systemd journal on Linux, the event log on Windows or the log of a program can lead you from the file to the process. A session record can lead you from the process to the account. To reach a person, you need evidence from outside the computer, such as a camera picture or a witness. Report at which of these steps your evidence ends.",
            ],
            example="""
The case of this course (fictional, teaching data): the Cedar Row Planetarium in a small town on the coast
of British Columbia shows an old programme at 12:30 local time on 12 November 2026. Its show server holds
version 7 of sky.json from March instead of the current version 9. When did version 7 get there, and what
put it there?

A test first: which operations keep the times of a file? Captured on 25 December 2026, macOS 26.6.2
(APFS), UTC. Before the test, sky.json got an old modification time with touch -t.

Operation                   mtime (content)      ctime (metadata)     birth
start (touch -t)            2026-03-02 22:05:09  2026-12-25 10:00:38  2026-03-02 22:05:09
cp sky.json a.json          2026-12-25 10:00:38  2026-12-25 10:00:38  2026-12-25 10:00:38
cp -p sky.json b.json       2026-03-02 22:05:09  2026-12-25 10:00:38  2026-03-02 22:05:09
tar -xf s.tar               2026-03-02 22:05:09  2026-12-25 10:00:38  2026-03-02 22:05:09
tar -xmf s.tar              2026-12-25 10:00:38  2026-12-25 10:00:38  2026-12-25 10:00:38
unzip s.zip                 2026-03-02 22:05:09  2026-12-25 10:00:38  2026-03-02 22:05:09
rsync -a sky.json r.json    2026-03-02 22:05:09  2026-12-25 10:00:38  2026-03-02 22:05:09
rsync sky.json r2.json      2026-12-25 10:00:38  2026-12-25 10:00:38  2026-12-25 10:00:38
mv sky.json old.json        2026-03-02 22:05:09  2026-12-25 10:00:41  2026-03-02 22:05:09

Reading  Only the ctime shows the day of the test in every line. An old mtime with a new ctime fits
         an unpacked archive, a synchronised file and a renamed file. It does not tell them apart.""",
            pitfall="Do not filter a timeline to the day of the incident and stop there. A restored or unpacked file has its modification time on another day, so that row lies outside your window. Search for the path without a time filter as well.",
            check=q("On a Linux server, sky.json has an mtime of 2 March 2026 and a ctime of 12 November 2026, 18:36:10 UTC. Which sentence do these two values support?",
                    "Content or metadata changed on 12 November, and the content may date from March",
                    ["The file has probably been here since March and was only opened again on 12 November", "A user edited the content of the file on 12 November at 18:36:10 UTC", "The mtime was forged, because the two values of an honest file are equal"],
                    "The ctime moves with every change of content or metadata. Unpacking an archive sets a new ctime and keeps the old mtime. Opening a file does not move the ctime, and an edit would normally have moved the mtime too. Different values are ordinary, so they are no sign of forgery by themselves.", 1),
            diagram=timeline("One restored file, three times", "A timeline of the file sky.json on a Linux server. The content was last written on 2 March. On 12 November a job creates the file on the server, and its metadata change a moment later when the old modification time is set.",
                             [("2 Mar 22:05:09", "mtime: the content was last written at its source", "data"), ("18:36:10.401902", "birth, 12 November: the file is created on the server", "key"), ("18:36:10.402113", "ctime, 12 November: mode and old mtime are set", "key")]),
        ),
        lesson(
            "UTC, resolution and clock error",
            [
                "Normalise every source to UTC with its own rule: subtract the offset from the recorded local time. If the offset is negative, you add, so 10:52:40 at UTC-08:00 is 18:52:40 UTC. Take the offset from a named zone and the date of the event, because governments change the rules. British Columbia is a recent case. Most of the province changed its clocks for the last time on 8 March 2026 and stays at UTC-07:00. The tz database, which Linux, macOS and many programs use, has contained this rule since release 2026b of April 2026. Windows received a new zone, British Columbia Standard Time, with updates in September and October 2026. On 12 November 2026, a computer that still used the old zone showed 10:52:40 when the clocks on the street showed 11:52:40. Its UTC value was right, and only the display was one hour behind.",
                "So find the rule that the device itself used. Windows keeps its setting in the SYSTEM hive, a file of the registry, below Control\\TimeZoneInformation, with the name in TimeZoneKeyName and the current difference in ActiveTimeBias. The formula is UTC = local time + bias, in minutes. The sign is the opposite of an offset, and 480 means UTC-08:00. The name of the zone is not a location. For computers in British Columbia without the update, Microsoft proposed the zone of Yukon as a temporary choice. The setting also shows only the state at the time of collection. Test it for the day of the event. Look for one event that the computer stored twice, for example a program start in the event log in UTC and in the log of the program in local time.",
                "Resolution is the smallest step that a source can store. FAT stores the last write in steps of two seconds and the last access only as a date, and NTFS counts in steps of 100 nanoseconds. A value with a coarse step stands for an interval: 19:28 in a log with minutes means some moment from 19:28:00 to 19:28:59. Do not add digits during a conversion, and keep the resolution in a column of its own. Resolution is not accuracy. A time with seven decimal places from a clock that is four minutes wrong is still four minutes wrong. The order of two events stays open if their intervals overlap.",
                "Skew, which the time protocol NTP calls clock offset, is the difference between a device clock and a reference at one moment, and drift is the rate at which this difference grows. Read both clocks at the same moment during the collection and write the direction in words: 'door controller 252 s ahead of UTC'. A sign alone causes mistakes. RFC 5905, the standard of NTP, defines the clock offset as the time of the server minus the time of the client, so a positive value means that the client is slow. The option -s of fls expects a negative number for a slow computer. If a clock is ahead, first convert the zone and then subtract the seconds. One comparison is valid for its day. Two comparisons give the drift, provided that nothing set the clock between them. Windows logs a change of the clock as event 4616 in the Security log, with the old and the new time.",
            ],
            example="""
A. One second with two releases of the tz database (captured with zic and date on macOS 26.6.2)
   tzdata 2026a   2026-11-12 10:52:40 -0800 PST
   tzdata 2026b   2026-11-12 11:52:40 -0700 MST
   UTC            2026-11-12 18:52:40

B. Door controller of the planetarium, local time at UTC-07:00 (teaching data)
   Check   3 Nov   reference 16:30:00 UTC   door clock 09:33:42   222 s ahead
   Check  13 Nov   reference 16:30:00 UTC   door clock 09:34:12   252 s ahead
   Drift           30 s in 10 days = 3 s per day
   Record          12 Nov 11:36:31, about 0.9 days before the second check
   Seconds ahead   252 - 0.9 x 3 = 249 (rounded)
   UTC             11:36:31 + 7 h = 18:36:31
                   18:36:31 - 249 s (4 min 9 s) = 18:32:22
   Uncertainty     about 2 s: one for reading the two clocks, one for the resolution of the record""",
            pitfall="Do not assume that a server has the right time. In a study from 2007, only about 74 percent of more than 8,000 sampled web servers were within ten seconds of UTC. If nobody compared the clock, write that its error is unknown.",
            check=q("A camera uses UTC+05:30, and its clock was 95 s ahead. It recorded 03:12:40 on 5 November 2026. Which time belongs in the UTC column?",
                    "4 November, 21:41:05",
                    ["4 November, 21:44:15", "5 November, 08:41:05", "5 November, 21:41:05"],
                    "Subtract 5 h 30 min and then 95 s. This gives 21:42:40 on the day before and then 21:41:05. Whoever adds the 95 s gets 21:44:15 and doubles the error. Whoever adds the offset gets 08:41:05. The date has to change too, because the conversion passes midnight.", 2),
            diagram=flow("From the stored value to an interval in UTC", "Four steps for the record of the door controller: the stored value 11:36:31, the offset of the device that gives 18:36:31 UTC, the clock error of 249 seconds that gives 18:32:22, and the interval from 18:32:20 to 18:32:24.",
                         [("Stored value", "12 Nov 11:36:31, in steps of one second"), ("Offset", "Rule of the device, UTC-07:00: 18:36:31"), ("Clock error", "249 s ahead, so subtract: 18:32:22"), ("Interval", "Uncertain by 2 s: 18:32:20 to 18:32:24")]),
        ),
        lesson(
            "Super timelines with Plaso",
            [
                "The Sleuth Kit, a set of commands for file systems, builds a timeline from file system times: fls -m writes a body file, and mactime sorts it. A super timeline adds the times that lie inside files, for example in event logs, registry keys, browser databases and web server logs. Every timestamp becomes one row with the same columns, so you can read many sources in one order. A single file can give four rows, and the example in the psort documentation holds 143,960 events. Nobody reads such a list from top to bottom. Filter by period, by source or by a name, and read outward from an event that you already trust. Autopsy, a graphical program that uses The Sleuth Kit, has a similar view in its Timeline window, and its Plaso ingest module can add Plaso events from a disk image.",
                "log2timeline.py from the Plaso project does the extraction. It accepts an image, a device, a folder or a file, and it writes the events to a storage file with the ending .plaso. If it recognises the operating system, it selects a matching set of parsers, which are modules that each read one format. Otherwise it uses all of them. The option -z sets the zone for times that are stored without one. If you omit it, Plaso takes the zone from the source data where possible and uses UTC otherwise. A folder with nothing but a text log gives no hint about the zone, so its local times are read as UTC. Some logs do not even store the year. Plaso then estimates it from the times of the log file. For a Windows image, --vss_stores all adds the volume shadow copies, which are older states of the volume that Windows kept.",
                "psort.py sorts the events and writes them to a file. Its default format, dynamic, has columns such as datetime, timestamp_desc, source and message, and its times are in UTC. Read timestamp_desc together with source. For a file, Content Modification Time is the mtime and Metadata Modification Time the ctime. For an entry of the systemd journal, Content Modification Time means the moment at which the journal received the message, at least in release 20261027. Filters limit the output to a period or a data type, and --slice shows the five minutes before and after one moment. psort combines duplicates, such as one event log record that exists on the volume and in a shadow copy, and it reports their number. The option -a keeps them all.",
                "Know what the list leaves out. Plaso reads only formats for which it has a parser. The log of a rare program then appears with its file times, and it is easy to miss that its content was not read. pinfo.py lists the number of events for each parser and the extraction warnings. Read both before you write that a source was empty. Plaso also does not know that a clock was wrong. It converts zones, but it leaves a clock error in place, so add the correction in a column of your own and keep the original value beside it. The storage file and the CSV file are derived files. Note the version of Plaso, the complete command lines and the hash of the image, because another version can have other parsers and give other rows.",
            ],
            example="""
Commands, tested with Plaso release 20261027 (after an installation with pip, the names have no .py)
  $ log2timeline.py --storage-file server.plaso server.E01
  $ pinfo.py --sections events,warnings server.plaso
  $ psort.py -o dynamic --fields datetime,timestamp_desc,source,message -w window.csv server.plaso \\
      'timestamp > DATETIME("2026-11-12T18:30:00") and timestamp < DATETIME("2026-11-12T18:40:00")'

Rows of window.csv as a table (teaching data, shortened: psort also writes +00:00 after each time, and
other rows, for example those with Recorded Time or Last Access Time, are left out)
  datetime (UTC)              timestamp_desc              source  message
  2026-11-12T18:36:09.871204  Content Modification Time   LOG     Starting restore-show.service
  2026-11-12T18:36:10.401902  Creation Time               FILE    EXT:/srv/show/sky.json
  2026-11-12T18:36:10.402113  Metadata Modification Time  FILE    EXT:/srv/show/sky.json
  2026-11-12T18:36:10.634410  Content Modification Time   LOG     Finished restore-show.service

The fifth row lies outside the window, eight months earlier
  2026-03-02T22:05:09.000000  Content Modification Time   FILE    EXT:/srv/show/sky.json""",
            pitfall="pinfo.py lists only the parsers that produced events. A parser that is missing from this list says nothing about the user. Check whether the file exists in the image, whether the parser was active and whether it left warnings. Only then can 'no entries' mean that the source was empty.",
            check=q("pinfo.py shows no events from browser databases. It also lists 14 extraction warnings for files below one browser profile. What do you write for now?",
                    "The browser data were not read successfully, and the cause is still open",
                    ["The user of this profile did not visit any page in the whole period", "The browser history was deleted, and the time of the deletion is still open", "The profile holds no history, because Plaso reads every browser format"],
                    "The warnings show that the tool had problems with these files. The missing events then describe the extraction and not the user. Read the warnings and open a copy of the database with a second tool. A deletion is possible, but nothing here shows one.", 3, covers="absence-not-proof"),
            diagram=flow("From an image to a filtered timeline", "Five steps: the image with its hash value, log2timeline.py that extracts the timestamps, pinfo.py that shows counts and warnings, psort.py that sorts and filters, and your own table with the clock correction.",
                         [("Image", "server.E01, checked by its hash value"), ("log2timeline.py", "Parsers write events to server.plaso"), ("pinfo.py", "Events for each parser, extraction warnings"), ("psort.py", "Sort, combine duplicates, filter, write CSV"), ("Your table", "Clock correction, meaning and reference for each row")]),
        ),
        lesson(
            "Correlation, gaps and a second explanation",
            [
                "To correlate records means to connect them through a value that both contain. A process ID is such a value if you combine it with the host and the start of the system. A session number, a request ID, an inode number or an address with its port can serve as well. Closeness in time is a weak link, because a busy server writes many rows in one second. Note the connecting value beside every link. Start from an anchor, which is an event that matters for the question and that you can date well. In the example, the anchor is the moment at which sky.json was created on the server. From there, read a few minutes in both directions and follow one value at a time into the next source.",
                "Within one clock, the order of the rows is reliable as long as nobody set the clock back. The systemd journal offers a check, because its entries also carry the ID of the system start, called boot ID, and a counter that a changed clock does not affect. Between two clocks, compare the corrected intervals. In the example, the control room is opened at 18:32:22 and the server writes its first line at 18:36:02. These values are uncertain by a few seconds and lie 220 seconds apart, so their order is settled. Without the correction, the door would open 29 seconds after the start of the server. The story would then be the opposite one: somebody enters a room in which the server is already running.",
                "A gap is a period in which a source has no records. Find out which kind it is. If the computer was shut down and started again, the next entry of the journal has a new boot ID. After standby the boot ID is still the old one. If the source was running but not set to record this type of event, its other entries continue. If old records were overwritten, the log begins after the period that you need. If a parser failed, pinfo.py may show warnings. A quiet period is something else, because regular entries such as those of an hourly job still appear. State a gap with its start, its end and its cause as far as you know it. What happened inside it stays open for this source. Other sources, each with its own clock, may cover the same period.",
                "A timeline shows order, and order is not cause. Write down at least two explanations and look for a record that separates them. In the example, the first explanation is the job restore-show.service. Its timer missed a run while the server was off, and a systemd timer with the setting Persistent=true makes up for a missed run after the start. The second explanation is the account wren, which logged in over the network with SSH on the same morning. That login came almost two minutes after the change, by the same clock, so this session did not cause it. The job remains. The link is supported and not confirmed, because no record names the file that the job wrote. The archive of the job is the next thing to examine.",
            ],
            example="""
UTC, 12 Nov 2026     Clock      Record (teaching data)
-------------------  ---------  ------------------------------------------------------------------
03:28                player     loads sky.json, version 9 (the log stores minutes)
17:05:48             server     last journal entry before the gap
18:32:22, +/- 2 s    door       control room opened with badge 114 (stored as 11:36:31)
18:36:02             server     first journal entry with a new boot ID
18:36:09 - 18:36:10  server     restore-show.service starts and finishes
18:36:10.402         server     sky.json is created, with an mtime of 2 March
18:38:02             server     SSH login of account wren
18:52:40             ticket PC  group of 28 visitors checked in (stored as 10:52:40, rule UTC-08:00)
19:28                player     loads sky.json, version 7 (the log stores minutes)

Player        the computer at the projector, which loads sky.json from the server
Clocks        server, player and ticket PC less than 1 s wrong on 13 Nov; door corrected
Gap           server journal, 17:05:48 to 18:36:02, 1 h 30 min 14 s; restarted, reason unknown
Confirmed     sky.json was replaced between 03:28 and 19:28, by the server clock at 18:36:10
Supported     the restore job put version 7 in place
Contradicted  the SSH session of wren caused the change: it began later on the same clock
Inconclusive  why the server stopped: switched off, a power failure or a crash""",
            pitfall="Do not turn neighbours into causes. One row directly above another shows only that its time is smaller. Look for a value that connects the two records, or write that the link is an assumption.",
            check=q("The journal of a server has no entries from 02:10 to 05:25, and the entry at 05:25 has a new boot ID. The logs of a router and of a door system continue during these hours. What do you report?",
                    "The server was started again after a gap in its journal; the reason is open",
                    ["The entries of this period were deleted; the person who did it is unknown", "Nothing happened in the network from 02:10 until the restart of the server at 05:25", "A time service moved the clock of the server forward from 02:10 to 05:25"],
                    "A new boot ID shows a new start of the system. It does not show whether the power failed or somebody switched the server off. A clock that only jumps forward keeps the boot ID. A deletion needs signs of its own, and the other sources did record activity.", 4),
            diagram=timeline("The morning in UTC after the correction", "A timeline of 12 November 2026 in UTC. The server journal stops at 17:05, the control room is opened at 18:32, the server starts at 18:36 and sky.json is replaced seconds later. The account wren logs in after that, and the player loads version 7 at 19:28.",
                             [("17:05:48", "Server journal stops, the gap begins", "warn"), ("18:32:22", "Control room opened with badge 114, corrected by 249 s", "data"), ("18:36:02", "Server starts with a new boot ID, the gap ends", "warn"), ("18:36:10", "sky.json is replaced while the restore job runs", "key"), ("18:38:02", "SSH login of account wren", "data"), ("19:28", "Player loads version 7, resolution one minute", "key")]),
        ),
    ],
    artifacts=[
        artifact("File times (MACB)", "Record that the file system keeps for each file: inode on Linux and macOS, MFT record on NTFS", "When content and metadata last changed, by the clock of the system or by a value that a tool carried over.", "The modification time can come from the source of a copy. None of the times names a process or a person."),
        artifact("Web server access log", "For example /var/log/apache2/access.log or /var/log/nginx/access.log", "Address, request, status and a time with offset for each request.", "Apache's common format notes the arrival of a request and nginx its end. Behind a proxy, the address can be that of the proxy."),
        artifact("systemd journal", "/var/log/journal or /run/log/journal", "Messages with reception time, boot ID and a monotonic counter, which shows the order within one system start.", "The reception time is usually a little later than the event. In volatile storage, the journal is lost at a restart."),
        artifact("Windows event 4616", "Security.evtx", "Changes of the system time with the previous and the new time in UTC, the account and the process.", "Many entries are normal corrections by the time service, and the log reaches back only for a limited time."),
        artifact("Windows time zone setting", "SYSTEM hive, Control\\TimeZoneInformation", "The zone name and the difference to UTC in minutes that the computer used at the time of collection.", "It does not show earlier settings, and the name of a zone is not a location."),
        artifact("Clock comparison", "Your notes or a photo from the collection", "Device time and reference time at the same moment, from which you calculate the seconds ahead.", "It is valid for that day. If the clock was set or corrected earlier, the error was different before."),
        artifact("Body file", "Output of fls -m, input of mactime", "The file system times of an image, including those of deleted names that fls can still list.", "It holds file system times only. A value given with -s has already been subtracted from them."),
        artifact("Plaso storage file", "The .plaso file that log2timeline.py writes", "Extracted events, processed sources, details of each run and the extraction warnings.", "It is a derived file. It holds only what the parsers could read, and clock errors are still inside."),
    ],
    note=case_note(
        "When time servers said it was the year 2000",
        "On 19 November 2012, time servers at USNO.NAVY.MIL gave the year 2000 as the current year between 21:07 and 21:59 UTC. Four days later, Microsoft published a post about the effect on Windows domains. Domain controllers hold the accounts of a domain. Those with Windows Server 2003 had no limit for such a correction by default, so they could adopt the wrong time. Controllers with Windows Server 2008 and later ignore a sample that differs by more than 48 hours from their own time. Microsoft names a clue for affected controllers: events from the year 2000 that are bracketed by events from 2012 in the event log. The post also lists consequences. Replication between controllers stopped with event 2042, because the last success seemed to be years ago, and Kerberos authentication failed. A domain could also move back to the year 2000 and then return to the current time.",
        "Sorted by time, the records of such an hour stand twelve years too early, and a filter for November 2012 hides them. Compare the order of record numbers with the order of times before you filter by date.",
        ("Microsoft: Fixing When Your Domain Traveled Back In Time (first published in 2012)", "https://techcommunity.microsoft.com/blog/coreinfrastructureandsecurityblog/fixing-when-your-domain-traveled-back-in-time-the-great-system-time-rollback-to-/255877"),
    ),
    challenge=challenge(
        "Work on the investigation The Unauthorized Account without a guide. Begin with a table of the sources. For each one, note the clock, the zone rule, the resolution, the clock error and the meaning of its time. Bring the records that matter into one timeline in UTC and keep the stored values beside the results. Choose an anchor, follow connecting values into the other sources and mark every gap. Then write two explanations for the account and the record that would separate them. Finish with a conclusion that names its confidence and its open points.",
        [
            "Every row has a stored value, a UTC value, a source reference and the meaning of its time.",
            "Each correction for zone or clock error states its direction and the measurement behind it.",
            "At least one gap is described with start, end, kind and the sources that cover it.",
            "Every link between two sources names the value that connects them.",
            "The conclusion separates accounts and devices from persons and gives a confidence for each statement.",
        ],
    ),
    practice=[
        q("nginx passes a request to an Apache server. The nginx log shows it at 14:20:32, and the Apache log shows the same request ID at 14:19:52. Both clocks were checked and are right. What explains the difference?",
          "Apache notes when the request arrives, and nginx notes when it is finished",
          ["The clock of the nginx host is 40 s ahead, and the check of it failed", "These are two requests, because one request has only one time in all logs", "Apache writes its lines in advance, before the request reaches the server"],
          "The common format of Apache uses the time at which the request was received. nginx writes its line when processing ends, so a request of 40 seconds gives this difference. The shared request ID shows that it is one request, and the checked clocks speak against a clock error.", 1),
        q("A colleague left the note 'camera clock, offset -48 s' and cannot be reached. The camera is no longer available. How do you treat its record of 09:15:10?",
          "State an uncertainty of 48 s in both directions until the meaning of the sign is known",
          ["Add 48 s, because a minus sign always means that the clock of the camera was slow", "Subtract 48 s and name the colleague in the timeline as the source of the correction", "Use the time as it is, because an error of less than one minute cannot change an order"],
          "The sign alone does not tell whether the camera was ahead or behind, because NTP and fls use opposite signs. The true time is therefore 48 s earlier or later. Such an error can reverse the order of two events, so it cannot be ignored.", 2),
        q("On one server, a request for /export and the creation of export.csv are 0.3 seconds apart. Which further detail connects the two records best?",
          "The same request ID in the web log and in the log of the program that wrote the file",
          ["A third record from the same second that shows a login of an administrator account", "A size of export.csv that is plausible for a complete export of the whole database", "The output of a second timeline tool that lists the two records in the same order"],
          "A shared value ties both records to one action. More records from the same second show only that the server was busy. A plausible size fits many explanations, and a second tool reads the same two times again.", 4),
    ],
    exam=[
        q("On a shared drive, 412 drawings have modification times between 02:14:03 and 02:14:41 on a Sunday. The manager concludes that an employee edited them that night. What do you answer?",
          "A program wrote or set these times. Who started it stays open",
          ["Somebody with write access to the drive edited the drawings during that night", "The times were falsified, because nobody can edit 412 drawings in 38 seconds", "An employee edited the drawings. Only the exact minute stays open"],
          "Any process that writes a file changes its modification time, and many tools set it to a stored value. 412 files in 38 seconds point to a job, a synchronisation or a restore. Such a pattern is ordinary, so it does not show falsification either. Job logs and session records are the next step.", 1, covers="mtime-not-activity"),
        q("Terminal T4 recorded a cancellation at 14:03:10 UTC, and its clock was 140 s ahead. The server, whose clock was right, recorded the payment at 14:01:30 UTC. What was the real order?",
          "The cancellation came first, 40 s before the payment",
          ["The payment came first, 100 s before the cancellation", "The payment came first, 240 s before the cancellation", "The order is open, because the two clocks were not equal"],
          "A clock that is ahead shows a time that is too late, so 140 s are subtracted: 14:03:10 becomes 14:00:50. That is 40 s before the payment. The stored values suggest 100 s in the other direction, and adding the error gives 240 s. The clocks differ by a known amount, so the order can be decided.", 2, covers="clocks-matter"),
        q("A ticket PC in Vancouver wrote '2026-11-12 10:50:02 program started' to its own log. The event log of the same PC has this start at 18:50:02 UTC. The legal offset on that day was UTC-07:00. Which offset do you use for the PC's own log?",
          "UTC-08:00, because the two records show the rule that this PC applied",
          ["UTC-07:00, because the law decides which offset was valid in the city", "UTC-07:00, together with a note that the clock of the PC was one hour slow", "UTC-08:00, because every computer in Vancouver uses this offset in November"],
          "Both records describe one start and differ by eight hours, so the PC still used the old rule. A slow clock would shift both records by the same amount and leave this difference unchanged. The legal offset tells you what other clocks showed. A computer with the update uses UTC-07:00 in November, so the old rule is no general answer.", 2),
        q("You run log2timeline.py without -z on a folder that holds only one text log from a machine in Tokyo (UTC+09:00). Its lines carry no zone. What is wrong with the rows in the output?",
          "They are nine hours too late, because the local times were read as UTC",
          ["They are nine hours too early, because the offset was subtracted twice", "They are in the zone of your own computer, which Plaso uses by default", "They are missing, because Plaso skips every line that has no time zone"],
          "Plaso takes the zone from the source data where possible and uses UTC otherwise. A folder with one log gives no hint. 18:00 in Tokyo is 09:00 UTC, but the row shows 18:00 UTC. Repeat the extraction with -z Asia/Tokyo.", 3),
        q("A badge reader stores only minutes and shows 09:14. A server log records the deletion of a file at 09:14:37. Both clocks were checked and are right. What can you say about the order?",
          "It stays open until another record decides it",
          ["The badge came first, because 09:14 means 09:14:00", "The deletion came first, because its time is more exact", "The two events happened at the same moment"],
          "The value 09:14 stands for any moment from 09:14:00 to 09:14:59, and the deletion lies inside this interval. A timeline tool still prints one row above the other, but that order comes from the sorting rule. More digits do not make an event earlier or later.", 4),
    ],
    sources=[
        ("Plaso documentation: log2timeline, pinfo, psort and event filters", "https://plaso.readthedocs.io/en/latest/"),
        ("inode(7): file timestamps on Linux", "https://man7.org/linux/man-pages/man7/inode.7.html"),
        ("Apache HTTP Server 2.4: mod_log_config", "https://httpd.apache.org/docs/2.4/mod/mod_log_config.html"),
        ("Microsoft: File Times", "https://learn.microsoft.com/en-us/windows/win32/sysinfo/file-times"),
        ("IANA time zone database: news of all releases", "https://data.iana.org/time-zones/tzdb/NEWS"),
        ("Microsoft: British Columbia 2026 time zone update", "https://techcommunity.microsoft.com/blog/dstblog/british-columbia-2026-time-zone-update-available-now/4564507"),
        ("Buchholz and Tjaden (2007): A brief study of time", "https://doi.org/10.1016/j.diin.2007.06.004"),
    ],
    python=[],
)
