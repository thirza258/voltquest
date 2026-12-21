#!/usr/bin/env python3
"""Generate and validate the Cryptography Engineering Academy content (docs/CRYPTOGRAPHY.md §4).

Course data lives in scripts/cryptography_courses/: one module per half level (`beginner_a.py` …
`expert_b.py`, each exporting COURSES), shared academy data in `meta.py`, and per-course code in
`code/<course-id>/` (exercise.json, starter.js, template.js, solution.js, <course-id>.py and, for three
courses, <course-id>.c). This script checks every structural and wording rule, then writes

    content/cryptography.json       levels, badges, reference library and the 32 courses
    content/cryptography-code.json  exercises and companion programs

    python3 scripts/generate_cryptography_json.py            # validate everything and write
    python3 scripts/generate_cryptography_json.py --check    # validate only
    python3 scripts/generate_cryptography_json.py --check --partial [--dump FILE]
                                                             # validate the batches present (authoring)
    python3 scripts/generate_cryptography_json.py --check --batch beginner_a [--dump FILE]
                                                             # validate one batch (authoring)

Executable checks (lesson checks replayed on the engine, exercise solutions passing and starters
failing, companions running) live in frontend/src/features/cryptography/cryptographyContent.test.js,
scripts/cryptography_courses/verify_code.mjs and backend/tests/test_cryptography_content.py.
"""

import argparse
import importlib
import json
import re
import sys
from pathlib import Path

sys.dont_write_bytecode = True
SCRIPTS_DIR = Path(__file__).resolve().parent
ROOT = SCRIPTS_DIR.parent
COURSES_DIR = SCRIPTS_DIR / "cryptography_courses"
CODE_DIR = COURSES_DIR / "code"
sys.path.insert(0, str(SCRIPTS_DIR))

OUTPUT = ROOT / "content" / "cryptography.json"
CODE_OUTPUT = ROOT / "content" / "cryptography-code.json"
REVIEWED_AT = "2026-12-20"
BATCHES = ["beginner_a", "beginner_b", "intermediate_a", "intermediate_b",
           "advanced_a", "advanced_b", "expert_a", "expert_b"]

