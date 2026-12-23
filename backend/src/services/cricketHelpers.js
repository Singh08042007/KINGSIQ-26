'use strict';

const { z } = require('zod');
const { v4: uuidv4 } = require('uuid');
const { query } = require('../db/pool');

const uuidSchema = z.string().uuid('Invalid UUID format.');

const VALID_ROLES = ['Batter', 'Wicket-Keeper', 'All-Rounder', 'Bowler'];
const VALID_BOWLING_TYPES = ['Pace', 'Spin', 'Medium', 'None'];
const VALID_AVAILABILITY = ['Available', 'Injured', 'Unavailable', 'Doubtful'];

const NUMERIC_STAT_FIELDS = [
  'matches',
  'innings_batted',
  'runs',
  'balls_faced',
  'highest_score',
  'not_outs',
  'fifties',
  'hundreds',
  'fours',
  'sixes',
  'dot_balls_faced',
  'batting_avg',
  'strike_rate',
  'pp_runs',
  'pp_balls',
  'pp_sr',
  'mid_runs',
  'mid_balls',
  'mid_sr',
  'death_runs',
  'death_balls',
  'death_sr',
  'vs_pace_avg',
  'vs_pace_sr',
  'vs_spin_avg',
  'vs_spin_sr',
  'innings_bowled',
  'overs_bowled',
  'runs_conceded',
  'wickets',
  'bowling_avg',
  'economy_rate',
  'bowling_sr',
  'dot_balls_bowled',
  'maidens',
  'wides',
  'no_balls',
  'pp_econ',
  'pp_wickets',
  'mid_econ',
  'mid_wickets',
  'death_econ',
  'death_wickets',
  'vs_lhb_econ',
  'vs_rhb_econ',
  'catches',
  'stumpings',
  'run_outs',
];

const INT_STAT_FIELDS = new Set([
  'matches',
  'innings_batted',
  'runs',
  'balls_faced',
  'highest_score',
  'not_outs',
  'fifties',
  'hundreds',
  'fours',
  'sixes',
  'dot_balls_faced',
  'pp_runs',
  'pp_balls',
  'mid_runs',
  'mid_balls',
  'death_runs',
  'death_balls',
  'innings_bowled',
  'runs_conceded',
  'wickets',
  'dot_balls_bowled',
  'maidens',
  'wides',
  'no_balls',
  'pp_wickets',
  'mid_wickets',
  'death_wickets',
  'catches',
  'stumpings',
  'run_outs',
]);

function normalizePlayerName(name) {
  return String(name || '')
    .replace(/\((?:c|vc|wk|captain|vice[- ]?captain)\)/gi, '')
    .replace(/[*†]/g, '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\s.'-]/g, '')
    .replace(/\s+/g, ' ');
}

function normalizeRole(rawRole) {
  const s = String(rawRole || '').trim().toLowerCase();
  if (!s) return 'Batter';
  if (/wicket|wk|keeper|wk[- ]?bat|bat[- ]?wk/.test(s)) return 'Wicket-Keeper';
  if (/all[- ]?round|\bar\b|batting all|bowling all/.test(s)) return 'All-Rounder';
  if (/bowl|pacer|fast|spinner|seamer|medium/.test(s)) return 'Bowler';
  if (/bat|opener|top[- ]?order|middle[- ]?order|finisher/.test(s)) return 'Batter';
  return 'Batter';
}

function normalizeBowlingType(raw) {
  if (!raw) return null;
  const s = String(raw).trim().toLowerCase();
  if (!s || s === 'none' || s === 'n/a') return 'None';
  if (/fast|pace|seam|quick|express/.test(s)) return 'Pace';
  if (/spin|orthodox|chinaman|leg|off[- ]?break|googl/.test(s)) return 'Spin';
  if (/medium/.test(s)) return 'Medium';
  return null;
}

function normalizeAvailability(raw) {
  if (!raw) return 'Available';
  const s = String(raw).trim().toLowerCase();
  if (/injur|out|ruled/.test(s)) return 'Injured';
  if (/doubt|fitness|monitor|questionable/.test(s)) return 'Doubtful';
  if (/unavail|withdr|absent|rested/.test(s)) return 'Unavailable';
  return 'Available';
}

