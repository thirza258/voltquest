#!/usr/bin/env python3
"""Generate and validate the Digital Forensics Academy content (docs/DIGITAL_FORENSICS.md).

Course modules live in scripts/forensics_courses/courses/df_NNN.py, shared data in track.py and meta.py, Python lab
exercises in python/<id>/. This script checks structure, wording and PRD coverage and writes

    content/digital-forensics.json          levels, domains, tiers, competencies, tools, library and the 52 courses
    content/digital-forensics-python.json   Python lab exercises
    content/paths.json                      only the academy's own paths and competencies; the other rows stay as they are

    python3 scripts/generate_forensics_json.py                       # validate everything and write
    python3 scripts/generate_forensics_json.py --check               # validate everything and compare with the files
    python3 scripts/generate_forensics_json.py --check --only DF-101 DF-102   # validate some courses (authoring)
    python3 scripts/generate_forensics_json.py --partial             # write the courses that exist (development)
"""

from __future__ import annotations

import argparse
import ast
import hashlib
import importlib
import json
import random
import re
import sys
import zipfile
from pathlib import Path

sys.dont_write_bytecode = True
SCRIPTS = Path(__file__).resolve().parent
ROOT = SCRIPTS.parent
sys.path.insert(0, str(SCRIPTS))
from forensics_courses import meta  # noqa: E402
from forensics_courses.paths import CRITERIA as PATH_CRITERIA, PATHS  # noqa: E402
from forensics_courses.track import BY_CODE, DIFFICULTY, DOMAINS, MODES, SYSTEMS, TRACK, Row  # noqa: E402

OUTPUT = ROOT / "content" / "digital-forensics.json"
PYTHON_OUTPUT = ROOT / "content" / "digital-forensics-python.json"
PATHS_FILE = ROOT / "content" / "paths.json"
CASES = ROOT / "content" / "digital-forensics" / "cases.json"
PYTHON_DIR = SCRIPTS / "forensics_courses" / "python"
WORD = re.compile(r"[\w'’-]+")
# Overclaiming is the mistake this academy teaches against, so the text may not do it either.
BANNED = [re.compile(pattern, re.I) for pattern in (
    r"\bmilitary[- ]grade\b", r"\bunhackable\b", r"\bcourt[- ]proof\b", r"\b100% (?:certain|accurate|secure)\b", r"\birrefutabl", r"\bundeniabl",
    r"\bunleash", r"\bcutting[- ]edge\b", r"\bdelve", r"\bgame[- ]chang", r"\bin today's (?:digital|fast)", r"\bseamless", r"\ball of the above\b", r"\bnone of the above\b",
)]
LETTER_REFERENCE = re.compile(r"\b(?:option|answer|choice) [a-d]\b", re.I)
PUBLIC_IP = re.compile(r"(?<![\w.])(?!(?:10|127)\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|192\.0\.2\.|198\.51\.100\.|203\.0\.113\.|169\.254\.|0\.0\.0\.0|255\.|22[4-9]\.|23\d\.)\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}(?![\w.])")
DIAGRAMS = {"layout": "segments", "flow": "steps", "timeline": "events", "tree": "nodes"}


class Problems(list):
    def check(self, ok, where, message):
        if not ok:
            self.append(f"{where}: {message}")
        return bool(ok)


def words(text: str) -> int:
    return len(WORD.findall(text))


def letters(course_id: str) -> list[str]:
    """Twelve answer positions, three of each letter, in an order fixed by the course id."""
    order = list("abcd" * 3)
    random.Random(hashlib.sha256(course_id.encode()).hexdigest()).shuffle(order)
    return order


def question(raw: dict, qid: str, course_id: str, letter: str, bad: Problems, lesson: int | None = None) -> dict:
    options = [raw["correct"], *raw["wrong"]]
    bad.check(len(raw["prompt"]) >= 20, qid, "prompt too short")
    bad.check(len(raw["wrong"]) == 3, qid, "exactly three wrong options")
    bad.check(len({o.strip().lower() for o in options}) == 4 and all(o.strip() for o in options), qid, "options must be distinct and not empty")
    bad.check(len(raw["why"]) >= 60, qid, "explanation must be at least 60 characters and say why the others fail or why the answer holds")
    bad.check(raw["lesson"] in (1, 2, 3, 4), qid, "lesson must be 1-4")
    bad.check(lesson is None or raw["lesson"] == lesson, qid, "a checkpoint belongs to its own lesson")
    bad.check(set(raw["covers"]) <= set(meta.CORRECTNESS), qid, f"unknown correctness rule {raw['covers']}")
    bad.check(not any(LETTER_REFERENCE.search(text) for text in (raw["prompt"], raw["why"], *options)), qid, "never refer to an option by letter: positions are generated")
    wrong = iter(raw["wrong"])
    return {"id": qid, "prompt": raw["prompt"], "options": [{"id": i, "text": raw["correct"] if i == letter else next(wrong, "")} for i in "abcd"], "answerId": letter, "explanation": raw["why"],
            "lessonId": f"{course_id}-{raw['lesson']}", **({"covers": raw["covers"]} if raw["covers"] else {})}


