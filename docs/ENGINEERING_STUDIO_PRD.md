# VoltQuest — PCB & Drone Engineering Simulator and Curriculum Expansion

**Product:** VoltQuest · **Document type:** Product Requirements Document · **Priority:** Strategic product expansion
**Saved:** 2026-12-10 · This is the implementation reference for the PCB Engineering Studio, the Drone
Engineering Studio and the Engineering Curriculum expansion. Read it with
[CONTRACTS.md](CONTRACTS.md), [ENGINEERING_STUDIO.md](ENGINEERING_STUDIO.md) and
[IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md).

> Source note: the user supplied this PRD with embedded illustrations and Mermaid/CSS artefacts.
> This copy keeps every requirement, table and state machine and drops only the presentation
> artefacts. Where the PRD names a technology as a recommendation, it is retained as a
> recommendation, not a requirement.

## 1. Product vision

Transform VoltQuest from a collection of engineering learning experiences into a comprehensive,
interactive engineering education platform where users can **design, simulate, test, diagnose,
optimize, and validate real engineering systems**.

The expansion focuses on two major engineering domains:

1. **PCB Engineering Studio** — schematic design, circuit simulation, PCB layout, routing,
   validation, and manufacturing preparation.
2. **Drone Engineering Studio** — quadcopter construction, flight dynamics, flight controller
   development, PID tuning, autonomous missions, and hardware integration.

Both studios must integrate with VoltQuest's existing course, learning-map, challenge, assessment,
and project systems. The target experience combines aspects of KiCad, LTspice, PX4 and ArduPilot,
but prioritizes an accessible, browser-based learning experience rather than replicating every
feature of professional engineering software immediately.

## 2. Product objectives

| Objective                | Expected outcome                                                              |
| ------------------------ | ----------------------------------------------------------------------------- |
| PCB design education     | Users can design and validate complete PCB projects.                          |
| Circuit engineering      | Users understand electrical behavior through interactive simulation.          |
| Drone engineering        | Users can construct, configure, and fly virtual quadcopters.                  |
| Flight control education | Users can tune and evaluate flight controllers.                               |
| Practical learning       | Courses require actual engineering tasks, not just multiple-choice questions. |
| Assessment               | Users demonstrate measurable technical competency.                            |
| Project integration      | Every completed lab can become a portfolio project.                           |

**Non-goals:** do not replace professional KiCad or commercial PCB CAD completely; do not guarantee
manufacturing compatibility with every fabricator; do not guarantee simulated drone firmware is safe
for real flight; do not provide unrestricted real-drone control through a browser; do not treat
simulation results as hardware certification.

## 3. PCB Engineering Studio

### 3.1 Overview

A dedicated studio progressing from circuit fundamentals to complete PCB design and manufacturing
preparation. The workflow is: **Circuit Design → Circuit Simulation → PCB Layout → Validation →
Manufacturing Preparation.**

### 3.2 PCB-01: Schematic editor

Features: interactive component placement; wire and electrical connection management; component
rotation and mirroring; multi-sheet schematic support; grid snapping and alignment; component
properties panel; net labels and power symbols; junction and connection indicators; undo/redo and
clipboard; zoom, pan, selection and keyboard shortcuts; automatic netlist generation.

Initial component library:

| Category | Components |
| --- | --- |
| Passive | Resistors, capacitors, inductors |
| Semiconductor | Diodes, LEDs, transistors, MOSFETs |
| Integrated circuits | Op-amps, timers, logic gates |
| Power | Voltage regulators, converters, batteries |
| Connectivity | Connectors, headers, terminal blocks |
| Embedded | ESP32, Arduino-compatible modules, sensors |

Every component must contain: unique component ID; electrical symbol; pin definitions; electrical
characteristics; datasheet reference; available footprints; simulation model when supported.

### 3.3 PCB-02: Circuit simulation engine

Required modes: DC operating point; transient analysis; AC analysis; Bode plot; oscilloscope; logic
analyzer; FFT analysis.

