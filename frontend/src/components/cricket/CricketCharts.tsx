import React from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useTheme } from '../../context/ThemeContext';
import type {
  MatchAnalyticsData,
  PhaseHeatmapCell,
  PredictionHistoryPoint,
  RadarPoint,
} from '../../types/cricket';

const ROLE_COLORS = (t: ReturnType<typeof useTheme>['chartTokens']): Record<string, string> => ({
  Batter: t.crimson,
  'Wicket-Keeper': t.info,
  'All-Rounder': t.warn,
  Bowler: t.win,
});

function useTooltipStyle() {
  const { chartTokens } = useTheme();
  return {
    contentStyle: {
      backgroundColor: chartTokens.tooltipBg,
      borderColor: chartTokens.tooltipBorder,
      borderRadius: 8,
      fontSize: 12,
      color: chartTokens.textPrimary,
      boxShadow: 'var(--shadow-elevated)',
    },
    itemStyle: { color: chartTokens.textPrimary, fontFamily: 'var(--font-mono)' },
    labelStyle: { color: chartTokens.textSecondary, fontWeight: 600, marginBottom: 4 },
  };
}

/* 1. Radial Arc Rating / Probability Gauge */
export const RatingGauge: React.FC<{
  value: number | null | undefined;
  label?: string;
  size?: number;
  strokeWidth?: number;
  color?: string;
  suffix?: string;
}> = ({ value, label, size = 128, strokeWidth = 10, color, suffix = '' }) => {
  const { chartTokens } = useTheme();
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const arcFraction = 0.75; // 270 deg sweep
  const arcLen = circumference * arcFraction;
  const numeric = value !== null && value !== undefined && Number.isFinite(Number(value));
  const clamped = numeric ? Math.max(0, Math.min(100, Number(value))) : 0;
  const dashOffset = arcLen - (clamped / 100) * arcLen;

  const activeColor =
    color ||
    (!numeric
      ? chartTokens.axis
      : clamped >= 75
        ? chartTokens.win
        : clamped >= 50
          ? chartTokens.warn
          : chartTokens.crimson);

  return (
    <div className="relative inline-flex flex-col items-center justify-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-[225deg]">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={chartTokens.grid}
          strokeWidth={strokeWidth}
          strokeDasharray={`${arcLen} ${circumference}`}
          strokeLinecap="round"
        />
        {numeric && (
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={activeColor}
            strokeWidth={strokeWidth}
            strokeDasharray={`${arcLen} ${circumference}`}
            strokeDashoffset={dashOffset}
            strokeLinecap="round"
            style={{ transition: 'stroke-dashoffset 280ms ease' }}
          />
        )}
      </svg>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center pt-1 text-center">
        <span className="font-display text-[32px] font-bold leading-none tabular-nums text-ink">
          {numeric ? `${clamped.toFixed(clamped % 1 === 0 ? 0 : 1)}${suffix}` : '—'}
        </span>
        {label && (
          <span className="mt-1 text-[11px] font-medium text-ink-muted">{label}</span>
        )}
      </div>
    </div>
  );
};

