# PRD implementation verification

The platform PRD ("VoltQuest — Complete Engineering Learning Platform", phases P0–P2) is audited
requirement by requirement in [PLATFORM_PRD_AUDIT.md](PLATFORM_PRD_AUDIT.md). After Phase 1 steps 1–6
(2026-12-07): 772 requirements; 296 verified, 33 insufficiently tested, 138 incomplete, 205 not
implemented, 95 blocked, 5 not applicable (snapshot before them: 211 verified). The entries below
record what each request delivered.

### Digital Forensics Academy, incomplete (2026-12-26)

| PRD section | Implementation | Evidence |
| --- | --- | --- |
| §4 Curriculum | 52 of 52 courses, 208 lessons, checkpoints, practice, exams of five questions | `scripts/generate_forensics_json.py`, `backend/tests/test_forensics_content.py`, `test_certificates.py` |
| §6 Workbench and laboratories | all 12 panels; disk, memory, network, log, mobile and firmware views. 6 of 20 guided labs have evidence | `frontend/src/engine/forensics/**/*.test.js`, `frontend/src/features/forensics/lab/*.test.jsx` |
| §7 Investigations and scoring | weighted score with penalties; 6 of 26 investigations | `score.test.js`, `cases.test.js` |
| §9 External tools | 1 of 12 guides (ExifTool) | `scripts/forensics_courses/tools.py` |
| §10.3 Integrity and custody | SHA-256 of the real bytes, protected originals, working copies, custody log, export | `evidence.test.js`, `core.test.js` |
| §12 Paths and competencies | 10 paths, 18 competencies | `backend/tests/test_paths.py` |
| §15 Phase 4 Python lab | Pyodide in a worker; 1 of 11 planned exercises | `content/digital-forensics-python.json` |
| §16 Indonesian content | not started | `scripts/forensics_i18n.py --check` lists it |

The acceptance criteria "all 26 scenarios", "English and Indonesian" and "`make check` passes" are not met. The full list is in [DIGITAL_FORENSICS.md §12](DIGITAL_FORENSICS.md).

### Language loading split and translation review (2026-12-23)

| Area | Implementation | Evidence |
| --- | --- | --- |
| First-visit payload in other languages | `<locale>.json?core` (interface strings + page metadata) before first paint, full dictionary after; budget check covers the worst locale (681.5 kB) | `frontend/vite-locales.test.js`, `frontend/src/i18n/i18n.test.jsx`, `scripts/check.sh`; Chromium first-visit check |
| Translation coverage | 1,673 interface sentences reviewed per locale; 520 missing interface strings and 77 cryptography page titles added | `frontend/src/i18n/sourceStrings.test.js`, `frontend/vite-locales.test.js` |

Open: ~1,900 cryptography lab labels have no translations (English in every language).

### Six languages with indexable language URLs (2026-12-14)

| Area | Implementation | Evidence |
| --- | --- | --- |
| Locales | en (default), id, es, ja, ru, zh-CN; lazy dictionaries; code-damage guard; reviewed interface labels | `frontend/src/i18n/i18n.test.jsx` (same keys, zero code damage, placeholders, async load) |
| Language URLs | `/id`, `/es`, `/ja`, `/ru`, `/zh-cn` prefixes; in-place switch; Back/Forward; stored choice | `frontend/src/i18n/localeHistory.test.jsx`, `frontend/localeRoutes.test.js`; Chromium check |
| SEO | translated titles/descriptions, self canonical, hreflang, og:locale, per-language prerendered HTML, 4,128-URL sitemap, robots rules per prefix | `frontend/src/ui/SeoManager.test.jsx`, `frontend/vite-prerender.test.js`, `frontend/vite-sitemap.test.js` |

es/ja/ru/zh-CN are machine translations checked for code damage, with short interface labels
reviewed in context. The sandbox header overflows at 768 px in every language (pre-existing).

### PCB Engineering Studio, Drone Engineering Lab and 40-course expansion (2026-12-10)

| PRD area | Implementation | Evidence |
| --- | --- | --- |
| PCB-01 schematic editor | Component library, symbols, pins, footprints, datasheets, nets, labels, power symbols, junctions, multi-sheet, move/rotate/mirror/delete, undo/redo, BOM | `engine/pcb/pcb.test.js`, `features/pcb/pcbStudio.test.jsx` |
| PCB-02 simulation | DC, transient, AC/Bode, FFT, Monte Carlo, temperature, battery, power, short/open/component faults, tolerance; worker execution and deterministic seeds | `engine/pcb/simulate.js`, `engine/pcb/pcb.test.js` |
| PCB-03 layout | Two-/four-layer board, footprints, pads, traces, vias, zones, airwires, dimensions, layer visibility | `engine/pcb/layout.js`, `features/pcb/LayoutCanvas.jsx` |
| PCB-04 validation | ERC (unconnected pins, conflicts, power, values) and DRC (clearance, width, edge, drill, annular ring, overlap, unrouted); locateable findings | `engine/pcb/erc.js`, `engine/pcb/drc.js`, tests |
| PCB-05 manufacturing | Gerber, Excellon, BOM, pick-and-place, netlist, PDF, 3D JSON with format checks and manifest | `engine/pcb/manufacturing.js`, tests |
| PCB-06 3D | Lazy Three.js assembly preview with orbit/zoom/exploded view | `features/pcb/Pcb3DView.jsx` (manual) |
| PCB-07 assistant | Grounded review and reviewable proposals; optional existing live tutor with bounded context | `engine/pcb/assistant.js`, `AssistantPanel.jsx` |
| DRONE-03 PID lab | Cascaded PID, anti-windup, saturation, motor lag, disturbances, presets, metrics, comparison | `engine/drone-lab/control.js`, 19 engine tests |
| DRONE-04 sensor fusion | IMU simulation, calibration, complementary/Madgwick/EKF, error comparison | `engine/drone-lab/sensorFusion.js`, tests |
| DRONE-05 missions | Waypoints, geofence, obstacles, receiver/GPS loss, pause/resume, RTH, emergency landing, state timeline, planned vs flown, replay data | `engine/drone-lab/mission.js`, tests |
| DRONE-06 diagnostics | 12 faults, feature extraction, root cause/evidence/correction, correction rerun | `engine/drone-lab/faults.js`, tests |
| DRONE-07 telemetry | Analysis, anomalies, event markers, CSV, multi-run comparison | `engine/drone-lab/telemetry.js`, tests |
| DRONE-08 HIL | Explicit profiles, message contract, bench checklist, hardware disabled | `engine/drone-lab/hil.js`, tests |
| §5 curriculum | 20 PCB + 20 drone courses, 160 lessons, 200 exam questions, 160 checkpoints; catalogue/certificates/progress/search | content files; `test_engineering_content.py`; certificate tests 329 |
| §6 assessment | Evidence-based weights, configurable pass mark, safety-critical blocking, attempts/trends | `engine/engineering/assessment.js`, tests, Assessment tabs |
| §9 projects | Versioned PCB schema, experiments, checkpoints, exported/imported JSON, submission snapshot | `engine/pcb/project.js`, tests |
| §10 safety/security | Bounded import, schema validation, worker isolation/cancellation, local-only persistence, hardware disabled, props-off checklist, explicit disclaimers | code/tests/docs |
| Mechanical extension (2026-12-24, not in the PRD) | PCB courses 21–36: 8 Advanced and 8 Expert, each with a Python calculator; 12 labs run in the studio as equivalent circuits, 1 uses its board tools, 3 run only in the calculator | `scripts/generate_pcb_mechanical_json.py --check`; `mechanicalLabs.test.js`; `test_engineering_content.py` |

