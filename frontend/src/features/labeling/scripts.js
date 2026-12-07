/**
 * Companion scripts for the Label Studio lab packs. The stdlib-only scripts (agreement.py,
 * convert_yolo.py, uncertainty_sampling.py, webhook_receiver.py) are executed by labeling tests;
 * train_classifier.py, sdk_pipeline.py and model.py need third-party packages and are compiled in
 * tests, then were run by hand against Label Studio 1.23.2 (see docs/LABEL_STUDIO.md).
 */

export const AGREEMENT_PY = `#!/usr/bin/env python3
"""Inter-annotator agreement from a Label Studio JSON export (standard library only).

Usage: python agreement.py export.json [--iou 0.5] [--gold gold-tickets.json]

For every Choices control: Cohen's kappa for each pair of annotators and, when an annotation is
marked ground_truth, each annotator's accuracy against it. --gold scores annotators against a JSON
list of {"ref_id": ..., "label": ...} answers matched on the task's data.ref_id instead. For every RectangleLabels control:
precision, recall and F1 of same-label boxes matched one-to-one at IoU >= threshold.
The latest non-skipped annotation per annotator and task is used.
"""
import argparse
import itertools
import json
from collections import Counter, defaultdict


def who(annotation):
    person = annotation.get("completed_by")
    return str(person.get("email") or person.get("id")) if isinstance(person, dict) else str(person)


def latest_by_annotator(task):
    latest = {}
    for annotation in task.get("annotations", []):
        if annotation.get("was_cancelled"):
            continue
        key = who(annotation)
        stamp = annotation.get("updated_at") or annotation.get("created_at") or ""
        if key not in latest or stamp >= (latest[key].get("updated_at") or latest[key].get("created_at") or ""):
            latest[key] = annotation
    return latest


def choice(annotation, control):
    for result in annotation.get("result", []):
        if result.get("from_name") == control and result.get("type") == "choices":
            return " + ".join(sorted(result["value"]["choices"]))
    return None


def kappa(pairs):
    pairs = [(a, b) for a, b in pairs if a is not None and b is not None]
    if not pairs:
        return None, None, None, 0
    n = len(pairs)
    observed = sum(a == b for a, b in pairs) / n
    left, right = Counter(a for a, _ in pairs), Counter(b for _, b in pairs)
    expected = sum(left[c] / n * right[c] / n for c in set(left) | set(right))
    value = (1.0 if observed == 1 else 0.0) if expected == 1 else (observed - expected) / (1 - expected)
    return observed, expected, value, n


def boxes(annotation, control):
    return [(r["value"]["rectanglelabels"][0], r["value"]["x"], r["value"]["y"], r["value"]["width"], r["value"]["height"])
            for r in annotation.get("result", []) if r.get("from_name") == control and r.get("type") == "rectanglelabels"]


def iou(a, b):
    x1, y1 = max(a[1], b[1]), max(a[2], b[2])
    x2, y2 = min(a[1] + a[3], b[1] + b[3]), min(a[2] + a[4], b[2] + b[4])
    inter = max(0.0, x2 - x1) * max(0.0, y2 - y1)
    union = a[3] * a[4] + b[3] * b[4] - inter
    return inter / union if union > 0 else 0.0


def match(left, right, threshold):
    candidates = sorted(((iou(a, b), i, j) for i, a in enumerate(left) for j, b in enumerate(right) if a[0] == b[0]), key=lambda c: (-c[0], c[1], c[2]))
    used_left, used_right, scores = set(), set(), []
    for score, i, j in candidates:
        if score >= threshold and i not in used_left and j not in used_right:
            used_left.add(i); used_right.add(j); scores.append(score)
    return scores


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("export")
    parser.add_argument("--iou", type=float, default=0.5)
    parser.add_argument("--gold", help="JSON list of {ref_id, label} gold answers")
    args = parser.parse_args()
    tasks = json.load(open(args.export, encoding="utf-8"))
    gold_file = {str(item["ref_id"]): item["label"] for item in json.load(open(args.gold, encoding="utf-8"))} if args.gold else {}
    controls = defaultdict(set)
    for task in tasks:
        for annotation in task.get("annotations", []):
            for result in annotation.get("result", []):
                if result.get("type") in ("choices", "rectanglelabels"):
                    controls[result["type"]].add(result["from_name"])
    people = sorted({key for task in tasks for key in latest_by_annotator(task)})
    for control in sorted(controls["choices"]):
        print(f"== Choices: {control}")
        for a, b in itertools.combinations(people, 2):
            pairs = [(choice(t[a], control), choice(t[b], control)) for t in map(latest_by_annotator, tasks) if a in t and b in t]
            po, pe, k, n = kappa(pairs)
            if n:
                print(f"annotators {a} vs {b}: n={n} observed={po:.3f} chance={pe:.3f} kappa={k:.3f}")
        gold_scores = defaultdict(list)
        for task in tasks:
            gold = next((x for x in task.get("annotations", []) if x.get("ground_truth") and not x.get("was_cancelled")), None)
            if gold is None:
                continue
            for key, annotation in latest_by_annotator(task).items():
                if annotation is not gold and not annotation.get("ground_truth"):
                    expected, actual = choice(gold, control), choice(annotation, control)
                    if expected is not None and actual is not None:
                        gold_scores[key].append(expected == actual)
        file_scores = defaultdict(list)
        for task in tasks:
            expected = gold_file.get(str(task.get("data", {}).get("ref_id")))
            if expected is None:
                continue
            for key, annotation in latest_by_annotator(task).items():
                actual = choice(annotation, control)
                if actual is not None:
                    file_scores[key].append(actual == expected)
                    if actual != expected:
                        print(f"miss {key}: task {task['id']} ({task['data'].get('ref_id')}) chose {actual}, gold is {expected}")
        for label, table in (("gold accuracy", gold_scores), ("gold file accuracy", file_scores)):
            for key in sorted(table):
                scores = table[key]
                print(f"{label} {key}: {sum(scores)}/{len(scores)} = {sum(scores) / len(scores):.3f}")
    for control in sorted(controls["rectanglelabels"]):
        print(f"== RectangleLabels: {control} (IoU >= {args.iou})")
        for a, b in itertools.combinations(people, 2):
            matched = left = right = 0
            total_iou = 0.0
            for task in map(latest_by_annotator, tasks):
                if a in task and b in task:
                    first, second = boxes(task[a], control), boxes(task[b], control)
                    scores = match(first, second, args.iou)
                    matched += len(scores); left += len(first); right += len(second); total_iou += sum(scores)
            if left or right:
                precision = matched / right if right else 0.0
                recall = matched / left if left else 0.0
                f1 = 2 * precision * recall / (precision + recall) if precision + recall else 0.0
                mean = total_iou / matched if matched else 0.0
                print(f"annotators {a} vs {b}: boxes {left}/{right} matched={matched} precision={precision:.3f} recall={recall:.3f} f1={f1:.3f} mean_iou={mean:.3f}")


if __name__ == "__main__":
    main()
`

