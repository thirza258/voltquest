"""DF-201 Windows Forensics I: Events, Registry and Execution."""

from ..dsl import artifact, case_note, challenge, course, layout, lesson, q, tree

COURSE = course(
    "DF-201",
    summary="Read Windows event logs, registry hives, Prefetch files and Jump Lists. Link an account to a logon session and a started program, and say what each record keeps, overwrites and cannot show.",
    objectives=[
        "Link a logon, its privileges and its processes through the Logon ID in the Security log.",
        "Check audit policy, log size and record numbers before you interpret a missing event.",
        "Read Run keys, UserAssist and USB entries from offline registry hives with the right time values.",
        "Interpret run counts and run times in Prefetch files and the entries of Jump Lists.",
        "Confirm the execution of a program with at least two independent artifacts.",
    ],
    lessons=[
        lesson(
            "Event logs, logon sessions and process starts",
            [
                r"Windows writes events into channels. The classic channels are System, Application and Security, and many components have a channel of their own under Applications and Services Logs. Each channel is a file with the extension .evtx, by default in C:\Windows\System32\winevt\Logs. A record has a system part and a data part. The system part names the provider, the EventID, the EventRecordID, the channel, the computer and the creation time, which the XML view writes in UTC with a Z at the end. The data part holds named fields such as TargetUserName. An event number has a meaning only together with its provider and channel, so cite all three. Read the XML view when you can, because the formatted text uses other labels than the field names.",
                "Event 4624 in the Security log records a successful logon. Windows writes it on the computer that was accessed, not on the computer where the person sat. The field LogonType says how the session was created: 2 is a logon at the console, 3 a network logon such as access to a shared folder, 5 a service and 10 a Remote Desktop session. Event 4625 records a failed attempt. Its SubStatus gives the reason, or its Status if SubStatus is 0x0. The codes separate an unknown user name (0xC0000064) from a wrong password (0xC000006A), a disabled account (0xC0000072) and a locked account (0xC0000234). Event 4648 appears when a program uses other credentials explicitly, for example through the runas command. The fields IpAddress and WorkstationName can be empty, because their content depends on the logon protocol.",
                "The Logon ID ties records together. The TargetLogonId of event 4624 returns as SubjectLogonId in event 4672, which lists the special privileges of a new session, in event 4688 for a started process and in event 4720 for a new user account. Event 4647 records a logoff that the user started, and event 4634 the end of a session. A Logon ID is unique only until the computer restarts, so quote the computer and the period with it. Two details need care. An administrator under User Account Control gets two sessions, and TargetLinkedLogonId in each event 4624 names the other one. When a system process starts a program for a user, event 4688 on Windows 10 and later shows the user's session in TargetLogonId and the system's own session in SubjectLogonId.",
            ],
            example=r"""COUNTER-02, Security log, 17 March 2026, times in UTC
Time      Event  Link                       Other fields
08:21:40  4624   TargetLogonId  0x7C41E9    LogonType 2, TargetUserName l.barros
08:26:41  4688   SubjectLogonId 0x7C41E9    NewProcessName E:\tools\pricelist.exe
                                            ParentProcessName C:\Windows\explorer.exe
08:58:03  4647   TargetLogonId  0x7C41E9    TargetUserName l.barros

Supported:  a console session of the account l.barros started E:\tools\pricelist.exe at 08:26:41.
Open:       who used the account, and what the program did after its start.""",
            pitfall="Do not read logon type 3 as a person at a keyboard. A mapped drive, a backup job or a monitoring tool creates network logons without any person at work. State the logon type, the source fields and the fields that are empty.",
            check=q("On the file server FILES-01 you find event 4624 with LogonType 3 for the account r.osei at 02:10 UTC. WorkstationName is empty. Which sentence fits this record?",
                    "The account r.osei was authenticated by FILES-01 over the network at 02:10 UTC",
                    ["The user r.osei sat at the console of FILES-01 at 02:10 UTC and signed in there by hand", "The record was altered afterwards and lost the name of the workstation", "The server refused an attempt by r.osei at 02:10 UTC and recorded its type"],
                    "Type 3 is a successful network logon to the computer that wrote the event. The person may have been somewhere else, or no person was involved. Empty source fields are normal for some protocols, and refused attempts are event 4625.", 1),
            diagram=tree("Logon types in event 4624", "A tree that groups the logon types of event 4624: at the computer with types 2, 7 and 11, over the network with types 3, 8 and 10, without a person with types 4 and 5, and type 9 for other credentials.",
                         [("LogonType", [("At the computer", ["2 Interactive", "7 Unlock (also a resumed remote session)", "11 CachedInteractive"]), ("Over the network", ["3 Network", "8 NetworkCleartext", "10 RemoteInteractive"]), ("Started by the system", ["4 Batch (scheduled task)", "5 Service"]), ("Other credentials", ["9 NewCredentials"])])]),
        ),
        lesson(
            "Audit policy, retention and missing events",
            [
                "An event exists only if the audit policy asked for it. Microsoft publishes the defaults of current client versions. Successful and failed logons are audited since Windows 10 version 1809, while earlier versions recorded only successes. Logoff, special logon and changes to user accounts are recorded when they succeed. Process creation is not audited by default, neither on clients nor on servers, and the same is true for file access. Even with process auditing the field CommandLine of event 4688 stays empty until a second policy switches it on. Find out the effective policy of the examined computer before you interpret an empty search result. Event 4719 records each change of the audit policy, and Windows writes it whatever the settings are.",
                "Several records come from other mechanisms. The Service Control Manager writes event 7045 into the System log when a service is installed, with service name, file name, start type and account. The Security log can record the same installation as event 4697, which also contains the Logon ID of the installer, but only if the subcategory Security System Extension is audited. When the Security log is cleared, Windows writes event 1102 into the emptied log with the account and its Logon ID. Clearing another log leaves event 104 in the System log. Event 1100 means that the event log service stopped, and that happens at every normal shutdown as well.",
                r"Logs have a fixed size. Microsoft's policy documentation names 20 MB as the default of the Security log, which then overwrites its oldest records. Administrators can set more, and the CIS Benchmarks for Windows ask for at least 196,608 KB. Assume 1 KB per record: 20 MB then hold 20,480 records, and a computer that writes ten events per second replaces all of them in 34 minutes. The values MaxSize and Retention below HKLM\SYSTEM\CurrentControlSet\Services\Eventlog show the local settings, which a group policy can override. Each record also carries an EventRecordID that grows by one within its channel. Note the first number, the last number and the count, because a hole in the sequence needs an explanation. A filtered export, a damaged file or a deletion can cause it. In the samples that Microsoft publishes the numbers go on after the log was cleared. Treat that as an observation on samples, not as a rule.",
                "PowerShell keeps its own record. Windows PowerShell 5.1 writes script blocks as event 4104 to the channel Microsoft-Windows-PowerShell/Operational. PowerShell 7 uses PowerShellCore/Operational, after its event provider was registered. Complete script block logging is a policy that is off by default. Without it, PowerShell still logs blocks whose content is typical for malicious scripts, unless the policy was set to disabled. ScriptBlockText holds the code, ScriptBlockId connects its parts, and MessageNumber with MessageTotal shows whether you have all of them. By default a block is logged only the first time it is used, so the number of events is not the number of runs. The event shows code that PowerShell processed. It does not show that every branch ran or that the script succeeded.",
            ],
            example=r"""Export of the Security log from COUNTER-02
First record    88,214   2026-03-10 06:02:11Z
Last record     97,940   2026-03-17 16:40:55Z
Expected        97,940 - 88,214 + 1 = 9,727 records
Present                               9,611 records
Missing                                 116 records, numbers 93,002 to 93,117
Neighbours      93,001 at 2026-03-13 11:04:19Z and 93,118 at 2026-03-13 11:52:47Z

Finding:  116 consecutive records are absent from this export. The gap lasts 48 min 28 s at most.
Next:     compare with the original .evtx file, with forwarded copies and with the System log.""",
            pitfall="Do not write that no program was started because event 4688 is missing. With default settings Windows does not write this event at all. Say what was audited, which period the log still covers, and which other artifact you checked.",
            check=q("The oldest record in a Security log is event 1102 from 19:05 UTC. Its SubjectUserName is t.adeyemi. What does the record support?",
                    "The log was cleared at 19:05 UTC under the account t.adeyemi",
                    ["The log reached its maximum size at 19:05 UTC and started again from the beginning", "The user t.adeyemi wanted to hide an attack that took place before 19:05 UTC", "The computer was shut down in the normal way at 19:05 UTC by t.adeyemi"],
                    "Event 1102 is written when the Security log is cleared, and it names the account. A full log overwrites its oldest records, and a shutdown leaves event 1100. The reason for clearing is not in the record. Administrators also clear logs without any bad intention.", 2),
        ),
        lesson(
            "Registry hives, keys and their times",
            [
                r"The registry is stored in hive files. SYSTEM, SOFTWARE, SECURITY and SAM lie in C:\Windows\System32\config. Every user has an NTUSER.DAT in the profile folder, and Windows loads it as HKEY_CURRENT_USER (HKCU). The hives of the computer appear below HKEY_LOCAL_MACHINE (HKLM). Collect the transaction logs with the extensions .LOG1 and .LOG2 too. Research on the format shows that since Windows 8.1 the newest changes can wait in these logs for up to an hour before they reach the hive file, so a tool that ignores the logs shows an older state. An offline SYSTEM hive has no CurrentControlSet, because Windows creates that link while it runs. The value Current below the key Select gives the number. The value 1 means ControlSet001.",
                r"Each key has one time. Microsoft describes it as the last time that the key or any of its values was modified. Single values have no time of their own. This matters for autostart entries. HKLM\Software\Microsoft\Windows\CurrentVersion\Run applies to every user who logs on, and the same path below HKCU applies to one user. If the key holds four programs and its time is 14:05, one program may have been added at 14:05, or a fifth one was removed. Entries in RunOnce are deleted before their command runs, unless the name starts with an exclamation mark, so an empty RunOnce key is normal. A Run entry shows a configured start. It does not show that the program file existed or that the program ran.",
                r"UserAssist belongs to one account. Explorer keeps it in NTUSER.DAT below Software\Microsoft\Windows\CurrentVersion\Explorer\UserAssist. The subkey {CEBFF5CD-ACE2-4F4F-9178-9926F41749EA} counts programs, and {F4E57C4B-2036-45F0-A9AB-443BCFE33D9F} counts shortcuts. The value names are encoded with ROT13, which moves every letter by 13 places and leaves digits and signs unchanged. On Windows 7 and later the data has 72 bytes. This layout comes from research, not from a Microsoft specification. The counter has a known weakness: Microsoft's incident response team reports that Open file location on Windows 10 and later raises the run count and the last run time although the program does not start. A focus time above zero is a better sign of real use.",
                r"USB storage leaves an entry in the SYSTEM hive below Enum\USBSTOR. The key name gives vendor, product and revision, and the subkey below it holds the serial number. The properties of the device record the first installation and, since Windows 8, the last arrival and the last removal, all in UTC. Windows also logs the installation of the device in C:\Windows\INF\setupapi.dev.log, and that text file uses local time. Two limits matter. A device without a serial number gets an identifier that depends on the port, so one stick can appear twice, and some makers give the same number to every unit. The entry also belongs to the computer. It shows that a device was connected, but it names no user and no copied file.",
            ],
            example=r"""UserAssist value from the NTUSER.DAT of l.barros, subkey {CEBFF5CD-...}\Count
Stored name     R:\gbbyf\cevpryvfg.rkr
After ROT13     E:\tools\pricelist.exe

Offset  Bytes                      Field        Value
4       03 00 00 00                run count    3
12      08 DC 02 00                focus time   187,400 ms = 3 min 7.4 s
60      80 B6 E4 C7 E7 B5 DC 01    last run     2026-03-17 08:26:41Z

Reading:  Explorer counted three starts for this account, the last one at 08:26:41 UTC.
Check:    event 4688 in the Security log has the same path and the same second.""",
            pitfall="Do not connect a USB device with a person through USBSTOR alone. The key says that this computer saw the device. The account comes from other sources, for example from a logon session that was active at the time, or from traces in a user's own NTUSER.DAT.",
            check=q("On a Windows 11 computer UserAssist lists an archive tool with run count 1, focus time 0 and a last run time of 11:20 UTC. What is the careful reading?",
                    "The program may not have started, so a second trace is needed",
                    ["The program ran once at 11:20 UTC and was closed again at once", "The program ran in the background all day, so it did not receive the focus", "Another account of this computer may have started the program at 11:20 UTC"],
                    "On Windows 10 and later the command Open file location can raise the count and the time without a start. A count of 1 with no focus time therefore needs support, for example from Prefetch. UserAssist is stored per account, so it does not mix users.", 3),
            diagram=layout("UserAssist data on Windows 7 and later", "A strip of the 72 bytes of a UserAssist value: a field of unclear meaning at offset 0, run count at 4, focus count at 8, focus time at 12, other data from 16, last run time at 60 and four closing bytes at 68.",
                           [("0 Unclear", "4 bytes, sources disagree", 4, "meta"), ("4 Run count", "4 bytes", 4, "key"), ("8 Focus count", "4 bytes", 4, "data"), ("12 Focus time", "4 bytes, milliseconds", 4, "key"), ("16 Other data", "44 bytes, not needed here", 12, "free"), ("60 Last run", "8 bytes, FILETIME in UTC", 8, "key"), ("68 End", "4 bytes, zero", 4, "meta")]),
        ),
        lesson(
            "Prefetch, Jump Lists and a confirmed execution",
            [
                r"Prefetch speeds up the start of programs. Windows watches about the first ten seconds of a start and stores in C:\Windows\Prefetch what was loaded. The file name joins the program name, cut to 29 characters, with eight hexadecimal digits that are calculated from the path. The same program in two folders therefore gets two files. Inside are the run count, the files and folders that were loaded, the volume with its serial number and the last run times. Windows 8 and later keep the last eight times, and older versions only one. The creation time of the .pf file is a good estimate of the first run, up to ten seconds late. Windows 10 and later compress the file. The format is known from research, because Microsoft has not published it.",
                r"Ask first whether the source could exist. According to Microsoft's guidebook for incident responders, Prefetch is on by default on desktop editions and off on Windows Server. The value EnablePrefetcher below HKLM\SYSTEM\CurrentControlSet\Control\Session Manager\Memory Management\PrefetchParameters controls it: 0 is off, 1 covers programs, 2 covers the boot, and 3 covers both. Windows 7 also switched it off on fast solid-state system disks. Since Windows 8 up to 1,024 files are kept, and the oldest are removed first. A Prefetch file stays when the program is deleted, so it can name a program that no longer exists. It does not name the account that started it.",
                r"Jump Lists belong to an account again. Since Windows 7 the taskbar offers recent items for each program. The automatic lists lie in AutomaticDestinations below %APPDATA%\Microsoft\Windows\Recent, one file per application identifier. Research shows a compound file with one shortcut per item and a stream called DestList, which adds the time of last use, the computer name and a pin mark. Programs store their own categories in the folder CustomDestinations. Microsoft documents when the Shell adds an item: a user opens it through Explorer, or uses the common file dialog to open, save or create it. An entry shows that the account used the item in that program. It does not show that anybody read the content.",
                "Call an execution confirmed when two independent artifacts agree. Each source adds a different part. Event 4688 gives the account, the session and the second. Prefetch shows that the program started on this computer, and how often. UserAssist gives the account and the way through Explorer, and a Jump List names a file that was used with the program. Other sources are weaker: Microsoft's guidebook treats AmCache and Shimcache as evidence that a file was present, not that it ran. Write the level of support into your sentence, such as confirmed by two sources, indicated by one source, or not decidable. Then explain the differences. Prefetch counts the starts of all accounts, so five runs there and three runs in UserAssist are no contradiction.",
            ],
            example=r"""Question: was E:\tools\pricelist.exe started on 17 March 2026, and by which account?

Source                    Time (UTC)  Account   What it adds
Security log, 4688        08:26:41    l.barros  session 0x7C41E9, full path, parent process
Prefetch, newest run      08:26:41    none      the program started here, run count 5
UserAssist                08:26:41    l.barros  3 runs of this account through Explorer
Jump List of the program  08:31:07    l.barros  tariff-2026.csv was opened, saved or created

Confirmed:  the program ran in a session of l.barros at 08:26:41.
Open:       two runs that UserAssist does not count, from another account or a command prompt.""",
            pitfall="Do not count two parsers as two sources. If a second tool reads the same Prefetch file and shows the same time, you have checked the first tool. The event itself still rests on one artifact.",
            check=q("The Prefetch file of BACKUP.EXE on a shared computer lists a run at 22:14 UTC. Three people have accounts, and process creation was not audited. Which source can add the account?",
                    "UserAssist in each NTUSER.DAT, if Explorer started the program",
                    ["The volume serial number in the same Prefetch file, which belongs to one user", "The key USBSTOR in the SYSTEM hive, which lists the owner of each device", "The hexadecimal digits in the file name, which are calculated from the account"],
                    "Prefetch belongs to the computer and names no account. UserAssist is stored in the hive of each user and has its own last run time. It misses starts that did not go through Explorer, so an empty result would not exclude an account.", 4),
        ),
    ],
    artifacts=[
        artifact("Security event log", r"C:\Windows\System32\winevt\Logs\Security.evtx", "Logons, failed attempts, privileges, account changes and, if audited, process starts, linked by the Logon ID.", "Depends on the audit policy. When its maximum size is reached, the oldest records are overwritten. It names accounts, not people."),
        artifact("System event log", r"C:\Windows\System32\winevt\Logs\System.evtx", "Installed services (7045), cleared logs (104), starts and stops of the computer.", "Event 7045 shows the installation of a service, not that the service worked or what it did."),
        artifact("PowerShell operational log", "Channel Microsoft-Windows-PowerShell/Operational, event 4104", "The text of script blocks that PowerShell processed, with an identifier that joins the parts.", "Complete only with the script block logging policy. Repeated use of a block is not logged by default."),
        artifact("Run and RunOnce keys", r"SOFTWARE hive and NTUSER.DAT, Microsoft\Windows\CurrentVersion", "Programs that are configured to start when a user logs on.", "Shows configuration, not execution. One time for the whole key, not for each value."),
        artifact("UserAssist", r"NTUSER.DAT, Explorer\UserAssist\{GUID}\Count", "Programs and shortcuts that one account started through Explorer, with run count, focus time and last run.", "Starts from a command line or by a service are missing. Open file location can raise the count on Windows 10 and later."),
        artifact("USBSTOR", r"SYSTEM hive, ControlSet00N\Enum\USBSTOR", "USB storage devices that this computer has seen, with first installation, last arrival and last removal.", "Names no user and no files. Serial numbers can be missing or shared by many devices."),
        artifact("Prefetch files", r"C:\Windows\Prefetch\*.pf", "A program start on this computer, the run count, up to eight run times and the files that were loaded.", "Off by default on Windows Server. It has no account, and old files are removed when there are more than 1,024."),
        artifact("Jump Lists", r"%APPDATA%\Microsoft\Windows\Recent\AutomaticDestinations and CustomDestinations", "Files that an account opened, saved or created with a program, with times and target paths.", "An entry does not separate opening from saving. The user or a cleaning tool can empty the lists."),
    ],
    note=case_note(
        "Testing UserAssist on three Windows versions",
        "A study presented at the conference SECRYPT in 2017 tested how UserAssist counts. The authors used six test computers, three physical and three virtual, with Windows 7, Windows 8 and Windows 10 version 1607. Starting Notepad from the Start menu created two entries, one for the program and one for its shortcut. With Run as administrator from the Start menu the count of the program rose by three and the count of the shortcut by one. An installer that was started from a USB drive left an entry with run count one and focus time zero. Entries stayed after a program was uninstalled. When the authors deleted the entry of WordPad, which had reached a count of 13, the next start created a new entry with a count of 1. New accounts already had default entries that shared one time. The authors recommend comparing UserAssist with other artifacts such as Prefetch.",
        "A counter is a measurement with rules of its own. Test the rules on the same Windows version before you translate a number into a number of starts.",
        ("Program Execution Analysis using UserAssist Key in Modern Windows (SECRYPT 2017)", "https://www.scitepress.org/Papers/2017/64167/64167.pdf"),
    ),
    challenge=challenge(
        "Work on the investigation The Unauthorized Account without the guide. Let the Logon IDs lead you. Start from the record that concerns the account in question, follow its Logon ID to the session that produced it, and list what this session did before and after. Before your first search, write down which events the computer was able to record.",
        ["The notes state the audit settings, the covered period and the first and last record number of each log.", "Every action is linked to a session through a Logon ID, or the missing link is named.", "Each program start is marked as confirmed by two sources, indicated by one source, or open.", "All times are in UTC, and sources with local time are marked.", "The report separates the account from the person who may have used it."],
    ),
    practice=[
        q("An administrator signs in once. The Security log shows two events 4624 in the same second with the Logon IDs 0x9A1F20 and 0x9A1F55, and TargetLinkedLogonId in each names the other. How do you read this?",
          "One sign-in created two linked sessions",
          ["Two people used the same account in the same second", "One of the two records is a copy of the other record", "The first attempt failed and the second one was successful"],
          "User Account Control gives an administrator a limited and an elevated session, and each event names the other. Search for later events under both Logon IDs. A failed attempt would be event 4625.", 1),
        q("The key USBSTOR shows one stick model under two different identifiers. The maker states that this model has no serial numbers. What belongs in the report?",
          "One stick in two ports and two sticks are both possible",
          ["Two sticks were connected, one for each identifier", "One stick was connected, and Windows stored it twice", "The key was edited after the device had been removed"],
          "Without a serial number the identifier depends on the port, so one device can appear twice. The same picture results from two devices. Only further traces, such as volume serial numbers, can separate the two explanations.", 3),
        q("The Jump List of a text editor contains offer-draft.txt for the account p.nowak. The user says that the file was only saved and never opened again. Which statement fits the evidence?",
          "The entry fits what the user says, because saving also creates it",
          ["The entry disproves what the user says, because only opening creates it", "The entry disproves what the user says, because the editor logs each reading", "The entry has no value, because the list mixes all users of the computer"],
          "The Shell adds an item when a user opens, saves or creates it through the common dialog. The entry shows use, not reading. The list is stored in the profile of one account, so it does have value for that account.", 4),
    ],
    exam=[
        q("Event 4688 on PRINT-01 from 9 March shows SubjectLogonId 0x3F2B10. The only event 4624 with this TargetLogonId is from 2 March, and the server restarted on 6 March. Why must you not link the two records?",
          "Logon IDs are unique only until the computer restarts",
          ["A process start can be linked only through the process identifier", "SubjectLogonId and TargetLogonId never refer to the same session", "Logon IDs can be compared only between two different computers"],
          "The number belongs to a session before the restart. After it, the same number can stand for another session. Within one period between restarts, the TargetLogonId of a logon and the SubjectLogonId of later events are the normal link.", 1),
        q("A desktop computer runs with the default audit settings. A search for event 4688 returns nothing for the whole week. What can you conclude about started programs?",
          "Nothing, because this event is not recorded by default",
          ["No program was started, because each start writes this event", "The log was cleared, because a normal week contains such events", "Only system programs ran, because they are left out of the log"],
          "Process creation is not audited by default, so the empty result says nothing about programs. A cleared Security log would contain event 1102. Look at Prefetch and UserAssist instead, and state the audit settings in the report.", 2, covers="absence-not-proof"),
        q(r"An NTUSER.DAT holds four values in Software\Microsoft\Windows\CurrentVersion\Run. The key was last written at 14:05 UTC. Which statement does the time support?",
          "Something in this key was changed at 14:05 UTC",
          ["All four programs were registered at 14:05 UTC", "The newest of the four programs ran at 14:05 UTC", "The user logged on at 14:05 UTC and started all four"],
          "The time belongs to the key as a whole. A value was added, changed or removed, and the record does not say which one. A Run entry is a configured start, so the time is not a run time either.", 3),
        q("Prefetch gives SCANTOOL.EXE a run count of 12. UserAssist of the main user of the computer gives 7. Which reading is reasonable?",
          "Five starts may come from other accounts or did not go through Explorer",
          ["One of the two files was probably manipulated in order to hide five starts", "The program ran 19 times, which is the sum of the two counters", "Seven starts are real, and the other five are counting errors of Prefetch"],
          "Prefetch counts starts on the computer, and UserAssist counts what one account started through Explorer. A difference is expected. It becomes a question for further sources and is no sign of manipulation by itself.", 4),
        q("Which pair of findings gives the best support for the sentence that a program was executed on this computer?",
          "Event 4688 and a Prefetch run time that match",
          ["A Run key entry and the program file on the disk", "An AmCache entry and a Shimcache entry for the file", "Two tools that read the same Prefetch file alike"],
          "Event 4688 and Prefetch come from different mechanisms and both record a start. A Run key is configuration, AmCache and Shimcache show that a file was present, and two tools on one file are still one source.", 4),
    ],
    sources=[
        ("Microsoft: 4624(S) An account was successfully logged on", "https://learn.microsoft.com/en-us/previous-versions/windows/it-pro/windows-10/security/threat-protection/auditing/event-4624"),
        ("Microsoft: Audit policy recommendations and default settings", "https://learn.microsoft.com/en-us/windows-server/identity/ad-ds/plan/security-best-practices/audit-policy-recommendations"),
        ("Microsoft: about_Logging (Windows PowerShell 5.1)", "https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.core/about/about_logging?view=powershell-5.1"),
        ("Microsoft: Registry hives", "https://learn.microsoft.com/en-us/windows/win32/sysinfo/registry-hives"),
        ("Microsoft Incident Response: Guidance for Incident Responders (PDF)", "https://cdn-dynmedia-1.microsoft.com/is/content/microsoftcorp/microsoft/final/en-us/microsoft-brand/documents/IR-Guidebook-Final.pdf"),
        ("Windows Registry Knowledge Base: User Assist (research)", "https://winreg-kb.readthedocs.io/en/latest/sources/explorer-keys/User-assist.html"),
        ("libscca: Windows Prefetch File format (research)", "https://github.com/libyal/libscca/blob/main/documentation/Windows%20Prefetch%20File%20(PF)%20format.asciidoc"),
    ],
)
