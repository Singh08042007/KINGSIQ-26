import React, { useMemo } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from 'recharts';
import type { ChartQueryResponse } from '../../types/api';
import { CHART_PALETTE, formatNumber, truncateLabel } from '../../utils/format';
import { BoxPlotSvg } from './BoxPlotSvg';
import { HeatmapSvg } from './HeatmapSvg';
import { CorrelationMatrixSvg } from './CorrelationMatrixSvg';

const DARK_TOOLTIP_STYLE: React.CSSProperties = {
  backgroundColor: 'var(--chart-tooltip-bg)',
  border: '1px solid var(--border-strong)',
  borderRadius: '6px',
  fontSize: '12px',
  color: 'var(--text-primary)',
  boxShadow: '0 8px 24px rgba(0,0,0,0.45)',
};

const AXIS_TICK = { fill: 'var(--chart-tick)', fontSize: 11, fontFamily: 'JetBrains Mono, monospace' };

function detectXKey(rows: Record<string, unknown>[]): string {
  if (rows.length === 0) return 'x';
  const sample = rows[0];
  for (const key of ['label', 'x', 'name', 'category', 'period', 'date', 'bin', 'bin_label']) {
    if (key in sample) return key;
  }
  return Object.keys(sample)[0] || 'x';
}

function detectValueKeys(
  rows: Record<string, unknown>[],
  xKey: string,
  seriesKeys?: string[],
): string[] {
  if (seriesKeys && seriesKeys.length > 0) return seriesKeys;
  if (rows.length === 0) return ['y'];
  const keys = Object.keys(rows[0]).filter((k) => k !== xKey && k !== 'bin_start' && k !== 'bin_end');
  const numeric = keys.filter((k) =>
    rows.some((r) => typeof r[k] === 'number' || (r[k] !== null && r[k] !== '' && Number.isFinite(Number(r[k])))),
  );
  return numeric.length > 0 ? numeric : keys.slice(0, 1);
}