# (id, title, level, tool, prerequisites by course number) — docs/CRYPTOGRAPHY.md §5.
TRACK = [
    ("crypto-introduction", "Introduction to Cryptography", "beginner", "compare", []),
    ("crypto-mathematics", "Mathematical Foundations", "beginner", "workbench", [1]),
    ("crypto-classical-ciphers", "Classical Encryption Algorithms", "beginner", "ciphers", [1]),
    ("crypto-cryptanalysis-basics", "Frequency Analysis and Cryptanalysis Fundamentals", "beginner", "frequency", [3]),
    ("crypto-number-theory", "Number Theory for Cryptography", "beginner", "number-theory", [2]),
    ("crypto-randomness", "Randomness and Probability", "beginner", "randomness", [2]),
    ("crypto-hashing-introduction", "Hashing Fundamentals", "beginner", "hashing", [2]),
    ("crypto-beginner-capstone", "Beginner Cryptography Capstone", "beginner", "toolkit", [4, 5, 6, 7]),
    ("crypto-symmetric-encryption", "Symmetric Encryption", "intermediate", "aes", [2]),
    ("crypto-encryption-modes", "Block Cipher Modes and Authenticated Encryption", "intermediate", "modes", [9]),
    ("crypto-public-key", "Public-Key Cryptography", "intermediate", "rsa", [5]),
    ("crypto-digital-signatures", "Digital Signatures", "intermediate", "signatures", [7, 11]),
    ("crypto-mac-kdf", "Message Authentication and Key Derivation", "intermediate", "mac-kdf", [7]),
    ("crypto-key-management", "Secure Randomness and Key Management", "intermediate", "key-lifecycle", [6, 10]),
    ("crypto-protocols", "Cryptographic Protocol Fundamentals", "intermediate", "key-exchange", [11]),
    ("crypto-intermediate-capstone", "Intermediate Cryptography Capstone", "intermediate", "secure-messaging", [10, 12, 13, 14, 15]),
    ("crypto-elliptic-curves", "Elliptic Curve Cryptography", "advanced", "elliptic-curves", [11]),
    ("crypto-security-models", "Formal Cryptographic Security", "advanced", "security-games", [10]),
    ("crypto-zero-knowledge", "Zero-Knowledge Proofs", "advanced", "zero-knowledge", [15]),
    ("crypto-secret-sharing", "Secret Sharing and Threshold Cryptography", "advanced", "secret-sharing", [5]),
    ("crypto-tls", "Authenticated Network Protocols and TLS", "advanced", "tls", [12, 15]),
    ("crypto-side-channels", "Side-Channel Security", "advanced", "side-channel", [9]),
    ("crypto-implementation-security", "Secure Cryptographic Implementation", "advanced", "code-review", [13, 14]),
    ("crypto-advanced-capstone", "Advanced Cryptography Capstone", "advanced", "document-exchange", [17, 18, 21, 22, 23]),
    ("crypto-post-quantum", "Post-Quantum Cryptography Foundations", "expert", "pq-compare", [11, 17]),
    ("crypto-lattice", "Lattice-Based Cryptography", "expert", "lattice", [25]),
    ("crypto-pqc-algorithms", "Modern Post-Quantum Algorithms", "expert", "pqc-algorithms", [26]),
    ("crypto-multiparty-computation", "Multi-Party Computation", "expert", "mpc", [20]),
    ("crypto-homomorphic", "Homomorphic Encryption", "expert", "homomorphic", [11]),
    ("crypto-advanced-constructions", "Advanced Cryptographic Constructions", "expert", "constructions", [7, 19]),
    ("crypto-formal-verification", "Formal Verification and Cryptographic Research", "expert", "protocol-analysis", [18, 21]),
    ("crypto-expert-capstone", "Expert Cryptography Research Capstone", "expert", "research", [27, 28, 29, 30, 31]),
]
LEVEL_DIFFICULTY = {"beginner": "Fundamental", "intermediate": "Intermediate", "advanced": "Advanced", "expert": "Advanced"}
C_COMPANIONS = {"crypto-number-theory", "crypto-symmetric-encryption", "crypto-side-channels"}
MATH_COURSES = {"crypto-mathematics", "crypto-number-theory", "crypto-randomness", "crypto-hashing-introduction",
                "crypto-symmetric-encryption", "crypto-public-key", "crypto-elliptic-curves", "crypto-security-models",
                "crypto-zero-knowledge", "crypto-secret-sharing", "crypto-lattice", "crypto-multiparty-computation",
                "crypto-homomorphic", "crypto-post-quantum"}

