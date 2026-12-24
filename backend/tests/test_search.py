"""Global search (PRD VQ-009, §3.3): content index, community visibility, filters, facets, pages, limits."""

from __future__ import annotations

import json
import shutil
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest

from app.core.config import get_settings
from app.db.models import DiscussionThread, Player, Project
from app.db.session import session_scope
from app.domain.search import like_pattern, normalize, query_terms, score
from app.services import rate_limits, search
from app.services.catalog import catalog_courses, clear_cache
from app.services.paths import load_paths

CONTENT = Path(__file__).resolve().parents[2] / "content"
NOW = datetime(2026, 12, 7, 12, 0, tzinfo=timezone.utc)


@pytest.fixture()
def content(client, monkeypatch):
    monkeypatch.setattr(get_settings(), "content_dir", str(CONTENT))
    return CONTENT


def find(client, **params):
    response = client.get("/api/search", params=params)
    assert response.status_code == 200, response.text
    return response.json()


def seed_community():
    """Public and private projects; live, answered-withdrawn and silent-withdrawn discussions."""
    with session_scope() as db:
        author = Player(display_name="Ada", xp=0, settings={})
        db.add(author)
        db.flush()
        db.add_all([
            Project(owner_id=author.id, name="Greenhouse sensor node", description="Soil moisture over MQTT", board="esp32",
                    board_mode="half", circuit={}, code="", is_public=True, share_slug="greenhouse-1",
                    created_at=NOW - timedelta(days=2)),
            Project(owner_id=author.id, name="Greenhouse secret draft", description="private notes", board="uno",
                    board_mode="half", circuit={}, code="", is_public=False, share_slug=None, created_at=NOW),
            DiscussionThread(author_id=author.id, category="help", title="Greenhouse fan keeps resetting",
                             body="The relay clicks and the ESP32 browns out", last_activity_at=NOW - timedelta(hours=1)),
            DiscussionThread(author_id=author.id, category="builds", title="Withdrawn but answered", body="greenhouse secret body",
                             is_deleted=True, reply_count=2, last_activity_at=NOW - timedelta(days=1)),
            DiscussionThread(author_id=author.id, category="builds", title="Greenhouse withdrawn alone", body="nobody replied",
                             is_deleted=True, reply_count=0, last_activity_at=NOW),
        ])
        db.commit()


# --- pure rules ------------------------------------------------------------------------------


def test_text_rules():
    assert normalize("Café — ESP32-S3, C++ & C#") == "cafe esp32 s3 c++ c#"
    assert query_terms("  Subnet subnet MASKS ") == ["subnet", "masks"]
    assert len(query_terms("a b c d e f g h i j")) == 8
    assert like_pattern("100%_\\") == "%100\\%\\_\\\\%"
    assert score("ipv4 addressing and subnetting", "", "", ["subnet"]) == 9
    assert score("the loop", "", "rapid blink", ["pid"]) is None  # words match from their start only
    assert score("opencv contours", "", "", ["opencv", "contours"]) == 12 + 12 + 15 + 5
    assert score("x", "", "", []) == 0


# --- content ---------------------------------------------------------------------------------


def test_every_content_result_opens_a_real_page(content):
    index = search.content_index(str(CONTENT))
    courses = catalog_courses(str(CONTENT))
    loaded = load_paths(str(CONTENT))
    tutorials = {t["id"] for t in json.loads((CONTENT / "tutorials.json").read_text(encoding="utf-8"))["tutorials"]}
    worlds = json.loads((CONTENT / "worlds.json").read_text(encoding="utf-8"))["worlds"]
    quests = {json.loads(f.read_text(encoding="utf-8"))["id"] for f in (CONTENT / "quests").glob("*.json")}
    levels = {lid for world in worlds for lid in world["levelIds"] if lid in quests}
    by_type = {}
    for doc in index:
        by_type.setdefault(doc.type, []).append(doc)
    assert {d.id: d.url for d in by_type["course"]} == {cid: c["path"] for cid, c in courses.items()}
    assert [d.url for d in by_type["path"]] == [f"/paths/{pid}" for pid in loaded["paths"]]
    assert {d.id for d in by_type["tutorial"]} == tutorials and all(d.url == f"/tutorials/{d.id}" for d in by_type["tutorial"])
    assert {d.id for d in by_type["level"]} == levels and all(d.url == f"/play/{d.id}" for d in by_type["level"])
    for doc in by_type["topic"]:
        path_id, anchor = doc.url.removeprefix("/paths/").split("#")
        assert path_id in loaded["paths"] and anchor == f"competency-{doc.id}"
    assert len(by_type["topic"]) == len(loaded["competencies"])


def test_relevance_finds_the_obvious_result_first(client, content):
    body = find(client, q="subnet")
    assert [r["id"] for r in body["results"][:2]] == ["subnetting", "net-addressing"]
    assert body["results"][0]["url"] == "/paths/network-engineer#competency-subnetting"


