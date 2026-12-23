from __future__ import annotations

import hmac
import logging
import os
import sys
import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from typing import Any

import numpy as np
import pandas as pd
import scipy
import sklearn
import uvicorn
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from . import config as _config
from .advanced import (
    compute_correlations,
    compute_distributions,
    compute_group_comparisons,
    compute_outliers,
    compute_trends,
)
from .charts import execute_chart_query, recommend_charts
from .config import PYTHON_HOST, PYTHON_PORT, to_json_safe
from .eda import compute_columns_eda, compute_overview, compute_quality_report
from .excel_loader import (
    delete_session_cache,
    get_sheet_dimensions_fast,
    inspect_workbook,
    load_session_cache,
    load_sheet_dataframe,
    preview_workbook,
    save_session_cache,
)
from .insights import generate_insights
from .query_slice import build_query_slice
from .cricket import cricket_router

logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# App & Background Job Runner
# ---------------------------------------------------------------------------
app = FastAPI(
    title="KINGSIQ Analysis Engine",
    version="1.0.0",
    description="Statistical, EDA, Charting, and Excel Analysis Microservice",
)

_ALLOWED_ORIGINS = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:5000",
    "http://127.0.0.1:5000",
]
_env_frontend_url = os.getenv("FRONTEND_URL", "").strip().rstrip("/")
if _env_frontend_url and _env_frontend_url not in _ALLOWED_ORIGINS:
    _ALLOWED_ORIGINS.append(_env_frontend_url)

