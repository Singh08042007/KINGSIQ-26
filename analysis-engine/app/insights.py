from __future__ import annotations

from typing import Any


def generate_insights(
    overview: dict[str, Any],
    quality: dict[str, Any],
    correlations: dict[str, Any],
    outliers: dict[str, Any],
    distributions: list[dict[str, Any]],
    trends: dict[str, Any],
    group_comparisons: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """
    Generate strictly evidence-backed insights.
    Every insight cites an exact computed metric, value, p_value (when statistical), and sample_size.
    """
    insights: list[dict[str, Any]] = []
    idx = 1

    def _add(
        category: str,
        severity: str,
        title: str,
        description: str,
        metric: str,
        value: Any,
        p_value: float | None,
        sample_size: int | None,
    ) -> None:
        nonlocal idx
        insights.append(
            {
                "id": f"ins_{idx}",
                "category": category,
                "severity": severity,
                "title": title,
                "description": description,
                "evidence": {
                    "metric": metric,
                    "value": value,
                    "p_value": p_value,
                    "sample_size": sample_size,
                },
            }
        )
        idx += 1

    rows = int(overview.get("rows", 0))

    # 1. Data quality insights
    q_score = int(quality.get("score", 100))
    if q_score < 75:
        _add(
            category="quality",
            severity="high" if q_score < 55 else "medium",
            title=f"Data quality needs attention ({q_score}/100)",
            description=(
                f"Overall quality score is {q_score}/100 ({quality.get('grade')}), with "
                f"{quality.get('missing_pct', 0):.1f}% missing cells, "
                f"{quality.get('duplicate_rows', 0)} duplicate row(s), and "
                f"{quality.get('invalid_cells', 0)} invalid/mixed-type cell(s)."
            ),
            metric="quality_score",
            value=q_score,
            p_value=None,
            sample_size=rows,
        )
    elif q_score >= 90:
        _add(
            category="quality",
            severity="info",
            title=f"High data integrity ({q_score}/100)",
            description=(
                f"Dataset achieved a quality score of {q_score}/100 with "
                f"{quality.get('missing_pct', 0):.2f}% missing cells and "
                f"{quality.get('duplicate_rows', 0)} duplicate row(s)."
            ),
            metric="quality_score",
            value=q_score,
            p_value=None,
            sample_size=rows,
        )

    if quality.get("duplicate_rows", 0) > 0:
        _add(
            category="quality",
            severity="medium" if quality.get("duplicate_pct", 0) >= 2 else "low",
            title=f"{quality['duplicate_rows']:,} duplicate row(s) detected",
            description=(
                f"Exact duplicate rows account for {quality.get('duplicate_pct', 0):.2f}% "
                f"of the dataset and may skew sums or frequency counts."
            ),
            metric="duplicate_rows",
            value=quality["duplicate_rows"],
            p_value=None,
            sample_size=rows,
        )

    # 2. Significant correlation insights (already filtered n>=10, p<0.05, |r|>=0.40)
    for pair in correlations.get("significant_pairs", [])[:5]:
        r_val = pair["primary_r"]
        p_val = pair["primary_p"]
        n = pair["n"]
        method = pair["method"].capitalize()
        strength = pair["strength"].replace("_", " ")
        direction = pair["direction"]
        _add(
            category="correlation",
            severity="high" if abs(r_val) >= 0.75 else "medium",
            title=f"{strength.capitalize()} {direction} correlation: {pair['col_a']} & {pair['col_b']}",
            description=(
                f"{method} correlation r = {r_val:.3f} (p = {p_val:.4g}, n = {n:,}) indicates a "
                f"statistically significant {direction} relationship between '{pair['col_a']}' and '{pair['col_b']}'."
            ),
            metric=f"{pair['method']}_r",
            value=r_val,
            p_value=p_val,
            sample_size=n,
        )

    # 3. Significant time-series trend insights
    if trends.get("has_time_series"):
        gran = trends.get("granularity")
        for s in trends.get("series", []):
            if s.get("is_significant"):
                chg = s.get("total_change_pct")
                chg_txt = f" ({chg:+.1f}% from first to last {gran})" if chg is not None else ""
                _add(
                    category="trend",
                    severity="high" if (s.get("r_squared") or 0) >= 0.6 else "medium",
                    title=f"Significant {s['direction']} trend in {s['column']}",
                    description=(
                        f"Over {s['periods']} {gran}(s), '{s['column']}' ({s['aggregation']}) shows an OLS slope of "
                        f"{s['slope']:.3f} per {gran} with R² = {s['r_squared']:.3f} (p = {s['p_value']:.4g}){chg_txt}."
                    ),
                    metric="ols_r_squared",
                    value=s["r_squared"],
                    p_value=s["p_value"],
                    sample_size=s["periods"],
                )
            if s.get("spike_count", 0) > 0:
                top_spike = s["spikes"][0]
                _add(
                    category="outlier",
                    severity="medium",
                    title=f"{s['spike_count']} anomalous period(s) in {s['column']}",
                    description=(
                        f"Period {top_spike['period']} recorded {s['column']} = {top_spike['value']} "
                        f"(z = {top_spike['z_score']:+.2f}, |z| > 2 threshold)."
                    ),
                    metric="residual_z_score",
                    value=top_spike["z_score"],
                    p_value=None,
                    sample_size=s["periods"],
                )

    # 4. Significant group comparison insights
    for gc in group_comparisons[:4]:
        if gc.get("is_significant"):
            test_label = "One-way ANOVA" if gc["test_used"] == "anova" else "Kruskal-Wallis"
            top_g = gc["groups"][0]
            bot_g = gc["groups"][-1]
            _add(
                category="group_comparison",
                severity="medium",
                title=f"{gc['metric_column']} differs significantly by {gc['category_column']}",
                description=(
                    f"{test_label} found a significant difference across {gc['group_count']} groups "
                    f"(p = {gc['p_value']:.4g}, effect size = {gc['effect_size']}). "
                    f"Highest mean: '{top_g['group']}' ({top_g['mean']}); lowest: '{bot_g['group']}' ({bot_g['mean']})."
                ),
                metric="effect_size",
                value=gc["effect_size"],
                p_value=gc["p_value"],
                sample_size=gc["total_n"],
            )

    # 5. Outlier insights (univariate + multivariate)
    for uni in outliers.get("univariate", [])[:2]:
        if uni["iqr_count"] > 0 and uni["iqr_pct"] >= 1.0:
            _add(
                category="outlier",
                severity="medium" if uni["iqr_pct"] >= 5.0 else "low",
                title=f"{uni['iqr_count']:,} IQR outlier(s) in {uni['column']}",
                description=(
                    f"{uni['iqr_pct']:.2f}% of values in '{uni['column']}' fall outside the 1.5×IQR fence "
                    f"[{uni['lower_fence']}, {uni['upper_fence']}]. MAD modified Z-score flagged {uni['mad_count']:,}."
                ),
                metric="iqr_outlier_pct",
                value=uni["iqr_pct"],
                p_value=None,
                sample_size=uni["n"],
            )

    mv = outliers.get("multivariate", {})
    if mv.get("performed") and mv.get("outlier_count", 0) > 0:
        _add(
            category="outlier",
            severity="medium" if mv.get("outlier_pct", 0) >= 5.0 else "low",
            title=f"{mv['outlier_count']:,} multivariate anomalies detected",
            description=(
                f"IsolationForest across {len(mv['columns_used'])} numeric columns flagged "
                f"{mv['outlier_pct']:.2f}% of {mv['n_analyzed']:,} complete rows as unusual combinations."
            ),
            metric="isolation_forest_outlier_pct",
            value=mv["outlier_pct"],
            p_value=None,
            sample_size=mv["n_analyzed"],
        )

    # 6. Distribution skewness insight
    for dist in distributions[:3]:
        skew = dist.get("skewness")
        if skew is not None and abs(skew) >= 1.0:
            _add(
                category="distribution",
                severity="low",
                title=f"'{dist['column']}' is heavily skewed ({skew:+.2f})",
                description=(
                    f"Distribution is {dist['skewness_label'].replace('_', ' ')} "
                    f"(mean = {dist['boxplot']['mean']}, median = {dist['boxplot']['median']}). "
                    f"Median is more representative than mean for typical values."
                ),
                metric="skewness",
                value=skew,
                p_value=dist["normality_test"]["p_value"],
                sample_size=dist["n"],
            )

    # Guarantee at least one grounded summary insight
    if not insights:
        _add(
            category="summary",
            severity="info",
            title="Dataset profiled successfully",
            description=(
                f"Analyzed {rows:,} rows and {overview.get('cols', 0)} columns. "
                f"No statistically significant correlations, trends, or major anomalies met strict thresholds."
            ),
            metric="row_count",
            value=rows,
            p_value=None,
            sample_size=rows,
        )

    return insights[:18]
