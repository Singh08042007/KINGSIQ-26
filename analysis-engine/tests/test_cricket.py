from __future__ import annotations

import csv
import io
import math
from datetime import datetime, timedelta
from pathlib import Path

import openpyxl
import pytest
from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)

REAL_PBKS_XLSX = Path(__file__).resolve().parent.parent.parent / "uploads" / "eff54435-67db-429d-9e4a-bc2ed8506d83.xlsx"


def _make_batter(name: str, runs=480, balls=310, inn=14, no=2, fours=42, sixes=22, pp_sr=145.0, death_sr=178.0, role="Batter", bt=None):
    return {
        "player_id": name.lower().replace(" ", "_"),
        "full_name": name,
        "role": role,
        "bowling_type": bt,
        "nationality": "India",
        "is_overseas": False,
        "availability_status": "Available",
        "stats_records": [
            {
                "season": "2025",
                "format": "T20",
                "matches": inn,
                "innings_batted": inn,
                "runs": runs,
                "balls_faced": balls,
                "not_outs": no,
                "fours": fours,
                "sixes": sixes,
                "dot_balls_faced": int(balls * 0.30),
                "pp_sr": pp_sr,
                "mid_sr": 136.0,
                "death_sr": death_sr,
                "vs_pace_sr": 152.0,
                "vs_spin_sr": 132.0,
            }
        ],
    }


def _make_bowler(name: str, ov=52.0, rc=390, wkts=19, mat=14, dots=132, bt="Pace", death_econ=9.0):
    return {
        "player_id": name.lower().replace(" ", "_"),
        "full_name": name,
        "role": "Bowler",
        "bowling_type": bt,
        "nationality": "India",
        "is_overseas": False,
        "availability_status": "Available",
        "stats_records": [
            {
                "season": "2025",
                "format": "T20",
                "matches": mat,
                "innings_bowled": mat,
                "overs_bowled": ov,
                "runs_conceded": rc,
                "wickets": wkts,
                "dot_balls_bowled": dots,
                "wides": 14,
                "no_balls": 2,
                "pp_econ": 7.1,
                "death_econ": death_econ,
                "vs_lhb_econ": 7.2,
                "vs_rhb_econ": 8.0,
            }
        ],
    }


def _make_team_xi(prefix: str, bat_scale: float = 1.0, bowl_econ_delta: float = 0.0, spin_heavy: bool = False):
    xi = [
        _make_batter(f"{prefix} Opener 1", runs=int(460 * bat_scale), balls=300, role="Batter"),
        _make_batter(f"{prefix} Opener 2", runs=int(410 * bat_scale), balls=280, role="Batter"),
        _make_batter(f"{prefix} Bat 3", runs=int(390 * bat_scale), balls=270, role="Batter"),
        {**_make_batter(f"{prefix} WK", runs=int(340 * bat_scale), balls=230, role="Wicket-Keeper"), "stats_records": [{**_make_batter(f"{prefix} WK", runs=int(340 * bat_scale), balls=230, role="Wicket-Keeper")["stats_records"][0], "catches": 11, "stumpings": 3}]},
        {
            "player_id": f"{prefix}_ar1",
            "full_name": f"{prefix} AR 1",
            "role": "All-Rounder",
            "bowling_type": "Spin" if spin_heavy else "Pace",
            "nationality": "India",
            "is_overseas": False,
            "availability_status": "Available",
            "stats_records": [{
                "matches": 14, "innings_batted": 13, "runs": int(310 * bat_scale), "balls_faced": 210, "not_outs": 3, "fours": 22, "sixes": 15,
                "innings_bowled": 12, "overs_bowled": 36.0, "runs_conceded": int(295 + bowl_econ_delta * 36), "wickets": 12, "dot_balls_bowled": 80,
                "death_econ": 9.2 + bowl_econ_delta,
            }],
        },
        {
            "player_id": f"{prefix}_ar2",
            "full_name": f"{prefix} AR 2",
            "role": "All-Rounder",
            "bowling_type": "Spin",
            "nationality": "India",
            "is_overseas": False,
            "availability_status": "Available",
            "stats_records": [{
                "matches": 14, "innings_batted": 12, "runs": int(250 * bat_scale), "balls_faced": 180, "not_outs": 2, "fours": 18, "sixes": 10,
                "innings_bowled": 12, "overs_bowled": 40.0, "runs_conceded": int(300 + bowl_econ_delta * 40), "wickets": 13, "dot_balls_bowled": 95,
                "death_econ": 8.9 + bowl_econ_delta,
            }],
        },
        _make_bowler(f"{prefix} B1", ov=52.0, rc=int(390 + bowl_econ_delta * 52), wkts=18, bt="Spin" if spin_heavy else "Pace", death_econ=8.8 + bowl_econ_delta),
        _make_bowler(f"{prefix} B2", ov=52.0, rc=int(395 + bowl_econ_delta * 52), wkts=17, bt="Spin" if spin_heavy else "Pace", death_econ=9.0 + bowl_econ_delta),
        _make_bowler(f"{prefix} B3", ov=48.0, rc=int(360 + bowl_econ_delta * 48), wkts=16, bt="Spin", death_econ=8.5 + bowl_econ_delta),
        _make_bowler(f"{prefix} B4", ov=48.0, rc=int(385 + bowl_econ_delta * 48), wkts=15, bt="Pace", death_econ=9.4 + bowl_econ_delta),
        _make_bowler(f"{prefix} B5", ov=44.0, rc=int(345 + bowl_econ_delta * 44), wkts=14, bt="Pace", death_econ=9.2 + bowl_econ_delta),
    ]
    xi[0]["is_captain"] = True
    return xi


def test_real_pbks_squad_excel_parse():
    if not REAL_PBKS_XLSX.exists():
        pytest.skip(f"Original uploaded PBKS workbook not present (e.g. cleared via system reset): {REAL_PBKS_XLSX}")
    r = client.post("/cricket/excel/parse-squad", json={"file_path": str(REAL_PBKS_XLSX)})
    assert r.status_code == 200, r.text
    data = r.json()
    assert data["sheet_name"] == "Squad"
    assert data["total_rows"] == 25
    assert data["duplicates"] == []
    roles = data["role_summary"]
    assert roles["Batter"] == 3
    assert roles["Wicket-Keeper"] == 3
    assert roles["All-Rounder"] == 8
    assert roles["Bowler"] == 11
    captain = next(p for p in data["players"] if p["is_captain"])
    assert captain["full_name"] == "Shreyas Iyer"


