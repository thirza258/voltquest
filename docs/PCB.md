# PCB Engineering Studio

Open `/pcb`. The studio is a browser teaching EDA workflow: schematic → netlist → simulation →
layout → ERC/DRC → manufacturing export → 3D preview, with a grounded design review. The course
track is `/pcb-engineering`. Read [ENGINEERING_STUDIO.md](ENGINEERING_STUDIO.md) for the shared
contracts and [ENGINEERING_STUDIO_PRD.md](ENGINEERING_STUDIO_PRD.md) for the requirements.

## 1. Module map

| Module | Responsibility |
| --- | --- |
| `engine/pcb/units.js` | SI unit constants, prefix formatting/parsing, seeded PRNG |
| `engine/pcb/library.js` | Component definitions, symbols, pins, footprints, simulation models |
| `engine/pcb/schematic.js` | Schematic document, geometry, editing, multi-sheet, BOM |
| `engine/pcb/netlist.js` | Connectivity, named nets, SPICE-style element list |
| `engine/pcb/simulate.js` | MNA DC/transient/AC, FFT, Monte Carlo, faults, battery |
| `engine/pcb/erc.js` | Electrical rule check |
| `engine/pcb/layout.js` | Board, footprints, pads, traces, vias, zones, airwires |
| `engine/pcb/drc.js` | Design rule check and combined validation status |
| `engine/pcb/manufacturing.js` | Gerber, Excellon, BOM, pick-and-place, netlist, PDF, 3D |
| `engine/pcb/project.js` | Versioned project, validation, experiments, checkpoints, submissions |
| `engine/pcb/assistant.js` | Grounded explanation, review proposals, proposal application |
| `features/pcb/PcbStudioPage.jsx` | Studio shell, tabs, local project persistence, undo/redo |
| `features/pcb/pcbSimWorker.js` | Off-main-thread simulation |

## 2. Project schema

```js
{
  schemaVersion: 1, kind: 'pcb', id, name, description, version,
  createdAt, updatedAt, courseId, laboratoryId,
  status: 'draft', visibility: 'private', tags: [],
  schematic: {
    version: 1, activeSheetId,
    sheets: [{ id, name, components: [], wires: [], junctions: [], labels: [] }]
  },
  layout: {
    version: 1,
    board: { widthM, heightM, thicknessM, layers: 2|4, cornerRadiusM, outline: [{x,y}] },
    rules: { traceWidthM, minTraceWidthM, clearanceM, edgeClearanceM, viaDiameterM, viaDrillM, ... },
    placements: [{ id, componentId, footprintId, x, y, rotation, mirror, layer }],
    traces: [{ id, net, layer, widthM, points: [{x,y}] }],
    vias: [{ id, x, y, diameterM, drillM, net }],
    zones: [{ id, net, layer, points: [] }]
  },
  experiments: [{ id, seed, type, inputs, summary, result?, createdAt }],
  validation: { erc: [], drc: [], status, checkedAt, summary? },
  manufacturing: { exports: [], lastExportedAt },
  history: [{ id, label, at, state }]
}
```

Physical values are SI. Schematic symbol geometry is millimetres on a 1.27 mm grid for editing only.
`validatePcbProject` rejects malformed sheets, duplicate component ids, invalid rotations, unknown
footprints, non-finite coordinates and projects over 2 MB. `exportPcbProject` strips the transient
netlist before writing JSON.

## 3. Components and symbols

`COMPONENT_LIST` covers passives (resistor, capacitor, inductor, potentiometer, fuse),
semiconductors (diode, LED, Zener, NPN, N-MOSFET), ICs (op-amp, 555, NAND, regulator), power
(voltage/current source, battery, buck module), connectivity (connector, header, terminal block),
embedded modules (ESP32, Arduino Nano, DHT sensor) and switches/power symbols. Every definition has a
symbol, numbered pins, electrical type, defaults, datasheet reference, footprints and a simulation
model or an explicit unsupported reason.