# Parameter names of every tool (docs/CRYPTOGRAPHY.md §6). A lab preset may set only these.
TOOL_PARAMS = {
    "compare": {"text", "shift", "columnKey"},
    "ciphers": {"algorithm", "mode", "text", "shift", "a", "b", "key", "columnKey", "rails"},
    "frequency": {"sample", "ciphertext", "cipher", "ngram", "keyLength", "mapping"},
    "toolkit": {"message", "cipher", "key", "attacker"},
    "workbench": {"panel", "value", "fromBase", "a", "b", "m", "op", "limit", "n"},
    "number-theory": {"panel", "n", "base", "exponent", "modulus", "residues", "moduli"},
    "randomness": {"generator", "seed", "samples", "lcgA", "lcgC", "lcgM", "clockStart", "clockWindow"},
    "aes": {"keyHex", "plaintextHex", "flipBit"},
    "modes": {"demo", "image", "message", "message2", "flipByte", "crib", "tamper", "aad"},
    "mac-kdf": {"panel", "message", "keyText", "extension", "ikmHex", "saltHex", "infoHex", "length", "password",
                "iterations", "argonMemoryKiB", "argonTime", "argonParallelism"},
    "key-lifecycle": {"scenario", "days", "cryptoperiodDays", "messagesPerDay", "nonceLimitExponent", "compromiseDay",
                      "rotate", "rewrap"},
    "rsa": {"p", "q", "e", "message", "attack", "bits"},
    "signatures": {"algorithm", "message", "tamper"},
    "elliptic-curves": {"p", "a", "b", "px", "py", "qx", "qy", "k", "aliceSecret", "bobSecret", "view"},
    "hashing": {"message", "algorithm", "flipBit", "collisionBits"},
    "constructions": {"panel", "leaves", "leafIndex", "tamperIndex", "commitValue", "salted", "otMessages", "otChoice",
                      "size", "rounds", "injectError", "seed"},
    "key-exchange": {"group", "a", "b", "attacker", "authenticate"},
    "secure-messaging": {"messages", "tamper", "rotateEvery"},
    "security-games": {"game", "scheme", "adversary", "trials", "seed"},
    "tls": {"panel", "remove", "config"},
    "side-channel": {"attack", "comparison", "secret", "noise", "samples", "traces", "keyByte", "powerNoise", "seed"},
    "code-review": {"sample", "source"},
    "document-exchange": {"document", "recipientKeyVersion", "rotate", "tamper"},
    "pq-compare": {"view", "family", "shelfLife", "migrationYears", "threatYears"},
    "lattice": {"panel", "b1", "b2", "target", "reduce", "n", "q", "errorBound", "samples", "bits", "seed"},
    "pqc-algorithms": {"algorithm", "message", "tamper", "hybrid", "iterations"},
    "zero-knowledge": {"p", "q", "g", "x", "rounds", "challengeBits", "prover", "reuseNonce", "seed"},
    "secret-sharing": {"secret", "prime", "threshold", "shares", "coefficients", "seed", "selected"},
    "mpc": {"panel", "salaries", "modulus", "seed", "collude", "andA", "andB"},
    "homomorphic": {"panel", "p", "q", "m1", "m2", "k", "ops", "secretBits", "noiseBits", "seed", "refresh"},
    "protocol-analysis": {"protocol", "maxDepth"},
    "research": {"project"},
}
CHECK_FUNCTIONS = {
    "classical.caesar", "classical.affine", "classical.vigenere", "classical.columnar", "classical.railFence",
    "encode.base64", "encode.hex", "math.mod", "math.gcd", "math.modInverse", "math.modPow", "math.isPrime",
    "math.factorize", "math.totient", "math.crt", "math.toBase", "hash.sha256", "hash.sha3_256", "hash.hmacSha256",
    "hash.hkdfSha256", "hash.pbkdf2Sha256", "aes.encryptBlock", "random.lcg", "entropy.uniform", "pqc.size",
}
# Marketing words and false assurances have no place in a security course.
BANNED = [re.compile(pattern, re.I) for pattern in (
    r"\bunbreakable\b", r"\bmilitary[- ]grade\b", r"\bunhackable\b", r"\b100% secure\b", r"\bbulletproof\b",
    r"\bperfectly secure\b(?! encryption| secrecy| scheme)",
)]
WORD = re.compile(r"[\w'’-]+")


def fail(where, message):
    raise SystemExit(f"{where}: {message}")


def words(text):
    return len(WORD.findall(text))


def check_question(where, q, qid, lesson_ids, lesson_id=None):
    if q.get("id") != qid:
        fail(where, f"question id must be {qid}, found {q.get('id')}")
    if not isinstance(q.get("prompt"), str) or len(q["prompt"]) < 15:
        fail(qid, "prompt too short")
    options = q.get("options", [])
    if [o.get("id") for o in options] != ["a", "b", "c", "d"]:
        fail(qid, "questions need exactly four options a, b, c and d")
    texts = [o.get("text", "").strip() for o in options]
    if any(not text for text in texts) or len(set(t.lower() for t in texts)) != 4:
        fail(qid, "options must be non-empty and distinct")
    if any(re.search(r"\b(all|none) of the above\b", t, re.I) for t in texts):
        fail(qid, "no 'all/none of the above' options")
    if q.get("answerId") not in ("a", "b", "c", "d"):
        fail(qid, "answerId must be a, b, c or d")
    if len(q.get("explanation", "")) < 40:
        fail(qid, "explanation must be at least 40 characters")
    if q.get("lessonId") not in lesson_ids:
        fail(qid, f"lessonId {q.get('lessonId')} is not a lesson of this course")
    if lesson_id is not None and q["lessonId"] != lesson_id:
        fail(qid, "a lesson checkpoint must point at its own lesson")


def check_check(where, check):
    if set(check) != {"fn", "args", "expect"}:
        fail(where, "a lesson check is {fn, args, expect}")
    if check["fn"] not in CHECK_FUNCTIONS:
        fail(where, f"unknown check function {check['fn']} (docs/CRYPTOGRAPHY.md §7.2)")
    if not isinstance(check["args"], list) or not isinstance(check["expect"], str) or not check["expect"]:
        fail(where, "args must be a list and expect a non-empty string")


