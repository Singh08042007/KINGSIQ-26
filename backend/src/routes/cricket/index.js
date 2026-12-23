'use strict';

const express = require('express');
const dashboardRoutes = require('./dashboard');
const teamsRoutes = require('./teams');
const playersRoutes = require('./players');
const importsRoutes = require('./imports');
const squadsRoutes = require('./squads');
const compareRoutes = require('./compare');
const predictionsRoutes = require('./predictions');
const matchesRoutes = require('./matches');
const aiRoutes = require('./ai');
const reportsRoutes = require('./reports');
const settingsRoutes = require('./settings');

const router = express.Router();

router.use(dashboardRoutes);
router.use(teamsRoutes);
router.use(playersRoutes);
router.use(importsRoutes);
router.use(squadsRoutes);
router.use(compareRoutes);
router.use(predictionsRoutes);
router.use(matchesRoutes);
router.use(aiRoutes);
router.use(reportsRoutes);
router.use(settingsRoutes);

module.exports = router;
