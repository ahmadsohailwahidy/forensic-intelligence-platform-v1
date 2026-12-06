from collections import Counter
import csv
from io import StringIO
from statistics import mean
from typing import Annotated

from fastapi import APIRouter, Query
from fastapi.responses import Response
from pydantic import BaseModel, StringConstraints
from sqlalchemy import func, select

from .audit import record
from .auth import Admin, CurrentUser, Reporter
from .database import Database, iso, now
from .experiments import Mode, run_view
from .models import Audit, Evidence, LabSettings, Review, Run
from .vision import MODEL


router = APIRouter()

LIMITATIONS = {
    "live": "Client-reported browser measurements depend on the camera, device, lighting, and browser. Detection rate describes sampled frames. Audio, names, images, and face geometry are excluded from the record.",
    "offline": "Video measurements describe up to 24 uniformly sampled frame indices. File timing uses container metadata. Synthetic inputs and detector outputs do not establish population accuracy.",
    "synthetic": "This simulation uses four hand-authored features per specimen. Agreement refers only to the fixed teaching scenarios.",
}

METRICS = {
    "live": ("duration_s", "samples", "sampling_fps", "jitter_ms", "brightness", "sharpness", "inference_ms"),
    "offline": ("duration_s", "samples", "source_fps", "processing_ms", "brightness", "sharpness", "inference_ms"),
    "synthetic": (),
}


class SettingsInput(BaseModel):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=80)]
    description: Annotated[str, StringConstraints(strip_whitespace=True, max_length=250)] = ""


@router.get("/dashboard")
def dashboard(_: CurrentUser, db: Database):
    counts = dict(db.execute(select(Run.mode, func.count()).group_by(Run.mode)).all())
    recent = db.scalars(select(Run).order_by(Run.created_at.desc(), Run.id.desc()).limit(6)).all()
    evidence, verified = db.execute(select(
        func.count(Evidence.id),
        func.count(Evidence.id).filter(Evidence.integrity == "verified"),
    )).one()
    return {
        "counts": {mode: counts.get(mode, 0) for mode in ("live", "offline", "synthetic")},
        "evidence": evidence, "verified": verified,
        "reviews": db.scalar(select(func.count()).select_from(Review)),
        "recent": [run_view(run) for run in recent],
    }


@router.get("/admin/audit")
def audit(
    _: Admin, db: Database, action: Annotated[str | None, Query(max_length=40)] = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 25, offset: Annotated[int, Query(ge=0)] = 0,
):
    statement = select(Audit).order_by(Audit.created_at.desc(), Audit.id.desc())
    if action:
        statement = statement.where(Audit.action == action)
    rows = db.scalars(statement.offset(offset).limit(limit + 1)).all()
    return {
        "items": [
            {"id": row.id, "action": row.action, "actor": row.actor, "target": row.target,
             "detail": row.detail, "created_at": iso(row.created_at)}
            for row in rows[:limit]
        ],
        "has_more": len(rows) > limit,
    }


def lab_view(settings: LabSettings):
    return {"name": settings.name, "description": settings.description}


@router.get("/lab")
def lab(_: CurrentUser, db: Database):
    settings = db.get(LabSettings, 1)
    return {**lab_view(settings), "offline_model": MODEL.is_file(), "database": db.bind.dialect.name}


@router.put("/admin/settings")
def update_lab(payload: SettingsInput, admin: Admin, db: Database):
    settings = db.get(LabSettings, 1)
    settings.name = payload.name
    settings.description = payload.description
    record(db, "lab.updated", admin, "workspace", payload.name)
    db.commit()
    return lab_view(settings)


def summarize(db: Database, mode: Mode):
    runs = list(db.scalars(select(Run).where(Run.mode == mode).order_by(Run.created_at.desc(), Run.id.desc())))
    complete = [run for run in runs if run.status == "completed"]
    statuses = Counter(run.status for run in runs)
    notes = db.execute(select(Review.run_id, func.count()).join(Run, Run.id == Review.run_id)
                       .where(Run.mode == mode).group_by(Review.run_id)).all()
    counts = dict(notes)
    metrics = {}
    for key in METRICS[mode]:
        values = [run.result[key] for run in complete if run.result.get(key) is not None]
        if values:
            metrics[key] = {"mean": round(mean(values), 3), "runs": len(values)}
    return {
        "mode": mode, "kind": "simulation" if mode == "synthetic" else "measurement",
        "generated_at": iso(now()), "total": len(runs), "statuses": dict(statuses), "metrics": metrics,
        "outcomes": dict(Counter(run.result["outcome"] for run in runs)) if mode == "synthetic" else {},
        "reviews": sum(counts.values()), "limitations": LIMITATIONS[mode],
        "rows": [{**run_view(run), "review_count": counts.get(run.id, 0)} for run in runs],
    }


@router.get("/reports/{mode}")
def report(mode: Mode, _: Reporter, db: Database):
    return summarize(db, mode)


def csv_cell(value):
    if isinstance(value, str) and value.lstrip().startswith(("=", "+", "-", "@")):
        return "'" + value
    return value


@router.get("/reports/{mode}/csv")
def export_csv(mode: Mode, user: Reporter, db: Database):
    report_data = summarize(db, mode)
    output = StringIO(newline="")
    writer = csv.writer(output)
    metrics = METRICS[mode] if mode != "synthetic" else ("expected", "outcome", "agreed", "distance")
    fields = ("id", "title", "source", "status", "actor_name", "created_at", "review_count")
    writer.writerow(("mode", "kind", *fields, *metrics, "limitations"))
    for row in report_data["rows"]:
        values = [row.get(field) for field in fields] + [row["result"].get(key) for key in metrics]
        writer.writerow([mode, report_data["kind"], *(csv_cell(value) for value in values), report_data["limitations"]])
    record(db, "report.exported", user, mode, "CSV")
    db.commit()
    return Response(output.getvalue(), media_type="text/csv", headers={
        "Content-Disposition": f'attachment; filename="forensight-{mode}-report.csv"',
    })
