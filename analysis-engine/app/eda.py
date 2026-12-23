from __future__ import annotations

import math
from typing import Any

import numpy as np
import pandas as pd

from .config import safe_float, to_json_safe


def compute_histogram(series: pd.Series, max_bins: int = 24, custom_bins: int | None = None) -> list[dict[str, Any]]:
    """Compute histogram bins using Freedman-Diaconis (with Sturges fallback) or custom bin count."""
    s = pd.to_numeric(series, errors="coerce").dropna().astype(float)
    s = s[np.isfinite(s)]
    n = len(s)
    if n == 0:
        return []

    min_val = float(s.min())
    max_val = float(s.max())
    if min_val == max_val:
        return [
            {
                "bin_label": f"{min_val:.2f}",
                "x0": safe_float(min_val),
                "x1": safe_float(max_val),
                "count": int(n),
                "pct": 100.0,
            }
        ]

    if custom_bins is not None and custom_bins >= 2:
        n_bins = int(min(custom_bins, 100))
    else:
        q1, q3 = float(np.percentile(s, 25)), float(np.percentile(s, 75))
        iqr = q3 - q1
        if iqr > 0:
            bin_width = 2.0 * iqr / (n ** (1.0 / 3.0))
            fd_bins = int(math.ceil((max_val - min_val) / bin_width)) if bin_width > 0 else 0
        else:
            fd_bins = 0
        sturges_bins = int(math.ceil(math.log2(n) + 1))
        n_bins = fd_bins if 5 <= fd_bins <= max_bins else min(max(sturges_bins, 5), max_bins)

    counts, edges = np.histogram(s.values, bins=n_bins)
    out: list[dict[str, Any]] = []
    for i in range(len(counts)):
        x0 = float(edges[i])
        x1 = float(edges[i + 1])
        cnt = int(counts[i])
        out.append(
            {
                "bin_label": f"{_fmt_edge(x0)} – {_fmt_edge(x1)}",
                "x0": safe_float(x0),
                "x1": safe_float(x1),
                "count": cnt,
                "pct": round((cnt / n) * 100.0, 2),
            }
        )
    return out


def _fmt_edge(val: float) -> str:
    abs_v = abs(val)
    if abs_v >= 1_000_000:
        return f"{val / 1_000_000:.1f}M"
    if abs_v >= 10_000:
        return f"{val / 1_000:.1f}K"
    if abs_v >= 100:
        return f"{val:.0f}"
    if abs_v >= 1:
        return f"{val:.1f}"
    return f"{val:.3f}"


def compute_top_values(series: pd.Series, limit: int = 8) -> list[dict[str, Any]]:
    """Compute top frequent non-null values with count and percentage."""
    non_null = series.dropna()
    n = len(non_null)
    if n == 0:
        return []
    vc = non_null.value_counts(dropna=True).head(limit)
    return [
        {
            "value": to_json_safe(val),
            "count": int(cnt),
            "pct": round((int(cnt) / n) * 100.0, 2),
        }
        for val, cnt in vc.items()
    ]


