"""Rate limits shared by every API worker through the database (PRD §3.5, §8.1).

Callers spend a budget before changing anything: counting commits the session.

Fixed windows: each ``(key, window_start)`` row counts requests in one window. A burst at a window
boundary can reach twice the limit; the limits are sized for that. Rows older than a day are pruned
opportunistically. Counting commits on its own, before the action, so a refused or failed action
still uses its slot.
"""

from __future__ import annotations

import random
import time

from sqlalchemy import delete, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.db.models import RateLimitBucket
from app.domain.errors import TooManyRequests


def _now() -> int:
    return int(time.time())


def count_hit(db: Session, key: str, window_seconds: int) -> int:
    """Add one to ``key``'s current window and return the window's total."""
    window_start = _now() // window_seconds * window_seconds
    for _attempt in range(3):
        updated = db.execute(update(RateLimitBucket)
                             .where(RateLimitBucket.key == key, RateLimitBucket.window_start == window_start)
                             .values(count=RateLimitBucket.count + 1)).rowcount
        if updated:
            break
        db.add(RateLimitBucket(key=key, window_start=window_start, count=1))
        try:
            db.flush()
            break
        except IntegrityError:  # another worker created the row first: count into it instead
            db.rollback()
    total = db.scalar(select(RateLimitBucket.count).where(RateLimitBucket.key == key, RateLimitBucket.window_start == window_start))
    if random.random() < 0.01:
        db.execute(delete(RateLimitBucket).where(RateLimitBucket.window_start < _now() - 86400))
    db.commit()
    return int(total or 0)


class SharedBudget:
    """``per_subject`` requests per subject and ``overall`` in total, per ``window_seconds``."""

    def __init__(self, scope: str, *, per_subject: int, overall: int, window_seconds: int, error: str = "rate_limited") -> None:
        self.scope = scope
        self.per_subject = per_subject
        self.overall = overall
        self.window_seconds = window_seconds
        self.error = error

    def spend(self, db: Session, subject: str) -> None:
        subject_count = count_hit(db, f"{self.scope}:s:{subject}", self.window_seconds)
        overall_count = count_hit(db, f"{self.scope}:all", self.window_seconds)
        if subject_count > self.per_subject or overall_count > self.overall:
            raise TooManyRequests(self.error)


# The budgets in use. Per-subject keys are player ids, usernames or hashed client addresses.
# Sign-in and guest creation have no overall cap: one would let anyone lock every learner out by
# spending it. Per-address budgets are generous because a classroom behind one NAT address shares them.
NO_OVERALL_CAP = 10**9
LOGIN = SharedBudget("login", per_subject=10, overall=NO_OVERALL_CAP, window_seconds=900, error="login_rate_limited")
LOGIN_CLIENT = SharedBudget("login-client", per_subject=100, overall=NO_OVERALL_CAP, window_seconds=900, error="login_rate_limited")
GUEST_CREATION = SharedBudget("guest", per_subject=200, overall=NO_OVERALL_CAP, window_seconds=3600, error="guest_rate_limited")
CLAIM = SharedBudget("claim", per_subject=10, overall=600, window_seconds=900, error="claim_rate_limited")
CERTIFICATES = SharedBudget("certificate", per_subject=20, overall=2000, window_seconds=600, error="certificate_rate_limited")
SEARCH = SharedBudget("search", per_subject=120, overall=NO_OVERALL_CAP, window_seconds=60, error="search_rate_limited")
