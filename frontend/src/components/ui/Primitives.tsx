import React from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';

export type BadgeTone =
  | 'crimson'
  | 'gold'
  | 'silver'
  | 'win'
  | 'warn'
  | 'danger'
  | 'info'
  | 'neutral'
  | 'blue'
  | 'emerald'
  | 'amber'
  | 'rose'
  | 'slate';

const BADGE_MAP: Record<BadgeTone, string> = {
  crimson: 'bg-brand-crimson-soft text-[color:var(--brand-crimson-text)] border-brand-crimson-border',
  gold: 'bg-brand-gold-soft text-brand-gold border-brand-gold-border',
  silver: 'bg-brand-silver-soft text-ink-secondary border-border-strong',
  win: 'bg-status-win-soft text-status-win border-status-win/30',
  warn: 'bg-status-warn-soft text-status-warn border-status-warn/30',
  danger: 'bg-status-danger-soft text-status-danger border-status-danger/30',
  info: 'bg-status-info-soft text-status-info border-status-info/30',
  neutral: 'bg-subtle text-ink-secondary border-border-subtle',
  // Legacy aliases
  blue: 'bg-status-info-soft text-status-info border-status-info/30',
  emerald: 'bg-status-win-soft text-status-win border-status-win/30',
  amber: 'bg-status-warn-soft text-status-warn border-status-warn/30',
  rose: 'bg-status-danger-soft text-status-danger border-status-danger/30',
  slate: 'bg-subtle text-ink-secondary border-border-subtle',
};

export const Badge: React.FC<{
  tone?: BadgeTone;
  children: React.ReactNode;
  className?: string;
}> = ({ tone = 'neutral', children, className = '' }) => (
  <span
    className={`inline-flex items-center gap-1 rounded-[5px] border px-2 py-0.5 text-[11px] font-semibold leading-4 whitespace-nowrap ${BADGE_MAP[tone]} ${className}`}
  >
    {children}
  </span>
);

export const RoleBadge: React.FC<{ role: string; className?: string }> = ({ role, className }) => {
  const tone: BadgeTone =
    role === 'Batter'
      ? 'crimson'
      : role === 'Wicket-Keeper'
        ? 'info'
        : role === 'All-Rounder'
          ? 'gold'
          : role === 'Bowler'
            ? 'win'
            : 'neutral';
  return (
    <Badge tone={tone} className={className}>
      {role}
    </Badge>
  );
};

export const AvailabilityBadge: React.FC<{ status: string }> = ({ status }) => {
  const s = (status || 'Available').toLowerCase();
  if (s === 'available') return <Badge tone="win">Available</Badge>;
  if (s === 'doubtful') return <Badge tone="warn">Doubtful</Badge>;
  if (s === 'injured') return <Badge tone="danger">Injured</Badge>;
  if (s === 'unavailable') return <Badge tone="neutral">Unavailable</Badge>;
  return <Badge tone="neutral">{status}</Badge>;
};

export const StatusBadge: React.FC<{ status: string }> = ({ status }) => {
  const s = (status || '').toLowerCase();
  if (s === 'completed') return <Badge tone="win">Completed</Badge>;
  if (s === 'live') {
    return (
      <Badge tone="crimson">
        <span className="h-1.5 w-1.5 rounded-full bg-brand-crimson animate-live-dot" aria-hidden="true" />
        Live
      </Badge>
    );
  }
  if (s === 'running' || s === 'processing') return <Badge tone="info">Running</Badge>;
  if (s === 'scheduled' || s === 'pending' || s === 'queued') {
    return <Badge tone="warn">{status}</Badge>;
  }
  if (s === 'failed' || s === 'error') return <Badge tone="danger">Failed</Badge>;
  return <Badge tone="neutral">{status || 'Unknown'}</Badge>;
};

export const Button: React.FC<
  React.ButtonHTMLAttributes<HTMLButtonElement> & {
    variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'outline';
    size?: 'sm' | 'md' | 'lg';
  }
