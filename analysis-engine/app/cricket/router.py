from __future__ import annotations

import logging
import re
from typing import Any

from fastapi import APIRouter, HTTPException
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel, Field

from ..config import to_json_safe
from .excel_parsers import (
    generate_template_xlsx,
    parse_historical_matches_excel,
    parse_squad_excel,
    parse_stats_excel,
    parse_team_workbook,
)
from .exporters import export_report_csv, export_report_pdf, export_report_xlsx
from .live_match import compute_match_analytics, predict_live_match
from .prediction_engine import predict_pre_match
from .squad_intel import analyze_squad, compare_teams
from .stats_engine import evaluate_player, evaluate_players_batch

router = APIRouter(prefix="/cricket", tags=["cricket"])
logger = logging.getLogger(__name__)


def _safe_json(payload: Any, status_code: int = 200) -> JSONResponse:
    return JSONResponse(content=to_json_safe(payload), status_code=status_code)


def _safe_filename(title: str, ext: str) -> str:
    slug = re.sub(r"[^a-zA-Z0-9_-]+", "_", title.strip()).strip("_") or "kingsiq_report"
    return f"{slug[:60]}.{ext}"


# ---------------------------------------------------------------------------
# Request Models
# ---------------------------------------------------------------------------
class ParseSquadRequest(BaseModel):
    file_path: str
    sheet_name: str | None = None
    column_mapping: dict[str, str] | None = None


class ParseStatsRequest(BaseModel):
    file_path: str
    sheet_name: str | None = None
    column_mapping: dict[str, str] | None = None
    season: str = "Overall"
    format_type: str | None = Field(default=None, alias="format")
    mode: str | None = None

    model_config = {"populate_by_name": True}


class ParseHistoricalRequest(BaseModel):
    file_path: str
    sheet_name: str | None = None


class ParseTeamWorkbookRequest(BaseModel):
    file_path: str
    sheet_name: str | None = None
    season: str = "Overall"
    format_type: str | None = Field(default=None, alias="format")

    model_config = {"populate_by_name": True}


class EvaluatePlayerRequest(BaseModel):
    player: dict[str, Any]
    stats_records: list[dict[str, Any]] | None = None
    match_logs: list[dict[str, Any]] | None = None


class EvaluatePlayersBatchRequest(BaseModel):
    players: list[dict[str, Any]]


class SquadIntelligenceRequest(BaseModel):
    players: list[dict[str, Any]]
    impact_players: list[dict[str, Any]] | None = None
    captain_id: str | None = None
    vice_captain_id: str | None = None


class TeamCompareRequest(BaseModel):
    pbks_xi: list[dict[str, Any]]
    opponent_xi: list[dict[str, Any]]
    h2h_records: list[dict[str, Any]] | None = None


class PreMatchPredictRequest(BaseModel):
    pbks_xi: list[dict[str, Any]]
    opponent_xi: list[dict[str, Any]]
    venue: str = ""
    pitch_type: str = "Balanced"
    weather: str = "Clear"
    dew_factor: bool = False
    toss_winner: str | None = None
    toss_decision: str | None = None
    historical_matches: list[dict[str, Any]] | None = None
    h2h_records: list[dict[str, Any]] | None = None


class LivePredictRequest(BaseModel):
    pre_match_pbks_prob: float = 50.0
    match_state: dict[str, Any]
    pbks_xi: list[dict[str, Any]] | None = None
    opponent_xi: list[dict[str, Any]] | None = None
    previous_pbks_prob: float | None = None


class MatchAnalyticsRequest(BaseModel):
    match_meta: dict[str, Any] = Field(default_factory=dict)
    innings_list: list[dict[str, Any]] | None = None
    score_updates: list[dict[str, Any]] | None = None
    probability_history: list[dict[str, Any]] | None = None
    pbks_xi: list[dict[str, Any]] | None = None
    opponent_xi: list[dict[str, Any]] | None = None


class ExportReportRequest(BaseModel):
    report_title: str = "KINGSIQ Cricket Report"
    report_type: str = "general"
    summary: Any = None
    payload: dict[str, Any] | None = None


