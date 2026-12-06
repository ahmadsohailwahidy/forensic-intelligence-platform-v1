from datetime import datetime, timezone
from typing import Annotated

from fastapi import Depends, Request
from sqlalchemy import create_engine, event
from sqlalchemy.orm import Session, sessionmaker


def now() -> datetime:
    return datetime.now(timezone.utc)


def iso(value: datetime) -> str:
    return (value if value.tzinfo else value.replace(tzinfo=timezone.utc)).isoformat()


def engine_for(url: str):
    if not url.startswith("sqlite"):
        return create_engine(url, pool_pre_ping=True)

    engine = create_engine(url, connect_args={"check_same_thread": False, "timeout": 15})

    @event.listens_for(engine, "connect")
    def sqlite_settings(connection, _):
        connection.execute("PRAGMA foreign_keys=ON")
        connection.execute("PRAGMA journal_mode=WAL")

    return engine


def database(request: Request):
    with request.app.state.sessions() as session:
        yield session


Database = Annotated[Session, Depends(database)]


def sessions_for(engine):
    return sessionmaker(engine, expire_on_commit=False)