export const CONVERT_YOLO_PY = `#!/usr/bin/env python3
"""Convert a Label Studio JSON export with RectangleLabels to YOLO text files (standard library only).

Usage: python convert_yolo.py export.json [out_dir]   (out_dir defaults to yolo_out)

Writes out_dir/classes.txt (labels in alphabetical order, as Label Studio's own YOLO export does
when no Label has a category attribute) and out_dir/labels/<image stem>.txt with one line per box:
class x_center y_center width height, all normalized to 0-1. Skipped annotations are ignored and,
when a task has several annotations, the newest one is used. Compare the files with Label Studio's
own YOLO export: the numbers should match.
"""
import json
import os
import sys


def stem(path):
    return os.path.splitext(path.split("/")[-1])[0]


def main():
    export, out = sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else "yolo_out"
    tasks = json.load(open(export, encoding="utf-8"))
    labels = sorted({label for task in tasks for annotation in task.get("annotations", []) for result in annotation.get("result", [])
                     if result.get("type") == "rectanglelabels" for label in result["value"]["rectanglelabels"]})
    os.makedirs(os.path.join(out, "labels"), exist_ok=True)
    with open(os.path.join(out, "classes.txt"), "w", encoding="utf-8") as handle:
        handle.writelines(label + "\\n" for label in labels)
    for task in tasks:
        kept = sorted((a for a in task.get("annotations", []) if not a.get("was_cancelled")), key=lambda a: a.get("created_at") or "", reverse=True)
        if not kept:
            continue
        lines = []
        for result in kept[0].get("result", []):
            if result.get("type") != "rectanglelabels":
                continue
            v = result["value"]
            # Percent of the original image -> normalized centre and size.
            x = (v["x"] + v["width"] / 2) / 100
            y = (v["y"] + v["height"] / 2) / 100
            lines.append(f"{labels.index(v['rectanglelabels'][0])} {x} {y} {v['width'] / 100} {v['height'] / 100}\\n")
        image = next(iter(task["data"].values()))
        with open(os.path.join(out, "labels", stem(image) + ".txt"), "w", encoding="utf-8") as handle:
            handle.writelines(lines)
    print(f"{len(labels)} classes, {len(tasks)} tasks -> {out}")


if __name__ == "__main__":
    main()
`