/* 2. Squad Role Breakdown Donut */
export const RoleBreakdownChart: React.FC<{
  roleCounts: Record<string, number>;
  height?: number;
  showLegend?: boolean;
}> = ({ roleCounts, height = 200, showLegend = false }) => {
  const { chartTokens } = useTheme();
  const tooltip = useTooltipStyle();
  const colors = ROLE_COLORS(chartTokens);
  const data = Object.entries(roleCounts)
    .filter(([, count]) => count > 0)
    .map(([role, value]) => ({ name: role, value }));
  const total = data.reduce((sum, d) => sum + d.value, 0);

  if (data.length === 0) {
    return (
      <div className="flex h-[200px] items-center justify-center text-xs text-ink-muted">
        No squad roles recorded yet
      </div>
    );
  }

  return (
    <div className="relative w-full" style={{ height }}>
      <ResponsiveContainer width="100%" height={height} minWidth={180}>
        <PieChart>
          <Pie
            data={data}
            dataKey="value"
            nameKey="name"
            innerRadius={56}
            outerRadius={80}
            paddingAngle={3}
            stroke="none"
            isAnimationActive={false}
          >
            {data.map((entry) => (
              <Cell key={entry.name} fill={colors[entry.name] || chartTokens.silver} />
            ))}
          </Pie>
          <Tooltip {...tooltip} />
          {showLegend && (
            <Legend
              iconType="circle"
              iconSize={8}
              wrapperStyle={{ fontSize: 12, color: chartTokens.textSecondary }}
            />
          )}
        </PieChart>
      </ResponsiveContainer>
      <div
        className={`pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center ${
          showLegend ? 'pb-6' : ''
        }`}
      >
        <span className="font-display text-[32px] font-bold leading-none tabular-nums text-ink">
          {total}
        </span>
        <span className="mt-0.5 text-[11px] font-medium text-ink-muted">Players</span>
      </div>
    </div>
  );
};

/* 3. Player Radar Chart (supports 1–3 players) */
export const PlayerRadarChart: React.FC<{
  series: Array<{ name: string; color?: string; points: RadarPoint[] }>;
  height?: number;
}> = ({ series, height = 280 }) => {
  const { chartTokens } = useTheme();
  const tooltip = useTooltipStyle();
  if (!series.length || !series[0].points?.length) {
    return (
      <div className="flex h-[240px] items-center justify-center text-xs text-ink-muted">
        Radar profile unavailable — add player statistics to unlock.
      </div>
    );
  }

  const axes = series[0].points.map((p) => p.label || p.axis);
  const data = axes.map((axisLabel, idx) => {
    const row: Record<string, string | number> = { axis: axisLabel };
    series.forEach((s, si) => {
      const pt = s.points[idx];
      const rawScore = pt ? Number(pt.score) : 0;
      row[`s${si}`] = Number.isFinite(rawScore) ? Math.max(0, Math.min(100, rawScore)) : 0;
    });
    return row;
  });

  const radarKey = `${series.map((s) => s.name).join('|')}-${axes.length}`;

  return (
    <ResponsiveContainer width="100%" height={height}>
      <RadarChart key={radarKey} data={data} cx="50%" cy="50%" outerRadius="72%">
        <PolarGrid stroke={chartTokens.grid} />
        <PolarAngleAxis
          dataKey="axis"
          tick={{ fill: chartTokens.textSecondary, fontSize: 11 }}
        />
        <PolarRadiusAxis
          angle={30}
          domain={[0, 100]}
          tick={{ fill: chartTokens.tick, fontSize: 10 }}
          stroke={chartTokens.grid}
        />
        {series.map((s, idx) => {
          const stroke = s.color || chartTokens.palette[idx % chartTokens.palette.length];
          return (
            <Radar
              key={s.name}
              name={s.name}
              dataKey={`s${idx}`}
              stroke={stroke}
              fill={stroke}
              fillOpacity={series.length === 1 ? 0.24 : 0.14}
              strokeWidth={2}
              isAnimationActive={false}
            />
          );
        })}
        <Tooltip {...tooltip} />
        <Legend wrapperStyle={{ fontSize: 12, color: chartTokens.textSecondary }} />
      </RadarChart>
    </ResponsiveContainer>
  );
};

