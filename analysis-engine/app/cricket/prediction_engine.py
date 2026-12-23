from __future__ import annotations

import hashlib
import math
from typing import Any

import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, brier_score_loss
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

from ..config import safe_float, to_json_safe
from .squad_intel import analyze_squad, compare_teams


def _sigmoid(z: float) -> float:
    z = max(-10.0, min(10.0, z))
    return 1.0 / (1.0 + math.exp(-z))


def _is_pbks_team(name: Any) -> bool:
    s = str(name or "").strip().upper()
    return s in ("PBKS", "PUNJAB KINGS", "KXIP", "KINGS XI PUNJAB")


def _finite_float(val: Any, default: float = 0.0) -> float:
    try:
        f = float(val)
        return f if math.isfinite(f) else default
    except (TypeError, ValueError):
        return default


def _edge_label(pbks_val: float | None, opp_val: float | None) -> str:
    if pbks_val is None or opp_val is None:
        return "Unavailable"
    if pbks_val - opp_val >= 4.0:
        return "PBKS"
    if opp_val - pbks_val >= 4.0:
        return "Opponent"
    return "Even"


def _compute_middle_overs_score(intel: dict[str, Any]) -> float | None:
    vals: list[float] = []
    for ev in intel.get("players") or []:
        dm = ev.get("derived_metrics") or {}
        if dm.get("mid_sr") is not None:
            mid_sr = _finite_float(dm["mid_sr"], float("nan"))
            if math.isfinite(mid_sr):
                vals.append(min(100.0, max(0.0, (mid_sr - 95.0) / 80.0 * 100.0)))
        if dm.get("mid_econ") is not None:
            mid_econ = _finite_float(dm["mid_econ"], float("nan"))
            if math.isfinite(mid_econ):
                vals.append(min(100.0, max(0.0, (10.5 - mid_econ) / 4.8 * 100.0)))
    if vals:
        return round(float(np.mean(vals)), 1)
    return safe_float(intel.get("middle_batting"), 1)


def _compute_monte_carlo_ci(
    final_prob: float,
    pbks_win_prob: float,
    data_coverage_pct: float,
    hist_count: int,
    seed_key: str,
) -> tuple[float, float]:
    """Deterministic seeded Monte Carlo 90% uncertainty interval in [2.0, 98.0]."""
    seed = int(hashlib.sha256(seed_key.encode("utf-8")).hexdigest()[:8], 16)
    rng = np.random.default_rng(seed)

    cov_frac = max(0.0, min(1.0, _finite_float(data_coverage_pct, 0.0) / 100.0))
    hist_frac = max(0.0, min(1.0, max(0, hist_count) / 40.0))
    # Uncertainty strictly shrinks as coverage and historical sample size increase
    logit_sigma = max(0.14, 0.82 - 0.36 * cov_frac - 0.26 * hist_frac)

    p_clamped = max(1e-6, min(1.0 - 1e-6, _finite_float(final_prob, 0.5)))
    center_logit = math.log(p_clamped / (1.0 - p_clamped))
    draws_logit = rng.normal(loc=center_logit, scale=logit_sigma, size=2000)
    draws_prob = 1.0 / (1.0 + np.exp(-np.clip(draws_logit, -10.0, 10.0)))

    ci_low_raw = float(np.percentile(draws_prob, 5.0)) * 100.0
    ci_high_raw = float(np.percentile(draws_prob, 95.0)) * 100.0
    ci_low = round(max(2.0, min(pbks_win_prob, ci_low_raw)), 1)
    ci_high = round(min(98.0, max(pbks_win_prob, ci_high_raw)), 1)
    return ci_low, ci_high


