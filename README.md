# Daymark Expense Tracker

Responsive expense tracker project built with HTML, CSS, JavaScript, Node.js, and MySQL. The project is being developed one assignment section at a time.

## Signup

The responsive signup page is served by the Node.js app at `http://localhost:3000/signup.html`. It validates name, email, and password in the browser and posts signups to `POST /api/auth/signup`.

The API validates the submitted fields, rejects duplicate email addresses with `409 User already exists.`, hashes passwords with bcrypt, and stores new users in MySQL using parameterized queries.

### Run locally

1. Install Node.js 20.6+ and MySQL, then run `npm install`.
2. Run `database/schema.sql` in MySQL Workbench (or another MySQL client) to create the database and `users` table.
3. Copy `.env.example` to `.env` and set the MySQL connection values.
4. Run `npm start` and open `http://localhost:3000/signup.html`.
5. Run `npm test` for the signup API tests.

The `.env` file is ignored by Git. Do not commit database credentials.
