# Backend API (FastAPI) — base path `/api`

Auth: JWT bearer (`Authorization: Bearer <token>`), HS256, 30-day expiry, payload `{ sub: player_id, ver, iat, exp }`.
`ver` is the player's token version; a token whose `ver` differs from `players.token_version` is rejected
(401). Tokens issued before versions existed carry no `ver` and count as version 0.
Errors: FastAPI default `{ "detail": "..." }`. All timestamps ISO-8601 UTC. IDs are UUID4 strings.
Unexpected failures: 500 `{ "detail": "internal_error", "request_id": "..." }` with no internal details.
Request ids: every response carries `X-Request-ID`; a well-formed incoming value (8–64 of `[A-Za-z0-9._-]`)
is kept, otherwise one is generated. Logs and audit records carry the same id.
Rate limits (shared by every API worker, CONTRACTS §33): 429 with `detail` one of `login_rate_limited`,
`guest_rate_limited`, `claim_rate_limited`, `certificate_rate_limited`, `community_rate_limited`,
`assistant_rate_limited`.
CORS: origins from `CORS_ORIGINS` (default `http://localhost:5173,http://localhost:8080`); `X-Request-ID` is exposed.

## Health
`GET /api/health` → `{ "status": "ok", "version": "1.0.0", "db": "ok", "levels": 32 }`

