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

test("creates a daily expense and returns 201", async () => {
  const app = createApp({
    pool: {
      async execute(sql, params) {
        assert.match(sql, /INSERT INTO expenses/i);
        assert.deepEqual(params, [250, "Petrol", "Petrol"]);
        return [{ insertId: 12 }];
      },
    },
  });

  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/expenses`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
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
      amount: 250,
      description: "Petrol",
      category: "Petrol",
    });
  });
});

test("lists existing expenses on GET /api/expenses", async () => {
  const app = createApp({
    pool: {
      async execute() {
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
  });

  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/expenses`);
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.expenses.length, 1);
    assert.equal(body.expenses[0].description, "Petrol");
  });
});

test("deletes an expense by id", async () => {
  const app = createApp({
    pool: {
      async execute(sql, params) {
        assert.match(sql, /DELETE FROM expenses WHERE id = \?/i);
        assert.deepEqual(params, [12]);
        return [{ affectedRows: 1 }];
      },
    },
  });

  await withServer(app, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/expenses/12`, {
      method: "DELETE",
    });
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.message, "Expense deleted successfully.");
  });
});
