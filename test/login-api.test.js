"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { createApp } = require("../server/app");

async function withServer(app, run) {
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const { port } = server.address();

  try {
    return await run(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
}

test("logs in an existing user when the password matches", async () => {
  const app = createApp({
    pool: {
      async execute() {
        return [
          [
            {
              id: 7,
              name: "Alex Morgan",
              email: "alex@example.com",
              password_hash: "hashed-secret",
            },
          ],
        ];
      },
    },
    verifyPassword: async (password, hash) =>
      password === "StrongPass123" && hash === "hashed-secret",
  });

  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: " Alex@Example.com ",
        password: "StrongPass123",
      }),
    });
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.message, "User login successful");
    assert.deepEqual(body.user, {
      id: 7,
      name: "Alex Morgan",
      email: "alex@example.com",
      isPremium: false,
    });
  });
});

test("returns 401 User not authorized when the password does not match", async () => {
  const app = createApp({
    pool: {
      async execute() {
        return [
          [
            {
              id: 7,
              name: "Alex Morgan",
              email: "alex@example.com",
              password_hash: "hashed-secret",
            },
          ],
        ];
      },
    },
    verifyPassword: async () => false,
  });

  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "alex@example.com",
        password: "WrongPassword",
      }),
    });
    const body = await response.json();

    assert.equal(response.status, 401);
    assert.equal(body.message, "User not authorized");
  });
});

test("returns 404 User not found when the user does not exist", async () => {
  const app = createApp({
    pool: {
      async execute() {
        return [[]];
      },
    },
  });

  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "missing@example.com",
        password: "StrongPass123",
      }),
    });
    const body = await response.json();

    assert.equal(response.status, 404);
    assert.equal(body.message, "User not found");
  });
});

test("sends forgot password email for a valid email address", async () => {
  let sentPayload = null;
  const app = createApp({
    pool: { async execute() { return [[]]; } },
    sendEmail: async (payload) => {
      sentPayload = payload;
    },
  });

  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/password/forgotpassword`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "Alex@Example.com" }),
    });
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.message, "Password reset email sent.");
    assert.equal(sentPayload.to, "alex@example.com");
  });
});