def check_diagram(diagram: dict, where: str, bad: Problems):
    key = DIAGRAMS.get(diagram.get("type"))
    if not bad.check(key, where, "unknown diagram type"):
        return
    count = lambda nodes: sum(1 + count(node.get("children", [])) for node in nodes)  # noqa: E731
    if diagram["type"] == "tree":
        bad.check(4 <= count(diagram[key]) <= 18, where, "a tree has 4 to 18 nodes")
    else:
        bad.check(2 <= len(diagram[key]) <= 9, where, "a diagram has 2 to 9 parts")
    bad.check(len(diagram["title"]) >= 6 and words(diagram["alt"]) >= 12, where, "a diagram needs a title and an alt text of at least 12 words that says what it shows")


def build(raw: dict, row: Row, bad: Problems, cases: dict, python: dict) -> dict:
    where, cid = row.code, row.id
    bad.check(120 <= len(raw["summary"]) <= 260, where, f"summary must be 120-260 characters (has {len(raw['summary'])})")
    bad.check(3 <= len(raw["objectives"]) <= 5 and all(len(o) >= 25 for o in raw["objectives"]), where, "3 to 5 objectives of 25+ characters")
    order = iter(letters(cid))
    lessons, questions = [], []
    bad.check(len(raw["lessons"]) == 4, where, "exactly four lessons")
    for n, item in enumerate(raw["lessons"], 1):
        lid = f"{cid}-{n}"
        bad.check(len(item["title"]) >= 8, lid, "title too short")
        bad.check(2 <= len(item["paragraphs"]) <= 4, lid, "2 to 4 paragraphs")
        for paragraph in item["paragraphs"]:
            bad.check(50 <= words(paragraph) <= 170, lid, f"paragraphs have 50-170 words (one has {words(paragraph)}): {paragraph[:50]}...")
        bad.check(sum(words(p) for p in item["paragraphs"]) >= 180, lid, f"a lesson teaches with at least 180 words of text (has {sum(words(p) for p in item['paragraphs'])})")
        bad.check(len(item["example"].strip()) >= 60, lid, "the worked example must be concrete (60+ characters)")
        bad.check(max(map(len, item["example"].splitlines()), default=0) <= 110, lid, "example lines have at most 110 characters")
        bad.check(len(item["pitfall"]) >= 50, lid, "pitfall too short")
        check = question(item["check"], f"{lid}-q", cid, next(order), bad, n)
        questions.append(check)
        if item["diagram"]:
            check_diagram(item["diagram"], f"{lid} diagram", bad)
        lessons.append({"id": lid, "title": item["title"], "paragraphs": item["paragraphs"], "example": item["example"].strip("\n"), "pitfall": item["pitfall"], "question": check, **({"diagram": item["diagram"]} if item["diagram"] else {})})
    bad.check(any(item["diagram"] for item in raw["lessons"]), where, "at least one lesson needs a diagram")
    bad.check(4 <= len(raw["artifacts"]) <= 9, where, "4 to 9 artifacts")
    for item in raw["artifacts"]:
        bad.check(all(len(item[k]) >= 4 for k in ("name", "where")) and all(len(item[k]) >= 30 for k in ("shows", "limits")), where, f"artifact {item['name']} needs name, where, shows and limits (30+ characters)")
    note = raw["caseNote"]
    bad.check(60 <= words(note["text"]) <= 220 and len(note["lesson"]) >= 40 and note["source"]["url"].startswith("https://"), where, f"case note: 60-220 words (has {words(note['text'])}), a lesson and an https source")
    task = raw["challenge"]
    bad.check(len(task["task"]) >= 100 and 3 <= len(task["acceptance"]) <= 6, where, "challenge: a task (100+ characters) and 3-6 acceptance items")
    bad.check(len(raw["practice"]) == 3 and len(raw["exam"]) == 5, where, "exactly 3 practice and 5 exam questions")
    practice = [question(item, f"{cid}-p{n}", cid, next(order, "a"), bad) for n, item in enumerate(raw["practice"], 1)]
    exam = [question(item, f"{cid}-e{n}", cid, next(order, "a"), bad) for n, item in enumerate(raw["exam"], 1)]
    questions += practice + exam
    bad.check({q["lessonId"] for q in exam} >= {f"{cid}-{n}" for n in range(1, 5)}, where, "the exam covers all four lessons")
    longest = sum(all(len(next(o["text"] for o in q["options"] if o["id"] == q["answerId"])) > len(o["text"]) for o in q["options"] if o["id"] != q["answerId"]) for q in questions)
    bad.check(longest <= 5, where, f"the correct option is the longest one in {longest} of 12 questions (at most 5): learners can guess it")
    prompts = [q["prompt"] for q in questions]
    bad.check(len(set(prompts)) == len(prompts), where, "duplicate question prompts")
    bad.check(2 <= len(raw["sources"]) <= 7 and all(s["url"].startswith("https://") and len(s["title"]) >= 4 for s in raw["sources"]), where, "2 to 7 sources with a title and an https URL")
    text = json.dumps(raw, ensure_ascii=False)
    for topic in row.topics:
        bad.check(re.search("|".join(re.escape(t) for t in topic.split("|")), text, re.I), where, f"PRD topic not covered: {topic}")
    for pattern in BANNED:
        if found := pattern.search(text):
            bad.append(f"{where}: banned wording {found.group(0)!r}")
    for found in PUBLIC_IP.findall(text):
        bad.append(f"{where}: {found} is a public address; use RFC 5737 or private ranges")
    bad.check(row.challenge in cases, where, f"challenge case {row.challenge} does not exist yet")
    return {
        "id": cid, "code": row.code, "version": 1, "order": TRACK.index(row) + 1, "level": row.level, "title": row.title, "summary": raw["summary"], "difficulty": DIFFICULTY[row.level], "minutes": row.minutes,
        "prerequisites": [BY_CODE[code].id for code in row.needs], "domain": row.domain, "os": row.os, "tools": row.tools, "mode": row.mode, "objectives": raw["objectives"], "lessons": lessons,
        "artifacts": raw["artifacts"], "caseNote": note, "lab": laboratory(row, cases, bad), "challenge": {"case": row.challenge, **task}, "practice": practice, "exam": {"passPercent": 80, "questions": exam},
        "competencies": [c["id"] for c in meta.COMPETENCIES if row.code in c["courses"]], "python": [key for key, item in python.items() if cid in item["courses"]], "sources": raw["sources"],
    }


