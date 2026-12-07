# Data labeling for AI with Label Studio

`/label-studio` offers nineteen courses that take a learner from labeling design to a trained model.
`/label-studio/:lessonId` uses the shared `ReadingTrack` shell:

- four sections, each with two paragraphs, a worked example, a common mistake and a checkpoint question;
- four guided steps against the learner's own Label Studio, an expected result and three practice tasks;
- an applied challenge with acceptance criteria and a five-question exam (80% to pass), which issues a
  certificate;
- a downloadable lab pack and an in-browser practice studio.

`/sandbox?bench=label-studio` is the free studio bench (`saving: 'manual'`). `&lesson=<id>` opens that
course's preset. Course narratives, questions and lab files are English. Interface controls support
Indonesian.

The guided steps target **Label Studio Community 1.23.2** (pip or `heartexlabs/label-studio:1.23.2`)
and **label-studio-sdk 2.1.6**, as recorded in `content/label-studio.json` → `versions`. The content
was reviewed on 2026-12-07.

## Curriculum (`content/label-studio.json`)

| Stage | Course | Practice studio preset |
| --- | --- | --- |
| Set up labeling projects | 01. Data labeling for AI: labels, schemas and guidelines | 12 support tickets scored against reviewer answers |
| | 02. Install and run Label Studio locally | Five feedback texts with the sentiment template |
| | 03. Projects, tasks and data import | A task file with planted import mistakes; the local-files path helper |
| | 04. The labeling configuration language | A broken configuration to repair |
| Label every data type | 05. Text and image classification | Product feedback with single- and multi-label choices |
| | 06. Named entities, spans and relations | Maintenance logs with spans and relations, scored against gold |
| | 07. Object detection with bounding boxes | Workbench scenes with rectangles, scored against gold |
| | 08. Polygons, masks and keypoints | Panels and rotors with polygons and keypoints |
| | 09. Audio, video and time series | Sensor signals with time-series ranges |
| | 10. Data for LLMs: preference, ranking and evaluation | Pairwise preference, a rating and a rationale |
| Quality and operations | 11. Quality workflows: pilots, gold tasks and review | 20 tickets from two annotators with gold tasks |
| | 12. Measure inter-annotator agreement | Two annotators on status and boxes |
| | 13. Storage, databases and production deployment | Local-files and S3 task paths; the local-files path helper |
| Automate and train models | 14. Export formats and dataset conversion | Boxes or entities, with every export |
| | 15. Train and evaluate a model from your labels | 40 labeled tickets, eight of them wrong |
| | 16. Automate with the API, SDK and webhooks | 12 tickets with a webhook-shaped event log |
| | 17. Pre-annotations and ML backends | 16 labeled tickets; train, then predict the rest |
| | 18. Active learning loops | 8 labeled tickets; uncertainty ranking and a learning curve |
| | 19. Capstone: from raw data to a trained model | 8 labeled tickets and 12 gold tasks; the full workflow |

Each course record has `id`, `version`, `order`, `title`, `summary`, `stage`, `difficulty`, `minutes`,
`prerequisites`, `lessons[4]` (`id`, `title`, `paragraphs[2]`, `example`, `pitfall`, `question`),
`steps[4]`, `expected`, `practice[3]`, `challenge { task, acceptance }`, `exam { passPercent: 80,
questions[5] }` and `sources`. The file also has `stages` and `versions`.

## Practice studio

The studio is a **teaching subset that runs in the browser**. It is not Label Studio and does not
connect to a Label Studio server. It reads a labeling configuration, renders the supported tags,
stores results in Label Studio's JSON shape and converts them with a port of Label Studio's
converter.

| Rendered | Not rendered (reported as unsupported) |
| --- | --- |
| `View`, `Header`, `Text`, `Paragraphs`, `Image` (built-in scenes only), `TimeSeries` with `Channel` | `Audio`, `Video`, `HyperText`, `Table`, `List`, `Ranker`, `Taxonomy`, `BrushLabels`, `Ellipse`, video and timeline labels |
| `Choices`, `Labels` (word-level spans), `Relations`, `RectangleLabels`, `PolygonLabels`, `KeyPointLabels`, `TimeSeriesLabels`, `TextArea`, `Rating`, `Number`, `Pairwise` | Any other tag: the configuration check lists it and the studio skips it |

