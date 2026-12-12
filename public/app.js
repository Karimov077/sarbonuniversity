const sections = {
  schedules: { title: "Dars jadvali", fields: [["date", "Sana", "date"], ["time", "Vaqt", "time"], ["subject", "Fan"], ["room", "Xona"], ["group", "Guruh"], ["teacher", "O‘qituvchi"]] },
  attendance: { title: "Davomat", fields: [["studentId", "Talaba login"], ["date", "Sana", "date"], ["subject", "Fan"], ["status", "Holat"]] },
  grades: { title: "Baholar", fields: [["studentId", "Talaba login"], ["subject", "Fan"], ["score", "Baho"]] },
  payments: { title: "Kontrakt to‘lovlari", fields: [["studentId", "Talaba login"], ["amount", "Summa"], ["status", "Holat"], ["note", "Izoh"]] },
};

const loginView = document.querySelector("#login-view");
const loginForm = document.querySelector("#login-form");
const dashboard = document.querySelector("#dashboard");
const adminPanel = document.querySelector("#admin-panel");
const recordForm = document.querySelector("#record-form");
const recordsView = document.querySelector("#records");
const tabsView = document.querySelector("#tabs");
const loginError = document.querySelector("#login-error");
const logoutButton = document.querySelector("#logout");
let currentUser = null;
let currentSection = "schedules";

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character]);
}

async function request(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: { "content-type": "application/json", ...options.headers },
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "So‘rovni bajarib bo‘lmadi.");
  return result;
}

function renderTabs() {
  tabsView.innerHTML = Object.entries(sections).map(([key, section]) =>
    `<button class="tab ${key === currentSection ? "active" : ""}" type="button" data-section="${key}">${section.title}</button>`,
  ).join("");
  tabsView.querySelectorAll("[data-section]").forEach((button) => {
    button.addEventListener("click", () => selectSection(button.dataset.section));
  });
}

function renderForm() {
  const section = sections[currentSection];
  document.querySelector("#form-title").textContent = `${section.title} — yangi yozuv`;
  recordForm.innerHTML = section.fields.map(([name, label, type]) =>
    `<div><label for="field-${name}">${label}</label><input id="field-${name}" name="${name}" ${type ? `type="${type}"` : ""} required></div>`,
  ).join("") + '<button class="button button-primary" type="submit">Saqlash</button>';
}

function renderRecords(records) {
  const section = sections[currentSection];
  document.querySelector("#section-title").textContent = section.title;
  if (!records.length) {
    recordsView.innerHTML = '<div class="empty">Bu bo‘limda hozircha ma’lumot yo‘q.</div>';
    return;
  }
  recordsView.innerHTML = records.map((record) => {
    const fields = Object.entries(record).filter(([key]) => key !== "id" && key !== "createdAt");
    const values = fields.map(([key, value]) =>
      `<div class="record-field"><small>${escapeHtml(keyLabel(key))}</small><span>${escapeHtml(value)}</span></div>`,
    ).join("");
    const remove = currentUser.role === "admin"
      ? `<button class="record-delete" type="button" data-delete="${escapeHtml(record.id)}">O‘chirish</button>`
      : "";
    return `<article class="record">${values}${remove}</article>`;
  }).join("");
  recordsView.querySelectorAll("[data-delete]").forEach((button) => {
    button.addEventListener("click", async () => {
      if (!window.confirm("Ushbu yozuvni o‘chirmoqchimisiz?")) return;
      try {
        await request(`/api/data/${currentSection}?id=${encodeURIComponent(button.dataset.delete)}`, { method: "DELETE" });
        await loadRecords();
      } catch (error) {
        window.alert(error.message);
      }
    });
  });
}

function keyLabel(key) {
  const labels = {
    studentId: "Talaba", date: "Sana", time: "Vaqt", subject: "Fan",
    room: "Xona", group: "Guruh", teacher: "O‘qituvchi", status: "Holat",
    score: "Baho", amount: "Summa", note: "Izoh",
  };
  return labels[key] || key;
}

