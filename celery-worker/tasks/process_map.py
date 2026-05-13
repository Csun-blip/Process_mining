"""As-is Process Map: DFG-based frequency + performance analysis."""

import uuid
from datetime import datetime, timezone

import pandas as pd
import pm4py
from pm4py.algo.discovery.dfg import algorithm as dfg_alg
from pm4py.visualization.dfg import visualizer as dfg_visualizer

from celery_app import celery_app
from shared.database import SessionLocal
from shared.models import AnalysisJob, AnalysisResult, Event, JobStatus


def _fmt_dur(seconds) -> str:
    if seconds is None:     return ''
    if seconds < 60:        return f'{seconds:.0f}s'
    if seconds < 3600:      return f'{seconds / 60:.1f}m'
    if seconds < 86400:     return f'{seconds / 3600:.1f}h'
    return f'{seconds / 86400:.1f}d'


def _build_svg(dfg, start_acts, end_acts, activities_count,
               perf_dfg=None, variant='frequency') -> str:
    if variant == 'performance' and perf_dfg is not None:
        gviz = dfg_visualizer.apply(
            perf_dfg,
            variant=dfg_visualizer.Variants.PERFORMANCE,
            parameters={
                'start_activities': start_acts,
                'end_activities':   end_acts,
                'format':           'svg',
            },
        )
    else:
        gviz = dfg_visualizer.apply(
            dfg,
            activities_count=activities_count,
            parameters={
                'start_activities': start_acts,
                'end_activities':   end_acts,
                'format':           'svg',
            },
        )
    gviz.attr(rankdir='TB')
    return gviz.pipe(format='svg').decode('utf-8')


@celery_app.task(name='tasks.process_map.run_process_map', bind=True)
def run_process_map(self, job_id: str):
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
        df = pd.DataFrame([{
            'case:concept:name': r.case_id,
            'concept:name':      r.activity,
            'time:timestamp':    r.timestamp,
        } for r in rows])
        df = pm4py.format_dataframe(
            df,
            case_id='case:concept:name',
            activity_key='concept:name',
            timestamp_key='time:timestamp',
        )

        freq_dfg, start_acts, end_acts = pm4py.discover_dfg(df)
        activities_count = df['concept:name'].value_counts().to_dict()
        perf_dfg = dfg_alg.apply(df, variant=dfg_alg.Variants.PERFORMANCE)

        freq_svg = _build_svg(freq_dfg, start_acts, end_acts, activities_count)
        perf_svg = None
        try:
            perf_svg = _build_svg(
                freq_dfg, start_acts, end_acts, activities_count,
                perf_dfg=perf_dfg, variant='performance',
            )
        except Exception:
            pass

        case_grp    = df.groupby('case:concept:name')
        case_lens   = case_grp['concept:name'].count()
        case_durs   = (
            case_grp['time:timestamp'].agg(start='min', end='max')
            .pipe(lambda x: (x['end'] - x['start']).dt.total_seconds())
        )
        perf_lookup = {k: float(v) for k, v in (perf_dfg or {}).items()}
        total_events = len(df)

        result_data = {
            'summary': {
                'total_cases':                  int(df['case:concept:name'].nunique()),
                'total_events':                 total_events,
                'unique_activities':            int(df['concept:name'].nunique()),
                'unique_arcs':                  len(freq_dfg),
                'avg_case_length':              round(float(case_lens.mean()), 1),
                'median_case_length':           round(float(case_lens.median()), 1),
                'avg_case_duration_seconds':    float(case_durs.mean())   if len(case_durs) else None,
                'median_case_duration_seconds': float(case_durs.median()) if len(case_durs) else None,
            },
            'start_activities': {k: int(v) for k, v in start_acts.items()},
            'end_activities':   {k: int(v) for k, v in end_acts.items()},
            'top_activities': [
                {
                    'activity': act,
                    'count':    int(cnt),
                    'pct':      round(int(cnt) / total_events * 100, 1),
                }
                for act, cnt in sorted(activities_count.items(), key=lambda x: -x[1])
            ],
            'top_flows': [
                {
                    'from':                 p[0],
                    'to':                   p[1],
                    'frequency':            int(f),
                    'avg_duration_seconds': perf_lookup.get(p),
                }
                for p, f in sorted(freq_dfg.items(), key=lambda x: -x[1])
            ],
            'frequency_svg': freq_svg,
        }
        if perf_svg:
            result_data['performance_svg'] = perf_svg

        db.add(AnalysisResult(
            job_id=job.id,
            result_type='process_map',
            result_data=result_data,
        ))
        job.status = JobStatus.COMPLETED
        job.completed_at = datetime.now(timezone.utc)
        db.commit()

    except Exception as exc:
        db.rollback()
        job = db.get(AnalysisJob, uuid.UUID(job_id))
        if job:
            job.status        = JobStatus.FAILED
            job.error_message = str(exc)
            job.completed_at  = datetime.now(timezone.utc)
            db.commit()
        raise
    finally:
        db.close()
