import React, { useMemo, useState } from 'react';
import { formatNumber, truncateLabel } from '../../utils/format';

export interface NormalizedBoxItem {
  label: string;
  minWhisker: number;
  q1: number;
  median: number;
  q3: number;
  maxWhisker: number;
  mean: number | null;
  outliers: number[];
  outlierCount: number;
  count?: number;
}

function normalizeBoxData(raw: unknown): NormalizedBoxItem[] {
  if (!raw) return [];
  const arr = Array.isArray(raw)
    ? raw
    : typeof raw === 'object' && 'boxes' in raw && Array.isArray((raw as { boxes: unknown[] }).boxes)
      ? (raw as { boxes: unknown[] }).boxes
      : [];

  const result: NormalizedBoxItem[] = [];
  for (let idx = 0; idx < arr.length; idx++) {
    const entry = arr[idx];
    if (!entry || typeof entry !== 'object') continue;
    const o = entry as Record<string, unknown>;
    const q1 = Number(o.q1 ?? o.Q1);
    const median = Number(o.median ?? o.q2 ?? o.Q2);
    const q3 = Number(o.q3 ?? o.Q3);
    if (!Number.isFinite(q1) || !Number.isFinite(median) || !Number.isFinite(q3)) continue;

    const minWhisker = Number(
      o.min_whisker ?? o.lower_whisker ?? o.whisker_low ?? o.min ?? q1,
    );
    const maxWhisker = Number(
      o.max_whisker ?? o.upper_whisker ?? o.whisker_high ?? o.max ?? q3,
    );
    const meanRaw = o.mean;
    const mean =
      meanRaw !== null && meanRaw !== undefined && Number.isFinite(Number(meanRaw))
        ? Number(meanRaw)
        : null;
    const rawOutliers = o.outliers ?? o.sample_outliers;
    const outliers = Array.isArray(rawOutliers)
      ? rawOutliers.map(Number).filter((v) => Number.isFinite(v))
      : [];
    const outlierCount =
      o.outlier_count !== undefined && Number.isFinite(Number(o.outlier_count))
        ? Number(o.outlier_count)
        : outliers.length;
    const count =
      o.count !== undefined && Number.isFinite(Number(o.count)) ? Number(o.count) : undefined;

    result.push({
      label: String(o.label ?? o.group ?? o.category ?? o.name ?? o.column ?? `Group ${idx + 1}`),
      minWhisker: Number.isFinite(minWhisker) ? minWhisker : q1,
      q1,
      median,
      q3,
      maxWhisker: Number.isFinite(maxWhisker) ? maxWhisker : q3,
      mean,
      outliers,
      outlierCount,
      count,
    });
  }
  return result;
}