Advanced features: component tolerance modelling; Monte Carlo analysis; temperature-dependent
parameters; battery discharge modelling; power consumption estimation; short-circuit and
open-circuit injection; component failure simulation.

Technical direction: use a SPICE-compatible engine such as ngspice rather than a full circuit solver
from scratch; the frontend communicates through a defined simulation API. (Implementation note: the
first release uses a deterministic browser teaching MNA solver with the same API shape; ngspice
integration remains the production direction. See ENGINEERING_STUDIO.md.)

### 3.4 PCB-03: PCB layout editor

Board outline editor; component footprint placement; interactive trace routing; automatic airwire
visualization; via placement; copper layer management; ground planes and copper zones; track width
configuration; clearance configuration; layer visibility; component alignment and grouping; board
dimension measurements; interactive 2D rendering; 3D preview.

Layer support: top copper, bottom copper, inner copper, solder mask, silkscreen, board outline.
Support two-layer boards first, then four-layer and multilayer.

### 3.5 PCB-04: Design validation

**ERC:** unconnected pins; incorrect electrical pin combinations; missing power connections;
conflicting electrical connections; invalid component configurations.

**DRC:** track clearance violations; unconnected nets; copper-to-edge clearance; incorrect drill
dimensions; trace width violations; invalid via dimensions; solder mask clearance issues;
overlapping footprints; manufacturing constraint violations.

Every result includes severity, category, location, explanation, recommended correction, and direct
navigation to the affected object.

### 3.6 PCB-05: Manufacturing preparation

Outputs: Gerber (fabrication layers), Excellon (drill), BOM, pick-and-place, netlist, PDF
(documentation), 3D model (mechanical preview). Exports are generated from the validated project
state. The application must distinguish simulation validation from manufacturer-specific fabrication
acceptance.

### 3.7 PCB-06: 3D assembly visualization

Board thickness; 3D component models; orientation; connector placement; enclosure compatibility
preview; rotation and zoom; exploded view; component height inspection. Future: STEP export,
enclosure design, collision detection, thermal visualization.

### 3.8 PCB-07: AI engineering assistant

Capabilities: explain circuit behavior; recommend components; identify possible design problems;
explain ERC/DRC violations; suggest circuit configurations; explain datasheets; suggest alternatives;
diagnose simulation results; generate documentation.

Constraints: use actual project data, component specifications and simulation results; never silently
modify schematics, replace components or reroute traces. All modifications are proposed as
reviewable changes requiring user approval.

## 4. Drone Engineering Studio

### 4.1 Overview

Expand the existing Rotor Rising drone experience into a comprehensive drone engineering and
flight-control simulation environment. The current implementation already includes quad-X
configurations, propulsion parameters, six-degree-of-freedom dynamics, ESC protocols, telemetry,
blackbox replay and gate-course editing. Build on these foundations; do not replace them.

### 4.2 DRONE-01: Advanced drone configuration

Configurable parameters:

| Category | Parameters |
| --- | --- |
| Frame | Size, geometry, material, mass |
| Motors | KV rating, resistance, torque characteristics |
| Propellers | Diameter, pitch, blade count |
| ESC | Current rating, protocols, response |
| Battery | Cell count, capacity, voltage, internal resistance |
| Flight controller | MCU, loop frequency, sensor configuration |
| Sensors | IMU, gyroscope, accelerometer, barometer, GPS |
| Payload | Weight, position, power consumption |

Support 3-, 5- and 7-inch quadcopters; Quad-X and additional supported configurations; custom
motor/propeller/battery combinations; compatibility checking; centre-of-gravity visualization;
weight and thrust estimation.

### 4.3 DRONE-02: Advanced flight physics

