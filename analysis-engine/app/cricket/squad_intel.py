from __future__ import annotations

from typing import Any

import numpy as np

from ..config import safe_float, to_json_safe
from .stats_engine import evaluate_player


def _ensure_evaluated(player: dict[str, Any]) -> dict[str, Any]:
    """If player dict already looks like an evaluate_player output, keep it; else evaluate it."""
    if not isinstance(player, dict):
        return evaluate_player({"full_name": "Unknown", "role": "Batter"})
    # If evaluation is nested under 'evaluation' key, merge metadata
    if isinstance(player.get("evaluation"), dict):
        ev = dict(player["evaluation"])
        for k in ("id", "player_id", "full_name", "role", "bowling_type", "availability_status", "is_captain", "is_vice_captain", "is_overseas", "nationality"):
            if ev.get(k) is None and player.get(k) is not None:
                ev[k] = player[k]
        if ev.get("player_id") is None and player.get("id") is not None:
            ev["player_id"] = player["id"]
        return ev
    if "data_status" in player and "derived_metrics" in player:
        ev = dict(player)
        if ev.get("player_id") is None and ev.get("id") is not None:
            ev["player_id"] = ev["id"]
        return ev
    return evaluate_player(
        player=player,
        stats_records=player.get("stats_records"),
        match_logs=player.get("match_logs"),
    )


def _mean_or_none(vals: list[float | None]) -> float | None:
    clean = [float(v) for v in vals if v is not None]
    if not clean:
        return None
    return round(float(np.mean(clean)), 1)


def _bowling_type_bucket(ev: dict[str, Any]) -> str | None:
    bt = str(ev.get("bowling_type") or "").strip().lower()
    if bt in ("spin",):
        return "Spin"
    if bt in ("pace", "fast", "seam"):
        return "Pace"
    if bt in ("medium",):
        return "Medium"
    bs = str(ev.get("bowling_style") or "").strip().lower()
    if any(k in bs for k in ("spin", "orthodox", "legbreak", "offbreak", "wrist", "chinaman")):
        return "Spin"
    if any(k in bs for k in ("fast", "pace", "seam")):
        return "Pace"
    if "medium" in bs:
        return "Medium"
    return None