**Limits:** no server-backed engineering projects or submission upload; no ngspice; no arbitrary
board outline drawing or copper-pour fill; no thermal/EMC analysis; no real hardware/HIL transport,
PX4/ArduPilot lockstep or real-flight certification; no cross-browser/screen-reader certification.
Read [ENGINEERING_STUDIO.md](ENGINEERING_STUDIO.md), [PCB.md](PCB.md) and [DRONE_LAB.md](DRONE_LAB.md).

### Platform PRD Phase 1, step 6: global search (2026-12-07)

| PRD item | Implementation | Evidence |
| --- | --- | --- |
| VQ-009 sources (§3.3 R1–R5, R7) | `/api/search` over learning paths, the 28 competencies (as topics), all 289 catalogue courses, tutorials and campaign levels (in-memory index from `content/`), plus published projects and live discussions (queried live) | `backend/tests/test_search.py` |
| Search capabilities (§3.3 SC1–SC8) | Every query word must match; relevance and recent sorting; type, difficulty and category filters with counts; title suggestions; learning-path recommendations when nothing matches; limit/offset pagination | `backend/tests/test_search.py`, `frontend/src/features/search/search.test.jsx` |
| Visibility (§3.3 AC2, AC3) | Only `is_public` projects and live discussions under the community rule; a withdrawn opening post is never matched; exam questions, answers and level solutions are never indexed | `backend/tests/test_search.py`, `make check-postgres` (case 6) |
| Links and refresh (§3.3 AC1, AC5) | Every result URL is an app route (competencies open at `/paths/{path}#competency-{id}`); the index rebuilds from `content/` after a cache clear or restart without writing to it | `backend/tests/test_search.py` |
| Interface (§3.3 AC4) | `/search` with address-driven state, header link (section menu on phones), Indonesian interface strings | `frontend/src/features/search/search.test.jsx`; manual Chromium check at 375–1280 px |

**Limits:**
- Matching is word-prefix over content and substring `LIKE` over projects and discussions, so a query
  can match community text mid-word; accents are ignored in content but not in the database. No
  stemming, synonyms or typo tolerance.
- Course, path and lesson text is English: Indonesian queries rarely match. Only the interface is translated.
- Each community type ranks its 530 most recent matches; an older, better-matching project or
  discussion beyond that window is counted in `total` but not shown. Pages stop at offset 480 (the
  interface pages the first 500 results).
- `docs/*.md` (3.3-R6), learning-map topics and the MATLAB function reference are not indexed.
- The content index is rebuilt only on restart or `catalog.clear_cache()`, not when files change
  under a running server; there is no background indexing job (11.5-R5).
- 120 searches per minute per client address; clients behind one address share it.
- Mobile and desktop were checked by hand, not by an automated browser test: the search flow at 375 and
  1280 px, header and page overflow at 320, 375, 640, 700, 768, 800, 900, 1024 and 1280 px. At 320 px the app header overflows by 35 px on every page; that predates search.

### Platform PRD Phase 1, step 5: learning paths and competencies (2026-12-07)

| PRD item | Implementation | Evidence |
| --- | --- | --- |
| VQ-003 learning paths (§3.1) | `content/paths.json`: 8 versioned paths (embedded, networking, ML, cloud, robotics/vision, security, HPC, data analysis) with introduction, objectives, required and optional modules, a capstone module and next paths; validated against the catalogue | `backend/tests/test_paths.py` |
| VQ-004 competencies (§3.1, §4.2) | 28 competencies with description, difficulty, related courses, required skills, assessment criteria and mastery threshold; mastery from server-graded exams only | `backend/tests/test_paths.py` |
| VQ-006 prerequisites and locking | Module status (completed, available, locked) and path completion computed on the server; credit only in order; course pages stay open | `backend/tests/test_paths.py` |
| VQ-007 enrollment and learner view | `path_enrollments` (migration 0004), `/api/paths/*`, `/api/competencies/*`; `/paths`, `/paths/:id`, paths and competencies on `/profile` | `frontend/src/features/paths/paths.test.jsx`, `make check-postgres` |

**Limits:**
- Course pages, exams and certificates are not gated by paths (PRD 3.1-AC7); the server enforces path
  credit and its order. Course prerequisites stay advisory outside paths.
- A pass imported from browser history unlocks modules but is self-reported: it never verifies a path
  or masters a competency.
- Competencies have three states (not started, in progress, mastered), not the five in PRD §4.2, and use
  exam scores only (no lab, project or consistency evidence).
