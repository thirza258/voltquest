# Second reading: 13 of 52 courses are open

Another author wrote each course; a second reader checks it as an expert and as a learner whose first language is not English. 39 courses are finished.

| Course | State |
| --- | --- |
| DF-201, DF-202, DF-203, DF-204, DF-205, DF-206, DF-211, DF-310, DF-314, DF-315 | a reader worked on the text and corrected some points, but stopped before the end: read the whole course again |
| DF-214, DF-401, DF-402 | not read by a second person |

## Points that need a source

These statements were noted as uncertain. Confirm each one with a primary source, or weaken it to what is confirmed. If you cannot confirm it, remove it.

- **DF-201:** the offsets inside a UserAssist value; 20 MB as the default size of the Security log; the 196,608 KB of the CIS Benchmarks.
- **DF-202:** which NTFS operation changes which time in $STANDARD_INFORMATION and $FILE_NAME (table in `cases.md`, `lab-timestamps`); the layout of a version 2 `$I` file.
- **DF-203:** a refused SSH key appears only at the log level VERBOSE. Check the text for keys, passwords and unknown users one by one.
- **DF-204:** statements about FSEvents rest on research up to macOS 10.12: say so, or find newer research. Unpacking a ZIP file moves the creation time: check with which program.
- **DF-205:** the source for the advice on SHA-256; the offsets of the sections in an E01 file.
- **DF-206:** the numbers of expected chance hits assume random data: the text has to say this. The wording about FAT32 has to match DF-104 (upper 16 bits of the start cluster).
- **DF-211:** the statement about lost Microsoft logs in 2024 rests on press reports. Look for a statement of the company.
- **DF-214:** sessions on a terminal server share one address, unless IP virtualisation is switched on. The hypothesis matrix in lesson 3 uses nearly the same situation as DF-316, lesson 3: change the one in DF-214.
- **DF-310:** the key `scsi0:0.fileName`; how `vmware.log` files rotate; a double click on a VHDX file attaches it for writing; the record numbers of an event log after a rollback.
- **DF-314:** the times after which Linux writes data out (30 seconds and 5 seconds) and which setting they belong to; what stays behind after an index node was split.
- **DF-315:** one source is a preprint with ten participants, another a bachelor thesis (behaviour of ZIP programs, "lowest free record"). The text has to say how strong they are. The message text of event 104.
- **DF-401:** the reported size behind a USB adapter; whether repeated reads are useful; what a tool writes for a failed sector; the header of a BitLocker volume; the NIST document of 2004 is a draft and has to be named as one.
- **DF-402:** the whitepaper that speaks of "five extent entries"; the unit of `UpdateSequenceArraySize`; the wording of the comparison of the readers A, B and C.

## Questions whose right answer may stand out

`python3 docs/forensics-handoff/tools/standout.py` lists 15 possible give-aways in DF-102, 204, 205, 211, 214, 316, 401 (2), 402 (3), 410 (2) and 412 (2). A hit is a hint, not a fault. Read the question. If the right option really shows by its form, change the form of the wrong ones.

## How to read

Read `scripts/forensics_courses/README.md` (rules for authors) first, then the module twice.

As an expert:

- Every technical statement: formats, field names, offsets, event ids, registry paths, default settings, tool options, versions, standards, legal remarks. Compare what you are not certain about with a primary source (documentation of the maker, specification, source code). A second page that copies the first is no confirmation.
- Every calculation, time conversion, hex dump, hash and command output: calculate it again or run the command.
- Every case note: open the source and compare each fact and number. Every link: does the page support what the course uses it for?
- Every question: exactly one option is right, the others are wrong for a reason, and the explanation names no option by its position, because the options are shuffled.
- Certainty: does a sentence claim more than an artifact can show? Look for "proves", "always", "never", "only" and for conclusions about people.

As a learner: is every term explained at its first use or in an earlier course of the chain, is the order logical, does an example show what the text says, is there a sentence with two meanings, an idiom or filler?

Make the smallest change that is right. Keep the structure, the ids and the style. Then run:

```
python3 scripts/generate_forensics_json.py --check --only DF-201
python3 scripts/generate_forensics_json.py --partial
```

The first command still reports packs that do not exist; everything else has to be clean. A course is done when each point above is settled and the reader has read it from start to end after the last change.

Read a course before it is translated: every later change of an English sentence removes its translation.
