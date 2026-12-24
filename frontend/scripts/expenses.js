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
const reportPeriodSelect = document.querySelector("#report-period");
const downloadReportButton = document.querySelector("#download-report-button");
const reportList = document.querySelector("#report-list");
const paginationControls = document.querySelector("#pagination-controls");
const rowsPerPageSelect = document.querySelector("#rows-per-page");
const prevPageButton = document.querySelector("#prev-page-button");
const nextPageButton = document.querySelector("#next-page-button");
const lastPageButton = document.querySelector("#last-page-button");
const pageInfo = document.querySelector("#page-info");

let cachedExpenses = [];
let currentPage = 1;
let lastPage = 1;
let rowsPerPage = Number(localStorage.getItem("daymarkRowsPerPage")) || 10;
rowsPerPageSelect.value = String(rowsPerPage);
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
  downloadReportButton.disabled = !isPremium;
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

async function fetchExpenses(page = currentPage) {
  try {
    const response = await fetch(`/api/expenses?page=${page}&limit=${rowsPerPage}`, {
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

    cachedExpenses = result.expenses || [];
    const pagination = result.pagination;
    if (pagination) {
      currentPage = pagination.currentPage;
      lastPage = pagination.lastPage;
      if (currentPage > lastPage && lastPage >= 1) {
        await fetchExpenses(lastPage);
        return;
      }
      paginationControls.hidden = pagination.totalItems === 0;
      pageInfo.textContent = `Page ${currentPage} of ${lastPage}`;
      prevPageButton.disabled = !pagination.hasPreviousPage;
      nextPageButton.disabled = !pagination.hasNextPage;
      lastPageButton.disabled = currentPage >= lastPage;
    }
    renderExpenses(cachedExpenses);
    renderReport();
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

function filterExpensesByPeriod(expenses, period) {
  const now = new Date();
  return expenses.filter((expense) => {
    if (!expense.created_at) {
      return true;
    }
    const created = new Date(expense.created_at);
    const diffDays = (now - created) / (1000 * 60 * 60 * 24);
    if (period === "daily") {
      return created.toDateString() === now.toDateString();
    }
    if (period === "weekly") {
      return diffDays <= 7;
    }
    return (
      created.getMonth() === now.getMonth() &&
      created.getFullYear() === now.getFullYear()
    );
  });
}

function renderReport() {
  const period = reportPeriodSelect.value;
  const filtered = filterExpensesByPeriod(cachedExpenses, period);
  reportList.innerHTML = "";

  filtered.forEach((expense) => {
    const row = document.createElement("tr");
    const dateCell = document.createElement("td");
    dateCell.textContent = expense.created_at
      ? new Date(expense.created_at).toLocaleDateString()
      : new Date().toLocaleDateString();

    const descCell = document.createElement("td");
    descCell.textContent = expense.description;

    const categoryCell = document.createElement("td");
    categoryCell.textContent = expense.category;

    const amountCell = document.createElement("td");
    amountCell.textContent = `$${Number(expense.amount).toFixed(2)}`;

    row.append(dateCell, descCell, categoryCell, amountCell);
    reportList.appendChild(row);
  });
}

reportPeriodSelect.addEventListener("change", renderReport);

downloadReportButton.addEventListener("click", async () => {
  if (downloadReportButton.disabled) {
    return;
  }

  try {
    const response = await fetch("/api/expenses/download", {
      headers: { Authorization: `Bearer ${token}` },
    });
    const result = await response.json();
    if (response.ok && result.fileUrl) {
      setStatus(`Report URL: ${result.fileUrl}`, "success");
    }
  } catch {
    // Fallback to local CSV download below
  }

  const period = reportPeriodSelect.value;
  const filtered = filterExpensesByPeriod(cachedExpenses, period);
  const rows = [
    ["Date", "Description", "Category", "Amount"],
    ...filtered.map((e) => [
      e.created_at ? new Date(e.created_at).toISOString() : "",
      `"${String(e.description).replace(/"/g, '""')}"`,
      e.category,
      Number(e.amount).toFixed(2),
    ]),
  ];
  const csv = rows.map((r) => r.join(",")).join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `expenses-${period}-report.csv`;
  link.click();
  URL.revokeObjectURL(url);
});

rowsPerPageSelect.addEventListener("change", () => {
  rowsPerPage = Number(rowsPerPageSelect.value) || 10;
  localStorage.setItem("daymarkRowsPerPage", String(rowsPerPage));
  fetchExpenses(1);
});

prevPageButton.addEventListener("click", () => {
  if (currentPage > 1) {
    fetchExpenses(currentPage - 1);
  }
});

nextPageButton.addEventListener("click", () => {
  if (currentPage < lastPage) {
    fetchExpenses(currentPage + 1);
  }
});

lastPageButton.addEventListener("click", () => {
  if (currentPage < lastPage) {
    fetchExpenses(lastPage);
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

    if (!orderData.demoMode) {
      if (typeof Cashfree !== "function") {
        alert("Cashfree SDK failed to load.");
        return;
      }

      const cashfree = Cashfree({ mode: "sandbox" });
      await cashfree.checkout({
        paymentSessionId: orderData.paymentSessionId,
        redirectTarget: "_modal",
      });
    }

    const statusResponse = await fetch("/api/purchase/updatetransactionstatus", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        orderId: orderData.orderId,
        demoMode: Boolean(orderData.demoMode),
      }),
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
    leaderboardSection.scrollIntoView({ behavior: "smooth" });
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

function filterExpensesByPeriod(expenses, period) {
  const now = new Date();
  return expenses.filter((expense) => {
    if (!expense.created_at) {
      return true;
    }
    const created = new Date(expense.created_at);
    const diffDays = (now - created) / (1000 * 60 * 60 * 24);
    if (period === "daily") {
      return created.toDateString() === now.toDateString();
    }
    if (period === "weekly") {
      return diffDays <= 7;
    }
    return (
      created.getMonth() === now.getMonth() &&
      created.getFullYear() === now.getFullYear()
    );
  });
}

function renderReport() {
  const period = reportPeriodSelect.value;
  const filtered = filterExpensesByPeriod(cachedExpenses, period);
  reportList.innerHTML = "";

  filtered.forEach((expense) => {
    const row = document.createElement("tr");
    const dateCell = document.createElement("td");
    dateCell.textContent = expense.created_at
      ? new Date(expense.created_at).toLocaleDateString()
      : new Date().toLocaleDateString();

    const descCell = document.createElement("td");
    descCell.textContent = expense.description;

    const categoryCell = document.createElement("td");
    categoryCell.textContent = expense.category;

    const amountCell = document.createElement("td");
    amountCell.textContent = `$${Number(expense.amount).toFixed(2)}`;

    row.append(dateCell, descCell, categoryCell, amountCell);
    reportList.appendChild(row);
  });
}

reportPeriodSelect.addEventListener("change", renderReport);

downloadReportButton.addEventListener("click", async () => {
  if (downloadReportButton.disabled) {
    return;
  }

  try {
    const response = await fetch("/api/expenses/download", {
      headers: { Authorization: `Bearer ${token}` },
    });
    const result = await response.json();
    if (response.ok && result.fileUrl) {
      setStatus(`Report URL: ${result.fileUrl}`, "success");
    }
  } catch {
    // Fallback to local CSV download below
  }

  const period = reportPeriodSelect.value;
  const filtered = filterExpensesByPeriod(cachedExpenses, period);
  const rows = [
    ["Date", "Description", "Category", "Amount"],
    ...filtered.map((e) => [
      e.created_at ? new Date(e.created_at).toISOString() : "",
      `"${String(e.description).replace(/"/g, '""')}"`,
      e.category,
      Number(e.amount).toFixed(2),
    ]),
  ];
  const csv = rows.map((r) => r.join(",")).join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `expenses-${period}-report.csv`;
  link.click();
  URL.revokeObjectURL(url);
});

rowsPerPageSelect.addEventListener("change", () => {
  rowsPerPage = Number(rowsPerPageSelect.value) || 10;
  localStorage.setItem("daymarkRowsPerPage", String(rowsPerPage));
  fetchExpenses(1);
});

prevPageButton.addEventListener("click", () => {
  if (currentPage > 1) {
    fetchExpenses(currentPage - 1);
  }
});

nextPageButton.addEventListener("click", () => {
  if (currentPage < lastPage) {
    fetchExpenses(currentPage + 1);
  }
});

lastPageButton.addEventListener("click", () => {
  if (currentPage < lastPage) {
    fetchExpenses(lastPage);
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

function filterExpensesByPeriod(expenses, period) {
  const now = new Date();
  return expenses.filter((expense) => {
    if (!expense.created_at) {
      return true;
    }
    const created = new Date(expense.created_at);
    const diffDays = (now - created) / (1000 * 60 * 60 * 24);
    if (period === "daily") {
      return created.toDateString() === now.toDateString();
    }
    if (period === "weekly") {
      return diffDays <= 7;
    }
    return (
      created.getMonth() === now.getMonth() &&
      created.getFullYear() === now.getFullYear()
    );
  });
}

function renderReport() {
  const period = reportPeriodSelect.value;
  const filtered = filterExpensesByPeriod(cachedExpenses, period);
  reportList.innerHTML = "";

  filtered.forEach((expense) => {
    const row = document.createElement("tr");
    const dateCell = document.createElement("td");
    dateCell.textContent = expense.created_at
      ? new Date(expense.created_at).toLocaleDateString()
      : new Date().toLocaleDateString();

    const descCell = document.createElement("td");
    descCell.textContent = expense.description;

    const categoryCell = document.createElement("td");
    categoryCell.textContent = expense.category;

    const amountCell = document.createElement("td");
    amountCell.textContent = `$${Number(expense.amount).toFixed(2)}`;

    row.append(dateCell, descCell, categoryCell, amountCell);
    reportList.appendChild(row);
  });
}

reportPeriodSelect.addEventListener("change", renderReport);

downloadReportButton.addEventListener("click", async () => {
  if (downloadReportButton.disabled) {
    return;
  }

  try {
    const response = await fetch("/api/expenses/download", {
      headers: { Authorization: `Bearer ${token}` },
    });
    const result = await response.json();
    if (response.ok && result.fileUrl) {
      setStatus(`Report URL: ${result.fileUrl}`, "success");
    }
  } catch {
    // Fallback to local CSV download below
  }

  const period = reportPeriodSelect.value;
  const filtered = filterExpensesByPeriod(cachedExpenses, period);
  const rows = [
    ["Date", "Description", "Category", "Amount"],
    ...filtered.map((e) => [
      e.created_at ? new Date(e.created_at).toISOString() : "",
      `"${String(e.description).replace(/"/g, '""')}"`,
      e.category,
      Number(e.amount).toFixed(2),
    ]),
  ];
  const csv = rows.map((r) => r.join(",")).join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `expenses-${period}-report.csv`;
  link.click();
  URL.revokeObjectURL(url);
});

rowsPerPageSelect.addEventListener("change", () => {
  rowsPerPage = Number(rowsPerPageSelect.value) || 10;
  localStorage.setItem("daymarkRowsPerPage", String(rowsPerPage));
  fetchExpenses(1);
});

prevPageButton.addEventListener("click", () => {
  if (currentPage > 1) {
    fetchExpenses(currentPage - 1);
  }
});

nextPageButton.addEventListener("click", () => {
  if (currentPage < lastPage) {
    fetchExpenses(currentPage + 1);
  }
});

lastPageButton.addEventListener("click", () => {
  if (currentPage < lastPage) {
    fetchExpenses(lastPage);
  }
});

fetchExpenses();
