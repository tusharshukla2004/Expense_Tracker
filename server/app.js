"use strict";

const crypto = require("node:crypto");
const path = require("node:path");
const bcrypt = require("bcryptjs");
const { Cashfree, CFEnvironment } = require("cashfree-pg");
const express = require("express");
const jwt = require("jsonwebtoken");

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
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
  app.use(express.static(path.join(__dirname, "..", "public")));

  async function withTransaction(work) {
    if (typeof pool.getConnection !== "function") {
      return work(pool);
    }

    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const result = await work(connection);
      await connection.commit();
      return result;
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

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
        "SELECT id, name, email, password_hash, is_premium FROM users WHERE email = ? LIMIT 1",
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

      const isPremium = Boolean(user.is_premium);
      const token = jwt.sign(
        { userId: user.id, email: user.email, isPremium },
        jwtSecret,
        { expiresIn: "7d" },
      );

      return response.status(200).json({
        message: "User login successful",
        token,
        user: { id: user.id, name: user.name, email: user.email, isPremium },
      });
    } catch (error) {
      return next(error);
    }
  });

  function authenticate(request, response, next) {
    const authHeader = request.get("authorization") || "";
    const token = authHeader.startsWith("Bearer ")
      ? authHeader.slice(7).trim()
      : authHeader.trim();

    if (!token) {
      return response.status(401).json({ message: "Authentication required." });
    }

    try {
      const decoded = jwt.verify(token, jwtSecret);
      if (!decoded || !decoded.userId) {
        return response.status(401).json({ message: "Invalid token." });
      }
      request.user = { id: decoded.userId, email: decoded.email };
      return next();
    } catch {
      return response.status(401).json({ message: "Invalid or expired token." });
    }
  }

  app.get("/api/expenses", authenticate, async (request, response, next) => {
    const pageParam = Number(request.query.page);
    const limitParam = Number(request.query.limit);
    const page = Number.isInteger(pageParam) && pageParam > 0 ? pageParam : 1;
    const limit =
      Number.isInteger(limitParam) && limitParam > 0 && limitParam <= 100
        ? limitParam
        : 10;
    const offset = (page - 1) * limit;

    try {
      const [countRows] = await pool.execute(
        "SELECT COUNT(*) AS total FROM expenses WHERE user_id = ?",
        [request.user.id],
      );
      const totalItems = Number(countRows?.[0]?.total ?? 0);
      const lastPage = Math.max(1, Math.ceil(totalItems / limit));

      const [expenses] = await pool.execute(
        "SELECT id, amount, description, category, note, created_at FROM expenses WHERE user_id = ? ORDER BY id DESC LIMIT ? OFFSET ?",
        [request.user.id, limit, offset],
      );

      return response.status(200).json({
        expenses,
        pagination: {
          currentPage: page,
          hasNextPage: page < lastPage,
          nextPage: page + 1,
          hasPreviousPage: page > 1,
          previousPage: page - 1,
          lastPage,
          totalItems,
        },
      });
    } catch (error) {
      return next(error);
    }
  });

  app.post("/api/expenses", authenticate, async (request, response, next) => {
    const body = request.body ?? {};
    const amount = Number(body.amount);
    const description =
      typeof body.description === "string" ? body.description.trim() : "";
    const category =
      typeof body.category === "string" ? body.category.trim() : "";
    const note =
      typeof body.note === "string" ? body.note.trim().slice(0, 255) : null;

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
      const expense = await withTransaction(async (db) => {
        const [result] = await db.execute(
          "INSERT INTO expenses (user_id, amount, description, category, note) VALUES (?, ?, ?, ?, ?)",
          [request.user.id, amount, description, category, note || null],
        );
        await db.execute(
          "UPDATE users SET total_expenses = total_expenses + ? WHERE id = ?",
          [amount, request.user.id],
        );

        return {
          id: result.insertId,
          userId: request.user.id,
          amount,
          description,
          category,
          note: note || null,
        };
      });

      return response.status(201).json({
        message: "Expense added successfully.",
        expense,
      });
    } catch (error) {
      return next(error);
    }
  });

  app.delete("/api/expenses/:id", authenticate, async (request, response, next) => {
    const expenseId = Number(request.params.id);

    if (!Number.isInteger(expenseId) || expenseId <= 0) {
      return response.status(400).json({ message: "Invalid expense id." });
    }

    try {
      const deleted = await withTransaction(async (db) => {
        const [existing] = await db.execute(
          "SELECT amount FROM expenses WHERE id = ? AND user_id = ? LIMIT 1",
          [expenseId, request.user.id],
        );

        if (existing.length === 0) {
          return false;
        }

        await db.execute(
          "DELETE FROM expenses WHERE id = ? AND user_id = ?",
          [expenseId, request.user.id],
        );
        await db.execute(
          "UPDATE users SET total_expenses = GREATEST(0, total_expenses - ?) WHERE id = ?",
          [Number(existing[0].amount), request.user.id],
        );
        return true;
      });

      if (!deleted) {
        return response.status(404).json({ message: "Expense not found." });
      }

      return response
        .status(200)
        .json({ message: "Expense deleted successfully." });
    } catch (error) {
      return next(error);
    }
  });

  function getCashfree() {
    if (cashfreeClient) {
      return cashfreeClient;
    }

    const env =
      process.env.CASHFREE_ENV === "PRODUCTION"
        ? CFEnvironment.PRODUCTION
        : CFEnvironment.SANDBOX;

    return new Cashfree(
      env,
      process.env.CASHFREE_APP_ID || "",
      process.env.CASHFREE_SECRET_KEY || "",
    );
  }

  app.post(
    "/api/purchase/premiummembership",
    authenticate,
    async (request, response, next) => {
      try {
        const orderId = `order_${request.user.id}_${Date.now()}`;
        const cashfree = getCashfree();
        const orderResponse = await cashfree.PGCreateOrder({
          order_id: orderId,
          order_amount: 499,
          order_currency: "INR",
          customer_details: {
            customer_id: String(request.user.id),
            customer_email: request.user.email || "user@example.com",
            customer_phone: "9999999999",
          },
        });

        const paymentSessionId = orderResponse?.data?.payment_session_id;

        if (!paymentSessionId) {
          return response
            .status(502)
            .json({ message: "Unable to create payment order." });
        }

        await pool.execute(
          "INSERT INTO orders (user_id, order_id, payment_session_id, status) VALUES (?, ?, ?, 'PENDING')",
          [request.user.id, orderId, paymentSessionId],
        );

        return response.status(201).json({
          orderId,
          paymentSessionId,
        });
      } catch (error) {
        return next(error);
      }
    },
  );

  app.post(
    "/api/purchase/updatetransactionstatus",
    authenticate,
    async (request, response, next) => {
      const orderId =
        typeof request.body?.orderId === "string"
          ? request.body.orderId.trim()
          : "";

      if (!orderId) {
        return response.status(400).json({ message: "Order ID is required." });
      }

      try {
        const cashfree = getCashfree();
        const paymentsResponse = await cashfree.PGOrderFetchPayments(orderId);
        const payments = Array.isArray(paymentsResponse?.data)
          ? paymentsResponse.data
          : [];
        const isSuccessful = payments.some(
          (payment) => payment.payment_status === "SUCCESS",
        );

        if (isSuccessful) {
          await withTransaction(async (db) => {
            await db.execute(
              "UPDATE orders SET status = 'SUCCESSFUL' WHERE order_id = ? AND user_id = ?",
              [orderId, request.user.id],
            );
            await db.execute("UPDATE users SET is_premium = TRUE WHERE id = ?", [
              request.user.id,
            ]);
          });

          return response.status(200).json({
            message: "Transaction successful",
            isPremium: true,
          });
        }

        await pool.execute(
          "UPDATE orders SET status = 'FAILED' WHERE order_id = ? AND user_id = ?",
          [orderId, request.user.id],
        );

        return response.status(400).json({
          message: "TRANSACTION FAILED.",
          isPremium: false,
        });
      } catch (error) {
        return next(error);
      }
    },
  );

  app.get(
    "/api/premium/showleaderboard",
    authenticate,
    async (request, response, next) => {
      try {
        const [users] = await pool.execute(
          "SELECT is_premium FROM users WHERE id = ? LIMIT 1",
          [request.user.id],
        );

        if (users.length === 0 || !users[0].is_premium) {
          return response
            .status(403)
            .json({ message: "Premium membership required." });
        }

        const [leaderboard] = await pool.execute(
          "SELECT id, name, total_expenses AS totalExpenses FROM users ORDER BY total_expenses DESC",
        );

        return response.status(200).json({ leaderboard });
      } catch (error) {
        return next(error);
      }
    },
  );

  const ALLOWED_CATEGORIES = [
    "Food",
    "Petrol",
    "Salary",
    "Utilities",
    "Shopping",
    "Other",
  ];

  function fallbackSuggestCategory(description) {
    const text = description.toLowerCase();
    if (/(lunch|dinner|breakfast|food|domino|pizza|coffee|tea|restaurant|snack|grocer)/.test(text)) {
      return "Food";
    }
    if (/(petrol|diesel|fuel|gas|ev|charging)/.test(text)) {
      return "Petrol";
    }
    if (/(salary|payroll|bonus|stipend|income)/.test(text)) {
      return "Salary";
    }
    if (/(electricity|water|internet|wifi|broadband|rent|bill|recharge)/.test(text)) {
      return "Utilities";
    }
    if (/(amazon|flipkart|mall|shop|clothes|shoes|shirt|electronics)/.test(text)) {
      return "Shopping";
    }
    return "Other";
  }

  async function defaultSuggestCategory(description) {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return fallbackSuggestCategory(description);
    }

    try {
      const apiResponse = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [
              {
                parts: [
                  {
                    text: `Classify this expense description into exactly one of: ${ALLOWED_CATEGORIES.join(", ")}. Reply with only the category name.\nDescription: ${description}`,
                  },
                ],
              },
            ],
          }),
        },
      );

      if (!apiResponse.ok) {
        return fallbackSuggestCategory(description);
      }

      const data = await apiResponse.json();
      const raw =
        data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || "";
      const matched = ALLOWED_CATEGORIES.find(
        (cat) => cat.toLowerCase() === raw.toLowerCase(),
      );
      return matched || fallbackSuggestCategory(description);
    } catch {
      return fallbackSuggestCategory(description);
    }
  }

  app.post(
    "/api/expenses/suggest-category",
    authenticate,
    async (request, response, next) => {
      const description =
        typeof request.body?.description === "string"
          ? request.body.description.trim()
          : "";

      if (!description) {
        return response
          .status(400)
          .json({ message: "Description is required." });
      }

      try {
        const category = suggestCategory
          ? await suggestCategory(description)
          : await defaultSuggestCategory(description);
        return response.status(200).json({ category });
      } catch (error) {
        return next(error);
      }
    },
  );

  async function defaultSendEmail({ to, subject, textContent }) {
    const apiKey = process.env.BREVO_API_KEY || process.env.SENDINBLUE_API_KEY;
    if (!apiKey) {
      return { queued: false, reason: "Missing BREVO_API_KEY" };
    }

    const senderEmail = process.env.SENDER_EMAIL || "noreply@daymark.app";
    const mailResponse = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "api-key": apiKey,
      },
      body: JSON.stringify({
        sender: { name: "Daymark Expense Tracker", email: senderEmail },
        to: [{ email: to }],
        subject,
        textContent,
      }),
    });

    if (!mailResponse.ok) {
      throw new Error(`Mail provider responded with ${mailResponse.status}`);
    }

    return { queued: true };
  }

  app.post("/password/forgotpassword", async (request, response, next) => {
    const email =
      typeof request.body?.email === "string"
        ? request.body.email.trim().toLowerCase()
        : "";

    if (email.length > 254 || !EMAIL_PATTERN.test(email)) {
      return response
        .status(400)
        .json({ message: "Enter a valid email address." });
    }

    try {
      const [users] = await pool.execute(
        "SELECT id FROM users WHERE email = ? LIMIT 1",
        [email],
      );

      if (users.length === 0) {
        return response.status(404).json({ message: "User not found." });
      }

      const requestId = crypto.randomUUID();
      await pool.execute(
        "INSERT INTO ForgotPasswordRequests (id, user_id, is_active) VALUES (?, ?, TRUE)",
        [requestId, users[0].id],
      );

      const baseUrl = `${request.protocol}://${request.get("host") || "localhost:3000"}`;
      const resetUrl = `${baseUrl}/password/resetpassword/${requestId}`;

      const mailPayload = {
        to: email,
        subject: "Reset your Daymark password",
        textContent: `Click here to reset your password: ${resetUrl}`,
      };

      if (sendEmail) {
        await sendEmail(mailPayload);
      } else {
        await defaultSendEmail(mailPayload);
      }

      return response.status(200).json({
        message: "Password reset email sent.",
        resetUrl,
      });
    } catch (error) {
      return next(error);
    }
  });

  app.get("/password/resetpassword/:id", async (request, response, next) => {
    const requestId = request.params.id;

    try {
      const [rows] = await pool.execute(
        "SELECT id FROM ForgotPasswordRequests WHERE id = ? AND is_active = TRUE LIMIT 1",
        [requestId],
      );

      if (rows.length === 0) {
        return response
          .status(404)
          .send("<h1>Reset link is invalid or has expired.</h1>");
      }

      return response.status(200).send(`<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Reset Password | Daymark</title>
  </head>
  <body>
    <main>
      <h1>Reset your password</h1>
      <form action="/password/updatepassword/${requestId}" method="POST">
        <label for="newpassword">New password</label>
        <input id="newpassword" name="password" type="password" minlength="8" required />
        <button type="submit">Update password</button>
      </form>
    </main>
  </body>
</html>`);
    } catch (error) {
      return next(error);
    }
  });

  app.post("/password/updatepassword/:id", async (request, response, next) => {
    const requestId = request.params.id;
    const password =
      typeof request.body?.password === "string" ? request.body.password : "";

    if (password.length < 8 || Buffer.byteLength(password, "utf8") > 72) {
      return response.status(400).json({
        message:
          "Password must be at least 8 characters and no more than 72 bytes.",
      });
    }

    try {
      const updated = await withTransaction(async (db) => {
        const [rows] = await db.execute(
          "SELECT user_id FROM ForgotPasswordRequests WHERE id = ? AND is_active = TRUE LIMIT 1",
          [requestId],
        );

        if (rows.length === 0) {
          return false;
        }

        const passwordHash = await hashPassword(password);
        await db.execute("UPDATE users SET password_hash = ? WHERE id = ?", [
          passwordHash,
          rows[0].user_id,
        ]);
        await db.execute(
          "UPDATE ForgotPasswordRequests SET is_active = FALSE WHERE id = ?",
          [requestId],
        );
        return true;
      });

      if (!updated) {
        return response
          .status(404)
          .json({ message: "Reset link is invalid or has expired." });
      }

      return response
        .status(200)
        .json({ message: "Password updated successfully." });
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