def test_squad_excel_markers_duplicates_and_stats_validation(tmp_path: Path):
    # Squad with (C)/(VC) markers and duplicate
    sq_path = tmp_path / "squad.xlsx"
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Team"
    ws.append(["Name", "Category", "Country", "Availability"])
    ws.append(["Shreyas Iyer (C)", "Batsman", "India", "Available"])
    ws.append(["Marcus Stoinis (VC)", "All Rounder", "Australia", "Doubtful"])
    ws.append(["Shreyas Iyer", "Batter", "India", "Available"])  # duplicate
    wb.save(sq_path)

    r_sq = client.post("/cricket/excel/parse-squad", json={"file_path": str(sq_path)})
    assert r_sq.status_code == 200
    sq = r_sq.json()
    assert sq["players"][0]["is_captain"] is True
    assert sq["players"][1]["is_vice_captain"] is True
    assert sq["players"][1]["is_overseas"] is True
    assert "Shreyas Iyer" in sq["duplicates"]

    # Stats aggregate with negative & invalid numeric values
    st_path = tmp_path / "stats.xlsx"
    wb2 = openpyxl.Workbook()
    ws2 = wb2.active
    ws2.append(["Player Name", "Matches", "Runs", "Balls Faced", "Wickets", "Economy"])
    ws2.append(["Shreyas Iyer", 14, 480, 310, 0, None])
    ws2.append(["Bad Row", 10, -50, "XYZ", 5, 8.2])
    wb2.save(st_path)

    r_st = client.post("/cricket/excel/parse-stats", json={"file_path": str(st_path), "season": "2025", "format": "T20"})
    assert r_st.status_code == 200
    st = r_st.json()
    assert st["mode"] == "aggregate"
    assert st["records"][0]["economy_rate"] is None  # never fabricated
    assert st["records"][1]["runs"] is None  # negative rejected
    assert st["records"][1]["balls_faced"] is None  # invalid rejected
    assert len(st["validation_errors"]) >= 2

    # Match logs auto-detection
    lg_path = tmp_path / "logs.xlsx"
    wb3 = openpyxl.Workbook()
    ws3 = wb3.active
    ws3.append(["Player Name", "Match Date", "Opponent", "Runs", "Balls Faced", "Dismissed"])
    ws3.append(["Shreyas Iyer", "2025-04-01", "MI", 52, 34, "FALSE"])
    wb3.save(lg_path)
    r_lg = client.post("/cricket/excel/parse-stats", json={"file_path": str(lg_path)})
    assert r_lg.status_code == 200
    lg = r_lg.json()
    assert lg["mode"] == "match_logs"
    assert lg["records"][0]["dismissed"] is False

    # Historical matches sorted chronologically
    hm_path = tmp_path / "hist.xlsx"
    wb4 = openpyxl.Workbook()
    ws4 = wb4.active
    ws4.append(["Match Date", "Team A", "Team B", "Winner", "Venue", "Pitch Type"])
    ws4.append(["2025-05-01", "PBKS", "MI", "PBKS", "Mullanpur", "Balanced"])
    ws4.append(["2025-03-22", "PBKS", "CSK", "CSK", "Chepauk", "Spin-friendly"])
    wb4.save(hm_path)
    r_hm = client.post("/cricket/excel/parse-historical-matches", json={"file_path": str(hm_path)})
    assert r_hm.status_code == 200
    dates = [m["match_date"] for m in r_hm.json()["matches"]]
    assert dates == sorted(dates)


def test_downloadable_templates():
    for ttype in ("squad", "player_stats", "match_logs", "historical_matches"):
        r = client.get(f"/cricket/templates/{ttype}")
        assert r.status_code == 200
        assert r.content[:2] == b"PK"
        wb = openpyxl.load_workbook(io.BytesIO(r.content))
        assert "Validation Notes" in wb.sheetnames
    r_bad = client.get("/cricket/templates/invalid_type")
    assert r_bad.status_code == 400


def test_master_team_template_and_full_5_sheet_parse(tmp_path: Path):
    # 1. Verify downloadable master_team template has 6 sheets & empty Row 2 on data sheets
    r = client.get("/cricket/templates/master_team")
    assert r.status_code == 200
    assert r.content[:2] == b"PK"
    wb = openpyxl.load_workbook(io.BytesIO(r.content))
    expected_sheets = [
        "TeamInfo",
        "Squad",
        "PlayerStats",
        "MatchLogs",
        "HistoricalMatches",
        "Instructions & Schema",
    ]
    assert wb.sheetnames == expected_sheets
    for sname in expected_sheets[:5]:
        ws = wb[sname]
        assert ws.max_row == 1, f"Expected empty Row 2+ in {sname}, got max_row={ws.max_row}"
    assert len([c.value for c in wb["PlayerStats"][1] if c.value]) == 52

    # 2. Populate all 5 data sheets with verified test rows and parse in one pass
    wb["TeamInfo"].append([
        "Mumbai Indians", "MI", "Mumbai", "Wankhede Stadium, Mumbai",
        "2026", "T20", "Hardik Pandya", "Mahela Jayawardene", "Test master workbook",
    ])
    wb["Squad"].append([
        "Rohit Sharma", "Batter", None, "India", "Right-hand bat", None, "None", "Available", None,
    ])
    wb["Squad"].append([
        "Hardik Pandya", "All-Rounder", "Captain", "India", "Right-hand bat", "Right-arm medium-fast", "Pace", "Available", None,
    ])
    wb["Squad"].append([
        "Jasprit Bumrah", "Bowler", "Vice-Captain", "India", "Right-hand bat", "Right-arm fast", "Pace", "Available", None,
    ])
    stats_row = ["Jasprit Bumrah", "2026", "T20", 14, 4, 22, 18, 12, 2, 0, 0, 2, 1, 6, 11.0, 122.2,
                 0, 0, None, 0, 0, None, 22, 18, 122.2, None, None, None, None,
                 14, 52.0, 338, 21, 16.1, 6.5, 14.8, "4/18", 142, 2, 8, 1,
                 5.8, 7, 6.2, 6, 7.6, 8, 6.3, 6.7, 5, 0, 1]
    wb["PlayerStats"].append(stats_row)
    wb["MatchLogs"].append([
        "Jasprit Bumrah", "2026-04-02", "PBKS", "Wankhede", "2026", "T20",
        2, 3, 0, 0, "FALSE", 4.0, 24, 3, 13, 1, 0,
    ])
    wb["HistoricalMatches"].append([
        "2025-04-12", "PBKS", "MI", "Mullanpur", "Balanced", "PBKS", "Bowl", "MI", 184, 187, "6 wickets", "T20",
    ])
    master_path = tmp_path / "master_mi.xlsx"
    wb.save(master_path)

    resp = client.post("/cricket/excel/parse-team-workbook", json={"file_path": str(master_path)})
    assert resp.status_code == 200, resp.text
    parsed = resp.json()
    assert parsed["sheets_analyzed"] == expected_sheets[:5]
    assert "Instructions & Schema" not in parsed["sheets_analyzed"]
    assert parsed["team_info"]["team_code"] == "MI"
    assert parsed["team_info"]["home_venue"] == "Wankhede Stadium, Mumbai"
    assert parsed["total_players"] == 3
    assert parsed["players_with_stats"] == 1
    assert parsed["stats_records"][0]["best_bowling"] == "4/18"
    assert parsed["stats_records"][0]["wickets"] == 21
    assert len(parsed["match_logs"]) == 1
    assert parsed["total_historical_matches"] == 1
    assert parsed["historical_matches"][0]["winner"] == "MI"


