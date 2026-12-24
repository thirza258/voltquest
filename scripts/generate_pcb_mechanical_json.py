#!/usr/bin/env python3
"""Generate and validate the mechanical-engineering courses (21 to 36) of the PCB track.

Course text lives in scripts/pcb_courses/cNN_to_cNN.py and each course's calculator in
scripts/pcb_courses/code/<course-id>.py. This script runs every calculator, checks that the numbers it
prints are the numbers the course teaches, validates the course structure, and then replaces courses
21 to 36 in content/pcb-engineering.json. Courses 1 to 20 are authored in that file and never touched.

    python3 scripts/generate_pcb_mechanical_json.py            # validate and write
    python3 scripts/generate_pcb_mechanical_json.py --check    # validate and fail if the JSON is stale

The studio side of every lab is replayed by frontend/src/features/pcb/mechanicalLabs.test.js.
"""

import argparse
import importlib
import json
import re
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.dont_write_bytecode = True
SCRIPTS_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(SCRIPTS_DIR))
CODE_DIR = SCRIPTS_DIR / "pcb_courses" / "code"
OUTPUT = SCRIPTS_DIR.parent / "content" / "pcb-engineering.json"
MODULES = ["c21_to_c24", "c25_to_c28", "c29_to_c32", "c33_to_c36"]
REVIEWED_AT = "2026-12-24"
FIRST_ORDER, LAST_ORDER = 21, 36
STUDIO_LABS = {"circuit", "board", "calculator"}
VALUE = re.compile(r"= (-?\d+(?:\.\d+)?)")


def run_calculator(course_id):
    path = CODE_DIR / f"{course_id}.py"
    result = subprocess.run([sys.executable, "-I", str(path)], capture_output=True, text=True, timeout=60, check=False)
    if result.returncode or not result.stdout.rstrip().endswith("Checks passed: True"):
        raise SystemExit(f"{course_id}: calculator failed\n{result.stdout[-600:]}{result.stderr[-600:]}")
    return path.read_text(encoding="utf-8"), result.stdout


def taught_text(course):
    """Everything a learner reads, with thousands separators removed and minus signs unified."""
    text = json.dumps({key: value for key, value in course.items() if key != "code"}, ensure_ascii=False)
    return re.sub(r"(?<=\d),(?=\d{3})", "", text).replace("−", "-")


def untaught_values(course, output):
    """Printed results that never appear in the course: usually a number edited on one side only."""
    numbers = {float(number) for number in re.findall(r"-?\d+(?:\.\d+)?", taught_text(course))}
    numbers |= {abs(number) for number in numbers}
    missing = []
    for line in output.splitlines():
        values = VALUE.findall(line)                     # the last one: a label may contain "h = 40"
        if values and float(values[-1]) not in numbers:
            missing.append(line)
    return missing


def problems(course, known):
    """known: title by id of every earlier course."""
    cid = course["id"]
    lesson_ids = {lesson["id"] for lesson in course["lessons"]}
    questions = [lesson["question"] for lesson in course["lessons"]] + course["exam"]["questions"]
    found = []

    def expect(condition, message):
        if not condition:
            found.append(f"{cid}: {message}")

    expect(cid.startswith("pcb-mech-"), "id must start with pcb-mech-")
    expect(course["title"].isascii() and " - " not in course["title"], "title must be plain ASCII without a dash")
    expect(course["difficulty"] == ("Advanced" if course["order"] <= 28 else "Expert"), "unexpected difficulty")
    expect(course["studioLab"] in STUDIO_LABS, "unknown studioLab")
    expect(20 <= course["minutes"] <= 60, "minutes out of range")
    expect(len(course["lessons"]) == 4 and len(course["steps"]) == 4 and len(course["objectives"]) == 3, "wrong section counts")
    expect(len(course["exam"]["questions"]) == 5, "an exam needs five questions")
    expect({q["lessonId"] for q in course["exam"]["questions"]} == lesson_ids, "the exam must cover every lesson")
    expect(len(course["challenge"]["acceptance"]) >= 3, "too few acceptance criteria")
    expect(len(course["sources"]) >= 2 and all(s["url"].startswith("https://") for s in course["sources"]), "sources")
    expect(set(course["prerequisites"]) <= set(known), "a prerequisite is unknown or comes later")
    titles = {title.split(".")[0]: title for title in known.values()}
    for number in re.findall(r"\b(\d+)\. [A-Z]", course["prerequisiteNote"]):
        expect(titles.get(number, "?") in course["prerequisiteNote"], f"the note misnames course {number}")
    for lesson in course["lessons"]:
        expect(len(lesson["paragraphs"]) == 2, f"{lesson['id']} needs two paragraphs")
        for paragraph in lesson["paragraphs"]:
            expect(40 <= len(paragraph.split()) <= 110, f"{lesson['id']} paragraph has {len(paragraph.split())} words")
    prompts = [q["prompt"].strip().lower() for q in questions]
    expect(len(set(prompts)) == len(prompts), "duplicate question prompt")
    for q in questions:
        texts = [option["text"].strip().lower() for option in q["options"]]
        expect(len(set(texts)) == 3, f"{q['id']} options repeat")
    expect("  " not in taught_text(course), "double space in the text")
    return found


def build():
    courses = [course for name in MODULES for course in importlib.import_module(f"pcb_courses.{name}").COURSES]
    data = json.loads(OUTPUT.read_text(encoding="utf-8"))
    authored = [course for course in data["courses"] if course["order"] < FIRST_ORDER]
    known = {course["id"]: course["title"] for course in authored}
    errors = []
    if [course["order"] for course in courses] != list(range(FIRST_ORDER, LAST_ORDER + 1)):
        errors.append("orders must run from 21 to 36 without gaps")
    with ThreadPoolExecutor(max_workers=4) as pool:
        programs = list(pool.map(run_calculator, [course["id"] for course in courses]))
    for course, (source, output) in zip(courses, programs, strict=True):
        errors += problems(course, known)
        errors += [f"{course['id']}: not taught: {line}" for line in untaught_values(course, output)]
        known[course["id"]] = course["title"]
        course["reviewedAt"] = REVIEWED_AT
        course["code"] = source
    ids = [q["id"] for c in [*authored, *courses] for q in [*(x["question"] for x in c["lessons"]), *c["exam"]["questions"]]]
    if len(set(ids)) != len(ids):
        errors.append("duplicate question id")
    if errors:
        raise SystemExit("\n".join(errors))
    data["courses"] = [*authored, *courses]
    return json.dumps(data, ensure_ascii=False, indent=2) + "\n"


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--check", action="store_true", help="validate and compare with the committed JSON")
    check = parser.parse_args().check
    text = build()
    if check:
        if OUTPUT.read_text(encoding="utf-8") != text:
            raise SystemExit("content/pcb-engineering.json is stale: run scripts/generate_pcb_mechanical_json.py")
        print("PCB mechanical courses are valid and up to date.")
        return
    OUTPUT.write_text(text, encoding="utf-8")
    print(f"Wrote {OUTPUT} ({len(json.loads(text)['courses'])} courses).")


if __name__ == "__main__":
    main()
