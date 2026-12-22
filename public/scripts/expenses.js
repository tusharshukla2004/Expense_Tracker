"use strict";

const token = localStorage.getItem("daymarkToken");
const storedUserRaw = localStorage.getItem("daymarkUser");

if (!token) {
  window.location.href = "./login.html";
}

const storedUser = storedUserRaw ? JSON.parse(storedUserRaw) : null;
const userGreeting = document.querySelector("#user-greeting");
const premiumBanner = document.querySelector("#premium-banner");
const showLeaderboardButton = document.querySelector("#show-leaderboard-button");
const buyPremiumButton = document.querySelector("#buy-premium-button");
const logoutButton = document.querySelector("#logout-button");
const leaderboardSection = document.querySelector("#leaderboard-section");
const leaderboardList = document.querySelector("#leaderboard-list");
const expenseForm = document.querySelector("#expense-form");
const amountInput = document.querySelector("#amount");
const descriptionInput = document.querySelector("#description");
const categorySelect = document.querySelector("#category");
const suggestCategoryButton = document.querySelector("#suggest-category-button");
const expenseStatus = document.querySelector("#expense-status");
const expenseList = document.querySelector("#expense-list");
const emptyState = document.querySelector("#empty-state");
const totalAmountEl = document.querySelector("#total-amount");
const submitButton = expenseForm.querySelector('button[type="submit"]');

if (storedUser?.name) {
  userGreeting.textContent = `Hi, ${storedUser.name}`;
} else if (storedUser?.email) {
  userGreeting.textContent = storedUser.email;
}

function applyPremiumUI(isPremium) {
  if (!isPremium) {
    return;
  }
  premiumBanner.hidden = false;
  showLeaderboardButton.hidden = false;
  buyPremiumButton.hidden = true;
}

applyPremiumUI(Boolean(storedUser?.isPremium));

function setStatus(message, state = "") {
  expenseStatus.textContent = message;
  expenseStatus.dataset.state = state;
}

function updateTotal(expenses) {
  const total = expenses.reduce((sum, item) => sum + Number(item.amount || 0), 0);
  totalAmountEl.textContent = `Total: $${total.toFixed(2)}`;
}

function renderExpenses(expenses) {
  expenseList.innerHTML = "";
  updateTotal(expenses);

  if (expenses.length === 0) {
    emptyState.hidden = false;
    return;
  }

  emptyState.hidden = true;

  expenses.forEach((expense) => {
    const row = document.createElement("tr");

    const amountCell = document.createElement("td");
    amountCell.textContent = `$${Number(expense.amount).toFixed(2)}`;

    const descCell = document.createElement("td");
    descCell.textContent = expense.description;

    const categoryCell = document.createElement("td");
    categoryCell.textContent = expense.category;

    const actionCell = document.createElement("td");
    const deleteBtn = document.createElement("button");
    deleteBtn.type = "button";
    deleteBtn.className = "delete-button";
    deleteBtn.textContent = "Delete";
    deleteBtn.addEventListener("click", () => handleDeleteExpense(expense.id));
    actionCell.appendChild(deleteBtn);

    row.append(amountCell, descCell, categoryCell, actionCell);
    expenseList.appendChild(row);
  });
}

async function fetchExpenses() {
  try {
    const response = await fetch("/api/expenses", {
      headers: { Authorization: `Bearer ${token}` },
    });
    const result = await response.json();

    if (response.status === 401) {
      localStorage.removeItem("daymarkToken");
      localStorage.removeItem("daymarkUser");
      window.location.href = "./login.html";
      return;
    }

    if (!response.ok) {
      setStatus(result.message || "Unable to load expenses.", "error");
      return;
    }

    renderExpenses(result.expenses || []);
  } catch {
    setStatus("Unable to connect right now.", "error");
  }
}

