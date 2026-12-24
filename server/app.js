"use strict";

const path = require("node:path");
const bcrypt = require("bcryptjs");
const express = require("express");

const { createAuthMiddleware } = require("./middleware/auth");
const { createTransactionHelper } = require("./utils/transaction");
const { createAuthController } = require("./controllers/authController");
const { createExpenseController } = require("./controllers/expenseController");
const { createPurchaseController } = require("./controllers/purchaseController");
const { createPremiumController } = require("./controllers/premiumController");
const { createPasswordController } = require("./controllers/passwordController");
const { createAuthRoutes } = require("./routes/authRoutes");
const { createExpenseRoutes } = require("./routes/expenseRoutes");
const { createPurchaseRoutes } = require("./routes/purchaseRoutes");
const { createPremiumRoutes } = require("./routes/premiumRoutes");
const { createPasswordRoutes } = require("./routes/passwordRoutes");

const PASSWORD_SALT_ROUNDS = 12;

function createApp({
  pool,
  hashPassword = (password) => bcrypt.hash(password, PASSWORD_SALT_ROUNDS),
  verifyPassword = (password, passwordHash) =>
    bcrypt.compare(password, passwordHash),
  jwtSecret = process.env.JWT_SECRET || "dev-secret-change-in-production",
  cashfreeClient = null,
  suggestCategory = null,
  sendEmail = null,
} = {}) {
  if (!pool || typeof pool.execute !== "function") {
    throw new TypeError("A MySQL promise pool is required.");
  }

  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "10kb" }));
  app.use(express.urlencoded({ extended: false }));
  app.use(express.static(path.join(__dirname, "..", "frontend")));

  const authenticate = createAuthMiddleware(jwtSecret);
  const withTransaction = createTransactionHelper(pool);

  const authController = createAuthController({
    pool,
    hashPassword,
    verifyPassword,
    jwtSecret,
  });
  const expenseController = createExpenseController({
    pool,
    withTransaction,
    suggestCategory,
  });
  const purchaseController = createPurchaseController({
    pool,
    withTransaction,
    cashfreeClient,
  });
  const premiumController = createPremiumController({ pool });
  const passwordController = createPasswordController({
    pool,
    withTransaction,
    hashPassword,
    sendEmail,
  });

  app.use("/api/auth", createAuthRoutes(authController));
  app.use("/api/expenses", createExpenseRoutes(expenseController, authenticate));
  app.use("/api/purchase", createPurchaseRoutes(purchaseController, authenticate));
  app.use("/api/premium", createPremiumRoutes(premiumController, authenticate));
  app.use("/password", createPasswordRoutes(passwordController));

  app.use((error, request, response, next) => {
    if (response.headersSent) {
      return next(error);
    }

    if (error.type === "entity.parse.failed") {
      return response
        .status(400)
        .json({ message: "Request body must be valid JSON." });
    }

    if (error.type === "entity.too.large") {
      return response.status(413).json({ message: "Request body is too large." });
    }

    console.error(
      "API request failed.",
      error.code || error.name || "UnknownError",
      error.message || "",
    );
    return response
      .status(500)
      .json({ message: "Unable to process request right now." });
  });

  return app;
}

module.exports = { createApp };
