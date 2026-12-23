from __future__ import annotations

import re
from typing import Any

import numpy as np
import pandas as pd
from scipy import stats

from .advanced import compute_trends
from .config import safe_float
from .excel_loader import get_categorical_columns, get_datetime_columns, get_numeric_columns

_STOPWORDS = {
    "the", "and", "for", "with", "that", "this", "from", "what", "which", "when", "where",
    "how", "why", "who", "are", "is", "was", "were", "can", "you", "show", "tell", "give",
    "about", "into", "over", "under", "between", "across", "more", "less", "than", "has",
    "have", "does", "did", "data", "dataset", "table", "excel", "sheet", "column", "columns",
}


def _tokenize(text: str) -> set[str]:
    return {t for t in re.findall(r"[a-z0-9]+", text.lower()) if len(t) >= 2 and t not in _STOPWORDS}


def _match_columns(question: str, all_cols: list[str], explicit_cols: list[str] | None) -> list[str]:
    if explicit_cols:
        matched = [c for c in explicit_cols if c in all_cols]
        if matched:
            return matched

    q_lower = question.lower()
    q_tokens = _tokenize(question)

    scored: list[tuple[int, str]] = []
    for col in all_cols:
        c_lower = col.lower()
        c_norm = re.sub(r"[_\-]+", " ", c_lower).strip()
        c_tokens = _tokenize(c_norm)
        score = 0
        if c_lower in q_lower or c_norm in q_lower:
            score += 10
        overlap = q_tokens & c_tokens
        score += len(overlap) * 4
        # Partial substring token match (e.g. "rev" vs "revenue", "sales" vs "total_sales")
        for qt in q_tokens:
            for ct in c_tokens:
                if qt != ct and len(qt) >= 4 and len(ct) >= 4 and (qt in ct or ct in qt):
                    score += 2
        if score > 0:
            scored.append((score, col))

    scored.sort(key=lambda item: item[0], reverse=True)
    return [c for _, c in scored[:6]]


