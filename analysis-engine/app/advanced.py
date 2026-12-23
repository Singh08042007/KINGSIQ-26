from __future__ import annotations

import math
import re
from typing import Any

import numpy as np
import pandas as pd
from scipy import stats
from sklearn.ensemble import IsolationForest

from .config import safe_float, to_json_safe
from .eda import compute_histogram
from .excel_loader import get_categorical_columns, get_datetime_columns, get_numeric_columns

_RATE_NAME_RE = re.compile(
    r"(rate|pct|percent|ratio|score|rating|avg|average|mean|price|margin|temp|temperature|index|yield|efficiency|latency|age|height|weight)",
    re.IGNORECASE,
)


def _skew_label(skew: float) -> str:
    if skew >= 1.0:
        return "strongly_right_skewed"
    if skew >= 0.5:
        return "moderately_right_skewed"
    if skew <= -1.0:
        return "strongly_left_skewed"
    if skew <= -0.5:
        return "moderately_left_skewed"
    return "approximately_symmetric"


def compute_correlations(df: pd.DataFrame, col_meta_list: list[dict[str, Any]]) -> dict[str, Any]:
    """Compute Pearson & Spearman correlation matrices and statistically significant pairs."""
    num_cols = [
        c
        for c in get_numeric_columns(col_meta_list, include_identifiers=False)
        if c in df.columns and pd.to_numeric(df[c], errors="coerce").dropna().nunique() > 1
    ]
    # Keep matrix readable (cap at 20 columns by variance/non-null count)
    if len(num_cols) > 20:
        num_cols = sorted(num_cols, key=lambda c: int(df[c].notna().sum()), reverse=True)[:20]

    if len(num_cols) < 2:
        return {
            "columns": num_cols,
            "pearson_matrix": {},
            "spearman_matrix": {},
            "p_value_matrix": {},
            "spearman_p_matrix": {},
            "significant_pairs": [],
            "pair_count": 0,
        }

    numeric_df = df[num_cols].apply(pd.to_numeric, errors="coerce")
    pearson_mat: dict[str, dict[str, float | None]] = {c: {} for c in num_cols}
    spearman_mat: dict[str, dict[str, float | None]] = {c: {} for c in num_cols}
    pearson_p_mat: dict[str, dict[str, float | None]] = {c: {} for c in num_cols}
    spearman_p_mat: dict[str, dict[str, float | None]] = {c: {} for c in num_cols}
    significant_pairs: list[dict[str, Any]] = []

    for i, col_a in enumerate(num_cols):
        pearson_mat[col_a][col_a] = 1.0
        spearman_mat[col_a][col_a] = 1.0
        pearson_p_mat[col_a][col_a] = 0.0
        spearman_p_mat[col_a][col_a] = 0.0

        for j in range(i + 1, len(num_cols)):
            col_b = num_cols[j]
            pair_df = numeric_df[[col_a, col_b]].dropna()
            n = len(pair_df)

            if n < 3 or pair_df[col_a].nunique() < 2 or pair_df[col_b].nunique() < 2:
                pearson_mat[col_a][col_b] = pearson_mat[col_b][col_a] = None
                spearman_mat[col_a][col_b] = spearman_mat[col_b][col_a] = None
                pearson_p_mat[col_a][col_b] = pearson_p_mat[col_b][col_a] = None
                spearman_p_mat[col_a][col_b] = spearman_p_mat[col_b][col_a] = None
                continue

            x = pair_df[col_a].values.astype(float)
            y = pair_df[col_b].values.astype(float)
            finite_mask = np.isfinite(x) & np.isfinite(y)
            x = x[finite_mask]
            y = y[finite_mask]
            n = int(len(x))
            if n < 3 or np.std(x) == 0 or np.std(y) == 0:
                pearson_mat[col_a][col_b] = pearson_mat[col_b][col_a] = None
                spearman_mat[col_a][col_b] = spearman_mat[col_b][col_a] = None
                pearson_p_mat[col_a][col_b] = pearson_p_mat[col_b][col_a] = None
                spearman_p_mat[col_a][col_b] = spearman_p_mat[col_b][col_a] = None
                continue

            try:
                pr, pp = stats.pearsonr(x, y)
                sr, sp = stats.spearmanr(x, y)
            except (ValueError, FloatingPointError):
                pr, pp, sr, sp = float("nan"), float("nan"), float("nan"), float("nan")

            pr_f = safe_float(pr, 4)
            pp_f = safe_float(pp, 6)
            sr_f = safe_float(sr, 4)
            sp_f = safe_float(sp, 6)

            pearson_mat[col_a][col_b] = pearson_mat[col_b][col_a] = pr_f
            pearson_p_mat[col_a][col_b] = pearson_p_mat[col_b][col_a] = pp_f
            spearman_mat[col_a][col_b] = spearman_mat[col_b][col_a] = sr_f
            spearman_p_mat[col_a][col_b] = spearman_p_mat[col_b][col_a] = sp_f

            # Strict significance rule: n >= 10, p < 0.05, |r| >= 0.40
            pearson_sig = (
                n >= 10
                and pp_f is not None
                and pp_f < 0.05
                and pr_f is not None
                and abs(pr_f) >= 0.40
            )
            spearman_sig = (
                n >= 10
                and sp_f is not None
                and sp_f < 0.05
                and sr_f is not None
                and abs(sr_f) >= 0.40
            )
            if pearson_sig or spearman_sig:
                use_pearson = (
                    pearson_sig
                    and (not spearman_sig or abs(pr_f or 0) >= abs(sr_f or 0))
                )
                primary_r = pr_f if use_pearson else sr_f
                primary_p = pp_f if use_pearson else sp_f
                abs_r = abs(primary_r or 0.0)
                strength = (
                    "very_strong"
                    if abs_r >= 0.80
                    else "strong"
                    if abs_r >= 0.60
                    else "moderate"
                )
                direction = "positive" if (primary_r or 0.0) >= 0 else "negative"
                significant_pairs.append(
                    {
                        "col_a": col_a,
                        "col_b": col_b,
                        "pearson_r": pr_f,
                        "pearson_p": pp_f,
                        "spearman_r": sr_f,
                        "spearman_p": sp_f,
                        "primary_r": primary_r,
                        "primary_p": primary_p,
                        "method": "pearson" if use_pearson else "spearman",
                        "strength": strength,
                        "direction": direction,
                        "n": int(n),
                    }
                )

    significant_pairs.sort(key=lambda item: abs(item["primary_r"] or 0.0), reverse=True)

    return {
        "columns": num_cols,
        "pearson_matrix": pearson_mat,
        "spearman_matrix": spearman_mat,
        "p_value_matrix": pearson_p_mat,
        "spearman_p_matrix": spearman_p_mat,
        "significant_pairs": significant_pairs,
        "pair_count": len(significant_pairs),
    }


