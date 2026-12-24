"""Global search (PRD VQ-009, §3.3) over public content, public projects and live discussions.

Two kinds of source (CONTRACTS §36):

* **Content** — learning paths, competencies ("topics"), catalogue courses, tutorials and campaign
  levels — is read from ``content/`` into an in-memory index once per content directory. The index is
  derived data: ``clear_cache()`` (chained from ``catalog.clear_cache``) rebuilds it from the files on
  the next search, and nothing in ``content/`` is ever written. Exam questions, answers and level
  solutions are not indexed.
* **Community** — published projects and live discussions — is queried from the database on every
  search with the visibility rules of the showcase and community services: only ``is_public``
  projects, only ``community.LIVE_THREADS``, and a withdrawn opening post is never matched or shown.

Matching: every query word must occur in the document, case-insensitively. In content a word matches
the start of a word and accents are ignored ("subnet" finds "subnetting"); in the database it matches
anywhere in the text through SQL ``LIKE`` on ``lower()``, which keeps accents. Results are ranked by
``domain.search.score``. Relevance cannot be pushed into SQL, so each community type
contributes its ``CANDIDATES`` most recent matches to the ranking; totals come from SQL counts.
"""

from __future__ import annotations

import json
import logging
from dataclasses import dataclass
from datetime import datetime, timezone
from functools import lru_cache
from pathlib import Path

from sqlalchemy import and_, func, select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.request_context import client_key
from app.db.models import DiscussionThread, Project
from app.domain import community as community_rules
from app.domain.search import like_pattern, normalize, query_terms, score
from app.schemas.search import (
    CategoryRef,
    FacetOut,
    SearchFacetsOut,
    SearchOut,
    SearchResultOut,
    SuggestionOut,
    SuggestOut,
)
from app.services import rate_limits
from app.services.catalog import difficulty_level, load_catalog
from app.services.community import LIVE_THREADS, excerpt_for, thread_text_matches
from app.services.paths import load_paths

log = logging.getLogger(__name__)

TYPES = ("path", "course", "topic", "tutorial", "level", "project", "thread")
TYPE_LABELS = {"path": "Learning paths", "course": "Courses", "topic": "Competencies", "tutorial": "Tutorials",
               "level": "Campaign levels", "project": "Community projects", "thread": "Discussions"}
TYPE_ORDER = {kind: index for index, kind in enumerate(TYPES)}
LEVEL_LABELS = {1: "Fundamental", 2: "Intermediate", 3: "Advanced", 4: "Expert"}
LEVEL_IDS = {label: level for level, label in LEVEL_LABELS.items()}
TUTORIAL_LEVELS = {"Easy": 1, "Intermediate": 2, "Hard": 3}
MAX_LIMIT = 50
MAX_OFFSET = 480
#: Community rows ranked per type: enough for every page a request can ask for (offset + limit).
CANDIDATES = MAX_OFFSET + MAX_LIMIT
SUGGESTIONS = 8
RECOMMENDATIONS = 6
SUMMARY_CHARS = 240


@dataclass(frozen=True)
class Doc:
    type: str
    id: str
    title: str
    summary: str
    url: str
    category: tuple[str, str] | None
    levels: frozenset[int]
    rank: int
    title_n: str
    keywords_n: str = ""
    body_n: str = ""
    date: datetime | None = None

    @property
    def difficulty(self) -> str | None:
        if not self.levels:
            return None
        low, high = LEVEL_LABELS[min(self.levels)], LEVEL_LABELS[max(self.levels)]
        return low if low == high else f"{low} → {high}"


# ---------------------------------------------------------------------------------------------
# Content index


def _read(path: Path):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def _strings(value) -> list[str]:
    """Text from a string, or from a list of strings or of ``{title, text}`` objects."""
    if isinstance(value, str):
        return [value]
    out: list[str] = []
    if isinstance(value, list):
        for item in value:
            if isinstance(item, str):
                out.append(item)
            elif isinstance(item, dict):
                out.extend(text for text in (item.get("title"), item.get("text")) if isinstance(text, str))
    return out


def _joined(*parts) -> str:
    return normalize(" ".join(text for part in parts for text in _strings(part)))


def _clip(text: str) -> str:
    text = " ".join((text or "").split())
    return text if len(text) <= SUMMARY_CHARS else text[: SUMMARY_CHARS - 1].rstrip() + "…"