`simulation.status` is `supported`, `behavioral` or `none`. A `none` part is still checked for
connectivity/power but is never silently simulated. The 555, buck module and microcontroller modules
are connectivity-only; their notes explain the boundary. Footprint pads must cover every symbol pin
number (a test enforces this).

## 4. Connectivity rules

- A wire endpoint touching another wire segment connects (T junction).
- Two wire midpoints crossing connect only through an explicit junction.
- A pin touching a wire at any point connects.
- Pins at the same coordinate connect without a wire.
- Net labels and power symbols with the same name connect globally across sheets.
- Conflicting names on one electrical group are an error (`net_name_conflict`), not a silent choice.
- Ground is `GND`/`GNDA`/`GNDD`/`0`/`VSS`; the solver uses the first ground and warns if several
  ground nets exist.

`buildNetlist` returns named nets with pin references, simulation elements keyed by reference,
warnings, errors, a `pinNets` map and the chosen ground. `netlistToSpice` emits a deterministic
SPICE-style deck for review/export.

## 5. Simulation

`solve` modes:

| API | Model |
| --- | --- |
| `runOperatingPoint(netlist, options)` | DC operating point |
| `runTransient(netlist, options)` | Backward-Euler transient, `dt`/`stopTime` |
| `runAc(netlist, options)` | Complex MNA sweep, Bode data |
| `runMonteCarlo(netlist, options)` | Seeded tolerance runs, summary |
| `spectrum(transient, net)` | Hann-windowed FFT magnitude |
| `responseMetrics(time, signal)` | Rise/settle/overshoot/steady-state metrics |

Supported devices: R, C, L, independent V/I sources with DC/step/pulse/sine waveform, diode, Zener,
Ebers–Moll BJT, square-law N-MOSFET, finite-gain rail-limited op-amp, linear regulator, ideal switch,
NAND gate, potentiometer and battery (SOC-dependent OCV + internal resistance). Fault injection
accepts `{kind:'short'|'open'|'component', netA, netB, elementId}`. Temperature affects `Vt`, diode
saturation current and resistor tempco. AC supports linear R/L/C/source/switch/op-amp circuits and
rejects nonlinear devices rather than pretending to linearise them.

Every result includes `inputs` with seed, temperature and options. The solver returns typed data
(plain arrays), adds a tiny `gmin`, uses damped Newton for nonlinear devices and reports a clear
error for singular matrices or non-convergence. Step counts are capped at 200,000 and stored samples
at 4,000; long runs report progress and are cancellable through the worker.

**Limits:** no Gummel–Poon charge storage, switching-converter internals, transmission lines, noise
analysis, thermal network, PCB parasitics extracted from geometry, or full SPICE model cards. It is
not ngspice and is not a hardware certification. See ENGINEERING_STUDIO_PRD §8.3 for the production
direction.

## 6. ERC and DRC

ERC works from the netlist: unconnected/single-pin nets, output/output and power-output conflicts,
undriven inputs, power pins on signal nets, missing footprints, invalid passive values and
unsupported-model information. DRC checks the board: outline validity, board size/thickness,
footprint fit and edge clearance, footprint overlap, pad/through-hole drill and annular ring,
pad-to-pad clearance, trace width/edge clearance/clearance between different nets, via dimensions
and clearances, zone validity and unrouted airwires.

Both return findings with `severity`, `code`, `category`, `message`, `explanation`,
`recommendation`, `location`, `target` and `net`. The UI's Locate action selects the target. The
default rules are common prototype teaching values, not a fabricator capability sheet or IPC class
certification.

## 7. Manufacturing

`manufacturingPackage(project, netlist, {erc, drc})` produces:

- Gerber RS-274X copper layers, solder mask, silkscreen and `Edge.Cuts`;
- Excellon drill file;
- BOM CSV and pick-and-place CSV;
- SPICE-style netlist;
- a real one-page PDF 1.4 document (Helvetica text + board vector drawing);
- a JSON 3D model;
- a manifest with file sizes, validation counts and an explicit disclaimer.