> = ({ variant = 'secondary', size = 'md', className = '', type = 'button', ...props }) => {
  const variants: Record<string, string> = {
    primary:
      'bg-brand-crimson text-white border border-transparent shadow-[0_2px_12px_rgba(217,30,42,0.32),inset_0_1px_0_rgba(255,255,255,0.18)] hover:bg-brand-crimson-hover hover:shadow-[0_4px_16px_rgba(217,30,42,0.42)] active:scale-[0.985] disabled:bg-subtle disabled:text-ink-secondary disabled:border-border-strong disabled:shadow-none disabled:opacity-75 disabled:cursor-not-allowed',
    secondary:
      'bg-elevated text-ink border border-border-subtle hover:bg-subtle hover:border-border-strong active:scale-[0.985] disabled:text-ink-muted disabled:opacity-70 disabled:cursor-not-allowed',
    outline:
      'bg-transparent text-ink border border-border-strong hover:bg-subtle active:scale-[0.985] disabled:text-ink-muted disabled:opacity-70 disabled:cursor-not-allowed',
    ghost:
      'bg-transparent text-ink-secondary border border-transparent hover:bg-subtle hover:text-ink active:scale-[0.985] disabled:text-ink-muted disabled:opacity-60 disabled:cursor-not-allowed',
    danger:
      'bg-status-danger-soft text-status-danger border border-status-danger/35 hover:bg-status-danger hover:text-white active:scale-[0.985] disabled:opacity-50 disabled:cursor-not-allowed',
  };

  const sizes: Record<string, string> = {
    sm: 'h-8 px-2.5 text-xs gap-1.5 rounded-[6px]',
    md: 'h-9 px-3.5 text-[13px] gap-2 rounded-[7px]',
    lg: 'h-10 px-5 text-sm gap-2 rounded-[8px]',
  };

  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center font-semibold transition-control whitespace-nowrap ${variants[variant]} ${sizes[size]} ${className}`}
      {...props}
    />
  );
};

export const Surface: React.FC<{
  children: React.ReactNode;
  className?: string;
  padded?: boolean;
  variant?: 'default' | 'elevated' | 'accent' | 'interactive';
}> = ({ children, className = '', padded = false, variant = 'default' }) => {
  const variantClass =
    variant === 'elevated'
      ? 'surface-elevated'
      : variant === 'accent'
        ? 'pbks-broadcast-banner'
        : variant === 'interactive'
          ? 'surface-card transition-control hover:border-border-strong'
          : 'surface-card';
  return (
    <div className={`${variantClass} rounded-[10px] ${padded ? 'p-5' : ''} ${className}`}>
      {children}
    </div>
  );
};

export const SectionHeader: React.FC<{
  eyebrow?: string;
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
  className?: string;
}> = ({ eyebrow, title, subtitle, action, className = '' }) => (
  <div className={`flex flex-wrap items-end justify-between gap-3 ${className}`}>
    <div className="min-w-0">
      {eyebrow && (
        <div className="mb-0.5 font-mono text-[10.5px] font-semibold uppercase tracking-[0.08em] text-brand-gold">
          {eyebrow}
        </div>
      )}
      <h2 className="font-display text-[22px] font-bold leading-tight text-ink">{title}</h2>
      {subtitle && <p className="mt-0.5 text-[12.5px] text-ink-secondary">{subtitle}</p>}
    </div>
    {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
  </div>
);

export const KpiCard: React.FC<{
  label: string;
  value: string | number;
  subtext?: string;
  icon?: React.ReactNode;
  accent?: 'crimson' | 'gold' | 'win' | 'warn' | 'info' | 'neutral';
  delta?: string;
  deltaTone?: BadgeTone;
  className?: string;
}> = ({
  label,
  value,
  subtext,
  icon,
  accent = 'neutral',
  delta,
  deltaTone,
  className = '',
}) => {
  const accentEdge =
    accent === 'crimson'
      ? 'border-t-2 border-t-brand-crimson'
      : accent === 'gold'
        ? 'border-t-2 border-t-brand-gold'
        : accent === 'win'
          ? 'border-t-2 border-t-status-win'
          : accent === 'warn'
            ? 'border-t-2 border-t-status-warn'
            : accent === 'info'
              ? 'border-t-2 border-t-status-info'
              : '';

  const iconTone =
    accent === 'crimson'
      ? 'border-brand-crimson-border bg-brand-crimson-soft text-brand-crimson'
      : accent === 'gold'
        ? 'border-brand-gold-border bg-brand-gold-soft text-brand-gold'
        : accent === 'win'
          ? 'border-status-win/30 bg-status-win-soft text-status-win'
          : accent === 'warn'
            ? 'border-status-warn/30 bg-status-warn-soft text-status-warn'
            : accent === 'info'
              ? 'border-status-info/30 bg-status-info-soft text-status-info'
              : 'border-border-subtle bg-elevated text-ink-muted';

  const isNumericValue =
    typeof value === 'number' || /^[0-9.,/%+\-\s]+$/.test(String(value).trim());

  return (
    <div
      className={`pbks-kpi-card flex flex-col justify-between rounded-[10px] p-4 ${accentEdge} ${className}`}
    >
      <div className="flex items-start justify-between gap-2">
        <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
          {label}
        </span>
        {icon && (
          <span
            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] border ${iconTone}`}
          >
            {icon}
          </span>
        )}
      </div>
      <div className="mt-2.5 flex min-h-[38px] items-baseline justify-between gap-2">
        <span
          className={
            isNumericValue
              ? 'font-display text-[36px] font-bold leading-none tabular-nums text-ink'
              : 'text-[19px] font-semibold leading-snug text-ink-secondary'
          }
        >
          {value}
        </span>
        {delta && (
          <span
            className={`font-mono text-[11px] font-semibold tabular-nums ${
              deltaTone === 'win'
                ? 'text-status-win'
                : deltaTone === 'warn'
                  ? 'text-status-warn'
                  : deltaTone === 'danger'
                    ? 'text-status-danger'
                    : deltaTone === 'gold'
                      ? 'text-brand-gold'
                      : deltaTone === 'crimson'
                        ? 'text-brand-crimson'
                        : 'text-ink-secondary'
            }`}
          >
            {delta}
          </span>
        )}
      </div>
      {subtext && (
        <p className="mt-1.5 truncate text-[12px] text-ink-secondary" title={subtext}>
          {subtext}
        </p>
      )}
    </div>
  );
};

