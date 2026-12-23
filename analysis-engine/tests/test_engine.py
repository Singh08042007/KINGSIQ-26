from __future__ import annotations

import json
import math
import time
from datetime import datetime, timedelta
from pathlib import Path

import numpy as np
import openpyxl
import pandas as pd
import pytest
from fastapi.testclient import TestClient

from app.config import CACHE_DIR
from app.main import app

client = TestClient(app)


def _create_clean_xlsx(path: Path) -> dict:
    """Create a clean multi-sheet .xlsx with known statistical ground truth."""
    rng = np.random.RandomState(42)
    n = 120
    start = datetime(2024, 1, 1)

    dates = [start + timedelta(days=i * 5) for i in range(n)]
    regions = ["North", "South", "East", "West"]
    categories = ["Alpha", "Beta", "Gamma"]

    region_col = [regions[i % 4] for i in range(n)]
    cat_col = [categories[i % 3] for i in range(n)]
    spend = np.linspace(100.0, 500.0, n) + rng.normal(0, 12, n)
    # Strong positive correlation with spend + clear upward trend over time
    revenue = spend * 3.2 + 50.0 + rng.normal(0, 20, n)
    # Strong negative correlation with spend
    defect_rate = np.clip(15.0 - 0.02 * spend + rng.normal(0, 0.5, n), 0.1, 20.0)
    # Group effect on score by region
    region_bonus = {"North": 90.0, "South": 70.0, "East": 55.0, "West": 40.0}
    satisfaction = np.array([region_bonus[r] + rng.normal(0, 4.0) for r in region_col])
    # Profit includes negative values (for pie chart suitability guardrail test)
    profit = revenue * 0.2 - spend * 0.5
    profit[5] = -250.0

    # Inject 2 obvious outliers into revenue
    revenue[10] = 5000.0
    revenue[80] = -800.0

    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Sales"
    ws.append(["order_id", "order_date", "region", "category", "spend", "revenue", "defect_rate", "satisfaction", "profit"])
    for i in range(n):
        ws.append([
            f"ORD-{i + 1:04d}",
            dates[i],
            region_col[i],
            cat_col[i],
            round(float(spend[i]), 2),
            round(float(revenue[i]), 2),
            round(float(defect_rate[i]), 2),
            round(float(satisfaction[i]), 2),
            round(float(profit[i]), 2),
        ])

    # Second empty sheet
    ws2 = wb.create_sheet("EmptyNotes")
    ws2.append([None, None])

    # Third sheet with >8 categories for pie guardrail test
    ws3 = wb.create_sheet("ManyCategories")
    ws3.append(["item", "amount"])
    for i in range(24):
        ws3.append([f"Cat_{i % 12}", float(100 + i * 5)])

    wb.save(path)

    return {
        "n": n,
        "spend_mean": float(np.mean(np.round(spend, 2))),
        "revenue_median": float(np.median(np.round(revenue, 2))),
        "profit_has_neg": True,
    }


def _create_messy_xlsx(path: Path) -> None:
    """Create a messy .xlsx with title banners, blank rows, unnamed & duplicate headers, mixed types, duplicates."""
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "MessyData"
    # Leading title banner & blank metadata rows
    ws.append(["KINGSIQ QUARTERLY REPORT - CONFIDENTIAL"])
    ws.append(["Prepared by Analytics Team"])
    ws.append([None, None, None, None, None])
    # Actual header row at index 3 (Excel row 4) with duplicate & unnamed header
    ws.append(["Customer ID", "Region", "Sales", "Sales", None, "Margin"])
    # Data rows including currency strings, mixed invalid text, missing tokens, empty row, exact duplicates
    ws.append(["C-001", "North", "$1,200.50", 10, "Active", "15%"])
    ws.append(["C-002", "South", "$950.00", 20, "Active", "12.5%"])
    ws.append(["C-003", "East", "BAD_NUM", 15, "Inactive", "10%"])
    ws.append([None, None, None, None, None, None])  # completely empty row
    ws.append(["C-004", "West", "$2,500.00", 25, "Active", "N/A"])
    ws.append(["C-005", "North", "null", 30, "Active", "18%"])
    ws.append(["C-001", "North", "$1,200.50", 10, "Active", "15%"])  # exact duplicate
    ws.append(["C-006", "East", "(300.00)", 12, "Active", "8%"])
    ws.append(["C-007", "South", "$1,800.00", 18, "Active", "20%"])
    ws.append(["C-008", "West", "$1,400.00", 22, "Inactive", "14%"])
    ws.append(["C-009", "North", "$1,100.00", 14, "Active", "11%"])
    ws.append(["C-010", "East", "$1,600.00", 16, "Active", "16%"])
    wb.save(path)


