import React, { useState } from 'react';
import { cricketApi } from '../../api/cricketClient';
import { useApp } from '../../context/AppContext';
import { Button, Modal, NoticeBanner } from '../ui/Primitives';
import type {
  AvailabilityStatus,
  BowlingType,
  CricketPlayer,
  PlayerRole,
  PlayerStatsRecord,
} from '../../types/cricket';

/* 1. Add / Edit Player Bio Modal */
export const PlayerFormModal: React.FC<{
  open: boolean;
  onClose: () => void;
  teamId: string;
  player?: CricketPlayer | null;
  onSaved: () => void;
}> = ({ open, onClose, teamId, player, onSaved }) => {
  const { pushToast } = useApp();
  const [fullName, setFullName] = useState('');
  const [role, setRole] = useState<PlayerRole>('Batter');
  const [designation, setDesignation] = useState('');
  const [isCaptain, setIsCaptain] = useState(false);
  const [isViceCaptain, setIsViceCaptain] = useState(false);
  const [nationality, setNationality] = useState('India');
  const [isOverseas, setIsOverseas] = useState(false);
  const [battingStyle, setBattingStyle] = useState('');
  const [bowlingStyle, setBowlingStyle] = useState('');
  const [bowlingType, setBowlingType] = useState<BowlingType>('None');
  const [availability, setAvailability] = useState<AvailabilityStatus>('Available');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  React.useEffect(() => {
    if (player) {
      setFullName(player.full_name || '');
      setRole(player.role || 'Batter');
      setDesignation(player.designation || '');
      setIsCaptain(Boolean(player.is_captain));
      setIsViceCaptain(Boolean(player.is_vice_captain));
      setNationality(player.nationality || '');
      setIsOverseas(Boolean(player.is_overseas));
      setBattingStyle(player.batting_style || '');
      setBowlingStyle(player.bowling_style || '');
      setBowlingType(player.bowling_type ?? 'None');
      setAvailability(player.availability_status || 'Available');
      setNotes(player.availability_notes || '');
    } else {
      setFullName('');
      setRole('Batter');
      setDesignation('');
      setIsCaptain(false);
      setIsViceCaptain(false);
      setNationality('India');
      setIsOverseas(false);
      setBattingStyle('Right-hand bat');
      setBowlingStyle('');
      setBowlingType('None');
      setAvailability('Available');
      setNotes('');
    }
    setError(null);
  }, [player, open]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim()) {
      setError('Player name is required.');
      return;
    }
    setBusy(true);
    setError(null);
    const payload: Partial<CricketPlayer> = {
      team_id: player?.team_id || teamId,
      full_name: fullName.trim(),
      role,
      designation: designation.trim() || null,
      is_captain: isCaptain,
      is_vice_captain: isViceCaptain,
      nationality: nationality.trim() || null,
      is_overseas: isOverseas,
      batting_style: battingStyle.trim() || null,
      bowling_style: bowlingStyle.trim() || null,
      bowling_type: bowlingType || null,
      availability_status: availability,
      availability_notes: notes.trim() || null,
    };
    try {
      if (player) {
        await cricketApi.updatePlayer(player.id, payload);
        pushToast({ tone: 'success', title: 'Player updated', description: fullName });
      } else {
        await cricketApi.createPlayer(payload);
        pushToast({ tone: 'success', title: 'Player added', description: fullName });
      }
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save player');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={player ? `Edit ${player.full_name}` : 'Add Squad Player'}
      subtitle="Editing bio or availability never overwrites recorded player statistics"
      maxWidthClass="max-w-2xl"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && <NoticeBanner tone="error">{error}</NoticeBanner>}
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-xs">
            <span className="mb-1 block font-medium text-ink-secondary">Full Name *</span>
            <input
              type="text"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="h-9 w-full rounded-[6px] px-3 text-sm"
              required
            />
          </label>
          <label className="block text-xs">
            <span className="mb-1 block font-medium text-ink-secondary">Role</span>
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as PlayerRole)}
              className="h-9 w-full rounded-[6px] px-3 text-sm"
            >
              <option value="Batter">Batter</option>
              <option value="Wicket-Keeper">Wicket-Keeper</option>
              <option value="All-Rounder">All-Rounder</option>
              <option value="Bowler">Bowler</option>
            </select>
          </label>
          <label className="block text-xs">
            <span className="mb-1 block font-medium text-ink-secondary">Availability</span>
            <select
              value={availability}
              onChange={(e) => setAvailability(e.target.value as AvailabilityStatus)}
              className="h-9 w-full rounded-[6px] px-3 text-sm"
            >
              <option value="Available">Available</option>
              <option value="Doubtful">Doubtful</option>
              <option value="Injured">Injured</option>
              <option value="Unavailable">Unavailable</option>
            </select>
          </label>
          <label className="block text-xs">
            <span className="mb-1 block font-medium text-ink-secondary">Designation</span>
            <input
              type="text"
              value={designation}
              onChange={(e) => setDesignation(e.target.value)}
              className="h-9 w-full rounded-[6px] px-3 text-sm"
              placeholder="Captain / Finisher / Death Bowler"
            />
          </label>
          <label className="block text-xs">
            <span className="mb-1 block font-medium text-ink-secondary">Nationality</span>
            <input
              type="text"
              value={nationality}
              onChange={(e) => setNationality(e.target.value)}
              className="h-9 w-full rounded-[6px] px-3 text-sm"
            />
          </label>
          <label className="block text-xs">
            <span className="mb-1 block font-medium text-ink-secondary">Bowling Type</span>
            <select
              value={bowlingType || 'None'}
              onChange={(e) => setBowlingType(e.target.value as BowlingType)}
              className="h-9 w-full rounded-[6px] px-3 text-sm"
            >
              <option value="None">None</option>
              <option value="Pace">Pace</option>
              <option value="Spin">Spin</option>
              <option value="Medium">Medium</option>
            </select>
          </label>
          <label className="block text-xs">
            <span className="mb-1 block font-medium text-ink-secondary">Batting Style</span>
            <input
              type="text"
              value={battingStyle}
              onChange={(e) => setBattingStyle(e.target.value)}
              className="h-9 w-full rounded-[6px] px-3 text-sm"
              placeholder="Right-hand bat / Left-hand bat"
            />
          </label>
          <label className="block text-xs">
            <span className="mb-1 block font-medium text-ink-secondary">Bowling Style</span>
            <input
              type="text"
              value={bowlingStyle}
              onChange={(e) => setBowlingStyle(e.target.value)}
              className="h-9 w-full rounded-[6px] px-3 text-sm"
              placeholder="Right-arm fast / Legbreak"
            />
          </label>
        </div>

        <div className="flex flex-wrap gap-5 pt-1 text-xs text-ink">
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={isCaptain}
              onChange={(e) => setIsCaptain(e.target.checked)}
              className="accent-brand-crimson"
            />
            Captain (C)
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={isViceCaptain}
              onChange={(e) => setIsViceCaptain(e.target.checked)}
              className="accent-brand-crimson"
            />
            Vice-Captain (VC)
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={isOverseas}
              onChange={(e) => setIsOverseas(e.target.checked)}
              className="accent-brand-crimson"
            />
            Overseas Player
          </label>
        </div>

        <label className="block text-xs">
          <span className="mb-1 block font-medium text-ink-secondary">Availability Notes</span>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={2}
            className="w-full rounded-[6px] px-3 py-2 text-sm"
            placeholder="Optional fitness or selection note..."
          />
        </label>

        <div className="flex justify-end gap-2 border-t border-border-subtle pt-4">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={busy}>
            {busy ? 'Saving...' : player ? 'Save Changes' : 'Add Player'}
          </Button>
        </div>
      </form>
    </Modal>
  );
};

