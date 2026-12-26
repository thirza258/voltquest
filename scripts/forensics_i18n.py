#!/usr/bin/env python3
"""Indonesian overlays of the digital forensics academy (docs/DIGITAL_FORENSICS.md §10).

    python3 scripts/forensics_i18n.py                         coverage per unit
    python3 scripts/forensics_i18n.py export DIR UNIT ...     write the missing English strings, numbered, to DIR
    python3 scripts/forensics_i18n.py import FILE ...         merge numbered translations into the overlays
    python3 scripts/forensics_i18n.py --check [UNIT ...]      fail on missing, stale or damaged translations

A unit is ``courses/<id>``, ``cases/<id>``, ``tools/<id>`` or ``python/<id>``. An overlay is one JSON file per unit,
``content/digital-forensics/id/<unit>.json``: English text -> Indonesian text. A changed English text loses its entry, so a page
shows English instead of an outdated translation. ``export`` writes ``<unit>.en.json`` as {"1": "text", ...}; a translator
writes ``<unit>.id.json`` with the same numbers, and ``import`` checks and merges it. Titles, summaries and interface strings are
not part of an overlay: they live in frontend/src/i18n/locales/*.json for all languages.
"""

from __future__ import annotations

import json
import re
import sys
from collections import Counter
from collections.abc import Iterator
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CONTENT = ROOT / "content"
CASES = CONTENT / "digital-forensics"
OVERLAYS = CASES / "id"


