'use strict';

/**
 * Additive, idempotent migration for KINGSIQ Cricket Intelligence tables
 * inside the isolated `kingsiq` schema. Never drops, resets, or alters any
 * existing database or non-cricket table. Never invents player stats or H2H data.
 */
const { v4: uuidv4 } = require('uuid');
const { pool, closePool } = require('./pool');

const IPL_TEAMS = [
  {
    code: 'PBKS',
    name: 'Punjab Kings',
    short_name: 'Punjab',
    primary_color: '#D71920',
    secondary_color: '#C4CBD6',
    is_primary: true,
    home_venue: 'Maharaja Yadavindra Singh International Cricket Stadium, Mullanpur',
  },
  {
    code: 'CSK',
    name: 'Chennai Super Kings',
    short_name: 'Chennai',
    primary_color: '#F9CD05',
    secondary_color: '#1C3C6E',
    is_primary: false,
    home_venue: 'M. A. Chidambaram Stadium, Chennai',
  },
  {
    code: 'MI',
    name: 'Mumbai Indians',
    short_name: 'Mumbai',
    primary_color: '#004BA0',
    secondary_color: '#D1AB3E',
    is_primary: false,
    home_venue: 'Wankhede Stadium, Mumbai',
  },
  {
    code: 'RCB',
    name: 'Royal Challengers Bengaluru',
    short_name: 'Bengaluru',
    primary_color: '#EC1C24',
    secondary_color: '#1D1D1D',
    is_primary: false,
    home_venue: 'M. Chinnaswamy Stadium, Bengaluru',
  },
  {
    code: 'KKR',
    name: 'Kolkata Knight Riders',
    short_name: 'Kolkata',
    primary_color: '#3A225D',
    secondary_color: '#B3A123',
    is_primary: false,
    home_venue: 'Eden Gardens, Kolkata',
  },
  {
    code: 'SRH',
    name: 'Sunrisers Hyderabad',
    short_name: 'Hyderabad',
    primary_color: '#FF822A',
    secondary_color: '#1A1A1A',
    is_primary: false,
    home_venue: 'Rajiv Gandhi International Cricket Stadium, Hyderabad',
  },
  {
    code: 'RR',
    name: 'Rajasthan Royals',
    short_name: 'Rajasthan',
    primary_color: '#EA1A85',
    secondary_color: '#254AA5',
    is_primary: false,
    home_venue: 'Sawai Mansingh Stadium, Jaipur',
  },
  {
    code: 'DC',
    name: 'Delhi Capitals',
    short_name: 'Delhi',
    primary_color: '#004C93',
    secondary_color: '#EF1B23',
    is_primary: false,
    home_venue: 'Arun Jaitley Stadium, Delhi',
  },
  {
    code: 'GT',
    name: 'Gujarat Titans',
    short_name: 'Gujarat',
    primary_color: '#1B2133',
    secondary_color: '#BFA25C',
    is_primary: false,
    home_venue: 'Narendra Modi Stadium, Ahmedabad',
  },
  {
    code: 'LSG',
    name: 'Lucknow Super Giants',
    short_name: 'Lucknow',
    primary_color: '#0057E2',
    secondary_color: '#F39200',
    is_primary: false,
    home_venue: 'BRSABV Ekana Cricket Stadium, Lucknow',
  },
];