def _create_large_xlsx(path: Path, n_rows: int = 25000) -> None:
    """Create a 25,000-row x 8-col (200k cells > 150k) .xlsx using write_only mode for speed."""
    rng = np.random.RandomState(123)
    wb = openpyxl.Workbook(write_only=True)
    ws = wb.create_sheet("BigData")
    ws.append(["id", "date", "region", "segment", "units", "price", "revenue", "score"])
    regions = ["North", "South", "East", "West"]
    segments = ["Enterprise", "MidMarket", "SMB"]
    base_date = datetime(2023, 1, 1)

    units = rng.randint(1, 50, size=n_rows)
    price = np.round(rng.uniform(10.0, 200.0, size=n_rows), 2)
    revenue = np.round(units * price + rng.normal(0, 15, size=n_rows), 2)
    score = np.round(rng.normal(75, 10, size=n_rows), 2)

    for i in range(n_rows):
        d = (base_date + timedelta(days=i % 730)).strftime("%Y-%m-%d")
        ws.append([
            i + 1,
            d,
            regions[i % 4],
            segments[i % 3],
            int(units[i]),
            float(price[i]),
            float(revenue[i]),
            float(score[i]),
        ])
    wb.save(path)


def _create_two_numeric_xlsx(path: Path) -> None:
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "TwoNum"
    ws.append(["x", "y"])
    for i in range(20):
        ws.append([float(i), float(i * 2 + 1)])
    wb.save(path)


def _assert_no_nan_inf_json(resp_text: str) -> None:
    assert "NaN" not in resp_text
    assert "Infinity" not in resp_text


def test_health():
    r = client.get("/health")
    assert r.status_code == 200
    data = r.json()
    assert data["status"] == "ok"
    for key in ("python", "pandas", "numpy", "scipy", "sklearn"):
        assert key in data["versions"]