def laboratory(row: Row, cases: dict, bad: Problems) -> dict:
    """The guided laboratory of a course, taken from its evidence pack so that it is written only once."""
    if not bad.check(row.pack in cases, row.code, f"evidence pack {row.pack} does not exist yet"):
        return {"pack": row.pack, "title": "", "goal": "", "steps": [], "questions": 0, "local": []}
    brief = json.loads((CASES.parent / "cases" / f"{row.pack}.json").read_text(encoding="utf-8"))
    if brief["kind"] != "lab":  # the laboratory is a full investigation
        return {"pack": row.pack, "title": brief["title"], "goal": brief["summary"], "steps": [{"title": step["title"], "text": step["text"]} for step in brief["guide"]], "questions": len(brief["tasks"]), "local": [], "investigation": True}
    exercise = next((item for item in brief.get("exercises", []) if item["id"] == row.id), None)
    if not bad.check(exercise, row.code, f"pack {row.pack} has no exercise for {row.id}"):
        return {"pack": row.pack, "title": "", "goal": "", "steps": [], "questions": 0, "local": []}
    for item in exercise["local"]:
        bad.check(item["tool"] in meta.TOOL_IDS or item["tool"] in meta.OTHER_TOOLS, row.code, f"unknown tool {item['tool']} in {row.pack}")
    steps = [{"title": step["title"], "text": step["text"]} for step in brief["guide"] if step.get("group") == row.id]
    return {"pack": row.pack, "title": exercise["title"], "goal": exercise["goal"], "steps": steps, "questions": sum(task.get("group") == row.id for task in brief["tasks"]), "expected": exercise["expected"], "reflection": exercise["reflection"], "local": exercise["local"]}


