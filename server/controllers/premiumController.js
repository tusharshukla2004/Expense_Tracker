"use strict";

function createPremiumController({ pool }) {
  async function getLeaderboard(request, response, next) {
    try {
      const [users] = await pool.execute(
        "SELECT is_premium FROM users WHERE id = ? LIMIT 1",
        [request.user.id],
      );

      if (users.length === 0 || !users[0].is_premium) {
        return response
          .status(403)
          .json({ message: "Premium membership required." });
      }

      const [leaderboard] = await pool.execute(
        "SELECT id, name, total_expenses AS totalExpenses FROM users ORDER BY total_expenses DESC",
      );

      return response.status(200).json({ leaderboard });
    } catch (error) {
      return next(error);
    }
  }

  return { getLeaderboard };
}

module.exports = { createPremiumController };