- Capstone modules are exam courses; project submissions are PRD §4.4.
- Path and competency text is English only; the interface around it is translated.
- No placement test and no path-to-path prerequisites.
- An account that was already claimed and signed in before server progress existed never imports its
  browser history (the import is for guests only, CONTRACTS §34). Its course pages can show a browser
  pass that the path page does not count until the exam is taken again.

### Platform PRD Phase 1, steps 1–4 (2026-12-07)

| PRD item | Implementation | Evidence |
| --- | --- | --- |
| VQ-008 catalogue consistency (§3.4) | `content/course-catalog.json` registry read by backend, sitemap, prerender, SEO, header and directory; computed counts; generated `docs/CATALOG.md` | `frontend/courseCatalog.test.js` |
| §3.5 security foundation | Shared database-backed rate limits, audit events, revocable tokens, JWT secret checks, request ids, JSON logs, generic 500s, SQLite foreign keys | `backend/tests/test_security_foundation.py` |
| §3.5 migrations and backups | Alembic (baseline adopts existing databases), `python -m app.db.backup export/restore` | `backend/tests/test_migrations.py`, `backend/tests/test_backup.py` |
| VQ-005 server-side course progress (§3.2) | `/api/course-progress`: lesson reads, server-graded attempts, one-time browser import; `progressSync.js` keeps the browser copy for offline use | `backend/tests/test_course_progress.py`, `frontend/src/features/courses/progressSync.test.js` |

**Limits:**
- Search and the later PRD phases are not implemented (learning paths: see step 5 above).
- Learning rewards stay browser-local; campaign completion still trusts the browser.
- Imported browser exam scores are kept as self-reported and never count as server-graded passes.
- Logging in or out clears this browser's course record (the account copy is pulled back), matching
  the campaign; progress studied as a guest before logging in to another account stays with that guest.
- No interface for sign-out-everywhere yet.
- PostgreSQL behaviour is checked by `make check-postgres` (Docker), not by the default test gate.

### Label Studio data-labeling track (2026-12-07)