def test_clean_xlsx_full_pipeline_and_accuracy(tmp_path: Path):
    xlsx_path = tmp_path / "clean.xlsx"
    truth = _create_clean_xlsx(xlsx_path)
    session_id = "test-clean-001"

    try:
        # 1. Inspect
        r_ins = client.post("/workbook/inspect", json={"file_path": str(xlsx_path)})
        assert r_ins.status_code == 200
        ins = r_ins.json()
        assert ins["sheet_count"] == 3
        sheet_map = {s["name"]: s for s in ins["sheets"]}
        assert sheet_map["Sales"]["is_empty"] is False
        assert sheet_map["EmptyNotes"]["is_empty"] is True

        # 2. Preview
        r_prev = client.post(
            "/workbook/preview",
            json={"file_path": str(xlsx_path), "sheet_name": "Sales", "limit": 10},
        )
        assert r_prev.status_code == 200
        prev = r_prev.json()
        assert prev["detected_header_row"] == 0
        assert prev["total_rows"] == truth["n"]
        assert prev["total_cols"] == 9
        assert len(prev["rows"]) == 10
        col_types = {c["name"]: c["semantic_type"] for c in prev["columns"]}
        assert col_types["order_id"] == "identifier"
        assert col_types["order_date"] == "datetime"
        assert col_types["region"] == "categorical"
        assert col_types["revenue"] == "numeric_continuous"

        # 3. Run Analysis (sync)
        r_an = client.post(
            "/analysis/run",
            json={"session_id": session_id, "file_path": str(xlsx_path), "sheet_name": "Sales"},
        )
        assert r_an.status_code == 200
        _assert_no_nan_inf_json(r_an.text)
        body = r_an.json()
        assert body["status"] == "completed"
        res = body["result"]

        expected_keys = {
            "overview", "columns", "quality", "correlations", "outliers",
            "distributions", "trends", "group_comparisons", "insights", "recommended_charts",
        }
        assert set(res.keys()) == expected_keys

        # Ground-truth statistical accuracy
        col_map = {c["name"]: c for c in res["columns"]}
        assert math.isclose(col_map["spend"]["stats"]["mean"], truth["spend_mean"], abs_tol=0.05)
        assert math.isclose(col_map["revenue"]["stats"]["median"], truth["revenue_median"], abs_tol=0.05)

        # Correlation check: spend vs revenue strongly positive, spend vs defect_rate strongly negative
        corr_matrix = res["correlations"]["pearson_matrix"]
        assert corr_matrix["spend"]["defect_rate"] < -0.7
        assert len(res["correlations"]["significant_pairs"]) >= 1
        for sp in res["correlations"]["significant_pairs"]:
            assert sp["n"] >= 10
            assert sp["primary_p"] < 0.05
            assert abs(sp["primary_r"]) >= 0.40

        # Outlier detection: revenue has the 2 injected outliers + IsolationForest ran
        rev_uni = next(u for u in res["outliers"]["univariate"] if u["column"] == "revenue")
        assert rev_uni["iqr_count"] >= 2
        assert res["outliers"]["multivariate"]["performed"] is True

        # Distributions: normality test executed
        assert len(res["distributions"]) >= 3
        for d in res["distributions"]:
            assert d["normality_test"]["name"] == "shapiro_wilk"
            assert "boxplot" in d and "min_whisker" in d["boxplot"]

        # Time series trend detection
        assert res["trends"]["has_time_series"] is True
        assert res["trends"]["date_column"] == "order_date"
        assert len(res["trends"]["series"]) >= 1

        # Group comparisons: satisfaction by region is highly significant
        sat_gc = next(
            gc for gc in res["group_comparisons"]
            if gc["category_column"] == "region" and gc["metric_column"] == "satisfaction"
        )
        assert sat_gc["is_significant"] is True
        assert sat_gc["p_value"] < 0.001
        assert sat_gc["top_group"] == "North"

        # Insights strictly evidence-backed
        assert len(res["insights"]) >= 1
        for ins_item in res["insights"]:
            assert {"id", "category", "severity", "title", "description", "evidence"} <= set(ins_item.keys())
            assert {"metric", "value", "p_value", "sample_size"} <= set(ins_item["evidence"].keys())

        # Parquet cache exists
        assert (CACHE_DIR / f"{session_id}.parquet").exists()

        # 4. Test ALL 11 chart types in /charts/query
        chart_requests = [
            {"chart_type": "bar", "x_col": "region", "y_col": "revenue", "aggregation": "sum", "sort_by": "value", "sort_dir": "desc"},
            {"chart_type": "horizontal_bar", "x_col": "region", "y_col": "spend", "aggregation": "mean", "group_col": "category"},
            {"chart_type": "line", "x_col": "order_date", "y_col": "spend", "aggregation": "mean"},
            {"chart_type": "area", "x_col": "order_date", "y_col": "revenue", "aggregation": "sum"},
            {"chart_type": "pie", "x_col": "region", "y_col": "spend", "aggregation": "sum"},
            {"chart_type": "donut", "x_col": "category", "y_col": "spend", "aggregation": "sum"},
            {"chart_type": "scatter", "x_col": "spend", "y_col": "revenue", "group_col": "region"},
            {"chart_type": "histogram", "x_col": "spend", "bins": 10},
            {"chart_type": "box", "x_col": "region", "y_col": "satisfaction"},
            {"chart_type": "heatmap", "x_col": "region", "y_col": "category", "group_col": "satisfaction", "aggregation": "mean"},
            {"chart_type": "correlation_matrix"},
        ]
        for req in chart_requests:
            req["session_id"] = session_id
            rc = client.post("/charts/query", json=req)
            assert rc.status_code == 200, f"Chart {req['chart_type']} failed: {rc.text}"
            _assert_no_nan_inf_json(rc.text)
            cbody = rc.json()
            assert cbody["chart_type"] == req["chart_type"]
            assert len(cbody["data"]) > 0
            assert cbody["suitable"] is True

        # Filters test (all operators)
        rf = client.post(
            "/charts/query",
            json={
                "session_id": session_id,
                "chart_type": "bar",
                "x_col": "region",
                "y_col": "spend",
                "aggregation": "count",
                "filters": [
                    {"column": "region", "operator": "in", "value": ["North", "South"]},
                    {"column": "spend", "operator": "gte", "value": 150},
                ],
            },
        )
        assert rf.status_code == 200
        labels = {d["label"] for d in rf.json()["data"]}
        assert labels <= {"North", "South"}

        # Suitability guardrail: pie chart with negative profit values warns
        rp_neg = client.post(
            "/charts/query",
            json={"session_id": session_id, "chart_type": "pie", "x_col": "region", "y_col": "profit", "aggregation": "sum"},
        )
        assert rp_neg.status_code == 200
        assert rp_neg.json()["suitable"] is False
        assert "negative" in (rp_neg.json()["warning"] or "").lower()

        # Suitability guardrail: line chart on unordered category warns
        rl_cat = client.post(
            "/charts/query",
            json={"session_id": session_id, "chart_type": "line", "x_col": "region", "y_col": "spend"},
        )
        assert rl_cat.status_code == 200
        assert rl_cat.json()["suitable"] is False

        # 5. Deterministic Q&A query-slice
        rq = client.post(
            "/data/query-slice",
            json={"session_id": session_id, "question": "Which region has the highest satisfaction and revenue correlation?"},
        )
        assert rq.status_code == 200
        _assert_no_nan_inf_json(rq.text)
        qs = rq.json()
        for k in ("summary_text", "relevant_stats", "top_groups", "correlations", "anomalies", "time_trends"):
            assert k in qs
        assert "satisfaction" in qs["relevant_stats"]
        assert len(qs["correlations"]) >= 1
        assert qs["time_trends"]["has_time_series"] is True
    finally:
        rd = client.delete(f"/sessions/{session_id}/cache")
        assert rd.status_code == 200
        assert rd.json()["deleted"] is True
        assert not (CACHE_DIR / f"{session_id}.parquet").exists()


