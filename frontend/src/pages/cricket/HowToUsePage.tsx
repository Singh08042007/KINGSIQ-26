import React from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  BookOpen,
  ClipboardList,
  ExternalLink,
  FileSpreadsheet,
  Lock,
  PlayCircle,
  Settings,
  ShieldCheck,
  Sparkles,
  Swords,
  Target,
} from 'lucide-react';
import { useCricket } from '../../context/CricketContext';
import { Badge, Button, SectionHeader, Surface } from '../../components/ui/Primitives';

const VIDEO_EMBED_URL = 'https://www.youtube.com/embed/0Hd-6dG-z0k?si=XSxMFByJ9Uhb3HUA';
const VIDEO_WATCH_URL = 'https://youtu.be/0Hd-6dG-z0k';

export const HowToUsePage: React.FC = () => {
  const navigate = useNavigate();
  const { teamName, teamCode, isAiEnabled } = useCricket();

  const steps = [
    {
      num: '01',
      title: 'Configure Team, Mode & Credentials',
      desc: `Customize your primary team name, short code, home venue, and logo (default: ${teamName} / ${teamCode}). Switch between With AI and Without AI modes, and enter or verify your Gemini API key and PostgreSQL connection right in Settings.`,
      icon: <Settings className="h-4 w-4 text-brand-crimson" />,
      actions: [{ label: 'Open Settings', to: '/settings', variant: 'secondary' as const }],
    },
    {
      num: '02',
      title: 'Download & Upload Master Excel Workbook',
      desc: `Download the blank Master Team Workbook template (TeamInfo, Squad, 52-column PlayerStats, MatchLogs, HistoricalMatches), fill it with verified real data (no dummy numbers), and upload it once for ${teamCode} or any opponent franchise.`,
      icon: <FileSpreadsheet className="h-4 w-4 text-brand-gold" />,
      actions: [{ label: 'Go to Squad Management', to: '/squad', variant: 'secondary' as const }],
    },
    {
      num: '03',
      title: 'Build Playing XI & Compare Opponents',
      desc: `Select your strongest ${teamCode} Playing XI with Impact Subs, inspect role-specific ratings and balance checks, then run 10-axis head-to-head radar comparisons against any IPL or custom opponent team.`,
      icon: <ClipboardList className="h-4 w-4 text-status-info" />,
      actions: [
        { label: 'Squad Builder', to: '/squad-builder', variant: 'secondary' as const },
        { label: 'Opponent Analysis', to: '/opponents', variant: 'ghost' as const },
      ],
    },
    {
      num: '04',
      title: 'Predict Matches, Track Live Scores & Export',
      desc: 'Run pre-match win probability with Monte Carlo 90% confidence intervals, create live matches for ball-by-ball or manual score tracking (with bidirectional innings switching), inspect Worm/Manhattan charts, and export PDF/XLSX/CSV reports.',
      icon: <Activity className="h-4 w-4 text-status-win" />,
      actions: [
        { label: 'Match Predictions', to: '/predictions', variant: 'secondary' as const },
        { label: 'Match Centre', to: '/match-centre', variant: 'ghost' as const },
      ],
    },
  ];

  return (
    <div className="space-y-6">
      <SectionHeader
        eyebrow="Walkthrough & Quick Start"
        title="How to Use KINGSIQ"
        subtitle={`Step-by-step video guide and workflow overview for ${teamName} (${teamCode}) analytics, Excel imports, predictions, and live match tracking`}
        action={
          <a
            href={VIDEO_WATCH_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-9 items-center gap-1.5 rounded-[7px] border border-border-strong bg-elevated px-3.5 text-xs font-semibold text-ink transition-control hover:border-brand-crimson hover:text-brand-crimson"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            Watch on YouTube
          </a>
        }
      />

      {/* Video Walkthrough Card */}
      <Surface variant="accent" className="overflow-hidden p-5 lg:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-[7px] border border-brand-crimson-border bg-brand-crimson-soft text-brand-crimson">
              <PlayCircle className="h-4 w-4" />
            </span>
            <div>
              <h2 className="font-display text-xl font-bold leading-none text-ink">
                Official Video Tutorial
              </h2>
              <p className="mt-0.5 text-xs text-ink-secondary">
                Complete walkthrough covering setup, Excel uploads, squad analysis, predictions, and live scoring
              </p>
            </div>
          </div>
          <Badge tone={isAiEnabled ? 'gold' : 'neutral'}>
            {isAiEnabled ? 'With AI Mode Active' : 'Without AI Mode Active'}
          </Badge>
        </div>

        <div className="mx-auto w-full max-w-4xl">
          <div className="relative aspect-video w-full overflow-hidden rounded-[10px] border border-border-strong bg-black shadow-elevated">
            <iframe
              className="h-full w-full"
              src={VIDEO_EMBED_URL}
              title="YouTube video player"
              frameBorder={0}
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
              referrerPolicy="strict-origin-when-cross-origin"
              allowFullScreen
            />
          </div>
        </div>
      </Surface>

      {/* 4-Step Interactive Workflow */}
      <div className="grid gap-4 md:grid-cols-2">
        {steps.map((step) => (
          <Surface key={step.num} className="flex flex-col justify-between gap-4 p-5">
            <div>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs font-bold text-brand-crimson">{step.num}</span>
                  {step.icon}
                </div>
                <BookOpen className="h-3.5 w-3.5 text-ink-muted" />
              </div>
              <h3 className="mt-2 font-display text-xl font-bold text-ink">{step.title}</h3>
              <p className="mt-1.5 text-xs leading-relaxed text-ink-secondary">{step.desc}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {step.actions.map((act) => (
                <Button
                  key={act.to}
                  variant={act.variant}
                  size="sm"
                  onClick={() => navigate(act.to)}
                >
                  {act.label}
                  <ArrowRight className="h-3.5 w-3.5" />
                </Button>
              ))}
            </div>
          </Surface>
        ))}
      </div>

      {/* Tips: Operating Modes & Data Integrity */}
      <div className="grid gap-4 md:grid-cols-2">
        <Surface className="space-y-2 p-5">
          <div className="flex items-center gap-2 text-sm font-bold text-ink">
            {isAiEnabled ? (
              <Sparkles className="h-4 w-4 text-brand-gold" />
            ) : (
              <Lock className="h-4 w-4 text-ink-secondary" />
            )}
            With AI vs Without AI Mode
          </div>
          <p className="text-xs leading-relaxed text-ink-secondary">
            In <strong>Without AI Mode</strong>, every statistical engine, Excel import, player rating, squad evaluator, pre-match probability, live scoreboard, chart, and PDF/XLSX/CSV export works 100% locally with zero Gemini API calls. Enable <strong>With AI Mode</strong> from the top bar or Settings to unlock Gemini tactical briefings, narratives, and Q&amp;A.
          </p>
        </Surface>

        <Surface className="space-y-2 p-5">
          <div className="flex items-center gap-2 text-sm font-bold text-ink">
            <ShieldCheck className="h-4 w-4 text-status-win" />
            Zero-Dummy-Data Guarantee
          </div>
          <p className="text-xs leading-relaxed text-ink-secondary">
            KINGSIQ never fabricates player stats, H2H records, or win probabilities. Players without uploaded statistics are explicitly marked <em>Data unavailable</em>, and match predictions stay blocked until both teams&apos; squad Excel files are loaded.
          </p>
        </Surface>
      </div>

      {/* Quick Feature Links */}
      <Surface className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="flex flex-wrap items-center gap-2 text-xs text-ink-secondary">
          <Target className="h-4 w-4 text-brand-crimson" />
          <span>Ready to jump right in?</span>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" onClick={() => navigate('/opponents')}>
            <Swords className="h-3.5 w-3.5" />
            Compare Teams
          </Button>
          <Button variant="primary" size="sm" onClick={() => navigate('/')}>
            Back to Overview
          </Button>
        </div>
      </Surface>
    </div>
  );
};