Six-degree-of-freedom rigid-body dynamics; quaternion orientation; aerodynamic drag; wind
disturbance; propeller thrust modelling; motor response delay; ESC response; battery voltage sag;
ground effect; mass and inertia; propeller torque. Environment presets: indoor laboratory, outdoor
calm, moderate wind, strong wind, high altitude, racing circuit, obstacle course. Fidelity levels:
Educational (simplified/fast), Advanced (realistic disturbances), Research (detailed parameterization
and repeatable experiments).

### 4.4 DRONE-03: Flight Controller Lab

Control algorithms: PID; rate mode; angle mode; attitude stabilization; cascaded PID; motor mixing;
control allocation; anti-windup; output saturation; feedforward.

Tuning interface: interactive PID sliders; live response graph; target versus actual attitude; motor
output visualization; disturbance injection; before/after comparison; parameter presets; experiment
saving.

Evaluation metrics: rise time; settling time; overshoot; steady-state error; oscillation;
disturbance rejection. Students must understand why a controller is unstable, sluggish or overly
aggressive, not just receive a score.

### 4.5 DRONE-04: Sensor fusion and state estimation

Accelerometer and gyroscope calibration; sensor noise and bias; complementary filter; Madgwick
filter; Extended Kalman Filter; AHRS visualization; orientation estimation; fusion comparisons.
Visualize raw measurements, filtered measurements, estimated roll/pitch/yaw, actual simulated
orientation and estimation error.

### 4.6 DRONE-05: Autonomous mission planner

Upgrade the gate-course editor into a mission planning environment: multiple waypoints; waypoint
altitude; flight speed; heading/orientation; takeoff and landing sequences; mission sequencing; flight
path visualization; geofencing; obstacle placement; return-to-home; emergency landing; pause and
resume; mission replay. Distinguish planned paths from paths actually flown.

Mission state machine:

`Preflight → Takeoff → [Checks pass → Navigation → WaypointReached → (more waypoints) → Mission
complete → Landing → Completed]` with failure branches `Preflight/Takeoff/Navigation → Failed →
Failsafe → ReturnToHome / EmergencyLanding`.

### 4.7 DRONE-06: Fault injection and diagnostics

Fault scenarios: IMU bias; gyroscope noise; accelerometer failure; motor failure; ESC communication
failure; incorrect motor mapping; battery voltage sag; receiver signal loss; GPS signal loss; I2C
communication failure; excessive vibration; incorrect PID configuration.

The user must: configure or receive a faulty drone; run a diagnostic test; analyse telemetry and logs;
identify the underlying issue; apply a correction; run the test again; compare results. Provide an
automated diagnostic report with root cause, evidence and corrective action.

### 4.8 DRONE-07: Telemetry and blackbox analysis

Visualizations: attitude; gyroscope; accelerometer; motor outputs; battery voltage; current
consumption; setpoints; PID outputs; GPS position/altitude; signal strength; flight events. Features:
timeline replay; pause/resume/playback speed; event markers; graph synchronization; filtering; CSV
export; multi-flight comparison; anomaly detection.

### 4.9 DRONE-08: Hardware-in-the-loop integration

Architecture: simulation engine; hardware communication adapter; firmware integration layer;
telemetry ingestion; sensor data abstraction; test and validation service. Potential integrations:
ESP32, ESP32-S3, compatible flight controllers, PX4 and ArduPilot development environments.
Hardware integration must use explicit compatibility profiles. Simulator-only firmware helpers must
never be presented as automatically compatible with real flight hardware. Start with HIL testing and
controlled bench experiments before physical flight.

## 5. Engineering Curriculum Expansion

Every course contains: learning objectives; prerequisite knowledge; engineering theory; interactive
demonstrations; guided simulator laboratory; independent engineering challenge; automated evaluation;
final assessment; saved project artifact.

### 5.1 PCB Engineering curriculum (20 courses)

