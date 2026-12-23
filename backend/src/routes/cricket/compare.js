'use strict';

const express = require('express');
const { z } = require('zod');
const { query } = require('../../db/pool');
const { compareTeams } = require('../../services/pythonClient');
const {
  getPrimaryTeam,
  resolveSquadPlayerIds,
  loadPlayersWithStats,
  flattenPlayerForPython,
  computeH2HRecord,
  serializeTeam,
} = require('../../services/cricketHelpers');

const router = express.Router();

const compareSchema = z.object({
  pbks_squad_id: z.string().uuid().nullable().optional(),
  pbks_player_ids: z.array(z.string().uuid()).optional(),
  opponent_team_id: z.string().uuid('opponent_team_id is required.'),
  opponent_squad_id: z.string().uuid().nullable().optional(),
  opponent_player_ids: z.array(z.string().uuid()).optional(),
});

// POST /api/cricket/compare
router.post('/compare', async (req, res, next) => {
  try {
    const parsed = compareSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid comparison payload.', details: parsed.error.issues });
    }

    const d = parsed.data;
    const pbksTeam = await getPrimaryTeam();
    if (!pbksTeam) {
      return res.status(404).json({ error: 'Primary team PBKS not found.' });
    }

    const oppRes = await query(`SELECT * FROM kingsiq.teams WHERE id = $1`, [d.opponent_team_id]);
    if (oppRes.rows.length === 0) {
      return res.status(404).json({ error: 'Opponent team not found.' });
    }
    const opponentTeam = oppRes.rows[0];

    const [pbksResolved, oppResolved, h2h] = await Promise.all([
      resolveSquadPlayerIds({
        squadId: d.pbks_squad_id,
        playerIds: d.pbks_player_ids,
        fallbackTeamId: pbksTeam.id,
      }),
      resolveSquadPlayerIds({
        squadId: d.opponent_squad_id,
        playerIds: d.opponent_player_ids,
        fallbackTeamId: opponentTeam.id,
      }),
      computeH2HRecord(pbksTeam.id, opponentTeam.id),
    ]);

    const [pbksBundle, oppBundle] = await Promise.all([
      loadPlayersWithStats(pbksResolved.playerIds),
      loadPlayersWithStats(oppResolved.playerIds),
    ]);

    const comparison = await compareTeams({
      pbks_xi: pbksBundle.map(flattenPlayerForPython),
      opponent_xi: oppBundle.map(flattenPlayerForPython),
      h2h_records: Array.isArray(h2h.all_matches)
        ? h2h.all_matches
        : Array.isArray(h2h.recent_matches)
          ? h2h.recent_matches
          : [],
    });

    return res.status(200).json({
      pbks_team: serializeTeam(pbksTeam),
      opponent_team: serializeTeam(opponentTeam),
      pbks_xi_count: pbksBundle.length,
      opponent_xi_count: oppBundle.length,
      h2h,
      comparison,
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