# ---------------------------------------------------------------------------
# Excel Parsers & Templates
# ---------------------------------------------------------------------------
@router.post("/excel/parse-squad")
def api_parse_squad(req: ParseSquadRequest) -> JSONResponse:
    try:
        return _safe_json(
            parse_squad_excel(
                file_path=req.file_path,
                sheet_name=req.sheet_name,
                column_mapping=req.column_mapping,
            )
        )
    except (FileNotFoundError, KeyError) as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        logger.exception("Squad Excel parse failed")
        raise HTTPException(status_code=500, detail="Squad Excel parse failed.") from exc


@router.post("/excel/parse-stats")
def api_parse_stats(req: ParseStatsRequest) -> JSONResponse:
    try:
        return _safe_json(
            parse_stats_excel(
                file_path=req.file_path,
                sheet_name=req.sheet_name,
                column_mapping=req.column_mapping,
                season=req.season,
                format_type=req.format_type or "T20",
                mode=req.mode,
            )
        )
    except (FileNotFoundError, KeyError) as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        logger.exception("Stats Excel parse failed")
        raise HTTPException(status_code=500, detail="Stats Excel parse failed.") from exc


@router.post("/excel/parse-historical-matches")
def api_parse_historical(req: ParseHistoricalRequest) -> JSONResponse:
    try:
        return _safe_json(
            parse_historical_matches_excel(
                file_path=req.file_path,
                sheet_name=req.sheet_name,
            )
        )
    except (FileNotFoundError, KeyError) as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        logger.exception("Historical matches parse failed")
        raise HTTPException(status_code=500, detail="Historical matches parse failed.") from exc


@router.post("/excel/parse-team-workbook")
def api_parse_team_workbook(req: ParseTeamWorkbookRequest) -> JSONResponse:
    try:
        return _safe_json(
            parse_team_workbook(
                file_path=req.file_path,
                sheet_name=req.sheet_name,
                season=req.season,
                format_type=req.format_type or "T20",
            )
        )
    except (FileNotFoundError, KeyError) as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        logger.exception("Team workbook parse failed")
        raise HTTPException(status_code=500, detail="Team workbook parse failed.") from exc