def test_type_difficulty_and_category_filters_with_facets(client, content):
    everything = find(client, q="network")
    types = {f["id"]: f["count"] for f in everything["facets"]["types"]}
    assert sum(types.values()) == everything["total"]

    courses = find(client, q="network", type="course")
    assert courses["total"] == types["course"] and {r["type"] for r in courses["results"]} == {"course"}
    # The type facet ignores the type filter, so every type stays selectable.
    assert {f["id"]: f["count"] for f in courses["facets"]["types"]} == types

    advanced = find(client, q="network", type="course", difficulty="Advanced")
    assert advanced["total"] and all(r["difficulty"] == "Advanced" for r in advanced["results"])
    levels = {f["id"]: f["count"] for f in courses["facets"]["difficulties"]}
    assert levels["Advanced"] == advanced["total"]

    # Expert is a level of its own, not a synonym for Advanced; tags are searchable.
    expert = find(client, q="mechanical engineering", type="course", difficulty="Expert", category="pcb-engineering")
    assert expert["total"] == 8 and all(r["difficulty"] == "Expert" for r in expert["results"])
    assert {f["id"] for f in expert["facets"]["difficulties"]} >= {"Advanced", "Expert"}

    networking = find(client, q="network", type="course", category="networking")
    assert networking["total"] and all(r["category"]["id"] == "networking" for r in networking["results"])
    assert {f["id"]: f["count"] for f in courses["facets"]["categories"]}["networking"] == networking["total"]

    multi = client.get("/api/search", params=[("q", "network"), ("type", "path"), ("type", "topic")]).json()
    assert {r["type"] for r in multi["results"]} <= {"path", "topic"} and multi["total"] == types["path"] + types["topic"]


def test_pages_concatenate_without_gaps_or_duplicates(client, content):
    whole = find(client, q="c", limit=50)
    pages = [r["url"] for offset in (0, 10, 20, 30, 40) for r in find(client, q="c", limit=10, offset=offset)["results"]]
    assert pages == [r["url"] for r in whole["results"]] and len(set(pages)) == len(pages) == 50
    assert client.get("/api/search", params={"offset": 481}).status_code == 422
    assert client.get("/api/search", params={"limit": 51}).status_code == 422


def test_empty_query_browses_in_content_order(client, content):
    body = find(client, type="path")
    assert [r["id"] for r in body["results"]] == list(load_paths(str(CONTENT))["paths"])


def test_no_results_recommend_learning_paths(client, content):
    body = find(client, q="zzqqxx nothing matches")
    assert body["total"] == 0 and body["results"] == []
    assert body["recommendations"] and {r["type"] for r in body["recommendations"]} == {"path"}


def test_punctuation_only_queries_browse_and_community_wildcards_are_literal(client, content):
    seed_community()
    # Search words are letters, digits, + and #: a query of only "%" has no words and lists everything.
    assert find(client, q="%", type="thread")["total"] == find(client, type="thread")["total"] == 2
    # The community search passes its text to LIKE; "%" and "_" now match only themselves.
    assert client.get("/api/community/threads", params={"q": "%"}).json()["total"] == 0
    assert client.get("/api/community/threads", params={"q": "_"}).json()["total"] == 0


# --- community -------------------------------------------------------------------------------


def test_community_results_respect_visibility(client, content):
    seed_community()
    body = find(client, q="greenhouse")
    urls = {r["url"]: r for r in body["results"]}
    assert "/showcase/greenhouse-1" in urls
    assert not any("secret" in r["title"].lower() and r["type"] == "project" for r in body["results"])
    titles = {r["title"] for r in body["results"] if r["type"] == "thread"}
    assert titles == {"Greenhouse fan keeps resetting"}  # the withdrawn post's body never matches

    answered = find(client, q="answered", type="thread")["results"]
    assert [r["title"] for r in answered] == ["Withdrawn but answered"] and answered[0]["summary"] == ""
    assert find(client, q="secret body", type="thread")["total"] == 0
    assert find(client, q="secret draft", type="project")["total"] == 0  # private project
    assert find(client, q="withdrawn alone")["total"] == 0  # withdrawn and nobody replied: hidden

    project = urls["/showcase/greenhouse-1"]
    assert project["id"] == "greenhouse-1" and project["category"] == {"id": "esp32", "label": "esp32"}
    thread = next(r for r in body["results"] if r["type"] == "thread")
    assert thread["url"] == f"/community/{thread['id']}" and thread["category"]["label"] == "Get help"
    # Each community URL is the page route whose API serves that same item.
    for result in body["results"]:
        if result["type"] in ("project", "thread"):
            api = result["url"].replace("/showcase/", "/api/showcase/").replace("/community/", "/api/community/threads/")
            served = client.get(api)
            assert served.status_code == 200 and served.json()["title" if result["type"] == "thread" else "name"] == result["title"]


def test_recent_sort_puts_dated_results_first(client, content):
    seed_community()
    body = find(client, q="greenhouse", sort="recent")
    dated = [r for r in body["results"] if r["date"]]
    assert body["results"][: len(dated)] == dated
    assert [r["type"] for r in dated] == ["thread", "project"]  # newest activity first


