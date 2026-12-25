interface TodoItem {
  id: string;
  name: string;
  dueDate: string;
  completed: boolean;
}

const STORAGE_KEY = "ts_todo_items";

const form = document.querySelector<HTMLFormElement>("#todo-form")!;
const nameInput = document.querySelector<HTMLInputElement>("#task-name")!;
const dueDateInput = document.querySelector<HTMLInputElement>("#task-due-date")!;
const listEl = document.querySelector<HTMLUListElement>("#todo-list")!;

let todos: TodoItem[] = loadTodos();

function loadTodos(): TodoItem[] {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) {
    return [];
  }
  try {
    return JSON.parse(raw) as TodoItem[];
  } catch {
    return [];
  }
}

function saveTodos(): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(todos));
}

function toggleTodo(id: string): void {
  todos = todos.map((item) =>
    item.id === id ? { ...item, completed: !item.completed } : item,
  );
  saveTodos();
  renderTodos();
}

function deleteTodo(id: string): void {
  todos = todos.filter((item) => item.id !== id);
  saveTodos();
  renderTodos();
}

function renderTodos(): void {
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

form.addEventListener("submit", (event: Event) => {
  event.preventDefault();
  const name = nameInput.value.trim();
  const dueDate = dueDateInput.value;
  if (!name || !dueDate) {
    return;
  }

  const newTodo: TodoItem = {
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
