# Tool guides: 11 of 12 are open

One file holds all guides: `scripts/forensics_courses/tools.py`, list `TOOLS`. The pages are `/digital-forensics/tools` and one page per tool. The guide for ExifTool is finished and is the model.
The PRD (section 9) asks for installation instructions, version-specific setup, sample evidence, a guided exercise, expected output, troubleshooting, and a comparison between our teaching laboratory and the real tool.

| Tool | Pack for the exercise | Can start now? | How to get real output |
| --- | --- | --- | --- |
| `exiftool` | lab-file-room | **done** | - |
| `volatility` | lab-memory | yes | `pip install volatility3` |
| `cyberchef` | lab-mail or lab-file-room | yes | release ZIP in a browser, or its Node version |
| `plaso` | lab-linux (or lab-timeline) | yes | pip in its own environment if wheels exist; otherwise from the documentation |
| `sleuthkit` | lab-filesystems | pack missing | build from the release source |
| `wireshark` | lab-packets or lab-first-capture | pack missing | `tshark`, `capinfos`, `editcap` |
| `ez-tools` | lab-windows | pack missing | .NET runtime as a plain archive |
| `aleapp`, `ileapp` | lab-mobile | pack missing | source release in its own environment |
| `yara` | lab-malware | pack missing | build the command line tool, or `yara-python` |
| `ghidra` | lab-malware | pack missing | documentation only (large) |
| `autopsy` | lab-carving or deleted-evidence | pack missing | documentation only (large, Java) |

The order in the file is that of `TOOL_IDS` in `meta.py`: autopsy, sleuthkit, volatility, wireshark, ez-tools, exiftool, plaso, aleapp, ileapp, yara, ghidra, cyberchef.

## Versions that were checked on 2026-12-25

Check them once more on the day you write; put that day into `checkedAt`. Package managers often carry older versions: say which.

Autopsy 4.23.1 (2026-05-07) · The Sleuth Kit 4.15.0 (2026-04-15) · Volatility 3 2.28.2 (2026-09-17) · Wireshark 5.0.1 (2026-12-16; old stable 4.6.11) · MFTECmd and PECmd 2026.10.1 (2026-10-16), evtx 2026.12.0 (2026-12-14) ·
ExifTool 13.71 (2026-12-23; last production release 13.68) · Plaso 20261027 · ALEAPP and iLEAPP v2026.5.1 (2026-12-19) · YARA 4.6.0 (2026-10-27; YARA-X 1.25.0, 2026-11-26) · Ghidra 12.2 (2026-10-22) · CyberChef 11.7.0 (2026-12-07)

## Form of a guide

```
{ id, title, use, summary, license, homepage, version, released, checkedAt, systems: [windows|linux|macos],
  install: [{system, text, command?}], check: {command, expected},
  exercise: {pack, title, steps[], command?, expected, provenance},
  differences: [{topic, lab, tool}], troubleshooting: [{problem, fix}], sources: [{title, url}] }
```

- `use`: at most eight words. `summary`: two or three sentences: what the tool is for and what it does not do.
- `install`: one entry per system with the trap of this version (Java, .NET, Gatekeeper, PATH, Python version).
- `exercise.steps`: five to eight, each one action. The first one compares the hash of the downloaded pack with the evidence register.
- `differences`: at least three honest points between our browser laboratory and the tool, in both directions.
- `troubleshooting`: at least three problems that people really meet, from the documentation, the issue tracker or your own run.
- `sources`: official pages only, opened by you.
- Plain English, short sentences, no advertising, no emojis. A guide never tells the learner to switch off protection software or to run a sample.

## Honesty rule

`exercise.expected` is real output. Run the tool on the downloaded pack and copy its output; a line says if you shortened it. `provenance` names the tool version, the system and the date.
Where you cannot run the tool, `expected` describes what the documentation promises for this file, and `provenance` says "Not run by us. Taken from the documentation of version X". Never invent output.

If a tool shows that one of our writers or parsers is wrong, stop and repair that first. It is worth more than the guide.

Verify the checksum or the signature of the publisher before you run a downloaded program. Downloads are untrusted data: give each its own new folder outside the repository, keep your scripts elsewhere, and run Python that reads them with `-I`.

## Test

```
python3 docs/forensics-handoff/tools/lint_tools.py
python3 scripts/generate_forensics_json.py --partial
cd frontend && npx vitest run src/features/forensics/forensics.test.jsx vite-forensics.test.js
```

A guide is done when these are clean and somebody could repeat the exercise with only the page and the pack.