def _fit_leak_free_ml(
    historical_matches: list[dict[str, Any]],
    current_pitch: str,
    current_toss_winner: str | None,
    current_toss_decision: str | None,
    current_dew: bool,
) -> tuple[float | None, dict[str, Any] | None]:
    """
    Strictly chronological, leak-free ML calibration using ONLY matches < t to build features for match t.
    Requires >= 20 valid completed matches with identifiable team_a, team_b, winner.
    """
    valid: list[dict[str, Any]] = []
    for m in historical_matches:
        if not isinstance(m, dict):
            continue
        ta = str(m.get("team_a") or "").strip().upper()
        tb = str(m.get("team_b") or "").strip().upper()
        w = str(m.get("winner") or "").strip().upper()
        if not ta or not tb or not w or w in ("TIE", "NO RESULT", "NR", "DRAW"):
            continue
        if w not in (ta, tb):
            # Support code vs full name fallback for PBKS
            if _is_pbks_team(w) and _is_pbks_team(ta):
                w = ta
            elif _is_pbks_team(w) and _is_pbks_team(tb):
                w = tb
            else:
                continue
        valid.append({**m, "_ta": ta, "_tb": tb, "_w": w})

    if len(valid) < 20:
        return None, None

    # Sort chronologically ascending
    valid.sort(key=lambda m: (m.get("match_date") is None, str(m.get("match_date") or "9999-12-31")))

    # Incremental Elo / Win-Rate state (strictly updated AFTER recording features for match t!)
    elo: dict[str, float] = {}
    team_wins: dict[str, int] = {}
    team_games: dict[str, int] = {}
    toss_chase_wins = 0
    toss_chase_games = 0
    X_rows: list[list[float]] = []
    y_rows: list[int] = []
    k_factor = 24.0

    for m in valid:
        ta, tb, w = m["_ta"], m["_tb"], m["_w"]
        ra = elo.get(ta, 1500.0)
        rb = elo.get(tb, 1500.0)
        wa = (team_wins.get(ta, 0) + 1.5) / (team_games.get(ta, 0) + 3.0)
        wb = (team_wins.get(tb, 0) + 1.5) / (team_games.get(tb, 0) + 3.0)

        tw = str(m.get("toss_winner") or "").strip().upper()
        td = str(m.get("toss_decision") or "").strip().lower()
        toss_adv_a = 0.0
        if tw == ta:
            toss_adv_a = 1.0 if ("bowl" in td or "field" in td) else 0.35
        elif tw == tb:
            toss_adv_a = -1.0 if ("bowl" in td or "field" in td) else -0.35

        pitch_str = str(m.get("pitch_type") or "Balanced").lower()
        pitch_chase = 1.0 if ("batting" in pitch_str or "flat" in pitch_str) else (-0.5 if "slow" in pitch_str else 0.0)

        # Features for match t strictly from state < t
        X_rows.append([(ra - rb) / 200.0, wa - wb, toss_adv_a, pitch_chase])
        y_rows.append(1 if w == ta else 0)

        # Update ratings strictly AFTER match t
        rating_diff = max(-2000.0, min(2000.0, rb - ra))
        exp_a = 1.0 / (1.0 + 10.0 ** (rating_diff / 400.0))
        res_a = 1.0 if w == ta else 0.0
        elo[ta] = ra + k_factor * (res_a - exp_a)
        elo[tb] = rb + k_factor * ((1.0 - res_a) - (1.0 - exp_a))
        team_games[ta] = team_games.get(ta, 0) + 1
        team_games[tb] = team_games.get(tb, 0) + 1
        if w == ta:
            team_wins[ta] = team_wins.get(ta, 0) + 1
        else:
            team_wins[tb] = team_wins.get(tb, 0) + 1
        if tw in (ta, tb) and ("bowl" in td or "field" in td):
            toss_chase_games += 1
            if w == tw:
                toss_chase_wins += 1

    X = np.nan_to_num(np.array(X_rows, dtype=float), nan=0.0, posinf=0.0, neginf=0.0)
    y = np.array(y_rows, dtype=int)
    if len(np.unique(y)) < 2:
        return None, None

    # Time-ordered holdout split (last 25%, min 5 matches)
    split = max(12, int(len(X) * 0.75))
    if split >= len(X) - 2:
        split = len(X) - 5

    X_train, y_train = X[:split], y[:split]
    X_val, y_val = X[split:], y[split:]
    if len(np.unique(y_train)) < 2 or len(y_val) < 3:
        return None, None

    model = make_pipeline(StandardScaler(), LogisticRegression(C=0.6, max_iter=500))
    model.fit(X_train, y_train)
    val_probs = model.predict_proba(X_val)[:, 1]
    val_brier = float(brier_score_loss(y_val, val_probs))
    val_acc = float(accuracy_score(y_val, (val_probs >= 0.5).astype(int)))

    # Refit on all chronological matches for current inference
    full_model = make_pipeline(StandardScaler(), LogisticRegression(C=0.6, max_iter=500))
    full_model.fit(X, y)

    # Current PBKS vs average opponent Elo
    pbks_keys = [k for k in elo if _is_pbks_team(k)]
    pbks_elo = float(np.mean([elo[k] for k in pbks_keys])) if pbks_keys else 1500.0
    opp_keys = [k for k in elo if not _is_pbks_team(k)]
    opp_elo = float(np.mean([elo[k] for k in opp_keys])) if opp_keys else 1500.0
    pbks_wr = (
        sum(team_wins.get(k, 0) for k in pbks_keys) + 1.5
    ) / (sum(team_games.get(k, 0) for k in pbks_keys) + 3.0)
    opp_wr = 0.5

    cur_toss_adv = 0.0
    if current_toss_winner:
        td_low = str(current_toss_decision or "").lower()
        is_bowl = "bowl" in td_low or "field" in td_low
        if _is_pbks_team(current_toss_winner):
            cur_toss_adv = 1.0 if (is_bowl or current_dew) else 0.35
        else:
            cur_toss_adv = -1.0 if (is_bowl or current_dew) else -0.35

    cp_low = str(current_pitch or "Balanced").lower()
    cur_pitch_chase = 1.0 if ("batting" in cp_low or "flat" in cp_low) else (-0.5 if "slow" in cp_low else 0.0)

    x_now = np.array([[(pbks_elo - opp_elo) / 200.0, pbks_wr - opp_wr, cur_toss_adv, cur_pitch_chase]], dtype=float)
    ml_prob = float(full_model.predict_proba(x_now)[0, 1])

    val_metrics = {
        "training_matches": len(X_train),
        "validation_matches": len(X_val),
        "total_historical_matches": len(valid),
        "holdout_brier_score": round(val_brier, 4),
        "holdout_accuracy_pct": round(val_acc * 100.0, 1),
        "pbks_elo": round(pbks_elo, 1),
        "opponent_baseline_elo": round(opp_elo, 1),
        "chase_win_rate_after_toss_pct": round(toss_chase_wins / toss_chase_games * 100.0, 1) if toss_chase_games > 0 else None,
        "validation_method": "chronological_holdout_no_leakage",
    }
    return ml_prob, val_metrics