app.add_middleware(
    CORSMiddleware,
    allow_origins=_ALLOWED_ORIGINS,
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def internal_secret_middleware(request: Request, call_next):
    expected = (
        os.environ["INTERNAL_API_SECRET"].strip()
        if "INTERNAL_API_SECRET" in os.environ
        else _config.INTERNAL_API_SECRET
    )
    if expected and request.url.path != "/health" and request.method != "OPTIONS":
        provided = request.headers.get("X-Internal-Secret", "")
        if not provided or not hmac.compare_digest(provided, expected):
            return JSONResponse(
                status_code=403,
                content={"detail": "Forbidden: invalid or missing internal secret."},
            )
    return await call_next(request)


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    logger.exception("Unhandled error on %s %s", request.method, request.url.path)
    return JSONResponse(
        status_code=500,
        content={"detail": "Internal server error."},
    )


app.include_router(cricket_router)

_EXECUTOR = ThreadPoolExecutor(max_workers=2, thread_name_prefix="kingsiq-analysis")
_JOBS_LOCK = threading.Lock()
_JOBS: dict[str, dict[str, Any]] = {}


def _safe_response(payload: Any, status_code: int = 200) -> JSONResponse:
    return JSONResponse(content=to_json_safe(payload), status_code=status_code)


def _set_job_state(job_id: str, **updates: Any) -> None:
    with _JOBS_LOCK:
        if job_id in _JOBS:
            _JOBS[job_id].update(updates)
            _JOBS[job_id]["updated_at"] = time.time()


def _run_full_analysis(
    session_id: str,
    file_path: str,
    sheet_name: str,
    header_row: int | None = None,
    job_id: str | None = None,
) -> dict[str, Any]:
    """Execute the full end-to-end Excel loading, Parquet caching, EDA, stats, and recommendation pipeline."""
    if job_id:
        _set_job_state(job_id, status="running", progress=10, stage="loading_excel")

    df, info = load_sheet_dataframe(file_path, sheet_name, header_row=header_row)
    col_meta = info["columns"]
    quality_preview = info["quality_preview"]

    if job_id:
        _set_job_state(job_id, progress=30, stage="caching_parquet")

    save_session_cache(
        session_id=session_id,
        df=df,
        meta={
            "sheet_name": info["sheet_name"],
            "detected_header_row": info["detected_header_row"],
            "total_rows": info["total_rows"],
            "total_cols": info["total_cols"],
            "columns": col_meta,
            "quality_preview": quality_preview,
        },
    )

    if job_id:
        _set_job_state(job_id, progress=45, stage="computing_eda")

    overview = compute_overview(
        df=df,
        sheet_name=info["sheet_name"],
        detected_header_row=info["detected_header_row"],
        quality_preview=quality_preview,
        col_meta_list=col_meta,
    )
    columns_eda = compute_columns_eda(df, col_meta)
    quality = compute_quality_report(df, quality_preview, columns_eda)

    if job_id:
        _set_job_state(job_id, progress=65, stage="computing_statistics")

    correlations = compute_correlations(df, col_meta)
    outliers = compute_outliers(df, col_meta)
    distributions = compute_distributions(df, col_meta)

    if job_id:
        _set_job_state(job_id, progress=82, stage="computing_trends_and_groups")

    trends = compute_trends(df, col_meta)
    group_comparisons = compute_group_comparisons(df, col_meta)

    if job_id:
        _set_job_state(job_id, progress=92, stage="generating_insights")

    insights = generate_insights(
        overview=overview,
        quality=quality,
        correlations=correlations,
        outliers=outliers,
        distributions=distributions,
        trends=trends,
        group_comparisons=group_comparisons,
    )
    recommended_charts = recommend_charts(
        df=df,
        col_meta_list=col_meta,
        correlations=correlations,
        trends=trends,
        group_comparisons=group_comparisons,
    )

    payload = to_json_safe(
        {
            "overview": overview,
            "columns": columns_eda,
            "quality": quality,
            "correlations": correlations,
            "outliers": outliers,
            "distributions": distributions,
            "trends": trends,
            "group_comparisons": group_comparisons,
            "insights": insights,
            "recommended_charts": recommended_charts,
        }
    )

    if job_id:
        _set_job_state(job_id, status="completed", progress=100, stage="completed", result=payload)

    return payload


def _background_job_wrapper(
    job_id: str,
    session_id: str,
    file_path: str,
    sheet_name: str,
    header_row: int | None,
) -> None:
    try:
        _run_full_analysis(
            session_id=session_id,
            file_path=file_path,
            sheet_name=sheet_name,
            header_row=header_row,
            job_id=job_id,
        )
    except Exception:
        logger.exception("Background analysis job %s failed", job_id)
        _set_job_state(
            job_id,
            status="failed",
            progress=100,
            stage="failed",
            error="Analysis job failed due to an internal error.",
        )


# ---------------------------------------------------------------------------
# Request Models
# ---------------------------------------------------------------------------
class InspectRequest(BaseModel):
    file_path: str


class PreviewRequest(BaseModel):
    file_path: str
    sheet_name: str
    header_row: int | None = None
    limit: int = Field(default=50, ge=1, le=500)


class AnalysisRunRequest(BaseModel):
    session_id: str
    file_path: str
    sheet_name: str
    header_row: int | None = None
    async_mode: bool | None = None


class FilterItem(BaseModel):
    column: str | None = None
    col: str | None = None
    operator: str | None = "eq"
    op: str | None = None
    value: Any = None


class ChartQueryRequest(BaseModel):
    session_id: str
    chart_type: str
    x_col: str | None = None
    y_col: str | None = None
    group_col: str | None = None
    aggregation: str | None = "sum"
    filters: list[dict[str, Any]] | None = None
    sort_by: str | None = None
    sort_dir: str | None = "desc"
    top_n: int | None = Field(default=None, ge=1, le=200)
    bins: int | None = Field(default=None, ge=2, le=100)


class QuerySliceRequest(BaseModel):
    session_id: str
    question: str
    columns: list[str] | None = None


# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------
@app.get("/health")
def health_check() -> JSONResponse:
    return _safe_response(
        {
            "status": "ok",
            "versions": {
                "python": sys.version.split()[0],
                "pandas": pd.__version__,
                "numpy": np.__version__,
                "scipy": scipy.__version__,
                "sklearn": sklearn.__version__,
            },
        }
    )


@app.post("/workbook/inspect")
def api_workbook_inspect(req: InspectRequest) -> JSONResponse:
    try:
        result = inspect_workbook(req.file_path)
        return _safe_response(result)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        logger.exception("Workbook inspect failed")
        raise HTTPException(status_code=500, detail="Workbook inspect failed.") from exc


@app.post("/workbook/preview")
def api_workbook_preview(req: PreviewRequest) -> JSONResponse:
    try:
        result = preview_workbook(
            file_path=req.file_path,
            sheet_name=req.sheet_name,
            header_row=req.header_row,
            limit=req.limit,
        )
        return _safe_response(result)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        logger.exception("Workbook preview failed")
        raise HTTPException(status_code=500, detail="Workbook preview failed.") from exc


@app.post("/analysis/run")
def api_analysis_run(req: AnalysisRunRequest) -> JSONResponse:
    try:
        est_rows, est_cols = get_sheet_dimensions_fast(req.file_path, req.sheet_name)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    should_async = (
        req.async_mode is True
        or (req.async_mode is None and (est_rows * est_cols > 150000 or est_rows > 25000))
    )

    if should_async:
        job_id = str(uuid.uuid4())
        with _JOBS_LOCK:
            _JOBS[job_id] = {
                "job_id": job_id,
                "session_id": req.session_id,
                "status": "running",
                "progress": 5,
                "stage": "queued",
                "result": None,
                "error": None,
                "created_at": time.time(),
                "updated_at": time.time(),
            }
        _EXECUTOR.submit(
            _background_job_wrapper,
            job_id,
            req.session_id,
            req.file_path,
            req.sheet_name,
            req.header_row,
        )
        return _safe_response(
            {
                "status": "running",
                "job_id": job_id,
                "progress": 5,
            },
            status_code=202,
        )

    try:
        result = _run_full_analysis(
            session_id=req.session_id,
            file_path=req.file_path,
            sheet_name=req.sheet_name,
            header_row=req.header_row,
            job_id=None,
        )
        return _safe_response(
            {
                "status": "completed",
                "result": result,
            }
        )
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        logger.exception("Analysis run failed")
        raise HTTPException(status_code=500, detail="Analysis failed.") from exc


@app.get("/analysis/jobs/{job_id}")
def api_get_job(job_id: str) -> JSONResponse:
    with _JOBS_LOCK:
        job = _JOBS.get(job_id)
        if not job:
            raise HTTPException(status_code=404, detail=f"Job '{job_id}' not found.")
        payload: dict[str, Any] = {
            "job_id": job["job_id"],
            "status": job["status"],
            "progress": job["progress"],
            "stage": job["stage"],
        }
        if job.get("result") is not None:
            payload["result"] = job["result"]
        if job.get("error") is not None:
            payload["error"] = job["error"]
    return _safe_response(payload)


@app.delete("/sessions/{session_id}/cache")
def api_delete_cache(session_id: str) -> JSONResponse:
    try:
        deleted = delete_session_cache(session_id)
        return _safe_response({"deleted": bool(deleted)})
    except Exception as exc:
        logger.exception("Failed to delete session cache")
        raise HTTPException(status_code=500, detail="Failed to delete cache.") from exc


@app.post("/charts/query")
def api_charts_query(req: ChartQueryRequest) -> JSONResponse:
    try:
        df, meta = load_session_cache(req.session_id)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc

    try:
        result = execute_chart_query(
            df=df,
            meta=meta,
            chart_type=req.chart_type,
            x_col=req.x_col,
            y_col=req.y_col,
            group_col=req.group_col,
            aggregation=req.aggregation,
            filters=req.filters,
            sort_by=req.sort_by,
            sort_dir=req.sort_dir,
            top_n=req.top_n,
            bins=req.bins,
        )
        return _safe_response(result)
    except KeyError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        logger.exception("Chart query failed")
        raise HTTPException(status_code=500, detail="Chart query failed.") from exc


@app.post("/data/query-slice")
def api_query_slice(req: QuerySliceRequest) -> JSONResponse:
    try:
        df, meta = load_session_cache(req.session_id)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc

    try:
        result = build_query_slice(
            df=df,
            meta=meta,
            question=req.question,
            columns=req.columns,
        )
        return _safe_response(result)
    except Exception as exc:
        logger.exception("Query slice failed")
        raise HTTPException(status_code=500, detail="Query slice failed.") from exc


if __name__ == "__main__":
    uvicorn.run("app.main:app", host=PYTHON_HOST, port=PYTHON_PORT, reload=False)
