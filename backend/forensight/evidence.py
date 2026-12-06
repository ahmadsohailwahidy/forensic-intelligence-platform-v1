import os
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, File, Form, HTTPException, Query, Request, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy import select

from .audit import record
from .auth import CurrentUser, Operator
from .database import Database, iso, now
from .models import Evidence, uuid
from .vision import MediaError, file_digest, spool, validate_decodable


router = APIRouter()


def evidence_view(item: Evidence):
    return {
        "id": item.id, "title": item.title, "filename": item.filename, "provenance": item.provenance,
        "media_type": item.media_type, "size": item.size, "sha256": item.sha256,
        "integrity": item.integrity, "last_verified_at": iso(item.last_verified_at) if item.last_verified_at else None,
        "actor_name": item.actor_name, "created_at": iso(item.created_at),
    }


def lookup(evidence_id: UUID, db: Database, lock: bool = False) -> Evidence:
    statement = select(Evidence).where(Evidence.id == str(evidence_id))
    if lock:
        statement = statement.with_for_update()
    item = db.scalar(statement)
    if item is None:
        raise HTTPException(404, "Evidence record not found.")
    return item


@router.get("/evidence")
def list_evidence(
    _: CurrentUser, db: Database, limit: Annotated[int, Query(ge=1, le=200)] = 25,
    offset: Annotated[int, Query(ge=0)] = 0,
):
    rows = db.scalars(select(Evidence).order_by(Evidence.created_at.desc(), Evidence.id.desc()).offset(offset).limit(limit + 1)).all()
    return {"items": [evidence_view(item) for item in rows[:limit]], "has_more": len(rows) > limit}


@router.post("/evidence", status_code=201)
def register(
    user: Operator, db: Database, request: Request, file: Annotated[UploadFile, File()],
    title: Annotated[str, Form(min_length=2, max_length=120)],
    provenance: Annotated[str, Form(min_length=5, max_length=400)],
    synthetic: Annotated[bool, Form()],
):
    if not synthetic:
        raise HTTPException(422, "Confirm that this is fully synthetic evidence.")
    if len(title.strip()) < 2 or len(provenance.strip()) < 5:
        raise HTTPException(422, "Enter a title and describe where the synthetic file came from.")
    directory = request.app.state.config.data_dir
    target_dir = directory / "evidence"
    target_dir.mkdir(mode=0o700, parents=True, exist_ok=True)
    try:
        with spool(file.file, file.filename or "", directory / "temporary") as media:
            validate_decodable(media)
            item = Evidence(
                id=uuid(), title=title.strip(), filename=media.filename, provenance=provenance.strip(),
                media_type=media.media_type, size=media.size, sha256=media.digest,
                actor_id=user.id, actor_name=user.name,
            )
            stored = target_dir / item.id
            os.replace(media.path, stored)
            try:
                db.add(item)
                record(db, "evidence.registered", user, item.id, item.title)
                db.commit()
            except Exception:
                stored.unlink(missing_ok=True)
                raise
    except MediaError as error:
        record(db, "evidence.rejected", user, detail=str(error))
        db.commit()
        raise HTTPException(error.code, str(error)) from error
    return evidence_view(item)


@router.get("/evidence/{evidence_id}")
def detail(evidence_id: UUID, _: CurrentUser, db: Database):
    return evidence_view(lookup(evidence_id, db))


@router.post("/evidence/{evidence_id}/verify")
def verify(evidence_id: UUID, user: CurrentUser, db: Database, request: Request):
    item = lookup(evidence_id, db, lock=True)
    path = request.app.state.config.data_dir / "evidence" / item.id
    try:
        observed = file_digest(path)
    except FileNotFoundError:
        observed = None
    except OSError as error:
        raise HTTPException(503, "The evidence storage could not be read.") from error
    item.integrity = "missing" if observed is None else "verified" if observed == item.sha256 else "mismatch"
    item.last_verified_at = now()
    record(db, "evidence.verified", user, item.id, item.integrity)
    db.commit()
    return {"evidence": evidence_view(item), "observed_sha256": observed}


@router.get("/evidence/{evidence_id}/download")
def download(evidence_id: UUID, user: CurrentUser, db: Database, request: Request):
    item = lookup(evidence_id, db)
    path = request.app.state.config.data_dir / "evidence" / item.id
    try:
        if file_digest(path) != item.sha256:
            raise HTTPException(409, "Evidence integrity verification failed.")
    except FileNotFoundError as error:
        raise HTTPException(404, "The registered evidence file is missing.") from error
    record(db, "evidence.downloaded", user, item.id, item.filename)
    db.commit()
    return FileResponse(path, filename=item.filename, media_type=item.media_type, headers={"X-Evidence-SHA256": item.sha256})
