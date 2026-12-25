"use strict";
const STORAGE_KEY = "ts_todo_items";
const form = document.querySelector("#todo-form");
const nameInput = document.querySelector("#task-name");
const dueDateInput = document.querySelector("#task-due-date");
const listEl = document.querySelector("#todo-list");
let todos = loadTodos();
function loadTodos() {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
        return [];
    }
    try {
        return JSON.parse(raw);
    }
    catch {
        return [];
    }
}
function saveTodos() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(todos));
}
function toggleTodo(id) {
    todos = todos.map((item) => item.id === id ? { ...item, completed: !item.completed } : item);
    saveTodos();
    renderTodos();
}
function deleteTodo(id) {
    todos = todos.filter((item) => item.id !== id);
    saveTodos();
    renderTodos();
}
function renderTodos() {
    listEl.innerHTML = "";
    todos.forEach((item) => {
        const li = document.createElement("li");
        li.className = `todo-item${item.completed ? " completed" : ""}`;
        const label = document.createElement("label");
        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.checked = item.completed;
        checkbox.addEventListener("change", () => toggleTodo(item.id));
        const text = document.createElement("span");
        text.textContent = ` ${item.name} (Due: ${item.dueDate})`;
        label.append(checkbox, text);
        const deleteBtn = document.createElement("button");
        deleteBtn.type = "button";
        deleteBtn.textContent = "Delete";
        deleteBtn.addEventListener("click", () => deleteTodo(item.id));
        li.append(label, deleteBtn);
        listEl.appendChild(li);
    });
}
form.addEventListener("submit", (event) => {
    event.preventDefault();
    const name = nameInput.value.trim();
    const dueDate = dueDateInput.value;
    if (!name || !dueDate) {
        return;
    }
    const newTodo = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        name,
        dueDate,
        completed: false,
    };
    todos.push(newTodo);
    saveTodos();
    renderTodos();
    form.reset();
});
renderTodos();