function toNumOrNull(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function toIntOrNull(value) {
  const n = toNumOrNull(value);
  return n !== null ? Math.round(n) : null;
}

function nonEmptyString(value) {
  if (value === null || value === undefined) return null;
  const s = String(value).trim();
  return s.length > 0 ? s : null;
}

function isOverseasFromNationality(nationality, explicitFlag = undefined) {
  if (typeof explicitFlag === 'boolean') return explicitFlag;
  const nat = nonEmptyString(nationality);
  if (!nat) return false;
  return !/^(ind|india|indian)$/i.test(nat);
}

function serializeTeam(row) {
  if (!row) return null;
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    short_name: row.short_name || row.name,
    primary_color: row.primary_color || '#64748B',
    secondary_color: row.secondary_color || '#CBD5E1',
    is_primary: Boolean(row.is_primary),
    logo_url: row.logo_url || null,
    home_venue: row.home_venue || null,
    created_at: row.created_at,
    player_count: row.player_count !== undefined ? Number(row.player_count) : undefined,
    players_with_stats: row.players_with_stats !== undefined ? Number(row.players_with_stats) : undefined,
    stat_coverage_pct:
      row.stat_coverage_pct !== undefined && row.stat_coverage_pct !== null
        ? Number(row.stat_coverage_pct)
        : undefined,
  };
}

