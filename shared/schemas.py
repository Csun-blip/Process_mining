from __future__ import annotations
from uuid import UUID
from datetime import datetime
from typing import Any, Optional
from pydantic import BaseModel, ConfigDict
from shared.models import EventLogStatus, JobStatus, AnalysisType


# ── EventLog ──────────────────────────────────────────────────────────────────

class EventLogCreate(BaseModel):
    name: str
    description: Optional[str] = None


class EventLogRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str
    description: Optional[str]
    file_path: str
    row_count: Optional[int]
    case_count: Optional[int]
    status: EventLogStatus
    created_at: datetime


# ── AnalysisJob ───────────────────────────────────────────────────────────────

class JobCreate(BaseModel):
    event_log_id: UUID
    analysis_type: AnalysisType
    parameters: dict[str, Any] = {}


class JobRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    event_log_id: UUID
    analysis_type: AnalysisType
    parameters: dict[str, Any]
    status: JobStatus
    celery_task_id: Optional[str]
    error_message: Optional[str]
    created_at: datetime
    started_at: Optional[datetime]
    completed_at: Optional[datetime]


# ── AnalysisResult ────────────────────────────────────────────────────────────

class ResultRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    job_id: UUID
    result_type: str
    result_data: dict[str, Any]
    created_at: datetime
