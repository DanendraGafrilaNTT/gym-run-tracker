/**
 * storage.js
 * Layer data terpusat untuk Gym & Run Tracker:
 * - Membaca otomatis dari ./data/data.json (atau GitHub Contents API jika terhubung)
 * - Cache kerja di localStorage agar navigasi antar halaman (index & pages/*) instan
 * - CRUD untuk Gym, Lari, Body Metrics, Jadwal Split Mingguan, dan Target (Goals)
 * - Export & Import data.json + opsi Simpan Otomatis langsung ke GitHub data/data.json
 */
(function (global) {
  "use strict";

  const DB_KEY = "grt_database_v2";
  const DIRTY_KEY = "grt_dirty_v2";
  const SNAPSHOT_KEY = "grt_server_snapshot_v2";
  const GH_CONFIG_KEY = "grt_github_config_v1";
  const LEGACY_KEYS = {
    GYM: "grt_gym_logs_v1",
    RUN: "grt_run_logs_v1",
    SPLIT: "grt_weekly_split_v1"
  };

  const DAYS_ID = [
    "Minggu",
    "Senin",
    "Selasa",
    "Rabu",
    "Kamis",
    "Jumat",
    "Sabtu"
  ];

  const DEFAULT_WEEKLY_SPLIT = {
    Senin: "Push",
    Selasa: "Pull",
    Rabu: "Legs",
    Kamis: "Rest",
    Jumat: "Push",
    Sabtu: "Pull",
    Minggu: "Legs"
  };

  const DEFAULT_GOALS = {
    weeklyGymSessions: 4,
    weeklyRunKm: 20,
    monthlyRunKm: 80,
    targetWeightKg: 70
  };

  const DATA_JSON_URL = (() => {
    try {
      if (document.currentScript && document.currentScript.src) {
        return new URL("../data/data.json", document.currentScript.src).href;
      }
    } catch (e) {
      // Fallback di bawah
    }
    return window.location.pathname.includes("/pages/")
      ? "../data/data.json"
      : "./data/data.json";
  })();

  const DEFAULT_GITHUB_CONFIG = (() => {
    let owner = "";
    let repo = "gym-run-tracker";
    try {
      const host = window.location.hostname || "";
      if (host.endsWith(".github.io")) {
        owner = host.replace(".github.io", "");
        const segs = window.location.pathname.split("/").filter(Boolean);
        if (segs.length > 0 && segs[0] !== "pages" && !segs[0].endsWith(".html")) {
          repo = segs[0];
        }
      }
    } catch (e) {
      // Abaikan
    }
    return {
      owner,
      repo,
      branch: "main",
      path: "data/data.json",
      token: "",
      autoSave: true
    };
  })();

  let syncState = "loading"; // "synced" | "saving" | "dirty" | "update-available" | "error" | "offline" | "loading"
  let lastSyncError = "";
  let cachedSha = null;
  let isPushing = false;
  let pendingPush = false;
  const syncListeners = [];

  // --- Utilities ---
  function generateId(prefix) {
    return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  }

  function escapeHtml(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function utf8ToBase64(str) {
    const bytes = new TextEncoder().encode(str);
    let binary = "";
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }

  function base64ToUtf8(b64) {
    const binary = atob(String(b64 || "").replace(/\s/g, ""));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder("utf-8").decode(bytes);
  }

  function getTodayISO() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, "0");
    const d = String(now.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  function parseISODate(dateStr) {
    if (!dateStr || typeof dateStr !== "string") return null;
    const parts = dateStr.split("-").map(Number);
    if (parts.length !== 3 || parts.some(Number.isNaN)) return null;
    return new Date(parts[0], parts[1] - 1, parts[2]);
  }

  function getIndonesianDay(dateStr) {
    const dt = parseISODate(dateStr);
    if (!dt) return "-";
    return DAYS_ID[dt.getDay()];
  }

  function formatDateID(dateStr) {
    const dt = parseISODate(dateStr);
    if (!dt) return dateStr || "-";
    return dt.toLocaleDateString("id-ID", {
      day: "2-digit",
      month: "short",
      year: "numeric"
    });
  }

  function getStartOfCurrentWeek() {
    const now = new Date();
    const day = now.getDay();
    const diffToMonday = day === 0 ? -6 : 1 - day;
    const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() + diffToMonday);
    monday.setHours(0, 0, 0, 0);
    return monday;
  }

  function isInCurrentWeek(dateStr) {
    const dt = parseISODate(dateStr);
    if (!dt) return false;
    const start = getStartOfCurrentWeek();
    const end = new Date(start);
    end.setDate(start.getDate() + 6);
    end.setHours(23, 59, 59, 999);
    return dt >= start && dt <= end;
  }

  function isInCurrentMonth(dateStr) {
    const dt = parseISODate(dateStr);
    if (!dt) return false;
    const now = new Date();
    return dt.getFullYear() === now.getFullYear() && dt.getMonth() === now.getMonth();
  }

  // --- Normalization & Migration ---
  function normalizeDB(raw) {
    const src = raw && typeof raw === "object" ? raw : {};
    return {
      app: "gym-run-tracker",
      version: 2,
      weeklySplit: {
        ...DEFAULT_WEEKLY_SPLIT,
        ...(src.weeklySplit && typeof src.weeklySplit === "object" ? src.weeklySplit : {})
      },
      goals: {
        ...DEFAULT_GOALS,
        ...(src.goals && typeof src.goals === "object" ? src.goals : {})
      },
      gymLogs: Array.isArray(src.gymLogs)
        ? src.gymLogs.map((item) => ({ ...item, id: item.id || generateId("gym") }))
        : [],
      cardioLogs: Array.isArray(src.cardioLogs)
        ? src.cardioLogs.map((item) => ({ ...item, id: item.id || generateId("cardio") }))
        : [],
      runLogs: Array.isArray(src.runLogs)
        ? src.runLogs.map((item) => ({ ...item, id: item.id || generateId("run") }))
        : [],
      bodyLogs: Array.isArray(src.bodyLogs)
        ? src.bodyLogs.map((item) => ({ ...item, id: item.id || generateId("body") }))
        : [],
      monthlySummaries: Array.isArray(src.monthlySummaries)
        ? src.monthlySummaries.map((item) => ({ ...item, id: item.id || generateId("recap") }))
        : []
    };
  }

  function hasAnyRecords(db) {
    return (
      (db.gymLogs && db.gymLogs.length > 0) ||
      (db.cardioLogs && db.cardioLogs.length > 0) ||
      (db.runLogs && db.runLogs.length > 0) ||
      (db.bodyLogs && db.bodyLogs.length > 0) ||
      (db.monthlySummaries && db.monthlySummaries.length > 0)
    );
  }

  function readLegacyLocalData() {
    try {
      const gymRaw = localStorage.getItem(LEGACY_KEYS.GYM);
      const runRaw = localStorage.getItem(LEGACY_KEYS.RUN);
      const splitRaw = localStorage.getItem(LEGACY_KEYS.SPLIT);
      if (!gymRaw && !runRaw && !splitRaw) return null;
      return normalizeDB({
        gymLogs: gymRaw ? JSON.parse(gymRaw) : [],
        runLogs: runRaw ? JSON.parse(runRaw) : [],
        weeklySplit: splitRaw ? JSON.parse(splitRaw) : DEFAULT_WEEKLY_SPLIT
      });
    } catch (e) {
      return null;
    }
  }

  function loadDB() {
    const saved = localStorage.getItem(DB_KEY);
    if (saved) {
      try {
        return normalizeDB(JSON.parse(saved));
      } catch (e) {
        console.warn("Gagal membaca cache lokal, gunakan default.", e);
      }
    }
    const legacy = readLegacyLocalData();
    if (legacy) return legacy;
    return normalizeDB({});
  }

  function hasUnsavedChanges() {
    return localStorage.getItem(DIRTY_KEY) === "true";
  }

  function notifySyncListeners() {
    syncListeners.forEach((fn) => {
      try {
        fn(syncState, lastSyncError);
      } catch (e) {
        // Abaikan error listener
      }
    });
  }

  function onSyncStateChange(fn) {
    if (typeof fn === "function") syncListeners.push(fn);
  }

  function getSyncState() {
    return { state: syncState, error: lastSyncError };
  }

  function saveDB(db, options = {}) {
    const { markDirty = true, autoPush = true } = options;
    const normalized = normalizeDB(db);
    const serialized = JSON.stringify(normalized);
    localStorage.setItem(DB_KEY, serialized);

    const serverSnapshot = localStorage.getItem(SNAPSHOT_KEY);
    if (markDirty) {
      if (serverSnapshot && serialized === serverSnapshot) {
        localStorage.setItem(DIRTY_KEY, "false");
        syncState = "synced";
      } else {
        localStorage.setItem(DIRTY_KEY, "true");
        if (syncState !== "update-available") {
          syncState = "dirty";
        }
      }
    } else {
      localStorage.setItem(DIRTY_KEY, "false");
      syncState = "synced";
    }

    notifySyncListeners();

    if (markDirty && autoPush) {
      const cfg = getGitHubConfig();
      if (isGitHubConnected() && cfg.autoSave) {
        queuePushToGitHub();
      }
    }
  }

  // --- GitHub Config & Sync ---
  function getGitHubConfig() {
    const saved = localStorage.getItem(GH_CONFIG_KEY);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        return {
          ...DEFAULT_GITHUB_CONFIG,
          ...parsed,
          autoSave: parsed.autoSave !== false
        };
      } catch (e) {
        // Gunakan default
      }
    }
    return { ...DEFAULT_GITHUB_CONFIG };
  }

  function saveGitHubConfig(cfg) {
    const merged = {
      owner: String(cfg.owner || "").trim(),
      repo: String(cfg.repo || "").trim(),
      branch: String(cfg.branch || "main").trim(),
      path: String(cfg.path || "data/data.json").trim().replace(/^\/+/, ""),
      token: String(cfg.token || "").trim(),
      autoSave: cfg.autoSave !== false
    };
    localStorage.setItem(GH_CONFIG_KEY, JSON.stringify(merged));
    notifySyncListeners();
    return merged;
  }

  function isGitHubConnected() {
    const cfg = getGitHubConfig();
    return Boolean(cfg.owner && cfg.repo && cfg.branch && cfg.path && cfg.token);
  }

  function buildGitHubContentsUrl(cfg) {
    const encodedPath = cfg.path
      .split("/")
      .map((s) => encodeURIComponent(s))
      .join("/");
    return `https://api.github.com/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}/contents/${encodedPath}`;
  }

  async function fetchFromGitHubAPI(cfg = getGitHubConfig()) {
    try {
      const url = `${buildGitHubContentsUrl(cfg)}?ref=${encodeURIComponent(cfg.branch)}&t=${Date.now()}`;
      const headers = { Accept: "application/vnd.github+json" };
      if (cfg.token) headers.Authorization = `Bearer ${cfg.token}`;

      const res = await fetch(url, { headers, cache: "no-store" });
      if (res.status === 404) return { ok: false, notFound: true, status: 404 };
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.message || `HTTP ${res.status}`);
      }

      const payload = await res.json();
      const parsed = JSON.parse(base64ToUtf8(payload.content || ""));
      const normalized = normalizeDB(parsed);
      cachedSha = payload.sha || null;

      return {
        ok: true,
        source: "github-api",
        sha: payload.sha || null,
        data: normalized,
        raw: JSON.stringify(normalized)
      };
    } catch (error) {
      return { ok: false, error };
    }
  }

  async function fetchFromStaticJSON() {
    try {
      const sep = DATA_JSON_URL.includes("?") ? "&" : "?";
      const res = await fetch(`${DATA_JSON_URL}${sep}t=${Date.now()}`, {
        cache: "no-store"
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const parsed = await res.json();
      const normalized = normalizeDB(parsed);
      return {
        ok: true,
        source: "static-json",
        data: normalized,
        raw: JSON.stringify(normalized)
      };
    } catch (error) {
      return { ok: false, error };
    }
  }

  async function fetchServerJSON() {
    const cfg = getGitHubConfig();
    if (isGitHubConnected()) {
      const apiRes = await fetchFromGitHubAPI(cfg);
      if (apiRes.ok) return apiRes;
    }
    return fetchFromStaticJSON();
  }

  async function initDB() {
    const fetched = await fetchServerJSON();

    if (fetched.ok) {
      const hasLocal = Boolean(localStorage.getItem(DB_KEY)) || Boolean(readLegacyLocalData());
      const dirty = hasUnsavedChanges();
      const currentLocal = hasLocal ? loadDB() : null;
      const currentRaw = currentLocal ? JSON.stringify(currentLocal) : null;
      const prevSnapshot = localStorage.getItem(SNAPSHOT_KEY);

      if (
        !prevSnapshot &&
        currentLocal &&
        hasAnyRecords(currentLocal) &&
        !hasAnyRecords(fetched.data)
      ) {
        localStorage.setItem(SNAPSHOT_KEY, fetched.raw);
        saveDB(currentLocal, { markDirty: true, autoPush: false });
        syncState = "dirty";
      } else if (!dirty || !hasLocal || currentRaw === fetched.raw) {
        localStorage.setItem(SNAPSHOT_KEY, fetched.raw);
        saveDB(fetched.data, { markDirty: false, autoPush: false });
        syncState = "synced";
      } else if (prevSnapshot && prevSnapshot !== fetched.raw) {
        syncState = "update-available";
      } else {
        syncState = "dirty";
      }
    } else {
      syncState = hasUnsavedChanges() ? "dirty" : "offline";
    }

    notifySyncListeners();
    return loadDB();
  }

  function queuePushToGitHub() {
    if (isPushing) {
      pendingPush = true;
      return;
    }
    pushDBToGitHub();
  }

  async function pushDBToGitHub(options = {}) {
    const { silentSuccess = false, retryOnConflict = true } = options;
    const cfg = getGitHubConfig();
    if (!isGitHubConnected()) return false;

    isPushing = true;
    pendingPush = false;
    lastSyncError = "";
    syncState = "saving";
    notifySyncListeners();

    try {
      const db = loadDB();
      const rawCompact = JSON.stringify(db);
      const pretty = JSON.stringify(db, null, 2) + "\n";

      let sha = cachedSha;
      const latest = await fetchFromGitHubAPI(cfg);
      if (latest.ok) sha = latest.sha;
      else if (latest.notFound) sha = null;

      const body = {
        message: `Update ${cfg.path} via Gym & Run Tracker`,
        content: utf8ToBase64(pretty),
        branch: cfg.branch
      };
      if (sha) body.sha = sha;

      const res = await fetch(buildGitHubContentsUrl(cfg), {
        method: "PUT",
        headers: {
          Accept: "application/vnd.github+json",
          Authorization: `Bearer ${cfg.token}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify(body)
      });

      if (res.status === 409 && retryOnConflict) {
        cachedSha = null;
        isPushing = false;
        return pushDBToGitHub({ silentSuccess, retryOnConflict: false });
      }

      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.message || `HTTP ${res.status}`);
      }

      const result = await res.json();
      cachedSha = result.content && result.content.sha ? result.content.sha : null;
      localStorage.setItem(SNAPSHOT_KEY, rawCompact);

      if (!pendingPush && JSON.stringify(loadDB()) === rawCompact) {
        localStorage.setItem(DIRTY_KEY, "false");
        syncState = "synced";
      } else {
        syncState = "dirty";
      }

      notifySyncListeners();
      if (!silentSuccess && global.AppUI && global.AppUI.showToast) {
        global.AppUI.showToast("Tersimpan otomatis ke data/data.json di GitHub!", "success");
      }
      return true;
    } catch (err) {
      lastSyncError = err.message || "Gagal menyimpan ke GitHub";
      syncState = "error";
      localStorage.setItem(DIRTY_KEY, "true");
      notifySyncListeners();
      if (global.AppUI && global.AppUI.showToast) {
        global.AppUI.showToast(`Gagal simpan ke GitHub: ${lastSyncError}`, "error");
      }
      return false;
    } finally {
      isPushing = false;
      if (pendingPush) {
        pendingPush = false;
        pushDBToGitHub({ silentSuccess: true });
      }
    }
  }

  async function syncFromServerJSON() {
    if (hasUnsavedChanges()) {
      const ok = confirm(
        "Ada perubahan lokal yang belum tersimpan ke data/data.json.\n\nMuat ulang dari data/data.json dan timpa perubahan lokal?"
      );
      if (!ok) return false;
    }

    syncState = "loading";
    notifySyncListeners();

    const fetched = await fetchServerJSON();
    if (!fetched.ok) {
      syncState = hasUnsavedChanges() ? "dirty" : "offline";
      notifySyncListeners();
      return false;
    }

    localStorage.setItem(SNAPSHOT_KEY, fetched.raw);
    saveDB(fetched.data, { markDirty: false, autoPush: false });
    syncState = "synced";
    notifySyncListeners();
    return true;
  }

  // --- CRUD: GYM ---
  function getGymLogs() {
    return loadDB().gymLogs;
  }

  function addGymLog(entry) {
    const db = loadDB();
    const record = {
      ...entry,
      id: entry.id || generateId("gym"),
      createdAt: entry.createdAt || new Date().toISOString()
    };
    db.gymLogs.unshift(record);
    saveDB(db);
    return record;
  }

  function updateGymLog(id, updatedFields) {
    const db = loadDB();
    const idx = db.gymLogs.findIndex((item) => item.id === id);
    if (idx === -1) return null;
    db.gymLogs[idx] = {
      ...db.gymLogs[idx],
      ...updatedFields,
      id,
      updatedAt: new Date().toISOString()
    };
    saveDB(db);
    return db.gymLogs[idx];
  }

  function deleteGymLog(id) {
    const db = loadDB();
    db.gymLogs = db.gymLogs.filter((item) => item.id !== id);
    saveDB(db);
  }

  // --- CRUD: CARDIO (SESI GYM) ---
  function getCardioLogs() {
    return loadDB().cardioLogs;
  }

  function addCardioLog(entry) {
    const db = loadDB();
    const record = {
      ...entry,
      id: entry.id || generateId("cardio"),
      createdAt: entry.createdAt || new Date().toISOString()
    };
    db.cardioLogs.unshift(record);
    saveDB(db);
    return record;
  }

  function updateCardioLog(id, updatedFields) {
    const db = loadDB();
    const idx = db.cardioLogs.findIndex((item) => item.id === id);
    if (idx === -1) return null;
    db.cardioLogs[idx] = {
      ...db.cardioLogs[idx],
      ...updatedFields,
      id,
      updatedAt: new Date().toISOString()
    };
    saveDB(db);
    return db.cardioLogs[idx];
  }

  function deleteCardioLog(id) {
    const db = loadDB();
    db.cardioLogs = db.cardioLogs.filter((item) => item.id !== id);
    saveDB(db);
  }

  // --- CRUD: RUN ---
  function getRunLogs() {
    return loadDB().runLogs;
  }

  function addRunLog(entry) {
    const db = loadDB();
    const record = {
      ...entry,
      id: entry.id || generateId("run"),
      createdAt: entry.createdAt || new Date().toISOString()
    };
    db.runLogs.unshift(record);
    saveDB(db);
    return record;
  }

  function updateRunLog(id, updatedFields) {
    const db = loadDB();
    const idx = db.runLogs.findIndex((item) => item.id === id);
    if (idx === -1) return null;
    db.runLogs[idx] = {
      ...db.runLogs[idx],
      ...updatedFields,
      id,
      updatedAt: new Date().toISOString()
    };
    saveDB(db);
    return db.runLogs[idx];
  }

  function deleteRunLog(id) {
    const db = loadDB();
    db.runLogs = db.runLogs.filter((item) => item.id !== id);
    saveDB(db);
  }

  // --- CRUD: BODY METRICS ---
  function getBodyLogs() {
    return loadDB().bodyLogs;
  }

  function addBodyLog(entry) {
    const db = loadDB();
    const record = {
      ...entry,
      id: entry.id || generateId("body"),
      createdAt: entry.createdAt || new Date().toISOString()
    };
    db.bodyLogs.unshift(record);
    saveDB(db);
    return record;
  }

  function updateBodyLog(id, updatedFields) {
    const db = loadDB();
    const idx = db.bodyLogs.findIndex((item) => item.id === id);
    if (idx === -1) return null;
    db.bodyLogs[idx] = {
      ...db.bodyLogs[idx],
      ...updatedFields,
      id,
      updatedAt: new Date().toISOString()
    };
    saveDB(db);
    return db.bodyLogs[idx];
  }

  function deleteBodyLog(id) {
    const db = loadDB();
    db.bodyLogs = db.bodyLogs.filter((item) => item.id !== id);
    saveDB(db);
  }

  // --- CRUD: MONTHLY SUMMARIES (REKAP & ARSIP BULANAN) ---
  function getMonthlySummaries() {
    return loadDB().monthlySummaries;
  }

  function saveMonthlySummary(summaryObj, options = {}) {
    const { clearMonthLogs = false } = options;
    const db = loadDB();
    const monthKey = String(summaryObj.month || "").trim();
    if (!monthKey) return null;

    const record = {
      ...summaryObj,
      id: summaryObj.id || `recap_${monthKey}`,
      month: monthKey,
      savedAt: new Date().toISOString()
    };

    const existingIdx = db.monthlySummaries.findIndex((s) => s.month === monthKey);
    if (existingIdx >= 0) {
      db.monthlySummaries[existingIdx] = record;
    } else {
      db.monthlySummaries.unshift(record);
    }
    db.monthlySummaries.sort((a, b) => String(b.month || "").localeCompare(String(a.month || "")));

    if (clearMonthLogs) {
      const prefix = `${monthKey}-`;
      db.gymLogs = db.gymLogs.filter((item) => !String(item.date || "").startsWith(prefix));
      db.cardioLogs = db.cardioLogs.filter((item) => !String(item.date || "").startsWith(prefix));
      db.runLogs = db.runLogs.filter((item) => !String(item.date || "").startsWith(prefix));
      db.bodyLogs = db.bodyLogs.filter((item) => !String(item.date || "").startsWith(prefix));
    }

    saveDB(db);
    return record;
  }

  function deleteMonthlySummary(monthKey) {
    const db = loadDB();
    db.monthlySummaries = db.monthlySummaries.filter((s) => s.month !== monthKey);
    saveDB(db);
  }

  function downloadMonthArchiveJSON(monthKey) {
    const db = loadDB();
    const prefix = `${monthKey}-`;
    const archivePayload = {
      app: "gym-run-tracker-monthly-archive",
      version: 2,
      month: monthKey,
      archivedAt: new Date().toISOString(),
      gymLogs: db.gymLogs.filter((item) => String(item.date || "").startsWith(prefix)),
      cardioLogs: db.cardioLogs.filter((item) => String(item.date || "").startsWith(prefix)),
      runLogs: db.runLogs.filter((item) => String(item.date || "").startsWith(prefix)),
      bodyLogs: db.bodyLogs.filter((item) => String(item.date || "").startsWith(prefix))
    };

    const jsonStr = JSON.stringify(archivePayload, null, 2) + "\n";
    const blob = new Blob([jsonStr], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);

    const a = document.createElement("a");
    a.href = url;
    a.download = `gym-run-archive-${monthKey}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  function formatMonthLabelID(monthKey) {
    if (!monthKey || !/^\d{4}-\d{2}$/.test(monthKey)) return monthKey || "-";
    const [y, m] = monthKey.split("-").map(Number);
    const dt = new Date(y, m - 1, 1);
    return dt.toLocaleDateString("id-ID", { month: "long", year: "numeric" });
  }

  // --- WEEKLY SPLIT & GOALS ---
  function getWeeklySplit() {
    return loadDB().weeklySplit;
  }

  function saveWeeklySplit(splitObj) {
    const db = loadDB();
    db.weeklySplit = { ...DEFAULT_WEEKLY_SPLIT, ...splitObj };
    saveDB(db);
  }

  function getGoals() {
    return loadDB().goals;
  }

  function saveGoals(goalsObj) {
    const db = loadDB();
    db.goals = {
      weeklyGymSessions: Math.max(1, Number(goalsObj.weeklyGymSessions) || DEFAULT_GOALS.weeklyGymSessions),
      weeklyRunKm: Math.max(1, Number(goalsObj.weeklyRunKm) || DEFAULT_GOALS.weeklyRunKm),
      monthlyRunKm: Math.max(1, Number(goalsObj.monthlyRunKm) || DEFAULT_GOALS.monthlyRunKm),
      targetWeightKg: Math.max(20, Number(goalsObj.targetWeightKg) || DEFAULT_GOALS.targetWeightKg)
    };
    saveDB(db);
  }

  // --- EXPORT & IMPORT data.json ---
  function exportBackupJSON() {
    const db = loadDB();
    const jsonStr = JSON.stringify(db, null, 2) + "\n";
    const blob = new Blob([jsonStr], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);

    const a = document.createElement("a");
    a.href = url;
    a.download = "data.json";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    return {
      gymCount: db.gymLogs.length,
      cardioCount: db.cardioLogs.length,
      runCount: db.runLogs.length,
      bodyCount: db.bodyLogs.length
    };
  }

  function importBackupJSON(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = function (event) {
        try {
          const parsed = JSON.parse(String(event.target.result || ""));
          if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
            throw new Error("Format file JSON tidak valid.");
          }
          const hasKnown =
            Array.isArray(parsed.gymLogs) ||
            Array.isArray(parsed.cardioLogs) ||
            Array.isArray(parsed.runLogs) ||
            Array.isArray(parsed.bodyLogs) ||
            Array.isArray(parsed.monthlySummaries);
          if (!hasKnown) {
            throw new Error("File JSON tidak berisi data Gym, Kardio, Lari, maupun Body Metrics.");
          }

          const normalized = normalizeDB(parsed);
          saveDB(normalized, { markDirty: true, autoPush: true });

          resolve({
            gymCount: normalized.gymLogs.length,
            cardioCount: normalized.cardioLogs.length,
            runCount: normalized.runLogs.length,
            bodyCount: normalized.bodyLogs.length
          });
        } catch (err) {
          reject(err);
        }
      };
      reader.onerror = function () {
        reject(new Error("Gagal membaca file JSON."));
      };
      reader.readAsText(file, "UTF-8");
    });
  }

  global.StorageService = {
    DAYS_ID,
    DEFAULT_WEEKLY_SPLIT,
    DEFAULT_GOALS,
    DATA_JSON_URL,
    generateId,
    escapeHtml,
    getTodayISO,
    parseISODate,
    getIndonesianDay,
    formatDateID,
    isInCurrentWeek,
    isInCurrentMonth,
    loadDB,
    saveDB,
    initDB,
    syncFromServerJSON,
    hasUnsavedChanges,
    getSyncState,
    onSyncStateChange,
    getGitHubConfig,
    saveGitHubConfig,
    isGitHubConnected,
    fetchFromGitHubAPI,
    pushDBToGitHub,
    getGymLogs,
    addGymLog,
    updateGymLog,
    deleteGymLog,
    getCardioLogs,
    addCardioLog,
    updateCardioLog,
    deleteCardioLog,
    getRunLogs,
    addRunLog,
    updateRunLog,
    deleteRunLog,
    getBodyLogs,
    addBodyLog,
    updateBodyLog,
    deleteBodyLog,
    getMonthlySummaries,
    saveMonthlySummary,
    deleteMonthlySummary,
    downloadMonthArchiveJSON,
    formatMonthLabelID,
    getWeeklySplit,
    saveWeeklySplit,
    getGoals,
    saveGoals,
    exportBackupJSON,
    importBackupJSON
  };
})(window);