function serializePlayer(row) {
  if (!row) return null;
  return {
    id: row.id,
    team_id: row.team_id,
    team_code: row.team_code || undefined,
    team_name: row.team_name || undefined,
    full_name: row.full_name,
    normalized_name: row.normalized_name,
    role: row.role,
    designation: row.designation || null,
    is_captain: Boolean(row.is_captain),
    is_vice_captain: Boolean(row.is_vice_captain),
    nationality: row.nationality || null,
    is_overseas: Boolean(row.is_overseas),
    batting_style: row.batting_style || null,
    bowling_style: row.bowling_style || null,
    bowling_type: row.bowling_type || null,
    availability_status: row.availability_status || 'Available',
    availability_notes: row.availability_notes || null,
    photo_url: row.photo_url || null,
    source_file: row.source_file || null,
    has_stats: row.has_stats !== undefined ? Boolean(row.has_stats) : undefined,
    stats_count: row.stats_count !== undefined ? Number(row.stats_count) : undefined,
    logs_count: row.logs_count !== undefined ? Number(row.logs_count) : undefined,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function serializeStatsRecord(row) {
  if (!row) return null;
  const out = {
    id: row.id,
    player_id: row.player_id,
    season: row.season || 'Overall',
    format: row.format || 'T20',
    source: row.source || 'Manual',
    updated_at: row.updated_at,
    best_bowling: row.best_bowling || null,
    extra_metrics: row.extra_metrics && typeof row.extra_metrics === 'object' ? row.extra_metrics : {},
  };
  for (const field of NUMERIC_STAT_FIELDS) {
    out[field] = toNumOrNull(row[field]);
  }
  return out;
}

function serializeMatchLog(row) {
  if (!row) return null;
  return {
    id: row.id,
    player_id: row.player_id,
    match_date: row.match_date ? String(row.match_date).slice(0, 10) : null,
    opponent_code: row.opponent_code || null,
    venue: row.venue || null,
    season: row.season || null,
    format: row.format || 'T20',
    runs: toIntOrNull(row.runs),
    balls_faced: toIntOrNull(row.balls_faced),
    fours: toIntOrNull(row.fours),
    sixes: toIntOrNull(row.sixes),
    dismissed: row.dismissed !== undefined ? Boolean(row.dismissed) : true,
    overs_bowled: toNumOrNull(row.overs_bowled),
    runs_conceded: toIntOrNull(row.runs_conceded),
    wickets: toIntOrNull(row.wickets),
    dot_balls_bowled: toIntOrNull(row.dot_balls_bowled),
    catches: toIntOrNull(row.catches) ?? 0,
    stumpings: toIntOrNull(row.stumpings) ?? 0,
    source: row.source || 'Manual',
    created_at: row.created_at,
  };
}

function buildUnavailableEval(player) {
  return {
    player_id: player.id,
    full_name: player.full_name,
    role: player.role,
    data_status: 'unavailable',
    status_label: 'Data unavailable',
    data_label: 'Data unavailable',
    data_coverage_pct: 0,
    rating: null,
    rating_confidence: 'none',
    batting_score: null,
    bowling_score: null,
    keeping_score: null,
    recorded_stats: {},
    derived_metrics: {},
    rating_factors: [],
    radar_metrics: [],
    phase_heatmap: [],
    form_series: [],
    insights: [],
  };
}

async function getPrimaryTeam(client = null) {
  const exec = client ? client.query.bind(client) : query;
  const res = await exec(
    `SELECT * FROM kingsiq.teams WHERE is_primary = TRUE OR code = 'PBKS' ORDER BY is_primary DESC LIMIT 1`
  );
  return res.rows[0] || null;
}

async function loadPlayersWithStats(playerIds, client = null) {
  if (!Array.isArray(playerIds) || playerIds.length === 0) return [];
  const exec = client ? client.query.bind(client) : query;

  const uniqueIds = [...new Set(playerIds.filter((id) => uuidSchema.safeParse(id).success))];
  if (uniqueIds.length === 0) return [];

  const playersRes = await exec(
    `SELECT p.*, t.code AS team_code, t.name AS team_name
     FROM kingsiq.players p
     JOIN kingsiq.teams t ON t.id = p.team_id
     WHERE p.id = ANY($1::uuid[])`,
    [uniqueIds]
  );

  if (playersRes.rows.length === 0) return [];

  const foundIds = playersRes.rows.map((p) => p.id);

  let statsRes;
  let logsRes;
  if (client) {
    statsRes = await exec(
      `SELECT * FROM kingsiq.player_stats
       WHERE player_id = ANY($1::uuid[])
       ORDER BY updated_at DESC`,
      [foundIds]
    );
    logsRes = await exec(
      `SELECT * FROM kingsiq.player_match_logs
       WHERE player_id = ANY($1::uuid[])
       ORDER BY match_date DESC NULLS LAST, created_at DESC`,
      [foundIds]
    );
  } else {
    [statsRes, logsRes] = await Promise.all([
      exec(
        `SELECT * FROM kingsiq.player_stats
         WHERE player_id = ANY($1::uuid[])
         ORDER BY updated_at DESC`,
        [foundIds]
      ),
      exec(
        `SELECT * FROM kingsiq.player_match_logs
         WHERE player_id = ANY($1::uuid[])
         ORDER BY match_date DESC NULLS LAST, created_at DESC`,
        [foundIds]
      ),
    ]);
  }

  const statsMap = new Map();
  for (const row of statsRes.rows) {
    if (!statsMap.has(row.player_id)) statsMap.set(row.player_id, []);
    statsMap.get(row.player_id).push(serializeStatsRecord(row));
  }

  const logsMap = new Map();
  for (const row of logsRes.rows) {
    if (!logsMap.has(row.player_id)) logsMap.set(row.player_id, []);
    logsMap.get(row.player_id).push(serializeMatchLog(row));
  }

  // Preserve requested ordering
  const rowMap = new Map(playersRes.rows.map((r) => [r.id, r]));
  const results = [];
  for (const id of uniqueIds) {
    const row = rowMap.get(id);
    if (!row) continue;
    const statsRecords = statsMap.get(id) || [];
    const matchLogs = logsMap.get(id) || [];
    results.push({
      player: {
        ...serializePlayer(row),
        has_stats: statsRecords.length > 0 || matchLogs.length > 0,
        stats_count: statsRecords.length,
        logs_count: matchLogs.length,
      },
      stats_records: statsRecords,
      match_logs: matchLogs,
    });
  }
  return results;
}

async function loadTeamPlayersWithStats(teamId, client = null) {
  const exec = client ? client.query.bind(client) : query;
  const res = await exec(
    `SELECT id FROM kingsiq.players WHERE team_id = $1 ORDER BY is_captain DESC, is_vice_captain DESC, role ASC, full_name ASC`,
    [teamId]
  );
  return loadPlayersWithStats(
    res.rows.map((r) => r.id),
    client
  );
}

async function upsertPlayerStats(client, playerId, statsObj, defaults = {}) {
  const season = nonEmptyString(statsObj.season) || defaults.season || 'Overall';
  const format = nonEmptyString(statsObj.format) || defaults.format || 'T20';
  const source = nonEmptyString(statsObj.source) || defaults.source || 'Manual';

  const cols = ['id', 'player_id', 'season', 'format', 'source', 'updated_at'];
  const vals = [uuidv4(), playerId, season, format, source];
  const placeholders = ['$1', '$2', '$3', '$4', '$5', 'NOW()'];
  const updateSets = ['source = EXCLUDED.source', 'updated_at = NOW()'];

  let idx = 6;
  for (const field of NUMERIC_STAT_FIELDS) {
    if (statsObj[field] !== undefined && statsObj[field] !== null && statsObj[field] !== '') {
      const numVal = INT_STAT_FIELDS.has(field) ? toIntOrNull(statsObj[field]) : toNumOrNull(statsObj[field]);
      if (numVal !== null && numVal >= 0) {
        cols.push(field);
        vals.push(numVal);
        placeholders.push(`$${idx}`);
        updateSets.push(`${field} = EXCLUDED.${field}`);
        idx += 1;
      }
    }
  }

  if (statsObj.best_bowling !== undefined && statsObj.best_bowling !== null && String(statsObj.best_bowling).trim() !== '') {
    cols.push('best_bowling');
    vals.push(String(statsObj.best_bowling).trim());
    placeholders.push(`$${idx}`);
    updateSets.push(`best_bowling = EXCLUDED.best_bowling`);
    idx += 1;
  }

  if (statsObj.extra_metrics && typeof statsObj.extra_metrics === 'object' && !Array.isArray(statsObj.extra_metrics)) {
    cols.push('extra_metrics');
    vals.push(JSON.stringify(statsObj.extra_metrics));
    placeholders.push(`$${idx}::jsonb`);
    updateSets.push(`extra_metrics = COALESCE(kingsiq.player_stats.extra_metrics, '{}'::jsonb) || EXCLUDED.extra_metrics`);
    idx += 1;
  }

  const sql = `
    INSERT INTO kingsiq.player_stats (${cols.join(', ')})
    VALUES (${placeholders.join(', ')})
    ON CONFLICT (player_id, season, format) DO UPDATE
    SET ${updateSets.join(', ')}
    RETURNING *
  `;
  const res = await client.query(sql, vals);
  return serializeStatsRecord(res.rows[0]);
}

async function computeH2HRecord(pbksTeamId, opponentTeamId) {
  if (!pbksTeamId || !opponentTeamId) {
    return {
      total_matches: 0,
      pbks_wins: 0,
      opponent_wins: 0,
      no_result: 0,
      recent_matches: [],
      data_status: 'unavailable',
      note: 'No recorded historical H2H matches in database.',
    };
  }

  const res = await query(
    `SELECT m.id, m.name, m.venue, m.pitch_type, m.match_date, m.format,
            m.winner_team_id, m.result_summary, m.is_historical, m.status,
            wt.code AS winner_code, wt.name AS winner_name,
            pt.code AS pbks_code, ot.code AS opponent_code
     FROM kingsiq.matches m
     LEFT JOIN kingsiq.teams wt ON wt.id = m.winner_team_id
     LEFT JOIN kingsiq.teams pt ON pt.id = m.pbks_team_id
     LEFT JOIN kingsiq.teams ot ON ot.id = m.opponent_team_id
     WHERE (m.status = 'completed' OR m.is_historical = TRUE)
       AND (
         (m.pbks_team_id = $1 AND m.opponent_team_id = $2)
         OR (m.pbks_team_id = $2 AND m.opponent_team_id = $1)
       )
     ORDER BY m.match_date DESC NULLS LAST`,
    [pbksTeamId, opponentTeamId]
  );

  if (res.rows.length === 0) {
    return {
      total_matches: 0,
      pbks_wins: 0,
      opponent_wins: 0,
      no_result: 0,
      recent_matches: [],
      data_status: 'unavailable',
      note: 'No recorded historical H2H matches yet.',
    };
  }

  let pbksWins = 0;
  let opponentWins = 0;
  let noResult = 0;
  for (const row of res.rows) {
    if (row.winner_team_id === pbksTeamId) pbksWins += 1;
    else if (row.winner_team_id === opponentTeamId) opponentWins += 1;
    else noResult += 1;
  }

  const allMatches = res.rows.map((r) => ({
    id: r.id,
    name: r.name,
    venue: r.venue,
    pitch_type: r.pitch_type,
    match_date: r.match_date,
    winner: r.winner_code || r.winner_name || null,
    winner_code: r.winner_code,
    winner_name: r.winner_name,
    result_summary: r.result_summary,
  }));

  return {
    total_matches: res.rows.length,
    pbks_wins: pbksWins,
    opponent_wins: opponentWins,
    no_result: noResult,
    pbks_win_pct: Math.round((pbksWins / res.rows.length) * 1000) / 10,
    all_matches: allMatches,
    recent_matches: allMatches.slice(0, 10),
    data_status: 'recorded',
    note: `Computed from ${res.rows.length} recorded match(es) in PostgreSQL.`,
  };
}

async function loadHistoricalMatchesForModel() {
  const res = await query(
    `SELECT m.id, m.name, m.match_date, m.venue, m.pitch_type, m.weather, m.dew_factor,
            m.format, m.overs_limit, m.toss_decision, m.result_summary,
            pt.code AS pbks_code, ot.code AS opponent_code,
            tw.code AS toss_winner_code, bf.code AS batting_first_code,
            wt.code AS winner_code,
            inn1.total_runs AS inn1_runs, inn2.total_runs AS inn2_runs
     FROM kingsiq.matches m
     LEFT JOIN kingsiq.teams pt ON pt.id = m.pbks_team_id
     LEFT JOIN kingsiq.teams ot ON ot.id = m.opponent_team_id
     LEFT JOIN kingsiq.teams tw ON tw.id = m.toss_winner_team_id
     LEFT JOIN kingsiq.teams bf ON bf.id = m.batting_first_team_id
     LEFT JOIN kingsiq.teams wt ON wt.id = m.winner_team_id
     LEFT JOIN kingsiq.match_innings inn1 ON inn1.match_id = m.id AND inn1.innings_number = 1
     LEFT JOIN kingsiq.match_innings inn2 ON inn2.match_id = m.id AND inn2.innings_number = 2
     WHERE (m.is_historical = TRUE OR m.status = 'completed')
       AND m.winner_team_id IS NOT NULL
     ORDER BY m.match_date ASC NULLS LAST, m.created_at ASC`
  );

  return res.rows.map((r) => ({
    match_date: r.match_date ? new Date(r.match_date).toISOString().slice(0, 10) : null,
    team_a: r.pbks_code || 'PBKS',
    team_b: r.opponent_code || 'OPP',
    venue: r.venue || null,
    pitch_type: r.pitch_type || 'Balanced',
    dew_factor: Boolean(r.dew_factor),
    toss_winner: r.toss_winner_code || null,
    toss_decision: r.toss_decision || null,
    batting_first: r.batting_first_code || null,
    winner: r.winner_code || null,
    team_a_score: toIntOrNull(r.inn1_runs),
    team_b_score: toIntOrNull(r.inn2_runs),
  }));
}

async function resolveSquadPlayerIds({ squadId = null, playerIds = null, fallbackTeamId = null }) {
  if (Array.isArray(playerIds) && playerIds.length > 0) {
    return { playerIds, captainId: null, viceCaptainId: null, impactPlayerIds: [] };
  }
  if (squadId && uuidSchema.safeParse(squadId).success) {
    const sqRes = await query(`SELECT * FROM kingsiq.squad_combinations WHERE id = $1`, [squadId]);
    if (sqRes.rows.length > 0) {
      const sq = sqRes.rows[0];
      return {
        playerIds: Array.isArray(sq.player_ids) ? sq.player_ids : [],
        impactPlayerIds: Array.isArray(sq.impact_player_ids) ? sq.impact_player_ids : [],
        captainId: sq.captain_id || null,
        viceCaptainId: sq.vice_captain_id || null,
        squad: sq,
      };
    }
  }
  if (fallbackTeamId && uuidSchema.safeParse(fallbackTeamId).success) {
    const pRes = await query(
      `SELECT id FROM kingsiq.players
       WHERE team_id = $1 AND availability_status != 'Unavailable'
       ORDER BY is_captain DESC, is_vice_captain DESC, role ASC, full_name ASC
       LIMIT 11`,
      [fallbackTeamId]
    );
    return {
      playerIds: pRes.rows.map((r) => r.id),
      impactPlayerIds: [],
      captainId: null,
      viceCaptainId: null,
    };
  }
  return { playerIds: [], impactPlayerIds: [], captainId: null, viceCaptainId: null };
}

function flattenPlayerForPython(item) {
  if (!item) return null;
  if (item.player && typeof item.player === 'object') {
    return {
      ...item.player,
      player_id: item.player.id,
      stats_records: Array.isArray(item.stats_records) ? item.stats_records : [],
      match_logs: Array.isArray(item.match_logs) ? item.match_logs : [],
    };
  }
  return item;
}

module.exports = {
  uuidSchema,
  VALID_ROLES,
  VALID_BOWLING_TYPES,
  VALID_AVAILABILITY,
  NUMERIC_STAT_FIELDS,
  INT_STAT_FIELDS,
  normalizePlayerName,
  normalizeRole,
  normalizeBowlingType,
  normalizeAvailability,
  toNumOrNull,
  toIntOrNull,
  nonEmptyString,
  isOverseasFromNationality,
  serializeTeam,
  serializePlayer,
  serializeStatsRecord,
  serializeMatchLog,
  buildUnavailableEval,
  flattenPlayerForPython,
  getPrimaryTeam,
  loadPlayersWithStats,
  loadTeamPlayersWithStats,
  upsertPlayerStats,
  computeH2HRecord,
  loadHistoricalMatchesForModel,
  resolveSquadPlayerIds,
};
