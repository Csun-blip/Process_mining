"""AI assistant: streams Ollama responses with event log context."""

import json
import os
from typing import AsyncIterator, List, Optional
from uuid import UUID

import httpx
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from sqlalchemy.orm import Session

from shared.database import get_db
from shared.models import AnalysisJob, AnalysisResult, EventLog, JobStatus

router = APIRouter()

OLLAMA_BASE_URL = os.environ.get("OLLAMA_BASE_URL", "http://ollama:11434")
OLLAMA_MODEL    = os.environ.get("OLLAMA_MODEL",    "llama3.2:3b")


class Message(BaseModel):
    role: str
    content: str


class ChatRequest(BaseModel):
    messages: List[Message]
    event_log_id: Optional[UUID] = None
    job_id:       Optional[UUID] = None


def _fmt_dur(seconds) -> str:
    if seconds is None: return "unknown"
    if seconds < 60:    return f"{seconds:.0f}s"
    if seconds < 3600:  return f"{seconds / 60:.1f}m"
    if seconds < 86400: return f"{seconds / 3600:.1f}h"
    return f"{seconds / 86400:.1f}d"


def _build_context(db: Session, event_log_id: Optional[UUID], job_id: Optional[UUID]) -> str:
    lines = []

    if event_log_id:
        log = db.get(EventLog, event_log_id)
        if log:
            lines.append(f'Event log: "{log.name}" — {log.case_count:,} cases, {log.row_count:,} events')

    if job_id:
        job = db.get(AnalysisJob, job_id)
        if job and job.status == JobStatus.COMPLETED:
            results = db.query(AnalysisResult).filter(AnalysisResult.job_id == job_id).all()
            for r in results:
                data    = r.result_data or {}
                summary = data.get("summary", {})
                lines.append(f"\nLatest analysis: {job.analysis_type.value}")

                if summary:
                    lines.append(
                        f"Cases: {summary.get('total_cases','?')}, "
                        f"Events: {summary.get('total_events','?')}, "
                        f"Unique activities: {summary.get('unique_activities','?')}, "
                        f"Unique flows: {summary.get('unique_arcs','?')}"
                    )
                    avg_dur = summary.get("avg_case_duration_seconds")
                    med_dur = summary.get("median_case_duration_seconds")
                    if avg_dur is not None:
                        lines.append(f"Case duration — avg: {_fmt_dur(avg_dur)}, median: {_fmt_dur(med_dur)}")
                    avg_len = summary.get("avg_case_length")
                    if avg_len is not None:
                        lines.append(f"Events per case — avg: {avg_len}, median: {summary.get('median_case_length')}")

                top_acts = data.get("top_activities", [])[:8]
                if top_acts:
                    lines.append("Top activities: " + ", ".join(
                        f"{a['activity']} ({a['pct']}%)" for a in top_acts
                    ))

                top_flows = data.get("top_flows", [])[:6]
                if top_flows:
                    lines.append("Top flows: " + ", ".join(
                        f"{f['from']} → {f['to']} ({f['frequency']}×, avg {_fmt_dur(f.get('avg_duration_seconds'))})"
                        for f in top_flows
                    ))

                start_acts = data.get("start_activities", {})
                end_acts   = data.get("end_activities",   {})
                if start_acts:
                    lines.append(f"Start activities: {', '.join(start_acts.keys())}")
                if end_acts:
                    lines.append(f"End activities: {', '.join(end_acts.keys())}")

                fitness = data.get("avg_fitness")
                if fitness is not None:
                    lines.append(f"Conformance — fitness: {fitness:.3f}, precision: {data.get('avg_precision', 0):.3f}")

                bottlenecks = data.get("bottleneck_activities", [])[:3]
                if bottlenecks:
                    lines.append("Bottlenecks: " + ", ".join(
                        f"{b['activity']} (avg wait {_fmt_dur(b.get('avg_wait_seconds'))})"
                        for b in bottlenecks
                    ))

    return "\n".join(lines) if lines else "No event log or analysis results selected yet."


