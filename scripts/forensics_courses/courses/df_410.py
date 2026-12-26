"""DF-410 Forensic Tool Development."""

from ..dsl import artifact, case_note, challenge, course, flow, layout, lesson, q

COURSE = course(
    "DF-410",
    summary="Build tools that other examiners can trust: parsers in Python that check every byte range, pipelines that record where each result came from, automated validation with known data, and output whose limits are written down.",
    objectives=[
        "Write a Python parser that checks its input and reports damage instead of guessing.",
        "Record provenance so that every result leads back to an input, an offset and a tool version.",
        "Produce output that is identical, byte for byte, when a run is repeated.",
        "Validate a tool with independent golden files, damaged input and automated tests.",
        "Version the output format, document the limits, and find the cases that an error affects.",
    ],
    lessons=[
        lesson(
            "Write a parser that does not guess",
            [
                "A parser turns bytes into statements about events, so a mistake in the parser becomes a mistake in the evidence. DF-107 used existing commands and short scripts. This course builds tools that other people rely on. Begin with the format, and write down where you learned it. Our example is wtmp, the file in which many Linux systems record logins, logouts and restarts. The manual page utmp(5) says that the format depends on the machine. With glibc on x86-64, each record has 384 bytes, and the parser has to name this condition. Sources can also disagree. The manual page shows the seconds as a signed 32-bit number, while the header file of glibc has used an unsigned one since version 2.40. Up to 19 January 2038 both readings give the same time. Choose one and document the choice.",
                "Python reads such records with the module struct. The format string describes each field, and its first character matters most. If it is the sign <, struct reads little-endian numbers (lowest byte first) of fixed size and adds no padding. Without such a character it uses the native sizes and the alignment of the computer that runs the script, and that is not the computer that wrote the evidence. C compilers insert padding so that fields start at suitable addresses. In wtmp, two unused bytes follow the two-byte type, and the format string has to contain them as 2x. If you forget them, the calculated size is 382, and all later fields are read two bytes too early. The PID 4711 becomes 308,740,096. Compare the calculated size with the documented one before you read the first record.",
                "Never trust a number that comes from the evidence. A length, a count or an offset in a file is a claim. The parser checks it against the data that is really there before it uses it. For fixed records, divide the file size by the record size. The quotient is the number of complete records, and the remainder is a finding. The function struct.iter_unpack is shorter, but it raises an error for the whole file when the size is not a multiple of the record size. A generator, which is a function with yield, suits this work. It delivers one record at a time, so the next stage never needs the whole result in memory. When a damaged place appears, the records before it have already been delivered.",
                "Decide in advance what happens to bad input. If the file is not of this type at all, stop with a clear error. If one record is damaged, report its offset and the reason, and continue at the next known boundary. If a value is unusual, keep it and mark it. Never replace a value that you cannot read with zero, an empty text or the current time, because the reader will take it for evidence. Text needs the same care. A name that fills its field has no zero byte at the end. The decoder option backslashreplace keeps invalid bytes visible, while ignore drops them without a message. Do not use assert for these checks: Python removes assert statements when it runs with the option -O.",
            ],
            example='RECORD = struct.Struct("<h2xi32s4s32s256shhiii4i20s")   # glibc on x86-64: 384 bytes\n\n'
                    'def records(data):\n'
                    '    whole, rest = divmod(len(data), RECORD.size)\n'
                    '    for index in range(whole):\n'
                    '        offset = index * RECORD.size\n'
                    '        f = RECORD.unpack_from(data, offset)\n'
                    '        problems = []\n'
                    '        if not 0 <= f[0] <= 9: problems.append(f"ut_type {f[0]}")\n'
                    '        if not 0 <= f[10] < 1_000_000: problems.append(f"tv_usec {f[10]}")\n'
                    '        yield {"offset": offset, "type": f[0], "pid": f[1], "line": text(f[2]), "user": text(f[4]),\n'
                    '               "host": text(f[5]), "sec": f[9], "usec": f[10], "problems": problems}\n'
                    '    if rest:\n'
                    '        yield {"offset": whole * RECORD.size, "problems": [f"{rest} trailing bytes"]}\n\n'
                    'def text(raw):\n'
                    '    return raw.split(b"\\0", 1)[0].decode("utf-8", "backslashreplace")\n\n'
                    'Bytes at offset 384    07 00 00 00 67 12 00 00 70 74 73 2f 30 00\n'
                    'Read correctly         type 7 (user process), PID 4711, line pts/0\n'
                    'Read without 2x        type 7, PID 308,740,096',
            pitfall="Do not catch every exception and carry on. A loop with except and pass turns a damaged area into silence, and the report then says that nothing was found there.",
            check=q("A copy of wtmp has 1,100 bytes, and each record has 384 bytes. What should the parser deliver?",
                    "Two records and a note about 332 bytes from offset 768",
                    ["Three records, the last one completed with zero bytes", "No record, only an error about the wrong file size", "Two records, because the rest cannot be interpreted"],
                    "1,100 is 2 x 384 + 332. The complete records are usable, and the remainder is a finding: the copy may be cut off. Zero bytes would be invented data, and silence about the rest hides the damage.", 1),
            diagram=layout("One wtmp record, glibc on x86-64", "The 384 bytes of a wtmp record in order: type and process id, terminal line, identifier, user, host, exit status and session, time, address and a reserved area.",
                           [("0 Type and PID", "2 bytes, 2 unused, 4 bytes", 8, "meta"), ("8 Line", "32 bytes, for example pts/0", 24, "data"), ("40 ID", "4 bytes", 4, "meta"), ("44 User", "32 bytes, empty at a logout", 24, "key"), ("76 Host", "256 bytes", 48, "data"), ("332 Exit, session", "8 bytes", 8, "meta"), ("340 Time", "seconds and microseconds, 8 bytes", 8, "key"), ("348 Address", "16 bytes", 14, "data"), ("364 Reserved", "20 bytes", 16, "free")]),
        ),
        lesson(
            "Pipelines with provenance and repeatable output",
            [
                "A tool rarely works alone. A pipeline splits the work into stages: identify the input, parse it, normalise times and names as in DF-210, filter, and write the result. Each stage reads the output of the previous one and writes a new file. No stage writes into its input. Open evidence in read-only mode, work on a copy, and compare its hash before and after the run. Separate stages have a practical use: you can inspect every intermediate result and repeat a single stage after a correction. JSON Lines, with one JSON value per line in UTF-8, is a suitable format between stages. Write under a temporary name and rename the file when it is complete. Otherwise a run that stopped halfway looks like a finished result.",
                "Provenance means that each result leads back to its source. Keep it on two levels. The record carries the identifier of the input and the position in it, for example a byte offset or a row number. Anybody can then look at the same bytes in a hex viewer. The run has a manifest, a small file beside the output. It lists every input with size and SHA-256, and every output file with its hash. It names the versions of the tool, of Python and of the output schema, together with the parameters. It also counts the records that were read, written, marked and rejected. These numbers must add up. If three records went in and two came out, the manifest has to say what happened to the third.",
                "The same input, version and parameters should give the same bytes. Comparing two runs then means comparing two hashes. Several things work against this. Path.iterdir delivers the files of a folder in arbitrary order. The order of texts in a Python set changes from one process to the next, because their hash values are randomised by default. The time of the run, temporary paths and the time zone of the workstation can get into the results. So sort files and records by a defined key, and keep the run time in the manifest, outside the results. For JSON, sort the keys, fix the separators and forbid the value NaN, which Python writes by default although JSON does not define it. RFC 8785 describes a canonical form of JSON, which is one agreed way to write the same data.",
                "Numbers need a decision as well. A Windows FILETIME counts steps of 100 nanoseconds since 1601, and current values have 18 digits. A 64-bit floating-point number cannot hold all of them exactly. Python reads the JSON number 134150942015021173 without a change, while JavaScript turns it into 134150942015021170. RFC 8785 recommends writing such long numbers as text. Keep the original value and its unit beside the converted time, so that a later reader can repeat the conversion. And keep two ideas apart. Repeatable output shows that the tool does the same thing each time. It does not show that this thing is correct. The next lesson deals with that question.",
            ],
            example='manifest.json of a run on a small wtmp file with three records\n\n'
                    '{\n'
                    '  "inputs":     [{"id": "EX-03", "name": "wtmp", "size": 1152,\n'
                    '                  "sha256": "7d55617e069e053b54466efa071e6700dd676f14706608f30bc543d477d6113a"}],\n'
                    '  "tool":       {"name": "wtmpread", "version": "1.2.0", "python": "3.14.4"},\n'
                    '  "schema":     "2.0.0",\n'
                    '  "parameters": {"layout": "glibc-x86-64"},\n'
                    '  "counts":     {"read": 3, "written": 3, "marked": 0, "trailing_bytes": 0},\n'
                    '  "outputs":    [{"name": "events.jsonl", "size": 424,\n'
                    '                  "sha256": "71b7959ac8c1ce101793f07303765ae1182daff869b265f6573465552e23a424"}],\n'
                    '  "run":        {"started_utc": "2026-12-14T09:20:11Z"}\n'
                    '}\n'
                    'Each line of events.jsonl is a record from lesson 1 with "source":"EX-03" added.\n\n'
                    'Same data, other order of keys, other SHA-256 (each line with its line feed):\n'
                    '{"offset":384,"type":7}   db61aacb9eee3aa16d511654d9fb1ad8b10a6b827e720dd777aaf9349edc9a51\n'
                    '{"type":7,"offset":384}   8e7e35a86a73c725863d08f8dcb9b3ff8787ceb81dd48fd10e93d5b7457efa8c',
            pitfall="Do not print warnings only on the screen. The screen is gone when somebody reads the result a year later. Put the number of marked and rejected records into the manifest, and the reasons into the records.",
            check=q("Two runs of your tool on the same input give 900 events each, but the output files have different hashes. What do you do first?",
                    "Write the events in a fixed order and compare the files again",
                    ["Accept the difference, because the number of events is the same", "Compare only the hashes of the input files from now on", "Round all times to seconds, so that small differences disappear"],
                    "A changing order is the most common cause, and a fixed order removes it. If a difference remains, look for run data such as the start time in the results. An equal number of events says nothing about their content, and rounding destroys data.", 2),
            diagram=flow("Stages of the pipeline and their records", "Six steps in order. The evidence copy is hashed, then identified, parsed and normalised. The result is written, and a manifest names all inputs, versions and counts.",
                         [("Evidence copy", "Read-only, hash before and after"), ("Identify", "Type, size, layout"), ("Parse", "Source, offset, problems"), ("Normalise", "UTC beside the raw value"), ("Write", "Fixed order, then rename"), ("Manifest", "Hashes, versions, counts")]),
        ),
        lesson(
            "Golden files, damaged input and automated validation",
            [
                "A test needs an expected result, and the expected result needs its own source. A golden file is a stored result that was checked once and is then compared with every new run. If the parser produced it and nobody checked it, the test shows only that the output has not changed. Look for an independent route. Let the original system create entries at known times. Read a few records by hand from the hex dump. Compare with another program, for example the command last on the system that wrote the file. A script that builds test files is useful, but if it shares your format string, it shares your misunderstanding. Note for each golden file where it came from, how it was checked and by whom.",
                "Then damage the input on purpose. Cut the file at every possible length. For the sample of lesson 2 this means 1,153 files, from 0 to 1,152 bytes, and for each one the number of complete records is known in advance. Change random bytes, with a stored seed so that every failure can be repeated. The requirement is not a correct value, because the data is no longer correct. The parser has to end, raise no unexpected exception, keep its offsets and invent no record. In our test, 20,000 changed copies met all of this. Yet only 946 of them were marked as suspicious. The format has no checksum, so a changed PID or time looks like a valid value. That limit belongs in the documentation.",
                "Measure what the parser finds. Recall is the share of the expected records that it reports. Precision is the share of its reports that are right. Suppose that 1,200 events are expected, and the tool reports 1,188 of them and three others. Recall is 99.0 percent, precision 99.7 percent. The twelve missing events are more useful than the percentages. Often they share a condition, such as a name with accents or a record at the end of a page. Tools can search for such conditions. Hypothesis generates inputs from a description and reduces a failing one to a small example. A fuzzer feeds a program with many changed inputs, and a coverage-guided one such as Atheris prefers inputs that reach new parts of the code. Keep every failing input as a regression test, which shows at once if an old error returns.",
                "Let a machine run all this after every change. Continuous integration (CI) is a service that builds and tests each version of the code. Automated validation for a forensic tool covers the golden files, the damaged inputs, a second run that must give identical bytes, and all versions of Python that you support. One failing test stops the release. SWGDE 18-Q-001 (version 2.1, 2024) recommends testing most tools with known data, before they are put into service and after major updates. It looks at the function of a tool and not at its origin, so your own scripts are included. The code of the Forensic Science Regulator for England and Wales warns that a patch in one tool can disturb a second one that uses its output. Its example is \"a plausible but incorrect date stamp\". So test the whole pipeline. Passed tests show that the tested cases work, and nothing more.",
            ],
            example='def test_file_cut_at_every_length():\n'
                    '    for size in range(len(SAMPLE) + 1):                  # 0 to 1,152 bytes\n'
                    '        rows = list(records(SAMPLE[:size]))\n'
                    '        complete = [row for row in rows if "type" in row]\n'
                    '        assert len(complete) == size // 384\n'
                    '        assert len(rows) - len(complete) == (1 if size % 384 else 0)\n\n'
                    'Input                                                 Result of the parser from lesson 1\n'
                    '1,153 lengths                                         all as expected\n'
                    '20,000 copies, 1 to 8 random bytes (seed 410)         no exception, always 3 records\n'
                    '  of these marked by the range checks                 946\n'
                    '  not marked                                          19,054\n\n'
                    'Limit for the documentation: a changed byte in a wtmp record usually stays unnoticed.',
            pitfall="Do not put files from real cases into a test collection. Code and test data are copied to servers and to other developers. Create your own data, or use published images whose terms allow it.",
            check=q("A golden file was written by the parser itself and stored without a check. What does a passed test show?",
                    "That the output has not changed since the file was stored",
                    ["That the parser reads this format as its documentation says", "That the parser and a second tool come to the same result", "That the stored output was checked when the test was written"],
                    "The test compares the parser with its own earlier output, so an error in the first version is now the expected result. An independent source for the expected values is needed before the test says anything about correctness.", 3),
        ),
        lesson(
            "Versions, limits and errors after the release",
            [
                "Other programs and other people read your output, so its format is a contract. Describe it in a schema: the fields, their types and units, the time zone, and the meaning of an empty value. Give the schema its own version number, separate from the program. Semantic Versioning offers a rule. An incompatible change raises the MAJOR number, a compatible addition the MINOR number, and a compatible correction the PATCH number. A renamed field usually causes an error message in the next program, and somebody will notice. The dangerous change is silent: the field keeps its name, but its values are now in milliseconds, or in UTC instead of local time. That is a MAJOR change too. A reader should check the version and refuse a MAJOR number that it does not know.",
                "A correction changes results even when the format stays the same. An examiner who repeats an old case with a new version may get other values and has to know why. So the change log needs a heading for changes that affect results, with the condition: which input, which field, from which version to which. Keep the old versions available, together with the versions of the libraries they used, because somebody may have to repeat a run years later. The code of the Forensic Science Regulator says that methods are validated to a specific configuration. A new operating system, library or option is a new configuration. Run the automated tests there before you use it for a case.",
                "Write down the limits as carefully as the functions. A user has to learn which formats and versions were tested, which ones the tool refuses, and what it does with damaged records. State the units and the resolution of each value. List the known errors. Then say what the output does not mean. For our wtmp parser: it reads the layout of glibc on x86-64 only. It cannot notice changed bytes. An empty user name marks the end of a session on that line, and the name has to be taken from the login record of the same line. An absent login shows that this file contains no record of it. Copy the limits that matter into the report of the case, because its readers will never open the manual of the tool.",
                "Sooner or later somebody finds an error in a version that was already used. First write a test that fails, because it pins down the condition. Then determine the affected versions. The manifests show in which cases these versions ran, and on which inputs. Repeat those runs with the corrected version and compare the outputs record by record. This is where repeatable output pays off: files with equal hashes need no further look. For each difference, ask whether a statement in the report depends on it. Inform the people who received such a report, and keep a record of the whole review. How to correct an expert report is a subject of DF-411. Without manifests you would have to repeat every case that you ever closed.",
            ],
            example="Fictional error in wtmpread, versions 1.4.0 to 1.4.2\n\n"
                    "Condition   A field without a zero byte is returned as empty text. The account name\n"
                    "            service-account-for-nightly-sync has 32 characters and fills the field.\n"
                    "Effect      The login has an empty user name, so it is read as a logout.\n"
                    "Test        A record with this name. Fails with 1.4.2, passes with 1.4.3.\n\n"
                    "Review      closed cases with a manifest                           64\n"
                    "            with versions 1.4.0 to 1.4.2                           17\n"
                    "            output changed after the repeated run                   3\n"
                    "            a statement in the report depends on the change         1   correct the report",
            pitfall="Do not change the meaning of a field and keep its name and version. Every program that reads the output will continue without a message, and the wrong values will look plausible.",
            check=q("In the next release, the field time holds milliseconds instead of seconds. Names and types stay the same. Which version number does the schema need?",
                    "A new MAJOR number, because existing readers would misread the values",
                    ["A new MINOR number, because no field was removed or renamed", "A new PATCH number, because the values are only more exact", "No new number, because the change log mentions the new unit"],
                    "An old reader would accept the values and calculate wrong times without any error message. That makes the change incompatible, whatever happened to names and types. A note in a change log does not stop a program.", 4),
        ),
    ],
    artifacts=[
        artifact("wtmp and btmp", "/var/log/wtmp and /var/log/btmp on many Linux systems", "Logins, logouts and restarts in wtmp, failed logins in btmp, with line, account, host and time.", "The layout depends on the machine, and there is no checksum. An event appears only if a program wrote it. DF-203 names the replacements on newer systems."),
        artifact("Run manifest", "Beside the output of each run", "Which inputs, versions and parameters led to which output, and how many records were marked or rejected.", "It records what the tool says about itself. It does not show that the result is correct."),
        artifact("Event file", "JSON Lines output of the parser", "Each event with its source, offset, raw values and problems.", "It contains only what this version of the parser recognised."),
        artifact("Golden files", "Test folder of the tool, with a note on their origin", "The result that an independent route produced for a known input.", "They cover the conditions that somebody thought of. A golden file made by the parser itself shows only change."),
        artifact("Failing inputs", "Collection of cut, changed and generated files", "Conditions under which an earlier version stopped or gave a wrong result.", "An input that passes today says nothing about conditions that are not in the collection."),
        artifact("Change log and schema", "Release folder or repository of the tool", "From which version on a result, a field or a unit is different.", "Its value depends on the developers. A silent change does not appear in it."),
    ],
    note=case_note(
        "A file whose name is a single dot",
        "On 1 December 2012 a message on the public mailing list oss-security reported an error in The Sleuth Kit, an open-source toolkit for the examination of disk images. The toolkit misrepresented files named \".\" on FAT filesystems. The author of the message pointed out that somebody could rename a file to \".\" so that a forensic analysis misses it. Version 4.0.1, the current one at that time, was affected, and older versions probably were as well. No patch was available on that day. The message also gave a real example. The Flame malware used an encrypted SQLite database named \".\" to carry confidential files out and to distribute updates. The message added that the effect on the analysis was possibly not intended. An analyst may miss such a file, because the toolkit did not show it appropriately.",
        "A name with a special meaning in a format is also a value that evidence can contain. Put such names into your test data, and let the parser report an entry that breaks its assumptions.",
        ("oss-security mailing list, 1 December 2012: TSK misrepresents \".\" files on FAT filesystems", "https://www.openwall.com/lists/oss-security/2012/12/01/2"),
    ),
    challenge=challenge(
        "Work on the investigation The Forensic Tool Validation without the guide. Write down the layout of the data and its source before you run any code. Derive the expected result by a route that does not use the tool. Treat every difference as a question with two possible answers: the tool is wrong, or your expectation is wrong.",
        [
            "The format, its source and the conditions under which the layout holds are documented.",
            "The hash of the evidence is the same before and after all runs.",
            "The expected result has a source that is independent of the tested tool.",
            "Each difference is explained by a condition that can be repeated, with the input that shows it.",
            "The report names the tested version, the tested conditions, the limits and the effect of each error on a conclusion.",
        ],
    ),
    practice=[
        q("A format string for struct starts without a character for the byte order. The parser works on the computer of its author. Why is this a risk?",
          "Sizes and gaps then depend on the computer that runs the parser",
          ["Python then refuses files that were written on another computer", "All numbers are then read as text and must be converted later", "The parser then becomes too slow for files of several gigabytes"],
          "Without a prefix, struct uses the native byte order, sizes and alignment. On another platform the same string can describe another layout, and no error message has to appear.", 1),
        q("Your team needs a disk image for the automated tests of a parser. Which one is suitable?",
          "An image that you created yourself, with a list of what was done on it",
          ["An image from a closed case, because real data finds more errors", "An image of the current case, so that the test fits the evidence", "An image that a colleague found on an old laptop at home"],
          "The test needs known content and data that may be copied. Case data is confidential and has no complete ground truth. The old laptop may contain personal data, and nobody knows what should be found on it.", 3),
        q("The manual of your tool says: tested with wtmp of glibc on x86-64. Now you receive a wtmp file from a device with another architecture. What do you do?",
          "Check the layout of that system and test the tool with known data from it",
          ["Run the tool, because every wtmp file has the same structure", "Run the tool and mention the other architecture in the appendix of the report", "Exclude the file, because no tool can read it correctly"],
          "The format depends on the machine, so the tested condition does not cover this file. A result without a check could be plausible and wrong. Excluding the file gives up evidence that can probably be read after a short test.", 4),
    ],
    exam=[
        q("In one record, the field for microseconds contains 1,950,000,000. Values up to 999,999 are possible. What should the parser write?",
          "The raw value, with its offset and a mark that it is out of range",
          ["The value 999,999, because it is the nearest one that is possible", "The value 0, because the seconds are enough for a timeline", "Nothing, and the damaged record is left out of the output completely"],
          "The reader has to see that this record is damaged and where it is. A replaced value looks like evidence, and a missing record hides the damage. The other fields of the record may be damaged too, and only the mark makes the reader check them.", 1),
        q("A report cites event 5,114 from the output of your tool. Another examiner wants to see the bytes behind it. What must the output contain?",
          "The identifier of the input file and the offset of the record in it",
          ["The time of the event in UTC with its full resolution", "The hash of the output file and the start time of the run", "The version of the tool and the name of the examiner"],
          "Only the input and the position lead back to the bytes. Version, hashes and run time belong in the manifest and answer other questions. Several records can have the same time.", 2),
        q("A script builds test files with the same format string that the parser uses. All tests pass. Which error can remain undetected?",
          "A wrong idea of the layout that the script and the parser share",
          ["An exception that the parser raises when it reads these files", "A change in the parser that was made after the first test run", "A difference between the number of written and reported records"],
          "Both programs would place and read a field at the same wrong offset, and the values would agree. The other three errors change the comparison and make the test fail. A file from a real system or a check by hand reveals the shared mistake.", 3),
        q("A parser reads 20,000 randomly changed copies of a file without an exception. Which claim do these runs support?",
          "The parser rarely fails on copies that were changed in this way",
          ["The parser marks every damaged record in files of this format", "The parser returns correct values for files that were damaged", "The parser cannot be stopped by any damaged file of this format"],
          "The runs tested one thing: whether the parser survives random changes like these. In a format without a checksum, most changed values look valid, so damage passes without a mark. Random changes also reach only a small part of all possible files.", 3),
        q("Version 1.4 of your tool had an error that is now corrected. Which records tell you which closed cases need a second look?",
          "The manifests of the runs, with tool version and input files",
          ["The change log, with the names of everybody who used the version", "The hashes of the evidence, because the error changed them", "The final reports, because a wrong result would look suspicious"],
          "The manifests connect each run with a version and its inputs. A change log describes the tool and knows nothing about cases. An error in a parser leaves the evidence unchanged, and wrong values often look plausible.", 4),
    ],
    sources=[
        ("Python documentation: struct, Interpret bytes as packed binary data", "https://docs.python.org/3/library/struct.html"),
        ("Python documentation: json, JSON encoder and decoder", "https://docs.python.org/3/library/json.html"),
        ("Linux manual page utmp(5)", "https://man7.org/linux/man-pages/man5/utmp.5.html"),
        ("SWGDE 18-Q-001: Minimum Requirements for Testing Tools Used in Digital and Multimedia Forensics", "https://www.swgde.org/documents/published-complete-listing/18-q-001-minimum-requirements-for-testing-tools-used-in-digital-and-multimedia-forensics/"),
        ("Forensic Science Regulator: Code of Practice, version 2 (England and Wales)", "https://www.gov.uk/government/publications/forensic-science-activities-statutory-code-of-practice-version-2"),
        ("Semantic Versioning 2.0.0", "https://semver.org/"),
        ("Hypothesis documentation", "https://hypothesis.readthedocs.io/en/latest/"),
    ],
)
