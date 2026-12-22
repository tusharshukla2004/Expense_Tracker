"use strict";

const jwt = require("jsonwebtoken");

function createAuthMiddleware(jwtSecret) {
  return function authenticate(request, response, next) {
    const authHeader = request.get("authorization") || "";
    const token = authHeader.startsWith("Bearer ")
      ? authHeader.slice(7).trim()
      : authHeader.trim();

    if (!token) {
      return response.status(401).json({ message: "Authentication required." });
    }

    try {
      const decoded = jwt.verify(token, jwtSecret);
      if (!decoded || !decoded.userId) {
        return response.status(401).json({ message: "Invalid token." });
      }
      request.user = { id: decoded.userId, email: decoded.email };
      return next();
    } catch {
      return response.status(401).json({ message: "Invalid or expired token." });
    }
  };
}

module.exports = { createAuthMiddleware };