@router.get("/templates/{template_type}")
def api_download_template(template_type: str) -> Response:
    try:
        data = generate_template_xlsx(template_type)
        filename = _safe_filename(f"kingsiq_{template_type}_template", "xlsx")
        return Response(
            content=data,
            media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            headers={"Content-Disposition": f'attachment; filename="{filename}"'},
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


# ---------------------------------------------------------------------------
# Player & Squad Analytics
# ---------------------------------------------------------------------------
@router.post("/player/evaluate")
def api_evaluate_player(req: EvaluatePlayerRequest) -> JSONResponse:
    try:
        return _safe_json(
            evaluate_player(
                player=req.player,
                stats_records=req.stats_records,
                match_logs=req.match_logs,
            )
        )
    except Exception as exc:
        logger.exception("Player evaluation failed")
        raise HTTPException(status_code=500, detail="Player evaluation failed.") from exc


@router.post("/players/evaluate-batch")
def api_evaluate_players_batch(req: EvaluatePlayersBatchRequest) -> JSONResponse:
    try:
        return _safe_json(evaluate_players_batch(req.players))
    except Exception as exc:
        logger.exception("Batch player evaluation failed")
        raise HTTPException(status_code=500, detail="Batch player evaluation failed.") from exc


@router.post("/squad/intelligence")
def api_squad_intelligence(req: SquadIntelligenceRequest) -> JSONResponse:
    try:
        return _safe_json(
            analyze_squad(
                players_with_eval=req.players,
                impact_players=req.impact_players,
                captain_id=req.captain_id,
                vice_captain_id=req.vice_captain_id,
            )
        )
    except Exception as exc:
        logger.exception("Squad intelligence failed")
        raise HTTPException(status_code=500, detail="Squad intelligence failed.") from exc


@router.post("/team/compare")
def api_team_compare(req: TeamCompareRequest) -> JSONResponse:
    try:
        return _safe_json(
            compare_teams(
                pbks_xi=req.pbks_xi,
                opponent_xi=req.opponent_xi,
                h2h_records=req.h2h_records,
            )
        )
    except Exception as exc:
        logger.exception("Team comparison failed")
        raise HTTPException(status_code=500, detail="Team comparison failed.") from exc


# ---------------------------------------------------------------------------
# Pre-Match & Live Predictions + Match Analytics
# ---------------------------------------------------------------------------
@router.post("/predict/pre-match")
def api_predict_pre_match(req: PreMatchPredictRequest) -> JSONResponse:
    try:
        return _safe_json(
            predict_pre_match(
                pbks_xi=req.pbks_xi,
                opponent_xi=req.opponent_xi,
                venue=req.venue,
                pitch_type=req.pitch_type,
                weather=req.weather,
                dew_factor=req.dew_factor,
                toss_winner=req.toss_winner,
                toss_decision=req.toss_decision,
                historical_matches=req.historical_matches,
                h2h_records=req.h2h_records,
            )
        )
    except Exception as exc:
        logger.exception("Pre-match prediction failed")
        raise HTTPException(status_code=500, detail="Pre-match prediction failed.") from exc


@router.post("/predict/live")
def api_predict_live(req: LivePredictRequest) -> JSONResponse:
    try:
        return _safe_json(
            predict_live_match(
                pre_match_pbks_prob=req.pre_match_pbks_prob,
                match_state=req.match_state,
                pbks_xi=req.pbks_xi,
                opponent_xi=req.opponent_xi,
                previous_pbks_prob=req.previous_pbks_prob,
            )
        )
    except Exception as exc:
        logger.exception("Live prediction failed")
        raise HTTPException(status_code=500, detail="Live prediction failed.") from exc


@router.post("/match/analytics")
def api_match_analytics(req: MatchAnalyticsRequest) -> JSONResponse:
    try:
        return _safe_json(
            compute_match_analytics(
                match_meta=req.match_meta,
                innings_list=req.innings_list,
                score_updates=req.score_updates,
                probability_history=req.probability_history,
                pbks_xi=req.pbks_xi,
                opponent_xi=req.opponent_xi,
            )
        )
    except Exception as exc:
        logger.exception("Match analytics failed")
        raise HTTPException(status_code=500, detail="Match analytics failed.") from exc


# ---------------------------------------------------------------------------
# Binary Report Exporters (PDF / XLSX / CSV)
# ---------------------------------------------------------------------------
@router.post("/export/pdf")
def api_export_pdf(req: ExportReportRequest) -> Response:
    try:
        pdf_bytes = export_report_pdf(
            report_title=req.report_title,
            report_type=req.report_type,
            summary=req.summary,
            payload=req.payload,
        )
        filename = _safe_filename(req.report_title, "pdf")
        return Response(
            content=pdf_bytes,
            media_type="application/pdf",
            headers={"Content-Disposition": f'attachment; filename="{filename}"'},
        )
    except Exception as exc:
        logger.exception("PDF export failed")
        raise HTTPException(status_code=500, detail="PDF export failed.") from exc


@router.post("/export/xlsx")
def api_export_xlsx(req: ExportReportRequest) -> Response:
    try:
        xlsx_bytes = export_report_xlsx(
            report_title=req.report_title,
            report_type=req.report_type,
            summary=req.summary,
            payload=req.payload,
        )
        filename = _safe_filename(req.report_title, "xlsx")
        return Response(
            content=xlsx_bytes,
            media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            headers={"Content-Disposition": f'attachment; filename="{filename}"'},
        )
    except Exception as exc:
        logger.exception("XLSX export failed")
        raise HTTPException(status_code=500, detail="XLSX export failed.") from exc


@router.post("/export/csv")
def api_export_csv(req: ExportReportRequest) -> Response:
    try:
        csv_bytes = export_report_csv(
            report_title=req.report_title,
            report_type=req.report_type,
            payload=req.payload,
        )
        filename = _safe_filename(req.report_title, "csv")
        return Response(
            content=csv_bytes,
            media_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": f'attachment; filename="{filename}"'},
        )
    except Exception as exc:
        logger.exception("CSV export failed")
        raise HTTPException(status_code=500, detail="CSV export failed.") from exc
