import React from 'react';
import { useNavigate } from 'react-router-dom';
import { KeyRound, Lock, ShieldCheck, Sparkles } from 'lucide-react';
import { useCricket } from '../../context/CricketContext';
import { Button, Surface } from './Primitives';

export interface AiLockedCardProps {
  title: string;
  description?: string;
  compact?: boolean;
  className?: string;
}

export const AiLockedCard: React.FC<AiLockedCardProps> = ({
  title,
  description,
  compact = false,
  className = '',
}) => {
  const navigate = useNavigate();
  const { setAiMode, aiModeBusy } = useCricket();

  const handleEnableAi = async () => {
    await setAiMode('with_ai');
  };

  return (
    <Surface
      className={`border border-border-strong bg-elevated ${
        compact ? 'p-4' : 'p-6 sm:p-8'
      } ${className}`}
    >
      <div
        className={`flex flex-col items-center text-center ${
          compact ? 'gap-2.5' : 'mx-auto max-w-xl gap-3.5'
        }`}
      >
        <div
          className={`flex items-center justify-center rounded-[12px] border border-brand-gold-border bg-brand-gold-soft text-brand-gold ${
            compact ? 'h-10 w-10' : 'h-12 w-12'
          }`}
        >
          <Lock className={compact ? 'h-4 w-4' : 'h-5 w-5'} />
        </div>

        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-border-subtle bg-surface px-2.5 py-0.5 font-mono text-[10.5px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
            <Lock className="h-3 w-3 text-brand-gold" />
            Without AI Mode Active
          </div>
          <h3
            className={`font-display font-bold text-ink ${
              compact ? 'text-lg' : 'text-2xl'
            }`}
          >
            {title}
          </h3>
          <p className="text-xs leading-relaxed text-ink-secondary">
            {description ||
              'This Gemini AI feature is currently locked while running in Without AI Mode.'}
          </p>
        </div>

        <div className="flex w-full items-center justify-center gap-2 rounded-[8px] border border-status-win bg-status-win-soft px-3.5 py-2 text-left text-[11.5px] text-ink">
          <ShieldCheck className="h-4 w-4 shrink-0 text-status-win" />
          <span>
            <strong>All local Python &amp; PostgreSQL analytics continue working 100%</strong> —
            scoring, win probability, Monte Carlo CIs, charts, squad builder, Excel BI, and exports.
          </span>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
          <Button
            variant="primary"
            size={compact ? 'sm' : 'md'}
            disabled={aiModeBusy}
            onClick={() => void handleEnableAi()}
          >
            <Sparkles className="h-3.5 w-3.5" />
            {aiModeBusy ? 'Switching...' : 'Switch to With AI Mode'}
          </Button>
          <Button
            variant="secondary"
            size={compact ? 'sm' : 'md'}
            onClick={() => navigate('/settings#credentials')}
          >
            <KeyRound className="h-3.5 w-3.5 text-brand-gold" />
            Configure API Key
          </Button>
        </div>
      </div>
    </Surface>
  );
};