def check_meta(courses: dict, cases: dict, python: dict, bad: Problems, complete: bool):
    codes = {row.code for row in TRACK}
    for row in TRACK:
        bad.check(row.domain in DOMAINS and set(row.os) <= set(SYSTEMS) and row.mode in MODES and set(row.tools) <= set(meta.TOOL_IDS), row.code, "unknown domain, system, mode or tool in track.py")
        bad.check(all(code in codes and TRACK.index(BY_CODE[code]) < TRACK.index(row) for code in row.needs), row.code, "prerequisites must come earlier in the track")
    bad.check([level["id"] for level in meta.LEVELS] == list(DIFFICULTY), "meta", "levels")
    bad.check([domain["id"] for domain in meta.DOMAINS] == DOMAINS, "meta", "domains")
    bad.check(len(meta.COMPETENCIES) == 18, "meta", "18 competencies")
    exercises = {f"{case['id']}/{e['id']}" for case in cases.values() for e in case.get("exercises", [])} | set(cases)
    for item in meta.COMPETENCIES:
        bad.check(set(item["courses"]) <= codes and item["courses"] and len(item["criteria"]) >= 3 and item["practicals"], item["id"], "courses, at least three criteria and practical exercises")
        if complete:
            bad.check(set(item["practicals"]) <= exercises | {f"python/{key}" for key in python}, item["id"], f"unknown practicals {sorted(set(item['practicals']) - exercises - {f'python/{key}' for key in python})}")
    if not complete:
        return
    covered = {rule for course in courses.values() for q in [l["question"] for l in course["lessons"]] + course["practice"] + course["exam"]["questions"] for rule in q.get("covers", [])}
    in_exam = {rule for course in courses.values() for q in course["exam"]["questions"] for rule in q.get("covers", [])}
    for rule, text in meta.CORRECTNESS.items():
        bad.check(rule in covered, "PRD §11", f"no question tests: {text}")
        bad.check(rule in in_exam, "PRD §11", f"no exam question tests: {text}")
    for level, name, target in meta.PRD_LABS:
        bad.check(target in exercises or target.removeprefix("python/") in python, "PRD labs", f"{level}: {name!r} has no exercise {target}")
    for tool in meta.TOOLS:
        bad.check(tool["exercise"]["pack"] in cases, f"tool {tool['id']}", f"unknown evidence pack {tool['exercise']['pack']}")


def load_python(bad: Problems, cases: dict) -> dict:
    """Python lab exercises: one folder each, checked for their files and for the evidence they mount."""
    out = {}
    folders = [path for path in sorted(PYTHON_DIR.iterdir()) if (path / "exercise.json").is_file()] if PYTHON_DIR.is_dir() else []
    for folder in folders:
        where = f"python/{folder.name}"
        spec = json.loads((folder / "exercise.json").read_text(encoding="utf-8"))
        files = {name: (folder / f"{name}.py").read_text(encoding="utf-8") for name in ("starter", "solution", "tests", "hidden")}
        missing = {"title", "brief", "level", "minutes", "courses", "mounts", "hints", "limits"} - set(spec)
        if not bad.check(not missing, where, f"exercise.json lacks {sorted(missing)}"):
            continue
        bad.check(spec["level"] in DIFFICULTY and set(spec["courses"]) <= {row.id for row in TRACK}, where, "unknown level or course")
        bad.check(1 <= len(spec["brief"]) <= 4 and len(spec["hints"]) >= 2 and len(spec["limits"]) >= 60, where, "1-4 brief paragraphs, at least 2 hints and a statement of limits")
        for name in ("tests", "hidden"):
            checks = [node for node in ast.parse(files[name]).body if isinstance(node, ast.FunctionDef) and node.name.startswith("test_")]
            bad.check(len(checks) >= 3 and all(ast.get_docstring(node) for node in checks), where, f"{name}.py needs at least 3 checks, each with a label as docstring")
        for mount in spec["mounts"]:
            pack = CASES.parent / "packs" / f"{mount['pack']}.zip"
            if not bad.check(mount["pack"] in cases and pack.is_file(), where, f"evidence pack {mount['pack']} does not exist yet"):
                continue
            with zipfile.ZipFile(pack) as archive:
                if bad.check(mount["path"] in archive.namelist(), where, f"{mount['pack']} has no file {mount['path']}"):
                    data = archive.read(mount["path"])
                    mount.update({"as": mount.get("as", mount["path"].rsplit("/", 1)[1]), "size": len(data), "sha256": hashlib.sha256(data).hexdigest()})
        out[folder.name] = {"id": folder.name, **spec, **files}
    return out