def test_player_data_integrity_and_role_math():
    # 1. Missing stats -> explicit Data unavailable, NEVER fake numbers
    r_empty = client.post(
        "/cricket/player/evaluate",
        json={"player": {"id": "p1", "full_name": "Kartik Chadha", "role": "Bowler"}, "stats_records": [], "match_logs": []},
    )
    assert r_empty.status_code == 200
    em = r_empty.json()
    assert em["data_status"] == "unavailable"
    assert em["status_label"] == "Data unavailable"
    assert em["rating"] is None
    assert em["data_coverage_pct"] == 0

    # 2. Exact Batter hand-check
    r_bat = client.post(
        "/cricket/player/evaluate",
        json={
            "player": {"id": "b1", "full_name": "Shreyas Iyer", "role": "Batter"},
            "stats_records": [{
                "matches": 10, "innings_batted": 10, "not_outs": 2,
                "runs": 400, "balls_faced": 250, "fours": 30, "sixes": 10,
                "dot_balls_faced": 75, "death_sr": 180.0,
            }],
            "match_logs": [
                {"match_date": "2025-04-01", "runs": 30, "balls_faced": 20},
                {"match_date": "2025-04-05", "runs": 45, "balls_faced": 28},
                {"match_date": "2025-04-10", "runs": 62, "balls_faced": 38},
                {"match_date": "2025-04-15", "runs": 70, "balls_faced": 40},
            ],
        },
    )
    assert r_bat.status_code == 200
    bat = r_bat.json()
    assert bat["data_status"] == "recorded"
    dm = bat["derived_metrics"]
    assert math.isclose(dm["batting_avg"], 400 / 8, abs_tol=0.01)      # 50.0
    assert math.isclose(dm["strike_rate"], 400 / 250 * 100, abs_tol=0.01)  # 160.0
    assert math.isclose(dm["boundary_pct"], (4 * 30 + 6 * 10) / 400 * 100, abs_tol=0.01)  # 45.0
    assert math.isclose(dm["dot_ball_pct_bat"], 75 / 250 * 100, abs_tol=0.01)  # 30.0
    assert dm["run_consistency"] is not None
    assert dm["recent_form_trend"] == "Rising"

    # 3. Exact Bowler hand-check + distinct role formula
    r_bw = client.post(
        "/cricket/player/evaluate",
        json={
            "player": {"id": "bw1", "full_name": "Yuzvendra Chahal", "role": "Bowler", "bowling_type": "Spin"},
            "stats_records": [{
                "matches": 10, "innings_bowled": 10, "overs_bowled": 38.2,  # 230 balls
                "runs_conceded": 276, "wickets": 15, "dot_balls_bowled": 92,
                "death_econ": 8.4,
            }],
        },
    )
    assert r_bw.status_code == 200
    bw = r_bw.json()
    bdm = bw["derived_metrics"]
    expected_overs = 230 / 6.0
    assert math.isclose(bdm["economy_rate"], 276 / expected_overs, abs_tol=0.02)
    assert math.isclose(bdm["bowling_sr"], 230 / 15, abs_tol=0.02)
    assert math.isclose(bdm["bowling_avg"], 276 / 15, abs_tol=0.02)
    # Distinct factor names between Batter and Bowler
    bat_factors = {f["factor"] for f in bat["rating_factors"]}
    bw_factors = {f["factor"] for f in bw["rating_factors"]}
    assert bat_factors != bw_factors

    # 4. Wicket-Keeper dismissals/match
    r_wk = client.post(
        "/cricket/player/evaluate",
        json={
            "player": {"id": "wk1", "full_name": "Prabhsimran Singh", "role": "Wicket-Keeper"},
            "stats_records": [{"matches": 10, "innings_batted": 10, "not_outs": 0, "runs": 320, "balls_faced": 200, "catches": 9, "stumpings": 3}],
        },
    )
    assert r_wk.status_code == 200
    assert math.isclose(r_wk.json()["derived_metrics"]["dismissals_per_match"], 1.2, abs_tol=0.01)

    # 5. Batch ranking puts recorded player ahead of unavailable player
    r_batch = client.post(
        "/cricket/players/evaluate-batch",
        json={"players": [
            {"id": "p1", "full_name": "No Stats", "role": "Bowler"},
            {"id": "b1", "full_name": "With Stats", "role": "Batter", "stats": {"matches": 10, "innings_batted": 10, "runs": 350, "balls_faced": 230, "not_outs": 1}},
        ]},
    )
    assert r_batch.status_code == 200
    bdata = r_batch.json()
    assert bdata["with_stats_count"] == 1
    assert bdata["unavailable_count"] == 1
    assert bdata["evaluations"][0]["full_name"] == "With Stats"


def test_squad_intel_and_team_comparison():
    pbks = _make_team_xi("PBKS", bat_scale=1.15, bowl_econ_delta=-0.6)
    opp = _make_team_xi("OPP", bat_scale=0.92, bowl_econ_delta=0.4)

    r_sq = client.post("/cricket/squad/intelligence", json={"players": pbks})
    assert r_sq.status_code == 200
    sq = r_sq.json()
    assert sq["player_count"] == 11
    assert sq["is_valid_xi"] is True
    assert sq["balance_score"] >= 75
    assert len(sq["balance_factors"]) >= 6

    # Compare WITHOUT H2H -> MUST NOT invent H2H!
    r_cmp = client.post("/cricket/team/compare", json={"pbks_xi": pbks, "opponent_xi": opp, "h2h_records": []})
    assert r_cmp.status_code == 200
    cmp = r_cmp.json()
    assert len(cmp["axes"]) == 10
    h2h_axis = next(a for a in cmp["axes"] if a["axis"] == "head_to_head")
    assert h2h_axis["pbks"] is None
    assert "No historical H2H" in h2h_axis["note"]
    assert cmp["overall_edge"] == "PBKS"

    # Compare WITH recorded H2H
    r_cmp2 = client.post(
        "/cricket/team/compare",
        json={
            "pbks_xi": pbks,
            "opponent_xi": opp,
            "h2h_records": [
                {"winner": "PBKS"}, {"winner": "PBKS"}, {"winner": "OPP"}, {"winner": "PBKS"},
            ],
        },
    )
    assert r_cmp2.status_code == 200
    h2h_axis2 = next(a for a in r_cmp2.json()["axes"] if a["axis"] == "head_to_head")
    assert math.isclose(h2h_axis2["pbks"], 75.0, abs_tol=0.1)