export const UNCERTAINTY_PY = `#!/usr/bin/env python3
"""Rank unlabeled tasks for a batched active-learning round (standard library only).

Usage: python uncertainty_sampling.py export.json [--predictions predictions.json] [--model-version v] [--batch 10]

export.json is a JSON export with all tasks (download_all_tasks=true). Label Studio 1.23.2's easy export
lists each task's predictions by id only, so pass the predictions.json written by train_classifier.py
with --predictions; an export snapshot created with the serialization option predictions only_id false
contains full predictions and works without it. Tasks without a non-skipped annotation are ranked by
prediction score, lowest first: when score is the top class probability, the lowest scores are the
least confident predictions. In Label Studio Community, reproduce the order with Data Manager ->
Order by -> Prediction score (ascending), then Label Tasks As Displayed.
"""
import argparse
import json
import sys


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("export")
    parser.add_argument("--predictions", help="predictions.json from train_classifier.py")
    parser.add_argument("--model-version", default=None)
    parser.add_argument("--batch", type=int, default=10)
    args = parser.parse_args()
    tasks = json.load(open(args.export, encoding="utf-8"))
    extra = {}
    if args.predictions:
        for item in json.load(open(args.predictions, encoding="utf-8")):
            extra.setdefault(item["task"], []).append(item)
    elif any(isinstance(p, int) for task in tasks for p in task.get("predictions", [])):
        sys.exit("This export lists predictions by id only. Pass --predictions predictions.json, or export a snapshot with predictions only_id false.")
    ranked = []
    for task in tasks:
        if any(not a.get("was_cancelled") for a in task.get("annotations", []) if isinstance(a, dict)):
            continue
        candidates = [p for p in task.get("predictions", []) if isinstance(p, dict)] + extra.get(task["id"], [])
        candidates = [p for p in candidates if args.model_version in (None, p.get("model_version")) and isinstance(p.get("score"), (int, float))]
        if candidates:
            ranked.append((candidates[-1]["score"], task["id"], candidates[-1].get("model_version", "")))
    ranked.sort()
    for score, task_id, version in ranked[: args.batch]:
        print(f"task {task_id}\tscore {score:.4f}\t{version}")
    print(f"{len(ranked)} unlabeled tasks with predictions; label the {min(args.batch, len(ranked))} least confident first")


if __name__ == "__main__":
    main()
`