def compute_outliers(df: pd.DataFrame, col_meta_list: list[dict[str, Any]]) -> dict[str, Any]:
    """Univariate IQR + Modified Z-score (MAD) and multivariate IsolationForest outlier detection."""
    num_cols = [
        c
        for c in get_numeric_columns(col_meta_list, include_identifiers=False)
        if c in df.columns
    ]

    univariate: list[dict[str, Any]] = []
    for col in num_cols:
        s = pd.to_numeric(df[col], errors="coerce").dropna().astype(float)
        s = s[np.isfinite(s)]
        n = len(s)
        if n < 5 or s.nunique() < 2:
            continue

        vals = s.values
        q1 = float(np.percentile(vals, 25))
        q3 = float(np.percentile(vals, 75))
        iqr = q3 - q1
        lower_fence = q1 - 1.5 * iqr
        upper_fence = q3 + 1.5 * iqr

        iqr_mask = (vals < lower_fence) | (vals > upper_fence) if iqr > 0 else np.zeros(n, dtype=bool)
        iqr_vals = vals[iqr_mask]
        iqr_count = int(iqr_mask.sum())

        # Modified Z-score (Iglewicz and Hoaglin): 0.6745 * (x - median) / MAD
        median = float(np.median(vals))
        abs_dev = np.abs(vals - median)
        mad = float(np.median(abs_dev))
        if mad > 0:
            mod_z = 0.6745 * (vals - median) / mad
            mad_mask = np.abs(mod_z) > 3.5
            mad_count = int(mad_mask.sum())
            mad_vals = vals[mad_mask]
            max_mod_z = float(np.max(np.abs(mod_z)))
        else:
            mad_count = 0
            mad_vals = np.array([])
            max_mod_z = 0.0

        # Sample extreme outlier values (sorted by distance from median)
        sample_candidates = iqr_vals if len(iqr_vals) > 0 else mad_vals
        sample_outliers: list[float | None] = []
        if len(sample_candidates) > 0:
            order = np.argsort(np.abs(sample_candidates - median))[::-1]
            sample_outliers = [safe_float(sample_candidates[k]) for k in order[:10]]

        univariate.append(
            {
                "column": col,
                "n": int(n),
                "iqr_count": iqr_count,
                "iqr_pct": round((iqr_count / n) * 100.0, 2),
                "lower_fence": safe_float(lower_fence),
                "upper_fence": safe_float(upper_fence),
                "mad_count": mad_count,
                "mad_pct": round((mad_count / n) * 100.0, 2),
                "max_modified_z": safe_float(max_mod_z, 3),
                "sample_outliers": sample_outliers,
            }
        )

    # Sort columns by IQR outlier count desc
    univariate.sort(key=lambda item: item["iqr_count"], reverse=True)

    # Multivariate IsolationForest
    multivariate: dict[str, Any] = {
        "performed": False,
        "reason": "Requires at least 2 non-constant numeric columns and 30 complete rows.",
        "outlier_count": 0,
        "outlier_pct": 0.0,
        "columns_used": [],
        "sample_indices": [],
        "sample_rows": [],
    }

    mv_cols = [
        c
        for c in num_cols
        if pd.to_numeric(df[c], errors="coerce").dropna().nunique() > 1
    ][:12]

    if len(mv_cols) >= 2:
        mv_df = df[mv_cols].apply(pd.to_numeric, errors="coerce")
        mv_df = mv_df.replace([np.inf, -np.inf], np.nan).dropna()
        n_mv = len(mv_df)
        if n_mv >= 30:
            # Cap fit sample at 10,000 for speed on huge datasets, score all rows
            X = mv_df.values.astype(float)
            rng = np.random.RandomState(42)
            if n_mv > 10000:
                fit_idx = rng.choice(n_mv, size=10000, replace=False)
                X_fit = X[fit_idx]
            else:
                X_fit = X

            # Use standardized values so columns on different scales contribute fairly
            means = np.mean(X_fit, axis=0)
            stds = np.std(X_fit, axis=0)
            stds = np.where((stds == 0) | ~np.isfinite(stds), 1.0, stds)
            X_fit_scaled = (X_fit - means) / stds
            X_scaled = (X - means) / stds

            iso = IsolationForest(
                n_estimators=100,
                contamination="auto",
                random_state=42,
                n_jobs=1,
            )
            iso.fit(X_fit_scaled)
            preds = iso.predict(X_scaled)
            scores = iso.decision_function(X_scaled)
            anom_mask = preds == -1
            anom_count = int(anom_mask.sum())
            anom_positions = np.where(anom_mask)[0]
            # Sort most anomalous first (lowest decision function score)
            anom_positions = anom_positions[np.argsort(scores[anom_positions])]
            top_pos = anom_positions[:10]

            sample_indices = [int(mv_df.index[p]) for p in top_pos]
            sample_rows = [
                {
                    "row_index": int(mv_df.index[p]),
                    "anomaly_score": safe_float(scores[p], 4),
                    "values": {col: safe_float(mv_df.iloc[p][col]) for col in mv_cols[:6]},
                }
                for p in top_pos
            ]

            multivariate = {
                "performed": True,
                "reason": None,
                "method": "IsolationForest",
                "n_analyzed": int(n_mv),
                "outlier_count": anom_count,
                "outlier_pct": round((anom_count / n_mv) * 100.0, 2),
                "columns_used": mv_cols,
                "sample_indices": sample_indices,
                "sample_rows": sample_rows,
            }

    total_univariate_flags = int(sum(u["iqr_count"] for u in univariate))
    return {
        "univariate": univariate,
        "multivariate": multivariate,
        "total_univariate_flags": total_univariate_flags,
    }