| Request | Implementation | Evidence |
| --- | --- | --- |
| Label Studio data-labeling courses for AI, including all training | `/label-studio`: 19 courses in four stages, from labeling design and installation through every data type, quality and agreement, production, exports, model training, the API/SDK and webhooks, ML backends, active learning and a capstone. Each has 4 checkpointed sections, guided steps against a local Label Studio 1.23.2, practice tasks, a challenge, an exam and a certificate | `features/labeling/labeling.test.jsx`; backend certificate issuance for all 289 courses |
| Hands-on practice | A browser practice studio per course and `/sandbox?bench=label-studio`: configuration check, task import, text spans, boxes, polygons, keypoints, time-series ranges, pairwise/rating/text controls, Label Studio JSON results, exports, agreement and gold scoring | `engine/labeling/*.test.js` (46 configuration cases with Label Studio's outcome; exports equal to real Label Studio 1.23.2 exports of five projects) |
| Model training | A Naive Bayes ticket classifier in the studio (metrics, confusion matrix, out-of-fold label checks, uncertainty ranking, learning curves); lab-pack scripts for scikit-learn training, prediction import, an ML backend, webhooks and uncertainty sampling | `companions.test.js` runs the stdlib scripts; the SDK, ML backend, webhook and training scripts were run against a real Label Studio 1.23.2 server |

**Limits:**
- The studio is a teaching subset in the browser: no audio or video labeling, brush masks, Data
  Manager, users, storage or ML connections. Those are taught against the learner's own Label Studio.
- Server behaviour was verified on Label Studio 1.23.2 only.
- Course narratives are English; the interface is translated.

### Networking track, network simulator, OpenCV expansion and security bridges (2026-11-09)

| Request | Implementation | Evidence |
| --- | --- | --- |
| A network simulator "like a desktop network lab" | `engine/network/` plus `features/networking/NetworkLab.jsx`. It provides a topology, a CLI per router or switch, a desktop per host, a Simulation-mode frame replay, lab goals and an editable bench (`/sandbox?bench=network`). | `engine/network/network.test.js`, `features/networking/networkLab.test.jsx`, and a Chromium check at 390, 768 and 1440 px |
| Networking courses | `/networking`: 10 courses, each with 4 checkpointed sections, an interactive lab with goals, a challenge, an exam and a certificate | `networkingContent.test.js`: every example replays as printed, and every lab fails at the start and passes with its solution |
| Connected to the cybersecurity courses | `SECURITY_BRIDGES`: 5 course-level bridges, shown in the hub panel and on course pages of both tracks | `learningMap.test.jsx` |
| More OpenCV courses | Vision grows from 6 to 12 courses, adding morphology, contours, histograms with Otsu, perspective, Hough and template matching on real OpenCV 4.12 | `vision.test.js` and `visionContent.test.js` (real OpenCV in Node), plus a Chromium run of all six modes |

**Limits:**
- The network model is a teaching model. It has no STP, IPv6 or timers, OSPF is a single area with
  no elections, and TCP is four segments. Unsupported commands are rejected rather than imitated.
- The labs cannot be checked against real equipment.
- Networking and vision narratives are English, as the vision and cybersecurity narratives already
  were; the interface is translated.

### CUDA track expanded to 10 advanced courses (2026-10-12)

The CUDA C++ track grew from eight to ten courses to match the PyTorch track's depth with more advanced
material. Two new courses were inserted before the capstone: **`cuda-libraries`** (Thrust and cuBLAS — use
NVIDIA's tuned libraries instead of hand-writing kernels, with a runnable Thrust map+reduce program) and
**`cuda-multigpu`** (device enumeration, per-device work splitting, peer-to-peer copies and NCCL collectives,
with a program that splits an array across every visible GPU). Streams stays course 7; the capstone is
renumbered to 10. `ReadingTrack` already supported this; only content and counts changed.

Both new programs are complete, self-contained `.cu` units, and all ten CUDA programs were **compiled with
`nvcc` 12.6 in an `nvidia/cuda` devel container (10/10, no errors)** during authoring (compiling needs no GPU;
running does, so they are not executed, and the browser never builds or runs them). Both new course
pages were rendered in Chromium (hub shows "10 courses found"; each course shows its four lessons, guided
lab, downloadable `.cu`, exam and certificate) with no console errors. Full suite **1,803 frontend tests in
107 files / 123 backend tests pass**; the certificate catalogue is now **214** courses (`test_certificates.py`
updated); the sitemap has **506 URLs**; `eslint src` is unchanged. Hub metrics, the `/courses` directory card,
Indonesian chrome and `docs/CUDA.md` were updated to ten courses.

### Embedded IoT in C reading track (2026-10-22)

Feature request beyond the PRD: a dedicated reading track for **Embedded IoT in C** (`/iot-c`, `content/iot-c.json`)
on the shared `features/courses/ReadingTrack.jsx` shell and configured by `features/iot-c/IotCPage.jsx`.
**10 courses** cover the spectrum from microcontroller memory architecture (Flash/SRAM, stack/heap, linkerscripts, crt0)
and peripheral register abstraction (MMIO, volatile, atomic BSRR, hardware ISRs, PWM), to serial bus drivers (UART with lock-free SPSC ring buffers,
I2C master register transactions, SPI full-duplex transfers, and polynomial CRC-8 packet framing), FreeRTOS real-time multitasking
(preemptive priority scheduling, task stack watermarks, thread-safe message queues, semaphores, Priority Inheritance mutexes),
embedded networking via lwIP (chained pbufs, BSD sockets API, partial send loops, non-blocking select(), SNTP time synchronization),
IoT telemetry protocols (MQTT v3.1.1 packet framing, Variable Byte Integer length encoding, QoS 0/1 state machines, keep-alive ping timers,
topic wildcards, and CoAP RFC 7252 binary headers), embedded cryptography with mbedTLS (Hardware Root of Trust, Secure Boot, AES-GCM, HMAC-SHA256,
MFL-bounded TLS 1.3, X.509 certificate validation, anti-replay nonces), low-power IoT design (Active/Light/Deep sleep, leakage mitigation,
RTC slow memory persistence across resets, duty-cycle math, Coulomb counting, brownout early warnings), dual-bank (A/B) OTA firmware updates
(partition tables, image headers, SHA-256 verification, bootloader rollback guards with PENDING_VERIFY, log-structured NVS wear leveling),
ending in an industrial edge IoT firmware suite capstone with multi-task watchdog supervision, HardFault stacked register capture, and telemetry queuing.

Artifacts were verified with the real tools: all 10 C programs compile with `gcc -std=c11 -Wall -Wextra` (zero errors, zero warnings)
and execute cleanly (exit code 0); `backend/tests/test_iot_c_content.py` asserts structural integrity and 90 unique question IDs.
The certificate catalogue adds `iot-c.json` (now **244** total courses across 19 tracks); sitemap updated to **539 URLs**; 20+ Indonesian strings added.
See [IOT_C.md](IOT_C.md) and CONTRACTS.md §27.

### Game modding & reverse engineering reading track (2026-10-20)

Feature request beyond the PRD: a dedicated reading track for **Game Modding & Reverse Engineering** (`/game-modding`, `content/gamemodding.json`)
on the shared `features/courses/ReadingTrack.jsx` shell and configured by `features/gamemodding/GameModdingPage.jsx`.
**10 courses** cover the spectrum from engine architectures and game loops, process virtual memory and pointer chains, x86-64 disassembly
and VMT shadow hooking, native 64-bit detour hooks and DirectX `Present` interception, Unity C# modding with BepInEx 5 and decompilation (dnSpy),
dynamic runtime method patching with Harmony (Prefix short-circuiting, Postfix, and CIL Transpilers), Unreal Engine 4/5 reflection traversal
and `UObject::ProcessEvent` hooking, embedded Lua C API bridges and sandboxing, asset pipelines (Unreal PAK repacking) and binary save game CRC32
engineering, ending in a production mod capstone with thread-safe queues, Dear ImGui overlays, and SEH crash handling.

Artifacts were verified with the real tools: all C++ programs compile with `g++ -std=c++17 -fsyntax-only` (zero errors), the Python asset/save
engine parses cleanly with `ast.parse`, and `backend/tests/test_gamemodding_content.py` asserts structural integrity and 90 unique question IDs.
The certificate catalogue adds `gamemodding.json` (now **234** total courses across 18 tracks); sitemap updated to **528 URLs**; 20+ Indonesian strings added.

### Kubernetes reading track (2026-10-20)

Feature request beyond the PRD: a dedicated reading track for **Kubernetes** (`/kubernetes`, `content/kubernetes.json`)
on the shared `features/courses/ReadingTrack.jsx` shell and configured by `features/kubernetes/KubernetesPage.jsx`.
**10 courses** cover the spectrum from core control plane architecture, Pods/ReplicaSets/Deployments, ConfigMaps/Secrets,
and Services/CoreDNS networking to the Gateway API (addressing the March 2026 retirement of community ingress-nginx),
persistent storage (PV/PVC/StorageClass), StatefulSets/DaemonSets/Jobs, scheduling resilience (affinity, taints/tolerations,
probes, QoS), enterprise security (RBAC, ServiceAccounts, NetworkPolicies, Restricted PSS, securityContext), and a
production capstone (PDB, HPA v2, Helm, CRDs/Operators, GitOps).

Each course supplies four checkpointed sections, a guided lab, one downloadable `.yaml` manifest, a challenge and a
five-question 80% exam; progress, rewards, localization and certificates reuse the existing systems. Manifests were
verified with PyYAML in `backend/tests/test_kubernetes_content.py` (all multi-document YAML manifests parsed, structural
integrity checked, label/selector alignment and container specs asserted). The certificate catalogue expands to **224
courses** with `kubernetes.json`, and the sitemap grows to **517 URLs**. See [KUBERNETES.md](KUBERNETES.md) and
CONTRACTS.md §27.

### Kernel, load-balancing and distributed-systems tracks (2026-10-12)

Feature requests beyond the PRD: three reading-only tracks on the shared `features/courses/ReadingTrack.jsx`
shell. **`/kernel`** (8 courses) teaches Linux kernel-module programming; **`/loadbalancer`** (8 courses)
covers NGINX, HAProxy and Kubernetes (Services + MetalLB for L4, the Gateway API for L7 — the community
ingress-nginx controller retired in March 2026); **`/distributed`** (10 courses) teaches distributed systems
with runnable Python simulations. Each course has four checkpointed sections, a guided lab, one downloadable
artifact, a challenge and a five-question 80% exam; progress, rewards, localization and certificates reuse
the existing systems, and a new `systems` domain groups all three in the `/courses` directory. See
[KERNEL.md](KERNEL.md), [LOADBALANCER.md](LOADBALANCER.md) and [DISTRIBUTED.md](DISTRIBUTED.md).

Artifacts were verified with the real tools, not by inspection alone: all **8 kernel modules compiled**
out-of-tree against Linux 6.8 headers in a container (8 `.ko`, no errors); the **NGINX and HAProxy configs
load and balance** across `traefik/whoami` backends in Docker (`nginx -t` passes for every config including
all four algorithm variants; curl alternates backends); the built-in **Kubernetes** capstone manifest passes
`kubectl apply --dry-run=client`, while the MetalLB and Gateway API manifests (custom resources, CRDs not
installed) are YAML-parsed and structurally checked (selector/label/port consistency); and
`backend/tests/test_distributed_content.py` **executes all ten Python programs** (clean exit,
standard-library-only, deterministic output). Nothing is built or run in the browser; the hub
disclosures state the Linux-VM, Docker/cluster and macOS-reachability requirements, and lab checkboxes verify
nothing.

**1,803 frontend tests in 107 files / 123 backend tests pass**, `eslint src` is clean apart from the
pre-existing `qt/samples.js` errors, the production build is **615.6 KiB** eager gzip (the three new routes
stay lazy) and the sitemap has **504 URLs**. Backend issues and parses original certificate PDFs for all
**212** courses. Other browsers, touch and screen readers remain release checks. See AGENTS.md §3 and
CONTRACTS.md §27.

### AVR assembly track and CUDA / PyTorch reading tracks (2026-10-11)

Feature requests beyond the PRD. Three new learning tracks:
- **`/avr`** — eight 8-bit AVR assembly courses on an in-browser teaching-subset assembler and a
  deterministic ATmega simulator (`engine/avr/`), with the Computer Architecture sandbox retrofitted to
  the same assembler IDE at `/sandbox?bench=computer&asm=1`. See [AVR.md](AVR.md).
- **`/cuda`** — ten reading-only CUDA C++ GPU courses (incl. Thrust/cuBLAS libraries and multi-GPU). See [CUDA.md](CUDA.md).
- **`/pytorch`** — ten reading-only PyTorch deep-learning courses, from basics to a full ML pipeline. See
  [PYTORCH.md](PYTORCH.md).

CUDA and PyTorch share one content-driven `features/courses/ReadingTrack.jsx` hub/course shell. Every
course has four checkpointed sections, a guided lab, a complete self-contained program (copied or
downloaded, never run in the browser; torch and `nvcc` are unavailable here, so nothing is executed or
compiled — each PyTorch program is parsed and checked for undefined names by
`backend/tests/test_pytorch_content.py`, and each CUDA program is a complete `nvcc` unit reviewed by hand),
an applied challenge and a five-question 80% exam. Progress, rewards,
localization and certificates reuse the existing systems; the certificate catalogue adds `avr.json`,
`cuda.json` and `pytorch.json`, and backend grading issues and parses original PDFs for all 186 courses.
All three tracks appear in the `/courses` directory and the sitemap.

Honesty: there is no GPU, Python or AVR hardware in the browser. CUDA and PyTorch are never compiled or
run in VoltQuest — the courses provide the source and the expected output, and lab checkboxes record the
learner's own observations. The AVR simulator is a documented subset (~45 instructions; no LPM, interrupts,
timers, EEPROM, 16-bit ADIW or MUL), and the same programs assemble with avr-gcc/avra.

**1,787 frontend tests in 104 files / 122 backend tests pass** (the new backend test parses every PyTorch
program), `eslint src` is clean apart from the pre-existing `qt/samples.js` errors, the production build is
**613.0 KiB** eager gzip (the CUDA, PyTorch and AVR routes stay lazy) and the sitemap has **475 URLs**. Chromium at 1280 px verified the CUDA and
PyTorch hubs and course pages (sections, guided lab, source copy/download, exam and certificate). Other
browsers, touch and screen readers remain release checks. See AGENTS.md §3, CONTRACTS.md §27.

### Cybersecurity security console (2026-10-05)

A feature request beyond the PRD. The cybersecurity sandbox becomes a security workbench combining a
Packet Tracer-style network topology, a curl terminal and a browser DevTools-style inspector (with an
inert Elements tree for the XSS lesson), over the same fixtures, defenses and verification as the
course lab via a shared `useCyberNotebook` hook. Boundaries are unchanged: local fictional fixtures,
inert HTML, no network, no code execution. **1,760 frontend / 121 backend** tests pass; the
CybersecurityPage chunk stays lazy and the eager payload is 604.3 KiB gzip. Browser checks used
Chromium at 390–1440 px (light and dark). Other browsers, touch and screen readers remain release
checks. See CYBERSECURITY.md and AGENTS.md §3.

### Sandbox IDE benches and shell consistency (2026-09-28)

This is a feature request beyond the PRD. The MATLAB, AI agent and HPC sandbox benches become IDEs
modelled on their real tools:
- a MATLAB-style desktop;
- an Antigravity-style Editor + Agent Manager;
- a VS Code-style C/C++ workbench.

They run over shared notebook hooks, so course labs and IDEs behave identically. The nine-bench
shell now uses one directory for names, descriptions and save behaviour. Its descriptions are
accurate, with counts pinned by tests, and it guards unsaved work before switching benches.
**1,697 frontend / 121 backend** tests pass. The eager build is 602.9 KiB gzip. Browser checks used
Chromium at 390–1440 px. Other browsers, touch devices and screen readers remain release checks.
See AGENTS.md §3.

### Community discussions (2026-09-21)

A feature request beyond the PRD, not a PRD requirement. `/community` and `/community/:threadId` add
a discussion board over two additive tables, with public reading, guest-token posting, six fixed
sections, search/board/project filters, faceted section counts, three sort orders, pagination,
author-only editing, author withdrawal that preserves other people's replies, and one accepted answer
per question. Post bodies render as text, never markup.

Twelve backend and eleven frontend tests cover the lifecycle, authorship (403, not 404), counter
maintenance, accepted answers, withdrawal semantics, filters, facets, sorting, pagination, input
rules, double submits, write budgets, the showcase project link, the untrusted-text renderer and
the constant query cost of reading a discussion. Frontend tests total 1,637 in 95 files; backend 121.
The production build is 556.9 KiB eager gzip and both pages are lazy chunks. The sitemap grows to
435 URLs. The shared header's nav SegmentedControl moves from `sm:` to `md:` so a fifth item does
not overflow a 640 px header; that affects every route and was decided by measurement, not a browser.

Boundaries: rate limits are per process, not shared between workers, and are not moderation. There is
no moderation queue, report flow, block list, notification, attachment or per-thread reply pagination.
No browser session verified these pages. `npx eslint src` fails on pre-existing `no-undef` errors in
`src/features/qt/samples.js` that predate this work. See COMMUNITY.md for the full contract.

### C++ / WinUI desktop courses (2026-09-20)

`/winui` provides thirteen courses, 52 detailed sections with independent checkpoints,
thirteen guided Windows labs and thirteen five-question exams. Courses progress from XAML
and C++/WinRT through application state, async lifetimes, files, HTTP APIs and deployment to a local
JSON task notebook. Each supplies exact source/file ZIP downloads and template setup
instructions. Existing progress, rewards, localization and certificates are integrated;
certificate grading includes all new WinUI exams. See [WINUI.md](WINUI.md) for native source scope.

Isolated full `make check` passes **1,619 frontend tests in 93 files / 109 backend tests**, lint,
the production build and **555.1 KiB** eager gzip budget. The WinUI route stays lazy, and
the sitemap has **417 URLs**. An independent ZIP reader verifies all thirteen archives;
the downloaded portable C++ rules compile and pass 18 behavioral checks. Twelve real
HTTP regressions also execute the local API fixture and JavaScript `fetch` companion.
Backend tests issue and parse original certificate PDFs for all 134 courses in that snapshot.
Concurrent Qt work was still being authored in the shared tree; its partial files were
excluded from this verification copy.

Production Chrome with isolated SQLite verifies every course and source ZIP, exact C++
downloads, hub filters, independent checkpoints, incomplete exam rejection, persisted 80%
grading and English/Indonesian state retention. It also verifies capstone certificate
issuance, the downloaded PDF hash and the public verifier's local file match, entry links
from Courses/Tutorials/home, missing-course recovery and desktop/390 px layouts without
page overflow or application/console errors. Native Windows build/launch, Narrator,
MSIX installation/update and other browsers/devices remain unverified. VoltQuest does
not compile or simulate WinUI, and source packs require a Windows Visual Studio template.

### AI agent learning extension (2026-09-19)

`/ai-agents` provides twenty courses, twenty guided tutorials, eighty theory sections with
independent checkpoints and twenty five-question exams. Topics include Codex, Claude Code,
Google Antigravity, skills, MCP, app integrations, context/token/cost management, harnesses,
retrieval, multimodal tools, subagents, durable workflows and evaluation. The capstone supplies
editable JavaScript and Python CLIs, with JavaScript as the main path and dated official references.

`/sandbox?bench=ai-agents` executes edited scripted proposals through real bounded virtual tools,
approval/question pauses and a token/cost ledger. Notebooks, exact downloads, confirmed replacement
and shared local assessment progress are implemented. Browser labs do not perform inference or
contact external apps. Native companions have offline demos and separately enabled model/GitHub
readers; their transport tests use controlled fixtures. See [AI_AGENTS.md](AI_AGENTS.md).

Full `make check` passed **1,496 frontend / 104 backend tests**, lint, production build and the
**545.8 KiB** initial gzip budget. A final control-validation refinement passed **88 targeted tests**
and a rebuild. Production Chrome verified all twenty presets, approval/question/artifact flows,
six regression cases, downloads, notebook replacement, exam persistence, locale retention and
desktop/390 px layouts without overflow or application errors. Both terminal demos completed.
The sitemap has **363 URLs**. Live paid calls, real account access, vendor clients and the full
browser/device matrix remain unverified.

### Expanded sitemap indexing (2026-09-18)

Expanded `frontend/vite-sitemap.js` and `frontend/public/sitemap.xml` to include crawlable entry points:
course tracks, tutorial board hubs & topic filters, all 106 tutorial board variants, dedicated sandbox benches
(MATLAB, Cybersecurity, HPC, Vision, Robotics), and 49 lesson sandbox presets. Sitemap index grew from 168 to
**300 URLs**. Full `make check` passes with all tests, production build, and payload budget.

### MATLAB learning extension (2026-09-17)

`/matlab` and `/sandbox?bench=matlab` provide eighteen courses, seventy-two theory sections and
section checkpoints, eighteen five-question exams, eighteen editable numeric scripts and desktop
companions. A curated 244-entry reference distinguishes 73 exact executable browser signatures
from desktop guidance and links to the complete MathWorks catalog. Edited scripts actually run
through a bounded numerical parser/engine and fresh Workers, with workspace inspection and plots.
Independent notebooks, confirmed replacement, exact `.m`/JSON export and existing assessment
progress are implemented. See [MATLAB.md](MATLAB.md) for contracts and compatibility limits.

Full `make check` passes **1,416 frontend / 104 backend tests**, production build and **527.9 KiB**
initial gzip budget. Final 174 targeted tests and rebuild pass after the small convolution/reference
refinement. Course/model chunks remain lazy and the sitemap contains 167 URLs. Existing warnings
are unchanged. Tests execute every browser starter and every supported reference example, plus
numerical oracles, bounded failures, worker disposal, notebook boundaries and assessment behavior.

Production Chromium with an isolated SQLite shell backend verified all eighteen real Worker runs,
edited outputs/plots, exact source/notebook/result downloads, save/reload and confirmed import,
unsupported-function errors, independent section practice, incomplete-exam rejection, persisted
80% grading and English/Indonesian state preservation. Desktop and 390 px layouts have no page
overflow; hub/navigation links work and no application errors were observed. Actual MATLAB and
optional toolbox execution is unverified here because MATLAB is not installed. The browser subset
does not claim full MATLAB/Simulink, complex-number support, native timings or parallel/GPU execution.
Other browsers and real-device performance remain release checks.

### Cybersecurity learning extension (2026-09-15)

`/cybersecurity` and `/sandbox?bench=cybersecurity` provide ten ordered web security courses, forty
theory sections, ten guided vulnerability labs, thirty practice questions and ten five-question
exams. Editable requests operate on fictional local fixtures; defense toggles change real handler
decisions and a 30-check capstone includes ordinary behavior and a stateful profile-to-admin chain.
Saved notebooks, confirmed imports, exact JSON/report exports and local assessment progress are
implemented. See [CYBERSECURITY.md](CYBERSECURITY.md) for contracts and explicit model boundaries.

Full `make check`: **1,241 frontend tests / 104 backend tests**, production build and **525.1 KiB**
initial gzip payload pass. Final targeted tests (59) and rebuild pass after the small media-type
and label refinement. Cybersecurity code stays lazy; the sitemap contains 148 URLs. Existing
CampaignMap hook warnings and the environment's localStorage notice remain.

Production Chromium with an isolated SQLite backend verified all ten normal/probe/patched flows,
actual stateful privilege change and its remediation, 30/30 capstone checks, exact notebook/report
downloads, save/reload and import confirmation, incomplete-exam rejection, an 80% pass persisted
through reload, English/Indonesian state preservation, hub links and desktop/390 px layouts without
page overflow. No browser application errors. The labs do not contact external targets, query a
database, render unsafe HTML or access host files. Cross-browser/real-device behavior remains
release verification.

### HPC learning extension (2026-09-14)

`/hpc` and `/sandbox?bench=hpc` add ten C17/C++17 courses, forty detailed sections, twenty formula
cards, ten experiments, thirty practice questions and ten exams. Editable native programs and
testing guides accompany every course. Local experiment files and existing self-study progress
remain separate from circuit/account APIs. See [HPC.md](HPC.md) for formats and explicit model limits.

Full shared-tree `make check`: **1,181 frontend tests / 104 backend tests**, production build and
**521.1 KiB** initial gzip payload pass. The native gate passes **20 builds / 126 executions**,
including OpenMP and MPI at 1/2/4 workers; **10 core builds / 36 executions** pass with ASan/UBSan.
Production Chromium verifies all ten actual Worker experiments, stale-halo detection, invalidation,
exact downloads, save/reload/import, 80% grading/persistence, translated controls with state retained,
and desktop/390 px fit. No browser application errors. Native execution was on a local Apple Silicon
host; multi-node performance, other browsers and real touch devices are not certified.

Verified 2026-09-12 against the original PRD, ESP32 addendum and Custom Drone Builder addendum, CONTRACTS.md, ARCHITECTURE.md,
QUEST_SCHEMA.md, API.md, DESIGN.md, TUTORIALS.md and RASPBERRY_PI.md. Current contracts supersede
the original avr8js/cloud-compiler/TypeScript/canvas-library choices. The application is plain
JavaScript, uses an SVG breadboard, and runs its teaching VM on the client.

| Requirement | Implementation and evidence | Status |
| --- | --- | --- |
| Six board profiles and complete component catalog | `engine/boards`, `engine/components`; board/component tests; all six project-file round trips | Implemented |
| Breadboard placement, wiring, simulation effects and controls | `canvas`; release-coordinate snapping, pointer ownership/cancellation, stationary viewport and free-device drag regressions; real browser mouse checks | Implemented |
| DC solver, Arduino VM, Pi GPIO and virtual networking | `engine`; deterministic and Worker checks; explicit supported-language/library subsets in contracts | Implemented teaching subsets |
| 41 tutorials / 106 board variants, programming path and exact wiring guides | `features/tutorials`; all reference examples run through the inline simulation | Implemented |
| All 32 campaign quests | `content/quests`; `engine/headless.test.js` discovers every world level and requires three stars for every reference solution; `content/campaign.test.js` covers the intermediate/hard expansion and alternate inputs | Implemented |
| Campaign play, briefing, success/XP, hints and damage recovery | `/play/:levelId`, `WorkspacePage`, `useLevelSession`, objective panel and stores; idle completion, three-star references, lifecycle/draft tests | Implemented |
| Parts drawer, inspector, circuit insights and responsive panels | `features/workspace`; valid placement, MCU/language switching, live values and controls, resistor bands, nets/current/warnings; 390 px and desktop browser checks | Implemented |
| Local Monaco/Blockly, safe mode switching and serial monitor | `features/code`; generator, confirmation, read-only, Pi mode, serial-clear/baud/input tests; browser Monaco and live Blockly delay edits | Implemented |
| Virtual phone and IoT inspector | `features/iot`; virtual-only address validation, sanitized sandbox HTML, source/channel guards and response invalidation tests; browser GET / and phone link /on return 200 and light the LED | Implemented |
| Sandbox, account save/load and independent drafts | `/sandbox`, `/sandbox/:projectId`; create-and-open regression, separate drafts and a bounded owner-checked offline cache; browser save/load and imported-file confirmation | Implemented |
| Optional sandbox 3D view and expanded parts | `canvas/three`, `CircuitViewport`, eight new registry definitions; 37 available types, actual switch/ADC behavior, preserved run/editor/undo/2D viewport, GPU cleanup and fallback; Chromium desktop/390 px, all six production board views and PNG export from 3D. See [SANDBOX_3D.md](SANDBOX_3D.md) | Implemented teaching visualization |
| JSON import; JSON, PNG, code and BOM exports | `features/sandbox`, `canvas/exportPng`; board/geometry/terminal/size validation, six-board and campaign-reference round trips, offline BOM and CSV escaping tests; browser PNG export produces a 1416 × 1456 image | Implemented |
| Gallery, publish/unpublish, preview and fork | `/showcase`, `/showcase/:slug`; search/filter/retry tests and backend ownership/round-trip tests; browser publish → preview → editable fork | Implemented |
| Guest/account UX, profile, cosmetics and leaderboard | `playerStore`, `features/profile`; deduplicated guests, real completion response shape, queue concurrency, identity-response guards, XP/cosmetics/leaderboard tests; browser claim/logout/login | Implemented |
| Offline drafts/progress/settings, keyboard, audio and runtime lifecycle | Existing helpers integrated into workspace; final-draft save/disposal, optimistic progress/replay and keyboard tests; browser offline reopen/Resume preserved the exact edited sketch | Implemented |
| Interface in six languages (en, id, es, ja, ru, zh-CN) and learning guidance | `i18n`, `localeRoutes.js`, translated UI/tutorial/quest/component cards; coverage, code-damage and state-preservation tests; language URLs, hreflang, sitemap and prerendered metadata (CONTRACTS §38); browser switch retains edited runnable code | Implemented; English default; es/ja/ru/zh-CN machine-translated |
| Context-aware AI guide | `features/assistant`, backend OpenAI SDK → OpenRouter; latest code/inspector/circuit/runtime/lesson snapshot; request/error/cancellation tests with mocked provider transport | Implemented; live provider key required |
| Claude Code/Codex MCP project creation | In-panel configuration and scoped credentials; official MCP endpoint, all six boards, ownership/conflict/expiry tests; browser shared context → MCP create/edit → saved sandbox → real Worker LED blink | Implemented; individual CLI setup required |
| Initial payload and lazy editors | `vite.config.js`, `scripts/check.sh`; 423.1 KiB initial gzipped JS; build rejects eager Monaco/Blockly/phone chunks | Verified build budget |
| Custom Drone Builder D1–D3 | `engine/drone`, `features/drone`, six w5 quests and project/BOM boundaries; all 20 three-star references, two builds completing the boss, captured replay equality, sensor/electrical/UI/export/API regressions; real Worker course and browser save/publish/preview/fork + seven-file ZIP | Implemented teaching model; [limits and APIs](DRONE.md) |
| Full browser/device/performance matrix | Chromium desktop and 390 px checks; existing engine statement/notification performance guards | Not yet certified across Safari, Firefox, Edge, real touch devices or throttled connections |
| Educator Portal, custom components, oscilloscope, camera/AI and cloud compiler | CONTRACTS §13 | Explicitly deferred |

`make check`: 923 frontend tests in 62 files, 101 backend tests, ESLint without errors, successful
production build, and passing initial-JS budget. Two pre-existing CampaignMap exhaustive-deps
warnings and the environment's jsdom/localStorage warning remain.

The browser fixtures use an isolated local SQLite database, not existing user projects. Unit and
headless checks do not establish the PRD's full browser compatibility, real-device responsiveness,
or the under-three-second network target. Those remain release verification work.

Tutorial progress persistence, tutorial rewiring and moving the shared full editor into tutorial
pages are optional follow-ups. Tutorial circuits stay prepared/read-only and do not grant XP.
Pi remains a restricted Python GPIO learning model with a schematic 40-pin teaching diagram.

Drone checks additionally verified 390 px Build/Bench/Code tabs with a visible transmitter, desktop
assembly, real mouse part placement/undo, an intact seven-file ZIP and its 1200 × 2180 wiring PNG.
Coefficient scale uses UIUC static prop data; motor/pack/thermal and non-reference geometry fits
remain teaching assumptions. Optional GPS dynamics/gamepads and the 60 FPS/Chromebook benchmark
are not certified or claimed. See DRONE.md for the complete evidence boundary.


### Campaign expansion (2026-09-14)

Campaign expansion verified 2026-09-14: worlds 6–7 add six intermediate and six hard quests,
bringing the campaign to 32. Every reference earns three stars; alternate-input regressions cover
control/command failure cases and the API checks completion XP without duplicate replay rewards.
Isolated Chromium exercised the actual Uno/ESP32 Worker, hysteresis and greenhouse completion,
matching HTTP/MQTT output and desktop/390 px layouts with retained state after translation.
Full `make check` on the shared workspace passes 1,038 frontend / 103 backend tests and a 476.8 KiB
initial gzip budget. See [QUEST_SCHEMA.md](QUEST_SCHEMA.md) for the new challenge inventory.

### Learning extensions (2026-09-13)

22 electrical/IoT/drone courses plus five robotics and six vision course/tutorial units are implemented
with theory, 68 formula cards, 231 questions, 33 exams and browser-local progress. Six new firmware
labs bring the catalogue to 41 lessons / 106 board combinations. Robotics and vision have independent
editable sandbox formats, confirmed import, local save/load and export. The computer-vision capstone
uses actual virtual HTTP and serial firmware plus the shared differential-drive model. OpenCV runs
locally; transformer attention and ROS 2 are explicitly teaching concepts. Read COURSES.md, ROBOTICS.md
and VISION.md for full scope and verification boundaries. No backend hardware execution or Pi camera
emulation was introduced. Production Chromium checks include the device response chain and 390 px fit.

### Programming courses (2026-09-14)

The fifth course track adds twelve C/Arduino C++/ESP32 courses with 36 sections, 12 complete code
examples, 24 practice and 60 exam questions. `/courses?track=programming` connects to the existing
prepared tutorials, uses English/Indonesian content and browser-local assessments, and is included
in public API filters and the generated sitemap. There are now 34 standard courses, or 45 study
units including robotics/vision, with 80 formula cards, 315 questions and 45 exams across those units.

All 44 new example/board pairs run against the real inline simulator with output and damage checks;
additional tests cover timing, framing, HTTP and MQTT behavior. Full `make check` passes 1,127 frontend
and 104 backend tests and a 516.7 KiB initial gzip payload. Production Chromium verifies 80% grading
and reload, localization/state preservation, exact download, separate-tab Nano Worker execution,
ESP32-S3 HTTP LED control and an ESP32 MQTT command lease with matching live telemetry, at desktop
and 390 px widths without application errors. See COURSES.md for native-language and model limits.