export const WEBHOOK_PY = `#!/usr/bin/env python3
"""A minimal Label Studio webhook receiver (standard library only).

Usage: WEBHOOK_SECRET=change-me python webhook_receiver.py [port]
       (WEBHOOK_HOST=0.0.0.0 to accept connections from other machines or a Linux Docker bridge)

In Label Studio: Settings -> Webhooks -> Add Webhook. Payload URL http://<this-host>:<port>/webhook,
add a header "Authorization: Bearer change-me", keep Send payload on and pick Annotation created and
Annotation updated. If Label Studio runs in Docker Desktop, use http://host.docker.internal:<port>/webhook.
Label Studio 1.23.2 rejects webhook URLs on private or loopback addresses while its default SSRF
protection is on; for a local lab only, start Label Studio with USE_DEFAULT_BANNED_SUBNETS=false.

The receiver rejects requests without the shared secret, answers quickly, ignores repeated
deliveries of the same annotation version (idempotent) and counts real annotations. A training job
would start from the count, not inside this request.
"""
import hmac
import json
import os
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

SECRET = os.environ.get("WEBHOOK_SECRET", "")
TRAIN_EVERY = int(os.environ.get("TRAIN_EVERY", "10"))
seen, lock, state = set(), threading.Lock(), {"annotations": 0, "training_due": False}


class Handler(BaseHTTPRequestHandler):
    def reply(self, status, body):
        data = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self):
        if self.path != "/webhook":
            return self.reply(404, {"error": "not found"})
        expected = f"Bearer {SECRET}"
        if not SECRET or not hmac.compare_digest(self.headers.get("Authorization", ""), expected):
            return self.reply(401, {"error": "missing or wrong shared secret"})
        length = int(self.headers.get("Content-Length") or 0)
        if length > 1_000_000:
            return self.reply(413, {"error": "payload too large"})
        try:
            event = json.loads(self.rfile.read(length) or b"{}")
        except ValueError:
            return self.reply(400, {"error": "invalid JSON"})
        action = event.get("action")
        annotation = event.get("annotation") or {}
        if action not in ("ANNOTATION_CREATED", "ANNOTATION_UPDATED"):
            return self.reply(200, {"ignored": action})
        key = (annotation.get("id"), annotation.get("updated_at"))
        with lock:
            if key in seen:
                return self.reply(200, {"duplicate": True, "annotations": state["annotations"]})
            seen.add(key)
            if not annotation.get("was_cancelled"):
                state["annotations"] += 1
                state["training_due"] = state["annotations"] % TRAIN_EVERY == 0
            print(f"{action} annotation={annotation.get('id')} task={annotation.get('task')} -> {state}", flush=True)
        return self.reply(200, {"accepted": action, **state})

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    if not SECRET:
        sys.exit("Set WEBHOOK_SECRET first.")
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 9100
    host = os.environ.get("WEBHOOK_HOST", "127.0.0.1")
    server = ThreadingHTTPServer((host, port), Handler)
    print(f"listening on http://{host}:{port}/webhook", flush=True)
    server.serve_forever()
`

