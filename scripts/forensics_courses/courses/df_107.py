"""DF-107 Command-Line Investigation. The Bash examples were run on macOS 26 (Bash 3.2.57, BSD tools) and the PowerShell commands with PowerShell 7.7.1 on
macOS. Statements about Windows PowerShell 5.1 were checked against Microsoft Learn only."""

from ..dsl import artifact, case_note, challenge, course, flow, lesson, q, tree

COURSE = course(
    "DF-107",
    summary="Answer questions about folders and logs with Bash and PowerShell: inspect without changing, hash, filter, count and decode, and write small read-only scripts that another examiner can run again.",
    objectives=[
        "Run a recorded shell session on a working copy, with correct quoting and checked exit status.",
        "Inspect a folder with Bash and PowerShell: hidden files, sizes, times, real types and hash values.",
        "Filter and count log records and show that the reported number is complete.",
        "Decode Base64 text and recognise a file that is stored as UTF-16.",
        "Write a small read-only script that records its input, its versions and its result.",
    ],
    lessons=[
        lesson(
            "A session that others can repeat",
            [
                "A shell reads the command you type and starts the programs it names. Bash is the usual shell on Linux. macOS contains Bash too, but new accounts have started in zsh since macOS 10.15, so type bash first if you want to repeat the examples of this course on a Mac. PowerShell exists as two products: Windows PowerShell 5.1, which ships with Windows, and PowerShell 7, which you install on Windows, Linux or macOS. Examiners value the command line because a command is exact. The line in your notes is the method, and a colleague can run it again on another copy. The same line works for one file and for ten thousand.",
                "A pipe, written as a vertical bar, passes the output of one command to the next one. In Bash the pipe carries bytes, and most tools read them as lines of text. In PowerShell it carries objects with named properties. Get-ChildItem | Sort-Object Length sorts by a number, because Length is a property of the file object and not a column of text. For the same reason Format-Table belongs at the very end of a line. It replaces the objects by layout instructions, and a later Export-Csv would save that layout instead of your data.",
                "The shell rewrites a command before the program sees it. Bash replaces variables and patterns such as *, and it splits the value of an unquoted variable at spaces. A file called Loan list June.csv then arrives as three arguments, which means as three separate names. Put variables in double quotes, and put text that must stay exactly as typed in single quotes. PowerShell has the same two kinds of quotes: double quotes insert the value of a variable, single quotes do not. PowerShell does not split a variable at spaces, but it reads [ and ] in a path as a wildcard pattern. Use -LiteralPath for names that come from evidence.",
                "Every command ends with an exit status, and zero means success. grep returns 0 when it selected a line, 1 when it selected none, and 2 after an error. So 'no match' and 'could not read the file' are different results. Read the value with echo $? directly after the command. In PowerShell, $? is True or False and tells you whether the last command succeeded, and $LASTEXITCODE holds the exit status of the last external program. A Select-String without a match counts as a success. Record the whole session: script session.txt starts a transcript on Linux and macOS, and exit ends it. In PowerShell use Start-Transcript -Path session.txt -NoClobber, because without that switch it overwrites an existing file, and finish with Stop-Transcript.",
            ],
            example=r"""
# Captured on macOS 26, Bash 3.2.57
$ name='Loan list June.csv'
$ wc -c $name
wc: Loan: open: No such file or directory
wc: list: open: No such file or directory
wc: June.csv: open: No such file or directory
       0 total
$ wc -c "$name"
      68 Loan list June.csv

$ grep -c 'drill' notes/door.txt; echo "exit status $?"
0
exit status 1
$ grep -c 'drill' notes/doors.txt; echo "exit status $?"
grep: notes/doors.txt: No such file or directory
exit status 2

# PowerShell commands for the same two questions, run with PowerShell 7.7.1 on macOS
$name = 'Loan list June.csv'
(Get-Item -LiteralPath $name).Length                          # prints 68
Select-String -LiteralPath notes\door.txt -Pattern 'drill'    # prints nothing, and $? is True""",
            pitfall="Do not start the session inside the evidence folder. A redirect such as > list.txt creates the file where you stand, and it empties an existing file of that name before the command runs. Use a separate output folder and switch on set -o noclobber, so that Bash refuses to overwrite a file.",
            check=q("Your transcript contains the line \"grep: gate.log: No such file or directory\". The draft report says that gate.log contains no refused entries. What is wrong?",
                    "The file was never read, so the search has not given any result",
                    ["grep respects upper and lower case and probably missed the entries", "The line means that grep found exactly two refused entries in the file", "Nothing is wrong, because grep prints this line when nothing matches"],
                    "An error message together with exit status 2 means that the search did not take place. When a file was searched without a match, grep prints no message and returns status 1.", 1),
        ),
        lesson(
            "Inspecting a folder without changing it",
            [
                "Start with a complete list. ls leaves out names that begin with a dot, and so does the pattern *. Use ls -la for one folder and find . -type f for a whole tree. Get-ChildItem leaves out hidden files as well: -Force shows them, -Recurse goes into subfolders, and -File leaves out the folders themselves. Count the result with find . -type f | wc -l or with @(Get-ChildItem -Recurse -File -Force).Count, and compare the number with the acquisition record before you look at any content. The @( ) turns the result into a list, so .Count also works in strict mode (lesson 4) when there is one file or none. A difference at this point means that you are not looking at everything.",
                "The command file reads the beginning of a file and compares it with a database of known signatures. find . -type f -exec file {} + prints one line for each file, and file -b --mime-type gives a short form that is easy to sort. xxd -l 16 shows the first sixteen bytes themselves. PowerShell has no counterpart to file, but Format-Hex shows the bytes, and since PowerShell 6.2 it accepts -Count 16. Then sort by size, because containers, databases and images are usually near the top: Get-ChildItem -Recurse -File -Force | Sort-Object Length -Descending | Select-Object -First 10. In Bash, find . -type f -size +1M lists the files above one mebibyte (1,048,576 bytes).",
                "Time filters answer the question what changed after a known moment. find . -newer ref.txt lists what was modified after the file ref.txt. find . -newermt '2026-06-08 09:30' takes a date, and it reads that date in the time zone of your own computer. Put TZ=UTC in front of the command to make the zone explicit. In PowerShell every file object has a property LastWriteTimeUtc. A comparison of two DateTime values ignores whether they are local or UTC, so convert your limit with .ToUniversalTime() first. You are looking at the times of a working copy, too: plain cp gives the copy a new modification time, and cp -p keeps the old one.",
                "Hash the whole working copy before and after the analysis. macOS has shasum -a 256, Linux has sha256sum, and both can check a saved list with -c. Always name the algorithm: shasum without -a calculates SHA-1, whose values have 40 digits instead of 64. Get-FileHash uses SHA-256 by default and prints capital letters. Capital or small letters mean the same value, but a text comparison in Bash sees a difference. A hash list also finds duplicates, because files with equal SHA-256 values can be treated as equal in content. cut -c 1-64 hashes.txt | sort | uniq -d prints each value that occurs more than once, and in PowerShell Group-Object Hash does the grouping.",
            ],
            example=r"""
# Captured on macOS 26, shasum 6.02
$ find . -type f -exec shasum -a 256 {} + | sort -k 2 > ../before.sha256
$ cat ../before.sha256
c2196ae7f335e59a67612915fc445ae7e3b7c063e21f862f75ef9d3dedbe4829  ./.settings
71ebdcbd1ef863a212e2fc996e380e26d4a519c0929a5c187f1e24aaaaf58467  ./Loan list June.csv
bbd438da784eec5c3a16cc127e9e9b4dcf62131af8ef687dcc72443b14de21f0  ./notes/door.txt

(the table was then saved again with Windows line ends)

$ shasum -a 256 -c ../before.sha256
./.settings: OK
./Loan list June.csv: FAILED
./notes/door.txt: OK
shasum: WARNING: 1 computed checksum did NOT match
$ wc -c 'Loan list June.csv'
      71 Loan list June.csv

Reading: three lines, one extra byte (0D) in each, 68 + 3 = 71. The words in the table did not change.

# PowerShell: the same kind of list. Only version 5.1 needs -NoTypeInformation; version 7.7 warns about it
Get-ChildItem -Recurse -File -Force | Get-FileHash | Export-Csv ..\before.csv -NoTypeInformation""",
            pitfall="Some commands write although they look like filters. sed -i changes a file in place, sort -o can write over its input, and find has an action called -delete. Reading can leave a trace as well: depending on how the volume is mounted, it updates the access time. Keep the verified original out of reach of your commands.",
            check=q("The acquisition record holds a SHA-256 value with 64 digits. Your command shasum report.pdf prints a value with 40 digits. What happened?",
                    "shasum used its default algorithm, SHA-1. Repeat it with -a 256",
                    ["The copy is damaged, and the last 24 digits of its value are lost", "The terminal cut the line. A wider window shows the other digits", "The file is too short to fill a value of 64 digits completely"],
                    "The length of a hash value depends only on the algorithm: 160 bits are 40 hexadecimal digits, 256 bits are 64. Neither the size nor the state of the file changes it.", 2),
        ),
        lesson(
            "Filter, count and decode",
            [
                "grep prints the lines that match a pattern, and Select-String does the same in PowerShell. Their defaults differ. grep separates capital and small letters unless you add -i. Select-String ignores the difference unless you add -CaseSensitive. In both, the pattern is a regular expression, in which a dot stands for any character. Use grep -F or -SimpleMatch when you mean plain text. Both search anywhere in the line, so 192.0.2.10 also finds 192.0.2.104, and grep -w helps because it asks for whole words. -v and -NotMatch select the lines that do not match. grep -n adds the line number, which belongs in your evidence reference.",
                "grep -c counts lines, not occurrences. If a word can appear twice in a line, count with grep -o 'word' file.log | wc -l. To count per value, cut out one field, sort, count, and sort again: awk '{print $3}' | sort | uniq -c | sort -rn. The first sort is necessary because uniq compares only neighbouring lines. In PowerShell, Group-Object does the grouping and Sort-Object Count -Descending puts the largest group first. Then check the groups. Together they must give the number of lines you selected, and each one must be a value of that field. If a line lacks the field, awk prints an empty line or another word, so the sum alone does not show the problem.",
                "Times that run from year to second with leading zeros, such as 2026-06-08 09:15:50, sort correctly as text, and a text comparison can cut out a period. A form such as Jun 8 cannot be sorted this way. Some fields are encoded. Base64 turns three bytes into four characters from a set of 64 and fills the end with equals signs, and base64 -d restores the bytes. It is not encryption: anyone can read it. Decoding gives you bytes and not yet text. The same words have other bytes in UTF-8 than in UTF-16LE, where a zero byte follows every English letter. The parameter -EncodedCommand of PowerShell requires UTF-16LE, so decoded commands often have that form.",
            ],
            example=r"""
# booking.log is teaching data, 9 lines. Output captured on macOS 26.
2026-06-08 08:03:12 station=KIOSK-2 member=M-031 action=reserve tool=saw-2 result=refused

$ grep -c 'result=refused' booking.log
4
$ grep 'result=refused' booking.log | awk '{print $3}' | uniq -c                     # wrong: not sorted
   2 station=KIOSK-2
   1 station=KIOSK-1
   1 station=KIOSK-2
$ grep 'result=refused' booking.log | awk '{print $3}' | sort | uniq -c | sort -rn   # 3 + 1 = 4
   3 station=KIOSK-2
   1 station=KIOSK-1
$ grep -ci 'result=refused' booking.log                                              # one line says Refused
5
$ sed -n 's/.*note=//p' booking.log | base64 -d
new battery needed

# PowerShell commands for the same steps, run with PowerShell 7.7.1 on macOS: 4 lines, groups of 3 and 1
@(Select-String -LiteralPath booking.log -Pattern 'result=refused' -CaseSensitive).Count
Select-String -LiteralPath booking.log -Pattern 'station=(\S+).*result=refused' -CaseSensitive |
  ForEach-Object { $_.Matches[0].Groups[1].Value } |
  Group-Object -NoElement | Sort-Object Count -Descending
[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('bmV3IGJhdHRlcnkgbmVlZGVk'))""",
            pitfall="A correct count of lines can still be a wrong count of events. One action may write two lines, and a program that tries again writes a line for each attempt. Read at least five of the lines you counted, and say in the report what one line stands for.",
            check=q("You count print jobs per printer. The result lists PRN-A with 5 lines, then PRN-B with 2 lines, then PRN-A again with 4 lines. Which step is missing?",
                    "A sort of the printer names before uniq -c",
                    ["A second grep that removes double entries", "The option -i, because the names differ in case", "A sort -rn at the end of the chain"],
                    "uniq merges only lines that stand next to each other. When equal values are scattered, the same name appears several times with partial counts. A sort at the end changes the order of these partial counts but does not add them up.", 3),
            diagram=flow("From a log to a ranked list", "Five steps of a command chain: grep selects 4 of 9 lines, awk cuts out the station field, sort brings equal values together, uniq -c counts neighbours, and sort -rn ranks the groups.",
                         [("Select", "grep keeps 4 of 9 lines"), ("Cut out", "awk prints field 3, the station"), ("Sort", "Equal values become neighbours"), ("Count", "uniq -c counts neighbours"), ("Rank", "sort -rn puts the largest first")]),
        ),
        lesson(
            "Small scripts that only read",
            [
                "Automation pays off when you will run the same chain again, on more files or in front of a reviewer. A useful forensic script takes its input as an argument, opens it only for reading, and writes its result to another place. It also documents itself. At the top of its report it prints the time in UTC, the version of the shell, the path and the SHA-256 value of the input, and the number of lines it read. A colleague who runs it later sees at once whether both of you used the same input and the same version.",
                "By default a script goes on after an error. In Bash, set -u stops the script at a variable that was never set, and set -o pipefail makes a pipeline fail when any part of it fails. Without pipefail, the chain grep 'x' missing.log | wc -l prints 0 and ends with status 0, which looks like a clean result. In PowerShell, Set-StrictMode -Version 3.0 and $ErrorActionPreference = 'Stop' do a similar job. Name a version there, because Microsoft warns that the meaning of the value Latest can change with a new release. Test the script before you trust it. Use a small file whose answer you counted by hand, a file without any match, an empty file, and a path that does not exist.",
                "The most dangerous result is a zero without an error message. A log from Windows may be UTF-16, because Windows PowerShell 5.1 writes this encoding with > and Out-File, while PowerShell 7 writes UTF-8 without a byte order mark (bytes at the start that name the encoding). A search with grep for an English word then finds nothing, since a zero byte stands between the letters. Line ends are a second cause: the pattern refused$ fails when an invisible carriage return follows the word. Other spelling, a compressed older log or the wrong folder give the same zero. So search first for something that must be there, such as the host name. Believe a zero only when this control search succeeds.",
                "Keep the raw text as your reference. A spreadsheet interprets a table while it opens it. It may change long numbers, dates and leading zeros, and saving makes the change permanent. Sorting depends on the language setting, called locale, as well: in the C locale all capital letters come before the small ones, in an English locale they are mixed. Write LC_ALL=C in front of sort when two people must get the same order. A script that repairs or converts data works on a copy, and the report calls the result a derived file with its own hash.",
            ],
            example=r"""
#!/bin/bash
# Counts refused requests per station. Usage: refused-by-station.sh LOG REPORT
set -u -o pipefail
log=$1; report=$2
[ -r "$log" ] || { echo "cannot read $log" >&2; exit 2; }
hash_of() { shasum -a 256 "$1" | cut -d ' ' -f 1; }    # on Linux: sha256sum "$1"
before=$(hash_of "$log") || exit 2                     # without a hash value there is no report
{
  echo "run (UTC):  $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "shell:      bash $BASH_VERSION"
  echo "input:      $log"
  echo "sha256:     $before"
  echo "lines read: $(( $(wc -l < "$log") ))"
  echo "refused:    $(grep -c 'result=refused' "$log")"
  grep 'result=refused' "$log" | awk '{print $3}' | sort | uniq -c | sort -rn
} > "$report"
[ "$before" = "$(hash_of "$log")" ] && echo "input unchanged" || echo "INPUT CHANGED"

# Report of one run, captured on macOS 26
run (UTC):  2026-12-25T10:40:52Z
shell:      bash 3.2.57(1)-release
input:      l3/booking.log
sha256:     7641a118b1785c6bb0c0ac9becbb8728ed21bb20a559b003ce1396b905af72c1
lines read: 9
refused:    4
   3 station=KIOSK-2
   1 station=KIOSK-1

# The same script for a whole folder, one report for each log
for f in logs/*.log; do bash refused-by-station.sh "$f" "out/$(basename "$f" .log).txt"; done""",
            pitfall="Do not repair the evidence so that your script works. If a log needs another encoding, convert a copy with iconv -f UTF-16 -t UTF-8, hash both files and write down the command. The original stays as it was collected.",
            check=q("A script reads 40 logs that were exported from a Windows server and reports 0 matches for each one, without an error. In an editor you can see the word in the first log. What do you check first?",
                    "The encoding, because the logs may be stored as UTF-16",
                    ["The hash values, because somebody probably altered the logs", "The order of the lines, because grep needs a sorted input file", "The size of the logs, because grep reads only the first megabyte"],
                    "In UTF-16 a zero byte follows each English letter, so the bytes of the word never appear side by side. grep reads files of any size and in any order, and a changed log would still contain the word that you can see.", 4),
            diagram=tree("Zero matches: what it can mean", "A tree of possible reasons for a search without a match: the file was not read, the text looks different in the file, the source does not contain the record, and only then that the event did not happen.",
                         [("Zero matches", [("The file was not read", ["Wrong path or no permission", "Exit status 2 and an error text"]), ("The text looks different", ["UTF-16 or compressed", "Other case or spelling", "Carriage return at the line end"]), ("The source does not hold it", ["This kind of event is not logged", "The period was rotated out"]), ("It did not happen", ["Last, after the other three"])])]),
        ),
    ],
    artifacts=[
        artifact("Session transcript", "File written by script or Start-Transcript, kept in the case folder", "The commands you typed and the output that appeared, in their order.", "Output that went into a file or another window is missing. A transcript made by script also contains control characters of the terminal."),
        artifact("Hash list of the working copy", "Text or CSV file outside the working copy, made before the first command", "Whether any listed file changed between two moments.", "It does not show who changed a file or when, and files that were added later are not in the list."),
        artifact("Filter command", "Notes, script or report, word for word with all options", "Which records were selected and which were left out, so that a reader can repeat the count.", "It is only as complete as the source. Case, encoding and line ends decide what a pattern can match."),
        artifact("Error messages", "Standard error of the command, shown in the terminal and in the transcript", "Files that could not be read and options that the tool refused.", "They are lost when a script sends them to /dev/null or when only the output file is kept."),
        artifact("Derived text file", "Output folder, for example a converted log or an extract of matching lines", "The selected or converted records in a form that other tools can read.", "It is not the original. It needs its own hash, the command that made it and a reference to its source."),
        artifact("Command history of your workstation", "~/.bash_history, and ConsoleHost_history.txt in the PSReadLine folder of the Windows profile", "Commands that were typed earlier, which helps when the notes have a hole.", "It holds no output. Bash saves it when the session ends and adds times only if HISTTIMEFORMAT is set, so it cannot replace a transcript."),
    ],
    note=case_note(
        "Gene names that turned into dates",
        "Microsoft Excel, used with its default settings, converts some gene symbols. SEPT2 becomes 2-Sep, and the identifier 2310009E13 becomes 2.31E+13. In 2016 three researchers published how common these errors are in the supplementary files of 18 journals. They wrote a suite of shell scripts that converted 35,175 Excel files to tab-separated text, recognised columns with gene symbols and searched them with a regular expression. The paper names the versions: GNU bash 4.3.11 on Ubuntu 14.04 and ssconvert 1.12.9. The authors then downloaded and opened every file with a suspected error and found ten false positives. They confirmed errors in 987 files that belong to 704 articles. That is 19.6 percent of the articles that had Excel files with gene lists.",
        "A program that interprets data can change it without a warning, so count on the raw text. And a pattern only suggests hits: the authors opened every suspected file before they published a number.",
        ("Genome Biology 17:177 (2016): Gene name errors are widespread in the scientific literature (PubMed Central)", "https://pmc.ncbi.nlm.nih.gov/articles/PMC4994289/"),
    ),
    challenge=challenge(
        "Work on the investigation The Suspicious Login without the guide. Answer each question with a filter, and write the filter into your notes before you look at its result. Then repeat the two most important counts in Bash or PowerShell on your own copy of the evidence, and explain any difference.",
        ["The notes contain every filter word for word, with the number of lines it selected.", "The counts per group add up to the total of the selected lines.", "Two counts were repeated with a second tool, and both values are recorded.", "At least one result of zero was tested with a control search.", "The hash values of all evidence files are the same after the analysis."],
    ),
    practice=[
        q("Select-String finds 52 lines with the word error in a log, and grep finds 37 in the same file. Neither command printed a message. What explains this best?",
          "Select-String ignores the case of letters by default, grep does not",
          ["grep stops after the first match in a file unless you add the option -c", "Select-String counts a line twice when the word appears twice in it", "The log grew between the two commands, so both counts are worthless"],
          "The defaults differ. grep -i or Select-String -CaseSensitive makes the two searches comparable. Select-String returns one result per matching line, and grep reads the whole file.", 3),
        q("You need all files that were modified after 08:00 UTC on 8 June. Your computer runs on UTC+07:00. Which command asks exactly that?",
          "TZ=UTC find . -type f -newermt '2026-06-08 08:00'",
          ["find . -type f -newermt '2026-06-08 08:00'", "find . -type f -newer '2026-06-08 08:00 UTC'", "TZ=UTC+7 find . -type f -newermt '2026-06-08 08:00'"],
          "-newermt reads the date in the zone of the process. Without TZ the limit would be 08:00 local time, which is 01:00 UTC. -newer expects the name of a reference file and not a date, and a zone with an offset asks for another moment again.", 2),
        q("In Bash the variable f contains the file name Invoice 7 final.pdf. Which command hands the name to shasum as one file?",
          "shasum -a 256 \"$f\"",
          ["shasum -a 256 $f", "shasum -a 256 '$f'", "shasum -a 256 ($f)"],
          "Double quotes insert the value and keep it in one piece. Without quotes Bash splits it at the spaces. Single quotes pass the two characters $f, and round brackets are a syntax error here.", 1),
    ],
    exam=[
        q("The chain grep 'refused' gate.log | wc -l prints an error message about a missing file, then the number 0. Its exit status is 0. Which reading is right?",
          "grep failed, and the number and the status come from wc",
          ["The status 0 confirms that the file holds no such line", "The file is empty, so both programs succeeded", "The status 0 belongs to grep, so there was a match"],
          "Without pipefail, Bash reports only the status of the last command. wc counted the lines of an empty input without a problem. The search itself never happened.", 1),
        q("An examiner runs ls in a folder of the working copy and reports 14 files. The acquisition record says 15. What is the first thing to test?",
          "Whether a name begins with a dot, because ls leaves such names out",
          ["Whether the copy is damaged, because a lost file is the usual reason", "Whether one file is empty, because ls lists only files with content", "Whether the record is wrong, because ls reads the folder directly"],
          "ls hides names with a leading dot, and ls -la or find shows them. Empty files are listed normally. Damage and a wrong record are possible, but the simple reason costs one command to test.", 2),
        q("The field called note in a log line contains Base64. You decode it and read: printer jam in room 2. What can you state?",
          "The field held this text in an encoded form",
          ["The text was encrypted with a weak key", "Somebody wanted to hide the text from the administrators", "The person named in the log line wrote the text"],
          "Base64 is an encoding that programs use to store any bytes in a text field. It needs no key and shows no intention, and the log line names an account, not the author of the words.", 3),
        q("Your script finds no line for the account archive in a log export. A control search for the name of the server, which stands in every line, also returns zero. What follows?",
          "The search does not work on this file, so the zero proves nothing",
          ["The account was not used, because two searches agree on the result", "The server was switched off during the whole period of the export", "The log was altered, because a server always writes its own name"],
          "The control search should have succeeded, so its failure points to the method: encoding, path or pattern. Until a known entry is found, the missing entry is no evidence that the account was inactive.", 4, covers="absence-not-proof"),
        q("A colleague opened the exported CSV in a spreadsheet, saved it and counted there. The member number 004417 now reads 4417. What do you do?",
          "Count on the original export and note that the saved copy was altered",
          ["Add the two zeros by hand, because the correct number is known", "Use the saved file, because both forms name the same member", "Hash the saved file and register it as the new original"],
          "The spreadsheet interpreted the number and changed the data. Other fields may have changed too, so the original text is the only safe basis. Repairing the copy by hand hides the problem instead of documenting it.", 4),
    ],
    sources=[
        ("Bash reference: man page bash(1)", "https://man7.org/linux/man-pages/man1/bash.1.html"),
        ("POSIX.1-2024: grep, with its exit status", "https://pubs.opengroup.org/onlinepubs/9799919799/utilities/grep.html"),
        ("Microsoft Learn: Select-String", "https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.utility/select-string"),
        ("Microsoft Learn: Get-FileHash", "https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.utility/get-filehash"),
        ("Microsoft Learn: about_Quoting_Rules", "https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.core/about/about_quoting_rules"),
        ("Microsoft Learn: about_Character_Encoding", "https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.core/about/about_character_encoding"),
        ("Microsoft Learn: Start-Transcript", "https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.host/start-transcript"),
    ],
    python=[],
)
