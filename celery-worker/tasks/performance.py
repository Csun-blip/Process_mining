"""Performance analysis: case duration, activity frequency, DFG, bottleneck detection."""

import uuid
from datetime import datetime, timezone

import pandas as pd
import pm4py
from pm4py.visualization.dfg import visualizer as dfg_visualizer

from celery_app import celery_app
from shared.database import SessionLocal
from shared.models import AnalysisJob, AnalysisResult, Event, JobStatus


@celery_app.task(name="tasks.performance.run_performance_analysis", bind=True)
def run_performance_analysis(self, job_id: str):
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

        # ── Case duration ──────────────────────────────────────────────────
        case_stats = (
            df.groupby("case:concept:name")["time:timestamp"]
            .agg(start="min", end="max")
        )
        case_stats["duration_seconds"] = (
            case_stats["end"] - case_stats["start"]
        ).dt.total_seconds()
        durations = case_stats["duration_seconds"]

        case_duration = {
            "mean_seconds":   float(durations.mean()),
            "median_seconds": float(durations.median()),
            "min_seconds":    float(durations.min()),
            "max_seconds":    float(durations.max()),
            "std_seconds":    float(durations.std()),
            "per_case": (
                case_stats.reset_index()
                .rename(columns={"case:concept:name": "case_id"})
                [["case_id", "duration_seconds"]]
                .assign(duration_seconds=lambda x: x["duration_seconds"].astype(float))
                .to_dict(orient="records")
            ),
        }

        # ── Activity frequency ─────────────────────────────────────────────
        activity_frequency = (
            df["concept:name"]
            .value_counts()
            .reset_index()
            .rename(columns={"concept:name": "activity", "count": "count"})
            .to_dict(orient="records")
        )
        activities_count = {row["activity"]: row["count"] for row in activity_frequency}

        # ── DFG ────────────────────────────────────────────────────────────
        dfg, start_acts, end_acts = pm4py.discover_dfg(df)
        dfg_records = [
            {"from": pair[0], "to": pair[1], "frequency": freq}
            for pair, freq in sorted(dfg.items(), key=lambda x: -x[1])
        ]

        dfg_svg = None
        try:
            gviz = dfg_visualizer.apply(
                dfg,
                activities_count=activities_count,
                parameters={
                    "start_activities": start_acts,
                    "end_activities":   end_acts,
                    "format": "svg",
                },
            )
            dfg_svg = gviz.pipe(format="svg").decode("utf-8")
        except Exception:
            pass

        # ── Bottleneck detection ───────────────────────────────────────────
        df_sorted = df.sort_values(["case:concept:name", "time:timestamp"]).copy()
        df_sorted["next_ts"] = df_sorted.groupby("case:concept:name")["time:timestamp"].shift(-1)
        df_sorted["gap_seconds"] = (
            df_sorted["next_ts"] - df_sorted["time:timestamp"]
        ).dt.total_seconds()
        avg_gap = df_sorted.groupby("concept:name")["gap_seconds"].mean().dropna()
        threshold = avg_gap.quantile(0.80)
        bottlenecks = (
            avg_gap[avg_gap >= threshold]
            .reset_index()
            .rename(columns={"concept:name": "activity", "gap_seconds": "avg_wait_seconds"})
            .assign(avg_wait_seconds=lambda x: x["avg_wait_seconds"].astype(float))
            .to_dict(orient="records")
        )

        result_data = {
            "case_duration":          case_duration,
            "activity_frequency":     activity_frequency,
            "directly_follows_graph": dfg_records,
            "start_activities":       {k: int(v) for k, v in start_acts.items()},
            "end_activities":         {k: int(v) for k, v in end_acts.items()},
            "bottlenecks":            bottlenecks,
        }
        if dfg_svg:
            result_data["dfg_svg"] = dfg_svg

        db.add(AnalysisResult(
            job_id=job.id,
            result_type="performance",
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