export const TRAIN_PY = `#!/usr/bin/env python3
"""Train and evaluate a text classifier from a Label Studio JSON export.

Usage: python train_classifier.py export.json [--control area] [--data-key text] [--test-ids test_ids.txt]
Requires: pip install -r requirements.txt  (scikit-learn)

Builds a training table with one row per task (newest non-skipped annotation, ground-truth
annotations preferred), splits it with a fixed seed and stratification (or uses the frozen task ids
or ref_ids listed one per line in --test-ids), prints a majority-class baseline, trains TF-IDF + logistic
regression, prints per-class metrics and a confusion matrix, and writes predictions.json for the
tasks that have no annotation, in Label Studio's prediction format, to import as pre-annotations.
"""
import argparse
import json

from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import classification_report, confusion_matrix
from sklearn.model_selection import train_test_split
from sklearn.pipeline import make_pipeline


def label_of(task, control):
    kept = [a for a in task.get("annotations", []) if not a.get("was_cancelled")]
    kept.sort(key=lambda a: (bool(a.get("ground_truth")), a.get("updated_at") or a.get("created_at") or ""), reverse=True)
    for annotation in kept:
        for result in annotation.get("result", []):
            if result.get("from_name") == control and result.get("type") == "choices":
                return result["value"]["choices"][0]
    return None


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("export")
    parser.add_argument("--control", default="area")
    parser.add_argument("--object", default="ticket")
    parser.add_argument("--data-key", default="text")
    parser.add_argument("--model-version", default="tfidf-lr-v1")
    parser.add_argument("--test-ids", help="file with one task id or ref_id per line: a frozen test set")
    args = parser.parse_args()
    tasks = json.load(open(args.export, encoding="utf-8"))
    rows = [(task["data"][args.data_key], label_of(task, args.control), task["id"]) for task in tasks]
    labeled = [(text, label, task_id) for text, label, task_id in rows if label]
    texts, labels = [text for text, _, _ in labeled], [label for _, label, _ in labeled]
    if args.test_ids:
        frozen = {line.strip() for line in open(args.test_ids, encoding="utf-8") if line.strip()}
        refs = {task["id"]: str(task["data"].get("ref_id", "")) for task in tasks}
        is_test = [str(task_id) in frozen or refs.get(task_id) in frozen for _, _, task_id in labeled]
        x_train = [t for (t, _, _), test in zip(labeled, is_test) if not test]
        y_train = [l for (_, l, _), test in zip(labeled, is_test) if not test]
        x_test = [t for (t, _, _), test in zip(labeled, is_test) if test]
        y_test = [l for (_, l, _), test in zip(labeled, is_test) if test]
    else:
        x_train, x_test, y_train, y_test = train_test_split(texts, labels, test_size=0.25, random_state=42, stratify=labels)
    majority = max(sorted(set(y_train)), key=y_train.count)
    baseline = sum(label == majority for label in y_test) / len(y_test)
    print(f"majority-class baseline: always {majority!r} -> accuracy {baseline:.3f} on the test set")
    model = make_pipeline(TfidfVectorizer(ngram_range=(1, 2)), LogisticRegression(C=10, max_iter=1000))
    model.fit(x_train, y_train)
    predicted = model.predict(x_test)
    print(f"train={len(x_train)} test={len(x_test)}")
    every = sorted(set(y_train) | set(y_test))
    unseen = sorted(set(y_test) - set(y_train))
    if unseen:
        print(f"warning: the test set has labels the training set never saw: {unseen} - choose a stratified test set")
    print(classification_report(y_test, predicted, labels=every, zero_division=0))
    print("confusion matrix (rows = true, columns = predicted):", every)
    print(confusion_matrix(y_test, predicted, labels=every))
    model.fit(texts, labels)
    # Refit on every labeled row (the test set included) before predicting unlabeled tasks.
    unlabeled = [(text, task_id) for text, label, task_id in rows if not label]
    predictions = []
    if unlabeled:
        probabilities = model.predict_proba([text for text, _ in unlabeled])
        for (text, task_id), row in zip(unlabeled, probabilities):
            best = row.argmax()
            predictions.append({"task": task_id, "model_version": args.model_version, "score": round(float(row[best]), 4),
                                "result": [{"from_name": args.control, "to_name": args.object, "type": "choices",
                                            "value": {"choices": [str(model.classes_[best])]}}]})
    json.dump(predictions, open("predictions.json", "w", encoding="utf-8"), indent=2)
    print(f"wrote predictions.json for {len(predictions)} unlabeled tasks")


if __name__ == "__main__":
    main()
`

export const REQUIREMENTS = 'scikit-learn>=1.4\n'

