import React, { useMemo, useState } from 'react';
import { correlationStrengthLabel, formatPValue, truncateLabel } from '../../utils/format';

interface CorrMatrixNormalized {
  columns: string[];
  values: (number | null)[][];
  pValues: (number | null)[][];
}

function normalizeCorrelationData(raw: unknown): CorrMatrixNormalized {
  if (!raw) return { columns: [], values: [], pValues: [] };

  // Shape 1: Array of { x, y, value, p_value }
  if (Array.isArray(raw)) {
    const cols: string[] = [];
    const seen = new Set<string>();
    const map = new Map<string, { r: number | null; p: number | null }>();
    for (const item of raw) {
      if (!item || typeof item !== 'object') continue;
      const o = item as Record<string, unknown>;
      const x = String(o.x ?? o.col_a ?? o.column_a ?? o.col ?? '');
      const y = String(o.y ?? o.col_b ?? o.column_b ?? o.row ?? '');
      if (!x || !y) continue;
      if (!seen.has(x)) {
        seen.add(x);
        cols.push(x);
      }
      if (!seen.has(y)) {
        seen.add(y);
        cols.push(y);
      }
      const rRaw = o.value ?? o.r ?? o.pearson_r ?? o.correlation;
      const pRaw = o.p_value ?? o.pearson_p ?? o.p;
      const r = rRaw === null || rRaw === undefined || !Number.isFinite(Number(rRaw)) ? null : Number(rRaw);
      const p = pRaw === null || pRaw === undefined || !Number.isFinite(Number(pRaw)) ? null : Number(pRaw);
      map.set(`${y}||${x}`, { r, p });
    }
    const values = cols.map((y) =>
      cols.map((x) => {
        const hit = map.get(`${y}||${x}`);
        if (hit) return hit.r;
        return x === y ? 1 : null;
      }),
    );
    const pValues = cols.map((y) => cols.map((x) => map.get(`${y}||${x}`)?.p ?? null));
    return { columns: cols, values, pValues };
  }

  // Shape 2: Object { columns, pearson_matrix / matrix, p_value_matrix }
  if (typeof raw === 'object') {
    const o = raw as Record<string, unknown>;
    const matrixObj = (o.pearson_matrix || o.matrix || o.spearman_matrix) as
      | Record<string, Record<string, number | null>>
      | undefined;
    const pObj = o.p_value_matrix as Record<string, Record<string, number | null>> | undefined;
    if (matrixObj && typeof matrixObj === 'object') {
      const cols = Array.isArray(o.columns) && o.columns.length > 0
        ? o.columns.map(String)
        : Object.keys(matrixObj);
      const values = cols.map((r) =>
        cols.map((c) => {
          const v = matrixObj[r]?.[c];
          return v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v);
        }),
      );
      const pValues = cols.map((r) =>
        cols.map((c) => {
          const v = pObj?.[r]?.[c];
          return v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v);
        }),
      );
      return { columns: cols, values, pValues };
    }
  }

  return { columns: [], values: [], pValues: [] };
}

/** Diverging palette: strong negative (#EF4444 / #DC2626) -> neutral slate (var(--bg-elevated)) -> strong positive (#3B82F6) */
function correlationColor(r: number | null): string {
  if (r === null || !Number.isFinite(r)) return 'var(--bg-elevated)';
  const clamped = Math.max(-1, Math.min(1, r));
  if (clamped >= 0) {
    const k = clamped;
    const red = Math.round(23 + k * (37 - 23));
    const green = Math.round(30 + k * (130 - 30));
    const blue = Math.round(43 + k * (246 - 43));
    return `rgb(${red},${green},${blue})`;
  }
  const k = Math.abs(clamped);
  const red = Math.round(23 + k * (239 - 23));
  const green = Math.round(30 + k * (68 - 30));
  const blue = Math.round(43 + k * (68 - 43));
  return `rgb(${red},${green},${blue})`;
}