Images are six generated 640 × 480 workbench scenes. Their paths look like Label Studio local-files
URLs (`/data/local-files/?d=voltquest/scenes/<id>.svg`), so exports carry realistic paths. The studio
does not load arbitrary URLs. Audio and video are taught with real Label Studio only.

Engine modules (`frontend/src/engine/labeling/`, plain JavaScript, Node tests):

| Module | Role |
| --- | --- |
| `xml.js` | Bounded XML parser: 64 KiB, 1,500 elements, depth 32, 48 attributes; rejects DTDs; line and column in errors |
| `config.js` | `analyzeConfig`: rejections that Label Studio's validator returns, warnings for configurations that save but label or export badly, object/control bindings, `$field` keys; `checkTasks` |
| `tasks.js` | `parseTasks`: Label Studio task JSON with plain-language errors (including the trailing-comma line), warnings for missing fields and invalid predictions; `localFilesUrl` |
| `results.js` | Result builders for every rendered control (percent geometry with `original_width/height`), `validateResults` |
| `convert.js` | JSON_MIN, CSV, YOLO, COCO, Pascal VOC and CONLL2003 exports ported from the converter Label Studio 1.23.2 bundles (label-studio-sdk converter 2.1.2) |
| `agreement.js` | Cohen's and Fleiss' kappa, box IoU matching and F1, span agreement, majority vote, gold accuracy |
| `model.js` | Multinomial Naive Bayes text classifier, metrics and confusion matrix, three uncertainty strategies, stratified split, simulated learning curves, out-of-fold suspicious-label checks |
| `fixtures.js`, `scenes.js`, `presets.js` | 96 balanced tickets, feedback, maintenance logs with gold spans, scenes, signals, dialogues; per-course presets and annotators |

The UI (`frontend/src/features/labeling/`) has a configuration editor and check, a task JSON editor,
the labeling interface (span selection, drag-to-draw boxes, click polygons and keypoints, range and
box forms for keyboard users, choice and label hotkeys), Submit/Update/Skip/Reset, and tabs for
Result JSON, Export, Quality, Model and Event log. The event log shows webhook-shaped
`ANNOTATION_CREATED`/`ANNOTATION_UPDATED` payloads.

Notebooks are `{ format: 'voltquest-labeling', version: 1, lesson, variant, config, tasks, notes }`,
saved explicitly under `vq.label-studio.v1.<lesson>` and limited to 1.5 MiB. Import accepts a notebook
(replaces the project) or Label Studio task JSON or a JSON export (replaces the tasks). Course pages
keep their own notebooks; a notebook from another course opens only in the sandbox bench.

## Lab packs (`features/labeling/companions.js`, `scripts.js`)

Every course offers its files individually and as a ZIP: `README.md`, `label_config.xml` and a
data-only `tasks.json`, plus course-specific files.

| File | Purpose |
| --- | --- |
| `guidelines.md`, `start-label-studio.md`, `tasks.csv`, `tasks-with-predictions.json` | Foundations and import |
| `broken_config.xml` | The configuration-repair exercise |
| `gold-tickets.json`, `agreement.py`, `two-annotators-export.json` | Gold accuracy, kappa and box F1 from a JSON export (stdlib only) |
| `docker-compose.yml`, `.env.example` | PostgreSQL 16, local files read-only, bound to 127.0.0.1:8080, SSRF protection on |
| `convert_yolo.py`, `scenes/*.svg` | YOLO conversion from a JSON export (stdlib only) |
| `requirements.txt`, `train_classifier.py`, `import_predictions.py` | scikit-learn baseline with a majority-class comparison and held-out ids; uploads predictions |
| `sdk_pipeline.py` | SDK round trip: project, import, export |
| `webhook_receiver.py` | Shared-secret, idempotent receiver that counts annotations (stdlib only) |
| `model.py` | A `label-studio-ml` backend (`class NewModel`) that predicts and retrains on `fit()` |
| `uncertainty_sampling.py` | Ranks unlabeled tasks by prediction score from an export (stdlib only) |

