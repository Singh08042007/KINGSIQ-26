import React, { useMemo, useState } from 'react';
import { formatNumber, truncateLabel } from '../../utils/format';

interface HeatmapCell {
  x: string;
  y: string;
  value: number | null;
}

interface NormalizedHeatmap {
  xLabels: string[];
  yLabels: string[];
  matrix: (number | null)[][];
  minVal: number;
  maxVal: number;
}

function normalizeHeatmapData(raw: unknown): NormalizedHeatmap {
  const empty: NormalizedHeatmap = { xLabels: [], yLabels: [], matrix: [], minVal: 0, maxVal: 1 };
  if (!raw) return empty;

  const cells: HeatmapCell[] = [];

  if (Array.isArray(raw)) {
    for (const row of raw) {
      if (!row || typeof row !== 'object') continue;
      const o = row as Record<string, unknown>;
      const x = o.x ?? o.col ?? o.column ?? o.x_label ?? o.category;
      const y = o.y ?? o.row ?? o.y_label ?? o.group;
      const v = o.value ?? o.z ?? o.count ?? o.score;
      if (x !== undefined && y !== undefined) {
        const num = v === null || v === undefined ? null : Number(v);
        cells.push({
          x: String(x),
          y: String(y),
          value: num !== null && Number.isFinite(num) ? num : null,
        });
      }
    }
  } else if (typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    if (Array.isArray(obj.x_labels) && Array.isArray(obj.y_labels) && Array.isArray(obj.values)) {
      const xLabels = obj.x_labels.map(String);
      const yLabels = obj.y_labels.map(String);
      const values = obj.values as unknown[][];
      let minVal = Infinity;
      let maxVal = -Infinity;
      const matrix = yLabels.map((_, r) =>
        xLabels.map((_, c) => {
          const rawV = values[r]?.[c];
          const num = rawV === null || rawV === undefined ? null : Number(rawV);
          if (num !== null && Number.isFinite(num)) {
            minVal = Math.min(minVal, num);
            maxVal = Math.max(maxVal, num);
            return num;
          }
          return null;
        }),
      );
      return {
        xLabels,
        yLabels,
        matrix,
        minVal: Number.isFinite(minVal) ? minVal : 0,
        maxVal: Number.isFinite(maxVal) ? maxVal : 1,
      };
    }
  }

  if (cells.length === 0) return empty;
  const xLabels = Array.from(new Set(cells.map((c) => c.x)));
  const yLabels = Array.from(new Set(cells.map((c) => c.y)));
  const map = new Map<string, number | null>();
  let minVal = Infinity;
  let maxVal = -Infinity;
  for (const c of cells) {
    map.set(`${c.y}||${c.x}`, c.value);
    if (c.value !== null) {
      minVal = Math.min(minVal, c.value);
      maxVal = Math.max(maxVal, c.value);
    }
  }
  const matrix = yLabels.map((y) => xLabels.map((x) => map.get(`${y}||${x}`) ?? null));
  return {
    xLabels,
    yLabels,
    matrix,
    minVal: Number.isFinite(minVal) ? minVal : 0,
    maxVal: Number.isFinite(maxVal) ? maxVal : 1,
  };
}

function interpolateHeatColor(t: number): string {
  // Deep slate (var(--bg-surface)) -> Steel Blue (#1D4ED8) -> Bright Cyan/Blue (#38BDF8) -> Emerald (#10B981) -> Amber (#F59E0B)
  const clamped = Math.max(0, Math.min(1, t));
  if (clamped < 0.35) {
    const k = clamped / 0.35;
    const r = Math.round(17 + k * (29 - 17));
    const g = Math.round(25 + k * (78 - 25));
    const b = Math.round(39 + k * (190 - 39));
    return `rgb(${r},${g},${b})`;
  }
  if (clamped < 0.7) {
    const k = (clamped - 0.35) / 0.35;
    const r = Math.round(29 + k * (16 - 29));
    const g = Math.round(78 + k * (185 - 78));
    const b = Math.round(190 + k * (129 - 190));
    return `rgb(${r},${g},${b})`;
  }
  const k = (clamped - 0.7) / 0.3;
  const r = Math.round(16 + k * (245 - 16));
  const g = Math.round(185 + k * (158 - 185));
  const b = Math.round(129 + k * (11 - 129));
  return `rgb(${r},${g},${b})`;
}

