"""Server-graded, immutable self-study certificates for all authored course paths."""

import hashlib
from datetime import timezone
from functools import lru_cache
from urllib.parse import urlsplit
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from app.core.config import get_settings
from app.db.models import CourseCertificate, new_id, utcnow
from app.domain.errors import Conflict, InvalidInput, NotFound
from app.services import audit, rate_limits
from app.services.catalog import catalog_courses, grade_exam, valid_exam
from app.services.certificate_pdf import build_certificate, certificate_name

@lru_cache(maxsize=4)
def certificate_courses(content_path: str) -> dict:
    """Every catalogue course whose exam can be graded (see ``catalog.valid_exam``)."""
    return {course_id: course for course_id, course in catalog_courses(content_path).items() if valid_exam(course.get("exam"))}


def public_record(record) -> dict:
    issued = record.issued_at
    if issued.tzinfo is None:
        issued = issued.replace(tzinfo=timezone.utc)
    return {"id": record.id, "learner_name": record.learner_name, "course_id": record.course_id,
            "course_version": record.course_version, "course_title": record.course_title,
            "course_path": record.course_path, "percent": record.percent,
            "issued_at": issued.isoformat(), "verification_url": record.verification_url,
            "pdf_sha256": record.pdf_sha256, "assessment": "unproctored-self-study", "status": "issued"}


def mine(db, player, course_id=None) -> dict:
    query = select(CourseCertificate).where(CourseCertificate.player_id == player.id)
    if course_id:
        query = query.where(CourseCertificate.course_id == course_id)
    return {"certificates": [public_record(record) for record in db.scalars(query.order_by(CourseCertificate.issued_at.desc()))]}


def verified_record(db, code: str):
    try:
        if str(UUID(code)) != code:
            raise ValueError()
    except ValueError:
        raise NotFound("Certificate not found") from None
    record = db.get(CourseCertificate, code)
    if record is None:
        raise NotFound("Certificate not found")
    return record


def issue(db, player, body):
    # Each attempt is graded on the server, so attempts are rate limited across workers.
    rate_limits.CERTIFICATES.spend(db, player.id)
    course = certificate_courses(str(get_settings().content_path)).get(body.course_id)
    if course is None:
        raise NotFound("Course not found")
    if course["version"] != body.course_version:
        raise Conflict("The course has changed. Reload and complete its current exam.")
    percent = grade_exam(course, body.answers)
    if percent < 80:
        raise InvalidInput("Pass the course exam with at least 80% before issuing a certificate.")
    name = certificate_name(body.learner_name)
    query = select(CourseCertificate).where(CourseCertificate.player_id == player.id,
        CourseCertificate.course_id == course["id"], CourseCertificate.course_version == course["version"])
    existing = db.scalar(query)
    if existing:
        return public_record(existing)
    origin = get_settings().public_app_url.rstrip("/")
    parsed = urlsplit(origin)
    if (len(origin) > 180 or parsed.scheme not in ("http", "https") or not parsed.hostname
            or parsed.username or parsed.password or parsed.query or parsed.fragment or parsed.path
            or any(char.isspace() for char in origin)):
        raise InvalidInput("Certificate issuer URL is not configured correctly.")
    code = new_id()
    record = CourseCertificate(id=code, player_id=player.id, course_id=course["id"],
        course_version=course["version"], course_title=course["title"], course_path=course["path"],
        learner_name=name, percent=percent, issued_at=utcnow(), verification_url=f"{origin}/certificates/{code}")
    record.pdf = build_certificate(record)
    record.pdf_sha256 = hashlib.sha256(record.pdf).hexdigest()
    db.add(record)
    audit.record(db, "certificate.issued", actor_id=player.id, target_type="certificate", target_id=code,
                 detail={"course_id": course["id"], "course_version": course["version"], "percent": percent})
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        existing = db.scalar(query)
        if existing:
            return public_record(existing)
        raise
    return public_record(record)
