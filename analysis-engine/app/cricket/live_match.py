from __future__ import annotations

import math
from typing import Any

import numpy as np

from ..config import safe_float, to_json_safe
from .squad_intel import analyze_squad
from .stats_engine import overs_to_balls


def _sigmoid(z: float) -> float:
    z = max(-10.0, min(10.0, z))
    return 1.0 / (1.0 + math.exp(-z))


def _batting_resources_fraction(balls_remaining: int, wickets_in_hand: int, total_balls: int) -> float:
    """
    Smooth DLS-inspired remaining batting resource fraction in [0.0, 1.0].
    Strictly increasing in BOTH balls_remaining and wickets_in_hand!
    """
    if balls_remaining <= 0 or wickets_in_hand <= 0 or total_balls <= 0:
        return 0.0
    t_frac = max(0.0, min(1.0, balls_remaining / total_balls))
    w_frac = max(0.0, min(1.0, wickets_in_hand / 10.0))
    # Concave curves reflect T20/ODI reality: wickets accelerate faster near tail, overs matter nonlinearly
    # Standard DLS-style exponential curve R(t, w) = (1 - exp(-b(w)*t)) / (1 - exp(-b(w)))
    wicket_factor = (w_frac ** 0.72)
    b = 0.8 + 2.6 * w_frac
    time_factor = (1.0 - math.exp(-b * t_frac)) / (1.0 - math.exp(-b))
    # Combine while guaranteeing strict monotonicity in both variables
    return max(0.0, min(1.0, 0.52 * time_factor * wicket_factor + 0.48 * t_frac * (w_frac ** 0.65)))


def _phase_for_over(over_num: int, overs_limit: int) -> str:
    """Return canonical phase for a 1-indexed over number (T20: 1-6/7-15/16-20; ODI: 1-10/11-40/41-50)."""
    if overs_limit <= 20:
        if over_num <= 6:
            return "Powerplay"
        if over_num <= 15:
            return "Middle Overs"
        return "Death Overs"
    if over_num <= 10:
        return "Powerplay"
    if over_num <= 40:
        return "Middle Overs"
    return "Death Overs"


