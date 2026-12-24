# Engineering Studio expansion

This document records the architecture, contracts and verification boundaries of the PCB
Engineering Studio and Drone Engineering Lab. The source requirements are in
[ENGINEERING_STUDIO_PRD.md](ENGINEERING_STUDIO_PRD.md); the detailed domain contracts are in
[PCB.md](PCB.md) and [DRONE_LAB.md](DRONE_LAB.md).

## 1. What was added

| Area | Route | Source |
| --- | --- | --- |
| PCB studio (schematic, simulation, layout, validation, manufacture, 3D, assistant) | `/pcb` | `features/pcb/`, `engine/pcb/` |
| PCB curriculum (36 courses, labs, exams, certificates) | `/pcb-engineering` | `content/pcb-engineering.json` |
| Drone engineering lab (PID, fusion, missions, diagnostics, telemetry, HIL) | `/drone-lab` | `features/drone-lab/`, `engine/drone-lab/` |
| Drone curriculum (20 courses, labs, exams, certificates) | `/drone-engineering` | `content/drone-engineering.json` |
| Reusable engineering assessment | shared engine | `engine/engineering/assessment.js` |

Both course tracks are registered in `content/course-catalog.json`, the backend certificate /
progress / search catalogue, the course directory, the sitemap and the shared `ReadingTrack` shell.
The first 40 courses brought the catalogue to 329; sixteen mechanical-engineering PCB courses were added
on 2026-12-24 (catalogue: **377 courses**). Each course carries three learning
objectives, prerequisite knowledge, four checkpointed lessons, four guided lab steps, a challenge,
sources and a five-question exam. Their exams are graded by the existing server-side course progress
and certificate paths.

## 2. Shared design

- **Independent domain engines.** PCB calculations live in `engine/pcb/`; flight-control,
  estimation, mission and diagnostic math live in `engine/drone-lab/`. The existing Rotor Rising
  dynamics in `engine/drone/` is not replaced or duplicated; the lab is a reduced teaching model
  for control and diagnostics.
- **SI units internally.** PCB physical values are metres, volts, amperes, ohms, farads, henries,
  seconds and watts. The interface formats engineering prefixes and millimetres for readability.
- **Deterministic inputs.** Simulation runs accept a seed and an explicit options object. Experiment
  records store the seed, inputs and a bounded summary; the full result can be exported separately.
- **No UI-thread solver.** PCB analyses run in `features/pcb/pcbSimWorker.js`; the fallback for
  environments without workers runs after a paint. Long runs are cancellable by terminating the
  worker.
- **Validated import.** `importPcbProject` parses, schema-checks, size-checks (2 MB) and bounds every
  position/count before a project reaches the editor.
- **Reviewable assistant changes.** The grounded reviewer returns proposal data. Only an explicit
  Approve action calls `applyProposal`; the change then enters the normal undo history.
- **Assessment from evidence.** `assessPcbLab` and `assessDroneLab` read the real project, netlist,
  ERC/DRC findings, simulation result, mission result, diagnostic report and saved artifacts.
  Safety-critical failures block a pass, matching PRD §6.2.

## 3. Engineering project schema (PCB)

See [PCB.md §2](PCB.md#2-project-schema). The drone lab keeps experiment state in
`vq.drone-lab.v1`; full drone projects remain the existing CircuitDoc `kind: 'drone'` format in
`engine/drone/document.js`.

## 4. Assessment weights

Default weights follow the PRD: theory 15, design 20, simulation 20, validation/debugging 20,
documentation 10, final challenge 15. They are configurable per call. A category with several checks
awards its weight once, divided across those checks. A critical failed check reports the numeric
score for feedback but returns `score: 0`, `safetyBlocked: true`, `passed: false`.

## 5. Local persistence and limits

- PCB projects live in `localStorage` under `vq.pcb.project.v1.<id>`, with an index in
  `vq.pcb.index.v1` and checkpoints inside the project (maximum 20).
- Drone lab saved runs live in `vq.drone-lab.v1` (maximum 8 runs, 800 samples each).
- Both are per-browser convenience stores, not account storage. Export JSON for a durable copy.
- Account-backed project persistence, course submission upload and a server-side assessment service
  are **not** implemented in this increment; the UI labels local autosave honestly.

## 6. Verification

- `frontend/src/engine/pcb/pcb.test.js` — 26 tests: library/footprint consistency, netlist rules,
  divider/RC/AC/diode/BJT/MOS/op-amp/battery/FFT/Monte Carlo/fault references, ERC/DRC,
  manufacturing format checks, project lifecycle, assistant proposals.
- `frontend/src/features/pcb/pcbStudio.test.jsx` — 6 UI tests.
- `frontend/src/engine/drone-lab/droneLab.test.js` — 19 tests: PID response, presets, anti-windup,
  sensor filters, calibration, mission state machine/failsafe/pause, all 12 fault diagnoses,
  telemetry anomalies/CSV/comparison, HIL contracts.
- `frontend/src/features/drone-lab/droneLabUi.test.jsx` — 6 UI tests.
- `frontend/src/engine/engineering/assessment.test.js` — 5 tests.
- `frontend/src/features/courses/engineeringCourses.test.jsx` — 3 tests for the 40 courses and hubs.
- `backend/tests/test_engineering_content.py` — authored content structure, unique ids, gradable
  exams and server-compatible exam keys.
- Certificate and course-progress tests now cover all 329 catalogue courses.

Full `scripts/check.sh` passes: 134 frontend files / 2,057 tests, ESLint clean, build and 747.4 kB
initial gzip, 223 backend tests. **Not verified / not claimed:** real fabrication of any exported board, manufacturer-specific DFM,
thermal or EMC performance, real drone flight, real hardware-in-the-loop transport, PX4/ArduPilot
lockstep, hardware timing, browser cross-device performance and screen-reader behaviour. The solver
is not ngspice and the flight lab is not PX4/ArduPilot.

## 7. Next steps

1. Server-backed engineering projects and immutable course submission snapshots.
2. ngspice adapter behind the existing simulation API shape, with numerical regression fixtures.
3. Interactive arbitrary board-outline drawing; anchor/via stitching and copper pour fill.
4. Full PX4/ArduPilot SITL adapter outside the browser with explicit compatibility profiles.
5. Automated browser tests for drag/route interactions and the 3D view.