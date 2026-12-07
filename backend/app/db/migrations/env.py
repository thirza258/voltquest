"""Alembic environment: runs against the application's engine (or a connection passed in)."""

from alembic import context

from app.db.base import Base
from app.db import models  # noqa: F401  (registers every table on Base.metadata)

config = context.config
target_metadata = Base.metadata


def run(connection) -> None:
    context.configure(
        connection=connection,
        target_metadata=target_metadata,
        render_as_batch=connection.dialect.name == "sqlite",  # SQLite alters tables by copying them
        compare_type=True,
    )
    with context.begin_transaction():
        context.run_migrations()


connection = config.attributes.get("connection")
if connection is not None:
    run(connection)
else:
    from app.db.session import engine

    with engine.connect() as conn:
        run(conn)
        conn.commit()
