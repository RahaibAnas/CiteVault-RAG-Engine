/**
 * CiteVault — Frontend aligned with backend test flow & endpoints:
 * - /api/accounts/register/, /login/, /logout/, /profile/
 * - /api/projects/ & /api/projects/{id}/ (GET, PATCH, DELETE)
 * - /api/projects/{id}/documents/ & /{doc_id}/ + Celery status polling (COMPLETED / FAILED)
 * - /api/projects/{id}/chat/ & /api/projects/{id}/chat/history/
 */

// =========================================================
// APPLICATION STATE & TIMING CONFIG (matches test script)
// =========================================================
const POLL_INTERVAL_MS = 5000;
const PROCESSING_TIMEOUT_MS = 180000;

const state = {
  baseUrl: localStorage.getItem("citevault_base_url") || "http://127.0.0.1:8000",
  token: localStorage.getItem("citevault_token") || null,
  user: null,
  projects: [],
  activeProject: null,
  documents: [],
  selectedFiles: [],
  logCount: 0,
  pollTimer: null,
  pollStartTime: null,
};

// =========================================================
// DOM ELEMENTS
// =========================================================
const els = {
  baseUrlInput: document.getElementById("base-url-input"),
  apiStatusDot: document.getElementById("api-status-dot"),
  navUsername: document.getElementById("nav-username"),
  userAvatarInitial: document.getElementById("user-avatar-initial"),
  btnViewProfile: document.getElementById("btn-view-profile"),
  btnLogout: document.getElementById("btn-logout"),

  // Views
  authView: document.getElementById("auth-view"),
  appView: document.getElementById("app-view"),
  authTabs: document.querySelectorAll(".auth-tab"),
  loginForm: document.getElementById("login-form"),
  registerForm: document.getElementById("register-form"),

  // Projects Sidebar
  projectsList: document.getElementById("projects-list"),
  btnRefreshProjects: document.getElementById("btn-refresh-projects"),
  btnNewProject: document.getElementById("btn-new-project"),
  btnEmptyNewProject: document.getElementById("btn-empty-new-project"),

  // Active Project Workspace
  noProjectSelected: document.getElementById("no-project-selected"),
  projectWorkspace: document.getElementById("project-workspace"),
  headerProjectInfo: document.getElementById("header-project-info"),
  activeProjectName: document.getElementById("active-project-name"),
  activeProjectId: document.getElementById("active-project-id"),
  activeProjectDesc: document.getElementById("active-project-desc"),
  welcomeProjectTitle: document.getElementById("welcome-project-title"),
  btnReloadProject: document.getElementById("btn-reload-project"),
  btnEditProject: document.getElementById("btn-edit-project"),
  btnDeleteProject: document.getElementById("btn-delete-project"),

  // Knowledge Drawer & Documents
  knowledgeDrawer: document.getElementById("knowledge-drawer"),
  btnToggleKnowledge: document.getElementById("btn-toggle-knowledge"),
  docCountBadge: document.getElementById("doc-count-badge"),
  processingStatusLabel: document.getElementById("processing-status-label"),
  uploadForm: document.getElementById("upload-form"),
  fileInput: document.getElementById("file-input"),
  btnAttachTrigger: document.getElementById("btn-attach-trigger"),
  dropzone: document.getElementById("dropzone"),
  selectedFilesPreview: document.getElementById("selected-files-preview"),
  btnUploadSubmit: document.getElementById("btn-upload-submit"),
  btnRefreshDocs: document.getElementById("btn-refresh-docs"),
  documentsList: document.getElementById("documents-list"),

  // Chat
  chatMessages: document.getElementById("chat-messages"),
  chatForm: document.getElementById("chat-form"),
  chatInput: document.getElementById("chat-input"),
  chatPayloadKey: document.getElementById("chat-payload-key"),
  btnSyncHistory: document.getElementById("btn-sync-history"),
  btnClearChat: document.getElementById("btn-clear-chat"),

  // Project Modal
  projectModal: document.getElementById("project-modal"),
  projectModalTitle: document.getElementById("project-modal-title"),
  projectForm: document.getElementById("project-form"),
  projectFormMode: document.getElementById("project-form-mode"),
  projectNameInput: document.getElementById("project-name-input"),
  projectDescInput: document.getElementById("project-desc-input"),
  btnCloseProjectModal: document.getElementById("btn-close-project-modal"),
  btnCancelProjectModal: document.getElementById("btn-cancel-project-modal"),

  // Profile Modal
  profileModal: document.getElementById("profile-modal"),
  profileContent: document.getElementById("profile-content"),
  btnCloseProfileModal: document.getElementById("btn-close-profile-modal"),
  btnOkProfileModal: document.getElementById("btn-ok-profile-modal"),
  btnRefreshProfile: document.getElementById("btn-refresh-profile"),

  // Console & Toasts
  apiConsole: document.getElementById("api-console"),
  consoleLogs: document.getElementById("console-logs"),
  logCountBadge: document.getElementById("log-count"),
  btnToggleConsole: document.getElementById("btn-toggle-console"),
  btnClearConsole: document.getElementById("btn-clear-console"),
  btnCloseConsole: document.getElementById("btn-close-console"),
  toastContainer: document.getElementById("toast-container"),
};

