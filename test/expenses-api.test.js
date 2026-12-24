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
  const queries = [];
  const app = createApp({
    pool: {
      async execute(sql, params) {
        queries.push({ sql, params });
        if (/INSERT INTO expenses/i.test(sql)) {
          assert.deepEqual(params, [7, 250, "Petrol", "Petrol", null]);
          return [{ insertId: 12 }];
        }
        assert.match(sql, /UPDATE users SET total_expenses = total_expenses \+ \?/i);
        assert.deepEqual(params, [250, 7]);
        return [{ affectedRows: 1 }];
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
      note: null,
    });
  });
});

test("lists existing expenses for the authenticated user on GET /api/expenses", async () => {
  const app = createApp({
    pool: {
      async execute(sql, params) {
        if (/SELECT COUNT\(\*\)/i.test(sql)) {
          assert.deepEqual(params, [7]);
          return [[{ total: 1 }]];
        }
        assert.match(sql, /WHERE user_id = \?/i);
        assert.deepEqual(params, [7, 10, 0]);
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
    const response = await fetch(`${baseUrl}/api/expenses?page=1&limit=10`, {
      headers: { Authorization: `Bearer ${TEST_TOKEN}` },
    });
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.expenses.length, 1);
    assert.equal(body.expenses[0].description, "Petrol");
    assert.equal(body.pagination.currentPage, 1);
    assert.equal(body.pagination.lastPage, 1);
  });
});

test("deletes an expense only when owned by the authenticated user", async () => {
  const app = createApp({
    pool: {
      async execute(sql, params) {
        if (/SELECT amount FROM expenses/i.test(sql)) {
          assert.deepEqual(params, [12, 7]);
          return [[{ amount: "250.00" }]];
        }
        if (/DELETE FROM expenses/i.test(sql)) {
          assert.deepEqual(params, [12, 7]);
          return [{ affectedRows: 1 }];
        }
        assert.match(sql, /UPDATE users SET total_expenses = GREATEST/i);
        assert.deepEqual(params, [250, 7]);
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

test("uses a database transaction and rolls back on failure", async () => {
  const events = [];
  const app = createApp({
    pool: {
      async getConnection() {
        return {
          async beginTransaction() {
            events.push("begin");
          },
          async execute(sql) {
            if (/INSERT INTO expenses/i.test(sql)) {
              return [{ insertId: 99 }];
            }
            throw new Error("Simulated DB failure");
          },
          async rollback() {
            events.push("rollback");
          },
          async commit() {
            events.push("commit");
          },
          release() {
            events.push("release");
          },
        };
      },
      async execute() {
        throw new Error("Should use connection inside transaction");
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
        amount: 100,
        description: "Coffee",
        category: "Food",
      }),
    });

    assert.equal(response.status, 500);
    assert.deepEqual(events, ["begin", "rollback", "release"]);
  });
});

test("returns 401 on GET /api/expenses/download for non-premium user", async () => {
  const app = createApp({
    pool: {
      async execute() {
        return [[{ is_premium: 0 }]];
      },
    },
    jwtSecret: TEST_SECRET,
  });

  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/expenses/download`, {
      headers: { Authorization: `Bearer ${TEST_TOKEN}` },
    });
    assert.equal(response.status, 401);
  });
});

test("returns S3 fileUrl on GET /api/expenses/download for premium user", async () => {
  let callCount = 0;
  const app = createApp({
    pool: {
      async execute() {
        callCount += 1;
        if (callCount === 1) {
          return [[{ is_premium: 1 }]];
        }
        if (callCount === 2) {
          return [[{ id: 1, amount: 100, description: "Lunch", category: "Food" }]];
        }
        return [{ insertId: 1 }];
      },
    },
    jwtSecret: TEST_SECRET,
    uploadToS3: async (fileName) => `https://s3.example.com/${fileName}`,
  });

  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/expenses/download`, {
      headers: { Authorization: `Bearer ${TEST_TOKEN}` },
    });
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.success, true);
    assert.match(body.fileUrl, /^https:\/\/s3\.example\.com\/Expense_7_/);
  });
});
