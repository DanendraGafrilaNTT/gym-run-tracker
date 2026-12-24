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

  // =========================================================
  // REKAP & ARSIP BULANAN (MONTHLY SUMMARY)
  // =========================================================
  function getAvailableRawMonths() {
    const db = StorageService.loadDB();
    const months = new Set();
    [...db.gymLogs, ...db.cardioLogs, ...db.runLogs, ...db.bodyLogs].forEach((item) => {
      const d = String(item.date || "");
      if (/^\d{4}-\d{2}/.test(d)) months.add(d.slice(0, 7));
    });
    return Array.from(months).sort((a, b) => b.localeCompare(a));
  }

  function buildMonthlySummary(monthKey, evaluationNote = "") {
    const db = StorageService.loadDB();
    const prefix = `${monthKey}-`;

    const gymLogs = db.gymLogs
      .filter((i) => String(i.date || "").startsWith(prefix))
      .sort((a, b) => {
        const d = String(b.date || "").localeCompare(String(a.date || ""));
        return d !== 0 ? d : String(b.createdAt || "").localeCompare(String(a.createdAt || ""));
      });

    const cardioLogs = db.cardioLogs.filter((i) => String(i.date || "").startsWith(prefix));
    const runLogs = db.runLogs.filter((i) => String(i.date || "").startsWith(prefix));
    const bodyLogs = db.bodyLogs
      .filter((i) => String(i.date || "").startsWith(prefix))
      .sort((a, b) => String(a.date || "").localeCompare(String(b.date || "")));

    // Gym stats & latest snapshot per exercise
    const gymDates = new Set(gymLogs.map((i) => i.date).filter(Boolean));
    const gymTotalVolume = gymLogs.reduce((s, i) => s + GymModule.getEntryVolume(i), 0);
    const gymAchieved = gymLogs.filter((i) => GymModule.isEntryAchieved(i)).length;
    const splitCounts = { Push: 0, Pull: 0, Legs: 0 };
    const splitDates = { Push: new Set(), Pull: new Set(), Legs: new Set() };
    const snapMap = {};

    gymLogs.forEach((item) => {
      const sp = item.split || "Push";
      if (splitDates[sp] && item.date) splitDates[sp].add(item.date);

      const exName = String(item.exercise || "").trim();
      if (!exName) return;
      const key = exName.toLowerCase();
      const effW = GymModule.getEntryEffectiveWeight(item, false);
      const reps = Number(item.actualReps) || 0;
      const est1 = estimate1RM(effW, reps);

      if (!snapMap[key]) {
        const rec = GymModule.getProgressionRecommendation
          ? GymModule.getProgressionRecommendation(item)
          : { action: GymModule.isEntryAchieved(item) ? "increase" : "hold", label: GymModule.isEntryAchieved(item) ? "↑ Naik Beban" : "＝ Hold Beban" };

        snapMap[key] = {
          exercise: exName,
          split: sp,
          equipment: item.equipment || "Machine",
          weightMode: item.weightMode || "single",
          date: item.date,
          targetSets: item.targetSets !== undefined ? Number(item.targetSets) : 1,
          targetReps: Number(item.targetReps) || 0,
          targetWeight: Number(item.targetWeight) || 0,
          actualSets: item.actualSets !== undefined ? Number(item.actualSets) : 1,
          actualReps: reps,
          actualWeight: Number(item.actualWeight) || 0,
          effectiveWeight: effW,
          bestWeight: effW,
          bestWeightLabel: GymModule.formatWeightDetail(item.actualWeight, item.weightMode || "single"),
          bestSets: item.actualSets !== undefined ? Number(item.actualSets) : 1,
          bestReps: reps,
          best1RM: Math.round(est1 * 10) / 10,
          toFailure: Boolean(item.toFailure),
          nextAction: item.nextAction || "auto",
          recAction: rec.action,
          recLabel: rec.label,
          notes: item.notes || ""
        };
      } else {
        if (effW > snapMap[key].bestWeight) {
          snapMap[key].bestWeight = effW;
          snapMap[key].bestWeightLabel = GymModule.formatWeightDetail(item.actualWeight, item.weightMode || "single");
          snapMap[key].bestSets = item.actualSets !== undefined ? Number(item.actualSets) : 1;
          snapMap[key].bestReps = reps;
        }
        if (est1 > snapMap[key].best1RM) {
          snapMap[key].best1RM = Math.round(est1 * 10) / 10;
        }
      }
    });

    splitCounts.Push = splitDates.Push.size;
    splitCounts.Pull = splitDates.Pull.size;
    splitCounts.Legs = splitDates.Legs.size;

    // Cardio stats
    const cardioMinutes = cardioLogs.reduce((s, c) => s + (Number(c.durationMin) || 0), 0);
    const cardioCalories = cardioLogs.reduce((s, c) => s + (Number(c.calories) || 0), 0);
    const cardioDist = Math.round(
      cardioLogs.reduce((s, c) => s + (Number(c.distanceKm) || 0), 0) * 100
    ) / 100;

    // Run stats
    const runStats = RunModule.computeRunStats(runLogs);
    const runWithMetrics = runLogs.map((r) => {
      const secs = r.durationSeconds || (Number(r.durationMin) || 0) * 60 + (Number(r.durationSec) || 0);
      const dist = Number(r.distanceKm) || 0;
      const pace = dist > 0 && secs > 0 ? secs / dist : null;
      return { dist, secs, pace };
    });
    const longestKm = runWithMetrics.length ? Math.max(...runWithMetrics.map((r) => r.dist)) : 0;
    const best5k = runWithMetrics
      .filter((r) => r.dist >= 4.8 && r.pace !== null)
      .sort((a, b) => a.pace - b.pace)[0];
    const best10k = runWithMetrics
      .filter((r) => r.dist >= 9.8 && r.pace !== null)
      .sort((a, b) => a.pace - b.pace)[0];

    // Body stats
    const startW = bodyLogs.length ? Number(bodyLogs[0].weightKg) || null : null;
    const endW = bodyLogs.length ? Number(bodyLogs[bodyLogs.length - 1].weightKg) || null : null;
    const latestBody = bodyLogs.length ? bodyLogs[bodyLogs.length - 1] : null;

    return {
      month: monthKey,
      label: StorageService.formatMonthLabelID(monthKey),
      evaluationNote: String(evaluationNote || "").trim(),
      rawCounts: {
        gym: gymLogs.length,
        cardio: cardioLogs.length,
        run: runLogs.length,
        body: bodyLogs.length
      },
      gym: {
        sessions: gymDates.size,
        exercises: gymLogs.length,
        totalVolume: Math.round(gymTotalVolume * 100) / 100,
        achievedRate: gymLogs.length ? Math.round((gymAchieved / gymLogs.length) * 100) : 0,
        splitCounts,
        exerciseSnapshots: Object.values(snapMap)
      },
      cardio: {
        sessions: cardioLogs.length,
        totalMinutes: cardioMinutes,
        totalCalories: cardioCalories,
        totalDistanceKm: cardioDist
      },
      run: {
        sessions: runStats.sessionCount,
        totalKm: Math.round(runStats.totalDist * 100) / 100,
        totalSeconds: runStats.totalSecs,
        avgPaceSec: runStats.avgPace ? Math.round(runStats.avgPace * 10) / 10 : null,
        bestPaceSec: runStats.bestPace ? Math.round(runStats.bestPace * 10) / 10 : null,
        longestKm: Math.round(longestKm * 100) / 100,
        best5kPaceSec: best5k ? Math.round(best5k.pace * 10) / 10 : null,
        best10kPaceSec: best10k ? Math.round(best10k.pace * 10) / 10 : null
      },
      body: {
        count: bodyLogs.length,
        startWeightKg: startW,
        endWeightKg: endW,
        weightDeltaKg: startW !== null && endW !== null ? Math.round((endW - startW) * 10) / 10 : null,
        latestBodyFatPct: latestBody && latestBody.bodyFatPct ? Number(latestBody.bodyFatPct) : null,
        latestWaistCm: latestBody && latestBody.waistCm ? Number(latestBody.waistCm) : null
      }
    };
  }

  function renderMonthlyRecapSection() {
    const select = document.getElementById("recap-month-select");
    const previewBox = document.getElementById("recap-preview-box");
    const btnOnly = document.getElementById("btn-save-recap-only");
    const btnArchive = document.getElementById("btn-close-month-archive");
    if (!select || !previewBox) return;

    const months = getAvailableRawMonths();
    const prevSelected = select.value;

    if (months.length === 0) {
      select.innerHTML = `<option value="">Tidak ada log mentah yang perlu direkap</option>`;
      select.disabled = true;
      if (btnOnly) btnOnly.disabled = true;
      if (btnArchive) btnArchive.disabled = true;
      previewBox.innerHTML = `<div class="cell-sub">Semua log bulanan sudah diringkas atau belum ada catatan baru bulan ini.</div>`;
    } else {
      select.disabled = false;
      if (btnOnly) btnOnly.disabled = false;
      if (btnArchive) btnArchive.disabled = false;

      select.innerHTML = months
        .map((m) => `<option value="${m}">${StorageService.formatMonthLabelID(m)} (${m})</option>`)
        .join("");

      if (months.includes(prevSelected)) {
        select.value = prevSelected;
      }

      const selectedMonth = select.value;
      const summary = buildMonthlySummary(selectedMonth);
      const existing = StorageService.getMonthlySummaries().find((s) => s.month === selectedMonth);
      const noteInput = document.getElementById("recap-eval-note");
      if (noteInput && !noteInput.value && existing && existing.evaluationNote) {
        noteInput.value = existing.evaluationNote;
      }

      const totalRaw =
        summary.rawCounts.gym +
        summary.rawCounts.cardio +
        summary.rawCounts.run +
        summary.rawCounts.body;

      previewBox.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:10px;">
          <strong style="font-size:13.5px;">Preview Rekap ${StorageService.escapeHtml(summary.label)}</strong>
          <span class="badge badge-neutral">${totalRaw} catatan mentah → 1 ringkasan padat (${summary.gym.exerciseSnapshots.length} referensi gerakan)</span>
        </div>
        <div class="recap-kpi-strip">
          <div class="recap-kpi-item">
            <div class="recap-kpi-label">Gym</div>
            <div class="recap-kpi-val">${summary.gym.sessions} sesi</div>
            <div class="recap-kpi-sub">Vol ${formatDec(summary.gym.totalVolume, 0)} kg • P:${summary.gym.splitCounts.Push} Pu:${summary.gym.splitCounts.Pull} L:${summary.gym.splitCounts.Legs}</div>
          </div>
          <div class="recap-kpi-item">
            <div class="recap-kpi-label">Kardio Gym</div>
            <div class="recap-kpi-val">${summary.cardio.totalMinutes} mnt</div>
            <div class="recap-kpi-sub">${summary.cardio.sessions} sesi • ${formatDec(summary.cardio.totalCalories, 0)} kkal</div>
          </div>
          <div class="recap-kpi-item">
            <div class="recap-kpi-label">Lari</div>
            <div class="recap-kpi-val">${formatDec(summary.run.totalKm, 2)} km</div>
            <div class="recap-kpi-sub">${summary.run.sessions} sesi • Avg ${RunModule.formatPace(summary.run.avgPaceSec)}</div>
          </div>
          <div class="recap-kpi-item">
            <div class="recap-kpi-label">Berat Badan</div>
            <div class="recap-kpi-val">${summary.body.endWeightKg !== null ? formatDec(summary.body.endWeightKg) + " kg" : "-"}</div>
            <div class="recap-kpi-sub">${summary.body.weightDeltaKg !== null ? `Perubahan: ${summary.body.weightDeltaKg > 0 ? "+" : ""}${formatDec(summary.body.weightDeltaKg)} kg` : "Belum ada body log"}</div>
          </div>
        </div>
      `;
    }

    renderMonthlyArchiveList();
  }

  function renderMonthlyArchiveList() {
    const listEl = document.getElementById("recap-archive-list");
    const countEl = document.getElementById("recap-archive-count");
    if (!listEl) return;

    const summaries = StorageService.getMonthlySummaries();
    if (countEl) countEl.textContent = `${summaries.length} bulan`;

    if (summaries.length === 0) {
      listEl.innerHTML = `<div class="empty-state">Belum ada arsip rekap bulanan. Di akhir bulan, klik <strong>Simpan Rekap &amp; Bersihkan Log Bulan Ini</strong> agar data tetap ringan &amp; referensi bulan depan tersimpan.</div>`;
      return;
    }

    listEl.innerHTML = summaries
      .map((s) => {
        const snaps = (s.gym && Array.isArray(s.gym.exerciseSnapshots)) ? s.gym.exerciseSnapshots : [];
        const weightStr =
          s.body && s.body.endWeightKg !== null
            ? `${formatDec(s.body.endWeightKg)} kg${s.body.weightDeltaKg !== null ? ` (${s.body.weightDeltaKg > 0 ? "+" : ""}${formatDec(s.body.weightDeltaKg)} kg)` : ""}`
            : "-";

        return `
          <div class="recap-card">
            <div class="recap-card-head">
              <div>
                <div class="recap-card-title">${StorageService.escapeHtml(s.label || StorageService.formatMonthLabelID(s.month))}</div>
                <div class="cell-sub">Direkap ${s.savedAt ? StorageService.formatDateID(s.savedAt.slice(0, 10)) : "-"} • ${snaps.length} gerakan tersimpan sebagai referensi bulan berikutnya</div>
              </div>
              <button type="button" class="btn btn-danger btn-sm" data-delete-recap="${StorageService.escapeHtml(s.month)}">Hapus Rekap</button>
            </div>

            <div class="recap-kpi-strip">
              <div class="recap-kpi-item">
                <div class="recap-kpi-label">Gym</div>
                <div class="recap-kpi-val">${s.gym ? s.gym.sessions : 0} sesi (${s.gym ? s.gym.exercises : 0} latihan)</div>
                <div class="recap-kpi-sub">Vol ${formatDec(s.gym ? s.gym.totalVolume : 0, 0)} kg • Tercapai ${s.gym ? s.gym.achievedRate : 0}%</div>
              </div>
              <div class="recap-kpi-item">
                <div class="recap-kpi-label">Kardio Gym</div>
                <div class="recap-kpi-val">${s.cardio ? s.cardio.totalMinutes : 0} menit</div>
                <div class="recap-kpi-sub">${formatDec(s.cardio ? s.cardio.totalCalories : 0, 0)} kkal • ${s.cardio ? s.cardio.sessions : 0} sesi</div>
              </div>
              <div class="recap-kpi-item">
                <div class="recap-kpi-label">Lari</div>
                <div class="recap-kpi-val">${formatDec(s.run ? s.run.totalKm : 0, 2)} km</div>
                <div class="recap-kpi-sub">${s.run ? s.run.sessions : 0} sesi • Terbaik ${RunModule.formatPace(s.run ? s.run.bestPaceSec : null)}</div>
              </div>
              <div class="recap-kpi-item">
                <div class="recap-kpi-label">Body Akhir Bulan</div>
                <div class="recap-kpi-val">${weightStr}</div>
                <div class="recap-kpi-sub">${s.body && s.body.latestBodyFatPct ? `BF ${formatDec(s.body.latestBodyFatPct)}%` : "Body check"}</div>
              </div>
            </div>

            ${s.evaluationNote ? `<div class="recap-eval-quote">"${StorageService.escapeHtml(s.evaluationNote)}"</div>` : ""}

            ${
              snaps.length > 0
                ? `
              <details class="recap-details">
                <summary>Lihat Referensi Beban Terakhir per Gerakan (${snaps.length} gerakan)</summary>
                <div class="recap-snapshot-list">
                  ${snaps
                    .map(
                      (ex) => `
                    <div class="recap-snapshot-item">
                      <div style="display:flex; justify-content:space-between; gap:6px; align-items:center;">
                        <strong>${StorageService.escapeHtml(ex.exercise)}</strong>
                        <span class="badge ${ex.recAction === "increase" ? "badge-success" : ex.recAction === "deload" ? "badge-deload" : "badge-warning"}" style="font-size:10px;">${StorageService.escapeHtml(ex.recLabel || "Hold")}</span>
                      </div>
                      <div class="cell-sub" style="margin-top:3px;">${StorageService.escapeHtml(ex.split)} • ${ex.actualSets}×${ex.actualReps} @ ${StorageService.escapeHtml(GymModule.formatWeightDetail(ex.actualWeight, ex.weightMode || "single"))}</div>
                      ${ex.notes ? `<div class="cell-sub">"${StorageService.escapeHtml(ex.notes)}"</div>` : ""}
                    </div>
                  `
                    )
                    .join("")}
                </div>
              </details>
            `
                : ""
            }
          </div>
        `;
      })
      .join("");

    listEl.querySelectorAll("[data-delete-recap]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const monthKey = btn.dataset.deleteRecap;
        AppUI.openConfirmModal(
          "Hapus Arsip Rekap Bulanan?",
          `Rekap bulan ${StorageService.formatMonthLabelID(monthKey)} akan dihapus dari daftar arsip.`,
          () => {
            StorageService.deleteMonthlySummary(monthKey);
            refreshAll();
            AppUI.showToast("Arsip rekap bulanan dihapus.", "info");
          }
        );
      });
    });
  }

  function handleSaveRecap(clearLogs) {
    const select = document.getElementById("recap-month-select");
    const monthKey = select ? select.value : "";
    if (!monthKey) return;

    const evalNote = document.getElementById("recap-eval-note").value.trim();
    const autoBackup = document.getElementById("recap-auto-backup").checked;
    const summary = buildMonthlySummary(monthKey, evalNote);

    const executeSave = () => {
      if (clearLogs && autoBackup) {
        StorageService.downloadMonthArchiveJSON(monthKey);
      }
      StorageService.saveMonthlySummary(summary, { clearMonthLogs: clearLogs });
      document.getElementById("recap-eval-note").value = "";
      refreshAll();
      AppUI.showToast(
        clearLogs
          ? `Rekap ${summary.label} tersimpan & log mentah bulan tersebut dibersihkan! PR & referensi beban tetap aman.`
          : `Rekap ${summary.label} berhasil disimpan.`,
        "success"
      );
    };

    if (clearLogs) {
      const totalRaw =
        summary.rawCounts.gym +
        summary.rawCounts.cardio +
        summary.rawCounts.run +
        summary.rawCounts.body;
      AppUI.openConfirmModal(
        `Tutup & Bersihkan Log ${summary.label}?`,
        `${totalRaw} catatan mentah bulan ${summary.label} akan diringkas menjadi 1 Rekap Bulanan (PR & referensi beban terakhir semua gerakan tetap disimpan untuk bulan depan). ${autoBackup ? "File backup JSON akan otomatis diunduh lebih dulu." : ""}`,
        executeSave
      );
    } else {
      executeSave();
    }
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
    const summaries = StorageService.getMonthlySummaries();

    let longestVal = 0;
    let longestSub = "-";
    let fastestPaceVal = null;
    let fastestPaceSub = "-";
    let best5kVal = null;
    let best5kSub = "Catat lari minimal 5 km";
    let best10kVal = null;
    let best10kSub = "Catat lari minimal 10 km";

    runs.forEach((r) => {
      const secs = r.durationSeconds || (Number(r.durationMin) || 0) * 60 + (Number(r.durationSec) || 0);
      const dist = Number(r.distanceKm) || 0;
      const pace = dist > 0 && secs > 0 ? secs / dist : null;

      if (dist > longestVal) {
        longestVal = dist;
        longestSub = `${StorageService.formatDateID(r.date)} • ${RunModule.formatDuration(secs)}`;
      }
      if (pace !== null && (fastestPaceVal === null || pace < fastestPaceVal)) {
        fastestPaceVal = pace;
        fastestPaceSub = `${formatDec(dist, 2)} km pada ${StorageService.formatDateID(r.date)}`;
      }
      if (dist >= 4.8 && pace !== null && (best5kVal === null || pace < best5kVal)) {
        best5kVal = pace;
        best5kSub = `Est. 5K ${RunModule.formatDuration(pace * 5)} • ${StorageService.formatDateID(r.date)}`;
      }
      if (dist >= 9.8 && pace !== null && (best10kVal === null || pace < best10kVal)) {
        best10kVal = pace;
        best10kSub = `Est. 10K ${RunModule.formatDuration(pace * 10)} • ${StorageService.formatDateID(r.date)}`;
      }
    });

    // Gabungkan dengan Arsip Rekap Bulanan agar PR All-Time tidak pernah hilang
    summaries.forEach((s) => {
      if (!s.run) return;
      const lbl = s.label || StorageService.formatMonthLabelID(s.month);
      if (Number(s.run.longestKm) > longestVal) {
        longestVal = Number(s.run.longestKm);
        longestSub = `Arsip ${lbl}`;
      }
      if (s.run.bestPaceSec && (fastestPaceVal === null || s.run.bestPaceSec < fastestPaceVal)) {
        fastestPaceVal = Number(s.run.bestPaceSec);
        fastestPaceSub = `Arsip ${lbl}`;
      }
      if (s.run.best5kPaceSec && (best5kVal === null || s.run.best5kPaceSec < best5kVal)) {
        best5kVal = Number(s.run.best5kPaceSec);
        best5kSub = `Est. 5K ${RunModule.formatDuration(best5kVal * 5)} • Arsip ${lbl}`;
      }
      if (s.run.best10kPaceSec && (best10kVal === null || s.run.best10kPaceSec < best10kVal)) {
        best10kVal = Number(s.run.best10kPaceSec);
        best10kSub = `Est. 10K ${RunModule.formatDuration(best10kVal * 10)} • Arsip ${lbl}`;
      }
    });

    if (longestVal <= 0 && fastestPaceVal === null) {
      container.innerHTML = `<div class="empty-state" style="grid-column:1/-1;">Belum ada catatan lari untuk dihitung PR-nya.</div>`;
      return;
    }

    const cards = [
      {
        name: "Lari Terjauh (Longest Run)",
        val: `${formatDec(longestVal, 2)} km`,
        sub: longestSub
      },
      {
        name: "Pace Tercepat (Fastest Pace)",
        val: fastestPaceVal ? RunModule.formatPace(fastestPaceVal) : "--:-- /km",
        sub: fastestPaceSub
      },
      {
        name: "Terbaik 5K+ (≥ 4,8 km)",
        val: best5kVal ? RunModule.formatPace(best5kVal) : "Belum ada",
        sub: best5kSub
      },
      {
        name: "Terbaik 10K+ (≥ 9,8 km)",
        val: best10kVal ? RunModule.formatPace(best10kVal) : "Belum ada",
        sub: best10kSub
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
    const summaries = StorageService.getMonthlySummaries();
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
          maxWeightDate: StorageService.formatDateID(item.date),
          best1RM: est1RM
        };
      } else {
        if (weight > prMap[normKey].maxWeight || (weight === prMap[normKey].maxWeight && reps > prMap[normKey].maxWeightReps)) {
          prMap[normKey].maxWeight = weight;
          prMap[normKey].maxWeightLabel = weightText;
          prMap[normKey].maxWeightSets = sets;
          prMap[normKey].maxWeightReps = reps;
          prMap[normKey].maxWeightDate = StorageService.formatDateID(item.date);
        }
        if (est1RM > prMap[normKey].best1RM) {
          prMap[normKey].best1RM = est1RM;
        }
      }
    });

    // Gabungkan PR dari Arsip Rekap Bulanan agar PR All-Time tetap terjaga
    summaries.forEach((s) => {
      const snaps = s.gym && Array.isArray(s.gym.exerciseSnapshots) ? s.gym.exerciseSnapshots : [];
      const lbl = `Arsip ${s.label || StorageService.formatMonthLabelID(s.month)}`;
      snaps.forEach((ex) => {
        const name = String(ex.exercise || "").trim();
        if (!name) return;
        const normKey = name.toLowerCase();
        const w = Number(ex.bestWeight || ex.effectiveWeight) || 0;
        const est1 = Number(ex.best1RM) || estimate1RM(w, ex.bestReps || ex.actualReps || 1);
        const wLbl = ex.bestWeightLabel || GymModule.formatWeightDetail(ex.actualWeight, ex.weightMode || "single");

        if (!prMap[normKey]) {
          prMap[normKey] = {
            name,
            split: ex.split || "Push",
            maxWeight: w,
            maxWeightLabel: wLbl,
            maxWeightSets: ex.bestSets || ex.actualSets || 1,
            maxWeightReps: ex.bestReps || ex.actualReps || 0,
            maxWeightDate: lbl,
            best1RM: est1
          };
        } else {
          if (w > prMap[normKey].maxWeight) {
            prMap[normKey].maxWeight = w;
            prMap[normKey].maxWeightLabel = wLbl;
            prMap[normKey].maxWeightSets = ex.bestSets || ex.actualSets || 1;
            prMap[normKey].maxWeightReps = ex.bestReps || ex.actualReps || 0;
            prMap[normKey].maxWeightDate = lbl;
          }
          if (est1 > prMap[normKey].best1RM) {
            prMap[normKey].best1RM = est1;
          }
        }
      });
    });

    const list = Object.values(prMap)
      .sort((a, b) => b.maxWeight - a.maxWeight)
      .slice(0, 8);

    if (list.length === 0) {
      container.innerHTML = `<div class="empty-state" style="grid-column:1/-1;">Belum ada catatan gym. Catat latihan di halaman Gym untuk melihat PR otomatis per gerakan.</div>`;
      return;
    }

    container.innerHTML = list
      .map(
        (pr) => `
      <div class="pr-card">
        <div class="pr-name">${StorageService.escapeHtml(pr.name)}</div>
        <div class="pr-main-val">${StorageService.escapeHtml(pr.maxWeightLabel)} (${pr.maxWeightSets}×${pr.maxWeightReps})</div>
        <div class="pr-sub">Est. 1RM: <strong>${formatDec(pr.best1RM)} kg</strong> • ${StorageService.escapeHtml(pr.maxWeightDate)}</div>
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
    renderMonthlyRecapSection();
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

    const recapSelect = document.getElementById("recap-month-select");
    if (recapSelect) {
      recapSelect.addEventListener("change", () => {
        document.getElementById("recap-eval-note").value = "";
        renderMonthlyRecapSection();
      });
    }
    const btnRecapOnly = document.getElementById("btn-save-recap-only");
    if (btnRecapOnly) btnRecapOnly.addEventListener("click", () => handleSaveRecap(false));
    const btnRecapArchive = document.getElementById("btn-close-month-archive");
    if (btnRecapArchive) btnRecapArchive.addEventListener("click", () => handleSaveRecap(true));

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