def analyze_squad(
    players_with_eval: list[dict[str, Any]],
    impact_players: list[dict[str, Any]] | None = None,
    captain_id: str | None = None,
    vice_captain_id: str | None = None,
) -> dict[str, Any]:
    evals = [_ensure_evaluated(p) for p in (players_with_eval or [])]
    impacts = [_ensure_evaluated(p) for p in (impact_players or [])]

    role_counts: dict[str, int] = {"Batter": 0, "Wicket-Keeper": 0, "All-Rounder": 0, "Bowler": 0}
    bowling_types: dict[str, int] = {"Pace": 0, "Spin": 0, "Medium": 0, "Unspecified": 0}
    seen_ids: set[str] = set()
    seen_names: set[str] = set()
    duplicates: list[str] = []
    injured_or_unavail: list[str] = []
    overseas_players: list[str] = []
    has_nationality_info = False

    for ev in evals:
        role = ev.get("role") or "Batter"
        role_counts[role] = role_counts.get(role, 0) + 1

        pid = str(ev.get("player_id") or "")
        pname = str(ev.get("full_name") or "").strip().lower()
        if (pid and pid in seen_ids) or (pname and pname in seen_names):
            duplicates.append(ev.get("full_name") or pid)
        if pid:
            seen_ids.add(pid)
        if pname:
            seen_names.add(pname)

        avail = str(ev.get("availability_status") or "Available")
        if avail in ("Injured", "Unavailable"):
            injured_or_unavail.append(f"{ev.get('full_name')} ({avail})")

        if ev.get("is_overseas") is True:
            has_nationality_info = True
            overseas_players.append(str(ev.get("full_name")))
        elif ev.get("nationality"):
            has_nationality_info = True

        if role in ("Bowler", "All-Rounder"):
            bt = _bowling_type_bucket(ev)
            if bt:
                bowling_types[bt] += 1
            else:
                bowling_types["Unspecified"] += 1

    count = len(evals)
    wk_count = role_counts["Wicket-Keeper"]
    bowling_options = role_counts["Bowler"] + role_counts["All-Rounder"]
    pace_options = bowling_types["Pace"] + bowling_types["Medium"]
    spin_options = bowling_types["Spin"]

    has_captain = bool(captain_id) or any(ev.get("is_captain") for ev in evals)
    has_vc = bool(vice_captain_id) or any(ev.get("is_vice_captain") for ev in evals)

    # Validation checks
    checks: list[dict[str, Any]] = []
    checks.append({
        "check": "Playing XI Count",
        "passed": count == 11,
        "severity": "error" if count != 11 else "ok",
        "detail": f"{count}/11 players selected." if count != 11 else "Complete 11-player Playing XI.",
    })
    checks.append({
        "check": "No Duplicate Players",
        "passed": len(duplicates) == 0,
        "severity": "error" if duplicates else "ok",
        "detail": f"Duplicates found: {', '.join(sorted(set(duplicates)))}" if duplicates else "All selected players are unique.",
    })
    checks.append({
        "check": "Wicket-Keeper Coverage",
        "passed": wk_count >= 1,
        "severity": "error" if wk_count < 1 else "ok",
        "detail": f"{wk_count} Wicket-Keeper(s) in XI." if wk_count >= 1 else "No Wicket-Keeper selected — add at least 1.",
    })
    checks.append({
        "check": "Bowling Options (>=5)",
        "passed": bowling_options >= 5,
        "severity": "warning" if bowling_options < 5 else "ok",
        "detail": f"{bowling_options} bowling option(s) (Bowlers + All-Rounders)." if bowling_options >= 5 else f"Only {bowling_options} bowling option(s) — vulnerable to overs shortfall.",
    })
    checks.append({
        "check": "Captain Assigned",
        "passed": has_captain,
        "severity": "warning" if not has_captain else "ok",
        "detail": "Captain assigned." if has_captain else "No Captain assigned for this Playing XI.",
    })
    checks.append({
        "check": "Player Availability",
        "passed": len(injured_or_unavail) == 0,
        "severity": "warning" if injured_or_unavail else "ok",
        "detail": f"Unavailable/Injured: {', '.join(injured_or_unavail)}" if injured_or_unavail else "All selected players are available.",
    })
    if has_nationality_info:
        checks.append({
            "check": "Overseas Limit (<=4)",
            "passed": len(overseas_players) <= 4,
            "severity": "warning" if len(overseas_players) > 4 else "ok",
            "detail": f"{len(overseas_players)} overseas player(s) selected." + (f" Exceeds IPL limit of 4: {', '.join(overseas_players)}." if len(overseas_players) > 4 else ""),
        })

    # Strength metrics (ONLY from players with recorded stats!)
    with_stats = [ev for ev in evals if ev.get("data_status") != "unavailable"]
    data_coverage_pct = round(
        (sum(float(ev.get("data_coverage_pct") or 0.0) for ev in evals) / count) if count > 0 else 0.0,
        1,
    )

    bat_candidates = [ev.get("batting_score") for ev in evals if ev.get("role") in ("Batter", "Wicket-Keeper", "All-Rounder")]
    # Top 7 batters determine core batting strength
    bat_clean = sorted([float(x) for x in bat_candidates if x is not None], reverse=True)
    batting_strength = round(float(np.mean(bat_clean[:7])), 1) if bat_clean else None

    bowl_candidates = [ev.get("bowling_score") for ev in evals if ev.get("role") in ("Bowler", "All-Rounder")]
    bowl_clean = sorted([float(x) for x in bowl_candidates if x is not None], reverse=True)
    bowling_strength = round(float(np.mean(bowl_clean[:6])), 1) if bowl_clean else None

    ar_scores = [ev.get("rating") for ev in evals if ev.get("role") == "All-Rounder" and ev.get("rating") is not None]
    all_rounder_depth = round(float(np.mean(ar_scores)), 1) if ar_scores else None

    pp_bat_scores = []
    mid_bat_scores = []
    death_bowl_scores = []
    form_scores = []
    for ev in evals:
        dm = ev.get("derived_metrics") or {}
        if dm.get("pp_sr") is not None:
            pp_bat_scores.append(min(100.0, max(0.0, (float(dm["pp_sr"]) - 100.0) / 85.0 * 100.0)))
        if dm.get("mid_sr") is not None:
            mid_bat_scores.append(min(100.0, max(0.0, (float(dm["mid_sr"]) - 95.0) / 80.0 * 100.0)))
        if dm.get("death_bowling_effectiveness") is not None:
            death_bowl_scores.append(float(dm["death_bowling_effectiveness"]))
        if dm.get("recent_form_score") is not None:
            form_scores.append(float(dm["recent_form_score"]))

    powerplay_batting = _mean_or_none(pp_bat_scores)
    middle_batting = _mean_or_none(mid_bat_scores)
    death_bowling = _mean_or_none(death_bowl_scores)
    recent_form_score = _mean_or_none(form_scores)

    # Structural Squad Balance Score (0-100) — ALWAYS explainable factor by factor
    # Structural factors work even when player stats are unavailable!
    def _status(score: float) -> str:
        return "strong" if score >= 80 else ("ok" if score >= 55 else "weak")

    xi_score = 100.0 if count == 11 else max(0.0, 100.0 - abs(11 - count) * 18.0)
    bat_depth_count = role_counts["Batter"] + role_counts["Wicket-Keeper"] + role_counts["All-Rounder"]
    if 6 <= bat_depth_count <= 8:
        bat_depth_score = 95.0
    elif bat_depth_count in (5, 9):
        bat_depth_score = 72.0
    else:
        bat_depth_score = 45.0

    if bowling_options >= 6:
        bowl_opt_score = 98.0
    elif bowling_options == 5:
        bowl_opt_score = 84.0
    elif bowling_options == 4:
        bowl_opt_score = 52.0
    else:
        bowl_opt_score = 25.0

    if pace_options > 0 and spin_options > 0:
        attack_mix_score = 95.0 if (pace_options >= 2 and spin_options >= 1) else 80.0
        attack_mix_note = f"{pace_options} pace/medium and {spin_options} spin option(s)."
    elif bowling_types["Unspecified"] > 0 and (pace_options + spin_options == 0):
        attack_mix_score = 60.0
        attack_mix_note = "Bowling types (Pace/Spin) not yet recorded for bowlers."
    else:
        attack_mix_score = 45.0
        attack_mix_note = f"One-dimensional attack: {pace_options} pace/medium, {spin_options} spin."

    wk_score = 100.0 if wk_count >= 1 else 0.0
    ar_struct_score = 95.0 if role_counts["All-Rounder"] >= 2 else (72.0 if role_counts["All-Rounder"] == 1 else 35.0)
    perf_vals = [x for x in (batting_strength, bowling_strength) if x is not None]
    perf_score = round(float(np.mean(perf_vals)), 1) if perf_vals else None

    balance_factors = [
        {
            "factor": "XI Completeness",
            "score": round(xi_score, 1),
            "weight": 15,
            "status": _status(xi_score),
            "note": f"{count}/11 players selected.",
        },
        {
            "factor": "Batting Depth",
            "score": round(bat_depth_score, 1),
            "weight": 18,
            "status": _status(bat_depth_score),
            "note": f"{bat_depth_count} batting-capable players (Batters + WK + All-Rounders).",
        },
        {
            "factor": "Bowling Options",
            "score": round(bowl_opt_score, 1),
            "weight": 20,
            "status": _status(bowl_opt_score),
            "note": f"{bowling_options} bowling options (Bowlers + All-Rounders).",
        },
        {
            "factor": "Pace vs Spin Variety",
            "score": round(attack_mix_score, 1),
            "weight": 12,
            "status": _status(attack_mix_score),
            "note": attack_mix_note,
        },
        {
            "factor": "Wicket-Keeper Coverage",
            "score": round(wk_score, 1),
            "weight": 10,
            "status": _status(wk_score),
            "note": f"{wk_count} Wicket-Keeper(s) in XI.",
        },
        {
            "factor": "All-Rounder Flexibility",
            "score": round(ar_struct_score, 1),
            "weight": 10,
            "status": _status(ar_struct_score),
            "note": f"{role_counts['All-Rounder']} All-Rounder(s) providing balance.",
        },
    ]
    if perf_score is not None:
        balance_factors.append({
            "factor": "Statistical Performance Rating",
            "score": perf_score,
            "weight": 15,
            "status": _status(perf_score),
            "note": f"Mean of recorded batting ({batting_strength}) & bowling ({bowling_strength}) strength.",
        })

    total_w = sum(f["weight"] for f in balance_factors)
    balance_score = round(sum(f["score"] * f["weight"] for f in balance_factors) / total_w, 1) if total_w > 0 else 0.0
    if duplicates:
        balance_score = round(max(0.0, balance_score - 12.0), 1)
    if injured_or_unavail:
        balance_score = round(max(0.0, balance_score - 5.0 * len(injured_or_unavail)), 1)

    return to_json_safe(
        {
            "player_count": count,
            "impact_player_count": len(impacts),
            "players_with_stats": len(with_stats),
            "data_coverage_pct": data_coverage_pct,
            "data_status": "recorded" if data_coverage_pct >= 60 else ("partial" if len(with_stats) > 0 else "unavailable"),
            "balance_score": balance_score,
            "balance_label": "Excellent" if balance_score >= 82 else ("Balanced" if balance_score >= 66 else ("Needs Tuning" if balance_score >= 48 else "Imbalanced")),
            "batting_strength": batting_strength,
            "bowling_strength": bowling_strength,
            "all_rounder_depth": all_rounder_depth,
            "wk_coverage": wk_count,
            "bowling_options": bowling_options,
            "pace_options": pace_options,
            "spin_options": spin_options,
            "powerplay_batting": powerplay_batting,
            "middle_batting": middle_batting,
            "death_bowling": death_bowling,
            "recent_form_score": recent_form_score,
            "has_captain": has_captain,
            "has_vice_captain": has_vc,
            "overseas_count": len(overseas_players),
            "composition": {
                "by_role": role_counts,
                "by_bowling_type": bowling_types,
            },
            "balance_factors": balance_factors,
            "validation_checks": checks,
            "is_valid_xi": all(c["passed"] for c in checks if c["severity"] == "error"),
            "players": evals,
            "impact_players": impacts,
        }
    )