// =========================================================
// CORE UTILITIES & API CLIENT
// =========================================================

function getBaseUrl() {
  return els.baseUrlInput.value.trim().replace(/\/+$/, "");
}

function showToast(message, type = "info") {
  const toast = document.createElement("div");
  toast.className = `toast ${type}`;
  toast.textContent = message;
  els.toastContainer.appendChild(toast);
  setTimeout(() => toast.remove(), 3500);
}

function logApiCall(title, method, url, status, responseData) {
  state.logCount++;
  els.logCountBadge.textContent = state.logCount;

  const entry = document.createElement("div");
  const isError = status >= 400 || status === "NETWORK_ERR";
  entry.className = `log-entry ${isError ? "error" : ""}`;

  const time = new Date().toLocaleTimeString();
  const formattedJson =
    typeof responseData === "object"
      ? JSON.stringify(responseData, null, 2)
      : String(responseData);

  entry.innerHTML = `
    <div><strong>[${time}] ${title}</strong> — <code>${method} ${url}</code> ➔ <strong>HTTP ${status}</strong></div>
    <pre style="margin-top:4px; color:#9b9ca6; overflow-x:auto;">${escapeHtml(formattedJson)}</pre>
  `;
  els.consoleLogs.prepend(entry);
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function unwrapData(payload) {
  if (payload && typeof payload === "object" && "data" in payload) {
    return payload.data;
  }
  return payload;
}

async function apiRequest(endpoint, { method = "GET", body = null, isFormData = false, title = endpoint } = {}) {
  const url = `${getBaseUrl()}${endpoint}`;
  const headers = {};

  if (state.token) {
    headers["Authorization"] = `Bearer ${state.token}`;
  }

  if (!isFormData && body !== null) {
    headers["Content-Type"] = "application/json";
  }

  try {
    const response = await fetch(url, {
      method,
      headers,
      body: isFormData ? body : body !== null ? JSON.stringify(body) : null,
    });

    let data = null;
    const contentType = response.headers.get("content-type") || "";
    if (contentType.includes("application/json")) {
      data = await response.json();
    } else {
      const text = await response.text();
      try {
        data = JSON.parse(text);
      } catch {
        data = text;
      }
    }

    logApiCall(title, method, endpoint, response.status, data);
    els.apiStatusDot.classList.add("online");

    if (!response.ok) {
      const errMsg =
        (data && (data.detail || data.message || data.error || JSON.stringify(data))) ||
        `HTTP ${response.status}`;
      throw new Error(errMsg);
    }

    return { status: response.status, raw: data, data: unwrapData(data) };
  } catch (error) {
    if (error.name === "TypeError") {
      els.apiStatusDot.classList.remove("online");
      logApiCall(title, method, endpoint, "NETWORK_ERR", error.message);
    }
    throw error;
  }
}

function stopDocumentPolling() {
  if (state.pollTimer) {
    clearTimeout(state.pollTimer);
    state.pollTimer = null;
  }
  state.pollStartTime = null;
}

// =========================================================
// 1. AUTHENTICATION ENDPOINTS
// =========================================================

async function registerUser(email, username, password) {
  return await apiRequest("/api/accounts/register/", {
    method: "POST",
    title: "REGISTER",
    body: { email, username, password },
  });
}

async function loginUser(email, password) {
  const res = await apiRequest("/api/accounts/login/", {
    method: "POST",
    title: "LOGIN",
    body: { email, password },
  });

  const raw = res.raw || {};
  const unwrapped = res.data || {};
  const token =
    raw["access token"] ||
    raw.access_token ||
    raw.access ||
    raw.token ||
    unwrapped["access token"] ||
    unwrapped.access_token ||
    unwrapped.access;

  if (!token) {
    throw new Error("Access token not found in login response.");
  }

  setSessionToken(token);
  return token;
}

async function logoutUser() {
  stopDocumentPolling();
  try {
    await apiRequest("/api/accounts/logout/", {
      method: "POST",
      title: "LOGOUT",
    });
  } catch (err) {
    console.warn("Logout notice:", err);
  } finally {
    clearSession();
    showToast("Signed out", "info");
  }
}

async function fetchProfile() {
  const res = await apiRequest("/api/accounts/profile/", {
    method: "GET",
    title: "GET PROFILE",
  });
  state.user = res.data;

  const displayName = (state.user && (state.user.username || state.user.email)) || "User";
  els.navUsername.textContent = displayName;
  els.userAvatarInitial.textContent = displayName.charAt(0).toUpperCase();
  els.profileContent.textContent = JSON.stringify(res.raw, null, 2);
  return res.data;
}

function setSessionToken(token) {
  state.token = token;
  localStorage.setItem("citevault_token", token);
}

function clearSession() {
  state.token = null;
  state.user = null;
  state.projects = [];
  state.activeProject = null;
  state.documents = [];
  localStorage.removeItem("citevault_token");
  renderAppMode();
}

// =========================================================
// 2. PROJECT ENDPOINTS
// =========================================================

async function loadProjects() {
  try {
    const res = await apiRequest("/api/projects/", {
      method: "GET",
      title: "LIST PROJECTS",
    });
    state.projects = Array.isArray(res.data)
      ? res.data
      : Array.isArray(res.raw?.results)
      ? res.raw.results
      : [];
    renderProjectsList();
  } catch (err) {
    showToast(`Failed to load projects: ${err.message}`, "error");
  }
}

async function createProject(name, description) {
  const res = await apiRequest("/api/projects/", {
    method: "POST",
    title: "CREATE PROJECT",
    body: { name, description },
  });
  showToast("Project created", "success");
  await loadProjects();

  const createdId = res.data?.id || res.raw?.id;
  if (createdId) {
    await selectProject(createdId);
  }
}

async function selectProject(projectId) {
  stopDocumentPolling();
  try {
    const res = await apiRequest(`/api/projects/${projectId}/`, {
      method: "GET",
      title: "GET PROJECT",
    });
    state.activeProject = res.data;
    renderActiveProjectHeader();
    renderProjectsList();
    await Promise.all([
      loadDocuments(projectId, { allowPolling: true }),
      loadChatHistory(projectId),
    ]);
  } catch (err) {
    showToast(`Error loading project: ${err.message}`, "error");
  }
}

async function updateProject(projectId, name, description) {
  const res = await apiRequest(`/api/projects/${projectId}/`, {
    method: "PATCH",
    title: "UPDATE PROJECT",
    body: { name, description },
  });
  state.activeProject = res.data || { ...state.activeProject, name, description };
  showToast("Project updated", "success");
  renderActiveProjectHeader();
  await loadProjects();
}

async function deleteProject(projectId) {
  if (!confirm("Delete this project and all its indexed documents?")) return;

  stopDocumentPolling();
  try {
    await apiRequest(`/api/projects/${projectId}/`, {
      method: "DELETE",
      title: "DELETE PROJECT",
    });
    showToast("Project deleted", "success");
    state.activeProject = null;
    state.documents = [];
    renderActiveProjectHeader();
    await loadProjects();
  } catch (err) {
    showToast(`Failed to delete project: ${err.message}`, "error");
  }
}

// =========================================================
// 3. DOCUMENT ENDPOINTS & CELERY POLLING
// =========================================================

async function loadDocuments(projectId, { allowPolling = false } = {}) {
  try {
    const res = await apiRequest(`/api/projects/${projectId}/documents/`, {
      method: "GET",
      title: "LIST DOCUMENTS",
    });
    state.documents = Array.isArray(res.data) ? res.data : [];
    renderDocumentsList();

    if (allowPolling) {
      managePollingState(projectId, state.documents);
    }
  } catch (err) {
    showToast(`Failed to load documents: ${err.message}`, "error");
  }
}

function managePollingState(projectId, documents) {
  if (!documents || documents.length === 0) {
    stopDocumentPolling();
    els.processingStatusLabel.textContent = "Indexed files for RAG";
    return;
  }

  const statuses = documents.map((d) => String(d.status || "").toUpperCase());
  const allCompleted = statuses.every((s) => s === "COMPLETED");
  const anyFailed = statuses.some((s) => s === "FAILED");

  if (allCompleted || anyFailed) {
    stopDocumentPolling();
    if (anyFailed) {
      els.processingStatusLabel.textContent = "Some files failed processing";
      showToast("One or more documents failed Celery processing.", "error");
    } else {
      els.processingStatusLabel.textContent = "All files ready (COMPLETED)";
    }
    return;
  }

  // Still processing (e.g., PENDING / PROCESSING)
  els.processingStatusLabel.textContent = "Processing files in background...";
  if (!state.pollStartTime) {
    state.pollStartTime = Date.now();
  }

  if (Date.now() - state.pollStartTime >= PROCESSING_TIMEOUT_MS) {
    stopDocumentPolling();
    els.processingStatusLabel.textContent = "Processing timed out — click refresh";
    showToast("Document processing timed out.", "error");
    return;
  }

  if (state.pollTimer) {
    clearTimeout(state.pollTimer);
  }

  state.pollTimer = setTimeout(() => {
    if (state.activeProject && String(state.activeProject.id) === String(projectId)) {
      loadDocuments(projectId, { allowPolling: true });
    }
  }, POLL_INTERVAL_MS);
}

async function uploadDocuments(projectId, files) {
  if (!files || files.length === 0) return;

  const formData = new FormData();
  for (const file of files) {
    formData.append("files", file, file.name);
  }

  try {
    els.btnUploadSubmit.disabled = true;
    els.btnUploadSubmit.textContent = "Uploading...";

    await apiRequest(`/api/projects/${projectId}/documents/`, {
      method: "POST",
      title: "UPLOAD DOCUMENTS",
      body: formData,
      isFormData: true,
    });

    showToast(`Uploaded ${files.length} file(s). Waiting for processing...`, "success");
    state.selectedFiles = [];
    els.fileInput.value = "";
    renderSelectedFilesPreview();

    state.pollStartTime = Date.now();
    await loadDocuments(projectId, { allowPolling: true });
  } catch (err) {
    showToast(`Upload failed: ${err.message}`, "error");
  } finally {
    els.btnUploadSubmit.disabled = false;
    els.btnUploadSubmit.textContent = "Upload to Knowledge Base";
  }
}

async function deleteDocument(projectId, documentId) {
  try {
    await apiRequest(`/api/projects/${projectId}/documents/${documentId}/`, {
      method: "DELETE",
      title: "DELETE DOCUMENT",
    });
    showToast("File deleted", "success");
    await loadDocuments(projectId, { allowPolling: true });
  } catch (err) {
    showToast(`Could not delete file: ${err.message}`, "error");
  }
}

// =========================================================
// 4. CHAT & HISTORY ENDPOINTS
// =========================================================

async function loadChatHistory(projectId) {
  try {
    const res = await apiRequest(`/api/projects/${projectId}/chat/history/`, {
      method: "GET",
      title: "GET CHAT HISTORY",
    });
    const history = Array.isArray(res.data)
      ? res.data
      : Array.isArray(res.raw?.results)
      ? res.raw.results
      : [];

    resetChatArea();

    if (history.length > 0) {
      const welcome = els.chatMessages.querySelector(".chat-welcome");
      if (welcome) welcome.remove();

      history.forEach((msg) => {
        const role = (msg.role || "").toLowerCase() === "user" ? "user" : "bot";
        const content = msg.content ?? msg.message ?? msg.answer ?? "";
        const sources = msg.sources || msg.citations || null;
        appendChatMessage(role, content, sources);
      });
    }
  } catch (err) {
    console.warn("Could not load chat history:", err.message);
    resetChatArea();
  }
}

async function askQuestion(projectId, questionText) {
  appendChatMessage("user", questionText);
  const typingRow = appendTypingIndicator();

  const selectedKey = els.chatPayloadKey.value;
  let payload = {};
  if (selectedKey === "all") {
    payload = {
      question: questionText,
      query: questionText,
      message: questionText,
      prompt: questionText,
    };
  } else {
    payload[selectedKey] = questionText;
  }

  try {
    const res = await apiRequest(`/api/projects/${projectId}/chat/`, {
      method: "POST",
      title: "SEND CHAT MESSAGE",
      body: payload,
    });

    typingRow.remove();

    const d = res.data || res.raw || {};
    const answerText =
      typeof d === "string"
        ? d
        : d.answer ||
          d.response ||
          d.result ||
          d.message ||
          d.output ||
          d.content ||
          JSON.stringify(d, null, 2);

    const sources = d.sources || d.citations || d.references || d.chunks || null;
    appendChatMessage("bot", answerText, sources);
  } catch (err) {
    typingRow.remove();
    appendChatMessage("bot", `**Error:** ${err.message}`);
  }
}

// =========================================================
// UI RENDERING FUNCTIONS
// =========================================================

function renderAppMode() {
  if (state.token) {
    els.authView.classList.add("hidden");
    els.appView.classList.remove("hidden");
    fetchProfile().catch(() => {});
    loadProjects();
  } else {
    els.authView.classList.remove("hidden");
    els.appView.classList.add("hidden");
  }
}

function renderProjectsList() {
  els.projectsList.innerHTML = "";

  if (state.projects.length === 0) {
    els.projectsList.innerHTML = `<div class="muted small" style="padding:14px 12px;">No projects yet</div>`;
    return;
  }

  state.projects.forEach((proj) => {
    const item = document.createElement("div");
    const isActive = state.activeProject && String(state.activeProject.id) === String(proj.id);
    item.className = `project-item ${isActive ? "active" : ""}`;

    item.innerHTML = `
      <svg class="project-item-icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path>
      </svg>
      <span class="project-item-title">${escapeHtml(proj.name || "Untitled")}</span>
    `;

    item.addEventListener("click", () => selectProject(proj.id));
    els.projectsList.appendChild(item);
  });
}

function renderActiveProjectHeader() {
  if (!state.activeProject) {
    els.noProjectSelected.classList.remove("hidden");
    els.projectWorkspace.classList.add("hidden");
    els.headerProjectInfo.classList.add("hidden");
    els.btnToggleKnowledge.classList.add("hidden");
    return;
  }

  els.noProjectSelected.classList.add("hidden");
  els.projectWorkspace.classList.remove("hidden");
  els.headerProjectInfo.classList.remove("hidden");
  els.btnToggleKnowledge.classList.remove("hidden");

  const shortId = String(state.activeProject.id).slice(0, 8);
  els.activeProjectName.textContent = state.activeProject.name || "Untitled Project";
  els.activeProjectId.textContent = shortId;
  els.activeProjectId.dataset.fullId = state.activeProject.id;
  els.welcomeProjectTitle.textContent = state.activeProject.name || "Ready to analyze your files";
  els.activeProjectDesc.textContent =
    state.activeProject.description || "Ask a question grounded in your uploaded documents.";
}

function renderSelectedFilesPreview() {
  if (state.selectedFiles.length === 0) {
    els.uploadForm.classList.add("hidden");
    els.selectedFilesPreview.innerHTML = "";
    return;
  }

  els.uploadForm.classList.remove("hidden");
  els.selectedFilesPreview.innerHTML = state.selectedFiles
    .map((f) => `<span class="pending-file-tag">📄 ${escapeHtml(f.name)}</span>`)
    .join("");
}

function renderDocumentsList() {
  els.documentsList.innerHTML = "";
  els.docCountBadge.textContent = state.documents.length;

  if (state.documents.length === 0) {
    els.documentsList.innerHTML = `<div class="muted small" style="text-align:center; padding:24px 12px;">No documents uploaded yet.</div>`;
    return;
  }

  state.documents.forEach((doc) => {
    const card = document.createElement("div");
    card.className = "doc-card";

    const filename = doc.original_filename || doc.filename || doc.name || `Document #${doc.id}`;
    const rawStatus = String(doc.status || "PENDING").toUpperCase();
    const isCompleted = rawStatus === "COMPLETED";

    card.innerHTML = `
      <div class="doc-info">
        <div class="doc-name" title="${escapeHtml(filename)}">${escapeHtml(filename)}</div>
        <div class="doc-status-row">
          <span class="status-pill ${isCompleted ? "ready" : ""}">${escapeHtml(rawStatus)}</span>
        </div>
      </div>
      <button class="icon-btn-subtle danger" title="Delete file">✕</button>
    `;

    card.querySelector("button").addEventListener("click", () => {
      deleteDocument(state.activeProject.id, doc.id);
    });

    els.documentsList.appendChild(card);
  });
}

function resetChatArea() {
  els.chatMessages.innerHTML = `
    <div class="chat-welcome" id="chat-welcome">
      <div class="welcome-orb">✦</div>
      <h3>${escapeHtml(state.activeProject?.name || "Ready to analyze your files")}</h3>
      <p class="muted">${escapeHtml(state.activeProject?.description || "Ask a question grounded in your uploaded documents.")}</p>
      <div class="suggestion-chips">
        <button type="button" class="chip-btn" data-prompt="What are these documents about?">What are these documents about?</button>
        <button type="button" class="chip-btn" data-prompt="Explain the main points in more detail.">Explain main points</button>
        <button type="button" class="chip-btn" data-prompt="Can you summarize what you just explained?">Summarize explanation</button>
      </div>
    </div>
  `;
  bindSuggestionChips();
}

function appendTypingIndicator() {
  const welcome = els.chatMessages.querySelector(".chat-welcome");
  if (welcome) welcome.remove();

  const row = document.createElement("div");
  row.className = "msg-row bot";
  row.innerHTML = `
    <div class="bot-avatar">✦</div>
    <div class="bot-content">
      <div class="typing-dots"><span></span><span></span><span></span></div>
    </div>
  `;
  els.chatMessages.appendChild(row);
  els.chatMessages.scrollTop = els.chatMessages.scrollHeight;
  return row;
}

function appendChatMessage(role, text, sources = null) {
  const welcome = els.chatMessages.querySelector(".chat-welcome");
  if (welcome) welcome.remove();

  const row = document.createElement("div");
  row.className = `msg-row ${role}`;

  if (role === "user") {
    row.innerHTML = `<div class="user-bubble">${escapeHtml(text).replace(/\n/g, "<br>")}</div>`;
  } else {
    const renderedBody =
      typeof marked !== "undefined"
        ? marked.parse(String(text))
        : escapeHtml(text).replace(/\n/g, "<br>");

    let citationsHtml = "";
    if (sources && Array.isArray(sources) && sources.length > 0) {
      const pills = sources
        .map((s) => {
          const label =
            typeof s === "object"
              ? s.filename || s.original_filename || s.source || s.title || `Chunk #${s.id || ""}`
              : String(s);
          return `<span class="citation-pill">📄 ${escapeHtml(label)}</span>`;
        })
        .join("");
      citationsHtml = `<div class="citations-bar">${pills}</div>`;
    }

    row.innerHTML = `
      <div class="bot-avatar">✦</div>
      <div class="bot-content">
        ${renderedBody}
        ${citationsHtml}
      </div>
    `;
  }

  els.chatMessages.appendChild(row);
  els.chatMessages.scrollTop = els.chatMessages.scrollHeight;
}

function bindSuggestionChips() {
  els.chatMessages.querySelectorAll(".chip-btn").forEach((chip) => {
    chip.addEventListener("click", () => {
      if (!state.activeProject) return;
      els.chatInput.value = chip.dataset.prompt;
      els.chatForm.dispatchEvent(new Event("submit"));
    });
  });
}

// =========================================================
// EVENT LISTENERS
// =========================================================

els.baseUrlInput.value = state.baseUrl;
els.baseUrlInput.addEventListener("change", () => {
  state.baseUrl = getBaseUrl();
  localStorage.setItem("citevault_base_url", state.baseUrl);
  showToast(`API URL set to ${state.baseUrl}`);
});

els.activeProjectId.addEventListener("click", () => {
  const fullId = els.activeProjectId.dataset.fullId;
  if (fullId) {
    navigator.clipboard?.writeText(fullId);
    showToast("Copied full Project ID", "info");
  }
});

els.btnToggleKnowledge.addEventListener("click", () => {
  els.knowledgeDrawer.classList.toggle("collapsed");
  els.btnToggleKnowledge.classList.toggle("active");
});

els.authTabs.forEach((tab) => {
  tab.addEventListener("click", () => {
    els.authTabs.forEach((t) => t.classList.remove("active"));
    tab.classList.add("active");

    if (tab.dataset.tab === "login") {
      els.loginForm.classList.remove("hidden");
      els.registerForm.classList.add("hidden");
    } else {
      els.loginForm.classList.add("hidden");
      els.registerForm.classList.remove("hidden");
    }
  });
});

els.loginForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const email = document.getElementById("login-email").value.trim();
  const password = document.getElementById("login-password").value;

  try {
    await loginUser(email, password);
    showToast("Welcome back", "success");
    renderAppMode();
  } catch (err) {
    showToast(`Sign in failed: ${err.message}`, "error");
  }
});