def predict_pre_match(
    pbks_xi: list[dict[str, Any]],
    opponent_xi: list[dict[str, Any]],
    venue: str = "",
    pitch_type: str = "Balanced",
    weather: str = "Clear",
    dew_factor: bool = False,
    toss_winner: str | None = None,
    toss_decision: str | None = None,
    historical_matches: list[dict[str, Any]] | None = None,
    h2h_records: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    pbks_intel = analyze_squad(pbks_xi)
    opp_intel = analyze_squad(opponent_xi)

    # HARD GUARDRAIL: Never emit a bogus static prediction when either squad has 0 players!
    if pbks_intel["player_count"] == 0 or opp_intel["player_count"] == 0:
        missing_side = "missing_opponent_squad" if opp_intel["player_count"] == 0 else "missing_pbks_squad"
        reason = (
            "Upload the opponent team's Excel file (squad and/or player stats) so KINGSIQ can perform deep statistical and AI matchup analysis."
            if missing_side == "missing_opponent_squad"
            else "Upload the PBKS Excel squad file first so KINGSIQ can run matchup analysis."
        )
        return to_json_safe(
            {
                "can_predict": False,
                "analysis_readiness": missing_side,
                "blocking_reason": reason,
                "model_version": "kingsiq-stat-v1.0",
                "provenance": "model_estimate",
                "is_preliminary": True,
                "preliminary_reason": reason,
                "confidence_score": 0.0,
                "data_coverage_pct": 0.0,
                "historical_matches_used": len(historical_matches or []),
                "pbks_player_count": pbks_intel["player_count"],
                "opponent_player_count": opp_intel["player_count"],
                "venue": venue or "Unspecified",
                "pitch_type": pitch_type,
                "weather": weather,
                "dew_factor": bool(dew_factor),
                "toss_winner": toss_winner,
                "toss_decision": toss_decision,
                "pbks_win_prob": None,
                "opponent_win_prob": None,
                "win_prob_ci_low": None,
                "win_prob_ci_high": None,
                "phase_advantage": None,
                "batting_advantage": "Data unavailable",
                "bowling_advantage": "Data unavailable",
                "factor_contributions": [],
                "key_matchups": [],
                "major_strengths": [],
                "potential_weaknesses": [],
                "important_factors": [],
                "validation_metrics": None,
                "comparison": None,
            }
        )

    comp = compare_teams(pbks_xi, opponent_xi, h2h_records=h2h_records)

    data_coverage_pct = round(
        0.5 * (float(pbks_intel["data_coverage_pct"]) + float(opp_intel["data_coverage_pct"])),
        1,
    )

    factor_contributions: list[dict[str, Any]] = []
    logit = 0.0

    def _add_logit(name: str, delta: float, detail: str) -> None:
        nonlocal logit
        safe_delta = _finite_float(delta, 0.0)
        logit += safe_delta
        # Approximate marginal impact on probability near 50% (delta * 25%)
        approx_pct = round(safe_delta * 25.0, 1)
        factor_contributions.append({
            "factor": name,
            "logit_delta": round(safe_delta, 4),
            "impact_pbks_pct": approx_pct,
            "explanation": detail,
        })

    # 1. Batting strength differential
    pb_bat = pbks_intel["batting_strength"]
    op_bat = opp_intel["batting_strength"]
    if pb_bat is not None and op_bat is not None:
        diff = pb_bat - op_bat
        _add_logit("Batting Strength", diff * 0.028, f"PBKS {pb_bat} vs Opponent {op_bat} (diff {diff:+.1f}).")
        batting_adv = "PBKS" if diff >= 4 else ("Opponent" if diff <= -4 else "Even")
    else:
        batting_adv = "Data unavailable"
        factor_contributions.append({
            "factor": "Batting Strength",
            "logit_delta": 0.0,
            "impact_pbks_pct": 0.0,
            "explanation": "Data unavailable for one or both teams — neutral baseline applied.",
        })

    # 2. Bowling strength differential
    pb_bowl = pbks_intel["bowling_strength"]
    op_bowl = opp_intel["bowling_strength"]
    if pb_bowl is not None and op_bowl is not None:
        diff = pb_bowl - op_bowl
        _add_logit("Bowling Strength", diff * 0.028, f"PBKS {pb_bowl} vs Opponent {op_bowl} (diff {diff:+.1f}).")
        bowling_adv = "PBKS" if diff >= 4 else ("Opponent" if diff <= -4 else "Even")
    else:
        bowling_adv = "Data unavailable"
        factor_contributions.append({
            "factor": "Bowling Strength",
            "logit_delta": 0.0,
            "impact_pbks_pct": 0.0,
            "explanation": "Data unavailable for one or both teams — neutral baseline applied.",
        })

    # 3. All-rounder & squad balance (damped when roster-only so names/roles alone never swing wildly)
    bal_diff = float(pbks_intel["balance_score"]) - float(opp_intel["balance_score"])
    if abs(bal_diff) > 0.1:
        if data_coverage_pct <= 0.0:
            bal_delta = max(-0.25, min(0.25, bal_diff * 0.005))
            _add_logit(
                "Squad Balance (Roster Only)",
                bal_delta,
                f"Structural balance only (no player stats yet): PBKS {pbks_intel['balance_score']} vs Opponent {opp_intel['balance_score']}.",
            )
        else:
            _add_logit(
                "Squad Balance",
                bal_diff * 0.012,
                f"PBKS balance {pbks_intel['balance_score']} vs Opponent {opp_intel['balance_score']}.",
            )

    # 4. Recent form
    pb_form = pbks_intel["recent_form_score"]
    op_form = opp_intel["recent_form_score"]
    if pb_form is not None and op_form is not None:
        f_diff = pb_form - op_form
        _add_logit("Recent Form", f_diff * 0.015, f"PBKS form {pb_form} vs Opponent {op_form}.")

    # 5. Pitch-Style Synergy
    p_low = str(pitch_type or "Balanced").strip().lower()
    axes_map = {a["axis"]: a for a in comp["axes"]}
    spin_axis = axes_map.get("spin_attack", {})
    pace_axis = axes_map.get("pace_attack", {})
    if "spin" in p_low or "slow" in p_low:
        if spin_axis.get("pbks") is not None and spin_axis.get("opponent") is not None:
            s_diff = float(spin_axis["pbks"]) - float(spin_axis["opponent"])
            _add_logit("Pitch-Spin Synergy", s_diff * 0.022, f"{pitch_type} surface amplifies spin attack differential ({s_diff:+.1f}).")
        else:
            cnt_diff = int(pbks_intel["spin_options"]) - int(opp_intel["spin_options"])
            _add_logit("Pitch-Spin Depth", cnt_diff * 0.11, f"{pitch_type} favors extra spin options (PBKS {pbks_intel['spin_options']} vs Opp {opp_intel['spin_options']}).")
    elif "pace" in p_low or "green" in p_low or "seam" in p_low:
        if pace_axis.get("pbks") is not None and pace_axis.get("opponent") is not None:
            pa_diff = float(pace_axis["pbks"]) - float(pace_axis["opponent"])
            _add_logit("Pitch-Pace Synergy", pa_diff * 0.022, f"{pitch_type} surface amplifies pace attack differential ({pa_diff:+.1f}).")
        else:
            cnt_diff = int(pbks_intel["pace_options"]) - int(opp_intel["pace_options"])
            _add_logit("Pitch-Pace Depth", cnt_diff * 0.11, f"{pitch_type} favors extra pace options (PBKS {pbks_intel['pace_options']} vs Opp {opp_intel['pace_options']}).")
    elif "batting" in p_low or "flat" in p_low:
        if pb_bat is not None and op_bat is not None:
            _add_logit("Batting-Friendly Pitch", (pb_bat - op_bat) * 0.012, "High-scoring surface increases value of batting depth & power.")

    # 6. Toss & Dew Advantage
    if toss_winner:
        tw_is_pbks = _is_pbks_team(toss_winner)
        td_low = str(toss_decision or "").strip().lower()
        is_chasing = "bowl" in td_low or "field" in td_low
        base_toss = 0.08
        if is_chasing and dew_factor:
            base_toss = 0.24
            reason = f"{toss_winner} won toss & chose to bowl with dew factor — chasing advantage."
        elif is_chasing:
            base_toss = 0.13
            reason = f"{toss_winner} won toss & chose to bowl — modest chasing advantage."
        else:
            base_toss = 0.06 if not dew_factor else -0.04
            reason = f"{toss_winner} won toss & chose to bat" + (" despite dew risk." if dew_factor else ".")
        _add_logit("Toss & Dew Factor", base_toss if tw_is_pbks else -base_toss, reason)
    elif dew_factor:
        factor_contributions.append({
            "factor": "Dew Factor",
            "logit_delta": 0.0,
            "impact_pbks_pct": 0.0,
            "explanation": "Dew expected — chasing side will gain advantage once toss is recorded.",
        })

    # 7. Bayesian-shrunk H2H win rate (ONLY if >= 3 recorded H2H matches!)
    h2h_list = [r for r in (h2h_records or []) if isinstance(r, dict) and r.get("winner")]
    if len(h2h_list) >= 3:
        wins = sum(1 for r in h2h_list if _is_pbks_team(r.get("winner")))
        # Beta(4, 4) prior shrinks small samples toward 0.50
        shrunk = (wins + 4.0) / (len(h2h_list) + 8.0)
        _add_logit(
            "Head-to-Head History",
            (shrunk - 0.5) * 1.4,
            f"Recorded H2H {wins}/{len(h2h_list)} (Bayesian shrunk rate {round(shrunk * 100, 1)}%).",
        )

    # Layer 1 Probability bounded cleanly to [0.12, 0.88]
    base_prob = min(0.88, max(0.12, _sigmoid(_finite_float(logit, 0.0))))

    # Layer 2 ML Calibration (strictly leak-free when >= 20 historical matches)
    hist_list = [m for m in (historical_matches or []) if isinstance(m, dict)]
    ml_prob, validation_metrics = _fit_leak_free_ml(
        historical_matches=hist_list,
        current_pitch=pitch_type,
        current_toss_winner=toss_winner,
        current_toss_decision=toss_decision,
        current_dew=bool(dew_factor),
    )

    if ml_prob is not None and math.isfinite(ml_prob) and validation_metrics is not None:
        # Blend ML historical signal with player-level statistical baseline
        if data_coverage_pct >= 50:
            blended_prob = 0.65 * base_prob + 0.35 * ml_prob
        else:
            blended_prob = 0.45 * base_prob + 0.55 * ml_prob
        final_prob = min(0.88, max(0.12, _finite_float(blended_prob, base_prob)))
        model_version = "kingsiq-hybrid-ml-v1.0"
        _add_logit(
            "Historical ML Calibration",
            (ml_prob - base_prob) * 1.2,
            f"Leak-free LogisticRegression calibrated on {validation_metrics['training_matches']} past matches (holdout Brier {validation_metrics['holdout_brier_score']}).",
        )
    else:
        final_prob = base_prob
        model_version = "kingsiq-stat-v1.0"

    pbks_win_prob = round(final_prob * 100.0, 1)
    opp_win_prob = round(100.0 - pbks_win_prob, 1)

    hist_count = len(hist_list)
    seed_key = (
        f"{venue}|{pitch_type}|{toss_winner}|{toss_decision}|"
        f"{pbks_intel['player_count']}|{opp_intel['player_count']}|"
        f"{round(final_prob, 5)}|{round(data_coverage_pct, 2)}|{hist_count}"
    )
    win_prob_ci_low, win_prob_ci_high = _compute_monte_carlo_ci(
        final_prob=final_prob,
        pbks_win_prob=pbks_win_prob,
        data_coverage_pct=data_coverage_pct,
        hist_count=hist_count,
        seed_key=seed_key,
    )

    pp_axis = axes_map.get("powerplay_performance", {})
    death_axis = axes_map.get("death_over_performance", {})
    pbks_mid = _compute_middle_overs_score(pbks_intel)
    opp_mid = _compute_middle_overs_score(opp_intel)
    phase_advantage = {
        "powerplay": {
            "pbks": safe_float(pp_axis.get("pbks"), 1),
            "opponent": safe_float(pp_axis.get("opponent"), 1),
            "edge": _edge_label(safe_float(pp_axis.get("pbks"), 1), safe_float(pp_axis.get("opponent"), 1)),
        },
        "middle_overs": {
            "pbks": pbks_mid,
            "opponent": opp_mid,
            "edge": _edge_label(pbks_mid, opp_mid),
        },
        "death_overs": {
            "pbks": safe_float(death_axis.get("pbks"), 1),
            "opponent": safe_float(death_axis.get("opponent"), 1),
            "edge": _edge_label(safe_float(death_axis.get("pbks"), 1), safe_float(death_axis.get("opponent"), 1)),
        },
    }

    is_preliminary = bool(data_coverage_pct < 40.0 or hist_count < 20)

    # Honest confidence score grounded in actual data coverage + historical sample size
    cov_component = data_coverage_pct * 0.55
    hist_component = min(100.0, hist_count / 30.0 * 100.0) * 0.30
    xi_component = (100.0 if (pbks_intel["player_count"] == 11 and opp_intel["player_count"] == 11) else 50.0) * 0.15
    confidence_score = round(min(92.0, max(12.0, cov_component + hist_component + xi_component)), 1)

    important_factors = [
        f["explanation"]
        for f in sorted(factor_contributions, key=lambda x: abs(x["impact_pbks_pct"]), reverse=True)[:4]
    ]

    analysis_readiness = (
        "full_statistical"
        if data_coverage_pct >= 40.0
        else ("partial_stats" if data_coverage_pct > 0.0 else "roster_only")
    )

    return to_json_safe(
        {
            "can_predict": True,
            "analysis_readiness": analysis_readiness,
            "blocking_reason": None,
            "model_version": model_version,
            "provenance": "model_estimate",
            "is_preliminary": is_preliminary,
            "preliminary_reason": (
                "Insufficient player stats coverage (<40%) and/or fewer than 20 historical matches recorded."
                if is_preliminary
                else None
            ),
            "confidence_score": confidence_score,
            "data_coverage_pct": data_coverage_pct,
            "historical_matches_used": hist_count,
            "pbks_player_count": pbks_intel["player_count"],
            "opponent_player_count": opp_intel["player_count"],
            "venue": venue or "Unspecified",
            "pitch_type": pitch_type,
            "weather": weather,
            "dew_factor": bool(dew_factor),
            "toss_winner": toss_winner,
            "toss_decision": toss_decision,
            "pbks_win_prob": pbks_win_prob,
            "opponent_win_prob": opp_win_prob,
            "win_prob_ci_low": win_prob_ci_low,
            "win_prob_ci_high": win_prob_ci_high,
            "phase_advantage": phase_advantage,
            "batting_advantage": batting_adv,
            "bowling_advantage": bowling_adv,
            "factor_contributions": factor_contributions,
            "key_matchups": comp["key_matchups"],
            "major_strengths": comp["major_strengths"],
            "potential_weaknesses": comp["tactical_weaknesses"],
            "important_factors": important_factors,
            "validation_metrics": validation_metrics,
            "comparison": comp,
        }
    )