export const HeatmapSvg: React.FC<{
  data: unknown;
  height?: number;
  xLabel?: string;
  yLabel?: string;
}> = ({ data, height = 400, xLabel, yLabel }) => {
  const { xLabels, yLabels, matrix, minVal, maxVal } = useMemo(
    () => normalizeHeatmapData(data),
    [data],
  );
  const [hovered, setHovered] = useState<{
    x: string;
    y: string;
    value: number | null;
    px: number;
    py: number;
  } | null>(null);

  if (xLabels.length === 0 || yLabels.length === 0) {
    return (
      <div className="flex h-[280px] items-center justify-center text-sm text-ink-muted">
        No 2D matrix data available for heatmap rendering.
      </div>
    );
  }

  const width = 820;
  const margin = { top: 24, right: 32, bottom: 96, left: 132 };
  const plotW = width - margin.left - margin.right;
  const plotH = Math.max(240, height - margin.top - margin.bottom);
  const svgHeight = plotH + margin.top + margin.bottom;
  const cellW = plotW / xLabels.length;
  const cellH = plotH / yLabels.length;
  const range = maxVal - minVal || 1;
  const showText = cellW >= 42 && cellH >= 24 && xLabels.length * yLabels.length <= 144;

  return (
    <div className="relative w-full overflow-x-auto">
      <svg
        data-export-chart="true"
        viewBox={`0 0 ${width} ${svgHeight}`}
        className="h-auto w-full min-w-[540px] select-none"
        role="img"
        aria-label="2D intensity heatmap"
      >
        <defs>
          <linearGradient id="kingsiq-heat-legend" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor={interpolateHeatColor(0)} />
            <stop offset="35%" stopColor={interpolateHeatColor(0.35)} />
            <stop offset="70%" stopColor={interpolateHeatColor(0.7)} />
            <stop offset="100%" stopColor={interpolateHeatColor(1)} />
          </linearGradient>
        </defs>

        {/* Cells */}
        {yLabels.map((yl, r) =>
          xLabels.map((xl, c) => {
            const val = matrix[r]?.[c] ?? null;
            const norm = val === null ? 0 : (val - minVal) / range;
            const fill = val === null ? 'var(--bg-elevated)' : interpolateHeatColor(norm);
            const cx = margin.left + c * cellW;
            const cy = margin.top + r * cellH;
            const isHovered = hovered?.x === xl && hovered?.y === yl;
            const textColor = val !== null && norm > 0.62 ? 'var(--bg-canvas)' : 'var(--text-primary)';

            return (
              <g
                key={`${r}-${c}`}
                onMouseEnter={() => setHovered({ x: xl, y: yl, value: val, px: cx + cellW / 2, py: cy })}
                onMouseLeave={() => setHovered(null)}
                style={{ cursor: 'crosshair' }}
              >
                <rect
                  x={cx + 1}
                  y={cy + 1}
                  width={Math.max(1, cellW - 2)}
                  height={Math.max(1, cellH - 2)}
                  rx="2"
                  fill={fill}
                  stroke={isHovered ? 'var(--text-primary)' : 'var(--bg-canvas)'}
                  strokeWidth={isHovered ? 1.8 : 0.6}
                />
                {showText && val !== null && (
                  <text
                    x={cx + cellW / 2}
                    y={cy + cellH / 2 + 3.5}
                    textAnchor="middle"
                    fill={textColor}
                    fontSize="10"
                    fontFamily="JetBrains Mono, monospace"
                    fontWeight="500"
                  >
                    {formatNumber(val, 1)}
                  </text>
                )}
              </g>
            );
          }),
        )}

        {/* Y labels */}
        {yLabels.map((yl, r) => (
          <text
            key={r}
            x={margin.left - 10}
            y={margin.top + r * cellH + cellH / 2 + 4}
            textAnchor="end"
            fill={hovered?.y === yl ? 'var(--text-primary)' : 'var(--chart-tick)'}
            fontSize="11"
            fontFamily="Inter, sans-serif"
          >
            {truncateLabel(yl, 18)}
          </text>
        ))}

        {/* X labels */}
        {xLabels.map((xl, c) => {
          const x = margin.left + c * cellW + cellW / 2;
          const y = margin.top + plotH + 14;
          return (
            <text
              key={c}
              transform={`translate(${x},${y}) rotate(-32)`}
              textAnchor="end"
              fill={hovered?.x === xl ? 'var(--text-primary)' : 'var(--chart-tick)'}
              fontSize="10.5"
              fontFamily="Inter, sans-serif"
            >
              {truncateLabel(xl, 16)}
            </text>
          );
        })}

        {/* Axis titles */}
        {xLabel && (
          <text
            x={margin.left + plotW / 2}
            y={svgHeight - 10}
            textAnchor="middle"
            fill="var(--text-muted)"
            fontSize="11"
          >
            {truncateLabel(xLabel, 40)}
          </text>
        )}
        {yLabel && (
          <text
            transform="rotate(-90)"
            x={-(margin.top + plotH / 2)}
            y={18}
            textAnchor="middle"
            fill="var(--text-muted)"
            fontSize="11"
          >
            {truncateLabel(yLabel, 34)}
          </text>
        )}

        {/* Color legend bar */}
        <g transform={`translate(${width - margin.right - 180}, 4)`}>
          <text x="0" y="10" fill="var(--text-muted)" fontSize="10" fontFamily="JetBrains Mono, monospace">
            {formatNumber(minVal, 1)}
          </text>
          <rect x="42" y="2" width="96" height="8" rx="2" fill="url(#kingsiq-heat-legend)" />
          <text x="144" y="10" fill="var(--text-muted)" fontSize="10" fontFamily="JetBrains Mono, monospace">
            {formatNumber(maxVal, 1)}
          </text>
        </g>
      </svg>

      {hovered && (
        <div
          className="pointer-events-none absolute z-20 rounded-[6px] border border-border-strong bg-elevated px-3 py-2 text-xs shadow-xl"
          style={{
            left: `${Math.min(Math.max((hovered.px / width) * 100, 8), 75)}%`,
            top: `${Math.max((hovered.py / svgHeight) * 100 - 12, 2)}%`,
          }}
        >
          <div className="font-medium text-ink">
            {hovered.y} <span className="text-ink-muted">×</span> {hovered.x}
          </div>
          <div className="mt-1 font-mono text-[11px] tabular-nums text-[#60A5FA]">
            Value: {hovered.value === null ? '—' : formatNumber(hovered.value, 3)}
          </div>
        </div>
      )}
    </div>
  );
};
