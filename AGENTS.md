# VoltQuest — agent handoff log

**Last verified: 2026-12-26.** This is the state document: what exists, what remains unfinished,
and what to do next. The specifications in `docs/` remain binding.

| Read | When |
| --- | --- |
| `docs/CONTRACTS.md` | Always, first: exports, data shapes and integration contracts. |
| `docs/ARCHITECTURE.md` — Module ownership | Before changing a package. |
| `docs/INTEGRATION_NOTES.md` | Before connecting packages; includes runtime and tutorial discoveries. |
| `docs/QUEST_SCHEMA.md` | Before authoring campaign levels. |
| `docs/API.md` | Before touching the backend. |
| `docs/DESIGN.md` | Before visual/UI changes. |
| `docs/TUTORIALS.md`, `docs/RASPBERRY_PI.md` | Before editing tutorials or Pi support. |
| `docs/ASSISTANT.md` | Before editing localization, the circuit AI guide or Claude Code/Codex MCP. |
| `docs/HPC.md` | Before editing the C/C++ HPC curriculum, experiments or native source/testing. |
| `docs/CYBERSECURITY.md` | Before editing web security courses, local request labs, defenses or investigation notebooks. |
| `docs/MATLAB.md` | Before editing MATLAB courses, the numerical script interpreter, function reference or notebooks. |
| `docs/AI_AGENTS.md` | Before editing AI agent courses, harness experiments, skills/MCP fixtures or companion CLIs. |
| `docs/WINUI.md` | Before editing C++ / WinUI desktop courses, native source packs or their verification. |
| `docs/AVR.md` | Before editing the AVR assembly track, the assembler/simulator engine or the AVR IDE. |
| `docs/CUDA.md`, `docs/PYTORCH.md` | Before editing the CUDA/PyTorch reading tracks or the shared `ReadingTrack` shell. |
| `docs/KERNEL.md`, `docs/LOADBALANCER.md`, `docs/DISTRIBUTED.md`, `docs/KUBERNETES.md`, `docs/GAMEMODDING.md`, `docs/IOT_C.md` | Before editing the Linux-kernel, load-balancing, distributed-systems, Kubernetes, Game Modding, or Embedded IoT in C reading tracks. |
| `docs/EXCEL.md` | Before editing Microsoft Excel courses, the spreadsheet simulator engine, or the Excel IDE. |
| `docs/COMMUNITY.md` | Before editing community discussions, their moderation limits or post rendering. |
| `docs/LABEL_STUDIO.md` | Before editing the Label Studio track, the labeling studio engine, its golden exports or the lab-pack scripts. |
| `docs/PLATFORM_PRD_AUDIT.md` | Before platform PRD work: every requirement's status with evidence, the data/API map and the Phase 1 plan. |
| `docs/ENGINEERING_STUDIO_PRD.md` | Before PCB/drone engineering work: the saved expansion PRD. |
| `docs/ENGINEERING_STUDIO.md` | Shared architecture, assessment and verification for the two studios. |
| `docs/PCB.md` | Before changing the schematic, solver, layout, ERC/DRC, manufacturing or PCB curriculum. |
| `docs/DRONE_LAB.md` | Before changing PID, sensor fusion, missions, diagnostics, telemetry, HIL or the drone curriculum. |
| `docs/forensics-handoff/README.md` | Before continuing the incomplete digital forensics academy: state, order of work, plans of all missing cases, guides and exercises, helper scripts. |
| `docs/DIGITAL_FORENSICS.md`, `scripts/forensics_cases/README.md` | Before editing the digital forensics academy: courses, evidence formats, cases, scoring, the workbench, the Python lab or its Indonesian overlays. |

## 1. Current build, not the target product

The main entry points are **`/`** (32 campaign quests), **`/sandbox`** (freeform projects), and **`/tutorials`** (guided lessons).

The sandbox has ten benches with one shell: header, bench rail, body and footer.
- **Names and descriptions:** each bench's name, title, description and save mode live in
  `features/sandbox/sandboxDirectory.js`. Descriptions state only what the bench executes.
- **Unsaved work:** the rail asks before leaving explicit-save work; only circuit and drone autosave
  drafts.
- **IDE benches:** MATLAB, AI agents, HPC, cybersecurity and AVR look like the tools they teach:
  - AVR is an AVR assembler IDE (Editor + Opcode listing + Machine state: registers, SREG, memory, stack, PORTB output).
  - MATLAB is a MATLAB-style desktop.
  - AI agents is an Antigravity-style agent IDE (Editor + Agent Manager).
  - HPC is a VS Code-style C/C++ workbench.
  - Cybersecurity is a security console: a Packet Tracer-style topology, a curl terminal and a
    DevTools-style inspector.
- **Scrolling benches:** computer, vision and robotics keep their page layout.
- **Rules:** read `docs/DESIGN.md`, "Sandbox benches and IDE shells", and `CONTRACTS.md` §26 before
  changing the shell.

**`/community`** is a discussion board reachable from the header nav, the landing footer and every
published showcase project. Reading is public; posting uses the player token the app already issues
to guests. Six fixed sections, one accepted answer per question, author-only editing, and author
withdrawal that preserves other people's replies. Post bodies are rendered as text, never as markup.
Rate limits are per process and are not moderation — there is no moderation, report or notification
path. Read `docs/COMMUNITY.md` before changing it.

Courses, Tutorials and the home footer now link to **`/winui`**: thirteen C++/WinUI 3
desktop courses, 52 section checkpoints and thirteen five-question exams. Each supplies
a guided Windows lab, XAML/C++ source ZIP and an applied challenge, ending in a task
notebook with local JSON save/load. Existing course progress, rewards and certificates
apply through the shared certificate flow. Native labs require Windows; VoltQuest does not
compile or simulate WinUI. Read `docs/WINUI.md` for source and verification boundaries.

The course directory (shown on both Courses and Tutorials), the home footer (CUDA, PyTorch) and the
sitemap link to three tracks added on 2026-10-11: **`/avr`**
(eight 8-bit AVR assembly courses on an in-browser assembler + ATmega simulator, with the Computer
Architecture sandbox retrofitted to the same IDE at `/sandbox?bench=computer&asm=1`), **`/cuda`**
(ten reading-only CUDA C++ GPU courses) and **`/pytorch`** (ten reading-only PyTorch courses, basics
to a full ML pipeline). CUDA and PyTorch share the content-driven `features/courses/ReadingTrack.jsx`
hub/course shell; each course has four checkpointed sections, a guided lab, one complete self-contained
program (copied or downloaded, never run in the browser), a challenge and a five-question 80% exam.
Progress, rewards, localization and certificates reuse the existing systems. There is no GPU, Python or
AVR hardware in the browser. Read `docs/AVR.md`, `docs/CUDA.md` and `docs/PYTORCH.md` for boundaries.

Three more reading-only tracks were added on 2026-10-12, all on the same `ReadingTrack` shell:
**`/kernel`** (eight Linux kernel-module courses; the modules compile against Linux 6.8 headers but are not
built or run in the browser), **`/loadbalancer`** (eight courses — NGINX, HAProxy, Kubernetes Services +
MetalLB, and the Gateway API, since the community ingress-nginx controller retired in March 2026), and
**`/distributed`** (ten courses with runnable, stdlib-only Python simulations that a backend test executes).
Each has four checkpointed sections, a guided lab, one downloadable artifact (`.c`, a config/manifest, or
`.py` — set per course), a challenge and a five-question 80% exam, with certificates. There is no kernel,
cluster or distributed runtime in the browser. Read `docs/KERNEL.md`, `docs/LOADBALANCER.md` and
`docs/DISTRIBUTED.md` for boundaries.

There are **41 firmware tutorials**, ordered Easy → Intermediate → Hard, with editable code,
real simulation, explanations of program and hardware concepts, exact breadboard placement,
cable endpoint tables and click-to-highlight wiring. The circuit is prepared/read-only, but
buttons, pots, touch and sensor controls remain interactive.

Tutorials and Courses also link to `/hpc`: ten detailed C17/C++17 HPC courses with forty theory
sections, twenty formula cards, ten numerical/model experiments, thirty practice questions and ten
exams. `/sandbox?bench=hpc` has separate local projects and editable/downloadable native source.
Native programs compile on the learner's computer; browser Run uses the bounded experiment controls.

Tutorials and Courses now also link to `/cybersecurity`: ten web security courses with forty theory
sections, ten guided vulnerability tutorials, thirty practice questions and ten five-question exams.
`/sandbox?bench=cybersecurity` offers editable requests against a fictional local shop, observed
data/state changes, nine configurable defenses, regression checks and separate saved notebooks/reports.
Labs have no network, host filesystem or script execution. Read `docs/CYBERSECURITY.md` for boundaries.

Tutorials and Courses also link to `/matlab`: eighteen courses with seventy-two detailed sections,
a question in each section, eighteen five-question exams and desktop companion scripts. The
244-entry function directory distinguishes 73 executable browser functions from desktop guidance.
`/sandbox?bench=matlab` executes edited scripts in a bounded MATLAB-style numeric interpreter,
with workspace inspection, plots and independent saved notebooks. It is not a full MATLAB/Simulink
runtime and does not run optional toolboxes or parallel/GPU code. Read `docs/MATLAB.md`.

Tutorials and Courses also link to `/ai-agents`: twenty courses, twenty guided tutorials,
eighty section checkpoints and twenty five-question exams, ending in a JavaScript-first CLI
with a Python companion. `/sandbox?bench=ai-agents` executes edited scripted proposals through
bounded virtual tools, permissions, approvals/questions, context and token/cost accounting.
Notebooks preserve JSON, skill text, both CLI sources and notes. Browser experiments use local
fixtures; native companions support separately enabled live model and read-only GitHub calls.
Read `docs/AI_AGENTS.md` for execution boundaries and verification limits.

Ten tutorials form an Arduino/ESP32 C++ programming path:
- Easy: setup/loop, variables/types, arithmetic, conditions.
- Intermediate: functions, loops, arrays.
- Hard: non-blocking timing, serial command parsing, state machines.

The other 31 lessons include circuit/Pi topics plus three IoT foundation labs and three drone labs.
Each Uno/Nano offers 22 lessons, each ESP32 offers 24, and each Pi offers seven.
All **106 tutorial/board combinations** are exercised through the real inline simulation.
The hub has search, board/difficulty filters and a programming-path shortcut.

Supported board ids: `uno`, `nano`, `esp32`, `esp32s3`, `raspberrypi4`, `raspberrypi5`.
The user explicitly requested **Raspberry Pi 4 / 5, not Pico**. Pi uses a restricted Python GPIO
learning model with a 40-pin header, not Linux/CPU emulation or arbitrary Python execution.
The canvas has a simplified Pi teaching diagram with all physical pin numbers.

All product routes are implemented: campaign workspace, sandbox, public showcase and interactive
preview/fork, profile/account/cosmetics, and leaderboard. The workspace has a parts drawer, inspector,
local Monaco/Blockly editors, serial monitor, virtual ESP32 phone, IoT inspector, hints and success flow.
Sandbox supports save/load, JSON import, JSON/PNG/code/BOM exports, publish/unpublish and deletion.
The breadboard sandbox also has a **2D / 3D** switch and **37 part types**. 3D offers orbit/zoom/pan,
live output, component/wire picking and inspector controls over the same running circuit; direct
placement/wiring stays in 2D. Read `docs/SANDBOX_3D.md` before extending this view or its new inputs.
Read `docs/IMPLEMENTATION_STATUS.md` for requirement-to-implementation evidence and verification limits.

A git repository now exists (baseline `ff79723`). Preserve existing changes. Do not initialize another
repository or commit without the user's explicit request.

### PCB Engineering Studio, Drone Engineering Lab and 40-course expansion (2026-12-10)

Implemented the PRD's recommended first-release core rather than the entire advanced roadmap:

- **PCB Engineering Studio** (`/pcb`, `engine/pcb/`, `features/pcb/`): component library with
  symbols/pins/footprints/datasheets/models; multi-sheet schematic editor with wires, junctions,
  labels, power symbols, rotation/mirroring, move/delete, undo/redo and automatic netlist generation;
  deterministic MNA DC, transient, AC/Bode, FFT, Monte Carlo, temperature, battery discharge and
  fault-injection simulation in a Web Worker; two/four-layer layout with footprints, pads, traces,
  vias, zones, airwires, board rules and dimensions; ERC and DRC with locateable findings; Gerber,
  Excellon, BOM, pick-and-place, netlist, PDF and 3D-model exports with format checks; lazy Three.js
  3D preview; grounded assistant review whose changes require approval; local autosave, JSON
  import/export, checkpoints and bounded validation.
- **Drone Engineering Lab** (`/drone-lab`, `engine/drone-lab/`, `features/drone-lab/`): cascaded
  PID tuning with anti-windup, saturation, motor lag, disturbances, presets, response metrics,
  before/after comparison and explanations; accelerometer/gyro simulation with calibration,
  complementary, Madgwick and EKF comparison; mission planner/state machine with waypoints, geofence,
  obstacles, receiver/GPS loss, pause/resume, RTH, emergency landing, planned-vs-flown replay;
  twelve fault scenarios and rule-based diagnostic reports with evidence/corrections; telemetry
  analysis, anomalies, CSV export and flight comparison; HIL contracts that are disabled and never
  claim real-hardware compatibility. The existing Rotor Rising full simulator is unchanged.
- **Curriculum** (PCB now has 36 courses, see §3): 20 PCB and 20 drone courses (160 lessons, 200 exam questions, 160 checkpoint
  questions) in `content/pcb-engineering.json` and `content/drone-engineering.json`, registered in
  the catalogue, certificates/progress/search, course directory and sitemap. The catalogue is now
  329 courses. The two course tracks link to the studios.
- **Assessment**: reusable evidence-based scoring (`engine/engineering/assessment.js`) with the
  PRD weights (15/20/20/20/10/15), configurable pass mark and safety-critical blocking. Assessment
  tabs in both studios score the actual project/simulation/mission/diagnostic state.
- **Verification:** full `scripts/check.sh` passes: **134 files, 2,057 frontend tests**, ESLint with
  no errors, production build, **747.4 kB** initial gzip (below the 1,500 kB budget), and **223
  backend tests**. Targeted suites: PCB engine 26, PCB UI 6, drone engine 19, drone UI 6, assessment
  5, engineering courses 3, authored content 3; certificate/progress tests issue and parse PDFs for
  all 329 courses. Sitemap has 688 URLs. Not verified:
  real fabrication, manufacturer DFM, real flight/hardware, PX4/ArduPilot SITL, cross-browser and
  screen-reader behaviour. Read `docs/ENGINEERING_STUDIO.md` for the precise boundaries.

## 2. Verification

Latest WinUI verification used an isolated copy of the completed baseline plus this path;
concurrent Qt files were still being authored in the shared tree. Full `make check`:

- **1,619 frontend tests in 93 files pass.** Includes the WinUI curriculum/UI, actual ZIP
  extraction and 18 compiled/executed portable C++ rule checks.
- **109 backend tests pass.** Certificates are issued and their exact PDFs parsed for all 134 courses in that snapshot.
- Production build succeeds; initial JS payload is **555.1 KiB gzipped**, below the 1500 KiB budget.
- ESLint has no errors. Two existing exhaustive-deps warnings remain in
  `features/campaign/CampaignMap.jsx:84`; these are unrelated to the assistant/localization work.