| Level | Course | Core competency |
| --- | --- | --- |
| 1 Foundations | Electrical Engineering Fundamentals | Voltage, current, resistance, power |
| 1 Foundations | Electronic Components and Datasheets | Component selection |
| 1 Foundations | Digital Electronics and Logic | Digital systems |
| 1 Foundations | Basic Circuit Analysis | Series, parallel, Kirchhoff |
| 2 Circuit Design | Analog Circuit Design | Analog circuits |
| 2 Circuit Design | Transistors and MOSFETs | Switching and amplification |
| 2 Circuit Design | Operational Amplifiers | Signal conditioning |
| 2 Circuit Design | Power Supplies and Regulation | Power conversion |
| 3 PCB Design | Schematic Capture and Netlists | Schematic design |
| 3 PCB Design | Footprints and Component Libraries | Physical mapping |
| 3 PCB Design | PCB Placement and Routing | Board layout |
| 3 PCB Design | Multilayer PCB Design | Layer management |
| 4 Advanced | ERC and DRC | Design validation |
| 4 Advanced | Signal Integrity | High-speed design |
| 4 Advanced | Power Integrity and Thermal Design | Power/thermal engineering |
| 4 Advanced | PCB Manufacturing and Assembly | Fabrication/assembly |
| 5 Projects | ESP32 Development Board | Embedded hardware |
| 5 Projects | Battery Management PCB | Battery/power systems |
| 5 Projects | IoT Sensor and Communication PCB | Connected electronics |
| 5 Projects | Complete PCB Engineering Capstone | Full PCB lifecycle |

### 5.2 Drone Engineering curriculum (20 courses)

| Level | Course | Core competency |
| --- | --- | --- |
| 1 Foundations | Multirotor Systems | Drone architecture |
| 1 Foundations | Frames, Motors, and Propellers | Propulsion |
| 1 Foundations | ESC, Battery, and Power Distribution | Electrical systems |
| 1 Foundations | Drone Wiring and Safety | Hardware fundamentals |
| 2 Electronics | ESP32 Flight Controller Architecture | Embedded systems |
| 2 Electronics | IMU, Gyroscope, and Accelerometer | Sensors |
| 2 Electronics | Barometer and Sensor Calibration | Sensor accuracy |
| 2 Electronics | RC Receivers and Communication Protocols | Control communication |
| 3 Flight Control | Quadcopter Physics and 6-DOF Dynamics | Flight mechanics |
| 3 Flight Control | Motor Mixing and Control Allocation | Actuation |
| 3 Flight Control | PID Flight Controller | Feedback control |
| 3 Flight Control | Attitude Estimation and Sensor Fusion | State estimation |
| 4 Advanced | ESC Protocols and Motor Characterization | Propulsion control |
| 4 Advanced | Flight Controller Tuning and Optimization | Controller optimization |
| 4 Advanced | Autonomous Navigation and Waypoints | Mission planning |
| 4 Advanced | Telemetry and Blackbox Analysis | Flight diagnostics |
| 5 Projects | Drone Diagnostics and Fault Injection | Troubleshooting |
| 5 Projects | Flight Safety and Failsafe Systems | Failure handling |
| 5 Projects | Hardware Integration and HIL | Embedded integration |
| 5 Projects | Complete Quadcopter Engineering Capstone | End-to-end drone engineering |

### 5.3 Course learning experience

Every course follows **Learn → Explore → Build → Challenge → Validate → Demonstrate**.

Example PCB laboratory — design a regulated 5 V supply: select components; create a schematic;
connect the circuit; simulate input/output voltage; evaluate current and power dissipation; convert
to PCB; route; resolve required DRC violations; export a manufacturing package. Evaluation covers
electrical accuracy, component selection, simulation behaviour, PCB quality and documentation.

Example drone laboratory — stabilize a quadcopter with PID: configure the drone; inspect sensors;
configure PID; apply an attitude disturbance; measure response; tune; compare original/optimized
performance; submit telemetry and a report. Evaluation covers stability, settling time, overshoot and
disturbance rejection.

## 6. Engineering assessment system

### 6.1 Assessment types

Knowledge assessment; guided laboratory; engineering challenge; simulation assessment; design
review; capstone.