def _path_docs(paths: dict, courses: dict) -> list[Doc]:
    docs = []
    for rank, path in enumerate(paths.values()):
        required = [c for m in path["modules"] if not m["optional"] for c in m["courses"]]
        levels = [difficulty_level(courses[c]) for c in required if c in courses] or [2]
        docs.append(Doc(
            type="path", id=path["id"], title=path["title"], summary=_clip(path["summary"]), url=f"/paths/{path['id']}",
            category=(normalize(path["category"]).replace(" ", "-"), path["category"]),
            levels=frozenset(range(min(levels), max(levels) + 1)), rank=rank, title_n=normalize(path["title"]),
            keywords_n=_joined(path["category"], path["objectives"], [m["title"] for m in path["modules"]],
                               [courses[c]["title"] for m in path["modules"] for c in m["courses"] if c in courses]),
            body_n=_joined(path["summary"], path["introduction"], [m["summary"] for m in path["modules"]]),
        ))
    return docs


def _topic_docs(paths: dict, competencies: dict, courses: dict) -> list[Doc]:
    """Competencies open on the first path (in content order) that teaches one of their courses."""
    docs = []
    for rank, item in enumerate(competencies.values()):
        related = set(item["courses"])
        home = next((path for path in paths.values()
                     if related & {c for m in path["modules"] for c in m["courses"]}), None)
        if home is None:
            continue
        docs.append(Doc(
            type="topic", id=item["id"], title=item["title"], summary=_clip(item["description"]),
            url=f"/paths/{home['id']}#competency-{item['id']}", category=(home["id"], home["title"]),
            levels=frozenset({LEVEL_IDS[item["difficulty"]]}), rank=rank, title_n=normalize(item["title"]),
            keywords_n=_joined([courses[c]["title"] for c in item["courses"] if c in courses]),
            body_n=_joined(item["description"], item["assessmentCriteria"]),
        ))
    return docs


def _course_docs(catalog: dict) -> list[Doc]:
    docs, rank = [], 0
    for track in catalog["tracks"]:
        for course_id in track["course_ids"]:
            course = catalog["courses"][course_id]
            lessons = [lesson for lesson in course.get("lessons", []) if isinstance(lesson, dict)]
            docs.append(Doc(
                type="course", id=course_id, title=course["title"], summary=_clip(course.get("summary", "")),
                url=course["path"], category=(track["id"], track["title"]),
                levels=frozenset({difficulty_level(course)}), rank=rank, title_n=normalize(course["title"]),
                keywords_n=_joined(track["title"], [lesson.get("title") for lesson in lessons], course.get("outcomes"),
                                   course.get("tags")),
                # Lesson text only: practice questions, exams and their answers are not indexed.
                body_n=_joined(course.get("summary"), [p for lesson in lessons for p in _strings(lesson.get("paragraphs"))],
                               [lesson.get("text") for lesson in lessons]),
            ))
            rank += 1
    return docs


def _tutorial_docs(root: Path) -> list[Doc]:
    data = _read(root / "tutorials.json")
    items = data.get("tutorials") if isinstance(data, dict) else None
    docs = []
    for rank, item in enumerate(items if isinstance(items, list) else []):
        if not isinstance(item, dict) or not isinstance(item.get("id"), str) or not isinstance(item.get("title"), str):
            continue
        level = TUTORIAL_LEVELS.get(item.get("difficulty"))
        docs.append(Doc(
            type="tutorial", id=item["id"], title=item["title"], summary=_clip(item.get("summary", "")),
            url=f"/tutorials/{item['id']}", category=("tutorials", "Tutorials"),
            levels=frozenset({level}) if level else frozenset(), rank=rank, title_n=normalize(item["title"]),
            keywords_n=_joined(item.get("concepts"), item.get("hardwareConcepts"), item.get("programConcepts"),
                               [step.get("title") for step in item.get("steps", []) if isinstance(step, dict)]),
            body_n=_joined(item.get("summary"), item.get("challenge"), item.get("steps")),
        ))
    return docs


def _level_docs(root: Path) -> list[Doc]:
    """Campaign levels listed in ``worlds.json`` and backed by a quest file (the sitemap's rule)."""
    worlds = _read(root / "worlds.json")
    quests = {}
    for file in sorted((root / "quests").glob("*.json")) if (root / "quests").is_dir() else []:
        quest = _read(file)
        if isinstance(quest, dict) and isinstance(quest.get("id"), str) and isinstance(quest.get("title"), str):
            quests[quest["id"]] = quest
    ordered = sorted((w for w in (worlds or {}).get("worlds", []) if isinstance(w, dict)), key=lambda w: w.get("order", 0))
    docs, rank = [], 0
    for world in ordered:
        for level_id in world.get("levelIds", []):
            quest = quests.get(level_id)
            if quest is None:
                continue
            docs.append(Doc(
                type="level", id=level_id, title=quest["title"], summary=_clip(quest.get("summary", "") or ""),
                url=f"/play/{level_id}", category=(world.get("id", ""), world.get("title", "")), levels=frozenset(),
                rank=rank, title_n=normalize(quest["title"]),
                # Title, summary and concepts only: objectives' checks and the solution are not indexed.
                keywords_n=_joined(world.get("title"), quest.get("concepts")), body_n=_joined(quest.get("summary")),
            ))
            rank += 1
    return docs