els.registerForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const email = document.getElementById("reg-email").value.trim();
  const username = document.getElementById("reg-username").value.trim();
  const password = document.getElementById("reg-password").value;

  try {
    await registerUser(email, username, password);
    showToast("Account created", "success");
    await loginUser(email, password);
    renderAppMode();
  } catch (err) {
    showToast(`Registration error: ${err.message}`, "error");
  }
});

els.btnLogout.addEventListener("click", logoutUser);

// Profile Modal
els.btnViewProfile.addEventListener("click", async () => {
  els.profileModal.classList.remove("hidden");
  await fetchProfile();
});
els.btnRefreshProfile.addEventListener("click", fetchProfile);
els.btnCloseProfileModal.addEventListener("click", () => els.profileModal.classList.add("hidden"));
els.btnOkProfileModal.addEventListener("click", () => els.profileModal.classList.add("hidden"));

// Project Modal
function openProjectModal(mode = "create") {
  els.projectFormMode.value = mode;
  if (mode === "edit" && state.activeProject) {
    els.projectModalTitle.textContent = "Edit Project";
    els.projectNameInput.value = state.activeProject.name || "";
    els.projectDescInput.value = state.activeProject.description || "";
  } else {
    els.projectModalTitle.textContent = "New Project";
    els.projectNameInput.value = "";
    els.projectDescInput.value = "";
  }
  els.projectModal.classList.remove("hidden");
}