export const Skeleton: React.FC<{ className?: string }> = ({ className = 'h-4 w-full' }) => (
  <div className={`skeleton-pulse rounded-[5px] ${className}`} aria-hidden="true" />
);

export const ProgressBar: React.FC<{
  value: number;
  tone?: 'auto' | 'crimson' | 'gold' | 'blue' | 'emerald' | 'win' | 'amber' | 'warn' | 'rose' | 'danger';
  heightClass?: string;
  showLabel?: boolean;
}> = ({ value, tone = 'auto', heightClass = 'h-2', showLabel = false }) => {
  const clamped = Math.max(0, Math.min(100, Number.isFinite(value) ? value : 0));
  let barColor = 'var(--brand-crimson)';
  if (tone === 'win' || tone === 'emerald') barColor = 'var(--status-win)';
  else if (tone === 'warn' || tone === 'amber') barColor = 'var(--status-warn)';
  else if (tone === 'danger' || tone === 'rose') barColor = 'var(--status-danger)';
  else if (tone === 'blue') barColor = 'var(--status-info)';
  else if (tone === 'gold') barColor = 'var(--brand-gold)';
  else if (tone === 'crimson') barColor = 'var(--brand-crimson)';
  else if (tone === 'auto') {
    if (clamped >= 75) barColor = 'var(--status-win)';
    else if (clamped >= 50) barColor = 'var(--status-warn)';
    else barColor = 'var(--status-danger)';
  }

  return (
    <div className="flex items-center gap-2.5">
      <div className={`w-full overflow-hidden rounded-full bg-subtle ${heightClass}`}>
        <div
          className="h-full rounded-full transition-control"
          style={{ width: `${clamped}%`, backgroundColor: barColor }}
        />
      </div>
      {showLabel && (
        <span className="w-10 text-right font-mono text-xs tabular-nums text-ink-secondary">
          {clamped.toFixed(0)}%
        </span>
      )}
    </div>
  );
};

