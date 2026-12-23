from __future__ import annotations

import math
from typing import Any

import numpy as np

from ..config import safe_float, to_json_safe


def overs_to_balls(overs: float | int | None) -> int:
    """Convert cricket overs notation (e.g. 3.4 -> 22 balls) to exact legal balls."""
    if overs is None:
        return 0
    try:
        ov = float(overs)
    except (TypeError, ValueError):
        return 0
    if ov <= 0 or math.isnan(ov) or math.isinf(ov):
        return 0
    whole = int(math.floor(ov))
    frac_balls = int(round((ov - whole) * 10))
    if frac_balls >= 6:
        # Handle decimal overs like 3.5 -> 3.5 overs (21 balls) gracefully if >5
        return int(round(ov * 6))
    return whole * 6 + frac_balls


def balls_to_overs_float(balls: int) -> float:
    if balls <= 0:
        return 0.0
    return (balls // 6) + (balls % 6) / 6.0


def balls_to_cricket_overs(balls: int) -> float:
    """Encode exact legal balls into cricket overs notation (e.g. 21 -> 3.3)."""
    if balls <= 0:
        return 0.0
    return round((balls // 6) + (balls % 6) / 10.0, 1)


def _clamp(val: float, lo: float = 0.0, hi: float = 100.0) -> float:
    return max(lo, min(hi, val))


def _norm(val: float | None, lo: float, hi: float, invert: bool = False) -> float | None:
    if val is None:
        return None
    if hi == lo:
        return 50.0
    ratio = (val - lo) / (hi - lo)
    ratio = max(0.0, min(1.0, ratio))
    if invert:
        ratio = 1.0 - ratio
    return round(ratio * 100.0, 2)


def _weighted_avg(factors: list[tuple[float | None, float]]) -> tuple[float | None, float]:
    """Return (weighted_score_0_100, coverage_ratio_0_1)."""
    total_w = sum(w for _, w in factors)
    avail = [(s, w) for s, w in factors if s is not None]
    if not avail or total_w <= 0:
        return None, 0.0
    avail_w = sum(w for _, w in avail)
    score = sum(s * w for s, w in avail) / avail_w
    return round(_clamp(score), 1), round(avail_w / total_w, 3)


def _select_primary_stat(stats_records: list[dict[str, Any]] | None) -> dict[str, Any] | None:
    if not stats_records:
        return None
    valid = [s for s in stats_records if isinstance(s, dict)]
    if not valid:
        return None
    # Prefer Overall + T20, then most matches, then first non-empty record
    def _rank(s: dict[str, Any]) -> tuple[int, int, int]:
        season_bonus = 1 if str(s.get("season") or "").lower() == "overall" else 0
        fmt_bonus = 1 if str(s.get("format") or "T20").upper() == "T20" else 0
        matches = int(s.get("matches") or 0)
        return (season_bonus + fmt_bonus, matches, _count_populated(s))

    valid.sort(key=_rank, reverse=True)
    return valid[0]


_STAT_PRESENCE_KEYS = (
    "matches", "innings_batted", "runs", "balls_faced", "fours", "sixes",
    "batting_avg", "strike_rate", "innings_bowled", "overs_bowled",
    "runs_conceded", "wickets", "bowling_avg", "economy_rate", "bowling_sr",
    "catches", "stumpings",
)


def _count_populated(s: dict[str, Any]) -> int:
    return sum(1 for k in _STAT_PRESENCE_KEYS if s.get(k) is not None)


def _g(d: dict[str, Any], *keys: str) -> Any:
    for k in keys:
        if k in d and d[k] is not None:
            return d[k]
    return None


def _num(d: dict[str, Any], *keys: str) -> float | None:
    return safe_float(_g(d, *keys), decimals=None)


def _compute_form_and_consistency(match_logs: list[dict[str, Any]] | None, career_bat_avg: float | None) -> dict[str, Any]:
    if not match_logs:
        return {
            "log_count": 0,
            "run_consistency": None,
            "economy_consistency": None,
            "recent_form_score": None,
            "recent_form_trend": None,
            "last5_runs_avg": None,
            "last5_econ": None,
            "last5_wickets": None,
            "form_series": [],
        }

    # Sort chronologically ascending
    ordered = sorted(
        [m for m in match_logs if isinstance(m, dict)],
        key=lambda m: str(m.get("match_date") or ""),
    )
    bat_runs: list[float] = []
    bowl_econs: list[float] = []
    form_series: list[dict[str, Any]] = []

    for idx, m in enumerate(ordered):
        runs = _num(m, "runs")
        balls = _num(m, "balls_faced")
        ov = _num(m, "overs_bowled")
        rc = _num(m, "runs_conceded")
        wkts = _num(m, "wickets")
        sr = round(runs / balls * 100.0, 1) if (runs is not None and balls and balls > 0) else None
        b_balls = overs_to_balls(ov)
        econ = round(rc / (b_balls / 6.0), 2) if (rc is not None and b_balls > 0) else None
        if runs is not None:
            bat_runs.append(runs)
        if econ is not None:
            bowl_econs.append(econ)
        form_series.append(
            {
                "match_index": idx + 1,
                "match_date": m.get("match_date"),
                "opponent": m.get("opponent_code") or m.get("opponent") or "—",
                "runs": int(runs) if runs is not None else None,
                "balls_faced": int(balls) if balls is not None else None,
                "strike_rate": sr,
                "wickets": int(wkts) if wkts is not None else None,
                "economy": econ,
                "overs": safe_float(ov, 1),
            }
        )

    run_consistency = None
    if len(bat_runs) >= 3:
        mean_r = float(np.mean(bat_runs))
        std_r = float(np.std(bat_runs, ddof=1))
        if mean_r > 0:
            cv = std_r / mean_r
            # Lower CV => higher consistency (CV 0.25 -> ~92, CV 0.85 -> ~45, CV 1.4 -> ~10)
            run_consistency = round(_clamp(100.0 - (cv - 0.15) * 72.0), 1)
        else:
            run_consistency = 10.0

    economy_consistency = None
    if len(bowl_econs) >= 3:
        std_e = float(np.std(bowl_econs, ddof=1))
        # Lower std of economy => higher consistency (std 0.8 -> ~92, std 2.5 -> ~55, std 4.5 -> ~12)
        economy_consistency = round(_clamp(100.0 - max(0.0, std_e - 0.4) * 21.0), 1)

    last5 = ordered[-5:]
    l5_runs = [_num(m, "runs") for m in last5 if _num(m, "runs") is not None]
    l5_wkts = [_num(m, "wickets") for m in last5 if _num(m, "wickets") is not None]
    l5_econs = []
    for m in last5:
        ov = _num(m, "overs_bowled")
        rc = _num(m, "runs_conceded")
        bb = overs_to_balls(ov)
        if rc is not None and bb > 0:
            l5_econs.append(rc / (bb / 6.0))

    last5_runs_avg = round(float(np.mean(l5_runs)), 2) if l5_runs else None
    last5_econ = round(float(np.mean(l5_econs)), 2) if l5_econs else None
    last5_wickets = int(sum(l5_wkts)) if l5_wkts else None

    recent_form_trend = None
    if len(l5_runs) >= 3:
        x = np.arange(len(l5_runs), dtype=float)
        slope = float(np.polyfit(x, np.array(l5_runs, dtype=float), 1)[0])
        if slope > 2.5:
            recent_form_trend = "Rising"
        elif slope < -2.5:
            recent_form_trend = "Declining"
        else:
            recent_form_trend = "Steady"
    elif last5_runs_avg is not None and career_bat_avg and career_bat_avg > 0:
        ratio = last5_runs_avg / career_bat_avg
        recent_form_trend = "Rising" if ratio >= 1.15 else ("Declining" if ratio <= 0.85 else "Steady")

    form_parts: list[tuple[float | None, float]] = []
    if last5_runs_avg is not None:
        form_parts.append((_norm(last5_runs_avg, 8.0, 50.0), 0.55 if last5_econ is not None else 1.0))
    if last5_econ is not None:
        form_parts.append((_norm(last5_econ, 5.5, 11.5, invert=True), 0.25))
    if last5_wickets is not None and len(last5) > 0:
        form_parts.append((_norm(last5_wickets / len(last5), 0.2, 2.2), 0.20))
    recent_form_score, _ = _weighted_avg(form_parts)

    return {
        "log_count": len(ordered),
        "run_consistency": run_consistency,
        "economy_consistency": economy_consistency,
        "recent_form_score": recent_form_score,
        "recent_form_trend": recent_form_trend,
        "last5_runs_avg": last5_runs_avg,
        "last5_econ": last5_econ,
        "last5_wickets": last5_wickets,
        "form_series": form_series,
    }


def _aggregate_from_logs(match_logs: list[dict[str, Any]]) -> dict[str, Any]:
    """Build a recorded-basis aggregate dict when only match logs exist."""
    valid = [m for m in match_logs if isinstance(m, dict)]
    runs = sum(int(_num(m, "runs") or 0) for m in valid if _num(m, "runs") is not None)
    has_runs = any(_num(m, "runs") is not None for m in valid)
    balls = sum(int(_num(m, "balls_faced") or 0) for m in valid if _num(m, "balls_faced") is not None)
    has_balls = any(_num(m, "balls_faced") is not None for m in valid)
    fours = sum(int(_num(m, "fours") or 0) for m in valid if _num(m, "fours") is not None)
    sixes = sum(int(_num(m, "sixes") or 0) for m in valid if _num(m, "sixes") is not None)
    inn_bat = sum(1 for m in valid if _num(m, "runs") is not None or _num(m, "balls_faced") is not None)
    not_outs = sum(1 for m in valid if m.get("dismissed") is False and (_num(m, "runs") is not None or _num(m, "balls_faced") is not None))
    total_b_balls = sum(overs_to_balls(_num(m, "overs_bowled")) for m in valid)
    rc = sum(int(_num(m, "runs_conceded") or 0) for m in valid if _num(m, "runs_conceded") is not None)
    wkts = sum(int(_num(m, "wickets") or 0) for m in valid if _num(m, "wickets") is not None)
    dots_b = sum(int(_num(m, "dot_balls_bowled") or 0) for m in valid if _num(m, "dot_balls_bowled") is not None)
    inn_bowl = sum(1 for m in valid if overs_to_balls(_num(m, "overs_bowled")) > 0)
    catches = sum(int(_num(m, "catches") or 0) for m in valid if _num(m, "catches") is not None)
    stumpings = sum(int(_num(m, "stumpings") or 0) for m in valid if _num(m, "stumpings") is not None)

    return {
        "season": "Match Logs",
        "format": str(valid[0].get("format") or "T20") if valid else "T20",
        "matches": len(valid),
        "innings_batted": inn_bat if inn_bat > 0 else None,
        "runs": runs if has_runs else None,
        "balls_faced": balls if has_balls else None,
        "not_outs": not_outs if inn_bat > 0 else None,
        "fours": fours if has_runs else None,
        "sixes": sixes if has_runs else None,
        "innings_bowled": inn_bowl if inn_bowl > 0 else None,
        "overs_bowled": balls_to_cricket_overs(total_b_balls) if total_b_balls > 0 else None,
        "_exact_bowl_balls": total_b_balls if total_b_balls > 0 else None,
        "runs_conceded": rc if total_b_balls > 0 else None,
        "wickets": wkts if total_b_balls > 0 else None,
        "dot_balls_bowled": dots_b if total_b_balls > 0 else None,
        "catches": catches if any(_num(m, "catches") is not None for m in valid) else None,
        "stumpings": stumpings if any(_num(m, "stumpings") is not None for m in valid) else None,
    }


def evaluate_player(
    player: dict[str, Any],
    stats_records: list[dict[str, Any]] | None = None,
    match_logs: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Evaluate a single player with strict data-integrity checks and role-specific ratings."""
    player_id = player.get("id")
    full_name = player.get("full_name") or player.get("name") or "Unknown Player"
    role = player.get("role") or "Batter"
    if role not in ("Batter", "Wicket-Keeper", "All-Rounder", "Bowler"):
        role = "Batter"

    # Also allow inline stats dict attached directly to player object
    inline_stats = player.get("stats")
    candidate_records = list(stats_records or [])
    if isinstance(inline_stats, dict) and _count_populated(inline_stats) > 0:
        candidate_records.append(inline_stats)
    elif isinstance(inline_stats, list):
        candidate_records.extend([r for r in inline_stats if isinstance(r, dict)])

    inline_logs = player.get("match_logs") or []
    all_logs = list(match_logs or []) + (list(inline_logs) if isinstance(inline_logs, list) else [])

    primary = _select_primary_stat(candidate_records)
    has_primary = primary is not None and _count_populated(primary) > 0
    if not has_primary and all_logs:
        primary = _aggregate_from_logs(all_logs)
        has_primary = _count_populated(primary) > 0

    if not has_primary:
        return to_json_safe(
            {
                "player_id": player_id,
                "full_name": full_name,
                "role": role,
                "bowling_type": player.get("bowling_type"),
                "availability_status": player.get("availability_status") or "Available",
                "is_captain": bool(player.get("is_captain")),
                "is_vice_captain": bool(player.get("is_vice_captain")),
                "is_overseas": bool(player.get("is_overseas")),
                "data_status": "unavailable",
                "status_label": "Data unavailable",
                "provenance": "none",
                "season": None,
                "format": None,
                "rating": None,
                "batting_score": None,
                "bowling_score": None,
                "keeping_score": None,
                "data_coverage_pct": 0.0,
                "recorded_stats": None,
                "derived_metrics": None,
                "rating_factors": [],
                "radar_metrics": [],
                "phase_heatmap": [],
                "form_series": [],
                "insights": [
                    f"Data unavailable for {full_name}. Import player statistics or match logs to unlock ratings and tactical insights."
                ],
            }
        )

    assert primary is not None
    # ---- Extract recorded values ----
    matches = _num(primary, "matches")
    inn_bat = _num(primary, "innings_batted")
    runs = _num(primary, "runs")
    balls = _num(primary, "balls_faced")
    not_outs = _num(primary, "not_outs")
    fours = _num(primary, "fours")
    sixes = _num(primary, "sixes")
    dots_faced = _num(primary, "dot_balls_faced")
    rec_bat_avg = _num(primary, "batting_avg")
    rec_sr = _num(primary, "strike_rate")

    pp_runs = _num(primary, "pp_runs")
    pp_balls = _num(primary, "pp_balls")
    _rec_pp_sr = _num(primary, "pp_sr")
    pp_sr = _rec_pp_sr if _rec_pp_sr is not None else (round(pp_runs / pp_balls * 100.0, 2) if (pp_runs is not None and pp_balls is not None and pp_balls > 0) else None)
    mid_runs = _num(primary, "mid_runs")
    mid_balls = _num(primary, "mid_balls")
    _rec_mid_sr = _num(primary, "mid_sr")
    mid_sr = _rec_mid_sr if _rec_mid_sr is not None else (round(mid_runs / mid_balls * 100.0, 2) if (mid_runs is not None and mid_balls is not None and mid_balls > 0) else None)
    death_runs = _num(primary, "death_runs")
    death_balls = _num(primary, "death_balls")
    _rec_death_sr = _num(primary, "death_sr")
    death_sr = _rec_death_sr if _rec_death_sr is not None else (round(death_runs / death_balls * 100.0, 2) if (death_runs is not None and death_balls is not None and death_balls > 0) else None)

    vs_pace_avg = _num(primary, "vs_pace_avg")
    vs_pace_sr = _num(primary, "vs_pace_sr")
    vs_spin_avg = _num(primary, "vs_spin_avg")
    vs_spin_sr = _num(primary, "vs_spin_sr")

    inn_bowl = _num(primary, "innings_bowled")
    overs_bowled = _num(primary, "overs_bowled")
    runs_conceded = _num(primary, "runs_conceded")
    wickets = _num(primary, "wickets")
    rec_bowl_avg = _num(primary, "bowling_avg")
    rec_econ = _num(primary, "economy_rate")
    rec_bowl_sr = _num(primary, "bowling_sr")
    dots_bowled = _num(primary, "dot_balls_bowled")
    wides = _num(primary, "wides")
    no_balls = _num(primary, "no_balls")
    pp_econ = _num(primary, "pp_econ")
    pp_wickets = _num(primary, "pp_wickets")
    mid_econ = _num(primary, "mid_econ")
    mid_wickets = _num(primary, "mid_wickets")
    death_econ = _num(primary, "death_econ")
    death_wickets = _num(primary, "death_wickets")
    vs_lhb_econ = _num(primary, "vs_lhb_econ")
    vs_rhb_econ = _num(primary, "vs_rhb_econ")

    catches = _num(primary, "catches")
    stumpings = _num(primary, "stumpings")
    run_outs = _num(primary, "run_outs")

    # ---- Calculated batting metrics ----
    dismissals = None
    if inn_bat is not None:
        dismissals = max(0.0, inn_bat - (not_outs or 0.0))
    bat_avg = rec_bat_avg
    if bat_avg is None and runs is not None and dismissals is not None and dismissals > 0:
        bat_avg = round(runs / dismissals, 2)
    elif bat_avg is None and runs is not None and inn_bat is not None and inn_bat > 0 and not_outs is None:
        bat_avg = round(runs / inn_bat, 2)

    strike_rate = rec_sr
    if strike_rate is None and runs is not None and balls is not None and balls > 0:
        strike_rate = round((runs / balls) * 100.0, 2)

    boundary_pct = None
    boundary_dependency = None
    if runs is not None and runs > 0 and (fours is not None or sixes is not None):
        b_runs = 4.0 * (fours or 0.0) + 6.0 * (sixes or 0.0)
        boundary_pct = round(b_runs / runs * 100.0, 2)
        boundary_dependency = boundary_pct

    boundary_ball_pct = None
    if balls is not None and balls > 0 and (fours is not None or sixes is not None):
        boundary_ball_pct = round(((fours or 0.0) + (sixes or 0.0)) / balls * 100.0, 2)

    bat_dot_pct = None
    if balls is not None and balls > 0 and dots_faced is not None:
        bat_dot_pct = round(dots_faced / balls * 100.0, 2)

    dismissal_freq = None
    if balls is not None and dismissals is not None and dismissals > 0:
        dismissal_freq = round(balls / dismissals, 2)

    power_hitting_index = None
    if balls is not None and balls > 0 and (sixes is not None or fours is not None):
        six_rate = (sixes or 0.0) / balls  # e.g., 0.08 = 1 six every 12.5 balls
        s_six = _norm(six_rate, 0.01, 0.11) or 0.0
        s_bnd = _norm(boundary_pct, 30.0, 80.0) if boundary_pct is not None else s_six
        power_hitting_index = round(_clamp(0.55 * s_six + 0.45 * s_bnd), 1)
    elif boundary_pct is not None:
        power_hitting_index = round(_norm(boundary_pct, 30.0, 80.0) or 0.0, 1)

    batting_efficiency, _ = _weighted_avg(
        [
            (_norm(bat_avg, 12.0, 50.0), 0.50),
            (_norm(strike_rate, 95.0, 180.0), 0.50),
        ]
    )

    pressure_batting = None
    if death_sr is not None:
        pressure_batting = round(_norm(death_sr, 115.0, 210.0) or 0.0, 1)

    # ---- Calculated bowling metrics ----
    exact_balls = primary.get("_exact_bowl_balls")
    bowl_balls = int(exact_balls) if exact_balls is not None else overs_to_balls(overs_bowled)
    bowl_overs_true = bowl_balls / 6.0 if bowl_balls > 0 else 0.0

    economy = rec_econ
    if economy is None and runs_conceded is not None and bowl_overs_true > 0:
        economy = round(runs_conceded / bowl_overs_true, 2)

    bowl_avg = rec_bowl_avg
    if bowl_avg is None and runs_conceded is not None and wickets is not None and wickets > 0:
        bowl_avg = round(runs_conceded / wickets, 2)

    bowl_sr = rec_bowl_sr
    if bowl_sr is None and bowl_balls > 0 and wickets is not None and wickets > 0:
        bowl_sr = round(bowl_balls / wickets, 2)

    bowl_dot_pct = None
    if bowl_balls > 0 and dots_bowled is not None:
        bowl_dot_pct = round(dots_bowled / bowl_balls * 100.0, 2)

    wickets_per_match = None
    denom_m = inn_bowl if (inn_bowl and inn_bowl > 0) else matches
    if wickets is not None and denom_m and denom_m > 0:
        wickets_per_match = round(wickets / denom_m, 2)

    extras_per_over = None
    if bowl_overs_true > 0 and (wides is not None or no_balls is not None):
        extras_per_over = round(((wides or 0.0) + (no_balls or 0.0)) / bowl_overs_true, 2)

    wicket_taking_ability, _ = _weighted_avg(
        [
            (_norm(wickets_per_match, 0.3, 2.0), 0.55),
            (_norm(bowl_sr, 10.0, 28.0, invert=True), 0.45),
        ]
    )

    bowling_effectiveness, _ = _weighted_avg(
        [
            (_norm(economy, 5.5, 11.2, invert=True), 0.45),
            (_norm(wickets_per_match, 0.3, 2.0), 0.30),
            (_norm(bowl_sr, 10.0, 28.0, invert=True), 0.25),
        ]
    )

    death_bowling_eff = None
    if death_econ is not None or death_wickets is not None:
        death_bowling_eff, _ = _weighted_avg(
            [
                (_norm(death_econ, 7.0, 13.5, invert=True), 0.70),
                (_norm((death_wickets / denom_m) if (death_wickets is not None and denom_m and denom_m > 0) else None, 0.1, 1.2), 0.30),
            ]
        )

    pressure_bowling = None
    if death_bowling_eff is not None or bowl_dot_pct is not None:
        pressure_bowling, _ = _weighted_avg(
            [
                (death_bowling_eff, 0.60),
                (_norm(bowl_dot_pct, 22.0, 52.0), 0.40),
            ]
        )

    # ---- Wicket-Keeper metrics ----
    total_dismissals = None
    dismissals_per_match = None
    if catches is not None or stumpings is not None:
        total_dismissals = int((catches or 0.0) + (stumpings or 0.0))
        if matches and matches > 0:
            dismissals_per_match = round(total_dismissals / matches, 2)
    keeping_score, _ = _weighted_avg(
        [
            (_norm(dismissals_per_match, 0.2, 1.4), 0.75),
            (_norm(stumpings, 0.0, 15.0) if stumpings is not None else None, 0.25),
        ]
    )

    # ---- Match-log Form & Consistency ----
    form_info = _compute_form_and_consistency(all_logs, bat_avg)

    # ---- Role-Specific Rating Formula (Explicitly Distinct!) ----
    rating_factors: list[dict[str, Any]] = []

    def _add_factor(label: str, weight_pct: float, score: float | None, raw_val: Any, explanation: str) -> tuple[float | None, float]:
        rating_factors.append(
            {
                "factor": label,
                "weight_pct": weight_pct,
                "score": round(score, 1) if score is not None else None,
                "raw_value": raw_val,
                "explanation": explanation if score is not None else f"{label}: Data unavailable.",
            }
        )
        return score, weight_pct

    bat_component_score = batting_efficiency
    bowl_component_score = bowling_effectiveness

    if role == "Batter":
        weighted_spec = [
            _add_factor("Batting Efficiency", 35, batting_efficiency, f"Avg {bat_avg} / SR {strike_rate}" if bat_avg is not None or strike_rate is not None else None, "Composite of recorded batting average and strike rate."),
            _add_factor("Strike Rate Impact", 20, _norm(strike_rate, 95.0, 180.0), strike_rate, "T20 scoring tempo benchmarked from 95 (0) to 180 (100)."),
            _add_factor("Power-Hitting Index", 15, power_hitting_index, f"Bnd% {boundary_pct}" if boundary_pct is not None else None, "Six frequency and boundary run share."),
            _add_factor("Run-Scoring Consistency", 15, form_info["run_consistency"], form_info["log_count"] if form_info["run_consistency"] is not None else None, "Inverse coefficient of variation across match logs (>=3 logs)."),
            _add_factor("Phase & Pressure Performance", 15, pressure_batting if pressure_batting is not None else _norm(pp_sr, 100.0, 175.0), f"Death SR {death_sr}" if death_sr is not None else (f"PP SR {pp_sr}" if pp_sr is not None else None), "Death-over or Powerplay strike-rate pressure output."),
        ]
    elif role == "Bowler":
        weighted_spec = [
            _add_factor("Economy Control", 32, _norm(economy, 5.5, 11.2, invert=True), economy, "Runs conceded per over benchmarked from 5.5 (100) to 11.2 (0)."),
            _add_factor("Wicket-Taking Ability", 28, wicket_taking_ability, f"{wickets_per_match} wkts/m" if wickets_per_match is not None else None, "Wickets per innings/match combined with strike rate."),
            _add_factor("Bowling Strike Rate", 15, _norm(bowl_sr, 10.0, 28.0, invert=True), bowl_sr, "Balls per wicket benchmarked from 10 (100) to 28 (0)."),
            _add_factor("Death & Dot-Ball Pressure", 15, pressure_bowling, f"Death Econ {death_econ} / Dot% {bowl_dot_pct}" if death_econ is not None or bowl_dot_pct is not None else None, "Death-over economy and dot-ball containment."),
            _add_factor("Economy Consistency", 10, form_info["economy_consistency"], form_info["log_count"] if form_info["economy_consistency"] is not None else None, "Low match-to-match economy variance (>=3 logs)."),
        ]
    elif role == "Wicket-Keeper":
        weighted_spec = [
            _add_factor("Batting Efficiency", 40, batting_efficiency, f"Avg {bat_avg} / SR {strike_rate}" if bat_avg is not None or strike_rate is not None else None, "Primary run-scoring value combining average and SR."),
            _add_factor("Strike Rate Impact", 20, _norm(strike_rate, 95.0, 180.0), strike_rate, "Tempo benchmarked for modern T20 keepers."),
            _add_factor("Glovework & Dismissals/Match", 22, keeping_score, f"{dismissals_per_match}/m ({total_dismissals} total)" if dismissals_per_match is not None else None, "Catches + stumpings per match."),
            _add_factor("Power-Hitting Index", 10, power_hitting_index, boundary_pct, "Boundary acceleration potential."),
            _add_factor("Run-Scoring Consistency", 8, form_info["run_consistency"], form_info["log_count"] if form_info["run_consistency"] is not None else None, "Match-log scoring stability (>=3 logs)."),
        ]
    else:  # All-Rounder
        dual_balance = None
        if bat_component_score is not None and bowl_component_score is not None:
            # Harmonic mean rewards genuine dual-discipline contribution
            if bat_component_score + bowl_component_score > 0:
                dual_balance = round(
                    2.0 * bat_component_score * bowl_component_score / (bat_component_score + bowl_component_score),
                    1,
                )
            else:
                dual_balance = 0.0
        weighted_spec = [
            _add_factor("Batting Contribution", 35, bat_component_score, f"Avg {bat_avg} / SR {strike_rate}" if bat_avg is not None or strike_rate is not None else None, "Batting efficiency score."),
            _add_factor("Bowling Contribution", 35, bowl_component_score, f"Econ {economy} / Wkts {int(wickets) if wickets is not None else None}" if economy is not None or wickets is not None else None, "Bowling effectiveness score."),
            _add_factor("Dual-Impact Balance", 20, dual_balance, f"{dual_balance}" if dual_balance is not None else None, "Harmonic balance bonus when contributing in both batting and bowling."),
            _add_factor("Recent Form / Consistency", 10, form_info["recent_form_score"] if form_info["recent_form_score"] is not None else form_info["run_consistency"], form_info["recent_form_trend"], "Multi-match stability from recorded match logs."),
        ]

    rating, cov_ratio = _weighted_avg(weighted_spec)
    coverage_pct = round(cov_ratio * 100.0, 1)

    if rating is None:
        data_status = "unavailable"
        status_label = "Data unavailable"
    elif coverage_pct >= 65.0:
        data_status = "recorded"
        status_label = "Verified Stats"
    else:
        data_status = "partial"
        status_label = "Partial Data"

    # ---- Radar Metrics ----
    if role == "Bowler":
        radar_metrics = [
            {"metric": "Economy", "value": _norm(economy, 5.5, 11.2, invert=True), "max": 100},
            {"metric": "Wicket-Taking", "value": wicket_taking_ability, "max": 100},
            {"metric": "Strike Rate", "value": _norm(bowl_sr, 10.0, 28.0, invert=True), "max": 100},
            {"metric": "Death Overs", "value": death_bowling_eff, "max": 100},
            {"metric": "Dot Ball %", "value": _norm(bowl_dot_pct, 22.0, 52.0), "max": 100},
            {"metric": "Consistency", "value": form_info["economy_consistency"], "max": 100},
        ]
    elif role == "All-Rounder":
        radar_metrics = [
            {"metric": "Batting", "value": bat_component_score, "max": 100},
            {"metric": "Power", "value": power_hitting_index, "max": 100},
            {"metric": "Bowling", "value": bowl_component_score, "max": 100},
            {"metric": "Economy", "value": _norm(economy, 5.5, 11.2, invert=True), "max": 100},
            {"metric": "Wickets", "value": wicket_taking_ability, "max": 100},
            {"metric": "Form", "value": form_info["recent_form_score"], "max": 100},
        ]
    else:
        radar_metrics = [
            {"metric": "Efficiency", "value": batting_efficiency, "max": 100},
            {"metric": "Strike Rate", "value": _norm(strike_rate, 95.0, 180.0), "max": 100},
            {"metric": "Power", "value": power_hitting_index, "max": 100},
            {"metric": "Death Overs", "value": pressure_batting, "max": 100},
            {"metric": "Consistency", "value": form_info["run_consistency"], "max": 100},
            {"metric": "Form", "value": form_info["recent_form_score"], "max": 100},
        ]
        if role == "Wicket-Keeper":
            radar_metrics.append({"metric": "Glovework", "value": keeping_score, "max": 100})

    # ---- Phase Heatmap ----
    phase_heatmap = []
    for phase_name, p_sr, p_runs, p_balls, p_econ, p_wkts in (
        ("Powerplay (1-6)", pp_sr, pp_runs, pp_balls, pp_econ, pp_wickets),
        ("Middle (7-15)", mid_sr, mid_runs, mid_balls, mid_econ, mid_wickets),
        ("Death (16-20)", death_sr, death_runs, death_balls, death_econ, death_wickets),
    ):
        phase_heatmap.append(
            {
                "phase": phase_name,
                "bat_runs": int(p_runs) if p_runs is not None else None,
                "bat_balls": int(p_balls) if p_balls is not None else None,
                "bat_sr": safe_float(p_sr, 1),
                "bat_score": _norm(p_sr, 100.0, 195.0) if p_sr is not None else None,
                "bowl_econ": safe_float(p_econ, 2),
                "bowl_wickets": int(p_wkts) if p_wkts is not None else None,
                "bowl_score": _norm(p_econ, 5.5, 12.5, invert=True) if p_econ is not None else None,
            }
        )

    # ---- Evidence-Backed Insights ----
    insights: list[str] = []
    if role in ("Batter", "Wicket-Keeper", "All-Rounder") and strike_rate is not None and bat_avg is not None:
        if strike_rate >= 145 and bat_avg >= 28:
            insights.append(f"High-impact T20 batter profile: averages {bat_avg} at a strike rate of {strike_rate}.")
        elif strike_rate < 120:
            insights.append(f"Anchor-style tempo (SR {strike_rate}); pairs best alongside aggressive boundary hitters.")
    if boundary_pct is not None and boundary_pct >= 62:
        insights.append(f"High boundary dependency ({boundary_pct}% of runs from fours and sixes).")
    if death_sr is not None and death_sr >= 165:
        insights.append(f"Elite death-overs finisher signal (Death SR {death_sr}).")
    if role in ("Bowler", "All-Rounder") and economy is not None:
        if economy <= 7.2:
            insights.append(f"Strong run-containment bowler with economy of {economy}.")
        elif economy >= 9.5:
            insights.append(f"Concedes runs quickly (Econ {economy}); use strategically based on matchups.")
    if death_econ is not None and death_econ <= 8.8:
        insights.append(f"Reliable death-over option (Death Econ {death_econ}).")
    if vs_pace_sr is not None and vs_spin_sr is not None:
        diff = vs_pace_sr - vs_spin_sr
        if diff >= 20:
            insights.append(f"Prefers pace ({vs_pace_sr} SR) over spin ({vs_spin_sr} SR) — + {round(diff, 1)} SR gap.")
        elif diff <= -20:
            insights.append(f"Dominates spin ({vs_spin_sr} SR) over pace ({vs_pace_sr} SR) — +{round(-diff, 1)} SR gap.")
    if vs_lhb_econ is not None and vs_rhb_econ is not None:
        if vs_lhb_econ + 1.0 < vs_rhb_econ:
            insights.append(f"Stronger matchup vs Left-Hand Batters (Econ {vs_lhb_econ} vs {vs_rhb_econ} vs RHB).")
        elif vs_rhb_econ + 1.0 < vs_lhb_econ:
            insights.append(f"Stronger matchup vs Right-Hand Batters (Econ {vs_rhb_econ} vs {vs_lhb_econ} vs LHB).")
    if form_info["recent_form_trend"]:
        insights.append(f"Recent form trend is {form_info['recent_form_trend']} across {form_info['log_count']} recorded match log(s).")
    if role == "Wicket-Keeper" and dismissals_per_match is not None:
        insights.append(f"Recorded {total_dismissals} keeping dismissals ({dismissals_per_match} per match).")
    if not insights:
        insights.append(f"Evaluated on {coverage_pct}% metric coverage from recorded statistics ({primary.get('season') or 'Overall'} {primary.get('format') or 'T20'}).")

    return to_json_safe(
        {
            "player_id": player_id,
            "full_name": full_name,
            "role": role,
            "bowling_type": player.get("bowling_type"),
            "availability_status": player.get("availability_status") or "Available",
            "is_captain": bool(player.get("is_captain")),
            "is_vice_captain": bool(player.get("is_vice_captain")),
            "is_overseas": bool(player.get("is_overseas")),
            "data_status": data_status,
            "status_label": status_label,
            "provenance": "calculated_from_recorded",
            "season": primary.get("season") or "Overall",
            "format": primary.get("format") or "T20",
            "rating": rating,
            "batting_score": bat_component_score,
            "bowling_score": bowl_component_score,
            "keeping_score": keeping_score,
            "data_coverage_pct": coverage_pct,
            "recorded_stats": {
                "matches": int(matches) if matches is not None else None,
                "runs": int(runs) if runs is not None else None,
                "balls_faced": int(balls) if balls is not None else None,
                "fours": int(fours) if fours is not None else None,
                "sixes": int(sixes) if sixes is not None else None,
                "overs_bowled": safe_float(overs_bowled, 1),
                "runs_conceded": int(runs_conceded) if runs_conceded is not None else None,
                "wickets": int(wickets) if wickets is not None else None,
                "catches": int(catches) if catches is not None else None,
                "stumpings": int(stumpings) if stumpings is not None else None,
                "run_outs": int(run_outs) if run_outs is not None else None,
            },
            "derived_metrics": {
                "batting_avg": safe_float(bat_avg, 2),
                "strike_rate": safe_float(strike_rate, 2),
                "boundary_pct": boundary_pct,
                "boundary_ball_pct": boundary_ball_pct,
                "dot_ball_pct_bat": bat_dot_pct,
                "dismissal_frequency": dismissal_freq,
                "batting_efficiency": batting_efficiency,
                "power_hitting_index": power_hitting_index,
                "boundary_dependency": boundary_dependency,
                "pressure_batting": pressure_batting,
                "run_consistency": form_info["run_consistency"],
                "economy_rate": safe_float(economy, 2),
                "bowling_avg": safe_float(bowl_avg, 2),
                "bowling_sr": safe_float(bowl_sr, 2),
                "dot_ball_pct_bowl": bowl_dot_pct,
                "wickets_per_match": wickets_per_match,
                "extras_per_over": extras_per_over,
                "bowling_effectiveness": bowling_effectiveness,
                "wicket_taking_ability": wicket_taking_ability,
                "death_bowling_effectiveness": death_bowling_eff,
                "pressure_bowling": pressure_bowling,
                "economy_consistency": form_info["economy_consistency"],
                "total_dismissals": total_dismissals,
                "dismissals_per_match": dismissals_per_match,
                "recent_form_score": form_info["recent_form_score"],
                "recent_form_trend": form_info["recent_form_trend"],
                "last5_runs_avg": form_info["last5_runs_avg"],
                "last5_econ": form_info["last5_econ"],
                "last5_wickets": form_info["last5_wickets"],
                "vs_pace_avg": safe_float(vs_pace_avg, 2),
                "vs_pace_sr": safe_float(vs_pace_sr, 2),
                "vs_spin_avg": safe_float(vs_spin_avg, 2),
                "vs_spin_sr": safe_float(vs_spin_sr, 2),
                "vs_lhb_econ": safe_float(vs_lhb_econ, 2),
                "vs_rhb_econ": safe_float(vs_rhb_econ, 2),
                "pp_sr": safe_float(pp_sr, 2),
                "mid_sr": safe_float(mid_sr, 2),
                "death_sr": safe_float(death_sr, 2),
                "pp_econ": safe_float(pp_econ, 2),
                "mid_econ": safe_float(mid_econ, 2),
                "death_econ": safe_float(death_econ, 2),
            },
            "rating_factors": rating_factors,
            "radar_metrics": radar_metrics,
            "phase_heatmap": phase_heatmap,
            "form_series": form_info["form_series"],
            "insights": insights,
        }
    )


def evaluate_players_batch(players_payload: list[dict[str, Any]]) -> dict[str, Any]:
    evaluations: list[dict[str, Any]] = []
    for item in players_payload:
        if "player" in item and isinstance(item["player"], dict):
            ev = evaluate_player(
                player=item["player"],
                stats_records=item.get("stats_records") or item.get("stats"),
                match_logs=item.get("match_logs"),
            )
        else:
            ev = evaluate_player(
                player=item,
                stats_records=item.get("stats_records"),
                match_logs=item.get("match_logs"),
            )
        evaluations.append(ev)

    ranked = sorted(
        evaluations,
        key=lambda e: (e["rating"] is None, -(e["rating"] or 0.0)),
    )
    available_count = sum(1 for e in evaluations if e["data_status"] != "unavailable")
    return to_json_safe(
        {
            "total": len(evaluations),
            "with_stats_count": available_count,
            "unavailable_count": len(evaluations) - available_count,
            "evaluations": ranked,
        }
    )