function closeProjectModal() {
  els.projectModal.classList.add("hidden");
}

els.btnNewProject.addEventListener("click", () => openProjectModal("create"));
els.btnEmptyNewProject.addEventListener("click", () => openProjectModal("create"));
els.btnEditProject.addEventListener("click", () => openProjectModal("edit"));
els.btnCloseProjectModal.addEventListener("click", closeProjectModal);
els.btnCancelProjectModal.addEventListener("click", closeProjectModal);

els.projectForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const mode = els.projectFormMode.value;
  const name = els.projectNameInput.value.trim();
  const description = els.projectDescInput.value.trim();

  try {
    if (mode === "edit" && state.activeProject) {
      await updateProject(state.activeProject.id, name, description);
    } else {
      await createProject(name, description);
    }
    closeProjectModal();
  } catch (err) {
    showToast(`Failed to save project: ${err.message}`, "error");
  }
});

els.btnRefreshProjects.addEventListener("click", loadProjects);
els.btnReloadProject.addEventListener("click", () => {
  if (state.activeProject) selectProject(state.activeProject.id);
});
els.btnDeleteProject.addEventListener("click", () => {
  if (state.activeProject) deleteProject(state.activeProject.id);
});

// File Selection & Drag-and-Drop
els.btnAttachTrigger.addEventListener("click", () => els.fileInput.click());

