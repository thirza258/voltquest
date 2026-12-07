"""Pure text rules for global search (CONTRACTS §36): normalisation, query terms, LIKE patterns, scoring.

No I/O. ``services/search.py`` applies these to catalogue content and to database rows.
"""

from __future__ import annotations

import re
import unicodedata

MAX_QUERY_CHARS = 200
MAX_TERMS = 8
MAX_TERM_CHARS = 40
#: Words with trailing ``+``/``#`` stay whole, so "c++" and "c#" are searchable.
_TOKEN = re.compile(r"[a-z0-9]+[+#]*")


def normalize(text) -> str:
    """Lowercase words separated by single spaces, accents removed: ``"Café — ESP32-S3"`` → ``"cafe esp32 s3"``."""
    if not isinstance(text, str):
        return ""
    folded = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode("ascii").casefold()
    return " ".join(_TOKEN.findall(folded))


def query_terms(query: str) -> list[str]:
    """The distinct words of a query, in order, at most ``MAX_TERMS`` of at most ``MAX_TERM_CHARS`` each."""
    terms: list[str] = []
    for word in normalize((query or "")[:MAX_QUERY_CHARS]).split():
        word = word[:MAX_TERM_CHARS]
        if word not in terms:
            terms.append(word)
        if len(terms) == MAX_TERMS:
            break
    return terms


def like_pattern(term: str) -> str:
    """``%term%`` for ``LIKE ... ESCAPE '\\'``: the user's ``%``, ``_`` and ``\\`` match only themselves."""
    escaped = term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{escaped}%"


def _starts_word(field: str, term: str) -> bool:
    """``term`` begins some word of the normalised ``field`` ("subnet" finds "subnetting", not "rapid" for "pid")."""
    return f" {term}" in f" {field}"


def score(title: str, keywords: str, body: str, terms: list[str]) -> int | None:
    """Relevance of one document whose fields are already ``normalize``d; None unless every term occurs.

    A term occurs when it begins a word. Per term: a whole title word 12, the start of a title word 9,
    the start of a keyword 4, the start of a body word 1. The whole query as a phrase in the title adds
    15, at the start of the title 5 more. An empty query scores 0 for every document.
    """
    if not terms:
        return 0
    title_words = title.split()
    total = 0
    for term in terms:
        if term in title_words:
            total += 12
        elif _starts_word(title, term):
            total += 9
        elif _starts_word(keywords, term):
            total += 4
        elif _starts_word(body, term):
            total += 1
        else:
            return None
    phrase = " ".join(terms)
    if len(terms) > 1 and _starts_word(title, phrase):
        total += 15
    if title.startswith(phrase):
        total += 5
    return total
