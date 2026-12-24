"""Small builders for the mechanical-engineering courses of the PCB track.

Authors write the correct answer first in every question; `question` moves it to a position derived
from the question id, so the answer key does not follow a pattern and stays stable between runs.
"""

import hashlib


def question(qid, lesson_id, prompt, options, explanation):
    """options: the correct answer first, then two wrong ones."""
    correct, *wrong = options
    position = int(hashlib.sha256(qid.encode()).hexdigest(), 16) % 3
    ordered = [*wrong[:position], correct, *wrong[position:]]
    return {
        "id": qid,
        "prompt": prompt,
        "options": [{"id": letter, "text": text} for letter, text in zip("abc", ordered, strict=True)],
        "answerId": "abc"[position],
        "explanation": explanation,
        "lessonId": lesson_id,
    }


def course(cid, order, title, difficulty, minutes, summary, objectives, prerequisites, prerequisite_note,
           lessons, steps, expected, task, acceptance, exam, sources, studio_lab):
    """lessons: (slug, title, [two paragraphs], example, pitfall, (prompt, options, explanation)).

    exam: (lesson slug, prompt, options, explanation). studio_lab: "circuit" when the studio solves the
    lab as an equivalent circuit, "board" when it uses the real board tools, "calculator" when the lab
    runs only in the downloaded program.
    """
    built = []
    for slug, heading, paragraphs, example, pitfall, (prompt, options, explanation) in lessons:
        lesson_id = f"{cid}-{slug}"
        built.append({
            "id": lesson_id, "title": heading, "paragraphs": paragraphs, "example": example, "pitfall": pitfall,
            "question": question(f"{lesson_id}-q", lesson_id, prompt, options, explanation),
        })
    return {
        "id": cid, "version": 1, "order": order, "title": f"{order}. {title}", "summary": summary,
        "difficulty": difficulty, "minutes": minutes, "lessons": built, "steps": steps, "expected": expected,
        "challenge": {"task": task, "acceptance": acceptance},
        "exam": {"passPercent": 80, "questions": [
            question(f"{cid}-exam-{n}", f"{cid}-{slug}", prompt, options, explanation)
            for n, (slug, prompt, options, explanation) in enumerate(exam, start=1)
        ]},
        "sources": [{"title": name, "url": url} for name, url in sources],
        "objectives": objectives, "prerequisites": prerequisites, "prerequisiteNote": prerequisite_note,
        "studioLab": studio_lab, "tags": ["mechanical engineering"], "codeExt": "py",
    }