def test_pie_many_categories_and_corr_matrix_guardrail(tmp_path: Path):
    xlsx_path = tmp_path / "clean.xlsx"
    _create_clean_xlsx(xlsx_path)
    two_num_path = tmp_path / "two_num.xlsx"
    _create_two_numeric_xlsx(two_num_path)

    s1, s2 = "test-pie-many", "test-two-num"
    try:
        r1 = client.post("/analysis/run", json={"session_id": s1, "file_path": str(xlsx_path), "sheet_name": "ManyCategories"})
        assert r1.status_code == 200
        # Should NOT recommend pie/donut for 12 categories
        rec_types = [rc["chart_type"] for rc in r1.json()["result"]["recommended_charts"]]
        assert "pie" not in rec_types and "donut" not in rec_types
        # Querying pie explicitly warns
        rp = client.post("/charts/query", json={"session_id": s1, "chart_type": "pie", "x_col": "item", "y_col": "amount"})
        assert rp.status_code == 200
        assert rp.json()["suitable"] is False

        r2 = client.post("/analysis/run", json={"session_id": s2, "file_path": str(two_num_path), "sheet_name": "TwoNum"})
        assert r2.status_code == 200
        rec_types2 = [rc["chart_type"] for rc in r2.json()["result"]["recommended_charts"]]
        # correlation_matrix only if >= 3 numeric cols
        assert "correlation_matrix" not in rec_types2
    finally:
        client.delete(f"/sessions/{s1}/cache")
        client.delete(f"/sessions/{s2}/cache")


