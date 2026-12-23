'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const { createApp } = require('../src/app');
const { query, closePool } = require('../src/db/pool');
const {
  normalizePlayerName,
  normalizeRole,
  normalizeBowlingType,
  normalizeAvailability,
  buildUnavailableEval,
} = require('../src/services/cricketHelpers');
const { buildDeterministicCricketAnswer } = require('../src/services/cricketGeminiService');
const { commitSquadRows } = require('../src/services/cricketBootstrap');

function startServer(app) {
  return new Promise((resolve) => {
    const server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

function stopServer(server) {
  return new Promise((resolve) => server.close(resolve));
}

test('cricketHelpers normalize names, roles, bowling types, and unavailable evals accurately', () => {
  assert.equal(normalizePlayerName('Shreyas Iyer (C)'), 'shreyas iyer');
  assert.equal(normalizePlayerName('  Prabhsimran   Singh* '), 'prabhsimran singh');
  assert.equal(normalizeRole('WK-Batter'), 'Wicket-Keeper');
  assert.equal(normalizeRole('Bowling All-Rounder'), 'All-Rounder');
  assert.equal(normalizeRole('Fast Bowler'), 'Bowler');
  assert.equal(normalizeRole('Opening Batter'), 'Batter');
  assert.equal(normalizeBowlingType('Right-arm fast'), 'Pace');
  assert.equal(normalizeBowlingType('Leg break googly'), 'Spin');
  assert.equal(normalizeAvailability('Injured - hamstring'), 'Injured');
  assert.equal(normalizeAvailability('Doubtful'), 'Doubtful');

  const unavail = buildUnavailableEval({ id: 'p1', full_name: 'Test Player', role: 'Batter' });
  assert.equal(unavail.data_status, 'unavailable');
  assert.equal(unavail.data_label, 'Data unavailable');
  assert.equal(unavail.rating, null);
  assert.equal(unavail.data_coverage_pct, 0);
});

test('buildDeterministicCricketAnswer never invents player stats when unavailable', () => {
  const answer = buildDeterministicCricketAnswer('Who is in best form?', {
    pbks_squad_summary: {
      total_players: 25,
      stats_coverage_pct: 0,
      captain: 'Shreyas Iyer',
      by_role: { Batter: 3, 'Wicket-Keeper': 3, 'All-Rounder': 8, Bowler: 11 },
    },
    top_rated_players: [],
  });
  assert.match(answer, /Shreyas Iyer/);
  assert.match(answer, /25/);
  assert.match(answer, /No player statistical records are currently available/i);
});

test('Additive cricket schema, 10 IPL teams, and legacy tables are intact', async () => {
  try {
    const tablesRes = await query(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'kingsiq' ORDER BY table_name`
    );
    const tables = new Set(tablesRes.rows.map((r) => r.table_name));
    const required = [
      'workbooks',
      'analysis_sessions',
      'ai_conversations',
      'saved_reports',
      'teams',
      'players',
      'player_stats',
      'player_match_logs',
      'squad_combinations',
      'matches',
      'match_playing_xis',
      'match_innings',
      'score_updates',
      'match_predictions',
      'prediction_history',
      'cricket_reports',
      'data_imports',
      'app_settings',
    ];
    for (const t of required) {
      assert.ok(tables.has(t), `Missing table kingsiq.${t}`);
    }

    const teamsRes = await query(`SELECT code, is_primary FROM kingsiq.teams ORDER BY code`);
    assert.ok(teamsRes.rows.length >= 10, 'Expected at least 10 seeded IPL teams');
    const codes = new Set(teamsRes.rows.map((r) => r.code));
    for (const c of ['PBKS', 'CSK', 'MI', 'RCB', 'KKR', 'SRH', 'RR', 'DC', 'GT', 'LSG']) {
      assert.ok(codes.has(c), `Missing IPL team ${c}`);
    }
    const pbks = teamsRes.rows.find((r) => r.code === 'PBKS');
    assert.equal(pbks.is_primary, true);
  } finally {
    // pool kept alive for subsequent tests; closed in final test
  }
});

test('Cricket REST API CRUD, safe stat preservation, reset safety, and cleanup', async () => {
  const app = createApp();
  const { server, baseUrl } = await startServer(app);
  const created = { teamId: null, playerId: null, squadId: null, matchId: null, reportId: null };

  try {
    // 1. Teams & Dashboard & Search
    const teamsRes = await fetch(`${baseUrl}/api/cricket/teams`);
    assert.equal(teamsRes.status, 200);
    const { teams } = await teamsRes.json();
    const pbks = teams.find((t) => t.code === 'PBKS');
    assert.ok(pbks, 'PBKS team should be returned');

    const dashRes = await fetch(`${baseUrl}/api/cricket/dashboard`);
    assert.equal(dashRes.status, 200);
    const dash = await dashRes.json();
    assert.equal(dash.primary_team.code, 'PBKS');
    assert.equal(typeof dash.squad_counts.total, 'number');

    const searchRes = await fetch(`${baseUrl}/api/cricket/search?q=Punjab`);
    assert.equal(searchRes.status, 200);
    const searchJson = await searchRes.json();
    assert.ok(searchJson.teams.some((t) => t.code === 'PBKS'));

    // 2. Create custom opponent team
    const uniqueCode = `TST${Date.now().toString().slice(-5)}`;
    const tCreateRes = await fetch(`${baseUrl}/api/cricket/teams`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: uniqueCode, name: 'QA Temp XI', short_name: 'Temp XI', primary_color: '#111111' }),
    });
    assert.equal(tCreateRes.status, 201);
    const tCreateJson = await tCreateRes.json();
    created.teamId = tCreateJson.team.id;

    // 3. Create player on temp team
    const pCreateRes = await fetch(`${baseUrl}/api/cricket/players`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        team_id: created.teamId,
        full_name: 'Temp Batter One',
        role: 'Batter',
        nationality: 'India',
        batting_style: 'Right-hand bat',
      }),
    });
    assert.equal(pCreateRes.status, 201);
    const { player } = await pCreateRes.json();
    created.playerId = player.id;
    assert.equal(player.is_overseas, false);

    // 4. Verify player detail returns unavailable eval before stats exist
    const pGetRes = await fetch(`${baseUrl}/api/cricket/players/${created.playerId}`);
    assert.equal(pGetRes.status, 200);
    const pGetJson = await pGetRes.json();
    assert.equal(pGetJson.evaluation.data_status, 'unavailable');
    assert.equal(pGetJson.evaluation.rating, null);

    // 5. Add stats
    const stRes = await fetch(`${baseUrl}/api/cricket/players/${created.playerId}/stats`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        season: '2025',
        format: 'T20',
        source: 'QA_Test',
        matches: 10,
        innings_batted: 10,
        runs: 400,
        balls_faced: 250,
        fours: 36,
        sixes: 18,
        not_outs: 2,
      }),
    });
    assert.equal(stRes.status, 200);
    const stJson = await stRes.json();
    assert.equal(stJson.stats.runs, 400);

    // 6. Edit player bio/availability — MUST preserve player_stats
    const pUpdRes = await fetch(`${baseUrl}/api/cricket/players/${created.playerId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ is_overseas: true, availability_status: 'Injured', availability_notes: 'Hamstring' }),
    });
    assert.equal(pUpdRes.status, 200);

    // 6b. Re-import basic squad-only row (no nationality / availability mapped) — MUST preserve stats, is_overseas, and Injured status
    const reimp = await commitSquadRows({
      teamId: created.teamId,
      rows: [{ full_name: 'Temp Batter One', role: 'Batter', is_overseas: false, availability_status: 'Available' }],
      sourceFile: 'basic_squad.xlsx',
      detectedMapping: { full_name: 'Player Name', role: 'Role' },
    });
    assert.equal(reimp.rows_updated, 1);
    created.importId = reimp.import_id;

    const pAfterRes = await fetch(`${baseUrl}/api/cricket/players/${created.playerId}`);
    const pAfterJson = await pAfterRes.json();
    assert.equal(pAfterJson.player.availability_status, 'Injured');
    assert.equal(pAfterJson.player.is_overseas, true);
    assert.equal(pAfterJson.stats_records.length, 1);
    assert.equal(pAfterJson.stats_records[0].runs, 400);

    // 7. Add & delete match log
    const logAddRes = await fetch(`${baseUrl}/api/cricket/players/${created.playerId}/logs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        match_date: '2026-04-01',
        opponent_code: 'CSK',
        runs: 52,
        balls_faced: 34,
        fours: 5,
        sixes: 2,
        dismissed: true,
      }),
    });
    assert.equal(logAddRes.status, 201);
    const { log } = await logAddRes.json();
    const logDelRes = await fetch(`${baseUrl}/api/cricket/players/${created.playerId}/logs/${log.id}`, {
      method: 'DELETE',
    });
    assert.equal(logDelRes.status, 200);

    // 8. Save squad combination
    const sqRes = await fetch(`${baseUrl}/api/cricket/squads`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        team_id: created.teamId,
        name: 'QA Temp Squad',
        player_ids: [created.playerId],
      }),
    });
    assert.equal(sqRes.status, 201);
    const { squad } = await sqRes.json();
    created.squadId = squad.id;

    // 9. Create match & verify reset confirmation safety
    const mRes = await fetch(`${baseUrl}/api/cricket/matches`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'QA Temp Match',
        opponent_team_id: created.teamId,
        opponent_player_ids: [created.playerId],
        venue: 'Mullanpur',
        pitch_type: 'Balanced',
        format: 'T20',
      }),
    });
    assert.equal(mRes.status, 201);
    const mJson = await mRes.json();
    created.matchId = mJson.match.id;
    assert.equal(mJson.innings.length, 2);
    assert.equal(mJson.innings[0].batting_team_code, 'PBKS');
    assert.equal(mJson.innings[1].batting_team_code, uniqueCode);
    assert.equal(mJson.innings[0].bowling_team_code, uniqueCode);
    assert.equal(mJson.innings[1].bowling_team_code, 'PBKS');
    assert.ok(mJson.innings[0].batting_team_name, 'Innings 1 should include batting_team_name');
    assert.equal(mJson.innings[1].batting_team_name, 'QA Temp XI');

    // Score on Innings 1, switch 1 -> 2 (verifying target & opponent batting team), then back 2 -> 1
    const sc1Res = await fetch(`${baseUrl}/api/cricket/matches/${created.matchId}/score-update`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        innings_number: 1,
        update_mode: 'manual',
        total_runs: 42,
        wickets: 1,
        overs: 5,
        balls: 0,
      }),
    });
    assert.equal(sc1Res.status, 201);

    const swTo2Res = await fetch(`${baseUrl}/api/cricket/matches/${created.matchId}/switch-innings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(swTo2Res.status, 200);
    const swTo2 = await swTo2Res.json();
    assert.equal(swTo2.current_innings, 2);
    assert.equal(swTo2.target, 43);
    assert.equal(swTo2.innings[1].batting_team_code, uniqueCode);
    assert.equal(Number(swTo2.innings[1].target), 43);

    const swTo1Res = await fetch(`${baseUrl}/api/cricket/matches/${created.matchId}/switch-innings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ innings_number: 1 }),
    });
    assert.equal(swTo1Res.status, 200);
    const swTo1 = await swTo1Res.json();
    assert.equal(swTo1.current_innings, 1);
    assert.equal(swTo1.innings[0].batting_team_code, 'PBKS');

    // Confirm invalid innings_number is rejected
    const swBadRes = await fetch(`${baseUrl}/api/cricket/matches/${created.matchId}/switch-innings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ innings_number: 3 }),
    });
    assert.equal(swBadRes.status, 400);

    // Confirm DELETE /api/cricket/matches/:id removes a match cleanly and returns 404 thereafter
    const delMatchRes = await fetch(`${baseUrl}/api/cricket/matches`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'QA Temp Delete Match',
        opponent_team_id: created.teamId,
        opponent_player_ids: [created.playerId],
        venue: 'Mullanpur',
        pitch_type: 'Balanced',
        format: 'T20',
      }),
    });
    assert.equal(delMatchRes.status, 201);
    const tempDeleteId = (await delMatchRes.json()).match.id;
    const delOkRes = await fetch(`${baseUrl}/api/cricket/matches/${tempDeleteId}`, { method: 'DELETE' });
    assert.equal(delOkRes.status, 200);
    const delOkJson = await delOkRes.json();
    assert.equal(delOkJson.deleted, true);
    const getDeletedRes = await fetch(`${baseUrl}/api/cricket/matches/${tempDeleteId}`);
    assert.equal(getDeletedRes.status, 404);

    const badResetRes = await fetch(`${baseUrl}/api/cricket/matches/${created.matchId}/reset-innings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ innings_number: 1, confirm: false }),
    });
    assert.equal(badResetRes.status, 400);

    const okResetRes = await fetch(`${baseUrl}/api/cricket/matches/${created.matchId}/reset-innings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ innings_number: 1, confirm: true }),
    });
    assert.equal(okResetRes.status, 200);

    // 10. Cricket reports CRUD + auto-hydration when payload is empty
    const repRes = await fetch(`${baseUrl}/api/cricket/reports`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        report_type: 'squad_analysis',
        title: 'QA Temp Report',
        entity_id: created.playerId,
        summary: 'Temporary report for automated test.',
      }),
    });
    assert.equal(repRes.status, 201);
    const { report } = await repRes.json();
    created.reportId = report.id;
    assert.ok(report.payload && Object.keys(report.payload).length > 0, 'Empty payload should auto-hydrate');

    // 11. Settings read
    const setRes = await fetch(`${baseUrl}/api/cricket/settings`);
    assert.equal(setRes.status, 200);
    const setJson = await setRes.json();
    assert.ok(['dark', 'light'].includes(setJson.settings.theme_default));

    // 12. Spoofed Excel import rejected
    const fd = new FormData();
    fd.append('file', new Blob(['not an excel file']), 'spoofed.xlsx');
    const impRes = await fetch(`${baseUrl}/api/cricket/imports/squad/preview`, { method: 'POST', body: fd });
    assert.equal(impRes.status, 400);

    // 13. Invalid & missing UUIDs return 400 / 404
    const badId = await fetch(`${baseUrl}/api/cricket/players/not-a-uuid`);
    assert.equal(badId.status, 400);
    const missId = await fetch(`${baseUrl}/api/cricket/players/00000000-0000-4000-8000-000000000099`);
    assert.equal(missId.status, 404);

    // 14-16: Ensure PBKS has at least 1 player even on a freshly reset DB (cleaned up in finally)
    let seededPbksPlayerId = null;
    try {
      const pbksCountRes = await query(`SELECT COUNT(*)::int AS cnt FROM kingsiq.players WHERE team_id = $1`, [pbks.id]);
      if (Number(pbksCountRes.rows[0]?.cnt || 0) === 0) {
        const spRes = await fetch(`${baseUrl}/api/cricket/players`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            team_id: pbks.id,
            full_name: 'QA Seeded PBKS Batter',
            role: 'Batter',
            nationality: 'India',
            batting_style: 'Right-hand bat',
          }),
        });
        assert.equal(spRes.status, 201);
        seededPbksPlayerId = (await spRes.json()).player.id;
      }

      // 14. Missing opponent guardrail on predictions (NEVER return fake static %)
      const emptyTeamRes = await fetch(`${baseUrl}/api/cricket/teams`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: `EMP${Date.now().toString().slice(-4)}`, name: 'Empty QA Team' }),
      });
      assert.equal(emptyTeamRes.status, 201);
      const emptyTeamId = (await emptyTeamRes.json()).team.id;
      try {
        const blockedPred = await fetch(`${baseUrl}/api/cricket/predictions/pre-match`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ opponent_team_id: emptyTeamId, venue: 'Mullanpur', pitch_type: 'Balanced' }),
        });
        assert.equal(blockedPred.status, 422);
        const blockedJson = await blockedPred.json();
        assert.equal(blockedJson.code, 'MISSING_OPPONENT_SQUAD');
      } finally {
        await query(`DELETE FROM kingsiq.teams WHERE id = $1`, [emptyTeamId]).catch(() => {});
      }

      // 15. Prediction with uploaded opponent player + deterministic/AI deep analysis payload
      const { env } = require('../src/config/env');
      const prevModeForStep15 = env.AI_MODE;
      let predOk = null;
      try {
        env.AI_MODE = 'with_ai';
        const predOkRes = await fetch(`${baseUrl}/api/cricket/predictions/pre-match`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            opponent_team_id: created.teamId,
            opponent_player_ids: [created.playerId],
            venue: 'Mullanpur',
            pitch_type: 'Balanced',
            include_ai: true,
          }),
        });
        assert.equal(predOkRes.status, 200);
        predOk = await predOkRes.json();
        assert.equal(predOk.prediction.can_predict, true);
        assert.ok(predOk.prediction.ai_analysis, 'Should include ai_analysis report');
        assert.ok(predOk.prediction.ai_meta, 'Should include ai_meta provenance');
        await query(`DELETE FROM kingsiq.match_predictions WHERE id = $1`, [predOk.prediction_id]).catch(() => {});

        // 16. Match Centre deep analysis endpoint returns structured dossier + squad readiness
        const deepRes = await fetch(`${baseUrl}/api/cricket/matches/${created.matchId}/deep-analysis`, {
          method: 'POST',
        });
        assert.equal(deepRes.status, 200);
        const deepJson = await deepRes.json();
        assert.ok(deepJson.deep_analysis, 'Should return deep_analysis');
        assert.ok(deepJson.squad_readiness, 'Should return squad_readiness');
        assert.ok(deepJson.ai_meta, 'Should return ai_meta');
      } finally {
        env.AI_MODE = prevModeForStep15;
      }

      // 16b. Without AI mode locks all AI endpoints (403 AI_MODE_DISABLED) while keeping non-AI endpoints working
      const prevAiMode = env.AI_MODE;
      try {
        env.AI_MODE = 'without_ai';

        const healthLockedRes = await fetch(`${baseUrl}/api/health`);
        assert.equal(healthLockedRes.status, 200);
        const healthLocked = await healthLockedRes.json();
        assert.equal(healthLocked.services.gemini.ai_mode, 'without_ai');
        assert.equal(healthLocked.services.gemini.locked, true);
        assert.equal(healthLocked.services.gemini.ok, false);
        assert.ok(Array.isArray(healthLocked.services.gemini.fallback_models));

        const settingsLockedRes = await fetch(`${baseUrl}/api/cricket/settings`);
        assert.equal(settingsLockedRes.status, 200);
        assert.equal((await settingsLockedRes.json()).settings.ai_mode, 'without_ai');

        for (const [endpoint, body] of [
          ['/api/cricket/ai/ask', { question: 'Test question' }],
          ['/api/cricket/ai/explain-match', { match_id: created.matchId }],
          [`/api/cricket/matches/${created.matchId}/deep-analysis`, {}],
          ['/api/sessions/00000000-0000-4000-8000-000000000099/ai/summary', {}],
          ['/api/sessions/00000000-0000-4000-8000-000000000099/ai/ask', { question: 'Test' }],
          ['/api/sessions/00000000-0000-4000-8000-000000000099/ai/explain-chart', { chart_config: {}, chart_data_sample: [] }],
        ]) {
          const lockedRes = await fetch(`${baseUrl}${endpoint}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          });
          assert.equal(lockedRes.status, 403, `Expected 403 for ${endpoint} in without_ai mode`);
          const lockedJson = await lockedRes.json();
          assert.equal(lockedJson.code, 'AI_MODE_DISABLED', `Expected AI_MODE_DISABLED for ${endpoint}`);
        }

        // Non-AI pre-match quantitative prediction MUST still work in without_ai mode!
        const predLockedRes = await fetch(`${baseUrl}/api/cricket/predictions/pre-match`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            opponent_team_id: created.teamId,
            opponent_player_ids: [created.playerId],
            venue: 'Mullanpur',
            pitch_type: 'Balanced',
            include_ai: true,
          }),
        });
        assert.equal(predLockedRes.status, 200);
        const predLocked = await predLockedRes.json();
        assert.equal(predLocked.prediction.can_predict, true);
        assert.equal(predLocked.prediction.ai_analysis, null);
        assert.equal(predLocked.prediction.ai_meta.available, false);
        assert.equal(predLocked.prediction.ai_meta.fallback, false);
        assert.equal(predLocked.prediction.ai_meta.locked, true);
        assert.equal(predLocked.prediction.ai_meta.mode, 'without_ai');
        await query(`DELETE FROM kingsiq.match_predictions WHERE id = $1`, [predLocked.prediction_id]).catch(() => {});
      } finally {
        env.AI_MODE = prevAiMode;
      }

      // 16c. Dynamic credentials GET never exposes raw secrets; test-db works against active DB
      const credsRes = await fetch(`${baseUrl}/api/cricket/settings/credentials`);
      assert.equal(credsRes.status, 200);
      const credsText = await credsRes.text();
      if (env.GEMINI_API_KEY && env.GEMINI_API_KEY.length > 8 && env.GEMINI_API_KEY !== 'YOUR_GEMINI_API_KEY') {
        assert.ok(!credsText.includes(env.GEMINI_API_KEY), 'GET /settings/credentials must NEVER leak raw GEMINI_API_KEY');
      }
      if (env.DB_PASSWORD && env.DB_PASSWORD.length >= 4) {
        assert.ok(!credsText.includes(env.DB_PASSWORD), 'GET /settings/credentials must NEVER leak raw DB_PASSWORD');
      }
      const credsJson = JSON.parse(credsText);
      assert.ok(credsJson.credentials);
      assert.equal(typeof credsJson.credentials.gemini_api_key_configured, 'boolean');
      assert.equal(typeof credsJson.credentials.db_password_configured, 'boolean');
      assert.equal(typeof credsJson.credentials.env_file_exists, 'boolean');
      assert.ok(['with_ai', 'without_ai'].includes(credsJson.credentials.ai_mode));
      assert.ok(Array.isArray(credsJson.credentials.gemini_fallback_models));
      assert.equal(credsJson.credentials.db_password, undefined);
      assert.equal(credsJson.credentials.gemini_api_key, undefined);

      // Reject newline injection via PUT /settings/credentials
      const injRes = await fetch(`${baseUrl}/api/cricket/settings/credentials`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ db_host: 'localhost\nINJECTED_KEY=pwn' }),
      });
      assert.equal(injRes.status, 400);

      // test-db succeeds against configured DB
      const testDbRes = await fetch(`${baseUrl}/api/cricket/settings/credentials/test-db`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      assert.equal(testDbRes.status, 200);
      const testDbJson = await testDbRes.json();
      assert.equal(testDbJson.ok, true);
      assert.equal(testDbJson.database, 'KINGSIQ-26');
      assert.equal(testDbJson.schema_exists, true);
    } finally {
      if (seededPbksPlayerId) {
        await query(`DELETE FROM kingsiq.players WHERE id = $1`, [seededPbksPlayerId]).catch(() => {});
      }
    }

    // 17. Database summary endpoint returns KINGSIQ-26 kingsiq schema without exposing secrets
    const dbSumRes = await fetch(`${baseUrl}/api/cricket/settings/db-summary`);
    assert.equal(dbSumRes.status, 200);
    const dbSumText = await dbSumRes.text();
    assert.ok(!/password/i.test(dbSumText), 'db-summary must never expose password fields');
    const dbSum = JSON.parse(dbSumText);
    assert.equal(dbSum.connection.database, 'KINGSIQ-26');
    assert.equal(dbSum.connection.schema, 'kingsiq');
    assert.ok(dbSum.table_count >= 18, `Expected >= 18 tables, got ${dbSum.table_count}`);
    assert.ok(Array.isArray(dbSum.tables));
    assert.equal(typeof dbSum.truncate_sql, 'string');

    // 18. System reset endpoint refuses missing/wrong confirmation and leaves data intact
    const badResetWrong = await fetch(`${baseUrl}/api/cricket/settings/reset-system`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirm_text: 'WRONG' }),
    });
    assert.equal(badResetWrong.status, 400);

    const badResetEmpty = await fetch(`${baseUrl}/api/cricket/settings/reset-system`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(badResetEmpty.status, 400);

    const teamsAfterGuard = await fetch(`${baseUrl}/api/cricket/teams`);
    assert.equal(teamsAfterGuard.status, 200);
    const teamsAfterJson = await teamsAfterGuard.json();
    assert.ok(teamsAfterJson.teams.length >= 10, 'Teams must remain intact after rejected reset');

    // 18b. Verify generous API rate limit (>= 5000/15m) and health endpoint exemption
    const limitHdr = Number(teamsAfterGuard.headers.get('ratelimit-limit') || 0);
    assert.ok(limitHdr >= 5000, `Expected RateLimit-Limit >= 5000, got ${limitHdr}`);
    const healthExemptRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthExemptRes.status, 200);
    assert.equal(healthExemptRes.headers.get('ratelimit-limit'), null, 'Health endpoint should skip rate limiter');

    // 19. Master Team template download returns valid .xlsx with PK magic bytes
    const masterTplRes = await fetch(`${baseUrl}/api/cricket/templates/master_team`);
    assert.equal(masterTplRes.status, 200);
    assert.match(masterTplRes.headers.get('content-type') || '', /spreadsheetml\.sheet/);
    const masterTplBuf = Buffer.from(await masterTplRes.arrayBuffer());
    assert.equal(masterTplBuf[0], 0x50); // 'P'
    assert.equal(masterTplBuf[1], 0x4b); // 'K'

    // 20. Master Team preview + full 5-sheet commit + duplicate-free re-upload
    const qaCode = `MST${Date.now().toString().slice(-4)}`;
    const tmpMasterPath = path.join(os.tmpdir(), `kingsiq_qa_master_${Date.now()}.xlsx`);
    let masterTeamId = null;
    try {
      const pyExe = path.resolve(__dirname, '../../analysis-engine/.venv/Scripts/python.exe');
      const pyScript = [
        'import sys, openpyxl',
        'wb = openpyxl.Workbook()',
        'ws0 = wb.active; ws0.title = "TeamInfo"',
        'ws0.append(["Team Name","Team Code","Short Name","Home Venue","Default Season","Format"])',
        `ws0.append(["QA Master XI","${qaCode}","QAM","QA Arena","2026","T20"])`,
        'ws1 = wb.create_sheet("Squad")',
        'ws1.append(["Player Name","Role","Designation","Nationality","Bowling Type","Availability"])',
        'ws1.append(["QA Opener","Batter","Captain","India","None","Available"])',
        'ws1.append(["QA Pacer","Bowler",None,"Australia","Pace","Available"])',
        'ws2 = wb.create_sheet("PlayerStats")',
        'ws2.append(["Player Name","Season","Format","Matches","Runs","Balls Faced","Wickets","Overs Bowled","Runs Conceded","Best Bowling"])',
        'ws2.append(["QA Opener","2026","T20",10,410,275,0,0,0,None])',
        'ws2.append(["QA Pacer","2026","T20",10,25,20,16,38.0,290,"4/22"])',
        'ws3 = wb.create_sheet("MatchLogs")',
        'ws3.append(["Player Name","Match Date","Opponent","Runs","Balls Faced","Wickets","Overs Bowled","Runs Conceded"])',
        'ws3.append(["QA Opener","2026-04-05","PBKS",68,42,0,0,0])',
        'ws4 = wb.create_sheet("HistoricalMatches")',
        'ws4.append(["Match Date","Team A","Team B","Venue","Pitch Type","Toss Winner","Toss Decision","Winner","Team A Score","Team B Score","Format"])',
        `ws4.append(["2026-03-30","PBKS","${qaCode}","Mullanpur","Balanced","PBKS","Bat","PBKS",192,175,"T20"])`,
        'wb.save(sys.argv[1])',
      ].join('\n');
      execFileSync(pyExe, ['-c', pyScript, tmpMasterPath]);

      const fileBytes = fs.readFileSync(tmpMasterPath);
      const makeForm = () => {
        const form = new FormData();
        form.append(
          'file',
          new Blob([fileBytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
          'qa_master.xlsx'
        );
        return form;
      };

      const prevRes = await fetch(`${baseUrl}/api/cricket/imports/master-team/preview`, {
        method: 'POST',
        body: makeForm(),
      });
      assert.equal(prevRes.status, 200);
      const prevJson = await prevRes.json();
      assert.equal(prevJson.team_info.team_code, qaCode);
      assert.equal(prevJson.total_players, 2);
      assert.equal(prevJson.stats_records.length, 2);
      assert.equal(prevJson.match_logs.length, 1);
      assert.equal(prevJson.total_historical_matches, 1);

      // First commit auto-creates team from TeamInfo sheet
      const commit1Res = await fetch(`${baseUrl}/api/cricket/imports/team-file`, {
        method: 'POST',
        body: makeForm(),
      });
      assert.equal(commit1Res.status, 200);
      const commit1 = await commit1Res.json();
      masterTeamId = commit1.team.id;
      assert.equal(commit1.team.code, qaCode);
      assert.equal(commit1.players_imported, 2);
      assert.equal(commit1.stats_imported, 2);
      assert.equal(commit1.logs_imported, 1);
      assert.equal(commit1.historical_matches_imported, 1);

      // Second identical commit MUST NOT duplicate match logs or historical matches
      const commit2Res = await fetch(`${baseUrl}/api/cricket/imports/team-file`, {
        method: 'POST',
        body: makeForm(),
      });
      assert.equal(commit2Res.status, 200);
      const commit2 = await commit2Res.json();
      assert.equal(commit2.logs_imported, 0);
      assert.equal(commit2.logs_skipped_duplicates, 1);
      assert.equal(commit2.historical_matches_imported, 0);
      assert.equal(commit2.historical_skipped_duplicates, 1);
    } finally {
      if (fs.existsSync(tmpMasterPath)) fs.unlinkSync(tmpMasterPath);
      if (masterTeamId) {
        await query(`DELETE FROM kingsiq.matches WHERE is_historical = TRUE AND (pbks_team_id = $1 OR opponent_team_id = $1)`, [masterTeamId]).catch(() => {});
        await query(`DELETE FROM kingsiq.data_imports WHERE team_id = $1`, [masterTeamId]).catch(() => {});
        await query(`DELETE FROM kingsiq.players WHERE team_id = $1`, [masterTeamId]).catch(() => {});
        await query(`DELETE FROM kingsiq.teams WHERE id = $1`, [masterTeamId]).catch(() => {});
      }
    }
  } finally {
    // Clean up ALL temp test rows so KINGSIQ-26 stays spotless
    if (created.importId) {
      await query(`DELETE FROM kingsiq.data_imports WHERE id = $1`, [created.importId]).catch(() => {});
    }
    if (created.reportId) {
      await query(`DELETE FROM kingsiq.cricket_reports WHERE id = $1`, [created.reportId]).catch(() => {});
    }
    if (created.matchId) {
      await query(`DELETE FROM kingsiq.matches WHERE id = $1`, [created.matchId]).catch(() => {});
    }
    if (created.squadId) {
      await query(`DELETE FROM kingsiq.squad_combinations WHERE id = $1`, [created.squadId]).catch(() => {});
    }
    if (created.playerId) {
      await query(`DELETE FROM kingsiq.players WHERE id = $1`, [created.playerId]).catch(() => {});
    }
    if (created.teamId) {
      await query(`DELETE FROM kingsiq.teams WHERE id = $1`, [created.teamId]).catch(() => {});
    }
    await stopServer(server);
  }
});

test('Gemini failover retries 503 on primary, switches to fallback model, and skips retries on 401', async () => {
  const { env } = require('../src/config/env');
  const { generateContentWithFailover, getModelChain } = require('../src/services/geminiClient');
  const prevMode = env.AI_MODE;
  env.AI_MODE = 'with_ai';
  try {
    const chain = getModelChain();
    assert.ok(chain.length >= 2, 'Expected at least primary + 1 fallback Gemini model');

    // 1. Primary fails with 503 twice -> automatically succeeds on second model
    const calls = [];
    const res = await generateContentWithFailover({
      contents: 'Ping',
      label: 'TestFailover',
      primaryRetryDelayMs: 5,
      generateFn: async (model) => {
        calls.push(model);
        if (model === chain[0]) {
          const err = new Error('503 UNAVAILABLE high demand');
          err.status = 503;
          throw err;
        }
        return { text: 'OK from fallback' };
      },
    });
    assert.equal(res.ok, true);
    assert.equal(res.failoverUsed, true);
    assert.equal(res.model, chain[1]);
    assert.equal(res.text, 'OK from fallback');
    assert.deepEqual(calls, [chain[0], chain[0], chain[1]]);

    // 2. Auth error (401) stops immediately without retrying or failing over
    const authCalls = [];
    const authRes = await generateContentWithFailover({
      contents: 'Ping',
      label: 'TestAuth',
      primaryRetryDelayMs: 5,
      generateFn: async (model) => {
        authCalls.push(model);
        const err = new Error('API key not valid');
        err.status = 401;
        throw err;
      },
    });
    assert.equal(authRes.ok, false);
    assert.deepEqual(authCalls, [chain[0]]);
    assert.match(authRes.error, /authentication/i);

    // 3. Hard double-guard: without_ai returns AI_MODE_DISABLED with zero outbound calls
    env.AI_MODE = 'without_ai';
    let guardCalls = 0;
    const lockedRes = await generateContentWithFailover({
      contents: 'Ping',
      label: 'TestLocked',
      generateFn: async () => {
        guardCalls += 1;
        return { text: 'Should never happen' };
      },
    });
    assert.equal(lockedRes.ok, false);
    assert.equal(lockedRes.locked, true);
    assert.equal(lockedRes.code, 'AI_MODE_DISABLED');
    assert.equal(guardCalls, 0);
  } finally {
    env.AI_MODE = prevMode;
  }
});

test('configStore enforces masking, allowlist, newline injection rejection, and loopback guard', () => {
  const {
    maskSecret,
    sanitizeEnvValue,
    serializeEnvUpdate,
    requireLocalRequest,
  } = require('../src/services/configStore');

  // Masking
  assert.equal(maskSecret(''), null);
  assert.equal(maskSecret('abc'), '••••');
  assert.equal(maskSecret('AIzaSyTest1234567890wxyz'), 'AIza••••wxyz');

  // Newline / CR / NULL injection rejection
  assert.throws(() => sanitizeEnvValue('foo\nBAR=1', { key: 'DB_HOST' }), /CR, LF, or NULL/i);
  assert.throws(() => sanitizeEnvValue('foo\rBAR=1', { key: 'DB_HOST' }), /CR, LF, or NULL/i);
  assert.throws(() => sanitizeEnvValue('foo\0bar', { key: 'DB_HOST' }), /CR, LF, or NULL/i);
  assert.throws(
    () => serializeEnvUpdate('PORT=5000\n', { DB_HOST: 'localhost\nEVIL=1' }),
    /CR, LF, or NULL/i
  );

  // Allowlist enforcement
  assert.throws(
    () => serializeEnvUpdate('PORT=5000\n', { NODE_OPTIONS: '--require /tmp/evil.js' }),
    /not allowed/i
  );
  assert.throws(
    () => serializeEnvUpdate('PORT=5000\n', { INTERNAL_API_SECRET: 'tamper' }),
    /not allowed/i
  );

  // Safe update preserves comments and unrelated vars
  const updated = serializeEnvUpdate(
    '# Comment line\nPORT=5000\nAI_MODE=with_ai\nCUSTOM_KEEP=yes\n',
    { AI_MODE: 'without_ai', MAX_FILE_SIZE_MB: '50' }
  );
  assert.match(updated, /# Comment line/);
  assert.match(updated, /PORT=5000/);
  assert.match(updated, /CUSTOM_KEEP=yes/);
  assert.match(updated, /AI_MODE=without_ai/);
  assert.match(updated, /MAX_FILE_SIZE_MB=50/);

  // requireLocalRequest rejects remote socket IP even if X-Forwarded-For is spoofed
  let statusCode = null;
  let jsonBody = null;
  let nextCalled = false;
  requireLocalRequest(
    { socket: { remoteAddress: '203.0.113.10' }, headers: { 'x-forwarded-for': '127.0.0.1' } },
    {
      status(code) {
        statusCode = code;
        return this;
      },
      json(body) {
        jsonBody = body;
        return this;
      },
    },
    () => {
      nextCalled = true;
    }
  );
  assert.equal(nextCalled, false);
  assert.equal(statusCode, 403);
  assert.equal(jsonBody.code, 'LOCAL_ONLY');

  // requireLocalRequest allows loopback IPv4/IPv6
  for (const ip of ['127.0.0.1', '::1', '::ffff:127.0.0.1']) {
    let ok = false;
    requireLocalRequest({ socket: { remoteAddress: ip }, headers: {} }, {}, () => {
      ok = true;
    });
    assert.equal(ok, true, `Expected loopback IP ${ip} to be allowed`);
  }
});

test('Generalized primary team branding supports rename, conflict guard, and Punjab Kings restore', async () => {
  const app = createApp();
  const { server, baseUrl } = await startServer(app);
  let conflictTeamId = null;
  let conflictPlayerId = null;

  try {
    // 1. Default primary team is Punjab Kings (PBKS)
    const initialRes = await fetch(`${baseUrl}/api/cricket/settings`);
    assert.equal(initialRes.status, 200);
    const initial = (await initialRes.json()).settings;
    assert.equal(initial.primary_team_name, 'Punjab Kings');
    assert.equal(initial.primary_team_code, 'PBKS');
    assert.equal(initial.is_default_team, true);

    // 2. Rename primary team name, code, and home venue
    const updRes = await fetch(`${baseUrl}/api/cricket/settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        primary_team_name: 'Royal Lions',
        primary_team_code: 'rlc',
        default_venue: 'Lions Arena',
      }),
    });
    assert.equal(updRes.status, 200);
    const updJson = await updRes.json();
    assert.equal(updJson.primary_team.name, 'Royal Lions');
    assert.equal(updJson.primary_team.code, 'RLC');
    assert.equal(updJson.primary_team.home_venue, 'Lions Arena');

    // Reflected in both /settings and /dashboard
    const afterRes = await fetch(`${baseUrl}/api/cricket/settings`);
    const after = (await afterRes.json()).settings;
    assert.equal(after.primary_team_name, 'Royal Lions');
    assert.equal(after.primary_team_code, 'RLC');
    assert.equal(after.default_venue, 'Lions Arena');
    assert.equal(after.is_default_team, false);

    const dashRes = await fetch(`${baseUrl}/api/cricket/dashboard`);
    const dash = await dashRes.json();
    assert.equal(dash.primary_team.name, 'Royal Lions');
    assert.equal(dash.primary_team.code, 'RLC');

    // 3. Reject conflicting team code used by an opponent with existing players (409)
    const conflictCode = `CNF${Date.now().toString().slice(-4)}`;
    const tRes = await fetch(`${baseUrl}/api/cricket/teams`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: conflictCode, name: 'Conflict Opponent' }),
    });
    assert.equal(tRes.status, 201);
    conflictTeamId = (await tRes.json()).team.id;

    const pRes = await fetch(`${baseUrl}/api/cricket/players`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ team_id: conflictTeamId, full_name: 'Conflict Player', role: 'Batter' }),
    });
    assert.equal(pRes.status, 201);
    conflictPlayerId = (await pRes.json()).player.id;

    const badCodeRes = await fetch(`${baseUrl}/api/cricket/settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ primary_team_code: conflictCode }),
    });
    assert.equal(badCodeRes.status, 409);

    // 4. Restore default Punjab Kings (PBKS)
    const restoreRes = await fetch(`${baseUrl}/api/cricket/settings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ restore_default_team: true }),
    });
    assert.equal(restoreRes.status, 200);
    const restored = (await (await fetch(`${baseUrl}/api/cricket/settings`)).json()).settings;
    assert.equal(restored.primary_team_name, 'Punjab Kings');
    assert.equal(restored.primary_team_code, 'PBKS');
    assert.equal(restored.is_default_team, true);
  } finally {
    if (conflictPlayerId) {
      await query(`DELETE FROM kingsiq.players WHERE id = $1`, [conflictPlayerId]).catch(() => {});
    }
    if (conflictTeamId) {
      await query(`DELETE FROM kingsiq.teams WHERE id = $1`, [conflictTeamId]).catch(() => {});
    }
    await stopServer(server);
    await closePool();
  }
});
