import React from 'react';
import type { BoxPlotStats, HistogramBin } from '../../types/api';

export const MiniSparkHistogram: React.FC<{ bins: HistogramBin[]; height?: number }> = ({
  bins,
  height = 56,
}) => {
  if (!bins || bins.length === 0) {
    return (
      <div
        className="flex items-center justify-center rounded-[4px] bg-elevated text-[11px] text-ink-muted"
        style={{ height }}
      >
        No histogram
      </div>
    );
  }
  const maxCount = Math.max(...bins.map((b) => Number(b.count) || 0), 1);
  const width = 200;
  const barW = width / bins.length;

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="w-full" style={{ height }} aria-hidden="true">
      {bins.map((b, i) => {
        const h = Math.max(2, ((Number(b.count) || 0) / maxCount) * (height - 6));
        return (
          <rect
            key={i}
            x={i * barW + 1}
            y={height - h - 2}
            width={Math.max(1, barW - 2)}
            height={h}
            rx="1"
            fill="#3B82F6"
            fillOpacity="0.82"
          />
        );
      })}
      <line x1="0" x2={width} y1={height - 1} y2={height - 1} stroke="var(--chart-axis)" />
    </svg>
  );
};

export const MiniBoxPlot: React.FC<{ stats?: BoxPlotStats | null }> = ({ stats }) => {
  if (!stats) return null;
  const minW = stats.min_whisker ?? stats.lower_whisker ?? stats.min ?? stats.q1;
  const maxW = stats.max_whisker ?? stats.upper_whisker ?? stats.max ?? stats.q3;
  const span = maxW - minW;
  if (!Number.isFinite(minW) || !Number.isFinite(maxW) || span <= 0) return null;

  const x = (v: number) => 8 + Math.max(0, Math.min(1, (v - minW) / span)) * 184;

  return (
    <svg viewBox="0 0 200 28" className="h-7 w-full" aria-hidden="true">
      <line x1={x(minW)} x2={x(maxW)} y1="14" y2="14" stroke="var(--text-muted)" strokeWidth="1.5" />
      <line x1={x(minW)} x2={x(minW)} y1="9" y2="19" stroke="var(--chart-tick)" strokeWidth="1.5" />
      <line x1={x(maxW)} x2={x(maxW)} y1="9" y2="19" stroke="var(--chart-tick)" strokeWidth="1.5" />
      <rect
        x={x(stats.q1)}
        y="6"
        width={Math.max(2, x(stats.q3) - x(stats.q1))}
        height="16"
        rx="2"
        fill="rgba(59,130,246,0.28)"
        stroke="#3B82F6"
        strokeWidth="1.2"
      />
      <line
        x1={x(stats.median)}
        x2={x(stats.median)}
        y1="6"
        y2="22"
        stroke="var(--text-primary)"
        strokeWidth="2"
      />
      {stats.mean !== null && stats.mean !== undefined && Number.isFinite(stats.mean) && (
        <circle cx={x(stats.mean)} cy="14" r="2.5" fill="#F59E0B" />
      )}
    </svg>
  );
};