### 6.2 Scoring framework

| Category | Weight |
| --- | --- |
| Theoretical understanding | 15% |
| Engineering design | 20% |
| Simulation accuracy | 20% |
| Validation and debugging | 20% |
| Documentation | 10% |
| Final challenge | 15% |
| **Total** | **100%** |

Passing: overall 80%; all required safety checks passed; zero critical validation failures;
mandatory capstone submission. Scoring is configurable per course. A safety-critical failure cannot
be compensated by a high theoretical score.

### 6.3 Automated assessment engine

Reusable validators.

PCB: net connectivity; component correctness; electrical constraints; simulation output; PCB
dimensions; routing completeness; DRC results; manufacturing export completeness.

Drone: configuration correctness; propulsion feasibility; sensor calibration; controller stability;
response characteristics; mission completion; failsafe behaviour; diagnostic accuracy.

Each assessment result contains score, passed/failed checks, evidence, suggested corrections, attempt
history and performance trends.

## 7. Unified Engineering Workspace

### 7.1 Layout

Areas: main viewport (schematic, PCB or 3D drone scene); project explorer (files, components,
layers, experiments); properties panel; simulation panel; console (logs/warnings/diagnostics);
results panel (charts, validation, reports); AI assistant.

UX: professional desktop-grade interface; resizable panels; dockable workspaces where practical;
keyboard shortcuts; command palette; context menus; undo/redo; persistent workspace layout; project
autosave; dark/light themes; responsive layout. Reuse common workspace infrastructure but preserve
discipline-specific workflows.

## 8. Technical architecture

### 8.1 Principles

The two simulators have independent domain engines. Do not build one monolithic simulator service
containing PCB calculations, flight dynamics, course logic and hardware communication.

```text
VoltQuest Frontend
  Unified Engineering Workspace
  Course and Assessment Platform
PCB Engineering Studio          Drone Engineering Studio
  Schematic/Netlist Engine        Flight Dynamics Engine
  SPICE Simulation Service        Flight Controller Engine
  PCB Layout/DRC Engine           Sensor Simulation
  Manufacturing Export Service    Mission Planning Engine
  Hardware Integration Adapter (shared)
Shared Project Service · Project/Experiment Storage · Automated Assessment Engine · Reports
```

### 8.2 Component responsibilities

Frontend workspace; PCB domain engine; SPICE service; DRC/ERC service; drone physics engine; flight
controller engine; mission engine; hardware adapters; project service; assessment service; report
service.

### 8.3 Implementation technologies (recommendations)

Existing React/TypeScript stack; SVG or Canvas 2D editor; Three.js 3D; dedicated PCB geometry/routing
engine; ngspice; KiCad-compatible formats where feasible; extend the existing drone physics engine
incrementally; TypeScript/Rust/native modules for numerical work; Web Workers; backend workers for
heavy simulation; existing persistence; existing charts; unit/integration/deterministic/E2E tests.

Engineering requirements: simulation must not block the UI thread; runs reproducible from recorded
parameters and seeds; versioned schemas; SI units internally; long runs cancellable with progress;
outputs exportable; every result traceable to its inputs; distinguish educational approximations from
validated models.

## 9. Data model and project management

Shared project: project ID; user ID; name; type; description; version; created/modified dates;
associated course/laboratory; status; visibility; tags.

PCB project data: schematics; components; libraries; netlists; footprints; board geometry; layers;
routing; simulation experiments; validation results; manufacturing outputs.

Drone project data: frame; motors/propellers; battery/ESC; sensors; flight-controller parameters;
environment; mission plans; experiments; telemetry; blackbox logs; validation results.

Versioning: autosave; manual checkpoints; version history; duplication; restore; experiment comparison;
course submission snapshots. A submitted assignment preserves the exact project and simulation state
used for grading.

## 10. Security, reliability and safety