def compute_distributions(df: pd.DataFrame, col_meta_list: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Compute normality tests, skewness labels, boxplot stats, and histograms."""
    num_cols = [
        c
        for c in get_numeric_columns(col_meta_list, include_identifiers=False)
        if c in df.columns
    ]
    out: list[dict[str, Any]] = []

    for col in num_cols:
        s = pd.to_numeric(df[col], errors="coerce").dropna().astype(float)
        s = s[np.isfinite(s)]
        n = len(s)
        if n < 8 or s.nunique() < 2:
            continue

        vals = s.values
        q1 = float(np.percentile(vals, 25))
        median = float(np.percentile(vals, 50))
        q3 = float(np.percentile(vals, 75))
        iqr = q3 - q1
        mean_val = float(np.mean(vals))
        std_val = float(np.std(vals, ddof=1))
        if std_val == 0 or not math.isfinite(std_val):
            continue
        skew_raw = float(s.skew())
        skew_val = skew_raw if math.isfinite(skew_raw) else 0.0
        kurt_raw = float(s.kurt()) if n >= 4 else 0.0
        kurt_val = kurt_raw if math.isfinite(kurt_raw) else 0.0

        lower_fence = q1 - 1.5 * iqr
        upper_fence = q3 + 1.5 * iqr
        non_outliers = vals[(vals >= lower_fence) & (vals <= upper_fence)]
        outliers = vals[(vals < lower_fence) | (vals > upper_fence)]
        min_whisker = float(np.min(non_outliers)) if len(non_outliers) > 0 else float(np.min(vals))
        max_whisker = float(np.max(non_outliers)) if len(non_outliers) > 0 else float(np.max(vals))

        # Normality test
        if n <= 5000:
            test_name = "shapiro_wilk"
            try:
                stat_v, p_v = stats.shapiro(vals)
            except Exception:
                stat_v, p_v = float("nan"), float("nan")
        else:
            test_name = "dagostino_pearson"
            try:
                stat_v, p_v = stats.normaltest(vals)
            except Exception:
                stat_v, p_v = float("nan"), float("nan")

        p_safe = safe_float(p_v, 6)
        stat_safe = safe_float(stat_v, 4)
        is_normal = bool(p_safe is not None and p_safe >= 0.05)

        sample_out = []
        if len(outliers) > 0:
            order = np.argsort(np.abs(outliers - median))[::-1]
            sample_out = [safe_float(outliers[k]) for k in order[:25]]

        out.append(
            {
                "column": col,
                "n": int(n),
                "normality_test": {
                    "name": test_name,
                    "statistic": stat_safe,
                    "p_value": p_safe,
                    "is_normal": is_normal,
                },
                "skewness": safe_float(skew_val, 4),
                "skewness_label": _skew_label(skew_val),
                "kurtosis": safe_float(kurt_val, 4),
                "boxplot": {
                    "min": safe_float(np.min(vals)),
                    "min_whisker": safe_float(min_whisker),
                    "q1": safe_float(q1),
                    "median": safe_float(median),
                    "q3": safe_float(q3),
                    "max_whisker": safe_float(max_whisker),
                    "max": safe_float(np.max(vals)),
                    "mean": safe_float(mean_val),
                    "iqr": safe_float(iqr),
                    "outlier_count": int(len(outliers)),
                    "sample_outliers": sample_out,
                },
                "histogram": compute_histogram(s, max_bins=20),
            }
        )

    return out


def _pick_granularity(dt_series: pd.Series) -> tuple[str, pd.Series]:
    """Auto-pick time-series granularity (day/week/month/quarter/year) yielding clean periods."""
    span_days = int((dt_series.max() - dt_series.min()).days)
    if span_days <= 45:
        return "day", dt_series.dt.to_period("D").dt.to_timestamp()
    if span_days <= 180:
        return "week", dt_series.dt.to_period("W").dt.start_time
    if span_days <= 1100:
        return "month", dt_series.dt.to_period("M").dt.to_timestamp()
    if span_days <= 2500:
        return "quarter", dt_series.dt.to_period("Q").dt.to_timestamp()
    return "year", dt_series.dt.to_period("Y").dt.to_timestamp()


def _format_period(ts: pd.Timestamp, granularity: str) -> str:
    if granularity == "day":
        return ts.strftime("%Y-%m-%d")
    if granularity == "week":
        return ts.strftime("%Y-%m-%d")
    if granularity == "month":
        return ts.strftime("%Y-%m")
    if granularity == "quarter":
        q = ((ts.month - 1) // 3) + 1
        return f"{ts.year}-Q{q}"
    return ts.strftime("%Y")


def _default_agg_for_col(col_name: str) -> str:
    return "mean" if _RATE_NAME_RE.search(col_name) else "sum"


def compute_trends(df: pd.DataFrame, col_meta_list: list[dict[str, Any]]) -> dict[str, Any]:
    """Compute time-series trends only when a valid datetime column exists."""
    dt_cols = [c for c in get_datetime_columns(col_meta_list) if c in df.columns]
    num_cols = [
        c
        for c in get_numeric_columns(col_meta_list, include_identifiers=False)
        if c in df.columns and pd.to_numeric(df[c], errors="coerce").dropna().nunique() > 1
    ]

    if not dt_cols or not num_cols:
        return {
            "has_time_series": False,
            "date_column": None,
            "granularity": None,
            "series": [],
        }

    # Pick datetime column with best coverage and span
    best_dt_col = max(dt_cols, key=lambda c: int(pd.to_datetime(df[c], errors="coerce").notna().sum()))
    dt_parsed = pd.to_datetime(df[best_dt_col], errors="coerce")
    valid_mask = dt_parsed.notna()
    if int(valid_mask.sum()) < 4 or dt_parsed[valid_mask].nunique() < 4:
        return {
            "has_time_series": False,
            "date_column": best_dt_col,
            "granularity": None,
            "series": [],
        }

    granularity, period_col = _pick_granularity(dt_parsed[valid_mask])
    # Fallback to finer granularity if too few periods were produced
    if period_col.nunique() < 4 and granularity != "day":
        granularity = "day"
        period_col = dt_parsed[valid_mask].dt.to_period("D").dt.to_timestamp()

    work = df.loc[valid_mask].copy()
    work["_period"] = period_col.values

    series_results: list[dict[str, Any]] = []
    for col in num_cols[:6]:
        agg_fn = _default_agg_for_col(col)
        work[col] = pd.to_numeric(work[col], errors="coerce")
        grouped = (
            work.groupby("_period", as_index=False)[col]
            .agg(agg_fn)
            .dropna(subset=[col])
            .sort_values("_period")
        )
        n_pts = len(grouped)
        if n_pts < 4:
            continue

        y = grouped[col].values.astype(float)
        if not np.isfinite(y).all():
            valid_y = np.isfinite(y)
            grouped = grouped.loc[valid_y].reset_index(drop=True)
            y = grouped[col].values.astype(float)
            n_pts = len(grouped)
        if n_pts < 4 or np.std(y) == 0:
            continue
        x = np.arange(n_pts, dtype=float)
        try:
            lin = stats.linregress(x, y)
        except (ValueError, FloatingPointError):
            continue
        slope = safe_float(lin.slope, 4)
        intercept = safe_float(lin.intercept, 4)
        r_val = safe_float(lin.rvalue, 4)
        r_sq = safe_float((lin.rvalue ** 2) if not np.isnan(lin.rvalue) else None, 4)
        p_val = safe_float(lin.pvalue, 6)
        is_sig = bool(p_val is not None and p_val < 0.05 and n_pts >= 4)

        if not is_sig:
            direction = "flat"
        elif (slope or 0.0) > 0:
            direction = "increasing"
        elif (slope or 0.0) < 0:
            direction = "decreasing"
        else:
            direction = "flat"

        # Moving average (window 3 if short, 5 if longer)
        ma_window = 3 if n_pts < 16 else 5
        ma_series = pd.Series(y).rolling(window=ma_window, min_periods=1).mean().values

        # Spike detection (|z| > 2 relative to detrended residuals if significant, else series std)
        if n_pts >= 5 and np.std(y, ddof=1) > 0:
            trend_line = lin.slope * x + lin.intercept
            residuals = y - trend_line
            res_std = float(np.std(residuals, ddof=1))
            if res_std > 0:
                z_scores = (residuals - float(np.mean(residuals))) / res_std
            else:
                z_scores = np.zeros(n_pts)
        else:
            z_scores = np.zeros(n_pts)

        # Overall period change
        first_val = float(y[0])
        last_val = float(y[-1])
        total_change_pct = (
            safe_float(((last_val - first_val) / abs(first_val)) * 100.0, 2)
            if first_val != 0
            else None
        )

        # Build points (cap at 120 points to keep payload compact)
        step = max(1, math.ceil(n_pts / 120))
        points: list[dict[str, Any]] = []
        spikes: list[dict[str, Any]] = []
        for idx in range(n_pts):
            label = _format_period(grouped["_period"].iloc[idx], granularity)
            pct_chg = None
            if idx > 0 and y[idx - 1] != 0:
                pct_chg = safe_float(((y[idx] - y[idx - 1]) / abs(y[idx - 1])) * 100.0, 2)
            is_spike = bool(abs(z_scores[idx]) > 2.0)
            pt = {
                "period": label,
                "value": safe_float(y[idx]),
                "moving_avg": safe_float(ma_series[idx]),
                "pct_change": pct_chg,
                "z_score": safe_float(z_scores[idx], 3),
                "is_spike": is_spike,
            }
            if is_spike:
                spikes.append(pt)
            if idx % step == 0 or idx == n_pts - 1 or is_spike:
                points.append(pt)

        series_results.append(
            {
                "column": col,
                "aggregation": agg_fn,
                "periods": int(n_pts),
                "slope": slope,
                "intercept": intercept,
                "r": r_val,
                "r_squared": r_sq,
                "p_value": p_val,
                "is_significant": is_sig,
                "direction": direction,
                "start_value": safe_float(first_val),
                "end_value": safe_float(last_val),
                "total_change_pct": total_change_pct,
                "moving_avg_window": ma_window,
                "spike_count": len(spikes),
                "spikes": spikes[:8],
                "points": points,
            }
        )

    return {
        "has_time_series": len(series_results) > 0,
        "date_column": best_dt_col,
        "granularity": granularity if series_results else None,
        "series": series_results,
    }


def compute_group_comparisons(df: pd.DataFrame, col_meta_list: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Compare numeric metrics across categorical groups using ANOVA or Kruskal-Wallis."""
    cat_cols = [
        c
        for c in get_categorical_columns(col_meta_list)
        if c in df.columns and 2 <= int(df[c].dropna().nunique()) <= 15
    ]
    num_cols = [
        c
        for c in get_numeric_columns(col_meta_list, include_identifiers=False)
        if c in df.columns and pd.to_numeric(df[c], errors="coerce").dropna().nunique() > 1
    ]

    if not cat_cols or not num_cols:
        return []

    results: list[dict[str, Any]] = []
    for cat_col in cat_cols[:5]:
        for num_col in num_cols[:5]:
            sub = df[[cat_col, num_col]].copy()
            sub[num_col] = pd.to_numeric(sub[num_col], errors="coerce")
            sub = sub.dropna(subset=[cat_col, num_col])
            if len(sub) < 10:
                continue

            sub[cat_col] = sub[cat_col].astype(str)
            # Keep top 8 groups with at least 2 observations each
            vc = sub[cat_col].value_counts()
            valid_groups = [g for g, cnt in vc.items() if cnt >= 2][:8]
            if len(valid_groups) < 2:
                continue

            sub = sub[sub[cat_col].isin(valid_groups)]
            sub = sub[np.isfinite(sub[num_col].astype(float))]
            if len(sub) < 4 or sub[num_col].nunique() < 2:
                continue
            arrays = [sub.loc[sub[cat_col] == g, num_col].values.astype(float) for g in valid_groups]
            arrays = [a for a in arrays if len(a) >= 2]
            if len(arrays) < 2 or np.std(np.concatenate(arrays)) == 0:
                continue
            valid_groups = [g for g in valid_groups if len(sub.loc[sub[cat_col] == g, num_col]) >= 2]

            # Decide ANOVA vs Kruskal-Wallis (use Kruskal if strongly skewed or small groups)
            use_kruskal = False
            for arr in arrays:
                if len(arr) < 15 or np.std(arr) == 0:
                    use_kruskal = True
                    break
                if len(arr) >= 8 and abs(float(stats.skew(arr))) > 1.2:
                    use_kruskal = True
                    break

            test_used = "kruskal_wallis" if use_kruskal else "anova"
            try:
                if use_kruskal:
                    stat_v, p_v = stats.kruskal(*arrays)
                else:
                    stat_v, p_v = stats.f_oneway(*arrays)
            except Exception:
                continue

            stat_safe = safe_float(stat_v, 4)
            p_safe = safe_float(p_v, 6)
            is_sig = bool(p_safe is not None and p_safe < 0.05)

            # Effect size: eta-squared for ANOVA, epsilon-squared for Kruskal-Wallis
            total_n = len(sub)
            k = len(valid_groups)
            effect_size = None
            if test_used == "anova":
                grand_mean = float(sub[num_col].mean())
                ss_between = sum(len(a) * ((float(np.mean(a)) - grand_mean) ** 2) for a in arrays)
                ss_total = float(((sub[num_col] - grand_mean) ** 2).sum())
                if ss_total > 0:
                    effect_size = safe_float(ss_between / ss_total, 4)
            else:
                if stat_safe is not None and total_n > k:
                    eps = max(0.0, (stat_safe - k + 1) / (total_n - k))
                    effect_size = safe_float(eps, 4)

            groups_summary: list[dict[str, Any]] = []
            for g, arr in zip(valid_groups, arrays):
                groups_summary.append(
                    {
                        "group": g,
                        "count": int(len(arr)),
                        "sum": safe_float(np.sum(arr)),
                        "mean": safe_float(np.mean(arr)),
                        "median": safe_float(np.median(arr)),
                        "std": safe_float(np.std(arr, ddof=1)) if len(arr) > 1 else 0.0,
                        "min": safe_float(np.min(arr)),
                        "max": safe_float(np.max(arr)),
                    }
                )
            groups_summary.sort(key=lambda item: item["mean"] or 0.0, reverse=True)

            results.append(
                {
                    "category_column": cat_col,
                    "metric_column": num_col,
                    "test_used": test_used,
                    "statistic": stat_safe,
                    "p_value": p_safe,
                    "effect_size": effect_size,
                    "is_significant": is_sig,
                    "total_n": int(total_n),
                    "group_count": len(groups_summary),
                    "top_group": groups_summary[0]["group"],
                    "bottom_group": groups_summary[-1]["group"],
                    "groups": groups_summary,
                }
            )

    # Sort significant comparisons first, then by effect size descending
    results.sort(
        key=lambda item: (
            1 if item["is_significant"] else 0,
            item["effect_size"] or 0.0,
        ),
        reverse=True,
    )
    return results[:12]