@lru_cache(maxsize=4)
def content_index(content_path: str) -> tuple[Doc, ...]:
    """Every content document, in type order then content order."""
    root = Path(content_path)
    catalog = load_catalog(content_path)
    loaded = load_paths(content_path)
    docs = [*_path_docs(loaded["paths"], catalog["courses"]),
            *_course_docs(catalog),
            *_topic_docs(loaded["paths"], loaded["competencies"], catalog["courses"]),
            *_tutorial_docs(root), *_level_docs(root)]
    return tuple(sorted(docs, key=lambda doc: (TYPE_ORDER[doc.type], doc.rank)))


def clear_cache() -> None:
    content_index.cache_clear()


# ---------------------------------------------------------------------------------------------
# Community sources


def _aware(moment: datetime | None) -> datetime | None:
    if moment is None:
        return None
    return moment if moment.tzinfo else moment.replace(tzinfo=timezone.utc)


def _project_where(terms: list[str]) -> list:
    where = [Project.is_public.is_(True), Project.share_slug.is_not(None)]
    for term in terms:
        pattern = like_pattern(term)
        where.append(func.lower(Project.name).like(pattern, escape="\\") | func.lower(Project.description).like(pattern, escape="\\"))
    return where


def _thread_where(terms: list[str]) -> list:
    return [LIVE_THREADS, *(thread_text_matches(like_pattern(term)) for term in terms)]


def _project_doc(row: Project, rank: int) -> Doc:
    return Doc(type="project", id=row.share_slug, title=row.name, summary=_clip(row.description or ""),
               url=f"/showcase/{row.share_slug}", category=(row.board, row.board), levels=frozenset(), rank=rank,
               title_n=normalize(row.name), body_n=normalize(row.description or ""), date=_aware(row.created_at))


def _thread_doc(row: DiscussionThread, rank: int) -> Doc:
    withdrawn = bool(row.is_deleted)
    return Doc(type="thread", id=row.id, title=row.title, summary="" if withdrawn else excerpt_for(row.body),
               url=f"/community/{row.id}",
               category=(row.category, community_rules.CATEGORY_LABELS.get(row.category, row.category)),
               levels=frozenset(), rank=rank, title_n=normalize(row.title), body_n="" if withdrawn else normalize(row.body),
               date=_aware(row.last_activity_at))


_COMMUNITY = {
    "project": (Project, _project_where, Project.board, (Project.created_at.desc(), Project.id.desc()), _project_doc),
    "thread": (DiscussionThread, _thread_where, DiscussionThread.category,
               (DiscussionThread.last_activity_at.desc(), DiscussionThread.id.desc()), _thread_doc),
}


def _community_counts(kind: str, terms: list[str], db: Session) -> dict[str, int]:
    model, where, column, _, _ = _COMMUNITY[kind]
    return {key: int(count) for key, count in
            db.execute(select(column, func.count(model.id)).where(and_(*where(terms))).group_by(column)).all()}


def _community_docs(kind: str, terms: list[str], category: str, db: Session) -> list[Doc]:
    model, where, column, order, make = _COMMUNITY[kind]
    filters = [*where(terms), *([column == category] if category else [])]
    rows = db.scalars(select(model).where(and_(*filters)).order_by(*order).limit(CANDIDATES)).all()
    return [make(row, rank) for rank, row in enumerate(rows)]


# ---------------------------------------------------------------------------------------------
# Search


def _result(doc: Doc) -> SearchResultOut:
    return SearchResultOut(type=doc.type, id=doc.id, title=doc.title, summary=doc.summary, url=doc.url,
                           category=CategoryRef(id=doc.category[0], label=doc.category[1]) if doc.category else None,
                           difficulty=doc.difficulty, date=doc.date.isoformat() if doc.date else None)


def _matches(doc: Doc, *, kinds: set[str] | None = None, level: int | None = None, category: str = "") -> bool:
    return ((kinds is None or doc.type in kinds) and (level is None or level in doc.levels)
            and (not category or (doc.category is not None and doc.category[0] == category)))


def _facet(counts: dict[str, int], labels: dict[str, str], order: list[str]) -> list[FacetOut]:
    return [FacetOut(id=key, label=labels.get(key, key), count=counts[key]) for key in order if counts.get(key)]