export const WinProbSplitBar: React.FC<{
  pbksProb: number;
  primaryCode?: string;
  opponentCode?: string;
  opponentProb?: number;
  heightClass?: string;
  showLabels?: boolean;
  showEqMarker?: boolean;
  eqLabel?: string;
}> = ({
  pbksProb,
  primaryCode = 'PBKS',
  opponentCode = 'OPP',
  opponentProb,
  heightClass = 'h-2.5',
  showLabels = true,
  showEqMarker = true,
  eqLabel = '50% EQ',
}) => {
  const p = Math.max(0, Math.min(100, Number.isFinite(pbksProb) ? pbksProb : 50));
  const o =
    opponentProb !== undefined && Number.isFinite(opponentProb)
      ? Math.max(0, Math.min(100, opponentProb))
      : 100 - p;

  return (
    <div className="w-full">
      {showLabels && (
        <div className="mb-1.5 flex items-baseline justify-between gap-2 font-mono text-[11.5px] font-semibold tabular-nums">
          <span className="text-brand-crimson">
            {primaryCode} {p.toFixed(1)}%
          </span>
          {showEqMarker && (
            <span className="text-[10px] font-medium uppercase tracking-[0.06em] text-ink-muted">
              {eqLabel}
            </span>
          )}
          <span className="text-ink-secondary">
            {opponentCode} {o.toFixed(1)}%
          </span>
        </div>
      )}
      <div className={`relative flex w-full overflow-hidden rounded-[4px] bg-subtle ${heightClass}`}>
        <div
          className="h-full bg-brand-crimson transition-control"
          style={{ width: `${p}%` }}
        />
        <div
          className="h-full transition-control"
          style={{ width: `${Math.max(0, 100 - p)}%`, backgroundColor: 'var(--chart-opponent)' }}
        />
        {showEqMarker && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-0 bottom-0 left-1/2 w-[2px] -translate-x-1/2"
            style={{ backgroundColor: 'var(--eq-tick)' }}
          />
        )}
      </div>
    </div>
  );
};

export const EmptyState: React.FC<{
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
  className?: string;
}> = ({ icon, title, description, action, className = '' }) => (
  <div
    className={`surface-card flex flex-col items-center justify-center rounded-[10px] px-6 py-11 text-center ${className}`}
  >
    <div className="mb-3.5 flex h-12 w-12 items-center justify-center rounded-[10px] border border-brand-crimson-border bg-brand-crimson-soft text-brand-crimson">
      {icon}
    </div>
    <h3 className="text-[15px] font-semibold text-ink">{title}</h3>
    <p className="mt-1.5 max-w-md text-[12.5px] leading-relaxed text-ink-secondary">{description}</p>
    {action && <div className="mt-5 flex flex-wrap items-center justify-center gap-2">{action}</div>}
  </div>
);

export const NoticeBanner: React.FC<{
  tone: 'info' | 'warning' | 'error' | 'success';
  title?: string;
  children: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}> = ({ tone, title, children, action, className = '' }) => {
  const styles = {
    info: {
      wrap: 'border-status-info/30 bg-status-info-soft text-ink',
      icon: <Info className="h-4 w-4 shrink-0 text-status-info" />,
    },
    warning: {
      wrap: 'border-status-warn/30 bg-status-warn-soft text-ink',
      icon: <AlertTriangle className="h-4 w-4 shrink-0 text-status-warn" />,
    },
    error: {
      wrap: 'border-status-danger/30 bg-status-danger-soft text-ink',
      icon: <AlertCircle className="h-4 w-4 shrink-0 text-status-danger" />,
    },
    success: {
      wrap: 'border-status-win/30 bg-status-win-soft text-ink',
      icon: <CheckCircle2 className="h-4 w-4 shrink-0 text-status-win" />,
    },
  }[tone];

  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={`flex items-start gap-3 rounded-[8px] border px-4 py-3 text-[13px] ${styles.wrap} ${className}`}
    >
      <div className="mt-0.5">{styles.icon}</div>
      <div className="min-w-0 flex-1">
        {title && <div className="font-semibold text-ink">{title}</div>}
        <div
          className={
            title ? 'mt-0.5 leading-relaxed text-ink-secondary' : 'leading-relaxed text-ink-secondary'
          }
        >
          {children}
        </div>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
};