def test_pre_match_prediction_baseline_and_leak_free_ml():
    pbks_spin = _make_team_xi("PBKS", bat_scale=1.0, bowl_econ_delta=0.0, spin_heavy=True)
    opp_pace = _make_team_xi("OPP", bat_scale=1.0, bowl_econ_delta=0.0, spin_heavy=False)

    # Without historical matches -> preliminary baseline
    r_spin = client.post(
        "/cricket/predict/pre-match",
        json={"pbks_xi": pbks_spin, "opponent_xi": opp_pace, "pitch_type": "Spin-friendly", "toss_winner": "PBKS", "toss_decision": "Bowl", "dew_factor": True},
    )
    assert r_spin.status_code == 200
    ps = r_spin.json()
    assert ps["is_preliminary"] is True
    assert ps["model_version"] == "kingsiq-stat-v1.0"
    assert ps["validation_metrics"] is None
    assert math.isclose(ps["pbks_win_prob"] + ps["opponent_win_prob"], 100.0, abs_tol=0.2)

    r_pace = client.post(
        "/cricket/predict/pre-match",
        json={"pbks_xi": pbks_spin, "opponent_xi": opp_pace, "pitch_type": "Pace-friendly", "toss_winner": "OPPONENT", "toss_decision": "Bowl", "dew_factor": True},
    )
    assert r_pace.status_code == 200
    assert ps["pbks_win_prob"] > r_pace.json()["pbks_win_prob"]

    # With 28 chronological synthetic historical matches -> Layer 2 ML calibration
    start = datetime(2024, 3, 1)
    hist = []
    for i in range(28):
        dt = (start + timedelta(days=i * 3)).date().isoformat()
        winner = "PBKS" if (i % 3 != 0) else "CSK"
        hist.append({
            "match_date": dt,
            "team_a": "PBKS",
            "team_b": "CSK",
            "pitch_type": "Balanced" if i % 2 == 0 else "Batting-friendly",
            "toss_winner": "PBKS" if i % 2 == 0 else "CSK",
            "toss_decision": "Bowl",
            "winner": winner,
        })

    r_ml = client.post(
        "/cricket/predict/pre-match",
        json={"pbks_xi": pbks_spin, "opponent_xi": opp_pace, "pitch_type": "Balanced", "historical_matches": hist},
    )
    assert r_ml.status_code == 200
    ml = r_ml.json()
    assert ml["model_version"] == "kingsiq-hybrid-ml-v1.0"
    assert ml["validation_metrics"] is not None
    assert ml["validation_metrics"]["validation_method"] == "chronological_holdout_no_leakage"
    assert 0.0 <= ml["validation_metrics"]["holdout_brier_score"] <= 1.0


def test_empty_opponent_guardrail_and_team_workbook_parser(tmp_path: Path):
    # 1. Guardrail: 0-player opponent MUST NOT emit a static bogus probability
    pbks = _make_team_xi("PBKS", bat_scale=1.0, bowl_econ_delta=0.0)
    r_empty = client.post(
        "/cricket/predict/pre-match",
        json={"pbks_xi": pbks, "opponent_xi": [], "pitch_type": "Balanced"},
    )
    assert r_empty.status_code == 200
    data = r_empty.json()
    assert data["can_predict"] is False
    assert data["analysis_readiness"] == "missing_opponent_squad"
    assert data["pbks_win_prob"] is None
    assert data["opponent_win_prob"] is None

    # 2. Combined multi-sheet team workbook with extra numeric column
    wb_path = tmp_path / "opponent_team.xlsx"
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Squad & Stats"
    ws.append(["Player Name", "Role", "Designation", "Nationality", "Matches", "Runs", "Balls Faced", "Wickets", "Overs Bowled", "Runs Conceded", "Impact Index"])
    ws.append(["Rohit Sharma", "Batter", "Captain", "India", 14, 420, 290, 0, 0, 0, 82.5])
    ws.append(["Jasprit Bumrah", "Bowler", None, "India", 13, 18, 22, 20, 50.0, 325, 94.1])
    ws.append(["Hardik Pandya", "All-Rounder", None, "India", 14, 290, 200, 11, 34.0, 298, 86.0])
    ws2 = wb.create_sheet("Match Logs")
    ws2.append(["Player Name", "Match Date", "Opponent", "Runs", "Balls Faced", "Wickets", "Overs Bowled", "Runs Conceded"])
    ws2.append(["Rohit Sharma", "2026-04-02", "PBKS", 64, 41, 0, 0, 0])
    wb.save(wb_path)

    r_tw = client.post("/cricket/excel/parse-team-workbook", json={"file_path": str(wb_path), "season": "2026", "format": "T20"})
    assert r_tw.status_code == 200
    tw = r_tw.json()
    assert tw["total_players"] == 3
    assert tw["players_with_stats"] == 3
    assert "Impact Index" in tw["extra_columns_detected"]
    assert len(tw["match_logs"]) == 1
    bumrah_stat = next(r for r in tw["stats_records"] if r["full_name"] == "Jasprit Bumrah")
    assert bumrah_stat["wickets"] == 20
    assert math.isclose(bumrah_stat["extra_metrics"]["Impact Index"], 94.1, abs_tol=0.01)



def test_live_match_monotonicity_and_edge_cases():
    # Chase monotonicity: adding runs strictly increases batting win prob & lowers RRR
    base = client.post("/cricket/predict/live", json={
        "pre_match_pbks_prob": 50.0,
        "match_state": {"innings_number": 2, "batting_team": "PBKS", "runs": 100, "wickets": 3, "overs": 12.0, "target": 180},
    }).json()
    more_runs = client.post("/cricket/predict/live", json={
        "pre_match_pbks_prob": 50.0,
        "match_state": {"innings_number": 2, "batting_team": "PBKS", "runs": 120, "wickets": 3, "overs": 12.0, "target": 180},
    }).json()
    lost_wkt = client.post("/cricket/predict/live", json={
        "pre_match_pbks_prob": 50.0,
        "match_state": {"innings_number": 2, "batting_team": "PBKS", "runs": 100, "wickets": 5, "overs": 12.0, "target": 180},
    }).json()

    assert more_runs["pbks_win_prob"] > base["pbks_win_prob"]
    assert more_runs["required_run_rate"] < base["required_run_rate"]
    assert lost_wkt["pbks_win_prob"] < base["pbks_win_prob"]

    # Edge cases
    won = client.post("/cricket/predict/live", json={
        "match_state": {"innings_number": 2, "batting_team": "PBKS", "runs": 180, "wickets": 4, "overs": 18.2, "target": 180},
    }).json()
    assert won["pbks_win_prob"] == 100.0
    assert won["match_phase"] == "Completed"

    all_out = client.post("/cricket/predict/live", json={
        "match_state": {"innings_number": 2, "batting_team": "PBKS", "runs": 165, "wickets": 10, "overs": 19.1, "target": 180},
    }).json()
    assert all_out["pbks_win_prob"] == 0.0

    tied = client.post("/cricket/predict/live", json={
        "match_state": {"innings_number": 2, "batting_team": "PBKS", "runs": 179, "wickets": 9, "overs": 20.0, "target": 180},
    }).json()
    assert tied["pbks_win_prob"] == 50.0


