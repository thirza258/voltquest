# Python exercises: 10 of 11 are open

Learners write small forensic tools in the browser (CPython in Pyodide, standard library only) and run them against read-only copies of evidence from the packs. `docs/DIGITAL_FORENSICS.md` §9 describes the format.
`scripts/forensics_courses/python/hash-manifest/` is the finished model (five files). Eleven exercises are planned; older notes say twelve, but a twelfth was never named.

| Exercise | Course | Pack | State | Required by the generator |
| --- | --- | --- | --- | --- |
| `hash-manifest` | DF-107 | lab-file-room | **done** | - |
| `pcap-utility` | DF-407 | lab-packets (missing) | written and tested, only `mounts` is open (see below) | yes |
| `memory-plugin` | DF-403 | lab-memory | can start now | yes |
| `artifact-parser` | DF-410 | lab-linux | can start now | yes |
| `cloud-correlation` | DF-406 | lab-cloud | can start now | - |
| `acquisition-pipeline` | DF-401 | lab-acquisition (missing) | waits | yes |
| `timeline-methods` | DF-210, DF-410 | lab-timeline (missing) | waits | yes |
| `carving-errors` | DF-409 | lab-carving or lab-timestamps (missing) | waits | yes |
| `mft-record` | DF-402 | lab-filesystems (missing) | waits | - |
| `config-decoder` | DF-404 | lab-malware (missing) | waits | - |
| `nvs-parser` | DF-408 | lab-firmware (missing) | waits | - |

"Required" means that `scripts/forensics_courses/meta.py` names the exercise for a PRD assignment (`PRD_LABS`) or a competency. `generate_forensics_json.py --check` fails without it.

## What each open exercise should ask

These are suggestions. The course module decides: an exercise practises its lessons with its terms.

- **`memory-plugin`** (PRD: "Create a memory-analysis extension for prepared datasets"): find processes in `LAB-VM2-before.mem` and `LAB-VM2-after.mem` whose parent does not fit, compare with the recorded state of the machine (`LAB-VM2-test-record.csv`) and state precision and recall.
  A check of parents misses an unlinked process, so the numbers are not perfect. The second image without the property is the negative test. `parentcheck-*.csv` holds results of another check for comparison.
- **`artifact-parser`** (PRD: "Develop a Python forensic artifact parser"): read the fixed-size records of `wtmp`, including the damaged or cut one, and report offset, raw value and problem. `utmpdump.txt` is the independent expected result.
- **`cloud-correlation`**: bring the audit records of several providers into one form, link the identities, and give each link a class with a reason. `account-register.csv` and `trail-settings.json` show which accounts send no logs.
- **`acquisition-pipeline`** (PRD: "Design an evidence acquisition and verification pipeline"): read a medium in pieces, record a hash per piece and a range map, treat unreadable sectors without hiding them, verify the result, write a manifest.
- **`timeline-methods`** (PRD: "Compare competing timeline reconstruction methodologies"): build the order once by time alone and once with clock corrections and causal pairs, then count where the two methods disagree and say why.
- **`carving-errors`** (PRD: "Document false positives and limitations in an analytical method"): carve by signature, compare with the ground truth, count hits, misses and false hits, and explain the chance hits.
- **`mft-record`**: apply the update sequence, read the header and the attributes of one record, and report a damaged one instead of guessing.
- **`config-decoder`**: find and decode the configuration of a teaching program and confirm the key in two ways (known text and zero padding). The program is only data; it is never started.
- **`nvs-parser`**: read the pages of an ESP32 settings store with their check values, order current, erased and old entries across a reclaimed page.

## `pcap-utility`: the one that only waits for its pack

The folder holds `exercise.draft.json` instead of `exercise.json`, so that the generator ignores it. When `lab-packets` has two captures of the unknown protocol for DF-407:

1. Put the two paths into `mounts` in the place of `TODO`: `capture.pcap` is the file that the learner sees, `validation.pcap` the one that was kept back.
2. Write the new expected values into the constants at the top of `tests.py` (`PACKETS`, `FIRST`, `LAST`, `FLOWS`, `STREAMS`, `RULE`, `MESSAGES`) and into `VALIDATION` in `hidden.py`. `tools/truth_flows.py FILE.pcap` prints them from tshark (needs Wireshark; the variable `TSHARK` names the program).
3. Rename the file to `exercise.json` and run both runners below.

`tools/variants/pcap-utility.json` holds 16 wrong versions of the solution, and `tools/variants/pcap-utility/` one more wrong and one more right version. The checks have to tell them apart; today all behave as expected.

## Rules

- One folder with `exercise.json`, `starter.py`, `solution.py`, `tests.py` (visible checks) and `hidden.py` (hidden checks). At least two hints, `limits` of at least 60 characters, at least three visible and three hidden checks, each with a docstring that a learner can read.
- The task text says what each function receives and returns, with types and one example of the result. Two or three functions, 30 to 90 lines for a good solution. The starter runs, has the signatures and docstrings, and fails the checks.
- Visible checks compare with known values of the real evidence. Hidden checks use damaged, empty, very large (declared size) or unusual input, a second evidence item, and input in the wrong order. A solution that contains the visible answers as constants must fail.
- The ground truth comes from an independent source: the truth file of the pack, the description of the writer, or a tool of somebody else. It never comes from the solution itself.
- The checks accept every correct solution: no demand for a style, an order of keys or a type of exception unless the task text states it.
- `limits` tells what the method cannot do, like the limitations in a report.
- No network, no files outside `/evidence` and `/work`, no harmful content. Nothing from the evidence is executed.
- The `courses` field of `exercise.json` links the exercise to its course. Do not edit the course module for it.

## Test

```
python3 docs/forensics-handoff/tools/run_exercise.py NAME             # solution must pass, starter and wrong variants must fail
node docs/forensics-handoff/tools/run_exercise_pyodide.mjs NAME       # the same in the runtime of the browser
python3 scripts/generate_forensics_json.py --partial                  # structure, wording, evidence paths
cd frontend && npx vitest run src/features/forensics/python
```

An exercise is done when all four are clean and at least three wrong variants of your own fail for the right reason. Keep them in `tools/variants/NAME.json` while you work: a list of `[old text, new text]` pairs per variant.
