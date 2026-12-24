/**
 * app.js
 * Pengendali halaman utama (index.html):
 * - Login & Logout berbasis ./data/user.json (SHA-256) + sessionStorage
 * - Dashboard Ringkasan (KPI Minggu Ini, Fokus Split Hari Ini, Progres Target, Aktivitas Terbaru)
 */
(function () {
  "use strict";

  function renderOverview() {
    const gymStats = GymModule.getWeeklyGymStats();
    const runStats = RunModule.getWeeklyRunStats();
    const goals = StorageService.getGoals();

    document.getElementById("ov-gym-sessions").textContent = gymStats.sessionCount;
    document.getElementById("ov-gym-sessions-sub").textContent =
      `${gymStats.exerciseCount} latihan • ${gymStats.achievedCount} tercapai`;

    document.getElementById("ov-gym-volume").textContent =
      `${gymStats.totalVolume.toLocaleString("id-ID", { maximumFractionDigits: 1 })} kg`;

    document.getElementById("ov-run-distance").textContent = `${RunModule.formatKm(runStats.totalDist)} km`;
    document.getElementById("ov-run-distance-sub").textContent = `${runStats.sessionCount} sesi lari minggu ini`;

    document.getElementById("ov-run-pace").textContent = RunModule.formatPace(runStats.avgPace);
    document.getElementById("ov-run-pace-sub").textContent = runStats.bestPace
      ? `Terbaik minggu ini: ${RunModule.formatPace(runStats.bestPace)}`
      : "Belum ada sesi minggu ini";

    // Fokus Split Hari Ini
    const todayISO = StorageService.getTodayISO();
    const todayName = StorageService.getIndonesianDay(todayISO);
    const todaySplitKey = StorageService.getWeeklySplit()[todayName] || "Rest";
    const preset = GymModule.SPLIT_PRESETS[todaySplitKey] || GymModule.SPLIT_PRESETS.Rest;

    document.getElementById("ov-today-date").textContent = `${todayName}, ${StorageService.formatDateID(todayISO)}`;
    const badgeEl = document.getElementById("ov-today-split-badge");
    badgeEl.className = `badge ${preset.badgeClass}`;
    badgeEl.textContent = preset.label;
    document.getElementById("ov-today-muscles").textContent = preset.muscles;

    // Progres Target Mingguan
    const gymPct = Math.min(100, Math.round((gymStats.sessionCount / goals.weeklyGymSessions) * 100));
    const runPct = Math.min(100, Math.round((runStats.totalDist / goals.weeklyRunKm) * 100));

    document.getElementById("ov-goals-strip").innerHTML = `
      <div class="goal-item">
        <div class="goal-head">
          <span class="goal-title">Target Sesi Gym Minggu Ini</span>
          <span class="goal-meta">${gymStats.sessionCount} / ${goals.weeklyGymSessions} sesi (${gymPct}%)</span>
        </div>
        <div class="goal-track"><div class="goal-fill gym" style="width:${gymPct}%"></div></div>
      </div>
      <div class="goal-item">
        <div class="goal-head">
          <span class="goal-title">Target Jarak Lari Minggu Ini</span>
          <span class="goal-meta">${RunModule.formatKm(runStats.totalDist)} / ${RunModule.formatKm(goals.weeklyRunKm)} km (${runPct}%)</span>
        </div>
        <div class="goal-track"><div class="goal-fill run" style="width:${runPct}%"></div></div>
      </div>
    `;

    // Referensi Rekap Bulan Terakhir
    const recapCard = document.getElementById("ov-last-recap-card");
    const recapTitle = document.getElementById("ov-last-recap-title");
    const recapBody = document.getElementById("ov-last-recap-body");
    const summaries = StorageService.getMonthlySummaries ? StorageService.getMonthlySummaries() : [];

    if (recapCard && recapBody) {
      if (summaries.length === 0) {
        recapCard.classList.add("hidden");
      } else {
        const last = summaries[0];
        recapCard.classList.remove("hidden");
        if (recapTitle) {
          recapTitle.textContent = `Referensi Rekap — ${last.label || StorageService.formatMonthLabelID(last.month)}`;
        }
        const weightStr =
          last.body && last.body.endWeightKg !== null
            ? `${Number(last.body.endWeightKg).toLocaleString("id-ID")} kg`
            : "-";
        recapBody.innerHTML = `
          <div class="recap-kpi-strip">
            <div class="recap-kpi-item">
              <div class="recap-kpi-label">Gym</div>
              <div class="recap-kpi-val">${last.gym ? last.gym.sessions : 0} sesi</div>
              <div class="recap-kpi-sub">Vol ${(last.gym ? last.gym.totalVolume : 0).toLocaleString("id-ID")} kg</div>
            </div>
            <div class="recap-kpi-item">
              <div class="recap-kpi-label">Kardio Gym</div>
              <div class="recap-kpi-val">${last.cardio ? last.cardio.totalMinutes : 0} mnt</div>
              <div class="recap-kpi-sub">${(last.cardio ? last.cardio.totalCalories : 0).toLocaleString("id-ID")} kkal</div>
            </div>
            <div class="recap-kpi-item">
              <div class="recap-kpi-label">Lari</div>
              <div class="recap-kpi-val">${RunModule.formatKm(last.run ? last.run.totalKm : 0)} km</div>
              <div class="recap-kpi-sub">Avg ${RunModule.formatPace(last.run ? last.run.avgPaceSec : null)}</div>
            </div>
            <div class="recap-kpi-item">
              <div class="recap-kpi-label">Body Akhir Bulan</div>
              <div class="recap-kpi-val">${weightStr}</div>
              <div class="recap-kpi-sub">${last.gym && last.gym.exerciseSnapshots ? last.gym.exerciseSnapshots.length : 0} ref. gerakan</div>
            </div>
          </div>
          ${last.evaluationNote ? `<div class="recap-eval-quote">"${StorageService.escapeHtml(last.evaluationNote)}"</div>` : ""}
        `;
      }
    }

    // Aktivitas Terbaru (Gabungan Gym, Kardio Gym, Lari & Body)
    const gymItems = StorageService.getGymLogs().map((item) => {
      const achieved = GymModule.isEntryAchieved(item);
      const sets = item.actualSets !== undefined ? Number(item.actualSets) : 1;
      const vol = GymModule.getEntryVolume(item);
      const weightText = GymModule.formatWeightDetail(item.actualWeight, item.weightMode || "single");
      const equipText = item.equipment ? ` • ${item.equipment}` : "";
      return {
        sortKey: `${item.date || ""}_${item.createdAt || ""}`,
        title: `${item.exercise || "Latihan Gym"}${item.toFailure ? " (To Failure)" : ""}`,
        meta: `${StorageService.formatDateID(item.date)} (${item.day || StorageService.getIndonesianDay(item.date)})${equipText} • ${sets}×${item.actualReps} reps @ ${weightText} • Vol ${vol.toLocaleString("id-ID")} kg`,
        badge: item.split || "Gym",
        badgeClass: (GymModule.SPLIT_PRESETS[item.split] && GymModule.SPLIT_PRESETS[item.split].badgeClass) || "badge-push",
        statusText: item.toFailure ? "To Failure" : achieved ? "Tercapai" : "Di bawah target",
        statusClass: item.toFailure ? "badge-failure" : achieved ? "badge-success" : "badge-warning"
      };
    });

    const cardioItems = StorageService.getCardioLogs().map((item) => ({
      sortKey: `${item.date || ""}_${item.createdAt || ""}`,
      title: `${item.mode || "Kardio Gym"} — ${item.durationMin} menit`,
      meta: `${StorageService.formatDateID(item.date)} (${item.day || StorageService.getIndonesianDay(item.date)}) • Incline ${item.inclinePct}% • ${item.speedKmh} km/jam`,
      badge: "Kardio",
      badgeClass: "badge-run-tempo",
      statusText: `${Number(item.calories || 0).toLocaleString("id-ID")} kkal`,
      statusClass: "badge-neutral"
    }));

    const runItems = StorageService.getRunLogs().map((item) => {
      const secs = item.durationSeconds || (Number(item.durationMin) || 0) * 60 + (Number(item.durationSec) || 0);
      const paceSec = item.distanceKm > 0 && secs > 0 ? secs / item.distanceKm : null;
      const comp = item.companion || "Sendiri";
      const compText = item.companionDetail ? `${comp}: ${item.companionDetail}` : comp;
      return {
        sortKey: `${item.date || ""}_${item.createdAt || ""}`,
        title: `${item.type || "Lari"} — ${RunModule.formatKm(item.distanceKm)} km`,
        meta: `${StorageService.formatDateID(item.date)} (${item.day || StorageService.getIndonesianDay(item.date)}) • ${compText} • Durasi ${RunModule.formatDuration(secs)}`,
        badge: "Lari",
        badgeClass: "badge-run-easy",
        statusText: RunModule.formatPace(paceSec),
        statusClass: "badge-neutral"
      };
    });

    const bodyItems = StorageService.getBodyLogs().map((item) => ({
      sortKey: `${item.date || ""}_${item.createdAt || ""}`,
      title: `Body Check — ${Number(item.weightKg || 0).toLocaleString("id-ID")} kg`,
      meta: `${StorageService.formatDateID(item.date)} (${item.day || StorageService.getIndonesianDay(item.date)})${item.bodyFatPct ? ` • BF ${item.bodyFatPct}%` : ""}${item.notes ? ` • ${item.notes}` : ""}`,
      badge: "Body",
      badgeClass: "badge-legs",
      statusText: `${Number(item.weightKg || 0).toLocaleString("id-ID")} kg`,
      statusClass: "badge-neutral"
    }));

    const combined = [...gymItems, ...cardioItems, ...runItems, ...bodyItems]
      .sort((a, b) => b.sortKey.localeCompare(a.sortKey))
      .slice(0, 8);

    const listEl = document.getElementById("ov-recent-list");
    if (combined.length === 0) {
      listEl.innerHTML = `
        <div class="empty-state">
          Belum ada aktivitas tercatat. Mulai dengan mencatat latihan di halaman <strong>Gym (PPL)</strong> atau <strong>Lari (Run)</strong>.
        </div>
      `;
      return;
    }

    listEl.innerHTML = combined
      .map(
        (act) => `
        <div class="activity-item">
          <div class="activity-main">
            <div class="activity-title-row">
              <span class="badge ${act.badgeClass}">${StorageService.escapeHtml(act.badge)}</span>
              <span class="activity-title">${StorageService.escapeHtml(act.title)}</span>
            </div>
            <div class="activity-meta">${StorageService.escapeHtml(act.meta)}</div>
          </div>
          <span class="badge ${act.statusClass}">${StorageService.escapeHtml(act.statusText)}</span>
        </div>
      `
      )
      .join("");
  }

  async function showAppView(session) {
    document.getElementById("login-view").classList.add("hidden");
    document.getElementById("app-view").classList.remove("hidden");

    AppUI.renderHeader({
      activePage: "overview",
      isSubPage: false,
      session,
      onDataRefresh: renderOverview,
      onLogout: () => {
        showLoginView();
        AppUI.showToast("Anda telah logout.", "info");
      }
    });

    await StorageService.initDB();
    renderOverview();
  }

  function showLoginView() {
    document.getElementById("app-view").classList.add("hidden");
    document.getElementById("login-view").classList.remove("hidden");

    const fileWarn = document.getElementById("file-protocol-warning");
    if (fileWarn) {
      fileWarn.classList.toggle("hidden", !AuthService.isFileProtocol());
    }

    const passInput = document.getElementById("login-password");
    if (passInput) passInput.value = "";
  }

  function bindLoginEvents() {
    const loginForm = document.getElementById("login-form");
    const loginErr = document.getElementById("login-error");
    const loginBtn = document.getElementById("login-submit");

    loginForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      loginErr.textContent = "";
      loginErr.classList.add("hidden");

      const username = document.getElementById("login-username").value;
      const password = document.getElementById("login-password").value;

      loginBtn.disabled = true;
      loginBtn.textContent = "Memverifikasi...";

      try {
        const session = await AuthService.login(username, password);
        await showAppView(session);
        AppUI.showToast(`Selamat datang kembali, ${session.displayName}!`, "success");
      } catch (err) {
        loginErr.textContent = err.message || "Gagal login.";
        loginErr.classList.remove("hidden");
      } finally {
        loginBtn.disabled = false;
        loginBtn.textContent = "Masuk Dashboard";
      }
    });

    const togglePass = document.getElementById("toggle-password");
    if (togglePass) {
      togglePass.addEventListener("click", () => {
        const input = document.getElementById("login-password");
        const isPassword = input.type === "password";
        input.type = isPassword ? "text" : "password";
        togglePass.textContent = isPassword ? "Sembunyikan" : "Lihat";
      });
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    if (document.body.dataset.page !== "overview") return;
    bindLoginEvents();

    const session = AuthService.getSession();
    if (session) {
      showAppView(session);
    } else {
      showLoginView();
    }
  });
})();
