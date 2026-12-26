# Digital Forensics Academy: handoff for another device

State of 26 December 2026. The work stopped because of a usage limit, not because of a problem. This folder has everything that is needed to continue on a device that has only a clone of this repository.
Delete the folder when the academy is complete.

**In one sentence:** the platform and all 52 courses exist, but 34 of 46 evidence packs, 11 of 12 tool guides, 10 of 11 Python exercises, the second reading of 13 courses and every translation are missing.

| File | Content |
| --- | --- |
| `README.md` | this file: set-up, state, order of work, rules, open points |
| [`cases.md`](cases.md) | the plan of each of the 34 missing evidence packs, in 11 packages |
| [`python-exercises.md`](python-exercises.md) | the 10 open Python exercises |
| [`tool-guides.md`](tool-guides.md) | the 11 open guides for external tools |
| [`second-reading.md`](second-reading.md) | the 13 courses that nobody has checked to the end |
| [`translation.md`](translation.md) | what has to be translated, and why it comes last |
| [`writers/`](writers/) | how to write evidence of the families [disk](writers/disk.md), [network](writers/network.md), [windows](writers/windows.md), [binaries](writers/binaries.md) and [apps, with facts of the others](writers/apps.md), with tested examples |
| `tools/` | helper scripts, see [section 6](#6-commands) |

Other documents that stay valid: `docs/DIGITAL_FORENSICS.md` (specification), `docs/DIGITAL_FORENSICS_PRD.md` (what the owner asked for), `scripts/forensics_cases/README.md` (rules for cases), `scripts/forensics_courses/README.md` (rules for courses),
`AGENTS.md` and `docs/CONTRACTS.md` (rules of the whole repository).

## 1. Set up the new device

You need Git, Node with npm, Python 3.10 or newer, and for the full check a Bash shell. This was tested on macOS (arm64) with Node 25.9.0 and with Python 3.12.16 and 3.14.4. Python 3.9 fails. Other versions were not tested.

```
git clone https://github.com/thirza258/voltquest.git
cd voltquest
make install        # npm ci, backend/.venv, Python packages
make dev            # http://localhost:5173
```

Open `/digital-forensics`, `/forensics-lab` and `/courses?track=digital-forensics`. Then see that the device gives the same result:

```
python3 scripts/forensics_cases/build.py --check                                    # "Case files match the generator."
python3 scripts/generate_forensics_json.py --partial --check                        # "OK: 52 courses, 208 lessons, ..."
cd frontend && npx vitest run src/engine/forensics src/features/forensics           # exactly 1 test fails: translations
```

`build.py --check` compares the content of the packs, not the ZIP bytes. Another version of SQLite or zlib can write some members differently, and the check then says so. In that case do not rebuild the 12 finished cases: build only the ones that you work on, always with their name (`build.py my-case`).

### Tests that fail on purpose

Five tests describe the missing work. Do not weaken or skip them.

| Test | Turns green when |
| --- | --- |
| `frontend/src/i18n/sourceStrings.test.js` | the interface is translated |
| `frontend/src/features/forensics/strings.test.js` | titles, summaries and engine texts are translated |
| `frontend/vite-locales.test.js` | page titles and descriptions are translated |
| `backend/tests/test_forensics_content.py`, generator check | all packs and the required exercises exist |
| `backend/tests/test_forensics_content.py`, translation check | all Indonesian overlays exist |

Every other failure is new and has to be repaired. State of 26 December: 3,691 of 3,694 frontend tests and 266 of 268 backend tests pass, ESLint is clean, the production build works.

**Do not use `make check` before the translation is finished.** It stops at the first failure, so it never reaches the build, the size limit and the backend tests. Run its parts instead:

```
cd frontend
npx eslint src
npx vitest run                       # exactly 3 tests fail
npx vite build
cd ../backend
.venv/bin/python -m pytest -q        # exactly 2 tests fail
```

## 2. State of each part

| Part | Done | Open |
| --- | --- | --- |
| Courses (208 lessons, exams) | 52 of 52 | - |
| Courses checked by a second reader | 39 of 52 | 13, see [2.2](#22-second-reading-39-of-52) |
| Workbench, evidence parsers, scoring, report | done | known limits, see [section 7](#7-limits-that-are-known) |
| Learning paths / competencies | 10 / 18, done | some competencies cannot be earned before their case exists |
| Guided labs | 6 of 20 | 14, see [2.4](#24-guided-laboratories-6-of-20) |
| Investigations | 6 of 26 | 20, see [2.5](#25-investigations-6-of-26) |
| Tool guides | 1 of 12 (ExifTool) | 11, see [2.6](#26-tool-guides-1-of-12) |
| Python exercises | 1 of 11 | 10, see [2.7](#27-python-exercises-1-of-11). Older notes say 12, but only 11 were ever named |
| Translations | not started | everything, see [2.8](#28-translations-not-started) |

### 2.1 Courses: 52 of 52

- Source: one module per course in `scripts/forensics_courses/courses/df_NNN.py`. The list with prerequisites, laboratory and challenge of each course is `scripts/forensics_courses/track.py`.
- `python3 scripts/generate_forensics_json.py --partial` writes `content/digital-forensics.json`, `content/digital-forensics-python.json` and `content/paths.json`. Never edit these files by hand.
- 16 courses have a working laboratory today, 9 an available challenge. The other pages say "not available yet"; the message disappears by itself when the pack exists.

### 2.2 Second reading: 39 of 52

- Open: DF-201, 202, 203, 204, 205, 206, 211, 214, 310, 314, 315, 401 and 402.
- A reader corrected a part of ten of them. DF-214, DF-401 and DF-402 were not read at all.
- `second-reading.md` lists the statements that need a source, course by course, and how to read.

### 2.3 Workbench, parsers, scoring, report: done

- Engine: `frontend/src/engine/forensics/`, pages: `frontend/src/features/forensics/`, workbench: `frontend/src/features/forensics/lab/`.
- Ten families of formats have a writer (`scripts/forensics_cases/lib/`), a parser (`formats/`), a comparison with other people's tools (`crosscheck/`) and samples (`golden/`): disk, images, windows, network, apps, memory, binaries, firmware, mail, cloud.
- All views of all 12 finished cases were opened in a browser on 26 December, seven of them at 1440 pixels and six at 390 pixels, without overflow, error banners or console problems.

### 2.4 Guided laboratories: 6 of 20

- Done: `lab-file-room`, `lab-linux`, `lab-mail`, `lab-memory`, `lab-cloud`, `lab-containers`.
- Missing: `lab-usb-custody`, `lab-filesystems`, `lab-three-systems`, `lab-first-capture`, `lab-windows`, `lab-acquisition`, `lab-carving`, `lab-packets`, `lab-timeline`, `lab-sqlite`, `lab-malware`, `lab-mobile`, `lab-firmware`, `lab-timestamps`.
- Three missions are also the guided laboratory of a course: `confidential-downloads` (DF-207), `second-opinion` (DF-411) and `multi-environment` (DF-412).
- These 17 packs are the most important gap: 36 of 52 courses have no working laboratory without them.

### 2.5 Investigations: 6 of 26

- Done: `suspicious-login`, `altered-invoice`, `missing-document` (beginner capstone), `suspicious-email`, `cloud-identity`, `container-intrusion`.
- Missing, beginner: `unknown-usb`, `browser-trail`.
- Missing, intermediate: `deleted-evidence`, `dns-mystery`, `database-incident`, `confidential-downloads`, `midnight-job`, `unauthorized-account` (capstone).
- Missing, advanced: `compromised-workstation`, `mobile-mystery`, `firmware-anomaly`, `rewritten-clock`, `rolled-back-machine`, `compromised-infrastructure` (capstone).
- Missing, expert: `distributed-intrusion`, `tool-validation`, `conflicting-evidence`, `enterprise-incident`, `second-opinion`, `multi-environment` (capstone).

`cases.md` has the story, the evidence, the traps and the wishes of the course authors for each of the 34. Two have a finished design (`lab-malware`, `compromised-workstation`), four more a chosen setting (`lab-sqlite`, `confidential-downloads`, `database-incident`, `enterprise-incident`). No code exists for any of the 34.

### 2.6 Tool guides: 1 of 12

- Done: ExifTool. `volatility`, `cyberchef` and `plaso` can start now, because their packs exist. The other eight wait for a pack.
- `tool-guides.md` has the versions that were checked, the form and the rule that output is never invented.

### 2.7 Python exercises: 1 of 11

- Done: `hash-manifest`. `pcap-utility` is written and tested and waits only for `lab-packets`.
- `memory-plugin`, `artifact-parser` and `cloud-correlation` can start now. The other six wait for a pack.

### 2.8 Translations: not started

- About 2,050 interface texts in each of five languages (Indonesian, Spanish, Japanese, Russian, Chinese), and the Indonesian text of all courses, cases, guides and exercises (about 283,000 English words today).
- They come last, by decision of the owner. Pages show English until then.

## 3. Order of work

1. **Evidence packs, package 1 to 11** in `cases.md`. The order follows the learner. After package 2 the beginner level is complete, except for the challenge of DF-109 (package 4). After package 6 the intermediate level is complete, except for the challenge of DF-204 (package 11).
   After package 10 the advanced level is complete, after package 11 everything.
2. **Python exercises and tool guides** as soon as their pack exists. Three exercises and three guides can start at once.
3. **Second reading** of the 13 courses. It needs no pack, so it fits in between. Read a course before you build its laboratory, if you can: the laboratory uses its terms.
4. **Translation**, when nothing in English changes any more.
5. **Final check:** `make check` green, browser walk through all cases at 1440 and 390 pixels, `docs/DIGITAL_FORENSICS.md` §12, `AGENTS.md` and `docs/IMPLEMENTATION_STATUS.md` brought up to date, this folder deleted.

If time is short, packages 1 to 3 give the most: 13 more courses with a working laboratory, and nearly the whole beginner level.

## 4. Build one case, step by step

1. Read `scripts/forensics_cases/README.md`, the plan in `cases.md`, the course modules that the case serves, and the notes in `writers/` for the formats. For firmware, mail, memory, cloud and images read also the docstrings in `scripts/forensics_cases/lib/`.
2. Write the table of events first, in UTC. Then let every writer record the same events in its own format and clock.
3. Create `scripts/forensics_cases/cases/<id with underscores>.py`. Start with a skeleton that builds, then grow it: evidence, questions with proofs, statements, key evidence, timeline, report sections, reflection.
4. Build and test, and repeat until both are clean:
   ```
   python3 scripts/forensics_cases/build.py my-case
   cd frontend && VQ_CASE=my-case npx vitest run src/engine/forensics/cases.test.js
   ```
5. Run `python3 scripts/generate_forensics_json.py --partial`, so that the course pages and the learning paths know the case.
6. Look at it: start the site, then run `tools/casewalk.mjs` at 1440 and 390 pixels.
7. Unpack the pack outside the repository and open each item with a real tool.
8. Read the case once as a learner who has only the brief. Repair what you find.
9. Tell the owner that the case is finished and ask whether to commit it. A commit needs the module together with the files that the build wrote: `content/digital-forensics/cases/`, `truth/`, `packs/`, `cases.json`, and the files of step 5.

Save early. Write the module into the repository as soon as it has a skeleton, and finish one case before you start the next, so that an interruption costs at most one case.

## 5. Decisions and rules

- **All phases of the PRD** are wanted. Everything else has to work before the translation starts (owner, 25 December 2026).
- **Commit and push only when the owner asks for it.**
- **Mind the usage limit.** Start few agents at a time and give each one package. In the last attempt more than 20 ran at once. They had to be stopped before any of the 34 missing cases had a file.
- **Safety (PRD section 11):** synthetic evidence only, no unknown programs executed, no scanning, no real personal data or credentials, addresses from documentation ranges, domains under `.example`, `.test` or `.invalid`. Teaching programs contain no harmful function.
- **Original evidence is never written.** There is no operation for it, and none may be added.
- **Never invent** output, hash values, sources or case facts. Say what was not tested.
- No TypeScript. Engine code runs in plain Node: no DOM, no timers, no `Math.random`. Tests stand beside the code. Correct the documents in the same change. Never edit generated JSON.

## 6. Commands

Run them from the root of the repository.

| Purpose | Command |
| --- | --- |
| Build one case | `python3 scripts/forensics_cases/build.py my-case` |
| Test one case | `cd frontend && VQ_CASE=my-case npx vitest run src/engine/forensics/cases.test.js` |
| Update courses and paths | `python3 scripts/generate_forensics_json.py --partial` |
| List everything that is missing | `python3 scripts/generate_forensics_json.py --check` |
| Test the academy | `cd frontend && npx vitest run src/engine/forensics src/features/forensics` |
| Test the content in the backend | `cd backend && .venv/bin/python -m pytest -q tests/test_forensics_content.py tests/test_paths.py` |
| Full check | the four commands in [section 1](#tests-that-fail-on-purpose); `make check` only after the translation |
| Walk through every view of a case | `PW=~/pw node docs/forensics-handoff/tools/casewalk.mjs 1440 lab-mail` (its first lines explain the set-up) |
| Check a Python exercise | `python3 docs/forensics-handoff/tools/run_exercise.py pcap-utility` |
| The same in the browser runtime | `node docs/forensics-handoff/tools/run_exercise_pyodide.mjs pcap-utility` |
| Check the tool guides | `python3 docs/forensics-handoff/tools/lint_tools.py` |
| Find questions whose answer stands out | `python3 docs/forensics-handoff/tools/standout.py -q` |
| List texts without translation | `node docs/forensics-handoff/tools/list_ui_strings.mjs called` |
| Write the sitemap again (after a new page or route) | `cd frontend && node --input-type=module -e "import fs from 'node:fs'; import { collectRoutes, renderSitemap } from './vite-sitemap.js'; fs.writeFileSync('public/sitemap.xml', renderSitemap(collectRoutes('../content')))"` |

The scripts in `scripts/forensics_cases/crosscheck/` compare our writers and parsers with other people's tools. The first lines of each script say what it needs. `tools/requirements-crosscheck.txt` covers the packages from PyPI. Some tools come from their source and are named there too. Install them outside the repository:

```
python3.12 -m venv ~/forensics-tools
~/forensics-tools/bin/pip install -r docs/forensics-handoff/tools/requirements-crosscheck.txt
```

## 7. Limits that are known

These are documented limits, not faults. Plan a case around them, or extend the parser together with its test.

- **All parsers** were compared with tools of other people on our own synthetic samples only. None was tested on evidence from a real device.
- **Disk:** no writer and no reader for exFAT. An NTFS volume costs about 122 KB in the pack.
- **Network:** IP fragments are not joined. No QUIC, HTTP/2 or WebSocket. TLS is not decrypted, and certificates are listed but not verified. The first 20,000 frames are read.
- **Programs:** x86-64 only, a part of the instructions; YARA rules without modules; one program below 300 KB. There is no decompiler.
- **Memory:** images come as `*.mem` together with `voltquest-ntkrnlmp.json`. In Volatility, `windows.netstat` gives no rows for them.
- **Firmware:** no ESP8266, no encrypted flash or settings store, no SPIFFS, SquashFS or JFFS2.
- **Phones:** no encrypted backups, no `-shm` files, no text that is only in `attributedBody` of iMessage.
- **Workbench:** a pack may have 24 MB, one evidence file 64 MB. `frontend/src/engine/forensics/limits.js` holds all caps.

## 8. Smaller open points

- `suspicious_email.py`, statement `c-leak`: it is rated "supported". A second person should decide whether "inconclusive" is better.
- `lab_mail.py`: the commands for PowerShell and CyberChef were never run. Windows PowerShell 5.1 was not available for any case. The page marks commands that were not run.
- `lab_cloud.py`: `aws cloudtrail validate-logs` cannot succeed on this pack, because its digest files are synthetic and not signed.
- DF-308, artifact "S3 data events": the text names 18 January 2027 as a date that AWS announced for a change. Check after this date whether the change really came.
- DF-412: some numbers come from a paper that the course does not cite. Add the source or remove the numbers.
- Outside the academy: `https://shattered.io/` now shows an unrelated site, but the cryptography track still links it (`scripts/cryptography_courses/beginner_b.py`, `content/cryptography.json`).

## 9. Text to start the next session

Paste this into Claude Code on the new device:

```
Read docs/forensics-handoff/README.md and continue the Digital Forensics Academy.
Start with package 1 in docs/forensics-handoff/cases.md and finish one case at a time:
build it, make its test green, look at it in the browser, then go to the next case.
Update the state tables in docs/forensics-handoff/README.md and docs/DIGITAL_FORENSICS.md §12 after each case.
Do not translate anything yet. Do not commit or push before I ask.
```

Change the package number to continue at another place. For work without evidence packs use one of these instead of the second line:

- "Read DF-201 as the second reader, as docs/forensics-handoff/second-reading.md describes."
- "Write the Python exercise memory-plugin, as docs/forensics-handoff/python-exercises.md describes."
- "Write the tool guide for Volatility, as docs/forensics-handoff/tool-guides.md describes."