def build_query_slice(
    df: pd.DataFrame,
    meta: dict[str, Any],
    question: str,
    columns: list[str] | None = None,
) -> dict[str, Any]:
    """
    Deterministic pandas query helper returning compact, Python-verified numbers
    so Gemini AI never hallucinates figures when answering user questions.
    """
    col_meta = meta.get("columns", [])
    all_cols = [c for c in df.columns]
    num_cols = [c for c in get_numeric_columns(col_meta, include_identifiers=False) if c in df.columns]
    cat_cols = [c for c in get_categorical_columns(col_meta) if c in df.columns]
    dt_cols = [c for c in get_datetime_columns(col_meta) if c in df.columns]

    matched = _match_columns(question, all_cols, columns)
    q_lower = question.lower()

    wants_corr = bool(re.search(r"correlat|relationship|depend|driver|factor|impact|associat|linked", q_lower))
    wants_anom = bool(re.search(r"outlier|anomal|spike|unusual|weird|extreme|error|missing|null|duplicate|quality", q_lower))
    wants_trend = bool(re.search(r"trend|growth|time|month|year|quarter|week|daily|change|forecast|decline|increase|decrease|over time", q_lower))
    wants_group = bool(re.search(r"top|best|worst|highest|lowest|group|category|segment|region|compare|most|least|by ", q_lower))

    target_num = [c for c in matched if c in num_cols] or num_cols[:4]
    target_cat = [c for c in matched if c in cat_cols] or cat_cols[:2]

    # 1. Relevant column stats (Python-verified)
    relevant_stats: dict[str, Any] = {}
    for col in target_num[:5]:
        s = pd.to_numeric(df[col], errors="coerce").dropna().astype(float)
        if len(s) == 0:
            continue
        q1, q3 = float(np.percentile(s, 25)), float(np.percentile(s, 75))
        relevant_stats[col] = {
            "count": int(len(s)),
            "missing": int(df[col].isna().sum()),
            "sum": safe_float(s.sum()),
            "mean": safe_float(s.mean()),
            "median": safe_float(s.median()),
            "std": safe_float(s.std(ddof=1)) if len(s) > 1 else 0.0,
            "min": safe_float(s.min()),
            "max": safe_float(s.max()),
            "q1": safe_float(q1),
            "q3": safe_float(q3),
        }

    for col in target_cat[:3]:
        vc = df[col].dropna().astype(str).value_counts().head(5)
        relevant_stats[col] = {
            "count": int(df[col].notna().sum()),
            "missing": int(df[col].isna().sum()),
            "unique_count": int(df[col].nunique(dropna=True)),
            "top_values": [
                {"value": str(k), "count": int(v)} for k, v in vc.items()
            ],
        }

    # 2. Top groups (always useful if categorical + numeric exist, prioritized when matched or asked)
    top_groups: list[dict[str, Any]] = []
    if target_cat and target_num and (wants_group or any(c in matched for c in cat_cols) or len(target_cat) > 0):
        for cat in target_cat[:2]:
            for num in target_num[:2]:
                sub = df[[cat, num]].copy()
                sub[num] = pd.to_numeric(sub[num], errors="coerce")
                sub = sub.dropna(subset=[cat, num])
                if len(sub) == 0:
                    continue
                sub[cat] = sub[cat].astype(str)
                grp = (
                    sub.groupby(cat)[num]
                    .agg(["count", "sum", "mean", "median"])
                    .sort_values("sum", ascending=False)
                )
                top_groups.append(
                    {
                        "category": cat,
                        "metric": num,
                        "groups": [
                            {
                                "group": str(g),
                                "count": int(r["count"]),
                                "sum": safe_float(r["sum"]),
                                "mean": safe_float(r["mean"]),
                                "median": safe_float(r["median"]),
                            }
                            for g, r in grp.head(5).iterrows()
                        ],
                    }
                )

    # 3. Correlations
    correlations: list[dict[str, Any]] = []
    corr_pool = list(dict.fromkeys((target_num + num_cols)))[:8]
    if len(corr_pool) >= 2 and (wants_corr or len(matched) >= 2 or len(corr_pool) >= 2):
        num_df = df[corr_pool].apply(pd.to_numeric, errors="coerce")
        for i in range(len(corr_pool)):
            for j in range(i + 1, len(corr_pool)):
                a, b = corr_pool[i], corr_pool[j]
                pair = num_df[[a, b]].dropna()
                if len(pair) < 10 or pair[a].nunique() < 2 or pair[b].nunique() < 2:
                    continue
                pr, pp = stats.pearsonr(pair[a].values, pair[b].values)
                pr_f = safe_float(pr, 4)
                pp_f = safe_float(pp, 6)
                if pr_f is not None and pp_f is not None and (wants_corr or (abs(pr_f) >= 0.4 and pp_f < 0.05)):
                    correlations.append(
                        {
                            "col_a": a,
                            "col_b": b,
                            "pearson_r": pr_f,
                            "p_value": pp_f,
                            "n": int(len(pair)),
                            "significant": bool(pp_f < 0.05 and abs(pr_f) >= 0.4),
                        }
                    )
        correlations.sort(key=lambda item: abs(item["pearson_r"] or 0.0), reverse=True)
        correlations = correlations[:6]

    # 4. Anomalies (IQR outliers + missingness)
    anomalies: list[dict[str, Any]] = []
    if wants_anom or target_num:
        for col in target_num[:4]:
            s = pd.to_numeric(df[col], errors="coerce").dropna().astype(float)
            if len(s) < 5 or s.nunique() < 2:
                continue
            q1, q3 = float(np.percentile(s, 25)), float(np.percentile(s, 75))
            iqr = q3 - q1
            if iqr <= 0:
                continue
            lf, uf = q1 - 1.5 * iqr, q3 + 1.5 * iqr
            out_vals = s[(s < lf) | (s > uf)]
            if len(out_vals) > 0:
                anomalies.append(
                    {
                        "column": col,
                        "iqr_outlier_count": int(len(out_vals)),
                        "iqr_outlier_pct": round((len(out_vals) / len(s)) * 100.0, 2),
                        "lower_fence": safe_float(lf),
                        "upper_fence": safe_float(uf),
                        "extreme_values": [safe_float(v) for v in out_vals.head(5).values],
                    }
                )

    # 5. Time trends
    time_trends: dict[str, Any] = {"has_time_series": False, "series": []}
    if dt_cols and target_num and (wants_trend or dt_cols):
        trend_res = compute_trends(df, col_meta)
        if trend_res.get("has_time_series"):
            compact_series = [
                {
                    "column": s["column"],
                    "aggregation": s["aggregation"],
                    "periods": s["periods"],
                    "slope": s["slope"],
                    "r_squared": s["r_squared"],
                    "p_value": s["p_value"],
                    "is_significant": s["is_significant"],
                    "direction": s["direction"],
                    "start_value": s["start_value"],
                    "end_value": s["end_value"],
                    "total_change_pct": s["total_change_pct"],
                    "spike_count": s["spike_count"],
                }
                for s in trend_res["series"][:4]
            ]
            time_trends = {
                "has_time_series": True,
                "date_column": trend_res["date_column"],
                "granularity": trend_res["granularity"],
                "series": compact_series,
            }

    # Build concise grounded summary text
    parts = [
        f"Dataset: {len(df):,} rows × {len(df.columns)} columns.",
    ]
    if matched:
        parts.append(f"Matched columns: {', '.join(matched)}.")
    for col, st in list(relevant_stats.items())[:3]:
        if "mean" in st:
            parts.append(
                f"{col}: mean={st['mean']}, median={st['median']}, min={st['min']}, max={st['max']}, sum={st['sum']} (n={st['count']}, missing={st['missing']})."
            )
    if top_groups:
        tg = top_groups[0]
        if tg["groups"]:
            top = tg["groups"][0]
            parts.append(
                f"Top {tg['category']} by {tg['metric']} sum: '{top['group']}' (sum={top['sum']}, mean={top['mean']}, n={top['count']})."
            )
    if correlations:
        cp = correlations[0]
        parts.append(
            f"Strongest correlation: {cp['col_a']} & {cp['col_b']} (r={cp['pearson_r']}, p={cp['p_value']}, n={cp['n']})."
        )
    if anomalies:
        an = anomalies[0]
        parts.append(
            f"Outliers in {an['column']}: {an['iqr_outlier_count']} ({an['iqr_outlier_pct']}%) outside [{an['lower_fence']}, {an['upper_fence']}]."
        )
    if time_trends.get("has_time_series") and time_trends["series"]:
        ts = time_trends["series"][0]
        parts.append(
            f"Trend ({time_trends['granularity']}): {ts['column']} is {ts['direction']} (slope={ts['slope']}, R²={ts['r_squared']}, p={ts['p_value']})."
        )

    return {
        "summary_text": " ".join(parts),
        "relevant_stats": relevant_stats,
        "top_groups": top_groups,
        "correlations": correlations,
        "anomalies": anomalies,
        "time_trends": time_trends,
    }
