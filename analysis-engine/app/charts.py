from __future__ import annotations

import math
from typing import Any

import numpy as np
import pandas as pd
from scipy import stats

from .config import safe_float, to_json_safe
from .eda import compute_histogram
from .excel_loader import get_categorical_columns, get_datetime_columns, get_numeric_columns

SUPPORTED_CHART_TYPES = {
    "bar",
    "horizontal_bar",
    "line",
    "area",
    "pie",
    "donut",
    "scatter",
    "histogram",
    "box",
    "heatmap",
    "correlation_matrix",
}

SUPPORTED_AGGREGATIONS = {"sum", "mean", "median", "count", "min", "max"}


def recommend_charts(
    df: pd.DataFrame,
    col_meta_list: list[dict[str, Any]],
    correlations: dict[str, Any],
    trends: dict[str, Any],
    group_comparisons: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """
    Smart chart recommender strictly enforcing suitability rules:
    - No pie/donut if negative values or >8 unique categories
    - No line/area without ordered/datetime axis
    - correlation_matrix only if >=3 numeric (non-identifier) columns
    """
    recs: list[dict[str, Any]] = []
    idx = 1

    num_cols = [c for c in get_numeric_columns(col_meta_list, include_identifiers=False) if c in df.columns]
    cat_cols = [c for c in get_categorical_columns(col_meta_list) if c in df.columns]
    dt_cols = [c for c in get_datetime_columns(col_meta_list) if c in df.columns]

    def _add(chart_type: str, title: str, reason: str, priority: int, config: dict[str, Any]) -> None:
        nonlocal idx
        recs.append(
            {
                "id": f"rec_{idx}",
                "chart_type": chart_type,
                "title": title,
                "reason": reason,
                "priority": priority,
                "config": config,
            }
        )
        idx += 1

    # 1. Time-series line / area chart (ONLY when valid datetime column exists)
    if dt_cols and num_cols and trends.get("has_time_series"):
        dt_col = trends.get("date_column") or dt_cols[0]
        top_series = trends["series"][0]
        _add(
            "line",
            f"{top_series['column']} over time",
            f"Valid datetime axis '{dt_col}' detected ({trends['granularity']} granularity).",
            1,
            {
                "x_col": dt_col,
                "y_col": top_series["column"],
                "aggregation": top_series["aggregation"],
            },
        )
        if len(trends["series"]) >= 2:
            sec = trends["series"][1]
            _add(
                "area",
                f"{sec['column']} trend volume",
                f"Cumulative trend view across '{dt_col}'.",
                5,
                {
                    "x_col": dt_col,
                    "y_col": sec["column"],
                    "aggregation": sec["aggregation"],
                },
            )

    # 2. Significant group comparison bar chart
    if group_comparisons:
        gc = group_comparisons[0]
        _add(
            "bar",
            f"{gc['metric_column']} by {gc['category_column']}",
            (
                f"Significant difference across groups (p={gc['p_value']})."
                if gc.get("is_significant")
                else f"Compares '{gc['metric_column']}' across '{gc['category_column']}' categories."
            ),
            2,
            {
                "x_col": gc["category_column"],
                "y_col": gc["metric_column"],
                "aggregation": "mean",
                "sort_by": "value",
                "sort_dir": "desc",
                "top_n": 12,
            },
        )
    elif cat_cols and num_cols:
        _add(
            "bar",
            f"{num_cols[0]} by {cat_cols[0]}",
            f"Compares '{num_cols[0]}' across '{cat_cols[0]}'.",
            2,
            {
                "x_col": cat_cols[0],
                "y_col": num_cols[0],
                "aggregation": "sum",
                "sort_by": "value",
                "sort_dir": "desc",
                "top_n": 12,
            },
        )

    # 3. Correlation matrix (ONLY if >=3 numeric cols)
    if len(num_cols) >= 3 and len(correlations.get("columns", [])) >= 3:
        _add(
            "correlation_matrix",
            "Numeric Feature Correlation Matrix",
            f"{len(correlations['columns'])} numeric columns available for pairwise correlation.",
            3,
            {},
        )

    # 4. Scatter plot for top significant pair (or first two numeric cols)
    sig_pairs = correlations.get("significant_pairs", [])
    if sig_pairs:
        sp = sig_pairs[0]
        _add(
            "scatter",
            f"{sp['col_a']} vs {sp['col_b']}",
            f"Significant {sp['direction']} correlation (r={sp['primary_r']}, p={sp['primary_p']}).",
            3,
            {
                "x_col": sp["col_a"],
                "y_col": sp["col_b"],
                "group_col": cat_cols[0] if cat_cols else None,
            },
        )
    elif len(num_cols) >= 2:
        _add(
            "scatter",
            f"{num_cols[0]} vs {num_cols[1]}",
            "Inspects relationship and clusters between two numeric features.",
            6,
            {
                "x_col": num_cols[0],
                "y_col": num_cols[1],
            },
        )

    # 5. Pie / Donut suitability check (<= 8 unique categories AND non-negative numeric values)
    for cat_col in cat_cols:
        n_uniq = int(df[cat_col].dropna().nunique())
        if 2 <= n_uniq <= 8:
            if num_cols:
                y_cand = num_cols[0]
                y_s = pd.to_numeric(df[y_cand], errors="coerce").dropna()
                has_neg = bool((y_s < 0).any()) if len(y_s) > 0 else False
                if not has_neg:
                    _add(
                        "donut",
                        f"Share of {y_cand} by {cat_col}",
                        f"{n_uniq} categories with non-negative values — suitable for composition view.",
                        4,
                        {
                            "x_col": cat_col,
                            "y_col": y_cand,
                            "aggregation": "sum",
                        },
                    )
                    break
            else:
                _add(
                    "donut",
                    f"Distribution of {cat_col}",
                    f"{n_uniq} categories — suitable for share breakdown.",
                    4,
                    {
                        "x_col": cat_col,
                        "aggregation": "count",
                    },
                )
                break

    # 6. Histogram for primary numeric distribution
    if num_cols:
        _add(
            "histogram",
            f"Distribution of {num_cols[0]}",
            "Shows value spread, skewness, and peaks.",
            5,
            {
                "x_col": num_cols[0],
            },
        )

    # 7. Box plot across category if available
    if cat_cols and num_cols:
        suitable_cat = next((c for c in cat_cols if 2 <= int(df[c].dropna().nunique()) <= 10), None)
        if suitable_cat:
            _add(
                "box",
                f"{num_cols[0]} spread by {suitable_cat}",
                "Highlights quartiles, medians, and outliers per group.",
                6,
                {
                    "x_col": suitable_cat,
                    "y_col": num_cols[0],
                },
            )

    # 8. Horizontal bar if a category has > 6 unique values
    long_cat = next((c for c in cat_cols if int(df[c].dropna().nunique()) >= 6), None)
    if long_cat and num_cols:
        _add(
            "horizontal_bar",
            f"Top {long_cat} by {num_cols[0]}",
            "Horizontal bars improve label readability for higher-cardinality categories.",
            7,
            {
                "x_col": long_cat,
                "y_col": num_cols[0],
                "aggregation": "sum",
                "sort_by": "value",
                "sort_dir": "desc",
                "top_n": 10,
            },
        )

    # 9. Heatmap when 2 categorical columns exist
    if len(cat_cols) >= 2:
        c1, c2 = cat_cols[0], cat_cols[1]
        if 2 <= int(df[c1].dropna().nunique()) <= 12 and 2 <= int(df[c2].dropna().nunique()) <= 12:
            _add(
                "heatmap",
                f"{num_cols[0] if num_cols else 'Count'} across {c1} × {c2}",
                "Cross-tab intensity matrix between two categorical dimensions.",
                8,
                {
                    "x_col": c1,
                    "y_col": c2,
                    "group_col": num_cols[0] if num_cols else None,
                    "aggregation": "mean" if num_cols else "count",
                },
            )

    recs.sort(key=lambda r: r["priority"])
    return recs[:10]


def _apply_filters(df: pd.DataFrame, filters: list[dict[str, Any]] | None) -> pd.DataFrame:
    if not filters:
        return df
    out = df.copy()
    for flt in filters:
        col = flt.get("column") or flt.get("col")
        op = str(flt.get("operator") or flt.get("op") or "eq").lower()
        val = flt.get("value")
        if not col or col not in out.columns:
            continue

        s = out[col]
        try:
            if op == "eq":
                if pd.api.types.is_numeric_dtype(s):
                    out = out[pd.to_numeric(s, errors="coerce") == float(val)]
                else:
                    out = out[s.astype(str) == str(val)]
            elif op == "neq":
                if pd.api.types.is_numeric_dtype(s):
                    out = out[pd.to_numeric(s, errors="coerce") != float(val)]
                else:
                    out = out[s.astype(str) != str(val)]
            elif op == "gt":
                if pd.api.types.is_datetime64_any_dtype(s):
                    out = out[s > pd.to_datetime(val)]
                else:
                    out = out[pd.to_numeric(s, errors="coerce") > float(val)]
            elif op == "gte":
                if pd.api.types.is_datetime64_any_dtype(s):
                    out = out[s >= pd.to_datetime(val)]
                else:
                    out = out[pd.to_numeric(s, errors="coerce") >= float(val)]
            elif op == "lt":
                if pd.api.types.is_datetime64_any_dtype(s):
                    out = out[s < pd.to_datetime(val)]
                else:
                    out = out[pd.to_numeric(s, errors="coerce") < float(val)]
            elif op == "lte":
                if pd.api.types.is_datetime64_any_dtype(s):
                    out = out[s <= pd.to_datetime(val)]
                else:
                    out = out[pd.to_numeric(s, errors="coerce") <= float(val)]
            elif op == "contains":
                out = out[s.astype(str).str.contains(str(val), case=False, na=False)]
            elif op == "in":
                vals = val if isinstance(val, (list, tuple, set)) else [val]
                if pd.api.types.is_numeric_dtype(s):
                    num_vals = [float(v) for v in vals]
                    out = out[pd.to_numeric(s, errors="coerce").isin(num_vals)]
                else:
                    str_vals = {str(v) for v in vals}
                    out = out[s.astype(str).isin(str_vals)]
        except (ValueError, TypeError):
            continue
    return out


def _agg_series(grouped: Any, agg: str) -> pd.Series:
    if agg == "sum":
        return grouped.sum()
    if agg == "mean":
        return grouped.mean()
    if agg == "median":
        return grouped.median()
    if agg == "min":
        return grouped.min()
    if agg == "max":
        return grouped.max()
    return grouped.count()


def _format_time_axis(series: pd.Series) -> tuple[pd.Series, str]:
    """Bucket datetime series cleanly for line/area charts."""
    dt = pd.to_datetime(series, errors="coerce")
    span_days = int((dt.max() - dt.min()).days) if dt.notna().any() else 0
    if span_days <= 45:
        return dt.dt.strftime("%Y-%m-%d"), "day"
    if span_days <= 180:
        return dt.dt.to_period("W").dt.start_time.dt.strftime("%Y-%m-%d"), "week"
    if span_days <= 1100:
        return dt.dt.to_period("M").dt.strftime("%Y-%m"), "month"
    if span_days <= 2500:
        q = ((dt.dt.month - 1) // 3) + 1
        return dt.dt.year.astype("Int64").astype(str) + "-Q" + q.astype("Int64").astype(str), "quarter"
    return dt.dt.to_period("Y").dt.strftime("%Y"), "year"


def execute_chart_query(
    df: pd.DataFrame,
    meta: dict[str, Any],
    chart_type: str,
    x_col: str | None = None,
    y_col: str | None = None,
    group_col: str | None = None,
    aggregation: str | None = "sum",
    filters: list[dict[str, Any]] | None = None,
    sort_by: str | None = None,
    sort_dir: str | None = "desc",
    top_n: int | None = None,
    bins: int | None = None,
) -> dict[str, Any]:
    """Execute dynamic chart query across all 11 supported chart types."""
    ctype = chart_type.lower().strip()
    if ctype not in SUPPORTED_CHART_TYPES:
        raise ValueError(f"Unsupported chart_type '{chart_type}'. Supported: {sorted(SUPPORTED_CHART_TYPES)}")

    agg = (aggregation or "sum").lower().strip()
    if agg not in SUPPORTED_AGGREGATIONS:
        agg = "sum"

    col_meta = meta.get("columns", [])
    col_types = {c["name"]: c["semantic_type"] for c in col_meta}
    num_cols = [c for c in get_numeric_columns(col_meta, include_identifiers=False) if c in df.columns]
    cat_cols = [c for c in get_categorical_columns(col_meta) if c in df.columns]
    dt_cols = [c for c in get_datetime_columns(col_meta) if c in df.columns]

    filtered_df = _apply_filters(df, filters)
    filtered_rows = int(len(filtered_df))

    if filtered_rows == 0:
        return {
            "chart_type": ctype,
            "title": f"{ctype.replace('_', ' ').title()} (no matching rows)",
            "x_label": x_col or "",
            "y_label": y_col or "count",
            "suitable": False,
            "warning": "Current filters returned zero rows.",
            "series_keys": [],
            "data": [],
            "meta": {"filtered_rows": 0, "total_rows": int(len(df))},
        }

    # Validate explicit column names when given
    for cname in (x_col, y_col, group_col):
        if cname is not None and cname != "" and cname not in filtered_df.columns:
            raise KeyError(f"Column '{cname}' not found in dataset.")

    ascending = str(sort_dir or "desc").lower() == "asc"
    norm_sort_by = None
    if sort_by is not None:
        sb = str(sort_by).lower().strip()
        if sb in {"x", "label"}:
            norm_sort_by = "label"
        elif sb in {"y", "value"}:
            norm_sort_by = "value"
        else:
            norm_sort_by = sb

    # ------------------------------------------------------------------
    # 1. CORRELATION MATRIX
    # ------------------------------------------------------------------
    if ctype == "correlation_matrix":
        cols = num_cols[:15]
        if len(cols) < 2:
            return {
                "chart_type": ctype,
                "title": "Correlation Matrix",
                "x_label": "Variable",
                "y_label": "Variable",
                "suitable": False,
                "warning": "At least 2 numeric columns are required for a correlation matrix.",
                "series_keys": [],
                "data": [],
                "meta": {"filtered_rows": filtered_rows, "columns": cols},
            }
        num_df = filtered_df[cols].apply(pd.to_numeric, errors="coerce")
        data: list[dict[str, Any]] = []
        for a in cols:
            for b in cols:
                pair = num_df[[a, b]].dropna()
                if a == b:
                    r_val, p_val = 1.0, 0.0
                elif len(pair) >= 3 and pair[a].nunique() > 1 and pair[b].nunique() > 1:
                    ax = pair[a].values.astype(float)
                    ay = pair[b].values.astype(float)
                    mask = np.isfinite(ax) & np.isfinite(ay)
                    if int(mask.sum()) >= 3 and np.std(ax[mask]) > 0 and np.std(ay[mask]) > 0:
                        try:
                            r_raw, p_raw = stats.pearsonr(ax[mask], ay[mask])
                            r_val = safe_float(r_raw, 4)
                            p_val = safe_float(p_raw, 6)
                        except (ValueError, FloatingPointError):
                            r_val, p_val = None, None
                    else:
                        r_val, p_val = None, None
                else:
                    r_val, p_val = None, None
                data.append(
                    {
                        "x": a,
                        "y": b,
                        "value": r_val,
                        "p_value": p_val,
                        "n": int(len(pair)),
                    }
                )
        warning = None
        suitable = len(cols) >= 3
        if not suitable:
            warning = "Correlation matrix is recommended when there are at least 3 numeric columns."
        return {
            "chart_type": ctype,
            "title": "Pearson Correlation Matrix",
            "x_label": "Feature",
            "y_label": "Feature",
            "suitable": suitable,
            "warning": warning,
            "series_keys": ["value"],
            "data": data,
            "meta": {"filtered_rows": filtered_rows, "columns": cols},
        }

    # ------------------------------------------------------------------
    # 2. HISTOGRAM
    # ------------------------------------------------------------------
    if ctype == "histogram":
        target = x_col or y_col or (num_cols[0] if num_cols else None)
        if not target:
            raise ValueError("Histogram requires a numeric column.")
        s = pd.to_numeric(filtered_df[target], errors="coerce").dropna().astype(float)
        s = s[np.isfinite(s)]
        if len(s) == 0:
            return {
                "chart_type": ctype,
                "title": f"Distribution of {target}",
                "x_label": target,
                "y_label": "Frequency",
                "suitable": False,
                "warning": f"Column '{target}' contains no finite numeric values.",
                "series_keys": ["value"],
                "data": [],
                "meta": {"filtered_rows": filtered_rows, "valid_n": 0, "bins": 0, "mean": None, "median": None},
            }
        hist = compute_histogram(s, max_bins=30, custom_bins=bins)
        data = [
            {
                "label": b["bin_label"],
                "value": b["count"],
                "pct": b["pct"],
                "x0": b["x0"],
                "x1": b["x1"],
            }
            for b in hist
        ]
        return {
            "chart_type": ctype,
            "title": f"Distribution of {target}",
            "x_label": target,
            "y_label": "Frequency",
            "suitable": True,
            "warning": None,
            "series_keys": ["value"],
            "data": data,
            "meta": {
                "filtered_rows": filtered_rows,
                "valid_n": int(len(s)),
                "bins": len(data),
                "mean": safe_float(s.mean()) if len(s) else None,
                "median": safe_float(s.median()) if len(s) else None,
            },
        }

    # ------------------------------------------------------------------
    # 3. BOX PLOT
    # ------------------------------------------------------------------
    if ctype == "box":
        metric = y_col or (x_col if x_col in num_cols else (num_cols[0] if num_cols else None))
        if not metric:
            raise ValueError("Box plot requires a numeric column (y_col).")
        duplicate_axis_warning = None
        if x_col and y_col and x_col == y_col:
            duplicate_axis_warning = f"x_col and y_col are identical ('{x_col}'); showing single distribution box."
        cat = x_col if (x_col and x_col != metric) else (None if duplicate_axis_warning else (cat_cols[0] if cat_cols else None))

        def _box_stats(vals: np.ndarray, label: str) -> dict[str, Any]:
            q1 = float(np.percentile(vals, 25))
            med = float(np.percentile(vals, 50))
            q3 = float(np.percentile(vals, 75))
            iqr = q3 - q1
            lf, uf = q1 - 1.5 * iqr, q3 + 1.5 * iqr
            inliers = vals[(vals >= lf) & (vals <= uf)]
            outliers = vals[(vals < lf) | (vals > uf)]
            return {
                "label": label,
                "min": safe_float(np.min(vals)),
                "min_whisker": safe_float(np.min(inliers)) if len(inliers) else safe_float(np.min(vals)),
                "q1": safe_float(q1),
                "median": safe_float(med),
                "q3": safe_float(q3),
                "max_whisker": safe_float(np.max(inliers)) if len(inliers) else safe_float(np.max(vals)),
                "max": safe_float(np.max(vals)),
                "mean": safe_float(np.mean(vals)),
                "count": int(len(vals)),
                "outlier_count": int(len(outliers)),
                "sample_outliers": [safe_float(o) for o in outliers[:15]],
            }

        box_data: list[dict[str, Any]] = []
        if cat:
            sub = filtered_df[[cat, metric]].copy()
            sub[metric] = pd.to_numeric(sub[metric], errors="coerce")
            sub = sub.replace([np.inf, -np.inf], np.nan).dropna(subset=[cat, metric])
            sub[cat] = sub[cat].astype(str)
            limit_n = int(top_n) if top_n else 10
            top_cats = sub[cat].value_counts().head(limit_n).index.tolist()
            for g in top_cats:
                arr = sub.loc[sub[cat] == g, metric].values.astype(float)
                if len(arr) >= 1:
                    box_data.append(_box_stats(arr, g))
        else:
            arr_s = pd.to_numeric(filtered_df[metric], errors="coerce").dropna().astype(float)
            arr_s = arr_s[np.isfinite(arr_s)]
            arr = arr_s.values
            if len(arr) >= 1:
                box_data.append(_box_stats(arr, metric))

        return {
            "chart_type": ctype,
            "title": f"{metric} distribution" + (f" by {cat}" if cat else ""),
            "x_label": cat or metric,
            "y_label": metric,
            "suitable": len(box_data) > 0,
            "warning": duplicate_axis_warning or (f"Column '{metric}' contains no valid numeric values." if len(box_data) == 0 else None),
            "series_keys": ["min_whisker", "q1", "median", "q3", "max_whisker"],
            "data": box_data,
            "meta": {"filtered_rows": filtered_rows, "groups": len(box_data)},
        }

    # ------------------------------------------------------------------
    # 4. SCATTER
    # ------------------------------------------------------------------
    if ctype == "scatter":
        xc = x_col or (num_cols[0] if len(num_cols) >= 1 else None)
        yc = y_col or (num_cols[1] if len(num_cols) >= 2 else xc)
        if not xc or not yc:
            raise ValueError("Scatter plot requires two numeric columns (x_col, y_col).")
        cols_sel = list(dict.fromkeys([xc, yc] + ([group_col] if group_col and group_col not in {xc, yc} else [])))
        sub = filtered_df[cols_sel].copy()
        sub["_x"] = pd.to_numeric(sub[xc], errors="coerce")
        sub["_y"] = pd.to_numeric(sub[yc], errors="coerce")
        sub = sub.replace([np.inf, -np.inf], np.nan).dropna(subset=["_x", "_y"])

        r_val, p_val = None, None
        if len(sub) >= 3 and sub["_x"].nunique() > 1 and sub["_y"].nunique() > 1:
            sx = sub["_x"].values.astype(float)
            sy = sub["_y"].values.astype(float)
            if np.std(sx) > 0 and np.std(sy) > 0:
                try:
                    rr, pp = stats.pearsonr(sx, sy)
                    r_val = safe_float(rr, 4)
                    p_val = safe_float(pp, 6)
                except (ValueError, FloatingPointError):
                    r_val, p_val = None, None

        warnings: list[str] = []
        if xc == yc:
            warnings.append(f"x_col and y_col are identical ('{xc}'); plotting self-comparison.")

        total_pts = len(sub)
        max_pts = 1000
        sampled = False
        if total_pts > max_pts:
            sub = sub.sample(n=max_pts, random_state=42)
            sampled = True
            warnings.append(f"Sampled {max_pts:,} of {total_pts:,} points for rendering performance.")
        if total_pts == 0:
            warnings.append(f"No valid paired numeric values found for '{xc}' and '{yc}'.")

        points: list[dict[str, Any]] = []
        series_keys: list[str] = []
        if group_col and group_col in sub.columns:
            series_keys = [str(v) for v in sub[group_col].dropna().astype(str).value_counts().head(8).index.tolist()]
        for _, row in sub.iterrows():
            pt: dict[str, Any] = {"x": safe_float(row["_x"]), "y": safe_float(row["_y"])}
            if group_col and group_col in sub.columns:
                pt["group"] = to_json_safe(row[group_col]) if pd.notna(row[group_col]) else "Unknown"
            points.append(pt)

        return {
            "chart_type": ctype,
            "title": f"{yc} vs {xc}",
            "x_label": xc,
            "y_label": yc,
            "suitable": total_pts > 0 and xc != yc,
            "warning": " ".join(warnings) if warnings else None,
            "series_keys": series_keys,
            "data": points,
            "meta": {
                "filtered_rows": filtered_rows,
                "valid_points": int(total_pts),
                "sampled": sampled,
                "pearson_r": r_val,
                "p_value": p_val,
            },
        }

    # ------------------------------------------------------------------
    # 5. HEATMAP (2D categorical x categorical pivot, or value aggregation)
    # ------------------------------------------------------------------
    if ctype == "heatmap":
        xc = x_col or (cat_cols[0] if len(cat_cols) >= 1 else None)
        yc = y_col or (cat_cols[1] if len(cat_cols) >= 2 else None)
        if not xc or not yc:
            # Fallback to correlation matrix hint if not enough categorical cols
            raise ValueError("Heatmap requires x_col and y_col columns.")
        if xc == yc:
            return {
                "chart_type": ctype,
                "title": f"Heatmap: {xc}",
                "x_label": xc,
                "y_label": yc,
                "suitable": False,
                "warning": f"Heatmap requires two distinct columns for x_col and y_col (got '{xc}' for both).",
                "series_keys": [],
                "data": [],
                "meta": {"filtered_rows": filtered_rows, "x_values": [], "y_values": [], "metric": "count"},
            }
        val_col = group_col if (group_col and group_col in num_cols and group_col not in {xc, yc}) else None
        limit_x = int(top_n) if top_n else 12
        sub = filtered_df.dropna(subset=[xc, yc]).copy()
        if len(sub) == 0:
            return {
                "chart_type": ctype,
                "title": f"Heatmap: {xc} × {yc}",
                "x_label": xc,
                "y_label": yc,
                "suitable": False,
                "warning": f"No non-null pairs found for '{xc}' and '{yc}'.",
                "series_keys": [],
                "data": [],
                "meta": {"filtered_rows": filtered_rows, "x_values": [], "y_values": [], "metric": "count"},
            }
        sub[xc] = sub[xc].astype(str)
        sub[yc] = sub[yc].astype(str)

        top_xs = sub[xc].value_counts().head(limit_x).index.tolist()
        top_ys = sub[yc].value_counts().head(limit_x).index.tolist()
        sub = sub[sub[xc].isin(top_xs) & sub[yc].isin(top_ys)]

        if val_col:
            sub[val_col] = pd.to_numeric(sub[val_col], errors="coerce")
            grp = sub.groupby([xc, yc])[val_col]
            piv = _agg_series(grp, agg).unstack(fill_value=0)
            metric_label = f"{agg}({val_col})"
        else:
            piv = pd.crosstab(sub[xc], sub[yc])
            metric_label = "count"

        data = []
        for xv in top_xs:
            for yv in top_ys:
                v = piv.loc[xv, yv] if (xv in piv.index and yv in piv.columns) else 0
                data.append({"x": xv, "y": yv, "value": safe_float(v)})

        return {
            "chart_type": ctype,
            "title": f"{metric_label} heatmap: {xc} × {yc}",
            "x_label": xc,
            "y_label": yc,
            "suitable": True,
            "warning": None,
            "series_keys": [metric_label],
            "data": data,
            "meta": {"filtered_rows": filtered_rows, "x_values": top_xs, "y_values": top_ys, "metric": metric_label},
        }

    # ------------------------------------------------------------------
    # 6. PIE / DONUT
    # ------------------------------------------------------------------
    if ctype in {"pie", "donut"}:
        xc = x_col or (cat_cols[0] if cat_cols else filtered_df.columns[0])
        yc = y_col if (y_col and y_col in num_cols) else (None if agg == "count" else (num_cols[0] if num_cols else None))
        if yc and yc == xc:
            yc = None

        suitable = True
        warnings: list[str] = []

        unique_n = int(filtered_df[xc].dropna().nunique())
        if unique_n == 0:
            return {
                "chart_type": ctype,
                "title": f"Share by {xc}",
                "x_label": xc,
                "y_label": "count",
                "suitable": False,
                "warning": f"Column '{xc}' contains only null values.",
                "series_keys": ["value"],
                "data": [],
                "meta": {"filtered_rows": filtered_rows, "unique_categories": 0, "total": 0},
            }
        if unique_n > 8:
            suitable = False
            warnings.append(
                f"'{xc}' has {unique_n} unique categories (>8). Showing top 7 + 'Other'; bar chart is more readable."
            )

        if yc:
            sub = filtered_df[[xc, yc]].copy()
            sub[yc] = pd.to_numeric(sub[yc], errors="coerce")
            sub = sub.dropna(subset=[xc, yc])
            if (sub[yc] < 0).any():
                suitable = False
                warnings.append(
                    f"'{yc}' contains negative values. Pie/donut charts cannot accurately display negatives; consider a bar chart."
                )
            grouped = _agg_series(sub.groupby(sub[xc].astype(str))[yc], agg).reset_index()
            grouped.columns = ["label", "value"]
            y_label = f"{agg}({yc})"
        else:
            vc = filtered_df[xc].dropna().astype(str).value_counts().reset_index()
            vc.columns = ["label", "value"]
            grouped = vc
            y_label = "count"

        grouped = grouped.sort_values("value", ascending=False).reset_index(drop=True)
        # Keep non-negative rows for slice percentages only if charting
        limit_slices = int(top_n) if top_n else 8
        if len(grouped) > limit_slices:
            top_part = grouped.head(limit_slices - 1)
            other_sum = float(grouped.iloc[limit_slices - 1 :]["value"].sum())
            grouped = pd.concat(
                [top_part, pd.DataFrame([{"label": "Other", "value": other_sum}])],
                ignore_index=True,
            )

        total_pos = float(grouped.loc[grouped["value"] > 0, "value"].sum())
        data = [
            {
                "label": str(row["label"]),
                "value": safe_float(row["value"]),
                "pct": round((float(row["value"]) / total_pos) * 100.0, 2) if total_pos > 0 and float(row["value"]) >= 0 else None,
            }
            for _, row in grouped.iterrows()
        ]

        return {
            "chart_type": ctype,
            "title": f"{y_label} share by {xc}",
            "x_label": xc,
            "y_label": y_label,
            "suitable": suitable,
            "warning": " ".join(warnings) if warnings else None,
            "series_keys": ["value"],
            "data": data,
            "meta": {"filtered_rows": filtered_rows, "unique_categories": unique_n, "total": safe_float(total_pos)},
        }

    # ------------------------------------------------------------------
    # 7. LINE / AREA
    # ------------------------------------------------------------------
    if ctype in {"line", "area"}:
        xc = x_col or (dt_cols[0] if dt_cols else (cat_cols[0] if cat_cols else filtered_df.columns[0]))
        yc = y_col or (num_cols[0] if num_cols else None)
        x_is_dt = col_types.get(xc) == "datetime" or pd.api.types.is_datetime64_any_dtype(filtered_df[xc])
        x_is_num = col_types.get(xc) in {"numeric_continuous", "numeric_discrete"}

        suitable = True
        warning = None
        if not x_is_dt and not x_is_num:
            suitable = False
            warning = (
                f"'{xc}' is not a datetime or ordered numeric axis. Line/area charts are best suited for time-series or ordered sequences."
            )
        if yc and xc == yc:
            suitable = False
            warning = (warning + " " if warning else "") + f"x_col and y_col are identical ('{xc}')."

        work = filtered_df.dropna(subset=[xc]).copy()
        if len(work) == 0:
            return {
                "chart_type": ctype,
                "title": f"{y_col or 'count'} over {xc}",
                "x_label": xc,
                "y_label": y_col or "count",
                "suitable": False,
                "warning": f"Column '{xc}' contains only null values.",
                "series_keys": [],
                "data": [],
                "meta": {"filtered_rows": filtered_rows, "granularity": None, "points": 0},
            }
        if x_is_dt:
            labels, gran = _format_time_axis(work[xc])
            work["_x_label"] = labels
            work = work.dropna(subset=["_x_label"])
            order_by_label = True
        else:
            work["_x_label"] = work[xc].astype(str)
            gran = None
            order_by_label = x_is_num

        if yc:
            work[yc] = pd.to_numeric(work[yc], errors="coerce")
            y_label = f"{agg}({yc})"
            if work[yc].dropna().empty:
                return {
                    "chart_type": ctype,
                    "title": f"{y_label} over {xc}",
                    "x_label": xc,
                    "y_label": y_label,
                    "suitable": False,
                    "warning": f"Column '{yc}' contains no valid numeric values.",
                    "series_keys": [],
                    "data": [],
                    "meta": {"filtered_rows": filtered_rows, "granularity": gran, "points": 0},
                }
        else:
            y_label = "count"

        series_keys: list[str]
        if group_col and group_col != xc:
            top_groups = work[group_col].dropna().astype(str).value_counts().head(6).index.tolist()
            sub = work[work[group_col].astype(str).isin(top_groups)].copy()
            sub[group_col] = sub[group_col].astype(str)
            if yc:
                piv = _agg_series(sub.groupby(["_x_label", group_col])[yc], agg).unstack(fill_value=0)
            else:
                piv = sub.groupby(["_x_label", group_col]).size().unstack(fill_value=0)
            if order_by_label:
                piv = piv.sort_index()
            if top_n:
                piv = piv.tail(int(top_n))
            series_keys = [str(c) for c in piv.columns.tolist()]
            data = []
            for label_val, row in piv.iterrows():
                item: dict[str, Any] = {"label": str(label_val)}
                for sk in series_keys:
                    item[sk] = safe_float(row[sk])
                data.append(item)
        else:
            if yc:
                grouped = _agg_series(work.groupby("_x_label")[yc], agg).reset_index()
                grouped.columns = ["label", "value"]
            else:
                grouped = work.groupby("_x_label").size().reset_index(name="value")
                grouped.columns = ["label", "value"]

            if order_by_label and x_is_num:
                grouped["_sort"] = pd.to_numeric(grouped["label"], errors="coerce")
                grouped = grouped.sort_values("_sort").drop(columns=["_sort"])
            elif order_by_label:
                grouped = grouped.sort_values("label")
            if norm_sort_by == "value":
                grouped = grouped.sort_values("value", ascending=ascending)
            if top_n:
                grouped = grouped.tail(int(top_n)) if order_by_label and norm_sort_by != "value" else grouped.head(int(top_n))

            series_keys = ["value"]
            data = [
                {"label": str(row["label"]), "value": safe_float(row["value"])}
                for _, row in grouped.iterrows()
            ]

        return {
            "chart_type": ctype,
            "title": f"{y_label} over {xc}",
            "x_label": xc,
            "y_label": y_label,
            "suitable": suitable,
            "warning": warning,
            "series_keys": series_keys,
            "data": data,
            "meta": {"filtered_rows": filtered_rows, "granularity": gran, "points": len(data)},
        }

    # ------------------------------------------------------------------
    # 8. BAR / HORIZONTAL_BAR
    # ------------------------------------------------------------------
    xc = x_col or (cat_cols[0] if cat_cols else (dt_cols[0] if dt_cols else filtered_df.columns[0]))
    yc = y_col if (y_col and y_col in num_cols) else (None if agg == "count" else (num_cols[0] if num_cols else None))
    work = filtered_df.dropna(subset=[xc]).copy()
    if len(work) == 0:
        return {
            "chart_type": ctype,
            "title": f"{y_col or 'count'} by {xc}",
            "x_label": xc,
            "y_label": y_col or "count",
            "suitable": False,
            "warning": f"Column '{xc}' contains only null values.",
            "series_keys": [],
            "data": [],
            "meta": {"filtered_rows": filtered_rows, "categories_shown": 0},
        }
    if col_types.get(xc) == "datetime" or pd.api.types.is_datetime64_any_dtype(work[xc]):
        labels, _ = _format_time_axis(work[xc])
        work["_x_label"] = labels
    else:
        work["_x_label"] = work[xc].astype(str)

    if yc:
        work[yc] = pd.to_numeric(work[yc], errors="coerce")
        y_label = f"{agg}({yc})"
        if work[yc].dropna().empty:
            return {
                "chart_type": ctype,
                "title": f"{y_label} by {xc}",
                "x_label": xc,
                "y_label": y_label,
                "suitable": False,
                "warning": f"Column '{yc}' contains no valid numeric values.",
                "series_keys": [],
                "data": [],
                "meta": {"filtered_rows": filtered_rows, "categories_shown": 0},
            }
    else:
        y_label = "count"

    bar_warning = f"x_col and y_col are identical ('{xc}')." if (yc and xc == yc) else None
    limit_n = int(top_n) if top_n else 15
    if group_col and group_col != xc and group_col != yc:
        top_x = work["_x_label"].value_counts().head(limit_n).index.tolist()
        top_g = work[group_col].dropna().astype(str).value_counts().head(6).index.tolist()
        sub = work[work["_x_label"].isin(top_x) & work[group_col].astype(str).isin(top_g)].copy()
        sub[group_col] = sub[group_col].astype(str)
        if yc:
            piv = _agg_series(sub.groupby(["_x_label", group_col])[yc], agg).unstack(fill_value=0)
        else:
            piv = sub.groupby(["_x_label", group_col]).size().unstack(fill_value=0)

        totals = piv.sum(axis=1)
        if norm_sort_by == "label":
            piv = piv.sort_index(ascending=ascending)
        else:
            piv = piv.loc[totals.sort_values(ascending=ascending).index]

        series_keys = [str(c) for c in piv.columns.tolist()]
        data = []
        for lbl, row in piv.iterrows():
            entry: dict[str, Any] = {"label": str(lbl)}
            for sk in series_keys:
                entry[sk] = safe_float(row[sk])
            data.append(entry)
    else:
        if yc:
            grouped = _agg_series(work.groupby("_x_label")[yc], agg).dropna().reset_index()
            grouped.columns = ["label", "value"]
        else:
            grouped = work.groupby("_x_label").size().reset_index(name="value")
            grouped.columns = ["label", "value"]

        if norm_sort_by == "label":
            grouped = grouped.sort_values("label", ascending=ascending)
        else:
            grouped = grouped.sort_values("value", ascending=ascending)
        grouped = grouped.head(limit_n)

        series_keys = ["value"]
        data = [
            {"label": str(row["label"]), "value": safe_float(row["value"])}
            for _, row in grouped.iterrows()
        ]

    return {
        "chart_type": ctype,
        "title": f"{y_label} by {xc}",
        "x_label": xc,
        "y_label": y_label,
        "suitable": bar_warning is None,
        "warning": bar_warning,
        "series_keys": series_keys,
        "data": data,
        "meta": {"filtered_rows": filtered_rows, "categories_shown": len(data)},
    }
