/**
 * gym.js
 * Modul Gym dengan Split Mingguan (Push / Pull / Legs / Rest),
 * input plan vs hasil (reps & kg), hitung volume & status pencapaian otomatis,
 * serta filter dan CRUD riwayat latihan.
 */
(function (global) {
  "use strict";

  const SPLIT_PRESETS = {
    Push: {
      label: "Push",
      muscles: "Dada, Bahu, Tricep",
      badgeClass: "badge-push",
      exercises: [
        "Bench Press",
        "Incline Dumbbell Press",
        "Overhead Press",
        "Lateral Raise",
        "Tricep Pushdown",
        "Dips"
      ]
    },
    Pull: {
      label: "Pull",
      muscles: "Punggung, Bicep",
      badgeClass: "badge-pull",
      exercises: [
        "Pull-Up",
        "Barbell Row",
        "Lat Pulldown",
        "Seated Cable Row",
        "Face Pull",
        "Barbell Curl"
      ]
    },
    Legs: {
      label: "Legs",
      muscles: "Kaki, Glutes, Betis",
      badgeClass: "badge-legs",
      exercises: [
        "Barbell Squat",
        "Romanian Deadlift",
        "Leg Press",
        "Bulgarian Split Squat",
        "Leg Curl",
        "Standing Calf Raise"
      ]
    },
    Rest: {
      label: "Rest / Opsional",
      muscles: "Pemulihan, Stretching, Mobilitas / Kardio Ringan",
      badgeClass: "badge-rest",
      exercises: [
        "Stretching & Mobilitas",
        "Core / Plank",
        "Foam Rolling"
      ]
    }
  };

  const WEEK_ORDER = [
    "Senin",
    "Selasa",
    "Rabu",
    "Kamis",
    "Jumat",
    "Sabtu",
    "Minggu"
  ];

  let editingGymId = null;
  let editingCardioId = null;
  let activePreset = "Push";
  let onDataChangedCallback = null;
  let initialized = false;

  // --- Estimasi Kalori Kardio Treadmill (ACSM Metabolic Equation) ---
  function getReferenceBodyWeightKg() {
    const bodyLogs = [...StorageService.getBodyLogs()].sort((a, b) =>
      String(b.date || "").localeCompare(String(a.date || ""))
    );
    if (bodyLogs.length > 0 && Number(bodyLogs[0].weightKg) > 0) {
      return { weightKg: Number(bodyLogs[0].weightKg), source: "Body Log" };
    }
    const goals = StorageService.getGoals();
    if (goals && Number(goals.targetWeightKg) > 0) {
      return { weightKg: Number(goals.targetWeightKg), source: "Target BB" };
    }
    return { weightKg: 70, source: "Default" };
  }

  function estimateCardioCalories(inclinePct, speedKmh, durationMin, mode) {
    const speed = Math.max(0, Number(speedKmh) || 0);
    const incline = Math.max(0, Number(inclinePct) || 0);
    const mins = Math.max(0, Number(durationMin) || 0);
    const ref = getReferenceBodyWeightKg();

    if (speed <= 0 || mins <= 0) {
      return { calories: 0, distanceKm: 0, weightKg: ref.weightKg, weightSource: ref.source };
    }

    const distanceKm = Math.round(((speed * mins) / 60) * 100) / 100;
    let met;

    if (mode === "Sepeda Statis") {
      // Estimasi MET sepeda statis berdasarkan kecepatan & resistensi/incline
      met = 4.0 + speed * 0.22 + incline * 0.12;
    } else if (mode === "Stairmaster / Elliptical") {
      met = 5.5 + speed * 0.3 + incline * 0.18;
    } else {
      // ACSM Treadmill Metabolic Equation
      const speedMetersPerMin = speed * (1000 / 60);
      const grade = incline / 100;
      const isRunning = mode === "Treadmill (Jog / Run)" || speed > 6.5;
      const vo2 = isRunning
        ? 3.5 + 0.2 * speedMetersPerMin + 0.9 * speedMetersPerMin * grade
        : 3.5 + 0.1 * speedMetersPerMin + 1.8 * speedMetersPerMin * grade;
      met = Math.max(1.5, vo2 / 3.5);
    }

    const kcalPerMin = (met * 3.5 * ref.weightKg) / 200;
    const calories = Math.round(kcalPerMin * mins);

    return {
      calories,
      distanceKm,
      weightKg: ref.weightKg,
      weightSource: ref.source
    };
  }

  function getEffectiveWeight(rawWeight, weightMode = "single") {
    const w = Math.max(0, Number(rawWeight) || 0);
    if (weightMode === "pair") {
      return Math.round(w * 2 * 100) / 100;
    }
    if (weightMode === "barbell20") {
      return w > 0 ? Math.round((w * 2 + 20) * 100) / 100 : 20;
    }
    return w;
  }

  function getEntryEffectiveWeight(item, useTarget = false) {
    const mode = item.weightMode || "single";
    const raw = useTarget ? item.targetWeight : item.actualWeight;
    return getEffectiveWeight(raw, mode);
  }

  function formatWeightDetail(rawWeight, weightMode = "single") {
    const raw = Math.max(0, Number(rawWeight) || 0);
    const eff = getEffectiveWeight(raw, weightMode);
    if (weightMode === "pair") {
      return `${formatNumber(eff)} kg (2×${formatNumber(raw)} kg)`;
    }
    if (weightMode === "barbell20") {
      return `${formatNumber(eff)} kg (2×${formatNumber(raw)} + 20 bar)`;
    }
    return `${formatNumber(eff)} kg`;
  }

  function calculateVolume(weightKg, reps, sets = 1, weightMode = "single") {
    const s = Number(sets) || 0;
    const r = Number(reps) || 0;
    const effW = getEffectiveWeight(weightKg, weightMode);
    return Math.round(s * r * effW * 100) / 100;
  }

  function getEntryVolume(item) {
    const sets = item.actualSets !== undefined ? Number(item.actualSets) : 1;
    const mode = item.weightMode || "single";
    return calculateVolume(item.actualWeight, item.actualReps, sets, mode);
  }

  function isTargetAchieved(
    targetSets,
    targetReps,
    targetWeight,
    actualSets,
    actualReps,
    actualWeight,
    weightMode = "single"
  ) {
    const tS = Number(targetSets) || 1;
    const tR = Number(targetReps) || 0;
    const tW = getEffectiveWeight(targetWeight, weightMode);
    const aS = Number(actualSets) || 0;
    const aR = Number(actualReps) || 0;
    const aW = getEffectiveWeight(actualWeight, weightMode);
    return aS >= tS && aR >= tR && aW >= tW && aS > 0 && aR > 0;
  }

  function isEntryAchieved(item) {
    const tS = item.targetSets !== undefined ? Number(item.targetSets) : 1;
    const aS = item.actualSets !== undefined ? Number(item.actualSets) : 1;
    const mode = item.weightMode || "single";
    return isTargetAchieved(
      tS,
      item.targetReps,
      item.targetWeight,
      aS,
      item.actualReps,
      item.actualWeight,
      mode
    );
  }

  function updateWeightModeLabels() {
    const modeEl = document.getElementById("gym-weight-mode");
    const targetLbl = document.getElementById("gym-target-weight-label");
    const actualLbl = document.getElementById("gym-actual-weight-label");
    const targetInp = document.getElementById("gym-target-weight");
    const actualInp = document.getElementById("gym-actual-weight");
    if (!modeEl || !targetLbl || !actualLbl) return;

    const mode = modeEl.value;
    if (mode === "pair") {
      targetLbl.textContent = "Target Beban / Sisi (kg × 2)";
      actualLbl.textContent = "Beban / Sisi Terangkat (kg × 2)";
      if (targetInp) targetInp.placeholder = "Contoh: 4 (jadi 2×4 = 8 kg)";
      if (actualInp) actualInp.placeholder = "Contoh: 4 (jadi 2×4 = 8 kg)";
    } else if (mode === "barbell20") {
      targetLbl.textContent = "Target Plat / Sisi (×2 + 20 kg)";
      actualLbl.textContent = "Plat / Sisi Terangkat (×2 + 20 kg)";
      if (targetInp) targetInp.placeholder = "Contoh: 10 (jadi 40 kg)";
      if (actualInp) actualInp.placeholder = "Contoh: 10 (jadi 40 kg)";
    } else {
      targetLbl.textContent = "Target Beban (kg)";
      actualLbl.textContent = "Beban Terangkat (kg)";
      if (targetInp) targetInp.placeholder = "Contoh: 30";
      if (actualInp) actualInp.placeholder = "Contoh: 30";
    }
  }

  function formatNumber(num) {
    return (Number(num) || 0).toLocaleString("id-ID", {
      maximumFractionDigits: 2
    });
  }

  function getSplitBadgeClass(split) {
    return (SPLIT_PRESETS[split] && SPLIT_PRESETS[split].badgeClass) || "badge-rest";
  }

  function updateGymDayDisplay() {
    const dateInput = document.getElementById("gym-date");
    const dayEl = document.getElementById("gym-day-auto");
    if (!dateInput || !dayEl) return;
    const dayName = StorageService.getIndonesianDay(dateInput.value);
    dayEl.textContent = dayName;
  }

  function updateGymLivePreview() {
    const equipment = document.getElementById("gym-equipment").value || "Machine";
    const weightMode = document.getElementById("gym-weight-mode").value || "single";
    const targetSets = Number(document.getElementById("gym-target-sets").value) || 0;
    const targetReps = Number(document.getElementById("gym-target-reps").value) || 0;
    const targetWeight = Number(document.getElementById("gym-target-weight").value) || 0;
    const actualSets = Number(document.getElementById("gym-actual-sets").value) || 0;
    const actualReps = Number(document.getElementById("gym-actual-reps").value) || 0;
    const actualWeight = Number(document.getElementById("gym-actual-weight").value) || 0;

    const volume = calculateVolume(actualWeight, actualReps, actualSets, weightMode);
    const achieved = isTargetAchieved(
      targetSets,
      targetReps,
      targetWeight,
      actualSets,
      actualReps,
      actualWeight,
      weightMode
    );

    const volEl = document.getElementById("gym-preview-volume");
    const formulaEl = document.getElementById("gym-preview-formula");
    const statusEl = document.getElementById("gym-preview-status");
    const failEl = document.getElementById("gym-preview-failure");
    const failCheckbox = document.getElementById("gym-failure");

    if (failEl && failCheckbox) {
      failEl.classList.toggle("hidden", !failCheckbox.checked);
    }

    if (volEl) {
      volEl.textContent = `${formatNumber(volume)} kg`;
    }
    if (formulaEl) {
      const totalReps = actualSets * actualReps;
      const weightText = formatWeightDetail(actualWeight, weightMode);
      formulaEl.textContent = `${formatNumber(actualSets)} set × ${formatNumber(actualReps)} reps (${formatNumber(totalReps)} reps) × ${weightText} • ${equipment}`;
    }
    if (statusEl) {
      if (actualReps === 0 && actualWeight === 0 && targetReps === 0 && targetWeight === 0) {
        statusEl.className = "badge badge-neutral";
        statusEl.textContent = "Menunggu input";
      } else if (achieved) {
        statusEl.className = "badge badge-success";
        statusEl.textContent = "Tercapai";
      } else {
        statusEl.className = "badge badge-warning";
        statusEl.textContent = "Di bawah target";
      }
    }
  }

  function renderPresetCards() {
    const container = document.getElementById("gym-preset-grid");
    const restHint = document.getElementById("gym-rest-hint");
    if (!container) return;

    container.innerHTML = Object.keys(SPLIT_PRESETS)
      .map((key) => {
        const preset = SPLIT_PRESETS[key];
        const isActive = activePreset === key;
        return `
          <button
            type="button"
            class="preset-card ${isActive ? "active" : ""}"
            data-preset="${key}"
          >
            <div class="preset-head">
              <span class="badge ${preset.badgeClass}">${preset.label}</span>
              ${isActive ? '<span class="preset-active-dot">Aktif</span>' : ""}
            </div>
            <div class="preset-desc">${preset.muscles}</div>
          </button>
        `;
      })
      .join("");

    container.querySelectorAll(".preset-card").forEach((btn) => {
      btn.addEventListener("click", () => {
        selectPreset(btn.dataset.preset);
      });
    });

    if (restHint) {
      restHint.style.display = activePreset === "Rest" ? "block" : "none";
    }

    renderExerciseChips();
  }

  function renderExerciseChips() {
    const chipWrap = document.getElementById("gym-exercise-chips");
    if (!chipWrap) return;

    const preset = SPLIT_PRESETS[activePreset] || SPLIT_PRESETS.Push;
    chipWrap.innerHTML = preset.exercises
      .map(
        (name) =>
          `<button type="button" class="chip-btn" data-exercise="${StorageService.escapeHtml(name)}">${StorageService.escapeHtml(name)}</button>`
      )
      .join("");

    chipWrap.querySelectorAll(".chip-btn").forEach((chip) => {
      chip.addEventListener("click", () => {
        const input = document.getElementById("gym-exercise");
        if (input) {
          input.value = chip.dataset.exercise;
          input.focus();
        }
      });
    });
  }

  function selectPreset(presetKey) {
    if (!SPLIT_PRESETS[presetKey]) return;
    activePreset = presetKey;

    const splitSelect = document.getElementById("gym-split");
    if (splitSelect && (presetKey === "Push" || presetKey === "Pull" || presetKey === "Legs")) {
      splitSelect.value = presetKey;
    }

    renderPresetCards();
  }

  function renderWeeklySchedule() {
    const container = document.getElementById("gym-weekly-strip");
    if (!container) return;

    const weeklySplit = StorageService.getWeeklySplit();
    const todayName = StorageService.getIndonesianDay(StorageService.getTodayISO());

    container.innerHTML = WEEK_ORDER.map((day) => {
      const splitKey = weeklySplit[day] || "Rest";
      const preset = SPLIT_PRESETS[splitKey] || SPLIT_PRESETS.Rest;
      const isToday = day === todayName;
      return `
        <div class="week-day-card ${isToday ? "is-today" : ""}" data-day="${day}" data-split="${splitKey}">
          <div class="week-day-top">
            <span class="week-day-name">${day.slice(0, 3)}</span>
            ${isToday ? '<span class="today-pill">Hari ini</span>' : ""}
          </div>
          <select class="week-day-select" data-day="${day}" aria-label="Split hari ${day}">
            <option value="Push" ${splitKey === "Push" ? "selected" : ""}>Push</option>
            <option value="Pull" ${splitKey === "Pull" ? "selected" : ""}>Pull</option>
            <option value="Legs" ${splitKey === "Legs" ? "selected" : ""}>Legs</option>
            <option value="Rest" ${splitKey === "Rest" ? "selected" : ""}>Rest</option>
          </select>
          <span class="badge ${preset.badgeClass} week-day-badge">${preset.label}</span>
        </div>
      `;
    }).join("");

    container.querySelectorAll(".week-day-select").forEach((sel) => {
      sel.addEventListener("change", (e) => {
        const current = StorageService.getWeeklySplit();
        current[e.target.dataset.day] = e.target.value;
        StorageService.saveWeeklySplit(current);
        selectPreset(e.target.value);
        renderWeeklySchedule();
        notifyChange();
        if (global.AppUI && global.AppUI.showToast) {
          global.AppUI.showToast(`Jadwal ${e.target.dataset.day} diubah ke ${e.target.value}.`, "info");
        }
      });
    });

    container.querySelectorAll(".week-day-card").forEach((card) => {
      card.addEventListener("click", (e) => {
        if (e.target.tagName === "SELECT") return;
        selectPreset(card.dataset.split);
      });
    });
  }

  function resetGymForm() {
    editingGymId = null;
    const form = document.getElementById("gym-form");
    if (form) form.reset();

    const dateInput = document.getElementById("gym-date");
    if (dateInput) dateInput.value = StorageService.getTodayISO();

    const targetSetsInput = document.getElementById("gym-target-sets");
    const actualSetsInput = document.getElementById("gym-actual-sets");
    if (targetSetsInput) targetSetsInput.value = 3;
    if (actualSetsInput) actualSetsInput.value = 3;

    const equipInput = document.getElementById("gym-equipment");
    const modeInput = document.getElementById("gym-weight-mode");
    if (equipInput) equipInput.value = "Machine";
    if (modeInput) modeInput.value = "single";
    updateWeightModeLabels();

    const todayName = StorageService.getIndonesianDay(StorageService.getTodayISO());
    const todaySplit = StorageService.getWeeklySplit()[todayName];
    const defaultSplit =
      todaySplit === "Push" || todaySplit === "Pull" || todaySplit === "Legs"
        ? todaySplit
        : "Push";

    const splitSelect = document.getElementById("gym-split");
    if (splitSelect) splitSelect.value = defaultSplit;
    activePreset = todaySplit || "Push";

    const titleEl = document.getElementById("gym-form-title");
    const submitBtn = document.getElementById("gym-submit-btn");
    const cancelBtn = document.getElementById("gym-cancel-edit");

    if (titleEl) titleEl.textContent = "Catat Latihan Gym";
    if (submitBtn) submitBtn.textContent = "Simpan Latihan";
    if (cancelBtn) cancelBtn.style.display = "none";

    updateGymDayDisplay();
    renderPresetCards();
    updateGymLivePreview();
  }

  function startEditGym(id) {
    const item = StorageService.getGymLogs().find((log) => log.id === id);
    if (!item) return;

    editingGymId = id;
    document.getElementById("gym-date").value = item.date || StorageService.getTodayISO();
    document.getElementById("gym-split").value = item.split || "Push";
    document.getElementById("gym-exercise").value = item.exercise || "";
    document.getElementById("gym-equipment").value = item.equipment || "Machine";
    document.getElementById("gym-weight-mode").value = item.weightMode || "single";
    updateWeightModeLabels();
    document.getElementById("gym-target-sets").value = item.targetSets ?? 1;
    document.getElementById("gym-target-reps").value = item.targetReps ?? "";
    document.getElementById("gym-target-weight").value = item.targetWeight ?? "";
    document.getElementById("gym-actual-sets").value = item.actualSets ?? 1;
    document.getElementById("gym-actual-reps").value = item.actualReps ?? "";
    document.getElementById("gym-actual-weight").value = item.actualWeight ?? "";
    document.getElementById("gym-failure").checked = Boolean(item.toFailure);
    document.getElementById("gym-notes").value = item.notes || "";

    activePreset = item.split || "Push";
    document.getElementById("gym-form-title").textContent = "Edit Latihan Gym";
    document.getElementById("gym-submit-btn").textContent = "Perbarui Latihan";
    document.getElementById("gym-cancel-edit").style.display = "inline-flex";

    updateGymDayDisplay();
    renderPresetCards();
    updateGymLivePreview();

    document.getElementById("gym-form-card").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function handleGymSubmit(e) {
    e.preventDefault();

    const date = document.getElementById("gym-date").value;
    const split = document.getElementById("gym-split").value;
    const exercise = document.getElementById("gym-exercise").value.trim();
    const equipment = document.getElementById("gym-equipment").value || "Machine";
    const weightMode = document.getElementById("gym-weight-mode").value || "single";
    const targetSets = Math.max(1, Number(document.getElementById("gym-target-sets").value) || 1);
    const targetReps = Number(document.getElementById("gym-target-reps").value) || 0;
    const targetWeight = Number(document.getElementById("gym-target-weight").value) || 0;
    const actualSets = Math.max(0, Number(document.getElementById("gym-actual-sets").value) || 0);
    const actualReps = Number(document.getElementById("gym-actual-reps").value) || 0;
    const actualWeight = Number(document.getElementById("gym-actual-weight").value) || 0;
    const toFailure = Boolean(document.getElementById("gym-failure").checked);
    const notes = document.getElementById("gym-notes").value.trim();

    if (!date || !exercise) {
      if (global.AppUI && global.AppUI.showToast) {
        global.AppUI.showToast("Tanggal dan Nama Gerakan wajib diisi.", "error");
      }
      return;
    }

    const effectiveTargetWeight = getEffectiveWeight(targetWeight, weightMode);
    const effectiveActualWeight = getEffectiveWeight(actualWeight, weightMode);

    const payload = {
      date,
      day: StorageService.getIndonesianDay(date),
      split,
      exercise,
      equipment,
      weightMode,
      targetSets,
      targetReps,
      targetWeight,
      effectiveTargetWeight,
      actualSets,
      actualReps,
      actualWeight,
      effectiveActualWeight,
      toFailure,
      volume: calculateVolume(actualWeight, actualReps, actualSets, weightMode),
      achieved: isTargetAchieved(
        targetSets,
        targetReps,
        targetWeight,
        actualSets,
        actualReps,
        actualWeight,
        weightMode
      ),
      notes
    };

    if (editingGymId) {
      StorageService.updateGymLog(editingGymId, payload);
      if (global.AppUI && global.AppUI.showToast) {
        global.AppUI.showToast(`Latihan "${exercise}" berhasil diperbarui.`, "success");
      }
    } else {
      StorageService.addGymLog(payload);
      if (global.AppUI && global.AppUI.showToast) {
        global.AppUI.showToast(`Latihan "${exercise}" berhasil disimpan!`, "success");
      }
    }

    resetGymForm();
    renderGymHistory();
    notifyChange();
  }

  function confirmDeleteGym(id) {
    const item = StorageService.getGymLogs().find((log) => log.id === id);
    if (!item) return;

    const doDelete = () => {
      StorageService.deleteGymLog(id);
      if (editingGymId === id) resetGymForm();
      renderGymHistory();
      notifyChange();
      if (global.AppUI && global.AppUI.showToast) {
        global.AppUI.showToast(`Latihan "${item.exercise}" dihapus.`, "info");
      }
    };

    if (global.AppUI && global.AppUI.openConfirmModal) {
      global.AppUI.openConfirmModal(
        "Hapus Catatan Gym?",
        `Data "${item.exercise}" (${StorageService.formatDateID(item.date)}) akan dihapus permanen dari penyimpanan lokal.`,
        doDelete
      );
    } else if (confirm(`Hapus latihan "${item.exercise}"?`)) {
      doDelete();
    }
  }

  function renderGymHistory() {
    const tbody = document.getElementById("gym-tbody");
    const countEl = document.getElementById("gym-filter-count");
    if (!tbody) return;

    const allLogs = StorageService.getGymLogs().sort((a, b) => {
      const dateCmp = String(b.date || "").localeCompare(String(a.date || ""));
      if (dateCmp !== 0) return dateCmp;
      return String(b.createdAt || "").localeCompare(String(a.createdAt || ""));
    });

    const dateFilter = document.getElementById("gym-filter-date").value;
    const splitFilter = document.getElementById("gym-filter-split").value;
    const equipFilter = document.getElementById("gym-filter-equipment")
      ? document.getElementById("gym-filter-equipment").value
      : "";
    const searchKeyword = document.getElementById("gym-filter-search").value.trim().toLowerCase();

    const filtered = allLogs.filter((item) => {
      if (dateFilter && item.date !== dateFilter) return false;
      if (splitFilter && item.split !== splitFilter) return false;
      if (equipFilter && (item.equipment || "Machine") !== equipFilter) return false;
      if (searchKeyword) {
        const hay = `${item.exercise || ""} ${item.equipment || ""} ${item.notes || ""}`.toLowerCase();
        if (!hay.includes(searchKeyword)) return false;
      }
      return true;
    });

    if (countEl) {
      const totalVol = filtered.reduce((sum, item) => sum + getEntryVolume(item), 0);
      countEl.textContent = `${filtered.length} latihan • Total volume ${formatNumber(totalVol)} kg`;
    }

    if (filtered.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="7" class="empty-state">
            Belum ada catatan latihan yang cocok. Gunakan form di atas untuk mencatat latihan pertamamu.
          </td>
        </tr>
      `;
      return;
    }

    tbody.innerHTML = filtered
      .map((item) => {
        const tSets = item.targetSets !== undefined ? Number(item.targetSets) : 1;
        const aSets = item.actualSets !== undefined ? Number(item.actualSets) : 1;
        const mode = item.weightMode || "single";
        const vol = getEntryVolume(item);
        const achieved = isEntryAchieved(item);
        const dayName = item.day || StorageService.getIndonesianDay(item.date);
        const targetWeightText = formatWeightDetail(item.targetWeight, mode);
        const actualWeightText = formatWeightDetail(item.actualWeight, mode);

        return `
          <tr>
            <td class="nowrap">
              <div class="cell-primary">${StorageService.escapeHtml(StorageService.formatDateID(item.date))}</div>
              <div class="cell-sub">${StorageService.escapeHtml(dayName)}</div>
            </td>
            <td>
              <div style="display:flex; flex-direction:column; align-items:flex-start; gap:4px;">
                <span class="badge ${getSplitBadgeClass(item.split)}">${StorageService.escapeHtml(item.split)}</span>
                ${item.equipment ? `<span class="badge badge-neutral" style="font-size:10.5px;">${StorageService.escapeHtml(item.equipment)}</span>` : ""}
              </div>
            </td>
            <td>
              <div class="cell-primary">
                ${StorageService.escapeHtml(item.exercise)}
                ${item.toFailure ? '<span class="badge badge-failure" style="margin-left:6px;">To Failure</span>' : ""}
              </div>
              ${item.notes ? `<div class="cell-sub">${StorageService.escapeHtml(item.notes)}</div>` : ""}
            </td>
            <td class="nowrap">
              <div class="cell-primary">${formatNumber(tSets)} × ${formatNumber(item.targetReps)} reps</div>
              <div class="cell-sub">@ ${StorageService.escapeHtml(targetWeightText)}</div>
            </td>
            <td class="nowrap">
              <div class="cell-primary">${formatNumber(aSets)} × ${formatNumber(item.actualReps)} reps @ ${StorageService.escapeHtml(actualWeightText)}</div>
              <div class="cell-sub">Vol: <strong>${formatNumber(vol)}</strong> kg (${formatNumber(aSets * (Number(item.actualReps) || 0))} total reps)</div>
            </td>
            <td>
              <span class="badge ${achieved ? "badge-success" : "badge-warning"}">
                ${achieved ? "Tercapai" : "Di bawah target"}
              </span>
            </td>
            <td class="nowrap">
              <div class="action-group">
                <button type="button" class="btn btn-sm btn-ghost" data-edit-gym="${item.id}">Edit</button>
                <button type="button" class="btn btn-sm btn-danger" data-delete-gym="${item.id}">Hapus</button>
              </div>
            </td>
          </tr>
        `;
      })
      .join("");

    tbody.querySelectorAll("[data-edit-gym]").forEach((btn) => {
      btn.addEventListener("click", () => startEditGym(btn.dataset.editGym));
    });
    tbody.querySelectorAll("[data-delete-gym]").forEach((btn) => {
      btn.addEventListener("click", () => confirmDeleteGym(btn.dataset.deleteGym));
    });
  }

  // =========================================================
  // BAGIAN KARDIO SESI GYM
  // =========================================================
  function updateCardioDayDisplay() {
    const dateInput = document.getElementById("cardio-date");
    const dayEl = document.getElementById("cardio-day-auto");
    if (!dateInput || !dayEl) return;
    dayEl.textContent = StorageService.getIndonesianDay(dateInput.value);
  }

  function updateCardioPreview() {
    const modeEl = document.getElementById("cardio-mode");
    if (!modeEl) return;

    const mode = modeEl.value;
    const incline = Number(document.getElementById("cardio-incline").value) || 0;
    const speed = Number(document.getElementById("cardio-speed").value) || 0;
    const duration = Number(document.getElementById("cardio-duration").value) || 0;
    const manualRaw = document.getElementById("cardio-calories").value.trim();

    const est = estimateCardioCalories(incline, speed, duration, mode);
    const hasManual = manualRaw !== "" && Number(manualRaw) >= 0;
    const displayCal = hasManual ? Math.round(Number(manualRaw)) : est.calories;

    const calEl = document.getElementById("cardio-preview-cal");
    const metaEl = document.getElementById("cardio-preview-meta");
    const distEl = document.getElementById("cardio-preview-dist");

    if (calEl) calEl.textContent = `${formatNumber(displayCal)} kkal`;
    if (metaEl) {
      metaEl.textContent = hasManual
        ? `Input manual (estimasi ACSM: ~${formatNumber(est.calories)} kkal)`
        : `Otomatis ACSM • acuan BB ${formatNumber(est.weightKg)} kg (${est.weightSource})`;
    }
    if (distEl) {
      distEl.textContent = `${est.distanceKm.toFixed(2).replace(".", ",")} km`;
    }
  }

  function resetCardioForm() {
    editingCardioId = null;
    const form = document.getElementById("cardio-form");
    if (!form) return;
    form.reset();

    document.getElementById("cardio-date").value = StorageService.getTodayISO();
    document.getElementById("cardio-mode").value = "Treadmill (Incline Walk)";
    document.getElementById("cardio-incline").value = 12;
    document.getElementById("cardio-speed").value = 4.5;
    document.getElementById("cardio-duration").value = 20;
    document.getElementById("cardio-calories").value = "";

    document.getElementById("cardio-form-title").textContent = "Catat Kardio Gym";
    document.getElementById("cardio-submit-btn").textContent = "Simpan Kardio";
    document.getElementById("cardio-cancel-edit").style.display = "none";

    updateCardioDayDisplay();
    updateCardioPreview();
  }

  function startEditCardio(id) {
    const item = StorageService.getCardioLogs().find((c) => c.id === id);
    if (!item) return;

    editingCardioId = id;
    document.getElementById("cardio-date").value = item.date || StorageService.getTodayISO();
    document.getElementById("cardio-mode").value = item.mode || "Treadmill (Incline Walk)";
    document.getElementById("cardio-incline").value = item.inclinePct ?? 0;
    document.getElementById("cardio-speed").value = item.speedKmh ?? 4.5;
    document.getElementById("cardio-duration").value = item.durationMin ?? 20;
    document.getElementById("cardio-calories").value = item.caloriesManual ? item.calories : "";
    document.getElementById("cardio-notes").value = item.notes || "";

    document.getElementById("cardio-form-title").textContent = "Edit Kardio Gym";
    document.getElementById("cardio-submit-btn").textContent = "Perbarui Kardio";
    document.getElementById("cardio-cancel-edit").style.display = "inline-flex";

    updateCardioDayDisplay();
    updateCardioPreview();
    document.getElementById("cardio-form-card").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function handleCardioSubmit(e) {
    e.preventDefault();

    const date = document.getElementById("cardio-date").value;
    const mode = document.getElementById("cardio-mode").value;
    const inclinePct = Math.max(0, Number(document.getElementById("cardio-incline").value) || 0);
    const speedKmh = Math.max(0, Number(document.getElementById("cardio-speed").value) || 0);
    const durationMin = Math.max(0, Number(document.getElementById("cardio-duration").value) || 0);
    const manualRaw = document.getElementById("cardio-calories").value.trim();
    const notes = document.getElementById("cardio-notes").value.trim();

    if (!date || speedKmh <= 0 || durationMin <= 0) {
      if (global.AppUI && global.AppUI.showToast) {
        global.AppUI.showToast("Tanggal, kecepatan (> 0), dan durasi (> 0 menit) wajib diisi.", "error");
      }
      return;
    }

    const est = estimateCardioCalories(inclinePct, speedKmh, durationMin, mode);
    const caloriesManual = manualRaw !== "" && Number(manualRaw) >= 0;
    const calories = caloriesManual ? Math.round(Number(manualRaw)) : est.calories;

    const payload = {
      date,
      day: StorageService.getIndonesianDay(date),
      mode,
      inclinePct,
      speedKmh,
      durationMin,
      distanceKm: est.distanceKm,
      calories,
      caloriesManual,
      notes
    };

    if (editingCardioId) {
      StorageService.updateCardioLog(editingCardioId, payload);
      if (global.AppUI && global.AppUI.showToast) {
        global.AppUI.showToast("Catatan kardio gym diperbarui.", "success");
      }
    } else {
      StorageService.addCardioLog(payload);
      if (global.AppUI && global.AppUI.showToast) {
        global.AppUI.showToast(
          `Kardio ${durationMin} mnt (${formatNumber(calories)} kkal) tersimpan!`,
          "success"
        );
      }
    }

    resetCardioForm();
    renderCardioHistory();
    notifyChange();
  }

  function confirmDeleteCardio(id) {
    const item = StorageService.getCardioLogs().find((c) => c.id === id);
    if (!item) return;

    const doDelete = () => {
      StorageService.deleteCardioLog(id);
      if (editingCardioId === id) resetCardioForm();
      renderCardioHistory();
      notifyChange();
      if (global.AppUI && global.AppUI.showToast) {
        global.AppUI.showToast("Catatan kardio gym dihapus.", "info");
      }
    };

    if (global.AppUI && global.AppUI.openConfirmModal) {
      global.AppUI.openConfirmModal(
        "Hapus Catatan Kardio?",
        `Sesi ${item.mode} ${item.durationMin} menit (${StorageService.formatDateID(item.date)}) akan dihapus.`,
        doDelete
      );
    } else if (confirm("Hapus catatan kardio ini?")) {
      doDelete();
    }
  }

  function renderCardioHistory() {
    const tbody = document.getElementById("cardio-tbody");
    const countEl = document.getElementById("cardio-count");
    if (!tbody) return;

    const logs = [...StorageService.getCardioLogs()].sort((a, b) => {
      const d = String(b.date || "").localeCompare(String(a.date || ""));
      return d !== 0 ? d : String(b.createdAt || "").localeCompare(String(a.createdAt || ""));
    });

    if (countEl) {
      const totalCal = logs.reduce((s, c) => s + (Number(c.calories) || 0), 0);
      const totalMin = logs.reduce((s, c) => s + (Number(c.durationMin) || 0), 0);
      countEl.textContent = `${logs.length} sesi • ${formatNumber(totalMin)} menit • ${formatNumber(totalCal)} kkal`;
    }

    if (logs.length === 0) {
      tbody.innerHTML = `
        <tr>
          <td colspan="8" class="empty-state">
            Belum ada catatan kardio sesi gym. Catat incline, kecepatan, dan durasi kardio di form atas.
          </td>
        </tr>
      `;
      return;
    }

    tbody.innerHTML = logs
      .map((item) => {
        const dayName = item.day || StorageService.getIndonesianDay(item.date);
        const dist = Number(item.distanceKm) || Math.round(((Number(item.speedKmh) || 0) * (Number(item.durationMin) || 0) / 60) * 100) / 100;
        return `
          <tr>
            <td class="nowrap">
              <div class="cell-primary">${StorageService.escapeHtml(StorageService.formatDateID(item.date))}</div>
              <div class="cell-sub">${StorageService.escapeHtml(dayName)}</div>
            </td>
            <td><span class="badge badge-run-easy">${StorageService.escapeHtml(item.mode || "Treadmill")}</span></td>
            <td class="nowrap"><strong>${formatNumber(item.inclinePct)}%</strong></td>
            <td class="nowrap">${formatNumber(item.speedKmh)} km/jam</td>
            <td class="nowrap">
              <div class="cell-primary">${formatNumber(item.durationMin)} menit</div>
              <div class="cell-sub">~${dist.toFixed(2).replace(".", ",")} km</div>
            </td>
            <td class="nowrap">
              <div class="cell-primary pace-highlight">${formatNumber(item.calories)} kkal</div>
              <div class="cell-sub">${item.caloriesManual ? "Manual" : "Est. ACSM"}</div>
            </td>
            <td>${item.notes ? StorageService.escapeHtml(item.notes) : '<span class="cell-sub">-</span>'}</td>
            <td class="nowrap">
              <div class="action-group">
                <button type="button" class="btn btn-sm btn-ghost" data-edit-cardio="${item.id}">Edit</button>
                <button type="button" class="btn btn-sm btn-danger" data-delete-cardio="${item.id}">Hapus</button>
              </div>
            </td>
          </tr>
        `;
      })
      .join("");

    tbody.querySelectorAll("[data-edit-cardio]").forEach((btn) => {
      btn.addEventListener("click", () => startEditCardio(btn.dataset.editCardio));
    });
    tbody.querySelectorAll("[data-delete-cardio]").forEach((btn) => {
      btn.addEventListener("click", () => confirmDeleteCardio(btn.dataset.deleteCardio));
    });
  }

  function getWeeklyGymStats() {
    const logs = StorageService.getGymLogs().filter((item) =>
      StorageService.isInCurrentWeek(item.date)
    );
    const uniqueDates = new Set(logs.map((item) => item.date).filter(Boolean));
    const totalVolume = logs.reduce((sum, item) => sum + getEntryVolume(item), 0);
    const achievedCount = logs.filter((item) => isEntryAchieved(item)).length;

    return {
      sessionCount: uniqueDates.size,
      exerciseCount: logs.length,
      totalVolume,
      achievedCount
    };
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

      document.getElementById("gym-date").addEventListener("change", updateGymDayDisplay);
      document.getElementById("gym-split").addEventListener("change", (e) => {
        activePreset = e.target.value;
        renderPresetCards();
      });

      // Auto-default mode beban saat ganti alat (tetap bisa diubah manual)
      document.getElementById("gym-equipment").addEventListener("change", (e) => {
        const equip = e.target.value;
        const modeSel = document.getElementById("gym-weight-mode");
        if (modeSel) {
          if (equip === "Dumbbell" || equip === "Barbell") {
            modeSel.value = "pair";
          } else {
            modeSel.value = "single";
          }
        }
        updateWeightModeLabels();
        updateGymLivePreview();
      });

      document.getElementById("gym-weight-mode").addEventListener("change", () => {
        updateWeightModeLabels();
        updateGymLivePreview();
      });

      [
        "gym-target-sets",
        "gym-target-reps",
        "gym-target-weight",
        "gym-actual-sets",
        "gym-actual-reps",
        "gym-actual-weight"
      ].forEach((id) => {
        document.getElementById(id).addEventListener("input", updateGymLivePreview);
      });
      document.getElementById("gym-failure").addEventListener("change", updateGymLivePreview);

      document.getElementById("gym-form").addEventListener("submit", handleGymSubmit);
      document.getElementById("gym-cancel-edit").addEventListener("click", resetGymForm);

      // Event listener Kardio Gym
      const cardioForm = document.getElementById("cardio-form");
      if (cardioForm) {
        document.getElementById("cardio-date").addEventListener("change", updateCardioDayDisplay);
        ["cardio-mode", "cardio-incline", "cardio-speed", "cardio-duration", "cardio-calories"].forEach(
          (id) => {
            const el = document.getElementById(id);
            if (el) {
              el.addEventListener("input", updateCardioPreview);
              el.addEventListener("change", updateCardioPreview);
            }
          }
        );
        cardioForm.addEventListener("submit", handleCardioSubmit);
        document.getElementById("cardio-cancel-edit").addEventListener("click", resetCardioForm);
      }

      document.getElementById("gym-filter-date").addEventListener("change", renderGymHistory);
      document.getElementById("gym-filter-split").addEventListener("change", renderGymHistory);
      const equipFilterEl = document.getElementById("gym-filter-equipment");
      if (equipFilterEl) equipFilterEl.addEventListener("change", renderGymHistory);
      document.getElementById("gym-filter-search").addEventListener("input", renderGymHistory);
      document.getElementById("gym-filter-reset").addEventListener("click", () => {
        document.getElementById("gym-filter-date").value = "";
        document.getElementById("gym-filter-split").value = "";
        if (equipFilterEl) equipFilterEl.value = "";
        document.getElementById("gym-filter-search").value = "";
        renderGymHistory();
      });
    }

    renderWeeklySchedule();
    resetGymForm();
    renderGymHistory();
    resetCardioForm();
    renderCardioHistory();
  }

  function refresh() {
    renderWeeklySchedule();
    renderPresetCards();
    renderGymHistory();
    renderCardioHistory();
  }

  global.GymModule = {
    SPLIT_PRESETS,
    getEffectiveWeight,
    getEntryEffectiveWeight,
    formatWeightDetail,
    calculateVolume,
    getEntryVolume,
    isTargetAchieved,
    isEntryAchieved,
    estimateCardioCalories,
    getWeeklyGymStats,
    selectPreset,
    init,
    refresh
  };

  // Auto-init saat dibuka sebagai halaman modular pages/gym.html
  document.addEventListener("DOMContentLoaded", async () => {
    if (document.body.dataset.page !== "gym") return;
    const session = AuthService.requireAuth("../index.html");
    if (!session) return;

    AppUI.renderHeader({
      activePage: "gym",
      isSubPage: true,
      session,
      onDataRefresh: refresh
    });

    await StorageService.initDB();
    init();
  });
})(window);
