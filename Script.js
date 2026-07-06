"use strict";

/* =========================================================
   STUDYSPRINT — APP LOGIC
   -----------------------------------------------------------
   This file is organized into clearly labeled sections:
   1. Constants & DOM references
   2. State (the single source of truth for our tasks)
   3. Local Storage helpers (load/save)
   4. Rendering functions (turn state into HTML)
   5. Stats + progress ring updates
   6. Form validation & submission
   7. Task actions (complete / delete)
   8. Filtering & searching
   9. Event listeners (wiring it all together)
   10. App initialization
   ========================================================= */

/* ---------- 1. CONSTANTS & DOM REFERENCES ---------- */

// The key we use to store our tasks inside the browser's Local Storage.
// Keeping it as a named constant avoids typos if we reference it in
// multiple places.
const STORAGE_KEY = "studysprint.tasks";

// Grabbing every DOM element we'll need once, up front, instead of
// re-querying the DOM every time a function runs. This is both faster
// and easier to read.
const taskForm = document.getElementById("task-form");
const subjectInput = document.getElementById("subject-input");
const taskNameInput = document.getElementById("task-name-input");
const dueDateInput = document.getElementById("due-date-input");
const prioritySelect = document.getElementById("priority-select");

const taskListEl = document.getElementById("task-list");
const emptyStateEl = document.getElementById("empty-state");
const emptyStateTitle = document.getElementById("empty-state-title");
const emptyStateText = document.getElementById("empty-state-text");

const searchInput = document.getElementById("search-input");
const filterButtons = document.querySelectorAll(".filter-btn");

const statTotalEl = document.getElementById("stat-total");
const statCompletedEl = document.getElementById("stat-completed");
const statPendingEl = document.getElementById("stat-pending");
const progressPercentEl = document.getElementById("progress-percent");
const progressRingFillEl = document.getElementById("progress-ring-fill");

// Circumference of the progress ring circle (2 * π * radius).
// The radius is 60 (set in the SVG in index.html), so:
// 2 * Math.PI * 60 ≈ 376.99, rounded to 377 to match the CSS dasharray.
const RING_CIRCUMFERENCE = 377;

/* ---------- 2. STATE ---------- */

// `tasks` is the single source of truth for the whole app.
// Every time it changes, we save it to Local Storage and re-render.
// Each task looks like:
// { id, subject, taskName, dueDate, priority, completed }
let tasks = [];

// `currentFilter` tracks which filter tab is active: "all" | "pending" | "completed"
let currentFilter = "all";

// `currentSearchTerm` tracks whatever the user has typed into the search box
let currentSearchTerm = "";

/* ---------- 3. LOCAL STORAGE HELPERS ---------- */

/**
 * Reads the saved tasks from Local Storage (if any) and parses them
 * back into a JavaScript array. Local Storage only stores strings,
 * so we use JSON.stringify() when saving and JSON.parse() when loading.
 */
function loadTasksFromStorage() {
  const rawData = localStorage.getItem(STORAGE_KEY);

  // If nothing has been saved yet, rawData will be null — return an
  // empty array instead of trying to parse `null`.
  if (!rawData) {
    return [];
  }

  try {
    return JSON.parse(rawData);
  } catch (error) {
    // If the saved data is ever corrupted for some reason, fail safely
    // instead of crashing the whole app.
    console.error("Could not parse saved tasks:", error);
    return [];
  }
}

/**
 * Saves the current `tasks` array to Local Storage as a JSON string.
 * Called after every add / complete / delete so nothing is ever lost
 * on refresh.
 */
function saveTasksToStorage() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks));
}

/* ---------- 4. RENDERING FUNCTIONS ---------- */

/**
 * Returns a fresh array containing only the tasks that should currently
 * be visible, based on the active filter tab AND the search box.
 * Keeping this as its own function means "what should show" and
 * "how do I build the HTML" stay separate and easy to reason about.
 */
function getVisibleTasks() {
  return tasks.filter((task) => {
    // --- filter check ---
    const matchesFilter =
      currentFilter === "all" ||
      (currentFilter === "completed" && task.completed) ||
      (currentFilter === "pending" && !task.completed);

    // --- search check ---
    // Compare in lowercase so the search is case-insensitive.
    const search = currentSearchTerm.toLowerCase();
    const matchesSearch =
      task.subject.toLowerCase().includes(search) ||
      task.taskName.toLowerCase().includes(search);

    return matchesFilter && matchesSearch;
  });
}

/**
 * Builds the HTML for a single task card as a string.
 * Using template literals here keeps the markup readable.
 */