def validate_course(course, number):
    cid, title, level, tool, prereqs = TRACK[number - 1]
    where = cid
    if course.get("id") != cid:
        fail(f"course {number}", f"expected id {cid}, found {course.get('id')}")
    if course.get("title") != title or course.get("version") != 1 or course.get("order") != number:
        fail(where, "title, version (1) or order differs from the track list")
    if course.get("level") != level or course.get("difficulty") != LEVEL_DIFFICULTY[level]:
        fail(where, f"level must be {level} and difficulty {LEVEL_DIFFICULTY[level]}")
    if course.get("prerequisites") != [TRACK[n - 1][0] for n in prereqs]:
        fail(where, f"prerequisites must be {[TRACK[n - 1][0] for n in prereqs]}")
    if not re.fullmatch(r"[a-z][a-z-]*", course.get("category", "")):
        fail(where, "category must be a lowercase slug")
    if not 120 <= len(course.get("summary", "")) <= 260:
        fail(where, f"summary must be 120-260 characters (has {len(course.get('summary', ''))})")
    if not isinstance(course.get("minutes"), int) or not 45 <= course["minutes"] <= 120:
        fail(where, "minutes must be 45-120")
    objectives = course.get("objectives", [])
    if not 3 <= len(objectives) <= 5 or any(len(o) < 20 for o in objectives):
        fail(where, "3 to 5 objectives of 20+ characters")
    lessons = course.get("lessons", [])
    if [lesson.get("id") for lesson in lessons] != [f"{cid}-{n}" for n in range(1, 5)]:
        fail(where, "exactly four lessons with ids <id>-1 … <id>-4")
    lesson_ids = {lesson["id"] for lesson in lessons}
    for n, lesson in enumerate(lessons, start=1):
        lid = lesson["id"]
        if len(lesson.get("title", "")) < 6:
            fail(lid, "title")
        paragraphs = lesson.get("paragraphs", [])
        if not 2 <= len(paragraphs) <= 4:
            fail(lid, "2 to 4 paragraphs")
        for paragraph in paragraphs:
            if not 50 <= words(paragraph) <= 170:
                fail(lid, f"paragraphs must be 50-170 words (one has {words(paragraph)}): {paragraph[:60]}…")
        if len(lesson.get("example", "").strip()) < 20:
            fail(lid, "example must be a concrete worked example")
        if len(lesson.get("pitfall", "")) < 30:
            fail(lid, "pitfall too short")
        check_question(lid, lesson.get("question", {}), f"{lid}-q", lesson_ids, lid)
        for check in lesson.get("checks", []):
            check_check(lid, check)
            if check["expect"] not in lesson["example"]:
                fail(lid, f"check result {check['expect']!r} must appear verbatim in the example")
    formulas = course.get("formulas", [])
    if not 0 <= len(formulas) <= 3:
        fail(where, "0 to 3 formulas")
    if cid in MATH_COURSES and not formulas:
        fail(where, "this course needs at least one formula card")
    for formula in formulas:
        for key in ("title", "equation", "symbols", "assumptions", "example"):
            if not isinstance(formula.get(key), str) or len(formula[key]) < 3:
                fail(where, f"formula {formula.get('title')} needs {key}")
        if "\\" in formula["equation"] or "$" in formula["equation"]:
            fail(where, f"formula {formula['title']}: plain Unicode math, not LaTeX")
    lab = course.get("lab", {})
    if lab.get("tool") != tool:
        fail(where, f"lab.tool must be {tool}")
    if not isinstance(lab.get("preset"), dict) or not set(lab["preset"]) <= TOOL_PARAMS[tool]:
        fail(where, f"lab.preset keys must be a subset of {sorted(TOOL_PARAMS[tool])}")
    if len(lab.get("title", "")) < 6 or len(lab.get("brief", "")) < 60:
        fail(where, "lab title or brief too short")
    if not 4 <= len(course.get("steps", [])) <= 6 or any(len(step) < 25 for step in course["steps"]):
        fail(where, "4 to 6 guided steps of 25+ characters")
    if len(course.get("expected", "")) < 50:
        fail(where, "expected result too short")
    challenge = course.get("challenge", {})
    if len(challenge.get("task", "")) < 60 or not 3 <= len(challenge.get("acceptance", [])) <= 6:
        fail(where, "challenge needs a task (60+ characters) and 3-6 acceptance items")
    if "check" in challenge:
        check = challenge["check"]
        if check.get("type") not in ("text", "number") or "answer" not in check or not check.get("hint"):
            fail(where, "challenge.check is {type: text|number, answer, normalize?, hint}")
        if check.get("normalize", "trim") not in ("letters", "trim", "lower"):
            fail(where, "challenge.check.normalize must be letters, trim or lower")
    practice = course.get("practice", [])
    if len(practice) != 3:
        fail(where, "exactly 3 practice questions")
    for n, q in enumerate(practice, start=1):
        check_question(where, q, f"{cid}-p{n}", lesson_ids)
    exam = course.get("exam", {})
    if exam.get("passPercent") != 80 or len(exam.get("questions", [])) != 5:
        fail(where, "exam needs passPercent 80 and exactly 5 questions")
    for n, q in enumerate(exam["questions"], start=1):
        check_question(where, q, f"{cid}-e{n}", lesson_ids)
    answers = [lesson["question"]["answerId"] for lesson in lessons] + [q["answerId"] for q in practice + exam["questions"]]
    if max(answers.count(letter) for letter in "abcd") > 6:
        fail(where, f"spread correct answers over a-d (found {answers})")
    sources = course.get("sources", [])
    if not 2 <= len(sources) <= 5 or any(not s.get("url", "").startswith("https://") or len(s.get("title", "")) < 4 for s in sources):
        fail(where, "2 to 5 sources with a title and an https URL")
    allowed = {"id", "version", "order", "level", "category", "title", "summary", "difficulty", "minutes",
               "prerequisites", "objectives", "lessons", "formulas", "lab", "steps", "expected", "challenge",
               "practice", "exam", "sources"}
    if set(course) - allowed:
        fail(where, f"unknown course fields {sorted(set(course) - allowed)}")
    text = json.dumps(course, ensure_ascii=False)
    for pattern in BANNED:
        if pattern.search(text):
            fail(where, f"banned wording matched {pattern.pattern}")