export const CorrelationMatrixSvg: React.FC<{
  data: unknown;
  maxCols?: number;
}> = ({ data, maxCols = 14 }) => {
  const normalized = useMemo(() => normalizeCorrelationData(data), [data]);
  const [hovered, setHovered] = useState<{
    row: string;
    col: string;
    r: number | null;
    p: number | null;
    px: number;
    py: number;
  } | null>(null);

  const columns = normalized.columns.slice(0, maxCols);
  const n = columns.length;

  if (n < 2) {
    return (
      <div className="flex h-[240px] items-center justify-center text-sm text-ink-muted">
        At least two numeric columns are required to display a correlation matrix.
      </div>
    );
  }

  const cellSize = n <= 6 ? 68 : n <= 9 ? 54 : 44;
  const margin = { top: 36, right: 24, bottom: 100, left: 136 };
  const plotSize = cellSize * n;
  const width = margin.left + plotSize + margin.right;
  const height = margin.top + plotSize + margin.bottom;

  return (
    <div className="relative w-full overflow-x-auto">
      <svg
        data-export-chart="true"
        viewBox={`0 0 ${width} ${height}`}
        className="mx-auto h-auto max-w-full select-none"
        style={{ minWidth: Math.min(width, 460) }}
        role="img"
        aria-label="Correlation matrix heatmap"
      >
        <defs>
          <linearGradient id="kingsiq-corr-scale" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#EF4444" />
            <stop offset="50%" stopColor="var(--chart-tooltip-bg)" />
            <stop offset="100%" stopColor="#2582F6" />
          </linearGradient>
        </defs>

        {/* Legend */}
        <g transform={`translate(${margin.left}, 8)`}>
          <text x="0" y="10" fill="var(--chart-tick)" fontSize="10" fontFamily="JetBrains Mono, monospace">
            -1.0
          </text>
          <rect x="30" y="2" width="120" height="8" rx="2" fill="url(#kingsiq-corr-scale)" stroke="var(--chart-axis)" strokeWidth="0.6" />
          <text x="156" y="10" fill="var(--chart-tick)" fontSize="10" fontFamily="JetBrains Mono, monospace">
            +1.0
          </text>
        </g>

        {/* Matrix cells */}
        {columns.map((rowName, r) =>
          columns.map((colName, c) => {
            const val = normalized.values[r]?.[c] ?? null;
            const pVal = normalized.pValues[r]?.[c] ?? null;
            const x = margin.left + c * cellSize;
            const y = margin.top + r * cellSize;
            const isHovered = hovered?.row === rowName && hovered?.col === colName;
            const absVal = val === null ? 0 : Math.abs(val);
            const textColor = absVal >= 0.45 ? '#FFFFFF' : 'var(--text-primary)';

            return (
              <g
                key={`${r}-${c}`}
                onMouseEnter={() =>
                  setHovered({
                    row: rowName,
                    col: colName,
                    r: val,
                    p: pVal,
                    px: x + cellSize / 2,
                    py: y,
                  })
                }
                onMouseLeave={() => setHovered(null)}
                style={{ cursor: 'crosshair' }}
              >
                <rect
                  x={x + 1.5}
                  y={y + 1.5}
                  width={cellSize - 3}
                  height={cellSize - 3}
                  rx="3"
                  fill={correlationColor(val)}
                  stroke={isHovered ? 'var(--text-primary)' : 'var(--bg-canvas)'}
                  strokeWidth={isHovered ? 1.8 : 0.6}
                />
                <text
                  x={x + cellSize / 2}
                  y={y + cellSize / 2 + 4}
                  textAnchor="middle"
                  fill={r === c ? 'var(--text-primary)' : textColor}
                  fontSize={n <= 8 ? '11' : '9.5'}
                  fontFamily="JetBrains Mono, monospace"
                  fontWeight={absVal >= 0.5 ? '600' : '400'}
                >
                  {val === null ? '—' : val.toFixed(2)}
                </text>
              </g>
            );
          }),
        )}

        {/* Row labels */}
        {columns.map((name, r) => (
          <text
            key={`row-${name}`}
            x={margin.left - 10}
            y={margin.top + r * cellSize + cellSize / 2 + 4}
            textAnchor="end"
            fill={hovered?.row === name ? 'var(--text-primary)' : 'var(--chart-tick)'}
            fontSize="11"
            fontFamily="Inter, sans-serif"
          >
            {truncateLabel(name, 18)}
          </text>
        ))}

        {/* Column labels */}
        {columns.map((name, c) => {
          const lx = margin.left + c * cellSize + cellSize / 2;
          const ly = margin.top + plotSize + 14;
          return (
            <text
              key={`col-${name}`}
              transform={`translate(${lx},${ly}) rotate(-38)`}
              textAnchor="end"
              fill={hovered?.col === name ? 'var(--text-primary)' : 'var(--chart-tick)'}
              fontSize="11"
              fontFamily="Inter, sans-serif"
            >
              {truncateLabel(name, 18)}
            </text>
          );
        })}
      </svg>

      {hovered && (
        <div
          className="pointer-events-none absolute z-20 w-52 rounded-[6px] border border-border-strong bg-elevated p-2.5 text-xs shadow-xl"
          style={{
            left: `${Math.min(Math.max((hovered.px / width) * 100, 10), 70)}%`,
            top: `${Math.max((hovered.py / height) * 100 - 8, 2)}%`,
          }}
        >
          <div className="truncate font-semibold text-ink">{hovered.row}</div>
          <div className="truncate text-[11px] text-ink-secondary">vs {hovered.col}</div>
          <div className="mt-2 grid grid-cols-2 gap-1 font-mono text-[11px] tabular-nums">
            <span className="text-ink-muted">r</span>
            <span className="text-right font-semibold text-ink">
              {hovered.r === null ? '—' : hovered.r.toFixed(4)}
            </span>
            <span className="text-ink-muted">Strength</span>
            <span className="text-right text-[#60A5FA]">{correlationStrengthLabel(hovered.r)}</span>
            {hovered.p !== null && (
              <>
                <span className="text-ink-muted">p-value</span>
                <span className="text-right text-ink-secondary">{formatPValue(hovered.p)}</span>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
