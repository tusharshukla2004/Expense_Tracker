"use strict";

const mysql = require("mysql2/promise");
const { createApp } = require("./app");

const requiredEnvironment = ["DB_HOST", "DB_USER", "DB_PASSWORD", "DB_NAME"];
const missingEnvironment = requiredEnvironment.filter(
  (key) => !process.env[key],
);

if (missingEnvironment.length > 0) {
  console.error(
    `Missing required environment variables: ${missingEnvironment.join(", ")}`,
  );
  process.exit(1);
}

const port = Number(process.env.PORT || 3000);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error("PORT must be an integer between 1 and 65535.");
  process.exit(1);
}

const isLocalDb =
  process.env.DB_HOST === "localhost" || process.env.DB_HOST === "127.0.0.1";

const pool = mysql.createPool({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  charset: "utf8mb4",
  allowPublicKeyRetrieval: true,
  ssl: isLocalDb ? undefined : { minVersion: "TLSv1.2" },
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
});

async function startServer() {
  await pool.query("SELECT 1");

  const app = createApp({ pool });
  const server = app.listen(port, () => {
    console.info(`Daymark is running at http://localhost:${port}`);
  });

  async function shutdown() {
    server.close(async (error) => {
      await pool.end();
      if (error) {
        console.error("Server shutdown failed.", error.code || error.name);
        process.exitCode = 1;
      }
    });
  }

  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}

startServer().catch(async (error) => {
  console.error(
    "Unable to start the server or connect to MySQL.",
    error.code || error.name || "UnknownError",
  );
  await pool.end();
  process.exitCode = 1;
});