/* 4. Runs & Wickets Across Matches */
export const RunsWicketsTrendChart: React.FC<{
  data: Array<{ label: string; runs?: number | null; wickets?: number | null }>;
  height?: number;
}> = ({ data, height = 250 }) => {
  const { chartTokens } = useTheme();
  const tooltip = useTooltipStyle();
  if (!data.length) {
    return (
      <div className="flex h-[220px] items-center justify-center text-xs text-ink-muted">
        Add match logs to visualize runs and wickets trend.
      </div>
    );
  }
  return (
    <ResponsiveContainer width="100%" height={height}>
      <ComposedChart data={data} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
        <CartesianGrid stroke={chartTokens.grid} strokeDasharray="3 3" vertical={false} />
        <XAxis dataKey="label" tick={{ fill: chartTokens.tick, fontSize: 11 }} />
        <YAxis yAxisId="left" tick={{ fill: chartTokens.tick, fontSize: 11 }} />
        <YAxis yAxisId="right" orientation="right" tick={{ fill: chartTokens.tick, fontSize: 11 }} allowDecimals={false} />
        <Tooltip {...tooltip} />
        <Legend wrapperStyle={{ fontSize: 12 }} />
        <Bar yAxisId="left" dataKey="runs" name="Runs" fill={chartTokens.crimson} radius={[4, 4, 0, 0]} maxBarSize={32} isAnimationActive={false} />
        <Line
          yAxisId="right"
          type="monotone"
          dataKey="wickets"
          name="Wickets"
          stroke={chartTokens.info}
          strokeWidth={2.2}
          dot={{ r: 3.5, fill: chartTokens.info }}
          isAnimationActive={false}
        />
      </ComposedChart>
    </ResponsiveContainer>
  );
};

/* 5. Strike Rate & Economy Trends */
export const SrEconomyTrendChart: React.FC<{
  data: Array<{ label: string; strike_rate?: number | null; economy?: number | null }>;
  height?: number;
}> = ({ data, height = 250 }) => {
  const { chartTokens } = useTheme();
  const tooltip = useTooltipStyle();
  if (!data.length) {
    return (
      <div className="flex h-[220px] items-center justify-center text-xs text-ink-muted">
        Match-by-match SR &amp; Economy trend unavailable.
      </div>
    );
  }
  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={data} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
        <CartesianGrid stroke={chartTokens.grid} strokeDasharray="3 3" vertical={false} />
        <XAxis dataKey="label" tick={{ fill: chartTokens.tick, fontSize: 11 }} />
        <YAxis yAxisId="sr" tick={{ fill: chartTokens.tick, fontSize: 11 }} />
        <YAxis yAxisId="econ" orientation="right" tick={{ fill: chartTokens.tick, fontSize: 11 }} />
        <Tooltip {...tooltip} />
        <Legend wrapperStyle={{ fontSize: 12 }} />
        <Line
          yAxisId="sr"
          type="monotone"
          dataKey="strike_rate"
          name="Strike Rate"
          stroke={chartTokens.crimson}
          strokeWidth={2.2}
          dot={{ r: 3 }}
          connectNulls
          isAnimationActive={false}
        />
        <Line
          yAxisId="econ"
          type="monotone"
          dataKey="economy"
          name="Economy"
          stroke={chartTokens.win}
          strokeWidth={2.2}
          dot={{ r: 3 }}
          connectNulls
          isAnimationActive={false}
        />
      </LineChart>
    </ResponsiveContainer>
  );
};

