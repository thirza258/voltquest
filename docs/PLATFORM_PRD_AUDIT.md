# Platform PRD audit (VQ-001) and data/API map (VQ-002)

**Snapshot: 2026-12-07, branch `feat/courses` with the uncommitted Label Studio track.** Line numbers
refer to that working tree and drift as code changes. This document answers PRD §18: every
requirement in PRD §§3–14 is classified against the repository with evidence. It is the starting
point for the backlog in PRD §17; it is not a completion report.

**Updated 2026-12-07 after Phase 1 steps 1–6** (catalogue registry, security foundation, migrations,
server-side course progress, learning paths and competencies, global search): the rows those steps changed were re-classified with new evidence, and
the summary below is recomputed from the tables. [Progress since the snapshot](#progress-since-the-snapshot)
lists what changed. Other rows still describe the original snapshot.

## Method

- The PRD's bullet requirements in §§3–14 were extracted by script and given stable IDs:
  `<section>-<subsection><n>`, for example `3.1-AC6` (§3.1, acceptance criterion 6). `R` marks
  requirements, `AC` acceptance criteria, `F` features; other subsections use their initials (`3.1-LPS`
  is "Learning path structure", `12-AA` is "Authentication and authorization"). There are **772**.
- Each requirement was checked against code, tests and docs. The classifications follow §18:

| Status | Rule used |
| --- | --- |
| Implemented and verified | Code location **and** a test that exercises it |
| Implemented, insufficiently tested | Code exists; no test meaningfully covers it |
| Implemented, incomplete | Partial implementation; the note says what is missing |
| Not implemented | Searched for and absent |
| Blocked by a dependency | Cannot be built before another missing capability (named in the note) |
| Not applicable | Does not apply to this architecture (reason given) |

- An existing feature that meets a requirement's intent with a different design counts. UI alone is
  never "verified". Example lists in the PRD (sample competencies, assessment types) are classified by
  whether the underlying model or type exists.
- Every cited path and line was checked to exist, and every cited test name was checked against its
  test file. The audit did not run the application; the full test gate was run separately the same
  day (1,953 frontend and 130 backend tests pass).

## Summary

| Status | Requirements |
| --- | --- |
| Implemented and verified | 296 |
| Implemented, insufficiently tested | 33 |
| Implemented, incomplete | 138 |
| Not implemented | 205 |
| Blocked by a dependency | 95 |
| Not applicable | 5 |
| **Total** | **772** |

| Section | Verified | Untested | Incomplete | Missing | Blocked | N/A |
| --- | --- | --- | --- | --- | --- | --- |
| §3.1 Unified Learning Path System | 39 | 0 | 4 | 2 | 0 | 0 |
| §3.2 Learner Profile and Progress System | 9 | 1 | 8 | 2 | 1 | 0 |
| §3.3 Global Search and Discovery | 18 | 1 | 0 | 1 | 0 | 0 |
| §3.4 Course Catalogue Consistency | 11 | 0 | 0 | 0 | 0 | 0 |
| §3.5 Platform Security and Reliability Foundation | 14 | 0 | 2 | 0 | 0 | 0 |
| §4.1 Unified Assessment Engine | 15 | 0 | 10 | 9 | 0 | 0 |
| §4.2 Mastery and Competency Scoring | 4 | 0 | 4 | 5 | 2 | 0 |
| §4.3 Engineering Challenge System | 16 | 0 | 5 | 0 | 1 | 0 |
| §4.4 Capstone Project Framework | 2 | 0 | 10 | 12 | 3 | 0 |
| §5.1 Hardware Integration Framework | 0 | 0 | 0 | 21 | 8 | 0 |
| §5.2 Electronics Simulator Improvements | 10 | 4 | 1 | 5 | 0 | 0 |
| §5.3 Networking Simulator Improvements | 17 | 2 | 2 | 1 | 0 | 0 |
| §5.4 MATLAB-Style Computing Environment | 12 | 0 | 5 | 1 | 0 | 0 |
| §5.5 Drone and Robotics Simulator | 8 | 1 | 5 | 1 | 0 | 0 |
| §5.6 Cybersecurity Learning Environment | 10 | 2 | 2 | 5 | 0 | 0 |
| §5.7 HPC and Computer Architecture Improvements | 9 | 1 | 3 | 0 | 0 | 0 |
| §6.1 Role and Permission System | 0 | 0 | 1 | 5 | 4 | 0 |
| §6.2 Classroom Management | 0 | 0 | 0 | 6 | 6 | 0 |
| §6.3 Assignment Management | 0 | 0 | 0 | 17 | 3 | 0 |
| §6.4 Educator Analytics | 0 | 0 | 0 | 0 | 11 | 0 |
| §7.1 AI Assistant Architecture | 3 | 0 | 4 | 2 | 0 | 0 |
| §7.2 Context-Aware Tutoring | 4 | 3 | 3 | 3 | 1 | 0 |
| §7.3 AI Debugging Assistant | 3 | 4 | 4 | 3 | 0 | 0 |
| §7.4 AI Project Reviewer | 0 | 0 | 0 | 8 | 0 | 0 |
| §7.5 AI Knowledge Retrieval | 0 | 0 | 3 | 7 | 1 | 0 |
| §7.6 AI Governance and Cost Management | 4 | 2 | 2 | 7 | 1 | 0 |
| §8.1 Community Production Readiness | 2 | 0 | 5 | 10 | 5 | 0 |
| §8.2 Engineering Project Portfolio | 7 | 0 | 4 | 10 | 2 | 0 |
| §8.3 Collaboration | 0 | 0 | 1 | 4 | 2 | 0 |
| §9.1 Offline Learning | 2 | 0 | 6 | 2 | 0 | 0 |
| §9.2 Localization | 5 | 0 | 2 | 0 | 0 | 0 |
| §9.3 Accessibility | 3 | 3 | 3 | 0 | 0 | 0 |
| §9.4 Notifications | 0 | 0 | 0 | 3 | 4 | 0 |
| §9.5 Data Portability | 2 | 0 | 0 | 2 | 1 | 0 |
| §9.6 Platform Analytics | 0 | 0 | 0 | 7 | 0 | 0 |
| §10 Certificate and Achievement Improvements | 6 | 0 | 4 | 3 | 4 | 0 |
| §11.1 Architecture Preservation | 2 | 2 | 2 | 0 | 0 | 0 |
| §11.2 Backend Architecture | 4 | 0 | 5 | 4 | 0 | 0 |
| §11.3 Database Requirements | 4 | 0 | 6 | 9 | 4 | 0 |
| §11.4 API Requirements | 3 | 1 | 5 | 0 | 0 | 0 |
| §11.5 Background Processing | 1 | 0 | 0 | 3 | 4 | 0 |
| §11.6 Observability | 1 | 0 | 1 | 5 | 1 | 0 |
| §12 Security Requirements | 11 | 0 | 5 | 4 | 1 | 5 |
| §13.1 Unified Navigation | 1 | 2 | 3 | 2 | 2 | 0 |
| §13.2 Dashboard | 0 | 0 | 0 | 4 | 3 | 0 |
| §13.3 Learning Experience | 7 | 0 | 2 | 0 | 0 | 0 |
| §13.4 Simulator Experience | 7 | 0 | 0 | 0 | 0 | 0 |
| §13.5 Responsive Design | 0 | 4 | 0 | 0 | 0 | 0 |
| §14.1 Unit Testing | 6 | 0 | 0 | 0 | 2 | 0 |
| §14.2 Integration Testing | 2 | 0 | 3 | 1 | 3 | 0 |
| §14.3 End-to-End Testing | 0 | 0 | 0 | 5 | 13 | 0 |
| §14.4 Regression Testing | 8 | 0 | 0 | 0 | 0 | 0 |
| §14.5 Performance Testing | 1 | 0 | 1 | 3 | 2 | 0 |
| §14.6 Accessibility Testing | 3 | 0 | 2 | 1 | 0 | 0 |

## Findings that shape the plan

**Security and integrity (fix first; PRD §3.5 and §12 say security is mandatory in every phase):**

1. **Known default JWT secret.** `docker-compose.yml:25`, `docker-compose.lite.yml:10` and `.env.example`
   default `JWT_SECRET` to `dev-secret-change-me`. `Settings.warn_insecure` (`backend/app/core/config.py`)
   warns only when the secret is empty, so a deployment that never sets it signs tokens with a public
   string and anyone can forge a token for any player. Tokens last 30 days and cannot be revoked.
   *Addressed:* `jwt_secret_problem` flags missing, published and short secrets; `APP_ENV=production`
   refuses to start with one; tokens carry a revocable `ver`. The compose default is unchanged so
   local `docker compose up` keeps working, and it warns at startup.
2. **Campaign completion trusts the client.** `complete_level` (`backend/app/services/progress.py:63`)
   awards XP and stars for whatever `objectives_passed` and `stars` the browser reports. Validation runs
   in the browser (`frontend/src/engine/validator/`).
3. **Answers are public by design.** Exam answer keys ship in the bundle and in `GET /api/courses`; level
   reference solutions come from `/api/quests`. `docs/CERTIFICATES.md` already states certificates are
   unproctored self-study completions, but PRD 4.1-AC2 ("answers not exposed before submission") is
   unmet everywhere.
4. **SQLite does not enforce foreign keys.** Nothing enables `PRAGMA foreign_keys`
   (`backend/app/db/session.py`), so declared cascades do not run on the default and `up-lite` stacks.
   *Addressed:* every SQLite connection runs `PRAGMA foreign_keys=ON` (`test_migrations.py`).
5. **Rate limits are per process.** Community and assistant limits are in-memory
   (`backend/app/services/community.py:39`, `assistant.py:99`) while the Docker image runs two workers.
   Login, guest creation and certificate issuance have no limit.
   *Addressed:* `services/rate_limits.py` counts in the database for every worker and covers all of them.
6. **Assistant fallback is undisclosed.** When the configured OpenRouter account reports exhausted credit,
   `backend/app/services/assistant.py:158` retries up to nine randomly ordered free models with the same
   learner snapshot. The panel disclosure and `docs/ASSISTANT.md` name only the configured provider, and
   no test covers the fallback.

**Foundations the P0 backlog needs:**

7. **No migrations.** The schema comes from `Base.metadata.create_all()` (`backend/app/db/session.py:35`),
   which never alters existing tables. Every new column (roles, certificate status) needs a migration
   tool first.
   *Addressed:* Alembic, with an idempotent baseline that adopts existing databases (`test_migrations.py`).
8. **Course progress is browser-only.** `vq.courses.v1` and `vq.learning.v1` (`frontend/src/features/courses/progress.js`,
   `learningRewards.js`) hold reads, exam scores and rewards for all 329 courses. Only campaign levels
   have a server table. Progress therefore does not survive a new browser, and nothing server-side can
   enforce prerequisites.
   *Addressed for course progress:* `course_progress` and `course_exam_attempts`, `/api/course-progress`,
   and a one-time browser import. Learning rewards (`vq.learning.v1`) remain browser-local.
9. **No learning-path or competency model.** Track metadata lives in several hand-maintained places:
   `coursesDirectory.js` (22 cards with typed counts such as "32+ Courses"), each track page's config,
   the `tracks` list in `content/courses.json`, `learningMap.js`, the backend `CATALOGUES` tuple,
   `vite-sitemap.js` and `SeoManager.jsx`. Course `prerequisites` are advisory links.
10. **The catalogue has drifted.** `docs/API.md:100` says 150 certificate courses (there are 329),
    `README.md:41` says 34 courses, and `CoursesPage.jsx:49` tells learners that these exams do not give a
    certificate, although they do.
    *Addressed:* `content/course-catalog.json` is the single registry; counts are computed and
    `frontend/courseCatalog.test.js` fails on drift.
11. **No roles.** `Player` (`backend/app/db/models.py:34`) has no role, so moderation, educator, classroom
    and admin features are blocked. Ownership checks for projects, threads and certificates exist and
    are tested.
12. **No unified search, notifications, portfolio, analytics, offline mode or AI usage tracking.**
    Community and showcase each have their own search; showcase lists only public projects.
    *(Global search was added in Phase 1 step 6; the rest of this finding stands.)*

**Strong existing ground:** server-graded, versioned, immutable certificates
(`backend/app/services/certificates.py`); deterministic simulators with documented limits (circuit DC
solver, Arduino VM, network, MATLAB, HPC, AVR, labeling); campaign validators with progressive hints;
English/Indonesian interface localization; ownership-checked projects, showcase and community.

## VQ-002: data model and API map

Endpoint shapes are specified in [API.md](API.md) and integration contracts in [CONTRACTS.md](CONTRACTS.md);
this section maps them to the PRD domains and lists the gaps.

| PRD domain (§11.2) | Server tables (`backend/app/db/models.py`) | API (`/api`) | Browser-only state | Gap |
| --- | --- | --- | --- | --- |
| Identity and permissions | `players` (guest or claimed, `xp`, `settings`); `agent_access` (MCP token hash, expiry) | `players/guest`, `players/me`, `players/claim`, `auth/login`, `assistant/mcp/*` | `vq.player` (token) | Roles, token revocation, audit log |
| Course catalogue | none (JSON in `content/`) | `courses` (44 core only), `tutorials`, `boards`, `quests` | per-track JSON bundled into the app | One registry; validation across all catalogues |
| Learning paths, competencies | none | none | `learningMap.js` connections only | Everything |
| Progress tracking | `progress` (campaign levels only) | `progress`, `progress/{id}/attempt`, `progress/{id}/complete` | `vq.courses.v1`, `vq.learning.v1`, per-track notebooks (`vq.<track>.v1.*`) | Course/lesson/path progress on the server |
| Assessments | `course_certificates` stores the score of a passing exam | `certificates` (grades five answers) | exam attempts in `vq.courses.v1` | Attempt history, question pools, other types |
| Projects and portfolios | `projects` (circuit sandbox, public share slug, forks) | `projects`, `showcase` | `vq.project-cache.*`, `vq.draft.*`, bench notebooks | Portfolio fields, non-circuit projects, versions |
| Community | `discussion_threads`, `discussion_posts` (soft delete) | `community/*` | none | Reports, blocking, moderation, mentions |
| Certificates | `course_certificates` (unique per player/course/version, PDF + SHA-256) | `certificates`, `certificates/{id}`, `certificates/{id}/pdf` | none | Status, revocation, verification history |
| AI services | none | `assistant/status`, `assistant/chat`, MCP | none | Usage records, prompt versions |
| Classrooms, notifications, analytics | none | none | none | Everything |
| Simulator integrations | none | `exports/bom` | all simulator state | Hardware companion (not started) |

Constraints today: UUID string keys; unique constraints on `(player_id, level_id)` and
`(player_id, course_id, course_version)`; indexes on certificate player, thread author/category/activity
and project slug, but none on `projects.owner_id` or `projects.is_public`. Services own all database
access; `backend/tests/test_architecture.py` forbids HTTP adapters from querying or mutating it.

## Phase 1 plan (P0)

Order is by dependency. Each step ships with tests and documentation and keeps existing routes working.

1. **Catalogue registry and validation (VQ-008).** One track registry that the course directory, backend
   certificates, sitemap and SEO read; a cross-catalogue test for unique ids, resolving links and
   prerequisites, and computed counts; correct the stale counts above.
2. **Security foundation (part of §3.5).** Flag the default and short JWT secrets; enforce SQLite foreign
   keys; shared limits on login, guest creation and certificate issuance.
3. **Migration foundation.** Alembic with a baseline that is applied to empty databases and *stamped* onto
   existing `create_all` databases, tested both ways.
4. **Server-side course progress (VQ-005).** Lesson reads and exam results stored per player, idempotent,
   merged from existing `vq.courses.v1` data without losing it, and verified on the server.
5. **Learning paths and competencies (VQ-003, VQ-004, VQ-006, VQ-007).** Content-defined paths and
   competencies over existing courses, enrollment, server-side prerequisite checks inside a path, and a
   `/paths` UI. The original course routes stay open.
6. **Global search (VQ-009)** over public content, paths, tutorials, public projects and threads.

The PRD's later phases (assessment engine, challenges, capstones, hardware, educator, AI, community,
portfolio) are not started.

## Progress since the snapshot

| Step | State | Evidence |
| --- | --- | --- |
| 1. Catalogue registry (VQ-008) | Done | `content/course-catalog.json`, `frontend/courseCatalog.js`, `backend/app/services/catalog.py`, generated `docs/CATALOG.md`; `frontend/courseCatalog.test.js` |
| 2. Security foundation | Done, except a sign-out-everywhere button in the interface; PostgreSQL checked by `make check-postgres` | `services/rate_limits.py`, `services/audit.py`, `core/request_context.py`, `core/logging.py`, token `ver`, secret checks, `app/db/backup.py`; `tests/test_security_foundation.py`, `tests/test_backup.py` |
| 3. Migrations | Done | `backend/app/db/migrations` (0001 baseline, 0002 security, 0003 course progress, 0004 path enrollments), `app/db/migrate.py`; `tests/test_migrations.py` |
| 4. Server-side course progress (VQ-005) | Done | `services/course_progress.py`, `/api/course-progress`, `features/courses/progressSync.js`; `tests/test_course_progress.py`, `progressSync.test.js` |
| 5. Learning paths and competencies (VQ-003, VQ-004, VQ-006, VQ-007) | Done. Competencies have three states (not started, in progress, mastered), not §4.2's five; course pages stay open, so the server enforces path credit and its order rather than course access | `content/paths.json` (8 paths, 28 competencies), `services/paths.py`, `/api/paths`, `/api/competencies`, `features/paths/`; `tests/test_paths.py`, `features/paths/paths.test.jsx` |
| 6. Global search (VQ-009) | Done, except documentation search (3.3-R6) and an automated browser test for mobile and desktop (3.3-AC4, checked by hand) | `services/search.py`, `domain/search.py`, `/api/search`, `/api/search/suggest`, `features/search/`, `/search`; `tests/test_search.py`, `features/search/search.test.jsx`, `make check-postgres` (case 6) |

Re-classified rows: 3.1-AC5; 3.2-R5, R6, PT1, PT2, PT3, AC1; every §3.4 row; every §3.5 row; 4.1-AC13;
6.1-AC4; 6.2-R6; 6.3-AC6; 6.4-R2, R3; 8.1-AR1, AC4, AC6; 9.1-R4; 9.5-R1; 9.6-R1; 11.3-R21; 11.4-R6;
11.5-R8; 11.6-R2; 12-AA5, DS4, ST6. Totals moved from 211 to 237 verified, 169 to 153 incomplete,
235 to 226 not implemented and 119 to 118 blocked.

Step 5 re-classified: 3.1-R1–R11, LPS1, LPS3, LPS6, LPS7, CF1–CF20, AC1–AC4, AC6, AC7; 3.2-R4, R10, PT4,
PT5, AC2, AC5; 3.3-R2; 3.4-R6; 4.2-R1–R7, R9, R10, AC1, AC2, AC5. Totals moved from 237 to 278 verified,
33 to 32 insufficiently tested, 153 to 148 incomplete, 226 to 208 not implemented and 118 to 101
blocked. 3.1-AC6 stays incomplete on purpose: the server computes module locks and gives path credit
only in order, but course pages, exams and certificates are not gated (3.1-AC7).

Step 6 re-classified: every §3.3 row except 3.3-R6 (documentation is still not indexed); 11.5-R5;
14.5-R3 (note only). Totals moved from 278 to 296 verified, 32 to 33 insufficiently tested (3.3-AC4,
checked by hand in a browser), 148 to 138 incomplete, 208 to 205 not implemented and 101 to 95 blocked.
3.3-R7 counts the 28 competencies as the searchable engineering topics.

Languages (2026-12-14, not a PRD step): six locales with language URLs (CONTRACTS §38). Re-described,
same status: 9.2-R2, 9.2-R4, 9.2-R5. Totals unchanged. Spanish, Japanese, Russian and Simplified Chinese
are not PRD requirements; they are machine translations, held only to the code-damage, placeholder and
key-set checks in `i18n.test.jsx`, plus a context review of the short interface labels.

## Requirement classifications

### §3.1 Unified Learning Path System

| ID | Requirement | Status | Evidence | Note |
| --- | --- | --- | --- | --- |
| 3.1-R1 | Path title and description. | Implemented and verified | content/paths.json; backend/app/services/paths.py validate; backend/tests/test_paths.py::test_shipped_paths_and_competencies_are_valid | Eight paths; title, summary and introduction are required by validation and shown on /paths. |
| 3.1-R2 | Category and difficulty. | Implemented and verified | backend/app/services/paths.py _summary; backend/tests/test_paths.py::test_paths_are_listed_with_computed_estimates | Category is authored; the difficulty range is computed from the required courses. |
| 3.1-R3 | Learning objectives. | Implemented and verified | content/paths.json objectives; backend/tests/test_paths.py::test_validation_rejects_broken_paths | Every path needs a non-empty objectives list; shown on /paths/:id. |
| 3.1-R4 | Estimated completion time. | Implemented and verified | backend/app/services/paths.py _summary; backend/tests/test_paths.py::test_paths_are_listed_with_computed_estimates | Estimated time is the sum of the required courses' authored minutes; optional modules counted apart. |
| 3.1-R5 | Required prerequisites. | Implemented, incomplete | backend/app/services/paths.py _validate_module; backend/tests/test_paths.py::test_validation_rejects_broken_paths; backend/tests/test_paths.py::test_server_passes_unlock_modules_in_order_and_out_of_order_passes_wait | Modules declare required earlier modules, and every course prerequisite must sit in the module or one it requires. No path-to-path prerequisites: every path starts from its own first module. |
| 3.1-R6 | Associated courses. | Implemented and verified | content/paths.json modules[].courses; backend/tests/test_paths.py::test_shipped_paths_and_competencies_are_valid; backend/tests/test_paths.py::test_paths_are_listed_with_computed_estimates | Modules list catalogue courses; unknown or repeated courses fail validation. A course can belong to several paths. |
| 3.1-R7 | Required projects. | Not implemented | content/paths.json capstone modules | Each path ends in a required capstone module, but capstones are exam courses; required projects need project submissions (4.4). |
| 3.1-R8 | Required assessments. | Implemented and verified | backend/app/services/paths.py _validate_paths; backend/tests/test_paths.py::test_completing_a_path_and_verifying_it | Every course in a path must have a gradable exam; the path completes only when the required exams are passed. |
| 3.1-R9 | Completion criteria. | Implemented and verified | docs/CONTRACTS.md §35; backend/tests/test_paths.py::test_completing_a_path_and_verifying_it | Complete = every required module completed; verified = every required pass graded on the server. |
| 3.1-R10 | Recommended next steps. | Implemented and verified | content/paths.json nextSteps; backend/tests/test_paths.py::test_paths_are_listed_with_computed_estimates | nextSteps must name other paths; shown as recommended next paths. |
| 3.1-R11 | Learning-path version. | Implemented and verified | content/paths.json version; backend/app/db/models.py PathEnrollment; backend/tests/test_paths.py::test_enrollment_is_idempotent_listed_and_audited_once | Each path has a version; enrollment records the version enrolled in. Status is always computed against the current definition. |
| 3.1-LPS1 | Introduction. | Implemented and verified | content/paths.json introduction; backend/tests/test_paths.py::test_validation_rejects_broken_paths | Required introduction per path, shown on the path page. |
| 3.1-LPS2 | Prerequisite assessment. | Not implemented | - | No placement/pre-test. Searched prerequisite assessment, placement, pretest in frontend/backend. |
| 3.1-LPS3 | Sequential or optional modules. | Implemented and verified | backend/app/services/paths.py _module_statuses; backend/tests/test_paths.py::test_server_passes_unlock_modules_in_order_and_out_of_order_passes_wait; backend/tests/test_paths.py::test_completing_a_path_and_verifying_it | Modules are required or optional and unlock in order; optional modules never block completion. |
| 3.1-LPS4 | Practical exercises. | Implemented and verified | frontend/src/features/courses/content.test.js:43; frontend/src/features/courses/content.test.js::$id curriculum > has substantive lessons, distinct assessment questions, valid preparation and a working lab target | Per-course labs/steps/challenges within tracks; networking labs also tested (networkingContent.test.js). |
| 3.1-LPS5 | Knowledge assessments. | Implemented and verified | frontend/src/features/courses/content.js:10; frontend/src/features/courses/content.test.js::$id curriculum > grades complete, failed and incomplete attempts at the 80% boundary | Practice + exams per course; server grading in certificates.py:99. |
| 3.1-LPS6 | Final capstone project. | Implemented, incomplete | content/paths.json; backend/tests/test_paths.py::test_shipped_paths_and_competencies_are_valid | Every path ends in a required capstone module (tested); capstones are exam courses, not evaluated projects (4.4). |
| 3.1-LPS7 | Completion summary. | Implemented, incomplete | frontend/src/features/paths/PathPage.jsx; frontend/src/features/paths/paths.test.jsx::/paths/:pathId > shows server status per module and course, with open course links | The path page states completion, verification and per-module counts; no separate completion report. |
| 3.1-CF1 | Network fundamentals. | Implemented and verified | content/paths.json network-fundamentals; backend/tests/test_paths.py::test_shipped_paths_and_competencies_are_valid | Competency in content/paths.json over the listed courses; mastered when each course exam is passed at the threshold and graded on the server. |
| 3.1-CF2 | IP addressing. | Implemented and verified | content/paths.json ip-addressing; backend/tests/test_paths.py::test_shipped_paths_and_competencies_are_valid | Competency in content/paths.json over the listed courses; mastered when each course exam is passed at the threshold and graded on the server. |
| 3.1-CF3 | Subnetting. | Implemented and verified | content/paths.json subnetting; backend/tests/test_paths.py::test_shipped_paths_and_competencies_are_valid; backend/tests/test_paths.py::test_competency_mastery_uses_server_graded_scores | Competency in content/paths.json over the listed courses; mastered when each course exam is passed at the threshold and graded on the server. |
| 3.1-CF4 | Routing. | Implemented and verified | content/paths.json routing; backend/tests/test_paths.py::test_shipped_paths_and_competencies_are_valid; backend/tests/test_paths.py::test_completing_a_path_and_verifying_it | Competency in content/paths.json over the listed courses; mastered when each course exam is passed at the threshold and graded on the server. |
| 3.1-CF5 | Switching. | Implemented and verified | content/paths.json switching; backend/tests/test_paths.py::test_shipped_paths_and_competencies_are_valid | Competency in content/paths.json over the listed courses; mastered when each course exam is passed at the threshold and graded on the server. |
| 3.1-CF6 | Network security. | Implemented and verified | content/paths.json network-security; backend/tests/test_paths.py::test_shipped_paths_and_competencies_are_valid | Competency in content/paths.json over the listed courses; mastered when each course exam is passed at the threshold and graded on the server. |
| 3.1-CF7 | Troubleshooting. | Implemented and verified | content/paths.json network-troubleshooting; backend/tests/test_paths.py::test_shipped_paths_and_competencies_are_valid | Competency in content/paths.json over the listed courses; mastered when each course exam is passed at the threshold and graded on the server. |
| 3.1-CF8 | C programming. | Implemented and verified | content/paths.json c-programming; backend/tests/test_paths.py::test_shipped_paths_and_competencies_are_valid | Competency in content/paths.json over the listed courses; mastered when each course exam is passed at the threshold and graded on the server. |
| 3.1-CF9 | Microcontroller architecture. | Implemented and verified | content/paths.json microcontroller-architecture; backend/tests/test_paths.py::test_shipped_paths_and_competencies_are_valid | Competency in content/paths.json over the listed courses; mastered when each course exam is passed at the threshold and graded on the server. |
| 3.1-CF10 | GPIO. | Implemented and verified | content/paths.json gpio; backend/tests/test_paths.py::test_shipped_paths_and_competencies_are_valid | Competency in content/paths.json over the listed courses; mastered when each course exam is passed at the threshold and graded on the server. |
| 3.1-CF11 | Sensors and actuators. | Implemented and verified | content/paths.json sensors-actuators; backend/tests/test_paths.py::test_shipped_paths_and_competencies_are_valid | Competency in content/paths.json over the listed courses; mastered when each course exam is passed at the threshold and graded on the server. |
| 3.1-CF12 | Serial communication. | Implemented and verified | content/paths.json serial-communication; backend/tests/test_paths.py::test_shipped_paths_and_competencies_are_valid | Competency in content/paths.json over the listed courses; mastered when each course exam is passed at the threshold and graded on the server. |
| 3.1-CF13 | Embedded debugging. | Implemented and verified | content/paths.json embedded-debugging; backend/tests/test_paths.py::test_shipped_paths_and_competencies_are_valid | Competency in content/paths.json over the listed courses; mastered when each course exam is passed at the threshold and graded on the server. |
| 3.1-CF14 | Description. | Implemented and verified | content/paths.json competencies[].description; backend/tests/test_paths.py::test_validation_rejects_broken_paths | Required by validation; returned by /api/competencies. |
| 3.1-CF15 | Difficulty level. | Implemented and verified | content/paths.json competencies[].difficulty; backend/tests/test_paths.py::test_validation_rejects_broken_paths | Fundamental, Intermediate or Advanced, validated. |
| 3.1-CF16 | Related courses. | Implemented and verified | content/paths.json competencies[].courses; backend/tests/test_paths.py::test_validation_rejects_broken_paths | Catalogue courses with gradable exams, validated. |
| 3.1-CF17 | Required skills. | Implemented and verified | content/paths.json competencies[].requiredSkills; backend/tests/test_paths.py::test_validation_rejects_broken_paths | Other competencies, no cycles; advice on what to study first, does not gate mastery. |
| 3.1-CF18 | Assessment criteria. | Implemented and verified | content/paths.json competencies[].assessmentCriteria; backend/tests/test_paths.py::test_validation_rejects_broken_paths | Required text, shown with the evidence; the computed rule is in CONTRACTS §35. |
| 3.1-CF19 | Mastery threshold. | Implemented and verified | content/paths.json competencies[].masteryThreshold; backend/tests/test_paths.py::test_mastery_uses_each_competency_threshold_not_the_pass_mark | Per-competency threshold (1-100) applied to server-graded best scores. |
| 3.1-CF20 | Evidence of achievement. | Implemented and verified | backend/app/services/paths.py _competency_status; backend/tests/test_paths.py::test_a_self_reported_pass_unlocks_but_never_verifies_or_masters | Each competency reports per-course evidence: server-graded best, self-reported best and whether the threshold is met. |
| 3.1-AC1 | Learners can browse available learning paths. | Implemented and verified | frontend/src/features/paths/PathsPage.jsx; frontend/src/features/paths/paths.test.jsx::/paths > lists every path with its computed estimate and the learner’s own paths | /paths lists every path; /paths/:id shows modules, competencies and next steps. |
| 3.1-AC2 | Each path displays prerequisites and expected outcomes. | Implemented and verified | frontend/src/features/paths/PathPage.jsx; frontend/src/features/paths/paths.test.jsx::/paths/:pathId > explains that a locked module keeps its courses open | Objectives, module order ('Unlocks after') and course prerequisites are shown per path. |
| 3.1-AC3 | Courses can be associated with multiple competencies. | Implemented and verified | content/paths.json; backend/tests/test_paths.py::test_competency_mastery_uses_server_graded_scores | net-addressing serves both ip-addressing and subnetting; the test shows one pass affecting both. |
| 3.1-AC4 | Learners can identify completed, available, and locked modules. | Implemented and verified | backend/app/services/paths.py _module_statuses; backend/tests/test_paths.py::test_server_passes_unlock_modules_in_order_and_out_of_order_passes_wait; frontend/src/features/paths/paths.test.jsx::/paths/:pathId > shows server status per module and course, with open course links; frontend/src/features/paths/paths.test.jsx::/paths/:pathId > explains that a locked module keeps its courses open | Completed, available and locked computed on the server and shown per module. |
| 3.1-AC5 | Progress persists across sessions. | Implemented and verified | backend/app/services/course_progress.py; frontend/src/features/courses/progressSync.js; backend/tests/test_course_progress.py::test_progress_follows_a_claimed_account_to_another_device | Course reads and server-graded exam results are stored per player and merged into the browser copy (progressSync.js). |
| 3.1-AC6 | Prerequisite rules are enforced server-side. | Implemented, incomplete | backend/app/services/paths.py; backend/tests/test_paths.py::test_server_passes_unlock_modules_in_order_and_out_of_order_passes_wait | The server computes module locks and gives path credit only in order; a client cannot change it. Course pages, exams and certificates are deliberately not gated (3.1-AC7), so course prerequisites stay advisory. |
| 3.1-AC7 | Existing courses remain accessible through the original catalogue. | Implemented and verified | frontend/courseCatalog.test.js::routes every hub and course page in the app; backend/tests/test_courses.py::test_programming_track_examples_and_existing_courses_are_public | Re-verified after learning paths: paths add no gate to any course route (CONTRACTS §35). |