async function loadRecords() {
  recordsView.innerHTML = '<p class="loading">Ma’lumotlar yuklanmoqda…</p>';
  const { records } = await request(`/api/data/${currentSection}`);
  renderRecords(records);
}

async function selectSection(section) {
  if (!sections[section]) return;
  currentSection = section;
  renderTabs();
  if (currentUser.role === "admin") renderForm();
  try {
    await loadRecords();
  } catch (error) {
    recordsView.innerHTML = `<div class="empty">${escapeHtml(error.message)}</div>`;
  }

  async function loadStudents() {
    const list = document.querySelector("#student-list");
    try {
      const { students } = await request("/api/auth/users");
      document.querySelector("#student-count").textContent = String(students.length);
      list.innerHTML = students.length
        ? students.map((student) => `
          <div class="student-row">
            <div><strong>${escapeHtml(student.username)}</strong><small>${escapeHtml(student.telegramId || "Telegram bog‘lanmagan")}</small></div>
            <button class="record-delete" type="button" data-student="${escapeHtml(student.username)}">O‘chirish</button>
          </div>
        `).join("")
        : '<div class="empty">Talaba akkaunti yo‘q.</div>';
      list.querySelectorAll("[data-student]").forEach((button) => {
        button.addEventListener("click", async () => {
          if (!window.confirm(`${button.dataset.student} akkauntini o‘chirmoqchimisiz?`)) return;
          await request(`/api/auth/users?username=${encodeURIComponent(button.dataset.student)}`, { method: "DELETE" });
          await loadStudents();
        });
      });
    } catch (error) {
      list.innerHTML = `<div class="empty">${escapeHtml(error.message)}</div>`;
    }
  }
}

function showDashboard(user) {
  currentUser = user;
  loginView.classList.add("hidden");
  dashboard.classList.remove("hidden");
  logoutButton.classList.remove("hidden");
  document.querySelector("#greeting").textContent = `Xush kelibsiz, ${user.username}`;
  document.querySelector("#role-badge").textContent = user.role === "admin" ? "Administrator" : "Talaba";
  adminPanel.classList.toggle("hidden", user.role !== "admin");
  renderTabs();
  if (user.role === "admin") {
    renderForm();
    loadStudents();
  }
  selectSection(currentSection);
}

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  loginError.textContent = "";
  const formData = new FormData(loginForm);
  try {
    const result = await request("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({
        username: formData.get("username"),
        password: formData.get("password"),
        role: formData.get("role"),
      }),
    });
    loginForm.reset();
    showDashboard(result.user);
  } catch (error) {
    loginError.textContent = error.message;
  }
});

recordForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const fields = Object.fromEntries(new FormData(recordForm).entries());
  const button = recordForm.querySelector("button");
  button.disabled = true;
  try {
    await request(`/api/data/${currentSection}`, { method: "POST", body: JSON.stringify(fields) });
    recordForm.reset();
    await loadRecords();
  } catch (error) {
    window.alert(error.message);
  } finally {
    button.disabled = false;
  }
});

document.querySelector("#student-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = event.currentTarget.querySelector("button");
  const fields = Object.fromEntries(new FormData(event.currentTarget).entries());
  button.disabled = true;
  try {
    await request("/api/auth/users", { method: "POST", body: JSON.stringify(fields) });
    event.currentTarget.reset();
    await loadStudents();
  } catch (error) {
    window.alert(error.message);
  } finally {
    button.disabled = false;
  }
});

logoutButton.addEventListener("click", async () => {
  await request("/api/auth/logout", { method: "POST" });
  currentUser = null;
  dashboard.classList.add("hidden");
  logoutButton.classList.add("hidden");
  loginView.classList.remove("hidden");
});

document.querySelector("#refresh").addEventListener("click", () => loadRecords().catch((error) => {
  recordsView.innerHTML = `<div class="empty">${escapeHtml(error.message)}</div>`;
}));

request("/api/auth/me").then(({ user }) => showDashboard(user)).catch(() => {});
