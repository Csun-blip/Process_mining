import json
import os
import shutil
import tempfile
import uuid
from pathlib import Path
from typing import List, Optional

import pandas as pd
import pm4py
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from sqlalchemy.orm import Session

from shared.database import get_db
from shared.models import Event, EventLog, EventLogStatus
from shared.schemas import EventLogRead

router = APIRouter()

UPLOAD_DIR = Path(os.environ.get("UPLOAD_DIR", "/app/uploads"))
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)


def _is_xes(filename: str) -> bool:
    return ".xes" in filename.lower()


def _save_upload(file: UploadFile) -> Path:
    suffix = "".join(Path(file.filename or "upload.csv").suffixes)
    dest = UPLOAD_DIR / f"{uuid.uuid4()}{suffix}"
    with dest.open("wb") as f:
        shutil.copyfileobj(file.file, f)
    return dest


def _read_raw(file_path: Path, nrows: Optional[int] = None) -> pd.DataFrame:
    """Read file without any column renaming or validation — raw as-is."""
    suffix = "".join(file_path.suffixes).lower()
    if ".xes" in suffix:
        log = pm4py.read_xes(str(file_path))
        df = pm4py.convert_to_dataframe(log)
    else:
        df = pd.read_csv(file_path, nrows=nrows)
    return df


def _apply_mapping_and_validate(df: pd.DataFrame, column_mapping: dict) -> pd.DataFrame:
    """
    Rename columns according to mapping {standard_name: csv_column_name},
    then validate required fields exist and coerce timestamp.
    """
    # Invert: csv_col → standard_name, skip nulls/empty
    rename = {v: k for k, v in column_mapping.items() if v}
    df = df.rename(columns=rename)

    required = {"case_id", "activity", "timestamp"}
    missing = required - set(df.columns)
    if missing:
        raise ValueError(
            f"After applying your column mapping, these required fields are still missing: "
            f"{sorted(missing)}. Please map them to a column in your file."
        )

    df["timestamp"] = pd.to_datetime(df["timestamp"], utc=True, infer_datetime_format=True)
    return df


def _persist_events(db: Session, event_log: EventLog, df: pd.DataFrame):
    CHUNK = 5000
    canonical = {"case_id", "activity", "timestamp", "resource"}
    records = df.to_dict(orient="records")

    for i in range(0, len(records), CHUNK):
        chunk = records[i: i + CHUNK]
        db.bulk_save_objects([
            Event(
                event_log_id=event_log.id,
                case_id=str(row["case_id"]),
                activity=str(row["activity"]),
                timestamp=row["timestamp"],
                resource=str(row.get("resource") or "") or None,
                extra_attributes={k: str(v) for k, v in row.items() if k not in canonical},
            )
            for row in chunk
        ])
        db.flush()


# ── Preview ────────────────────────────────────────────────────────────────────

@router.post("/preview")
async def preview_file(file: UploadFile = File(...)):
    """
    Return column names and up to 5 sample rows without persisting anything.
    Used by the frontend to drive the column-mapping wizard.
    """
    filename = file.filename or "upload.csv"
    suffix = "".join(Path(filename).suffixes)

    # Write to a temp file (pm4py requires a real path for XES)
    with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp:
        shutil.copyfileobj(file.file, tmp)
        tmp_path = Path(tmp.name)

    try:
        df = _read_raw(tmp_path, nrows=10)
        columns = df.columns.tolist()
        sample = (
            df.head(5)
            .fillna("")
            .astype(str)
            .to_dict(orient="records")
        )
        return {"columns": columns, "sample": sample}
    except Exception as exc:
        raise HTTPException(status_code=422, detail=f"Could not read file: {exc}")
    finally:
        tmp_path.unlink(missing_ok=True)


# ── Upload ─────────────────────────────────────────────────────────────────────

@router.post("/", response_model=EventLogRead, status_code=status.HTTP_201_CREATED)
def upload_event_log(
    name: str = Form(...),
    description: str = Form(None),
    file: UploadFile = File(...),
    column_mapping: str = Form(None),   # JSON: {"case_id":"ColA","activity":"ColB",...}
    db: Session = Depends(get_db),
):
    filename_lower = (file.filename or "").lower()
    if not (filename_lower.endswith(".csv") or ".xes" in filename_lower):
        raise HTTPException(
            status_code=400,
            detail="Unsupported file type. Allowed: .csv, .xes, .xes.gz",
        )

    # Parse column_mapping JSON if provided
    mapping_dict: Optional[dict] = None
    if column_mapping:
        try:
            mapping_dict = json.loads(column_mapping)
        except json.JSONDecodeError:
            raise HTTPException(status_code=400, detail="column_mapping must be valid JSON")

    file_path = _save_upload(file)

    event_log = EventLog(
        name=name,
        description=description,
        file_path=str(file_path),
        status=EventLogStatus.PARSING,
    )
    db.add(event_log)
    db.commit()
    db.refresh(event_log)

    try:
        df = _read_raw(file_path)

        if _is_xes(file_path.name):
            # XES already has standard column names — just rename to our schema
            df = df.rename(columns={
                "case:concept:name": "case_id",
                "concept:name":      "activity",
                "time:timestamp":    "timestamp",
                "org:resource":      "resource",
            })
            df["timestamp"] = pd.to_datetime(df["timestamp"], utc=True)
        elif mapping_dict:
            df = _apply_mapping_and_validate(df, mapping_dict)
        else:
            # No mapping — expect exact column names
            required = {"case_id", "activity", "timestamp"}
            missing = required - set(df.columns)
            if missing:
                raise ValueError(
                    f"CSV is missing required columns: {sorted(missing)}. "
                    f"Found columns: {sorted(df.columns.tolist())}. "
                    f"Use the column mapper to assign your columns to the required fields."
                )
            df["timestamp"] = pd.to_datetime(df["timestamp"], utc=True, infer_datetime_format=True)

        _persist_events(db, event_log, df)
        event_log.row_count  = len(df)
        event_log.case_count = df["case_id"].nunique()
        event_log.status     = EventLogStatus.READY

    except Exception as exc:
        event_log.status = EventLogStatus.FAILED
        db.commit()
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    db.commit()
    db.refresh(event_log)
    return event_log


# ── List / Get / Delete ────────────────────────────────────────────────────────

@router.get("/", response_model=List[EventLogRead])
def list_event_logs(skip: int = 0, limit: int = 50, db: Session = Depends(get_db)):
    return (
        db.query(EventLog)
        .order_by(EventLog.created_at.desc())
        .offset(skip)
        .limit(limit)
        .all()
    )


@router.get("/{log_id}", response_model=EventLogRead)
def get_event_log(log_id: uuid.UUID, db: Session = Depends(get_db)):
    log = db.get(EventLog, log_id)
    if not log:
        raise HTTPException(status_code=404, detail="Event log not found")
    return log


@router.delete("/{log_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_event_log(log_id: uuid.UUID, db: Session = Depends(get_db)):
    log = db.get(EventLog, log_id)
    if not log:
        raise HTTPException(status_code=404, detail="Event log not found")
    db.delete(log)
    db.commit()
