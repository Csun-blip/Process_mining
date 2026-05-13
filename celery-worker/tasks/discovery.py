"""Process discovery tasks: Alpha Miner, Heuristic Miner, Inductive Miner."""

import uuid
from datetime import datetime, timezone

import pandas as pd
import pm4py
from pm4py.visualization.petri_net import visualizer as pn_visualizer

from celery_app import celery_app
from shared.database import SessionLocal
from shared.models import AnalysisJob, AnalysisResult, Event, JobStatus


def _load_dataframe(db, job: AnalysisJob) -> pd.DataFrame:
    rows = (
        db.query(Event)
        .filter(Event.event_log_id == job.event_log_id)
        .order_by(Event.timestamp)
        .all()
    )
    return pd.DataFrame(
        [
            {
                "case:concept:name": r.case_id,
                "concept:name":      r.activity,
                "time:timestamp":    r.timestamp,
                "org:resource":      r.resource,
            }
            for r in rows
        ]
    )


def _petri_to_dict(net, im, fm) -> dict:
    return {
        "places":          [p.name for p in net.places],
        "transitions":     [{"name": t.name, "label": t.label} for t in net.transitions],
        "arcs":            [{"source": a.source.name, "target": a.target.name} for a in net.arcs],
        "initial_marking": {p.name: v for p, v in im.items()},
        "final_marking":   {p.name: v for p, v in fm.items()},
    }


def _petri_to_svg(net, im, fm) -> str:
    gviz = pn_visualizer.apply(net, im, fm, parameters={"format": "svg"})
    return gviz.pipe(format="svg").decode("utf-8")


def _run_discovery(job_id: str, miner_fn):
    db = SessionLocal()
    try:
        job = db.get(AnalysisJob, uuid.UUID(job_id))
        if not job:
            return

        job.status = JobStatus.RUNNING
        job.started_at = datetime.now(timezone.utc)
        db.commit()

        df = _load_dataframe(db, job)
        df = pm4py.format_dataframe(
            df,
            case_id="case:concept:name",
            activity_key="concept:name",
            timestamp_key="time:timestamp",
        )

        net, im, fm = miner_fn(df, job.parameters or {})

        result_data = _petri_to_dict(net, im, fm)
        result_data["svg"] = _petri_to_svg(net, im, fm)

        db.add(AnalysisResult(
            job_id=job.id,
            result_type="petri_net",
            result_data=result_data,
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


@celery_app.task(name="tasks.discovery.run_alpha_miner", bind=True)
def run_alpha_miner(self, job_id: str):
    def miner(df, params):
        return pm4py.discover_petri_net_alpha(df)
    _run_discovery(job_id, miner)


@celery_app.task(name="tasks.discovery.run_heuristic_miner", bind=True)
def run_heuristic_miner(self, job_id: str):
    def miner(df, params):
        return pm4py.discover_petri_net_heuristics(
            df, dependency_threshold=params.get("dependency_threshold", 0.5)
        )
    _run_discovery(job_id, miner)


@celery_app.task(name="tasks.discovery.run_inductive_miner", bind=True)
def run_inductive_miner(self, job_id: str):
    def miner(df, params):
        return pm4py.discover_petri_net_inductive(
            df, noise_threshold=params.get("noise_threshold", 0.0)
        )
    _run_discovery(job_id, miner)