def read(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


# -- which texts a page shows through its overlay ------------------------------------------------------------
def question(item: dict) -> Iterator[str]:
    yield item["prompt"]
    for option in item["options"]:
        yield option["text"]
    yield item["explanation"]


def diagram(item: dict | None) -> Iterator[str]:
    if not item:
        return
    yield item["title"]
    for part in item.get("segments", []) + item.get("steps", []) + item.get("events", []):
        yield from (part[key] for key in ("at", "label", "note") if part.get(key))

    def nodes(items: list[dict]) -> Iterator[str]:
        for node in items:
            yield node["label"]
            yield from nodes(node.get("children") or [])

    yield from nodes(item.get("nodes", []))
    yield item["alt"]


def course_texts(course: dict) -> Iterator[str]:
    yield from course["objectives"]
    for lesson in course["lessons"]:
        yield lesson["title"]
        yield from lesson["paragraphs"]
        yield from diagram(lesson.get("diagram"))
        yield lesson["example"]
        yield lesson["pitfall"]
        yield from question(lesson["question"])
    for item in course["artifacts"]:
        yield from (item[key] for key in ("name", "where", "shows", "limits"))
    yield from (course["caseNote"][key] for key in ("title", "text", "lesson"))
    yield course["challenge"]["task"]
    yield from course["challenge"]["acceptance"]
    for item in course["practice"] + course["exam"]["questions"]:
        yield from question(item)


def case_texts(case: dict, truth: dict) -> Iterator[str]:
    yield from (case["title"], case["role"], *case["scenario"], *case["questions"])
    for item in case.get("exercises", []):
        yield from (item["title"], item["goal"], item["expected"], item["reflection"])
        yield from (command["note"] for command in item["local"])
    for step in case["guide"]:
        yield from (step["title"], step["text"])
    yield from case["hints"]
    for item in case["evidence"]:
        yield from (item["description"], item["source"], item["acquisition"]["method"], item["acquisition"]["tool"], item["acquisition"]["notes"])
    yield from (clock["note"] for clock in case["clocks"])
    yield from (row["purpose"] for row in case["custody"])
    for task in case["tasks"]:
        yield task["prompt"]
        yield from (option["text"] for option in task.get("options", []))
        yield task["hint"]
        yield truth["answers"][task["id"]]["why"]
    for claim in case["claims"]:
        yield from (claim["text"], truth["claims"][claim["id"]]["why"])
    for section in case["reportSections"]:
        yield from (section["title"], section["prompt"])
    yield from (*case["reflection"]["limitations"], *case["reflection"]["alternatives"], case["reflection"]["lesson"])
    for item in truth["keyEvidence"]:
        yield from (item["label"], item["why"])
    yield from (item["label"] for item in truth["timeline"])
    yield from (item["label"] for item in truth["procedures"])
    yield truth["explanation"]


def tool_texts(tool: dict) -> Iterator[str]:
    yield tool["summary"]
    yield from (item["text"] for item in tool["install"])
    yield tool["check"]["expected"]
    yield from (tool["exercise"]["title"], *tool["exercise"]["steps"], tool["exercise"]["provenance"])
    for item in tool["differences"]:
        yield from (item["topic"], item["lab"], item["tool"])
    for item in tool["troubleshooting"]:
        yield from (item["problem"], item["fix"])


def exercise_texts(item: dict) -> Iterator[str]:
    yield from (*item["brief"], *item["hints"], item["limits"])
    # The page shows the first line of each check's docstring.
    yield from (match.strip() for source in (item["tests"], item["hidden"]) for match in re.findall(r'def test_\w+\([^)]*\)[^:]*:\n\s+"""(.+?)(?:"""|\n)', source))


def units() -> dict[str, list[str]]:
    """Every unit with its distinct texts in reading order."""
    data, out = read(CONTENT / "digital-forensics.json"), {}
    for course in data["courses"]:
        out[f"courses/{course['id']}"] = course_texts(course)
    for path in sorted((CASES / "cases").glob("[a-z]*.json")):
        out[f"cases/{path.stem}"] = case_texts(read(path), read(CASES / "truth" / path.name))
    for tool in data["tools"]:
        out[f"tools/{tool['id']}"] = tool_texts(tool)
    for item in read(CONTENT / "digital-forensics-python.json")["exercises"]:
        out[f"python/{item['id']}"] = exercise_texts(item)
    return {name: list(dict.fromkeys(text for text in texts if text and text.strip())) for name, texts in out.items()}


# -- what a translation must keep ----------------------------------------------------------------------------
KEEP = [
    ("reference", re.compile(r"\b(?:EV|DV)-\d{3}(?::/[^\s,;)\]]*[^\s,;.)\]]|#[\w/$\\.-]*[\w])*")),
    ("code", re.compile(r"\b(?:DF|LAB|INV)-\d{2,3}\b")),
    ("placeholder", re.compile(r"\{\w+\}")),
    ("quoted code", re.compile(r"`[^`]+`")),
    ("address", re.compile(r"https?://[^\s)]+")),
    ("name", re.compile(r"\b[A-Za-z0-9$][\w$-]*\.(?:exe|dll|sys|log|db|sqlite|json|jsonl|xml|plist|evtx|pf|lnk|dat|csv|txt|pdf|docx|xlsx|zip|tar|gz|png|jpg|eml|mbox|pcap|pcapng|raw|img|e01|vmdk|vhdx|vmsd|py|sh|ps1|conf|service|timer|bin|hve|md|yml|yaml)\b", re.I)),
    ("identifier", re.compile(r"\b\w*[a-z0-9]_\w+\b|\b[a-z]+[A-Z]\w*\b|\b[A-Z][a-z]+[A-Z][a-z]\w*\b")),
]
NUMBER = re.compile(r"\d+(?:[.,:]\d+)*")
WORD = re.compile(r"[A-Za-z]{3,}")


def damage(source: str, target: str) -> list[str]:
    """What the translation lost. Numbers are compared as sets: a sentence can repeat or reorder them."""
    out = []
    for name, pattern in KEEP:
        lost = Counter(pattern.findall(source)) - Counter(pattern.findall(target))
        out += [f"{name} {token!r} is missing" for token in lost]
    out += [f"number {token} is missing" for token in sorted(set(NUMBER.findall(source)) - set(NUMBER.findall(target)))]
    if "\n" in source and source.count("\n") != target.count("\n"):
        out.append(f"{source.count(chr(10)) + 1} lines became {target.count(chr(10)) + 1}")
    # Prose that stayed English. Code, names, hex dumps and short labels may stay as they are.
    if source == target and "\n" not in source and len(WORD.findall(source)) > 6 and re.search(r"\b(?:the|and|is|are|with|that|which|from|does|not)\b", source):
        out.append("still English")
    return out


def overlay_path(unit: str) -> Path:
    return OVERLAYS / f"{unit}.json"


def overlay(unit: str) -> dict[str, str]:
    path = overlay_path(unit)
    return read(path) if path.exists() else {}


def problems(unit: str, texts: list[str]) -> list[str]:
    done = overlay(unit)
    missing, stale = [text for text in texts if text not in done], [text for text in done if text not in set(texts)]
    out = [f"{unit}: {len(missing)} of {len(texts)} texts have no translation, for example {missing[0][:70]!r}"] if missing else []
    out += [f"{unit}: {len(stale)} entries belong to texts that no longer exist, for example {stale[0][:70]!r}"] if stale else []
    return out + [f"{unit}: {text[:60]!r}: {issue}" for text in texts if text in done for issue in damage(text, done[text])]


def chosen(names: list[str], known: dict[str, list[str]]) -> dict[str, list[str]]:
    unknown = [name for name in names if name not in known]
    if unknown:
        raise SystemExit(f"Unknown unit: {', '.join(unknown)}")
    return {name: known[name] for name in names} if names else known


def export(folder: Path, names: list[str], known: dict[str, list[str]]) -> None:
    folder.mkdir(parents=True, exist_ok=True)
    for unit, texts in chosen(names, known).items():
        done = overlay(unit)
        rows = {str(number): text for number, text in enumerate(texts, 1) if text not in done or damage(text, done[text])}
        target = folder / f"{unit.replace('/', '__')}.en.json"
        target.write_text(json.dumps(rows, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
        print(f"{target}: {len(rows)} texts, about {sum(len(text.split()) for text in rows.values()):,} words")


def merge(files: list[Path], known: dict[str, list[str]]) -> int:
    failed = 0
    for path in files:
        unit = path.name.removesuffix(".id.json").replace("__", "/")
        texts, rows = chosen([unit], known)[unit], read(path)
        done, wrong = overlay(unit), []
        for number, value in rows.items():
            if not number.isdigit() or not 1 <= int(number) <= len(texts) or not isinstance(value, str) or not value.strip():
                wrong.append(f"{number}: not a number of this unit, or empty")
                continue
            source = texts[int(number) - 1]
            if issues := damage(source, value):
                wrong.append(f"{number}: {'; '.join(issues)}")
            else:
                done[source] = value
        # Source order, and nothing that the English text no longer contains.
        ordered = {text: done[text] for text in texts if text in done}
        overlay_path(unit).parent.mkdir(parents=True, exist_ok=True)
        overlay_path(unit).write_text(json.dumps(ordered, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
        print(f"{unit}: {len(ordered)} of {len(texts)} translated" + "".join(f"\n  {line}" for line in wrong))
        failed += len(wrong)
    return 1 if failed else 0


def main() -> int:
    args = sys.argv[1:]
    known = units()
    if args[:1] == ["export"]:
        export(Path(args[1]), args[2:], known)
        return 0
    if args[:1] == ["import"]:
        return merge([Path(name) for name in args[1:]], known)
    selected = chosen([name for name in args if not name.startswith("-")], known)
    if "--check" in args:
        found = [line for unit, texts in selected.items() for line in problems(unit, texts)]
        known_files = {str(overlay_path(unit)) for unit in known}
        found += [f"{path}: no such unit" for path in sorted(OVERLAYS.glob("*/*.json")) if str(path) not in known_files]
        print("\n".join(found[:60]) + (f"\n… and {len(found) - 60} more" if len(found) > 60 else "") if found else f"Indonesian overlays complete: {len(selected)} units, {sum(map(len, selected.values())):,} texts.")
        return 1 if found else 0
    total = Counter()
    for unit, texts in selected.items():
        done = overlay(unit)
        have = sum(text in done for text in texts)
        total.update(units=1, texts=len(texts), have=have, words=sum(len(text.split()) for text in texts))
        print(f"{unit}: {have}/{len(texts)}")
    print(f"{total['have']:,} of {total['texts']:,} texts in {total['units']} units, about {total['words']:,} English words")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