`checkManufacturingOutputs` validates Gerber format declarations/terminators, Excellon header/trailer,
CSV headers and PDF JSON structure. Exports include the current validation status even when errors
remain; the UI labels the package accordingly. A real fabricator still performs DFM.

## 8. 3D preview and assistant

The 3D tab lazy-loads Three.js and renders an illustrative board, pads, traces, vias, component
boxes and labels with orbit/zoom/exploded view. It is not a STEP model, thermal model or enclosure
fit guarantee.

The assistant tab has two layers:

1. **Grounded review** (no AI provider): deterministic explanations from the actual schematic,
   netlist, layout, simulation and findings, plus proposals such as adding decoupling, changing a
   power rating or widening a trace. Proposals are data; Approve calls `applyProposal`, Reject
   dismisses.
2. **Optional live tutor**: the existing `/api/assistant/chat` endpoint receives a bounded project
   snapshot (`assistantContext`) with no account data. It cannot edit the project.

## 9. Local persistence and shortcuts

Projects autosave to `vq.pcb.project.v1.<id>` after 350 ms. The explorer creates, duplicates, imports,
exports, deletes and checkpoints (max 20). `Ctrl/⌘ Z`, `Shift+Ctrl/⌘ Z`, `R`, `M`, `Delete`, `Esc`
and `1`–`4` switch views. The project file import is bounded and schema-checked.

## 10. Verification

`frontend/src/engine/pcb/pcb.test.js` and `frontend/src/features/pcb/pcbStudio.test.jsx` cover the
reference circuits and the main UI flow. The studio was not tested against a production fabricator,
real hardware or a full browser interaction matrix; drag/route tests beyond the jsdom flow and the
Three.js view remain manual/release checks.

## 11. Mechanical engineering courses (2026-12-24)

Courses 21–28 (`Advanced`) and 29–36 (`Expert`) of `/pcb-engineering` treat the board as a mechanical part:
materials, stiffness, tolerances, enclosures, fasteners, heat transfer, cooling, connectors, vibration, shock,
solder fatigue, warpage, flex, finite elements, reliability and a capstone.

| Source | Purpose |
| --- | --- |
| `scripts/pcb_courses/cNN_to_cNN.py` | Course text. The author writes the correct option first; `common.py` places it from a hash of the question id. |
| `scripts/pcb_courses/code/<course-id>.py` | The course's calculator: standard library only, prints the results the lessons quote, ends with `Checks passed: True`. |
| `scripts/generate_pcb_mechanical_json.py` | Validates, runs the calculators and replaces courses 21–36 in `content/pcb-engineering.json`. `--check` fails when the JSON is stale. |
| `frontend/src/features/pcb/mechanicalLabs.test.js` | Rebuilds each studio lab in the real engine and compares it with the numbers in the course. |

**How the labs use the studio.** The solver has no thermal, structural or vibration model. Twelve labs use it as
an analog computer and say so on the course page:

| Subject | 1 V | 1 A | Resistance | Capacitance | Inductance |
| --- | --- | --- | --- | --- | --- |
| Heat | 1 K | 1 W | K/W | J/K | – |
| Springs and bars | 1 µm or 1 mm (stated per lab) | 1 N | compliance | – | – |
| Tolerance stack | 1 mm | fixed at 1 A | 1 Ω = 1 mm | – | – |
| Vibration and shock | base or response motion, g | – | damping | 1/stiffness | mass |

A current source drives current out of its − pin in the external circuit (SPICE convention), so these labs put +
on GND and − on the loaded net. Source fields reject zero, so a step or sine source uses a DC offset of `1n`.
Course 24 reads component heights from the 3D model. Courses 32, 33 and 35 run only in their calculators.

**Limits.** The formulas are first estimates for learning. Steinberg's limit, the Engelmaier and Norris-Landzberg
models and Peck's equation are empirical, and their constants depend on the alloy, package or mechanism; each course
says when a test or the governing standard decides. Lesson text, exams and the titles shown on the hub are in English, as in the rest of the
track; page titles, descriptions and the hub's own text are translated.