def learning_paths() -> dict:
    """content/paths.json with the academy's paths and competencies replaced by the ones defined here; the rest stays."""
    document = json.loads(PATHS_FILE.read_text(encoding="utf-8"))
    ids = lambda codes: [BY_CODE[code].id for code in codes]
    paths = [{**item, "modules": [{**module, "courses": ids(module["courses"])} for module in item["modules"]]} for item in PATHS]
    skills = [{"id": item["id"], "title": item["title"], "description": item["description"], "difficulty": item["difficulty"], "requiredSkills": item["needs"],
               "assessmentCriteria": PATH_CRITERIA, "masteryThreshold": item["examThreshold"], "courses": ids(item["courses"])} for item in meta.COMPETENCIES]
    for key, rows in (("paths", paths), ("competencies", skills)):
        own = {row["id"] for row in rows}
        document[key] = [row for row in document[key] if row["id"] not in own] + rows
    return document


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--check", action="store_true", help="validate without writing")
    parser.add_argument("--partial", action="store_true", help="accept missing courses (development)")
    parser.add_argument("--only", nargs="+", metavar="CODE", help="validate only these courses, for example DF-101")
    args = parser.parse_args()
    bad = Problems()
    index = json.loads(CASES.read_text(encoding="utf-8"))["cases"] if CASES.exists() else []
    cases = {case["id"]: case for case in index}
    python = load_python(bad, cases)
    courses = {}
    for row in TRACK:
        if args.only and row.code not in args.only:
            continue
        name = f"forensics_courses.courses.{row.code.lower().replace('-', '_')}"
        try:
            raw = importlib.import_module(name).COURSE
        except ModuleNotFoundError as error:
            if error.name != name:
                raise
            if not args.partial:
                bad.append(f"{row.code}: courses/{name.rsplit('.', 1)[1]}.py is missing")
            continue
        except Exception as error:  # a module that is still being written
            if not args.partial:
                raise
            print(f"skipped {row.code}: {type(error).__name__}: {error}", file=sys.stderr)
            continue
        bad.check(raw["code"] == row.code, row.code, "the module describes another course")
        courses[row.id] = build(raw, row, bad, cases, python)
    complete = not args.only and not args.partial
    check_meta(courses, cases, python, bad, complete)
    if args.partial:  # evidence packs may still be on their way during development
        bad[:] = [item for item in bad if "does not exist yet" not in item and "has no exercise for" not in item]
    if bad:
        print("\n".join(bad), file=sys.stderr)
        print(f"{len(bad)} problem(s) in {len(courses)} course(s).", file=sys.stderr)
        return 1
    total = sum(words(json.dumps({k: v for k, v in course.items() if k not in ("sources",)}, ensure_ascii=False)) for course in courses.values())
    print(f"OK: {len(courses)} courses, {sum(len(c['lessons']) for c in courses.values())} lessons, {len(python)} Python exercises, about {total:,} words.")
    if args.only or (args.check and args.partial):
        return 0
    used = {level["id"]: [c["id"] for c in courses.values() if c["level"] == level["id"]] for level in meta.LEVELS}
    data = {
        "title": meta.TITLE, "reviewedAt": meta.REVIEWED_AT, "generatedBy": "scripts/generate_forensics_json.py", "disclaimer": meta.DISCLAIMER,
        "levels": [{**level, "courses": used[level["id"]]} for level in meta.LEVELS], "domains": meta.DOMAINS, "tiers": meta.TIERS,
        # A partial build leaves out what belongs to courses that are not written yet.
        "competencies": [{**item, "courses": [BY_CODE[code].id for code in item["courses"] if BY_CODE[code].id in courses]} for item in meta.COMPETENCIES],
        "correctness": meta.CORRECTNESS, "tools": meta.TOOLS, "library": meta.LIBRARY, "courses": list(courses.values()),
    }
    outputs = {
        OUTPUT: json.dumps(data, indent=1, ensure_ascii=False) + "\n",
        PYTHON_OUTPUT: json.dumps({"generatedBy": "scripts/generate_forensics_json.py", "harness": (PYTHON_DIR / "harness.py").read_text(encoding="utf-8"), "exercises": list(python.values())}, indent=1, ensure_ascii=False) + "\n",
    }
    if len(courses) == len(TRACK):  # the path service refuses the whole file when one course is unknown
        outputs[PATHS_FILE] = json.dumps(learning_paths(), indent=2, ensure_ascii=False) + "\n"
    if args.check:
        stale = [str(path.relative_to(ROOT)) for path, text in outputs.items() if not path.exists() or path.read_text(encoding="utf-8") != text]
        if stale:
            print(f"Out of date: {', '.join(stale)}. Run python3 scripts/generate_forensics_json.py.", file=sys.stderr)
        return 1 if stale else 0
    for path, text in outputs.items():
        path.write_text(text, encoding="utf-8")
    print(f"Wrote {', '.join(str(path.relative_to(ROOT)) for path in outputs)}.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
