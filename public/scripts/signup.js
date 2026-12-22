"use strict";

const signupForm = document.querySelector("#signup-form");
const passwordInput = document.querySelector("#password");
const passwordToggle = document.querySelector("#password-toggle");
const formStatus = document.querySelector("#form-status");

const fields = {
  name: {
    input: document.querySelector("#name"),
    error: document.querySelector("#name-error"),
  },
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

function validateField(fieldName) {
  const field = fields[fieldName];
  const value = field.input.value.trim();

  if (!value) {
    setFieldError(field, "This field is required.");
    return false;
  }

  if (fieldName === "name" && value.length < 2) {
    setFieldError(field, "Enter a name with at least 2 characters.");
    return false;
  }

  if (fieldName === "email" && !field.input.validity.valid) {
    setFieldError(field, "Enter a valid email address.");
    return false;
  }

  if (fieldName === "password" && value.length < 8) {
    setFieldError(field, "Use at least 8 characters for your password.");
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
    formStatus.textContent = "";
  });
});

signupForm.addEventListener("submit", (event) => {
  event.preventDefault();
  formStatus.textContent = "";

  const isValid = Object.keys(fields).reduce(
    (valid, fieldName) => validateField(fieldName) && valid,
    true,
  );

  if (!isValid) {
    const firstInvalidField = signupForm.querySelector('[aria-invalid="true"]');
    firstInvalidField?.focus();
    return;
  }

  formStatus.textContent =
    "Your details look good. Account creation will be available when the backend is connected.";
});