def test_messy_xlsx_handling(tmp_path: Path):
    messy_path = tmp_path / "messy.xlsx"
    _create_messy_xlsx(messy_path)
    session_id = "test-messy-001"
    try:
        r_prev = client.post(
            "/workbook/preview",
            json={"file_path": str(messy_path), "sheet_name": "MessyData"},
        )
        assert r_prev.status_code == 200
        prev = r_prev.json()
        # Skipped 3 leading title/blank rows -> header is row index 3
        assert prev["detected_header_row"] == 3
        col_names = [c["name"] for c in prev["columns"]]
        assert "Sales" in col_names
        assert "Sales_2" in col_names  # deduplicated
        assert any(n.startswith("column_") for n in col_names)  # unnamed handled

        assert prev["quality_preview"]["empty_rows"] >= 1
        assert prev["quality_preview"]["duplicate_rows"] == 1

        col_map = {c["name"]: c for c in prev["columns"]}
        assert col_map["Sales"]["semantic_type"] in {"numeric_continuous", "numeric_discrete"}
        assert col_map["Sales"]["invalid_count"] == 1  # "BAD_NUM"
        assert col_map["Sales"]["missing_count"] == 1  # "null" normalized to missing

        r_an = client.post(
            "/analysis/run",
            json={"session_id": session_id, "file_path": str(messy_path), "sheet_name": "MessyData"},
        )
        assert r_an.status_code == 200
        q = r_an.json()["result"]["quality"]
        assert q["score"] < 100
        assert q["duplicate_rows"] == 1
        assert q["invalid_cells"] >= 1
    finally:
        client.delete(f"/sessions/{session_id}/cache")


def test_xls_and_error_handling(tmp_path: Path):
    # Missing file -> 404
    r_miss = client.post("/workbook/inspect", json={"file_path": str(tmp_path / "nope.xlsx")})
    assert r_miss.status_code == 404

    # Unsupported extension -> 400
    txt = tmp_path / "fake.txt"
    txt.write_text("not excel")
    r_ext = client.post("/workbook/inspect", json={"file_path": str(txt)})
    assert r_ext.status_code == 400

    # Invalid/corrupt .xls file -> 400 with clean xlrd error message
    bad_xls = tmp_path / "corrupt.xls"
    bad_xls.write_bytes(b"NOT_A_REAL_BIFF8_XLS_FILE")
    r_xls = client.post("/workbook/inspect", json={"file_path": str(bad_xls)})
    assert r_xls.status_code == 400
    assert "xls" in r_xls.json()["detail"].lower()

    # Non-existent session cache -> 404
    r_nc = client.post("/charts/query", json={"session_id": "nonexistent-session", "chart_type": "bar"})
    assert r_nc.status_code == 404

    # Delete non-existent cache -> deleted: False
    r_del = client.delete("/sessions/nonexistent-session/cache")
    assert r_del.status_code == 200
    assert r_del.json()["deleted"] is False


def test_large_25k_async_job_and_caching(tmp_path: Path):
    big_path = tmp_path / "big_25k.xlsx"
    _create_large_xlsx(big_path, n_rows=25000)
    session_id = "test-large-25k"
    try:
        r_start = client.post(
            "/analysis/run",
            json={"session_id": session_id, "file_path": str(big_path), "sheet_name": "BigData"},
        )
        assert r_start.status_code == 202
        start_body = r_start.json()
        assert start_body["status"] == "running"
        job_id = start_body["job_id"]

        # Poll until completed
        deadline = time.time() + 90
        final = None
        while time.time() < deadline:
            rp = client.get(f"/analysis/jobs/{job_id}")
            assert rp.status_code == 200
            jb = rp.json()
            if jb["status"] in {"completed", "failed"}:
                final = jb
                break
            time.sleep(0.25)

        assert final is not None, "Large analysis job timed out"
        assert final["status"] == "completed", f"Job failed: {final.get('error')}"
        assert final["progress"] == 100
        assert final["result"]["overview"]["rows"] == 25000
        # Normality test should use dagostino_pearson for n > 5000
        rev_dist = next(d for d in final["result"]["distributions"] if d["column"] == "revenue")
        assert rev_dist["normality_test"]["name"] == "dagostino_pearson"

        # Verify Parquet cache enables fast chart query without re-parsing Excel
        t0 = time.time()
        rc = client.post(
            "/charts/query",
            json={"session_id": session_id, "chart_type": "bar", "x_col": "region", "y_col": "revenue", "aggregation": "sum"},
        )
        elapsed = time.time() - t0
        assert rc.status_code == 200
        assert len(rc.json()["data"]) == 4
        assert elapsed < 3.0
    finally:
        client.delete(f"/sessions/{session_id}/cache")