- Node prints the existing jsdom/localStorage warning; persistence tests use the memory-storage helper.

Browser verification uses the actual Web Worker path, separate from the inline/jsdom tests.
The desktop hub, home navigation, ESP32 serial commands, Raspberry Pi 5 Run/cable highlighting,
and mobile width were checked in isolated Chrome. The header now switches to a native select on
small screens; tutorial pages fit a 390 px viewport without page-level horizontal overflow.
Uno Run and the ESP32 virtual HTTP request were also verified; GET /on returns 200 and LED on.

Completion browser checks used an isolated local SQLite database. Verified saved-project opening,
publish → public preview → editable fork, account claim/logout/login, JSON import confirmation,
Monaco editing, Blockly delay edits regenerating both code and XML, and a 1416 × 1456 PNG export.
The virtual phone's link to `/on` returned HTTP 200, raised GPIO18 and lit the LED. Desktop and
390 px layouts fit without page-level horizontal overflow. A saved project reopened offline via
My projects, and Resume restored the exact sketch edited before navigation.

Latest placement check: real browser mouse drags in a temporary editable canvas connected to the
real document store verified LED snapping, one undo entry per move, a stationary viewport, Escape
cancellation and smooth Uno movement followed by its final grid snap. The temporary harness adds
no app route; tutorial circuits remain read-only. No browser application errors were reported.

Run the tests, not just a build, after touching source examples: compilation alone does not prove
their explanation or timing is correct. `features/tutorials/programming.test.js` asserts expected
numeric output, command dispatch and LED state transitions on all four C++ boards.

## 3. Completed in this continuation

### Digital Forensics Academy, incomplete (2026-12-26)

The user asked for all phases of `docs/DIGITAL_FORENSICS_PRD.md`. The platform and the 52 courses are done; the work
stopped before most evidence packs, tool guides, Python exercises and all translations. **Exact state and how to
continue: `docs/forensics-handoff/README.md`** (short state: `docs/DIGITAL_FORENSICS.md` §12). The catalogue is now **429**.

- **Source**: courses in `scripts/forensics_courses/`, cases in `scripts/forensics_cases/`. Both generators write
  JSON and evidence packs under `content/`; never edit those by hand.
- **Engine**: `frontend/src/engine/forensics/` parses real formats in a Web Worker, never in the main thread, and never
  executes evidence. Originals stay in the worker; every analysis runs on a verified working copy.
- **Scoring**: a finding needs references to evidence. Files that the learner carves or extracts (`DV-…`) count for the
  item they came from (`sourcesOf` in `refs.js`).
- **Missing packs**: the course page says that the laboratory or case is not available yet. `--partial` accepts them.
- **Failing on purpose**: three translation tests and two content freshness tests, listed in §12. `make check` stays red
  until the rest exists.
- **Not verified**: 13 courses had no complete second reading; the parsers were compared with third-party tools on our own
  synthetic samples only.

### Mechanical engineering courses in the PCB track (2026-12-24)

The user asked for more advanced and expert PCB courses "like mechanical engineering courses". `/pcb-engineering`
grew from 20 to 36 courses; the catalogue is now **377**.

- **Courses 21–28 (`Advanced`)**: materials, stiffness, tolerances/GD&T, enclosures, fasteners, heat transfer,
  cooling, connectors. **29–36 (`Expert`)**: vibration, shock, solder fatigue, warpage, flex, finite elements,
  reliability, capstone. Same shape as courses 1–20 plus a standard-library Python calculator each.
- **Source**: `scripts/pcb_courses/` and `scripts/generate_pcb_mechanical_json.py` (`--check` in the backend suite).
  Never edit courses 21–36 in the JSON. Every number a calculator prints must appear in its course.
- **Labs**: the studio has no thermal or structural solver, so 12 labs solve an equivalent circuit and say so, one
  uses the board tools and three run only in the calculator (`studioLab`). `mechanicalLabs.test.js` rebuilds each
  studio lab in the engine and compares it with the quoted results. See `docs/PCB.md` §11.
- **`Expert` difficulty**: added to both catalogues, search (API, facets, page), path competencies and the hub
  filter. Before, an unknown level silently ranked as Intermediate.
- **Bug fixed**: PCB footprint heights were stored in millimetres but read as metres, so parts were 1000 times too
  tall in the 3D preview and the exported 3D model. `footprint()` now takes `heightMm`.
- **Translations**: 48 new strings in all five locale files (page titles, descriptions, hub and lab text). Lesson
  bodies are English, like the other tracks.
- **Verification**: ESLint clean; 2,914 frontend and 262 backend tests; build 411.6 kB initial gzip. Headless Chrome
  against the production build: hub, Expert filter, course pages in six languages, no overflow at 390 px, no page
  errors; the course 26 lab run through the real property and simulation panels gave 24.454 V and 12.504 V;
  the 3D preview shows the corrected part heights. All 39
  source links answered. Not verified: the engineering models against hardware, or translations by native speakers.
- **Known, not changed**: in the browser, course page titles come from the URL slug ("Pcb Mech Flex"), in every
  track (`ui/SeoManager.jsx`); the prerendered HTML has the real title.

### Language loading split, translation review and missing strings (2026-12-23)

Follow-up to the six-language entry below. Contract: `docs/CONTRACTS.md` §38.

- **First visit in another language**: was ~1.6–2.0 MB before the first paint (the whole dictionary).
  `vite-locales.js` now builds `<locale>.json?core` from the same file: keys that are string literals
  in non-test source plus every page title/description segment (`routeMetadataStrings` in
  `vite-prerender.js`). `main.jsx` waits for `loadLocaleCore`; `LocaleProvider` loads the full file
  right after and re-renders (`revision`). Chunks `locale-core-<l>` (209–270 kB gz) and `locale-<l>`.
  `scripts/check.sh` now fails if a locale chunk loads eagerly or if initial payload + largest core
  chunk exceeds the budget: 411.5 + 270.0 = 681.5 kB (English alone 411.5 kB).
- **Translation review**: the 1,673 interface strings of four or more words found in source were
  reviewed in context per locale (changed: id 156 of 242 non-curated, es 1,335, ja 1,492, ru 1,403,
  zh-CN 1,481). Examples: "No smoke or shorts" was "no smoking or short pants" (es/ja/zh); a relay's
  NO/NC contacts were swapped (ru); MCP method names and compiler flags had been translated.
- **Missing strings**: the cryptography academy added 365 `t('…')` messages to no locale file, and
  155 more interface strings passed to `t()` through variables were missing (PCB studio tabs, drone
  lab, toasts); 77 cryptography page titles/descriptions were untranslated, so `/ja/cryptography`
  served English metadata. All added in five languages (25,831 keys per file).
- **New tests**: `src/i18n/sourceStrings.test.js` (every literal `t('…')` message is a key in every
  locale file), `vite-locales.test.js` (core split, chunk names, every page title/description
  translated in every locale), and a two-step loading test in `i18n.test.jsx`.
- **Verification**: `scripts/check.sh` passes (2,896 frontend, 259 backend tests). Chromium on a
  preview build: `/ru` interface text is Russian at first paint with the full dictionary blocked, and
  content turns Russian when it arrives (main text 214 → 28 Latin words); 18 URL/switching/head checks
  pass; 240-page overflow sweep in six languages: only the known sandbox header at 768 px. Measured in
  Chromium, 689–750 kB of JS (gzipped) finished before first paint on `/id`, `/ja`, `/ru` (the route's own
  chunks included), against about 2 MB before.

**Still open:** about 1,900 cryptography lab labels (`features/cryptography/lab/studios/*.jsx`, passed
to `t()` through data objects in `LabParts.jsx`) have no entry in any locale file (translation work
only, no code change needed), so the lab shows English in every
language; the literal-call test cannot see them. Course narratives and ~20k content strings are
unreviewed machine translation. The sandbox header overflows at 768 px (English +20 px, Russian +122 px).
`NetworkLab.jsx`/`DeviceModal.jsx` show "Packet Tracer" and Cisco model names, against the networking
track's no-branding rule.

### Six languages with indexable language URLs (2026-12-14)

Merged `origin/main` (a1e24f1: machine-translated `src/i18n/locales/{id,es,ja,ru,zh-CN}.json`, PCB/drone
studios) and wired the locales. Contract: `docs/CONTRACTS.md` §38.

- **Routing**: `frontend/localeRoutes.js` (locale list, prefixes, `splitLocale`, `localizePath`,
  `alternateLinks`, `localizeTitle`) is shared by the app and the build. `src/i18n/localeHistory.js` wraps
  the browser history for `unstable_HistoryRouter`: routes see unprefixed paths, links get the prefix,
  a language change rewrites the URL in place (no remount), Back/Forward follow the URL's language.
  `main.jsx` loads the start locale first; URL prefix beats the stored `vq.locale`.
- **Dictionaries**: lazy (`loadLocale`, `import.meta.glob`); `src/i18n/id.json` is gone, its curated
  values won in `locales/id.json`. The English initial JS payload fell from 691.6 to 410.2 kB gzipped
  (the budget step measures English only). `main.jsx` waits for the dictionary before the first render, so
  a first visit in another language loads 410 kB plus its chunk before anything paints: about 1.63 MB
  for Indonesian (691.6 kB before this change), up to about 2.0 MB for Russian, which is over the
  1,500 kB budget. Possible fix, not done: a small blocking chunk with the ~3.8k keys used as literals in
  the source, content strings loaded after. Vitest preloads Indonesian
  (`src/test-utils/locales.js`) so existing synchronous language-switch tests still hold.
- **Translation repair**: `src/i18n/codeGuard.js` finds code damaged by machine translation (identifiers,
  calls, file names, code keywords). 996 damaged entries were retranslated with code kept verbatim
  (id 174, es 254, ja 162, ru 225, zh-CN 181) and 287 code-only entries reset to the English source.
  Then 2,166 short interface labels taken from the source code were reviewed in context per locale
  (changed: id 244, es 863, ja 1,050, ru 1,037, zh-CN 1,039), e.g. Run ≠ "jog", Save ≠ "economize",
  Lv ≠ "lion", Board ≠ "wooden plank". 58 page titles/descriptions were added for SEO.
  `i18n.test.jsx` holds all five files to the same key set, zero code damage, unchanged placeholders.
- **SEO**: `SeoManager` (translated title, self canonical, `og:locale`, seven `hreflang` links);
  `vite-prerender.js` writes every route in every language (`dist/<prefix>/<path>.html`, plus
  `<path>/index.html` for paths with child pages so `/ja/courses/` is not a 403; 3,489 HTML files,
  dist 32 → 71 MB); `public/sitemap.xml` lists 4,128 URLs with `xhtml:link` alternates; `robots.txt`
  repeats its rules under each prefix. nginx needed no change (`try_files $uri.html`).
- **Layout fixes for longer labels**: course cards wrap their header and get `grid-cols-1`; the tutorial
  toolbar wraps; the header shows the account name from `lg` up (was `md`).
- **Links**: three raw `<a href="/…">` (new-tab links in `AgentIde.jsx`, `MatlabIde.jsx`) use
  `localizePath`. Share URLs (`/showcase/<slug>`) stay unprefixed on purpose. No code feeds
  `window.location.pathname` back into navigation.
- **Verification**: `scripts/check.sh` passes (2,069 frontend, 223 backend tests). Chromium against a
  preview build: 31 checks on `/ja`, `/id`, `/ru`, `/zh-cn`, `/es` URLs (head tags, prefixed links, in-place
  switch keeping editor text, Back/Forward, stored-choice redirect) and a 216-page overflow sweep at
  375/768/1024/1280 px in all six languages; 0 console errors.

**Known limits:** es/ja/ru/zh-CN prose is machine translation; only code damage (all 25,233 entries)
and the 2,166 short interface labels were reviewed. About 1,600 longer interface strings found in the
source (tooltips, headings, errors) and about 20k content strings are unreviewed machine translation. The
nginx behaviour was reasoned from `nginx.conf`, not run (no Docker daemon or nginx here). Course narratives that pages render without `t()` stay English in every language;
the "currently in English" notices show only for Indonesian (their text names Indonesian). The sandbox
header overflows at 768 px in every language (English +20 px before this work too; Russian +122 px).
A new English string must be added to all five locale files.

### Platform PRD Phase 1, step 6: global search (2026-12-07)

Step 6 of `docs/PLATFORM_PRD_AUDIT.md` "Phase 1 plan" (VQ-009, PRD §3.3; CONTRACTS §36). Uncommitted
until the user asks. The audit now counts 296 of 772 requirements verified (278 after step 5).

- **Backend.** `domain/search.py` (normalise, query words, `LIKE` escaping, scoring) and
  `services/search.py`: an in-memory content index (paths, competencies as `topic`, catalogue courses,
  tutorials, campaign levels; no exam questions, answers or level solutions) plus live queries over
  `is_public` projects and `community.LIVE_THREADS`. `community.thread_text_matches` is now shared by
  the community and global searches, and community search escapes `%`/`_`. `catalog.clear_cache()`
  also clears the paths and search caches. `rate_limits.SEARCH`: 120 per client address per minute.
- **API.** `GET /api/search` (q, repeated `type`, difficulty, category, sort, limit ≤ 50, offset ≤ 480;
  facets exclude their own filter; learning paths recommended when nothing matches) and
  `GET /api/search/suggest` (content titles only, not limited).
- **Frontend.** `features/search/` (`/search`, state in the address, 350 ms typing debounce, suggestion
  links, type chips, difficulty/category/sort selects, pagination, rate-limit message). The header
  links to it from 640 px (`sm`); below that "Search" is an entry in the section menu, and from 768 to
  1023 px the "VoltQuest" wordmark is hidden so the header fits. `PathPage` competency cards have
  `competency-{id}` anchors that scroll into view and open. 32 Indonesian strings; `/search` is
  disallowed in `robots.txt`. `api/client.js` `buildQuery` repeats array parameters.
- **PostgreSQL.** `backend/scripts/verify_postgres.py` case 6 runs the search SQL on PostgreSQL 16
  (lowered `LIKE`, escapes, visibility, category facet).

**Verification:** full `scripts/check.sh` — **128 files, 1,991 frontend tests pass**; after it a search regression test was added (a shared `page` survives the typing pause) and the full frontend suite rerun: **1,992 pass**; ESLint clean;
build succeeds; initial payload **691.6 kB** gzipped; **220 backend tests pass** (17 in `test_search.py`).
`make check-postgres` passes, including case 6. Real Chromium (scratchpad Playwright) against a live
uvicorn + `vite preview` on a throwaway SQLite database: `/search`, suggestions, type filter, competency
anchor scroll-and-open and empty state at 375 and 1280 px; Indonesian strings at 1280 px; a discussion
result opening its page and a project result reaching `/showcase/{slug}` with its API returning 200 (the
page itself rejected the placeholder circuit seeded for the check) at 1280 px; header and page overflow
measured at 320–1280 px, none from 375 px up; no console errors. The 320 px header overflows
by 35 px on every page, unchanged by this step. Manual in-process latency sample: median 3.7 ms, p95 6 ms.

**Remaining:** Phase 1 is done except documentation search (3.3-R6), an automated browser test for
3.3-AC4, competency states beyond three, lab/project evidence, placement tests, path-to-path
prerequisites and a sign-out-everywhere button. Later PRD phases are not started.

