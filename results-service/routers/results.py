import json
import uuid
from typing import List

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response
from sqlalchemy.orm import Session

from shared.database import get_db
from shared.models import AnalysisJob, AnalysisResult, JobStatus
from shared.schemas import JobRead, ResultRead

router = APIRouter()


@router.get("/jobs/{job_id}", response_model=JobRead)
def get_job_status(job_id: uuid.UUID, db: Session = Depends(get_db)):
    job = db.get(AnalysisJob, job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    return job


@router.get("/jobs/{job_id}/results", response_model=List[ResultRead])
def get_job_results(job_id: uuid.UUID, db: Session = Depends(get_db)):
    job = db.get(AnalysisJob, job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    if job.status != JobStatus.COMPLETED:
        raise HTTPException(
            status_code=409,
            detail=f"Job status is '{job.status}', results only available when 'completed'",
        )
    return db.query(AnalysisResult).filter(AnalysisResult.job_id == job_id).all()


@router.get("/jobs/{job_id}/results/{result_id}/export")
def export_result(
    job_id: uuid.UUID,
    result_id: uuid.UUID,
    format: str = "json",
    db: Session = Depends(get_db),
):
    result = db.get(AnalysisResult, result_id)
    if not result or result.job_id != job_id:
        raise HTTPException(status_code=404, detail="Result not found")

    if format == "json":
        return Response(
            content=json.dumps(result.result_data, indent=2),
            media_type="application/json",
            headers={"Content-Disposition": f'attachment; filename="result_{result_id}.json"'},
        )

    if format == "svg":
        svg_content = result.result_data.get("svg")
        if not svg_content:
            raise HTTPException(status_code=422, detail="No SVG available for this result type")
        return Response(
            content=svg_content,
            media_type="image/svg+xml",
            headers={"Content-Disposition": f'attachment; filename="process_map_{result_id}.svg"'},
        )

    raise HTTPException(
        status_code=400,
        detail=f"Unsupported export format '{format}'. Use 'json' or 'svg'",
    )


@router.get("/logs/{log_id}/jobs", response_model=List[JobRead])
def get_log_jobs(log_id: uuid.UUID, db: Session = Depends(get_db)):
    return (
        db.query(AnalysisJob)
        .filter(AnalysisJob.event_log_id == log_id)
        .order_by(AnalysisJob.created_at.desc())
        .all()
    )
