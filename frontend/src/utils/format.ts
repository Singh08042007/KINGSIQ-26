import type { SemanticType } from '../types/api';

export function formatNumber(value: number | string | null | undefined, digits = 2): string {
  if (value === null || value === undefined || value === '') return '—';
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return String(value);
  const abs = Math.abs(num);
  if (abs >= 1_000_000_000) return `${(num / 1_000_000_000).toFixed(2)}B`;
  if (abs >= 1_000_000) return `${(num / 1_000_000).toFixed(2)}M`;
  if (abs > 0 && abs < 0.001) return num.toExponential(2);
  if (Number.isInteger(num)) return num.toLocaleString('en-US');
  return num.toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: digits,
  });
}

export function formatInteger(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return Math.round(value).toLocaleString('en-US');
}

export function formatPercent(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return `${value.toFixed(digits)}%`;
}

export function formatPValue(p: number | null | undefined): string {
  if (p === null || p === undefined || !Number.isFinite(p)) return '—';
  if (p < 0.0001) return '<0.0001';
  return p.toFixed(4);
}

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes)) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function semanticTypeLabel(type: SemanticType | string): string {
  switch (type) {
    case 'numeric_continuous':
      return 'Continuous';
    case 'numeric_discrete':
      return 'Discrete';
    case 'categorical':
      return 'Categorical';
    case 'datetime':
      return 'Date / Time';
    case 'boolean':
      return 'Boolean';
    case 'text':
      return 'Text';
    case 'identifier':
      return 'ID';
    case 'empty':
      return 'Empty';
    default:
      return type || 'Unknown';
  }
}

export function semanticTypeTone(
  type: SemanticType | string,
): 'blue' | 'emerald' | 'amber' | 'slate' | 'rose' {
  switch (type) {
    case 'numeric_continuous':
    case 'numeric_discrete':
      return 'blue';
    case 'datetime':
      return 'emerald';
    case 'categorical':
    case 'boolean':
      return 'amber';
    case 'empty':
      return 'rose';
    default:
      return 'slate';
  }
}

export function isNumericType(type?: string): boolean {
  return type === 'numeric_continuous' || type === 'numeric_discrete';
}

export function correlationStrengthLabel(r: number | null | undefined): string {
  if (r === null || r === undefined || !Number.isFinite(r)) return 'Unknown';
  const abs = Math.abs(r);
  if (abs >= 0.8) return 'Very Strong';
  if (abs >= 0.6) return 'Strong';
  if (abs >= 0.4) return 'Moderate';
  if (abs >= 0.2) return 'Weak';
  return 'Negligible';
}

export function sanitizeFilename(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9-_]+/g, '-').replace(/^-+|-+$/g, '') || 'kingsiq-chart';
}

export function truncateLabel(val: unknown, maxLen = 20): string {
  const s = val === null || val === undefined ? '—' : String(val);
  return s.length > maxLen ? `${s.slice(0, maxLen - 1)}…` : s;
}

/**
 * Find the primary SVG inside a chart container, serialize it with explicit
 * computed dimensions/background, and trigger download as SVG.
 */
export function downloadContainerSvg(container: HTMLElement | null, filename: string): boolean {
  if (!container) return false;
  const svg =
    container.querySelector<SVGSVGElement>('svg[data-export-chart="true"]') ||
    container.querySelector<SVGSVGElement>('svg.recharts-surface') ||
    container.querySelector<SVGSVGElement>('svg');
  if (!svg) return false;

  const cloned = svg.cloneNode(true) as SVGSVGElement;
  const rect = svg.getBoundingClientRect();
  const width = Math.max(Math.round(rect.width), Number(svg.getAttribute('width')) || 800);
  const height = Math.max(Math.round(rect.height), Number(svg.getAttribute('height')) || 420);

  cloned.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  cloned.setAttribute('width', String(width));
  cloned.setAttribute('height', String(height));
  if (!cloned.getAttribute('viewBox')) {
    cloned.setAttribute('viewBox', `0 0 ${width} ${height}`);
  }

  // Insert solid obsidian backdrop rect so exported SVG looks crisp standalone
  const bg = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
  bg.setAttribute('width', '100%');
  bg.setAttribute('height', '100%');
  bg.setAttribute('fill', '#11161F');
  cloned.insertBefore(bg, cloned.firstChild);

  const serializer = new XMLSerializer();
  const source = serializer.serializeToString(cloned);
  const blob = new Blob([`<?xml version="1.0" encoding="utf-8"?>\n${source}`], {
    type: 'image/svg+xml;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${sanitizeFilename(filename)}.svg`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
  return true;
}

/**
 * Render the chart SVG onto a high-DPI canvas and download as PNG.
 */
export function downloadContainerPng(container: HTMLElement | null, filename: string, scale = 2): Promise<boolean> {
  return new Promise((resolve) => {
    if (!container) {
      resolve(false);
      return;
    }
    const svg =
      container.querySelector<SVGSVGElement>('svg[data-export-chart="true"]') ||
      container.querySelector<SVGSVGElement>('svg.recharts-surface') ||
      container.querySelector<SVGSVGElement>('svg');
    if (!svg) {
      resolve(false);
      return;
    }

    const rect = svg.getBoundingClientRect();
    const width = Math.max(Math.round(rect.width), Number(svg.getAttribute('width')) || 800);
    const height = Math.max(Math.round(rect.height), Number(svg.getAttribute('height')) || 420);

    const cloned = svg.cloneNode(true) as SVGSVGElement;
    cloned.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    cloned.setAttribute('width', String(width));
    cloned.setAttribute('height', String(height));
    if (!cloned.getAttribute('viewBox')) {
      cloned.setAttribute('viewBox', `0 0 ${width} ${height}`);
    }

    // Inline computed font family for canvas consistency
    cloned.style.fontFamily = 'Inter, system-ui, sans-serif';

    const bg = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    bg.setAttribute('width', '100%');
    bg.setAttribute('height', '100%');
    bg.setAttribute('fill', '#11161F');
    cloned.insertBefore(bg, cloned.firstChild);

    const source = new XMLSerializer().serializeToString(cloned);
    const img = new Image();
    const svgBlob = new Blob([source], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);

    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = width * scale;
      canvas.height = height * scale;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        URL.revokeObjectURL(url);
        resolve(false);
        return;
      }
      ctx.fillStyle = '#11161F';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.scale(scale, scale);
      ctx.drawImage(img, 0, 0, width, height);
      URL.revokeObjectURL(url);

      canvas.toBlob((blob) => {
        if (!blob) {
          resolve(false);
          return;
        }
        const pngUrl = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = pngUrl;
        link.download = `${sanitizeFilename(filename)}.png`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(pngUrl);
        resolve(true);
      }, 'image/png');
    };

    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(false);
    };

    img.src = url;
  });
}

export const CHART_PALETTE = [
  '#3B82F6',
  '#10B981',
  '#F59E0B',
  '#38BDF8',
  '#F97316',
  '#94A3B8',
  '#14B8A6',
  '#E11D48',
];
