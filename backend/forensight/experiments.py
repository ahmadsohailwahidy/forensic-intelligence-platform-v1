from dataclasses import asdict
import logging
from pathlib import Path
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, File, Form, HTTPException, Query, Request, UploadFile
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from .audit import record
from .auth import Analyst, CurrentUser, Operator
from .config import ASSETS
from .database import Database, iso
from .fixtures import SAMPLES, SCENARIOS, THRESHOLDS, simulate
from .models import Evidence, Review, Run, User
from .vision import Media, MediaError, analyze, file_digest, identify, spool


router = APIRouter()
logger = logging.getLogger(__name__)
Mode = Literal["live", "offline", "synthetic"]
Finite = Annotated[float, Field(ge=0, allow_inf_nan=False)]


class LiveResult(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: UUID
    source: Literal["webcam", "sample-feed"]
    reason: Literal["operator_stop", "device_disconnected", "navigation", "session_limit", "setup_error", "processing_error"]
    width: Annotated[int, Field(ge=0, le=8192)] = 0
    height: Annotated[int, Field(ge=0, le=8192)] = 0
    duration_s: Annotated[float, Field(ge=0, le=605, allow_inf_nan=False)]
    samples: Annotated[int, Field(ge=0, le=9000)]
    detection_frames: Annotated[int, Field(ge=0, le=9000)]
    max_faces: Annotated[int, Field(ge=0, le=100)]
    brightness: Annotated[float, Field(ge=0, le=255, allow_inf_nan=False)] | None
    sharpness: Finite | None
    inference_ms: Finite | None
    sampling_fps: Finite | None
    jitter_ms: Finite | None

    @model_validator(mode="after")
    def consistency(self):
        if self.detection_frames > self.samples or bool(self.max_faces) != bool(self.detection_frames):
            raise ValueError("The detection counts are inconsistent.")
        metrics = (self.brightness, self.sharpness, self.inference_ms, self.sampling_fps)
        if self.samples == 0 and any(metric is not None for metric in (*metrics, self.jitter_ms)):
            raise ValueError("An empty session cannot contain measurements.")
        if self.samples > 0 and (not self.width or not self.height or any(metric is None for metric in metrics)):
            raise ValueError("Samples require dimensions and quality measurements.")
        return self


class Note(BaseModel):
    note: Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=2000)]


def review_view(review: Review):
    return {
        "id": review.id, "actor_name": review.actor_name,
        "note": review.note, "created_at": iso(review.created_at),
    }


def run_view(run: Run, reviews: list[Review] | None = None):
    result = {
        "id": run.id, "mode": run.mode, "title": run.title, "source": run.source, "status": run.status,
        "kind": "simulation" if run.mode == "synthetic" else "measurement",
        "actor_name": run.actor_name, "created_at": iso(run.created_at), "result": run.result,
    }
    if reviews is not None:
        result["reviews"] = [review_view(review) for review in reviews]
    return result


def save_run(db: Database, actor: User, mode: Mode, title: str, source: str, status: str, result: dict, run_id: str | None = None):
    run = Run(mode=mode, title=title, source=source, status=status, result=result, actor_id=actor.id, actor_name=actor.name)
    if run_id:
        run.id = run_id
    db.add(run)
    db.flush()
    record(db, f"{mode}.{status}", actor, run.id, title)
    db.commit()
    return run


@router.post("/live", status_code=201)
def save_live(payload: LiveResult, actor: Operator, db: Database):
    run_id = str(payload.id)
    result = payload.model_dump(exclude={"id", "source"})
    result["detector"] = "MediaPipe BlazeFace short-range v1"
    status = {
        "device_disconnected": "interrupted", "navigation": "interrupted",
        "setup_error": "failed", "processing_error": "failed",
    }.get(payload.reason, "completed")
    try:
        run = save_run(
            db, actor, "live", "Webcam session" if payload.source == "webcam" else "Sample feed session",
            payload.source, status, result, run_id,
        )
    except IntegrityError as error:
        db.rollback()
        run = db.get(Run, run_id)
        if run is None or run.actor_id != actor.id or run.mode != "live" or run.result != result or run.source != payload.source:
            raise HTTPException(409, "This session identifier is already in use.") from error
    return run_view(run)


@router.get("/samples")
def samples(_: CurrentUser):
    return list(SAMPLES.values())


def sample_media(path: Path, filename: str) -> Media:
    return Media(path, filename, identify(path), path.stat().st_size, file_digest(path))


def measure_or_error(db: Database, actor: User, media: Media, source: str) -> Run:
    result = analyze(media)
    return save_run(db, actor, "offline", media.filename, source, "completed", result)


