"use strict";

const loginForm = document.querySelector("#login-form");
const passwordInput = document.querySelector("#password");
const passwordToggle = document.querySelector("#password-toggle");
const formStatus = document.querySelector("#form-status");
const submitButton = loginForm.querySelector('button[type="submit"]');

const fields = {
  email: {
    input: document.querySelector("#email"),
    error: document.querySelector("#email-error"),
  },
  password: {
    input: passwordInput,
    error: document.querySelector("#password-error"),
  },
};

function setFieldError(field, message) {
  field.input.setAttribute("aria-invalid", message ? "true" : "false");
  field.error.textContent = message;
}

function setFormStatus(message, state = "") {
  formStatus.textContent = message;
  formStatus.dataset.state = state;
}

function validateField(fieldName) {
  const field = fields[fieldName];
  const value = field.input.value.trim();

  if (!value) {
    setFieldError(field, "This field is required.");
    return false;
  }

  if (fieldName === "email" && !field.input.validity.valid) {
    setFieldError(field, "Enter a valid email address.");
    return false;
  }

  setFieldError(field, "");
  return true;
}

passwordToggle.addEventListener("click", () => {
  const isPasswordVisible = passwordInput.type === "text";
  passwordInput.type = isPasswordVisible ? "password" : "text";
  passwordToggle.textContent = isPasswordVisible ? "Show" : "Hide";
  passwordToggle.setAttribute(
    "aria-label",
    isPasswordVisible ? "Show password" : "Hide password",
  );
  passwordToggle.setAttribute("aria-pressed", String(!isPasswordVisible));
});

Object.entries(fields).forEach(([fieldName, field]) => {
  field.input.addEventListener("blur", () => validateField(fieldName));
  field.input.addEventListener("input", () => {
    if (field.input.getAttribute("aria-invalid") === "true") {
      validateField(fieldName);
    }
    setFormStatus("");
  });
});

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  setFormStatus("");

  const isValid = Object.keys(fields).reduce(
    (valid, fieldName) => validateField(fieldName) && valid,
    true,
  );

  if (!isValid) {
    const firstInvalidField = loginForm.querySelector('[aria-invalid="true"]');
    firstInvalidField?.focus();
    return;
  }

  submitButton.disabled = true;

  const loginPayload = {
    email: fields.email.input.value.trim(),
    password: passwordInput.value,
  };

  try {
    const response = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(loginPayload),
    });
    const result = await response.json();

    if (!response.ok) {
      setFormStatus(
        result.message || "Unable to log in. Please try again.",
        "error",
      );
      return;
    }

    localStorage.setItem("daymarkToken", result.token || "");
    localStorage.setItem("daymarkUser", JSON.stringify(result.user || {}));
    setFormStatus(result.message || "Logged in successfully.", "success");
    window.location.href = "./expenses.html";
  } catch {
    setFormStatus(
      "Unable to connect right now. Please try again in a moment.",
      "error",
    );
  } finally {
    submitButton.disabled = false;
  }
});