### Platform PRD Phase 1, step 5: learning paths and competencies (2026-12-07)

Step 5 of `docs/PLATFORM_PRD_AUDIT.md` "Phase 1 plan" (VQ-003, VQ-004, VQ-006, VQ-007; CONTRACTS §35).
The audit now counts 278 of 772 requirements verified (237 after steps 1–4).

- **Content.** `content/paths.json` defines 8 versioned paths (embedded systems, network engineer,
  ML engineer, cloud and distributed systems, robotics and vision, application and network security,
  HPC, data analyst) and 28 competencies (the PRD's 13 examples plus 15 more) over catalogue courses.
  Every path ends in a required `capstone` module. `services/paths.py` validates the whole document
  against the catalogue on load; any problem serves no paths, and `tests/test_paths.py` keeps it valid.
  Every course prerequisite must sit in its module or a module that module requires.
- **Rules (server only).** A course passes at ≥ 80% at the current course version (`passed_by` is
  `server` or `self_reported` for imported browser history). Modules are completed/available/locked;
  a pass in a locked module waits until it unlocks. A path is complete when every required module is,
  and *verified* only if every required pass was graded on the server. Competencies are
  not_started/in_progress/mastered; mastery counts server-graded scores only. Nothing but the enrollment
  is stored, so a course version bump takes path credit back. Course pages stay open (PRD 3.1-AC7).
- **API.** `GET /api/paths`, `/api/paths/{id}`, `/api/paths/mine`, `/api/paths/{id}/progress`,
  `POST|DELETE /api/paths/{id}/enrollment` (idempotent, audited once, rate limited),
  `GET /api/competencies`, `/api/competencies/mine`. Migration `0004_path_enrollments`.
  `course_progress.current_rows` is the one reader of current-version progress.
- **Frontend.** `features/paths/`: `/paths`, `/paths/:pathId`, and `YourPaths`/`YourCompetencies` on
  `/profile`; a link from `/courses`. Status comes from the API only (`pathsModel.js` just labels it);
  the path page reloads on `vq:course-progress`. Sitemap, prerender titles and `SeoManager` include the
  paths (`public/sitemap.xml` regenerated). 57 Indonesian interface strings added; path content is English.

**Verification:** full `scripts/check.sh` — **127 files, 1,983 frontend tests pass**; ESLint clean;
build succeeds; initial payload **690.7 kB** gzipped; **203 backend tests pass** (28 new in
`test_paths.py`, including a threshold other than the 80% pass mark and a racing double enrollment).
`make check-postgres` passes with a `path_enrollments` row in the PostgreSQL backup round trip. A live
uvicorn server on a fresh SQLite database applied `0004_path_enrollments` and served the path, enrollment
and competency endpoints (curl). The pages are tested in jsdom against a mocked API
(`features/paths/paths.test.jsx`, including that a player switch never shows the previous player's
progress); they were not opened in a real browser.

**Remaining:** step 6, global search (VQ-009). Competency states beyond three, lab/project evidence,
placement tests and path-to-path prerequisites are not implemented. No sign-out-everywhere button yet.

### Platform PRD Phase 1, steps 1–4 (2026-12-07)

Work from the platform PRD ("VoltQuest — Complete Engineering Learning Platform") in the order of
`docs/PLATFORM_PRD_AUDIT.md` "Phase 1 plan". That document now carries the re-classified rows and a
"Progress since the snapshot" table (237 of 772 requirements verified, up from 211).

**1. Catalogue registry (VQ-008).** `content/course-catalog.json` lists all 22 tracks. The backend
(`services/catalog.py`), the Vite virtual module `virtual:vq-course-catalog` (`frontend/courseCatalog.js`,
`src/content/tracks.js`), sitemap, prerender titles, SEO, header and directory cards read it; card and
hub counts are templates filled from content. `docs/CATALOG.md` is generated (`npm run catalog:doc`).
`frontend/courseCatalog.test.js` fails on drift. **A new track needs a registry entry** (CONTRACTS §32).
`content/catalog.json` is the unrelated BOM parts catalogue; do not overwrite it.

**2–3. Security foundation and migrations (CONTRACTS §33).**
- Alembic migrations `0001_baseline` (idempotent; adopts old `create_all` databases), `0002_security_foundation`,
  `0003_course_progress`. Startup upgrades under a lock. `make migrate`. Model changes need a revision.
- SQLite enforces foreign keys.
- Tokens carry `ver`; `POST /api/players/me/sign-out-everywhere` revokes earlier tokens.
- `APP_ENV=production` refuses a missing, published or short `JWT_SECRET`; development warns.
- Database-backed rate limits shared by all workers (`services/rate_limits.py`) on login, guest
  creation, claim, certificates, course exams, imports, community writes and the assistant. Sign-in
  and guest creation have per-username/per-address limits only (an overall cap would be a lockout lever).
- `audit_events` (`services/audit.py`) for sensitive actions, without secrets.
- `X-Request-ID` on every response, JSON logs with `LOG_FORMAT=json`, generic 500 with the request id.
- `python -m app.db.backup export|restore` (`make backup`, `make restore FILE=…`). Tables are reflected,
  so a backup from an older schema restores into the current one (migrate to its revision, load, upgrade).
- `make check-postgres` runs `backend/scripts/verify_postgres.py` in a throwaway PostgreSQL 16 container.
- Fixed a pre-existing startup race: two workers seeding showcase projects on a fresh database crashed
  the container (`UniqueViolation`); seeding now tolerates the other worker.
- Compose sets `TRUST_PROXY_HEADERS=true` (API reachable only through nginx), `APP_ENV`, `LOG_FORMAT`.

**4. Server-side course progress (VQ-005, CONTRACTS §34).** `/api/course-progress` stores lesson reads
and server-graded exam attempts per player (guests included). `features/courses/progressSync.js`
keeps `vq.courses.v1` as the offline working copy: reads are pushed, exam answers are graded again on
the server (queued while offline), the browser record is imported once per *guest* and merged back, and
reads the account lacks are sent on each sync. Imported browser scores stay "self-reported" and never
set `passed`. **Behaviour change:** logging in or out now clears this browser's course record
(`forgetCourseProgress`), as the campaign store already did, so a shared computer never moves one
person's progress into another account. Course shells use `useCourseProgress`/`useCourseProgressUpdates`
so a page opened before the merge cannot overwrite the account's reads. Course pages say progress syncs.

**Verification:** full `scripts/check.sh` — **126 files, 1,973 frontend tests pass**; ESLint clean;
build succeeds; initial payload **688.9 kB** gzipped; **175 backend tests pass** (new:
`test_migrations.py`, `test_security_foundation.py`, `test_backup.py`, `test_course_progress.py`).
`make check-postgres` passes (PostgreSQL 16). The backend image was built and run with its default two
workers against a fresh PostgreSQL database: healthy, revision `0003_course_progress`, showcase seeded
once, `X-Request-ID` present, course progress saved, sign-out-everywhere returned 401 for the old token,
and `APP_ENV=production` with the example secret refused to start. No browser check was made of the
sync; `progressSyncPage.test.jsx` renders a real course page in jsdom against a mocked API.

**Remaining (next steps in the audit plan):**
- Step 5 is done (see the entry above). Step 6: global search (VQ-009).
- No interface button for sign-out-everywhere yet; tokens still live in localStorage.
- Learning rewards (`vq.learning.v1`) remain browser-local. Campaign completion still trusts the client.
- PRD Phases 2+ are not started.

### Label Studio data-labeling track (2026-12-07)

**Courses** (`/label-studio`, `content/label-studio.json`, `docs/LABEL_STUDIO.md`). Nineteen courses in
four stages: set up labeling projects (01–04), label every data type (05–10), quality and operations
(11–13), and automate and train models (14–19). Each course has four sections with an example, a
common mistake and a checkpoint; four guided steps against the learner's own Label Studio Community
1.23.2; three practice tasks; a challenge; and a five-question exam with a certificate (289 catalogue
courses). The track uses `ReadingTrack` with the §30 slots.

**Practice studio** (`engine/labeling/`, `features/labeling/`). A browser teaching subset of a Label
Studio project, on every course page and at `/sandbox?bench=label-studio` (the thirteenth bench):
- a bounded XML parser and a configuration check whose rejections match Label Studio's validator;
- task import with plain-language errors, and a local-files path helper;
- text spans and relations, boxes, polygons, keypoints, time-series ranges, choices, pairwise,
  rating, number and text controls, all stored as Label Studio JSON;
- JSON_MIN, CSV, YOLO, COCO, Pascal VOC and CONLL2003 exports ported from Label Studio's converter;
- agreement (Cohen, Fleiss, box F1, spans) and gold scoring;
- a Naive Bayes ticket classifier with out-of-fold label checks, uncertainty ranking and learning
  curves;
- a webhook-shaped event log and explicit notebook save/load/import/export.

**Lab packs.** Each course has files and a ZIP: configuration, data-only tasks and course extras
(Compose with PostgreSQL, agreement, YOLO conversion, scikit-learn training, prediction import, SDK
pipeline, webhook receiver, an ML backend and uncertainty sampling).

**Other wiring:** routes, header, SEO, prerender, sitemap, `scripts/check.sh`, the course directory
(22 cards), the sandbox directory and rail (13 benches), the landing footer, certificates and
Indonesian interface text. Course narratives stay English.

**Verification:**
- Full `scripts/check.sh`: **123 files, 1,953 frontend tests pass**; ESLint clean; build succeeds;
  initial payload **686.8 kB** gzipped (`LabelStudioPage` is a lazy 128 kB gzip chunk); **130 backend
  tests pass**, including certificates for all 289 courses.
- `engine/labeling/golden/` holds real Label Studio 1.23.2 exports of five projects; the studio's
  exports equal them. 46 configuration cases match Label Studio's validator. All 21 example
  configurations in the content were accepted by a real server.
- Run by hand against Label Studio 1.23.2 in Docker: SDK pipeline, ML backend predict and `fit()`,
  signed webhook delivery, train → import 32 predictions → uncertainty ranking, `agreement.py --gold`.
- Chromium at 390 and 1440 px (re-run after the final span-rendering change): no horizontal overflow
  on the hub, three course pages and the bench; drawing a box and selecting a word span produce the
  right regions and YOLO line; no console errors.

**Not verified / remaining:**
- The studio does not label audio or video, brush masks or arbitrary image URLs; those parts are
  taught against a real Label Studio only.
- Only Label Studio 1.23.2 was checked. A version bump needs the golden exports and validator cases
  re-recorded from a real server (see `docs/LABEL_STUDIO.md`).

### Networking track, network simulator, six OpenCV courses and security bridges (2026-11-09)

**Network simulator** (`engine/network/`, `features/networking/`, `docs/NETWORKING.md`). This is a
deterministic, event-driven teaching model of PCs, servers, switches and routers. It does not copy
any vendor's product: no Cisco or Packet Tracer names or look. It models:
- ARP, with routers dropping the packet that triggered ARP;
- MAC learning and flooding;
- access ports and 802.1Q trunks (native and allowed VLANs), and router-on-a-stick subinterfaces;
- static, default and single-area OSPF routes;
- ICMP errors, including administratively prohibited;
- standard, extended and named access lists;
- static NAT and PAT;
- DHCP pools, DNS, and HTTP as four TCP segments;
- a 24-switch hop guard and a 3,000-event cap, because there is no STP.

The router/switch CLI has these modes: user, privileged, global, interface, subinterface, range,
`router ospf`, DHCP pool, VLAN and named access lists. Keywords abbreviate by unique prefix,
`do` works, and errors use caret markers. It prints IOS-style `show` output, including the classful
`show ip route` layout.

PCs have a command prompt (`ipconfig`, `ping`, `tracert`, `arp -a`, `nslookup`), IP settings and a
browser. Servers also serve HTTP and DNS.

The `NetworkLab` UI has:
- a topology canvas with link-state ends;
- a terminal per device;
- Simulation mode, which replays every frame with its headers and the receiving device's decision;
- lab goals with a reference solution.

The bench adds devices, cables, explicit save/load and JSON import/export. `/sandbox?bench=network`
is the twelfth bench.

**Networking track** (`/networking`, `content/networking.json`). Ten courses are generated by
`scripts/generate_networking_json.py`. They use `ReadingTrack`, which gained optional slots that
the other reading tracks leave unused: `Lab`, `hubExtra`, `benchHref`, `labNote`, and a source
section shown only when there is code. The track has its own certificates (270 catalogue courses).
`networkingContent.test.js` replays every lesson example exactly as printed. Every lab must:
- build without CLI errors;
- fail at least one goal at the start;
- pass all of its goals after the reference solution.

**Computer vision.** The track grows from six to twelve courses. Six classical OpenCV modes run
real OpenCV 4.12: morphology, contours, histogram with Otsu/CLAHE, perspective, Hough lines and
circles, and template matching. They add three scenes (shapes, lanes, a tilted card) and four scene
controls (contrast, salt-and-pepper specks, tilt, pad scale). Version-1 settings saved before these
keys existed still load. The new courses sit at 4–9; transformers, deployment and the capstone are
renumbered to 10–12.

**Networking ↔ cybersecurity** (`SECURITY_BRIDGES` in `learningMap.js`, `SecurityBridges.jsx`).
Five course-level bridges link the networking track to the web-security track. None claims a shared
lab; each exercise is a written comparison. They appear on both hubs and in the Connected courses
panels of both tracks.

**Other wiring:**
- routes, header section and landing footer;
- the course directory card (21 cards) and the vision card (12 courses);
- the sitemap, which now also lists `/privacy` and `/terms`, fixing the old `vite-sitemap` failure;
- SEO metadata;
- Indonesian for all new interface text. Networking and vision course narratives stay English, as
  the vision and cybersecurity narratives already were.

**Verification:**
- Full frontend suite: **119 files, 1,903 tests pass**. The old `vite-sitemap` failure is fixed.
- Backend: **130 tests pass**, including certificate issuance for all 270 courses.
- ESLint has 0 errors. `vite build` succeeds: `NetworkingPage` is a lazy 59 kB gzip chunk, and the
  main chunk grows about 11 kB gzip from the translations.
- Chromium check of the networking hub, a course lab, the bench, both bridge panels, the vision hub
  and all six new vision modes (real OpenCV) at 390, 768 and 1440 px: no horizontal overflow and no
  page errors.
- Course numbers were checked by script against the engine: every quoted vision number, and 98 of
  98 quoted networking outputs, pass.

**Not verified:** the networking labs have not been compared with physical equipment.

### Connected learning map for the hardware courses (2026-11-09)

This replaces the 2026-11-04 linear electronics → robotics → vision path. `ConnectedPath.jsx`,
`learningPath.js` and their test are removed.

`features/courses/learningMap.js` is the single source of the cross-track connections:
- **Topics.** Robotics & ROS 2, computer vision, drones and IoT each connect to the other three
  through one bridge, so there are six bridges. Electronics and C/C++ programming sit under all four.
- **Bridges.** Each states what passes between the two topics, explains the connection, and gives an
  ordered route of existing lessons and labs from both sides, plus a "try it" exercise.
- **Foundation links.** Thirteen links tie one foundation course to the applied lesson that uses it.

Only the three vision bridges are `joined`, because `vision-integration` passes its observation into
the other side. The capstone also runs robot, drone and IoT side by side, but nothing passes between them.
Robotics ↔ IoT, robotics ↔ drones and drones ↔ IoT say plainly that no lab passes messages between the
two topics. Their exercise is a written comparison. Numbers quoted in the bridges come from the
lessons: the 1 s drive timeout, the 2 s MQTT lease, `angular.z = −x`, and 1150/1200/1250 µs.

`ConnectedMap.jsx` draws the map. It is a fully connected square of the four applied topics plus a
foundations row, with solid lines where one lab passes data between the two topics and dashed lines for "compare".
Selecting a topic shows its bridges, its built-on or used-in links and a "go deeper" track.
- `/courses` marks the topic of `?track=`; the ethics track marks none and starts on electronics.
- `/robotics` and `/vision` place the map after their tutorial grid, with a `#connected-map` jump link at the top.

`LessonConnections.jsx` shows the same data from one lesson. It reads `connectionsAt(route)` and lists
the bridges the lesson is on, the previous and next steps, and the foundation courses it is built on or
used in. It appears on `CoursePage` (with an outline link), the robotics/vision `StudyLesson` and
`TutorialPage`, and renders nothing for lessons off the map. Its links open in a new tab, as
`FundamentalsGuide` does, so unsaved lab code and exam choices survive. This is navigation only: no route,
progress, exam, certificate, reward or sandbox preset changed.

`id.json` gained 99 Indonesian strings and lost 13 that only the old path used. Vision lesson titles
still have no Indonesian entries, which is the existing state.

**Verification**
- `features/courses/learningMap.test.jsx` (16 tests) checks:
  - graph completeness and symmetry, and honest `joined` flags;
  - that every step, hub, bench and deeper link resolves to content with its authored title;
  - the reverse index, the hub and lesson mounts (lesson links open in a new tab), that unrelated
    lessons are unchanged and that the ethics track marks no topic;
  - the translations, keeping code, numbers and units.
- The targeted courses/robotics/vision/tutorials/i18n/sandbox suites pass: **486 tests**. ESLint has no errors.
- `vite build` succeeds. The map data adds about 4.4 kB gzip to the shared lesson chunk, `ConnectedMap`
  is a 2.8 kB gzip lazy chunk, and the main chunk grows about 5.7 kB gzip from the translations.
- Checked in Chromium at 390, 768 and 1440 px on hubs and lesson pages: no horizontal overflow, no
  overlapping topic buttons and no page errors. Topic and bridge selection, the Indonesian locale and
  the jump link were also checked. Third-party ad scripts were blocked in that check, because the
  AdSense iframe covers the page at 390 px and intercepts clicks.
- The full frontend suite has one failure that predates this change. In `vite-sitemap.test.js`,
  `public/sitemap.xml` lists `/privacy` and `/terms`, but `vite-sitemap.js` routes do not; commit
  60a6664 edited only the XML.

### Microsoft Excel & Data Analytics track and spreadsheet simulator (2026-10-29)

Added a comprehensive ten-course **Microsoft Excel & Data Analytics track** (`/excel`, `content/excel.json`) with an interactive in-browser **Excel Simulator IDE** (`/sandbox?bench=excel`, `frontend/src/features/excel/` and `frontend/src/engine/excel/`):
- **10 courses**: `excel-foundations` (grid coordinates, cell data types, relative vs absolute $A$1 references, SUM/AVERAGE/COUNT, currency/percentage number formatting),
  `excel-logical-text` (logical tests with IF, comparison operators, compound multi-condition logic with AND/OR/IFS, IFERROR graceful fallbacks, and text cleaning with TRIM/PROPER/CONCAT/TEXTJOIN/MID/SUBSTITUTE),
  `excel-lookups` (VLOOKUP exact vs approximate matching, column index fragility, HLOOKUP, two-way INDEX and MATCH left-lookups, and modern XLOOKUP with missing value defaults and multi-column arrays),
  `excel-conditional-aggregation` (single-criterion SUMIF/COUNTIF, multi-criteria SUMIFS/COUNTIFS/AVERAGEIFS, text pattern wildcards * and ?, and dynamic date-bounded KPI aggregations),
  `excel-dates-times` (Excel serial date-time architecture, calendar component extraction with DATE/YEAR/MONTH/DAY/WEEKDAY/TODAY, duration analytics with DATEDIF/EDATE/EOMONTH, and working business days with NETWORKDAYS/WORKDAY),
  `excel-data-wrangling` (tidy tabular data design, eliminating destructive merged cells, deduplication workflows, dynamic arrays UNIQUE/SORT, in-cell Data Validation dropdown lists, and conditional formatting rules),
  `excel-pivot-tables` (pivot table architecture, source ranges, in-memory Pivot Cache, field placement in Rows/Columns/Values/Filters, custom value field summaries with % of Grand Total, and multi-table interactive Slicers),
  `excel-charts-visualization` (visual communication taxonomy matching chart type to data shape, zero-baseline integrity on bar/column charts, time-series line trends, Edward Tufte's data-ink ratio, and executive KPI dashboard hierarchy),
  `excel-statistical-analysis` (central tendency mean/median/mode, skewness, dispersion sample standard deviation STDEV.S and variance VAR.S, percentiles, Tukey's IQR outlier detection fences, and bivariate Pearson correlation CORREL),
  and `excel-analytics-capstone` (production analytics pipeline architecture: raw ingestion, transformation hygiene, relational star schema fact/dimension modeling, unit economics margin analysis/CAC/LTV, and executive synthesis reporting).
- **Curriculum structure**: 40 checkpointed lessons (each with a 3-choice practice question), 10 guided setup labs with expected results, 10 complete business datasets (downloadable as `<id>.csv`), 10 applied challenges, and 10 five-question 80% certification exams (90 questions total, all IDs unique).
- **In-browser Excel simulator engine & IDE**:
  - `engine/excel/formulaParser.js`: full formula lexer, recursive-descent expression evaluator, dependency tracking, cycle detection returning `#CIRCULAR!`, and built-in functions for math, conditional math, lookups, logic, text, date/time, and analytics.
  - `engine/excel/sheetModel.js`: 2D sparse cell grid model with formatting, styling, CSV import/export, descriptive statistics profiling (`computeDescriptiveStats`), and pivot cross-tabulation (`computePivotTable`).
  - `features/excel/`: Ribbon bar (`ExcelRibbon`), Formula Bar (`ExcelFormulaBar`), interactive table canvas (`ExcelGrid` with sticky headers, inline editing, selection highlight, keyboard navigation), status bar (`ExcelStatusBar` with real-time Average/Count/Sum), `ExcelPivotModal`, `ExcelStatsModal`, `ExcelChartModal` (SVG Column, Line, and Pie charts), and `ExcelFunctionDirectoryModal`.
- **Wiring & Integration**: Route in `App.jsx`, nav section in `AppHeader.jsx`, eleventh sandbox bench in `sandboxDirectory.js`, course directory card in `coursesDirectory.js` (`ai-math` domain, `ALL_COURSES` count bumped from 19 to 20), landing footer link, sitemap updated (561 URLs, `vite-sitemap.test.js` passes), backend certificate catalogue updated (`excel.json`, total certificate courses bumped from 244 to 254, `test_certificates.py` passes), and 20+ Indonesian localization entries in `i18n/id.json`. Read `docs/EXCEL.md`.

### Embedded IoT in C reading track (2026-10-22)

Added a comprehensive ten-course **Embedded IoT in C track** (`/iot-c`, `content/iot-c.json`) rendered on the shared `features/courses/ReadingTrack.jsx` shell and configured by `features/iot-c/IotCPage.jsx`:
- **10 courses**: `iot-c-architecture` (microcontroller Flash/RAM memory layout, cross-compilation toolchains, fixed-width types, bit manipulation, and non-blocking SysTick event loop scheduler),
  `iot-c-peripherals` (memory-mapped I/O, volatile pointers, GPIO push-pull vs open-drain, atomic BSRR bit set/reset, hardware ISR vector tables, and timer PWM generation),
  `iot-c-buses` (UART framing, lock-free single-producer single-consumer circular FIFO ring buffers, I2C master register read/write state machines with ACK/NACK, full-duplex SPI shift registers, and polynomial CRC-8 packet framing),
  `iot-c-rtos` (FreeRTOS preemptive priority scheduling, PendSV context switching, stack sizing, high-watermark monitoring, thread-safe message queues, binary/counting semaphores, and Priority Inheritance mutexes),
  `iot-c-networking` (lwIP lightweight TCP/IP stack, zero-copy chained packet buffers (pbufs), BSD sockets API, partial send loops, non-blocking I/O multiplexing with select(), and SNTP time synchronization over UDP),
  `iot-c-mqtt` (MQTT v3.1.1 binary packet framing, Variable Byte Integer length encoding, QoS 0/1 state machines with PUBACK tracking, Keep-Alive ping timers, Last Will and Testament, topic wildcard matching with + and #, and CoAP RFC 7252 4-byte binary headers over UDP),
  `iot-c-security` (IoT threat models, Hardware Root of Trust, Secure Boot, AES-128/256-GCM, HMAC-SHA256 message authentication, memory-constrained TLS 1.3 with mbedTLS, X.509 certificate validation, and anti-replay sequence number tracking),
  `iot-c-power` (microcontroller sleep modes: Active, Modem-sleep, Light-sleep, Deep-sleep, CMOS leakage currents, pin isolation, low-power RTC slow memory persistence across hardware resets, duty-cycle energy budgets, Coulomb counting, and Brown-Out Detection),
  `iot-c-ota` (Flash partition tables, dual-bank A/B partitioning (ota_0, ota_1, otadata), binary image headers with magic words, streaming SHA-256 verification, bootloader rollback guards with PENDING_VERIFY, and log-structured NVS wear leveling),
  and `iot-c-capstone` (production edge IoT firmware suite architecture: HAL/BSP layered design, multi-task watchdog supervision preventing deadlocks, naked assembly/C HardFault handlers with stacked register capture, telemetry circular queuing, and remote diagnostics).
- **Curriculum structure**: 40 checkpointed lessons (each with a 3-choice practice question), 10 guided setup labs with expected results, 10 complete self-contained C programs (downloadable as `<id>.c`), 10 applied challenges, and 10 five-question 80% exams (90 questions total, all IDs unique).
- **Verification**: `backend/tests/test_iot_c_content.py` parses the JSON, compiles all 10 C programs with `gcc -std=c11 -Wall -Wextra`, executes each binary ensuring exit code 0, asserts lesson/exam question structure and ensures all 90 question IDs and 40 lesson IDs are globally unique. Frontend tests in `iotC.test.jsx` (6/6 pass) verify hub rendering, C code downloads, exam submission, and 404 handling.
- **Wiring & Integration**: Route in `App.jsx`, nav active section in `AppHeader.jsx`, course directory card in `coursesDirectory.js` (`hardware` domain, `ALL_COURSES` count bumped to 19), landing footer link, sitemap updated (539 URLs, `vite-sitemap.test.js` passes), backend certificate catalogue updated (`iot-c.json`, total certificate courses bumped from 234 to 244, `test_certificates.py` passes), and 20+ Indonesian localization entries in `i18n/id.json`. Read `docs/IOT_C.md`.

### Game modding & reverse engineering reading track (2026-10-20)

Added a comprehensive ten-course **Game Modding & Reverse Engineering track** (`/game-modding`, `content/gamemodding.json`) rendered on the
shared `features/courses/ReadingTrack.jsx` shell and configured by `features/gamemodding/GameModdingPage.jsx`:
- **10 courses**: `mod-architecture` (game loops, fixed timesteps, ECS vs OOP, modding taxonomy, user/kernel anti-cheat boundaries),
  `mod-memory-internals` (process virtual memory, ASLR rebasing, multi-level pointer chains, memory scanning algorithms),
  `mod-reverse-engineering` (x86-64 assembly, calling conventions, VMT layout, shadow vtables, AoB wildcard signatures),
  `mod-native-hooking` (DLL injection, 64-bit far jumps, trampolines, `FlushInstructionCache`, DirectX `Present` hooks),
  `mod-unity-bepinex` (Mono vs IL2CPP, `Assembly-CSharp.dll` decompilation with dnSpy, BepInEx 5 plugins, `ConfigEntry`, IMGUI),
  `mod-harmony-patching` (dynamic runtime patching, Prefix short-circuiting, Postfix return modification with `__result`, CIL Transpilers),
  `mod-unreal-engine` (UE4/5 reflection, `UObject`, `GUObjectArray` iteration, universal `UObject::ProcessEvent` hooking, UE4SS),
  `mod-lua-scripting` (embedded Lua C API, virtual stack, C++ host function bindings, sandboxing unsafe packages, event dispatching),
  `mod-assets-savefiles` (asset virtual filesystems, PAK archive parsing/compression, binary save file serialization, CRC32 checksum recalculation),
  and `mod-capstone` (production mod suite architecture, Dear ImGui in-game menu overlay, thread-safe command queues, SEH exception safety, Thunderstore/Nexus packaging).
- **Curriculum structure**: 40 checkpointed lessons (each with a 3-choice practice question), 10 guided setup labs with expected
  results, 10 complete self-contained code artifacts in C++, C#, or Python (downloadable as `<id>.<ext>`), 10 applied challenges, and 10 five-question
  80% exams (90 questions total, all IDs unique).
- **Verification**: `backend/tests/test_gamemodding_content.py` parses the JSON, validates all multi-language code artifacts (syntax-checking all C++ code with `g++ -std=c++17 -fsyntax-only` and Python code with `ast.parse`), asserts lesson/exam question structure and ensures all 90 question IDs and 40 lesson IDs are unique. Frontend tests in `gamemodding.test.jsx` (6/6 pass) verify hub rendering, code downloads, exam submission, and 404 handling.
- **Wiring & Integration**: Route in `App.jsx`, nav section in `AppHeader.jsx`, course directory card in `coursesDirectory.js`
  (`desktop` domain, `ALL_COURSES` count bumped from 17 to 18), landing footer link, sitemap updated (528 URLs, `vite-sitemap.test.js` passes),
  backend certificate catalogue updated (`gamemodding.json`, total certificate courses bumped from 224 to 234, `test_certificates.py` passes),
  and 20+ Indonesian localization entries in `i18n/id.json`. Read `docs/GAMEMODDING.md`.

### Kubernetes reading track (2026-10-20)

Added a comprehensive ten-course **Kubernetes track** (`/kubernetes`, `content/kubernetes.json`) rendered on the
shared `features/courses/ReadingTrack.jsx` shell and configured by `features/kubernetes/KubernetesPage.jsx`:
- **10 courses**: `k8s-architecture` (control plane, node agents, reconciliation, quotas), `k8s-pods-workloads`
  (pod lifecycle, init/sidecar containers, ReplicaSets, rolling updates), `k8s-config-secrets` (ConfigMaps, Secrets,
  volume mounts vs env, immutability), `k8s-services-networking` (IP-per-pod, ClusterIP/NodePort/LB, Headless, CoreDNS,
  EndpointSlices), `k8s-ingress-gateway` (L7 routing, Ingress retirement, Gateway API with weighted canary splitting),
  `k8s-storage-persistence` (emptyDir/hostPath, PV/PVC, StorageClasses, WaitForFirstConsumer), `k8s-statefulsets-daemonsets`
  (StatefulSets, volumeClaimTemplates, DaemonSets, batch Jobs/CronJobs), `k8s-scheduling-resilience` (scheduler filtering/scoring,
  affinity/anti-affinity, taints/tolerations, startup/liveness/readiness probes, QoS, OOMKilled), `k8s-security-rbac` (least-privilege
  RBAC, ServiceAccounts, default-deny NetworkPolicies, Restricted PSS, securityContext), and `k8s-capstone` (production microservice
  architecture with PDB, HPA v2 autoscaling, Helm packaging, and GitOps workflows).
- **Curriculum structure**: 40 checkpointed lessons (each with a 3-choice practice question), 10 guided setup labs with expected
  results, 10 complete self-contained YAML manifests (downloadable as `<id>.yaml`), 10 applied challenges, and 10 five-question
  80% exams (90 questions total, all IDs unique).
- **Verification**: `backend/tests/test_kubernetes_content.py` parses all YAML documents across all 10 courses with PyYAML,
  asserting valid `apiVersion`, `kind`, `metadata.name`, selector-to-label consistency, valid container and port structures,
  and proper probe configurations. Frontend tests in `kubernetes.test.jsx` (6/6 pass) verify hub rendering, manifest downloads,
  exam submission, and 404 handling.
- **Wiring & Integration**: Route in `App.jsx`, nav section in `AppHeader.jsx`, course directory card in `coursesDirectory.js`
  (`systems` domain, `ALL_COURSES` count bumped to 17), landing footer link, sitemap updated (517 URLs, `vite-sitemap.test.js` passes),
  backend certificate catalogue updated (`kubernetes.json`, total certificate courses bumped from 214 to 224, `test_certificates.py` passes),
  and 20+ Indonesian localization entries in `i18n/id.json`. Read `docs/KUBERNETES.md`.

### Seeded showcase projects (2026-10-14)

Added eight rich, interactive seeded projects to `content/showcase.json` for the community showcase (`/showcase`),
covering Arduino Uno, Arduino Nano, ESP32, and Raspberry Pi 4:
- **Smart Crosswalk Controller** (`crosswalk`, Uno): intersection traffic signal and pedestrian crossing state machine.
- **IoT Climate & Weather Station** (`greenhouse`, ESP32): DHT22 temperature telemetry with WiFi/MQTT and LCD output.
- **Acro QuadX Racing Drone** (`quadxflight`, ESP32 drone): tuned 5-inch aerobatics quadcopter with MPU6050 and VoltFlight.
- **Night Owl Light-Activated Lamp** (`nightowl`, Uno): LDR photoresistor divider with analog reading and PWM drive.
- **Simon Says Memory Challenge** (`simongame`, Uno): three-color LED and pushbutton sequence memory game.
- **Capacitive Touch Lamp** (`touchlamp`, ESP32): capacitive touch input driving a desk lamp.
- **Python Traffic Signal Controller** (`pitraffic`, Raspberry Pi 4): UK/European traffic sequence using Python + gpiozero.
- **Morse Code Optical Beacon** (`nanomorse`, Nano): optical Morse code transmitter with timed dot/dash pulses.

Automatic idempotent database seeding runs during application startup (`app/main.py:lifespan` via
`seed_showcase_projects(db)`). All 8 projects pass both backend `validate_board` checks and frontend `validateProject`
rules, support direct fork and inspection, and can be linked to `/community` discussions.
Backend tests add `test_showcase_seed.py` (3/3 pass), frontend adds showcase sandbox assertions (3/3 pass).

### CUDA track expanded to 10 courses (2026-10-12)

The CUDA track went from 8 to 10 courses to match PyTorch's depth with more advanced material: added
**`cuda-libraries`** (Thrust + cuBLAS) and **`cuda-multigpu`** (device enumeration, peer-to-peer, NCCL) before
the capstone (streams stays 7, capstone → 10). Both are complete, self-contained `.cu` programs; all ten CUDA
programs compile with `nvcc` 12.6 in an `nvidia/cuda` container (10/10, no errors — compiling needs no GPU),
and both new pages render in Chromium with no console errors. Counts updated everywhere: `cuda.test.jsx`
(10), hub metrics and the `/courses` card (10 courses · 40 checkpoints · 10 exams), certificate catalogue
(now **214**, `test_certificates.py` bumped), sitemap (**506 URLs**), `docs/CUDA.md`, and Indonesian chrome.
Full suite **1,803 frontend / 123 backend pass**.

### Kernel, load-balancing and distributed-systems tracks (2026-10-12)

Three more reading-only tracks on the shared `features/courses/ReadingTrack.jsx` shell, all beyond the PRD.
**`/kernel`** (`content/kernel.json`, 8 courses) teaches Linux kernel modules with real, idiomatic C
(`register_chrdev`, `simple_read_from_buffer`/`simple_write_to_buffer`, `proc_ops`, mutexes around
`copy_*_user`, reverse-order cleanup). **`/loadbalancer`** (`content/loadbalancer.json`, 8 courses) covers
L4/L7, NGINX, HAProxy, Kubernetes Services + MetalLB and the **Gateway API** (ingress-nginx retired March
2026); each course carries its own `codeExt` (`conf`/`cfg`/`yaml`). **`/distributed`**
(`content/distributed.json`, 10 courses) uses runnable, stdlib-only Python simulations (clocks, quorums,
LWW, Raft election, consistent hashing, 2PC/sagas, a sharded replicated KV store).

`ReadingTrack` gained a per-course `codeExt` (`course.codeExt ?? track.codeExt`) and a per-track `codeNote`.
Verification used the real tools: all **8 kernel modules compiled** out-of-tree against Linux 6.8 headers in
a container (8 `.ko`, no errors); the **NGINX and HAProxy configs load and balance** across `traefik/whoami`
backends in Docker (`nginx -t` passes for every config incl. all algorithm variants; end-to-end alternates
backends); the built-in **Kubernetes** capstone passes `kubectl --dry-run=client`, and the MetalLB/Gateway
API CRD manifests are YAML-parsed and structurally checked only; and
`backend/tests/test_distributed_content.py` **executes all 10 Python programs** (exit 0, stdlib-only,
deterministic). A new `systems` domain groups the three in the `/courses` directory
(`ALL_COURSES` now 16). Wiring: routes, nav, sitemap (504 URLs), certificate catalogue (now **212** courses),
40 Indonesian chrome strings, and three UI test files. Full suite **1,803 frontend tests in 107 files / 123
backend tests pass**; `eslint src` clean apart from the pre-existing `qt/samples.js` errors; build **615.6
KiB** eager gzip (new routes lazy). See CONTRACTS.md §27, KERNEL.md, LOADBALANCER.md, DISTRIBUTED.md.

### AVR assembly track and CUDA / PyTorch reading tracks (2026-10-11)

Three new learning tracks, all beyond the PRD. **`/avr`** is eight 8-bit AVR assembly courses on an
in-browser teaching-subset assembler and deterministic ATmega simulator (`engine/avr/`), plus a retrofit
of the Computer Architecture sandbox into that assembler IDE at `/sandbox?bench=computer&asm=1`
(`docs/AVR.md`). **`/cuda`** (eight courses) and **`/pytorch`** (ten courses, tensors → autograd →
`nn.Module` → training loop → datasets → regression → MLP → CNN → eval/save → full pipeline) are
reading-only tracks sharing one content-driven `features/courses/ReadingTrack.jsx` hub/course shell, wrapped
by thin `CudaPage.jsx`/`PytorchPage.jsx` (`docs/CUDA.md`, `docs/PYTORCH.md`).

Each course has four checkpointed sections with questions, a guided lab with an expected result, a complete
self-contained program copied or downloaded as `<id>.cu`/`.py` (never run in the browser), an applied
challenge and a five-question 80% exam. torch and `nvcc` are not available in this repo, so nothing is
executed or compiled: each PyTorch program is parsed and checked for undefined names with `ast` + `symtable`
by `backend/tests/test_pytorch_content.py` (not run), and each CUDA program is a complete `nvcc` unit
reviewed by hand (not compiled). Progress, rewards,
localization and certificates reuse the existing systems; the certificate catalogue adds `avr.json`,
`cuda.json` and `pytorch.json`, and the three tracks were added to the `/courses` directory
(`coursesDirectory.js`), the nav section map and the sitemap. 40 Indonesian chrome strings were added.

Honesty is preserved: there is no GPU, Python or AVR hardware in the browser; the hub disclosures state
the NVIDIA GPU + CUDA Toolkit and Python 3 + torch requirements, and lab checkboxes record the learner's
own observations only. Full suite **1,787 frontend tests in 104 files / 122 backend tests pass**; `eslint
src` is clean apart from the pre-existing `qt/samples.js` errors; the production build is **613.0 KiB**
eager gzip (new routes lazy) and the sitemap has **475 URLs**. Backend issues and parses original
certificate PDFs for all **186** courses. Chromium at 1280 px verified both hubs and course pages. See
CONTRACTS.md §27 and IMPLEMENTATION_STATUS.md.

### Cybersecurity security console (2026-09-28)

The cybersecurity sandbox (`/sandbox?bench=cybersecurity`) is now a security workbench combining the
three tools the user named: a **Packet Tracer-style network topology** (`CyberTopology.jsx` +
`topology.js`), a **curl terminal** (`curl.js` parse/format) and a **browser DevTools-style inspector**
(Network list, Headers/Response/Preview/Elements/Security/Trace, plus the fixture account state).
The Elements tab renders an **inert DOM tree** (`inspectHtml.js`) so the XSS lesson shows injected
markup as element nodes with a flagged `onerror` handler, without ever creating a real element or
running a script. It sits on the shared VS Code-style workbench (dark/light) used by AI agents and HPC.

Course pages keep the form-based `CyberLab`; both it and `CyberConsole` share `useCyberNotebook.js`,
so requests, defenses, verification, save/load/import and reports behave identically and every
existing boundary holds: fictional local fixtures, inert HTML, no network and no code execution. The
terminal is ephemeral scrollback and does not change the saved notebook (lab, defenses, notes). New
pure modules have unit tests (`console.test.js`); the sandbox UI tests were rewritten to drive the
terminal and DevTools. Full suite **1,760 frontend / 121 backend**; eager payload 604.3 KiB gzip.

### Sandbox IDE benches and shell consistency (2026-09-28)

The request was a more consistent, truer and more detailed sandbox. "Truer" turned out to mean the
software look: MATLAB like the MATLAB IDE, AI agents like an IDE such as Antigravity, HPC as a
full-featured IDE.

**Shared pieces.** Three notebook hooks (`useMatlabNotebook`, `useAgentNotebook`, `useHpcNotebook`)
now own state for both the course labs, whose markup is unchanged, and the new IDE views.
`features/sandbox/ide/` holds:
- `CodeEditor` (labelled textarea, highlighted copy, gutter);
- tokenizers for MATLAB (from the real lexer rules), C/C++, JSON, Markdown, JS and Python;
- line edits and a line diff;
- `useElementSize`;
- the shared dark/light VS Code-style workbench (`Workbench.jsx`, `workbench.css`).

**MATLAB** (`MatlabIde`):
- Toolstrip, address bar and Current Folder with Details.
- Editor with a parser-backed code check.
- Command Window that replays the session. The rule is disclosed on the pane and in README.txt.
- Workspace table, PLOTS › plot, a real-pixel figure with data tips, Help search and Command
  History.

**AI agents** (`AgentIde`):
- Editor view: explorer, editors, panel (Problems, Trace, Ledger, Checks, Run locally) and an agent
  thread with approvals and questions.
- Agent Manager: conversations, the thread, and Plan/Changes/Ledger/Context artifacts.
- The model stays a scripted fixture, and the title bar says so.

**HPC** (`HpcIde`):
- Explorer with both drafts, BUILD.md and the run configuration.
- C/C++ editor with compare-to-example.
- Run configuration pane.
- Results, Output (a run log with no wall times) and Build (exact commands) panels.
- Project ZIP: sources, `build.sh`, README.

**Shell fixes:**
- Removed false copy: "Local work is saved", "Saved locally", FFT, ArUco, laser scans and "OpenMP
  multithreading".
- Directory counts are pinned to the registry and content by tests.
- One canonical name per bench.
- The rail is the only bench switcher: the circuit bench's Sandboxes tab and seven menu items are
  gone, `SandboxListPanel` is deleted, and `LEFT_TABS` drops `sandboxes`.
- Rail text is at least 11 px; invalid `py-0.2`/`shadow-xs`/`surface-subtle` classes are fixed.
- An unsaved-work guard covers seven benches.
- `saveDraft()` runs only when leaving circuit or drone.
- `SandboxBenchLayout` imports `workspace.css`. Before, a directly opened bench skipped the shell's
  viewport rules.

**Filenames:** MATLAB downloads use valid names (`matlab_start.m`, `matlab_ode_desktop.m`) on the
course page too. The Indonesian UI gets 273 new strings. Product panel names (Command Window,
Workspace, Explorer, Agent Manager) stay English, as in those tools.

**Verification:**
- `npx vitest run`: **1,697 tests in 98 files** pass (including a guard test that mounts all seven explicit-save benches and presets clean).
- `pytest`: **121** pass.
- `vite build` succeeds. Eager payload is **602.9 KiB** gzip against the 1,500 KiB budget; a clean
  HEAD build measures 595.0, the difference being the new strings. The IDEs are lazy chunks.
- `npx eslint src` has only the pre-existing 19 `qt/samples.js` errors and 2 CampaignMap warnings.
  `make check` would still stop there, so the steps were run individually.
- Chromium via Playwright (en-US), at 1440, 1024, 768/767/640 and 390 px, with no page-level
  horizontal overflow and no console errors:
  - MATLAB Run, commands, plots and workspace;
  - agent approve/deny, Agent Manager and themes;
  - HPC run, results and build;
  - the unsaved prompt, with no draft written.
- The stale `public/sitemap.xml` was missing eleven ethics URLs. It was regenerated, and its test,
  red on HEAD, now passes.

**Not verified or not done:**
- Safari, Firefox and real touch devices.
- Screen-reader passes.
- The other benches (circuit art, drone, computer, cybersecurity, vision, robotics) keep their
  existing look.
- Course pages still embed the classic labs rather than the IDEs.
- `coursesDirectory.js` repeats the false ArUco claim, and course/tutorial files still use
  `surface-subtle`/`shadow-xs`; both are outside the sandbox and untouched.

### Community discussions (2026-09-21)

Open **`/community`**, or `/community?project=<slug>` from a published showcase project's **Discuss**
link. Additive `discussion_threads` / `discussion_posts` tables are created by the existing startup
`create_all()`; no migration tool was introduced. New layers: `app/domain/community.py` (fixed
sections, text limits, normalizers — framework independent), `app/schemas/community.py`,
`app/services/community.py`, `app/api/routes/community.py`, and
`frontend/src/features/community/{CommunityPage,ThreadPage,PostBody}.jsx` + `timeAgo.js`.
`PermissionDenied` → 403 was added to the shared error taxonomy, because a public discussion must not
answer a non-author write with 404.

Reading is public; writing takes the player token the app already issues to guests — the rule
certificates and the assistant use, and the identity that may already publish to the showcase.
`is_deleted` means withdrawn by its author and is the only deletion: a withdrawn reply keeps its
place without its text, a withdrawn question with no replies 404s, and one with replies stays
readable with an empty body and takes no new replies. `reply_count` / `last_activity_at` are
denormalized and maintained on every reply create and withdrawal. `PostBody.jsx` rebuilds posts as
React elements — code fences, inline backticks and validated http(s) links — with no
`dangerouslySetInnerHTML` and no Markdown engine.

Individual verification (not one `make check` run, see below): **1,637 frontend tests in 95 files**
and **121 backend tests** pass, the production build succeeds at **556.9 KiB** eager gzip against the
1,500 KiB budget, and both community pages are lazy chunks. The sitemap now holds **435 URLs**;
`/community` is indexed and `/community/:threadId` is not, with `Disallow: /community/` in robots.txt.
Interface text is translated to Indonesian (65 new keys).

**Pre-existing failures found, not caused by this work and not fixed:** `npx eslint src` reports 19
`no-undef` errors in `src/features/qt/samples.js` (CMake snippets written as untagged template
literals), confirmed on a clean stash of HEAD. `make check` therefore stops at the lint step, which
is why the steps above were run individually. The checked-in `public/sitemap.xml` was also stale by
seventeen `/qt` URLs and its test was already red on HEAD; regenerating it here fixed that too.

The shared header changed for **every** route: a fifth nav segment does not fit in a 640 px header,
so its `SegmentedControl` now starts at `md:` and 640–767 px falls back to the native section select
that mobile already used. Reading a discussion costs a constant 9 SELECTs at any reply count.

**Not verified:** no browser session exercised these pages, so layout, mobile width and the real
network path are unconfirmed. The header breakpoint above was chosen from measured element widths,
not observation — no headless browser exists in this workspace and jsdom has no layout engine.
Check the header at 640/767/768 px in a real browser before release; it affects every route. The write budgets were exercised in one process only; a multi-worker
deployment gets one budget per worker. No load or abuse testing was done.

### C++ / WinUI desktop app courses (2026-09-20)

Open **`/winui`**, linked from Courses, Tutorials and the home footer. Thirteen courses
cover WinUI 3 setup, XAML, C++ events and validation, binding/collections, navigation,
dialogs, async lifetimes, files, HTTP API requests, accessibility/localization, testing,
deployment and a task notebook capstone. Each includes four sections with independent checkpoints,
a guided Windows lab, source files, an applied challenge and a five-question 80% exam:
**52 sections, 52 checkpoints and 65 exam questions**. Existing progress, rewards and
certificates apply; backend grading includes every new WinUI exam.
Interface text supports Indonesian with a disclosed English curriculum/source fallback.

Every course supplies an exact XAML/C++ ZIP with Visual Studio template instructions,
portable validation tests and a release checklist. Native labs require Windows and a
packaged C++ WinUI project; packs are replacement files, not standalone solutions. The
capstone adds/removes tasks and explicitly saves/loads validated local JSON. Browser
code does not compile, execute or simulate WinUI. Binding MVVM and Frame history are
documented extension exercises. The API course includes real C++ GET/POST source, a
local Python fixture and a runnable JavaScript `fetch` comparison; twelve regression cases
exercise actual loopback HTTP, including creation/readback. Native cancellation and HTTP
transport remain Windows verification work. Read `docs/WINUI.md` for execution and source boundaries.

Isolated full `make check`: **1,619 frontend tests / 93 files, 109 backend tests**, lint and the
production build pass, with **555.1 KiB** eager gzip. The WinUI route remains lazy; the
sitemap contains **417 URLs**. Tests independently extract all thirteen ZIPs and compile/
execute **18 portable C++ rule checks**. Certificate tests issue and parse PDFs for all
134 courses in that snapshot. Existing CampaignMap hook warnings and the Node localStorage notice remain.

Production Chrome with isolated SQLite verified all thirteen course routes and source ZIPs,
exact displayed/downloaded C++, search/stage filtering, independent checkpoints, incomplete
exam rejection, persisted 80% grading and retained learning/source state across Indonesian
switching. Capstone certificate issuance, its exact PDF hash and browser PDF verification
passed. The API course adds exact companion downloads, downloaded HTTP test execution,
its own exam/certificate and a wider mobile file selector. Courses/Tutorials/home navigation
and desktop/390 px layouts pass without page overflow. No browser application or console
errors occurred. Native Windows compilation,
launch, Narrator and MSIX install/update were not executed on this macOS host; source
structure checks and portable tests do not establish those results.

### AI agent courses, guided tutorials and a JavaScript/Python CLI (2026-09-19)

Open **`/ai-agents`**, linked from Tutorials, Courses and the home footer, or
**`/sandbox?bench=ai-agents`**. Twenty courses progress through agent foundations, Codex,
Claude Code, Google Antigravity, instructions, context, tokens, cost, tool schemas, using and
creating skills, MCP, app integrations, secure harnesses, retrieval, multimodal tools,
subagents, durable workflows and evaluation, ending in a personal CLI. Includes **80 sections,
80 independent checkpoints, 100 exam questions and 20 guided tutorials** with editable presets,
expected observations and applied challenges. Existing `vq.courses.v1` stores reading checks
and exam scores; incomplete/duplicate submissions do not add attempts. Sources reviewed on
2026-09-19 link to official documentation. The MCP fixture pins protocol 2025-11-25 explicitly;
it does not claim to implement every current MCP feature or a vendor agent.

`engine/agents/model.js` validates and executes scripted proposals against an in-memory workspace,
document search, issue tracker, skill loader and MCP lifecycle/tool/resource/prompt fixture.
Learners inspect real outcomes, approve or deny writes, answer questions, compact context, compare
cache/input/output estimates and run six behavioral regression checks. Limits, scopes and schemas
are enforced before tool execution. Token estimates and editable hypothetical prices are disclosed;
no browser inference, network, shell, host filesystem or arbitrary native source execution is added.

Independent `voltquest-ai-agents` notebooks preserve exact unfinished JSON, SKILL.md, JavaScript,
Python and notes under `vq.ai-agents.v1.<lesson>`. Load/import/reset/preset changes confirm replacement;
import discards invented evidence and approvals. Editing run inputs invalidates observed results.
Trace reports capture actual configuration and events. Interface text supports Indonesian with a
disclosed English curriculum/technical fallback, retaining working and assessment state on switching.

Both downloadable CLIs run offline with real question/approval prompts, virtual tools and verification.
Their optional live mode uses a chosen OpenAI model and environment credentials, with a separately
enabled read-only GitHub integration, fixed hosts, bounded requests/responses and no automatic retries.
Tests exercise both source files and mock their provider/integration transports. The virtual workspace
is an application boundary, not an OS sandbox; live mode has request/token bounds, not a hard dollar cap.
Live paid inference, real accounts and vendor CLI sessions were not executed in this workspace.

Full `make check`: **1,496 frontend / 104 backend** tests, lint, production build and **545.8 KiB**
initial gzip pass. The final input-validation refinement passes **88 targeted tests** and a production
rebuild. The new page and harness chunks remain lazy; sitemap contains **363 URLs**. Production Chrome
with isolated SQLite verified all twenty preset runs, the capstone question/approval/write/readback,
six regression checks, exact source/trace downloads, notebook save/load/import confirmation and a
390 px layout with preserved Indonesian state. Incomplete exams were rejected, an 80% pass and
reading check survived reload, and language switching retained selected answers. Both native demo
CLIs completed with actual terminal input and approved writes. See AI_AGENTS.md for verification limits.

### Expanded sitemap indexing for courses, tutorials, benches and variants (2026-09-18)

Expanded `frontend/vite-sitemap.js` and `frontend/public/sitemap.xml` to include crawlable entry points previously unindexed:
- **5 course track hubs**: `/courses?track=programming`, `electrical`, `iot-parts`, `iot-foundations`, `drone-foundations`.
- **6 tutorial board hubs** and **2 topic hubs**: `/tutorials?board=uno`, `nano`, `esp32`, `esp32s3`, `raspberrypi4`, `raspberrypi5`, plus `/tutorials?topic=iot-foundations`, `drone-foundations`.
- **65 tutorial board variants**: `/tutorials/:id?board=:board` covering all 106 interactive tutorial/board combinations.
- **5 dedicated sandbox benches**: `/sandbox?bench=matlab`, `cybersecurity`, `hpc`, `vision`, `robotics`.
- **49 sandbox bench lesson presets**: preconfigured interactive workbenches for each lesson/course in vision (6), robotics (5), HPC (10), MATLAB (18), and cybersecurity (10).

Total sitemap index increased from 168 to **300 unique URLs**. All URLs are well-formed XML with proper `&amp;` escaping, tested with Vitest and verified in production build.

### MATLAB courses, function reference and editable numerical sandbox (2026-09-17)

Open **`/matlab`**, linked from Tutorials/Courses, or **`/sandbox?bench=matlab`**. Eighteen ordered
courses progress through workspace/types, arrays, mathematics, programming, plots, linear algebra,
data/statistics, fitting, calculus, ODE simulation, signals, feedback/Simulink concepts, Monte Carlo,
optimization, performance, parallel/GPU concepts, specialist products and a thermal capstone.
Each has four substantial sections with an individual checkpoint, four guided steps, an editable
script, an applied challenge, a desktop companion and a five-question 80% exam: **72 sections,
72 section questions, 90 exam questions**. Existing `vq.courses.v1` stores checks and scores;
practice, incomplete and duplicate submissions do not add exam attempts.

`engine/matlab/{parser,numeric,functions,model}.js` implements a finite-real MATLAB-style subset:
one-based column-major arrays, matrix/element operators, indexed assignment, control flow,
anonymous captures, small pivoted/QR solves, statistics, interpolation, fitting, integration,
bracketed roots, deterministic random experiments and real plot data. No eval, host bridge,
network, filesystem, backend execution, toolbox runtime, complex arithmetic or GPU/parallel
execution is added. Work/allocation limits complement five-second Worker deadlines. Every Run
starts fresh; edits/cancellation/disposal stop the Worker and invalidate old results.

The searchable **244-entry** reference exposes **73 exact executable function signatures** and
links to official MathWorks documentation/full catalog. Desktop-only entries name required
products. Browser fzero uses bisection and rng a different generator from MATLAB; conv follows
the R2026a orientation rule. Native MATLAB/toolbox companions were not executed in this workspace
because MATLAB is not installed; all 18 browser scripts and 73 reference examples are executed
in tests. Do not describe the teaching subset as full MATLAB or claim measured native speedups.

`voltquest-matlab` notebooks retain exact source (including unfinished code) and notes under
`vq.matlab.v1.<courseId>`. Load/import/reset/preset changes confirm replacement; imports discard
fabricated results. `.m` exports match the editor; computed-result JSON captures actual source,
output, bounded workspace previews and full bounded plot series. Interactive plots offer sample
inspection and paginated data. Interface text supports Indonesian with a disclosed English
curriculum/reference fallback; changing locale preserves all working and assessment state.

Full `make check`: **1,416 frontend / 104 backend**, production build and **527.9 KiB** initial
gzip pass. Final targeted **174 tests** and production rebuild pass after the convolution/reference
refinement. MATLAB chunks remain lazy; sitemap has **167 URLs**. Only the two existing CampaignMap
hook warnings and Node localStorage notice remain. Production Chromium with isolated SQLite
verified all 18 actual Worker scripts, edited calculations and plot data, exact `.m`/JSON downloads,
save/reload/import confirmation, unsupported-call errors, independent section questions, incomplete
exam rejection, persisted 80% grading, locale preservation and desktop/390 px layouts without page
overflow. Tutorials/Courses/home navigation worked; no browser application errors were observed.
Cross-browser, real-device performance and actual MATLAB/toolbox execution remain verification limits.

### Cybersecurity courses and web vulnerability sandbox (2026-09-15)

Open **`/cybersecurity`**, linked from Tutorials/Courses, or **`/sandbox?bench=cybersecurity`**.
Ten ordered courses cover HTTP/information exposure, object authorization, session-role trust,
SQL injection, HTML/XSS, path traversal, CSRF, SSRF, mass assignment and a combined investigation.
Each has four detailed sections, four guided steps, an interactive lab, an applied challenge,
three practice questions and a five-question 80% exam. Existing `vq.courses.v1` stores section
checks and best/last scores; practice, incomplete submissions and duplicates don't add attempts.

`engine/cybersecurity/{model,scenarios}.js` executes bounded local request handlers with fictional
accounts, orders, products, files and service fixtures. Learners edit method/path/headers/body,
inspect actual responses and mutations, toggle nine defenses and retest. The profile-to-admin
chain uses changed fixture state between requests. The capstone starts with three independent
weaknesses and runs 30 checks including normal behavior and alternate probes. SQL has a small
documented parser; HTML is inert source with a structural indicator, not script-execution proof.
No proxy/scanner, real network, host filesystem, arbitrary code or backend execution is added.

`voltquest-cybersecurity` notebooks retain exact request drafts, controls and notes, with separate
`vq.cybersecurity.v1.<lab>` saves and confirmed load/import/reset/lab selection. Unfinished JSON
can be saved but cannot be sent. Imports discard fabricated evidence. Reports export the latest
30 captured exchanges (explicit truncation), current controls, regression results and notes.
Changing defenses resets shop state and invalidates verification; history remains inspectable.
The independent formats don't extend CircuitDoc, accounts, public course APIs, MCP or showcase.
133 interface translations support Indonesian; narratives/questions/technical traces use a stated
English fallback. Locale changes preserve the whole investigation and assessment choices.

Full `make check`: **1,241 frontend / 104 backend**, production build and **525.1 KiB** initial gzip
budget pass. Only the two existing CampaignMap hook warnings and Node localStorage notice remain.
The model/page chunks stay lazy, and the generated sitemap contains **148 URLs**. Final targeted
tests and production rebuild also pass after the response media-type/localized-label refinement.
Production Chromium with isolated SQLite verified all ten normal/probe/patched flows, the actual
privilege chain, 30/30 capstone checks, exact notebook/report downloads, save/reload/import with
confirmation, incomplete-exam rejection, 80% grading/persistence, language-state retention and
desktop/390 px layouts without page overflow. Tutorial/Course links work; no browser application
errors were reported. Other browsers and real-device performance remain release checks.

### High-performance computing in C / C++ (2026-09-14)

Open **`/hpc`**, linked from Tutorials and Courses, or **`/sandbox?bench=hpc`**. Ten ordered courses
cover native correctness/ownership, benchmarking, memory locality, matrix tiling, SIMD, OpenMP
reductions, scheduling, Amdahl/Roofline, MPI collectives and a distributed stencil. Each has four
detailed sections, two formula cards, four experiment steps, three practice questions, a five-question
80% exam, a native source walkthrough, executable test cases and an applied challenge. Existing
`vq.courses.v1` saves read sections and best/last exam scores. Standard course APIs remain separate.

`engine/hpc/model.js` implements actual bounded arithmetic and reference comparisons plus explicitly
labeled cache/scheduling/scaling/communication models. Fresh Workers have deadlines/cancellation and
ignore stale responses; parameter edits invalidate prior results. The independent `voltquest-hpc`
file preserves settings, C and C++ drafts and notes; import/load/reset confirm replacement. Saves
use `vq.hpc.v1.<lab>`, outside circuit/account/MCP/showcase storage. Source edits affect downloads,
not browser Run. New UI controls support Indonesian; HPC narratives/questions use English fallback.

The same source generator supplies twenty standalone native examples to the editor and verification
script. **20 native builds / 126 behavioral executions pass**, including real OpenMP and MPI with
one, two and four threads/processes. **10 core builds / 36 runs also pass with ASan/UBSan**. Tests
cover odd sizes, clipped tiles, vector tails, synchronized reductions, schedule variants, zero-count
MPI ranks and multi-step halos. Use `make test-hpc-native`; Apple Clang needs `HPC_OMP_PREFIX` pointing
to libomp. Multi-node network performance and GPU execution are not implemented or claimed.

Full `make check`: **1,181 frontend / 104 backend**, production build and **521.1 KiB** initial gzip
budget pass; only the two existing CampaignMap hook warnings and Node localStorage notice remain.
HPC page/model chunks stay lazy. The sitemap now has **137 URLs**. Production Chromium with an
isolated SQLite backend verified all ten Worker experiments, deliberate stale-halo failure, changed
settings clearing results, exact edited source/JSON downloads, import confirmation, save/reload,
80% exam grading/persistence, English/Indonesian state preservation and 390 px layouts without page
overflow. Tutorials/Courses links work and no browser application errors were reported. Read HPC.md
for models, limits, native setup and remaining cross-browser/real-device verification boundaries.

### C, C++ and Arduino / ESP32 programming courses (2026-09-14)

Open **`/courses?track=programming`**, also linked from Tutorials and Courses. Twelve ordered
courses cover C/C++ and framework distinctions, sketch lifecycle, numeric types/overflow, decisions,
functions/scope, arrays/C strings/pointer lifetime/bit flags, C++ objects/libraries, ADC/PWM portability,
millis/debounce/rollover, serial framing/debugging, state machines, ESP32 HTTP and an MQTT capstone.
There are **36 new lessons, 24 practice questions, 60 exam questions and 12 exams**, with worked
examples, application exercises, explicit expected output and guided experiments. The full Courses
catalogue now has **34 courses / 102 sections / 58 formula cards / 238 questions / 34 exams**.

Every new course includes a complete copyable/downloadable sketch with a supported-board selector
and separate-tab prepared-lab link. Learners explicitly paste into the lab editor; opening the link
keeps the tutorial's original example. Course answers/read checks survive that link and language
switching. All new instructional/assessment prose supports English and Indonesian. Existing course
ids/versions and local progress remain intact; guides gain exact programming-section readings.
The public API accepts `track=programming` and returns the same code-example metadata. The generated
sitemap contains **126 URLs**. There are still 41 firmware tutorials / 106 original board variants.

Keep native and simulated capabilities distinct: Arduino sketches use C++, ESP32 names a chip family,
and native ESP-IDF/FreeRTOS and general classes/templates/pointer access are outside the interpreter.
The courses explain native signed-overflow rules, hardware ADC calibration and newer versus legacy
LEDC APIs. Networking is virtual; the MQTT lease sample does not implement production reconnect or
authentication. See COURSES.md for the additive `codeExample` schema and instructional boundaries.

Full `make check`: **1,127 frontend / 104 backend**, production build and **516.7 KiB** initial gzip
budget pass, with the two existing CampaignMap hook warnings. All **44 course-example/board pairs**
run through the real inline solver/VM and prepared circuits. Regressions cover explained output,
fragmented/oversized serial recovery, state timing, rollover, repeatable HTTP/real LED state, exact
MQTT commands, renewal and expiry, translations, API discovery, progress preservation and sitemap.

Production Chromium with an isolated SQLite backend verified course/API discovery, incomplete-exam
rejection, an 80% pass restored after reload, preserved answers/read checks/board across Indonesian
switching, exact `.ino` download, and a separate-tab Nano Worker run of the copied sketch. ESP32-S3
HTTP returned matching ON/OFF with solved LED brightness 0.527/0.000; the ESP32 MQTT example published
matching state and expired ON to OFF. Desktop and 390 px layouts fit without page overflow, and no
browser application errors occurred. Other browsers and real-device performance remain release checks.

### Sandbox 3D view and eight additional parts (2026-09-14)

`/sandbox` and saved circuit projects now offer a **2D / 3D** switch above the workbench. Three.js
is pinned locally at 0.186.0 and loads only when 3D first opens. Geometry derives from the existing
registry, resolved terminals and CircuitDoc, including all six controllers and dual-board ESP32/S3
footprints. Camera controls support mouse orbit/pan, zoom, keyboard alternatives, Fit and Top view.
Click a part or cable for the existing inspector; a labelled select provides keyboard part selection.
LEDs/RGB, NeoPixels, displays, servos, input states and damage consume existing simulation snapshots.
Part heights, controller bodies and wire arcs are illustrative, not mechanical CAD.

The SVG remains mounted/measured but inert in 3D, preserving its viewport and PNG export. Switching
views retains the current document, editor, undo history, controls and Worker run. Hidden 3D views
do not render; disposal releases GPU resources, frames and input listeners. WebGL2 unavailability,
context loss or lazy-load failure offers Return to 2D. View choice lasts for the mounted workspace;
it is not saved inside projects. Campaign/tutorial/drone/robotics/vision interfaces are unchanged.

The drawer now contains **37 types**, with search and category filtering. New parts: SPST slide
switch, magnetic reed switch, tilt switch, trimpot, adjustable resistor, NTC thermistor, force-sensitive
resistor and flex sensor. They have actual switch/pot/resistor models, controls, 2D/3D artwork,
English/Indonesian learning notes and illustrative BOM entries. NTC/force/flex curves are deterministic
teaching approximations. Pi still has no ADC. MCP metadata was regenerated; existing project, import,
save/fork and BOM paths accept all eight, including trimpot resistance in BOM grouping.

Full `make check`: **1,038 frontend tests / 103 backend tests**, production build and **476.8 KiB**
initial gzip budget pass, with only the two existing CampaignMap hook warnings. The optional 3D
chunks are about 149 kB gzipped combined and remain outside the eager payload. New tests exercise
all controller pin positions/rotations, every part's finite mesh data/disposal, real-solver LED
emission, firmware switch/ADC behavior, import/BOM/MCP round trips, fallback, localization and
same-run view switching. Existing tutorial and campaign gates pass in the current shared tree.

Isolated Chromium/SQLite checks verified adding all eight parts, mouse picking and camera orbit,
slide switch → real Worker GPIO13 → LED brightness 0.792, NTC 25→100 °C → ADC 512→956, unchanged
run id and SVG viewport across mode switches, saved-project opening, a **1416 × 1728 wiring PNG**
export while in 3D, and Indonesian at 390 px without page overflow. Production preview loaded the
local 3D chunks, switched through all six boards and returned to 2D after simulated context loss
while firmware kept running. No browser application errors occurred. Cross-browser and real-touch
performance remain release checks. See SANDBOX_3D.md and integration notes for contracts and limits.

### Intermediate and hard campaign expansion (2026-09-14)

The campaign now has **32 quests across seven worlds**, with **96 available stars**. The original
20 level ids and ordering remain intact; w6-l1 follows w5-l6. Existing progress, drafts, Skip ahead,
completion XP and replay behavior retain their contracts.

- **Responsive Machines** (w6-l1…w6-l6, Uno, Intermediate): button debounce, ADC hysteresis,
  independent clocks, guarded servo positioning, shared-I²C climate display, and a crosswalk state machine.
- **Reliable Connections** (w7-l1…w7-l6, ESP32, Hard): framed serial parsing, expiring HTTP commands,
  exact MQTT commands/acknowledgements, combined sensor thresholds, median range filtering, and a
  greenhouse capstone with automatic/manual control and matching MQTT/HTTP telemetry.

Each starter has placed parts but no cables and an unsolved compilable sketch. Learn explains the
pin map, required behavior, reproducible input sequence and teaching-model limits. Every new title,
briefing, objective, hint and learning narrative has an Indonesian translation. Campaign cards show
difficulty badges; public quest summaries expose nullable `difficulty`. No firmware API, simulation
model or validator rule was added. Reference cables occupy free holes, and wiring selectors use
component types/properties/pins so parts can be replaced. The generated sitemap now has **114 URLs**.

All **32 reference solutions earn three stars** through the full headless solver/VM/validator.
`content/campaign.test.js` adds alternate-input regressions for held/bouncing buttons, both hysteresis
histories, clock responsiveness, servo limits, LCD text replacement, crossing exclusivity, malformed
serial/MQTT commands, renewed/expired leases, ADC1 setpoints, median outliers, sensor loss and remote
override priority. It also checks physical placements, unsolved starters and translations. API tests
load the actual seven worlds and verify detail/summary fields and non-duplicated completion XP.

Full `make check` on the shared workspace (including concurrent component/3D work): **1,038 frontend
/ 103 backend**, production build and **476.8 KiB** initial gzip budget pass. Only the two existing
CampaignMap hook warnings and the existing Node localStorage notice remain. Isolated Chromium/Vite
with a temporary SQLite backend verified the map, 390 px layouts, real Worker hysteresis and the
greenhouse control sequence, three-star completion, HTTP 200 with matching MQTT/servo/LED state,
and Indonesian switching that retains the exact circuit, code and run. No browser application errors.
Browser verification used the development server; production bundling passed the full build gate.
Cross-browser and real-device checks remain release verification work.

### Fundamentals connecting every tutorial to courses (2026-09-14)

Courses now has **Find the fundamentals for your tutorial**, covering all 41 firmware tutorials,
five robotics tutorials and six vision labs. `/courses?tutorial=<id>#tutorial-fundamentals` opens
the selected explanation, an observation to try, exact course-section links and a separate-tab lab
link. Course search also matches connected tutorial titles/topics; cards show tutorial counts.
Related course details include expandable **Tutorial fundamentals** guides, with
`#fundamentals-<tutorialId>` opening a specific explanation. All tutorial pages show the same guide
before their experiment, including the shared robotics/vision study shell.

`content/tutorial-fundamentals.json` contains 52 authored guides with canonical course/section ids;
`features/courses/learningCatalog.js` resolves their titles/routes from the actual catalogues.
All new guide prose and observations have Indonesian translations. These are browser learning
supplements: the 22-course public API, exams, progress versions and simulation models are unchanged.
Keep the guide module independent of the combined catalog in tutorial routes. Course and advanced
study pages scroll to section fragments after lazy content mounts. See COURSES.md and integration notes.

Full `make check`: **934 frontend / 101 backend**, production build and **444.2 KiB** initial gzip
budget pass; only the two existing CampaignMap hook warnings remain. New coverage checks every
tutorial/board guide, translated narrative and canonical reading target, plus filtering, separate-tab
links, expanded guide fragments and preserved assessment choices. Production Chromium with an
isolated SQLite backend verified course/robotics/vision section anchors, desktop and 390 px layouts,
Indonesian guides, preserved course answers/read checks, and a real Nano Worker run retaining edited
code, board and step checks across the course link. No browser application errors were reported.
Cross-browser and real-device checks remain release verification work.

### Courses, IoT/drone foundations, robotics and computer vision (2026-09-13)

The new study paths are linked from Tutorials and Courses:
- `/courses`: 10 electrical engineering courses, 10 IoT parts courses, IoT/Arduino foundations and
  drone foundations. These 22 courses have 66 theory sections, 46 formula cards, worked examples,
  application exercises, related labs, 2 practice questions and a 5-question exam each.
- Three new IoT firmware tutorials cover hysteresis, explicit telemetry and HTTP command/status;
  three drone tutorials cover IMU tilt, props-off ESC signals and assisted hover/landing, on both ESPs.
- `/robotics`: 5 Easy → Intermediate tutorials about motion, ROS 2 nodes/topics, sensor frames,
  services/parameters and waypoint actions. The user explicitly selected ROS 2 **concepts** with an
  interactive browser sandbox. `/sandbox?bench=robotics` has editable geometry/world JSON, real
  deterministic motion, graph wiring, Twist publishing, sensor messages, parameters and actions.
- `/vision`: 6 courses/labs on OpenCV/IoT fundamentals, HSV drone markers, Canny/ROS steering,
  transformer patches/attention, deployment integration and a distinct cross-device capstone.
  `/sandbox?bench=vision` has editable generated scenes and actual local OpenCV 4.12 processing.
  `/vision/vision-integration` routes a fresh observation through actual virtual ESP32 HTTP,
  props-off drone serial firmware and the shared robot motion model, showing observed responses.

Across the three catalogues there are 33 study units, 68 formula cards, 231 questions and 33 exams.
Assessments require complete answers, grade at 80%, reveal explanations on submit, permit retries and
persist best scores/section checks in `vq.courses.v1`. These are local self-study scores, not campaign
XP or secure certification. Robotics and vision settings have separate local save/load, import with
confirmation, and JSON exports. They do not extend CircuitDoc, account project APIs, MCP or showcase.
The 22-course public list/detail API is `/api/courses`; robotics/vision catalogues load in frontend routes.
All authored public paths are included in the generated sitemap: **102 URLs**.

OpenCV is pinned as `@techstark/opencv-js@4.12.0-release.1`; Vite emits its 10.9 MB raw JS/WASM as
an optional local asset. **Do not await the Emscripten `cv` module directly**: its self-resolving thenable
loops. Resolve `{cv}` after initialization; Node tests use `createRequire`. Every native Mat is deleted.
The transformer lab computes one fixed attention head and exposes token count, softmax and context;
it has no trained classifier or pretrained inference. The drone integration is a clamped signal adapter,
not autonomous landing. Pi remains the restricted GPIO model. See `docs/COURSES.md`, `ROBOTICS.md`,
`VISION.md`, CONTRACTS §16 and INTEGRATION_NOTES before extending these features.

English remains default. New electrical/IoT/drone course narratives and robotics narratives plus the
advanced UI are translated into Indonesian. Vision narratives/companion explanations use English
fallback where translations are not authored. Locale changes retain edited scenes, simulation and answers.
Six companion Python examples are viewable/downloadable; they pass syntax compilation but require
external OpenCV/NumPy or a sourced ROS 2 environment to run. They are never executed by the backend.

Full `make check`: **923 frontend / 101 backend**, production build and **423.1 KiB** initial gzip
budget pass; only the two existing CampaignMap hook warnings remain. New tests include all 106
firmware tutorial variants, actual OpenCV/WASM operations and allocation cleanup, robot mechanics,
message delivery/watchdogs/actions/collisions, assessments/persistence, and all three capstone ports.
Production Chromium verified local OpenCV loading, centered/right/no-target responses (HTTP 200,
1200/1250/1000 µs ESC, actual robot motion/stop), robot goal success and saved-project reload, drone
hover to 1.13 m then landing, plus desktop/390 px without overflow. No application errors occurred in
production checks. Browser/device performance beyond local Chromium remains release verification.


### Custom Drone Builder — D1 / D2 / D3 (2026-09-12)

Open **`/sandbox?bench=drone`** or Project → New custom drone. **Rotor Rising** adds six quests
(w5-l1…w5-l6), bringing the campaign to 20. All 20 references earn three stars through the shared
headless gate. The boss also passes with a materially different 3-inch build. Read `docs/DRONE.md`
and CONTRACTS §15 before changing drone behavior; they record APIs, model assumptions and limits.

`engine/drone/` implements validated quad-X specifications, 3/5/7-inch presets, named mounts,
typed connectors, live mass/TWR/current/hover estimates, pack/BEC/ESC/wire/motor failures and 1 kHz
quaternion rigid-body dynamics. The existing Worker scheduler advances mechanics during firmware
execution and sleeps; seeded sensor noise and inputs remain deterministic. ESP32 and ESP32-S3 use
existing board ids, interpreter, signal/peripheral bindings and local code editors. Flight firmware
exposes ESC µs/PWM/OneShot/DShot paths, MPU6050 raw output parameters/ranges, BMP280, VoltRC,
VoltFlight, PID and AHRS. The rate example calculates its own three PID corrections.

The drone UI includes configurable parts, socket wiring, mouse drag/drop and keyboard mount editing,
read-only preview inspection, thrust stand/tilt, flight/orbit view, transmitter, telemetry, blackbox
plots/scrubbing, disturbance, repair, course editing and replay/slow motion. Desktop has three
resizable columns; below 1280 px Build/Bench/Code tabs retain state and the transmitter remains
visible at the bottom. Replay records every virtual-clock input and requires unchanged build/code
and an untruncated timeline. Assembly edits stop the run and preserve damage; explicit reset/Run
repairs it. High-throttle/props-on bench arming is blocked; receiver loss fails safe.

Existing sandbox save/load/drafts/cache, import, showcase publish/preview/fork and BOM paths accept
`kind:'drone'`. Standalone specifications also import with confirmation. The export ZIP includes
project/config JSON, BOM CSV, actual wiring PNG/SVG, sketch.ino and printable checklist. Summaries
carry nullable `drone_config`; derived figures remain computed. The AI guide shares allowlisted
specification/links/current telemetry, and MCP guide/component/project tools support drone documents.
No backend firmware execution or new authentication/storage model was introduced.

Regenerate **both** `content/drone-catalog.json` and `backend/app/domain/drone_catalog.json` with
`node scripts/export-drone-catalog.mjs` after drone metadata changes; equality tests cover both.
The domain copy avoids an application-settings import. Also regenerate the existing MCP catalog
when board profiles or registry footprints/defaults change.

Verified through the real Chromium Worker: takeoff → both gates → gentle landing, no crash/runtime
error, desktop/390 px without page overflow, transmitter visible, save → publish → read-only preview
→ editable fork, actual mouse part drop and single undo, and an intact seven-file ZIP with a
1200 × 2180 wiring PNG (CRC checked). Tests cover input-delta/replay equality, I²C miswiring, raw IMU
values/ranges, S3 pins, electrical failure/damage, code replacement, malformed atomic project edits,
ownership and full BOM pricing. Latest `make check`: **801 frontend / 98 backend**, build budget
**331.0 KiB gzipped**, no lint errors; only the two pre-existing CampaignMap hook warnings remain.

Limits: the pack/wiring branch is a reduced radial electrical model, and accelerometer readings
use gravity projection. Prop coefficient scale references UIUC static data; motor efficiency/slip,
thermal thresholds, other prop geometries and pack curves remain explicit teaching assumptions,
not manufacturer-validated fits. Exported VoltQuest helpers need a verified hardware port. Optional
GPS fixes/gamepads, new airframes and new user-authored part types are not implemented. The PRD's
Chromebook/60 FPS and real-device/multi-browser performance matrix remains release verification.

### Indonesian localization, circuit AI guide and coding-agent MCP (2026-09-12)

English remains the default. The header language selector persists Indonesian in `vq.locale`,
updates HTML `lang`, and preserves the current code, circuit, simulation and tutorial step checks.
`frontend/src/i18n/id.json` contains 1,567 display messages, including all 35 tutorial narratives,
campaign guidance and 29 component learning cards. User content, pin identifiers, source code,
program output and raw runtime/API diagnostics retain their original text. Missing keys fall back
to English. Language changes must not clone/re-key a lesson or seed and reset its simulation.

The circuit sidebar has an AI tab and Ask AI button; tutorials show the same guide below their
prepared circuit with a selectable read-only inspector. Requests capture the latest unsaved project
name/code, actual parts and resolved pins/wiring, inspected selection, live measurements, recent
serial output, diagnostics, and tutorial steps/campaign goals. Hidden hints/reference solutions and
credentials are excluded. Chat clears/cancels on identity changes and page disposal. Snapshots are
bounded and mark truncation. Model text/code is escaped and never executed or automatically applied.

`backend/app/services/assistant.py` uses the official OpenAI Python SDK 2.x against OpenRouter:
`OPENROUTER_API_KEY`, `AI_BASE_URL=https://openrouter.ai/api/v1`, `AI_MODEL=openai/gpt-4.1-mini`.
The key is server-only (local `backend/.env`, root `.env` for Compose), with a 45-second deadline,
sanitized errors, no automatic paid retries and per-process rate/concurrency limits. No key leaves
the guide disabled with an explanation; the simulator and MCP remain available.

The same panel includes Claude Code `.mcp.json` and Codex `~/.codex/config.toml` configuration,
MCP token creation/replacement/revocation, and Share current context. `/api/mcp/` uses official
MCP SDK 1.x Streamable HTTP, separate hashed 30-day project credentials and explicit 24-hour context
snapshots. Tools read board/component metadata, shared context and owned saved projects, create
projects for all six boards, and update owned private projects with timestamp conflict detection.
There are no publish/delete/account/shell/firmware tools. Agent output is saved; open its sandbox
link or My projects to run it. Unsaved work in an existing browser tab is not overwritten.

Regenerate `content/mcp-catalog.json` with `node scripts/export-mcp-catalog.mjs` after board,
layout, footprint or default-property changes. A registry equality test catches drift. ESP32/S3
footprints span both breadboards and need validation in world coordinates. MCP Host/Origin checks
are separate from CORS; custom deployment domains need `MCP_ALLOWED_HOSTS`/`CORS_ORIGINS` entries.

Verified in isolated Chromium/SQLite: English default, Indonesian switching with edited code retained
and executed, tutorial LED selection, shared selected cable context, MCP create → edit → saved
sandbox opening, real Worker LED brightness cycling 0 ↔ 0.792, and desktop/390 px layouts without
page-level horizontal overflow or browser application errors. SDK/provider transport is mocked in
tests; a live paid OpenRouter response and actual Claude Code/Codex CLI sessions still require the
operator's credentials/configuration. See `docs/ASSISTANT.md` for the complete setup.

### Crawler files — sitemap and robots (2026-09-12)
`frontend/vite-sitemap.js` emits `dist/sitemap.xml` during `vite build` for the deployed origin
`https://pcb.nevatal.id`, serves `/sitemap.xml` dynamically during development, and keeps
`frontend/public/sitemap.xml` synchronized; `frontend/public/robots.txt` is static. The URL list is
derived from `content/` and public routes: 61 URLs today — `/` (Landing Page), `/campaign`,
the 20 campaign levels in worlds.json order, `/tutorials` plus its 35 lessons, `/sandbox`,
`/showcase` and `/leaderboard`.

`/profile`, `/sandbox/:projectId` and `/showcase/:slug` are excluded and disallowed in robots.txt (`Disallow: /showcase/`) —
per-player or user-generated, with nothing enumerable from content. `/assets/` stays crawlable: this
is a client-rendered app, so blocking the bundle would render every route empty for a crawler.
Locked levels are listed on purpose — `campaign/gating.js` drives presentation only, so every
`/play/` URL is publicly reachable.

Still missing for search: `index.html` carries one hardcoded `<title>` and no description, so all 61
URLs share identical SERP text. Per-route titles/meta need either a prerender step or an SSR host;
do not paste a static `<link rel="canonical">` into `index.html`, which would declare every route
canonical to one URL.

### PRD completion — B / H1 / H2 (2026-09-12)
Authored the 11 missing quests, including Simon Says, the Uno→ESP32 voltage-divider challenge,
NeoPixels, HTTP and MQTT. All 14 references earn three stars. Headless actions now support serial,
HTTP and MQTT inputs alongside sensor controls.

`WorkspacePage` assembles the real canvas, engine, objectives, editors, controls, hints, reset/restart,
drafts, damage explanations/replacement and success/XP flow. Sidebar widths persist; mobile stacks
the panels. MCU switching resets Python/C++ editor state when the language changes.

Monaco and Blockly load from local npm assets. Text→blocks requires confirmation before replacing
manual code. The virtual phone renders sandboxed server HTML and bridges links/forms into virtual
HTTP requests; server scripts and external network requests are disabled. Reset invalidates responses.

Sandbox files validate all six boards, component geometry, terminal references, editor mode and size
before loading. Saved projects have independent drafts. The three most recently opened/saved projects have an
owner-checked offline cache; 401/403/404 never fall back to cached data. Explicit import/new confirmations protect
unsaved work. The gallery supports filters/pagination and public read-only previews with live controls.
Account claiming/login, cosmetics and leaderboard are connected to the existing backend.

Guest initialization is deduplicated. Progress handles the API's singular completion record, queues
mutations before sending, preserves operations added during a flush, and ignores stale identity
responses. Resource loading never exposes a previous project's data during route transitions.

Vite's shared preload helper must live outside the Monaco chunk. The build gate now rejects eager
Monaco/Blockly/phone imports in addition to enforcing the total payload budget.

### Device dragging and placement stability — G1 (2026-09-12)
Moves now resolve the actual release coordinates, including when a newer pointer move is still
waiting for its animation frame. Board snapping updates at hole boundaries within a half-pitch
cell and ranks nearby valid anchors by actual distance. Free-mounted device previews preserve
the grab offset and follow the pointer continuously, then snap to the grid on release.

Gestures belong to one pointer. Escape, window blur, pointer cancellation and lost capture clear
previews and queued frames without committing a move. Wheel/viewport hotkeys cannot shift the
breadboard during the drag. Select-mode wire drags retain the hole where the press began.
Twelve new adjacent regressions cover these cases; the full `make check` passes.

### Runtime — E2
The entry-point stub is gone. `engine/runtime/index.js` assembles the interpreter, Arduino API,
pin resolver, UART, scheduler, peripherals and virtual networking, with lifecycle/reset, diagnostics,
pin/read/serial batching, interrupt callbacks and snapshots.

The old handoff incorrectly described the libraries as built: their index imported missing files.
Adapters now exist for Servo, Wire, I2C LCD, NeoPixel, DHT, BME280, SSD1306, WiFi, WebServer,
PubSubClient and ESP32 APIs. These implement a teaching subset, not full upstream compatibility.
OLED has a 1024-byte page framebuffer and a simplified font.

Scheduler fixes pump network/timer events during VM sleeps, defer first execution until the initial
environment arrives, and handle restart generations. AVR/ESP32 formatting now rounds decimals once.
ESP input-only pins reject output/PWM. GPIO and DAC messages use the correct simulation units.
Runtime, pin, serial, network, Arduino and library modules now have direct tests.

### Pi model — C / E2
`engine/boards/raspberrypi.js` contains Pi 4/5 profiles and the 40-pin physical/BCM mapping.
MCU definitions are free-mounted; there is no ADC, DAC or built-in user LED.
`runtime/python.js` translates a deliberately restricted Python syntax into the cooperative VM.
`runtime/libraries/raspberrypi.js` implements the supported gpiozero and RPi.GPIO-style calls.
Original Python line numbers survive diagnostics. See `RASPBERRY_PI.md` for exact limits;
do not imply support for arbitrary imports, Python functions, Linux, networking or camera simulation.

### Simulation integration — F
`engine/headless.test.js` executes all 14 authored reference solutions through solver,
runtime and validator; every solution earns three stars. This is the regression net for future authored quests.

### Tutorial UI — H2 / H1
`features/tutorials/`: hub, detail lab, deterministic circuit presets, code variants and wiring guide.
`content/tutorials.json` is shared with the backend. `content/index.js` bundles/sorts lessons.
`App.jsx` lazy-loads tutorial routes; the campaign and shared header link to them.
The editor is an ordinary accessible textarea, not Monaco; source lines do not visually wrap.
The lab has serial input/output, a virtual HTTP GET form for the web lesson, and WiFi/MQTT status.
Step checkmarks last for the current page visit only; tutorial completion does not award XP.

### Backend — A
Public board discovery and tutorial list/detail endpoints are registered:
`/api/boards`, `/api/tutorials?board=&difficulty=&q=`, `/api/tutorials/{id}`.
Project create/update validates board ids, matching MCU, component type shapes, controller count,
Pi text-only editor mode and 200 KiB UTF-8 field limits. Partial updates validate merged state
before mutation. Save/publish/filter/fork round trips are tested for all six board ids.
Unknown showcase board filters are rejected. The frontend API client includes the new endpoints.

## 4. Remaining verification and optional work

The base product and Drone Builder D1–D3 implementation are complete as teaching subsets; the PRD's full nonfunctional browser/device matrix
has not been certified. Current browser checks use local Chromium. Safari, Firefox, Edge, real touch
hardware and throttled-network/frame-time measurements remain release verification work.

Search-engine metadata is one document deep: per-route `<title>`/description and canonical tags
remain unbuilt (see the sitemap entry in §3). The sitemap was verified through `vite preview`, not
against the live pcb.nevatal.id host.

Optional tutorial extensions: persistent lesson progress, lesson-to-lesson navigation, replacing the
lesson textarea with the shared full editor, and user-controlled rewiring. Tutorials still use prepared
circuits and do not grant campaign XP. Keep Pi's restricted syntax and schematic drawing explicit.

Educator Portal, Custom Component Creator, virtual oscilloscope, ESP32-S3 camera/AI levels,
and cloud compilation remain explicitly out of scope per CONTRACTS §13.

## 5. Ground rules

1. **No TypeScript.** Plain JS and JSDoc; no new type build step.
2. **Engine must run in plain Node.** No DOM, window or Worker in deterministic modules.
   Only `engine/sim/sim.worker.js` touches `self`. Realtime scheduling is injected; deterministic
   runtime/tests do not access wall time or schedule host timers.
3. **Code against the docs contracts.** Correct a wrong contract in the same change and record
   integration discoveries in `INTEGRATION_NOTES.md`.
4. **Every package ships adjacent tests.** Vitest for JS/JSX, pytest for backend.
5. **No cloud compilation or avr8js.** Firmware and the Pi subset run client-side on the in-house VM.
   Do not execute user code on the backend or CDN-load Monaco.
6. **Power is on at idle.** Run starts firmware and implies reset.
7. **Update this handoff after a completed chunk**, including verification and remaining work.

## 6. Commands and gotchas

```bash
make install     # dependencies and Python venv
make dev         # API :8000 and frontend :5173
make test        # vitest + pytest
make check       # eslint + vitest + build + payload budget + pytest
make up-lite     # Docker SQLite stack :8080
```

Targeted frontend: `cd frontend && npx vitest run src/path/to/file.test.js`.
Backend: `cd backend && .venv/bin/python -m pytest -q`.

- jsdom localStorage can be a bare object: use `installMemoryStorage()` from
  `src/test-utils/localStorage.js` in persistence tests.
- Component tests begin with `// @vitest-environment jsdom`, then
  `// @vitest-environment-options { "url": "http://localhost:5173" }`.
- Never add a `types { }` block inside nginx's server/location; it replaces inherited MIME types.
- `seeds.mcuOf(doc)` returns a component object; `place()`/`placeFree()` return id strings.
- SVG CSS stays inside `CanvasStyles.jsx` so exported PNGs retain styling.
- ESP32-S3 auxiliary tutorial parts belong on bb2 to avoid the MCU footprint.
- Tutorial wiring instructions must derive from `resolvePins` and the actual CircuitDoc, not a
  separately maintained diagram that can drift.
- Cable ends must use free holes on the same strip as component legs, not occupied leg holes.
  `tutorialCircuit` allocates these holes and tests reject duplicate/occupied cable plugs.
