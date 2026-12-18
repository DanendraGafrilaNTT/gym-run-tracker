/**
 * run.js
 * Modul Run Tracker: input tanggal (deteksi hari otomatis), jenis lari,
 * jarak (km), durasi (menit & detik), kalkulasi pace otomatis (mm:ss /km)
 * & kecepatan rata-rata (km/jam), kartu ringkasan, filter, serta CRUD.
 */
(function (global) {
  "use strict";

  const RUN_TYPE_BADGES = {
    "Easy Run": "badge-run-easy",
    Tempo: "badge-run-tempo",
    Interval: "badge-run-interval",
    "Long Run": "badge-run-long",
    Recovery: "badge-run-recovery"
  };

  const COMPANION_BADGES = {
    Sendiri: "badge-neutral",
    "Bersama Teman": "badge-success",
    Event: "badge-warning"
  };

  function updateCompanionDetailUI() {
    const sel = document.getElementById("run-companion");
    const wrap = document.getElementById("run-companion-detail-wrap");
    const label = document.getElementById("run-companion-detail-label");
    const input = document.getElementById("run-companion-detail");
    if (!sel || !wrap) return;

    const mode = sel.value;
    if (mode === "Sendiri") {
      wrap.style.display = "none";
      if (input) input.value = "";
    } else if (mode === "Bersama Teman") {
      wrap.style.display = "flex";
      if (label) label.textContent = "Nama Teman / Komunitas (Opsional)";
      if (input) input.placeholder = "Contoh: Bareng Andi, Raka / Komunitas Lari";
    } else {
      wrap.style.display = "flex";
      if (label) label.textContent = "Nama Event / Race (Opsional)";
      if (input) input.placeholder = "Contoh: Jakarta Marathon 10K / Borobudur Run";
    }
  }

  let editingRunId = null;
  let onDataChangedCallback = null;
  let initialized = false;

  function toTotalSeconds(minutes, seconds) {
    const m = Math.max(0, Number(minutes) || 0);
    const s = Math.max(0, Number(seconds) || 0);
    return Math.round(m * 60 + s);
  }

  function calculatePaceSecondsPerKm(distanceKm, totalSeconds) {
    const dist = Number(distanceKm) || 0;
    const secs = Number(totalSeconds) || 0;
    if (dist <= 0 || secs <= 0) return null;
    return secs / dist;
  }

  function formatPace(secondsPerKm) {
    if (!secondsPerKm || !Number.isFinite(secondsPerKm) || secondsPerKm <= 0) {
      return "--:-- /km";
    }
    const rounded = Math.round(secondsPerKm);
    const mins = Math.floor(rounded / 60);
    const secs = rounded % 60;
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")} /km`;
  }

  function calculateSpeedKmh(distanceKm, totalSeconds) {
    const dist = Number(distanceKm) || 0;
    const secs = Number(totalSeconds) || 0;
    if (dist <= 0 || secs <= 0) return null;
    return dist / (secs / 3600);
  }

  function formatDuration(totalSeconds) {
    const secs = Math.max(0, Math.round(Number(totalSeconds) || 0));
    const hrs = Math.floor(secs / 3600);
    const mins = Math.floor((secs % 3600) / 60);
    const remSecs = secs % 60;
    if (hrs > 0) {
      return `${hrs}:${String(mins).padStart(2, "0")}:${String(remSecs).padStart(2, "0")}`;
    }
    return `${String(mins).padStart(2, "0")}:${String(remSecs).padStart(2, "0")}`;
  }

  function formatKm(num) {
    return (Number(num) || 0).toLocaleString("id-ID", {
      minimumFractionDigits: 0,
      maximumFractionDigits: 2
    });
  }

  function updateRunDayDisplay() {
    const dateInput = document.getElementById("run-date");
    const dayEl = document.getElementById("run-day-auto");
    if (!dateInput || !dayEl) return;
    dayEl.textContent = StorageService.getIndonesianDay(dateInput.value);
  }

  function updateRunLivePreview() {
    const dist = Number(document.getElementById("run-distance").value) || 0;
    const mins = Number(document.getElementById("run-minutes").value) || 0;
    const secs = Number(document.getElementById("run-seconds").value) || 0;
    const totalSeconds = toTotalSeconds(mins, secs);

    const paceSec = calculatePaceSecondsPerKm(dist, totalSeconds);
    const speedKmh = calculateSpeedKmh(dist, totalSeconds);

    const paceEl = document.getElementById("run-preview-pace");
    const speedEl = document.getElementById("run-preview-speed");

    if (paceEl) paceEl.textContent = formatPace(paceSec);
    if (speedEl) {
      speedEl.textContent = speedKmh
        ? `${speedKmh.toFixed(1).replace(".", ",")} km/jam`
        : "0,0 km/jam";
    }
  }

  function resetRunForm() {
    editingRunId = null;
    const form = document.getElementById("run-form");
    if (form) form.reset();

    const dateInput = document.getElementById("run-date");
    if (dateInput) dateInput.value = StorageService.getTodayISO();

    document.getElementById("run-type").value = "Easy Run";
    document.getElementById("run-companion").value = "Sendiri";
    document.getElementById("run-companion-detail").value = "";
    document.getElementById("run-seconds").value = 0;

    document.getElementById("run-form-title").textContent = "Catat Sesi Lari";
    document.getElementById("run-submit-btn").textContent = "Simpan Lari";
    document.getElementById("run-cancel-edit").style.display = "none";

    updateCompanionDetailUI();
    updateRunDayDisplay();
    updateRunLivePreview();
  }

  function startEditRun(id) {
    const item = StorageService.getRunLogs().find((log) => log.id === id);
    if (!item) return;

    editingRunId = id;
    const totalSecs = item.durationSeconds || toTotalSeconds(item.durationMin, item.durationSec);
    const mins = Math.floor(totalSecs / 60);
    const secs = totalSecs % 60;

    document.getElementById("run-date").value = item.date || StorageService.getTodayISO();
    document.getElementById("run-type").value = item.type || "Easy Run";
    document.getElementById("run-companion").value = item.companion || "Sendiri";
    updateCompanionDetailUI();
    document.getElementById("run-companion-detail").value = item.companionDetail || "";
    document.getElementById("run-distance").value = item.distanceKm ?? "";
    document.getElementById("run-minutes").value = mins;
    document.getElementById("run-seconds").value = secs;
    document.getElementById("run-notes").value = item.notes || "";

    document.getElementById("run-form-title").textContent = "Edit Sesi Lari";
    document.getElementById("run-submit-btn").textContent = "Perbarui Lari";
    document.getElementById("run-cancel-edit").style.display = "inline-flex";

    updateRunDayDisplay();
    updateRunLivePreview();

    document.getElementById("run-form-card").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function handleRunSubmit(e) {
    e.preventDefault();

    const date = document.getElementById("run-date").value;
    const type = document.getElementById("run-type").value;
    const companion = document.getElementById("run-companion").value || "Sendiri";
    const companionDetail =
      companion === "Sendiri"
        ? ""
        : document.getElementById("run-companion-detail").value.trim();
    const distanceKm = Number(document.getElementById("run-distance").value) || 0;
    const durationMin = Math.max(0, Number(document.getElementById("run-minutes").value) || 0);
    const durationSec = Math.max(0, Number(document.getElementById("run-seconds").value) || 0);
    const notes = document.getElementById("run-notes").value.trim();

    const durationSeconds = toTotalSeconds(durationMin, durationSec);

    if (!date || distanceKm <= 0 || durationSeconds <= 0) {
      if (global.AppUI && global.AppUI.showToast) {
        global.AppUI.showToast("Tanggal, jarak (> 0 km), dan durasi (> 0 detik) wajib diisi.", "error");
      }
      return;
    }

    const paceSecPerKm = calculatePaceSecondsPerKm(distanceKm, durationSeconds);
    const speedKmh = calculateSpeedKmh(distanceKm, durationSeconds);

    const payload = {
      date,
      day: StorageService.getIndonesianDay(date),
      type,
      companion,
      companionDetail,
      distanceKm: Math.round(distanceKm * 100) / 100,
      durationMin: Math.floor(durationSeconds / 60),
      durationSec: durationSeconds % 60,
      durationSeconds,
      paceSecPerKm: paceSecPerKm ? Math.round(paceSecPerKm * 10) / 10 : null,
      speedKmh: speedKmh ? Math.round(speedKmh * 100) / 100 : null,
      notes
    };

    if (editingRunId) {
      StorageService.updateRunLog(editingRunId, payload);
      if (global.AppUI && global.AppUI.showToast) {
        global.AppUI.showToast(`Sesi lari ${formatKm(payload.distanceKm)} km diperbarui.`, "success");
      }
    } else {
      StorageService.addRunLog(payload);
      if (global.AppUI && global.AppUI.showToast) {
        global.AppUI.showToast(
          `Lari ${formatKm(payload.distanceKm)} km (${formatPace(paceSecPerKm)}) tersimpan!`,
          "success"
        );
      }
    }

    resetRunForm();
    renderRunSummary();
    renderRunHistory();
    notifyChange();
  }

  function confirmDeleteRun(id) {
    const item = StorageService.getRunLogs().find((log) => log.id === id);
    if (!item) return;

    const doDelete = () => {
      StorageService.deleteRunLog(id);
      if (editingRunId === id) resetRunForm();
      renderRunSummary();
      renderRunHistory();
      notifyChange();
      if (global.AppUI && global.AppUI.showToast) {
        global.AppUI.showToast("Catatan lari berhasil dihapus.", "info");
      }
    };

    if (global.AppUI && global.AppUI.openConfirmModal) {
      global.AppUI.openConfirmModal(
        "Hapus Catatan Lari?",
        `Sesi ${item.type} ${formatKm(item.distanceKm)} km (${StorageService.formatDateID(item.date)}) akan dihapus permanen.`,
        doDelete
      );
    } else if (confirm("Hapus catatan lari ini?")) {
      doDelete();
    }
  }

  function computeRunStats(logs) {
    const totalDist = logs.reduce((s, r) => s + (Number(r.distanceKm) || 0), 0);
    const totalSecs = logs.reduce(
      (s, r) => s + (Number(r.durationSeconds) || toTotalSeconds(r.durationMin, r.durationSec)),
      0
    );
    const paces = logs
      .map((r) =>
        calculatePaceSecondsPerKm(
          r.distanceKm,
          r.durationSeconds || toTotalSeconds(r.durationMin, r.durationSec)
        )
      )
      .filter((p) => p !== null && p > 0);

    const bestPace = paces.length > 0 ? Math.min(...paces) : null;
    const avgPace = totalDist > 0 && totalSecs > 0 ? totalSecs / totalDist : null;

    return {
      sessionCount: logs.length,
      totalDist,
      totalSecs,
      bestPace,
      avgPace
    };
  }

  function getWeeklyRunStats() {
    const weeklyLogs = StorageService.getRunLogs().filter((r) =>
      StorageService.isInCurrentWeek(r.date)
    );
    return computeRunStats(weeklyLogs);
  }

  function renderRunSummary() {
    const allLogs = StorageService.getRunLogs();
    const monthLogs = allLogs.filter((r) => StorageService.isInCurrentMonth(r.date));
    const weekLogs = allLogs.filter((r) => StorageService.isInCurrentWeek(r.date));

    const monthStats = computeRunStats(monthLogs);
    const weekStats = computeRunStats(weekLogs);
    const allStats = computeRunStats(allLogs);

    const distEl = document.getElementById("run-stat-distance");
    const distSubEl = document.getElementById("run-stat-distance-sub");
    const sessEl = document.getElementById("run-stat-sessions");
    const bestEl = document.getElementById("run-stat-best-pace");
    const avgEl = document.getElementById("run-stat-avg-pace");

    if (distEl) distEl.textContent = `${formatKm(monthStats.totalDist)} km`;
    if (distSubEl) distSubEl.textContent = `Minggu ini: ${formatKm(weekStats.totalDist)} km • Total: ${formatKm(allStats.totalDist)} km`;
    if (sessEl) sessEl.textContent = allStats.sessionCount;
    if (bestEl) bestEl.textContent = formatPace(allStats.bestPace);
    if (avgEl) avgEl.textContent = formatPace(allStats.avgPace);
  }

  function renderRunHistory() {
    const tbody = document.getElementById("run-tbody");
    const countEl = document.getElementById("run-filter-count");
    if (!tbody) return;

    const allLogs = StorageService.getRunLogs().sort((a, b) => {
      const dateCmp = String(b.date || "").localeCompare(String(a.date || ""));
      if (dateCmp !== 0) return dateCmp;
      return String(b.createdAt || "").localeCompare(String(a.createdAt || ""));
    });

    const dateFilter = document.getElementById("run-filter-date").value;
    const dayFilter = document.getElementById("run-filter-day").value;
    const typeFilter = document.getElementById("run-filter-type").value;
    const compFilter = document.getElementById("run-filter-companion").value;

    const filtered = allLogs.filter((item) => {
      const dayName = item.day || StorageService.getIndonesianDay(item.date);
      const itemComp = item.companion || "Sendiri";
      if (dateFilter && item.date !== dateFilter) return false;
      if (dayFilter && dayName !== dayFilter) return false;
      if (typeFilter && item.type !== typeFilter) return false;
      if (compFilter && itemComp !== compFilter) return false;
      return true;
    });

    if (countEl) {
      const stats = computeRunStats(filtered);
      countEl.textContent = `${filtered.length} sesi • ${formatKm(stats.totalDist)} km`;
    }

    if (filtered.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="7" class="empty-state">
            Belum ada catatan lari yang sesuai filter. Catat sesi larimu melalui form di atas.
          </td>
        </tr>
      `;
      return;
    }

    tbody.innerHTML = filtered
      .map((item) => {
        const totalSecs = item.durationSeconds || toTotalSeconds(item.durationMin, item.durationSec);
        const paceSec = calculatePaceSecondsPerKm(item.distanceKm, totalSecs);
        const speedKmh = calculateSpeedKmh(item.distanceKm, totalSecs);
        const dayName = item.day || StorageService.getIndonesianDay(item.date);
        const badgeCls = RUN_TYPE_BADGES[item.type] || "badge-run-easy";
        const compMode = item.companion || "Sendiri";
        const compCls = COMPANION_BADGES[compMode] || "badge-neutral";
        const compLabel = item.companionDetail
          ? `${compMode}: ${item.companionDetail}`
          : compMode === "Sendiri"
            ? "Solo"
            : compMode;

        return `
          <tr>
            <td class="nowrap">
              <div class="cell-primary">${StorageService.escapeHtml(StorageService.formatDateID(item.date))}</div>
              <div class="cell-sub">${StorageService.escapeHtml(dayName)}</div>
            </td>
            <td>
              <div style="display:flex; flex-direction:column; align-items:flex-start; gap:4px;">
                <span class="badge ${badgeCls}">${StorageService.escapeHtml(item.type)}</span>
                <span class="badge ${compCls}" style="font-size:10.5px;">${StorageService.escapeHtml(compLabel)}</span>
              </div>
            </td>
            <td class="nowrap"><strong>${formatKm(item.distanceKm)} km</strong></td>
            <td class="nowrap">${formatDuration(totalSecs)}</td>
            <td class="nowrap">
              <div class="cell-primary pace-highlight">${formatPace(paceSec)}</div>
              <div class="cell-sub">${speedKmh ? speedKmh.toFixed(1).replace(".", ",") + " km/jam" : "-"}</div>
            </td>
            <td>${item.notes ? StorageService.escapeHtml(item.notes) : '<span class="cell-sub">-</span>'}</td>
            <td class="nowrap">
              <div class="action-group">
                <button type="button" class="btn btn-sm btn-ghost" data-edit-run="${item.id}">Edit</button>
                <button type="button" class="btn btn-sm btn-danger" data-delete-run="${item.id}">Hapus</button>
              </div>
            </td>
          </tr>
        `;
      })
      .join("");

    tbody.querySelectorAll("[data-edit-run]").forEach((btn) => {
      btn.addEventListener("click", () => startEditRun(btn.dataset.editRun));
    });
    tbody.querySelectorAll("[data-delete-run]").forEach((btn) => {
      btn.addEventListener("click", () => confirmDeleteRun(btn.dataset.deleteRun));
    });
  }

  function notifyChange() {
    if (typeof onDataChangedCallback === "function") {
      onDataChangedCallback();
    }
  }

  function init(onChange) {
    onDataChangedCallback = onChange;

    if (!initialized) {
      initialized = true;

      document.getElementById("run-date").addEventListener("change", updateRunDayDisplay);
      document.getElementById("run-companion").addEventListener("change", updateCompanionDetailUI);
      ["run-distance", "run-minutes", "run-seconds"].forEach((id) => {
        document.getElementById(id).addEventListener("input", updateRunLivePreview);
      });

      document.getElementById("run-form").addEventListener("submit", handleRunSubmit);
      document.getElementById("run-cancel-edit").addEventListener("click", resetRunForm);

      document.getElementById("run-filter-date").addEventListener("change", renderRunHistory);
      document.getElementById("run-filter-day").addEventListener("change", renderRunHistory);
      document.getElementById("run-filter-type").addEventListener("change", renderRunHistory);
      document.getElementById("run-filter-companion").addEventListener("change", renderRunHistory);
      document.getElementById("run-filter-reset").addEventListener("click", () => {
        document.getElementById("run-filter-date").value = "";
        document.getElementById("run-filter-day").value = "";
        document.getElementById("run-filter-type").value = "";
        document.getElementById("run-filter-companion").value = "";
        renderRunHistory();
      });
    }

    resetRunForm();
    renderRunSummary();
    renderRunHistory();
  }

  function refresh() {
    renderRunSummary();
    renderRunHistory();
  }

  global.RunModule = {
    formatPace,
    formatDuration,
    formatKm,
    computeRunStats,
    getWeeklyRunStats,
    init,
    refresh
  };

  // Auto-init saat dibuka sebagai halaman modular pages/run.html
  document.addEventListener("DOMContentLoaded", async () => {
    if (document.body.dataset.page !== "run") return;
    const session = AuthService.requireAuth("../index.html");
    if (!session) return;

    AppUI.renderHeader({
      activePage: "run",
      isSubPage: true,
      session,
      onDataRefresh: refresh
    });

    await StorageService.initDB();
    init();
  });
})(window);