def _determine_phase(balls_completed: int, total_balls: int) -> str:
    if balls_completed <= 0:
        return "Pre-Match"
    if balls_completed >= total_balls:
        return "Completed"
    overs_limit = max(1, total_balls // 6)
    next_over = min(overs_limit, (balls_completed // 6) + 1)
    return _phase_for_over(next_over, overs_limit)


def _momentum_label(pbks_prob: float) -> str:
    if pbks_prob >= 72.0:
        return "Strong PBKS"
    if pbks_prob >= 56.0:
        return "PBKS Edge"
    if pbks_prob >= 44.0:
        return "Balanced"
    if pbks_prob >= 28.0:
        return "Opponent Edge"
    return "Strong Opponent"


def _pitch_par_score(pitch_type: str | None, overs_limit: int) -> float:
    p = str(pitch_type or "Balanced").lower()
    if overs_limit <= 20:
        base = 172.0
        if "batting" in p or "flat" in p:
            base = 192.0
        elif "pace" in p or "green" in p:
            base = 162.0
        elif "spin" in p or "slow" in p:
            base = 158.0
    else:
        base = 285.0
        if "batting" in p or "flat" in p:
            base = 320.0
        elif "pace" in p or "green" in p:
            base = 268.0
        elif "spin" in p or "slow" in p:
            base = 258.0
    return base


def _is_pbks_side(val: Any) -> bool:
    s = str(val or "").strip().upper()
    return s in ("PBKS", "PUNJAB KINGS", "KXIP", "KINGS XI PUNJAB")


def predict_live_match(
    pre_match_pbks_prob: float = 50.0,
    match_state: dict[str, Any] | None = None,
    pbks_xi: list[dict[str, Any]] | None = None,
    opponent_xi: list[dict[str, Any]] | None = None,
    previous_pbks_prob: float | None = None,
) -> dict[str, Any]:
    ms = match_state or {}
    innings = int(ms.get("innings_number") or ms.get("innings") or 1)
    overs_limit = int(ms.get("overs_limit") or (50 if str(ms.get("format") or "T20").upper() == "ODI" else 20))
    total_balls = overs_limit * 6

    runs = max(0, int(ms.get("runs") or ms.get("current_runs") or 0))
    wickets = max(0, min(10, int(ms.get("wickets") or 0)))
    if ms.get("balls_completed") is not None:
        balls_completed = max(0, min(total_balls, int(ms["balls_completed"])))
    elif ms.get("legal_balls") is not None:
        balls_completed = max(0, min(total_balls, int(ms["legal_balls"])))
    else:
        balls_completed = max(0, min(total_balls, overs_to_balls(ms.get("overs"))))

    balls_remaining = max(0, total_balls - balls_completed)
    wickets_in_hand = max(0, 10 - wickets)
    target = int(ms["target"]) if ms.get("target") is not None else None
    pitch_type = ms.get("pitch_type") or "Balanced"

    # Determine whether PBKS is currently batting
    batting_team = ms.get("batting_team")
    if batting_team is not None:
        pbks_batting = _is_pbks_side(batting_team)
    elif ms.get("is_pbks_batting") is not None:
        pbks_batting = bool(ms["is_pbks_batting"])
    else:
        pbks_batting = (innings == 1)

    pre_p = max(0.10, min(0.90, float(pre_match_pbks_prob or 50.0) / 100.0))
    pre_bat_p = pre_p if pbks_batting else (1.0 - pre_p)
    pre_bat_logit = math.log(pre_bat_p / (1.0 - pre_bat_p))

    # Optional squad strength adjustment (falls back gracefully to 1.0 when stats unavailable)
    pbks_bat_s, pbks_bowl_s = 50.0, 50.0
    opp_bat_s, opp_bowl_s = 50.0, 50.0
    if pbks_xi:
        pi = analyze_squad(pbks_xi)
        pbks_bat_s = float(pi["batting_strength"]) if pi["batting_strength"] is not None else 50.0
        pbks_bowl_s = float(pi["bowling_strength"]) if pi["bowling_strength"] is not None else 50.0
    if opponent_xi:
        oi = analyze_squad(opponent_xi)
        opp_bat_s = float(oi["batting_strength"]) if oi["batting_strength"] is not None else 50.0
        opp_bowl_s = float(oi["bowling_strength"]) if oi["bowling_strength"] is not None else 50.0

    bat_strength = pbks_bat_s if pbks_batting else opp_bat_s
    bowl_strength = opp_bowl_s if pbks_batting else pbks_bowl_s
    strength_mult = max(0.84, min(1.18, 1.0 + (bat_strength - bowl_strength) * 0.003))

    par = _pitch_par_score(pitch_type, overs_limit)
    resources = _batting_resources_fraction(balls_remaining, wickets_in_hand, total_balls)
    crr = round(runs / (balls_completed / 6.0), 2) if balls_completed > 0 else 0.0
    progress = balls_completed / total_balls if total_balls > 0 else 0.0

    key_factors: list[dict[str, Any]] = []
    runs_needed: int | None = None
    rrr: float | None = None
    projected_score: int | None = None
    phase = _determine_phase(balls_completed, total_balls)

    if innings == 1:
        # Project final total from current runs + DLS remaining resources * par * strength
        projected_float = runs + resources * par * strength_mult
        projected_score = int(round(projected_float))
        score_delta = projected_float - par
        # Decay pre-match prior smoothly as innings develops
        prior_weight = max(0.25, 1.0 - 0.68 * progress)
        score_logit = (score_delta / (par * 0.165))
        bat_logit = prior_weight * pre_bat_logit + (1.0 - 0.35 * prior_weight) * score_logit
        bat_win_p = _sigmoid(bat_logit)
        bat_win_p = max(0.02, min(0.98, bat_win_p))
        if wickets >= 10 or balls_remaining <= 0:
            phase = "Innings Break"
        key_factors.append({
            "factor": "Projected Total vs Par",
            "impact": f"{score_delta:+.1f} runs",
            "detail": f"Projected {projected_score} vs par {int(par)} on {pitch_type} pitch ({round(resources * 100, 1)}% resources left).",
        })
        key_factors.append({
            "factor": "Wickets in Hand",
            "impact": f"{wickets_in_hand} left",
            "detail": f"{wickets} wicket(s) fallen after {balls_completed // 6}.{balls_completed % 6} overs (CRR {crr}).",
        })
    else:
        # Innings 2 Chase
        target_val = target if target is not None else int(round(par + 1))
        runs_needed = max(0, target_val - runs)
        rrr = round(runs_needed / (balls_remaining / 6.0), 2) if balls_remaining > 0 else (0.0 if runs_needed == 0 else 99.9)

        if runs >= target_val:
            bat_win_p = 1.0
            phase = "Completed"
            key_factors.append({
                "factor": "Target Achieved",
                "impact": "100% Result",
                "detail": f"Chasing team reached {runs}/{wickets} to surpass target {target_val}.",
            })
        elif wickets >= 10 or balls_remaining <= 0:
            if runs == target_val - 1:
                bat_win_p = 0.50
                phase = "Completed"
                key_factors.append({
                    "factor": "Match Tied",
                    "impact": "50/50",
                    "detail": f"Scores level at {runs} (target {target_val}).",
                })
            else:
                bat_win_p = 0.0
                phase = "Completed"
                key_factors.append({
                    "factor": "Chase Fell Short",
                    "impact": f"{runs_needed} short",
                    "detail": f"Innings ended at {runs}/{wickets} with {runs_needed} still required.",
                })
        else:
            # Expected runs from remaining batting resources against baseline par-scaled chase curve
            expected_rem_runs = resources * par * 1.015 * strength_mult
            margin = expected_rem_runs - runs_needed
            # Scale denominator cleanly by remaining resources so late tight overs swing decisively
            scale = max(6.5, (par * 0.145) * (0.28 + 0.72 * math.sqrt(resources)))
            chase_logit = margin / scale

            # Smooth, non-negative, strictly monotonic RRR pressure penalty (no crr==0 gating or negative clamp)
            if rrr is not None:
                par_rr = par / overs_limit
                excess_rrr = max(0.0, rrr - par_rr * 1.20)
                chase_logit -= min(2.0, excess_rrr * 0.085)

            # Blend pre-match prior lightly only in early chase overs
            prior_weight = max(0.0, 0.45 * ((1.0 - progress) ** 2.2))
            bat_win_p = _sigmoid(chase_logit + prior_weight * pre_bat_logit)
            bat_win_p = max(0.005, min(0.995, bat_win_p))
            projected_score = int(round(runs + crr * (balls_remaining / 6.0))) if balls_completed > 0 else int(round(par))

            key_factors.append({
                "factor": "Runs Needed vs Resources",
                "impact": f"{margin:+.1f} run cushion",
                "detail": f"Need {runs_needed} from {balls_remaining} balls; DLS-expected capacity is {round(expected_rem_runs, 1)} runs.",
            })
            key_factors.append({
                "factor": "Required Run Rate Pressure",
                "impact": f"RRR {rrr}",
                "detail": f"CRR {crr} vs RRR {rrr} with {wickets_in_hand} wicket(s) in hand.",
            })

    pbks_prob = round((bat_win_p if pbks_batting else (1.0 - bat_win_p)) * 100.0, 1)
    opp_prob = round(100.0 - pbks_prob, 1)
    delta_prob = round(pbks_prob - float(previous_pbks_prob), 1) if previous_pbks_prob is not None else 0.0

    return to_json_safe(
        {
            "model_version": "kingsiq-live-dls-v1.0",
            "provenance": "model_estimate",
            "innings_number": innings,
            "batting_team": "PBKS" if pbks_batting else "OPPONENT",
            "match_phase": phase,
            "runs": runs,
            "wickets": wickets,
            "overs_display": f"{balls_completed // 6}.{balls_completed % 6}",
            "balls_completed": balls_completed,
            "balls_remaining": balls_remaining,
            "wickets_in_hand": wickets_in_hand,
            "target": target,
            "runs_needed": runs_needed,
            "current_run_rate": crr,
            "required_run_rate": rrr,
            "projected_score": projected_score,
            "batting_resources_pct": round(resources * 100.0, 1),
            "pbks_win_prob": pbks_prob,
            "opponent_win_prob": opp_prob,
            "delta_pbks_prob": delta_prob,
            "momentum": _momentum_label(pbks_prob),
            "key_factors": key_factors,
        }
    )


def compute_match_analytics(
    match_meta: dict[str, Any],
    innings_list: list[dict[str, Any]] | None = None,
    score_updates: list[dict[str, Any]] | None = None,
    probability_history: list[dict[str, Any]] | None = None,
    pbks_xi: list[dict[str, Any]] | None = None,
    opponent_xi: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    overs_limit = int(match_meta.get("overs_limit") or 20)
    updates = [
        u for u in (score_updates or [])
        if isinstance(u, dict) and not u.get("is_reverted")
    ]
    updates.sort(key=lambda u: (int(u.get("innings_number") or 1), int(u.get("seq_no") or u.get("sequence_no") or 0), str(u.get("created_at") or "")))

    prob_hist = [p for p in (probability_history or []) if isinstance(p, dict)]
    prob_hist.sort(key=lambda p: (int(p.get("innings_number") or 1), int(p.get("balls_completed") or 0), str(p.get("created_at") or "")))

    run_progression: list[dict[str, Any]] = []
    over_map: dict[tuple[int, int], dict[str, Any]] = {}
    rr_vs_rrr: list[dict[str, Any]] = []
    partnerships: list[dict[str, Any]] = []
    batter_stats: dict[str, dict[str, Any]] = {}
    bowler_stats: dict[str, dict[str, Any]] = {}
    critical_events: list[dict[str, Any]] = []

    fours = 0
    sixes = 0
    dots = 0
    singles_rotation = 0
    wicket_phase_counts: dict[str, int] = {"Powerplay": 0, "Middle Overs": 0, "Death Overs": 0}
    wicket_by_inn: dict[str, dict[str, int]] = {
        "1": {"Powerplay": 0, "Middle Overs": 0, "Death Overs": 0},
        "2": {"Powerplay": 0, "Middle Overs": 0, "Death Overs": 0},
    }
    boundary_by_inn: dict[str, dict[str, int]] = {
        "1": {"fours": 0, "sixes": 0, "dots": 0, "rotation_runs_balls": 0},
        "2": {"fours": 0, "sixes": 0, "dots": 0, "rotation_runs_balls": 0},
    }

    # Build per-innings batting team code and PBKS side lookup
    inn_team_map: dict[int, str] = {}
    inn_is_pbks_map: dict[int, bool] = {}
    pbks_code_upper = str(match_meta.get("pbks_code") or "").strip().upper()
    opp_code_upper = str(match_meta.get("opponent_code") or "").strip().upper()
    for inn_obj in (innings_list or []):
        if isinstance(inn_obj, dict):
            in_no = int(inn_obj.get("innings_number") or 1)
            code = inn_obj.get("batting_team_code") or inn_obj.get("batting_team")
            if code:
                code_str = str(code)
                inn_team_map[in_no] = code_str
                code_up = code_str.strip().upper()
                if inn_obj.get("batting_team_is_pbks") is not None:
                    inn_is_pbks_map[in_no] = bool(inn_obj["batting_team_is_pbks"])
                elif _is_pbks_side(code_str) or (pbks_code_upper and code_up == pbks_code_upper):
                    inn_is_pbks_map[in_no] = True
                elif opp_code_upper and code_up == opp_code_upper:
                    inn_is_pbks_map[in_no] = False
            elif inn_obj.get("batting_team_is_pbks") is True:
                inn_is_pbks_map[in_no] = True
                if match_meta.get("pbks_code"):
                    inn_team_map[in_no] = str(match_meta["pbks_code"])
            elif inn_obj.get("batting_team_is_pbks") is False:
                inn_is_pbks_map[in_no] = False
                if match_meta.get("opponent_code"):
                    inn_team_map[in_no] = str(match_meta["opponent_code"])

    # Ensure both innings have deterministic PBKS vs Opponent mapping for worm_comparison
    if 1 not in inn_is_pbks_map and 2 in inn_is_pbks_map:
        inn_is_pbks_map[1] = not inn_is_pbks_map[2]
    elif 2 not in inn_is_pbks_map and 1 in inn_is_pbks_map:
        inn_is_pbks_map[2] = not inn_is_pbks_map[1]
    elif 1 not in inn_is_pbks_map and 2 not in inn_is_pbks_map:
        inn_is_pbks_map[1] = True
        inn_is_pbks_map[2] = False

    # Track per-innings partnership state, worm cumulative runs & over-by-over coverage
    cur_part: dict[int, dict[str, Any]] = {}
    prev_runs_by_inn: dict[int, int] = {}
    prev_wkts_by_inn: dict[int, int] = {}
    prev_balls_by_inn: dict[int, int] = {}
    innings_coverage: dict[int, dict[str, Any]] = {}
    worm_over_runs: dict[int, dict[int, int]] = {}

    for idx, u in enumerate(updates):
        inn = int(u.get("innings_number") or 1)
        inn_key = str(inn)
        wicket_by_inn.setdefault(inn_key, {"Powerplay": 0, "Middle Overs": 0, "Death Overs": 0})
        boundary_by_inn.setdefault(inn_key, {"fours": 0, "sixes": 0, "dots": 0, "rotation_runs_balls": 0})

        cum_runs = max(0, int(u.get("total_runs") if u.get("total_runs") is not None else u.get("runs_after") or 0))
        cum_wkts = max(0, min(10, int(u.get("total_wickets") if u.get("total_wickets") is not None else u.get("wickets_after") or 0)))
        if u.get("balls_completed") is not None:
            b_comp = max(0, int(u["balls_completed"]))
        else:
            b_comp = max(0, overs_to_balls(u.get("overs_display") or u.get("overs_after") or u.get("over_number")))

        prev_b = prev_balls_by_inn.get(inn, 0)

        runs_delta = u.get("runs_delta")
        if runs_delta is None:
            runs_delta = max(0, cum_runs - prev_runs_by_inn.get(inn, 0))
        runs_delta = max(0, int(runs_delta))

        wkts_delta = u.get("wickets_delta")
        if wkts_delta is None:
            wkts_delta = max(0, cum_wkts - prev_wkts_by_inn.get(inn, 0))
        wkts_delta = max(0, int(wkts_delta))

        explicit_balls_delta = u.get("balls_delta")
        computed_span = max(0, b_comp - prev_b)
        balls_delta = max(0, int(explicit_balls_delta)) if explicit_balls_delta is not None else computed_span

        prev_runs_by_inn[inn] = cum_runs
        prev_wkts_by_inn[inn] = cum_wkts
        prev_balls_by_inn[inn] = b_comp

        # Detect multi-over manual summary jumps (e.g., entering 264/6 at 20.0 ov in one update)
        update_mode = str(u.get("update_mode") or "").lower()
        is_multi_over_jump = (
            balls_delta > 6
            or (
                explicit_balls_delta is None
                and computed_span > 0
                and (prev_b // 6) != ((b_comp - 1) // 6)
            )
            or (
                update_mode == "manual"
                and balls_delta == 0
                and prev_b == 0
                and runs_delta > 0
            )
        )

        # Accurate over attribution: opening-over extras (balls_delta == 0 at X.0) belong to over X+1
        if balls_delta == 0:
            over_num = min(overs_limit, (b_comp // 6) + 1)
        elif b_comp > 0:
            over_num = min(overs_limit, max(1, (b_comp - 1) // 6 + 1))
        else:
            over_num = min(overs_limit, max(1, int(u.get("over_number") or 1)))

        # Record cumulative runs per over for Worm comparison (for both ball-by-ball and summary endpoints)
        worm_over_runs.setdefault(inn, {})[over_num] = cum_runs

        phase = _phase_for_over(over_num, overs_limit)

        cov = innings_coverage.setdefault(
            inn,
            {
                "tracked_overs": set(),
                "summary_only_updates": 0,
                "total_runs": 0,
                "total_wickets": 0,
                "overs_display": "0.0",
            },
        )
        cov["total_runs"] = cum_runs
        cov["total_wickets"] = cum_wkts
        cov["overs_display"] = f"{b_comp // 6}.{b_comp % 6}"

        # Boundaries & dots (if ball-by-ball or explicit counts provided)
        inn_bd = boundary_by_inn[inn_key]
        if u.get("is_four") or (balls_delta == 1 and runs_delta == 4 and not u.get("extras")):
            fours += 1
            inn_bd["fours"] += 1
        elif u.get("is_six") or (balls_delta == 1 and runs_delta == 6 and not u.get("extras")):
            sixes += 1
            inn_bd["sixes"] += 1
        elif balls_delta == 1 and runs_delta == 0:
            dots += 1
            inn_bd["dots"] += 1
        elif balls_delta == 1 and runs_delta in (1, 2, 3):
            singles_rotation += 1
            inn_bd["rotation_runs_balls"] += 1

        team_code = inn_team_map.get(inn)

        if is_multi_over_jump:
            # Summary-only jump: do NOT dump multi-over runs/wickets into one Manhattan over or phase
            cov["summary_only_updates"] += 1
        else:
            cov["tracked_overs"].add(over_num)
            if wkts_delta > 0:
                wicket_phase_counts[phase] = wicket_phase_counts.get(phase, 0) + wkts_delta
                wicket_by_inn[inn_key][phase] = wicket_by_inn[inn_key].get(phase, 0) + wkts_delta
                critical_events.append({
                    "type": "wicket",
                    "innings": inn,
                    "over": f"{b_comp // 6}.{b_comp % 6}",
                    "description": u.get("note") or f"Wicket fell! Score {cum_runs}/{cum_wkts}.",
                })

            # Over-by-over Manhattan aggregation
            ok = (inn, over_num)
            if ok not in over_map:
                over_map[ok] = {
                    "innings": inn,
                    "batting_team_code": team_code,
                    "over": over_num,
                    "over_label": f"Inn {inn} Ov {over_num}",
                    "phase": phase,
                    "runs": 0,
                    "wickets": 0,
                    "balls": 0,
                    "cumulative_runs": cum_runs,
                    "bowler": u.get("bowler_name"),
                }
            ov_entry = over_map[ok]
            ov_entry["runs"] += runs_delta
            ov_entry["wickets"] += wkts_delta
            ov_entry["balls"] += balls_delta
            ov_entry["cumulative_runs"] = cum_runs
            if u.get("bowler_name"):
                ov_entry["bowler"] = u["bowler_name"]

        crr = round(cum_runs / (b_comp / 6.0), 2) if b_comp > 0 else 0.0
        target = u.get("target")
        if target is None and inn == 2 and innings_list:
            inn1 = next((i for i in innings_list if int(i.get("innings_number") or 1) == 1), None)
            if inn1 and inn1.get("total_runs") is not None:
                target = int(inn1["total_runs"]) + 1
        balls_rem = max(0, overs_limit * 6 - b_comp)
        rrr = round(max(0, int(target) - cum_runs) / (balls_rem / 6.0), 2) if (target is not None and balls_rem > 0) else None

        run_progression.append({
            "seq": idx + 1,
            "innings": inn,
            "batting_team_code": team_code,
            "overs": f"{b_comp // 6}.{b_comp % 6}",
            "over_decimal": round(b_comp / 6.0, 2),
            "runs": cum_runs,
            "wickets": cum_wkts,
            "is_wicket": wkts_delta > 0,
        })
        rr_vs_rrr.append({
            "innings": inn,
            "batting_team_code": team_code,
            "overs": f"{b_comp // 6}.{b_comp % 6}",
            "over_decimal": round(b_comp / 6.0, 2),
            "crr": crr,
            "rrr": rrr,
        })

        # Partnerships derived between wicket events
        if inn not in cur_part:
            cur_part[inn] = {
                "innings": inn,
                "wicket_number": cum_wkts - wkts_delta + 1,
                "runs": 0,
                "balls": 0,
                "start_score": cum_runs - runs_delta,
                "end_score": cum_runs,
                "batter_1": u.get("striker_name") or u.get("batter_name") or "Batter",
                "batter_2": u.get("non_striker_name") or "Partner",
            }
        cp = cur_part[inn]
        cp["runs"] += runs_delta
        cp["balls"] += balls_delta
        cp["end_score"] = cum_runs
        if wkts_delta > 0:
            partnerships.append({**cp, "status": "broken"})
            cur_part[inn] = {
                "innings": inn,
                "wicket_number": cum_wkts + 1,
                "runs": 0,
                "balls": 0,
                "start_score": cum_runs,
                "end_score": cum_runs,
                "batter_1": u.get("non_striker_name") or "Batter",
                "batter_2": "New Batter",
            }

        # Batter & bowler contributions
        bname = u.get("striker_name") or u.get("batter_name")
        if bname:
            bs = batter_stats.setdefault(str(bname), {"name": str(bname), "runs": 0, "balls": 0, "fours": 0, "sixes": 0, "dots": 0})
            bs["runs"] += runs_delta
            bs["balls"] += balls_delta
            if runs_delta == 4:
                bs["fours"] += 1
            elif runs_delta == 6:
                bs["sixes"] += 1
            elif balls_delta == 1 and runs_delta == 0:
                bs["dots"] += 1

        bwname = u.get("bowler_name")
        if bwname:
            bws = bowler_stats.setdefault(str(bwname), {"name": str(bwname), "runs": 0, "balls": 0, "wickets": 0, "dots": 0})
            bws["runs"] += runs_delta
            bws["balls"] += balls_delta
            bws["wickets"] += wkts_delta
            if balls_delta == 1 and runs_delta == 0:
                bws["dots"] += 1

    for inn, cp in cur_part.items():
        if cp["runs"] > 0 or cp["balls"] > 0:
            partnerships.append({**cp, "status": "active"})

    over_by_over = []
    for key in sorted(over_map.keys()):
        o = over_map[key]
        econ = round(o["runs"] / (o["balls"] / 6.0), 2) if o["balls"] > 0 else float(o["runs"])
        entry = {**o, "economy": econ}
        over_by_over.append(entry)
        if o["runs"] >= 15:
            critical_events.append({
                "type": "big_over",
                "innings": o["innings"],
                "over": str(o["over"]),
                "description": f"Big over ({o['runs']} runs) in Over {o['over']} ({o['phase']}).",
            })

    # Bowling phase comparison
    phase_bowl: dict[str, dict[str, Any]] = {}
    for o in over_by_over:
        ph = o["phase"]
        pb = phase_bowl.setdefault(ph, {"phase": ph, "runs": 0, "balls": 0, "wickets": 0})
        pb["runs"] += o["runs"]
        pb["balls"] += o["balls"]
        pb["wickets"] += o["wickets"]
    bowling_phase_comparison = [
        {
            "phase": ph,
            "runs": d["runs"],
            "overs": f"{d['balls'] // 6}.{d['balls'] % 6}",
            "wickets": d["wickets"],
            "economy": round(d["runs"] / (d["balls"] / 6.0), 2) if d["balls"] > 0 else 0.0,
        }
        for ph, d in phase_bowl.items()
    ]

    # Batter & Bowler tables
    batter_contributions = sorted(
        [
            {
                **b,
                "strike_rate": round(b["runs"] / b["balls"] * 100.0, 1) if b["balls"] > 0 else 0.0,
            }
            for b in batter_stats.values()
        ],
        key=lambda x: x["runs"],
        reverse=True,
    )
    bowler_contributions = sorted(
        [
            {
                **bw,
                "overs": f"{bw['balls'] // 6}.{bw['balls'] % 6}",
                "economy": round(bw["runs"] / (bw["balls"] / 6.0), 2) if bw["balls"] > 0 else 0.0,
            }
            for bw in bowler_stats.values()
        ],
        key=lambda x: (-x["wickets"], x["economy"]),
    )

    # Win-probability timeline + swing events
    win_prob_timeline = []
    prev_p = None
    for idx, p in enumerate(prob_hist):
        pbks_p = safe_float(p.get("pbks_win_prob"), 1)
        opp_p = safe_float(p.get("opponent_win_prob"), 1)
        if pbks_p is None:
            continue
        if opp_p is None:
            opp_p = round(100.0 - pbks_p, 1)
        swing = round(pbks_p - prev_p, 1) if prev_p is not None else 0.0
        if prev_p is not None and abs(swing) >= 8.0:
            critical_events.append({
                "type": "probability_swing",
                "innings": int(p.get("innings_number") or 1),
                "over": p.get("overs_display") or f"{int(p.get('balls_completed') or 0) // 6}.{int(p.get('balls_completed') or 0) % 6}",
                "description": f"Win probability swung {swing:+.1f}% toward {'PBKS' if swing > 0 else 'Opponent'}.",
            })
        prev_p = pbks_p
        win_prob_timeline.append({
            "step": idx + 1,
            "innings": int(p.get("innings_number") or 1),
            "overs": p.get("overs_display") or f"{int(p.get('balls_completed') or 0) // 6}.{int(p.get('balls_completed') or 0) % 6}",
            "pbks_win_prob": pbks_p,
            "opponent_win_prob": opp_p,
            "delta": swing,
            "note": p.get("note") or p.get("event_label"),
        })

    # Boundary vs Dot Summary
    def _build_bd_summary(counts: dict[str, int]) -> dict[str, Any]:
        f_cnt = counts["fours"]
        s_cnt = counts["sixes"]
        d_cnt = counts["dots"]
        rot_cnt = counts["rotation_runs_balls"]
        tot = f_cnt + s_cnt + d_cnt + rot_cnt
        return {
            "fours": f_cnt,
            "sixes": s_cnt,
            "dots": d_cnt,
            "rotation_runs_balls": rot_cnt,
            "boundary_runs": f_cnt * 4 + s_cnt * 6,
            "boundary_pct_balls": round((f_cnt + s_cnt) / tot * 100.0, 1) if tot > 0 else None,
            "dot_ball_pct": round(d_cnt / tot * 100.0, 1) if tot > 0 else None,
        }

    boundary_dot_summary = _build_bd_summary({
        "fours": fours,
        "sixes": sixes,
        "dots": dots,
        "rotation_runs_balls": singles_rotation,
    })
    boundary_dot_by_innings = {
        inn_k: _build_bd_summary(cnts)
        for inn_k, cnts in sorted(boundary_by_inn.items(), key=lambda kv: int(kv[0]))
    }
    wicket_distribution_by_innings = {
        inn_k: [{"phase": ph, "wickets": cnt} for ph, cnt in phase_map.items()]
        for inn_k, phase_map in sorted(wicket_by_inn.items(), key=lambda kv: int(kv[0]))
    }

    # Side-by-side Worm Comparison (PBKS vs Opponent merged by over)
    all_worm_overs = sorted({ov for ov_map in worm_over_runs.values() for ov in ov_map.keys()})
    worm_comparison: list[dict[str, Any]] = []
    pbks_inn_nums = [inn_no for inn_no, is_p in inn_is_pbks_map.items() if is_p]
    opp_inn_nums = [inn_no for inn_no, is_p in inn_is_pbks_map.items() if not is_p]
    for ov in all_worm_overs:
        pbks_r = next((worm_over_runs[i][ov] for i in pbks_inn_nums if i in worm_over_runs and ov in worm_over_runs[i]), None)
        opp_r = next((worm_over_runs[i][ov] for i in opp_inn_nums if i in worm_over_runs and ov in worm_over_runs[i]), None)
        worm_comparison.append({
            "over": int(ov),
            "over_label": f"Ov {ov}",
            "pbks_runs": int(pbks_r) if pbks_r is not None else None,
            "opponent_runs": int(opp_r) if opp_r is not None else None,
        })

    # Tactical Intelligence
    most_expensive = [
        {
            **o,
            "over_label": (
                f"Inn {o['innings']} ({o['batting_team_code']}) Ov {o['over']}"
                if o.get("batting_team_code")
                else f"Over {o['over']}"
            ),
        }
        for o in sorted(over_by_over, key=lambda o: o["runs"], reverse=True)[:3]
    ]
    innings_over_coverage = [
        {
            "innings": inn_num,
            "batting_team_code": inn_team_map.get(inn_num),
            "tracked_overs": len(cov["tracked_overs"]),
            "summary_only": len(cov["tracked_overs"]) == 0 and cov["summary_only_updates"] > 0,
            "summary_only_updates": cov["summary_only_updates"],
            "total_runs": cov["total_runs"],
            "total_wickets": cov["total_wickets"],
            "overs_display": cov["overs_display"],
        }
        for inn_num, cov in sorted(innings_coverage.items())
    ]
    recommended_next_bowler = bowler_contributions[0]["name"] if bowler_contributions else None
    batter_under_pressure = None
    for b in batter_contributions:
        if b["balls"] >= 6 and b["strike_rate"] < 105.0:
            batter_under_pressure = b["name"]
            break

    last_rr = rr_vs_rrr[-1] if rr_vs_rrr else None
    ahead_of_rrr = (last_rr["crr"] >= last_rr["rrr"]) if (last_rr and last_rr["rrr"] is not None) else None

    top_impact = None
    if bowler_contributions and batter_contributions:
        top_bat = batter_contributions[0]
        top_bowl = bowler_contributions[0]
        if top_bowl["wickets"] * 22 >= top_bat["runs"]:
            top_impact = {"name": top_bowl["name"], "role": "Bowler", "summary": f"{top_bowl['wickets']} wkts for {top_bowl['runs']} ({top_bowl['overs']} ov)"}
        else:
            top_impact = {"name": top_bat["name"], "role": "Batter", "summary": f"{top_bat['runs']} runs off {top_bat['balls']} balls (SR {top_bat['strike_rate']})"}
    elif batter_contributions:
        top_bat = batter_contributions[0]
        top_impact = {"name": top_bat["name"], "role": "Batter", "summary": f"{top_bat['runs']} runs off {top_bat['balls']} balls"}
    elif bowler_contributions:
        top_bowl = bowler_contributions[0]
        top_impact = {"name": top_bowl["name"], "role": "Bowler", "summary": f"{top_bowl['wickets']} wkts for {top_bowl['runs']}"}

    observations: list[str] = []
    if not updates:
        observations.append("No score updates recorded yet. Record ball-by-ball or over updates to populate live match charts.")
    else:
        if most_expensive:
            mo_label = most_expensive[0].get("over_label") or f"Over {most_expensive[0]['over']}"
            observations.append(f"Most expensive over: {mo_label} ({most_expensive[0]['runs']} runs, {most_expensive[0]['wickets']} wkt).")
        if ahead_of_rrr is True and last_rr:
            observations.append(f"Chasing side is ahead of required rate (CRR {last_rr['crr']} vs RRR {last_rr['rrr']}).")
        elif ahead_of_rrr is False and last_rr:
            observations.append(f"Required rate pressure rising (CRR {last_rr['crr']} vs RRR {last_rr['rrr']}).")
        if wicket_phase_counts["Death Overs"] >= 3:
            observations.append(f"Late collapse signal: {wicket_phase_counts['Death Overs']} wickets lost in Death Overs.")
        if partnerships:
            best_p = max(partnerships, key=lambda x: x["runs"])
            observations.append(f"Highest partnership: {best_p['runs']} runs ({best_p['balls']} balls).")

    return to_json_safe(
        {
            "run_progression": run_progression,
            "worm_comparison": worm_comparison,
            "over_by_over": over_by_over,
            "innings_over_coverage": innings_over_coverage,
            "rr_vs_rrr": rr_vs_rrr,
            "partnerships": partnerships,
            "boundary_dot_summary": boundary_dot_summary,
            "boundary_dot_by_innings": boundary_dot_by_innings,
            "wicket_distribution": [{"phase": k, "wickets": v} for k, v in wicket_phase_counts.items()],
            "wicket_distribution_by_innings": wicket_distribution_by_innings,
            "bowling_by_over": over_by_over,
            "bowling_phase_comparison": bowling_phase_comparison,
            "batter_contributions": batter_contributions,
            "bowler_contributions": bowler_contributions,
            "win_prob_timeline": win_prob_timeline,
            "critical_events": critical_events,
            "tactical_intelligence": {
                "recommended_next_bowler": recommended_next_bowler,
                "batter_under_pressure": batter_under_pressure,
                "ahead_of_rrr": ahead_of_rrr,
                "most_expensive_overs": most_expensive,
                "runs_needed_summary": f"CRR {last_rr['crr']} / RRR {last_rr['rrr']}" if (last_rr and last_rr["rrr"] is not None) else None,
                "top_match_impact_player": top_impact,
                "observations": observations,
            },
        }
    )
