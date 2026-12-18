/**
 * layout.js
 * Komponen UI bersama untuk semua halaman modular (index.html & pages/*.html):
 * - Topbar + Navigasi antar halaman (Ringkasan, Gym, Lari, Body & PR, Tools)
 * - Indikator status sync data/data.json + tombol Sync, GitHub Auto-Save, Export/Import JSON, Logout
 * - Modal Pengaturan GitHub, Modal Konfirmasi Hapus, dan Toast Notifikasi
 */
(function (global) {
  "use strict";

  let pendingConfirmAction = null;
  let onDataRefreshCallback = null;
  let onLogoutCallback = null;

  function showToast(message, type = "info") {
    let container = document.getElementById("toast-container");
    if (!container) {
      container = document.createElement("div");
      container.id = "toast-container";
      container.className = "toast-container";
      container.setAttribute("aria-live", "polite");
      document.body.appendChild(container);
    }

    const toast = document.createElement("div");
    toast.className = `toast toast-${type}`;
    toast.textContent = message;
    toast.addEventListener("click", () => toast.remove());
    container.appendChild(toast);

    setTimeout(() => {
      toast.classList.add("toast-hide");
      setTimeout(() => toast.remove(), 250);
    }, 4200);
  }

  function ensureConfirmModal() {
    if (document.getElementById("confirm-modal")) return;

    const modal = document.createElement("div");
    modal.id = "confirm-modal";
    modal.className = "modal-backdrop";
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    modal.innerHTML = `
      <div class="modal-box">
        <div class="modal-header">
          <h3 id="confirm-modal-title">Konfirmasi</h3>
          <button type="button" id="confirm-modal-close" class="btn btn-ghost btn-sm">✕</button>
        </div>
        <div class="modal-body">
          <p id="confirm-modal-message"></p>
        </div>
        <div class="modal-footer">
          <button type="button" id="confirm-modal-cancel" class="btn btn-ghost">Batal</button>
          <button type="button" id="confirm-modal-ok" class="btn btn-danger">Ya, Hapus</button>
        </div>
      </div>
    `;
    document.body.appendChild(modal);

    document.getElementById("confirm-modal-close").addEventListener("click", closeConfirmModal);
    document.getElementById("confirm-modal-cancel").addEventListener("click", closeConfirmModal);
    document.getElementById("confirm-modal-ok").addEventListener("click", () => {
      const fn = pendingConfirmAction;
      closeConfirmModal();
      if (typeof fn === "function") fn();
    });
    modal.addEventListener("click", (e) => {
      if (e.target === modal) closeConfirmModal();
    });
  }

  function openConfirmModal(title, message, onConfirm) {
    ensureConfirmModal();
    pendingConfirmAction = onConfirm;
    document.getElementById("confirm-modal-title").textContent = title;
    document.getElementById("confirm-modal-message").textContent = message;
    document.getElementById("confirm-modal").classList.add("open");
  }

  function closeConfirmModal() {
    const modal = document.getElementById("confirm-modal");
    if (modal) modal.classList.remove("open");
    pendingConfirmAction = null;
  }

  function ensureGitHubModal() {
    if (document.getElementById("gh-modal")) return;

    const modal = document.createElement("div");
    modal.id = "gh-modal";
    modal.className = "modal-backdrop";
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    modal.innerHTML = `
      <div class="modal-box modal-wide">
        <div class="modal-header">
          <h3>Simpan Otomatis ke GitHub (data/data.json)</h3>
          <button type="button" id="gh-modal-close" class="btn btn-ghost btn-sm">✕</button>
        </div>
        <form id="gh-config-form">
          <div class="modal-body">
            <p class="gh-desc">
              Hubungkan <strong>GitHub Fine-grained PAT</strong> agar setiap catatan Gym, Lari, Body Metrics, Split, dan Target langsung tersimpan ke <code>data/data.json</code> di repository GitHub Anda. Token hanya disimpan di browser ini (<code>localStorage</code>).
            </p>
            <div class="form-grid" style="margin-top:14px;">
              <div class="form-group">
                <label for="gh-owner">Username GitHub</label>
                <input type="text" id="gh-owner" placeholder="Contoh: DanendraGafrilaNTT" required />
              </div>
              <div class="form-group">
                <label for="gh-repo">Nama Repository</label>
                <input type="text" id="gh-repo" placeholder="Contoh: gym-run-tracker" required />
              </div>
              <div class="form-group">
                <label for="gh-branch">Branch</label>
                <input type="text" id="gh-branch" value="main" required />
              </div>
              <div class="form-group">
                <label for="gh-path">Path File JSON</label>
                <input type="text" id="gh-path" value="data/data.json" required />
              </div>
              <div class="form-group full">
                <label for="gh-token">GitHub Personal Access Token (PAT)</label>
                <input type="password" id="gh-token" placeholder="github_pat_..." autocomplete="off" required />
              </div>
              <div class="form-group full">
                <label class="checkbox-inline">
                  <input type="checkbox" id="gh-autosave" checked />
                  <span>Simpan otomatis ke <code>data/data.json</code> setiap ada perubahan</span>
                </label>
              </div>
            </div>
          </div>
          <div class="modal-footer modal-footer-between">
            <div class="action-group">
              <button type="button" id="gh-disconnect" class="btn btn-danger btn-sm" style="display:none;">Putuskan</button>
              <button type="button" id="gh-push-now" class="btn btn-ghost btn-sm" style="display:none;">Push Sekarang</button>
            </div>
            <div class="action-group">
              <button type="button" id="gh-cancel" class="btn btn-ghost btn-sm">Batal</button>
              <button type="submit" id="gh-save-btn" class="btn btn-primary btn-sm">Hubungkan &amp; Uji</button>
            </div>
          </div>
        </form>
      </div>
    `;
    document.body.appendChild(modal);

    const close = () => modal.classList.remove("open");
    document.getElementById("gh-modal-close").addEventListener("click", close);
    document.getElementById("gh-cancel").addEventListener("click", close);
    modal.addEventListener("click", (e) => {
      if (e.target === modal) close();
    });

    document.getElementById("gh-disconnect").addEventListener("click", () => {
      const cfg = StorageService.getGitHubConfig();
      StorageService.saveGitHubConfig({ ...cfg, token: "" });
      showToast("Koneksi GitHub diputuskan dari browser ini.", "info");
      close();
    });

    document.getElementById("gh-push-now").addEventListener("click", async () => {
      await StorageService.pushDBToGitHub();
      close();
    });

    document.getElementById("gh-config-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const saveBtn = document.getElementById("gh-save-btn");
      saveBtn.disabled = true;
      saveBtn.textContent = "Menguji...";

      const candidate = {
        owner: document.getElementById("gh-owner").value.trim(),
        repo: document.getElementById("gh-repo").value.trim(),
        branch: document.getElementById("gh-branch").value.trim() || "main",
        path: document.getElementById("gh-path").value.trim() || "data/data.json",
        token: document.getElementById("gh-token").value.trim(),
        autoSave: document.getElementById("gh-autosave").checked
      };

      try {
        const res = await StorageService.fetchFromGitHubAPI(candidate);
        if (!res.ok && !res.notFound) {
          throw new Error((res.error && res.error.message) || "Token atau repo tidak valid.");
        }

        StorageService.saveGitHubConfig(candidate);
        showToast("Terhubung ke GitHub! Simpan otomatis ke data/data.json aktif.", "success");
        close();

        if (StorageService.hasUnsavedChanges()) {
          if (confirm("Ada data lokal di browser. Simpan sekarang ke data/data.json di GitHub?")) {
            await StorageService.pushDBToGitHub();
          }
        } else if (res.ok) {
          StorageService.saveDB(res.data, { markDirty: false, autoPush: false });
          if (typeof onDataRefreshCallback === "function") onDataRefreshCallback();
        }
      } catch (err) {
        showToast(`Gagal terhubung: ${err.message}`, "error");
      } finally {
        saveBtn.disabled = false;
        saveBtn.textContent = "Hubungkan & Uji";
      }
    });
  }

  function openGitHubModal() {
    ensureGitHubModal();
    const cfg = StorageService.getGitHubConfig();
    document.getElementById("gh-owner").value = cfg.owner || "";
    document.getElementById("gh-repo").value = cfg.repo || "gym-run-tracker";
    document.getElementById("gh-branch").value = cfg.branch || "main";
    document.getElementById("gh-path").value = cfg.path || "data/data.json";
    document.getElementById("gh-token").value = cfg.token || "";
    document.getElementById("gh-autosave").checked = cfg.autoSave !== false;

    const connected = StorageService.isGitHubConnected();
    document.getElementById("gh-disconnect").style.display = connected ? "inline-flex" : "none";
    document.getElementById("gh-push-now").style.display =
      connected && StorageService.hasUnsavedChanges() ? "inline-flex" : "none";

    document.getElementById("gh-modal").classList.add("open");
  }

  function updateSyncBadge() {
    const badge = document.getElementById("sync-status-badge");
    const ghBtn = document.getElementById("btn-github-sync");
    const { state, error } = StorageService.getSyncState();

    if (ghBtn) {
      if (StorageService.isGitHubConnected()) {
        ghBtn.classList.add("btn-gh-active");
        ghBtn.textContent = "GitHub ●";
      } else {
        ghBtn.classList.remove("btn-gh-active");
        ghBtn.textContent = "GitHub";
      }
    }

    if (!badge) return;
    badge.className = "badge";
    if (state === "synced") {
      badge.classList.add("badge-success");
      badge.textContent = "Sinkron: data.json";
      badge.title = "Data sesuai dengan data/data.json";
    } else if (state === "saving") {
      badge.classList.add("badge-run-easy");
      badge.textContent = "Menyimpan...";
      badge.title = "Mengirim perubahan ke data/data.json di GitHub...";
    } else if (state === "dirty") {
      badge.classList.add("badge-warning");
      badge.textContent = "Draft Lokal";
      badge.title = "Ada perubahan lokal. Hubungkan GitHub atau klik Export data.json.";
    } else if (state === "update-available") {
      badge.classList.add("badge-run-easy");
      badge.textContent = "Update Tersedia";
      badge.title = "File data/data.json diperbarui. Klik Sync untuk memuat ulang.";
    } else if (state === "error") {
      badge.classList.add("badge-run-interval");
      badge.textContent = "Gagal Sync";
      badge.title = error || "Gagal menyimpan ke GitHub";
    } else {
      badge.classList.add("badge-neutral");
      badge.textContent = "Mode Lokal";
      badge.title = "Menggunakan penyimpanan browser lokal";
    }
  }

  function renderHeader(options = {}) {
    const {
      activePage = "overview",
      isSubPage = false,
      session = null,
      onDataRefresh = null,
      onLogout = null
    } = options;

    onDataRefreshCallback = onDataRefresh;
    onLogoutCallback = onLogout;

    const header = document.getElementById("app-header");
    if (!header) return;

    const base = isSubPage ? ".." : ".";
    const navItems = [
      { id: "overview", label: "Ringkasan", href: `${base}/index.html` },
      { id: "gym", label: "Gym (PPL)", href: `${base}/pages/gym.html` },
      { id: "run", label: "Lari (Run)", href: `${base}/pages/run.html` },
      { id: "progress", label: "Body, PR & Target", href: `${base}/pages/progress.html` },
      { id: "tools", label: "Tools & Timer", href: `${base}/pages/tools.html` }
    ];

    const displayName = session ? session.displayName || session.username : "Athlete";

    header.innerHTML = `
      <div class="topbar-inner">
        <a href="${base}/index.html" class="topbar-brand">
          <div class="brand-mark sm">GR</div>
          <div>
            <div class="topbar-title">Gym &amp; Run Tracker</div>
            <div class="topbar-sub">Halo, ${StorageService.escapeHtml(displayName)}</div>
          </div>
        </a>

        <div class="topbar-actions">
          <span id="sync-status-badge" class="badge badge-neutral">Memuat...</span>
          <button type="button" id="btn-github-sync" class="btn btn-ghost btn-sm" title="Simpan otomatis ke GitHub data/data.json">GitHub</button>
          <button type="button" id="btn-reload-json" class="btn btn-ghost btn-sm" title="Muat ulang data terbaru dari data/data.json">Sync</button>
          <button type="button" id="btn-export-json" class="btn btn-ghost btn-sm" title="Unduh file data.json">Export JSON</button>
          <label for="input-import-json" class="btn btn-ghost btn-sm" title="Pulihkan data dari file data.json">Import JSON</label>
          <input type="file" id="input-import-json" accept=".json,application/json" hidden />
          <button type="button" id="btn-logout" class="btn btn-danger btn-sm">Logout</button>
        </div>
      </div>

      <nav class="tab-nav" aria-label="Menu Utama">
        ${navItems
          .map(
            (item) => `
          <a href="${item.href}" class="tab-btn ${item.id === activePage ? "active" : ""}">
            ${item.label}
          </a>
        `
          )
          .join("")}
      </nav>
    `;

    // Bind Header Actions
    document.getElementById("btn-github-sync").addEventListener("click", openGitHubModal);

    document.getElementById("btn-reload-json").addEventListener("click", async () => {
      const ok = await StorageService.syncFromServerJSON();
      if (ok) {
        if (typeof onDataRefreshCallback === "function") onDataRefreshCallback();
        showToast("Data berhasil disinkronkan dari data/data.json.", "success");
      } else {
        showToast("Gagal memuat data/data.json (pastikan via Live Server / GitHub Pages).", "error");
      }
    });

    document.getElementById("btn-export-json").addEventListener("click", () => {
      const counts = StorageService.exportBackupJSON();
      showToast(
        `data.json diunduh (${counts.gymCount} gym, ${counts.cardioCount} kardio, ${counts.runCount} lari, ${counts.bodyCount} body).`,
        "success"
      );
    });

    document.getElementById("input-import-json").addEventListener("change", async (e) => {
      const file = e.target.files[0];
      e.target.value = "";
      if (!file) return;
      try {
        const res = await StorageService.importBackupJSON(file);
        if (typeof onDataRefreshCallback === "function") onDataRefreshCallback();
        showToast(
          `Data dipulihkan: ${res.gymCount} gym, ${res.cardioCount} kardio, ${res.runCount} lari, ${res.bodyCount} body.`,
          "success"
        );
      } catch (err) {
        showToast(`Gagal import JSON: ${err.message}`, "error");
      }
    });

    document.getElementById("btn-logout").addEventListener("click", () => {
      AuthService.logout();
      if (typeof onLogoutCallback === "function") {
        onLogoutCallback();
      } else {
        window.location.replace(`${base}/index.html`);
      }
    });

    StorageService.onSyncStateChange(updateSyncBadge);
    updateSyncBadge();
  }

  global.AppUI = {
    showToast,
    openConfirmModal,
    closeConfirmModal,
    openGitHubModal,
    renderHeader
  };
})(window);