## Players & auth
- `POST /api/players/guest` → 201 `{ token, player }` — creates an anonymous player with `display_name` like `Cadet-4f3a`.
- `GET /api/players/me` (auth) → `Player`
- `PATCH /api/players/me` (auth) `{ display_name?, settings?: { audio?, skin?, wire_palette?, monitor_baud? } }` → `Player` (422 when `skin`/`wire_palette` is not yet unlocked for the player's level)
- `POST /api/players/claim` (auth) `{ username, password }` → `Player` — attaches credentials to the guest (409 if username taken, 400 if already claimed; username 3–24 `[a-z0-9_]`, password ≥ 6).
- `POST /api/auth/login` `{ username, password }` → `{ token, player }` (401 on bad credentials; usernames are case-insensitive; 429 `login_rate_limited` after 10 attempts per username or 100 per client address in 15 minutes).
- `POST /api/players/me/sign-out-everywhere` (auth) → `{ token, player }` — revokes every token issued so far (including the one used) and returns a new token for the calling device.
- Guest creation is limited to 200 per client address per hour (429 `guest_rate_limited`); claiming to 10 attempts per player per 15 minutes (429 `claim_rate_limited`).
```
Player { id, display_name, username: string|null, xp, level, xp_into_level, xp_for_next, unlocked: { skins: [...], wire_palettes: [...] }, settings: { audio, skin, wire_palette }, created_at, stats: { levels_completed, total_stars, projects } }
```
XP → level: cumulative `xp_for_level(n) = 100*(n-1)*n/2` (level 1 at 0, level 2 at 100, level 3 at 300). Unlocks from `content/cosmetics.json` (`unlockLevel <= level`). Completion XP: `xp_for_completion(level_xp, stars, prev_stars) = round(level_xp*(1+0.25*(stars-1))) - round(level_xp*(1+0.25*(prev_stars-1)))` (prev_stars 0 → full amount). Mirrors `frontend/src/lib/xp.js`.

## Quests (public)
- `GET /api/quests` → `{ worlds: [ { ...world, levels: [ LevelSummary ] } ] }`; `LevelSummary { id, worldId, order, title, codeName, board, xp, estimatedMinutes, summary, concepts, difficulty }`. Difficulty is `intermediate|hard` for worlds 6–7 and null for older levels without an authored tier.
- `GET /api/quests/{level_id}` → full level JSON (404 if unknown)

## Progress (auth)
- `GET /api/progress` → `{ progress: { [levelId]: { stars, xp_earned, attempts, hint_tier_max, completed_at, best_code_lines, solution: { circuit, code } | null } } }`
- `POST /api/progress/{level_id}/attempt` `{ hint_tier?: 0..3 }` → `{ attempts, hint_tier_max }`
- `POST /api/progress/{level_id}/complete` `{ stars: 1..3, objectives_passed: [ids], code_lines, component_count, damage_count, duration_ms, code?, circuit? }`
  → validates: level exists; `objectives_passed` ⊇ all objective ids of the level (else 422); stars ∈ 1..3.
  XP per `xp_for_completion` above; stars never decrease; `solution` (≤ 200 kB) stored when provided.
  → `{ progress: {...}, player: Player, xp_gained, level_up: bool, newly_unlocked: { skins:[], wire_palettes:[] } }`

## Projects (auth; sandbox saves)
Supported `board` ids: `uno`, `nano`, `esp32`, `esp32s3`, `raspberrypi4`, `raspberrypi5`.
Unknown ids return 422. The board must match `circuit.mcu` when present and any controller component;
at most one controller is allowed. Partial updates validate the merged document before saving.
Raspberry Pi projects require `editor_mode: 'text'` because they contain Python, not Arduino blocks.
`code`, `blockly_xml`, and serialized `circuit` each have a 200 KiB UTF-8 limit on create/update.

- `GET /api/projects` → `{ projects: [ ProjectSummary ] }` (mine, newest first)
- `POST /api/projects` `{ name, description?, board, board_mode, circuit, code, blockly_xml?, editor_mode?: 'text'|'blocks', thumbnail?: dataURL(≤200 kB) }` → 201 `Project`
- `GET /api/projects/{id}` → `Project` (owner only; 404 otherwise)
- `PUT /api/projects/{id}` (same body, partial) → `Project`
- `DELETE /api/projects/{id}` → 204
- `POST /api/projects/{id}/publish` `{ publish: true|false }` → `Project` (sets `share_slug` 8 chars, `is_public`)
```
Project { id, owner_id, owner_name, name, description, board, board_mode, circuit, code, blockly_xml, editor_mode, thumbnail, is_public, share_slug, forked_from: slug|null, views, forks, created_at, updated_at }
ProjectSummary = Project without circuit/code/blockly_xml
```

## Showcase (public read, auth for fork)
- `GET /api/showcase?sort=recent|popular&q=&board=&limit=24&offset=0` → `{ items: [ ProjectSummary ], total }` (public only)
- `GET /api/showcase/{slug}` → `Project` (increments `views`)
- `POST /api/showcase/{slug}/fork` (auth) → 201 `Project` (copy owned by caller, `forked_from = slug`, name "Fork of …"; increments source `forks`)

## Exports
- `POST /api/export/bom` `{ circuit: CircuitDoc }` → `text/csv` attachment `bom.csv` with columns `Qty,Part,Value,Catalog ID,Est. unit price (USD),Vendor,Link`. Component→catalog mapping via `content/catalog.json` (mapping: `resistor` → `resistor_<ohms>`, `nano` → `arduino_nano`, `esp32s3` → `esp32_s3`, `potentiometer` → `potentiometer_10k`, `diode` → `diode_1n4007`, `transistor_npn` → `transistor_2n2222`, `servo` → `servo_sg90`, `neopixel_ring` → `neopixel_ring_12`, `ultrasonic_hcsr04` → `hcsr04`, others → same name; , `led` → `led_<color>`, `uno` → `arduino_uno`, `esp32` → `esp32_devkit_v1`, breadboards from `boardMode`, plus one `jumper_wires` line when wires exist). Unknown catalog ids get a generic row.
- `POST /api/export/bom.json` same input → `{ rows: [...] , total_usd }` (used by the UI table).

## Leaderboard (public)
- `GET /api/leaderboard?limit=20` → `{ items: [ { display_name, xp, level, total_stars, levels_completed } ] }`

## Boards and tutorials (public)
- `GET /api/boards` → `{ boards: [{ id, name, family, language, logic_voltage, adc_bits, simulation }] }`.
  `simulation` is `arduino-subset` or `python-gpio-subset`; Raspberry Pi has no built-in ADC.
- `GET /api/tutorials?board=&difficulty=&q=` → `{ tutorials: [...], total }`.
  Difficulty: `Easy`, `Intermediate`, `Hard`; results follow that progression, then authored order.
- `GET /api/tutorials/{tutorial_id}` → full tutorial, including explanations, steps, code and board-specific
  code overrides (404 if missing). See `TUTORIALS.md` and `RASPBERRY_PI.md` for the content/runtime contracts.

## Models (SQLAlchemy)
players(id, display_name, username unique null, password_hash null, xp int, settings json, created_at), progress(id, player_id fk, level_id, stars, xp_earned, attempts, hint_tier_max, best_code_lines, solution json null, completed_at null, unique(player_id, level_id)),
projects(id, owner_id fk, name, description, board, board_mode, circuit json, code text, blockly_xml text null, editor_mode, thumbnail text, is_public bool, share_slug unique null, forked_from null, views, forks, created_at, updated_at),
discussion_threads(id, author_id fk, category, title, body, board null, project_slug null, views, reply_count, is_solved, is_deleted, edited_at null, last_activity_at, created_at, updated_at),
discussion_posts(id, thread_id fk, author_id fk, body, is_answer, is_deleted, edited_at null, created_at, updated_at).
course_progress(player_id fk, course_id, course_version, read_lessons json, attempts, best_percent null, last_percent null, imported_attempts, imported_best_percent null, updated_at; pk(player_id, course_id)),
course_exam_attempts(id, player_id fk, course_id, course_version, percent, passed, created_at),
path_enrollments(player_id fk, path_id, path_version, enrolled_at; pk(player_id, path_id)),
audit_events and rate_limit_buckets (CONTRACTS §33). Schema changes are Alembic revisions in `backend/app/db/migrations`.
JSON columns: use `sqlalchemy.JSON` (works on SQLite and Postgres).
Env: `DATABASE_URL` (default `sqlite:///./voltquest.db`), `JWT_SECRET` (default dev secret + startup warning), `CONTENT_DIR` (default `../content`), `CORS_ORIGINS`.

## Public self-study courses (2026-09-13)

- `GET /api/courses?track=&difficulty=&q=` → `{ tracks, courses, total }` in track/course order.
  Difficulty is `Fundamental|Intermediate`; track ids come from `content/courses.json`; search is
  case-insensitive over titles, summaries and lesson titles (maximum 200 characters).
- `GET /api/courses/{course_id}` → complete course or 404. Invalid filters return 422.

Both endpoints are public. Missing content returns an empty catalog. Answer keys and explanations
are public study material. Course progress is kept in the browser and stored per player through
`/api/course-progress` (below); it grants no campaign XP.
The separate certificate issuance endpoint grades submitted answers on the server.
`api.courses.list(params)` and `api.courses.get(id)` expose the endpoints in the frontend API client.

The catalogue includes `track=programming` (12 C/Arduino C++/ESP32 courses). `/api/courses` serves only
`content/courses.json`; [CATALOG.md](CATALOG.md) lists every track and course with current counts. Programming details include optional
`codeExample:{title,code,output,explanation,exercise,tutorialId,boards}`; output is an authored
expectation and the API never runs the code. Existing course ids, versions and grading shapes remain.

## Course progress (2026-12-07)

Player auth (guests allowed). Courses are every entry of `content/course-catalog.json`; progress belongs
to the course's current `version` and resets when it changes (attempt history is kept).
```
CourseProgress { course_id, course_version, read: [lessonId], attempts, best_percent|null, last_percent|null,
                 passed, imported_attempts, imported_best_percent|null, updated_at }
```
`attempts`, `best_percent`, `last_percent` and `passed` (best ≥ 80) count only exams graded on the server.
`imported_*` hold browser history uploaded by the import; it was graded in the browser and is reported as
self-reported.
- `GET /api/course-progress` → `{ progress: [CourseProgress] }` — current-version entries only.
- `PUT /api/course-progress/{course_id}` `{ course_version, read: [lessonId] }` → `CourseProgress` — replaces
  the read set (stored in lesson order). 404 unknown course, 409 other version, 422 unknown lesson id.
- `POST /api/course-progress/{course_id}/attempts` `{ course_version, answers: {questionId: optionId} }` →
  `{ percent, passed, progress }` — graded on the server; the answers are not stored. 422 incomplete or
  invalid answers; 429 `exam_rate_limited` after 30 attempts per player in 10 minutes. No campaign XP.
- `POST /api/course-progress/import` `{ entries: { courseId: { version, read, attempts, bestPercent } } }` →
  `{ imported, skipped: [courseId], progress: [CourseProgress] }` — merges the browser's `vq.courses.v1`
  record: reads are combined, scores kept as self-reported, unknown courses and other versions skipped.
  Idempotent; audited as `progress.imported`; 429 `import_rate_limited` after 10 per player per hour.

## Learning paths and competencies (2026-12-07)

Paths and competencies are defined in `content/paths.json` over catalogue courses (CONTRACTS §35). The
definitions are public; progress needs player auth (guests allowed). Course routes stay open: a path's
status says what counts toward the path, never what a learner may open.
```
PathSummary { id, version, title, category, summary, difficulty_from, difficulty_to, estimated_minutes,
              optional_minutes, module_count, course_count, optional_course_count }
CourseRef   { id, title, track, path, difficulty, minutes, lessons }
Competency  { id, title, description, difficulty, required_skills: [id], assessment_criteria,
              mastery_threshold, courses: [CourseRef] }
Path        PathSummary + { introduction, objectives: [text], next_steps: [{ id, title }], competencies: [Competency],
              modules: [{ id, title, summary, optional, requires: [moduleId], courses: [CourseRef] }] }
PathProgress { path_id, path_version, enrolled, enrolled_version|null, enrolled_at|null, complete, verified,
               required_courses, passed_courses, verified_courses, next_course_id|null,
               modules: [{ module_id, status: completed|available|locked, passed, total }],
               courses: [{ course_id, passed_by: server|self_reported|null, best_percent|null,
                           imported_best_percent|null, read, lessons }],
               competencies: [CompetencyStatus] }
CompetencyStatus { competency_id, state: not_started|in_progress|mastered, mastered_courses, total_courses,
                   evidence: [{ course_id, best_percent|null, imported_best_percent|null, meets_threshold }] }
```
`course_count`, `estimated_minutes` and the difficulty range cover required modules; optional modules are
counted apart. `passed_courses` and `verified_courses` count required courses passed by any source and by
server-graded exams. `next_course_id` is the first unpassed course in an available module (required
modules first).
- `GET /api/paths` → `{ paths: [PathSummary] }`.
- `GET /api/paths/{path_id}` → `Path`; 404 unknown path.
- `GET /api/paths/mine` (auth) → `{ paths: [{ path: PathSummary, enrolled_version, enrolled_at, complete, verified,
  required_courses, passed_courses, next_course: CourseRef|null }] }` — followed paths in enrollment order;
  enrollments in paths removed from the content are skipped.
- `GET /api/paths/{path_id}/progress` (auth) → `PathProgress` — computed on every request, enrolled or not.
- `POST /api/paths/{path_id}/enrollment` (auth) → `PathProgress` — idempotent: enrolling again keeps the
  first date and records the current path version. Audited as `path.enrolled` the first time only.
- `DELETE /api/paths/{path_id}/enrollment` (auth) → 204 — idempotent; course progress is untouched.
  Audited as `path.left` only when an enrollment existed.
- Enrollment changes share a limit: 429 `enrollment_rate_limited` after 30 per player in 10 minutes.
- `GET /api/competencies` → `{ competencies: [Competency] }`.
- `GET /api/competencies/mine` (auth) → `{ competencies: [CompetencyStatus] }` for every competency.

## Global search (2026-12-07)

One public search over learning paths, competencies, catalogue courses, tutorials, campaign levels,
published projects and live discussions (CONTRACTS §36). No auth; nothing about the caller is used.
```
SearchResult { type: path|course|topic|tutorial|level|project|thread, id, title, summary, url,
               category: { id, label }|null, difficulty|null, date|null }
Facet        { id, label, count }
```
`url` is the app route of the result (`/paths/{id}`, a course page, `/paths/{path}#competency-{id}`,
`/tutorials/{id}`, `/play/{id}`, `/showcase/{slug}`, `/community/{threadId}`). `difficulty` is
`Fundamental`, `Intermediate`, `Advanced`, `Expert` or a range such as `Fundamental → Advanced`; community results
have none. `date` (ISO 8601) is set for projects (published) and discussions (last activity) only.
- `GET /api/search?q=&type=&difficulty=&category=&sort=&limit=&offset=` →
  `{ query, terms: [word], total, offset, limit, results: [SearchResult],
     facets: { types: [Facet], difficulties: [Facet], categories: [Facet] }, recommendations: [SearchResult] }`.
  `q` ≤ 200 characters (at most 8 words are used; an empty query lists everything the filters allow);
  `type` may repeat (`type=course&type=tutorial`, none = all); `difficulty` is `Fundamental`,
  `Intermediate`, `Advanced` or `Expert` and leaves out community results; `category` ≤ 80 characters (a track,
  path, `tutorials`, campaign world, board or discussion category id); `sort` is `relevance` (default) or
  `recent` (dated results first, newest first); `limit` 1–50 (default 20); `offset` 0–480. Each facet
  counts with every filter applied except its own; at most 30 categories are listed.
  `recommendations` holds up to six learning paths when `total` is 0, otherwise it is empty.
- `GET /api/search/suggest?q=` → `{ suggestions: [{ type, title, url }] }` — up to eight content titles
  containing every query word; never projects or discussions. Not rate limited.
- 422 for out-of-range parameters; 429 `search_rate_limited` after 120 searches per client address in a
  minute (suggestions excluded).

## Course certificates (2026-09-20)

- `POST /api/certificates` (player auth, guests allowed):
  `{course_id,course_version,learner_name,answers:{questionId:optionId},share_consent:true}`.
  Requires five valid current exam answers and at least 80%, for every course in `content/course-catalog.json` (see [CATALOG.md](CATALOG.md)). Success
  and replay return HTTP 200 with the same immutable certificate. Invalid/incomplete/failed
  answers or absent consent return 422; stale version 409; unknown course 404.
- `GET /api/certificates/mine?course_id=` (player auth) → `{certificates:[Certificate]}`.
- `GET /api/certificates/{uuid}` (public) → `Certificate` or 404.
- `GET /api/certificates/{uuid}/pdf` (public) → original PDF attachment or 404.

`Certificate {id,learner_name,course_id,course_version,course_title,course_path,percent,issued_at,
verification_url,pdf_sha256,assessment:'unproctored-self-study',status:'issued'}`. Public records
omit ownership identifiers and answers. PDFs/public records use no-store/noindex headers.
The additive `course_certificates` table stores the snapshot and exact PDF binary, unique by
player/course/version. `PUBLIC_APP_URL` sets the trusted frontend origin in links/QR codes;
request Host headers are ignored. See [CERTIFICATES.md](CERTIFICATES.md) for all boundaries.

## AI assistant (2026-09-12 extension)

- `GET /api/assistant/status` (public) → `{ enabled: boolean }`; exposes no provider credentials.
- `POST /api/assistant/chat` (player auth, guests allowed) → `{ answer: string }`.
  Request: `{ question: string(1..2000), locale?: 'en'|'id', history?: [{role:'user'|'assistant',
  content:string(1..12000)}] (max 8), context: AssistantContext }`. Default locale is English.
  Context: `{ mode:'campaign'|'tutorial'|'sandbox'|'showcase', title:string(≤200), board:object,
  code:string(≤24000), circuit:object, selection?:object[](≤20), simulation?:object,
  lesson?:object|null, truncated?:string[](≤30) }`; serialized UTF-8 context ≤96 KiB.
  Extra top-level fields and system-role history are rejected (422).

The adapter in `api/routes/assistant.py` calls `services/assistant.py`, which uses `AsyncOpenAI`
with `AI_BASE_URL` (default `https://openrouter.ai/api/v1`), `AI_MODEL` (default
`openai/gpt-4.1-mini`) and server-only `OPENROUTER_API_KEY` (`AI_API_KEY` alias). Model output
is capped at 1,600 completion tokens, the SDK has no automatic retries, and the service deadline
is 45 seconds. No chat/snapshot database storage or code execution occurs on this path.
Per-process limits are 10/player/minute, 60/minute globally, one active/player and four active total.
Errors: 503 `assistant_not_configured`, 429 `assistant_rate_limited`, 504 `assistant_timeout`,
502 `assistant_provider_error` / `assistant_invalid_response`. Provider errors never expose keys.

## MCP credentials and context (player auth)

- `GET /api/assistant/mcp/access` → `{ enabled, expires_at: string|null }`.
- `POST /api/assistant/mcp/token` → `{ token, expires_at }` with `Cache-Control: no-store`.
  Issues an opaque `vq_mcp_` bearer token valid for 30 days, replacing the player's previous token.
- `DELETE /api/assistant/mcp/access` → 204; removes token hash and shared snapshot.
- `PUT /api/assistant/mcp/context` accepts the same validated body as chat (only `context` is
  stored) → `{ shared_at }`; requires active MCP access. Shared snapshots are readable for 24 hours.

Additive table: `agent_access(player_id PK/FK, token_hash unique, expires_at, context JSON nullable,
context_updated_at nullable)`. Only a SHA-256 hash of the token is persisted. Token lifetime and
context lifetime are independently checked; creating a new token does not extend snapshot freshness.

## MCP Streamable HTTP (separate MCP bearer auth)

`/api/mcp/` is mounted through `api/mcp.py` using official MCP Python SDK 1.x, stateless HTTP sessions
and JSON responses. The trailing slash is part of the client configuration. Invalid, expired or
revoked tokens return 401; player JWTs are not MCP credentials. Every tool rechecks ownership.
The MCP bearer cannot call ordinary account/project/paid-chat REST endpoints.

Tools: `get_project_guide()`, `get_board(board)`, `get_component(component_type)`,
`get_current_context()`, `list_projects()`, `get_project(project_id)`,
`create_project(name, board='uno', circuit?, code='', description='')`,
`update_project(project_id, expected_updated_at, changes)`.
Creation returns `{project, open_path}`; an omitted circuit produces a valid starter for any of
the six boards. Updates require the exact timestamp returned by `get_project`; stale writes return
a tool error and must re-read. Public projects cannot be changed through MCP. Normal project field
limits apply, plus complete version/layout, exactly one matching MCU, known properties/terminals,
valid footprint placement, at most 200 components and 400 wires. Invalid documents never mutate data.
MCP bodies are limited to 1 MiB. Expected domain failures are MCP tool errors, not HTTP 500 responses.

Tools are backed by `services/agent_access.py` and `services/agent_projects.py`; geometry/catalog
metadata is generated as `content/mcp-catalog.json` (see `ASSISTANT.md`). The endpoint checks Host
against `MCP_ALLOWED_HOSTS` and browser Origin against configured CORS origins, the deployed origin,
and standard loopback dev origins. Add deployment domains explicitly. No tool runs firmware,
executes shell commands, publishes, deletes projects, or changes the browser's unsaved document.

## Community discussions (2026-09-21)

Public read, player auth (guests allowed) to write — the same rule as certificates and the assistant,
and the same identity that may already publish a project to the showcase.
Sections are fixed: `help`, `builds`, `hardware`, `firmware`, `courses`, `ideas`.

- `GET /api/community/threads?category=&board=&project=&q=&sort=active|recent|popular&limit=20&offset=0`
  → `{ items: [ThreadSummary], total, categories: [{ id, label, threads }] }`. `categories` is a
  facet: it honours every filter *except* the selected category. Unknown category/sort/board → 422.
- `POST /api/community/threads` `{ title, body, category, board?, project_slug? }` → 201 `Thread`.
- `GET /api/community/threads/{id}` → `Thread` (increments `views`); 404 if unknown.
- `PATCH /api/community/threads/{id}` `{ title?, body?, category? }` → `Thread` (author only).
- `DELETE /api/community/threads/{id}` → 204 (author only).
- `POST /api/community/threads/{id}/replies` `{ body }` → 201 `Post`.
- `PATCH /api/community/replies/{post_id}` `{ body }` → `Post` (author only).
- `DELETE /api/community/replies/{post_id}` → 204 (author only).
- `POST /api/community/threads/{id}/replies/{post_id}/answer` `{ is_answer }` → `Thread`
  (thread author only; at most one accepted answer, so accepting a second reply moves the mark).

```
Author  { id, display_name, level }                    // never the username
Post    { id, thread_id, author, body, is_answer, is_deleted, edited_at, created_at }
ThreadSummary { id, author, category, title, excerpt, board, project_slug, views, reply_count,
                is_solved, last_activity_at, created_at }
Thread = ThreadSummary + { body, is_deleted, edited_at, posts: [Post] }   // all replies, unpaginated
```

Validation: title 4–120 characters collapsed to one line; body 2–8,000 characters keeping line
breaks and indentation but not control characters; `board` one of the six supported ids;
`project_slug` must match a project **currently published** to the showcase (else 422).
Extra top-level fields are rejected. `board` and `project_slug` are fixed once posted.

`is_deleted` means *withdrawn by its author* and is the only deletion: a withdrawn reply keeps its
place without its text, a withdrawn question with no replies returns 404, and one with replies stays
readable with an empty body and accepts no new replies (422). No endpoint removes another player's
post. Non-authors editing or deleting get **403**, not 404, because the discussion is public.

Errors: 401 unauthenticated write, 403 not the author, 404 unknown thread/reply, 409 an identical
title+body or identical reply within ten minutes (double submit), 422 validation,
429 `community_rate_limited`. Per-process write budgets are 5 threads and 30 replies per player per
10 minutes, and 120/600 overall — per process, not shared between workers, and not moderation.
There is no moderation queue, report flow, notification or attachment path.
`api.community.list/get/create/update/remove/reply/updateReply/removeReply/markAnswer` expose these
in the frontend client. See [COMMUNITY.md](COMMUNITY.md) for the full contract and boundaries.


## Drone projects (additive)

The existing `/api/projects`, `/api/showcase` and `/api/exports` endpoints accept CircuitDoc
`kind:'drone'` on `esp32`/`esp32s3`. No migration, new authentication or firmware endpoint is added.
The payload retains `board_mode:'half'` but the document has empty breadboards/wires and uses named
mounts, typed links, `droneConfig`, `flight`, and `course`; see [DRONE.md](DRONE.md). Full project-field
UTF-8 limits and ownership rules still apply. Both document and project board/layout must agree.
Partial updates validate the merged project, including a board_mode-only patch, before any mutation.
Invalid numeric ranges, ids, mounts, connector types/endpoints, counts, environment or course geometry
return 422. Incomplete but structurally valid assemblies remain saveable for lessons.

`ProjectSummary`/`ProjectOut` add nullable `drone_config` (the stored specification for a drone, null
for a breadboard). Clients compute the spec-sheet estimates; derived figures are never trusted as
input or stored. Save/open, publish/preview, editable fork and ownership work through the same services.
Drone BOM rows use actual component counts and configured specifications, grouping four logical ESC
channels into one physical item for a 4-in-1 package.

MCP `get_project_guide()` adds a `drone` section with schema guidance, numeric field intervals, default
configuration, mounts and firmware notes. `get_component` returns drone mount/socket metadata.
Existing MCP project creation/update accepts complete valid drone documents; no new publish, delete
or run tool is exposed. Omitting the circuit still creates the usual breadboard starter.
