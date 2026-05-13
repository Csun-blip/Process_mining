import os
import uuid
from typing import List, Optional

from celery import Celery
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from shared.database import get_db
from shared.models import AnalysisJob, AnalysisType, EventLog, EventLogStatus, JobStatus
from shared.schemas import JobCreate, JobRead

router = APIRouter()

celery_app = Celery(
    "analysis",
    broker=os.environ["CELERY_BROKER_URL"],
    backend=os.environ["CELERY_RESULT_BACKEND"],
)

TASK_MAP = {
    AnalysisType.ALPHA_MINER:     "tasks.discovery.run_alpha_miner",
    AnalysisType.HEURISTIC_MINER: "tasks.discovery.run_heuristic_miner",
    AnalysisType.INDUCTIVE_MINER: "tasks.discovery.run_inductive_miner",
    AnalysisType.CONFORMANCE:     "tasks.conformance.run_conformance_check",
    AnalysisType.PERFORMANCE:     "tasks.performance.run_performance_analysis",
    AnalysisType.PROCESS_MAP:     "tasks.process_map.run_process_map",
}


@router.post("/", response_model=JobRead, status_code=status.HTTP_201_CREATED)
def create_job(payload: JobCreate, db: Session = Depends(get_db)):
    event_log = db.get(EventLog, payload.event_log_id)
    if not event_log:
        raise HTTPException(status_code=404, detail="Event log not found")
    if event_log.status != EventLogStatus.READY:
        raise HTTPException(
            status_code=409,
            detail=f"Event log status is '{event_log.status}', must be 'ready'",
        )

    task_name = TASK_MAP.get(payload.analysis_type)
    if not task_name:
        raise HTTPException(status_code=400, detail="Unknown analysis type")

    job = AnalysisJob(
        event_log_id=payload.event_log_id,
        analysis_type=payload.analysis_type,
        parameters=payload.parameters,
        status=JobStatus.PENDING,
    )
    db.add(job)
    db.commit()
    db.refresh(job)

    celery_result = celery_app.send_task(task_name, kwargs={"job_id": str(job.id)})
    job.celery_task_id = celery_result.id
    db.commit()
    db.refresh(job)
    return job


@router.get("/", response_model=List[JobRead])
def list_jobs(
    event_log_id: Optional[uuid.UUID] = None,
    skip: int = 0,
    limit: int = 50,
    db: Session = Depends(get_db),
):
    q = db.query(AnalysisJob)
    if event_log_id:
        q = q.filter(AnalysisJob.event_log_id == event_log_id)
    return q.order_by(AnalysisJob.created_at.desc()).offset(skip).limit(limit).all()


@router.get("/{job_id}", response_model=JobRead)
def get_job(job_id: uuid.UUID, db: Session = Depends(get_db)):
    job = db.get(AnalysisJob, job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    return job


@router.delete("/{job_id}", status_code=status.HTTP_204_NO_CONTENT)
def cancel_job(job_id: uuid.UUID, db: Session = Depends(get_db)):
    job = db.get(AnalysisJob, job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    if job.status in (JobStatus.COMPLETED, JobStatus.FAILED):
        raise HTTPException(status_code=409, detail="Job already finished")
    if job.celery_task_id:
        celery_app.control.revoke(job.celery_task_id, terminate=True)
    db.delete(job)
    db.commit()