def validate_meta(levels, badges, library, courses):
    ids = {course["id"] for course in courses}
    if [level["id"] for level in levels] != ["beginner", "intermediate", "advanced", "expert"]:
        fail("meta", "levels must be beginner, intermediate, advanced, expert")
    if len(badges) != 8 or any(not set(badge["courses"]) <= ids or not badge["courses"] for badge in badges):
        fail("meta", "eight badges, each naming existing courses")
    for entry in library:
        if not entry["url"].startswith("https://") or not set(entry["courses"]) <= ids:
            fail("meta", f"library entry {entry['title']} needs an https URL and existing courses")


def read_code(cid):
    folder = CODE_DIR / cid
    if not folder.is_dir():
        fail(cid, f"missing {folder.relative_to(ROOT)}")
    exercise = json.loads((folder / "exercise.json").read_text(encoding="utf-8"))
    for name in ("starter", "template", "solution"):
        exercise[name] = (folder / f"{name}.js").read_text(encoding="utf-8")
    required = {"title", "prompt", "entry", "async", "hints", "tests", "hiddenTests", "starter", "template", "solution"}
    if set(exercise) != required:
        fail(cid, f"exercise.json fields must be {sorted(required - {'starter', 'template', 'solution'})}")
    if not re.fullmatch(r"[A-Za-z_$][\w$]*", exercise["entry"]) or not isinstance(exercise["async"], bool):
        fail(cid, "exercise entry must be an identifier and async a boolean")
    if not 2 <= len(exercise["hints"]) <= 4 or not 3 <= len(exercise["tests"]) <= 6 or not 2 <= len(exercise["hiddenTests"]) <= 4:
        fail(cid, "exercise needs 2-4 hints, 3-6 tests and 2-4 hidden tests")
    for test in exercise["tests"] + exercise["hiddenTests"]:
        if set(test) != {"name", "args", "expect"} or not isinstance(test["args"], list):
            fail(cid, f"exercise test {test.get('name')} must be {{name, args, expect}}")
    for name in ("starter", "template", "solution"):
        if f"function {exercise['entry']}" not in exercise[name]:
            fail(cid, f"{name}.js must define function {exercise['entry']}")
        if re.search(r"^\s*(import|export)\b|\brequire\(", exercise[name], re.M):
            fail(cid, f"{name}.js must not import or export modules")
    companions = []
    python = folder / f"{cid}.py"
    if not python.is_file():
        fail(cid, f"missing companion {python.name}")
    source = python.read_text(encoding="utf-8")
    if f'PASS {cid}' not in source:
        fail(cid, f"{python.name} must print 'PASS {cid}' as its last line")
    companions.append({"file": python.name, "language": "python",
                       "requires": "Python 3.11+ and cryptography 50+ (pip install 'cryptography>=50')" if re.search(r"^\s*(from|import) cryptography", source, re.M) else "Python 3.11+ (standard library only)",
                       "run": f"python3 {python.name}", "content": source})
    c_file = folder / f"{cid}.c"
    if (cid in C_COMPANIONS) != c_file.is_file():
        fail(cid, "C companions exist for exactly crypto-number-theory, crypto-symmetric-encryption and crypto-side-channels")
    if c_file.is_file():
        companions.append({"file": c_file.name, "language": "c", "requires": "A C11 compiler (cc, gcc or clang)",
                           "run": f"cc -std=c11 -O2 -Wall -Wextra -Werror -o {cid} {c_file.name} && ./{cid}",
                           "content": c_file.read_text(encoding="utf-8")})
    return exercise, companions