def compute_overview(
    df: pd.DataFrame,
    sheet_name: str,
    detected_header_row: int,
    quality_preview: dict[str, Any],
    col_meta_list: list[dict[str, Any]],
) -> dict[str, Any]:
    """Compute dataset overview metrics."""
    rows = int(len(df))
    cols = int(len(df.columns))
    total_cells = rows * cols
    missing_cells = int(sum(c["missing_count"] for c in col_meta_list))
    missing_pct = round((missing_cells / total_cells) * 100.0, 2) if total_cells > 0 else 0.0
    memory_bytes = int(df.memory_usage(deep=True).sum()) if cols > 0 else 0

    type_counts: dict[str, int] = {}
    for c in col_meta_list:
        t = c["semantic_type"]
        type_counts[t] = type_counts.get(t, 0) + 1

    numeric_cols = sum(
        1 for c in col_meta_list if c["semantic_type"] in {"numeric_continuous", "numeric_discrete"}
    )
    categorical_cols = sum(
        1 for c in col_meta_list if c["semantic_type"] in {"categorical", "boolean"}
    )
    datetime_cols = sum(1 for c in col_meta_list if c["semantic_type"] == "datetime")
    identifier_cols = sum(1 for c in col_meta_list if c["semantic_type"] == "identifier")

    return {
        "sheet_name": sheet_name,
        "detected_header_row": int(detected_header_row),
        "rows": rows,
        "cols": cols,
        "total_cells": total_cells,
        "memory_bytes": memory_bytes,
        "memory_mb": round(memory_bytes / (1024.0 * 1024.0), 3),
        "missing_cells": missing_cells,
        "missing_pct": missing_pct,
        "duplicate_rows": int(quality_preview.get("duplicate_rows", 0)),
        "duplicate_pct": round((int(quality_preview.get("duplicate_rows", 0)) / rows) * 100.0, 2)
        if rows > 0
        else 0.0,
        "empty_rows": int(quality_preview.get("empty_rows", 0)),
        "type_counts": type_counts,
        "numeric_cols": numeric_cols,
        "categorical_cols": categorical_cols,
        "datetime_cols": datetime_cols,
        "identifier_cols": identifier_cols,
    }


