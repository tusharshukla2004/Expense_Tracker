"use strict";

const crypto = require("node:crypto");
const { EMAIL_PATTERN } = require("./authController");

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

function createPasswordController({
  pool,
  withTransaction,
  hashPassword,
  sendEmail,
}) {
  async function forgotPassword(request, response, next) {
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
  }

  async function getResetPasswordForm(request, response, next) {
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
  }

  async function updatePassword(request, response, next) {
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
  }

  return { forgotPassword, getResetPasswordForm, updatePassword };
}

module.exports = { createPasswordController };
