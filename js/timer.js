/**
 * timer.js — Deep-ocean Timer & Stopwatch with Start/Stop/Reset/Lap, radial SVG progress ring,
 * presets, live corner indicator chip, and optional Web Audio completion chime.
 */
(function () {
  const RING_CIRCUMFERENCE = 2 * Math.PI * 122; // ~766.55

  const els = {
    viewTitle: document.getElementById('timerViewTitle'),
    modeBtns: document.querySelectorAll('[data-timer-mode]'),
    soundBtn: document.getElementById('soundToggleBtn'),
    soundOnIcon: document.getElementById('soundOnIcon'),
    soundOffIcon: document.getElementById('soundOffIcon'),
    chronoCard: document.querySelector('.chrono-card'),
    ring: document.getElementById('chronoRingProgress'),
    status: document.getElementById('chronoStatus'),
    display: document.getElementById('chronoDisplay'),
    sub: document.getElementById('chronoSub'),
    configPanel: document.getElementById('timerConfigPanel'),
    durHours: document.getElementById('durHours'),
    durMinutes: document.getElementById('durMinutes'),
    durSeconds: document.getElementById('durSeconds'),
    presetChips: document.querySelectorAll('.preset-chip'),
    startBtn: document.getElementById('chronoStartBtn'),
    stopBtn: document.getElementById('chronoStopBtn'),
    lapBtn: document.getElementById('chronoLapBtn'),
    resetBtn: document.getElementById('chronoResetBtn'),
    lapsPanel: document.getElementById('lapsPanel'),
    lapsCount: document.getElementById('lapsCount'),
    lapsList: document.getElementById('lapsList'),
    liveChip: document.getElementById('liveTimerChip'),
    liveChipText: document.getElementById('liveTimerChipText'),
    navBadge: document.getElementById('navTimerBadge'),
  };

  let mode = 'timer'; // 'timer' | 'stopwatch'
  let soundEnabled = true;
  let rafId = null;
  let bgIntervalId = null;
  let audioCtx = null;

  // Timer state
  let timerTotalMs = 5 * 60 * 1000;
  let timerRemainingMs = timerTotalMs;
  let timerRunning = false;
  let timerEndPerf = 0;

  // Stopwatch state
  let swElapsedMs = 0;
  let swRunning = false;
  let swStartPerf = 0;
  let laps = [];

  function pad2(n) {
    return String(Math.floor(n)).padStart(2, '0');
  }

  function formatTimer(ms) {
    const clamped = Math.max(0, Math.ceil(ms / 1000));
    const h = Math.floor(clamped / 3600);
    const m = Math.floor((clamped % 3600) / 60);
    const s = clamped % 60;
    return h > 0 ? `${pad2(h)}:${pad2(m)}:${pad2(s)}` : `${pad2(m)}:${pad2(s)}`;
  }

  function formatStopwatch(ms) {
    const total = Math.max(0, ms);
    const h = Math.floor(total / 3_600_000);
    const m = Math.floor((total % 3_600_000) / 60_000);
    const s = Math.floor((total % 60_000) / 1000);
    const cs = Math.floor((total % 1000) / 10);
    return h > 0 ? `${pad2(h)}:${pad2(m)}:${pad2(s)}.${pad2(cs)}` : `${pad2(m)}:${pad2(s)}.${pad2(cs)}`;
  }

  function playChime() {
    if (!soundEnabled) return;
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      if (!audioCtx || audioCtx.state === 'closed') {
        audioCtx = new AudioCtx();
      }
      if (audioCtx.state === 'suspended') {
        audioCtx.resume().catch(() => {});
      }
      const ctx = audioCtx;
      const notes = [523.25, 659.25, 783.99];
      notes.forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = freq;
        const start = ctx.currentTime + i * 0.16;
        gain.gain.setValueAtTime(0.001, start);
        gain.gain.exponentialRampToValueAtTime(0.14, start + 0.04);
        gain.gain.exponentialRampToValueAtTime(0.001, start + 1.1);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + 1.15);
      });
    } catch (_) {
      // Audio blocked or unavailable
    }
  }

  function setRingFraction(frac) {
    const f = Math.min(1, Math.max(0, frac));
    els.ring.style.strokeDashoffset = `${RING_CIRCUMFERENCE * (1 - f)}`;
  }

  function syncLiveIndicators() {
    const anyRunning = timerRunning || swRunning;
    if (anyRunning) {
      const label = mode === 'timer'
        ? formatTimer(timerRemainingMs)
        : formatStopwatch(swElapsedMs).split('.')[0];
      els.liveChip.hidden = document.body.dataset.view === 'timer';
      els.liveChipText.textContent = label;
      if (els.navBadge) els.navBadge.textContent = label;
    } else {
      els.liveChip.hidden = true;
      if (els.navBadge) els.navBadge.textContent = 'Ready';
    }
  }

  function renderDisplay() {
    if (mode === 'timer') {
      els.display.classList.remove('is-stopwatch');
      els.display.textContent = formatTimer(timerRemainingMs);
      setRingFraction(timerTotalMs > 0 ? timerRemainingMs / timerTotalMs : 0);
      els.startBtn.disabled = timerRunning || timerTotalMs <= 0;
      els.stopBtn.disabled = !timerRunning;
    } else {
      els.display.classList.add('is-stopwatch');
      els.display.textContent = formatStopwatch(swElapsedMs);
      // Smooth 60-second sweeping ring for stopwatch
      const secFrac = (swElapsedMs % 60_000) / 60_000;
      setRingFraction(swElapsedMs === 0 ? 1 : secFrac);
      els.startBtn.disabled = swRunning;
      els.stopBtn.disabled = !swRunning;
      els.lapBtn.disabled = !swRunning && swElapsedMs === 0;
    }
    syncLiveIndicators();
  }

  function clearBgInterval() {
    if (bgIntervalId !== null) {
      clearInterval(bgIntervalId);
      bgIntervalId = null;
    }
  }

  function completeTimer() {
    if (!timerRunning) return;
    timerRunning = false;
    timerRemainingMs = 0;
    clearBgInterval();
    els.status.textContent = 'COMPLETE';
    els.sub.textContent = 'Focus session finished';
    els.chronoCard.classList.add('is-complete');
    playChime();
    window.showToast && window.showToast('Timer complete!');
    renderDisplay();
  }

  function tick() {
    const now = performance.now();

    if (mode === 'timer' && timerRunning) {
      timerRemainingMs = Math.max(0, timerEndPerf - now);
      if (timerRemainingMs <= 0) {
        completeTimer();
        rafId = null;
        return;
      }
    }

    if (mode === 'stopwatch' && swRunning) {
      swElapsedMs = now - swStartPerf;
    }

    renderDisplay();

    if (timerRunning || swRunning) {
      rafId = requestAnimationFrame(tick);
    } else {
      rafId = null;
    }
  }

  function ensureLoop() {
    if (rafId === null) {
      rafId = requestAnimationFrame(tick);
    }
    // Keep countdown completion firing even when window is minimized and rAF is paused
    if (mode === 'timer' && timerRunning && bgIntervalId === null) {
      bgIntervalId = setInterval(() => {
        if (!timerRunning) {
          clearBgInterval();
          return;
        }
        const rem = Math.max(0, timerEndPerf - performance.now());
        timerRemainingMs = rem;
        if (rem <= 0) {
          completeTimer();
        }
      }, 500);
    }
  }

  function applyDurationFromInputs() {
    const h = Math.min(23, Math.max(0, parseInt(els.durHours.value, 10) || 0));
    const m = Math.min(59, Math.max(0, parseInt(els.durMinutes.value, 10) || 0));
    const s = Math.min(59, Math.max(0, parseInt(els.durSeconds.value, 10) || 0));
    els.durHours.value = h;
    els.durMinutes.value = m;
    els.durSeconds.value = s;

    const totalSec = h * 3600 + m * 60 + s;
    timerTotalMs = totalSec * 1000;
    timerRemainingMs = timerTotalMs;
    timerRunning = false;
    clearBgInterval();
    els.chronoCard.classList.remove('is-complete');
    els.status.textContent = totalSec > 0 ? 'READY' : 'SET TIME';
    els.sub.textContent = totalSec > 0 ? 'Press Start to dive in' : 'Enter at least 1 second';

    els.presetChips.forEach((chip) => {
      chip.classList.toggle('is-selected', Number(chip.dataset.preset) === totalSec);
    });

    renderDisplay();
  }

  function setMode(nextMode) {
    if (mode === nextMode) return;
    // Stop active loop cleanly when changing mode so display stays intuitive
    timerRunning = false;
    swRunning = false;
    clearBgInterval();
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }

    mode = nextMode;
    els.chronoCard.classList.remove('is-complete');
    els.modeBtns.forEach((btn) => {
      const active = btn.dataset.timerMode === mode;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    });

    const isTimer = mode === 'timer';
    els.viewTitle.textContent = isTimer ? 'Timer' : 'Stopwatch';
    els.configPanel.hidden = !isTimer;
    els.lapBtn.hidden = isTimer;
    els.lapsPanel.hidden = isTimer || laps.length === 0;
    els.status.textContent = 'READY';
    els.sub.textContent = isTimer ? 'Set duration or pick a preset' : 'Track elapsed time & laps';

    renderDisplay();
  }

  function start() {
    els.chronoCard.classList.remove('is-complete');
    if (mode === 'timer') {
      if (timerRemainingMs <= 0) {
        if (timerTotalMs <= 0) return;
        timerRemainingMs = timerTotalMs;
      }
      timerRunning = true;
      timerEndPerf = performance.now() + timerRemainingMs;
      els.status.textContent = 'RUNNING';
      els.sub.textContent = 'Swimming steady through your focus block';
    } else {
      swRunning = true;
      swStartPerf = performance.now() - swElapsedMs;
      els.status.textContent = 'RUNNING';
      els.sub.textContent = 'Tap Lap to split or Stop to pause';
    }
    ensureLoop();
    renderDisplay();
  }

  function stop() {
    if (mode === 'timer' && timerRunning) {
      timerRemainingMs = Math.max(0, timerEndPerf - performance.now());
      timerRunning = false;
      clearBgInterval();
      els.status.textContent = 'PAUSED';
      els.sub.textContent = 'Paused — press Start to resume';
    } else if (mode === 'stopwatch' && swRunning) {
      swElapsedMs = performance.now() - swStartPerf;
      swRunning = false;
      els.status.textContent = 'STOPPED';
      els.sub.textContent = 'Paused — press Start to continue';
    }
    renderDisplay();
  }

  function reset() {
    els.chronoCard.classList.remove('is-complete');
    if (mode === 'timer') {
      timerRunning = false;
      clearBgInterval();
      timerRemainingMs = timerTotalMs;
      els.status.textContent = 'READY';
      els.sub.textContent = 'Set duration or pick a preset';
    } else {
      swRunning = false;
      swElapsedMs = 0;
      laps = [];
      renderLaps();
      els.status.textContent = 'READY';
      els.sub.textContent = 'Track elapsed time & laps';
    }
    renderDisplay();
  }

  function recordLap() {
    if (mode !== 'stopwatch' || swElapsedMs === 0) return;
    const prev = laps.length ? laps[0].total : 0;
    const lapObj = {
      num: laps.length + 1,
      total: swElapsedMs,
      delta: swElapsedMs - prev,
    };
    laps.unshift(lapObj);
    renderLaps();
  }

  function renderLaps() {
    els.lapsPanel.hidden = mode !== 'stopwatch' || laps.length === 0;
    els.lapsCount.textContent = `${laps.length} lap${laps.length === 1 ? '' : 's'}`;
    els.lapsList.innerHTML = laps
      .map(
        (l) => `
      <li class="lap-row">
        <span class="lap-index">LAP ${pad2(l.num)}</span>
        <span class="lap-delta">+${formatStopwatch(l.delta)}</span>
        <span class="lap-total">${formatStopwatch(l.total)}</span>
      </li>`
      )
      .join('');
  }

  // Event wiring
  els.modeBtns.forEach((btn) => {
    btn.addEventListener('click', () => setMode(btn.dataset.timerMode));
  });

  [els.durHours, els.durMinutes, els.durSeconds].forEach((input) => {
    input.addEventListener('change', applyDurationFromInputs);
  });

  els.presetChips.forEach((chip) => {
    chip.addEventListener('click', () => {
      const sec = Number(chip.dataset.preset);
      els.durHours.value = Math.floor(sec / 3600);
      els.durMinutes.value = Math.floor((sec % 3600) / 60);
      els.durSeconds.value = sec % 60;
      applyDurationFromInputs();
    });
  });

  els.startBtn.addEventListener('click', start);
  els.stopBtn.addEventListener('click', stop);
  els.resetBtn.addEventListener('click', reset);
  els.lapBtn.addEventListener('click', recordLap);

  els.soundBtn.addEventListener('click', () => {
    soundEnabled = !soundEnabled;
    els.soundBtn.setAttribute('aria-pressed', String(soundEnabled));
    els.soundOnIcon.hidden = !soundEnabled;
    els.soundOffIcon.hidden = soundEnabled;
    window.showToast && window.showToast(soundEnabled ? 'Chime enabled' : 'Chime muted');
  });

  els.liveChip.addEventListener('click', () => {
    window.AppRouter && window.AppRouter.switchView('timer');
  });

  window.TimerModule = {
    syncVisibility() {
      syncLiveIndicators();
    },
  };

  renderDisplay();
})();
