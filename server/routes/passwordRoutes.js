"use strict";

const express = require("express");

function createPasswordRoutes(passwordController) {
  const router = express.Router();
  router.post("/forgotpassword", passwordController.forgotPassword);
  router.get("/resetpassword/:id", passwordController.getResetPasswordForm);
  router.post("/updatepassword/:id", passwordController.updatePassword);
  return router;
}

module.exports = { createPasswordRoutes };
