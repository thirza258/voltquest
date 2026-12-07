#!/usr/bin/env bash
# PostgreSQL checks for migrations, shared rate limits and backups (backend/scripts/verify_postgres.py).
# Starts a throwaway postgres:16-alpine container on a free local port and removes it afterwards.
set -euo pipefail
cd "$(dirname "$0")/.."
name="vq-postgres-check-$$"
port="${VQ_PG_PORT:-55432}"
docker run -d --rm --name "$name" -e POSTGRES_USER=vq -e POSTGRES_PASSWORD=vq-check -e POSTGRES_DB=vq \
  -p "127.0.0.1:${port}:5432" postgres:16-alpine >/dev/null
trap 'docker rm -f "$name" >/dev/null 2>&1 || true' EXIT
python="backend/.venv/bin/python"; [ -x "$python" ] || python=python3
cd backend && "../$python" scripts/verify_postgres.py "postgresql+psycopg://vq:vq-check@127.0.0.1:${port}" 2>&1 | grep -v '^INFO'