def _pace_or_spin_rating(evals: list[dict[str, Any]], target_bucket: str) -> tuple[float | None, int]:
    scores = []
    cnt = 0
    for ev in evals:
        if ev.get("role") not in ("Bowler", "All-Rounder"):
            continue
        b = _bowling_type_bucket(ev)
        match = (target_bucket == "Spin" and b == "Spin") or (target_bucket == "Pace" and b in ("Pace", "Medium"))
        if match:
            cnt += 1
            if ev.get("bowling_score") is not None:
                scores.append(float(ev["bowling_score"]))
    return (_mean_or_none(scores), cnt)


def compare_teams(
    pbks_xi: list[dict[str, Any]],
    opponent_xi: list[dict[str, Any]],
    h2h_records: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    pbks_intel = analyze_squad(pbks_xi)
    opp_intel = analyze_squad(opponent_xi)
    pbks_evals = pbks_intel["players"]
    opp_evals = opp_intel["players"]

    # Powerplay composite (batting pp_sr + bowling pp_econ)
    def _phase_score(evals: list[dict[str, Any]], phase: str) -> float | None:
        vals: list[float] = []
        for ev in evals:
            dm = ev.get("derived_metrics") or {}
            if phase == "pp":
                if dm.get("pp_sr") is not None:
                    vals.append(min(100.0, max(0.0, (float(dm["pp_sr"]) - 100.0) / 85.0 * 100.0)))
                if dm.get("pp_econ") is not None:
                    vals.append(min(100.0, max(0.0, (10.5 - float(dm["pp_econ"])) / 4.8 * 100.0)))
            else:
                if dm.get("death_sr") is not None:
                    vals.append(min(100.0, max(0.0, (float(dm["death_sr"]) - 115.0) / 95.0 * 100.0)))
                if dm.get("death_bowling_effectiveness") is not None:
                    vals.append(float(dm["death_bowling_effectiveness"]))
        return _mean_or_none(vals)

    pbks_pp = _phase_score(pbks_evals, "pp") or pbks_intel["powerplay_batting"]
    opp_pp = _phase_score(opp_evals, "pp") or opp_intel["powerplay_batting"]
    pbks_death = _phase_score(pbks_evals, "death") or pbks_intel["death_bowling"]
    opp_death = _phase_score(opp_evals, "death") or opp_intel["death_bowling"]

    pbks_spin, pbks_spin_cnt = _pace_or_spin_rating(pbks_evals, "Spin")
    opp_spin, opp_spin_cnt = _pace_or_spin_rating(opp_evals, "Spin")
    pbks_pace, pbks_pace_cnt = _pace_or_spin_rating(pbks_evals, "Pace")
    opp_pace, opp_pace_cnt = _pace_or_spin_rating(opp_evals, "Pace")

    # Head-to-head — STRICTLY from recorded matches, NEVER invented!
    h2h_list = [r for r in (h2h_records or []) if isinstance(r, dict) and r.get("winner")]
    h2h_total = len(h2h_list)
    pbks_h2h_wins = 0
    opp_h2h_wins = 0
    if h2h_total > 0:
        for r in h2h_list:
            w = str(r.get("winner") or "").strip().upper()
            if w in ("PBKS", "PUNJAB KINGS", "KXIP", "KINGS XI PUNJAB"):
                pbks_h2h_wins += 1
            elif w not in ("TIE", "NO RESULT", "NR", "DRAW"):
                opp_h2h_wins += 1
        pbks_h2h_pct = round(pbks_h2h_wins / h2h_total * 100.0, 1)
        opp_h2h_pct = round(opp_h2h_wins / h2h_total * 100.0, 1)
        h2h_note = f"{pbks_h2h_wins}-{opp_h2h_wins} across {h2h_total} recorded match(es)."
    else:
        pbks_h2h_pct = None
        opp_h2h_pct = None
        h2h_note = "No historical H2H data recorded"

    def _edge(a: float | None, b: float | None) -> str:
        if a is None or b is None:
            return "Unavailable"
        if a - b >= 4.0:
            return "PBKS"
        if b - a >= 4.0:
            return "Opponent"
        return "Even"

    axes = [
        {
            "axis": "batting_depth",
            "label": "Batting Depth",
            "pbks": pbks_intel["batting_strength"],
            "opponent": opp_intel["batting_strength"],
            "edge": _edge(pbks_intel["batting_strength"], opp_intel["batting_strength"]),
            "note": None if (pbks_intel["batting_strength"] is not None or opp_intel["batting_strength"] is not None) else "Data unavailable — import player batting stats.",
        },
        {
            "axis": "bowling_depth",
            "label": "Bowling Depth",
            "pbks": pbks_intel["bowling_strength"],
            "opponent": opp_intel["bowling_strength"],
            "edge": _edge(pbks_intel["bowling_strength"], opp_intel["bowling_strength"]),
            "note": None if (pbks_intel["bowling_strength"] is not None or opp_intel["bowling_strength"] is not None) else "Data unavailable — import player bowling stats.",
        },
        {
            "axis": "all_rounder_strength",
            "label": "All-Rounder Strength",
            "pbks": pbks_intel["all_rounder_depth"],
            "opponent": opp_intel["all_rounder_depth"],
            "edge": _edge(pbks_intel["all_rounder_depth"], opp_intel["all_rounder_depth"]),
            "note": f"PBKS has {pbks_intel['composition']['by_role']['All-Rounder']} vs Opponent {opp_intel['composition']['by_role']['All-Rounder']} All-Rounder(s).",
        },
        {
            "axis": "powerplay_performance",
            "label": "Powerplay Performance",
            "pbks": pbks_pp,
            "opponent": opp_pp,
            "edge": _edge(pbks_pp, opp_pp),
            "note": None if (pbks_pp is not None and opp_pp is not None) else "Requires Powerplay phase stats.",
        },
        {
            "axis": "death_over_performance",
            "label": "Death-Over Performance",
            "pbks": pbks_death,
            "opponent": opp_death,
            "edge": _edge(pbks_death, opp_death),
            "note": None if (pbks_death is not None and opp_death is not None) else "Requires Death-over phase stats.",
        },
        {
            "axis": "spin_attack",
            "label": "Spin Attack",
            "pbks": pbks_spin,
            "opponent": opp_spin,
            "edge": _edge(pbks_spin, opp_spin),
            "note": f"PBKS {pbks_spin_cnt} vs Opponent {opp_spin_cnt} spin option(s).",
        },
        {
            "axis": "pace_attack",
            "label": "Pace Attack",
            "pbks": pbks_pace,
            "opponent": opp_pace,
            "edge": _edge(pbks_pace, opp_pace),
            "note": f"PBKS {pbks_pace_cnt} vs Opponent {opp_pace_cnt} pace/medium option(s).",
        },
        {
            "axis": "recent_form",
            "label": "Recent Form",
            "pbks": pbks_intel["recent_form_score"],
            "opponent": opp_intel["recent_form_score"],
            "edge": _edge(pbks_intel["recent_form_score"], opp_intel["recent_form_score"]),
            "note": None if (pbks_intel["recent_form_score"] is not None and opp_intel["recent_form_score"] is not None) else "Requires match-by-match logs.",
        },
        {
            "axis": "team_balance",
            "label": "Team Balance",
            "pbks": pbks_intel["balance_score"],
            "opponent": opp_intel["balance_score"],
            "edge": _edge(pbks_intel["balance_score"], opp_intel["balance_score"]),
            "note": "Structural & statistical balance score.",
        },
        {
            "axis": "head_to_head",
            "label": "Head-to-Head",
            "pbks": pbks_h2h_pct,
            "opponent": opp_h2h_pct,
            "edge": _edge(pbks_h2h_pct, opp_h2h_pct) if h2h_total > 0 else "Unavailable",
            "note": h2h_note,
        },
    ]

    # Key Player Matchups (only when stats exist!)
    key_matchups: list[dict[str, Any]] = []
    pbks_batters = sorted(
        [e for e in pbks_evals if e.get("batting_score") is not None],
        key=lambda e: float(e["batting_score"]),
        reverse=True,
    )
    opp_bowlers = sorted(
        [e for e in opp_evals if e.get("bowling_score") is not None],
        key=lambda e: float(e["bowling_score"]),
        reverse=True,
    )
    opp_batters = sorted(
        [e for e in opp_evals if e.get("batting_score") is not None],
        key=lambda e: float(e["batting_score"]),
        reverse=True,
    )
    pbks_bowlers = sorted(
        [e for e in pbks_evals if e.get("bowling_score") is not None],
        key=lambda e: float(e["bowling_score"]),
        reverse=True,
    )

    if pbks_batters and opp_bowlers:
        b, bw = pbks_batters[0], opp_bowlers[0]
        bt = _bowling_type_bucket(bw) or "Bowling"
        b_dm = b.get("derived_metrics") or {}
        bw_dm = bw.get("derived_metrics") or {}
        detail = f"PBKS batting score {b['batting_score']} vs Opponent bowling score {bw['bowling_score']}."
        if bt == "Spin" and b_dm.get("vs_spin_sr") is not None:
            detail += f" {b['full_name']} SR vs spin: {b_dm['vs_spin_sr']}."
        elif bt in ("Pace", "Medium") and b_dm.get("vs_pace_sr") is not None:
            detail += f" {b['full_name']} SR vs pace: {b_dm['vs_pace_sr']}."
        if bw_dm.get("economy_rate") is not None:
            detail += f" {bw['full_name']} economy: {bw_dm['economy_rate']}."
        key_matchups.append({
            "title": f"{b['full_name']} vs {bw['full_name']}",
            "category": f"PBKS Batter vs {bt}",
            "pbks_player": b["full_name"],
            "opponent_player": bw["full_name"],
            "advantage": "PBKS" if b["batting_score"] >= bw["bowling_score"] + 4 else ("Opponent" if bw["bowling_score"] >= b["batting_score"] + 4 else "Even"),
            "detail": detail,
        })

    if pbks_bowlers and opp_batters:
        bw, b = pbks_bowlers[0], opp_batters[0]
        bt = _bowling_type_bucket(bw) or "Bowling"
        bw_dm = bw.get("derived_metrics") or {}
        detail = f"PBKS bowling score {bw['bowling_score']} vs Opponent batting score {b['batting_score']}."
        if bw_dm.get("economy_rate") is not None:
            detail += f" {bw['full_name']} economy: {bw_dm['economy_rate']}."
        key_matchups.append({
            "title": f"{bw['full_name']} vs {b['full_name']}",
            "category": f"PBKS {bt} vs Opponent Batter",
            "pbks_player": bw["full_name"],
            "opponent_player": b["full_name"],
            "advantage": "PBKS" if bw["bowling_score"] >= b["batting_score"] + 4 else ("Opponent" if b["batting_score"] >= bw["bowling_score"] + 4 else "Even"),
            "detail": detail,
        })

    major_strengths = [f"{a['label']} advantage (PBKS {a['pbks']} vs {a['opponent']})" for a in axes if a["edge"] == "PBKS"]
    tactical_weaknesses = [f"{a['label']} deficit (PBKS {a['pbks']} vs {a['opponent']})" for a in axes if a["edge"] == "Opponent"]

    pbks_wins = sum(1 for a in axes if a["edge"] == "PBKS")
    opp_wins = sum(1 for a in axes if a["edge"] == "Opponent")
    available_axes = sum(1 for a in axes if a["pbks"] is not None and a["opponent"] is not None)

    if available_axes <= 1:
        overall_edge = "Insufficient Data"
        summary = "Only structural balance can be compared until player statistics are imported for both squads."
    elif pbks_wins > opp_wins:
        overall_edge = "PBKS"
        summary = f"PBKS leads {pbks_wins} of {available_axes} comparable axes (Opponent leads {opp_wins})."
    elif opp_wins > pbks_wins:
        overall_edge = "Opponent"
        summary = f"Opponent leads {opp_wins} of {available_axes} comparable axes (PBKS leads {pbks_wins})."
    else:
        overall_edge = "Balanced"
        summary = f"Evenly matched: {pbks_wins} axes each across {available_axes} comparable metrics."

    return to_json_safe(
        {
            "overall_edge": overall_edge,
            "summary": summary,
            "comparable_axes_count": available_axes,
            "pbks_axes_won": pbks_wins,
            "opponent_axes_won": opp_wins,
            "axes": axes,
            "head_to_head": {
                "recorded_matches": h2h_total,
                "pbks_wins": pbks_h2h_wins,
                "opponent_wins": opp_h2h_wins,
                "pbks_win_pct": pbks_h2h_pct,
                "status_label": h2h_note,
            },
            "pbks_intelligence": {k: v for k, v in pbks_intel.items() if k not in ("players", "impact_players")},
            "opponent_intelligence": {k: v for k, v in opp_intel.items() if k not in ("players", "impact_players")},
            "key_matchups": key_matchups,
            "major_strengths": major_strengths,
            "tactical_weaknesses": tactical_weaknesses,
        }
    )
