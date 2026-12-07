"""Compose the public API in one place; feature routes own their paths."""

from fastapi import APIRouter

from app.api.routes import (
    assistant,
    auth,
    boards,
    community,
    courses,
    course_progress,
    certificates,
    exports,
    health,
    leaderboard,
    paths,
    players,
    progress,
    projects,
    quests,
    search,
    showcase,
    tutorials,
)

api_router = APIRouter(prefix="/api")
for router in (
    assistant.router,
    health.router,
    boards.router,
    tutorials.router,
    courses.router,
    course_progress.router,
    paths.router,
    paths.competencies_router,
    search.router,
    certificates.router,
    community.router,
    players.router,
    auth.router,
    quests.router,
    progress.router,
    projects.router,
    showcase.router,
    exports.router,
    leaderboard.router,
):
    api_router.include_router(router)