/* 6. Phase Heatmap (Powerplay / Middle / Death) */
export const PhaseHeatmap: React.FC<{
  cells: PhaseHeatmapCell[];
}> = ({ cells }) => {
  const { isDark } = useTheme();
  if (!cells || cells.length === 0) {
    return (
      <div className="flex h-[180px] items-center justify-center text-xs text-ink-muted">
        Phase split data unavailable — record Powerplay, Middle &amp; Death stats to unlock.
      </div>
    );
  }

  const phases = Array.from(new Set(cells.map((c) => c.phase)));
  const metrics = Array.from(new Set(cells.map((c) => c.metric)));

  const cellBg = (score: number | null | undefined) => {
    if (score === null || score === undefined) return 'var(--bg-elevated)';
    const s = Math.max(0, Math.min(100, score));
    if (s >= 75) return isDark ? 'rgba(16, 185, 129, 0.28)' : 'rgba(5, 150, 105, 0.20)';
    if (s >= 50) return isDark ? 'rgba(245, 158, 11, 0.24)' : 'rgba(217, 119, 6, 0.16)';
    return isDark ? 'rgba(220, 30, 40, 0.26)' : 'rgba(196, 18, 27, 0.15)';
  };

  return (
    <div className="overflow-x-auto">
      <table className="w-full border-separate border-spacing-1.5 text-xs">
        <thead>
          <tr>
            <th className="px-2 py-1 text-left font-medium text-ink-muted">Metric</th>
            {phases.map((p) => (
              <th key={p} className="px-3 py-1 text-center font-semibold text-ink-secondary">
                {p}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {metrics.map((m) => (
            <tr key={m}>
              <td className="px-2 py-2 font-medium text-ink">{m}</td>
              {phases.map((p) => {
                const cell = cells.find((c) => c.phase === p && c.metric === m);
                return (
                  <td
                    key={`${p}-${m}`}
                    className="rounded-[6px] border border-border-subtle px-3 py-2.5 text-center font-mono font-semibold tabular-nums text-ink"
                    style={{ backgroundColor: cellBg(cell?.score) }}
                    title={cell?.label || `${p} ${m}`}
                  >
                    {cell?.value !== null && cell?.value !== undefined
                      ? Number(cell.value).toFixed(Number(cell.value) % 1 === 0 ? 0 : 1)
                      : '—'}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

/* 7. Recent Form Heatmap Strip */
export const FormHeatmap: React.FC<{
  entries: Array<{ label: string; impact_score?: number | null; detail?: string }>;
}> = ({ entries }) => {
  const { isDark } = useTheme();
  if (!entries.length) {
    return (
      <div className="flex h-20 items-center justify-center text-xs text-ink-muted">
        Recent form strip requires match log entries.
      </div>
    );
  }
  const colorFor = (score: number | null | undefined) => {
    if (score === null || score === undefined) return 'var(--bg-subtle)';
    if (score >= 75) return isDark ? 'rgba(16, 185, 129, 0.35)' : 'rgba(5, 150, 105, 0.22)';
    if (score >= 50) return isDark ? 'rgba(56, 189, 248, 0.25)' : 'rgba(2, 132, 199, 0.16)';
    if (score >= 30) return isDark ? 'rgba(245, 158, 11, 0.28)' : 'rgba(217, 119, 6, 0.18)';
    return isDark ? 'rgba(220, 30, 40, 0.28)' : 'rgba(196, 18, 27, 0.16)';
  };
  return (
    <div className="flex flex-wrap gap-2">
      {entries.map((e, i) => (
        <div
          key={`${e.label}-${i}`}
          className="flex min-w-[74px] flex-col items-center rounded-[7px] border border-border-subtle px-2.5 py-2"
          style={{ backgroundColor: colorFor(e.impact_score) }}
          title={e.detail || e.label}
        >
          <span className="text-[10px] font-medium text-ink-secondary">{e.label}</span>
          <span className="mt-0.5 font-mono text-sm font-bold tabular-nums text-ink">
            {e.impact_score !== null && e.impact_score !== undefined
              ? Math.round(e.impact_score)
              : '—'}
          </span>
        </div>
      ))}
    </div>
  );
};

/* 8. Batting vs Bowling Contribution (All-Rounders / Squads) */
export const BattingBowlingContributionChart: React.FC<{
  data: Array<{ name: string; batting: number; bowling: number }>;
  height?: number;
}> = ({ data, height = 260 }) => {
  const { chartTokens } = useTheme();
  const tooltip = useTooltipStyle();
  if (!data.length) {
    return (
      <div className="flex h-[200px] items-center justify-center text-xs text-ink-muted">
        Contribution breakdown unavailable.
      </div>
    );
  }
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} margin={{ top: 10, right: 12, left: 0, bottom: 16 }}>
        <CartesianGrid stroke={chartTokens.grid} strokeDasharray="3 3" vertical={false} />
        <XAxis
          dataKey="name"
          tick={{ fill: chartTokens.tick, fontSize: 11 }}
          interval={0}
          angle={data.length > 6 ? -22 : 0}
          textAnchor={data.length > 6 ? 'end' : 'middle'}
        />
        <YAxis domain={[0, 100]} tick={{ fill: chartTokens.tick, fontSize: 11 }} />
        <Tooltip {...tooltip} />
        <Legend wrapperStyle={{ fontSize: 12 }} />
        <Bar dataKey="batting" name="Batting" fill={chartTokens.crimson} radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false} />
        <Bar dataKey="bowling" name="Bowling" fill={chartTokens.info} radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false} />
      </BarChart>
    </ResponsiveContainer>
  );
};

/* 9. Team Comparison Dual Radar + Diverging Horizontal Bar */
export const TeamComparisonRadar: React.FC<{
  axes: Array<{ axis: string; pbks: number | null; opponent: number | null }>;
  primaryCode?: string;
  opponentCode?: string;
  height?: number;
}> = ({ axes, primaryCode = 'PBKS', opponentCode = 'OPP', height = 320 }) => {
  const { chartTokens } = useTheme();
  const tooltip = useTooltipStyle();
  const data = axes.map((a) => ({
    axis: a.axis,
    [primaryCode]: Number.isFinite(Number(a.pbks)) ? Math.max(0, Math.min(100, Number(a.pbks))) : 0,
    [opponentCode]: Number.isFinite(Number(a.opponent)) ? Math.max(0, Math.min(100, Number(a.opponent))) : 0,
  }));
  return (
    <ResponsiveContainer width="100%" height={height}>
      <RadarChart key={`${primaryCode}-${opponentCode}-${axes.length}`} data={data} cx="50%" cy="50%" outerRadius="70%">
        <PolarGrid stroke={chartTokens.grid} />
        <PolarAngleAxis dataKey="axis" tick={{ fill: chartTokens.textSecondary, fontSize: 10.5 }} />
        <PolarRadiusAxis domain={[0, 100]} tick={{ fill: chartTokens.tick, fontSize: 10 }} stroke={chartTokens.grid} />
        <Radar
          name={primaryCode}
          dataKey={primaryCode}
          stroke={chartTokens.crimson}
          fill={chartTokens.crimson}
          fillOpacity={0.22}
          strokeWidth={2}
          isAnimationActive={false}
        />
        <Radar
          name={opponentCode}
          dataKey={opponentCode}
          stroke={chartTokens.info}
          fill={chartTokens.info}
          fillOpacity={0.14}
          strokeWidth={2}
          isAnimationActive={false}
        />
        <Tooltip {...tooltip} />
        <Legend wrapperStyle={{ fontSize: 12 }} />
      </RadarChart>
    </ResponsiveContainer>
  );
};

export const FactorDivergingChart: React.FC<{
  data: Array<{ label: string; value: number; detail?: string }>;
  primaryCode?: string;
  height?: number;
}> = ({ data, primaryCode = 'PBKS', height = 280 }) => {
  const { chartTokens } = useTheme();
  const tooltip = useTooltipStyle();
  if (!data.length) {
    return (
      <div className="flex h-[200px] items-center justify-center text-xs text-ink-muted">
        No factor breakdown available yet.
      </div>
    );
  }
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} layout="vertical" margin={{ top: 6, right: 24, left: 10, bottom: 6 }}>
        <CartesianGrid stroke={chartTokens.grid} strokeDasharray="3 3" horizontal={false} />
        <XAxis type="number" tick={{ fill: chartTokens.tick, fontSize: 11 }} />
        <YAxis
          type="category"
          dataKey="label"
          width={154}
          tickMargin={8}
          tick={{ fill: chartTokens.textSecondary, fontSize: 11.5 }}
        />
        <ReferenceLine x={0} stroke={chartTokens.axis} />
        <Tooltip {...tooltip} />
        <Bar dataKey="value" name={`Impact (% ${primaryCode})`} radius={[4, 4, 4, 4]} maxBarSize={20} isAnimationActive={false}>
          {data.map((d, i) => (
            <Cell
              key={`${d.label}-${i}`}
              fill={d.value >= 0 ? chartTokens.crimson : chartTokens.info}
            />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
};

/* 10. Win-Probability Timeline Chart */
export const WinProbTimelineChart: React.FC<{
  history: PredictionHistoryPoint[];
  primaryCode?: string;
  opponentCode?: string;
  height?: number;
}> = ({ history, primaryCode = 'PBKS', opponentCode = 'OPP', height = 260 }) => {
  const { chartTokens } = useTheme();
  const tooltip = useTooltipStyle();
  if (!history.length) {
    return (
      <div className="flex h-[220px] items-center justify-center text-xs text-ink-muted">
        Log match score updates to plot the live win-probability curve.
      </div>
    );
  }
  const data = history.map((h, i) => ({
    label: h.over_label || h.overs || `#${i + 1}`,
    pbks: Number(Number(h.pbks_win_prob).toFixed(1)),
    opp: Number(Number(h.opponent_win_prob).toFixed(1)),
    phase: h.phase,
    score: h.total_runs !== undefined ? `${h.total_runs}/${h.wickets ?? 0}` : undefined,
  }));
  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={data} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
        <defs>
          <linearGradient id="pbksProbFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="5%" stopColor={chartTokens.crimson} stopOpacity={0.32} />
            <stop offset="95%" stopColor={chartTokens.crimson} stopOpacity={0.02} />
          </linearGradient>
        </defs>
        <CartesianGrid stroke={chartTokens.grid} strokeDasharray="3 3" vertical={false} />
        <XAxis dataKey="label" tick={{ fill: chartTokens.tick, fontSize: 11 }} />
        <YAxis domain={[0, 100]} tick={{ fill: chartTokens.tick, fontSize: 11 }} unit="%" />
        <ReferenceLine y={50} stroke={chartTokens.axis} strokeDasharray="4 4" />
        <Tooltip {...tooltip} />
        <Legend wrapperStyle={{ fontSize: 12 }} />
        <Area
          type="monotone"
          dataKey="pbks"
          name={`${primaryCode} Win %`}
          stroke={chartTokens.crimson}
          strokeWidth={2.4}
          fill="url(#pbksProbFill)"
          isAnimationActive={false}
        />
        <Line
          type="monotone"
          dataKey="opp"
          name={`${opponentCode} Win %`}
          stroke={chartTokens.info}
          strokeWidth={1.8}
          dot={false}
          strokeDasharray="4 3"
          isAnimationActive={false}
        />
      </AreaChart>
    </ResponsiveContainer>
  );
};

/* 11. Run Rate vs Required Run Rate */
export const RunRateComparisonChart: React.FC<{
  data: NonNullable<MatchAnalyticsData['rr_vs_rrr']>;
  height?: number;
}> = ({ data, height = 240 }) => {
  const { chartTokens } = useTheme();
  const tooltip = useTooltipStyle();
  if (!data.length) {
    return (
      <div className="flex h-[200px] items-center justify-center text-xs text-ink-muted">
        Run-rate progression appears after score updates.
      </div>
    );
  }
  const rrData = data.map((d) => ({ ...d, label: d.over_label || d.overs || '' }));
  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={rrData} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
        <CartesianGrid stroke={chartTokens.grid} strokeDasharray="3 3" vertical={false} />
        <XAxis dataKey="label" tick={{ fill: chartTokens.tick, fontSize: 11 }} />
        <YAxis tick={{ fill: chartTokens.tick, fontSize: 11 }} />
        <Tooltip {...tooltip} />
        <Legend wrapperStyle={{ fontSize: 12 }} />
        <Line type="monotone" dataKey="crr" name="Current RR" stroke={chartTokens.win} strokeWidth={2.2} connectNulls isAnimationActive={false} />
        <Line type="monotone" dataKey="rrr" name="Required RR" stroke={chartTokens.crimson} strokeWidth={2.2} strokeDasharray="4 3" connectNulls isAnimationActive={false} />
      </LineChart>
    </ResponsiveContainer>
  );
};

/* 12. Worm Chart (Cumulative Run Progression) */
export const WormChart: React.FC<{
  data: NonNullable<MatchAnalyticsData['run_progression']>;
  primaryCode?: string;
  opponentCode?: string;
  height?: number;
}> = ({ data, primaryCode = 'PBKS', opponentCode = 'OPP', height = 240 }) => {
  const { chartTokens } = useTheme();
  const tooltip = useTooltipStyle();
  if (!data.length) {
    return (
      <div className="flex h-[200px] items-center justify-center text-xs text-ink-muted">
        No run progression recorded yet.
      </div>
    );
  }
  const hasSplit = data.some((d) => d.pbks_runs !== undefined || d.opponent_runs !== undefined);
  const wormData = data.map((d) => ({
    ...d,
    label: d.over_label || d.overs || (d.over !== undefined ? String(d.over) : ''),
  }));
  return (
    <ResponsiveContainer width="100%" height={height}>
      <LineChart data={wormData} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
        <CartesianGrid stroke={chartTokens.grid} strokeDasharray="3 3" vertical={false} />
        <XAxis dataKey="label" tick={{ fill: chartTokens.tick, fontSize: 11 }} />
        <YAxis tick={{ fill: chartTokens.tick, fontSize: 11 }} />
        <Tooltip {...tooltip} />
        <Legend wrapperStyle={{ fontSize: 12 }} />
        {hasSplit ? (
          <>
            <Line type="monotone" dataKey="pbks_runs" name={primaryCode} stroke={chartTokens.crimson} strokeWidth={2.4} connectNulls isAnimationActive={false} />
            <Line type="monotone" dataKey="opponent_runs" name={opponentCode} stroke={chartTokens.info} strokeWidth={2.2} connectNulls isAnimationActive={false} />
          </>
        ) : (
          <Line type="monotone" dataKey="runs" name="Cumulative Runs" stroke={chartTokens.crimson} strokeWidth={2.4} connectNulls isAnimationActive={false} />
        )}
      </LineChart>
    </ResponsiveContainer>
  );
};

/* 13. Manhattan Chart (Over-by-Over Runs with Wicket Markers) */
export const ManhattanChart: React.FC<{
  data: NonNullable<MatchAnalyticsData['over_by_over']>;
  height?: number;
  emptyMessage?: string;
}> = ({ data, height = 240, emptyMessage }) => {
  const { chartTokens } = useTheme();
  const tooltip = useTooltipStyle();
  if (!data.length) {
    return (
      <div className="flex h-[200px] items-center justify-center px-4 text-center text-xs text-ink-muted">
        {emptyMessage || 'Over-by-over Manhattan chart unlocks once deliveries are logged.'}
      </div>
    );
  }
  const sortedData = [...data].sort((a, b) => a.over - b.over);
  const manhattanKey = `manhattan-${sortedData[0]?.innings ?? 'all'}-${sortedData.length}`;
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart key={manhattanKey} data={sortedData} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
        <CartesianGrid stroke={chartTokens.grid} strokeDasharray="3 3" vertical={false} />
        <XAxis dataKey="over" interval={0} tick={{ fill: chartTokens.tick, fontSize: 11 }} />
        <YAxis tick={{ fill: chartTokens.tick, fontSize: 11 }} />
        <Tooltip {...tooltip} labelFormatter={(label) => `Over ${label}`} />
        <Bar dataKey="runs" name="Runs" radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false}>
          {sortedData.map((entry, idx) => (
            <Cell
              key={`ov-${entry.innings ?? 1}-${entry.over}-${idx}`}
              fill={entry.wickets > 0 ? chartTokens.crimson : chartTokens.info}
            />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
};

/* 14. Boundary & Dot-Ball Breakdown Donut */
export const BoundaryDotChart: React.FC<{
  summary?: MatchAnalyticsData['boundary_dot_summary'];
  height?: number;
}> = ({ summary, height = 220 }) => {
  const { chartTokens } = useTheme();
  const tooltip = useTooltipStyle();
  const data = [
    { name: 'Fours', value: summary?.fours ?? 0, color: chartTokens.info },
    { name: 'Sixes', value: summary?.sixes ?? 0, color: chartTokens.crimson },
    { name: 'Dots', value: summary?.dots ?? 0, color: chartTokens.opponent },
    { name: 'Rotation', value: summary?.singles_or_rotation ?? summary?.rotation_runs_balls ?? 0, color: chartTokens.win },
  ].filter((d) => d.value > 0);

  if (!data.length) {
    return (
      <div className="flex h-[200px] items-center justify-center text-xs text-ink-muted">
        Log ball-by-ball deliveries for boundary &amp; dot-ball split.
      </div>
    );
  }
  return (
    <ResponsiveContainer width="100%" height={height}>
      <PieChart>
        <Pie data={data} dataKey="value" nameKey="name" innerRadius={50} outerRadius={78} paddingAngle={2} stroke="none" isAnimationActive={false}>
          {data.map((d) => (
            <Cell key={d.name} fill={d.color} />
          ))}
        </Pie>
        <Tooltip {...tooltip} />
        <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} />
      </PieChart>
    </ResponsiveContainer>
  );
};

/* 15. Wicket Distribution by Phase */
export const WicketPhaseChart: React.FC<{
  data: NonNullable<MatchAnalyticsData['wicket_distribution']>;
  height?: number;
}> = ({ data, height = 220 }) => {
  const { chartTokens } = useTheme();
  const tooltip = useTooltipStyle();
  if (!data.length) {
    return (
      <div className="flex h-[200px] items-center justify-center text-xs text-ink-muted">
        No wickets recorded yet.
      </div>
    );
  }
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
        <CartesianGrid stroke={chartTokens.grid} strokeDasharray="3 3" vertical={false} />
        <XAxis dataKey="phase" tick={{ fill: chartTokens.tick, fontSize: 11 }} />
        <YAxis allowDecimals={false} tick={{ fill: chartTokens.tick, fontSize: 11 }} />
        <Tooltip {...tooltip} />
        <Bar dataKey="wickets" name="Wickets" fill={chartTokens.crimson} radius={[4, 4, 0, 0]} maxBarSize={42} isAnimationActive={false} />
      </BarChart>
    </ResponsiveContainer>
  );
};

/* 16. Bowling Economy by Over */
export const BowlingEconomyChart: React.FC<{
  data: NonNullable<MatchAnalyticsData['bowling_by_over']>;
  height?: number;
  emptyMessage?: string;
}> = ({ data, height = 220, emptyMessage }) => {
  const { chartTokens } = useTheme();
  const tooltip = useTooltipStyle();
  if (!data.length) {
    return (
      <div className="flex h-[200px] items-center justify-center px-4 text-center text-xs text-ink-muted">
        {emptyMessage || 'Bowling economy chart populates with over data.'}
      </div>
    );
  }
  const sortedData = [...data].sort((a, b) => a.over - b.over);
  const econKey = `econ-${sortedData[0]?.innings ?? 'all'}-${sortedData.length}`;
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart key={econKey} data={sortedData} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
        <CartesianGrid stroke={chartTokens.grid} strokeDasharray="3 3" vertical={false} />
        <XAxis dataKey="over" interval={0} tick={{ fill: chartTokens.tick, fontSize: 11 }} />
        <YAxis tick={{ fill: chartTokens.tick, fontSize: 11 }} />
        <Tooltip {...tooltip} labelFormatter={(label) => `Over ${label}`} />
        <Bar dataKey="economy" name="Economy" radius={[4, 4, 0, 0]} maxBarSize={26} isAnimationActive={false}>
          {sortedData.map((entry, idx) => (
            <Cell
              key={`ec-${entry.innings ?? 1}-${entry.over}-${idx}`}
              fill={
                entry.economy <= 7
                  ? chartTokens.win
                  : entry.economy <= 10
                    ? chartTokens.warn
                    : chartTokens.crimson
              }
            />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
};
