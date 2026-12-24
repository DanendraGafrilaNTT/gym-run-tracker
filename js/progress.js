/**
 * progress.js
 * Modul Body Metrics, Personal Records (PR) otomatis untuk Gym & Lari,
 * serta Pengaturan & Progres Target Mingguan/Bulanan.
 */
(function (global) {
  "use strict";

  let editingBodyId = null;

  function estimate1RM(weightKg, reps) {
    const w = Number(weightKg) || 0;
    const r = Number(reps) || 0;
    if (w <= 0 || r <= 0) return 0;
    if (r === 1) return w;
    return w * (1 + r / 30); // Rumus Epley
  }

  function formatDec(num, maxFrac = 1) {
    return (Number(num) || 0).toLocaleString("id-ID", {
      minimumFractionDigits: 0,
      maximumFractionDigits: maxFrac
    });
  }

  function renderGoals() {
    const goals = StorageService.getGoals();
    const gymStats = GymModule.getWeeklyGymStats();
    const runWeek = RunModule.getWeeklyRunStats();
    const runMonth = RunModule.computeRunStats(
      StorageService.getRunLogs().filter((r) => StorageService.isInCurrentMonth(r.date))
    );

    const bodyLogs = [...StorageService.getBodyLogs()].sort((a, b) =>
      String(b.date || "").localeCompare(String(a.date || ""))
    );
    const latestWeight = bodyLogs.length > 0 ? Number(bodyLogs[0].weightKg) || null : null;

    // Isi form target
    const fGym = document.getElementById("goal-gym-week");
    if (fGym) {
      fGym.value = goals.weeklyGymSessions;
      document.getElementById("goal-run-week").value = goals.weeklyRunKm;
      document.getElementById("goal-run-month").value = goals.monthlyRunKm;
      document.getElementById("goal-weight").value = goals.targetWeightKg;
    }

    const gymPct = Math.min(100, Math.round((gymStats.sessionCount / goals.weeklyGymSessions) * 100));
    const runWeekPct = Math.min(100, Math.round((runWeek.totalDist / goals.weeklyRunKm) * 100));
    const runMonthPct = Math.min(100, Math.round((runMonth.totalDist / goals.monthlyRunKm) * 100));

    let weightText = `Target ${formatDec(goals.targetWeightKg)} kg (belum ada log berat badan)`;
    let weightPct = 0;
    if (latestWeight !== null) {
      const diff = latestWeight - goals.targetWeightKg;
      const diffStr =
        Math.abs(diff) < 0.05
          ? "Target tercapai!"
          : diff > 0
            ? `Sisa turun ${formatDec(diff)} kg`
            : `Sisa naik ${formatDec(Math.abs(diff))} kg`;
      weightText = `Saat ini ${formatDec(latestWeight)} kg → Target ${formatDec(goals.targetWeightKg)} kg (${diffStr})`;
      weightPct = Math.max(0, Math.min(100, Math.round((1 - Math.min(Math.abs(diff), 20) / 20) * 100)));
    }

    const listEl = document.getElementById("goals-progress-list");
    if (!listEl) return;

    listEl.innerHTML = `
      <div class="goal-item">
        <div class="goal-head">
          <span class="goal-title">Sesi Gym Minggu Ini</span>
          <span class="goal-meta">${gymStats.sessionCount} / ${goals.weeklyGymSessions} sesi (${gymPct}%)</span>
        </div>
        <div class="goal-track"><div class="goal-fill gym" style="width:${gymPct}%"></div></div>
      </div>

      <div class="goal-item">
        <div class="goal-head">
          <span class="goal-title">Jarak Lari Minggu Ini</span>
          <span class="goal-meta">${formatDec(runWeek.totalDist, 2)} / ${formatDec(goals.weeklyRunKm)} km (${runWeekPct}%)</span>
        </div>
        <div class="goal-track"><div class="goal-fill run" style="width:${runWeekPct}%"></div></div>
      </div>

      <div class="goal-item">
        <div class="goal-head">
          <span class="goal-title">Jarak Lari Bulan Ini</span>
          <span class="goal-meta">${formatDec(runMonth.totalDist, 2)} / ${formatDec(goals.monthlyRunKm)} km (${runMonthPct}%)</span>
        </div>
        <div class="goal-track"><div class="goal-fill purple" style="width:${runMonthPct}%"></div></div>
      </div>

      <div class="goal-item">
        <div class="goal-head">
          <span class="goal-title">Target Berat Badan</span>
          <span class="goal-meta">${weightText}</span>
        </div>
        <div class="goal-track"><div class="goal-fill amber" style="width:${weightPct}%"></div></div>
      </div>
    `;
  }

  function renderRunPRs() {
    const container = document.getElementById("run-pr-grid");
    if (!container) return;

    const runs = StorageService.getRunLogs();
    if (runs.length === 0) {
      container.innerHTML = `<div class="empty-state" style="grid-column:1/-1;">Belum ada catatan lari untuk dihitung PR-nya.</div>`;
      return;
    }

    const withMetrics = runs.map((r) => {
      const secs = r.durationSeconds || (Number(r.durationMin) || 0) * 60 + (Number(r.durationSec) || 0);
      const dist = Number(r.distanceKm) || 0;
      const pace = dist > 0 && secs > 0 ? secs / dist : null;
      return { ...r, secs, dist, pace };
    });

    const longest = [...withMetrics].sort((a, b) => b.dist - a.dist)[0];
    const fastestPace = [...withMetrics]
      .filter((r) => r.pace !== null)
      .sort((a, b) => a.pace - b.pace)[0];
    const best5k = [...withMetrics]
      .filter((r) => r.dist >= 4.8 && r.pace !== null)
      .sort((a, b) => a.pace - b.pace)[0];
    const best10k = [...withMetrics]
      .filter((r) => r.dist >= 9.8 && r.pace !== null)
      .sort((a, b) => a.pace - b.pace)[0];

    const cards = [
      {
        name: "Lari Terjauh (Longest Run)",
        val: `${formatDec(longest.dist, 2)} km`,
        sub: `${StorageService.formatDateID(longest.date)} • ${RunModule.formatDuration(longest.secs)}`
      },
      {
        name: "Pace Tercepat (Fastest Pace)",
        val: fastestPace ? RunModule.formatPace(fastestPace.pace) : "--:-- /km",
        sub: fastestPace
          ? `${formatDec(fastestPace.dist, 2)} km pada ${StorageService.formatDateID(fastestPace.date)}`
          : "-"
      },
      {
        name: "Terbaik 5K+ (≥ 4,8 km)",
        val: best5k ? RunModule.formatPace(best5k.pace) : "Belum ada",
        sub: best5k
          ? `Est. 5K ${RunModule.formatDuration(best5k.pace * 5)} • ${StorageService.formatDateID(best5k.date)}`
          : "Catat lari minimal 5 km"
      },
      {
        name: "Terbaik 10K+ (≥ 9,8 km)",
        val: best10k ? RunModule.formatPace(best10k.pace) : "Belum ada",
        sub: best10k
          ? `Est. 10K ${RunModule.formatDuration(best10k.pace * 10)} • ${StorageService.formatDateID(best10k.date)}`
          : "Catat lari minimal 10 km"
      }
    ];

    container.innerHTML = cards
      .map(
        (c) => `
      <div class="pr-card">
        <div class="pr-name">${c.name}</div>
        <div class="pr-main-val run">${c.val}</div>
        <div class="pr-sub">${c.sub}</div>
      </div>
    `
      )
      .join("");
  }

  function renderGymPRs() {
    const container = document.getElementById("gym-pr-grid");
    if (!container) return;

    const logs = StorageService.getGymLogs();
    if (logs.length === 0) {
      container.innerHTML = `<div class="empty-state" style="grid-column:1/-1;">Belum ada catatan gym. Catat latihan di halaman Gym untuk melihat PR otomatis per gerakan.</div>`;
      return;
    }

    const prMap = {};
    logs.forEach((item) => {
      const key = String(item.exercise || "").trim();
      if (!key) return;
      const normKey = key.toLowerCase();
      const weight = GymModule.getEntryEffectiveWeight(item, false);
      const weightText = GymModule.formatWeightDetail(item.actualWeight, item.weightMode || "single");
      const sets = item.actualSets !== undefined ? Number(item.actualSets) : 1;
      const reps = Number(item.actualReps) || 0;
      const est1RM = estimate1RM(weight, reps);

      if (!prMap[normKey]) {
        prMap[normKey] = {
          name: key,
          split: item.split || "Push",
          maxWeight: weight,
          maxWeightLabel: weightText,
          maxWeightSets: sets,
          maxWeightReps: reps,
          maxWeightDate: item.date,
          best1RM: est1RM
        };
      } else {
        if (weight > prMap[normKey].maxWeight || (weight === prMap[normKey].maxWeight && reps > prMap[normKey].maxWeightReps)) {
          prMap[normKey].maxWeight = weight;
          prMap[normKey].maxWeightLabel = weightText;
          prMap[normKey].maxWeightSets = sets;
          prMap[normKey].maxWeightReps = reps;
          prMap[normKey].maxWeightDate = item.date;
        }
        if (est1RM > prMap[normKey].best1RM) {
          prMap[normKey].best1RM = est1RM;
        }
      }
    });

    const list = Object.values(prMap)
      .sort((a, b) => b.maxWeight - a.maxWeight)
      .slice(0, 8);

    container.innerHTML = list
      .map(
        (pr) => `
      <div class="pr-card">
        <div class="pr-name">${StorageService.escapeHtml(pr.name)}</div>
        <div class="pr-main-val">${StorageService.escapeHtml(pr.maxWeightLabel)} (${pr.maxWeightSets}×${pr.maxWeightReps})</div>
        <div class="pr-sub">Est. 1RM: <strong>${formatDec(pr.best1RM)} kg</strong> • ${StorageService.formatDateID(pr.maxWeightDate)}</div>
      </div>
    `
      )
      .join("");
  }

  function updateBodyDayDisplay() {
    const dateVal = document.getElementById("body-date").value;
    document.getElementById("body-day-auto").textContent = StorageService.getIndonesianDay(dateVal);
  }

  function resetBodyForm() {
    editingBodyId = null;
    document.getElementById("body-form").reset();
    document.getElementById("body-date").value = StorageService.getTodayISO();
    document.getElementById("body-form-title").textContent = "Catat Progres Berat Badan & Body Metrics";
    document.getElementById("body-submit-btn").textContent = "Simpan Catatan";
    document.getElementById("body-cancel-edit").style.display = "none";
    updateBodyDayDisplay();
  }

  function startEditBody(id) {
    const item = StorageService.getBodyLogs().find((b) => b.id === id);
    if (!item) return;

    editingBodyId = id;
    document.getElementById("body-date").value = item.date || StorageService.getTodayISO();
    document.getElementById("body-weight").value = item.weightKg ?? "";
    document.getElementById("body-fat").value = item.bodyFatPct ?? "";
    document.getElementById("body-waist").value = item.waistCm ?? "";
    document.getElementById("body-notes").value = item.notes || "";

    document.getElementById("body-form-title").textContent = "Edit Catatan Body Metrics";
    document.getElementById("body-submit-btn").textContent = "Perbarui Catatan";
    document.getElementById("body-cancel-edit").style.display = "inline-flex";
    updateBodyDayDisplay();
    document.getElementById("body-form-card").scrollIntoView({ behavior: "smooth" });
  }

  function confirmDeleteBody(id) {
    const item = StorageService.getBodyLogs().find((b) => b.id === id);
    if (!item) return;

    AppUI.openConfirmModal(
      "Hapus Catatan Body Metrics?",
      `Catatan berat badan ${formatDec(item.weightKg)} kg (${StorageService.formatDateID(item.date)}) akan dihapus.`,
      () => {
        StorageService.deleteBodyLog(id);
        if (editingBodyId === id) resetBodyForm();
        refreshAll();
        AppUI.showToast("Catatan body metrics dihapus.", "info");
      }
    );
  }

  function renderBodyHistory() {
    const tbody = document.getElementById("body-tbody");
    const countEl = document.getElementById("body-count");
    if (!tbody) return;

    const logs = [...StorageService.getBodyLogs()].sort((a, b) => {
      const d = String(b.date || "").localeCompare(String(a.date || ""));
      return d !== 0 ? d : String(b.createdAt || "").localeCompare(String(a.createdAt || ""));
    });

    if (countEl) countEl.textContent = `${logs.length} catatan`;

    if (logs.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="7" class="empty-state">
            Belum ada catatan berat badan. Catat secara rutin (mis. seminggu sekali) untuk memantau progres tubuhmu.
          </td>
        </tr>
      `;
      return;
    }

    tbody.innerHTML = logs
      .map((item, idx) => {
        const prev = logs[idx + 1];
        let diffHtml = `<span class="badge badge-neutral">Awal</span>`;
        if (prev) {
          const delta = (Number(item.weightKg) || 0) - (Number(prev.weightKg) || 0);
          if (Math.abs(delta) < 0.05) {
            diffHtml = `<span class="badge badge-neutral">0 kg</span>`;
          } else if (delta > 0) {
            diffHtml = `<span class="badge badge-warning">+${formatDec(delta)} kg</span>`;
          } else {
            diffHtml = `<span class="badge badge-success">${formatDec(delta)} kg</span>`;
          }
        }

        const dayName = item.day || StorageService.getIndonesianDay(item.date);
        return `
          <tr>
            <td class="nowrap">
              <div class="cell-primary">${StorageService.formatDateID(item.date)}</div>
              <div class="cell-sub">${StorageService.escapeHtml(dayName)}</div>
            </td>
            <td class="nowrap"><strong>${formatDec(item.weightKg)} kg</strong></td>
            <td class="nowrap">${diffHtml}</td>
            <td class="nowrap">${item.bodyFatPct ? formatDec(item.bodyFatPct) + "%" : "-"}</td>
            <td class="nowrap">${item.waistCm ? formatDec(item.waistCm) + " cm" : "-"}</td>
            <td>${item.notes ? StorageService.escapeHtml(item.notes) : '<span class="cell-sub">-</span>'}</td>
            <td class="nowrap">
              <div class="action-group">
                <button type="button" class="btn btn-sm btn-ghost" data-edit-body="${item.id}">Edit</button>
                <button type="button" class="btn btn-sm btn-danger" data-delete-body="${item.id}">Hapus</button>
              </div>
            </td>
          </tr>
        `;
      })
      .join("");

    tbody.querySelectorAll("[data-edit-body]").forEach((btn) => {
      btn.addEventListener("click", () => startEditBody(btn.dataset.editBody));
    });
    tbody.querySelectorAll("[data-delete-body]").forEach((btn) => {
      btn.addEventListener("click", () => confirmDeleteBody(btn.dataset.deleteBody));
    });
  }

  function refreshAll() {
    renderGoals();
    renderRunPRs();
    renderGymPRs();
    renderBodyHistory();
  }

  document.addEventListener("DOMContentLoaded", async () => {
    if (document.body.dataset.page !== "progress") return;
    const session = AuthService.requireAuth("../index.html");
    if (!session) return;

    AppUI.renderHeader({
      activePage: "progress",
      isSubPage: true,
      session,
      onDataRefresh: refreshAll
    });

    document.getElementById("body-date").addEventListener("change", updateBodyDayDisplay);
    document.getElementById("body-cancel-edit").addEventListener("click", resetBodyForm);

    document.getElementById("goals-form").addEventListener("submit", (e) => {
      e.preventDefault();
      StorageService.saveGoals({
        weeklyGymSessions: document.getElementById("goal-gym-week").value,
        weeklyRunKm: document.getElementById("goal-run-week").value,
        monthlyRunKm: document.getElementById("goal-run-month").value,
        targetWeightKg: document.getElementById("goal-weight").value
      });
      renderGoals();
      AppUI.showToast("Target mingguan & bulanan diperbarui!", "success");
    });

    document.getElementById("body-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const date = document.getElementById("body-date").value;
      const weightKg = Number(document.getElementById("body-weight").value) || 0;
      const bodyFatRaw = document.getElementById("body-fat").value;
      const waistRaw = document.getElementById("body-waist").value;
      const notes = document.getElementById("body-notes").value.trim();

      if (!date || weightKg <= 0) {
        AppUI.showToast("Tanggal dan berat badan wajib diisi.", "error");
        return;
      }

      const payload = {
        date,
        day: StorageService.getIndonesianDay(date),
        weightKg: Math.round(weightKg * 10) / 10,
        bodyFatPct: bodyFatRaw ? Math.round(Number(bodyFatRaw) * 10) / 10 : null,
        waistCm: waistRaw ? Math.round(Number(waistRaw) * 10) / 10 : null,
        notes
      };

      if (editingBodyId) {
        StorageService.updateBodyLog(editingBodyId, payload);
        AppUI.showToast("Catatan body metrics diperbarui.", "success");
      } else {
        StorageService.addBodyLog(payload);
        AppUI.showToast("Catatan berat badan disimpan!", "success");
      }

      resetBodyForm();
      refreshAll();
    });

    await StorageService.initDB();
    resetBodyForm();
    refreshAll();
  });

  global.ProgressModule = { estimate1RM, refreshAll };
})(window);
