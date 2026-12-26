"""Helpers for writing a course module (courses/df_NNN.py). See README.md in this directory for the authoring rules.

A module exports ``COURSE = course("DF-101", ...)``. The guided laboratory is not part of it: it belongs to the evidence
pack (scripts/forensics_cases/cases/lab_*.py), and the generator adds it to the course. Questions name the correct option first; the generator spreads the
answers over a-d, so the author never has to think about positions and the text must never mention an option letter.
"""

from __future__ import annotations


def q(prompt: str, correct: str, wrong: list[str], why: str, lesson: int, covers: str | list[str] = ()) -> dict:
    """``lesson`` is 1-4. ``covers`` names correctness rules of PRD §11 (meta.CORRECTNESS) this question tests."""
    return {"prompt": prompt, "correct": correct, "wrong": list(wrong), "why": why, "lesson": lesson, "covers": [covers] if isinstance(covers, str) else list(covers)}


def lesson(title: str, paragraphs: list[str], *, example: str, pitfall: str, check: dict, diagram: dict | None = None) -> dict:
    return {"title": title, "paragraphs": paragraphs, "example": example, "pitfall": pitfall, "check": check, "diagram": diagram}


def artifact(name: str, where: str, shows: str, limits: str) -> dict:
    """One forensic artifact: where it lives, what it can show and what it cannot."""
    return {"name": name, "where": where, "shows": shows, "limits": limits}


def case_note(title: str, text: str, lesson: str, source: tuple[str, str]) -> dict:
    """A documented real event or published study. The source must state every fact used here."""
    return {"title": title, "text": text, "lesson": lesson, "source": {"title": source[0], "url": source[1]}}


def challenge(task: str, acceptance: list[str]) -> dict:
    return {"task": task, "acceptance": acceptance}


def course(code: str, *, summary: str, objectives: list[str], lessons: list[dict], artifacts: list[dict], note: dict, challenge: dict, practice: list[dict], exam: list[dict], sources: list[tuple[str, str]], python: list[str] = ()) -> dict:
    return {"code": code, "summary": summary, "objectives": objectives, "lessons": lessons, "artifacts": artifacts, "caseNote": note, "challenge": challenge, "practice": practice, "exam": exam,
            "sources": [{"title": title, "url": url} for title, url in sources], "python": list(python)}


# -- diagrams: data only; features/forensics/Diagram.jsx draws them -------------------------------------------------
def layout(title: str, alt: str, segments: list[tuple]) -> dict:
    """A strip of regions in order: ``(label, note, relative size, tone)``; tone: meta, data, free, warn, key."""
    return {"type": "layout", "title": title, "alt": alt, "segments": [{"label": label, "note": note, "size": size, "tone": tone} for label, note, size, tone in segments]}


def flow(title: str, alt: str, steps: list[tuple[str, str]]) -> dict:
    """Steps in order, each ``(label, note)``."""
    return {"type": "flow", "title": title, "alt": alt, "steps": [{"label": label, "note": note} for label, note in steps]}


def timeline(title: str, alt: str, events: list[tuple]) -> dict:
    """Events in order: ``(time label, text, tone)``; tone: data, warn, key."""
    return {"type": "timeline", "title": title, "alt": alt, "events": [{"at": at, "label": label, "tone": tone} for at, label, tone in events]}


def tree(title: str, alt: str, nodes: list | tuple) -> dict:
    """Nested nodes: ``("label", [children])`` or a plain string. ``nodes`` is a list of them, or one node for a single root."""
    def node(value):
        if isinstance(value, str):
            return {"label": value}
        label, children = value
        assert isinstance(label, str) and isinstance(children, list), f"{title}: a node is a text or (text, [nodes]), not {value!r}"
        return {"label": label, "children": [node(child) for child in children]}
    return {"type": "tree", "title": title, "alt": alt, "nodes": [node(value) for value in ([nodes] if isinstance(nodes, tuple) else nodes)]}
