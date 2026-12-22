"use strict";

const path = require("node:path");
const bcrypt = require("bcryptjs");
const express = require("express");

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PASSWORD_SALT_ROUNDS = 12;

function createApp({
  pool,
  hashPassword = (password) => bcrypt.hash(password, PASSWORD_SALT_ROUNDS),
  verifyPassword = (password, passwordHash) =>
    bcrypt.compare(password, passwordHash),
} = {}) {
  if (!pool || typeof pool.execute !== "function") {
    throw new TypeError("A MySQL promise pool is required.");
  }

  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "10kb" }));
  app.use(express.static(path.join(__dirname, "..", "public")));

  app.post("/api/auth/signup", async (request, response, next) => {
    const body = request.body ?? {};
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const email =
      typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = typeof body.password === "string" ? body.password : "";

    if (name.length < 2 || name.length > 100) {
      return response
        .status(400)
        .json({ message: "Name must be between 2 and 100 characters." });
    }

    if (email.length > 254 || !EMAIL_PATTERN.test(email)) {
      return response
        .status(400)
        .json({ message: "Enter a valid email address." });
    }

    if (password.length < 8 || Buffer.byteLength(password, "utf8") > 72) {
      return response
        .status(400)
        .json({
          message:
            "Password must be at least 8 characters and no more than 72 bytes.",
        });
    }

    try {
      const [existingUsers] = await pool.execute(
        "SELECT id FROM users WHERE email = ? LIMIT 1",
        [email],
      );

      if (existingUsers.length > 0) {
        return response.status(409).json({ message: "User already exists." });
      }

      const passwordHash = await hashPassword(password);
      const [result] = await pool.execute(
        "INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)",
        [name, email, passwordHash],
      );

      return response.status(201).json({
        message: "Account created successfully.",
        user: { id: result.insertId, name, email },
      });
    } catch (error) {
      if (error.code === "ER_DUP_ENTRY") {
        return response.status(409).json({ message: "User already exists." });
      }

      return next(error);
    }
  });

  app.post("/api/auth/login", async (request, response, next) => {
    const body = request.body ?? {};
    const email =
      typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = typeof body.password === "string" ? body.password : "";

    if (email.length > 254 || !EMAIL_PATTERN.test(email)) {
      return response
        .status(400)
        .json({ message: "Enter a valid email address." });
    }

    if (!password) {
      return response
        .status(400)
        .json({ message: "Password is required." });
    }

    try {
      const [users] = await pool.execute(
        "SELECT id, name, email, password_hash FROM users WHERE email = ? LIMIT 1",
        [email],
      );

      if (users.length === 0) {
        return response.status(404).json({ message: "User not found" });
      }

      const user = users[0];
      const isPasswordMatch = await verifyPassword(password, user.password_hash);

      if (!isPasswordMatch) {
        return response.status(401).json({ message: "User not authorized" });
      }

      return response.status(200).json({
        message: "User login successful",
        user: { id: user.id, name: user.name, email: user.email },
      });
    } catch (error) {
      return next(error);
    }
  });

  app.get("/api/expenses", async (request, response, next) => {
    try {
      const [expenses] = await pool.execute(
        "SELECT id, amount, description, category, created_at FROM expenses ORDER BY id DESC",
      );

      return response.status(200).json({ expenses });
    } catch (error) {
      return next(error);
    }
  });

  app.post("/api/expenses", async (request, response, next) => {
    const body = request.body ?? {};
    const amount = Number(body.amount);
    const description =
      typeof body.description === "string" ? body.description.trim() : "";
    const category =
      typeof body.category === "string" ? body.category.trim() : "";

    if (!Number.isFinite(amount) || amount <= 0) {
      return response
        .status(400)
        .json({ message: "Amount must be a positive number." });
    }

    if (!description || description.length > 255) {
      return response
        .status(400)
        .json({ message: "Description must be between 1 and 255 characters." });
    }

    if (!category || category.length > 50) {
      return response
        .status(400)
        .json({ message: "Select a valid category." });
    }

    try {
      const [result] = await pool.execute(
        "INSERT INTO expenses (amount, description, category) VALUES (?, ?, ?)",
        [amount, description, category],
      );

      return response.status(201).json({
        message: "Expense added successfully.",
        expense: {
          id: result.insertId,
          amount,
          description,
          category,
        },
      });
    } catch (error) {
      return next(error);
    }
  });

  app.delete("/api/expenses/:id", async (request, response, next) => {
    const expenseId = Number(request.params.id);

    if (!Number.isInteger(expenseId) || expenseId <= 0) {
      return response.status(400).json({ message: "Invalid expense id." });
    }

    try {
      const [result] = await pool.execute(
        "DELETE FROM expenses WHERE id = ?",
        [expenseId],
      );

      if (result.affectedRows === 0) {
        return response.status(404).json({ message: "Expense not found." });
      }

      return response
        .status(200)
        .json({ message: "Expense deleted successfully." });
    } catch (error) {
      return next(error);
    }
  });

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
      "Signup API request failed.",
      error.code || error.name || "UnknownError",
    );
    return response
      .status(500)
      .json({ message: "Unable to create account right now." });
  });

  return app;
}

module.exports = { createApp };