export const SDK_PY = `#!/usr/bin/env python3
"""Script a Label Studio project with the Python SDK (label-studio-sdk 2.x).

Usage:
  pip install "label-studio-sdk>=2.1"
  export LABEL_STUDIO_URL=http://localhost:8080
  export LABEL_STUDIO_API_KEY=<personal access token from Account & Settings>
  python sdk_pipeline.py label_config.xml tasks.json

Creates a project, validates the configuration, imports tasks, lists them and downloads a JSON
export. The SDK accepts a personal access token and refreshes its short-lived access token itself.
Keep the token in the environment, never in the script.
"""
import json
import os
import sys

from label_studio_sdk import LabelStudio


def main():
    config_path, tasks_path = sys.argv[1], sys.argv[2]
    client = LabelStudio(base_url=os.environ["LABEL_STUDIO_URL"], api_key=os.environ["LABEL_STUDIO_API_KEY"])
    label_config = open(config_path, encoding="utf-8").read()
    project = client.projects.create(title="VoltQuest SDK pipeline", label_config=label_config)
    client.projects.validate_label_config(id=project.id, label_config=label_config)
    tasks = json.load(open(tasks_path, encoding="utf-8"))
    client.projects.import_tasks(id=project.id, request=tasks)
    listed = list(client.tasks.list(project=project.id))
    print(f"project {project.id}: {len(listed)} tasks")
    export = b"".join(client.projects.exports.download_sync(id=project.id, export_type="JSON", download_all_tasks=True))
    with open(f"project-{project.id}-export.json", "wb") as handle:
        handle.write(export)
    print(f"saved project-{project.id}-export.json ({len(json.loads(export))} tasks)")


if __name__ == "__main__":
    main()
`

export const MODEL_PY = `"""A Label Studio ML backend that classifies support tickets (label-studio-ml-backend).

Install the backend SDK from its repository, create a backend, then replace its model.py:
  git clone https://github.com/HumanSignal/label-studio-ml-backend.git
  cd label-studio-ml-backend && pip install -e .
  label-studio-ml create ticket_backend
  cp model.py ticket_backend/model.py
  label-studio-ml start ticket_backend -p 9090

predict() scores each class by keyword hits (no extra packages) and returns Label Studio
predictions with model_version and score; fit() keeps per-label word counts from submitted
annotations, so predictions improve as you label. Values saved with self.set() must be strings,
so the counts are stored as JSON. It is a teaching model, not a production one.
"""
import json
import re
from collections import Counter
from typing import Dict, List, Optional

from label_studio_ml.model import LabelStudioMLBase
from label_studio_ml.response import ModelResponse

WORD = re.compile(r"[a-z0-9]+")


class NewModel(LabelStudioMLBase):
    """Keeps the scaffold's class name, because the generated _wsgi.py imports NewModel."""

    def setup(self):
        # setup() runs whenever the backend builds the model for a request, so derive the version
        # from the stored number of training updates instead of resetting it.
        self.set("model_version", f"keywords-v{self.get('fit_count') or 0}")

    def _words(self) -> Dict[str, Counter]:
        # self.set/self.get store strings only (the backend cache rejects other values), so keep JSON.
        stored = self.get("words")
        return {label: Counter(counts) for label, counts in json.loads(stored).items()} if stored else {}

    def predict(self, tasks: List[Dict], context: Optional[Dict] = None, **kwargs) -> ModelResponse:
        from_name, to_name, value = self.label_interface.get_first_tag_occurence("Choices", "Text")
        labels = sorted(self.label_interface.get_tag(from_name).labels)
        words = self._words()
        predictions = []
        for task in tasks:
            tokens = WORD.findall(str(task["data"].get(value, "")).lower())
            scores = {label: 1 + sum(words.get(label, Counter())[token] for token in tokens) for label in labels}
            total = sum(scores.values())
            best = max(labels, key=lambda label: scores[label])
            predictions.append({"model_version": self.get("model_version"), "score": round(scores[best] / total, 4),
                                "result": [{"from_name": from_name, "to_name": to_name, "type": "choices", "value": {"choices": [best]}}]})
        return ModelResponse(predictions=predictions, model_version=self.get("model_version"))

    def fit(self, event, data, **kwargs):
        if event not in ("ANNOTATION_CREATED", "ANNOTATION_UPDATED"):
            return
        annotation, task = data.get("annotation") or {}, data.get("task") or {}
        if annotation.get("was_cancelled") or not task.get("data"):
            # Without task data in the payload, fetch the task with the SDK (see sdk_pipeline.py).
            return
        from_name, _, value = self.label_interface.get_first_tag_occurence("Choices", "Text")
        words = self._words()
        for result in annotation.get("result", []):
            if result.get("from_name") == from_name and result.get("type") == "choices":
                for label in result["value"]["choices"]:
                    words.setdefault(label, Counter()).update(WORD.findall(str(task.get("data", {}).get(value, "")).lower()))
        self.set("words", json.dumps({label: dict(counts) for label, counts in words.items()}))
        count = int(self.get("fit_count") or 0) + 1
        self.set("fit_count", str(count))
        self.set("model_version", f"keywords-v{count}")
`

