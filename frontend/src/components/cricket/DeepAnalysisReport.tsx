import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Compass,
  Shield,
  Sparkles,
  Swords,
  Target,
  Zap,
} from 'lucide-react';
import { Badge, Surface } from '../ui/Primitives';
import type {
  DeepAnalysisMeta,
  DeepLiveMatchAiAnalysis,
  DeepPreMatchAiAnalysis,
} from '../../types/cricket';

interface DeepPreMatchReportProps {
  analysis: DeepPreMatchAiAnalysis;
  meta?: DeepAnalysisMeta | null;
  primaryCode?: string;
  opponentCode?: string;
}

export const DeepPreMatchReport: React.FC<DeepPreMatchReportProps> = ({
  analysis,
  meta,
  primaryCode = 'PBKS',
  opponentCode = 'OPP',
}) => {
  const isLiveAi = meta ? meta.available && !meta.fallback : true;

  return (
    <Surface className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle bg-elevated px-5 py-3.5">
        <div className="flex items-center gap-2.5">
          <span className="flex h-7 w-7 items-center justify-center rounded-[6px] border border-brand-gold-border bg-brand-gold-soft text-brand-gold">
            <Sparkles className="h-3.5 w-3.5" />
          </span>
          <div>
            <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-brand-gold">
              Tactical Intelligence Dossier
            </div>
            <h3 className="font-display text-xl font-bold leading-none text-ink">
              Deep AI Match Intelligence Report
            </h3>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge tone={isLiveAi ? 'gold' : 'warn'}>
            {isLiveAi ? `Gemini AI · ${meta?.model || 'gemini-3.5-flash-lite'}` : 'Deterministic Python Fallback'}
          </Badge>
        </div>
      </div>

      <div className="space-y-5 p-5">
        {meta?.fallback && meta?.error && (
          <div className="rounded-[8px] border border-status-warn/30 bg-status-warn-soft px-3.5 py-2 text-xs text-ink">
            {meta.error}
          </div>
        )}

        {/* Executive Verdict */}
        {analysis.executive_verdict && (
          <div className="rounded-[9px] border border-brand-crimson-border bg-brand-crimson-soft p-4">
            <div className="text-[11px] font-semibold text-brand-crimson">Executive Verdict</div>
            <p className="mt-1 text-[13.5px] font-medium leading-relaxed text-ink">
              {analysis.executive_verdict}
            </p>
            {analysis.win_probability_rationale && (
              <p className="mt-2 border-t border-brand-crimson-border/60 pt-2 text-xs leading-relaxed text-ink-secondary">
                {analysis.win_probability_rationale}
              </p>
            )}
          </div>
        )}

        {/* Batting & Bowling Battles */}
        <div className="grid gap-4 md:grid-cols-2">
          {analysis.batting_battle && (
            <div className="rounded-[9px] border border-border-subtle bg-elevated p-4">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                <Swords className="h-3.5 w-3.5 text-brand-crimson" />
                Batting Battle
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-ink-secondary">
                {analysis.batting_battle}
              </p>
            </div>
          )}
          {analysis.bowling_battle && (
            <div className="rounded-[9px] border border-border-subtle bg-elevated p-4">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                <Shield className="h-3.5 w-3.5 text-status-info" />
                Bowling Battle
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-ink-secondary">
                {analysis.bowling_battle}
              </p>
            </div>
          )}
        </div>

        {/* Phase Breakdown */}
        {analysis.phase_breakdown && (
          <div>
            <div className="mb-2 text-xs font-semibold text-ink">Innings Phase Breakdown</div>
            <div className="grid gap-3 md:grid-cols-3">
              {[
                { key: 'powerplay', num: '01', title: 'Powerplay (1–6 ov)', val: analysis.phase_breakdown.powerplay, accent: 'text-brand-gold' },
                { key: 'middle_overs', num: '02', title: 'Middle Overs (7–15 ov)', val: analysis.phase_breakdown.middle_overs, accent: 'text-brand-crimson' },
                { key: 'death_overs', num: '03', title: 'Death Overs (16–20 ov)', val: analysis.phase_breakdown.death_overs, accent: 'text-status-info' },
              ].map((p) => (
                <div key={p.key} className="rounded-[8px] border border-border-subtle bg-elevated p-3.5">
                  <div className={`font-mono text-[10.5px] font-semibold uppercase tracking-[0.06em] ${p.accent}`}>
                    {p.num} · {p.title}
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-ink-secondary">{p.val || '—'}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Pitch & Toss */}
        {analysis.pitch_and_toss_impact && (
          <div className="rounded-[8px] border border-border-subtle bg-elevated p-3.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
              <Compass className="h-3.5 w-3.5 text-brand-gold" />
              Pitch, Venue &amp; Toss Impact
            </div>
            <p className="mt-1 text-xs leading-relaxed text-ink-secondary">
              {analysis.pitch_and_toss_impact}
            </p>
          </div>
        )}

        {/* Key Player Matchups */}
        {analysis.key_player_matchups && analysis.key_player_matchups.length > 0 && (
          <div>
            <div className="mb-2 text-xs font-semibold text-ink">Key Player Matchups</div>
            <div className="grid gap-3 md:grid-cols-2">
              {analysis.key_player_matchups.map((m, idx) => {
                const edgeTone =
                  m.edge === 'PBKS' ? 'crimson' : m.edge === 'Opponent' ? 'warn' : 'neutral';
                return (
                  <div key={idx} className="rounded-[8px] border border-border-subtle bg-elevated p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-ink">
                        {m.pbks_player} <span className="text-ink-muted">vs</span> {m.opponent_player}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {m.phase && <Badge tone="neutral">{m.phase}</Badge>}
                        {m.edge && (
                          <Badge tone={edgeTone}>
                            {m.edge === 'Opponent'
                              ? opponentCode
                              : m.edge === 'PBKS'
                                ? primaryCode
                                : m.edge}
                          </Badge>
                        )}
                      </div>
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-ink-secondary">{m.analysis}</p>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Blueprint, Threats, Risks */}
        <div className="grid gap-4 md:grid-cols-3">
          {analysis.pbks_winning_blueprint && analysis.pbks_winning_blueprint.length > 0 && (
            <div className="rounded-[8px] border border-border-subtle bg-elevated p-3.5">
              <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-status-win">
                <CheckCircle2 className="h-3.5 w-3.5" />
                {primaryCode} Winning Blueprint
              </div>
              <ul className="space-y-1.5 text-xs text-ink-secondary list-disc pl-4">
                {analysis.pbks_winning_blueprint.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            </div>
          )}

          {analysis.opponent_threats && analysis.opponent_threats.length > 0 && (
            <div className="rounded-[8px] border border-border-subtle bg-elevated p-3.5">
              <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-status-warn">
                <Zap className="h-3.5 w-3.5" />
                {opponentCode} Threats to Neutralize
              </div>
              <ul className="space-y-1.5 text-xs text-ink-secondary list-disc pl-4">
                {analysis.opponent_threats.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            </div>
          )}

          {analysis.pbks_risks && analysis.pbks_risks.length > 0 && (
            <div className="rounded-[8px] border border-border-subtle bg-elevated p-3.5">
              <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-status-danger">
                <AlertTriangle className="h-3.5 w-3.5" />
                {primaryCode} Tactical Risks
              </div>
              <ul className="space-y-1.5 text-xs text-ink-secondary list-disc pl-4">
                {analysis.pbks_risks.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            </div>
          )}
        </div>

        {/* Selection & Data Integrity Notes */}
        {(analysis.recommended_xi_notes?.length || analysis.data_coverage_note) && (
          <div className="rounded-[8px] border border-border-subtle bg-subtle px-4 py-3 text-[11.5px] text-ink-secondary space-y-1">
            {analysis.recommended_xi_notes?.map((n, i) => (
              <div key={i}>• {n}</div>
            ))}
            {analysis.data_coverage_note && (
              <div className="font-mono text-[11px] text-ink-muted pt-1">
                Data Provenance: {analysis.data_coverage_note}
              </div>
            )}
          </div>
        )}
      </div>
    </Surface>
  );
};

interface DeepLiveMatchReportProps {
  analysis: DeepLiveMatchAiAnalysis;
  meta?: DeepAnalysisMeta | null;
  primaryCode?: string;
}

export const DeepLiveMatchReport: React.FC<DeepLiveMatchReportProps> = ({
  analysis,
  meta,
  primaryCode = 'PBKS',
}) => {
  const isLiveAi = meta ? meta.available && !meta.fallback : true;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-ink">
          <Sparkles className="h-4 w-4 text-brand-gold" />
          Live Tactical AI Briefing
        </div>
        <div className="flex items-center gap-2">
          <Badge tone={isLiveAi ? 'gold' : 'warn'}>
            {isLiveAi ? `Gemini AI · ${meta?.model || 'gemini-3.5-flash-lite'}` : 'Deterministic Fallback'}
          </Badge>
          {meta?.generated_at && (
            <span className="font-mono text-[10.5px] text-ink-muted">
              {new Date(meta.generated_at).toLocaleTimeString()}
            </span>
          )}
        </div>
      </div>

      {meta?.fallback && meta?.error && (
        <div className="rounded-[7px] border border-status-warn/30 bg-status-warn-soft px-3 py-2 text-xs text-ink">
          {meta.error}
        </div>
      )}

      {analysis.live_verdict && (
        <div className="rounded-[9px] border border-brand-crimson-border bg-brand-crimson-soft p-4">
          <div className="text-[11px] font-semibold text-brand-crimson">Live Read</div>
          <p className="mt-1 text-[13.5px] font-medium leading-relaxed text-ink">
            {analysis.live_verdict}
          </p>
          {analysis.probability_shift_analysis && (
            <p className="mt-2 border-t border-brand-crimson-border/60 pt-2 text-xs leading-relaxed text-ink-secondary">
              {analysis.probability_shift_analysis}
            </p>
          )}
        </div>
      )}

      <div className="grid gap-3 md:grid-cols-2">
        {analysis.next_over_strategy && (
          <div className="rounded-[8px] border border-brand-gold-border bg-brand-gold-soft p-3.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-brand-gold">
              <Target className="h-3.5 w-3.5" />
              Next Over Tactical Call
            </div>
            <p className="mt-1 text-xs leading-relaxed text-ink">{analysis.next_over_strategy}</p>
          </div>
        )}
        {analysis.current_battle_breakdown && (
          <div className="rounded-[8px] border border-border-subtle bg-elevated p-3.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
              <Swords className="h-3.5 w-3.5 text-brand-crimson" />
              Current Phase Battle
            </div>
            <p className="mt-1 text-xs leading-relaxed text-ink-secondary">
              {analysis.current_battle_breakdown}
            </p>
          </div>
        )}
      </div>

      <div className="grid gap-3 md:grid-cols-3">
        {analysis.turning_points && analysis.turning_points.length > 0 && (
          <div className="rounded-[8px] border border-border-subtle bg-elevated p-3.5">
            <div className="mb-1.5 text-xs font-semibold text-ink">Turning Points</div>
            <ul className="space-y-1 text-xs text-ink-secondary list-disc pl-4">
              {analysis.turning_points.map((t, i) => (
                <li key={i}>{t}</li>
              ))}
            </ul>
          </div>
        )}
        {analysis.pbks_winning_path && analysis.pbks_winning_path.length > 0 && (
          <div className="rounded-[8px] border border-border-subtle bg-elevated p-3.5">
            <div className="mb-1.5 text-xs font-semibold text-status-win">{primaryCode} Winning Path</div>
            <ul className="space-y-1 text-xs text-ink-secondary list-disc pl-4">
              {analysis.pbks_winning_path.map((t, i) => (
                <li key={i}>{t}</li>
              ))}
            </ul>
          </div>
        )}
        {analysis.danger_signals && analysis.danger_signals.length > 0 && (
          <div className="rounded-[8px] border border-border-subtle bg-elevated p-3.5">
            <div className="mb-1.5 text-xs font-semibold text-status-danger">Danger Signals</div>
            <ul className="space-y-1 text-xs text-ink-secondary list-disc pl-4">
              {analysis.danger_signals.map((t, i) => (
                <li key={i}>{t}</li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {analysis.data_coverage_note && (
        <div className="rounded-[7px] border border-border-subtle bg-subtle px-3 py-2 font-mono text-[11px] text-ink-muted">
          Data Provenance: {analysis.data_coverage_note}
        </div>
      )}
    </div>
  );
};
