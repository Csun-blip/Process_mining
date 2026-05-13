"""Conformance checking via token-based replay."""

import uuid
from datetime import datetime, timezone

import pandas as pd
import pm4py

from celery_app import celery_app
from shared.database import SessionLocal
from shared.models import AnalysisJob, AnalysisResult, Event, JobStatus


@celery_app.task(name="tasks.conformance.run_conformance_check", bind=True)
def run_conformance_check(self, job_id: str):
    db = SessionLocal()
    try:
        job = db.get(AnalysisJob, uuid.UUID(job_id))
        if not job:
            return

        job.status = JobStatus.RUNNING
        job.started_at = datetime.now(timezone.utc)
        db.commit()

        rows = (
            db.query(Event)
            .filter(Event.event_log_id == job.event_log_id)
            .order_by(Event.timestamp)
            .all()
        )
        df = pd.DataFrame(
            [
                {
                    "case:concept:name": r.case_id,
                    "concept:name":      r.activity,
                    "time:timestamp":    r.timestamp,
                }
                for r in rows
            ]
        )
        df = pm4py.format_dataframe(
            df,
            case_id="case:concept:name",
            activity_key="concept:name",
            timestamp_key="time:timestamp",
        )

        # Auto-discover reference model with Inductive Miner
        net, im, fm = pm4py.discover_petri_net_inductive(df)

        replayed = pm4py.conformance_diagnostics_token_based_replay(df, net, im, fm)

        fitness_values = [t["trace_fitness"] for t in replayed]
        avg_fitness = sum(fitness_values) / len(fitness_values) if fitness_values else 0.0
        precision = pm4py.precision_token_based_replay(df, net, im, fm)

        per_case = [
            {
                "case_id":           t["case_id"],
                "trace_fitness":     t["trace_fitness"],
                "is_fit":            t["trace_is_fit"],
                "missing_tokens":    t["missing_tokens"],
                "remaining_tokens":  t["remaining_tokens"],
            }
            for t in replayed
        ]

        db.add(AnalysisResult(
            job_id=job.id,
            result_type="conformance",
            result_data={
                "average_fitness": avg_fitness,
                "precision":       precision,
                "per_case":        per_case,
            },
        ))
        job.status = JobStatus.COMPLETED
        job.completed_at = datetime.now(timezone.utc)
        db.commit()

    except Exception as exc:
        db.rollback()
        job = db.get(AnalysisJob, uuid.UUID(job_id))
        if job:
            job.status = JobStatus.FAILED
            job.error_message = str(exc)
            job.completed_at = datetime.now(timezone.utc)
            db.commit()
        raise
    finally:
        db.close()