export const COMPOSE_YML = `# Label Studio 1.23.2 with PostgreSQL. Usage: cp .env.example .env, edit secrets,
# mkdir -p mydata files && sudo chown 1001 mydata (the app runs as UID 1001), docker compose up -d
services:
  db:
    image: postgres:16
    restart: unless-stopped
    environment:
      POSTGRES_DB: \${POSTGRE_NAME}
      POSTGRES_USER: \${POSTGRE_USER}
      POSTGRES_PASSWORD: \${POSTGRE_PASSWORD}
    volumes:
      - pgdata:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U \${POSTGRE_USER} -d \${POSTGRE_NAME}"]
      interval: 5s
      retries: 20
  app:
    image: heartexlabs/label-studio:1.23.2
    restart: unless-stopped
    depends_on:
      db:
        condition: service_healthy
    ports:
      - "127.0.0.1:8080:8080"
    environment:
      DJANGO_DB: default
      POSTGRE_NAME: \${POSTGRE_NAME}
      POSTGRE_USER: \${POSTGRE_USER}
      POSTGRE_PASSWORD: \${POSTGRE_PASSWORD}
      POSTGRE_PORT: 5432
      POSTGRE_HOST: db
      LABEL_STUDIO_HOST: \${LABEL_STUDIO_HOST}
      SSRF_PROTECTION_ENABLED: "true"
      COLLECT_ANALYTICS: "False"
      LABEL_STUDIO_LOCAL_FILES_SERVING_ENABLED: "true"
      LABEL_STUDIO_LOCAL_FILES_DOCUMENT_ROOT: /label-studio/files
    volumes:
      - ./mydata:/label-studio/data
      - ./files:/label-studio/files:ro
volumes:
  pgdata:
`

export const ENV_EXAMPLE = `# Copy to .env and change every value before use. Never commit .env.
POSTGRE_NAME=labelstudio
POSTGRE_USER=labelstudio
POSTGRE_PASSWORD=change-this-password
LABEL_STUDIO_HOST=http://localhost:8080
`

export const IMPORT_PREDICTIONS_PY = `#!/usr/bin/env python3
"""Add predictions.json (written by train_classifier.py) to tasks with the Python SDK.

Usage:
  export LABEL_STUDIO_URL=http://localhost:8080
  export LABEL_STUDIO_API_KEY=<personal access token>
  python import_predictions.py predictions.json

Each item needs task, result, score and model_version. Use a new model_version for every training round
so you can filter old predictions out (Data Manager -> Actions -> Delete predictions). Task ids belong to
one Label Studio instance: regenerate predictions.json from a fresh export instead of reusing an old file.
"""
import json
import os
import sys

from label_studio_sdk import LabelStudio


def main():
    client = LabelStudio(base_url=os.environ["LABEL_STUDIO_URL"], api_key=os.environ["LABEL_STUDIO_API_KEY"])
    predictions = json.load(open(sys.argv[1], encoding="utf-8"))
    for item in predictions:
        client.predictions.create(task=item["task"], result=item["result"], score=item["score"], model_version=item["model_version"])
    print(f"added {len(predictions)} predictions")


if __name__ == "__main__":
    main()
`