els.fileInput.addEventListener("change", (e) => {
  state.selectedFiles = Array.from(e.target.files);
  renderSelectedFilesPreview();
});

els.dropzone.addEventListener("dragover", (e) => {
  e.preventDefault();
  els.dropzone.classList.add("dragover");
});
els.dropzone.addEventListener("dragleave", () => {
  els.dropzone.classList.remove("dragover");
});
els.dropzone.addEventListener("drop", (e) => {
  e.preventDefault();
  els.dropzone.classList.remove("dragover");
  if (e.dataTransfer.files.length > 0) {
    state.selectedFiles = Array.from(e.dataTransfer.files);
    renderSelectedFilesPreview();
  }
});

els.uploadForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!state.activeProject) return;
  await uploadDocuments(state.activeProject.id, state.selectedFiles);
});

els.btnRefreshDocs.addEventListener("click", () => {
  if (state.activeProject) {
    state.pollStartTime = Date.now();
    loadDocuments(state.activeProject.id, { allowPolling: true });
  }
});

// Auto-expanding textarea & Enter-to-send
els.chatInput.addEventListener("input", () => {
  els.chatInput.style.height = "auto";
  els.chatInput.style.height = Math.min(els.chatInput.scrollHeight, 160) + "px";
});

els.chatInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    els.chatForm.dispatchEvent(new Event("submit"));
  }
});

bindSuggestionChips();

// Chat Submit
els.chatForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!state.activeProject) return;

  const question = els.chatInput.value.trim();
  if (!question) return;

  els.chatInput.value = "";
  els.chatInput.style.height = "auto";
  await askQuestion(state.activeProject.id, question);
});

els.btnSyncHistory.addEventListener("click", () => {
  if (state.activeProject) {
    loadChatHistory(state.activeProject.id);
    showToast("Synced chat history", "info");
  }
});

els.btnClearChat.addEventListener("click", () => {
  resetChatArea();
});

// API Console
els.btnToggleConsole.addEventListener("click", () => {
  els.apiConsole.classList.toggle("hidden");
});
els.btnCloseConsole.addEventListener("click", () => {
  els.apiConsole.classList.add("hidden");
});
els.btnClearConsole.addEventListener("click", () => {
  els.consoleLogs.innerHTML = "";
  state.logCount = 0;
  els.logCountBadge.textContent = "0";
});

// Initialize
renderAppMode();