const CRICKET_MIGRATION_STATEMENTS = [
  `CREATE SCHEMA IF NOT EXISTS kingsiq`,

  `CREATE TABLE IF NOT EXISTS kingsiq.teams (
    id UUID PRIMARY KEY,
    code TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    short_name TEXT,
    primary_color TEXT,
    secondary_color TEXT,
    is_primary BOOLEAN NOT NULL DEFAULT FALSE,
    logo_url TEXT,
    home_venue TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,

  `CREATE TABLE IF NOT EXISTS kingsiq.players (
    id UUID PRIMARY KEY,
    team_id UUID NOT NULL REFERENCES kingsiq.teams(id) ON DELETE CASCADE,
    full_name TEXT NOT NULL,
    normalized_name TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('Batter','Wicket-Keeper','All-Rounder','Bowler')),
    designation TEXT,
    is_captain BOOLEAN NOT NULL DEFAULT FALSE,
    is_vice_captain BOOLEAN NOT NULL DEFAULT FALSE,
    nationality TEXT,
    is_overseas BOOLEAN NOT NULL DEFAULT FALSE,
    batting_style TEXT,
    bowling_style TEXT,
    bowling_type TEXT CHECK (bowling_type IN ('Pace','Spin','Medium','None') OR bowling_type IS NULL),
    availability_status TEXT NOT NULL DEFAULT 'Available' CHECK (availability_status IN ('Available','Injured','Unavailable','Doubtful')),
    availability_notes TEXT,
    photo_url TEXT,
    source_file TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE(team_id, normalized_name)
  )`,

  `CREATE INDEX IF NOT EXISTS idx_kingsiq_players_team_id
     ON kingsiq.players(team_id)`,
  `CREATE INDEX IF NOT EXISTS idx_kingsiq_players_role
     ON kingsiq.players(team_id, role)`,
  `CREATE INDEX IF NOT EXISTS idx_kingsiq_players_normalized_name
     ON kingsiq.players(normalized_name)`,

  `CREATE TABLE IF NOT EXISTS kingsiq.player_stats (
    id UUID PRIMARY KEY,
    player_id UUID NOT NULL REFERENCES kingsiq.players(id) ON DELETE CASCADE,
    season TEXT NOT NULL DEFAULT 'Overall',
    format TEXT NOT NULL DEFAULT 'T20',
    source TEXT NOT NULL DEFAULT 'Manual',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    matches INT,
    innings_batted INT,
    runs INT,
    balls_faced INT,
    highest_score INT,
    not_outs INT,
    fifties INT,
    hundreds INT,
    fours INT,
    sixes INT,
    dot_balls_faced INT,
    batting_avg NUMERIC,
    strike_rate NUMERIC,
    pp_runs INT,
    pp_balls INT,
    pp_sr NUMERIC,
    mid_runs INT,
    mid_balls INT,
    mid_sr NUMERIC,
    death_runs INT,
    death_balls INT,
    death_sr NUMERIC,
    vs_pace_avg NUMERIC,
    vs_pace_sr NUMERIC,
    vs_spin_avg NUMERIC,
    vs_spin_sr NUMERIC,
    innings_bowled INT,
    overs_bowled NUMERIC,
    runs_conceded INT,
    wickets INT,
    bowling_avg NUMERIC,
    economy_rate NUMERIC,
    bowling_sr NUMERIC,
    best_bowling TEXT,
    dot_balls_bowled INT,
    maidens INT,
    wides INT,
    no_balls INT,
    pp_econ NUMERIC,
    pp_wickets INT,
    mid_econ NUMERIC,
    mid_wickets INT,
    death_econ NUMERIC,
    death_wickets INT,
    vs_lhb_econ NUMERIC,
    vs_rhb_econ NUMERIC,
    catches INT,
    stumpings INT,
    run_outs INT,
    extra_metrics JSONB NOT NULL DEFAULT '{}'::jsonb,
    UNIQUE(player_id, season, format)
  )`,

  `CREATE INDEX IF NOT EXISTS idx_kingsiq_player_stats_player_id
     ON kingsiq.player_stats(player_id)`,

  `CREATE TABLE IF NOT EXISTS kingsiq.player_match_logs (
    id UUID PRIMARY KEY,
    player_id UUID NOT NULL REFERENCES kingsiq.players(id) ON DELETE CASCADE,
    match_date DATE,
    opponent_code TEXT,
    venue TEXT,
    season TEXT,
    format TEXT NOT NULL DEFAULT 'T20',
    runs INT,
    balls_faced INT,
    fours INT,
    sixes INT,
    dismissed BOOLEAN DEFAULT TRUE,
    overs_bowled NUMERIC,
    runs_conceded INT,
    wickets INT,
    dot_balls_bowled INT,
    catches INT DEFAULT 0,
    stumpings INT DEFAULT 0,
    source TEXT NOT NULL DEFAULT 'Manual',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,

  `CREATE INDEX IF NOT EXISTS idx_kingsiq_player_match_logs_player_date
     ON kingsiq.player_match_logs(player_id, match_date DESC NULLS LAST, created_at DESC)`,

  `CREATE TABLE IF NOT EXISTS kingsiq.squad_combinations (
    id UUID PRIMARY KEY,
    team_id UUID NOT NULL REFERENCES kingsiq.teams(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    description TEXT,
    captain_id UUID REFERENCES kingsiq.players(id) ON DELETE SET NULL,
    vice_captain_id UUID REFERENCES kingsiq.players(id) ON DELETE SET NULL,
    player_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
    impact_player_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
    balance_score NUMERIC,
    intelligence_snapshot JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,

  `CREATE INDEX IF NOT EXISTS idx_kingsiq_squad_combinations_team_id
     ON kingsiq.squad_combinations(team_id, updated_at DESC)`,

  `CREATE TABLE IF NOT EXISTS kingsiq.matches (
    id UUID PRIMARY KEY,
    name TEXT NOT NULL,
    pbks_team_id UUID REFERENCES kingsiq.teams(id),
    opponent_team_id UUID REFERENCES kingsiq.teams(id),
    pbks_squad_id UUID REFERENCES kingsiq.squad_combinations(id) ON DELETE SET NULL,
    opponent_squad_id UUID REFERENCES kingsiq.squad_combinations(id) ON DELETE SET NULL,
    venue TEXT,
    pitch_type TEXT NOT NULL DEFAULT 'Balanced',
    weather TEXT NOT NULL DEFAULT 'Clear',
    dew_factor BOOLEAN NOT NULL DEFAULT FALSE,
    match_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    format TEXT NOT NULL DEFAULT 'T20',
    overs_limit INT NOT NULL DEFAULT 20,
    toss_winner_team_id UUID REFERENCES kingsiq.teams(id),
    toss_decision TEXT,
    batting_first_team_id UUID REFERENCES kingsiq.teams(id),
    status TEXT NOT NULL DEFAULT 'scheduled',
    current_innings INT NOT NULL DEFAULT 1,
    winner_team_id UUID REFERENCES kingsiq.teams(id),
    result_summary TEXT,
    is_historical BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,

  `CREATE INDEX IF NOT EXISTS idx_kingsiq_matches_status_date
     ON kingsiq.matches(status, match_date DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_kingsiq_matches_opponent
     ON kingsiq.matches(opponent_team_id, is_historical)`,

  `CREATE TABLE IF NOT EXISTS kingsiq.match_playing_xis (
    id UUID PRIMARY KEY,
    match_id UUID NOT NULL REFERENCES kingsiq.matches(id) ON DELETE CASCADE,
    team_id UUID NOT NULL REFERENCES kingsiq.teams(id),
    player_id UUID NOT NULL REFERENCES kingsiq.players(id) ON DELETE CASCADE,
    batting_order INT,
    is_captain BOOLEAN NOT NULL DEFAULT FALSE,
    is_vice_captain BOOLEAN NOT NULL DEFAULT FALSE,
    is_impact_sub BOOLEAN NOT NULL DEFAULT FALSE,
    UNIQUE(match_id, team_id, player_id)
  )`,

  `CREATE INDEX IF NOT EXISTS idx_kingsiq_match_playing_xis_match
     ON kingsiq.match_playing_xis(match_id, team_id)`,

  `CREATE TABLE IF NOT EXISTS kingsiq.match_innings (
    id UUID PRIMARY KEY,
    match_id UUID NOT NULL REFERENCES kingsiq.matches(id) ON DELETE CASCADE,
    innings_number INT NOT NULL,
    batting_team_id UUID REFERENCES kingsiq.teams(id),
    bowling_team_id UUID REFERENCES kingsiq.teams(id),
    total_runs INT NOT NULL DEFAULT 0,
    wickets INT NOT NULL DEFAULT 0,
    overs INT NOT NULL DEFAULT 0,
    balls INT NOT NULL DEFAULT 0,
    target INT,
    extras INT NOT NULL DEFAULT 0,
    fours INT NOT NULL DEFAULT 0,
    sixes INT NOT NULL DEFAULT 0,
    dot_balls INT NOT NULL DEFAULT 0,
    is_completed BOOLEAN NOT NULL DEFAULT FALSE,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE(match_id, innings_number)
  )`,

  `CREATE INDEX IF NOT EXISTS idx_kingsiq_match_innings_match
     ON kingsiq.match_innings(match_id, innings_number)`,

  `CREATE TABLE IF NOT EXISTS kingsiq.score_updates (
    id UUID PRIMARY KEY,
    match_id UUID NOT NULL REFERENCES kingsiq.matches(id) ON DELETE CASCADE,
    innings_number INT NOT NULL,
    sequence_no INT NOT NULL,
    update_mode TEXT NOT NULL DEFAULT 'manual',
    total_runs INT NOT NULL,
    wickets INT NOT NULL,
    overs INT NOT NULL,
    balls INT NOT NULL,
    runs_delta INT NOT NULL DEFAULT 0,
    wickets_delta INT NOT NULL DEFAULT 0,
    is_boundary_four BOOLEAN NOT NULL DEFAULT FALSE,
    is_boundary_six BOOLEAN NOT NULL DEFAULT FALSE,
    is_dot BOOLEAN NOT NULL DEFAULT FALSE,
    extra_type TEXT,
    extra_runs INT NOT NULL DEFAULT 0,
    striker_name TEXT,
    striker_runs INT,
    striker_balls INT,
    non_striker_name TEXT,
    non_striker_runs INT,
    non_striker_balls INT,
    bowler_name TEXT,
    bowler_overs NUMERIC,
    bowler_runs INT,
    bowler_wickets INT,
    commentary TEXT,
    is_reverted BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,

  `CREATE INDEX IF NOT EXISTS idx_kingsiq_score_updates_match_inn_seq
     ON kingsiq.score_updates(match_id, innings_number, sequence_no ASC)`,

  `CREATE TABLE IF NOT EXISTS kingsiq.match_predictions (
    id UUID PRIMARY KEY,
    match_id UUID REFERENCES kingsiq.matches(id) ON DELETE CASCADE,
    prediction_type TEXT NOT NULL,
    pbks_team_id UUID REFERENCES kingsiq.teams(id),
    opponent_team_id UUID REFERENCES kingsiq.teams(id),
    model_version TEXT NOT NULL,
    is_preliminary BOOLEAN NOT NULL DEFAULT TRUE,
    confidence_score NUMERIC,
    data_coverage_pct NUMERIC,
    pbks_win_prob NUMERIC NOT NULL,
    opponent_win_prob NUMERIC NOT NULL,
    inputs_snapshot JSONB NOT NULL,
    output_payload JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,

  `CREATE INDEX IF NOT EXISTS idx_kingsiq_match_predictions_match
     ON kingsiq.match_predictions(match_id, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_kingsiq_match_predictions_created
     ON kingsiq.match_predictions(created_at DESC)`,

  `CREATE TABLE IF NOT EXISTS kingsiq.prediction_history (
    id UUID PRIMARY KEY,
    match_id UUID NOT NULL REFERENCES kingsiq.matches(id) ON DELETE CASCADE,
    score_update_id UUID REFERENCES kingsiq.score_updates(id) ON DELETE SET NULL,
    innings_number INT,
    over_label TEXT,
    phase TEXT,
    total_runs INT,
    wickets INT,
    pbks_win_prob NUMERIC NOT NULL,
    opponent_win_prob NUMERIC NOT NULL,
    delta_pbks_prob NUMERIC NOT NULL DEFAULT 0,
    momentum TEXT,
    key_factors JSONB,
    model_version TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,

  `CREATE INDEX IF NOT EXISTS idx_kingsiq_prediction_history_match
     ON kingsiq.prediction_history(match_id, created_at ASC)`,

  `CREATE TABLE IF NOT EXISTS kingsiq.cricket_reports (
    id UUID PRIMARY KEY,
    report_type TEXT NOT NULL,
    title TEXT NOT NULL,
    entity_id UUID,
    summary TEXT,
    payload JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,

  `CREATE INDEX IF NOT EXISTS idx_kingsiq_cricket_reports_created
     ON kingsiq.cricket_reports(created_at DESC)`,

  `CREATE TABLE IF NOT EXISTS kingsiq.data_imports (
    id UUID PRIMARY KEY,
    import_type TEXT NOT NULL,
    team_id UUID REFERENCES kingsiq.teams(id) ON DELETE SET NULL,
    original_filename TEXT NOT NULL,
    sheet_name TEXT,
    rows_processed INT NOT NULL DEFAULT 0,
    rows_inserted INT NOT NULL DEFAULT 0,
    rows_updated INT NOT NULL DEFAULT 0,
    warnings JSONB NOT NULL DEFAULT '[]'::jsonb,
    imported_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,

  `CREATE INDEX IF NOT EXISTS idx_kingsiq_data_imports_imported_at
     ON kingsiq.data_imports(imported_at DESC)`,

  `CREATE TABLE IF NOT EXISTS kingsiq.app_settings (
    key TEXT PRIMARY KEY,
    value JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
];

async function seedIplTeams(client) {
  for (const team of IPL_TEAMS) {
    await client.query(
      `INSERT INTO kingsiq.teams
         (id, code, name, short_name, primary_color, secondary_color, is_primary, home_venue)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (code) DO UPDATE
       SET name = EXCLUDED.name,
           short_name = EXCLUDED.short_name,
           primary_color = COALESCE(kingsiq.teams.primary_color, EXCLUDED.primary_color),
           secondary_color = COALESCE(kingsiq.teams.secondary_color, EXCLUDED.secondary_color),
           is_primary = EXCLUDED.is_primary,
           home_venue = COALESCE(kingsiq.teams.home_venue, EXCLUDED.home_venue)`,
      [
        uuidv4(),
        team.code,
        team.name,
        team.short_name,
        team.primary_color,
        team.secondary_color,
        team.is_primary,
        team.home_venue,
      ]
    );
  }
}

async function seedDefaultSettings(client) {
  const defaults = [
    { key: 'theme_default', value: { theme: 'dark' } },
    { key: 'primary_team_code', value: { code: 'PBKS' } },
  ];
  for (const item of defaults) {
    await client.query(
      `INSERT INTO kingsiq.app_settings (key, value)
       VALUES ($1, $2::jsonb)
       ON CONFLICT (key) DO NOTHING`,
      [item.key, JSON.stringify(item.value)]
    );
  }
}

async function runCricketMigrations(existingClient = null) {
  const client = existingClient || (await pool.connect());
  const ownsTransaction = !existingClient;
  try {
    if (ownsTransaction) {
      await client.query('BEGIN');
    }
    for (const stmt of CRICKET_MIGRATION_STATEMENTS) {
      await client.query(stmt);
    }
    await seedIplTeams(client);
    await seedDefaultSettings(client);
    if (ownsTransaction) {
      await client.query('COMMIT');
    }
    console.log('KINGSIQ cricket schema migration complete (14 tables + 10 IPL teams seeded).');
  } catch (err) {
    if (ownsTransaction) {
      await client.query('ROLLBACK');
    }
    throw err;
  } finally {
    if (!existingClient) {
      client.release();
    }
  }
}

if (require.main === module) {
  runCricketMigrations()
    .then(async () => {
      await closePool();
      process.exit(0);
    })
    .catch(async (err) => {
      console.error('Cricket migration failed:', err.code || '', err.message);
      try {
        await closePool();
      } catch (_) {
        // ignore
      }
      process.exit(1);
    });
}

module.exports = { runCricketMigrations, seedIplTeams, seedDefaultSettings, IPL_TEAMS };