## Label Studio behaviour the courses rely on

These were observed on a real Label Studio 1.23.2 server (Docker, backend `1.23.2+0.gdf96d79`;
the image's package metadata reports 1.23.0). The configuration cases were first probed on 1.23.1
(2026-09-28) and replayed on 1.23.2 (2026-12-07) with identical outcomes.

- `/api/projects/validate/` rejects malformed XML, DTDs, missing `name`/`toName`/`value`,
  `Choices`/`Labels` without children, duplicate names and unknown `toName` targets. It saves many
  configurations that label or export badly; the studio reports those as warnings.
- Importing annotations whose `completed_by` user does not exist in the organization fails with
  HTTP 400.
- The JSON export lists each task's predictions by id only. A snapshot export with the
  serialization option `predictions.only_id = false` contains full prediction objects.
- The converter drops skipped annotations, writes one record per annotation (newest first),
  overwrites YOLO/VOC files when an image has several annotations, writes CSV `lead_time` as a float
  (`29.0`) and splits `/` as punctuation in CONLL2003. A VOC export with no boxes produces no
  annotation files.
- The SDK accepts a personal access token and refreshes the short-lived access token itself. In
  Community the personal access token does not expire; only the refreshed access token does.
- With the default SSRF protection, Label Studio rejects ML backend and webhook URLs on loopback or
  private addresses. A local lab needs `ML_BLOCK_LOCAL_IP=false` **and**
  `USE_DEFAULT_BANNED_SUBNETS=false`; `ML_BLOCK_LOCAL_IP=false` alone still fails to connect.
- The `label-studio-ml create` scaffold imports `NewModel` from `model.py`, and `self.set()` stores
  strings only, so `model.py` serializes its state as JSON.

## Verification

- `engine/labeling/config.test.js`: 46 configuration cases with the outcome Label Studio returned.
- `engine/labeling/convert.test.js`: real Label Studio 1.23.2 exports of five projects are stored in
  `engine/labeling/golden/` (JSON, JSON_MIN, CSV, YOLO, COCO, VOC, CONLL2003). The studio's exports of
  the same JSON match them exactly.
- `engine/labeling/labeling.test.js`: fixtures, presets, result geometry, textbook kappa and IoU
  values, and deterministic training, uncertainty ranking and learning curves.
- `features/labeling/companions.test.js` compiles every shipped Python file and runs the stdlib
  scripts: `agreement.py` matches the studio's kappa and F1, `convert_yolo.py` matches Label Studio's
  YOLO numbers, and `webhook_receiver.py` is exercised over real HTTP.
- `features/labeling/labeling.test.jsx`: the hub, labeling and gold scoring, configuration repair,
  import mistakes, drawing and YOLO export, training and ranking, notebook save/reload across a
  language switch, lab files and the exam.
- Every example configuration in the content (21) was accepted by Label Studio 1.23.2.
- Run by hand against Label Studio 1.23.2 on 2026-12-07: the SDK pipeline (project, 12 tasks,
  export); `model.py` connected as an ML backend, returned predictions and retrained after an
  annotation (`keywords-v1`); the webhook receiver accepted signed deliveries; `train_classifier.py`
  → `import_predictions.py` (32 predictions) → `uncertainty_sampling.py --predictions`;
  `agreement.py --gold` reported 18 of 20 with the misses.
- Chromium at 390 and 1440 px: no horizontal overflow on the hub, `ls-boxes`, `ls-ner`, `ls-llm` and
  the bench; a mouse drag drew a box whose YOLO line was correct; a word-span selection produced the
  right offsets; no console errors.

**Limits:**
- The studio renders a subset of the tag reference and only built-in images; audio and video
  labeling, brush masks, the Data Manager, users, storage and ML connections exist only in a real
  Label Studio.
- The text model is Naive Bayes on 96 tickets. It shows the workflow, not production accuracy.
- The verification used one Label Studio version. Newer releases may change validation, exports or
  security defaults.
