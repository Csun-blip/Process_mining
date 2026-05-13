"""Initial schema

Revision ID: 0001
Revises:
Create Date: 2026-05-01
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import UUID, JSONB

revision = "0001"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "event_logs",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column("name", sa.String(255), nullable=False),
        sa.Column("description", sa.Text, nullable=True),
        sa.Column("file_path", sa.String(1024), nullable=False),
        sa.Column("row_count", sa.Integer, nullable=True),
        sa.Column("case_count", sa.Integer, nullable=True),
        sa.Column(
            "status",
            sa.Enum("pending", "parsing", "ready", "failed", name="eventlogstatus"),
            nullable=False,
            server_default="pending",
        ),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
    )

    op.create_table(
        "events",
        sa.Column("id", sa.BigInteger, primary_key=True, autoincrement=True),
        sa.Column("event_log_id", UUID(as_uuid=True), sa.ForeignKey("event_logs.id", ondelete="CASCADE"), nullable=False),
        sa.Column("case_id", sa.String(255), nullable=False),
        sa.Column("activity", sa.String(512), nullable=False),
        sa.Column("timestamp", sa.DateTime(timezone=True), nullable=False),
        sa.Column("resource", sa.String(255), nullable=True),
        sa.Column("extra_attributes", JSONB, nullable=True),
    )
    op.create_index("ix_events_event_log_id", "events", ["event_log_id"])
    op.create_index("ix_events_case_id", "events", ["case_id"])

    op.create_table(
        "analysis_jobs",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column("event_log_id", UUID(as_uuid=True), sa.ForeignKey("event_logs.id", ondelete="CASCADE"), nullable=False),
        sa.Column(
            "analysis_type",
            sa.Enum("alpha_miner", "heuristic_miner", "inductive_miner", "conformance", "performance", name="analysistype"),
            nullable=False,
        ),
        sa.Column("parameters", JSONB, nullable=True, server_default="{}"),
        sa.Column(
            "status",
            sa.Enum("pending", "running", "completed", "failed", name="jobstatus"),
            nullable=False,
            server_default="pending",
        ),
        sa.Column("celery_task_id", sa.String(255), nullable=True),
        sa.Column("error_message", sa.Text, nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("ix_analysis_jobs_event_log_id", "analysis_jobs", ["event_log_id"])

    op.create_table(
        "analysis_results",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column("job_id", UUID(as_uuid=True), sa.ForeignKey("analysis_jobs.id", ondelete="CASCADE"), nullable=False),
        sa.Column("result_type", sa.String(100), nullable=False),
        sa.Column("result_data", JSONB, nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
    )
    op.create_index("ix_analysis_results_job_id", "analysis_results", ["job_id"])


def downgrade() -> None:
    op.drop_table("analysis_results")
    op.drop_table("analysis_jobs")
    op.drop_table("events")
    op.drop_table("event_logs")
    op.execute("DROP TYPE IF EXISTS analysistype")
    op.execute("DROP TYPE IF EXISTS jobstatus")
    op.execute("DROP TYPE IF EXISTS eventlogstatus")