def test_match_analytics_and_exports():
    updates = [
        {"seq_no": 1, "innings_number": 2, "total_runs": 4, "total_wickets": 0, "balls_completed": 1, "runs_delta": 4, "wickets_delta": 0, "balls_delta": 1, "striker_name": "Prabhsimran", "bowler_name": "Bumrah", "target": 180},
        {"seq_no": 2, "innings_number": 2, "total_runs": 10, "total_wickets": 0, "balls_completed": 2, "runs_delta": 6, "wickets_delta": 0, "balls_delta": 1, "striker_name": "Prabhsimran", "bowler_name": "Bumrah", "target": 180},
        {"seq_no": 3, "innings_number": 2, "total_runs": 10, "total_wickets": 1, "balls_completed": 3, "runs_delta": 0, "wickets_delta": 1, "balls_delta": 1, "striker_name": "Prabhsimran", "bowler_name": "Bumrah", "target": 180},
        {"seq_no": 4, "innings_number": 2, "total_runs": 26, "total_wickets": 1, "balls_completed": 12, "runs_delta": 16, "wickets_delta": 0, "balls_delta": 6, "striker_name": "Shreyas Iyer", "bowler_name": "Boult", "target": 180},
    ]
    prob_hist = [
        {"innings_number": 2, "balls_completed": 1, "pbks_win_prob": 52.0, "opponent_win_prob": 48.0},
        {"innings_number": 2, "balls_completed": 3, "pbks_win_prob": 41.0, "opponent_win_prob": 59.0},
    ]
    r_an = client.post(
        "/cricket/match/analytics",
        json={"match_meta": {"overs_limit": 20}, "score_updates": updates, "probability_history": prob_hist},
    )
    assert r_an.status_code == 200
    an = r_an.json()
    assert len(an["run_progression"]) == 4
    assert len(an["partnerships"]) >= 2
    assert an["boundary_dot_summary"]["fours"] == 1
    assert an["boundary_dot_summary"]["sixes"] == 1
    assert any(e["type"] == "wicket" for e in an["critical_events"])
    assert any(e["type"] == "big_over" for e in an["critical_events"])
    assert any(e["type"] == "probability_swing" for e in an["critical_events"])

    export_payload = {
        "report_title": "PBKS vs MI Pre-Match Intelligence",
        "report_type": "match_prediction",
        "summary": {"pbks_win_prob": "58.4%", "model_version": "kingsiq-stat-v1.0", "status": "Preliminary"},
        "payload": {
            "pbks_win_prob": 58.4,
            "opponent_win_prob": 41.6,
            "factor_contributions": [
                {"factor": "Batting Strength", "impact_pbks_pct": 5.2, "explanation": "Stronger top order."},
                {"factor": "Bowling Strength", "impact_pbks_pct": 3.1, "explanation": "Better spin control."},
            ],
            "insights": ["PBKS holds a modest edge in middle overs."],
        },
    }

    # PDF
    r_pdf = client.post("/cricket/export/pdf", json=export_payload)
    assert r_pdf.status_code == 200
    assert r_pdf.headers["content-type"] == "application/pdf"
    assert r_pdf.content.startswith(b"%PDF-")
    assert b"%%EOF" in r_pdf.content[-32:]
    assert b"xref" in r_pdf.content

    # XLSX
    r_xlsx = client.post("/cricket/export/xlsx", json=export_payload)
    assert r_xlsx.status_code == 200
    assert r_xlsx.content[:2] == b"PK"
    wb = openpyxl.load_workbook(io.BytesIO(r_xlsx.content))
    assert "Summary" in wb.sheetnames
    assert len(wb.sheetnames) >= 2

    # CSV
    r_csv = client.post("/cricket/export/csv", json=export_payload)
    assert r_csv.status_code == 200
    rows = list(csv.reader(io.StringIO(r_csv.content.decode("utf-8"))))
    assert len(rows) >= 4