# Terms that must appear in the first message for it to be considered on-topic.
# Follow-up messages in an ongoing conversation bypass this check.
_PM_TERMS = frozenset([
    'process', 'mining', 'event log', 'case', 'cases', 'activity', 'activities',
    'trace', 'traces', 'conformance', 'fitness', 'precision', 'bottleneck',
    'bottlenecks', 'dfg', 'petri', 'workflow', 'replay', 'discovery',
    'variant', 'variants', 'throughput', 'frequency', 'flow', 'flows',
    'path', 'paths', 'arc', 'token', 'deviation', 'outlier', 'sequence',
    'pattern', 'duration', 'analysis', 'analyse', 'analyze', 'data',
    'result', 'results', 'performance', 'improve', 'improvement',
    'optimize', 'optimise', 'delay', 'wait', 'average', 'median', 'mean',
    'log', 'start activity', 'end activity', 'event', 'events',
])

_REJECTION = "Sorry, I can only help with process mining and event log analysis. Try asking about bottlenecks, case durations, top activities, or process flows in your data."


def _is_on_topic(message: str, prior_exchanges: int) -> bool:
    """Allow follow-ups in ongoing conversations; gate first messages on PM keywords."""
    if prior_exchanges > 0:
        return True
    msg = message.lower()
    return any(term in msg for term in _PM_TERMS)


_SYSTEM = """\
You are a process mining analyst. Answer ONLY questions about process mining and the event log data provided below.
Use bullet points, reference specific numbers, and suggest one next analysis step per answer. Be concise.

Context:
{context}"""


async def _stream(messages: List[Message], context: str) -> AsyncIterator[str]:
    system  = _SYSTEM.format(context=context)
    payload = {
        "model":   OLLAMA_MODEL,
        "stream":  True,
        "options": {"num_predict": 512, "num_thread": 8},
        "messages": [{"role": "system", "content": system}]
                   + [{"role": m.role, "content": m.content} for m in messages],
    }

    try:
        async with httpx.AsyncClient(timeout=120.0) as client:
            async with client.stream("POST", f"{OLLAMA_BASE_URL}/api/chat", json=payload) as resp:
                if resp.status_code != 200:
                    body = await resp.aread()
                    yield f"data: {json.dumps({'type': 'error', 'text': f'Ollama returned {resp.status_code}: {body.decode()}'})}\n\n"
                    return
                async for line in resp.aiter_lines():
                    if not line:
                        continue
                    try:
                        chunk = json.loads(line)
                        text  = chunk.get("message", {}).get("content", "")
                        if text:
                            yield f"data: {json.dumps({'type': 'delta', 'text': text})}\n\n"
                        if chunk.get("done"):
                            break
                    except json.JSONDecodeError:
                        continue
    except httpx.ConnectError:
        yield f"data: {json.dumps({'type': 'error', 'text': 'Cannot reach Ollama. Make sure it is running.'})}\n\n"
    except Exception as exc:
        yield f"data: {json.dumps({'type': 'error', 'text': str(exc)})}\n\n"

    yield f"data: {json.dumps({'type': 'done'})}\n\n"


async def _rejection_stream() -> AsyncIterator[str]:
    yield f"data: {json.dumps({'type': 'delta', 'text': _REJECTION})}\n\n"
    yield f"data: {json.dumps({'type': 'done'})}\n\n"


@router.post("/chat")
async def chat(payload: ChatRequest, db: Session = Depends(get_db)):
    if not payload.messages:
        raise HTTPException(status_code=400, detail="No messages provided")

    last_user = next(
        (m.content for m in reversed(payload.messages) if m.role == "user"), ""
    )
    prior_exchanges = sum(1 for m in payload.messages if m.role == "assistant")

    if not _is_on_topic(last_user, prior_exchanges):
        return StreamingResponse(
            _rejection_stream(),
            media_type="text/event-stream",
            headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
        )

    context = _build_context(db, payload.event_log_id, payload.job_id)
    return StreamingResponse(
        _stream(payload.messages, context),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