export const Tabs: React.FC<{
  items: Array<{ id: string; label: string; count?: number; icon?: React.ReactNode }>;
  activeId: string;
  onChange: (id: string) => void;
  className?: string;
}> = ({ items, activeId, onChange, className = '' }) => (
  <div
    className={`flex flex-wrap items-center gap-1 rounded-[8px] border border-border-subtle bg-elevated p-1 ${className}`}
    role="tablist"
  >
    {items.map((item) => {
      const active = item.id === activeId;
      return (
        <button
          key={item.id}
          type="button"
          role="tab"
          aria-selected={active}
          onClick={() => onChange(item.id)}
          className={`inline-flex items-center gap-1.5 rounded-[6px] px-3 py-1.5 text-[12.5px] font-medium transition-control whitespace-nowrap ${
            active
              ? 'bg-surface text-ink border border-border-strong shadow-surface'
              : 'border border-transparent text-ink-secondary hover:text-ink hover:bg-subtle'
          }`}
        >
          {item.icon}
          <span>{item.label}</span>
          {item.count !== undefined && (
            <span
              className={`rounded-[4px] px-1.5 py-0 font-mono text-[10px] font-semibold tabular-nums ${
                active ? 'bg-brand-crimson-soft text-brand-crimson' : 'bg-subtle text-ink-muted'
              }`}
            >
              {item.count}
            </span>
          )}
        </button>
      );
    })}
  </div>
);

export const Modal: React.FC<{
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  maxWidthClass?: string;
  children: React.ReactNode;
}> = ({ open, onClose, title, subtitle, maxWidthClass = 'max-w-3xl', children }) => {
  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  const modalNode = (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center p-4 backdrop-blur-[3px] no-print"
      style={{ backgroundColor: 'var(--backdrop-overlay)' }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`animate-modal-in flex max-h-[88vh] w-full flex-col overflow-hidden rounded-[12px] border border-border-strong bg-surface shadow-elevated ${maxWidthClass}`}
      >
        <div
          className="h-[2px] w-full shrink-0"
          style={{ background: 'var(--hero-topline)' }}
          aria-hidden="true"
        />
        <div className="flex items-start justify-between gap-4 border-b border-border-subtle px-5 py-4">
          <div className="min-w-0">
            <h2 className="truncate font-display text-[21px] font-bold text-ink">{title}</h2>
            {subtitle && <p className="mt-0.5 truncate text-xs text-ink-secondary">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[6px] text-ink-secondary transition-control hover:bg-subtle hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-5">{children}</div>
      </div>
    </div>
  );
  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode;
};

export const ConfirmDialog: React.FC<{
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  description: string;
  confirmLabel?: string;
  danger?: boolean;
  busy?: boolean;
}> = ({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = 'Confirm',
  danger = true,
  busy = false,
}) => (
  <Modal open={open} onClose={onClose} title={title} maxWidthClass="max-w-md">
    <p className="text-[13px] leading-relaxed text-ink-secondary">{description}</p>
    <div className="mt-6 flex items-center justify-end gap-2">
      <Button variant="secondary" onClick={onClose} disabled={busy}>
        Cancel
      </Button>
      <Button variant={danger ? 'danger' : 'primary'} onClick={onConfirm} disabled={busy}>
        {busy ? 'Processing...' : confirmLabel}
      </Button>
    </div>
  </Modal>
);