def test_qa_math_and_monotonicity_regressions():
    from app.cricket.live_match import predict_live_match

    # 1. Fractional overs in match-log aggregation (3.3 ov = 21 balls, NOT 3.5 -> 23 balls)
    r_log = client.post(
        "/cricket/player/evaluate",
        json={
            "player": {"id": "lb1", "full_name": "Log Bowler", "role": "Bowler"},
            "match_logs": [
                {"match_date": "2026-04-01", "overs_bowled": 3.3, "runs_conceded": 35, "wickets": 2, "dot_balls_bowled": 7},
            ],
        },
    )
    assert r_log.status_code == 200
    ldm = r_log.json()["derived_metrics"]
    assert math.isclose(ldm["economy_rate"], 10.0, abs_tol=0.01)
    assert math.isclose(ldm["bowling_sr"], 10.5, abs_tol=0.01)
    assert r_log.json()["recorded_stats"]["overs_bowled"] == 3.3

    # 2. Falsy 0.0 score must NOT fall back to pp_sr
    r_zero = client.post(
        "/cricket/player/evaluate",
        json={
            "player": {"id": "bz1", "full_name": "Zero Death SR", "role": "Batter"},
            "stats_records": [{
                "matches": 10, "innings_batted": 10, "not_outs": 1, "runs": 300, "balls_faced": 220,
                "pp_sr": 160.0, "death_sr": 100.0,
            }],
        },
    )
    assert r_zero.status_code == 200
    phase_f = next(f for f in r_zero.json()["rating_factors"] if f["factor"] == "Phase & Pressure Performance")
    assert phase_f["score"] == 0.0
    assert phase_f["raw_value"] == "Death SR 100.0"

    # 3. Specific QA repro cases for live chase monotonicity
    p0 = predict_live_match(50.0, {"innings_number": 2, "overs_limit": 20, "runs": 0, "wickets": 0, "balls_completed": 60, "target": 150, "batting_team": "PBKS"})["pbks_win_prob"]
    p2 = predict_live_match(50.0, {"innings_number": 2, "overs_limit": 20, "runs": 2, "wickets": 0, "balls_completed": 60, "target": 150, "batting_team": "PBKS"})["pbks_win_prob"]
    assert p2 >= p0

    p132 = predict_live_match(50.0, {"innings_number": 2, "overs_limit": 20, "runs": 132, "wickets": 1, "balls_completed": 60, "target": 240, "batting_team": "PBKS"})["pbks_win_prob"]
    p133 = predict_live_match(50.0, {"innings_number": 2, "overs_limit": 20, "runs": 133, "wickets": 1, "balls_completed": 60, "target": 240, "batting_team": "PBKS"})["pbks_win_prob"]
    assert p133 >= p132

    # 4. Full grid monotonicity check over (target, balls_completed, wickets, runs)
    for target in (120, 150, 180, 210, 240):
        for balls in (12, 36, 60, 90, 108, 114):
            for wkts in range(0, 10):
                prev_p = -1.0
                for runs in range(0, target, 3):
                    cur_p = predict_live_match(
                        50.0,
                        {"innings_number": 2, "overs_limit": 20, "runs": runs, "wickets": wkts, "balls_completed": balls, "target": target, "batting_team": "PBKS"},
                    )["pbks_win_prob"]
                    assert cur_p >= prev_p, f"Runs monotonicity violated at target={target}, balls={balls}, wkts={wkts}, runs={runs}: {cur_p} < {prev_p}"
                    prev_p = cur_p

                # Wickets monotonicity at representative run levels
                for runs in (0, target // 4, target // 2, (3 * target) // 4, target - 5):
                    if wkts < 9:
                        pw0 = predict_live_match(
                            50.0,
                            {"innings_number": 2, "overs_limit": 20, "runs": runs, "wickets": wkts, "balls_completed": balls, "target": target, "batting_team": "PBKS"},
                        )["pbks_win_prob"]
                        pw1 = predict_live_match(
                            50.0,
                            {"innings_number": 2, "overs_limit": 20, "runs": runs, "wickets": wkts + 1, "balls_completed": balls, "target": target, "batting_team": "PBKS"},
                        )["pbks_win_prob"]
                        assert pw1 <= pw0, f"Wickets monotonicity violated at target={target}, balls={balls}, runs={runs}, wkts={wkts}->{wkts+1}: {pw1} > {pw0}"


def test_manhattan_excludes_manual_multi_over_summary_and_fixes_opening_wide():
    # Innings 1 (PBKS): single manual summary 264/6 at 20.0 ov (120 balls)
    updates = [
        {
            "seq_no": 1,
            "innings_number": 1,
            "update_mode": "manual",
            "total_runs": 264,
            "total_wickets": 6,
            "balls_completed": 120,
            "runs_delta": 264,
            "wickets_delta": 6,
        },
    ]
    # Innings 2 (MI): ball-by-ball overs 1..19 (114 legal balls) + opening-over wide at 3.0 (over 4)
    seq = 1
    cum_runs = 0
    cum_wkts = 0
    for over_idx in range(19):  # 0..18 -> overs 1..19
        if over_idx == 3:
            # Opening-over wide at 3.0 before any legal ball of Over 4 is bowled
            cum_runs += 1
            updates.append({
                "seq_no": seq,
                "innings_number": 2,
                "update_mode": "ball_by_ball",
                "total_runs": cum_runs,
                "total_wickets": cum_wkts,
                "balls_completed": 18,
                "runs_delta": 1,
                "wickets_delta": 0,
                "extra_type": "wide",
                "extra_runs": 1,
            })
            seq += 1
        for ball in range(1, 7):
            balls_comp = over_idx * 6 + ball
            r_delta = 2 if (over_idx == 18 and ball == 6) else 2
            w_delta = 1 if (over_idx in (3, 7, 10, 13, 14, 16, 18) and ball == 5) else 0
            cum_runs += r_delta
            cum_wkts += w_delta
            updates.append({
                "seq_no": seq,
                "innings_number": 2,
                "update_mode": "ball_by_ball",
                "total_runs": cum_runs,
                "total_wickets": cum_wkts,
                "balls_completed": balls_comp,
                "runs_delta": r_delta,
                "wickets_delta": w_delta,
            })
            seq += 1

    r_an = client.post(
        "/cricket/match/analytics",
        json={
            "match_meta": {"overs_limit": 20, "pbks_code": "PBKS", "opponent_code": "MI"},
            "innings_list": [
                {"innings_number": 1, "batting_team_code": "PBKS", "total_runs": 264, "wickets": 6},
                {"innings_number": 2, "batting_team_code": "MI", "total_runs": cum_runs, "wickets": cum_wkts},
            ],
            "score_updates": updates,
            "probability_history": [],
        },
    )
    assert r_an.status_code == 200
    an = r_an.json()

    # No Over 20 with 264 runs anywhere in Manhattan
    obo = an["over_by_over"]
    assert all(not (o["innings"] == 1 and o["over"] == 20) for o in obo)
    assert all(o["runs"] < 36 for o in obo)
    assert [o["over"] for o in obo] == list(range(1, 20))
    assert all(o["innings"] == 2 and o["batting_team_code"] == "MI" for o in obo)

    # Opening-over wide at 3.0 counted in Over 4 (13 runs), NOT Over 3 (12 runs)
    ov3 = next(o for o in obo if o["over"] == 3)
    ov4 = next(o for o in obo if o["over"] == 4)
    assert ov3["runs"] == 12
    assert ov4["runs"] == 13

    # Most expensive over & critical events exclude the 264-run manual summary
    assert an["tactical_intelligence"]["most_expensive_overs"][0]["runs"] == 13
    assert all("264" not in e["description"] for e in an["critical_events"])

    # Innings coverage reports Inn 1 as summary_only and Inn 2 as 19 tracked overs
    cov = {c["innings"]: c for c in an["innings_over_coverage"]}
    assert cov[1]["summary_only"] is True
    assert cov[1]["tracked_overs"] == 0
    assert cov[2]["summary_only"] is False
    assert cov[2]["tracked_overs"] == 19

    # Death Overs wicket count must NOT include Inn 1's 6 manual-summary wickets
    wk_map = {w["phase"]: w["wickets"] for w in an["wicket_distribution"]}
    assert wk_map["Death Overs"] == 2


def test_path_confinement_and_internal_secret_middleware(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    from app.config import UPLOAD_DIR, resolve_input_path

    # Traversal and system paths must be rejected
    for bad_path in (
        "../../etc/passwd",
        r"C:\Windows\System32\drivers\etc\hosts",
        "/etc/passwd",
        "../backend/src/index.ts",
        "foo\x00bar.xlsx",
    ):
        with pytest.raises(ValueError, match="outside allowed storage directories"):
            resolve_input_path(bad_path)

    # Pytest temp dir is allowed while PYTEST_CURRENT_TEST is set
    sample_file = tmp_path / "allowed.xlsx"
    sample_file.write_bytes(b"placeholder")
    assert resolve_input_path(str(sample_file)) == sample_file.resolve()

    # Disabling PYTEST_CURRENT_TEST and KINGSIQ_ALLOW_TEMP_PATHS blocks system temp dir
    monkeypatch.delenv("PYTEST_CURRENT_TEST", raising=False)
    monkeypatch.delenv("KINGSIQ_ALLOW_TEMP_PATHS", raising=False)
    with pytest.raises(ValueError, match="outside allowed storage directories"):
        resolve_input_path(str(sample_file))

    # UPLOAD_DIR path remains allowed
    upload_candidate = UPLOAD_DIR / "test_confinement_check.xlsx"
    assert resolve_input_path(str(upload_candidate)) == upload_candidate.resolve()

    # Internal secret middleware enforces X-Internal-Secret while exempting /health
    monkeypatch.setenv("INTERNAL_API_SECRET", "top-secret-test-key")
    assert client.get("/health").status_code == 200
    assert client.post("/cricket/templates/bad").status_code in (403, 405)
    assert client.get("/cricket/templates/squad").status_code == 403
    assert client.get("/cricket/templates/squad", headers={"X-Internal-Secret": "wrong"}).status_code == 403
    assert client.get("/cricket/templates/squad", headers={"X-Internal-Secret": "top-secret-test-key"}).status_code == 200


def test_formula_injection_neutralization_csv_and_xlsx():
    from app.cricket.exporters import _sanitize_excel_cell, export_report_csv, export_report_xlsx

    # Unit checks for _sanitize_excel_cell
    assert _sanitize_excel_cell("=SUM(A1:A5)") == "'=SUM(A1:A5)"
    assert _sanitize_excel_cell("+cmd|' /C calc'!A0") == "'+cmd|' /C calc'!A0"
    assert _sanitize_excel_cell("@SUM(1+1)") == "'@SUM(1+1)"
    assert _sanitize_excel_cell("\t=1+1") == "'\t=1+1"
    assert _sanitize_excel_cell("\r=1+1") == "'\r=1+1"
    assert _sanitize_excel_cell("-cmd|' /C calc'!A0") == "'-cmd|' /C calc'!A0"
    # Real numbers and negative numeric strings preserved intact
    assert _sanitize_excel_cell(-4.5) == -4.5
    assert _sanitize_excel_cell(42) == 42
    assert _sanitize_excel_cell("-4.5") == "-4.5"
    assert _sanitize_excel_cell("-12") == "-12"

    evil_payload = {
        "factor_contributions": [
            {"factor": "=HYPERLINK(\"http://evil.example\")", "impact": "-4.5", "note": "+1+2"},
            {"factor": "@SUM(A1:A2)", "impact": -7.25, "note": "-cmd|' /C calc'!A0"},
            {"factor": "\tformula", "impact": 3.5, "note": "\rformula"},
        ],
        "insights": ["=1+1"],
    }

    # CSV check
    csv_bytes = export_report_csv("=EvilTitle", "match_prediction", evil_payload)
    rows = list(csv.reader(io.StringIO(csv_bytes.decode("utf-8"))))
    flat_csv = [cell for row in rows for cell in row]
    assert "'=HYPERLINK(\"http://evil.example\")" in flat_csv
    assert "'+1+2" in flat_csv
    assert "'@SUM(A1:A2)" in flat_csv
    assert "'-cmd|' /C calc'!A0" in flat_csv
    assert "'\tformula" in flat_csv
    assert "'\rformula" in flat_csv
    assert "-4.5" in flat_csv
    assert "-7.25" in flat_csv

    # XLSX check
    xlsx_bytes = export_report_xlsx("=EvilTitle", "match_prediction", {"metric": "=2+2", "neg": "-4.5"}, evil_payload)
    wb = openpyxl.load_workbook(io.BytesIO(xlsx_bytes))
    summary_vals = [cell.value for row in wb["Summary"].iter_rows() for cell in row if cell.value is not None]
    assert any(isinstance(v, str) and v.startswith("'=") for v in summary_vals)
    assert "-4.5" in summary_vals

    data_sheet = wb[wb.sheetnames[1]]
    data_vals = [cell.value for row in data_sheet.iter_rows(min_row=2) for cell in row if cell.value is not None]
    assert "'=HYPERLINK(\"http://evil.example\")" in data_vals
    assert "'+1+2" in data_vals
    assert "'@SUM(A1:A2)" in data_vals
    assert "-4.5" in data_vals
    assert "-7.25" in data_vals


def test_worm_comparison_per_innings_breakdowns_and_odi_phases():
    from app.cricket.live_match import compute_match_analytics

    # ODI 50-over match where Opponent bats 1st (Inn 1) and PBKS bats 2nd (Inn 2)
    updates = [
        # Inn 1 (MI): Over 10 boundary (ball 60 -> Powerplay), Over 25 (Middle), Over 41 (Death), negative delta clamped
        {"seq_no": 1, "innings_number": 1, "total_runs": 50, "total_wickets": 1, "balls_completed": 60, "runs_delta": 4, "wickets_delta": 1, "balls_delta": 1, "is_four": True},
        {"seq_no": 2, "innings_number": 1, "total_runs": 130, "total_wickets": 2, "balls_completed": 150, "runs_delta": 0, "wickets_delta": 1, "balls_delta": 1},
        {"seq_no": 3, "innings_number": 1, "total_runs": 240, "total_wickets": 4, "balls_completed": 246, "runs_delta": 6, "wickets_delta": 2, "balls_delta": 1, "is_six": True},
        {"seq_no": 4, "innings_number": 1, "total_runs": 238, "total_wickets": 4, "balls_completed": 247, "runs_delta": -2, "wickets_delta": -1, "balls_delta": 1},
        # Inn 2 (PBKS): Over 10 and Over 41
        {"seq_no": 5, "innings_number": 2, "total_runs": 62, "total_wickets": 0, "balls_completed": 60, "runs_delta": 4, "wickets_delta": 0, "balls_delta": 1, "is_four": True},
        {"seq_no": 6, "innings_number": 2, "total_runs": 241, "total_wickets": 3, "balls_completed": 246, "runs_delta": 1, "wickets_delta": 1, "balls_delta": 1},
    ]
    res = compute_match_analytics(
        match_meta={"overs_limit": 50, "pbks_code": "PBKS", "opponent_code": "MI"},
        innings_list=[
            {"innings_number": 1, "batting_team_code": "MI", "total_runs": 238, "wickets": 4},
            {"innings_number": 2, "batting_team_code": "PBKS", "total_runs": 241, "wickets": 3},
        ],
        score_updates=updates,
        probability_history=[],
    )

    # Worm maps PBKS = Inn 2 and Opponent = Inn 1 accurately
    # (246 balls = 41.0 ov -> Over 41; 247 balls = 41.1 ov -> Over 42)
    worm = {row["over"]: row for row in res["worm_comparison"]}
    assert 10 in worm and 25 in worm and 41 in worm and 42 in worm
    assert worm[10]["over_label"] == "Ov 10"
    assert worm[10]["opponent_runs"] == 50
    assert worm[10]["pbks_runs"] == 62
    assert worm[25]["opponent_runs"] == 130
    assert worm[25]["pbks_runs"] is None
    assert worm[41]["opponent_runs"] == 240
    assert worm[41]["pbks_runs"] == 241
    assert worm[42]["opponent_runs"] == 238

    # ODI phase boundaries: Over 10 -> Powerplay, Over 25 -> Middle Overs, Over 41 -> Death Overs
    wk_inn1 = {w["phase"]: w["wickets"] for w in res["wicket_distribution_by_innings"]["1"]}
    wk_inn2 = {w["phase"]: w["wickets"] for w in res["wicket_distribution_by_innings"]["2"]}
    assert wk_inn1 == {"Powerplay": 1, "Middle Overs": 1, "Death Overs": 2}
    assert wk_inn2 == {"Powerplay": 0, "Middle Overs": 0, "Death Overs": 1}

    # Boundary/dot breakdowns per innings (negative delta update had balls_delta=1, runs clamped to 0 -> dot)
    bd1 = res["boundary_dot_by_innings"]["1"]
    bd2 = res["boundary_dot_by_innings"]["2"]
    assert bd1["fours"] == 1 and bd1["sixes"] == 1 and bd1["boundary_runs"] == 10
    assert bd1["dots"] == 2
    assert bd2["fours"] == 1 and bd2["sixes"] == 0 and bd2["rotation_runs_balls"] == 1

    # Clamped negative deltas must never reduce over runs/wickets below 0
    assert all(o["runs"] >= 0 and o["wickets"] >= 0 for o in res["over_by_over"])


def test_monte_carlo_ci_and_phase_advantage():
    from app.cricket.prediction_engine import predict_pre_match

    pbks_xi = _make_team_xi("PBKS", bat_scale=1.1, bowl_econ_delta=-0.3)
    opp_xi = _make_team_xi("OPP", bat_scale=0.95, bowl_econ_delta=0.3)

    # Roster-only (low coverage, 0 historical matches) -> wider CI
    roster_pbks = [{"full_name": f"P{i}", "role": "Batter" if i < 6 else "Bowler"} for i in range(11)]
    roster_opp = [{"full_name": f"O{i}", "role": "Batter" if i < 6 else "Bowler"} for i in range(11)]
    low_res = predict_pre_match(roster_pbks, roster_opp, venue="Mullanpur", pitch_type="Balanced")
    assert 2.0 <= low_res["win_prob_ci_low"] <= low_res["pbks_win_prob"] <= low_res["win_prob_ci_high"] <= 98.0

    # Full stats + 30 historical matches -> narrower CI & deterministic reproducibility
    start = datetime(2024, 3, 1)
    hist = [
        {
            "match_date": (start + timedelta(days=i * 3)).date().isoformat(),
            "team_a": "PBKS",
            "team_b": "MI",
            "pitch_type": "Balanced",
            "toss_winner": "PBKS" if i % 2 == 0 else "MI",
            "toss_decision": "Bowl",
            "winner": "PBKS" if i % 2 == 0 else "MI",
        }
        for i in range(30)
    ]
    high_res_1 = predict_pre_match(pbks_xi, opp_xi, venue="Mullanpur", pitch_type="Balanced", historical_matches=hist)
    high_res_2 = predict_pre_match(pbks_xi, opp_xi, venue="Mullanpur", pitch_type="Balanced", historical_matches=hist)

    assert high_res_1["win_prob_ci_low"] == high_res_2["win_prob_ci_low"]
    assert high_res_1["win_prob_ci_high"] == high_res_2["win_prob_ci_high"]
    assert 2.0 <= high_res_1["win_prob_ci_low"] <= high_res_1["pbks_win_prob"] <= high_res_1["win_prob_ci_high"] <= 98.0

    low_width = low_res["win_prob_ci_high"] - low_res["win_prob_ci_low"]
    high_width = high_res_1["win_prob_ci_high"] - high_res_1["win_prob_ci_low"]
    assert high_width < low_width

    # Phase advantage keys present and structured
    pa = high_res_1["phase_advantage"]
    assert set(pa.keys()) == {"powerplay", "middle_overs", "death_overs"}
    for phase_entry in pa.values():
        assert set(phase_entry.keys()) == {"pbks", "opponent", "edge"}


def test_excel_parser_hardening_and_edge_case_analytics(tmp_path: Path):
    import pandas as pd
    from app.advanced import compute_correlations, compute_distributions, compute_group_comparisons, compute_outliers, compute_trends
    from app.charts import execute_chart_query
    from app.cricket.excel_parsers import _parse_numeric, parse_stats_excel
    from app.eda import compute_columns_eda, compute_histogram

    # Numeric parsing hardening
    assert _parse_numeric("1,245") == (1245.0, False)
    assert _parse_numeric("145.2%") == (145.2, False)
    for na_val in ("—", "–", "-", "N/A", "Not Available", "TBD"):
        assert _parse_numeric(na_val) == (None, False)

    # Leading blank column + duplicate headers + formatted values
    p = tmp_path / "messy_stats.xlsx"
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.append([None, "Player Name", "Runs", "Runs", "Strike Rate", "Wickets"])
    ws.append([None, "Shreyas Iyer", "1,245", "100", "145.2%", "—"])
    ws.append([None, "Arshdeep Singh", "12", "5", "Not Available", "19"])
    wb.save(p)

    parsed = parse_stats_excel(str(p))
    assert parsed["headers"][0] == "Player Name"
    assert "Runs_2" in parsed["headers"]
    assert parsed["records"][0]["runs"] == 1245
    assert parsed["records"][0]["strike_rate"] == 145.2
    assert parsed["records"][0]["wickets"] is None
    assert parsed["records"][1]["strike_rate"] is None

    # Constant, n < 3, all-null, and duplicate x_col == y_col hardening
    df = pd.DataFrame({
        "const": [5.0, 5.0],
        "empty": [None, None],
        "x": [1.0, 2.0],
        "cat": ["A", "B"],
    })
    col_meta = [
        {"name": "const", "semantic_type": "numeric_continuous", "dtype": "float64", "missing_count": 0},
        {"name": "empty", "semantic_type": "empty", "dtype": "object", "missing_count": 2},
        {"name": "x", "semantic_type": "numeric_continuous", "dtype": "float64", "missing_count": 0},
        {"name": "cat", "semantic_type": "categorical", "dtype": "object", "missing_count": 0},
    ]
    assert compute_correlations(df, col_meta)["pair_count"] == 0
    assert compute_outliers(df, col_meta)["total_univariate_flags"] == 0
    assert compute_distributions(df, col_meta) == []
    assert compute_trends(df, col_meta)["has_time_series"] is False
    assert compute_group_comparisons(df, col_meta) == []
    assert compute_histogram(df["empty"]) == []
    assert len(compute_columns_eda(df, col_meta)) == 4

    meta = {"columns": col_meta}
    for ctype in ("scatter", "heatmap", "box", "bar", "horizontal_bar", "line", "area", "pie", "donut"):
        res = execute_chart_query(df, meta, chart_type=ctype, x_col="x", y_col="x")
        assert isinstance(res, dict) and "data" in res
    res_empty = execute_chart_query(df, meta, chart_type="histogram", x_col="empty")
    assert res_empty["suitable"] is False and res_empty["data"] == []
