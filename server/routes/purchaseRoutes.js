"use strict";

const express = require("express");

function createPurchaseRoutes(purchaseController, authenticate) {
  const router = express.Router();
  router.post(
    "/premiummembership",
    authenticate,
    purchaseController.createPremiumOrder,
  );
  router.post(
    "/updatetransactionstatus",
    authenticate,
    purchaseController.updateTransactionStatus,
  );
  return router;
}

module.exports = { createPurchaseRoutes };