def test_difficulty_filter_leaves_out_undated_community_rows(client, content):
    seed_community()
    body = find(client, q="greenhouse", difficulty="Fundamental")
    assert all(r["type"] not in ("project", "thread") for r in body["results"])


def test_community_counts_follow_the_category_filter(client, content):
    seed_community()
    body = find(client, q="greenhouse", type="thread", category="help")
    assert body["total"] == 1 and body["results"][0]["category"]["id"] == "help"
    categories = {f["id"]: f["count"] for f in body["facets"]["categories"]}
    assert categories == {"help": 1}  # the withdrawn "builds" post matches only by its hidden body
    browse = find(client, type="thread")
    assert {f["id"]: f["count"] for f in browse["facets"]["categories"]} == {"help": 1, "builds": 1}
    assert find(client, type="thread", category="builds")["total"] == 1


# --- suggestions, limits, refresh ------------------------------------------------------------


def test_suggestions_come_from_content_titles(client, content):
    suggestions = client.get("/api/search/suggest", params={"q": "subn"}).json()["suggestions"]
    assert suggestions[0] == {"type": "topic", "title": "Subnetting", "url": "/paths/network-engineer#competency-subnetting"}
    assert len(client.get("/api/search/suggest", params={"q": "c"}).json()["suggestions"]) == search.SUGGESTIONS
    assert client.get("/api/search/suggest", params={"q": ""}).json() == {"suggestions": []}


def test_suggestions_never_touch_community_data(client, content):
    seed_community()
    suggestions = client.get("/api/search/suggest", params={"q": "greenhouse"}).json()["suggestions"]
    assert all(s["type"] not in ("project", "thread") for s in suggestions)


def test_search_is_rate_limited_per_client(client, content, monkeypatch):
    monkeypatch.setattr(rate_limits.SEARCH, "per_subject", 2)
    assert client.get("/api/search", params={"q": "x"}).status_code == 200
    assert client.get("/api/search", params={"q": "x"}).status_code == 200
    blocked = client.get("/api/search", params={"q": "x"})
    assert blocked.status_code == 429 and blocked.json()["detail"] == "search_rate_limited"
    assert client.get("/api/search/suggest", params={"q": "x"}).status_code == 200  # content only, unlimited


def copy_content(target: Path) -> Path:
    """The content files search reads, copied so a test can change them."""
    for name in ("course-catalog.json", "paths.json", "worlds.json", "tutorials.json"):
        shutil.copy(CONTENT / name, target / name)
    shutil.copytree(CONTENT / "quests", target / "quests")
    for entry in json.loads((CONTENT / "course-catalog.json").read_text(encoding="utf-8"))["tracks"]:
        if not (target / entry["file"]).exists():
            shutil.copy(CONTENT / entry["file"], target / entry["file"])
    return target


def test_exam_questions_answers_and_level_solutions_are_not_indexed(client, tmp_path, monkeypatch):
    root = copy_content(tmp_path)
    network = json.loads((root / "networking.json").read_text(encoding="utf-8"))
    course = network["courses"][0]
    question = course["exam"]["questions"][0]
    question["prompt"] = "Zebraprompt?"
    next(o for o in question["options"] if o["id"] == question["answerId"])["text"] = "Zebraanswer"
    question["explanation"] = "Zebraexplanation"
    practice = next(lesson["question"] for lesson in course["lessons"] if isinstance(lesson.get("question"), dict))
    practice["prompt"] = "Zebrapractice?"
    (root / "networking.json").write_text(json.dumps(network), encoding="utf-8")
    quest_file = root / "quests" / "w1-l1.json"
    quest = json.loads(quest_file.read_text(encoding="utf-8"))
    quest["solution"]["code"] = "// zebrasolution"
    quest_file.write_text(json.dumps(quest), encoding="utf-8")
    monkeypatch.setattr(get_settings(), "content_dir", str(root))
    for word in ("zebraprompt", "zebraanswer", "zebraexplanation", "zebrapractice", "zebrasolution"):
        assert find(client, q=word)["total"] == 0, word
    assert find(client, q=normalize(course["title"]).split()[-1], type="course")["total"] >= 1


def test_the_index_rebuilds_from_content_without_touching_it(client, tmp_path, monkeypatch):
    copy_content(tmp_path)
    monkeypatch.setattr(get_settings(), "content_dir", str(tmp_path))
    assert find(client, q="xylophone")["total"] == 0

    tutorials = json.loads((tmp_path / "tutorials.json").read_text(encoding="utf-8"))
    tutorials["tutorials"].append({"id": "xylophone-buzzer", "title": "Xylophone with a piezo buzzer", "summary": "Play notes."})
    (tmp_path / "tutorials.json").write_text(json.dumps(tutorials), encoding="utf-8")
    before = {p.name: p.read_bytes() for p in tmp_path.iterdir() if p.is_file()}
    assert find(client, q="xylophone")["total"] == 0  # still the old index
    clear_cache()
    found = find(client, q="xylophone")["results"]
    assert [r["url"] for r in found] == ["/tutorials/xylophone-buzzer"]
    assert {p.name: p.read_bytes() for p in tmp_path.iterdir() if p.is_file()} == before