def search(*, q: str, types: list[str], difficulty: str, category: str, sort: str, limit: int, offset: int,
           db: Session) -> SearchOut:
    """One page of results with facets. An empty query lists everything the filters allow."""
    rate_limits.SEARCH.spend(db, client_key())
    terms = query_terms(q)
    kinds = set(types) or None
    level = LEVEL_IDS.get(difficulty)
    category = category.strip()

    scored: list[tuple[int, Doc]] = []
    for doc in content_index(str(get_settings().content_path)):
        points = score(doc.title_n, doc.keywords_n, doc.body_n, terms)
        if points is not None:
            scored.append((points, doc))

    # Community rows have no difficulty: a difficulty filter leaves them out.
    community_counts = {kind: ({} if level is not None else _community_counts(kind, terms, db)) for kind in _COMMUNITY}
    for kind in _COMMUNITY:
        if level is None and (kinds is None or kind in kinds) and community_counts[kind]:
            for doc in _community_docs(kind, terms, category, db):
                # SQL matched it; content-style scoring only orders it (accents can differ).
                scored.append((max(score(doc.title_n, doc.keywords_n, doc.body_n, terms) or 0, 1 if terms else 0), doc))

    # Facets: each one honours every filter except its own.
    type_counts = {kind: 0 for kind in TYPES}
    level_counts: dict[str, int] = {}
    category_counts: dict[str, int] = {}
    category_labels: dict[str, str] = {}
    for _, doc in scored:
        if doc.type in _COMMUNITY:
            continue
        if _matches(doc, level=level, category=category):
            type_counts[doc.type] += 1
        if _matches(doc, kinds=kinds, category=category):
            for value in doc.levels:
                level_counts[LEVEL_LABELS[value]] = level_counts.get(LEVEL_LABELS[value], 0) + 1
        if doc.category and _matches(doc, kinds=kinds, level=level):
            category_counts[doc.category[0]] = category_counts.get(doc.category[0], 0) + 1
            category_labels[doc.category[0]] = doc.category[1]
    for kind, counts in community_counts.items():
        type_counts[kind] = counts.get(category, 0) if category else sum(counts.values())
        if kinds is None or kind in kinds:
            for key, count in counts.items():
                category_counts[key] = category_counts.get(key, 0) + count
                if kind == "thread":
                    category_labels[key] = community_rules.CATEGORY_LABELS.get(key, key)
                else:
                    category_labels.setdefault(key, key)

    page = [(points, doc) for points, doc in scored if doc.type in _COMMUNITY or _matches(doc, kinds=kinds, level=level, category=category)]

    def relevance(entry):
        points, doc = entry
        return (-points, TYPE_ORDER[doc.type], doc.rank, doc.id)

    if sort == "recent":
        page.sort(key=lambda entry: (entry[1].date is None, -(entry[1].date.timestamp() if entry[1].date else 0), relevance(entry)))
    else:
        page.sort(key=relevance)
    total = sum(1 for _, doc in page if doc.type not in _COMMUNITY) + sum(
        type_counts[kind] for kind in _COMMUNITY if (kinds is None or kind in kinds) and level is None)
    window = page[offset: offset + limit]

    recommendations = []
    if total == 0:
        recommendations = [_result(doc) for doc in content_index(str(get_settings().content_path))
                           if doc.type == "path"][:RECOMMENDATIONS]
    ordered_categories = sorted(category_counts, key=lambda key: (-category_counts[key], category_labels.get(key, key)))
    return SearchOut(
        query=q, terms=terms, total=total, offset=offset, limit=limit, results=[_result(doc) for _, doc in window],
        facets=SearchFacetsOut(
            types=[FacetOut(id=kind, label=TYPE_LABELS[kind], count=type_counts[kind]) for kind in TYPES if type_counts[kind]],
            difficulties=_facet(level_counts, {}, list(LEVEL_LABELS.values())),
            categories=_facet(category_counts, category_labels, ordered_categories[:30]),
        ),
        recommendations=recommendations,
    )


def suggest(q: str) -> SuggestOut:
    """Up to eight content titles containing every query word. Content only: no database, no player data."""
    terms = query_terms(q)
    if not terms:
        return SuggestOut(suggestions=[])
    ranked = []
    for doc in content_index(str(get_settings().content_path)):
        points = score(doc.title_n, "", "", terms)
        if points is not None:
            ranked.append((-points, TYPE_ORDER[doc.type], doc.rank, doc))
    ranked.sort(key=lambda entry: entry[:3])
    return SuggestOut(suggestions=[SuggestionOut(type=doc.type, title=doc.title, url=doc.url)
                                   for *_, doc in ranked[:SUGGESTIONS]])
