import uuid
import enum
from datetime import datetime
from sqlalchemy import (
    Column, String, Integer, Text, DateTime, ForeignKey,
    Enum as PgEnum, BigInteger, func,
)
from sqlalchemy.dialects.postgresql import UUID, JSONB
from sqlalchemy.orm import relationship
from shared.database import Base


class EventLogStatus(str, enum.Enum):
    PENDING  = "pending"
    PARSING  = "parsing"
    READY    = "ready"
    FAILED   = "failed"


class JobStatus(str, enum.Enum):
    PENDING   = "pending"
    RUNNING   = "running"
    COMPLETED = "completed"
    FAILED    = "failed"


class AnalysisType(str, enum.Enum):
    ALPHA_MINER     = "alpha_miner"
    HEURISTIC_MINER = "heuristic_miner"
    INDUCTIVE_MINER = "inductive_miner"
    CONFORMANCE     = "conformance"
    PERFORMANCE     = "performance"
    PROCESS_MAP     = "process_map"


class EventLog(Base):
    __tablename__ = "event_logs"

    id          = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    name        = Column(String(255), nullable=False)
    description = Column(Text, nullable=True)
    file_path   = Column(String(1024), nullable=False)
    row_count   = Column(Integer, nullable=True)
    case_count  = Column(Integer, nullable=True)
    status      = Column(PgEnum(EventLogStatus, name="eventlogstatus", values_callable=lambda x: [e.value for e in x]), nullable=False, default=EventLogStatus.PENDING)
    created_at  = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    events = relationship("Event", back_populates="event_log", cascade="all, delete-orphan")
    jobs   = relationship("AnalysisJob", back_populates="event_log")


class Event(Base):
    __tablename__ = "events"

    id               = Column(BigInteger, primary_key=True, autoincrement=True)
    event_log_id     = Column(UUID(as_uuid=True), ForeignKey("event_logs.id", ondelete="CASCADE"), nullable=False, index=True)
    case_id          = Column(String(255), nullable=False, index=True)
    activity         = Column(String(512), nullable=False)
    timestamp        = Column(DateTime(timezone=True), nullable=False)
    resource         = Column(String(255), nullable=True)
    extra_attributes = Column(JSONB, nullable=True)

    event_log = relationship("EventLog", back_populates="events")


class AnalysisJob(Base):
    __tablename__ = "analysis_jobs"

    id             = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    event_log_id   = Column(UUID(as_uuid=True), ForeignKey("event_logs.id", ondelete="CASCADE"), nullable=False, index=True)
    analysis_type  = Column(PgEnum(AnalysisType, name="analysistype", values_callable=lambda x: [e.value for e in x]), nullable=False)
    parameters     = Column(JSONB, nullable=True, default=dict)
    status         = Column(PgEnum(JobStatus, name="jobstatus", values_callable=lambda x: [e.value for e in x]), nullable=False, default=JobStatus.PENDING)
    celery_task_id = Column(String(255), nullable=True)
    error_message  = Column(Text, nullable=True)
    created_at     = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    started_at     = Column(DateTime(timezone=True), nullable=True)
    completed_at   = Column(DateTime(timezone=True), nullable=True)

    event_log = relationship("EventLog", back_populates="jobs")
    results   = relationship("AnalysisResult", back_populates="job", cascade="all, delete-orphan")


class AnalysisResult(Base):
    __tablename__ = "analysis_results"

    id          = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    job_id      = Column(UUID(as_uuid=True), ForeignKey("analysis_jobs.id", ondelete="CASCADE"), nullable=False, index=True)
    result_type = Column(String(100), nullable=False)
    result_data = Column(JSONB, nullable=False)
    created_at  = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    job = relationship("AnalysisJob", back_populates="results")