function buildTaskCardHTML(task) {
  const isOverdue = isTaskOverdue(task);
  const dueDateLabel = formatDateForDisplay(task.dueDate);

  return `
    <article class="task-card ${task.completed ? "is-completed" : ""}"
             style="--priority-color: ${getPriorityColor(task.priority)}"
             data-id="${task.id}">
      <div class="task-card-top">
        <span class="task-subject">${escapeHTML(task.subject)}</span>
        <span class="priority-badge">${task.priority}</span>
      </div>

      <h3 class="task-name">${escapeHTML(task.taskName)}</h3>

      <p class="task-due ${isOverdue ? "is-overdue" : ""}">
        ${isOverdue ? "⚠ Overdue — " : "Due "}${dueDateLabel}
      </p>

      <div class="task-card-actions">
        <button class="task-action-btn complete-btn" data-action="toggle">
          ${task.completed ? "↺ Undo" : "✓ Complete"}
        </button>
        <button class="task-action-btn delete-btn" data-action="delete">
          ✕ Delete
        </button>
      </div>
    </article>
  `;
}

/**
 * Re-draws the entire task list based on the current state.
 * This is the main "render" function — nothing else should touch
 * taskListEl.innerHTML directly.
 */
function renderTasks() {
  const visibleTasks = getVisibleTasks();

  if (visibleTasks.length === 0) {
    taskListEl.innerHTML = "";
    showEmptyState();
  } else {
    hideEmptyState();
    // .map() + .join("") turns an array of HTML strings into one string
    taskListEl.innerHTML = visibleTasks.map(buildTaskCardHTML).join("");
  }
}

/**
 * Shows the empty state, with different messaging depending on WHY
 * the list is empty (no tasks at all vs. a search/filter with no matches).
 */
function showEmptyState() {
  const hasAnyTasks = tasks.length > 0;

  if (hasAnyTasks) {
    // The user has tasks, but the current filter/search hides all of them
    emptyStateTitle.textContent = "No matching tasks";
    emptyStateText.textContent = "Try a different search term or filter.";
  } else {
    emptyStateTitle.textContent = "No tasks yet";
    emptyStateText.textContent = "Add your first task above and it will show up here.";
  }

  emptyStateEl.hidden = false;
}

function hideEmptyState() {
  emptyStateEl.hidden = true;
}

/* ---------- 5. STATS + PROGRESS RING ---------- */

/**
 * Recalculates total/completed/pending/percentage and updates the
 * hero stat numbers plus the circular progress ring.
 */
function updateStats() {
  const total = tasks.length;
  const completed = tasks.filter((task) => task.completed).length;
  const pending = total - completed;
  const percent = total === 0 ? 0 : Math.round((completed / total) * 100);

  statTotalEl.textContent = total;
  statCompletedEl.textContent = completed;
  statPendingEl.textContent = pending;
  progressPercentEl.textContent = `${percent}%`;

  // To visually "fill" the ring, we offset the dash array by the
  // inverse of the percentage. At 0%, the offset equals the full
  // circumference (nothing shows). At 100%, the offset is 0 (fully shown).
  const offset = RING_CIRCUMFERENCE - (percent / 100) * RING_CIRCUMFERENCE;
  progressRingFillEl.style.strokeDashoffset = offset;
}

/* ---------- 6. FORM VALIDATION & SUBMISSION ---------- */

/**
 * Validates the add-task form. Returns true if everything is valid;
 * otherwise displays inline error messages and returns false.
 * Each field's error is cleared first so old errors don't linger.
 */
function validateForm() {
  let isValid = true;

  isValid = validateField(
    subjectInput,
    "subject-error",
    subjectInput.value.trim().length > 0,
    "Please enter a subject."
  ) && isValid;

  isValid = validateField(
    taskNameInput,
    "task-name-error",
    taskNameInput.value.trim().length > 0,
    "Please enter a task name."
  ) && isValid;

  isValid = validateField(
    dueDateInput,
    "due-date-error",
    dueDateInput.value.trim().length > 0,
    "Please choose a due date."
  ) && isValid;

  return isValid;
}

/**
 * Small reusable helper that shows/clears an error message for one
 * field and toggles the `.has-error` styling class on its wrapper.
 * Returns true if the condition passed (field is valid).
 */
function validateField(inputEl, errorId, condition, errorMessage) {
  const errorEl = document.getElementById(errorId);
  const wrapperEl = inputEl.closest(".form-field");

  if (condition) {
    errorEl.textContent = "";
    wrapperEl.classList.remove("has-error");
    return true;
  } else {
    errorEl.textContent = errorMessage;
    wrapperEl.classList.add("has-error");
    return false;
  }
}