Protections: isolate simulation processes; validate imported project files; restrict filesystem
access; upload size limits; prevent arbitrary code execution through project data; API auth;
rate-limit expensive simulation; audit admin/hardware events; per-user resource limits; protect
private submissions.

Drone safety: props-off bench mode; explicit warnings before hardware operations; hardware
integration disabled by default; simulation-only firmware helpers clearly labelled; failsafe tested
in simulation; no automatic transition from virtual simulation to physical flight.

PCB reliability: explicit validation status; manufacturing constraint profiles; correct export
generation; documented simulation assumptions; unsupported components/models clearly identified.

## 11. Development roadmap

1. **P0 Foundation** — audit existing PCB/circuit/drone work; shared project schemas; versioned
   simulation APIs; deterministic experiment storage; execution isolation; reusable assessment
   interfaces.
2. **P0 First release** — PCB component library; schematic editor; netlist generation; DC operating
   point; transient; oscilloscope; first four PCB courses.
3. **P0 First release** — footprint mapping; two-layer PCB editor; interactive routing; ERC/DRC;
   basic 3D preview; Gerber and Excellon export.
4. **P1 Expansion** — improved motor/battery models; wind/aerodynamics; sensor noise; PID tuning
   interface; response graphs; automated controller evaluation.
5. **P1 Expansion** — fault injection; sensor failure scenarios; blackbox improvements; diagnostic
   challenges; automated fault evaluation.
6. **P1 Expansion** — 40 courses; guided labs; practical grading; project submissions; competency
   progression.
7. **P2 Advanced** — multilayer PCB; signal/power integrity; thermal analysis; advanced circuit
   simulation; autonomous missions; HIL.
8. **P2 Advanced** — context-aware AI assistant; design review; experiment analysis; automated
   documentation; portfolio and project reports.

## 12. Acceptance criteria

| Area | Acceptance criteria |
| --- | --- |
| PCB schematic | Users can create, edit, connect, save and reopen circuits. |
| Circuit simulation | Supported circuits produce repeatable numerical results. |
| PCB layout | Users can place footprints and route nets. |
| PCB validation | ERC and DRC identify configured violations accurately. |
| PCB export | Fabrication outputs are generated and pass format-level checks. |
| Drone configuration | Users can configure and save different quadcopter builds. |
| Flight simulation | Dynamics respond consistently to inputs/disturbances. |
| PID laboratory | Users can tune parameters and compare response metrics. |
| Sensor simulation | Users observe raw and filtered readings. |
| Mission planner | Users create, execute and replay multi-waypoint missions. |
| Diagnostics | Injected faults are detectable through observable evidence. |
| Courses | Courses include guided labs and independently graded challenges. |
| Assessment | Scores derive from actual project and simulation results. |
| Reliability | Simulation is isolated, cancellable and reproducible. |

Testing strategy: unit tests for electrical/flight calculations; numerical regression tests on known
reference circuits and flight scenarios; integration tests for persistence/APIs; validation tests with
deliberately invalid PCB designs; deterministic replay tests; E2E course completion/submission tests;
performance tests; security tests for imported project files and hardware interfaces.

## 13. Success metrics

Course completion rate; laboratory completion rate; first-attempt success; simulation success rate;
validation defect detection; challenge improvement; project creation rate; project reuse rate;
assessment reproducibility; simulation latency. Track PCB and Drone separately.

## 14. Final product direction

VoltQuest should become an **interactive engineering education and experimentation platform**, not
just an online course platform with embedded simulators. The defining learning loop is
**Design → Simulate → Test → Diagnose → Optimize → Demonstrate**. Every course should result in a
working engineering artifact or measurable experiment.

**Implementation recommendation:** prioritize a fully working two-layer PCB workflow and a
measurable drone PID/diagnostics laboratory before advanced features such as multilayer routing,
autonomous navigation, thermal simulation, or complete HIL support. Extend existing Rotor Rising,
course infrastructure, and breadboard capabilities rather than creating duplicate systems.