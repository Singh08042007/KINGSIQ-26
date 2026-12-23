import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FolderOpen,
  Save,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { cricketApi } from '../../api/cricketClient';
import { useCricket } from '../../context/CricketContext';
import { useApp } from '../../context/AppContext';
import {
  Badge,
  Button,
  Modal,
  ProgressBar,
  RoleBadge,
  SectionHeader,
  Surface,
} from '../../components/ui/Primitives';
import { RatingGauge } from '../../components/cricket/CricketCharts';
import type {
  CricketPlayer,
  SquadCombination,
  SquadIntelligence,
} from '../../types/cricket';

export const SquadBuilderPage: React.FC = () => {
  const { primaryTeam, teamCode, refreshAll } = useCricket();
  const { pushToast } = useApp();

  const [players, setPlayers] = useState<CricketPlayer[]>([]);
  const [savedSquads, setSavedSquads] = useState<SquadCombination[]>([]);
  const [roleFilter, setRoleFilter] = useState('All');

  const [squadId, setSquadId] = useState<string | null>(null);
  const [squadName, setSquadName] = useState(`${teamCode} First-Choice XI`);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [impactIds, setImpactIds] = useState<string[]>([]);
  const [captainId, setCaptainId] = useState<string | null>(null);
  const [viceCaptainId, setViceCaptainId] = useState<string | null>(null);

  const [intel, setIntel] = useState<SquadIntelligence | null>(null);
  const [evalBusy, setEvalBusy] = useState(false);
  const [saveBusy, setSaveBusy] = useState(false);
  const [loadOpen, setLoadOpen] = useState(false);

  const loadData = useCallback(async () => {
    if (!primaryTeam?.id) return;
    const [plist, sqlist] = await Promise.all([
      cricketApi.listPlayers({ team_id: primaryTeam.id, include_eval: true }),
      cricketApi.listSquads(primaryTeam.id).catch(() => []),
    ]);
    setPlayers(plist);
    setSavedSquads(sqlist);
    const defaultCap = plist.find((p) => p.is_captain);
    if (defaultCap && !captainId) setCaptainId(defaultCap.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [primaryTeam?.id]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // Live evaluate Playing XI whenever selection changes
  useEffect(() => {
    if (selectedIds.length === 0) {
      setIntel(null);
      return;
    }
    let cancelled = false;
    setEvalBusy(true);
    const timer = window.setTimeout(async () => {
      try {
        const res = await cricketApi.evaluateSquad({
          team_id: primaryTeam?.id,
          player_ids: selectedIds,
          impact_player_ids: impactIds,
          captain_id: captainId,
          vice_captain_id: viceCaptainId,
        });
        if (!cancelled) setIntel(res);
      } catch {
        // leave previous state
      } finally {
        if (!cancelled) setEvalBusy(false);
      }
    }, 200);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [selectedIds, impactIds, captainId, viceCaptainId, primaryTeam?.id]);

  const toggleXi = (id: string) => {
    if (selectedIds.includes(id)) {
      setSelectedIds((prev) => prev.filter((x) => x !== id));
      if (captainId === id) setCaptainId(null);
      if (viceCaptainId === id) setViceCaptainId(null);
    } else if (selectedIds.length < 11) {
      setImpactIds((prev) => prev.filter((x) => x !== id));
      setSelectedIds((prev) => [...prev, id]);
    } else {
      pushToast({ tone: 'warning', title: 'Playing XI is full (11 players max)' });
    }
  };

  const toggleImpact = (id: string) => {
    if (impactIds.includes(id)) {
      setImpactIds((prev) => prev.filter((x) => x !== id));
    } else if (impactIds.length < 5) {
      setSelectedIds((prev) => prev.filter((x) => x !== id));
      setImpactIds((prev) => [...prev, id]);
    } else {
      pushToast({ tone: 'warning', title: 'Maximum 5 Impact Subs allowed' });
    }
  };

  const handleSave = async () => {
    if (!primaryTeam?.id || !squadName.trim() || selectedIds.length === 0) return;
    setSaveBusy(true);
    const payload: Partial<SquadCombination> = {
      team_id: primaryTeam.id,
      name: squadName.trim(),
      captain_id: captainId,
      vice_captain_id: viceCaptainId,
      player_ids: selectedIds,
      impact_player_ids: impactIds,
      balance_score: intel?.balance_score ?? null,
    };
    try {
      if (squadId) {
        await cricketApi.updateSquad(squadId, payload);
        pushToast({ tone: 'success', title: 'Playing XI updated', description: squadName });
      } else {
        const res = await cricketApi.createSquad(payload);
        setSquadId(res.squad?.id || res.id);
        pushToast({ tone: 'success', title: 'Playing XI saved', description: squadName });
      }
      await loadData();
      void refreshAll();
    } catch (err) {
      pushToast({
        tone: 'error',
        title: 'Save failed',
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSaveBusy(false);
    }
  };

  const loadSaved = (sq: SquadCombination) => {
    setSquadId(sq.id);
    setSquadName(sq.name);
    setSelectedIds(sq.player_ids || []);
    setImpactIds(sq.impact_player_ids || []);
    setCaptainId(sq.captain_id || null);
    setViceCaptainId(sq.vice_captain_id || null);
    setLoadOpen(false);
  };

  const handleDeleteSquad = async (id: string) => {
    await cricketApi.deleteSquad(id);
    if (squadId === id) setSquadId(null);
    await loadData();
    void refreshAll();
  };

  const pool = players.filter((p) => {
    if (roleFilter !== 'All' && p.role !== roleFilter) return false;
    return true;
  });

  const playerMap = new Map(players.map((p) => [p.id, p]));

  return (
    <div className="space-y-5">
      <SectionHeader
        title={`${teamCode} Playing XI & Squad Builder`}
        subtitle="Assemble your Playing XI + Impact Subs with live balance validation"
        action={
          <>
            <Button variant="secondary" size="sm" onClick={() => setLoadOpen(true)}>
              <FolderOpen className="h-3.5 w-3.5" />
              Saved XIs ({savedSquads.length})
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setSquadId(null);
                setSquadName(`New ${teamCode} Combination`);
                setSelectedIds([]);
                setImpactIds([]);
              }}
            >
              Clear Board
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={saveBusy || selectedIds.length === 0}
              onClick={() => void handleSave()}
            >
              <Save className="h-3.5 w-3.5" />
              {saveBusy ? 'Saving...' : squadId ? 'Update XI' : 'Save XI'}
            </Button>
          </>
        }
      />

      <div className="grid gap-5 lg:grid-cols-12">
        {/* Left Pool */}
        <Surface className="flex max-h-[720px] flex-col overflow-hidden lg:col-span-4">
          <div className="border-b border-border-subtle p-3.5">
            <div className="flex flex-wrap gap-1">
              {['All', 'Batter', 'Wicket-Keeper', 'All-Rounder', 'Bowler'].map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setRoleFilter(r)}
                  className={`rounded-[5px] px-2 py-1 text-[11px] font-medium transition-control ${
                    roleFilter === r
                      ? 'bg-brand-crimson text-white'
                      : 'bg-elevated text-ink-secondary hover:bg-subtle'
                  }`}
                >
                  {r === 'Wicket-Keeper' ? 'WK' : r === 'All-Rounder' ? 'AR' : r}
                </button>
              ))}
            </div>
          </div>
          <div className="flex-1 divide-y divide-border-subtle overflow-y-auto">
            {pool.map((p) => {
              const inXi = selectedIds.includes(p.id);
              const inImp = impactIds.includes(p.id);
              return (
                <div
                  key={p.id}
                  className={`flex items-center justify-between gap-2 px-3.5 py-2.5 text-xs ${
                    inXi ? 'bg-brand-crimson-soft' : inImp ? 'bg-status-info-soft' : 'hover:bg-subtle'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 font-semibold text-ink truncate">
                      <span className="truncate">{p.full_name}</span>
                      {p.is_captain && (
                        <Badge tone="gold" className="px-1.5 py-0 text-[10px]">
                          C
                        </Badge>
                      )}
                      {p.is_vice_captain && (
                        <Badge tone="neutral" className="px-1.5 py-0 text-[10px]">
                          VC
                        </Badge>
                      )}
                      {p.availability_status === 'Injured' && (
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-status-danger" />
                      )}
                    </div>
                    <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-ink-muted">
                      <RoleBadge role={p.role} className="text-[10px] px-1.5 py-0" />
                      {p.evaluation?.rating !== null && p.evaluation?.rating !== undefined && (
                        <span className="font-mono font-semibold text-ink-secondary">
                          {p.evaluation.rating.toFixed(0)}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => toggleXi(p.id)}
                      className={`rounded-[5px] px-2 py-1 text-[11px] font-semibold transition-control ${
                        inXi
                          ? 'bg-brand-crimson text-white'
                          : 'border border-border-strong bg-elevated text-ink hover:border-brand-crimson'
                      }`}
                    >
                      {inXi ? 'XI ✓' : '+ XI'}
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleImpact(p.id)}
                      className={`rounded-[5px] px-1.5 py-1 text-[11px] font-medium transition-control ${
                        inImp
                          ? 'bg-status-info text-white'
                          : 'border border-border-subtle bg-elevated text-ink-muted hover:text-ink'
                      }`}
                      title="Toggle Impact Sub"
                    >
                      {inImp ? 'IMP ✓' : 'IMP'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </Surface>

        {/* Center Pitch / Lineup Board */}
        <div className="space-y-4 lg:col-span-4">
          <Surface className="p-4">
            <label className="block text-xs">
              <span className="mb-1 block font-medium text-ink-muted">Combination Name</span>
              <input
                type="text"
                value={squadName}
                onChange={(e) => setSquadName(e.target.value)}
                className="h-9 w-full rounded-[6px] px-3 text-sm font-semibold"
              />
            </label>
          </Surface>

          <div className="cricket-field-surface rounded-[12px] border border-border-strong p-4">
            <div className="mb-3 flex items-center justify-between">
              <span className="font-display text-lg font-bold text-ink">
                Playing XI ({selectedIds.length}/11)
              </span>
              {selectedIds.length === 11 && <Badge tone="win">Complete</Badge>}
            </div>

            {selectedIds.length === 0 ? (
              <div className="flex h-64 flex-col items-center justify-center rounded-[8px] border border-dashed border-border-strong text-center text-xs text-ink-secondary">
                <UserPlus className="mb-2 h-6 w-6 text-ink-muted" />
                Click <strong>+ XI</strong> on players from the left pool to assemble your lineup.
              </div>
            ) : (
              <div className="space-y-1.5">
                {selectedIds.map((id, idx) => {
                  const p = playerMap.get(id);
                  if (!p) return null;
                  const isC = captainId === id;
                  const isVC = viceCaptainId === id;
                  return (
                    <div
                      key={id}
                      className="flex items-center justify-between gap-2 rounded-[7px] border border-border-subtle bg-surface px-3 py-2"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="w-4 font-mono text-xs font-bold tabular-nums text-ink-muted">
                          {idx + 1}
                        </span>
                        <div className="min-w-0">
                          <div className="truncate text-xs font-semibold text-ink">
                            {p.full_name}
                          </div>
                          <div className="text-[10.5px] text-ink-muted">{p.role}</div>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setCaptainId(isC ? null : id)}
                          className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                            isC
                              ? 'bg-brand-gold text-[#0A0A0E]'
                              : 'bg-elevated text-ink-muted hover:text-ink'
                          }`}
                          title="Set Captain"
                        >
                          C
                        </button>
                        <button
                          type="button"
                          onClick={() => setViceCaptainId(isVC ? null : id)}
                          className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                            isVC
                              ? 'bg-status-info text-white'
                              : 'bg-elevated text-ink-muted hover:text-ink'
                          }`}
                          title="Set Vice-Captain"
                        >
                          VC
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleXi(id)}
                          aria-label={`Remove ${p.full_name}`}
                          className="ml-0.5 text-ink-muted hover:text-status-danger"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Impact Subs */}
            <div className="mt-4 border-t border-border-subtle pt-3">
              <div className="mb-2 text-xs font-semibold text-ink">
                Impact Substitutes ({impactIds.length}/5)
              </div>
              <div className="flex flex-wrap gap-1.5">
                {impactIds.length === 0 ? (
                  <span className="text-[11px] text-ink-muted">No Impact Subs selected</span>
                ) : (
                  impactIds.map((id) => {
                    const p = playerMap.get(id);
                    return (
                      <Badge key={id} tone="info">
                        {p?.full_name || id}
                        <button type="button" onClick={() => toggleImpact(id)} className="ml-1">
                          <X className="h-3 w-3" />
                        </button>
                      </Badge>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Right Squad Intelligence Panel */}
        <Surface className="space-y-4 p-5 lg:col-span-4">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-xl font-bold text-ink">Squad Intelligence</h3>
            {evalBusy && <Badge tone="info">Updating...</Badge>}
          </div>

          <div className="flex items-center justify-center rounded-[10px] border border-border-subtle bg-elevated py-4">
            <RatingGauge
              value={intel?.balance_score ?? null}
              label="Balance Score"
              size={130}
            />
          </div>

          {/* Validation Checklist */}
          <div>
            <h4 className="mb-2 text-xs font-semibold text-ink-secondary">Validation Checklist</h4>
            {intel?.checks && intel.checks.length > 0 ? (
              <div className="space-y-1.5">
                {intel.checks.map((c, i) => {
                  const isCountCheck =
                    c.id === 'xi_size' ||
                    c.id === 'player_count' ||
                    /11 players|playing xi/i.test(c.label);
                  const optimisticPassed = isCountCheck
                    ? selectedIds.length === 11
                    : c.passed;
                  const optimisticDetail = isCountCheck
                    ? `${selectedIds.length}/11 players selected`
                    : c.detail;
                  return (
                    <div
                      key={`${c.label}-${i}`}
                      className="flex items-start gap-2 rounded-[6px] border border-border-subtle bg-elevated px-3 py-2 text-xs"
                    >
                      {optimisticPassed ? (
                        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-status-win" />
                      ) : (
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-status-warn" />
                      )}
                      <div className="min-w-0">
                        <div className="font-medium text-ink">{c.label}</div>
                        {optimisticDetail && (
                          <div className="text-[11px] text-ink-muted">{optimisticDetail}</div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-xs text-ink-muted">
                Add players to run live balance, wicket-keeper, and bowling-option checks.
              </p>
            )}
          </div>

          {/* Strength Meters */}
          {intel?.strength_meters && intel.strength_meters.length > 0 && (
            <div className="space-y-2.5 border-t border-border-subtle pt-3">
              <h4 className="text-xs font-semibold text-ink-secondary">Department Strength</h4>
              {intel.strength_meters.map((m, i) => (
                <div key={`${m.label}-${i}`}>
                  <div className="mb-1 flex justify-between text-xs">
                    <span className="text-ink-secondary">{m.label}</span>
                    <span className="font-mono font-semibold text-ink">
                      {m.score !== null && m.score !== undefined ? `${m.score.toFixed(0)}` : 'N/A'}
                    </span>
                  </div>
                  <ProgressBar value={m.score ?? 0} heightClass="h-1.5" />
                </div>
              ))}
            </div>
          )}

          {intel?.warnings && intel.warnings.length > 0 && (
            <div className="rounded-[8px] border border-status-warn/30 bg-status-warn-soft p-3 text-xs text-ink">
              <div className="font-semibold mb-1">Selection Warnings</div>
              <ul className="list-disc pl-4 space-y-0.5 text-ink-secondary">
                {intel.warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </div>
          )}
        </Surface>
      </div>

      {/* Saved XIs Modal */}
      <Modal
        open={loadOpen}
        onClose={() => setLoadOpen(false)}
        title={`Saved ${teamCode} Playing XIs`}
        maxWidthClass="max-w-xl"
      >
        {savedSquads.length === 0 ? (
          <p className="py-6 text-center text-xs text-ink-muted">
            No saved combinations yet. Build a Playing XI and click Save XI.
          </p>
        ) : (
          <div className="divide-y divide-border-subtle">
            {savedSquads.map((sq) => (
              <div key={sq.id} className="flex items-center justify-between gap-3 py-3">
                <div>
                  <div className="font-semibold text-sm text-ink">{sq.name}</div>
                  <div className="text-xs text-ink-muted">
                    {sq.player_ids?.length ?? 0} players · Balance{' '}
                    {sq.balance_score !== null && sq.balance_score !== undefined
                      ? Number(sq.balance_score).toFixed(0)
                      : '—'}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <Button variant="primary" size="sm" onClick={() => loadSaved(sq)}>
                    Load
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => void handleDeleteSquad(sq.id)}
                  >
                    <Trash2 className="h-3.5 w-3.5 text-status-danger" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Modal>
    </div>
  );
};