const DarkTooltipContent: React.FC<{
  active?: boolean;
  payload?: Array<{ name?: string; value?: unknown; color?: string }>;
  label?: string | number;
}> = ({ active, payload, label }) => {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div style={DARK_TOOLTIP_STYLE} className="px-3 py-2">
      {label !== undefined && label !== null && (
        <div className="mb-1.5 max-w-[240px] truncate text-[12px] font-semibold text-ink">
          {String(label)}
        </div>
      )}
      <div className="flex flex-col gap-1">
        {payload.map((entry, i) => (
          <div key={i} className="flex items-center justify-between gap-4 text-[11px]">
            <span className="flex items-center gap-1.5 text-ink-secondary">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: entry.color || CHART_PALETTE[i % CHART_PALETTE.length] }}
              />
              {entry.name || 'Value'}
            </span>
            <span className="font-mono font-medium tabular-nums text-ink">
              {typeof entry.value === 'number' ? formatNumber(entry.value) : String(entry.value ?? '—')}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
};

export const ChartRenderer: React.FC<{
  response: ChartQueryResponse;
  height?: number;
}> = ({ response, height = 400 }) => {
  const { chart_type, data, series_keys, x_label, y_label } = response;

  const rows = useMemo<Record<string, unknown>[]>(() => {
    if (!Array.isArray(data)) return [];
    return data.filter((d): d is Record<string, unknown> => !!d && typeof d === 'object');
  }, [data]);

  const xKey = useMemo(() => detectXKey(rows), [rows]);
  const valueKeys = useMemo(
    () => detectValueKeys(rows, xKey, series_keys),
    [rows, xKey, series_keys],
  );

  // Dedicated crisp interactive SVG charts
  if (chart_type === 'box') {
    return <BoxPlotSvg data={data} height={height} xLabel={x_label} yLabel={y_label} />;
  }
  if (chart_type === 'heatmap') {
    return <HeatmapSvg data={data} height={height} xLabel={x_label} yLabel={y_label} />;
  }
  if (chart_type === 'correlation_matrix') {
    return <CorrelationMatrixSvg data={data} />;
  }

  if (rows.length === 0) {
    return (
      <div
        className="flex items-center justify-center text-sm text-ink-muted"
        style={{ height: Math.min(height, 300) }}
      >
        No data rows returned for this chart configuration.
      </div>
    );
  }

  if (chart_type === 'bar' || chart_type === 'histogram') {
    const isHist = chart_type === 'histogram';
    const histKey = rows[0] && 'count' in rows[0] ? 'count' : valueKeys[0] || 'y';
    return (
      <ResponsiveContainer width="100%" height={height}>
        <BarChart
          data={rows}
          margin={{ top: 16, right: 24, left: 16, bottom: 32 }}
          barCategoryGap={isHist ? '4%' : '20%'}
        >
          <CartesianGrid vertical={false} stroke="var(--chart-grid)" strokeDasharray="3 3" />
          <XAxis
            dataKey={xKey}
            tick={AXIS_TICK}
            tickFormatter={(v) => truncateLabel(v, 14)}
            label={
              x_label
                ? { value: x_label, position: 'insideBottom', offset: -20, fill: 'var(--chart-tick)', fontSize: 11 }
                : undefined
            }
          />
          <YAxis
            tick={AXIS_TICK}
            tickFormatter={(v) => formatNumber(v, 1)}
            width={62}
          />
          <Tooltip content={<DarkTooltipContent />} cursor={{ fill: 'rgba(59,130,246,0.08)' }} />
          {!isHist && valueKeys.length > 1 && (
            <Legend wrapperStyle={{ fontSize: 11, color: 'var(--chart-tick)', paddingTop: 8 }} />
          )}
          {isHist ? (
            <Bar dataKey={histKey} name="Frequency" fill="#3B82F6" radius={[2, 2, 0, 0]} />
          ) : (
            valueKeys.map((key, idx) => (
              <Bar
                key={key}
                dataKey={key}
                name={key}
                fill={CHART_PALETTE[idx % CHART_PALETTE.length]}
                radius={[3, 3, 0, 0]}
              />
            ))
          )}
        </BarChart>
      </ResponsiveContainer>
    );
  }

  if (chart_type === 'horizontal_bar') {
    const computedHeight = Math.max(height, Math.min(680, rows.length * 30 + 70));
    return (
      <ResponsiveContainer width="100%" height={computedHeight}>
        <BarChart
          data={rows}
          layout="vertical"
          margin={{ top: 12, right: 28, left: 20, bottom: 20 }}
        >
          <CartesianGrid horizontal={false} stroke="var(--chart-grid)" strokeDasharray="3 3" />
          <XAxis type="number" tick={AXIS_TICK} tickFormatter={(v) => formatNumber(v, 1)} />
          <YAxis
            type="category"
            dataKey={xKey}
            tick={AXIS_TICK}
            width={130}
            tickFormatter={(v) => truncateLabel(v, 18)}
          />
          <Tooltip content={<DarkTooltipContent />} cursor={{ fill: 'rgba(59,130,246,0.08)' }} />
          {valueKeys.length > 1 && (
            <Legend wrapperStyle={{ fontSize: 11, color: 'var(--chart-tick)' }} />
          )}
          {valueKeys.map((key, idx) => (
            <Bar
              key={key}
              dataKey={key}
              name={key}
              fill={CHART_PALETTE[idx % CHART_PALETTE.length]}
              radius={[0, 3, 3, 0]}
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
    );
  }

  if (chart_type === 'line') {
    return (
      <ResponsiveContainer width="100%" height={height}>
        <LineChart data={rows} margin={{ top: 16, right: 24, left: 16, bottom: 28 }}>
          <CartesianGrid vertical={false} stroke="var(--chart-grid)" strokeDasharray="3 3" />
          <XAxis
            dataKey={xKey}
            tick={AXIS_TICK}
            tickFormatter={(v) => truncateLabel(v, 14)}
          />
          <YAxis tick={AXIS_TICK} tickFormatter={(v) => formatNumber(v, 1)} width={62} />
          <Tooltip content={<DarkTooltipContent />} />
          {valueKeys.length > 1 && (
            <Legend wrapperStyle={{ fontSize: 11, color: 'var(--chart-tick)' }} />
          )}
          {valueKeys.map((key, idx) => (
            <Line
              key={key}
              type="monotone"
              dataKey={key}
              name={key}
              stroke={CHART_PALETTE[idx % CHART_PALETTE.length]}
              strokeWidth={2}
              dot={rows.length <= 45 ? { r: 2.5 } : false}
              activeDot={{ r: 5 }}
            />
          ))}
        </LineChart>
      </ResponsiveContainer>
    );
  }

  if (chart_type === 'area') {
    return (
      <ResponsiveContainer width="100%" height={height}>
        <AreaChart data={rows} margin={{ top: 16, right: 24, left: 16, bottom: 28 }}>
          <defs>
            {valueKeys.map((key, idx) => {
              const color = CHART_PALETTE[idx % CHART_PALETTE.length];
              return (
                <linearGradient key={key} id={`area-grad-${idx}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor={color} stopOpacity={0.32} />
                  <stop offset="95%" stopColor={color} stopOpacity={0.02} />
                </linearGradient>
              );
            })}
          </defs>
          <CartesianGrid vertical={false} stroke="var(--chart-grid)" strokeDasharray="3 3" />
          <XAxis
            dataKey={xKey}
            tick={AXIS_TICK}
            tickFormatter={(v) => truncateLabel(v, 14)}
          />
          <YAxis tick={AXIS_TICK} tickFormatter={(v) => formatNumber(v, 1)} width={62} />
          <Tooltip content={<DarkTooltipContent />} />
          {valueKeys.length > 1 && (
            <Legend wrapperStyle={{ fontSize: 11, color: 'var(--chart-tick)' }} />
          )}
          {valueKeys.map((key, idx) => (
            <Area
              key={key}
              type="monotone"
              dataKey={key}
              name={key}
              stroke={CHART_PALETTE[idx % CHART_PALETTE.length]}
              strokeWidth={2}
              fill={`url(#area-grad-${idx})`}
            />
          ))}
        </AreaChart>
      </ResponsiveContainer>
    );
  }

  if (chart_type === 'pie' || chart_type === 'donut') {
    const valKey = valueKeys[0] || 'y';
    const pieData = rows
      .map((r) => ({
        name: String(r[xKey] ?? 'Unknown'),
        value: Number(r[valKey] ?? 0),
      }))
      .filter((d) => Number.isFinite(d.value) && d.value >= 0);

    return (
      <ResponsiveContainer width="100%" height={height}>
        <PieChart>
          <Pie
            data={pieData}
            dataKey="value"
            nameKey="name"
            cx="50%"
            cy="50%"
            innerRadius={chart_type === 'donut' ? '52%' : 0}
            outerRadius="78%"
            paddingAngle={chart_type === 'donut' ? 2 : 1}
            stroke="var(--bg-canvas)"
            strokeWidth={1.5}
          >
            {pieData.map((_, idx) => (
              <Cell key={idx} fill={CHART_PALETTE[idx % CHART_PALETTE.length]} />
            ))}
          </Pie>
          <Tooltip content={<DarkTooltipContent />} />
          <Legend
            wrapperStyle={{ fontSize: 12, color: 'var(--chart-tick)' }}
            formatter={(val) => truncateLabel(val, 22)}
          />
        </PieChart>
      </ResponsiveContainer>
    );
  }

  if (chart_type === 'scatter') {
    const hasGroup = rows[0] && 'group' in rows[0];
    const scatterX = 'x' in rows[0] ? 'x' : xKey;
    const scatterY = 'y' in rows[0] ? 'y' : valueKeys[0] || 'y';

    if (hasGroup) {
      const grouped = new Map<string, Record<string, unknown>[]>();
      for (const r of rows) {
        const g = String(r.group ?? 'Other');
        const list = grouped.get(g) || [];
        list.push(r);
        grouped.set(g, list);
      }
      const entries = Array.from(grouped.entries()).slice(0, 8);
      return (
        <ResponsiveContainer width="100%" height={height}>
          <ScatterChart margin={{ top: 16, right: 24, left: 16, bottom: 28 }}>
            <CartesianGrid stroke="var(--chart-grid)" strokeDasharray="3 3" />
            <XAxis
              type="number"
              dataKey={scatterX}
              name={x_label || scatterX}
              tick={AXIS_TICK}
              tickFormatter={(v) => formatNumber(v, 1)}
            />
            <YAxis
              type="number"
              dataKey={scatterY}
              name={y_label || scatterY}
              tick={AXIS_TICK}
              tickFormatter={(v) => formatNumber(v, 1)}
              width={62}
            />
            <ZAxis range={[36, 36]} />
            <Tooltip content={<DarkTooltipContent />} cursor={{ strokeDasharray: '3 3', stroke: 'var(--text-muted)' }} />
            <Legend wrapperStyle={{ fontSize: 11, color: 'var(--chart-tick)' }} />
            {entries.map(([gName, pts], idx) => (
              <Scatter
                key={gName}
                name={gName}
                data={pts}
                fill={CHART_PALETTE[idx % CHART_PALETTE.length]}
                fillOpacity={0.78}
              />
            ))}
          </ScatterChart>
        </ResponsiveContainer>
      );
    }

    return (
      <ResponsiveContainer width="100%" height={height}>
        <ScatterChart margin={{ top: 16, right: 24, left: 16, bottom: 28 }}>
          <CartesianGrid stroke="var(--chart-grid)" strokeDasharray="3 3" />
          <XAxis
            type="number"
            dataKey={scatterX}
            name={x_label || scatterX}
            tick={AXIS_TICK}
            tickFormatter={(v) => formatNumber(v, 1)}
          />
          <YAxis
            type="number"
            dataKey={scatterY}
            name={y_label || scatterY}
            tick={AXIS_TICK}
            tickFormatter={(v) => formatNumber(v, 1)}
            width={62}
          />
          <Tooltip content={<DarkTooltipContent />} cursor={{ strokeDasharray: '3 3', stroke: 'var(--text-muted)' }} />
          <Scatter name={`${x_label || 'X'} vs ${y_label || 'Y'}`} data={rows} fill="#3B82F6" fillOpacity={0.75} />
        </ScatterChart>
      </ResponsiveContainer>
    );
  }

  return (
    <div className="flex h-[260px] items-center justify-center text-sm text-ink-muted">
      Unsupported chart type: {chart_type}
    </div>
  );
};
