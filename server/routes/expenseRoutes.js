"use strict";

const express = require("express");

function createExpenseRoutes(expenseController, authenticate) {
  const router = express.Router();
  router.get("/", authenticate, expenseController.listExpenses);
  router.get("/download", authenticate, expenseController.downloadExpenses);
  router.get(
    "/downloaded-files",
    authenticate,
    expenseController.listDownloadedFiles,
  );
  router.post("/", authenticate, expenseController.createExpense);
  router.delete("/:id", authenticate, expenseController.deleteExpense);
  router.post(
    "/suggest-category",
    authenticate,
    expenseController.suggestExpenseCategory,
  );
  return router;
}

module.exports = { createExpenseRoutes };