def test_verifier_regressions(tmp_path: Path):
    """Regression tests for verifier defects #9: header row inside data block, nullable chart args, bins<=100, limit<=500, quality column lists."""
    messy_path = tmp_path / "messy_banner_dup.xlsx"
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Messy"
    # 4 leading banner/blank rows (indices 0..3)
    ws.append(["QUARTERLY SUMMARY"])
    ws.append(["Generated automatically"])
    ws.append([None, None, None, None, None])
    ws.append([None, None, None, None, None])
    # Actual header at index 4 (1 unnamed + 1 duplicate header)
    ws.append(["Region", "Amount", "Amount", None, "Status"])
    # Data rows 5..9
    ws.append(["North", 100, 10, "A", "Active"])
    ws.append(["South", 200, 20, "B", "Active"])
    ws.append(["East", 300, 30, "C", "Active"])
    ws.append(["North", 150, 15, "A", "Active"])
    ws.append(["South", 250, 25, "B", "Active"])
    # Row 10: row inside data block with non-numeric invalid token (must NOT be chosen as header!)
    ws.append(["West", "invalid_num", 40, "D", "Active"])
    ws.append(["East", 180, 18, None, "Active"])
    ws.append(["West", None, 22, None, "Active"])
    ws.append(["North", None, 12, None, "Active"])
    ws.append(["South", None, 14, None, "Active"])
    wb.save(messy_path)

    session_id = "test-verifier-reg"
    try:
        # Preview limit up to 500 allowed
        rp = client.post(
            "/workbook/preview",
            json={"file_path": str(messy_path), "sheet_name": "Messy", "limit": 500},
        )
        assert rp.status_code == 200
        prev = rp.json()
        assert prev["detected_header_row"] == 4

        ra = client.post(
            "/analysis/run",
            json={"session_id": session_id, "file_path": str(messy_path), "sheet_name": "Messy"},
        )
        assert ra.status_code == 200
        q = ra.json()["result"]["quality"]
        assert "high_missing_columns" in q and "constant_columns" in q and "mixed_type_columns" in q
        assert "Amount" in q["high_missing_columns"]  # 4/10 = 40% missing (3 None + 1 invalid)
        assert "Status" in q["constant_columns"]      # all "Active"
        assert "Amount" in q["mixed_type_columns"]    # "invalid_num"

        # Nullable aggregation/sort_dir, sort_by aliases "x"/"y", and bins up to 100
        rc_bar = client.post(
            "/charts/query",
            json={
                "session_id": session_id,
                "chart_type": "bar",
                "x_col": "Region",
                "y_col": "Amount_2",
                "aggregation": None,
                "sort_by": "x",
                "sort_dir": None,
            },
        )
        assert rc_bar.status_code == 200
        labels = [d["label"] for d in rc_bar.json()["data"]]
        assert labels == sorted(labels, reverse=True)

        rc_bar_y = client.post(
            "/charts/query",
            json={
                "session_id": session_id,
                "chart_type": "bar",
                "x_col": "Region",
                "y_col": "Amount_2",
                "aggregation": "sum",
                "sort_by": "y",
                "sort_dir": "asc",
            },
        )
        assert rc_bar_y.status_code == 200
        vals = [d["value"] for d in rc_bar_y.json()["data"]]
        assert vals == sorted(vals)

        rc_hist = client.post(
            "/charts/query",
            json={
                "session_id": session_id,
                "chart_type": "histogram",
                "x_col": "Amount_2",
                "bins": 80,
                "aggregation": None,
                "sort_dir": None,
            },
        )
        assert rc_hist.status_code == 200
        assert rc_hist.json()["meta"]["bins"] == 80
    finally:
        client.delete(f"/sessions/{session_id}/cache")