/* 2. Edit Player Statistics Modal */
const NUM_FIELD = (
  label: string,
  value: string | number | null | undefined,
  onChange: (val: string) => void,
  step = 'any',
) => (
  <label className="block text-[11.5px]">
    <span className="mb-1 block font-medium text-ink-muted">{label}</span>
    <input
      type="number"
      step={step}
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value)}
      className="h-8 w-full rounded-[6px] px-2.5 font-mono text-xs tabular-nums"
    />
  </label>
);

function parseNum(v: unknown): number | null {
  if (v === '' || v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export const PlayerStatsModal: React.FC<{
  open: boolean;
  onClose: () => void;
  player: CricketPlayer | null;
  existing?: PlayerStatsRecord | null;
  onSaved: () => void;
}> = ({ open, onClose, player, existing, onSaved }) => {
  const { pushToast } = useApp();
  const [form, setForm] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  React.useEffect(() => {
    const s = existing || player?.stats?.[0];
    setForm({
      season: s?.season || 'Overall',
      format: s?.format || 'T20',
      source: s?.source || 'Manual Entry',
      matches: s?.matches?.toString() ?? '',
      innings_batted: s?.innings_batted?.toString() ?? '',
      runs: s?.runs?.toString() ?? '',
      balls_faced: s?.balls_faced?.toString() ?? '',
      not_outs: s?.not_outs?.toString() ?? '',
      fours: s?.fours?.toString() ?? '',
      sixes: s?.sixes?.toString() ?? '',
      fifties: s?.fifties?.toString() ?? '',
      hundreds: s?.hundreds?.toString() ?? '',
      pp_sr: s?.pp_sr?.toString() ?? '',
      mid_sr: s?.mid_sr?.toString() ?? '',
      death_sr: s?.death_sr?.toString() ?? '',
      vs_pace_sr: s?.vs_pace_sr?.toString() ?? '',
      vs_spin_sr: s?.vs_spin_sr?.toString() ?? '',
      innings_bowled: s?.innings_bowled?.toString() ?? '',
      overs_bowled: s?.overs_bowled?.toString() ?? '',
      runs_conceded: s?.runs_conceded?.toString() ?? '',
      wickets: s?.wickets?.toString() ?? '',
      dot_balls_bowled: s?.dot_balls_bowled?.toString() ?? '',
      pp_econ: s?.pp_econ?.toString() ?? '',
      mid_econ: s?.mid_econ?.toString() ?? '',
      death_econ: s?.death_econ?.toString() ?? '',
      vs_lhb_econ: s?.vs_lhb_econ?.toString() ?? '',
      vs_rhb_econ: s?.vs_rhb_econ?.toString() ?? '',
      catches: s?.catches?.toString() ?? '',
      stumpings: s?.stumpings?.toString() ?? '',
    });
    setError(null);
  }, [player, existing, open]);

  if (!player) return null;

  const set = (k: string) => (v: string) => setForm((f) => ({ ...f, [k]: v }));

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const payload: Partial<PlayerStatsRecord> = {
      season: form.season || 'Overall',
      format: form.format || 'T20',
      source: form.source || 'Manual Entry',
      matches: parseNum(form.matches),
      innings_batted: parseNum(form.innings_batted),
      runs: parseNum(form.runs),
      balls_faced: parseNum(form.balls_faced),
      not_outs: parseNum(form.not_outs),
      fours: parseNum(form.fours),
      sixes: parseNum(form.sixes),
      fifties: parseNum(form.fifties),
      hundreds: parseNum(form.hundreds),
      pp_sr: parseNum(form.pp_sr),
      mid_sr: parseNum(form.mid_sr),
      death_sr: parseNum(form.death_sr),
      vs_pace_sr: parseNum(form.vs_pace_sr),
      vs_spin_sr: parseNum(form.vs_spin_sr),
      innings_bowled: parseNum(form.innings_bowled),
      overs_bowled: parseNum(form.overs_bowled),
      runs_conceded: parseNum(form.runs_conceded),
      wickets: parseNum(form.wickets),
      dot_balls_bowled: parseNum(form.dot_balls_bowled),
      pp_econ: parseNum(form.pp_econ),
      mid_econ: parseNum(form.mid_econ),
      death_econ: parseNum(form.death_econ),
      vs_lhb_econ: parseNum(form.vs_lhb_econ),
      vs_rhb_econ: parseNum(form.vs_rhb_econ),
      catches: parseNum(form.catches),
      stumpings: parseNum(form.stumpings),
    };
    try {
      await cricketApi.upsertPlayerStats(player.id, payload);
      pushToast({
        tone: 'success',
        title: 'Statistics saved',
        description: `${player.full_name} (${payload.season} · ${payload.format})`,
      });
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save stats');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Update Stats — ${player.full_name}`}
      subtitle="Leave fields blank if unavailable. Calculated averages, strike rates, and economy compute automatically."
      maxWidthClass="max-w-4xl"
    >
      <form onSubmit={handleSave} className="space-y-5">
        {error && <NoticeBanner tone="error">{error}</NoticeBanner>}
        <div className="grid gap-3 rounded-[8px] border border-border-subtle bg-elevated p-3 sm:grid-cols-3">
          <label className="block text-xs">
            <span className="mb-1 block font-medium text-ink-secondary">Season</span>
            <input type="text" value={form.season || ''} onChange={(e) => set('season')(e.target.value)} className="h-8 w-full rounded-[6px] px-2.5 text-xs" />
          </label>
          <label className="block text-xs">
            <span className="mb-1 block font-medium text-ink-secondary">Format</span>
            <select value={form.format || 'T20'} onChange={(e) => set('format')(e.target.value)} className="h-8 w-full rounded-[6px] px-2.5 text-xs">
              <option value="T20">T20</option>
              <option value="ODI">ODI</option>
            </select>
          </label>
          <label className="block text-xs">
            <span className="mb-1 block font-medium text-ink-secondary">Source</span>
            <input type="text" value={form.source || ''} onChange={(e) => set('source')(e.target.value)} className="h-8 w-full rounded-[6px] px-2.5 text-xs" />
          </label>
        </div>

        <div>
          <h4 className="mb-2 text-xs font-semibold text-ink">Batting &amp; Phase Splits</h4>
          <div className="grid gap-2.5 grid-cols-2 sm:grid-cols-4 lg:grid-cols-6">
            {NUM_FIELD('Matches', form.matches, set('matches'), '1')}
            {NUM_FIELD('Innings Bat', form.innings_batted, set('innings_batted'), '1')}
            {NUM_FIELD('Runs', form.runs, set('runs'), '1')}
            {NUM_FIELD('Balls Faced', form.balls_faced, set('balls_faced'), '1')}
            {NUM_FIELD('Not Outs', form.not_outs, set('not_outs'), '1')}
            {NUM_FIELD('Fours', form.fours, set('fours'), '1')}
            {NUM_FIELD('Sixes', form.sixes, set('sixes'), '1')}
            {NUM_FIELD('PP SR', form.pp_sr, set('pp_sr'))}
            {NUM_FIELD('Middle SR', form.mid_sr, set('mid_sr'))}
            {NUM_FIELD('Death SR', form.death_sr, set('death_sr'))}
            {NUM_FIELD('vs Pace SR', form.vs_pace_sr, set('vs_pace_sr'))}
            {NUM_FIELD('vs Spin SR', form.vs_spin_sr, set('vs_spin_sr'))}
          </div>
        </div>

        <div>
          <h4 className="mb-2 text-xs font-semibold text-ink">Bowling &amp; Matchups</h4>
          <div className="grid gap-2.5 grid-cols-2 sm:grid-cols-4 lg:grid-cols-6">
            {NUM_FIELD('Innings Bowl', form.innings_bowled, set('innings_bowled'), '1')}
            {NUM_FIELD('Overs', form.overs_bowled, set('overs_bowled'))}
            {NUM_FIELD('Runs Conceded', form.runs_conceded, set('runs_conceded'), '1')}
            {NUM_FIELD('Wickets', form.wickets, set('wickets'), '1')}
            {NUM_FIELD('Dot Balls', form.dot_balls_bowled, set('dot_balls_bowled'), '1')}
            {NUM_FIELD('PP Econ', form.pp_econ, set('pp_econ'))}
            {NUM_FIELD('Middle Econ', form.mid_econ, set('mid_econ'))}
            {NUM_FIELD('Death Econ', form.death_econ, set('death_econ'))}
            {NUM_FIELD('vs LHB Econ', form.vs_lhb_econ, set('vs_lhb_econ'))}
            {NUM_FIELD('vs RHB Econ', form.vs_rhb_econ, set('vs_rhb_econ'))}
            {NUM_FIELD('Catches', form.catches, set('catches'), '1')}
            {NUM_FIELD('Stumpings', form.stumpings, set('stumpings'), '1')}
          </div>
        </div>

        <div className="flex justify-end gap-2 border-t border-border-subtle pt-4">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={busy}>
            {busy ? 'Saving...' : 'Save Player Stats'}
          </Button>
        </div>
      </form>
    </Modal>
  );
};

/* 3. Add Match Log Modal */
export const MatchLogModal: React.FC<{
  open: boolean;
  onClose: () => void;
  player: CricketPlayer | null;
  onSaved: () => void;
}> = ({ open, onClose, player, onSaved }) => {
  const { pushToast } = useApp();
  const [matchDate, setMatchDate] = useState(new Date().toISOString().slice(0, 10));
  const [opponent, setOpponent] = useState('');
  const [runs, setRuns] = useState('');
  const [balls, setBalls] = useState('');
  const [fours, setFours] = useState('');
  const [sixes, setSixes] = useState('');
  const [overs, setOvers] = useState('');
  const [runsConceded, setRunsConceded] = useState('');
  const [wickets, setWickets] = useState('');
  const [busy, setBusy] = useState(false);

  if (!player) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await cricketApi.addPlayerLog(player.id, {
        match_date: matchDate || null,
        opponent_code: opponent.trim().toUpperCase() || null,
        runs: parseNum(runs),
        balls_faced: parseNum(balls),
        fours: parseNum(fours),
        sixes: parseNum(sixes),
        overs_bowled: parseNum(overs),
        runs_conceded: parseNum(runsConceded),
        wickets: parseNum(wickets),
        source: 'Manual',
      });
      pushToast({ tone: 'success', title: 'Match log added', description: player.full_name });
      onSaved();
      onClose();
    } catch (err) {
      pushToast({
        tone: 'error',
        title: 'Failed to save match log',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={`Log Match — ${player.full_name}`} maxWidthClass="max-w-lg">
      <form onSubmit={handleSave} className="space-y-4">
        <div className="grid gap-3 grid-cols-2">
          <label className="block text-xs">
            <span className="mb-1 block font-medium text-ink-muted">Match Date</span>
            <input type="date" value={matchDate} onChange={(e) => setMatchDate(e.target.value)} className="h-8 w-full rounded-[6px] px-2.5 text-xs" />
          </label>
          <label className="block text-xs">
            <span className="mb-1 block font-medium text-ink-muted">Opponent Code</span>
            <input type="text" value={opponent} onChange={(e) => setOpponent(e.target.value)} placeholder="CSK / MI / RCB" className="h-8 w-full rounded-[6px] px-2.5 text-xs" />
          </label>
          {NUM_FIELD('Runs', runs, setRuns, '1')}
          {NUM_FIELD('Balls Faced', balls, setBalls, '1')}
          {NUM_FIELD('Fours', fours, setFours, '1')}
          {NUM_FIELD('Sixes', sixes, setSixes, '1')}
          {NUM_FIELD('Overs Bowled', overs, setOvers)}
          {NUM_FIELD('Runs Conceded', runsConceded, setRunsConceded, '1')}
          {NUM_FIELD('Wickets', wickets, setWickets, '1')}
        </div>
        <div className="flex justify-end gap-2 border-t border-border-subtle pt-4">
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={busy}>
            {busy ? 'Saving...' : 'Add Log'}
          </Button>
        </div>
      </form>
    </Modal>
  );
};
