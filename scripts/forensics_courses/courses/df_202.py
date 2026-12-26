"""DF-202 Windows Forensics II: Profiles, NTFS and User Files."""

from ..dsl import artifact, case_note, challenge, course, flow, layout, lesson, q, tree

COURSE = course(
    "DF-202",
    summary="Map a Windows user profile, compare the two sets of NTFS times, and read Recycle Bin pairs, download marks and LNK files. Tell what each source says about the life of one file, and what it leaves open.",
    objectives=[
        "Match security identifiers, profile folders and user hives to the accounts of a computer.",
        "Compare the times in $STANDARD_INFORMATION and $FILE_NAME and name the operations that fit them.",
        "Decode a $I file and pair it with its $R file to date and place a deletion.",
        "Read target times, volume serial number and machine name from an LNK file.",
        "Combine sources about one file without turning a time into a person.",
    ],
    lessons=[
        lesson(
            "The user profile and its hives",
            [
                r"Windows creates a user profile when an account logs on to a computer for the first time. The folder is normally below C:\Users. The registry links it to the account: HKLM\SOFTWARE\Microsoft\Windows NT\CurrentVersion\ProfileList has one subkey for each security identifier (SID), and its value ProfileImagePath names the folder. Start from the SID and not from the folder name. When an administrator renames an account, the folder keeps its old name, so C:\Users\temp01 can belong to an account that is called j.moreau today. The SID stays the same, and you will meet it again in event logs, in file permissions and in the Recycle Bin. An entry without a folder, or a folder without an entry, needs an explanation in your notes.",
                r"Desktop, Documents and Downloads hold what the user sees. Programs use the hidden folder AppData. AppData\Roaming (%APPDATA%) is meant for data that follows a user to other computers, AppData\Local (%LOCALAPPDATA%) stays on one computer, and AppData\LocalLow is for programs that run with low integrity. In a network with roaming profiles, Windows copies changes to a server when the user logs off. A trace in Roaming can therefore come from another computer, and data that is gone on this computer may still exist on the server. Browsers and chat programs keep their databases in AppData too. DF-207 Browser Forensics and DF-213 Application & Messaging Forensics explain them.",
                r"Two registry hives belong to each profile. NTUSER.DAT in the profile folder holds the settings of the account. UsrClass.dat in AppData\Local\Microsoft\Windows holds its file associations and most folder views of Explorer. Both have transaction logs with the extensions .LOG1 and .LOG2, which you collect as well. In NTUSER.DAT the key Software\Microsoft\Windows\CurrentVersion\Explorer\RecentDocs lists documents that were used recently, with one subkey per file extension. The value MRUListEx keeps the order as a row of 32-bit numbers, newest first. The last-write time of the key usually dates the newest entry. For the older entries you know the order but not the time.",
                r"The folder views are known as ShellBags. UsrClass.dat keeps them below Local Settings\Software\Microsoft\Windows\Shell\BagMRU, as a tree that follows the folder structure. Microsoft's guidebook for incident responders describes their value: they show that an account viewed a folder in Explorer or changed its properties, including folders on network shares and removable drives. The entries stay when the folder is deleted. The guidebook also names the limits. Files are not listed, except for archives such as ZIP files, which Explorer shows like folders. Work in a command prompt or in PowerShell leaves no entry. A ShellBag supports the statement that an account knew a folder. It does not show that a file was opened or copied.",
            ],
            example=r"""ProfileList (SOFTWARE hive)   ProfileImagePath     Account name in SAM   Folder in the image
S-1-5-21-...-1001             C:\Users\k.idris     k.idris               present
S-1-5-21-...-1003             C:\Users\temp01      j.moreau              present
S-1-5-21-...-1004             C:\Users\m.sand      none                  missing

Reading:  temp01 is the profile of j.moreau. The account was renamed after its first logon.
          The SID ending in 1004 once had a profile here. Account and folder were removed later.
Next:     search for the SID ending in 1004 in event logs, file owners and C:\$Recycle.Bin.""",
            pitfall="Do not treat a profile as proof that a person sat at this computer. Remote Desktop sessions and services that run under a user account get profiles as well. Check the logon type in the Security log, which DF-201 explains.",
            check=q(r"The UsrClass.dat of an account contains a ShellBag entry for E:\Contracts\2025. None of the seized devices has such a folder. What does the entry support?",
                    "This account used a folder with this path in Explorer",
                    ["This account copied the files of the folder to the computer", "This account deleted the folder from one of the devices", "This entry was written by another computer in the network"],
                    "ShellBags record folder views of one account, also for removable drives that are no longer there. They do not list files, copies or deletions. The missing drive is a lead: look for USB traces and LNK files with the same path.", 1),
            diagram=tree("Where a user's traces are stored", "A tree of a user profile: the hive NTUSER.DAT, the visible folders, and AppData with Local, where UsrClass.dat lies, and Roaming, where the folder Recent holds LNK files and Jump Lists. The Recycle Bin folder is a second root.",
                         [(r"C:\Users\k.idris", ["NTUSER.DAT", "Desktop, Documents, Downloads", ("AppData", [("Local", [r"Microsoft\Windows\UsrClass.dat"]), ("Roaming", [(r"Microsoft\Windows\Recent", ["*.lnk", "AutomaticDestinations"])]), "LocalLow"])]), (r"C:\$Recycle.Bin", ["S-1-5-21-...-1001"])]),
        ),
        lesson(
            "NTFS times and the change journal",
            [
                "NTFS describes every file in a record of the Master File Table (MFT). Two attributes of the record hold times. $STANDARD_INFORMATION has four of them: created, modified, MFT entry changed and accessed. $FILE_NAME holds a second set with the same four meanings. All are FILETIME values in UTC with a resolution of 100 nanoseconds. Explorer shows times from the first set and leaves out the MFT entry time. Microsoft's developer notes mark the time fields of both attributes as reserved, so the layout that forensic tools use comes from research. In $STANDARD_INFORMATION the values stand at the offsets 0, 8, 16 and 24. Many tools shorten the names of the two sets to SI and FN. DF-104 introduces the record, and DF-314 covers its internal structure.",
                "Each operation changes a typical subset. A study from 2023 measured this on Windows versions from XP to 11 and found no differences between the versions. New content sets the modified time and the MFT entry time. A rename or a move within the volume sets the MFT entry time and copies the earlier SI values into FN. A copy gets a new creation time and keeps the modified time of its source. Cut and paste in Explorer from another volume keeps the created and the modified time, and the FN values show when the file arrived. The command move works like a copy here and sets a new creation time. A modified time that is older than the creation time is therefore the normal picture of a copied file. By itself it is no sign of manipulation. A SANS poster of the same year agrees on these points, but it gives other accessed times for Windows 11. Test the version that you examine.",
                "A modified time is not a record of human activity. It says when content was last written by the clock of that computer, or which value a program has set. The Windows function SetFileTime changes the times without touching the content, and programs that extract archives or synchronise folders can restore old times in this way. The access time is weaker still. By default, Windows Vista to Windows 10 version 1709 did not update it. Since version 1803 Windows decides by itself, and servers leave it off. The registry value NtfsDisableLastAccessUpdate shows the result: if its lowest bit is set, as in 0x80000003, updates are off. If they are on, NTFS can still write the new value up to an hour late.",
                r"The change journal adds a history. NTFS keeps it in $Extend\$UsnJrnl, in the stream $J. It is active by default on client versions since Windows Vista, but not on Windows Server. A record contains a name, the file reference number, the reference number of the parent folder, a time in UTC and reason flags. The flag 0x00000100 stands for a created file and 0x00000200 for a deleted one. A rename writes one record with the old name (0x00001000) and one with the new name (0x00002000). The journal names no account and stores no content. NTFS removes the oldest records when the journal exceeds its maximum size. Note the time of the first record before you call a missing change a finding.",
            ],
            example=r"""MFT record of D:\Projects\Kita\roof-plan-v4.dwg, times in UTC
                     $STANDARD_INFORMATION          $FILE_NAME
Created              2026-04-21 15:02:11.4820113    2026-04-21 15:02:11.4820113
Modified             2026-04-16 09:31:05.7718422    2026-04-21 15:02:11.4820113
MFT entry changed    2026-04-21 15:02:11.6134550    2026-04-21 15:02:11.4820113
Accessed             2026-04-21 15:02:11.4820113    2026-04-21 15:02:11.4820113

Fits:   on 21 April the file was copied to this volume. Its content was last written on 16 April.
Open:   who wrote the content on 16 April, on which computer, and from where the copy came.""",
            pitfall="Do not trust a creation time without a second look at small gaps. Many programs save a document by deleting the old file and writing a new one with the same name. If this happens within 15 seconds, Windows gives the new file the creation time of the old one. This behaviour is called file system tunnelling.",
            check=q("$STANDARD_INFORMATION shows created, modified and accessed times from March and an MFT entry time of today, 14:10 UTC. $FILE_NAME holds the times from March too. Which operation fits this picture?",
                    "A rename or a move within the same volume",
                    ["A copy of the file from another volume", "A new version saved by a text editor", "The first download of the file from the web"],
                    "A rename or a local move sets a new MFT entry time and leaves the created and the modified time. A copy or a download would show a new creation time, and new content would change the modified time. A change of attributes can look similar, so name both in your notes and look at the change journal.", 2),
            diagram=layout("The times in $STANDARD_INFORMATION", "A strip of the attribute $STANDARD_INFORMATION: created time at offset 0, modified time at 8, MFT entry changed at 16, accessed time at 24, and file attributes, owner and security identifiers from offset 32.",
                           [("0 Created", "8 bytes, new for a copy", 8, "data"), ("8 Modified", "8 bytes, kept by a copy", 8, "key"), ("16 MFT entry changed", "8 bytes, not shown by Explorer", 8, "key"), ("24 Accessed", "8 bytes, often switched off", 8, "warn"), ("32 Other fields", "attributes, owner, security", 16, "meta")]),
        ),
        lesson(
            "The Recycle Bin and download marks",
            [
                "When a user deletes a file in Explorer, Windows normally moves it. Each volume has a hidden folder $Recycle.Bin with one subfolder per SID. For every item Windows stores a pair: $R with the content and $I with the description. Research shows that both names end in the same six random characters and keep the extension of the original, for example $IQ7T2KD.xlsx and $RQ7T2KD.xlsx. The $I file holds a version number at offset 0, the original size at offset 8 and the deletion time as a FILETIME in UTC at offset 16. Version 1 came with Windows Vista and has the original path at offset 24. Version 2 came with Windows 10, has the length of the path at offset 24 and the path itself at offset 28.",
                "The pair connects a deletion with an account, because the subfolder carries the SID. It gives the original path, the size and the time. Many deletions never reach the bin. Shift and Delete skips it, the command del skips it, and programs can delete their files directly. Every bin also has a maximum size. Emptying the bin removes the pairs. Restoring an item moves the $R file back to its old place, and in tests with Windows 10 the $I file stayed behind. An empty bin is therefore no finding about earlier deletions. Look at the change journal and at backups, and use the methods of DF-206 Deleted File & Data Recovery for the content.",
                "A download can carry a mark of its origin. Browsers and mail programs on Windows write a second data stream with the name Zone.Identifier, and NTFS stores it together with the file. It is plain text with the section [ZoneTransfer], and the line ZoneId=3 means the Internet zone. On Windows 10 and later Chrome and Firefox also store the address of the file as HostUrl and the page that led to it as ReferrerUrl. The stream has no times of its own. Use the creation time of the file and the download history of the browser to date the download, and check whether both name the same address.",
                "The mark is easily lost, so its absence decides nothing. The program curl, which ships with Windows, and many scripts do not write it. A copy to a FAT32 drive drops it, because that file system has no additional streams. The button Unblock in the file properties removes it. Windows 11 also removes it from a program after the reputation check of SmartScreen was passed. Files from an archive carry it only when the archive program passes it on. If the mark exists, it supports the statement that a program treated the file as coming from the Internet. It does not show who started the download, or whether anybody opened the file.",
            ],
            example=r"""$IQ7T2KD.zip in C:\$Recycle.Bin\S-1-5-21-...-1001, first 48 bytes
0000  02 00 00 00 00 00 00 00 01 A0 16 00 00 00 00 00
0010  00 DB 38 69 2C D2 DC 01 2B 00 00 00 43 00 3A 00
0020  5C 00 55 00 73 00 65 00 72 00 73 00 5C 00 6B 00

Offset 0    version         2, the format of Windows 10 and later
Offset 8    original size   1,482,753 bytes
Offset 16   deletion time   2026-04-22 07:48:30 UTC
Offset 24   path length     43 characters, including the closing zero
Offset 28   original path   C:\Users\k.idris\Downloads\survey-2026.zip""",
            pitfall="Do not date a deletion with the modified time of the $R file. The $R file is the original file under a new name, so it keeps its old modified time. The deletion time is stored at offset 16 of the $I file.",
            check=q("The Recycle Bin folder of an account contains no $I files. A manager wants to know whether this account deleted project files last week. What does this finding tell you?",
                    "Nothing yet, because many deletions never pass through the bin",
                    ["No project files were deleted, because each deletion leaves a pair", "The account emptied the bin last week in order to hide the deletions", "The files were deleted on a server, because the local bin is empty"],
                    "Shift and Delete, the command line and many programs delete without the bin, and an emptied bin looks the same as one that was never used. Go on with the change journal, backups and server logs before you write a conclusion.", 3, covers="absence-not-proof"),
            diagram=layout("A $I file of Windows 10 and later", "A strip of the fields in a version 2 $I file: version at offset 0, original size at 8, deletion time at 16, path length at 24 and the original path in UTF-16 from offset 28.",
                           [("0 Version", "8 bytes, value 2", 8, "meta"), ("8 Original size", "8 bytes", 8, "data"), ("16 Deletion time", "8 bytes, FILETIME in UTC", 8, "key"), ("24 Path length", "4 bytes, characters", 4, "meta"), ("28 Original path", "UTF-16, ends with a zero", 20, "key")]),
        ),
        lesson(
            "LNK files and the combined picture",
            [
                r"An LNK file is a shortcut to a target. Users and installers create some of them. The Shell writes others into %APPDATA%\Microsoft\Windows\Recent, when a user opens a document through Explorer or uses the common file dialog to open, save or create it. Microsoft publishes the format as MS-SHLLINK. The header has 76 bytes. It stores the creation time, the access time and the write time of the target at the offsets 28, 36 and 44, and the size of the target at offset 52. These values describe the target as the Shell saw it when it wrote the link. The LNK file has its own NTFS times as well. In the folder Recent, they normally show the first and the latest use of a document with this name.",
                "The link also describes the volume. The structure VolumeID contains the drive type, where 2 means removable, 3 fixed and 4 a network drive, the volume serial number and the volume label. Windows assigns this serial number when a volume is formatted. It is not the hardware serial number that the registry key USBSTOR shows, so do not expect the two to match. Another block, TrackerDataBlock, can add the field MachineID. It holds the NetBIOS name of the computer where the target was last known. A single link can therefore point to a stick, a server or a computer that nobody has mentioned so far.",
                "An LNK file outlives its target. The document can be deleted, renamed or on a stick that is missing, and the link still shows path, size and times. This makes it good evidence that a file with this path existed and that the account used it through the Shell. It does not show that somebody read the content, and it does not show a copy operation. Links outside the folder Recent need more care. A link that was copied from another computer keeps the times, the volume data and the MachineID of that computer. Compare the MachineID with the name of the examined computer before you use the times.",
                "Put the sources into the order of the file's life. The MFT shows when the file arrived on the volume. Zone.Identifier shows where it may have come from. An LNK file or a Jump List shows when the account used it, the change journal when it was renamed, and the $I file when it was recycled. Write next to each time what it means, because the word modified has one meaning in the MFT, another one in the header of a link, and a third one for the LNK file itself. If two sources disagree, look first for a copy, a synchronisation or a clock difference. DF-315 Anti-Forensics Detection & Validation deals with times that were changed on purpose.",
            ],
            example=r"""The life of survey-2026.zip on volume C:, times in UTC
Time                 Source                           What it shows
2026-04-21 15:01:52  MFT, creation time               the file arrived on the volume
no time of its own   Zone.Identifier, ZoneId=3        a program marked it as an Internet file
2026-04-21 15:06:40  creation of its LNK in Recent    the account used it through the Shell
2026-04-22 07:48:30  $I file, SID ending in 1001      it was recycled under this account

Supported:  arrival, use and deletion within 17 hours, the last two under the account k.idris.
Open:       who used the account, and whether anybody read the content of the archive.""",
            pitfall="Do not report the write time in the header of a link as the time of use. The header repeats the times of the target. A document from March that was opened in May has a link with a write time in March.",
            check=q("The header of an LNK file in the folder Recent gives the write time 14 April, 10:12 UTC, for plan-b.pdf. The LNK file itself was modified on 21 April, 16:40 UTC. What does the date 14 April describe?",
                    "The last write to plan-b.pdf that the Shell knew about",
                    ["The last time that the account opened plan-b.pdf", "The moment when the Shell created this shortcut", "The time when plan-b.pdf was copied to this computer"],
                    "The header stores the times of the target. The use by the account is closer to the times of the LNK file, here 21 April. A copy would show in the creation time of the target, and that is a separate field.", 4),
            diagram=flow("One file, five sources", "The stages in the life of a downloaded file and the source for each: arrival in the MFT, origin in Zone.Identifier, use in LNK files and Jump Lists, renaming in the change journal, and deletion in the $I file.",
                         [("Arrival", "MFT creation time, FN times"), ("Origin", "Zone.Identifier, browser history"), ("Use", "LNK file, Jump List, RecentDocs"), ("Rename", "$UsnJrnl, old and new name"), ("Deletion", "$I and $R, SID of the account")]),
        ),
    ],
    artifacts=[
        artifact("ProfileList", r"SOFTWARE hive, Microsoft\Windows NT\CurrentVersion\ProfileList", "Which SID belongs to which profile folder, including profiles whose folder is gone.", "The folder name can differ from the current account name. A profile says nothing about the way of the logon."),
        artifact("RecentDocs", r"NTUSER.DAT, Software\Microsoft\Windows\CurrentVersion\Explorer\RecentDocs", "Documents that one account used through the Shell, ordered per file extension.", "Only the newest entry of a key can be dated. The user or a cleaning tool can clear the list."),
        artifact("ShellBags", r"UsrClass.dat, Local Settings\Software\Microsoft\Windows\Shell\BagMRU", "Folders that one account viewed in Explorer, also on network shares and removable drives.", "Shows folders and some archives, no other files. Command prompt and PowerShell leave no entry."),
        artifact("MFT times", "$STANDARD_INFORMATION and $FILE_NAME in the MFT record", "When a file was created on the volume, last written, renamed or moved, within the limits of the clock.", "Programs can set the first set of times. The access time is often not updated."),
        artifact("USN change journal", r"$Extend\$UsnJrnl, stream $J", "Creation, renaming, change and deletion of files with a time in UTC and the old and new names.", "Holds a limited period, names no account and stores no content. Off by default on Windows Server."),
        artifact("Recycle Bin pairs", r"\$Recycle.Bin\SID\$I... and $R... on each volume", "The original path, size and deletion time, and the account through its SID.", "Missing for deletions with Shift and Delete, on the command line or by programs, and after the bin was emptied."),
        artifact("Zone.Identifier", "Additional NTFS stream of a downloaded file", "That a program marked the file as coming from another security zone, sometimes with its address.", "Lost on FAT32, after Unblock and in many copies. It does not show who downloaded or opened the file."),
        artifact("LNK files", r"%APPDATA%\Microsoft\Windows\Recent, Desktop, inside Jump Lists", "Path, size and times of a target, volume serial number, drive type and sometimes the computer name.", "Does not show reading or copying. A link from another computer carries the data of that computer."),
    ],
    note=case_note(
        "Measuring what file operations do to NTFS times",
        "Four researchers from two Dutch universities published a study of NTFS times at the ARES conference in 2023. They argued that official documentation and earlier literature were not sufficient to say how each operation changes the eight times of a file. So they measured it. They read all times of test files, performed one operation, read the times again and compared them. The tests covered Windows versions from XP to 11, files from 1 KB to 10 GB and several file types. They found no difference between versions, sizes or types. With these rules they worked backwards from the current times of a file to all histories that could have produced them. They also name the limits. The method assumes a clock that only runs forward, and many operations overwrite older times, so there is a point beyond which the history cannot be reconstructed.",
        "One set of times usually fits several histories. List the operations that fit, exclude those that do not, and look for another source that separates the rest.",
        ("Reconstructing Timelines: From NTFS Timestamps to File Histories (ARES 2023)", "https://cs.ou.nl/members/hugo/papers/ares23.pdf"),
    ),
    challenge=challenge(
        "Work on the investigation The Deleted Evidence without the guide. Write the life of the item in question as a table with one row per source. For each row, note the time, the meaning of that time and the account, if the source names one. Fill in the gaps with the word unknown before you start to interpret.",
        ["Each row names the artifact, the evidence reference and the exact field that was read.", "Accounts are identified by their SID and then by their name.", "Deletion time, modified time and creation time are not confused with each other.", "At least one empty result is explained by the limits of its source.", "The conclusion names the alternatives that the sources cannot exclude."],
    ),
    practice=[
        q("A setup program in the folder Downloads has no Zone.Identifier stream. A colleague concludes that the file was not downloaded. What do you reply?",
          "That is open, because Unblock or a FAT32 copy removes the mark too",
          ["That is right, because Windows itself marks each file from the web", "That is right, because the stream cannot be removed from a file", "The file is harmless, because a dangerous file would keep its mark"],
          "The mark is written by programs, not by Windows for each file, and it can be removed or lost in a copy. Its absence supports no conclusion about the origin. Check the browser history and the change journal.", 3, covers="absence-not-proof"),
        q("On a workstation the value NtfsDisableLastAccessUpdate is 0x80000003. The accessed time of a report is equal to its creation time. What does this say about later reading?",
          "Nothing, because the update of access times is switched off",
          ["Nobody opened the report, because reading would have set a new time", "The report was opened once, at the time of its creation", "The access time was set back by a program after reading"],
          "The lowest bit of the value is set, so NTFS does not record later access. The accessed time then stays at the value of the last operation that set it. LNK files and Jump Lists are better sources for use.", 2),
        q("An LNK file names a volume with the serial number 5A1C-7E30. USBSTOR lists one stick with the serial number 4C530001230915. Can the two entries belong to the same stick?",
          "Yes, because one number comes from formatting and one from the hardware",
          ["No, because the same stick would show the same number in both places", "No, because an LNK file stores serial numbers of internal disks only", "Yes, because the first number is a short form of the second one"],
          "The volume serial number is assigned when the volume is formatted. The number in USBSTOR comes from the device. They describe different things, so a difference excludes nothing. To connect them, read the volume serial number from the stick itself.", 4),
    ],
    exam=[
        q(r"The folder C:\Users\temp01 contains private letters. ProfileList connects it to the SID ending in 1003, and SAM lists this SID as j.moreau. Which statement is correct?",
          "The folder is the profile of the account j.moreau",
          ["The folder belongs to an unknown account called temp01", "The account j.moreau has copied the profile of temp01", "The folder cannot be connected with any account now"],
          "ProfileList connects a SID with a folder. The folder keeps the name from the first logon, even if the account is renamed later. The SID is the reliable link. It identifies the account and not the person who used it.", 1),
        q("A spreadsheet in the Documents folder of k.idris has the modified time 18 April 2026, 23:41 UTC. A draft report says: k.idris worked on the spreadsheet late that evening. What is the best correction?",
          "Content was last written at 23:41 by the computer's clock, and the cause is open",
          ["k.idris saved the spreadsheet at 23:41, and only the length of the work is unknown", "k.idris opened the spreadsheet at 23:41 and closed it again without any change", "The spreadsheet arrived on the computer at 23:41 through a download or a copy"],
          "The modified time shows a write operation or a value set by a program. A synchronisation client, an automatic save or a wrong clock can produce it. A person needs further evidence, for example an active session and an entry in a Jump List. A copy would change the creation time instead.", 2, covers="mtime-not-activity"),
        q("A file has the creation time 12 May, 10:20 UTC, and the modified time 3 March, 16:05 UTC. Nothing else is known. Which explanation should you test first?",
          "The file was copied here on 12 May and last written on 3 March",
          ["The times were forged, because no file can change before it exists", "The clock of the computer was wrong by more than two months", "The file was renamed on 12 May and edited on this volume in March"],
          "A copy gets a new creation time and keeps the modified time of the source, so this order is normal. Forgery and clock errors are possible, but they need their own evidence. A rename would leave the creation time unchanged.", 2),
        q(r"In $Recycle.Bin\S-1-5-21-...-1003 you find $IQ7T2KD.xlsx, but the file $RQ7T2KD.xlsx is missing. What can you still report?",
          "Path, size and deletion time of an item recycled under this SID",
          ["Only that some file was once deleted by an unknown account", "The content of the deleted workbook, but not its original name", "That the deletion failed, because no $R file was ever written"],
          "The $I file alone holds the original path, the size and the deletion time, and its folder gives the SID. The content was in the missing $R file, which was deleted or moved back by a restore. Look for the workbook at its original path.", 3),
        q(r"An LNK file in the folder Recent of k.idris points to F:\tender.pdf with drive type 2. The drive is missing. Which statement does the link support?",
          "This account used a file with this path on a removable drive",
          ["This account copied the tender from the computer to a stick", "This account read the content of the tender on this computer", "This account still keeps the tender on the missing stick"],
          "The link shows that the Shell handled the target for this account, and drive type 2 means a removable drive. Copying, reading and the present place of the file are not recorded in it. USB traces and the volume serial number can help to find the drive.", 4),
    ],
    sources=[
        ("Microsoft: About user profiles", "https://learn.microsoft.com/en-us/windows/win32/shell/about-user-profiles"),
        ("Microsoft: File times", "https://learn.microsoft.com/en-us/windows/win32/sysinfo/file-times"),
        ("Microsoft MS-FSA: Product behavior (last access time, change journal)", "https://learn.microsoft.com/en-us/openspecs/windows_protocols/ms-fsa/4e3695bd-7574-4f24-a223-b4679c065b63"),
        ("Microsoft: Change journal records", "https://learn.microsoft.com/en-us/windows/win32/fileio/change-journal-records"),
        ("Microsoft MS-SHLLINK: ShellLinkHeader", "https://learn.microsoft.com/en-us/openspecs/windows_protocols/ms-shllink/c3376b21-0931-45e4-b2fc-a48ac0e60d15"),
        ("Windows Recycle.Bin file formats (research)", "https://github.com/libyal/dtformats/blob/main/documentation/Windows%20Recycle.Bin%20file%20formats.asciidoc"),
        ("Downloads and the Mark-of-the-Web", "https://textslashplain.com/2016/04/04/downloads-and-the-mark-of-the-web/"),
    ],
)
