/**
 * timer.js — Deep-ocean Timer & Stopwatch with Start/Pause/Reset/Lap, dynamic radial
 * SVG progress ring, presets, live corner indicator chip, and optional Web Audio chime.
 */
(function () {
  const PLAY_ICON =
    '<svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M6.5 4.5l10 5.5-10 5.5V4.5z" fill="currentColor" /></svg>';
  const PAUSE_ICON =
    '<svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><rect x="5.5" y="4.5" width="3.2" height="11" rx="1" fill="currentColor" /><rect x="11.3" y="4.5" width="3.2" height="11" rx="1" fill="currentColor" /></svg>';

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

  function getRingCircumference() {
    const rAttr = els.ring ? parseFloat(els.ring.getAttribute('r')) : NaN;
    const r = Number.isFinite(rAttr) && rAttr > 0 ? rAttr : 122;
    return 2 * Math.PI * r;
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
    if (!els.ring) return;
    const circ = getRingCircumference();
    const f = Math.min(1, Math.max(0, frac));
    els.ring.style.strokeDasharray = `${circ.toFixed(2)}`;
    els.ring.style.strokeDashoffset = `${(circ * (1 - f)).toFixed(2)}`;
  }

  function syncActionButtons() {
    const isTimer = mode === 'timer';
    const isRunning = isTimer ? timerRunning : swRunning;
    const isPaused = isTimer
      ? (!timerRunning && timerRemainingMs > 0 && timerRemainingMs < timerTotalMs)
      : (!swRunning && swElapsedMs > 0);

    const primaryLabel = isRunning ? 'Pause' : isPaused ? 'Resume' : 'Start';

    if (els.startBtn) {
      const nextState = `${primaryLabel}:${isRunning ? '1' : '0'}`;
      if (els.startBtn.dataset.btnState !== nextState) {
        els.startBtn.dataset.btnState = nextState;
        els.startBtn.innerHTML = `${isRunning ? PAUSE_ICON : PLAY_ICON}<span>${primaryLabel}</span>`;
      }
      els.startBtn.classList.toggle('is-running', isRunning);
      els.startBtn.setAttribute('aria-label', primaryLabel);
      els.startBtn.disabled = isTimer && !isRunning && timerTotalMs <= 0;
    }

    // Start/Pause toggles seamlessly on #chronoStartBtn so #chronoStopBtn stays hidden
    if (els.stopBtn) {
      els.stopBtn.hidden = true;
      els.stopBtn.disabled = !isRunning;
    }

    if (els.lapBtn) {
      els.lapBtn.hidden = isTimer;
      els.lapBtn.disabled = !swRunning && swElapsedMs === 0;
    }

    if (els.resetBtn) {
      els.resetBtn.disabled = isTimer
        ? (!timerRunning && timerRemainingMs === timerTotalMs)
        : (!swRunning && swElapsedMs === 0 && laps.length === 0);
    }
  }

  function syncLiveIndicators() {
    const anyRunning = timerRunning || swRunning;
    if (anyRunning) {
      const label = mode === 'timer'
        ? formatTimer(timerRemainingMs)
        : formatStopwatch(swElapsedMs).split('.')[0];
      if (els.liveChip) els.liveChip.hidden = document.body.dataset.view === 'timer';
      if (els.liveChipText) els.liveChipText.textContent = label;
      if (els.navBadge) els.navBadge.textContent = label;
    } else {
      if (els.liveChip) els.liveChip.hidden = true;
      if (els.navBadge) els.navBadge.textContent = 'Ready';
    }
  }

  function renderDisplay() {
    const text = mode === 'timer' ? formatTimer(timerRemainingMs) : formatStopwatch(swElapsedMs);

    if (els.display) {
      els.display.classList.toggle('is-stopwatch', mode === 'stopwatch');
      els.display.classList.toggle('is-long-readout', text.length >= 7);
      els.display.textContent = text;
    }

    if (mode === 'timer') {
      setRingFraction(timerTotalMs > 0 ? timerRemainingMs / timerTotalMs : 0);
    } else {
      const secFrac = (swElapsedMs % 60_000) / 60_000;
      setRingFraction(swElapsedMs === 0 ? 1 : secFrac);
    }

    syncActionButtons();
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
    if (els.status) els.status.textContent = 'Done';
    if (els.sub) els.sub.textContent = 'Focus session finished';
    if (els.chronoCard) els.chronoCard.classList.add('is-complete');
    playChime();
    window.showToast && window.showToast('Timer complete');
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
    const h = Math.min(23, Math.max(0, parseInt(els.durHours && els.durHours.value, 10) || 0));
    const m = Math.min(59, Math.max(0, parseInt(els.durMinutes && els.durMinutes.value, 10) || 0));
    const s = Math.min(59, Math.max(0, parseInt(els.durSeconds && els.durSeconds.value, 10) || 0));
    if (els.durHours) els.durHours.value = h;
    if (els.durMinutes) els.durMinutes.value = m;
    if (els.durSeconds) els.durSeconds.value = s;

    const totalSec = h * 3600 + m * 60 + s;
    timerTotalMs = totalSec * 1000;
    timerRemainingMs = timerTotalMs;
    timerRunning = false;
    clearBgInterval();
    if (els.chronoCard) els.chronoCard.classList.remove('is-complete');
    if (els.status) els.status.textContent = totalSec > 0 ? '' : 'Set time';
    if (els.sub) els.sub.textContent = totalSec > 0 ? '' : 'Enter at least 1 second';

    els.presetChips.forEach((chip) => {
      chip.classList.toggle('is-selected', Number(chip.dataset.preset) === totalSec);
    });

    renderDisplay();
  }

  function setMode(nextMode) {
    if (mode === nextMode) return;
    timerRunning = false;
    swRunning = false;
    clearBgInterval();
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }

    mode = nextMode;
    if (els.chronoCard) els.chronoCard.classList.remove('is-complete');
    els.modeBtns.forEach((btn) => {
      const active = btn.dataset.timerMode === mode;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    });

    const isTimer = mode === 'timer';
    if (els.viewTitle) els.viewTitle.textContent = isTimer ? 'Timer' : 'Stopwatch';
    if (els.configPanel) els.configPanel.hidden = !isTimer;
    if (els.lapsPanel) els.lapsPanel.hidden = isTimer || laps.length === 0;
    if (els.status) els.status.textContent = '';
    if (els.sub) els.sub.textContent = '';

    renderDisplay();
  }

  function start() {
    if (els.chronoCard) els.chronoCard.classList.remove('is-complete');
    if (mode === 'timer') {
      if (timerRemainingMs <= 0) {
        if (timerTotalMs <= 0) return;
        timerRemainingMs = timerTotalMs;
      }
      timerRunning = true;
      timerEndPerf = performance.now() + timerRemainingMs;
      if (els.status) els.status.textContent = 'Running';
      if (els.sub) els.sub.textContent = '';
    } else {
      swRunning = true;
      swStartPerf = performance.now() - swElapsedMs;
      if (els.status) els.status.textContent = 'Running';
      if (els.sub) els.sub.textContent = '';
    }
    ensureLoop();
    renderDisplay();
  }

  function stop() {
    if (mode === 'timer' && timerRunning) {
      timerRemainingMs = Math.max(0, timerEndPerf - performance.now());
      timerRunning = false;
      clearBgInterval();
      if (els.status) els.status.textContent = 'Paused';
      if (els.sub) els.sub.textContent = '';
    } else if (mode === 'stopwatch' && swRunning) {
      swElapsedMs = performance.now() - swStartPerf;
      swRunning = false;
      if (els.status) els.status.textContent = 'Paused';
      if (els.sub) els.sub.textContent = '';
    }
    renderDisplay();
  }

  function toggleStartPause() {
    const isRunning = mode === 'timer' ? timerRunning : swRunning;
    if (isRunning) {
      stop();
    } else {
      start();
    }
  }

  function reset() {
    if (els.chronoCard) els.chronoCard.classList.remove('is-complete');
    if (mode === 'timer') {
      timerRunning = false;
      clearBgInterval();
      timerRemainingMs = timerTotalMs;
    } else {
      swRunning = false;
      swElapsedMs = 0;
      laps = [];
      renderLaps();
    }
    if (els.status) els.status.textContent = '';
    if (els.sub) els.sub.textContent = '';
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
    syncActionButtons();
  }

  function renderLaps() {
    if (els.lapsPanel) els.lapsPanel.hidden = mode !== 'stopwatch' || laps.length === 0;
    if (els.lapsCount) els.lapsCount.textContent = `${laps.length} lap${laps.length === 1 ? '' : 's'}`;
    if (els.lapsList) {
      els.lapsList.innerHTML = laps
        .map(
          (l) => `
      <li class="lap-row">
        <span class="lap-index">Lap ${pad2(l.num)}</span>
        <span class="lap-delta">+${formatStopwatch(l.delta)}</span>
        <span class="lap-total">${formatStopwatch(l.total)}</span>
      </li>`
        )
        .join('');
    }
  }

  // Event wiring
  els.modeBtns.forEach((btn) => {
    btn.addEventListener('click', () => setMode(btn.dataset.timerMode));
  });

  [els.durHours, els.durMinutes, els.durSeconds].forEach((input) => {
    if (input) input.addEventListener('change', applyDurationFromInputs);
  });

  els.presetChips.forEach((chip) => {
    chip.addEventListener('click', () => {
      const sec = Number(chip.dataset.preset);
      if (els.durHours) els.durHours.value = Math.floor(sec / 3600);
      if (els.durMinutes) els.durMinutes.value = Math.floor((sec % 3600) / 60);
      if (els.durSeconds) els.durSeconds.value = sec % 60;
      applyDurationFromInputs();
    });
  });

  if (els.startBtn) els.startBtn.addEventListener('click', toggleStartPause);
  if (els.stopBtn) els.stopBtn.addEventListener('click', stop);
  if (els.resetBtn) els.resetBtn.addEventListener('click', reset);
  if (els.lapBtn) els.lapBtn.addEventListener('click', recordLap);

  if (els.soundBtn) {
    els.soundBtn.addEventListener('click', () => {
      soundEnabled = !soundEnabled;
      els.soundBtn.setAttribute('aria-pressed', String(soundEnabled));
      if (els.soundOnIcon) els.soundOnIcon.hidden = !soundEnabled;
      if (els.soundOffIcon) els.soundOffIcon.hidden = soundEnabled;
      window.showToast && window.showToast(soundEnabled ? 'Chime enabled' : 'Chime muted');
    });
  }

  if (els.liveChip) {
    els.liveChip.addEventListener('click', () => {
      window.AppRouter && window.AppRouter.switchView('timer');
    });
  }

  // Clear any static initial placeholder labels
  if (els.status) els.status.textContent = '';
  if (els.sub) els.sub.textContent = '';

  window.TimerModule = {
    syncVisibility() {
      syncLiveIndicators();
    },
  };

  renderDisplay();
})();
