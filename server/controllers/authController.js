"use strict";

const jwt = require("jsonwebtoken");

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function createAuthController({ pool, hashPassword, verifyPassword, jwtSecret }) {
  async function signup(request, response, next) {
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
      return response.status(400).json({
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
  }

  async function login(request, response, next) {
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
      return response.status(400).json({ message: "Password is required." });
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
  }

  return { signup, login };
}

module.exports = { createAuthController, EMAIL_PATTERN };