def load_courses(partial, only=None):
    courses = []
    for batch in ([only] if only else BATCHES):
        try:
            module = importlib.import_module(f"cryptography_courses.{batch}")
        except ModuleNotFoundError as error:
            if partial and error.name == f"cryptography_courses.{batch}":
                continue
            raise
        courses.extend(module.COURSES)
    return courses


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true", help="validate without writing")
    parser.add_argument("--partial", action="store_true", help="accept missing batches (authoring)")
    parser.add_argument("--dump", help="write the validated courses and code to this JSON file")
    parser.add_argument("--batch", choices=BATCHES, help="validate one batch only (implies --partial)")
    args = parser.parse_args()
    args.partial = args.partial or bool(args.batch)
    courses = load_courses(args.partial, args.batch)
    ids = [course["id"] for course in courses]
    order = {cid: index for index, (cid, *_rest) in enumerate(TRACK, start=1)}
    if len(set(ids)) != len(ids):
        fail("courses", "duplicate course ids")
    if not args.partial and ids != [entry[0] for entry in TRACK]:
        fail("courses", "all 32 courses are required in track order")
    exercises, companions = {}, {}
    question_ids = set()
    for course in courses:
        if course["id"] not in order:
            fail(course.get("id"), "not a course of this track")
        validate_course(course, order[course["id"]])
        exercise, files = read_code(course["id"])
        exercises[course["id"]] = exercise
        companions[course["id"]] = files
        for qid in [lesson["question"]["id"] for lesson in course["lessons"]] + [q["id"] for q in course["practice"] + course["exam"]["questions"]]:
            if qid in question_ids:
                fail(course["id"], f"duplicate question id {qid}")
            question_ids.add(qid)
    if args.dump:
        Path(args.dump).write_text(json.dumps({"courses": courses, "exercises": exercises, "companions": companions},
                                              indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    if args.check or args.partial:
        print(f"OK: {len(courses)} courses validated ({', '.join(ids) or 'none'}).")
        return
    from cryptography_courses.meta import BADGES, LEVELS, LIBRARY, TITLE  # noqa: E402
    validate_meta(LEVELS, BADGES, LIBRARY, courses)
    for level in LEVELS:
        level["courses"] = [course["id"] for course in courses if course["level"] == level["id"]]
    data = {"title": TITLE, "reviewedAt": REVIEWED_AT, "levels": LEVELS, "badges": BADGES, "library": LIBRARY,
            "courses": courses}
    OUTPUT.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    CODE_OUTPUT.write_text(json.dumps({"exercises": exercises, "companions": companions}, indent=2,
                                      ensure_ascii=False) + "\n", encoding="utf-8")
    lessons = sum(len(course["lessons"]) for course in courses)
    print(f"Wrote {OUTPUT.relative_to(ROOT)} ({len(courses)} courses, {lessons} lessons) and {CODE_OUTPUT.relative_to(ROOT)}.")


if __name__ == "__main__":
    main()