/**
 * Handles the form's "submit" event: validates, builds a new task
 * object, adds it to state, saves, re-renders, and resets the form.
 */
function handleAddTask(event) {
  event.preventDefault(); // stop the browser from reloading the page

  if (!validateForm()) {
    return; // stop here — error messages are already showing
  }

  const newTask = {
    id: generateTaskId(),
    subject: subjectInput.value.trim(),
    taskName: taskNameInput.value.trim(),
    dueDate: dueDateInput.value,
    priority: prioritySelect.value,
    completed: false,
  };

  tasks.push(newTask);
  saveTasksToStorage();
  renderTasks();
  updateStats();

  taskForm.reset();
  prioritySelect.value = "Medium"; // restore the sensible default
  subjectInput.focus(); // ready for the next task right away
}

/**
 * Generates a reasonably unique ID for a new task by combining the
 * current timestamp with a random string. Good enough for a
 * client-only app with no backend.
 */
function generateTaskId() {
  return `task-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/* ---------- 7. TASK ACTIONS (complete / delete) ---------- */

/**
 * Flips a task's completed state on/off, then saves and re-renders.
 */
function toggleTaskCompleted(taskId) {
  const task = tasks.find((t) => t.id === taskId);
  if (!task) return;

  task.completed = !task.completed;
  saveTasksToStorage();
  renderTasks();
  updateStats();
}

/**
 * Removes a task from state entirely, then saves and re-renders.
 */
function deleteTask(taskId) {
  tasks = tasks.filter((t) => t.id !== taskId);
  saveTasksToStorage();
  renderTasks();
  updateStats();
}

/**
 * Uses "event delegation": instead of attaching a click listener to
 * every single task card (which would need to be redone every render),
 * we attach ONE listener to the parent container and check which
 * button was actually clicked.
 */
function handleTaskListClick(event) {
  const clickedButton = event.target.closest("button[data-action]");
  if (!clickedButton) return; // click was somewhere else in the card

  const card = clickedButton.closest(".task-card");
  const taskId = card.dataset.id;
  const action = clickedButton.dataset.action;

  if (action === "toggle") {
    toggleTaskCompleted(taskId);
  } else if (action === "delete") {
    deleteTask(taskId);
  }
}

/* ---------- 8. FILTERING & SEARCHING ---------- */

function handleFilterClick(event) {
  const clickedButton = event.target.closest(".filter-btn");
  if (!clickedButton) return;

  // Update which button looks "active"
  filterButtons.forEach((btn) => btn.classList.remove("is-active"));
  clickedButton.classList.add("is-active");

  currentFilter = clickedButton.dataset.filter;
  renderTasks();
}

function handleSearchInput(event) {
  currentSearchTerm = event.target.value;
  renderTasks();
}

/* ---------- HELPER / UTILITY FUNCTIONS ---------- */

/**
 * Maps a priority level to its CSS color variable, used to color
 * each card's left border and its priority badge.
 */
function getPriorityColor(priority) {
  const colorMap = {
    High: "var(--color-high)",
    Medium: "var(--color-medium)",
    Low: "var(--color-low)",
  };
  return colorMap[priority] || "var(--color-primary)";
}

/**
 * A task is "overdue" if its due date is before today AND it hasn't
 * been completed yet.
 */
function isTaskOverdue(task) {
  if (task.completed) return false;

  const today = new Date();
  today.setHours(0, 0, 0, 0); // ignore time-of-day for a fair comparison

  const dueDate = new Date(task.dueDate);
  return dueDate < today;
}

/**
 * Converts a "YYYY-MM-DD" date string into a friendlier display format,
 * e.g. "Jul 12, 2026".
 */
function formatDateForDisplay(dateString) {
  const date = new Date(dateString);
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

/**
 * Escapes HTML special characters in user-entered text before we
 * insert it into innerHTML. This prevents a task named something like
 * "<script>" from being interpreted as real HTML.
 */
function escapeHTML(text) {
  const div = document.createElement("div");
  div.textContent = text;
  return div.innerHTML;
}

/* ---------- 9. EVENT LISTENERS ---------- */

taskForm.addEventListener("submit", handleAddTask);
taskListEl.addEventListener("click", handleTaskListClick);
searchInput.addEventListener("input", handleSearchInput);

filterButtons.forEach((button) => {
  button.addEventListener("click", handleFilterClick);
});

/* ---------- 10. APP INITIALIZATION ---------- */

/**
 * Runs once when the page loads: pulls any saved tasks out of Local
 * Storage and draws the initial UI.
 */
function initApp() {
  tasks = loadTasksFromStorage();
  renderTasks();
  updateStats();
}

initApp();