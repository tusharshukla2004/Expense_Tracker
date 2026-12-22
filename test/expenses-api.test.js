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

test("rejects unauthenticated requests to /api/expenses with 401", async () => {
  const app = createApp({
    pool: {
      async execute() {
        throw new Error("Should not query DB without auth");
      },
    },
    jwtSecret: TEST_SECRET,
  });

  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/expenses`);
    assert.equal(response.status, 401);
  });
});

test("creates a daily expense with authenticated user_id and returns 201", async () => {
  const app = createApp({
    pool: {
      async execute(sql, params) {
        assert.match(sql, /INSERT INTO expenses/i);
        assert.deepEqual(params, [7, 250, "Petrol", "Petrol"]);
        return [{ insertId: 12 }];
      },
    },
    jwtSecret: TEST_SECRET,
  });

  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/expenses`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${TEST_TOKEN}`,
      },
      body: JSON.stringify({
        amount: 250,
        description: "Petrol",
        category: "Petrol",
      }),
    });
    const body = await response.json();

    assert.equal(response.status, 201);
    assert.deepEqual(body.expense, {
      id: 12,
      userId: 7,
      amount: 250,
      description: "Petrol",
      category: "Petrol",
    });
  });
});

test("lists existing expenses for the authenticated user on GET /api/expenses", async () => {
  const app = createApp({
    pool: {
      async execute(sql, params) {
        assert.match(sql, /WHERE user_id = \?/i);
        assert.deepEqual(params, [7]);
        return [
          [
            {
              id: 12,
              amount: "250.00",
              description: "Petrol",
              category: "Petrol",
            },
          ],
        ];
      },
    },
    jwtSecret: TEST_SECRET,
  });

  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/expenses`, {
      headers: { Authorization: `Bearer ${TEST_TOKEN}` },
    });
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.expenses.length, 1);
    assert.equal(body.expenses[0].description, "Petrol");
  });
});

test("deletes an expense only when owned by the authenticated user", async () => {
  const app = createApp({
    pool: {
      async execute(sql, params) {
        assert.match(sql, /DELETE FROM expenses WHERE id = \? AND user_id = \?/i);
        assert.deepEqual(params, [12, 7]);
        return [{ affectedRows: 1 }];
      },
    },
    jwtSecret: TEST_SECRET,
  });

  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/expenses/12`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${TEST_TOKEN}` },
    });
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.message, "Expense deleted successfully.");
  });
});
