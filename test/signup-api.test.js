"use strict";

const assert = require("node:assert/strict");
const { once } = require("node:events");
const test = require("node:test");
const bcrypt = require("bcryptjs");
const { createApp } = require("../server/app");

async function startServer(app, t) {
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(
    () =>
      new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      }),
  );
  return `http://127.0.0.1:${server.address().port}`;
}

async function sendSignup(baseUrl, body) {
  return fetch(`${baseUrl}/api/auth/signup`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

test("creates a user with a normalized email and a hashed password", async (t) => {
  const queries = [];
  const pool = {
    async execute(sql, values) {
      queries.push({ sql, values });
      return sql.startsWith("SELECT") ? [[], []] : [{ insertId: 17 }, []];
    },
  };
  const app = createApp({ pool });
  const baseUrl = await startServer(app, t);

  const response = await sendSignup(baseUrl, {
    name: " Alex Morgan ",
    email: " ALEX@example.com ",
    password: "correct-horse",
  });
  const result = await response.json();

  assert.equal(response.status, 201);
  assert.deepEqual(result, {
    message: "Account created successfully.",
    user: { id: 17, name: "Alex Morgan", email: "alex@example.com" },
  });
  assert.deepEqual(queries[1].values.slice(0, 2), [
    "Alex Morgan",
    "alex@example.com",
  ]);
  assert.notEqual(queries[1].values[2], "correct-horse");
  assert.equal(
    await bcrypt.compare("correct-horse", queries[1].values[2]),
    true,
  );
});

test("returns User already exists without attempting to insert a duplicate", async (t) => {
  let insertAttempted = false;
  const pool = {
    async execute(sql) {
      if (sql.startsWith("SELECT")) {
        return [[{ id: 1 }], []];
      }
      insertAttempted = true;
      return [{ insertId: 2 }, []];
    },
  };
  const app = createApp({
    pool,
    hashPassword: async () => {
      throw new Error("Duplicate users must not be hashed.");
    },
  });
  const baseUrl = await startServer(app, t);

  const response = await sendSignup(baseUrl, {
    name: "Alex Morgan",
    email: "alex@example.com",
    password: "correct-horse",
  });

  assert.equal(response.status, 409);
  assert.deepEqual(await response.json(), { message: "User already exists." });
  assert.equal(insertAttempted, false);
});

test("handles a duplicate created between the lookup and insert", async (t) => {
  const pool = {
    async execute(sql) {
      if (sql.startsWith("SELECT")) {
        return [[], []];
      }
      const error = new Error("Duplicate email");
      error.code = "ER_DUP_ENTRY";
      throw error;
    },
  };
  const app = createApp({
    pool,
    hashPassword: async () => "hashed-password",
  });
  const baseUrl = await startServer(app, t);

  const response = await sendSignup(baseUrl, {
    name: "Alex Morgan",
    email: "alex@example.com",
    password: "correct-horse",
  });

  assert.equal(response.status, 409);
  assert.deepEqual(await response.json(), { message: "User already exists." });
});

test("rejects invalid signup data before querying the database", async (t) => {
  let queryAttempted = false;
  const app = createApp({
    pool: {
      async execute() {
        queryAttempted = true;
        return [[], []];
      },
    },
  });
  const baseUrl = await startServer(app, t);

  const response = await sendSignup(baseUrl, {
    name: "A",
    email: "not-an-email",
    password: "short",
  });

  assert.equal(response.status, 400);
  assert.equal(queryAttempted, false);
});
