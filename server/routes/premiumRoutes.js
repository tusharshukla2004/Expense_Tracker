"use strict";

const express = require("express");

function createPremiumRoutes(premiumController, authenticate) {
  const router = express.Router();
  router.get("/showleaderboard", authenticate, premiumController.getLeaderboard);
  return router;
}

module.exports = { createPremiumRoutes };
