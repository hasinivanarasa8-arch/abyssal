/**
 * timer.js — Deep-ocean Timer & Stopwatch with Start/Pause/Reset/Lap, dynamic radial
 * SVG progress ring, presets, live corner indicator chip, repeating oceanic Web Audio
 * alarm chime, native Windows + browser completion notifications, and floating Alarm Banner.
 */
(function () {
  const PLAY_ICON =
    '<svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M6.5 4.5l10 5.5-10 5.5V4.5z" fill="currentColor" /></svg>';
  const PAUSE_ICON =
    '<svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><rect x="5.5" y="4.5" width="3.2" height="11" rx="1" fill="currentColor" /><rect x="11.3" y="4.5" width="3.2" height="11" rx="1" fill="currentColor" /></svg>';

  const SOUND_STORAGE_KEY = 'abyssal_timer_sound_v1';
  const ALARM_REPEAT_MS = 2200;
  const ALARM_MAX_BURSTS = 27;
  const ALARM_AUTO_STOP_MS = 60_000;
  const ALARM_NOTES_HZ = [523.25, 659.25, 783.99, 1046.5];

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
    alarmBanner: document.getElementById('timerAlarmBanner'),
    alarmSub: document.getElementById('timerAlarmSub'),
    alarmSnoozeBtn: document.getElementById('timerAlarmSnoozeBtn'),
    alarmDismissBtn: document.getElementById('timerAlarmDismissBtn'),
  };

  function isLocalServer() {
    return (
      (window.location.hostname === '127.0.0.1' || window.location.hostname === 'localhost') &&
      window.location.port === '4173'
    );
  }

  function canUseLocalBridge() {
    return (
      isLocalServer() ||
      window.location.protocol === 'file:' ||
      Boolean(window.__TAURI__ || window.__TAURI_INTERNALS__)
    );
  }

  const BRIDGE_BASE = isLocalServer() ? '' : 'http://127.0.0.1:4173';

  function loadSoundPref() {
    try {
      const saved = window.localStorage.getItem(SOUND_STORAGE_KEY);
      if (saved === '0') return false;
      if (saved === '1') return true;
    } catch (_) {
      // Storage unavailable
    }
    return true;
  }

  function saveSoundPref(enabled) {
    try {
      window.localStorage.setItem(SOUND_STORAGE_KEY, enabled ? '1' : '0');
    } catch (_) {
      // Storage unavailable
    }
  }

  let mode = 'timer'; // 'timer' | 'stopwatch'
  let soundEnabled = loadSoundPref();
  let rafId = null;
  let bgIntervalId = null;
  let audioCtx = null;

  // Alarm & notification state
  let alarmRinging = false;
  let alarmAudioActive = false;
  let audioResumePending = false;
  let alarmSessionId = 0;
  let notifyAbortController = null;
  let alarmIntervalId = null;
  let alarmAutoStopId = null;
  let titleFlashId = null;
  let activeAlarmNodes = [];
  let activeNotification = null;

  // Timer state
  let timerTotalMs = 5 * 60 * 1000;
  let timerRemainingMs = timerTotalMs;
  let timerRunning = false;
  let timerEndEpoch = 0;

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

  function ensureAudioCtx() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!audioCtx || audioCtx.state === 'closed') {
      audioCtx = new AudioCtx();
    }
    return audioCtx;
  }

  function unlockAudio() {
    try {
      const ctx = ensureAudioCtx();
      if (!ctx) return;
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      const silentBuf = ctx.createBuffer(1, 1, 22050);
      const src = ctx.createBufferSource();
      src.buffer = silentBuf;
      src.connect(ctx.destination);
      src.start(0);
    } catch (_) {
      // Audio blocked or unavailable
    }
  }

  function stopAlarmAudio() {
    alarmAudioActive = false;
    if (alarmIntervalId !== null) {
      clearInterval(alarmIntervalId);
      alarmIntervalId = null;
    }
    if (alarmAutoStopId !== null) {
      clearTimeout(alarmAutoStopId);
      alarmAutoStopId = null;
    }
    if (activeAlarmNodes.length > 0) {
      const now = audioCtx ? audioCtx.currentTime : 0;
      const nodes = activeAlarmNodes;
      activeAlarmNodes = [];
      for (let i = 0; i < nodes.length; i++) {
        const entry = nodes[i];
        try {
          if (entry.gain && audioCtx) {
            entry.gain.gain.cancelScheduledValues(now);
            entry.gain.gain.setValueAtTime(Math.max(0.0001, entry.gain.gain.value || 0.0001), now);
            entry.gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.04);
          }
          if (entry.osc) {
            entry.osc.stop(now + 0.05);
          }
        } catch (_) {
          // Oscillator already stopped
        }
      }
    }
  }

  function scheduleAlarmBurst(ctx) {
    const baseTime = ctx.currentTime + 0.02;
    ALARM_NOTES_HZ.forEach((freq, i) => {
      const start = baseTime + i * 0.14;
      const end = start + 0.96;

      const envGain = ctx.createGain();
      envGain.gain.setValueAtTime(0.0001, start);
      envGain.gain.exponentialRampToValueAtTime(0.26, start + 0.018);
      envGain.gain.exponentialRampToValueAtTime(0.0001, end);
      envGain.connect(ctx.destination);

      const oscTri = ctx.createOscillator();
      const gainTri = ctx.createGain();
      oscTri.type = 'triangle';
      oscTri.frequency.setValueAtTime(freq, start);
      gainTri.gain.setValueAtTime(0.66, start);
      oscTri.connect(gainTri);
      gainTri.connect(envGain);

      const oscSine = ctx.createOscillator();
      const gainSine = ctx.createGain();
      oscSine.type = 'sine';
      oscSine.frequency.setValueAtTime(freq * 2, start);
      gainSine.gain.setValueAtTime(0.34, start);
      oscSine.connect(gainSine);
      gainSine.connect(envGain);

      const triEntry = { osc: oscTri, gain: envGain };
      const sineEntry = { osc: oscSine, gain: envGain };
      activeAlarmNodes.push(triEntry, sineEntry);

      oscTri.onended = () => {
        activeAlarmNodes = activeAlarmNodes.filter((n) => n !== triEntry && n !== sineEntry);
        try {
          oscTri.disconnect();
          oscSine.disconnect();
          gainTri.disconnect();
          gainSine.disconnect();
          envGain.disconnect();
        } catch (_) {
          // Already disconnected
        }
      };

      oscTri.start(start);
      oscSine.start(start);
      oscTri.stop(end + 0.04);
      oscSine.stop(end + 0.04);
    });
  }

  function playAlarmBurst() {
    if (!soundEnabled || !alarmAudioActive) return;
    try {
      const ctx = ensureAudioCtx();
      if (!ctx) return;
      if (ctx.state === 'suspended') {
        if (audioResumePending) return;
        audioResumePending = true;
        ctx
          .resume()
          .then(() => {
            if (alarmRinging && alarmAudioActive && soundEnabled) {
              scheduleAlarmBurst(ctx);
            }
          })
          .catch(() => {})
          .finally(() => {
            audioResumePending = false;
          });
        return;
      }
      scheduleAlarmBurst(ctx);
    } catch (_) {
      // Audio blocked or unavailable
    }
  }

  function requestBrowserNotificationPermission() {
    if (!isLocalServer()) return;
    if (!('Notification' in window) || Notification.permission !== 'default') return;
    try {
      const req = Notification.requestPermission();
      if (req && typeof req.catch === 'function') {
        req.catch(() => {});
      }
    } catch (_) {
      // Permission request unavailable
    }
  }

  async function sendCompletionNotification(durationLabel, sessionId) {
    const title = 'Abyssal Timer';
    const body = `${durationLabel} timer finished`;

    if (canUseLocalBridge()) {
      const localAbort = typeof AbortController !== 'undefined' ? new AbortController() : null;
      notifyAbortController = localAbort;
      const timeoutId = localAbort ? setTimeout(() => localAbort.abort(), 12000) : null;
      try {
        const res = await fetch(`${BRIDGE_BASE}/api/notify`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ title, body, sound: soundEnabled }),
          signal: localAbort ? localAbort.signal : undefined,
        });
        if (res.ok) {
          const data = await res.json().catch(() => null);
          if (data && data.shown) return;
        }
      } catch (_) {
        // Local bridge unavailable or aborted — fall through only if alarm is still active
      } finally {
        if (timeoutId !== null) clearTimeout(timeoutId);
        if (notifyAbortController === localAbort) notifyAbortController = null;
      }
    }

    if (!alarmRinging || sessionId !== alarmSessionId) return;

    if ('Notification' in window && Notification.permission === 'granted') {
      try {
        const notif = new Notification(title, {
          body,
          requireInteraction: true,
        });
        activeNotification = notif;
        notif.onclick = () => {
          try {
            window.focus();
          } catch (_) {
            // Focus not permitted
          }
          if (sessionId === alarmSessionId) {
            stopAlarm();
          }
          try {
            notif.close();
          } catch (_) {
            // Ignore close errors
          }
        };
      } catch (_) {
        // Browser Notification unavailable
      }
    }
  }

  function stopAlarm() {
    const wasRinging = alarmRinging;
    alarmRinging = false;
    alarmSessionId += 1;
    if (notifyAbortController) {
      try {
        notifyAbortController.abort();
      } catch (_) {
        // Ignore abort error
      }
      notifyAbortController = null;
    }
    stopAlarmAudio();

    if (titleFlashId !== null) {
      clearInterval(titleFlashId);
      titleFlashId = null;
    }
    if (wasRinging || document.title !== 'Abyssal') {
      document.title = 'Abyssal';
    }

    if (activeNotification) {
      try {
        activeNotification.close();
      } catch (_) {
        // Ignore close errors
      }
      activeNotification = null;
    }

    if (els.alarmBanner) {
      els.alarmBanner.hidden = true;
    }

    syncLiveIndicators();
  }

  function startAlarm(durationLabel) {
    stopAlarm();
    alarmRinging = true;
    const sessionId = alarmSessionId;

    if (els.alarmSub) {
      els.alarmSub.textContent = `${durationLabel} session complete`;
    }
    if (els.alarmBanner) {
      els.alarmBanner.hidden = false;
    }

    if (soundEnabled) {
      alarmAudioActive = true;
      let burstCount = 1;
      playAlarmBurst();
      alarmIntervalId = setInterval(() => {
        if (!alarmRinging || !alarmAudioActive || !soundEnabled) {
          stopAlarmAudio();
          return;
        }
        burstCount += 1;
        if (burstCount > ALARM_MAX_BURSTS) {
          stopAlarmAudio();
          return;
        }
        playAlarmBurst();
      }, ALARM_REPEAT_MS);

      alarmAutoStopId = setTimeout(() => {
        stopAlarmAudio();
      }, ALARM_AUTO_STOP_MS);
    }

    let flashOn = true;
    document.title = 'Timer Done — Abyssal';
    titleFlashId = setInterval(() => {
      if (!alarmRinging) {
        clearInterval(titleFlashId);
        titleFlashId = null;
        document.title = 'Abyssal';
        return;
      }
      flashOn = !flashOn;
      document.title = flashOn ? 'Timer Done — Abyssal' : 'Abyssal';
    }, 1000);

    sendCompletionNotification(durationLabel, sessionId);
    syncLiveIndicators();
  }

  function syncSoundToggleUI() {
    if (els.soundBtn) els.soundBtn.setAttribute('aria-pressed', String(soundEnabled));
    if (els.soundOnIcon) els.soundOnIcon.hidden = !soundEnabled;
    if (els.soundOffIcon) els.soundOffIcon.hidden = soundEnabled;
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
    if (alarmRinging) {
      if (els.liveChip) {
        els.liveChip.hidden = document.body.dataset.view === 'timer';
        els.liveChip.classList.add('is-alarm');
        els.liveChip.title = 'Timer finished — click to view';
      }
      if (els.liveChipText) els.liveChipText.textContent = 'Done';
      if (els.navBadge) els.navBadge.textContent = 'Done';
    } else if (anyRunning) {
      const label = mode === 'timer'
        ? formatTimer(timerRemainingMs)
        : formatStopwatch(swElapsedMs).split('.')[0];
      if (els.liveChip) {
        els.liveChip.hidden = document.body.dataset.view === 'timer';
        els.liveChip.classList.remove('is-alarm');
        els.liveChip.title = 'Timer running — click to view';
      }
      if (els.liveChipText) els.liveChipText.textContent = label;
      if (els.navBadge) els.navBadge.textContent = label;
    } else {
      if (els.liveChip) {
        els.liveChip.hidden = true;
        els.liveChip.classList.remove('is-alarm');
        els.liveChip.title = 'Timer running — click to view';
      }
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
    const durationLabel = formatTimer(timerTotalMs);
    if (els.status) els.status.textContent = 'Done';
    if (els.sub) els.sub.textContent = 'Focus session finished';
    if (els.chronoCard) els.chronoCard.classList.add('is-complete');
    startAlarm(durationLabel);
    renderDisplay();
  }

  function checkTimerCompletion() {
    if (!timerRunning) return false;
    const rem = Math.max(0, timerEndEpoch - Date.now());
    timerRemainingMs = rem;
    if (rem <= 0) {
      completeTimer();
      return true;
    }
    return false;
  }

  function tick() {
    const nowPerf = performance.now();

    if (mode === 'timer' && timerRunning) {
      if (checkTimerCompletion()) {
        rafId = null;
        return;
      }
    }

    if (mode === 'stopwatch' && swRunning) {
      swElapsedMs = nowPerf - swStartPerf;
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
    // Keep countdown completion firing on wall-clock time even when minimized or after brief sleep
    if (mode === 'timer' && timerRunning && bgIntervalId === null) {
      bgIntervalId = setInterval(() => {
        if (!timerRunning) {
          clearBgInterval();
          return;
        }
        checkTimerCompletion();
      }, 500);
    }
  }

  function applyDurationFromInputs() {
    stopAlarm();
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
    stopAlarm();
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
    stopAlarm();
    unlockAudio();
    if (els.chronoCard) els.chronoCard.classList.remove('is-complete');
    if (mode === 'timer') {
      if (timerRemainingMs <= 0) {
        if (timerTotalMs <= 0) return;
        timerRemainingMs = timerTotalMs;
      }
      requestBrowserNotificationPermission();
      timerRunning = true;
      timerEndEpoch = Date.now() + timerRemainingMs;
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
      timerRemainingMs = Math.max(0, timerEndEpoch - Date.now());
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
    stopAlarm();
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

  function snoozeFiveMinutes() {
    stopAlarm();
    if (mode !== 'timer') {
      setMode('timer');
    }
    if (els.durHours) els.durHours.value = 0;
    if (els.durMinutes) els.durMinutes.value = 5;
    if (els.durSeconds) els.durSeconds.value = 0;
    applyDurationFromInputs();
    start();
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

  if (els.alarmDismissBtn) {
    els.alarmDismissBtn.addEventListener('click', stopAlarm);
  }
  if (els.alarmSnoozeBtn) {
    els.alarmSnoozeBtn.addEventListener('click', snoozeFiveMinutes);
  }

  if (els.soundBtn) {
    els.soundBtn.addEventListener('click', () => {
      soundEnabled = !soundEnabled;
      saveSoundPref(soundEnabled);
      syncSoundToggleUI();
      if (soundEnabled) {
        unlockAudio();
      } else {
        stopAlarmAudio();
      }
      window.showToast && window.showToast(soundEnabled ? 'Chime enabled' : 'Chime muted');
    });
  }

  if (els.liveChip) {
    els.liveChip.addEventListener('click', () => {
      window.AppRouter && window.AppRouter.switchView('timer');
    });
  }

  window.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Escape' && alarmRinging) {
        e.preventDefault();
        e.stopPropagation();
        stopAlarm();
      }
    },
    true
  );

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && mode === 'timer' && timerRunning) {
      if (!checkTimerCompletion()) {
        renderDisplay();
      }
    }
  });

  // Clear any static initial placeholder labels
  if (els.status) els.status.textContent = '';
  if (els.sub) els.sub.textContent = '';

  syncSoundToggleUI();

  window.TimerModule = {
    syncVisibility() {
      syncLiveIndicators();
    },
    stopAlarm,
  };

  renderDisplay();
})();