### §3.2 Learner Profile and Progress System

| ID | Requirement | Status | Evidence | Note |
| --- | --- | --- | --- | --- |
| 3.2-R1 | Display name and avatar. | Implemented, incomplete | backend/app/db/models.py:40; backend/tests/test_players_auth.py::test_patch_me_rejects_locked_cosmetics | Display name stored and tested; no avatar field anywhere (Player model, ProfilePage). |
| 3.2-R2 | Learning interests. | Not implemented | - | No learning-interests field. Searched interests in models.py, schemas/players.py, ProfilePage.jsx. |
| 3.2-R3 | Skill level. | Not implemented | backend/app/db/models.py:43 | Searched skill/level in Player model, schemas, ProfilePage: only campaign XP level and local learning level exist. |
| 3.2-R4 | Enrolled learning paths. | Implemented and verified | /api/paths/mine; frontend/src/features/paths/MyLearning.jsx; backend/tests/test_paths.py::test_enrollment_is_idempotent_listed_and_audited_once; backend/tests/test_paths.py::test_a_racing_second_enrollment_returns_the_first | Enrollment per player (path_enrollments), idempotent even when two requests race; followed paths shown on /paths and /profile. |
| 3.2-R5 | Completed courses. | Implemented, incomplete | backend/app/services/course_progress.py; backend/tests/test_course_progress.py::test_exam_attempts_are_graded_on_the_server | Passes (server-graded best >= 80%) are stored per player; not yet shown on /profile. |
| 3.2-R6 | Assessment results. | Implemented, incomplete | backend/app/db/models.py CourseExamAttempt; backend/tests/test_course_progress.py::test_exam_attempts_are_graded_on_the_server | Every exam attempt is graded and stored on the server; not yet shown on /profile. |
| 3.2-R7 | Projects. | Implemented, incomplete | backend/app/services/projects.py:44; backend/tests/test_projects_showcase.py::test_project_crud | Exists in sandbox gallery (server-owned, tested); not surfaced on /profile beyond stats.projects count. |
| 3.2-R8 | Certificates. | Implemented, incomplete | backend/app/services/certificates.py:80; backend/tests/test_certificates.py::test_duplicate_issue_is_immutable_and_mine_is_owned | Exists on /certificates 'My certificates' (account-owned, tested); not surfaced on /profile. |
| 3.2-R9 | Learning activity. | Implemented, incomplete | frontend/src/features/courses/learningRewards.js:3; frontend/src/features/courses/learningRewards.test.js::deduplicates same-day study and continues on the next day | Activity/streaks are browser-local vq.learning.v1; not on profile or account. |
| 3.2-R10 | Competency progress. | Implemented and verified | /api/competencies/mine; frontend/src/features/paths/MyLearning.jsx; backend/tests/test_paths.py::test_competency_mastery_uses_server_graded_scores | Competency states per player, shown on /profile and on each path page. |
| 3.2-PT1 | Lesson. | Implemented and verified | backend/app/services/course_progress.py set_reads; backend/tests/test_course_progress.py::test_reads_are_stored_in_lesson_order_and_can_be_unmarked | Lesson reads stored per player and course version. |
| 3.2-PT2 | Course section. | Implemented, incomplete | backend/app/services/course_progress.py set_reads | Sections and lessons are the same unit ('read' list), now stored on the server; no grouping level. |
| 3.2-PT3 | Course. | Implemented and verified | backend/app/services/course_progress.py payload; backend/tests/test_course_progress.py::test_exam_attempts_are_graded_on_the_server | Course pass = server-graded best >= 80%; imported browser scores are kept apart as self-reported. |
| 3.2-PT4 | Learning path. | Implemented and verified | backend/app/services/paths.py path_progress; backend/tests/test_paths.py::test_server_passes_unlock_modules_in_order_and_out_of_order_passes_wait; backend/tests/test_paths.py::test_completing_a_path_and_verifying_it | Path progress: module status, passed and verified counts, next course. |
| 3.2-PT5 | Competency. | Implemented and verified | backend/app/services/paths.py competency_progress; backend/tests/test_paths.py::test_competency_mastery_uses_server_graded_scores | not_started, in_progress or mastered, with evidence. |
| 3.2-PT6 | Project. | Blocked by a dependency | backend/app/db/models.py:84 | Projects have no completion state; depends on capstone/project framework (4.4). |
| 3.2-AC1 | Progress survives logout and login. | Implemented and verified | backend/app/services/course_progress.py; backend/tests/test_course_progress.py::test_progress_follows_a_claimed_account_to_another_device | Campaign and course progress follow the account. Learning rewards (vq.learning.v1) stay browser-local. |
| 3.2-AC2 | Progress is consistent between course pages and dashboards. | Implemented, incomplete | frontend/src/features/courses/progress.js; frontend/src/features/paths/PathPage.jsx | Course pages and hubs share progress.js; /paths and /profile read path and competency status from the server. An exam taken offline appears on the course page before it reaches the path page, and an account claimed before server progress existed keeps browser-only passes that paths do not count until retaken. |
| 3.2-AC3 | Repeated submissions do not create duplicate completion records. | Implemented and verified | backend/app/db/models.py:130; backend/tests/test_certificates.py::test_duplicate_issue_is_immutable_and_mine_is_owned | Also uq_progress_player_level models.py:66 and courses.test.jsx 'does not count duplicate submits'. |
| 3.2-AC4 | Learners can resume incomplete lessons. | Implemented, insufficiently tested | frontend/src/features/courses/ReadingTrack.jsx:28 | 'Continue' link to first unpassed course and persisted read checks; no test of resume; lab steps not persisted. |
| 3.2-AC5 | Progress calculations are deterministic and tested. | Implemented and verified | frontend/src/features/courses/progress.js:9; frontend/src/features/courses/learningRewards.test.js::awards new reads and exams once, preserves prior progress and does not farm toggles; backend/tests/test_paths.py::test_completing_a_path_and_verifying_it; backend/tests/test_paths.py::test_competency_mastery_uses_server_graded_scores | Path and competency calculations are documented (CONTRACTS §35) and tested. |

### §3.3 Global Search and Discovery

