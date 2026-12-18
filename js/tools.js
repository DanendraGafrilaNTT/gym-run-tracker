/**
 * tools.js
 * Tools praktis untuk Gym & Lari:
 * 1. Gym Rest Timer interaktif dengan audio beep Web Audio API
 * 2. Kalkulator 1RM (Epley) + Rekomendasi Zona Beban + Plate Calculator (bar 20 kg)
 * 3. Prediksi Waktu Race Lari (5K, 10K, Half Marathon, Marathon, & Custom)
 * 4. Kalkulator Zona Detak Jantung (Z1–Z5)
 */
(function () {
  "use strict";

  // --- 1. GYM REST TIMER ---
  let timerDuration = 90;
  let timerRemaining = 90;
  let timerInterval = null;

  function playBeep() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      [0, 0.22, 0.44].forEach((offset) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.value = 880;
        gain.gain.setValueAtTime(0.18, ctx.currentTime + offset);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + offset + 0.18);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(ctx.currentTime + offset);
        osc.stop(ctx.currentTime + offset + 0.19);
      });
    } catch (e) {
      // Abaikan jika browser memblokir audio otomatis
    }
  }

  function formatTimer(secs) {
    const s = Math.max(0, Math.round(secs));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
  }

  function renderTimer() {
    const digitsEl = document.getElementById("timer-digits");
    const statusEl = document.getElementById("timer-status");
    const barEl = document.getElementById("timer-bar");
    const startBtn = document.getElementById("timer-start-btn");

    digitsEl.textContent = formatTimer(timerRemaining);
    digitsEl.classList.toggle("running", Boolean(timerInterval));
    digitsEl.classList.toggle("done", timerRemaining === 0);

    const pct = timerDuration > 0 ? Math.max(0, Math.min(100, (timerRemaining / timerDuration) * 100)) : 0;
    barEl.style.width = `${pct}%`;

    if (timerInterval) {
      startBtn.textContent = "Jeda";
      statusEl.textContent = "Istirahat berjalan...";
    } else if (timerRemaining === 0) {
      startBtn.textContent = "Mulai Ulang";
      statusEl.textContent = "Waktu istirahat selesai! Siap set berikutnya.";
    } else {
      startBtn.textContent = "Mulai";
      statusEl.textContent = `Target istirahat: ${formatTimer(timerDuration)}`;
    }
  }

  function stopTimer() {
    if (timerInterval) {
      clearInterval(timerInterval);
      timerInterval = null;
    }
  }

  function initRestTimer() {
    document.querySelectorAll("[data-preset-sec]").forEach((btn) => {
      btn.addEventListener("click", () => {
        stopTimer();
        timerDuration = Number(btn.dataset.presetSec) || 90;
        timerRemaining = timerDuration;
        renderTimer();
      });
    });

    document.getElementById("timer-start-btn").addEventListener("click", () => {
      if (timerInterval) {
        stopTimer();
        renderTimer();
        return;
      }

      if (timerRemaining <= 0) {
        timerRemaining = timerDuration;
      }

      timerInterval = setInterval(() => {
        timerRemaining -= 1;
        if (timerRemaining <= 0) {
          timerRemaining = 0;
          stopTimer();
          playBeep();
          AppUI.showToast("Rest timer selesai! Saatnya lanjut set berikutnya.", "success");
        }
        renderTimer();
      }, 1000);

      renderTimer();
    });

    document.getElementById("timer-plus15-btn").addEventListener("click", () => {
      timerRemaining += 15;
      if (timerRemaining > timerDuration) timerDuration = timerRemaining;
      renderTimer();
    });

    document.getElementById("timer-reset-btn").addEventListener("click", () => {
      stopTimer();
      timerRemaining = timerDuration;
      renderTimer();
    });

    renderTimer();
  }

  // --- 2. 1RM & BARBELL PLATE CALCULATOR ---
  function updateOneRMAndPlates() {
    const weight = Number(document.getElementById("calc-weight").value) || 0;
    const reps = Math.max(1, Number(document.getElementById("calc-reps").value) || 1);

    const oneRM = reps === 1 ? weight : weight * (1 + reps / 30);
    const load80 = oneRM * 0.8;

    document.getElementById("calc-1rm-val").textContent = `${oneRM.toFixed(1).replace(".", ",")} kg`;
    document.getElementById("calc-80-val").textContent = `${load80.toFixed(1).replace(".", ",")} kg`;

    const zones = [
      { label: "95% (Strength 2 reps)", pct: 0.95 },
      { label: "85% (Power 5–6 reps)", pct: 0.85 },
      { label: "75% (Hypertrophy 8–10)", pct: 0.75 },
      { label: "65% (Endurance 12–15)", pct: 0.65 }
    ];

    document.getElementById("calc-zone-table").innerHTML = zones
      .map(
        (z) => `
      <div class="pr-card" style="padding:10px 12px;">
        <div class="pr-sub" style="margin-top:0;">${z.label}</div>
        <div class="pr-main-val" style="font-size:16px;">${(oneRM * z.pct).toFixed(1).replace(".", ",")} kg</div>
      </div>
    `
      )
      .join("");

    // Plate Calculator (asumsi Olympic barbell 20 kg)
    const plateEl = document.getElementById("plate-result");
    if (weight <= 20) {
      plateEl.innerHTML = `<span class="plate-pill">Bar kosong saja (≤ 20 kg)</span>`;
      return;
    }

    let perSide = (weight - 20) / 2;
    const standardPlates = [20, 15, 10, 5, 2.5, 1.25];
    const used = [];

    standardPlates.forEach((p) => {
      const count = Math.floor((perSide + 0.001) / p);
      if (count > 0) {
        used.push(`${count}× ${p} kg`);
        perSide -= count * p;
      }
    });

    if (used.length === 0) {
      plateEl.innerHTML = `<span class="plate-pill">Tambahkan beban mikro (&lt; 1,25 kg/sisi)</span>`;
    } else {
      const remNote =
        perSide > 0.2
          ? `<span class="plate-pill" style="color:var(--muted);">Sisa ~${perSide.toFixed(2)} kg/sisi</span>`
          : "";
      plateEl.innerHTML =
        used.map((label) => `<span class="plate-pill">${label}</span>`).join("") + remNote;
    }
  }

  // --- 3. RUNNING RACE TIME PREDICTOR ---
  function updateRacePredictor() {
    const pMin = Math.max(0, Number(document.getElementById("pred-pace-min").value) || 0);
    const pSec = Math.max(0, Number(document.getElementById("pred-pace-sec").value) || 0);
    const customKm = Math.max(0.1, Number(document.getElementById("pred-custom-km").value) || 5);

    const paceSecPerKm = pMin * 60 + pSec;
    const speedKmh = paceSecPerKm > 0 ? 3600 / paceSecPerKm : 0;

    document.getElementById("pred-custom-time").textContent =
      paceSecPerKm > 0 ? RunModule.formatDuration(paceSecPerKm * customKm) : "--:--";
    document.getElementById("pred-speed").textContent =
      `${speedKmh.toFixed(1).replace(".", ",")} km/jam`;

    const races = [
      { name: "5K (5 km)", km: 5 },
      { name: "10K (10 km)", km: 10 },
      { name: "Half Marathon (21,1 km)", km: 21.0975 },
      { name: "Full Marathon (42,2 km)", km: 42.195 }
    ];

    document.getElementById("pred-race-list").innerHTML = races
      .map(
        (r) => `
      <div class="zone-row">
        <span>${r.name}</span>
        <span class="zone-bpm">${paceSecPerKm > 0 ? RunModule.formatDuration(paceSecPerKm * r.km) : "--:--"}</span>
      </div>
    `
      )
      .join("");
  }

  // --- 4. HEART RATE ZONES ---
  function updateHeartRateZones() {
    const age = Math.min(95, Math.max(10, Number(document.getElementById("hr-age").value) || 24));
    const restRaw = document.getElementById("hr-rest").value;
    const restHr = restRaw ? Math.min(120, Math.max(30, Number(restRaw))) : null;
    const maxHr = 220 - age;

    const method = restHr ? `Metode Karvonen (Max HR ${maxHr} bpm, Resting HR ${restHr} bpm)` : `Estimasi Max HR: ${maxHr} bpm (220 - usia)`;
    document.getElementById("hr-max-info").textContent = method;

    const calcBpm = (pct) => {
      if (restHr) {
        return Math.round((maxHr - restHr) * pct + restHr);
      }
      return Math.round(maxHr * pct);
    };

    const zones = [
      { label: "Z1 — Recovery (50–60%)", low: 0.5, high: 0.6 },
      { label: "Z2 — Easy / Aerobic Base (60–70%)", low: 0.6, high: 0.7 },
      { label: "Z3 — Tempo / Endurance (70–80%)", low: 0.7, high: 0.8 },
      { label: "Z4 — Lactate Threshold (80–90%)", low: 0.8, high: 0.9 },
      { label: "Z5 — VO2 Max / Interval (90–100%)", low: 0.9, high: 1.0 }
    ];

    document.getElementById("hr-zones-list").innerHTML = zones
      .map(
        (z) => `
      <div class="zone-row">
        <span>${z.label}</span>
        <span class="zone-bpm">${calcBpm(z.low)} – ${calcBpm(z.high)} bpm</span>
      </div>
    `
      )
      .join("");
  }

  document.addEventListener("DOMContentLoaded", async () => {
    if (document.body.dataset.page !== "tools") return;
    const session = AuthService.requireAuth("../index.html");
    if (!session) return;

    AppUI.renderHeader({
      activePage: "tools",
      isSubPage: true,
      session
    });

    await StorageService.initDB();

    initRestTimer();

    ["calc-weight", "calc-reps"].forEach((id) =>
      document.getElementById(id).addEventListener("input", updateOneRMAndPlates)
    );
    updateOneRMAndPlates();

    ["pred-pace-min", "pred-pace-sec", "pred-custom-km"].forEach((id) =>
      document.getElementById(id).addEventListener("input", updateRacePredictor)
    );
    updateRacePredictor();

    ["hr-age", "hr-rest"].forEach((id) =>
      document.getElementById(id).addEventListener("input", updateHeartRateZones)
    );
    updateHeartRateZones();
  });
})();