def offline_error(db: Database, actor: User, filename: str, source: str, error: Exception):
    if isinstance(error, MediaError):
        message, code = str(error), error.code
    else:
        logger.exception("Offline analysis failed")
        message, code = "The processing engine could not finish the file.", 500
    run = save_run(db, actor, "offline", filename[:150], source, "failed", {"error": message})
    raise HTTPException(code, {"message": message, "run_id": run.id})


@router.post("/offline", status_code=201)
def offline_upload(
    actor: Operator, db: Database, request: Request, file: Annotated[UploadFile, File()], synthetic: Annotated[bool, Form()],
):
    if not synthetic:
        raise HTTPException(422, "Confirm that the file is fully synthetic before analysis.")
    filename = file.filename or "Unnamed file"
    try:
        with spool(file.file, filename, request.app.state.config.data_dir / "temporary") as media:
            return run_view(measure_or_error(db, actor, media, "upload"))
    except (MediaError, OSError, ValueError, RuntimeError) as error:
        offline_error(db, actor, filename.replace("\\", "/").rsplit("/", 1)[-1], "upload", error)


@router.post("/offline/samples/{sample_id}", status_code=201)
def offline_sample(sample_id: str, actor: Operator, db: Database):
    sample = SAMPLES.get(sample_id)
    if not sample:
        raise HTTPException(404, "Synthetic sample not found.")
    filename = sample["file"]
    try:
        return run_view(measure_or_error(db, actor, sample_media(ASSETS / "samples" / filename, filename), "sample"))
    except (MediaError, OSError, ValueError, RuntimeError) as error:
        offline_error(db, actor, filename, "sample", error)


@router.post("/offline/evidence/{evidence_id}", status_code=201)
def offline_evidence(evidence_id: UUID, actor: Operator, db: Database, request: Request):
    evidence = db.get(Evidence, str(evidence_id))
    if not evidence:
        raise HTTPException(404, "Evidence record not found.")
    stored = request.app.state.config.data_dir / "evidence" / evidence.id
    try:
        if not stored.is_file():
            raise MediaError("The registered evidence file is missing.", 409)
        with stored.open("rb") as source, spool(source, evidence.filename, request.app.state.config.data_dir / "temporary") as media:
            if media.digest != evidence.sha256:
                raise MediaError("Evidence integrity verification failed.", 409)
            return run_view(measure_or_error(db, actor, media, "evidence"))
    except (MediaError, OSError, ValueError, RuntimeError) as error:
        offline_error(db, actor, evidence.filename, "evidence", error)


@router.get("/scenarios")
def scenarios(_: CurrentUser):
    return {"scenarios": [asdict(case) for case in SCENARIOS.values()], "thresholds": THRESHOLDS}


@router.post("/scenarios/{scenario_id}/run", status_code=201)
def synthetic_run(scenario_id: str, actor: Operator, db: Database):
    scenario = SCENARIOS.get(scenario_id)
    if not scenario:
        raise HTTPException(404, "Synthetic scenario not found.")
    result = simulate(scenario)
    status = "failed" if result["outcome"] == "Processing Error" else "completed"
    return run_view(save_run(db, actor, "synthetic", scenario.name, "fixture", status, result))


@router.get("/runs")
def runs(
    _: CurrentUser, db: Database, mode: Mode | None = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 25, offset: Annotated[int, Query(ge=0)] = 0,
):
    statement = select(Run).order_by(Run.created_at.desc(), Run.id.desc())
    if mode:
        statement = statement.where(Run.mode == mode)
    rows = db.scalars(statement.offset(offset).limit(limit + 1)).all()
    return {"items": [run_view(row) for row in rows[:limit]], "has_more": len(rows) > limit}


def find_run(db: Database, run_id: UUID) -> Run:
    run = db.get(Run, str(run_id))
    if run is None:
        raise HTTPException(404, "Experiment not found.")
    return run


@router.get("/runs/{run_id}")
def run_detail(run_id: UUID, _: CurrentUser, db: Database):
    run = find_run(db, run_id)
    reviews = db.scalars(select(Review).where(Review.run_id == run.id).order_by(Review.created_at, Review.id)).all()
    return run_view(run, list(reviews))


@router.post("/runs/{run_id}/reviews", status_code=201)
def review(run_id: UUID, payload: Note, actor: Analyst, db: Database):
    run = find_run(db, run_id)
    note = Review(run_id=run.id, note=payload.note, actor_id=actor.id, actor_name=actor.name)
    db.add(note)
    record(db, "review.added", actor, run.id, run.title)
    db.commit()
    return review_view(note)