def compute_columns_eda(df: pd.DataFrame, col_meta_list: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Compute detailed per-column EDA profiles."""
    profiles: list[dict[str, Any]] = []
    total_rows = len(df)

    for meta in col_meta_list:
        col = meta["name"]
        stype = meta["semantic_type"]
        if col not in df.columns:
            continue
        series = df[col]
        non_null_count = int(series.notna().sum())
        missing_count = int(meta.get("missing_count", total_rows - non_null_count))
        missing_pct = round((missing_count / total_rows) * 100.0, 2) if total_rows > 0 else 0.0
        unique_count = int(series.dropna().nunique())
        unique_pct = round((unique_count / non_null_count) * 100.0, 2) if non_null_count > 0 else 0.0

        profile: dict[str, Any] = {
            "name": col,
            "semantic_type": stype,
            "dtype": meta.get("dtype", str(series.dtype)),
            "count": non_null_count,
            "missing_count": missing_count,
            "missing_pct": missing_pct,
            "unique_count": unique_count,
            "unique_pct": unique_pct,
            "invalid_count": int(meta.get("invalid_count", 0)),
            "sample_values": meta.get("sample_values", []),
            "is_constant": bool(unique_count <= 1 and non_null_count > 0),
        }

        if stype in {"numeric_continuous", "numeric_discrete"} or (
            stype == "identifier" and pd.api.types.is_numeric_dtype(series)
        ):
            num = pd.to_numeric(series, errors="coerce").dropna().astype(float)
            num = num[np.isfinite(num)]
            if len(num) > 0:
                q1 = float(np.percentile(num, 25))
                q3 = float(np.percentile(num, 75))
                iqr = q3 - q1
                std_val = float(num.std(ddof=1)) if len(num) > 1 else 0.0
                var_val = float(num.var(ddof=1)) if len(num) > 1 else 0.0
                skew_val = float(num.skew()) if len(num) >= 3 and std_val > 0 else 0.0
                kurt_val = float(num.kurt()) if len(num) >= 4 and std_val > 0 else 0.0
                mean_val = float(num.mean())
                median_val = float(num.median())
                zeros = int((num == 0).sum())
                negatives = int((num < 0).sum())

                profile["stats"] = {
                    "min": safe_float(num.min()),
                    "max": safe_float(num.max()),
                    "sum": safe_float(num.sum()),
                    "mean": safe_float(mean_val),
                    "median": safe_float(median_val),
                    "std": safe_float(std_val),
                    "variance": safe_float(var_val),
                    "q1": safe_float(q1),
                    "q3": safe_float(q3),
                    "iqr": safe_float(iqr),
                    "skewness": safe_float(skew_val),
                    "kurtosis": safe_float(kurt_val),
                    "zeros": zeros,
                    "zeros_pct": round((zeros / len(num)) * 100.0, 2),
                    "negatives": negatives,
                    "negatives_pct": round((negatives / len(num)) * 100.0, 2),
                    "cv": safe_float(std_val / abs(mean_val)) if mean_val != 0 else None,
                }
                if stype != "identifier":
                    profile["histogram"] = compute_histogram(num)
                profile["top_values"] = compute_top_values(num, limit=8)
            else:
                profile["stats"] = None
                profile["histogram"] = []
                profile["top_values"] = []

        elif stype == "datetime":
            dt = pd.to_datetime(series, errors="coerce").dropna()
            if len(dt) > 0:
                min_dt = dt.min()
                max_dt = dt.max()
                span_days = int((max_dt - min_dt).days)
                profile["stats"] = {
                    "min": to_json_safe(min_dt),
                    "max": to_json_safe(max_dt),
                    "span_days": span_days,
                }
                profile["top_values"] = compute_top_values(dt.dt.strftime("%Y-%m-%d"), limit=8)
            else:
                profile["stats"] = None
                profile["top_values"] = []

        else:
            top_vals = compute_top_values(series.astype("string"), limit=10)
            profile["top_values"] = top_vals
            if top_vals:
                profile["stats"] = {
                    "mode": top_vals[0]["value"],
                    "mode_count": top_vals[0]["count"],
                    "mode_pct": top_vals[0]["pct"],
                }
            else:
                profile["stats"] = None

        profiles.append(profile)

    return profiles


def compute_quality_report(
    df: pd.DataFrame,
    quality_preview: dict[str, Any],
    col_profiles: list[dict[str, Any]],
) -> dict[str, Any]:
    """Compute overall data quality score (0-100) and categorized issues."""
    total_rows = len(df)
    total_cols = len(df.columns)
    total_cells = total_rows * total_cols

    missing_cells = int(quality_preview.get("missing_cells", 0))
    missing_pct = float(quality_preview.get("missing_pct", 0.0))
    duplicate_rows = int(quality_preview.get("duplicate_rows", 0))
    duplicate_pct = round((duplicate_rows / total_rows) * 100.0, 2) if total_rows > 0 else 0.0
    empty_rows = int(quality_preview.get("empty_rows", 0))
    invalid_cells = int(sum(int(c.get("invalid_count", 0)) for c in col_profiles))
    invalid_pct = round((invalid_cells / total_cells) * 100.0, 2) if total_cells > 0 else 0.0

    issues: list[dict[str, Any]] = []
    penalty = 0.0

    # Completeness penalty (up to 35 pts)
    if missing_pct > 0:
        comp_pen = min(35.0, missing_pct * 1.1)
        penalty += comp_pen
        sev = "high" if missing_pct >= 15 else ("medium" if missing_pct >= 5 else "low")
        issues.append(
            {
                "category": "completeness",
                "severity": sev,
                "column": None,
                "count": missing_cells,
                "pct": missing_pct,
                "description": f"{missing_cells:,} missing cell(s) across the dataset ({missing_pct:.2f}% of all cells).",
            }
        )

    # Per-column high missingness
    for c in col_profiles:
        if c["semantic_type"] == "empty":
            penalty += 3.0
            issues.append(
                {
                    "category": "completeness",
                    "severity": "medium",
                    "column": c["name"],
                    "count": total_rows,
                    "pct": 100.0,
                    "description": f"Column '{c['name']}' is completely empty.",
                }
            )
        elif c["missing_pct"] >= 30.0:
            penalty += min(4.0, (c["missing_pct"] - 25.0) * 0.1)
            sev = "high" if c["missing_pct"] >= 50.0 else "medium"
            issues.append(
                {
                    "category": "completeness",
                    "severity": sev,
                    "column": c["name"],
                    "count": c["missing_count"],
                    "pct": c["missing_pct"],
                    "description": f"Column '{c['name']}' is missing {c['missing_pct']:.1f}% of values ({c['missing_count']:,} rows).",
                }
            )

    # Duplicate rows penalty (up to 20 pts)
    if duplicate_rows > 0:
        dup_pen = min(20.0, duplicate_pct * 1.5 + 1.0)
        penalty += dup_pen
        sev = "high" if duplicate_pct >= 10 else ("medium" if duplicate_pct >= 2 else "low")
        issues.append(
            {
                "category": "duplicates",
                "severity": sev,
                "column": None,
                "count": duplicate_rows,
                "pct": duplicate_pct,
                "description": f"Found {duplicate_rows:,} exact duplicate row(s) ({duplicate_pct:.2f}% of rows).",
            }
        )

    # Empty rows skipped
    if empty_rows > 0:
        penalty += min(6.0, (empty_rows / max(1, total_rows + empty_rows)) * 30.0 + 0.5)
        issues.append(
            {
                "category": "completeness",
                "severity": "low",
                "column": None,
                "count": empty_rows,
                "pct": round((empty_rows / max(1, total_rows + empty_rows)) * 100.0, 2),
                "description": f"Detected and skipped {empty_rows:,} completely empty row(s) in the sheet.",
            }
        )

    # Invalid / mixed-type coercion penalty (up to 20 pts)
    for c in col_profiles:
        inv = int(c.get("invalid_count", 0))
        if inv > 0:
            inv_col_pct = round((inv / max(1, total_rows)) * 100.0, 2)
            penalty += min(8.0, inv_col_pct * 0.8 + 1.5)
            sev = "high" if inv_col_pct >= 10 else ("medium" if inv_col_pct >= 2 else "low")
            issues.append(
                {
                    "category": "validity",
                    "severity": sev,
                    "column": c["name"],
                    "count": inv,
                    "pct": inv_col_pct,
                    "description": f"Column '{c['name']}' contains {inv:,} invalid/mixed-type value(s) coerced to null ({inv_col_pct:.2f}%).",
                }
            )

    # Constant columns
    for c in col_profiles:
        if c.get("is_constant") and c["semantic_type"] != "empty":
            penalty += 1.5
            issues.append(
                {
                    "category": "consistency",
                    "severity": "low",
                    "column": c["name"],
                    "count": 1,
                    "pct": 0.0,
                    "description": f"Column '{c['name']}' has only 1 unique value (zero variance).",
                }
            )

    score = max(0, min(100, int(round(100.0 - penalty))))
    grade = (
        "Excellent"
        if score >= 90
        else "Good"
        if score >= 75
        else "Fair"
        if score >= 55
        else "Poor"
    )

    high_missing_columns = [
        c["name"]
        for c in col_profiles
        if c["semantic_type"] == "empty" or float(c.get("missing_pct", 0.0)) >= 30.0
    ]
    constant_columns = [
        c["name"]
        for c in col_profiles
        if c.get("is_constant") and c["semantic_type"] != "empty"
    ]
    mixed_type_columns = [
        c["name"]
        for c in col_profiles
        if int(c.get("invalid_count", 0)) > 0
    ]

    return {
        "score": score,
        "grade": grade,
        "missing_cells": missing_cells,
        "missing_pct": missing_pct,
        "duplicate_rows": duplicate_rows,
        "duplicate_pct": duplicate_pct,
        "empty_rows": empty_rows,
        "invalid_cells": invalid_cells,
        "invalid_pct": invalid_pct,
        "high_missing_columns": high_missing_columns,
        "constant_columns": constant_columns,
        "mixed_type_columns": mixed_type_columns,
        "warnings": quality_preview.get("warnings", []),
        "issues": issues,
        "issue_counts": {
            "high": sum(1 for i in issues if i["severity"] == "high"),
            "medium": sum(1 for i in issues if i["severity"] == "medium"),
            "low": sum(1 for i in issues if i["severity"] == "low"),
        },
    }