async function handleDeleteExpense(id) {
  setStatus("");

  try {
    const response = await fetch(`/api/expenses/${id}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
    });
    const result = await response.json();

    if (!response.ok) {
      setStatus(result.message || "Unable to delete expense.", "error");
      return;
    }

    setStatus(result.message || "Expense deleted.", "success");
    await async function suggestExpenseCategory() {
  const description = descriptionInput.value.trim();
  if (!description) {
    setStatus("Enter a description first for AI category suggestion.", "error");
    return;
  }

  suggestCategoryButton.disabled = true;
  try {
    const response = await fetch("/api/expenses/suggest-category", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ description }),
    });
    const result = await response.json();

    if (response.ok && result.category) {
      categorySelect.value = result.category;
      setStatus(`AI suggested category: ${result.category}`, "success");
    }
  } catch {
    setStatus("Unable to suggest category right now.", "error");
  } finally {
    suggestCategoryButton.disabled = false;
  }
}

suggestCategoryButton.addEventListener("click", suggestExpenseCategory);

descriptionInput.addEventListener("blur", () => {
  if (descriptionInput.value.trim() && !categorySelect.value) {
    suggestExpenseCategory();
  }
});

fetchExpenses();
  } catch {
    setStatus("Unable to connect right now.", "error");
  }
}

logoutButton.addEventListener("click", () => {
  localStorage.removeItem("daymarkToken");
  localStorage.removeItem("daymarkUser");
  window.location.href = "./login.html";
});

buyPremiumButton.addEventListener("click", async () => {
  setStatus("");
  buyPremiumButton.disabled = true;

  try {
    const orderResponse = await fetch("/api/purchase/premiummembership", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    });
    const orderData = await orderResponse.json();

    if (!orderResponse.ok || !orderData.paymentSessionId) {
      alert("TRANSACTION FAILED.");
      return;
    }

    if (typeof Cashfree !== "function") {
      alert("Cashfree SDK failed to load.");
      return;
    }

    const cashfree = Cashfree({ mode: "sandbox" });
    await cashfree.checkout({
      paymentSessionId: orderData.paymentSessionId,
      redirectTarget: "_modal",
    });

    const statusResponse = await fetch("/api/purchase/updatetransactionstatus", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ orderId: orderData.orderId }),
    });
    const statusData = await statusResponse.json();

    if (statusResponse.ok && statusData.isPremium) {
      const updatedUser = { ...(storedUser || {}), isPremium: true };
      localStorage.setItem("daymarkUser", JSON.stringify(updatedUser));
      applyPremiumUI(true);
      alert("Transaction successful");
      setStatus("You are a premium user now", "success");
    } else {
      alert("TRANSACTION FAILED.");
      setStatus("TRANSACTION FAILED.", "error");
    }
  } catch {
    alert("TRANSACTION FAILED.");
    setStatus("TRANSACTION FAILED.", "error");
  } finally {
    buyPremiumButton.disabled = false;
  }
});

showLeaderboardButton.addEventListener("click", async () => {
  setStatus("");
  showLeaderboardButton.disabled = true;

  try {
    const response = await fetch("/api/premium/showleaderboard", {
      headers: { Authorization: `Bearer ${token}` },
    });
    const result = await response.json();

    if (!response.ok) {
      setStatus(result.message || "Unable to load leaderboard.", "error");
      return;
    }

    leaderboardList.innerHTML = "";
    (result.leaderboard || []).forEach((entry, index) => {
      const row = document.createElement("tr");

      const rankCell = document.createElement("td");
      rankCell.textContent = String(index + 1);

      const nameCell = document.createElement("td");
      nameCell.textContent = entry.name;

      const totalCell = document.createElement("td");
      totalCell.textContent = `$${Number(entry.totalExpenses || 0).toFixed(2)}`;

      row.append(rankCell, nameCell, totalCell);
      leaderboardList.appendChild(row);
    });

    leaderboardSection.hidden = false;
  } catch {
    setStatus("Unable to connect right now.", "error");
  } finally {
    showLeaderboardButton.disabled = false;
  }
});

expenseForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  setStatus("");

  const amount = Number(amountInput.value);
  const description = descriptionInput.value.trim();
  const category = categorySelect.value.trim();

  if (!Number.isFinite(amount) || amount <= 0) {
    setStatus("Enter a valid positive amount.", "error");
    amountInput.focus();
    return;
  }

  if (!description) {
    setStatus("Enter an expense description.", "error");
    descriptionInput.focus();
    return;
  }

  if (!category) {
    setStatus("Select a category.", "error");
    categorySelect.focus();
    return;
  }

  submitButton.disabled = true;

  try {
    const response = await fetch("/api/expenses", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ amount, description, category }),
    });
    const result = await response.json();

    if (!response.ok) {
      setStatus(result.message || "Unable to add expense.", "error");
      return;
    }

    expenseForm.reset();
    setStatus(result.message || "Expense added.", "success");
    await async function suggestExpenseCategory() {
  const description = descriptionInput.value.trim();
  if (!description) {
    setStatus("Enter a description first for AI category suggestion.", "error");
    return;
  }

  suggestCategoryButton.disabled = true;
  try {
    const response = await fetch("/api/expenses/suggest-category", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ description }),
    });
    const result = await response.json();

    if (response.ok && result.category) {
      categorySelect.value = result.category;
      setStatus(`AI suggested category: ${result.category}`, "success");
    }
  } catch {
    setStatus("Unable to suggest category right now.", "error");
  } finally {
    suggestCategoryButton.disabled = false;
  }
}

suggestCategoryButton.addEventListener("click", suggestExpenseCategory);

descriptionInput.addEventListener("blur", () => {
  if (descriptionInput.value.trim() && !categorySelect.value) {
    suggestExpenseCategory();
  }
});

fetchExpenses();
  } catch {
    setStatus("Unable to connect right now.", "error");
  } finally {
    submitButton.disabled = false;
  }
});

async function suggestExpenseCategory() {
  const description = descriptionInput.value.trim();
  if (!description) {
    setStatus("Enter a description first for AI category suggestion.", "error");
    return;
  }

  suggestCategoryButton.disabled = true;
  try {
    const response = await fetch("/api/expenses/suggest-category", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ description }),
    });
    const result = await response.json();

    if (response.ok && result.category) {
      categorySelect.value = result.category;
      setStatus(`AI suggested category: ${result.category}`, "success");
    }
  } catch {
    setStatus("Unable to suggest category right now.", "error");
  } finally {
    suggestCategoryButton.disabled = false;
  }
}

suggestCategoryButton.addEventListener("click", suggestExpenseCategory);

descriptionInput.addEventListener("blur", () => {
  if (descriptionInput.value.trim() && !categorySelect.value) {
    suggestExpenseCategory();
  }
});

fetchExpenses();
