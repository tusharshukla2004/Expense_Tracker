"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const jwt = require("jsonwebtoken");
const { createApp } = require("../server/app");

const TEST_SECRET = "test-jwt-secret";
const TEST_TOKEN = jwt.sign(
  { userId: 7, email: "alex@example.com" },
  TEST_SECRET,
);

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

test("suggests Food for Lunch at Domino's using fallback AI classifier", async () => {
  const app = createApp({
    pool: { async execute() { return [[]]; } },
    jwtSecret: TEST_SECRET,
  });

  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/expenses/suggest-category`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${TEST_TOKEN}`,
      },
      body: JSON.stringify({ description: "Lunch at Domino's" }),
    });
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.category, "Food");
  });
});

test("uses injected AI suggestCategory when provided", async () => {
  const app = createApp({
    pool: { async execute() { return [[]]; } },
    jwtSecret: TEST_SECRET,
    suggestCategory: async () => "Utilities",
  });

  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/expenses/suggest-category`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${TEST_TOKEN}`,
      },
      body: JSON.stringify({ description: "Monthly fiber internet" }),
    });
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.category, "Utilities");
  });
});