| ID | Requirement | Status | Evidence | Note |
| --- | --- | --- | --- | --- |
| 3.3-R1 | Courses. | Implemented and verified | backend/app/services/search.py _course_docs; backend/tests/test_search.py::test_every_content_result_opens_a_real_page; backend/tests/test_search.py::test_relevance_finds_the_obvious_result_first | All 329 catalogue courses are indexed (title, summary, track, lesson titles, outcomes, lesson text) in /api/search and /search. |
| 3.3-R2 | Learning paths. | Implemented and verified | backend/app/services/search.py _path_docs; backend/tests/test_search.py::test_every_content_result_opens_a_real_page; backend/tests/test_search.py::test_no_results_recommend_learning_paths | Every learning path is indexed; paths are also the empty-state recommendations. |
| 3.3-R3 | Tutorials. | Implemented and verified | backend/app/services/search.py _tutorial_docs; backend/tests/test_search.py::test_every_content_result_opens_a_real_page | Every tutorial is indexed (title, summary, concepts, challenge, steps). |
| 3.3-R4 | Projects. | Implemented and verified | backend/app/services/search.py _project_where; backend/tests/test_search.py::test_community_results_respect_visibility | Published projects (is_public with a share link), queried live; private projects never appear. |
| 3.3-R5 | Community discussions. | Implemented and verified | backend/app/services/search.py _thread_where; backend/tests/test_search.py::test_community_results_respect_visibility; backend/tests/test_search.py::test_community_counts_follow_the_category_filter | Live discussions under the community visibility rule (community.thread_text_matches); a withdrawn opening post is never matched. |
| 3.3-R6 | Documentation. | Not implemented | - | docs/*.md are not served or indexed. Searched routes and App.jsx for docs/search. |
| 3.3-R7 | Engineering topics. | Implemented and verified | backend/app/services/search.py _topic_docs; backend/tests/test_search.py::test_relevance_finds_the_obvious_result_first | The 28 competencies are the searchable topics (type topic), each opening its competency on a path page. learningMap topics and the MATLAB function reference are not indexed. |
| 3.3-SC1 | Full-text search. | Implemented and verified | backend/app/domain/search.py score; backend/tests/test_search.py::test_relevance_finds_the_obvious_result_first; backend/tests/test_search.py::test_punctuation_only_queries_browse_and_community_wildcards_are_literal | Every query word must match the full indexed text: word-prefix matching over content, substring LIKE over projects and discussions. No stemming, synonyms or full-text engine. |
| 3.3-SC2 | Category filters. | Implemented and verified | backend/app/services/search.py search; backend/tests/test_search.py::test_type_difficulty_and_category_filters_with_facets; backend/tests/test_search.py::test_community_counts_follow_the_category_filter; frontend/src/features/search/search.test.jsx::/search > updates the address after typing, and filters by type, difficulty and sort | Category filter (track, path, tutorials, campaign world, board, discussion category) with counts. |
| 3.3-SC3 | Difficulty filters. | Implemented and verified | backend/app/services/search.py search; backend/tests/test_search.py::test_type_difficulty_and_category_filters_with_facets; backend/tests/test_search.py::test_difficulty_filter_leaves_out_undated_community_rows | Fundamental, Intermediate, Advanced; community results have no difficulty and are left out when filtering. |
| 3.3-SC4 | Content-type filters. | Implemented and verified | backend/app/services/search.py search; backend/tests/test_search.py::test_type_difficulty_and_category_filters_with_facets; frontend/src/features/search/search.test.jsx::/search > updates the address after typing, and filters by type, difficulty and sort | Seven content types, combinable, with counts that honour the other filters. |
| 3.3-SC5 | Sorting by relevance and recency. | Implemented and verified | backend/app/services/search.py search; backend/tests/test_search.py::test_relevance_finds_the_obvious_result_first; backend/tests/test_search.py::test_recent_sort_puts_dated_results_first | Relevance (scored) and recent (projects and discussions by date, then relevance). |
| 3.3-SC6 | Search suggestions. | Implemented and verified | backend/app/services/search.py suggest; backend/tests/test_search.py::test_suggestions_come_from_content_titles; backend/tests/test_search.py::test_suggestions_never_touch_community_data; frontend/src/features/search/search.test.jsx::/search > offers content suggestions as plain links while typing | Up to eight content titles as links while typing; never community data. |
| 3.3-SC7 | Empty-state recommendations. | Implemented and verified | backend/app/services/search.py search; backend/tests/test_search.py::test_no_results_recommend_learning_paths; frontend/src/features/search/search.test.jsx::/search > recommends learning paths when nothing matches | With no results, up to six learning paths are recommended. |
| 3.3-SC8 | Pagination. | Implemented and verified | backend/app/services/search.py search; backend/tests/test_search.py::test_pages_concatenate_without_gaps_or_duplicates; frontend/src/features/search/search.test.jsx::/search > pages through results | limit 1-50 and offset 0-480: the first 530 results page without gaps or duplicates (the interface pages 500). |
| 3.3-AC1 | Search results link to the correct resource. | Implemented and verified | backend/tests/test_search.py::test_every_content_result_opens_a_real_page; backend/tests/test_search.py::test_community_results_respect_visibility; frontend/src/features/search/search.test.jsx::/search > searches from the address and links every result to its page | Every content URL is checked against the content; project and discussion URLs are checked to serve the same item through their APIs. |
| 3.3-AC2 | Search respects visibility and access permissions. | Implemented and verified | backend/tests/test_search.py::test_community_results_respect_visibility; backend/tests/test_search.py::test_exam_questions_answers_and_level_solutions_are_not_indexed | Only public material is searched: is_public projects, live discussions, content without exam answers or level solutions. |
| 3.3-AC3 | Results do not expose private projects or restricted content. | Implemented and verified | backend/tests/test_search.py::test_community_results_respect_visibility; backend/tests/test_search.py::test_exam_questions_answers_and_level_solutions_are_not_indexed | Private projects, withdrawn opening posts, exam questions, answers, explanations and level solutions are absent from results and suggestions. |
| 3.3-AC4 | Search works on desktop and mobile. | Implemented, insufficiently tested | frontend/src/features/search/SearchPage.jsx; frontend/src/features/workspace/AppHeader.jsx | Manual check 2026-12-07 in Chromium against a live server: /search, suggestions, type filter and competency anchors at 375 and 1280 px; community result links at 1280 px; no horizontal overflow from 375 to 1280 px; no console errors. No automated browser test in the repository. 320 px headers overflow by 35 px on every page (pre-existing). |
| 3.3-AC5 | Search indexing can be refreshed without deleting source content. | Implemented and verified | backend/app/services/search.py clear_cache; backend/tests/test_search.py::test_the_index_rebuilds_from_content_without_touching_it | The index is derived from content/ and rebuilt after catalog.clear_cache() or a restart; content files are never written. No admin trigger. |

### §3.4 Course Catalogue Consistency

| ID | Requirement | Status | Evidence | Note |
| --- | --- | --- | --- | --- |
| 3.4-R1 | Eliminate stale catalogue references. | Implemented and verified | content/course-catalog.json; frontend/courseCatalog.test.js::keeps docs/CATALOG.md in step with the content (run `npm run catalog:doc`) | API.md, README and the course pages' certificate wording corrected; counts come from the registry. |
| 3.4-R2 | Avoid manually maintained duplicate course counts. | Implemented and verified | frontend/courseCatalog.js trackStats; frontend/courseCatalog.test.js::has one directory card per track, with the same route and counts computed from content | Directory and hub metrics are templates filled from content; the test rejects typed counts. |
| 3.4-R3 | Introduce automated catalogue validation. | Implemented and verified | frontend/courseCatalog.test.js; backend/app/services/catalog.py | One registry validated by one test file: ids, content, prerequisites, routes, cards, sitemap, titles, docs. |
| 3.4-R4 | Verify that course IDs and references are unique. | Implemented and verified | backend/app/services/catalog.py load_catalog; frontend/courseCatalog.test.js::has globally unique course ids and complete, gradable courses | Duplicate ids raise in the backend loader and fail the frontend test. |
| 3.4-R5 | Verify that all listed courses resolve to valid content. | Implemented and verified | frontend/courseCatalog.test.js::has globally unique course ids and complete, gradable courses; frontend/courseCatalog.test.js::routes every hub and course page in the app | Every listed course is complete and gradable and has an app route. |
| 3.4-R6 | Validate prerequisites and learning-path references. | Implemented and verified | frontend/courseCatalog.test.js::resolves every prerequisite to another course without cycles; backend/tests/test_paths.py::test_validation_rejects_broken_paths | Course prerequisites across all tracks, and every path and competency reference, are validated. |
| 3.4-R7 | Generate course catalogue documentation automatically where practical. | Implemented and verified | frontend/catalogDoc.js; frontend/courseCatalog.test.js::keeps docs/CATALOG.md in step with the content (run `npm run catalog:doc`) | docs/CATALOG.md is generated (npm run catalog:doc) and checked. |
| 3.4-AC1 | Every published course resolves successfully. | Implemented and verified | frontend/courseCatalog.test.js::routes every hub and course page in the app; backend/tests/test_certificates.py::test_issues_and_parses_exact_pdfs_for_all_160_courses | All 329 courses resolve in the app and the backend. |
| 3.4-AC2 | No duplicate course identifiers exist. | Implemented and verified | backend/app/services/catalog.py load_catalog; frontend/courseCatalog.test.js::has globally unique course ids and complete, gradable courses | Enforced at load and in the registry test. |
| 3.4-AC3 | Documentation reflects the actual catalogue. | Implemented and verified | docs/CATALOG.md; frontend/courseCatalog.test.js::keeps docs/CATALOG.md in step with the content (run `npm run catalog:doc`) | Generated catalogue doc; stale counts in API.md and README removed. |
| 3.4-AC4 | Missing resources are detected by automated tests. | Implemented and verified | frontend/courseCatalog.test.js::lists every hub and course in the sitemap and gives each a title | Missing routes, cards, sitemap entries, titles or content fail the test. |

### §3.5 Platform Security and Reliability Foundation

| ID | Requirement | Status | Evidence | Note |
| --- | --- | --- | --- | --- |
| 3.5-R1 | Consistent authentication and authorization. | Implemented and verified | backend/app/api/dependencies.py:23; backend/tests/test_progress_xp.py::test_authenticated_routes_reject_anonymous_callers | Single bearer dependency on all player writes; authz is ownership only, no role model (6.1). |
| 3.5-R2 | Server-side ownership validation. | Implemented and verified | backend/app/services/projects.py:26; backend/tests/test_projects_showcase.py::test_projects_are_private_to_their_owner | Also community author checks (community.py:146) tested by test_only_the_author_may_edit_or_withdraw. |
| 3.5-R3 | Input validation. | Implemented and verified | backend/app/schemas/certificates.py:10; backend/tests/test_certificates.py::test_requires_auth_consent_current_version_valid_complete_passing_answers | Pydantic extra=forbid/length limits; also test_input_rules_reject_unusable_posts, test_oversized_solution_is_rejected. |
| 3.5-R4 | Secure file handling. | Implemented, incomplete | backend/app/schemas/projects.py:53; backend/tests/test_projects_showcase.py::test_oversized_thumbnail_is_rejected | No uploads; thumbnail size-capped only, data:image/png check is client-side (ShowcasePage.jsx:27); PDFs served nosniff. |
| 3.5-R5 | API rate limiting. | Implemented and verified | backend/app/services/rate_limits.py; backend/tests/test_security_foundation.py::test_budgets_are_shared_between_sessions_like_separate_workers; backend/tests/test_security_foundation.py::test_login_attempts_are_limited_per_username | Database-backed limits on login, guest creation, claim, certificates, course exams, community and assistant; exact under concurrency on PostgreSQL (make check-postgres). Sign-in and guest creation have no overall cap, so they cannot be used to lock everyone out. |
| 3.5-R6 | Session security. | Implemented, incomplete | backend/app/core/security.py; backend/app/core/config.py jwt_secret_problem; backend/tests/test_security_foundation.py::test_sign_out_everywhere_revokes_earlier_tokens; backend/tests/test_security_foundation.py::test_production_refuses_unsafe_secret_and_development_warns | Token revocation (ver claim), sign-out-everywhere and secret checks (production refuses unsafe secrets). Tokens still live in localStorage; no UI for sign-out-everywhere yet. |
| 3.5-R7 | Audit logging for sensitive actions. | Implemented and verified | backend/app/services/audit.py; backend/tests/test_security_foundation.py::test_sensitive_actions_are_audited_without_secrets | audit_events for login, claim, rename, revocation, certificates, projects, community withdrawals, MCP tokens, progress import. |
| 3.5-R8 | Error handling and structured logs. | Implemented and verified | backend/app/main.py RequestContextMiddleware; backend/app/core/logging.py; backend/tests/test_security_foundation.py::test_unexpected_errors_return_a_generic_500_with_the_request_id; backend/tests/test_security_foundation.py::test_json_logs_carry_the_request_id | Request ids, access log, LOG_FORMAT=json, generic 500 with request id. |
| 3.5-R9 | Database backup and recovery procedures. | Implemented and verified | backend/app/db/backup.py; backend/tests/test_backup.py::test_a_backup_from_an_older_schema_restores_into_the_current_one; backend/scripts/verify_postgres.py (make check-postgres) | Portable export/restore CLI (make backup / make restore), consistent snapshot, older backups restore into the current schema; checked on SQLite and PostgreSQL 16. |
| 3.5-R10 | Database migration strategy. | Implemented and verified | backend/app/db/migrations; backend/tests/test_migrations.py; backend/scripts/verify_postgres.py (make check-postgres) | Alembic with an idempotent baseline that adopts create_all databases; locked startup upgrade, checked with concurrent workers on SQLite and PostgreSQL 16. |
| 3.5-AC1 | Private learner data cannot be accessed by another learner. | Implemented and verified | backend/app/services/projects.py:26; backend/tests/test_course_progress.py::test_progress_is_private_to_each_player | Projects, certificates and course progress are scoped to the token's player. |
| 3.5-AC2 | Users cannot modify another user's progress or assessment results. | Implemented and verified | backend/app/api/routes/course_progress.py; backend/tests/test_course_progress.py::test_progress_is_private_to_each_player; frontend/src/store/playerStore.test.js::forgets course progress on logout and when another account logs in on this browser | Progress routes take the player from the token only; exam results are graded on the server. Login and logout clear the browser's course record, so a shared browser never uploads one person's progress into another account. |
| 3.5-AC3 | Sensitive operations are logged. | Implemented and verified | backend/app/services/audit.py; backend/tests/test_security_foundation.py::test_sensitive_actions_are_audited_without_secrets | See 3.5-R7. |
| 3.5-AC4 | Database schema changes are migration-managed. | Implemented and verified | backend/tests/test_migrations.py; backend/scripts/verify_postgres.py (make check-postgres) | The migrated schema must equal the models (SQLite and PostgreSQL); adoption of legacy databases tested. |
| 3.5-AC5 | Backup restoration is tested. | Implemented and verified | backend/tests/test_backup.py; backend/scripts/verify_postgres.py (make check-postgres) | Round trip, older-revision restore, refusal of non-empty targets and unknown revisions, and rollback of a failed restore are tested; PostgreSQL round trip and PostgreSQL-to-SQLite restore checked. |
| 3.5-AC6 | API validation tests cover invalid and unauthorized requests. | Implemented and verified | backend/app/api/errors.py:20; backend/tests/test_certificates.py::test_requires_auth_consent_current_version_valid_complete_passing_answers | Also test_authenticated_routes_reject_anonymous_callers, test_course_filters_detail_and_validation, test_me_requires_a_token. |

### §4.1 Unified Assessment Engine

| ID | Requirement | Status | Evidence | Note |
| --- | --- | --- | --- | --- |
| 4.1-AT1 | Multiple choice. | Implemented and verified | backend/app/services/certificates.py:110; frontend/src/features/courses/content.js:10; backend/tests/test_certificates.py::test_requires_auth_consent_current_version_valid_complete_passing_answers; frontend/src/features/courses/content.test.js::grades complete, failed and incomplete attempts at the 80% boundary | All 2,459 authored questions are single-answer multiple choice. The server grades exams for certificates; the browser grades practice and progress. |
| 4.1-AT2 | Multiple select. | Not implemented | frontend/src/features/courses/Assessment.jsx:48; frontend/src/features/courses/content.js:14 | Searched multi-select/answerIds/checkbox questions. Every question has one answerId and radio inputs. |
| 4.1-AT3 | Short answer. | Not implemented | frontend/src/features/courses/content.js:10 | Searched short-answer/acceptedAnswers/text answers. No free-text question type or grader exists. |
| 4.1-AT4 | Numerical calculations. | Implemented, incomplete | frontend/src/features/courses/content.test.js:76; frontend/src/features/courses/content.test.js::independently checks quantitative answer keys against the worked electrical relationships | Numerical problems exist only as multiple-choice options. No numeric-entry answer type. |
| 4.1-AT5 | Code challenges. | Implemented and verified | frontend/src/engine/validator/index.js:45; frontend/src/engine/headless.js:44; frontend/src/engine/headless.test.js::%s passes through the complete simulation | 32 campaign levels grade learner sketches by simulated behavior, in the browser. Track code challenges (C, CUDA, MATLAB) are unevaluated. |
| 4.1-AT6 | Circuit construction. | Implemented and verified | frontend/src/engine/validator/rules.js:99; frontend/src/content/campaign.test.js::requires actual I²C wiring for the display objectives | Campaign path, net and component rules check breadboard wiring and part values, in the browser. |
| 4.1-AT7 | Network configuration. | Implemented and verified | frontend/src/engine/network/checks.js:14; frontend/src/features/networking/networkingContent.test.js::builds every lab, fails at least one goal at the start, and passes all goals with the solution | Networking lab goals (interface, VLAN, route, OSPF, ACL, NAT, ping, HTTP) are checked in the browser and not persisted. |
| 4.1-AT8 | Simulation experiments. | Implemented and verified | frontend/src/engine/headless.js:44; frontend/src/engine/hpc/model.js:231; frontend/src/engine/hpc/model.test.js::compares all stencil cells over time, preserves boundaries and exposes stale halos | Campaign levels grade simulation traces; HPC experiments return pass/fail checks. Experiment results are not recorded as assessments. |
| 4.1-AT9 | Troubleshooting challenges. | Implemented and verified | frontend/src/engine/cybersecurity/scenarios.js:101; frontend/src/engine/network/checks.js:14; frontend/src/engine/cybersecurity/model.test.js::fails its initially vulnerable regression matrix and passes after remediation; frontend/src/features/networking/networkingContent.test.js::builds every lab, fails at least one goal at the start, and passes all goals with the solution | Cyber remediation labs and broken-start networking labs (e.g. net-switching shut ports) evaluate fixes, in the browser. |
| 4.1-AT10 | Project submissions. | Not implemented | backend/app/db/models.py:84; backend/app/services/progress.py:70; frontend/src/features/courses/ReadingTrack.jsx:150 | Nothing evaluates projects. Project and Progress.solution store work; challenges list 'Evidence to include' without a submission path. |
| 4.1-AC1 | Title and instructions. | Implemented and verified | docs/QUEST_SCHEMA.md:24; frontend/src/features/courses/Assessment.jsx:43; frontend/src/content/campaign.test.js::%s has physical, editable wiring and complete translated guidance | Levels have title, summary and briefing. Course exams use the course title plus fixed generic instructions. |
| 4.1-AC2 | Learning objectives. | Implemented, incomplete | frontend/src/features/hpc/HpcCourse.jsx:37; frontend/src/features/courses/Assessment.jsx:56 | Only the 10 HPC courses list outcomes; levels have concept tags; questions link a lessonId. No per-assessment objectives field. |
| 4.1-AC3 | Difficulty. | Implemented and verified | backend/app/services/courses.py:12; docs/QUEST_SCHEMA.md:29; backend/tests/test_courses.py::test_course_filters_detail_and_validation; frontend/src/content/campaign.test.js::appends two complete worlds without changing the original progression | Courses and worlds 6–7 levels carry difficulty. Exams inherit their course's difficulty. |
| 4.1-AC4 | Time limit, if applicable. | Not implemented | frontend/src/features/courses/Assessment.jsx:43 | Exam text says there is no time limit. Searched timeLimit/countdown: no field or timer exists. |
| 4.1-AC5 | Passing score. | Implemented, incomplete | backend/app/services/certificates.py:57; backend/app/services/certificates.py:111; backend/tests/test_certificates.py::test_requires_auth_consent_current_version_valid_complete_passing_answers | passPercent exists, but the server accepts only 80% with exactly five questions. The threshold is not configurable. |
| 4.1-AC6 | Maximum attempts. | Not implemented | frontend/src/features/courses/Assessment.jsx:34 | Unlimited retries by design. No maxAttempts field exists; attempts are only counted. |
| 4.1-AC7 | Randomized questions. | Not implemented | frontend/src/features/courses/Assessment.jsx:45 | Questions render in authored order. shuffle/randomize appear only in the labeling engine. |
| 4.1-AC8 | Question pools. | Not implemented | backend/app/services/certificates.py:57 | Exams are fixed five-question lists. No pools or random draws. |
| 4.1-AC9 | Feedback configuration. | Implemented, incomplete | frontend/src/features/courses/Assessment.jsx:52 | Feedback is fixed: correct answer, explanation and lesson link after submit. No per-assessment feedback settings. |
| 4.1-AC10 | Evaluation rules. | Implemented and verified | docs/QUEST_SCHEMA.md:57; frontend/src/engine/validator/rules.js:99; frontend/src/engine/network/checks.js:14; frontend/src/engine/headless.test.js::%s passes through the complete simulation | Declarative rule JSON for levels, goal JSON for network labs, and answerId keys for exams. |
| 4.1-AC11 | Retry policy. | Implemented, incomplete | frontend/src/features/courses/Assessment.jsx:34; frontend/src/features/courses/courses.test.jsx::allows a failed attempt to be retried and keeps the best result across later failures and reloads | One hard-coded policy: unlimited immediate retries, best score kept. No configurable cooldown or limit. |
| 4.1-AC12 | Versioning. | Implemented and verified | backend/app/services/certificates.py:103; backend/app/db/models.py:130; backend/tests/test_certificates.py::test_record_survives_catalogue_changes_and_account_claim | Courses carry an integer version; issuance rejects stale versions. Campaign levels are unversioned. |
| 4.1-E1 | Code challenges: test cases and execution constraints. | Implemented and verified | frontend/src/engine/headless.js:44; frontend/src/engine/interpreter/vm.js:1330; frontend/src/engine/interpreter/vm.test.js::never exceeds the statement budget, for any budget size; frontend/src/engine/headless.test.js::%s passes through the complete simulation | Rules plus scripted solution.actions act as test cases; VM statement budget and solutionRunMs bound runs. Browser-side; server trusts objectives_passed. |
| 4.1-E2 | Numerical questions: tolerances and accepted units. | Implemented, incomplete | frontend/src/engine/validator/rules.js:315; frontend/src/engine/drone/rules.js:12 | Range tolerances exist in rules (voltage_between, drone_config_between, pin_period). No numeric-answer questions or unit parsing. |
| 4.1-E3 | Networking: configuration validation and expected topology behavior. | Implemented and verified | frontend/src/engine/network/checks.js:14; frontend/src/engine/network/network.test.js::reports failing goals on the starting topology and passing ones after the solution | Config goals (interface, VLAN, port, route, ACL, NAT) and behavior goals (ping, HTTP, OSPF). Browser-side only. |
| 4.1-E4 | Circuit exercises: connectivity, component values, and expected outputs. | Implemented and verified | frontend/src/engine/validator/rules.js:99; frontend/src/engine/validator/rules.js:315; frontend/src/content/campaign.test.js::requires actual I²C wiring for the display objectives | path/net_has check connectivity, props check values (220 Ω), led_lit/voltage_between check outputs. Browser-side only. |
| 4.1-E5 | Project submissions: rubric-based evaluation. | Not implemented | frontend/src/features/courses/ReadingTrack.jsx:150 | Searched 'rubric' across backend, frontend, content and docs: no hits. Challenge acceptance lists are unscored prose. |
| 4.1-AC13 | Assessment results are calculated server-side. | Implemented, incomplete | backend/app/services/course_progress.py record_attempt; backend/app/services/certificates.py; backend/tests/test_course_progress.py::test_exam_attempts_are_graded_on_the_server | Course exams and certificate exams are graded on the server. Campaign completion still trusts the client. |
| 4.1-AC14 | Correct answers are not exposed before submission. | Implemented, incomplete | frontend/src/features/courses/content.js:2; backend/app/services/courses.py:23; backend/app/services/quests.py:14; backend/tests/test_courses.py::test_course_filters_detail_and_validation; backend/tests/test_health_and_quests.py::test_expanded_campaign_summary_detail_and_completion | UI hides answers until submit, but answerId ships in the JS bundle and GET /api/courses. /api/quests returns full solutions. |
| 4.1-AC15 | Test cases can be randomized. | Not implemented | frontend/src/engine/headless.js:44 | Inputs are fixed solution.actions; alternative inputs exist only in unit tests. No runtime randomization of test cases. |
| 4.1-AC16 | Attempts are recorded. | Implemented, incomplete | backend/app/services/progress.py:52; frontend/src/features/courses/progress.js:5; backend/tests/test_progress_xp.py::test_attempt_counts_and_tracks_hint_tier | Campaign attempt counter is server-side; exam attempts are counted in localStorage. No per-attempt records (answers, score, time). |
| 4.1-AC17 | Learners receive actionable feedback. | Implemented and verified | frontend/src/features/courses/Assessment.jsx:52; frontend/src/engine/validator/index.js:63; frontend/src/features/courses/courses.test.jsx::saves 80% as passing, locks submitted choices and does not count duplicate submits | Exams show correct answer, explanation and lesson link. The validator reports failing-rule details and star reasons. |
| 4.1-AC18 | Assessment versions preserve historical results. | Implemented, incomplete | backend/app/db/models.py:130; frontend/src/features/courses/progress.js:12; backend/tests/test_certificates.py::test_record_survives_catalogue_changes_and_account_claim; frontend/src/features/courses/courses.test.jsx::ignores malformed or older-version progress and reports unavailable storage without blocking learning | Certificates keep course_version permanently. Local exam progress resets on a version change; campaign Progress is unversioned. |
| 4.1-AC19 | Malformed submissions cannot bypass completion requirements. | Implemented and verified | backend/app/services/certificates.py:106; backend/app/services/progress.py:66; backend/app/schemas/progress.py:25; backend/tests/test_progress_xp.py::test_complete_requires_every_objective; backend/tests/test_certificates.py::test_requires_auth_consent_current_version_valid_complete_passing_answers | Incomplete or invalid answers, missing objectives and extra fields are rejected. Forged well-formed completions are accepted (see 4.1-AC13). |

### §4.2 Mastery and Competency Scoring

| ID | Requirement | Status | Evidence | Note |
| --- | --- | --- | --- | --- |
| 4.2-R1 | Initial state. | Implemented, incomplete | backend/app/services/paths.py _competency_status; backend/tests/test_paths.py::test_competency_mastery_uses_server_graded_scores | not_started; the model has three states (not_started, in_progress, mastered), not the PRD's five. |
| 4.2-R2 | In-progress state. | Implemented, incomplete | backend/app/services/paths.py _competency_status; backend/tests/test_paths.py::test_competency_mastery_uses_server_graded_scores | in_progress: a lesson read or an exam taken in a related course. Three-state model. |
| 4.2-R3 | Practiced state. | Not implemented | backend/app/services/paths.py | No practiced state; the competency model has three states. |
| 4.2-R4 | Proficient state. | Not implemented | backend/app/services/paths.py | No proficient state; the competency model has three states. |
| 4.2-R5 | Mastered state. | Implemented, incomplete | backend/app/services/paths.py _competency_status; backend/tests/test_paths.py::test_competency_mastery_uses_server_graded_scores | mastered: every related exam passed at the threshold, graded on the server. Three-state model. |
| 4.2-R6 | Assessment performance. | Implemented, incomplete | backend/app/services/paths.py; backend/tests/test_paths.py::test_competency_mastery_uses_server_graded_scores | Mastery uses server-graded best exam scores only. |
| 4.2-R7 | Practical exercise completion. | Not implemented | backend/app/services/paths.py | Mastery uses exams only; practical lab results are not stored on the server. |
| 4.2-R8 | Project evidence. | Blocked by a dependency | backend/app/db/models.py:84 | Depends on §3.1 competencies and 4.4 project submissions. No project evidence exists. |
| 4.2-R9 | Consistency across attempts. | Not implemented | backend/app/db/models.py CourseExamAttempt | Attempt history is stored, but mastery uses the best score, not consistency across attempts. |
| 4.2-R10 | Difficulty of completed activities. | Not implemented | backend/app/services/paths.py | Activity difficulty does not weight mastery. |
| 4.2-AC1 | Mastery is calculated from documented rules. | Implemented and verified | docs/CONTRACTS.md §35; backend/tests/test_paths.py::test_competency_mastery_uses_server_graded_scores; backend/tests/test_paths.py::test_a_self_reported_pass_unlocks_but_never_verifies_or_masters | Documented three-state rule, tested; self-reported scores never count. |
| 4.2-AC2 | Learners can see why a competency has a particular status. | Implemented and verified | backend/app/services/paths.py evidence; frontend/src/features/paths/paths.test.jsx::/paths/:pathId > shows server status per module and course, with open course links | Each competency lists per-course evidence (best graded score, self-reported score, threshold met) on the path page. |
| 4.2-AC3 | Failed attempts do not erase historical achievement. | Implemented and verified | frontend/src/features/courses/progress.js:14; backend/app/services/progress.py:82; frontend/src/features/courses/courses.test.jsx::allows a failed attempt to be retried and keeps the best result across later failures and reloads; backend/tests/test_progress_xp.py::test_completion_awards_and_upgrades_xp | No mastery model yet, but best exam score, max stars and immutable certificates never regress after failed attempts. |
| 4.2-AC4 | Educators can inspect evidence supporting mastery. | Blocked by a dependency | search: mastery\|competenc\|proficien — no code hits | Depends on mastery model, §3.1 competencies and an educator role (6.1-R2). |
| 4.2-AC5 | Mastery thresholds are configurable. | Implemented and verified | content/paths.json masteryThreshold; backend/tests/test_paths.py::test_validation_rejects_broken_paths; backend/tests/test_paths.py::test_mastery_uses_each_competency_threshold_not_the_pass_mark | Configurable per competency in content; not editable by educators at runtime. |

### §4.3 Engineering Challenge System

| ID | Requirement | Status | Evidence | Note |
| --- | --- | --- | --- | --- |
| 4.3-CC1 | Debugging. | Implemented, incomplete | content/quests/w1-l2.json:1; frontend/src/engine/cybersecurity/scenarios.js:101 | No dedicated find-the-bug challenges. Nearest: w1-l2 damaged-circuit repair and cyber remediation labs. |
| 4.3-CC2 | Circuit analysis. | Implemented and verified | frontend/src/engine/validator/rules.js:315; frontend/src/engine/headless.test.js::%s passes through the complete simulation | Levels such as w2-l2 and w3-l1 dividers grade voltages and paths. Course circuit questions are multiple choice. |
| 4.3-CC3 | Network troubleshooting. | Implemented and verified | frontend/src/engine/network/checks.js:14; frontend/src/features/networking/networkingContent.test.js::builds every lab, fails at least one goal at the start, and passes all goals with the solution | net-switching and net-routing labs start broken (shut ports, missing routes); goals verify the fix. |
| 4.3-CC4 | Programming. | Implemented and verified | frontend/src/engine/validator/rules.js:241; frontend/src/engine/headless.test.js::%s passes through the complete simulation | Campaign sketch challenges are graded by behavior. Track programming challenges (MATLAB, C, CUDA) are unevaluated. |
| 4.3-CC5 | Algorithm design. | Implemented and verified | frontend/src/engine/validator/index.js:45; content/quests/w7-l5.json:1; frontend/src/content/campaign.test.js::rejects a single range outlier, detects sustained proximity and clears on sensor loss; frontend/src/content/campaign.test.js::does not award the hysteresis objectives to a one-threshold alarm | Debounce, hysteresis, median-filter and state-machine levels; tests show naive algorithms fail the objectives. |
| 4.3-CC6 | System optimization. | Implemented, incomplete | frontend/src/engine/validator/rules.js:262; frontend/src/engine/hpc/model.js:231 | Only three-star efficiency goals (code lines, part count). HPC labs model optimizations but check correctness, not performance targets. |
| 4.3-CC7 | Security investigation. | Implemented and verified | frontend/src/engine/cybersecurity/scenarios.js:101; frontend/src/engine/cybersecurity/model.test.js::fails its initially vulnerable regression matrix and passes after remediation | Ten cyber labs plus a 30-check capstone verify probes and remediations, in the browser and unpersisted. |
| 4.3-CC8 | Hardware configuration. | Implemented and verified | frontend/src/engine/drone/rules.js:12; frontend/src/engine/validator/rules.js:99; frontend/src/engine/headless.test.js::%s passes through the complete simulation | Board choice (mcu_is), wiring, I²C addressing and drone ESC/motor configuration levels are graded. |
| 4.3-CF1 | Challenge descriptions. | Implemented and verified | docs/QUEST_SCHEMA.md:24; frontend/src/features/courses/ReadingTrack.jsx:150; frontend/src/content/campaign.test.js::%s has physical, editable wiring and complete translated guidance | Levels have title, summary, briefing and learn card. Track challenges have task text. |
| 4.3-CF2 | Difficulty levels. | Implemented and verified | backend/app/services/content.py:33; frontend/src/features/campaign/LevelCard.jsx:48; backend/tests/test_health_and_quests.py::test_expanded_campaign_summary_detail_and_completion | Optional level difficulty (intermediate/hard) is used by worlds 6–7. Worlds 1–5 are untagged. |
| 4.3-CF3 | Hints. | Implemented and verified | frontend/src/features/workspace/ObjectivesPanel.jsx:40; frontend/src/features/workspace/ObjectivesPanel.test.jsx::shows the tier-1 hint bubble only for objectives whose tier has been reached | Per-objective hints exist in the campaign only. Track challenges and labs have no hints. |
| 4.3-CF4 | Progressive hints. | Implemented and verified | frontend/src/store/workspaceStore.js:170; frontend/src/store/workspaceStore.test.js::walks hint tiers on the first unpassed objective; backend/tests/test_progress_xp.py::test_attempt_counts_and_tracks_hint_tier | Three tiers: text nudge, board highlights, ghost solution. The deepest tier is stored server-side as hint_tier_max. |
| 4.3-CF5 | Submission validation. | Implemented and verified | frontend/src/engine/validator/index.js:45; backend/app/services/progress.py:66; backend/tests/test_progress_xp.py::test_complete_requires_every_objective; frontend/src/engine/headless.test.js::%s passes through the complete simulation | The browser validator grades; the server only checks that the reported objective ids are complete (see 4.1-AC13). |
| 4.3-CF6 | Test results. | Implemented and verified | frontend/src/features/workspace/ObjectivesPanel.jsx:159; frontend/src/features/workspace/ObjectivesPanel.test.jsx::ticks objectives with an icon and the word Done, not colour alone | Per-objective pass/fail with failing-rule detail. Network goals and cyber checks list per-check results. |
| 4.3-CF7 | Attempt history. | Implemented, incomplete | backend/app/db/models.py:75; backend/tests/test_progress_xp.py::test_attempt_counts_and_tracks_hint_tier | Stores only attempt count, max hint tier, best stars and latest solution. No per-attempt history rows. |
| 4.3-CF8 | Completion rewards. | Implemented and verified | backend/app/services/progress.py:78; backend/tests/test_progress_xp.py::test_completion_awards_and_upgrades_xp; backend/tests/test_progress_xp.py::test_unlocks_are_reported_when_the_level_rises | XP, stars and cosmetic unlocks on campaign completion. Track challenges give no rewards. |
| 4.3-CF9 | Related learning resources. | Implemented and verified | frontend/src/features/workspace/WorkspacePage.jsx:188; frontend/src/features/courses/Assessment.jsx:56; frontend/src/content/campaign.test.js::%s has physical, editable wiring and complete translated guidance; frontend/src/features/courses/courses.test.jsx::shows lessons, worked examples and the real related lab without revealing answers before submission | Levels have learn cards; exam feedback links the related lesson; courses link related tutorial labs. |
| 4.3-AC1 | Challenges can be created without implementing a new page for every discipline. | Implemented, incomplete | frontend/src/content/index.js:3; frontend/src/features/courses/ReadingTrack.jsx:150 | Levels and network labs are data-driven JSON, but each discipline (network, cyber, HPC) has its own lab page and engine. |
| 4.3-AC2 | Each challenge has explicit evaluation rules. | Implemented, incomplete | frontend/src/features/courses/ReadingTrack.jsx:150; docs/IOT_C.md:37; docs/KUBERNETES.md:89; docs/DISTRIBUTED.md:34; docs/KERNEL.md:26 | Campaign, network and cyber have explicit rules. Track challenge {task, acceptance} blocks are unevaluated prose. |
| 4.3-AC3 | Hints do not reveal solutions prematurely. | Implemented and verified | frontend/src/store/workspaceStore.js:170; frontend/src/store/workspaceStore.test.js::walks hint tiers on the first unpassed objective | The tier-3 ghost shows the full solution circuit only after two lesser tiers. Solutions stay fetchable via /api/quests (see 4.1-AC14). |
| 4.3-AC4 | Attempts and completion states persist. | Implemented and verified | backend/app/services/progress.py:52; backend/app/db/models.py:62; backend/tests/test_progress_xp.py::test_attempt_counts_and_tracks_hint_tier; backend/tests/test_progress_xp.py::test_completion_awards_and_upgrades_xp | Campaign attempts and completion persist in the Progress table. Track lab and challenge results are browser-only or unsaved. |
| 4.3-AC5 | Challenge results can contribute to competency progress. | Blocked by a dependency | search: mastery\|competenc\|proficien — no code hits | Depends on §3.1 competency model and 4.2 mastery scoring. Progress rows are the likely input. |

### §4.4 Capstone Project Framework

| ID | Requirement | Status | Evidence | Note |
| --- | --- | --- | --- | --- |
| 4.4-R1 | Build an IoT environmental monitoring system. | Implemented and verified | frontend/src/engine/validator/index.js:45; frontend/src/engine/validator/rules.js:372; content/quests/w7-l6.json:1; frontend/src/content/campaign.test.js::honors both manual vent overrides, rejects bad modes and reports the applied state; frontend/src/engine/headless.test.js::%s passes through the complete simulation | Exists as graded campaign levels (w4-l4 Weather Station, w7-l6 Greenhouse), not as a capstone project. |
| 4.4-R2 | Design and troubleshoot a multi-subnet network. | Implemented and verified | content/networking.json:4221; frontend/src/engine/network/checks.js:14; frontend/src/features/networking/networkingContent.test.js::builds every lab, fails at least one goal at the start, and passes all goals with the solution | The net-nat capstone lab (VLAN subnets, DHCP, ACL, NAT) and broken-start routing labs are graded. No capstone submission. |
| 4.4-R3 | Develop an embedded C application. | Implemented, incomplete | content/iot-c.json:2432; docs/IOT_C.md:37 | iot-c-capstone is reading plus an unevaluated C program. Graded sketches exist only as campaign Arduino C++ levels. |
| 4.4-R4 | Build a basic autonomous drone mission. | Implemented, incomplete | content/quests/w5-l6.json:1; docs/DRONE.md:223 | w5-l6 First Flight grades hover, gates and landing with scripted stick inputs. No autonomous mission logic. |
| 4.4-R5 | Optimize a parallel computing workload. | Implemented, incomplete | content/hpc.json:2627; frontend/src/engine/hpc/model.js:208 | hpc-capstone and cuda-capstone check correctness only. No measured or graded optimization outcome. |
| 4.4-R6 | Create a defensive security monitoring workflow. | Implemented, incomplete | content/cybersecurity.json:2165; frontend/src/engine/cybersecurity/scenarios.js:101 | cyber-capstone is hardening with 30 regression checks. No monitoring, logging or detection workflow. |
| 4.4-CL1 | Project discovery. | Implemented, incomplete | frontend/src/features/courses/coursesDirectory.js:221 | Capstone courses appear in track catalogs. No capstone project entity or discovery listing. |
| 4.4-CL2 | Requirements review. | Implemented, incomplete | frontend/src/features/courses/ReadingTrack.jsx:150 | challenge.acceptance lists state requirements. No review step or acknowledgement. |
| 4.4-CL3 | Planning. | Not implemented | backend/app/db/models.py:84 | No planning stage, plan artifact or milestone model. |
| 4.4-CL4 | Implementation. | Implemented, incomplete | backend/app/db/models.py:84 | Sandbox Projects persist circuit and code server-side. They are not linked to any capstone. |
| 4.4-CL5 | Testing. | Implemented, incomplete | frontend/src/engine/validator/index.js:45; frontend/src/engine/network/checks.js:79 | Validators and lab checks test in-browser work. No capstone testing stage. |
| 4.4-CL6 | Submission. | Not implemented | backend/app/db/models.py:84; backend/app/services/progress.py:70 | No capstone submission endpoint or model. Project and Progress.solution are the closest bases. |
| 4.4-CL7 | Evaluation. | Blocked by a dependency | search: rubric\|submission model — none | Depends on submissions (4.4-AC1), rubrics (4.1-E5) and an evaluator role (6.1-R2/R3). |
| 4.4-CL8 | Feedback. | Blocked by a dependency | backend/app/db/models.py:146 | Depends on submissions (4.4-AC1) and an evaluator role (6.1). Community discussions are the only feedback channel. |
| 4.4-CL9 | Portfolio publication. | Implemented, incomplete | backend/app/db/models.py:102; backend/tests/test_projects_showcase.py::test_publish_showcase_and_fork | Showcase publishes sandbox projects publicly. No capstone link or portfolio page. |
| 4.4-ER1 | Technical correctness. | Not implemented | search: rubric — 0 hits | No rubric model, so no 'Technical correctness' criterion. Automated validators could supply this score. |
| 4.4-ER2 | Requirements coverage. | Not implemented | search: rubric — 0 hits | No rubric model, so no 'Requirements coverage' criterion. challenge.acceptance lists could seed criteria. |
| 4.4-ER3 | Design quality. | Not implemented | search: rubric — 0 hits | No rubric model, so no 'Design quality' criterion. |
| 4.4-ER4 | Implementation quality. | Not implemented | search: rubric — 0 hits | No rubric model, so no 'Implementation quality' criterion. |
| 4.4-ER5 | Testing. | Not implemented | search: rubric — 0 hits | No rubric model, so no 'Testing' criterion. Lab check results could feed this criterion. |
| 4.4-ER6 | Documentation. | Not implemented | search: rubric — 0 hits | No rubric model, so no 'Documentation' criterion. |
| 4.4-ER7 | Problem-solving explanation. | Not implemented | search: rubric — 0 hits | No rubric model, so no 'Problem-solving explanation' criterion. |
| 4.4-AC1 | Learners can submit project evidence. | Not implemented | backend/app/db/models.py:84; backend/app/services/progress.py:70; frontend/src/features/courses/ReadingTrack.jsx:150 | No evidence submission. Project and Progress.solution store work and could back submissions. |
| 4.4-AC2 | Project milestones are recorded. | Not implemented | backend/app/db/models.py:84 | No milestone model or recording. |
| 4.4-AC3 | Evaluators can provide structured feedback. | Blocked by a dependency | backend/app/db/models.py:34 | Depends on evaluator roles (6.1-R2/R3) and submissions (4.4-AC1). |
| 4.4-AC4 | Project history is retained. | Not implemented | backend/app/db/models.py:108 | Projects keep only current state (updated_at). No revision history. |
| 4.4-AC5 | Completed capstones can be added to portfolios. | Implemented, incomplete | backend/app/db/models.py:102; backend/tests/test_projects_showcase.py::test_publish_showcase_and_fork | Showcase publishing and the /certificates list exist. No capstone completion or portfolio entity. |

### §5.1 Hardware Integration Framework

| ID | Requirement | Status | Evidence | Note |
| --- | --- | --- | --- | --- |
| 5.1-IST1 | Arduino-compatible boards. | Not implemented | docs/ARCHITECTURE.md:25 | No navigator.serial/WebUSB/companion/compile endpoint found (grep frontend+backend); Uno/Nano exist only as simulated interpreter boards. |
| 5.1-IST2 | ESP32. | Not implemented | docs/ARCHITECTURE.md:25 | No navigator.serial/WebUSB/companion/compile endpoint found (grep frontend+backend); ESP32 exists only as simulated profile. |
| 5.1-IST3 | Common USB serial devices. | Not implemented | docs/ARCHITECTURE.md:25 | No navigator.serial/WebUSB/companion/compile endpoint found (grep frontend+backend); no generic USB serial device support. |
| 5.1-IC1 | Device detection. | Not implemented | docs/ARCHITECTURE.md:25 | No device detection code; searched navigator.serial, requestPort, getPorts, WebUSB. |
| 5.1-IC2 | Serial communication. | Not implemented | docs/ARCHITECTURE.md:25 | No physical serial channel; serial exists only between simulated worker and UI. |
| 5.1-IC3 | Firmware compilation. | Not implemented | docs/CONTRACTS.md:420 | Cloud/firmware compilation explicitly deferred (CONTRACTS §13); interpreter replaces compiler. |
| 5.1-IC4 | Firmware upload. | Not implemented | docs/CONTRACTS.md:420 | No flashing/upload path (avrdude/esptool absent); depends on compilation, also deferred. |
| 5.1-IC5 | Device status. | Not implemented | docs/ARCHITECTURE.md:25 | No device status model; only simulated board power badge in AppHeader. |
| 5.1-IC6 | Serial monitor. | Not implemented | frontend/src/features/code/SerialMonitor.jsx:10 | Serial monitor exists for simulated firmware only (reusable UI); no physical-device stream. |
| 5.1-IC7 | Hardware exercise validation. | Not implemented | docs/ARCHITECTURE.md:25 | No hardware exercise validation; validator evaluates simulator state only. |
| 5.1-SI1 | Device discovery. | Not implemented | docs/ARCHITECTURE.md:25 | No local companion service or Web Serial layer exists. |
| 5.1-SI2 | Port selection. | Not implemented | docs/ARCHITECTURE.md:25 | No port selection UI or API. |
| 5.1-SI3 | Connection status. | Not implemented | docs/ARCHITECTURE.md:25 | No device connection status. |
| 5.1-SI4 | Serial input/output. | Not implemented | frontend/src/features/code/SerialMonitor.jsx:10 | Serial I/O only to simulated sketch; no companion/device transport. |
| 5.1-SI5 | Firmware build orchestration. | Not implemented | docs/CONTRACTS.md:420 | No build orchestration; cloud compilation deferred by CONTRACTS §13. |
| 5.1-SI6 | Upload progress. | Not implemented | docs/CONTRACTS.md:420 | No upload, so no upload progress. |
| 5.1-SI7 | Diagnostic messages. | Not implemented | docs/ARCHITECTURE.md:25 | No device diagnostics; only simulator circuit warnings. |
| 5.1-SR1 | Explicit user permission before device access. | Blocked by a dependency | docs/ARCHITECTURE.md:25 | Blocked on hardware integration framework (Web Serial or companion) not built. |
| 5.1-SR2 | Strict device and port selection. | Blocked by a dependency | docs/ARCHITECTURE.md:25 | Blocked on hardware integration framework (Web Serial or companion) not built. |
| 5.1-SR3 | No arbitrary command execution from remote content. | Blocked by a dependency | docs/ARCHITECTURE.md:25 | Blocked on hardware integration framework (Web Serial or companion) not built. |
| 5.1-SR4 | Sandboxed build processes. | Blocked by a dependency | docs/CONTRACTS.md:420 | Blocked on firmware build service, deferred per CONTRACTS §13. |
| 5.1-SR5 | Resource and time limits. | Blocked by a dependency | docs/CONTRACTS.md:420 | Blocked on firmware build/upload service and device framework, neither built. |
| 5.1-SR6 | Clear device disconnect handling. | Blocked by a dependency | docs/ARCHITECTURE.md:25 | Blocked on hardware integration framework (Web Serial or companion) not built. |
| 5.1-AC1 | Learners can connect supported devices. | Not implemented | docs/ARCHITECTURE.md:25 | Learners cannot connect any physical device. |
| 5.1-AC2 | Device connection failures provide actionable errors. | Not implemented | docs/ARCHITECTURE.md:25 | No device connection path, hence no connection-failure errors. |
| 5.1-AC3 | Supported firmware can be compiled and uploaded. | Not implemented | docs/CONTRACTS.md:420 | Compilation/upload absent; cloud compilation deferred (CONTRACTS §13, README deviations). |
| 5.1-AC4 | Serial output can be viewed inside VoltQuest. | Not implemented | frontend/src/features/code/SerialMonitor.jsx:10 | Only simulated serial output viewable; tested SerialMonitor reusable for device stream. |
| 5.1-AC5 | Physical device exercises are clearly distinguished from simulated exercises. | Blocked by a dependency | docs/ARCHITECTURE.md:25 | No physical-device exercises exist yet; blocked on hardware framework. |
| 5.1-AC6 | Hardware integration does not compromise the web application's security. | Blocked by a dependency | docs/ARCHITECTURE.md:25 | Blocked on hardware integration framework; nothing to assess yet. |

### §5.2 Electronics Simulator Improvements

| ID | Requirement | Status | Evidence | Note |
| --- | --- | --- | --- | --- |
| 5.2-F1 | Virtual oscilloscope. | Not implemented | docs/CONTRACTS.md:420 | Virtual oscilloscope explicitly deferred (CONTRACTS §13); no scope code found. |
| 5.2-F2 | Logic analyzer. | Not implemented | docs/CONTRACTS.md:420 | No logic analyzer; searched "logic analy", waveform, timeline in frontend. |
| 5.2-F3 | Voltage and current probes. | Implemented, insufficiently tested | frontend/src/canvas/useCanvasInteractions.js:70; frontend/src/features/workspace/Inspector.jsx:25 | Hover shows net voltage; inspector shows part V/I/P. Tooltip/inspector content untested; no placeable persistent probes. |
| 5.2-F4 | Component property inspector. | Implemented, insufficiently tested | frontend/src/features/workspace/Inspector.jsx:28 | Property editors render from registry; no UI test edits props through Inspector. |
| 5.2-F5 | Circuit validation. | Implemented and verified | frontend/src/engine/circuit/evaluate.js:740; frontend/src/engine/circuit/evaluate.test.js::reports a 5V-to-GND short as an error and an event | Shorts, no ground, backwards LEDs, overloads detected and tested. |
| 5.2-F6 | Interactive measurement. | Implemented, insufficiently tested | frontend/src/features/workspace/Inspector.jsx:25; frontend/src/canvas/useCanvasInteractions.js:97 | Live DC readouts on select/hover; measurement UI untested; engine values tested. |
| 5.2-F7 | Signal visualization. | Not implemented | frontend/src/engine/circuit/evaluate.js:750 | DC operating-point solver only; no time-series or signal plots in electronics sandbox. |
| 5.2-F8 | Circuit templates. | Implemented, incomplete | frontend/src/features/sandbox/SandboxPage.jsx:28 | Only remix-from-level and showcase fork; no circuit template gallery. |
| 5.2-F9 | Saved experiments. | Implemented and verified | frontend/src/features/sandbox/SandboxPage.jsx:91; frontend/src/features/sandbox/SandboxPage.test.jsx::saves a new project and opens its server ID with the same code and saved state | Backend CRUD also tested: backend/tests/test_projects_showcase.py::test_project_crud. |
| 5.2-AEF1 | RC circuit response. | Not implemented | frontend/src/engine/circuit/evaluate.js:747 | DC-only solver: capacitors are open circuits; no transient RC response. |
| 5.2-AEF2 | Transistor switching. | Implemented and verified | frontend/src/engine/circuit/models.js:214; frontend/src/engine/circuit/evaluate.test.js::an NPN saturates and runs a DC motor from a HIGH pin | NPN switching modeled at DC operating points. |
| 5.2-AEF3 | Digital logic. | Implemented and verified | frontend/src/engine/computer/logic.js:61; frontend/src/engine/computer/computer.test.js::computes every basic gate row and every selector input | Lives in computer-architecture bench, not breadboard simulator. |
| 5.2-AEF4 | PWM signals. | Implemented and verified | frontend/src/engine/circuit/evaluate.js:118; frontend/src/engine/circuit/evaluate.test.js::PWM averages over the duty cycle instead of averaging the pin voltage | PWM effects averaged; no PWM waveform display. |
| 5.2-AEF5 | Basic filters. | Not implemented | frontend/src/engine/circuit/evaluate.js:747 | No AC/transient analysis, so no filter behaviour; capacitors ignored. |
| 5.2-AEF6 | Sensor input simulation. | Implemented and verified | frontend/src/engine/circuit/models.js:92; frontend/src/engine/circuit/evaluate.test.js::an LDR changes resistance with its light-level control | Pots, buttons, LDR, sensor controls drive inputs. |
| 5.2-AC1 | Learners can measure circuit signals. | Implemented, insufficiently tested | frontend/src/features/workspace/Inspector.jsx:25; frontend/src/canvas/geometry.js:290 | DC values readable via inspector/hover; UI untested; no time-domain signal measurement. |
| 5.2-AC2 | Measurements update when circuit parameters change. | Implemented and verified | frontend/src/engine/circuit/evaluate.js:306; frontend/src/engine/circuit/evaluate.test.js::a 10 kΩ pot across 5V/GND puts the wiper at 25 % of the supply | Engine re-evaluates on control changes; UI readout untested. |
| 5.2-AC3 | Simulation limitations are documented. | Implemented and verified | frontend/src/engine/circuit/evaluate.js:750; frontend/src/engine/circuit/evaluate.test.js::reports an unpowered module and notes that capacitors are DC-only | DC-only limit in-app and docs/ARCHITECTURE.md:109; README documents interpreter subset. |
| 5.2-AC4 | Invalid circuits produce useful feedback. | Implemented and verified | frontend/src/engine/circuit/evaluate.js:740; frontend/src/engine/circuit/evaluate.test.js::warns when nothing is connected to GND | Warnings carry message plus hint. |
| 5.2-AC5 | Saved experiments can be reopened. | Implemented and verified | frontend/src/features/sandbox/SandboxPage.jsx:91; frontend/src/features/sandbox/SandboxPage.test.jsx::opens an owned cached project offline and offers its newer draft | Save then reopen by server ID also tested. |

### §5.3 Networking Simulator Improvements

| ID | Requirement | Status | Evidence | Note |
| --- | --- | --- | --- | --- |
| 5.3-PF1 | VLAN configuration. | Implemented and verified | frontend/src/engine/network/cli.js:339; frontend/src/engine/network/network.test.js::isolates VLANs, carries them over an 802.1Q trunk and creates missing access VLANs |  |
| 5.3-PF2 | Trunk ports. | Implemented and verified | frontend/src/engine/network/cli.js:388; frontend/src/engine/network/network.test.js::isolates VLANs, carries them over an 802.1Q trunk and creates missing access VLANs | Native VLAN and allowed list supported. |
| 5.3-PF3 | STP fundamentals. | Implemented, incomplete | frontend/src/engine/network/sim.js:341 | STP taught in course text; not simulated. Loop hop-guard drop note explains absence (NETWORKING.md simplifications). |
| 5.3-PF4 | IPv6 addressing. | Not implemented | frontend/src/features/networking/NetworkingPage.jsx:54 | Engine IPv4-only; disclosure says no IPv6; only passing course mentions. |
| 5.3-PF5 | DHCP. | Implemented and verified | frontend/src/engine/network/sim.js:554; frontend/src/engine/network/network.test.js::leases addresses with DORA, skipping excluded ones, and lists the bindings | No DHCP relay. |
| 5.3-PF6 | DNS. | Implemented and verified | frontend/src/engine/network/sim.js:449; frontend/src/engine/network/network.test.js::resolves names, loads the web page, and filters it with an extended access list | A records only. |
| 5.3-PF7 | Static routing. | Implemented and verified | frontend/src/engine/network/sim.js:109; frontend/src/engine/network/network.test.js::needs routes in both directions; static and default routes complete the path |  |
| 5.3-PF8 | OSPF improvements. | Implemented, incomplete | frontend/src/engine/network/sim.js:154; frontend/src/engine/network/network.test.js::forms OSPF adjacencies, installs O routes and can originate a default route | OSPF tested but single-area, cost 1, no DR/BDR, timers or multi-area. |
| 5.3-PF9 | ACL and firewall rules. | Implemented and verified | frontend/src/engine/network/sim.js:221; frontend/src/engine/network/network.test.js::resolves names, loads the web page, and filters it with an extended access list | Standard/extended/named ACLs plus NAT; no stateful firewall. |
| 5.3-PF10 | Packet inspection. | Implemented and verified | frontend/src/features/networking/SimulationPanel.jsx:47; frontend/src/features/networking/networkLab.test.jsx::runs desktop commands and replays every frame in simulation mode |  |
| 5.3-PF11 | Network troubleshooting. | Implemented and verified | frontend/src/engine/network/checks.js:14; frontend/src/features/networking/networkingContent.test.js::builds every lab, fails at least one goal at the start, and passes all goals with the solution | Fault-fix labs with ping/tracert/show tools. |
| 5.3-PV1 | Packet source and destination. | Implemented and verified | frontend/src/features/networking/SimulationPanel.jsx:40; frontend/src/features/networking/networkLab.test.jsx::runs desktop commands and replays every frame in simulation mode |  |
| 5.3-PV2 | Protocol information. | Implemented and verified | frontend/src/features/networking/SimulationPanel.jsx:41; frontend/src/features/networking/networkLab.test.jsx::runs desktop commands and replays every frame in simulation mode |  |
| 5.3-PV3 | Encapsulation layers. | Implemented and verified | frontend/src/engine/network/sim.js:291; frontend/src/features/networking/networkLab.test.jsx::runs desktop commands and replays every frame in simulation mode | Headers listed outermost first. |
| 5.3-PV4 | Routing decisions. | Implemented, insufficiently tested | frontend/src/engine/network/sim.js:537 | Per-hop route-choice notes exist; no test asserts them (routing outcomes are tested). |
| 5.3-PV5 | Packet drops. | Implemented and verified | frontend/src/engine/network/sim.js:341; frontend/src/engine/network/network.test.js::stops a cabled switching loop with the hop guard instead of running forever | VLAN/ACL/ARP drop notes exist but only hop-guard drop note asserted. |
| 5.3-PV6 | Configuration errors. | Implemented, insufficiently tested | frontend/src/engine/network/sim.js:343 | Per-packet config-error notes (VLAN not allowed, ACL deny) not asserted in tests. |
| 5.3-AC1 | Learners can configure supported network components. | Implemented and verified | frontend/src/engine/network/cli.js:225; frontend/src/features/networking/networkLab.test.jsx::configures a router from its command line and checks the lab goals |  |
| 5.3-AC2 | Simulator behavior matches documented rules. | Implemented and verified | docs/NETWORKING.md:52; frontend/src/features/networking/networkingContent.test.js::replays every lesson example exactly as printed | network.test.js covers each documented rule. |
| 5.3-AC3 | Packet paths can be inspected. | Implemented and verified | frontend/src/engine/network/sim.js:636; frontend/src/features/networking/networkLab.test.jsx::runs desktop commands and replays every frame in simulation mode | tracert also tested in network.test.js. |
| 5.3-AC4 | Incorrect configurations generate meaningful diagnostics. | Implemented and verified | frontend/src/engine/network/cli.js:116; frontend/src/engine/network/network.test.js::accepts abbreviations, prints the router replies, and rejects ambiguous or invalid input | Lab goals report failing checks too. |
| 5.3-AC5 | Unsupported protocol behavior is explicitly identified. | Implemented and verified | frontend/src/features/networking/NetworkingPage.jsx:54; frontend/src/engine/network/network.test.js::accepts abbreviations, prints the router replies, and rejects ambiguous or invalid input | Disclosure lists unsupported features; unsupported commands rejected, never silently accepted. |

### §5.4 MATLAB-Style Computing Environment

| ID | Requirement | Status | Evidence | Note |
| --- | --- | --- | --- | --- |
| 5.4-F1 | Improved code editor. | Implemented and verified | frontend/src/features/matlab/matlabSyntax.js:91; frontend/src/features/matlab/matlab.test.jsx::checks code with the browser parser, marks desktop-only calls and edits selected lines | Highlighting, code check, comment/indent. |
| 5.4-F2 | Variable explorer. | Implemented and verified | frontend/src/features/matlab/MatlabIde.jsx:282; frontend/src/features/matlab/matlab.test.jsx::executes exact edited source in the desktop, fills the workspace and figure and exports real results |  |
| 5.4-F3 | Execution history. | Implemented and verified | frontend/src/features/matlab/MatlabIde.jsx:134; frontend/src/features/matlab/matlab.test.jsx::runs Command Window entries against the last run by replaying only successful commands | Command History with arrow-key recall. |
| 5.4-F4 | Plot management. | Implemented, incomplete | frontend/src/features/matlab/MatlabFigure.jsx:38 | Single figure only; no multiple-figure management or figure export. |
| 5.4-F5 | Matrix visualization. | Implemented, incomplete | frontend/src/features/matlab/MatlabIde.jsx:40 | Workspace previews up to 3x3 values as text; no matrix grid/heatmap view. |
| 5.4-F6 | Function documentation. | Implemented and verified | frontend/src/features/matlab/FunctionReference.jsx:8; frontend/src/features/matlab/matlab.test.jsx::offers searchable course stages and a reference with explicit browser and desktop scopes | 244-entry reference; examples tested via matlabSyntax.test.js. |
| 5.4-F7 | Notebook-style experimentation. | Implemented, incomplete | frontend/src/features/matlab/useMatlabNotebook.js:123 | "Notebook" is saved script plus notes and Command Window replay; no cells or inline outputs. |
| 5.4-F8 | Exportable experiment results. | Implemented and verified | frontend/src/features/matlab/useMatlabNotebook.js:164; frontend/src/features/matlab/matlab.test.jsx::executes exact edited source in the desktop, fills the workspace and figure and exports real results | Results JSON export. |
| 5.4-AC1 | Block-based system modeling. | Not implemented | docs/MATLAB.md:85 | No Simulink/block editor; status bar states not MATLAB/Simulink. |
| 5.4-AC2 | Basic signal processing. | Implemented, incomplete | frontend/src/engine/matlab/functions.js:17; frontend/src/features/matlab/content.test.js::executes the complete matlab-signals starter with its numerical assertions | conv filtering works; no fft/filter, so frequency analysis cannot run in browser. |
| 5.4-AC3 | Numerical optimization. | Implemented and verified | frontend/src/engine/matlab/functions.js:22; frontend/src/features/matlab/content.test.js::executes the complete matlab-optimization starter with its numerical assertions | Grid-search and fzero only; no fminsearch/fmincon. |
| 5.4-AC4 | Differential equation experiments. | Implemented and verified | content/matlab.json:2566; frontend/src/features/matlab/content.test.js::executes the complete matlab-ode starter with its numerical assertions | Hand-written Euler loops; ode45 rejected explicitly. |
| 5.4-AC5 | Data analysis workflows. | Implemented and verified | frontend/src/engine/matlab/functions.js:69; frontend/src/engine/matlab/model.test.js::uses MATLAB reduction dimensions and sample/population variance | polyfit/interp1/statistics; matlab-data starter executed. |
| 5.4-AC6 | Learners can execute supported numerical operations. | Implemented and verified | frontend/src/engine/matlab/model.js:23; frontend/src/engine/matlab/model.test.js::handles precedence, negative array entries, fractional literals and element operators | 73 executable functions. |
| 5.4-AC7 | Errors include relevant source context. | Implemented and verified | frontend/src/engine/matlab/parser.js:48; frontend/src/features/matlab/matlab.test.jsx::exposes code errors without reusing results or losing the editor | Errors prefixed with line number. |
| 5.4-AC8 | Plots can be saved or exported. | Implemented, incomplete | frontend/src/features/matlab/useMatlabNotebook.js:165 | Plot data exported inside results JSON; no PNG/SVG figure save. |
| 5.4-AC9 | Experiment state can be restored. | Implemented and verified | frontend/src/features/matlab/useMatlabNotebook.js:130; frontend/src/features/matlab/matlab.test.jsx::saves unfinished code, loads only after confirmation and exports the exact notebook | Restores code and notes; results recomputed by rerun. |
| 5.4-AC10 | Execution limits prevent resource exhaustion. | Implemented and verified | frontend/src/features/matlab/runner.js:20; frontend/src/features/matlab/runner.test.js::terminates on cancellation, deadline, worker errors and construction errors | Operation/size limits also tested in model.test.js. |

### §5.5 Drone and Robotics Simulator

| ID | Requirement | Status | Evidence | Note |
| --- | --- | --- | --- | --- |
| 5.5-F1 | Mission planning. | Implemented, incomplete | frontend/src/features/drone/DroneBench.jsx:151 | Drone gate-course editor (untested) and robotics single goal; no sequenced mission planner. |
| 5.5-F2 | Waypoint navigation. | Implemented, incomplete | frontend/src/engine/robotics/model.js:98; frontend/src/engine/robotics/model.test.js::reaches an off-axis goal, reports success and stays stopped | Single-goal waypoint only; no multi-waypoint route or autonomous drone navigation. |
| 5.5-F3 | Telemetry visualization. | Implemented, insufficiently tested | frontend/src/features/drone/DroneBench.jsx:130 | Blackbox plots and telemetry strip exist; no UI test renders them. |
| 5.5-F4 | GPS simulation. | Not implemented | frontend/src/engine/drone/document.js:16 | GPS part is mass/connector placeholder; DRONE.md says GPS fixes not implemented. |
| 5.5-F5 | Sensor calibration. | Implemented, incomplete | frontend/src/engine/drone/dynamics.js:154 | Gyro bias/scale error modeled; no calibration workflow or exercise. |
| 5.5-F6 | Battery state. | Implemented and verified | frontend/src/engine/drone/electrical.js:43; frontend/src/engine/drone/drone.test.js::cuts off an exhausted pack, resets a browned-out FC and burns an undersized ESC | SOC, sag, cutoff modeled. |
| 5.5-F7 | Flight logs. | Implemented and verified | frontend/src/engine/drone/dynamics.js:161; frontend/src/engine/drone/drone.test.js::the player-written PID responds to a scripted disturbance | In-memory 60 s blackbox; not exportable or persisted. |
| 5.5-F8 | Mission replay. | Implemented and verified | frontend/src/engine/sim/controller.js:623; frontend/src/engine/drone/drone.test.js::captures every input inside a telemetry interval and replays its exact trajectory |  |
| 5.5-F9 | Obstacle avoidance exercises. | Implemented, incomplete | frontend/src/engine/robotics/model.js:59; frontend/src/engine/robotics/model.test.js::blocks a waypoint at the sensor threshold and does not invent a detour | Stop-at-obstacle and collisions only; no avoidance exercise or detour planning. |
| 5.5-F10 | Control-system experiments. | Implemented and verified | frontend/src/engine/runtime/libraries/flight.js:71; frontend/src/engine/drone/drone.test.js::the player-written PID responds to a scripted disturbance | PID gains editable in sketch. |
| 5.5-AC1 | Learners can create and execute simulated missions. | Implemented, incomplete | frontend/src/features/drone/DroneBench.jsx:151; frontend/src/engine/drone/drone.test.js::BOM and model change with both materially different builds completing the course | Execution tested; mission creation limited to gate list (untested) or one robotics goal. |
| 5.5-AC2 | Telemetry is recorded. | Implemented and verified | frontend/src/engine/drone/dynamics.js:161; frontend/src/engine/drone/drone.test.js::the player-written PID responds to a scripted disturbance | Blackbox rows asserted. |
| 5.5-AC3 | Mission failures provide diagnostic information. | Implemented and verified | frontend/src/engine/drone/electrical.js:58; frontend/src/engine/drone/drone.test.js::bench safety, receiver loss and high-throttle arming are enforced | Crash/brownout/overload explanations; robotics reports blocked status. |
| 5.5-AC4 | Flight logs can be replayed. | Implemented and verified | frontend/src/engine/sim/controller.js:623; frontend/src/engine/drone/drone.test.js::replays a seed and input timeline identically across advance chunk sizes | Replay re-simulates recorded inputs; needs same doc and sketch. |
| 5.5-AC5 | Simulation and physical flight behavior are clearly distinguished. | Implemented and verified | frontend/src/features/drone/exportPack.js:17; frontend/src/features/drone/exportPack.test.js::exports the actual wiring and custom specifications with escaped user text | Checklist states simulator APIs; configurator says teaching model. |

### §5.6 Cybersecurity Learning Environment

| ID | Requirement | Status | Evidence | Note |
| --- | --- | --- | --- | --- |
| 5.6-F1 | Security event analysis. | Implemented, incomplete | frontend/src/engine/cybersecurity/model.js:127 | Per-request findings/traces inspectable; no security event stream or alert analysis. |
| 5.6-F2 | Log investigation. | Not implemented | frontend/src/engine/cybersecurity/model.js:115 | No log datasets or log investigation; grep for log/audit/SIEM empty. |
| 5.6-F3 | Basic SIEM concepts. | Not implemented | frontend/src/engine/cybersecurity/model.js:115 | No SIEM concepts in code or content/cybersecurity.json. |
| 5.6-F4 | Incident response exercises. | Not implemented | frontend/src/engine/cybersecurity/model.js:115 | No incident response exercises; labs are web-vulnerability fix labs. |
| 5.6-F5 | Network traffic inspection. | Implemented and verified | frontend/src/features/cybersecurity/CyberConsole.jsx:132; frontend/src/features/cybersecurity/cybersecurity.test.jsx::runs terminal requests, shows leaked data in DevTools and invalidates verification on a defense change | HTTP-level; packet-level in networking simulator. |
| 5.6-F6 | Vulnerability identification. | Implemented and verified | frontend/src/engine/cybersecurity/model.js:127; frontend/src/engine/cybersecurity/model.test.js::produces observable evidence from its probe, then contains it with defenses | Ten web vulnerability classes. |
| 5.6-F7 | Threat hunting scenarios. | Not implemented | frontend/src/engine/cybersecurity/model.js:115 | No threat hunting scenarios in code or content. |
| 5.6-F8 | Security configuration challenges. | Implemented and verified | frontend/src/engine/cybersecurity/scenarios.js:101; frontend/src/engine/cybersecurity/model.test.js::fails its initially vulnerable regression matrix and passes after remediation | Nine configurable defenses with regression checks. |
| 5.6-SR1 | Isolated execution environments. | Implemented and verified | frontend/src/features/cybersecurity/inspectHtml.js:27; frontend/src/features/cybersecurity/console.test.js::parses unencoded markup into element nodes with attributes, never executing them | In-browser pure model; no network, filesystem or script execution. |
| 5.6-SR2 | Synthetic datasets and simulated targets. | Implemented and verified | frontend/src/engine/cybersecurity/model.js:37; frontend/src/engine/cybersecurity/model.test.js::enforces the full actor/object matrix and does not leak a record in error bodies | Fictional shop fixtures only. |
| 5.6-SR3 | No unauthorized external scanning. | Implemented and verified | frontend/src/features/cybersecurity/curl.js:36; frontend/src/features/cybersecurity/console.test.js::rejects other hosts, unknown flags and non-object bodies | SSRF uses fixed fixtures, no egress. |
| 5.6-SR4 | No real credential collection. | Implemented, insufficiently tested | frontend/src/engine/cybersecurity/model.js:37 | By design: no login/password inputs, public fixture session cookies; no test guards it. |
| 5.6-SR5 | Explicit scope restrictions for exercises. | Implemented and verified | frontend/src/features/cybersecurity/curl.js:36; frontend/src/features/cybersecurity/cybersecurity.test.jsx::reports malformed and foreign terminal commands without a response | Lab scope limited to local shop host; courses teach authorized scope. |
| 5.6-SR6 | Resource and network isolation. | Implemented and verified | frontend/src/engine/cybersecurity/model.js:22; frontend/src/engine/cybersecurity/model.test.js::distinguishes unsupported routes and methods and rejects malformed/bounded inputs | Request size bounds; no network access. |
| 5.6-AC1 | Exercises operate within their defined lab scope. | Implemented and verified | frontend/src/features/cybersecurity/curl.js:36; frontend/src/features/cybersecurity/console.test.js::rejects other hosts, unknown flags and non-object bodies |  |
| 5.6-AC2 | Learners can inspect synthetic security events. | Implemented, incomplete | frontend/src/features/cybersecurity/CyberConsole.jsx:132 | Synthetic HTTP exchanges/findings inspectable; no synthetic security event or log dataset. |
| 5.6-AC3 | Investigation steps can be evaluated. | Implemented, insufficiently tested | frontend/src/features/cybersecurity/CyberLab.jsx:28 | Investigation milestones untested; regression-check evaluation is tested. |
| 5.6-AC4 | Labs reset to a known state. | Implemented and verified | frontend/src/features/cybersecurity/useCyberNotebook.js:102; frontend/src/features/cybersecurity/cybersecurity.test.jsx::applies a stateful privilege change through the terminal and resets it when a defense changes |  |
| 5.6-AC5 | Safety boundaries are enforced server-side. | Not implemented | frontend/src/engine/cybersecurity/model.js:115 | Boundaries are client-side only; model has no backend. Moot today, required if labs gain server execution. |

### §5.7 HPC and Computer Architecture Improvements

| ID | Requirement | Status | Evidence | Note |
| --- | --- | --- | --- | --- |
| 5.7-F1 | CPU cache visualization. | Implemented and verified | frontend/src/engine/hpc/model.js:87; frontend/src/engine/hpc/model.test.js::models LRU replacement and explains row/column locality with the same checksum | Per-access hit/miss rows in shared result table. |
| 5.7-F2 | Memory hierarchy simulation. | Implemented, incomplete | frontend/src/engine/hpc/model.js:87 | Single-level fully associative LRU; no L1/L2/L3/DRAM hierarchy. |
| 5.7-F3 | Parallel workload profiling. | Implemented and verified | frontend/src/engine/hpc/model.js:180; frontend/src/engine/hpc/model.test.js::assigns every task once and changes load balance without changing useful work | Modeled worker loads/utilization, not measured profiling. |
| 5.7-F4 | Thread scheduling visualization. | Implemented, insufficiently tested | frontend/src/features/hpc/HpcLab.jsx:17; frontend/src/engine/hpc/model.js:180 | Schedule data engine-tested (model.test.js load-balance test); bar visualization rendering untested. |
| 5.7-F5 | Benchmark comparisons. | Implemented and verified | frontend/src/engine/hpc/model.js:111; frontend/src/engine/hpc/model.test.js::analyzes actual supplied samples with median, spread and explicit warm-up | Baseline vs candidate medians and speedup. |
| 5.7-F6 | GPU architecture education. | Implemented and verified | content/cuda.json:380; frontend/src/features/cuda/cuda.test.jsx::ships ten CUDA courses with self-contained programs and valid exams | Reading-only CUDA track; no GPU simulation. |
| 5.7-F7 | Scaling analysis. | Implemented and verified | frontend/src/engine/hpc/model.js:196; frontend/src/engine/hpc/model.test.js::computes Amdahl and Roofline independently at resource boundaries |  |
| 5.7-F8 | Performance bottleneck identification. | Implemented, incomplete | frontend/src/engine/hpc/model.js:198 | Roofline ceiling, ridge, misses, utilization shown; no explicit memory/compute-bound classification. |
| 5.7-AC1 | Benchmark results include environment metadata. | Implemented, incomplete | frontend/src/features/hpc/useHpcNotebook.js:87 | Result export holds parameters only; no compiler/CPU/flags metadata. Native OpenMP examples print max_threads. |
| 5.7-AC2 | Simulated performance is labeled as simulated. | Implemented and verified | frontend/src/features/hpc/HpcIde.jsx:31; frontend/src/features/hpc/hpc.test.jsx::works like a C/C++ workbench: drafts, generated build files, diffs, run log and a project archive | States browser model, not compiled or timed. |
| 5.7-AC3 | Real execution and simulation results are distinguished. | Implemented and verified | frontend/src/features/hpc/HpcIde.jsx:221; frontend/src/features/hpc/hpc.test.jsx::works like a C/C++ workbench: drafts, generated build files, diffs, run log and a project archive | Native timing only on learner machine; browser labelled model. |
| 5.7-AC4 | Learners can compare optimization strategies. | Implemented and verified | frontend/src/engine/hpc/model.js:142; frontend/src/engine/hpc/model.test.js::assigns every task once and changes load balance without changing useful work | Tiling, schedules, reduction strategies compared. |
| 5.7-AC5 | Results are reproducible within documented constraints. | Implemented and verified | frontend/src/engine/hpc/model.js:231; frontend/src/features/hpc/runner.test.js::runs the same numerical experiment when a Worker is unavailable | Deterministic model; exact-value assertions; constraints in docs/HPC.md. |

### §6.1 Role and Permission System

| ID | Requirement | Status | Evidence | Note |
| --- | --- | --- | --- | --- |
| 6.1-R1 | Learner. | Implemented, incomplete | backend/app/db/models.py:34 | Every Player is implicitly a learner. No role field or role model. |
| 6.1-R2 | Educator. | Not implemented | backend/app/db/models.py:34; docs/CONTRACTS.md:419 | No role column, table or permission checks for Educator. Educator Portal is explicitly deferred. |
| 6.1-R3 | Mentor. | Not implemented | backend/app/db/models.py:34; docs/CONTRACTS.md:419 | No role column, table or permission checks for Mentor. Educator Portal is explicitly deferred. |
| 6.1-R4 | Classroom administrator. | Not implemented | backend/app/db/models.py:34; docs/CONTRACTS.md:419 | No role column, table or permission checks for Classroom administrator. Educator Portal is explicitly deferred. |
| 6.1-R5 | Platform administrator. | Not implemented | backend/app/db/models.py:34; docs/CONTRACTS.md:419 | No role column, table or permission checks for Platform administrator. Educator Portal is explicitly deferred. |
| 6.1-AC1 | Users can hold permitted roles. | Not implemented | backend/app/db/models.py:34; docs/CONTRACTS.md:419 | No role storage, assignment or server-side permission checks. |
| 6.1-AC2 | Educators cannot access unrelated private classrooms. | Blocked by a dependency | backend/app/db/models.py:34 | Depends on roles (6.1-R2) and classrooms (6.2-R1). |
| 6.1-AC3 | Learners cannot modify grades. | Blocked by a dependency | backend/app/services/progress.py:78 | Depends on grades (6.3-AC5). Campaign stars and XP are learner-reported via POST /progress/complete. |
| 6.1-AC4 | Administrative actions are auditable. | Blocked by a dependency | backend/app/services/audit.py | An audit log exists (3.5-R7); administrative actions depend on roles (6.1). |
| 6.1-AC5 | Role changes require appropriate authorization. | Blocked by a dependency | backend/app/db/models.py:34 | Depends on role storage (6.1-AC1). |

### §6.2 Classroom Management

| ID | Requirement | Status | Evidence | Note |
| --- | --- | --- | --- | --- |
| 6.2-R1 | Create classrooms. | Not implemented | docs/CONTRACTS.md:419 | No classroom model or routes. Educator Portal (classes/assignments) is explicitly deferred. |
| 6.2-R2 | Invite learners. | Not implemented | backend/app/db/models.py:121 | No invitations. AgentAccess token_hash plus expires_at is a reusable expiring-token pattern. |
| 6.2-R3 | Manage enrollment. | Not implemented | docs/CONTRACTS.md:419 | No enrollment model. |
| 6.2-R4 | Assign learning paths. | Blocked by a dependency | docs/CONTRACTS.md:419 | Depends on classrooms (6.2-R1) and a §3.1 learning-path entity. |
| 6.2-R5 | Organize learning groups. | Not implemented | docs/CONTRACTS.md:419 | No learning-group model. |
| 6.2-R6 | Monitor class progress. | Blocked by a dependency | backend/app/services/course_progress.py | Server-side course progress exists; depends on classrooms (6.2). |
| 6.2-R7 | View assignment completion. | Blocked by a dependency | docs/CONTRACTS.md:419 | Depends on assignments (6.3-AC1). |
| 6.2-R8 | Review learner portfolios. | Blocked by a dependency | docs/CONTRACTS.md:419 | Depends on classrooms (6.2-R1) and portfolios (4.4-AC5). |
| 6.2-AC1 | Classroom membership is permission-controlled. | Blocked by a dependency | backend/app/db/models.py:34 | Depends on roles (6.1-AC1) and classrooms (6.2-R1). |
| 6.2-AC2 | Enrollment invitations can expire. | Not implemented | backend/app/db/models.py:121 | No invitations. AgentAccess.expires_at shows expiry handling to reuse. |
| 6.2-AC3 | Learners can belong to multiple classrooms. | Not implemented | docs/CONTRACTS.md:419 | No classroom membership model. |
| 6.2-AC4 | Classroom progress is calculated independently from global progress. | Blocked by a dependency | frontend/src/features/courses/progress.js:4; backend/app/db/models.py:62 | Depends on classrooms and server-side course and exam progress (§3.2). Only campaign Progress is server-side. |

### §6.3 Assignment Management

| ID | Requirement | Status | Evidence | Note |
| --- | --- | --- | --- | --- |
| 6.3-R1 | Existing courses. | Not implemented | docs/CONTRACTS.md:419 | No assignment model. Courses have stable ids and versions usable as targets. |
| 6.3-R2 | Existing assessments. | Not implemented | docs/CONTRACTS.md:419 | No assignment model. Course exams could be referenced by course id and version. |
| 6.3-R3 | Engineering challenges. | Not implemented | docs/CONTRACTS.md:419 | No assignment model. Campaign level ids and lab ids could be referenced. |
| 6.3-R4 | Capstone projects. | Blocked by a dependency | docs/CONTRACTS.md:419 | Depends on the capstone framework (4.4-AC1). |
| 6.3-R5 | Custom instructions. | Not implemented | docs/CONTRACTS.md:419 | No assignment model or custom-instruction field. |
| 6.3-R6 | Title. | Not implemented | docs/CONTRACTS.md:419 | No assignment model, so no title field. |
| 6.3-R7 | Description. | Not implemented | docs/CONTRACTS.md:419 | No assignment model, so no description field. |
| 6.3-R8 | Instructions. | Not implemented | docs/CONTRACTS.md:419 | No assignment model, so no instructions field. |
| 6.3-R9 | Due date. | Not implemented | docs/CONTRACTS.md:419 | No assignment model, so no due date field. |
| 6.3-R10 | Available resources. | Not implemented | docs/CONTRACTS.md:419 | No assignment model, so no available resources field. |
| 6.3-R11 | Submission requirements. | Not implemented | docs/CONTRACTS.md:419 | No assignment model, so no submission requirements field. |
| 6.3-R12 | Grading rubric. | Not implemented | docs/CONTRACTS.md:419 | No assignment model, so no grading rubric field. |
| 6.3-R13 | Maximum score. | Not implemented | docs/CONTRACTS.md:419 | No assignment model, so no maximum score field. |
| 6.3-R14 | Feedback settings. | Not implemented | docs/CONTRACTS.md:419 | No assignment model, so no feedback settings field. |
| 6.3-AC1 | Assignments can be created and distributed. | Not implemented | docs/CONTRACTS.md:419 | No assignment creation or distribution. |
| 6.3-AC2 | Learners can submit their work. | Not implemented | frontend/src/features/courses/ReadingTrack.jsx:150 | No learner submission path. Challenges only list 'Evidence to include'. |
| 6.3-AC3 | Submission timestamps are recorded. | Not implemented | docs/CONTRACTS.md:419 | No submissions, so no submission timestamps. |
| 6.3-AC4 | Late submissions are identifiable. | Not implemented | docs/CONTRACTS.md:419 | No due dates or submissions, so lateness cannot be detected. |
| 6.3-AC5 | Educators can review and grade submissions. | Blocked by a dependency | docs/CONTRACTS.md:419 | Depends on submissions (6.3-AC2) and an educator role (6.1-R2). |
| 6.3-AC6 | Grade changes are auditable. | Blocked by a dependency | backend/app/services/audit.py | Audit log exists; depends on grades (6.3-AC5). |

### §6.4 Educator Analytics

| ID | Requirement | Status | Evidence | Note |
| --- | --- | --- | --- | --- |
| 6.4-R1 | Enrollment. | Blocked by a dependency | docs/CONTRACTS.md:419 | Depends on classroom enrollment (6.2-R3). |
| 6.4-R2 | Completion rates. | Blocked by a dependency | backend/app/services/course_progress.py | Server-side course progress exists; depends on classrooms (6.2). |
| 6.4-R3 | Assessment performance. | Blocked by a dependency | backend/app/db/models.py CourseExamAttempt | Server-side attempt records exist; depends on classrooms (6.2). |
| 6.4-R4 | Competency progress. | Blocked by a dependency | search: mastery\|competenc\|proficien — no code hits | Depends on competency mastery (4.2). |
| 6.4-R5 | Assignment submissions. | Blocked by a dependency | docs/CONTRACTS.md:419 | Depends on assignment submissions (6.3-AC2). |
| 6.4-R6 | Learners requiring support. | Blocked by a dependency | docs/CONTRACTS.md:419 | Depends on classrooms, server-side progress and mastery signals (4.2). |
| 6.4-R7 | Classroom activity. | Blocked by a dependency | docs/CONTRACTS.md:419 | Depends on classrooms (6.2-R1) and server-side activity data. |
| 6.4-AC1 | Analytics respect classroom access permissions. | Blocked by a dependency | backend/app/db/models.py:34 | Depends on roles (6.1) and classrooms (6.2). |
| 6.4-AC2 | Educators can filter by course and time period. | Blocked by a dependency | docs/CONTRACTS.md:419 | Depends on analytics dashboards (6.4-R1..R7) over server-side progress. |
| 6.4-AC3 | Metrics have documented definitions. | Blocked by a dependency | docs/CONTRACTS.md:419 | Depends on analytics metrics (6.4-R1..R7). No educator metrics exist to define. |
| 6.4-AC4 | Learner data is not exposed to unauthorized educators. | Blocked by a dependency | backend/app/db/models.py:34 | Depends on roles (6.1) and classroom access control (6.2-AC1). |

### §7.1 AI Assistant Architecture

| ID | Requirement | Status | Evidence | Note |
| --- | --- | --- | --- | --- |
| 7.1-R1 | Provider adapters. | Implemented, incomplete | backend/app/services/assistant.py:149; backend/tests/test_assistant.py::test_context_and_locale_reach_openrouter_through_openai_sdk | No adapter interface: the OpenAI SDK is called inline in ask(). Only OpenAI-compatible endpoints can be swapped via AI_BASE_URL. |
| 7.1-R2 | Model selection. | Implemented and verified | backend/app/core/config.py:41; backend/tests/test_assistant.py::test_context_and_locale_reach_openrouter_through_openai_sdk | One model from AI_MODEL, asserted in the request. No per-task selection; the random free-model fallback list (assistant.py:20) is untested. |
| 7.1-R3 | Prompt management. | Implemented, incomplete | backend/app/services/assistant.py:73 | One hard-coded SYSTEM_PROMPT constant plus a locale suffix (line 134). No templates, registry or per-task prompts. |
| 7.1-R4 | Conversation management. | Implemented and verified | frontend/src/features/assistant/AssistantPanel.jsx:58; frontend/src/features/assistant/assistant.test.jsx::sends the latest edited project, selection and language with prior conversation | Ephemeral browser-held history, at most 8 messages, cleared on identity change. Never persisted server-side. |
| 7.1-R5 | Context retrieval. | Implemented, incomplete | frontend/src/features/assistant/context.js:7; frontend/src/features/assistant/context.test.js::captures unsaved code, actual inspector pins, lesson progress and live values without solutions or identity | Client snapshot of the circuit/drone workspace and lesson only. No server-side retrieval of learner, course or content context. |
| 7.1-R6 | Tool execution. | Implemented, incomplete | backend/app/api/mcp.py:68; backend/tests/test_mcp.py::test_initialize_tools_and_auth | The in-app assistant has no tools (assistant.py:84). MCP exposes eight tools to external coding agents only. |
| 7.1-R7 | Output validation. | Implemented and verified | backend/app/services/assistant.py:179; backend/tests/test_assistant.py::test_empty_answer_and_rate_budget | Basic checks only: non-empty string up to 12,000 chars, rendered as escaped text. No schema or content validation. |
| 7.1-R8 | Usage tracking. | Not implemented | backend/app/services/assistant.py:178 | response.usage is ignored. Searched usage, tokens, cost and AI request tables in the backend; nothing is recorded. |
| 7.1-R9 | Evaluation. | Not implemented | backend/tests/test_assistant.py:1 | No evaluation harness or datasets; tests mock the provider transport. Searched eval, regression and golden for the assistant. |

### §7.2 Context-Aware Tutoring

| ID | Requirement | Status | Evidence | Note |
| --- | --- | --- | --- | --- |
| 7.2-R1 | Current course. | Implemented, incomplete | frontend/src/features/assistant/context.js:29; frontend/src/features/assistant/context.test.js::captures %s context and objective text, excluding hints and reference code | Mode and title are sent, not a course id. The panel mounts only in WorkspacePage.jsx:194 and TutorialPage.jsx:79, not course pages. |
| 7.2-R2 | Current lesson. | Implemented and verified | frontend/src/features/assistant/context.js:47; frontend/src/features/assistant/context.test.js::captures unsaved code, actual inspector pins, lesson progress and live values without solutions or identity | Tutorial or campaign lesson summary, steps, concepts and completed steps are sent. Course and reading-track lessons have no assistant. |
| 7.2-R3 | Learning objectives. | Implemented and verified | frontend/src/features/assistant/context.js:49; frontend/src/features/assistant/context.test.js::captures %s context and objective text, excluding hints and reference code | Campaign objectives are sent with passed status; hints and reference solutions are excluded. |
| 7.2-R4 | Learner competency level. | Blocked by a dependency | frontend/src/features/assistant/context.js:6 | Depends on the §3.1/§4.2 competency framework, which is not built. The context deliberately omits player identity and XP level. |
| 7.2-R5 | Previous assessment mistakes. | Not implemented | frontend/src/features/courses/progress.js:5 | Course assessments store only attempt counts and percents locally. No per-question mistakes are recorded or sent to the assistant. |
| 7.2-R6 | Current simulator state, when available. | Implemented and verified | frontend/src/features/assistant/context.js:35; frontend/src/features/assistant/context.test.js::captures unsaved code, actual inspector pins, lesson progress and live values without solutions or identity | Status, diagnostics, serial, component values, nets and pins are sent; drone flight telemetry is also tested. |
| 7.2-R7 | Current project context. | Implemented and verified | frontend/src/features/assistant/context.js:30; frontend/src/features/assistant/assistant.test.jsx::sends the latest edited project, selection and language with prior conversation | Latest unsaved code, circuit, title and selection are sent with each question. Circuit and drone projects only. |
| 7.2-F1 | Concept explanations. | Implemented, insufficiently tested | backend/app/services/assistant.py:74; frontend/src/features/assistant/AssistantPanel.jsx:83 | The prompt says 'Explain why' and a starter asks to explain the selected part. Explanation quality is never evaluated. |
| 7.2-F2 | Step-by-step tutoring. | Implemented, insufficiently tested | backend/app/services/assistant.py:85 | The prompt instructs 'Guide with hints first' and a concrete next step. No structured step-by-step mode and no evaluation. |
| 7.2-F3 | Alternative explanations. | Implemented, incomplete | frontend/src/features/assistant/AssistantPanel.jsx:58 | Possible only by asking a follow-up that uses chat history. No prompt instruction or control for alternative explanations. |
| 7.2-F4 | Example generation. | Implemented, insufficiently tested | backend/app/services/assistant.py:85; frontend/src/features/assistant/assistant.test.jsx::escapes provider HTML and displays code as text | The prompt allows code examples when asked. Code-block rendering is tested; example generation itself is not evaluated. |
| 7.2-F5 | Knowledge summaries. | Not implemented | backend/app/services/assistant.py:73 | No summary feature or prompt instruction. Searched summary and summarize in the assistant code. |
| 7.2-F6 | Guided questions. | Implemented, incomplete | backend/app/services/assistant.py:80; frontend/src/features/assistant/AssistantPanel.jsx:83 | The prompt asks a focused question only when context is missing, plus three fixed starter prompts. No guided-questioning mode. |
| 7.2-F7 | Personalized study suggestions. | Not implemented | frontend/src/features/assistant/context.js:6 | No learner history, progress or recommendation logic reaches the assistant. Searched recommend, study plan and suggestion. |

### §7.3 AI Debugging Assistant

| ID | Requirement | Status | Evidence | Note |
| --- | --- | --- | --- | --- |
| 7.3-R1 | C and C++. | Implemented, incomplete | backend/app/services/assistant.py:88; frontend/src/features/workspace/WorkspacePage.jsx:194 | Arduino/ESP32 C++ teaching subset in the circuit workspace only. The iot-c, kernel and other C/C++ benches have no assistant. |
| 7.3-R2 | Python. | Implemented, incomplete | backend/app/services/assistant.py:89; frontend/src/features/assistant/context.test.js::captures unsaved code, actual inspector pins, lesson progress and live values without solutions or identity | Raspberry Pi GPIO Python subset only. Python, PyTorch and other notebook benches have no assistant. |
| 7.3-R3 | Embedded systems. | Implemented and verified | frontend/src/features/assistant/context.js:35; backend/tests/test_assistant.py::test_context_and_locale_reach_openrouter_through_openai_sdk | Board profile, resolved pins, MCU pin voltages and runtime diagnostics reach the provider. Six supported boards. |
| 7.3-R4 | Networking configurations. | Not implemented | frontend/src/features/workspace/WorkspacePage.jsx:194 | The networking lab does not mount AssistantPanel; only WorkspacePage and TutorialPage do. No network-config context builder. |
| 7.3-R5 | Electronics circuits. | Implemented and verified | frontend/src/features/assistant/context.js:44; frontend/src/features/assistant/context.test.js::captures unsaved code, actual inspector pins, lesson progress and live values without solutions or identity | Nets, node voltages, component currents, damage and burnt pins are sent; the prompt grounds answers in this snapshot. |
| 7.3-R6 | Numerical computing. | Not implemented | frontend/src/features/workspace/WorkspacePage.jsx:194 | The MATLAB and HPC numerical benches do not mount the assistant. No numerical-computing context builder exists. |
| 7.3-R7 | Robotics experiments. | Implemented, incomplete | frontend/src/features/assistant/context.js:54; frontend/src/features/assistant/context.test.js::shares bounded drone specifications, selected connectors and live flight without arbitrary metadata | Drone builds only. The robotics and vision benches have no assistant. |
| 7.3-R8 | Explain errors. | Implemented, insufficiently tested | frontend/src/features/assistant/context.js:37; backend/app/services/assistant.py:77 | Runtime errors and diagnostics are sent and referenced by the prompt. No test asserts diagnostics in the payload or explanation quality. |
| 7.3-R9 | Identify likely root causes. | Implemented, insufficiently tested | backend/app/services/assistant.py:76; frontend/src/features/assistant/AssistantPanel.jsx:83 | The prompt treats the snapshot as evidence; a starter asks why the circuit fails. Root-cause quality is never evaluated. |
| 7.3-R10 | Suggest debugging steps. | Implemented, insufficiently tested | backend/app/services/assistant.py:74 | The prompt asks for a small experiment and its expected result. Behavior is never evaluated. |
| 7.3-R11 | Explain proposed changes. | Implemented, insufficiently tested | backend/app/services/assistant.py:74 | The prompt says to explain why before suggesting. No structured change explanation or diff, and no evaluation. |
| 7.3-R12 | Distinguish verified findings from hypotheses. | Implemented, incomplete | backend/app/services/assistant.py:78 | The prompt forbids invented measurements and asks to state unknowns. Answers have no structured verified-versus-hypothesis labels. |
| 7.3-R13 | Reference relevant course material. | Not implemented | backend/app/services/assistant.py:73 | No course material lookup or links are supplied to the model. Searched course, citation and link in the assistant service. |
| 7.3-R14 | Avoid silently modifying learner work. | Implemented and verified | backend/app/services/assistant.py:84; backend/tests/test_mcp.py::test_invalid_wiring_does_not_mutate_and_public_changes_refused | The assistant returns text only. MCP edits need updated_at, touch private projects only and never overwrite an open tab. |

### §7.4 AI Project Reviewer

| ID | Requirement | Status | Evidence | Note |
| --- | --- | --- | --- | --- |
| 7.4-R1 | Requirements coverage. | Not implemented | backend/app/api/routes/assistant.py:20 | No AI project review endpoint, rubric or UI; only free-form circuit chat. Searched review, rubric and feedback in backend and assistant. |
| 7.4-R2 | Code quality. | Not implemented | backend/app/api/routes/assistant.py:20 | No AI project review endpoint, rubric or UI; only free-form circuit chat. Searched review, rubric and feedback in backend and assistant. |
| 7.4-R3 | Technical correctness. | Not implemented | backend/app/api/routes/assistant.py:20 | No AI project review endpoint, rubric or UI; only free-form circuit chat. Searched review, rubric and feedback in backend and assistant. |
| 7.4-R4 | Architecture. | Not implemented | backend/app/api/routes/assistant.py:20 | No AI project review endpoint, rubric or UI; only free-form circuit chat. Searched review, rubric and feedback in backend and assistant. |
| 7.4-R5 | Testing. | Not implemented | backend/app/api/routes/assistant.py:20 | No AI project review endpoint, rubric or UI; only free-form circuit chat. Searched review, rubric and feedback in backend and assistant. |
| 7.4-R6 | Documentation. | Not implemented | backend/app/api/routes/assistant.py:20 | No AI project review endpoint, rubric or UI; only free-form circuit chat. Searched review, rubric and feedback in backend and assistant. |
| 7.4-R7 | Maintainability. | Not implemented | backend/app/api/routes/assistant.py:20 | No AI project review endpoint, rubric or UI; only free-form circuit chat. Searched review, rubric and feedback in backend and assistant. |
| 7.4-R8 | Potential safety issues. | Not implemented | backend/app/api/routes/assistant.py:20 | No AI project review endpoint, rubric or UI; only free-form circuit chat. Searched review, rubric and feedback in backend and assistant. |

### §7.5 AI Knowledge Retrieval

| ID | Requirement | Status | Evidence | Note |
| --- | --- | --- | --- | --- |
| 7.5-R1 | Published courses. | Not implemented | backend/app/services/assistant.py:136 | No retrieval index over courses; only the current snapshot is sent. Searched embedding, vector, retrieve and index. |
| 7.5-R2 | Tutorials. | Not implemented | backend/app/services/assistant.py:136 | Only the open tutorial's own text is in context. No retrieval across tutorials. |
| 7.5-R3 | Documentation. | Not implemented | backend/app/services/assistant.py:136 | Docs are not indexed for the assistant. MCP get_project_guide serves a fixed guide to external agents only. |
| 7.5-R4 | Approved reference materials. | Not implemented | backend/app/services/assistant.py:136 | No approved reference corpus or allowlist. Searched reference and sources in the assistant code. |
| 7.5-R5 | Learning objectives. | Implemented, incomplete | frontend/src/features/assistant/context.js:49; frontend/src/features/assistant/context.test.js::captures %s context and objective text, excluding hints and reference code | Current lesson objectives are injected into context. No retrieval of objectives across courses. |
| 7.5-R6 | Simulator documentation. | Implemented, incomplete | backend/app/services/assistant.py:87; frontend/src/features/assistant/context.test.js::keeps the MCP catalog identical to the actual registry, layouts and board profiles | Simulator limits are hard-coded in the prompt. The MCP board/component catalog serves external agents, not the in-app assistant. |
| 7.5-R7 | Source-aware answers. | Not implemented | backend/app/schemas/assistant.py:43 | Answers are not tied to sources; AssistantReply holds only answer text. |
| 7.5-R8 | Citations or direct resource links. | Not implemented | backend/app/schemas/assistant.py:43 | Replies contain no citations or resource links; AssistantReply holds only answer text. |
| 7.5-R9 | Version-aware content retrieval. | Not implemented | backend/app/services/assistant.py:136 | No version-aware retrieval. Course versions exist for certificates, but the assistant ignores them. |
| 7.5-R10 | Content permission enforcement. | Implemented, incomplete | frontend/src/features/assistant/context.js:6; frontend/src/features/assistant/context.test.js::captures %s context and objective text, excluding hints and reference code | The snapshot allowlist excludes solutions, hidden hints and identity (tested). There is no retrieval layer to filter by permission. |
| 7.5-R11 | Retrieval quality evaluation. | Blocked by a dependency | backend/tests/test_assistant.py:1 | Depends on a retrieval system (7.5-R1), which is not built. No retrieval metrics or datasets. |

### §7.6 AI Governance and Cost Management

| ID | Requirement | Status | Evidence | Note |
| --- | --- | --- | --- | --- |
| 7.6-R1 | Provider usage tracking. | Not implemented | backend/app/services/assistant.py:178 | The provider usage object is ignored. No per-provider or per-player usage records. |
| 7.6-R2 | Token and cost estimation. | Not implemented | backend/app/services/assistant.py:156 | Only a max_completion_tokens=1600 cap and input size limits. No token counting or cost estimate. |
| 7.6-R3 | Model configuration. | Implemented and verified | backend/app/core/config.py:39; backend/tests/test_assistant.py::test_auth_and_missing_configuration | Key, base URL and model come from env. A missing key returns 503 assistant_not_configured; the model is asserted in the SDK test. |
| 7.6-R4 | Request limits. | Implemented and verified | backend/app/services/assistant.py:99; backend/tests/test_assistant.py::test_empty_answer_and_rate_budget | 10 per player per minute, 60 per minute, one active per player, four total; input bounds tested. Per process only. |
| 7.6-R5 | Prompt versioning. | Not implemented | backend/app/services/assistant.py:73 | The prompt is an unversioned constant. No version id is recorded or sent. Searched prompt_version. |
| 7.6-R6 | Structured output validation. | Not implemented | backend/app/schemas/assistant.py:43 | Replies are free text with no output schema. Only non-empty and length checks exist (assistant.py:179). |
| 7.6-R7 | Timeouts and retries. | Implemented, insufficiently tested | backend/app/services/assistant.py:149 | 45 s deadline, 40 s client timeout, no SDK retries. The timeout path and the 402 free-model fallback loop (lines 158-177) are untested. |
| 7.6-R8 | Error monitoring. | Implemented, incomplete | backend/app/services/assistant.py:160 | Only credit-fallback warnings are logged. Other provider errors are sanitized and re-raised without logging or metrics. |
| 7.6-R9 | AI response evaluation. | Not implemented | backend/tests/test_assistant.py:1 | No response-quality evaluation or learner feedback capture; tests use mocked answers. |
| 7.6-R10 | User-facing disclosure of AI-generated feedback. | Implemented, insufficiently tested | frontend/src/features/assistant/AssistantPanel.jsx:88 | Notice that answers may be inaccurate and data goes to the provider. No test asserts it. |
| 7.6-AC1 | Providers can be switched without rewriting business logic. | Implemented, incomplete | backend/app/services/assistant.py:149; backend/tests/test_assistant.py::test_context_and_locale_reach_openrouter_through_openai_sdk | Config switches between OpenAI-compatible endpoints. Other providers need code changes because SDK calls are inline in the service. |
| 7.6-AC2 | AI requests respect user and classroom permissions. | Blocked by a dependency | backend/app/api/routes/assistant.py:21; backend/tests/test_assistant.py::test_auth_and_missing_configuration | User auth is enforced (401 without a token, tested). Classroom permissions depend on §6.1/§6.2, which are not built. |
| 7.6-AC3 | Model outputs cannot directly bypass assessment rules. | Implemented and verified | backend/app/api/routes/assistant.py:20; backend/tests/test_mcp.py::test_initialize_tools_and_auth | Assistant returns text only; MCP tools exclude progress and certificates. Completion needs all objectives (test_progress_xp::test_complete_requires_every_objective). |
| 7.6-AC4 | Usage is recorded. | Not implemented | backend/app/services/assistant.py:178 | Usage is not persisted. The schema has no AI request or usage table. |
| 7.6-AC5 | Failed provider requests have graceful fallback behavior. | Implemented and verified | backend/app/services/assistant.py:182; backend/tests/test_assistant.py::test_provider_failures_are_sanitized_without_retries | Sanitized 502/429/503 errors; the UI keeps the question for retry (assistant.test). The free-model fallback chain is untested. |
| 7.6-AC6 | Prompt changes can be evaluated against regression datasets. | Not implemented | backend/tests/test_assistant.py:1 | No regression datasets or prompt evaluation harness. Searched eval, dataset and golden for the assistant. |

### §8.1 Community Production Readiness

| ID | Requirement | Status | Evidence | Note |
| --- | --- | --- | --- | --- |
| 8.1-MICA1 | Moderation queue. | Blocked by a dependency | backend/app/db/models.py:34 | Depends on a §6.1 moderator role and reports (8.1-MICA2). Player has no role field; no queue exists. |
| 8.1-MICA2 | Report button. | Not implemented | docs/COMMUNITY.md:97 | No report endpoint, model or button; COMMUNITY.md confirms. Searched report and flag in backend and community feature. |
| 8.1-MICA3 | User blocking. | Not implemented | docs/COMMUNITY.md:97 | No block list model or checks. Searched block and mute in community code. |
| 8.1-MICA4 | Content filtering. | Not implemented | backend/app/domain/community.py:45 | Bodies only lose control characters. No word or link filter; text-only rendering prevents markup, not abuse. |
| 8.1-MICA5 | Edit history. | Implemented, incomplete | backend/app/services/community.py:311; backend/tests/test_community.py::test_editing_and_withdrawing_replies | Only an edited_at timestamp. Edits overwrite earlier text; no history table. |
| 8.1-MICA6 | Mentions. | Not implemented | docs/COMMUNITY.md:97 | No @mention parsing or storage. Searched mention. |
| 8.1-MICA7 | Notifications. | Not implemented | docs/COMMUNITY.md:97 | No notification model, endpoint or UI. Searched notif across backend and frontend. |
| 8.1-MICA8 | Attachments and images. | Not implemented | docs/COMMUNITY.md:97 | Text-only posts; no upload endpoint or storage. Searched attachment, upload and image in community code. |
| 8.1-MICA9 | Thread pagination. | Implemented, incomplete | backend/app/api/routes/community.py:35; backend/tests/test_community.py::test_filters_search_sorting_and_pagination | The thread index is paginated (limit up to 50, offset). One discussion returns all of its replies at once. |
| 8.1-MICA10 | Better search. | Implemented, incomplete | backend/app/services/community.py:170; backend/tests/test_community.py::test_filters_search_sorting_and_pagination | Case-insensitive LIKE on title and body. Replies are not searched; no ranking or full-text index. |
| 8.1-AR1 | Shared rate limiting across application workers. | Implemented and verified | backend/app/services/rate_limits.py; backend/tests/test_security_foundation.py::test_budgets_are_shared_between_sessions_like_separate_workers | Community write budgets are database-backed and shared by every worker. |
| 8.1-AR2 | Abuse detection. | Not implemented | backend/app/services/community.py:39 | No abuse detection or anomaly signals, only budgets. Searched abuse, spam and suspicious. |
| 8.1-AR3 | Spam prevention. | Implemented, incomplete | backend/app/services/community.py:279; backend/tests/test_community.py::test_double_submits_are_rejected_as_conflicts | Identical posts within ten minutes get 409, plus per-process write budgets. No content-based spam checks. |
| 8.1-AR4 | Moderation audit history. | Blocked by a dependency | backend/app/db/models.py:34 | Depends on moderation actions and §6.1 moderator roles, neither built. No audit table. |
| 8.1-AR5 | Content visibility controls. | Implemented, incomplete | backend/app/services/community.py:135; backend/tests/test_community.py::test_a_withdrawn_question_keeps_other_peoples_replies_readable | Author withdrawal only. No moderator hide, lock or visibility levels. |
| 8.1-AR6 | Report resolution workflow. | Blocked by a dependency | backend/app/db/models.py:34 | Depends on reports (8.1-MICA2) and a §6.1 moderator role; neither exists. |
| 8.1-AC1 | Users can report inappropriate content. | Not implemented | docs/COMMUNITY.md:97 | No report capability; see 8.1-MICA2. |
| 8.1-AC2 | Moderators can review and resolve reports. | Blocked by a dependency | backend/app/db/models.py:34 | Needs a §6.1 moderator role and reports (8.1-MICA2); neither is built. |
| 8.1-AC3 | Blocked users cannot interact in prohibited ways. | Not implemented | docs/COMMUNITY.md:97 | No blocking feature; see 8.1-MICA3. |
| 8.1-AC4 | Rate limits work across multiple application instances. | Implemented and verified | backend/app/services/rate_limits.py; backend/tests/test_security_foundation.py::test_budgets_are_shared_between_sessions_like_separate_workers | Counted in the shared database, tested with separate sessions. |
| 8.1-AC5 | Pagination works for large discussions. | Not implemented | backend/app/services/community.py:240 | get_thread returns every reply. The constant-query test measures cost, not pagination. |
| 8.1-AC6 | Moderation decisions are auditable. | Blocked by a dependency | backend/app/services/audit.py | Audit log exists; depends on moderation actions (8.1-MICA1) and §6.1 roles. |

### §8.2 Engineering Project Portfolio

| ID | Requirement | Status | Evidence | Note |
| --- | --- | --- | --- | --- |
| 8.2-PC1 | Project title. | Implemented and verified | backend/app/db/models.py:93; backend/tests/test_projects_showcase.py::test_project_crud | Project name (up to 80 chars) is stored, updated and listed. Circuit and drone sandbox projects only. |
| 8.2-PC2 | Description. | Implemented and verified | backend/app/db/models.py:94; backend/tests/test_projects_showcase.py::test_update_null_clears_only_the_nullable_fields | Free-text description is stored and preserved on partial update. |
| 8.2-PC3 | Engineering discipline. | Not implemented | backend/app/db/models.py:95 | No discipline field. The board id is the only classifier, and projects are circuit or drone only. |
| 8.2-PC4 | Skills demonstrated. | Not implemented | backend/app/db/models.py:84 | No skills field or link to skills. Searched skill in models and schemas. |
| 8.2-PC5 | Technologies used. | Implemented, incomplete | backend/app/db/models.py:95; backend/tests/test_projects_showcase.py::test_publish_showcase_and_fork | Only the board id (six controllers). No technologies list. |
| 8.2-PC6 | Project images. | Implemented, incomplete | backend/app/db/models.py:101; backend/tests/test_projects_showcase.py::test_oversized_thumbnail_is_rejected | One data-URL thumbnail up to 200 KiB. No image gallery or uploads. |
| 8.2-PC7 | Documentation. | Not implemented | backend/app/db/models.py:94 | Description text only. No documentation field, files or README. |
| 8.2-PC8 | Source code links. | Not implemented | backend/app/db/models.py:98 | Code is embedded in the project. No external repository links. |
| 8.2-PC9 | Demonstration videos. | Not implemented | backend/app/db/models.py:84 | No video field or upload. Searched video. |
| 8.2-PC10 | Assessment evidence. | Not implemented | backend/app/db/models.py:84 | Projects are not linked to certificates or assessments. Searched evidence and certificate references in projects. |
| 8.2-PC11 | Project milestones. | Not implemented | backend/app/db/models.py:84 | No milestone model or field. Searched milestone. |
| 8.2-F1 | Draft and published projects. | Implemented and verified | backend/app/services/projects.py:97; backend/tests/test_projects_showcase.py::test_publish_showcase_and_fork | Private by default; publishing and withdrawing keep the share slug. |
| 8.2-F2 | Private and public visibility. | Implemented and verified | backend/app/db/models.py:102; backend/tests/test_projects_showcase.py::test_projects_are_private_to_their_owner | Binary private/public via is_public. No unlisted or audience levels. |
| 8.2-F3 | Project version history. | Not implemented | backend/app/db/models.py:108 | Only updated_at; updates overwrite. MCP stale-update checks detect conflicts but keep no history. |
| 8.2-F4 | Project tags. | Not implemented | backend/app/db/models.py:84 | No tags column or table. The showcase filters by board and text only. |
| 8.2-F5 | Related learning paths. | Not implemented | backend/app/db/models.py:84 | No link from projects to courses or learning paths. The showcase seed has no course field. |
| 8.2-F6 | Peer feedback. | Implemented, incomplete | backend/app/services/community.py:264; backend/tests/test_community.py::test_threads_can_reference_a_published_showcase_project | Published projects can have linked discussion threads. No structured peer feedback or ratings. |
| 8.2-F7 | Educator reviews. | Blocked by a dependency | backend/app/db/models.py:34 | Depends on a §6.1 educator role; no reviewer roles exist. |
| 8.2-AC1 | Learners can create and update portfolios. | Implemented, incomplete | backend/app/api/routes/projects.py:30; backend/tests/test_projects_showcase.py::test_project_crud | Project CRUD only. No portfolio entity or public learner portfolio page. |
| 8.2-AC2 | Private projects are inaccessible to unauthorized users. | Implemented and verified | backend/app/services/projects.py:23; backend/tests/test_projects_showcase.py::test_projects_are_private_to_their_owner | Other players get 404. An unpublished showcase slug also returns 404. |
| 8.2-AC3 | Published projects have shareable URLs. | Implemented and verified | backend/app/api/routes/showcase.py:32; backend/tests/test_projects_showcase.py::test_publish_showcase_and_fork | Eight-character share slug served at the /showcase/:slug route (App.jsx:134). |
| 8.2-AC4 | Project ownership is enforced. | Implemented and verified | backend/app/services/projects.py:26; backend/tests/test_mcp.py::test_ownership_revocation_rotation_and_snapshot | owned_project gates HTTP and MCP access. Also covered by test_projects_are_private_to_their_owner. |
| 8.2-AC5 | Project evidence can be connected to competency records. | Blocked by a dependency | backend/app/db/models.py:84 | Depends on §3.1/§4.2 competency records, which are not built. |

### §8.3 Collaboration

| ID | Requirement | Status | Evidence | Note |
| --- | --- | --- | --- | --- |
| 8.3-R1 | Group projects. | Not implemented | backend/app/db/models.py:90 | Projects have a single owner_id. No group model. |
| 8.3-R2 | Project membership. | Not implemented | backend/app/db/models.py:90 | No membership table or project roles. |
| 8.3-R3 | Shared milestones. | Blocked by a dependency | backend/app/db/models.py:90 | Depends on group projects (8.3-R1) and milestones (8.2-PC11); neither is built. |
| 8.3-R4 | Comments. | Implemented, incomplete | backend/app/services/community.py:264; backend/tests/test_community.py::test_threads_can_reference_a_published_showcase_project | Comments exist only as community threads on published projects. None on private projects. |
| 8.3-R5 | Peer reviews. | Not implemented | backend/app/db/models.py:84 | No peer review model or workflow. Searched review. |
| 8.3-R6 | Task assignments. | Blocked by a dependency | backend/app/db/models.py:90 | Depends on project membership (8.3-R2). No task model. |
| 8.3-R7 | Project activity history. | Not implemented | backend/app/db/models.py:105 | Only views and forks counters. No activity log. |

### §9.1 Offline Learning

| ID | Requirement | Status | Evidence | Note |
| --- | --- | --- | --- | --- |
| 9.1-R1 | Save selected lessons. | Not implemented | frontend/vite.config.js:11 | No save-for-offline action and no service worker or Cache API. Searched serviceWorker, workbox and caches.open. |
| 9.1-R2 | Cache course content. | Not implemented | frontend/vite.config.js:11 | Course JSON is bundled into JS chunks and works only in an already loaded tab. No precache, so a cold offline load fails. |
| 9.1-R3 | Access previously downloaded resources. | Implemented, incomplete | frontend/src/features/sandbox/projectCache.js:8; frontend/src/features/sandbox/SandboxPage.test.jsx::opens an owned cached project offline and offers its newer draft | The three most recent sandbox projects and drafts are cached in localStorage. No downloaded lessons or resources. |
| 9.1-R4 | Record offline lesson progress. | Implemented and verified | frontend/src/store/playerStore.js:126; frontend/src/features/courses/progressSync.js; frontend/src/store/playerStore.test.js::awards XP locally and queues the completion when the API is down; frontend/src/features/courses/progressSync.test.js::submits exam answers for server grading; network failures queue the attempt, rejections do not | Campaign completions and course exam attempts are queued offline; course reads the account lacks are sent on the next sync. |
| 9.1-R5 | Synchronize progress when connectivity returns. | Implemented, incomplete | frontend/src/store/playerStore.js:79; frontend/src/store/playerStore.test.js::replays queued operations once the API answers again | Campaign ops replay on reconnect. Course lesson progress (progress.js:8) is never synced to the server. |
| 9.1-R6 | Conflict resolution. | Implemented and verified | frontend/src/store/playerStore.js:429; frontend/src/store/playerStore.test.js::keeps local progress that is ahead of the server on refresh | Higher stars win on merge, and the sandbox offers newer local drafts. Campaign progress only. |
| 9.1-R7 | Version checks. | Implemented, incomplete | frontend/src/features/courses/progress.js:12; frontend/src/features/courses/courses.test.jsx::ignores malformed or older-version progress and reports unavailable storage without blocking learning | Local course progress resets on a content version change. No version check for cached projects or queued ops. |
| 9.1-R8 | Clear offline availability indicators. | Implemented, incomplete | frontend/src/features/sandbox/SandboxBenchLayout.jsx:132 | Offline badges in the workspace, benches and profile are untested. No per-lesson offline availability indicator. |
| 9.1-R9 | Storage management. | Implemented, incomplete | frontend/src/features/sandbox/projectCache.js:5; frontend/src/features/sandbox/SandboxPage.test.jsx::bounds cached snapshots and separates owners | Fixed caps (3 projects, 200 ops). No user-facing storage view or clear control. |
| 9.1-R10 | Secure handling of locally cached user data. | Implemented, incomplete | frontend/src/store/playerStore.js:285; frontend/src/features/sandbox/SandboxPage.test.jsx::does not bypass a rejected server authorization using the offline cache | The cache is owner-checked, but logout leaves vq.project-cache.* and vq.draft.* in plain localStorage. No encryption. |

### §9.2 Localization

| ID | Requirement | Status | Evidence | Note |
| --- | --- | --- | --- | --- |
| 9.2-R1 | English. | Implemented and verified | frontend/src/i18n/index.jsx:20; frontend/src/i18n/i18n.test.jsx::defaults to English, persists Indonesian and keeps editor contents through changes | English is the default and the source language. |
| 9.2-R2 | Indonesian. | Implemented and verified | frontend/src/i18n/locales/id.json:1; frontend/src/i18n/i18n.test.jsx::covers every tutorial narrative and campaign objective without translating code | 25,233-entry Indonesian catalog (the earlier curated 6,940 entries kept, the rest machine-translated and checked for code damage). Served at /id/… URLs. Tests cover tutorials, the campaign and 44 courses. |
| 9.2-R3 | Translation-ready interface. | Implemented and verified | frontend/src/i18n/index.jsx:6; frontend/src/i18n/i18n.test.jsx::preserves whitespace and interpolated identifiers with English fallback | t() with interpolation, keyed by English source strings. No plural rules or ICU message format. |
| 9.2-R4 | Localized dates and numbers. | Implemented, incomplete | frontend/src/lib/format.js:68 | Numbers are hard-coded to en-US; only CourseRewards.jsx:35 localizes dates (weekday names, in every locale). Relative times are translated, not Intl-based. Untested. |
| 9.2-R5 | Language preferences. | Implemented and verified | frontend/src/i18n/index.jsx:22; frontend/src/i18n/localeHistory.test.jsx::switches language in place: new address, same page, nothing typed is lost | Stored per browser in vq.locale and carried by the URL prefix (/id, /es, /ja, /ru, /zh-cn), which wins on load; not in account settings, so it does not follow the user across devices. |
| 9.2-R6 | Localized learning content metadata. | Implemented, incomplete | frontend/src/features/courses/ReadingTrack.jsx:167; frontend/src/features/courses/content.test.js::has substantive lessons, distinct assessment questions, valid preparation and a working lab target | 44 core courses are fully translated (tested). Reading tracks such as networking, CUDA and Qt have zero translated titles. |
| 9.2-R7 | Fallback behavior for untranslated content. | Implemented and verified | frontend/src/i18n/index.jsx:9; frontend/src/i18n/i18n.test.jsx::preserves whitespace and interpolated identifiers with English fallback | Missing keys fall back to English. Reading tracks show an English-only notice in Indonesian (ReadingTrack.jsx:167). |

### §9.3 Accessibility

| ID | Requirement | Status | Evidence | Note |
| --- | --- | --- | --- | --- |
| 9.3-R1 | Keyboard navigation. | Implemented and verified | frontend/src/ui/Tabs.jsx:35; frontend/src/ui/ui.test.jsx::uses roving tabindex and arrow keys with automatic activation | Tabs, menus and the modal focus trap are tested, as are canvas shortcuts. No full-page keyboard audit. |
| 9.3-R2 | Screen-reader support. | Implemented, incomplete | frontend/src/ui/Toaster.jsx:17; frontend/src/ui/ui.test.jsx::renders a pushed toast inside a polite live region and dismisses it | Live regions and ARIA values tested in UI primitives. The SVG simulator canvas has no roles or labels; no axe audit. |
| 9.3-R3 | Visible focus indicators. | Implemented, incomplete | frontend/src/ui/tokens.js:54 | Shared focus-visible ring, but some controls drop outlines without a ring (ExcelPage.jsx:174, TopologyCanvas.jsx:477). No tests. |
| 9.3-R4 | Accessible form labels. | Implemented and verified | frontend/src/features/assistant/AssistantPanel.jsx:87; frontend/src/features/assistant/assistant.test.jsx::sends the latest edited project, selection and language with prior conversation | Explicit label/htmlFor, found by label in tests. Shared form primitives also bind labels (ui/forms.jsx:29). |
| 9.3-R5 | Appropriate color contrast. | Implemented, insufficiently tested | frontend/tailwind.config.js:11 | Tokens were chosen for AA (DESIGN.md:8). No automated contrast checks. |
| 9.3-R6 | Reduced-motion support. | Implemented, insufficiently tested | frontend/src/index.css:19 | Global reduced-motion CSS and a prefersReducedMotion helper (ui/tokens.js:85) exist. No test covers either. |
| 9.3-R7 | Accessible simulator controls. | Implemented, incomplete | frontend/src/canvas/useCanvasInteractions.js:675; frontend/src/canvas/BreadboardCanvas.test.jsx::fire when the canvas or the body has focus, and never while typing | Canvas hotkeys and inspector controls exist, but placement and wiring need a pointer. No non-visual simulator alternative. |
| 9.3-R8 | Responsive layouts. | Implemented, insufficiently tested | frontend/src/features/workspace/AppHeader.jsx:165 | Tailwind breakpoints; 390 px was checked manually in Chromium per the docs. jsdom tests cannot verify layout. |
| 9.3-R9 | Meaningful error messages. | Implemented and verified | frontend/src/features/assistant/AssistantPanel.jsx:71; frontend/src/features/assistant/assistant.test.jsx::retains a failed question for retry, then clears and cancels late responses | User-facing errors are mapped and offer recovery actions. Community and showcase error recovery is also tested. |

### §9.4 Notifications

| ID | Requirement | Status | Evidence | Note |
| --- | --- | --- | --- | --- |
| 9.4-R1 | Assignment deadlines. | Blocked by a dependency | backend/app/db/models.py:34 | Depends on §6.3 assignments and a notification system (8.1-MICA7); neither is built. |
| 9.4-R2 | Assessment results. | Not implemented | frontend/src/ui/Toaster.jsx:17 | No notification system or preferences; results appear inline only. Searched notif across the code. |
| 9.4-R3 | Learning-path progress. | Not implemented | frontend/src/ui/Toaster.jsx:17 | No notifications; progress is visible only on pages. |
| 9.4-R4 | Educator feedback. | Blocked by a dependency | backend/app/db/models.py:34 | Depends on §6.1 educator roles; no educator feedback exists. |
| 9.4-R5 | Project comments. | Not implemented | frontend/src/ui/Toaster.jsx:17 | No notifications for replies to project discussions. Searched notif and subscribe. |
| 9.4-R6 | Community mentions. | Blocked by a dependency | docs/COMMUNITY.md:97 | Depends on community mentions (8.1-MICA6), which do not exist. |
| 9.4-R7 | Classroom invitations. | Blocked by a dependency | backend/app/db/models.py:34 | Depends on §6.2 classrooms, which are not built. |

### §9.5 Data Portability

| ID | Requirement | Status | Evidence | Note |
| --- | --- | --- | --- | --- |
| 9.5-R1 | Learning progress. | Not implemented | frontend/src/features/profile/ProfilePage.jsx:10 | No progress export. Course progress is now on the server (GET /api/course-progress) but there is no export. |
| 9.5-R2 | Assessment history. | Not implemented | frontend/src/features/courses/progress.js:5 | Course attempts store only counts and percents. No exportable assessment history. |
| 9.5-R3 | Certificates. | Implemented and verified | backend/app/api/routes/certificates.py:29; backend/tests/test_certificates.py::test_issues_and_parses_exact_pdfs_for_all_160_courses | Per-certificate PDF download, checked against its stored SHA-256. No bulk or JSON certificate export. |
| 9.5-R4 | Project metadata. | Implemented and verified | frontend/src/features/sandbox/projectFile.js:70; frontend/src/features/sandbox/projectFile.test.js::round-trips %s through JSON and the API shape | Versioned project JSON format tested; download action (SandboxPage.jsx:137) untested. One project at a time, no bulk export. |
| 9.5-R5 | Portfolio information. | Blocked by a dependency | backend/app/db/models.py:84 | Depends on the 8.2 portfolio entity, which is not built. |

### §9.6 Platform Analytics

| ID | Requirement | Status | Evidence | Note |
| --- | --- | --- | --- | --- |
| 9.6-R1 | Course engagement. | Not implemented | backend/app/services/course_progress.py | No analytics events or aggregation. Course progress is now server-side, so engagement could be measured. |
| 9.6-R2 | Learning-path completion. | Not implemented | backend/app/main.py:20 | No aggregate completion reporting. Searched analytics, metrics and telemetry. |
| 9.6-R3 | Assessment effectiveness. | Not implemented | backend/app/main.py:20 | Course exams are graded client-side, and no item statistics are collected. |
| 9.6-R4 | Simulator usage. | Not implemented | backend/app/main.py:20 | No simulator usage events, only showcase view counters (models.py:105). |
| 9.6-R5 | Project completion. | Not implemented | backend/app/main.py:20 | No project completion metric; projects have no completion state. |
| 9.6-R6 | AI feature usage. | Not implemented | backend/app/main.py:20 | AI usage is not recorded (see 7.6-R1), so it cannot be analyzed. |
| 9.6-R7 | Community health. | Not implemented | backend/app/main.py:20 | Only per-thread view and reply counts. No community health aggregates. |

### §10 Certificate and Achievement Improvements

| ID | Requirement | Status | Evidence | Note |
| --- | --- | --- | --- | --- |
| 10-R1 | Preserve existing certificate identifiers. | Implemented and verified | backend/app/db/models.py:132; backend/tests/test_certificates.py::test_record_survives_catalogue_changes_and_account_claim | UUID ids immutable; survive catalogue removal and account claim. Constraint for future changes. |
| 10-R2 | Provide certificate verification pages. | Implemented and verified | frontend/src/App.jsx:86; frontend/src/features/courses/certificates.test.jsx::looks up pasted verification links without requiring a logged-in player | Backend GET /api/certificates/{uuid} (routes/certificates.py:22); test_invalid_codes_and_configured_origin_not_request_host. |
| 10-R3 | Include learner, course, issue date, and achievement details. | Implemented and verified | backend/app/services/certificates.py:69; backend/tests/test_certificates.py::test_issues_and_parses_exact_pdfs_for_all_160_courses | Record/PDF carry name, title, score, date, id, assessment type; test parses PDF text. |
| 10-R4 | Record the course and assessment version. | Implemented, incomplete | backend/app/db/models.py:135; backend/tests/test_certificates.py::test_requires_auth_consent_current_version_valid_complete_passing_answers | course_version stored (409 on mismatch); no separate assessment/exam version or hash. |
| 10-R5 | Add certificate status. | Implemented, incomplete | backend/app/services/certificates.py:77 | status:'issued' is a literal; no status column in CourseCertificate (models.py:126-143). |
| 10-R6 | Introduce revocation support. | Not implemented | docs/CERTIFICATES.md:44 | Docs: 'no expiry/revocation workflow'. Searched revok* in backend/frontend. |
| 10-R7 | Maintain certificate verification history. | Not implemented | backend/app/api/routes/certificates.py:22 | Searched models.py and certificate routes/services for history/log: verifier lookups not recorded. |
| 10-R8 | Consider digitally signed certificates. | Not implemented | docs/CERTIFICATES.md:64 | Searched sign/signature in certificate_pdf.py and services: only server-held SHA-256 compare; docs say not a signature. |
| 10-ID1 | Self-study completion. | Implemented and verified | backend/app/services/certificates.py:77; backend/tests/test_certificates.py::test_issues_and_parses_exact_pdfs_for_all_160_courses | assessment:'unproctored-self-study'; PDF states 'Unproctored self-study exam', verifier disclaims accreditation (CertificateDetails.jsx:39). |
| 10-ID2 | Course assessment completion. | Implemented, incomplete | backend/app/services/certificates.py:77 | Issued on server-graded exam pass, but single hardcoded type; no distinct assessment-completion type value. |
| 10-ID3 | Practical project completion. | Blocked by a dependency | - | Depends on capstone/project evaluation framework (4.4). |
| 10-ID4 | Educator-verified achievement. | Blocked by a dependency | - | Depends on educator roles (6.1); Educator Portal out of scope per CONTRACTS §13. |
| 10-AC1 | Existing certificates remain verifiable. | Implemented and verified | backend/app/services/certificates.py:87; backend/tests/test_certificates.py::test_record_survives_catalogue_changes_and_account_claim | Records and PDFs remain retrievable when content dir missing. |
| 10-AC2 | New certificates include versioned achievement data. | Implemented, incomplete | backend/app/db/models.py:135 | course_version only; no assessment version or achievement schema version. |
| 10-AC3 | Revoked certificates display their current status. | Blocked by a dependency | - | Depends on revocation support (10-R6). |
| 10-AC4 | Verification does not expose unnecessary personal information. | Implemented and verified | backend/app/services/certificates.py:69; backend/tests/test_certificates.py::test_issues_and_parses_exact_pdfs_for_all_160_courses | Public record omits player_id/username/answers; test asserts 'player_id' absent. Name shared by explicit consent. |
| 10-AC5 | Certificate integrity can be independently checked using the selected signing mechanism. | Blocked by a dependency | frontend/src/features/courses/CertificateDetails.jsx:8 | Depends on a signing mechanism (10-R8); current hash check relies on server record. |

### §11.1 Architecture Preservation

| ID | Requirement | Status | Evidence | Note |
| --- | --- | --- | --- | --- |
| 11.1-R1 | Inspect the existing repository architecture. | Implemented, incomplete | docs/ARCHITECTURE.md:56; AGENTS.md:28 | Architecture docs exist, but ARCHITECTURE.md layout is stale (routers/, config.py, db.py) versus actual app/api/routes, core, domain, services. |
| 11.1-R2 | Identify current implementations and reusable services. | Implemented, insufficiently tested | AGENTS.md:28; docs/IMPLEMENTATION_STATUS.md:1 | Current-build inventory and requirement evidence are maintained as docs; no automated check keeps them current. |
| 11.1-R3 | Map new features to existing modules. | Implemented and verified | backend/tests/test_architecture.py:10; backend/tests/test_architecture.py::test_dependency_direction | Backend layer map (api, services, schemas/db/core, domain) enforced by AST tests; frontend has no equivalent guard. |
| 11.1-R4 | Identify API and database dependencies. | Implemented, insufficiently tested | docs/API.md:1; docs/CONTRACTS.md:1 | API and module contracts documented by hand; no test compares docs/API.md with OpenAPI routes or models. |
| 11.1-R5 | Document compatibility requirements. | Implemented and verified | docs/CONTRACTS.md:632; frontend/src/ui/exports.test.js::ui barrel; backend/tests/test_progress_xp.py::test_xp_curve_matches_frontend | Compatibility rules documented (additive tables, stable course ids/versions); selected contracts guarded by tests. |
| 11.1-R6 | Avoid duplicating existing functionality. | Implemented, incomplete | frontend/src/features/courses/CoursePage.jsx:20; backend/app/services/certificates.py:19 | Ten separate course-page shells duplicate lesson/exam UI; course catalogues re-listed in certificates.py separately from /api/courses. |

### §11.2 Backend Architecture

| ID | Requirement | Status | Evidence | Note |
| --- | --- | --- | --- | --- |
| 11.2-R1 | Identity and permissions. | Implemented, incomplete | backend/app/db/models.py:34; backend/app/api/dependencies.py:23; backend/tests/test_players_auth.py::test_guest_me_claim_login | Guest/claim identity with JWT exists and is tested; no roles, permissions or policy layer; Player has no role column. |
| 11.2-R2 | Course catalogue. | Implemented, incomplete | backend/app/services/courses.py:7; backend/app/api/routes/courses.py:12; backend/tests/test_courses.py::test_course_filters_detail_and_validation | Backend catalogue serves courses.json (6 tracks) only; ~21 other catalogues are frontend-bundled and re-listed in certificates.py. |
| 11.2-R3 | Learning paths. | Not implemented | none; searched backend/app and frontend/src for learning path entities, enrol*, path modules | No learning-path domain; tracks are static ordered course lists in content JSON and frontend directories. |
| 11.2-R4 | Competencies. | Not implemented | none; grep competenc* in backend/app and frontend/src returned nothing | No competency domain, model or service. |
| 11.2-R5 | Progress tracking. | Implemented, incomplete | backend/app/services/progress.py:1; frontend/src/features/courses/progress.js:8; backend/tests/test_progress_xp.py::test_completion_awards_and_upgrades_xp | Campaign progress is server-side and tested; course/track progress is browser localStorage only and never syncs. |
| 11.2-R6 | Assessments. | Implemented, incomplete | backend/app/services/certificates.py:99; frontend/src/features/courses/Assessment.jsx:1; backend/tests/test_certificates.py::test_requires_auth_consent_current_version_valid_complete_passing_answers | No assessment domain; exams graded client-side, server re-grades only for certificate issuance; definitions live in content JSON. |
| 11.2-R7 | Projects and portfolios. | Implemented, incomplete | backend/app/services/projects.py:23; backend/app/services/showcase.py:1; backend/tests/test_projects_showcase.py::test_publish_showcase_and_fork | Projects and public showcase exist and are tested; no portfolio concept grouping a learner's work. |
| 11.2-R8 | Classrooms. | Not implemented | none; grep classroom in backend/app returned nothing | No classroom domain. |
| 11.2-R9 | Community. | Implemented and verified | backend/app/services/community.py:1; backend/tests/test_community.py::test_thread_lifecycle_and_public_reading | Community domain/schema/service/route layers with broad tests; no moderation path. |
| 11.2-R10 | Notifications. | Not implemented | none; grep notification in backend/app returned nothing | No notifications domain. |
| 11.2-R11 | AI services. | Implemented and verified | backend/app/services/assistant.py:142; backend/tests/test_assistant.py::test_context_and_locale_reach_openrouter_through_openai_sdk | Stateless AI tutor service plus MCP agent access, tested with mocked provider. |
| 11.2-R12 | Certificates. | Implemented and verified | backend/app/services/certificates.py:99; backend/tests/test_certificates.py::test_issues_and_parses_exact_pdfs_for_all_160_courses | Certificate domain issues server-graded immutable PDFs with public verification; tested. |
| 11.2-R13 | Simulator integrations. | Implemented and verified | backend/app/domain/boards.py:1; backend/app/api/mcp.py:1; backend/tests/test_mcp.py::test_create_get_update_all_boards | Board/drone validation, BOM and MCP project integration on backend; simulators themselves run client-side. |

### §11.3 Database Requirements

| ID | Requirement | Status | Evidence | Note |
| --- | --- | --- | --- | --- |
| 11.3-R1 | Learning paths. | Not implemented | none; reviewed backend/app/db/models.py (Player, Progress, Project, AgentAccess, CourseCertificate, Discussion*) | No learning-path table. |
| 11.3-R2 | Path modules. | Blocked by a dependency | none; backend/app/db/models.py has no path tables | Depends on learning paths (11.3-R1), not yet built. |
| 11.3-R3 | Competencies. | Not implemented | none; backend/app/db/models.py has no competency table | No competency table. |
| 11.3-R4 | Course competency mappings. | Blocked by a dependency | none; backend/app/db/models.py | Depends on competencies (11.3-R3) and a DB-backed course catalogue; courses are content JSON. |
| 11.3-R5 | Learner competency records. | Blocked by a dependency | none; backend/app/db/models.py | Depends on competencies (11.3-R3). |
| 11.3-R6 | Assessment definitions. | Implemented, incomplete | backend/app/services/certificates.py:41; content/courses.json:1 | Exam definitions are content JSON loaded at runtime, not DB entities; no assessment-definition model or versioned table. |
| 11.3-R7 | Assessment attempts. | Not implemented | none; frontend/src/features/courses/progress.js:4 (localStorage) | No attempts table; attempts/best score kept in browser localStorage; CourseCertificate stores only the passing percent. |
| 11.3-R8 | Challenge submissions. | Implemented, incomplete | backend/app/db/models.py:62 | Campaign Progress keeps only latest best solution per level; no challenge-submission entity or history (challenge system unbuilt). |
| 11.3-R9 | Capstone projects. | Not implemented | none; grep capstone in backend/app returned nothing | No capstone entity; capstones exist only as course content. |
| 11.3-R10 | Classroom memberships. | Not implemented | none; grep classroom in backend/app returned nothing | No classroom or membership tables; roles (§6.1) also absent. |
| 11.3-R11 | Assignments. | Not implemented | none; grep assignment in backend/app returned nothing | No assignment table. |
| 11.3-R12 | Assignment submissions. | Blocked by a dependency | none; backend/app/db/models.py | Depends on assignments (11.3-R11) and classrooms. |
| 11.3-R13 | Project portfolios. | Implemented, incomplete | backend/app/db/models.py:102 | Project.is_public/share_slug drive the showcase; no portfolio entity or curation. |
| 11.3-R14 | Notifications. | Not implemented | none; grep notification in backend/app returned nothing | No notifications table. |
| 11.3-R15 | Moderation records. | Not implemented | none; backend/app/services/community.py:42 notes there is no moderation | No moderation/report records; is_deleted only marks author withdrawal. |
| 11.3-R16 | Certificate status and verification. | Implemented, incomplete | backend/app/db/models.py:126; backend/app/services/certificates.py:77; backend/tests/test_certificates.py::test_invalid_codes_and_configured_origin_not_request_host | Verification (UUID code, SHA-256) works and is tested; status is hard-coded 'issued', no revocation column. |
| 11.3-R17 | Foreign-key integrity. | Implemented, incomplete | backend/app/db/models.py:70; backend/app/db/session.py:17; backend/app/core/config.py:31 | FKs declared but SQLite default never sets PRAGMA foreign_keys; forked_from/project_slug/level_id/course_id are unconstrained strings. |
| 11.3-R18 | Unique constraints. | Implemented and verified | backend/app/db/models.py:66; backend/app/db/models.py:130; backend/tests/test_players_auth.py::test_guest_me_claim_login; backend/tests/test_certificates.py::test_duplicate_issue_is_immutable_and_mine_is_owned | Unique username, share_slug, token_hash, progress(player,level) and certificate(player,course,version); duplicates tested (409, idempotent issue). |
| 11.3-R19 | Appropriate indexes. | Implemented, incomplete | backend/app/db/models.py:90; backend/app/db/models.py:102 | Community/certificate FKs indexed; projects.owner_id and projects.is_public unindexed though list and showcase queries filter on them. |
| 11.3-R20 | Transactional updates. | Implemented and verified | backend/app/db/session.py:43; backend/tests/test_services.py::test_rejected_use_case_does_not_leave_changes_for_the_next_commit | Session scope rolls back failures; partial updates validated before commit; atomicity tests exist. |
| 11.3-R21 | Migration-managed schema changes. | Implemented and verified | backend/app/db/migrations; backend/tests/test_migrations.py | Alembic revisions 0001-0003; see 3.5-R10. |
| 11.3-R22 | Soft deletion where appropriate. | Implemented and verified | backend/app/db/models.py:164; backend/app/db/models.py:194; backend/tests/test_community.py::test_a_withdrawn_question_keeps_other_peoples_replies_readable | Community posts soft-delete; projects hard-delete; certificates immutable. |
| 11.3-R23 | Audit history for sensitive changes. | Not implemented | none; grep audit/history in backend/app returned nothing | No audit trail for credential claims, logins, certificate issuance or deletions. |

### §11.4 API Requirements

| ID | Requirement | Status | Evidence | Note |
| --- | --- | --- | --- | --- |
| 11.4-R1 | Consistent response structures. | Implemented, incomplete | backend/app/api/routes/courses.py:10; backend/app/api/routes/certificates.py:12; backend/app/api/routes/quests.py:12 | Most routes use Pydantic response_model; courses, tutorials, quests, certificates return raw dicts; list envelopes vary. |
| 11.4-R2 | Input validation. | Implemented and verified | backend/app/schemas/projects.py:53; backend/tests/test_community.py::test_input_rules_reject_unusable_posts; backend/tests/test_boards.py::test_project_payload_limits_on_create_and_update | Pydantic schemas with size/format limits; validation failures tested across routes. |
| 11.4-R3 | Pagination. | Implemented, incomplete | backend/app/api/routes/community.py:35; backend/app/api/routes/projects.py:22; backend/tests/test_community.py::test_filters_search_sorting_and_pagination | limit/offset on community, showcase, leaderboard; /projects, /courses, /tutorials, /certificates/mine are unpaginated. |
| 11.4-R4 | Filtering. | Implemented and verified | backend/app/services/courses.py:7; backend/tests/test_courses.py::test_course_filters_detail_and_validation; backend/tests/test_tutorials.py::test_tutorial_filter_detail_and_validation | Track/difficulty/board/category/q filters on catalogue, tutorials, community and showcase, all tested. |
| 11.4-R5 | Authorization. | Implemented, incomplete | backend/app/api/dependencies.py:23; backend/app/services/projects.py:23; backend/tests/test_projects_showcase.py::test_projects_are_private_to_their_owner | Bearer auth plus ad hoc per-service ownership checks, tested; no role/permission model or central policy layer. |
| 11.4-R6 | Rate limiting. | Implemented and verified | backend/app/services/rate_limits.py; backend/tests/test_security_foundation.py::test_budgets_are_shared_between_sessions_like_separate_workers | Shared database-backed budgets; see 3.5-R5. |
| 11.4-R7 | Version compatibility. | Implemented, incomplete | backend/app/api/router.py:23; docs/CONTRACTS.md:632 | No API versioning (/api only); compatibility relies on additive changes and docs; no contract tests against OpenAPI. |
| 11.4-R8 | Structured errors. | Implemented, incomplete | backend/app/api/errors.py:34; backend/tests/test_services.py::test_auth_dependency_preserves_bearer_challenge | ServiceError maps to status with {'detail': str}; FastAPI 422 returns a list; no machine-readable code/field structure. |
| 11.4-R9 | API documentation. | Implemented, insufficiently tested | docs/API.md:1; backend/app/main.py:41; frontend/nginx.conf:100 | Hand-written API.md plus FastAPI OpenAPI/docs proxied by nginx; no test that docs or /openapi.json stay accurate. |

### §11.5 Background Processing

| ID | Requirement | Status | Evidence | Note |
| --- | --- | --- | --- | --- |
| 11.5-R1 | AI generation. | Not implemented | backend/app/services/assistant.py:149 | AI calls run synchronously in the request (45 s timeout); no worker/queue; grep found no BackgroundTasks, Celery, RQ or create_task. |
| 11.5-R2 | Large project evaluations. | Blocked by a dependency | none; backend/app/db/models.py | Depends on capstone/project evaluation (§4.4); project evaluation currently runs client-side. |
| 11.5-R3 | Hardware build jobs. | Blocked by a dependency | none; no hardware build service exists | Depends on hardware integration framework (§5.1). |
| 11.5-R4 | Certificate generation. | Not implemented | backend/app/services/certificates.py:129 | Certificate PDF rendered synchronously inside POST /certificates; no background job, retry or monitoring. |
| 11.5-R5 | Search indexing. | Not implemented | backend/app/services/search.py content_index | Global search exists (3.3): the content index is built in process on the first search after start-up or a cache clear (about 70 ms); community rows are queried live. No background job. |
| 11.5-R6 | Notifications. | Blocked by a dependency | none; no notifications domain | Depends on notifications (11.2-R10). |
| 11.5-R7 | Analytics aggregation. | Blocked by a dependency | none; no analytics domain | Depends on educator analytics/classrooms (§6.4). |
| 11.5-R8 | Offline synchronization. | Implemented and verified | frontend/src/store/playerStore.js:132; frontend/src/features/courses/progressSync.test.js::sends reads the account lacks, as a superset of the account copy; frontend/src/features/courses/progressSyncPage.test.jsx::a course page opened before the account merge never sends stale reads over the account copy | Campaign operations are replayed; course progress is imported once for a guest, merged from the account, and unsynced reads and queued exams are sent on the next sync. |

### §11.6 Observability

| ID | Requirement | Status | Evidence | Note |
| --- | --- | --- | --- | --- |
| 11.6-R1 | Structured application logs. | Implemented, incomplete | backend/app/main.py:20 | Plain-text logging.basicConfig with few log calls; no JSON/structured fields, request context or redaction policy. |
| 11.6-R2 | Request tracing. | Implemented and verified | backend/app/main.py RequestContextMiddleware; backend/tests/test_security_foundation.py::test_every_response_carries_a_request_id | X-Request-ID kept or generated, in logs, audit records and responses. No distributed tracing across nginx. |
| 11.6-R3 | Background-job monitoring. | Blocked by a dependency | none; no background workers | Depends on background job infrastructure (11.5), not yet built. |
| 11.6-R4 | Error reporting. | Not implemented | frontend/src/App.jsx:62; backend/app/main.py:53 | Frontend error boundary only renders a fallback; no Sentry or error-reporting pipeline on either tier. |
| 11.6-R5 | API performance metrics. | Not implemented | none; grep prometheus/statsd/metrics in backend/app empty | No API latency or throughput metrics. |
| 11.6-R6 | Database performance monitoring. | Not implemented | none; backend/app/db/session.py:17 has no query logging or timing hooks | No database performance monitoring. |
| 11.6-R7 | AI usage and latency metrics. | Not implemented | backend/app/services/assistant.py:160 | Only warning logs on credit-exhaustion fallback; no token usage, cost or latency capture. |
| 11.6-R8 | Simulator execution metrics. | Not implemented | none; simulators run client-side with no telemetry | No collection of simulator execution metrics. |

### §12 Security Requirements

| ID | Requirement | Status | Evidence | Note |
| --- | --- | --- | --- | --- |
| 12-AA1 | Enforce server-side access control. | Implemented and verified | backend/app/api/dependencies.py:23; backend/tests/test_progress_xp.py::test_authenticated_routes_reject_anonymous_callers | Bearer dependency guards every private route; anonymous rejection tested. |
| 12-AA2 | Verify resource ownership. | Implemented and verified | backend/app/services/projects.py:23; backend/tests/test_projects_showcase.py::test_projects_are_private_to_their_owner | Ownership checks return 404 for non-owners on projects, posts, certificates and MCP projects. |
| 12-AA3 | Prevent horizontal privilege escalation. | Implemented and verified | backend/app/services/community.py:143; backend/tests/test_drone.py::test_foreign_owner_cannot_update_drone; backend/tests/test_community.py::test_only_the_author_may_edit_or_withdraw | Cross-player edits/reads of projects and posts refused and tested. |
| 12-AA4 | Protect educator and administrator operations. | Blocked by a dependency | none; backend/app/db/models.py:34 Player has no role column | Depends on role/permission system (§6.1); no educator or admin operations exist yet. |
| 12-AA5 | Secure session and token handling. | Implemented, incomplete | backend/app/core/security.py; backend/app/core/config.py; backend/tests/test_security_foundation.py::test_sign_out_everywhere_revokes_earlier_tokens | Revocable tokens and production refusal of unsafe secrets; tokens remain in localStorage. |
| 12-ES1 | Use isolated execution environments. | Not applicable | docs/ARCHITECTURE.md:18; frontend/src/features/hpc/runner.js:18 | No user code runs server-side; grep found no subprocess/eval/exec in backend/app. Code runs in browser workers. §5.1 hardware will need isolation. |
| 12-ES2 | Apply CPU and memory limits. | Implemented, incomplete | frontend/src/engine/interpreter/vm.js:1330; frontend/src/engine/avr/cpu.js:9; frontend/src/engine/interpreter/vm.test.js::never exceeds the statement budget, for any budget size | Client-side statement budgets and recursion depth limits, tested; no memory cap. Server limits NA until server execution exists. |
| 12-ES3 | Apply execution timeouts. | Implemented and verified | frontend/src/features/hpc/runner.js:21; frontend/src/features/matlab/runner.js:20; frontend/src/features/hpc/runner.test.js::releases a worker after failure or deadline and never leaves a pending promise | Browser workers terminated after 5 s; VM preemption tested (infinite loop returns 'running'). Client-side only. |
| 12-ES4 | Restrict filesystem access. | Not applicable | frontend/src/engine/runtime/python.test.js:51 | No server execution; in-browser custom interpreters expose no filesystem (Pi Python subset rejects imports). |
| 12-ES5 | Restrict network access. | Not applicable | frontend/src/engine/runtime/network.js:1 | No server execution; WiFi/HTTP/MQTT in simulators are virtual, user code gets no real network access. |
| 12-ES6 | Validate uploaded files. | Implemented, incomplete | backend/app/schemas/projects.py:53; frontend/src/features/sandbox/projectFile.js:61; frontend/src/features/courses/CertificateDetails.jsx:9 | No server upload endpoints; thumbnails only size-checked (no image/MIME check); client imports parsed and size-capped. |
| 12-ES7 | Prevent arbitrary host command execution. | Not applicable | backend/app/services/agent_projects.py:1 | Backend never executes user input (no subprocess/os.system/eval found); MCP only validates and stores circuit JSON. |
| 12-DS1 | Protect private learner data. | Implemented and verified | backend/app/services/community.py:72; backend/app/core/security.py:20; backend/tests/test_community.py::test_thread_lifecycle_and_public_reading; backend/tests/test_projects_showcase.py::test_projects_are_private_to_their_owner | Bcrypt passwords, private projects, no username in public payloads (tested); no account deletion/export; token in localStorage. |
| 12-DS2 | Validate file ownership. | Implemented and verified | backend/app/services/projects.py:23; backend/app/services/certificates.py:80; backend/tests/test_certificates.py::test_duplicate_issue_is_immutable_and_mine_is_owned | Stored artefacts (projects, certificate records) filtered by owner; certificate PDFs public by UUID by design. |
| 12-DS3 | Apply appropriate retention policies. | Not implemented | none; grep retention/purge in backend and docs found no policy | Guest players and data kept indefinitely; no deletion endpoint, purge job or documented retention. |
| 12-DS4 | Secure backup storage. | Implemented, incomplete | backend/app/db/backup.py; Makefile backup | Backups can be made and restored (tested); storing them securely (encryption, off-site) is left to the operator. |
| 12-DS5 | Audit sensitive operations. | Not implemented | none; grep audit in backend/app returned nothing | Sensitive operations (claim, login, certificate issue, MCP token issue) are not audited. |
| 12-ST1 | Authentication tests. | Implemented and verified | backend/app/services/auth.py:1; backend/tests/test_players_auth.py::test_guest_me_claim_login; backend/tests/test_players_auth.py::test_me_requires_a_token | Guest, claim, login, bad credentials and missing/invalid tokens tested. |
| 12-ST2 | Authorization tests. | Implemented and verified | backend/app/services/community.py:143; backend/tests/test_community.py::test_only_the_author_may_edit_or_withdraw | Author-only edit/withdraw and answer acceptance tested; no role-based authorization to test. |
| 12-ST3 | IDOR tests. | Implemented and verified | backend/app/services/projects.py:23; backend/tests/test_projects_showcase.py::test_projects_are_private_to_their_owner; backend/tests/test_mcp.py::test_ownership_revocation_rotation_and_snapshot | Foreign project ids return 404 via REST and MCP. |
| 12-ST4 | Input validation tests. | Implemented and verified | backend/app/schemas/community.py:1; backend/tests/test_community.py::test_input_rules_reject_unusable_posts; backend/tests/test_assistant.py::test_bounded_input | Size, enum and format validation tested on community, assistant, projects, courses. |
| 12-ST5 | File upload tests. | Implemented, incomplete | backend/app/schemas/projects.py:53; backend/tests/test_projects_showcase.py::test_oversized_thumbnail_is_rejected; frontend/src/features/sandbox/projectFile.test.js::rejects block mode for Python and malformed JSON | Only size-limit and malformed-JSON import tests; no content-type or malicious-file tests. |
| 12-ST6 | Rate-limit tests. | Implemented and verified | backend/app/services/rate_limits.py; backend/tests/test_security_foundation.py::test_login_attempts_are_limited_per_username; backend/tests/test_security_foundation.py::test_guest_creation_is_limited_per_client_address; backend/tests/test_security_foundation.py::test_certificate_attempts_are_limited_per_player | Every budget has a 429 test. |
| 12-ST7 | Execution isolation tests. | Not applicable | frontend/src/engine/runtime/python.test.js:51 | No server-side execution to isolate; client interpreter bounds tested in vm.test.js and python.test.js. |
| 12-ST8 | Dependency scanning. | Not implemented | none; no .github/, dependabot, pip-audit or npm audit in repo | No dependency scanning and no CI. |
| 12-ST9 | Secret scanning. | Not implemented | none; no gitleaks/trufflehog/pre-commit config; no CI | No secret scanning. |

### §13.1 Unified Navigation

| ID | Requirement | Status | Evidence | Note |
| --- | --- | --- | --- | --- |
| 13.1-R1 | Dashboard. | Not implemented | frontend/src/App.jsx:79 | No dashboard route; '/' is the marketing LandingPage. |
| 13.1-R2 | Explore. | Not implemented | frontend/src/features/workspace/AppHeader.jsx:32 | No Explore section; nearest are /courses directory and /tutorials hub. |
| 13.1-R3 | Learning paths. | Blocked by a dependency | frontend/src/features/workspace/AppHeader.jsx:32 | Depends on learning paths (§3.1). |
| 13.1-R4 | Courses. | Implemented, incomplete | frontend/src/features/workspace/AppHeader.jsx:45 | /courses is not a top-level nav item; it is grouped under Tutorials and reached via page links. |
| 13.1-R5 | Simulators. | Implemented and verified | frontend/src/features/workspace/AppHeader.jsx:35; frontend/src/features/sandbox/SandboxNavSidebar.jsx:1; frontend/src/features/sandbox/sandboxNav.test.jsx::renders every bench once, marks the current one and states how work is kept | Sandbox nav item plus a bench rail across simulators, tested. |
| 13.1-R6 | Challenges. | Blocked by a dependency | frontend/src/features/workspace/AppHeader.jsx:33 | Depends on challenge system (§4.3); Campaign is the nearest nav item. |
| 13.1-R7 | Projects. | Implemented, incomplete | frontend/src/features/workspace/AppHeader.jsx:36; frontend/src/features/sandbox/SandboxPage.jsx:176 | Showcase nav item plus a 'My projects' modal inside sandbox; no projects page. |
| 13.1-R8 | Community. | Implemented, insufficiently tested | frontend/src/features/workspace/AppHeader.jsx:37 | Community header nav item exists; no test asserts the nav entry. |
| 13.1-R9 | Certificates. | Implemented, incomplete | frontend/src/App.jsx:85; frontend/src/features/workspace/AppHeader.jsx:44 | /certificates route exists but is not in header nav; reachable only from course pages. |
| 13.1-R10 | Profile. | Implemented, insufficiently tested | frontend/src/features/workspace/AppHeader.jsx:133 | Profile reached via account menu; no test covers this navigation. |

### §13.2 Dashboard

| ID | Requirement | Status | Evidence | Note |
| --- | --- | --- | --- | --- |
| 13.2-R1 | Continue learning. | Not implemented | frontend/src/features/campaign/CampaignMap.jsx:112 | No dashboard; nearest is CampaignMap 'Continue' to next unstarred level. |
| 13.2-R2 | Current learning paths. | Blocked by a dependency | none; no dashboard or learning paths | Depends on learning paths (§3.1) and dashboard. |
| 13.2-R3 | Competency progress. | Blocked by a dependency | none; no competencies | Depends on competencies (§3.1/§4.2). |
| 13.2-R4 | Upcoming assignments. | Blocked by a dependency | none; no assignments | Depends on classrooms and assignments (§6.2/§6.3). |
| 13.2-R5 | Recent achievements. | Not implemented | frontend/src/features/profile/ProfilePage.jsx:1 | No dashboard; profile shows XP, stars and cosmetics, course rewards shown per course. |
| 13.2-R6 | Recommended activities. | Not implemented | none; searched for recommend* in dashboard/landing | No recommendation surface. |
| 13.2-R7 | Recent projects. | Not implemented | frontend/src/features/sandbox/SandboxPage.jsx:176 | No dashboard; nearest is the sandbox 'My projects' modal. |

### §13.3 Learning Experience

| ID | Requirement | Status | Evidence | Note |
| --- | --- | --- | --- | --- |
| 13.3-R1 | Course objectives. | Implemented, incomplete | frontend/src/features/hpc/HpcCourse.jsx:37; frontend/src/features/courses/CoursePage.jsx:69 | Only HPC course pages show outcomes; other nine course shells show a summary without objectives. |
| 13.3-R2 | Prerequisites. | Implemented, incomplete | frontend/src/features/courses/CoursePage.jsx:92; frontend/src/features/courses/content.test.js::has substantive lessons, distinct assessment questions, valid preparation and a working lab target | Advisory prerequisites shown in nine shells, missing on AvrPage; tests validate data, not rendering. |
| 13.3-R3 | Content navigation. | Implemented and verified | frontend/src/features/courses/CoursePage.jsx:75; frontend/src/features/courses/courses.test.jsx::resets in-progress choices between courses and provides previous/next navigation | Section outline and previous/next links; similar shells tested (hpc.test.jsx). |
| 13.3-R4 | Lesson progress. | Implemented and verified | frontend/src/features/courses/CoursePage.jsx:100; frontend/src/features/courses/courses.test.jsx::retains choices and lesson checks while switching languages, including translated grading feedback | Lesson read checkboxes and attempt counters; progress browser-local only. |
| 13.3-R5 | Learning materials. | Implemented and verified | frontend/src/features/courses/CoursePage.jsx:96; frontend/src/features/courses/courses.test.jsx::shows lessons, worked examples and the real related lab without revealing answers before submission | Lessons, worked examples, formulas and labs rendered and tested. |
| 13.3-R6 | Exercises. | Implemented and verified | frontend/src/features/courses/CoursePage.jsx:122; frontend/src/features/courses/courses.test.jsx::keeps practice separate from exam attempts and answers | Practice questions separate from exams, tested. |
| 13.3-R7 | Assessments. | Implemented and verified | frontend/src/features/courses/CoursePage.jsx:123; frontend/src/features/courses/courses.test.jsx::saves 80% as passing, locks submitted choices and does not count duplicate submits | Course exam with 80% pass threshold, tested. |
| 13.3-R8 | Related resources. | Implemented and verified | frontend/src/features/courses/CoursePage.jsx:124; frontend/src/features/courses/learningMap.test.jsx::shows connected courses on lesson pages with the neighbouring bridge steps | Reference reading, related labs and connected courses rendered and tested. |
| 13.3-R9 | Next recommended lesson. | Implemented and verified | frontend/src/features/courses/CoursePage.jsx:127; frontend/src/features/courses/courses.test.jsx::resets in-progress choices between courses and provides previous/next navigation | Sequential next-course link, not a personalised recommendation. |

### §13.4 Simulator Experience

| ID | Requirement | Status | Evidence | Note |
| --- | --- | --- | --- | --- |
| 13.4-R1 | Workspace. | Implemented and verified | frontend/src/features/sandbox/SandboxBenchLayout.jsx:17; frontend/src/features/workspace/WorkspacePage.test.jsx::adds parts at valid locations and keeps the simulator running through edits | Shared bench shell plus circuit workspace, tested. |
| 13.4-R2 | Component or configuration panel. | Implemented and verified | frontend/src/features/workspace/PartsDrawer.jsx:8; frontend/src/features/workspace/Inspector.jsx:14; frontend/src/features/workspace/WorkspacePage.test.jsx::adds parts at valid locations and keeps the simulator running through edits | Parts drawer and inspector in circuit workspace; IDE benches have their own panels. |
| 13.4-R3 | Execution controls. | Implemented and verified | frontend/src/features/workspace/AppHeader.jsx:244; frontend/src/features/workspace/WorkspacePage.test.jsx::keeps shared projects read-only while exposing Run | Run/Stop and reset sim controls, tested. |
| 13.4-R4 | Output and diagnostics. | Implemented and verified | frontend/src/features/code/SerialMonitor.jsx:10; frontend/src/features/code/editors.test.jsx::explains baud mismatch and sends newline-terminated input | Serial monitor, objectives panel and diagnostics, tested. |
| 13.4-R5 | Documentation. | Implemented and verified | frontend/src/features/sandbox/SandboxBenchLayout.jsx:47; frontend/src/features/sandbox/sandboxNav.test.jsx::titles bench pages from the directory and reports the real save behaviour | Bench descriptions and course links in shared shell, tested. |
| 13.4-R6 | Save and restore. | Implemented and verified | frontend/src/features/sandbox/SandboxPage.jsx:176; frontend/src/features/sandbox/SandboxPage.test.jsx::saves a new project and opens its server ID with the same code and saved state | Server save, offline cache, drafts and notebooks, tested. |
| 13.4-R7 | Contextual learning guidance. | Implemented and verified | frontend/src/features/workspace/ObjectivesPanel.jsx:1; frontend/src/features/workspace/ObjectivesPanel.test.jsx::shows the tier-1 hint bubble only for objectives whose tier has been reached | Tiered hints, objectives and AI tutor context, tested. |

### §13.5 Responsive Design

| ID | Requirement | Status | Evidence | Note |
| --- | --- | --- | --- | --- |
| 13.5-R1 | Desktop. | Implemented, insufficiently tested | frontend/src/features/courses/CoursePage.jsx:72; AGENTS.md:594 | Desktop layouts verified manually with Playwright (1440 px); no automated layout test. |
| 13.5-R2 | Laptop. | Implemented, insufficiently tested | frontend/src/features/courses/CoursePage.jsx:72; AGENTS.md:594 | Manual checks at 1024 px only; no automated test. |
| 13.5-R3 | Tablet. | Implemented, insufficiently tested | frontend/src/features/workspace/AppHeader.jsx:165; AGENTS.md:594 | Manual checks at 768/767/640 px only; no automated test. |
| 13.5-R4 | Mobile. | Implemented, insufficiently tested | frontend/src/features/workspace/AppHeader.jsx:174; AGENTS.md:594 | Mobile nav select and responsive classes; landing test only asserts CSS class names; manual 390 px checks. |

### §14.1 Unit Testing

| ID | Requirement | Status | Evidence | Note |
| --- | --- | --- | --- | --- |
| 14.1-R1 | Competency calculations. | Blocked by a dependency | none; no competency logic exists | Depends on competencies (§4.2). |
| 14.1-R2 | Progress calculations. | Implemented and verified | backend/app/domain/xp.py:1; backend/tests/test_progress_xp.py::test_completion_awards_and_upgrades_xp; frontend/src/store/playerStore.test.js::upgrades an existing level and only awards the difference | XP/level/star progress math tested on both tiers. |
| 14.1-R3 | Prerequisite resolution. | Implemented and verified | frontend/src/features/campaign/gating.js:19; frontend/src/features/campaign/CampaignMap.test.jsx::unlocks the next level once the previous one has a star | Campaign unlock gating tested; course prerequisites are advisory and only data-validated. |
| 14.1-R4 | Assessment evaluation. | Implemented and verified | backend/app/services/certificates.py:110; frontend/src/features/courses/content.test.js::grades complete, failed and incomplete attempts at the 80% boundary; backend/tests/test_certificates.py::test_requires_auth_consent_current_version_valid_complete_passing_answers | Client and server exam grading tested at the 80% boundary. |
| 14.1-R5 | Certificate verification. | Implemented and verified | backend/app/services/certificates.py:87; backend/tests/test_certificates.py::test_invalid_codes_and_configured_origin_not_request_host | Verification lookup, invalid codes and PDF fingerprints tested. |
| 14.1-R6 | Permission checks. | Implemented and verified | backend/app/services/community.py:143; backend/tests/test_community.py::test_only_the_author_may_edit_or_withdraw; frontend/src/features/sandbox/SandboxPage.test.jsx::does not bypass a rejected server authorization using the offline cache | Ownership/authorship checks tested (via TestClient); no role permissions exist to test. |
| 14.1-R7 | Search filtering. | Implemented and verified | backend/app/services/community.py:162; backend/tests/test_community.py::test_filters_search_sorting_and_pagination; frontend/src/features/courses/courses.test.jsx::filters both tracks by level and translated topic while preserving URL filters | Search/filter logic tested for community, courses, tutorials. |
| 14.1-R8 | Notification rules. | Blocked by a dependency | none; no notifications | Depends on notifications (11.2-R10). |

### §14.2 Integration Testing

| ID | Requirement | Status | Evidence | Note |
| --- | --- | --- | --- | --- |
| 14.2-R1 | Authentication and profile workflows. | Implemented and verified | backend/app/services/players.py:1; backend/tests/test_players_auth.py::test_guest_me_claim_login | Guest creation, profile patch, claim and login tested end-to-end through the API. |
| 14.2-R2 | Course enrollment. | Not implemented | none; grep enrol in backend/app and frontend/src returned nothing | No enrollment concept; courses are open without enrolling. |
| 14.2-R3 | Learning-path completion. | Blocked by a dependency | none; no learning paths | Depends on learning paths (§3.1). |
| 14.2-R4 | Assessment submissions. | Implemented, incomplete | backend/app/services/certificates.py:99; backend/tests/test_certificates.py::test_requires_auth_consent_current_version_valid_complete_passing_answers | Only certificate exam answers are submitted server-side and tested; course exams are client-only. |
| 14.2-R5 | Project submissions. | Implemented, incomplete | backend/app/services/projects.py:97; backend/tests/test_projects_showcase.py::test_publish_showcase_and_fork | Project save/publish/fork integration-tested; no submission-for-review workflow (capstones unbuilt). |
| 14.2-R6 | Classroom assignments. | Blocked by a dependency | none; no classrooms | Depends on classrooms and assignments (§6.2/§6.3). |
| 14.2-R7 | Certificate issuance. | Implemented and verified | backend/app/services/certificates.py:99; backend/tests/test_certificates.py::test_issues_and_parses_exact_pdfs_for_all_160_courses | Issuance, immutability, ownership and PDF content tested. |
| 14.2-R8 | AI provider integrations. | Implemented, incomplete | backend/app/services/assistant.py:159; backend/tests/test_assistant.py::test_context_and_locale_reach_openrouter_through_openai_sdk | Mocked OpenRouter tests cover context and errors; credit-exhaustion fallback making up to 9 sequential free-model calls is untested. |
| 14.2-R9 | Hardware service communication. | Blocked by a dependency | none; no hardware service | Depends on hardware integration framework (§5.1). |

### §14.3 End-to-End Testing

| ID | Requirement | Status | Evidence | Note |
| --- | --- | --- | --- | --- |
| 14.3-R1 | Register and complete onboarding. | Not implemented | none; no Playwright/Cypress config or spec; frontend/package.json has no E2E runner | Registration/claim flow exists; browser runs in AGENTS.md:594 were manual. |
| 14.3-R2 | Discover a learning path. | Blocked by a dependency | none; no E2E harness | Depends on learning paths (§3.1) and an E2E harness. |
| 14.3-R3 | Complete prerequisite assessment. | Blocked by a dependency | none; no E2E harness | Depends on prerequisite assessments (§4.1). |
| 14.3-R4 | Enroll in a learning path. | Blocked by a dependency | none; no E2E harness | Depends on learning paths and enrollment. |
| 14.3-R5 | Complete lessons and exercises. | Not implemented | none; no E2E harness | Lessons/exercises exist; only jsdom component tests cover them. |
| 14.3-R6 | Submit an assessment. | Not implemented | none; no E2E harness | Course exams exist; only jsdom component tests cover them. |
| 14.3-R7 | Complete a practical challenge. | Blocked by a dependency | none; no E2E harness | Depends on challenge system (§4.3); campaign headless solutions are unit-level. |
| 14.3-R8 | Submit a capstone. | Blocked by a dependency | none; no E2E harness | Depends on capstone framework (§4.4). |
| 14.3-R9 | Receive feedback. | Blocked by a dependency | none; no E2E harness | Depends on capstone/assessment feedback workflow. |
| 14.3-R10 | Earn and verify a certificate. | Not implemented | none; no E2E harness | Certificate issue/verify exists with API and jsdom tests only. |
| 14.3-R11 | Publish a project portfolio. | Not implemented | none; no E2E harness | Showcase publish exists (no portfolio); no browser-level test. |
| 14.3-R12 | Create a classroom. | Blocked by a dependency | none; no E2E harness | Depends on classrooms (§6.2). |
| 14.3-R13 | Invite learners. | Blocked by a dependency | none; no E2E harness | Depends on classrooms (§6.2). |
| 14.3-R14 | Assign a learning path. | Blocked by a dependency | none; no E2E harness | Depends on classrooms and learning paths. |
| 14.3-R15 | Create an assignment. | Blocked by a dependency | none; no E2E harness | Depends on assignments (§6.3). |
| 14.3-R16 | Review submissions. | Blocked by a dependency | none; no E2E harness | Depends on assignments (§6.3). |
| 14.3-R17 | Provide feedback. | Blocked by a dependency | none; no E2E harness | Depends on assignments/feedback (§6.3). |
| 14.3-R18 | Review classroom analytics. | Blocked by a dependency | none; no E2E harness | Depends on educator analytics (§6.4). |

### §14.4 Regression Testing

| ID | Requirement | Status | Evidence | Note |
| --- | --- | --- | --- | --- |
| 14.4-R1 | Course catalogue. | Implemented and verified | backend/app/services/courses.py:7; backend/tests/test_courses.py::test_public_courses_and_formula_content; frontend/src/features/courses/courses.test.jsx::shows saved passes on the catalog and handles unknown courses | Suites exist but run only via make check; no CI. |
| 14.4-R2 | Campaign and learning progression. | Implemented and verified | backend/app/services/progress.py:1; backend/tests/test_health_and_quests.py::test_expanded_campaign_summary_detail_and_completion; frontend/src/features/campaign/CampaignMap.test.jsx::unlocks the next level once the previous one has a star | Campaign progression and headless quest solutions tested; no CI. |
| 14.4-R3 | Existing tutorials. | Implemented and verified | backend/app/services/tutorials.py:1; backend/tests/test_tutorials.py::test_public_tutorials_have_progression_and_explanations; frontend/src/features/tutorials/tutorials.test.jsx::filters by board, difficulty and topic in learning-path order | Tutorial API and UI tests; 106 board combinations simulated; no CI. |
| 14.4-R4 | Existing simulators. | Implemented and verified | frontend/src/engine/interpreter/vm.js:1; frontend/src/engine/interpreter/interpreter.test.js::wraps int × int before the store, even into a long | ~122 vitest files cover engines and benches; no CI. |
| 14.4-R5 | Certificates. | Implemented and verified | backend/app/services/certificates.py:99; backend/tests/test_certificates.py::test_record_survives_catalogue_changes_and_account_claim | Certificate API and UI tests; no CI. |
| 14.4-R6 | Community. | Implemented and verified | backend/app/services/community.py:1; backend/tests/test_community.py::test_thread_lifecycle_and_public_reading | 12 backend and 10 UI community tests; no CI. |
| 14.4-R7 | Existing authentication. | Implemented and verified | backend/app/services/auth.py:1; backend/tests/test_players_auth.py::test_guest_me_claim_login; frontend/src/store/playerStore.test.js::claims a guest account and keeps its progress | Auth tested on both tiers; no CI. |
| 14.4-R8 | Existing APIs. | Implemented and verified | backend/app/api/router.py:24; backend/tests/test_exports_leaderboard.py::test_bom_csv; backend/tests/test_health_and_quests.py::test_health_reports_levels | Every router has pytest coverage; no OpenAPI snapshot/contract test; no CI. |

### §14.5 Performance Testing

| ID | Requirement | Status | Evidence | Note |
| --- | --- | --- | --- | --- |
| 14.5-R1 | Dashboard loading. | Blocked by a dependency | scripts/check.sh:25 | Depends on dashboard (§13.2); only a bundle-size budget exists, no load-time measurement. |
| 14.5-R2 | Course catalogue response time. | Not implemented | none; no timing or load tests in backend/tests | Catalogue response time not measured. |
| 14.5-R3 | Search latency. | Not implemented | backend/app/services/search.py | Global search exists (3.3); latency is not budgeted or tested. Manual in-process sample 2026-12-07 (SQLite, empty community tables): median 3.7 ms, p95 6 ms. |
| 14.5-R4 | Assessment submission latency. | Not implemented | none; no latency tests | Submission latency (e.g. certificate PDF build) not measured. |
| 14.5-R5 | Simulator execution time. | Implemented and verified | frontend/src/engine/circuit/evaluate.test.js:479; frontend/src/engine/interpreter/vm.test.js::runs at least 2 million statements per second | Interpreter and circuit solver timed; test titled 'under 2 ms' asserts <20 ms (:496); other simulators unmeasured. |
| 14.5-R6 | Background job throughput. | Blocked by a dependency | none; no background workers | Depends on background job infrastructure (11.5). |
| 14.5-R7 | Database query performance. | Implemented, incomplete | backend/tests/test_community.py:302; backend/tests/test_community.py::test_reading_a_thread_does_not_scale_its_query_count_with_replies | One N+1 query-count guard; no timing, Postgres, concurrency or multi-worker tests. |

### §14.6 Accessibility Testing

| ID | Requirement | Status | Evidence | Note |
| --- | --- | --- | --- | --- |
| 14.6-R1 | Keyboard-only navigation. | Implemented and verified | frontend/src/ui/Menu.jsx:16; frontend/src/ui/ui.test.jsx::navigates with arrow keys and closes on Escape; frontend/src/ui/ui.test.jsx::uses roving tabindex and arrow keys with automatic activation | Keyboard operability tested for primitives, canvas and shortcuts; no page-level keyboard-only journey. |
| 14.6-R2 | Screen-reader checks. | Implemented, incomplete | frontend/src/features/workspace/ObjectivesPanel.test.jsx:39; frontend/src/features/workspace/ObjectivesPanel.test.jsx::announces progress in a polite live region | Role/ARIA/live-region queries in jsdom; no real screen-reader passes (AGENTS.md lists them as not done). |
| 14.6-R3 | Color contrast. | Not implemented | docs/DESIGN.md:8 | WCAG AA palette documented; no automated contrast check (no axe or similar). |
| 14.6-R4 | Focus management. | Implemented and verified | frontend/src/ui/Modal.jsx:24; frontend/src/ui/ui.test.jsx::closes on Escape and restores focus to the opener; frontend/src/features/courses/courses.test.jsx::rejects incomplete exams, focuses the missing question and keeps existing choices | Focus trap/restore and error focus tested. |
| 14.6-R5 | Responsive layout. | Implemented, incomplete | frontend/src/features/landing/landing.test.jsx:109; frontend/src/features/landing/landing.test.jsx::includes mobile-friendly responsive layout classes on call-to-action buttons and grids | Only CSS class-name assertions on landing; real viewport checks were manual. |
| 14.6-R6 | Form validation accessibility. | Implemented and verified | frontend/src/ui/forms.jsx:19; frontend/src/ui/smoke.test.jsx::wires the render-prop id and prefers error over hint | aria-describedby error wiring and role=alert form errors tested. |
