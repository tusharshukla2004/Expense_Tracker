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

test("creates a PENDING premium membership order", async () => {
  const queries = [];
  const app = createApp({
    pool: {
      async execute(sql, params) {
        queries.push({ sql, params });
        return [{ insertId: 1 }];
      },
    },
    jwtSecret: TEST_SECRET,
    cashfreeClient: {
      async PGCreateOrder() {
        return { data: { payment_session_id: "session_123" } };
      },
    },
  });

  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/purchase/premiummembership`, {
      method: "POST",
      headers: { Authorization: `Bearer ${TEST_TOKEN}` },
    });
    const body = await response.json();

    assert.equal(response.status, 201);
    assert.equal(body.paymentSessionId, "session_123");
    assert.match(queries[0].sql, /INSERT INTO orders/i);
    assert.match(queries[0].sql, /'PENDING'/i);
  });
});

test("updates order to SUCCESSFUL and user to premium when payment succeeds", async () => {
  const queries = [];
  const app = createApp({
    pool: {
      async execute(sql, params) {
        queries.push({ sql, params });
        return [{ affectedRows: 1 }];
      },
    },
    jwtSecret: TEST_SECRET,
    cashfreeClient: {
      async PGOrderFetchPayments(orderId) {
        assert.equal(orderId, "order_7_123");
        return { data: [{ payment_status: "SUCCESS" }] };
      },
    },
  });

  await withServer(app, async (baseUrl) => {
    const response = await fetch(
      `${baseUrl}/api/purchase/updatetransactionstatus`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${TEST_TOKEN}`,
        },
        body: JSON.stringify({ orderId: "order_7_123" }),
      },
    );
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.message, "Transaction successful");
    assert.equal(body.isPremium, true);
    assert.match(queries[0].sql, /status = 'SUCCESSFUL'/i);
    assert.match(queries[1].sql, /is_premium = TRUE/i);
  });
});

test("updates order to FAILED when payment fails", async () => {
  const queries = [];
  const app = createApp({
    pool: {
      async execute(sql, params) {
        queries.push({ sql, params });
        return [{ affectedRows: 1 }];
      },
    },
    jwtSecret: TEST_SECRET,
    cashfreeClient: {
      async PGOrderFetchPayments() {
        return { data: [{ payment_status: "FAILED" }] };
      },
    },
  });

  await withServer(app, async (baseUrl) => {
    const response = await fetch(
      `${baseUrl}/api/purchase/updatetransactionstatus`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${TEST_TOKEN}`,
        },
        body: JSON.stringify({ orderId: "order_7_123" }),
      },
    );
    const body = await response.json();

    assert.equal(response.status, 400);
    assert.equal(body.message, "TRANSACTION FAILED.");
    assert.equal(body.isPremium, false);
    assert.match(queries[0].sql, /status = 'FAILED'/i);
  });
});

test("returns 403 for leaderboard when user is not premium", async () => {
  const app = createApp({
    pool: {
      async execute() {
        return [[{ is_premium: 0 }]];
      },
    },
    jwtSecret: TEST_SECRET,
  });

  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/premium/showleaderboard`, {
      headers: { Authorization: `Bearer ${TEST_TOKEN}` },
    });

    assert.equal(response.status, 403);
  });
});

test("returns user leaderboard ordered by totalExpenses for premium user", async () => {
  let callCount = 0;
  const app = createApp({
    pool: {
      async execute() {
        callCount += 1;
        if (callCount === 1) {
          return [[{ is_premium: 1 }]];
        }
        return [
          [
            { id: 7, name: "Alex Morgan", totalExpenses: 500 },
            { id: 8, name: "Sam Lee", totalExpenses: 120 },
          ],
        ];
      },
    },
    jwtSecret: TEST_SECRET,
  });

  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/premium/showleaderboard`, {
      headers: { Authorization: `Bearer ${TEST_TOKEN}` },
    });
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.leaderboard.length, 2);
    assert.equal(body.leaderboard[0].name, "Alex Morgan");
  });
});