export const BoxPlotSvg: React.FC<{
  data: unknown;
  height?: number;
  xLabel?: string;
  yLabel?: string;
}> = ({ data, height = 380, xLabel, yLabel }) => {
  const items = useMemo(() => normalizeBoxData(data), [data]);
  const [hovered, setHovered] = useState<{
    item: NormalizedBoxItem;
    x: number;
    y: number;
  } | null>(null);

  const width = 820;
  const margin = { top: 28, right: 28, bottom: 72, left: 74 };
  const plotW = width - margin.left - margin.right;
  const plotH = height - margin.top - margin.bottom;

  const domain = useMemo(() => {
    if (items.length === 0) return [0, 1] as [number, number];
    let minVal = Infinity;
    let maxVal = -Infinity;
    for (const it of items) {
      minVal = Math.min(minVal, it.minWhisker, it.q1, ...it.outliers);
      maxVal = Math.max(maxVal, it.maxWhisker, it.q3, ...it.outliers);
      if (it.mean !== null) {
        minVal = Math.min(minVal, it.mean);
        maxVal = Math.max(maxVal, it.mean);
      }
    }
    if (!Number.isFinite(minVal) || !Number.isFinite(maxVal)) return [0, 1] as [number, number];
    if (minVal === maxVal) return [minVal - 1, maxVal + 1] as [number, number];
    const pad = (maxVal - minVal) * 0.1;
    return [minVal - pad, maxVal + pad] as [number, number];
  }, [items]);

  if (items.length === 0) {
    return (
      <div className="flex h-[280px] items-center justify-center text-sm text-ink-muted">
        No box plot distribution data available for the selected columns.
      </div>
    );
  }

  const yScale = (val: number) => {
    const ratio = (val - domain[0]) / (domain[1] - domain[0]);
    return margin.top + plotH - ratio * plotH;
  };

  const tickCount = 6;
  const yTicks = Array.from({ length: tickCount }, (_, i) => {
    const v = domain[0] + ((domain[1] - domain[0]) * i) / (tickCount - 1);
    return v;
  });

  const step = plotW / items.length;
  const boxWidth = Math.min(54, Math.max(16, step * 0.56));

  return (
    <div className="relative w-full">
      <svg
        data-export-chart="true"
        viewBox={`0 0 ${width} ${height}`}
        className="h-auto w-full select-none"
        role="img"
        aria-label="Box and whisker plot"
      >
        {/* Horizontal gridlines & Y ticks */}
        {yTicks.map((t, i) => {
          const y = yScale(t);
          return (
            <g key={i}>
              <line
                x1={margin.left}
                x2={width - margin.right}
                y1={y}
                y2={y}
                stroke="var(--chart-grid)"
                strokeDasharray="3 3"
              />
              <text
                x={margin.left - 10}
                y={y + 4}
                textAnchor="end"
                fill="var(--chart-tick)"
                fontSize="11"
                fontFamily="JetBrains Mono, monospace"
              >
                {formatNumber(t, 2)}
              </text>
            </g>
          );
        })}

        {/* Axes */}
        <line
          x1={margin.left}
          x2={margin.left}
          y1={margin.top}
          y2={margin.top + plotH}
          stroke="var(--chart-axis)"
        />
        <line
          x1={margin.left}
          x2={width - margin.right}
          y1={margin.top + plotH}
          y2={margin.top + plotH}
          stroke="var(--chart-axis)"
        />

        {/* Y Axis label */}
        {yLabel && (
          <text
            transform={`rotate(-90)`}
            x={-(margin.top + plotH / 2)}
            y={18}
            textAnchor="middle"
            fill="var(--chart-tick)"
            fontSize="11"
            fontFamily="Inter, sans-serif"
          >
            {truncateLabel(yLabel, 36)}
          </text>
        )}

        {/* X Axis label */}
        {xLabel && (
          <text
            x={margin.left + plotW / 2}
            y={height - 10}
            textAnchor="middle"
            fill="var(--chart-tick)"
            fontSize="11"
            fontFamily="Inter, sans-serif"
          >
            {truncateLabel(xLabel, 48)}
          </text>
        )}

        {/* Legend */}
        <g transform={`translate(${width - margin.right - 210}, 10)`}>
          <rect x="0" y="2" width="12" height="8" rx="1" fill="rgba(59,130,246,0.28)" stroke="#3B82F6" />
          <text x="16" y="10" fill="var(--chart-tick)" fontSize="10.5">IQR (Q1–Q3)</text>
          <line x1="88" x2="100" y1="6" y2="6" stroke="var(--text-primary)" strokeWidth="2" />
          <text x="104" y="10" fill="var(--chart-tick)" fontSize="10.5">Median</text>
          <polygon points="154,2 158,6 154,10 150,6" fill="#F59E0B" />
          <text x="162" y="10" fill="var(--chart-tick)" fontSize="10.5">Mean</text>
        </g>

        {/* Boxes */}
        {items.map((item, idx) => {
          const cx = margin.left + step * idx + step / 2;
          const yMin = yScale(item.minWhisker);
          const yQ1 = yScale(item.q1);
          const yMed = yScale(item.median);
          const yQ3 = yScale(item.q3);
          const yMax = yScale(item.maxWhisker);
          const boxH = Math.max(2, yQ1 - yQ3);
          const isHovered = hovered?.item.label === item.label;

          return (
            <g
              key={`${item.label}-${idx}`}
              onMouseEnter={() => setHovered({ item, x: cx, y: yQ3 })}
              onMouseLeave={() => setHovered(null)}
              style={{ cursor: 'crosshair' }}
            >
              {/* Hover guide band */}
              <rect
                x={cx - step * 0.45}
                y={margin.top}
                width={step * 0.9}
                height={plotH}
                fill={isHovered ? 'rgba(59,130,246,0.06)' : 'transparent'}
              />
              {/* Whisker line */}
              <line x1={cx} x2={cx} y1={yMax} y2={yMin} stroke="var(--text-muted)" strokeWidth="1.5" />
              {/* Whisker caps */}
              <line
                x1={cx - boxWidth * 0.35}
                x2={cx + boxWidth * 0.35}
                y1={yMax}
                y2={yMax}
                stroke="var(--chart-tick)"
                strokeWidth="1.5"
              />
              <line
                x1={cx - boxWidth * 0.35}
                x2={cx + boxWidth * 0.35}
                y1={yMin}
                y2={yMin}
                stroke="var(--chart-tick)"
                strokeWidth="1.5"
              />
              {/* IQR Box */}
              <rect
                x={cx - boxWidth / 2}
                y={yQ3}
                width={boxWidth}
                height={boxH}
                rx="3"
                fill={isHovered ? 'rgba(59,130,246,0.38)' : 'rgba(59,130,246,0.22)'}
                stroke="#3B82F6"
                strokeWidth="1.5"
              />
              {/* Median line */}
              <line
                x1={cx - boxWidth / 2}
                x2={cx + boxWidth / 2}
                y1={yMed}
                y2={yMed}
                stroke="var(--text-primary)"
                strokeWidth="2.2"
              />
              {/* Mean diamond */}
              {item.mean !== null && (
                <polygon
                  points={`${cx},${yScale(item.mean) - 4} ${cx + 4},${yScale(item.mean)} ${cx},${yScale(item.mean) + 4} ${cx - 4},${yScale(item.mean)}`}
                  fill="#F59E0B"
                  stroke="var(--bg-canvas)"
                  strokeWidth="0.75"
                />
              )}
              {/* Outlier dots (cap to 40 for visual clarity) */}
              {item.outliers.slice(0, 40).map((ov, oi) => (
                <circle
                  key={oi}
                  cx={cx + ((oi % 5) - 2) * 2.2}
                  cy={yScale(ov)}
                  r="2.6"
                  fill="#EF4444"
                  fillOpacity="0.75"
                />
              ))}
              {/* Category label */}
              <text
                x={cx}
                y={margin.top + plotH + 18}
                textAnchor="middle"
                fill={isHovered ? 'var(--text-primary)' : 'var(--chart-tick)'}
                fontSize="11"
                fontFamily="Inter, sans-serif"
              >
                {truncateLabel(item.label, items.length > 8 ? 10 : 16)}
              </text>
            </g>
          );
        })}
      </svg>

      {/* Dynamic hover tooltip */}
      {hovered && (
        <div
          className="pointer-events-none absolute z-20 w-56 rounded-[6px] border border-border-strong bg-elevated p-3 text-xs shadow-xl"
          style={{
            left: `${Math.min(Math.max((hovered.x / width) * 100, 12), 72)}%`,
            top: `${Math.max((hovered.y / height) * 100 - 8, 4)}%`,
          }}
        >
          <div className="mb-1.5 font-semibold text-ink">{hovered.item.label}</div>
          <div className="grid grid-cols-2 gap-x-3 gap-y-1 font-mono tabular-nums text-[11px]">
            <span className="text-ink-muted">Max whisker</span>
            <span className="text-right text-ink">{formatNumber(hovered.item.maxWhisker)}</span>
            <span className="text-ink-muted">Q3 (75%)</span>
            <span className="text-right text-ink">{formatNumber(hovered.item.q3)}</span>
            <span className="text-ink-muted">Median</span>
            <span className="text-right font-semibold text-[#60A5FA]">{formatNumber(hovered.item.median)}</span>
            <span className="text-ink-muted">Q1 (25%)</span>
            <span className="text-right text-ink">{formatNumber(hovered.item.q1)}</span>
            <span className="text-ink-muted">Min whisker</span>
            <span className="text-right text-ink">{formatNumber(hovered.item.minWhisker)}</span>
            {hovered.item.mean !== null && (
              <>
                <span className="text-ink-muted">Mean</span>
                <span className="text-right text-[#FBBF24]">{formatNumber(hovered.item.mean)}</span>
              </>
            )}
            <span className="text-ink-muted">Outliers</span>
            <span className="text-right text-[#F87171]">{hovered.item.outlierCount}</span>
            {hovered.item.count !== undefined && (
              <>
                <span className="text-ink-muted">Count (n)</span>
                <span className="text-right text-ink-secondary">{hovered.item.count.toLocaleString()}</span>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
