"use strict";

const ALLOWED_CATEGORIES = [
  "Food",
  "Petrol",
  "Salary",
  "Utilities",
  "Shopping",
  "Other",
];

async function defaultSuggestCategory(description) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not configured.");
  }

  const apiResponse = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${encodeURIComponent(apiKey)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              {
                text: `Classify this expense description into exactly one of: ${ALLOWED_CATEGORIES.join(", ")}. Reply with only the category name.\nDescription: ${description}`,
              },
            ],
          },
        ],
      }),
    },
  );

  if (!apiResponse.ok) {
    throw new Error(`Gemini API failed with status ${apiResponse.status}`);
  }

  const data = await apiResponse.json();
  const raw = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || "";
  const matched = ALLOWED_CATEGORIES.find((cat) =>
    raw.toLowerCase().includes(cat.toLowerCase()),
  );
  return matched || "Other";
}

function createExpenseController({
  pool,
  withTransaction,
  suggestCategory,
  uploadToS3,
}) {
  async function listExpenses(request, response, next) {
    const pageParam = Number(request.query.page);
    const limitParam = Number(request.query.limit);
    const page = Number.isInteger(pageParam) && pageParam > 0 ? pageParam : 1;
    const limit =
      Number.isInteger(limitParam) && limitParam > 0 && limitParam <= 100
        ? limitParam
        : 10;
    const offset = (page - 1) * limit;

    try {
      const [countRows] = await pool.execute(
        "SELECT COUNT(*) AS total FROM expenses WHERE user_id = ?",
        [request.user.id],
      );
      const totalItems = Number(countRows?.[0]?.total ?? 0);
      const lastPage = Math.max(1, Math.ceil(totalItems / limit));

      const [expenses] = await pool.execute(
        `SELECT id, amount, description, category, note, created_at FROM expenses WHERE user_id = ? ORDER BY id DESC LIMIT ${limit} OFFSET ${offset}`,
        [request.user.id],
      );

      return response.status(200).json({
        expenses,
        pagination: {
          currentPage: page,
          hasNextPage: page < lastPage,
          nextPage: page + 1,
          hasPreviousPage: page > 1,
          previousPage: page - 1,
          lastPage,
          totalItems,
        },
      });
    } catch (error) {
      return next(error);
    }
  }

  async function createExpense(request, response, next) {
    const body = request.body ?? {};
    const amount = Number(body.amount);
    const description =
      typeof body.description === "string" ? body.description.trim() : "";
    const category =
      typeof body.category === "string" ? body.category.trim() : "";
    const note =
      typeof body.note === "string" ? body.note.trim().slice(0, 255) : null;

    if (!Number.isFinite(amount) || amount <= 0) {
      return response
        .status(400)
        .json({ message: "Amount must be a positive number." });
    }

    if (!description || description.length > 255) {
      return response
        .status(400)
        .json({ message: "Description must be between 1 and 255 characters." });
    }

    if (!category || category.length > 50) {
      return response
        .status(400)
        .json({ message: "Select a valid category." });
    }

    try {
      const expense = await withTransaction(async (db) => {
        const [result] = await db.execute(
          "INSERT INTO expenses (user_id, amount, description, category, note) VALUES (?, ?, ?, ?, ?)",
          [request.user.id, amount, description, category, note || null],
        );
        await db.execute(
          "UPDATE users SET total_expenses = total_expenses + ? WHERE id = ?",
          [amount, request.user.id],
        );

        return {
          id: result.insertId,
          userId: request.user.id,
          amount,
          description,
          category,
          note: note || null,
        };
      });

      return response.status(201).json({
        message: "Expense added successfully.",
        expense,
      });
    } catch (error) {
      return next(error);
    }
  }

  async function deleteExpense(request, response, next) {
    const expenseId = Number(request.params.id);

    if (!Number.isInteger(expenseId) || expenseId <= 0) {
      return response.status(400).json({ message: "Invalid expense id." });
    }

    try {
      const deleted = await withTransaction(async (db) => {
        const [existing] = await db.execute(
          "SELECT amount FROM expenses WHERE id = ? AND user_id = ? LIMIT 1",
          [expenseId, request.user.id],
        );

        if (existing.length === 0) {
          return false;
        }

        await db.execute(
          "DELETE FROM expenses WHERE id = ? AND user_id = ?",
          [expenseId, request.user.id],
        );
        await db.execute(
          "UPDATE users SET total_expenses = GREATEST(0, total_expenses - ?) WHERE id = ?",
          [Number(existing[0].amount), request.user.id],
        );
        return true;
      });

      if (!deleted) {
        return response.status(404).json({ message: "Expense not found." });
      }

      return response
        .status(200)
        .json({ message: "Expense deleted successfully." });
    } catch (error) {
      return next(error);
    }
  }

  async function suggestExpenseCategory(request, response, next) {
    const description =
      typeof request.body?.description === "string"
        ? request.body.description.trim()
        : "";

    if (!description) {
      return response
        .status(400)
        .json({ message: "Description is required." });
    }

    try {
      const category = suggestCategory
        ? await suggestCategory(description)
        : await defaultSuggestCategory(description);
      return response.status(200).json({ category });
    } catch (error) {
      return next(error);
    }
  }

  async function downloadExpenses(request, response, next) {
    try {
      const [users] = await pool.execute(
        "SELECT is_premium FROM users WHERE id = ? LIMIT 1",
        [request.user.id],
      );

      if (users.length === 0 || !users[0].is_premium) {
        return response.status(401).json({ message: "Unauthorized" });
      }

      const [expenses] = await pool.execute(
        "SELECT id, amount, description, category, note, created_at FROM expenses WHERE user_id = ? ORDER BY id DESC",
        [request.user.id],
      );

      const fileName = `Expense_${request.user.id}_${Date.now()}.json`;
      const payload = JSON.stringify(expenses, null, 2);

      let fileUrl;
      if (uploadToS3) {
        fileUrl = await uploadToS3(fileName, payload);
      } else {
        fileUrl = `https://${process.env.AWS_S3_BUCKET || "daymark-expenses"}.s3.amazonaws.com/${fileName}`;
      }

      await pool.execute(
        "INSERT INTO DownloadedFiles (user_id, file_url) VALUES (?, ?)",
        [request.user.id, fileUrl],
      );

      return response.status(200).json({ fileUrl, success: true });
    } catch (error) {
      return next(error);
    }
  }

  async function listDownloadedFiles(request, response, next) {
    try {
      const [files] = await pool.execute(
        "SELECT id, file_url AS fileUrl, created_at AS createdAt FROM DownloadedFiles WHERE user_id = ? ORDER BY id DESC",
        [request.user.id],
      );
      return response.status(200).json({ files });
    } catch (error) {
      return next(error);
    }
  }

  return {
    listExpenses,
    createExpense,
    deleteExpense,
    suggestExpenseCategory,
    downloadExpenses,
    listDownloadedFiles,
  };
}

module.exports = { createExpenseController };
