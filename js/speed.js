/**
 * speed.js — Clean fast.com-inspired real browser network speed test.
 * Uses Cloudflare first, with a capped HTTPBin fallback when the primary endpoint is blocked.
 */
(function () {
  const DOWN_URL = 'https://speed.cloudflare.com/__down';
  const UP_URL = 'https://speed.cloudflare.com/__up';
  const TEST_SERVERS = [
    {
      name: 'Cloudflare Edge',
      downloadUrl: (bytes, token) => `${DOWN_URL}?bytes=${bytes}&t=${token}`,
      uploadUrl: UP_URL,
      durationMs: 7000,
      workers: 3,
      probeCount: 6,
      maxDownloadBytes: Infinity,
      downloadChunkBytes: null,
      uploadBytes: null,
    },
    {
      name: 'HTTPBin Backup',
      downloadUrl: (bytes, token) => `https://httpbin.org/bytes/${bytes}?t=${token}`,
      uploadUrl: 'https://httpbin.org/status/204',
      durationMs: 8000,
      workers: 1,
      probeCount: 3,
      maxDownloadBytes: 4_000_000,
      downloadChunkBytes: 1_000_000,
      uploadBytes: 500_000,
    },
  ];

  const els = {
    value: document.getElementById('speedValue'),
    unit: document.getElementById('speedUnit'),
    phase: document.getElementById('speedPhase'),
    progressFill: document.getElementById('speedProgressFill'),
    startBtn: document.getElementById('speedStartBtn'),
    iconRefresh: document.getElementById('speedIconRefresh'),
    iconStop: document.getElementById('speedIconStop'),
    hint: document.getElementById('speedActionHint'),
    error: document.getElementById('speedError'),
    moreBtn: document.getElementById('speedMoreBtn'),
    details: document.getElementById('speedDetails'),
    detailDownload: document.getElementById('detailDownload'),
    detailUpload: document.getElementById('detailUpload'),
    detailLatency: document.getElementById('detailLatency'),
    detailJitter: document.getElementById('detailJitter'),
    metaLine: document.getElementById('speedMetaLine'),
    navBadge: document.getElementById('navSpeedBadge'),
  };

  let controller = null;
  let running = false;
  let displayedSpeed = 0;
  let targetSpeed = 0;
  let counterRaf = null;
  let autoStarted = false;
  let activeServer = TEST_SERVERS[0];

  function formatMbps(val) {
    if (!Number.isFinite(val) || val <= 0) return '0';
    return Math.round(val).toString();
  }

  function animateCounter() {
    displayedSpeed += (targetSpeed - displayedSpeed) * 0.18;
    if (Math.abs(targetSpeed - displayedSpeed) < 0.05) {
      displayedSpeed = targetSpeed;
    }
    els.value.textContent = formatMbps(displayedSpeed);
    if (Math.abs(targetSpeed - displayedSpeed) >= 0.05 || running) {
      counterRaf = requestAnimationFrame(animateCounter);
    } else {
      counterRaf = null;
    }
  }

  function setSpeedDisplay(mbps, instant = false) {
    targetSpeed = Math.max(0, mbps);
    if (instant) {
      displayedSpeed = targetSpeed;
      els.value.textContent = mbps > 0 ? formatMbps(mbps) : '0';
    } else if (counterRaf === null) {
      counterRaf = requestAnimationFrame(animateCounter);
    }
  }

  function setProgress(pct) {
    els.progressFill.style.width = `${Math.min(100, Math.max(0, pct))}%`;
  }

  function setRunningUI(isRunning) {
    running = isRunning;
    els.startBtn.classList.toggle('is-testing', isRunning);
    els.startBtn.setAttribute('aria-label', isRunning ? 'Stop speed test' : 'Start speed test');
    els.hint.textContent = isRunning ? 'Click to stop test' : 'Click to test again';
    els.value.classList.toggle('is-testing', isRunning);
  }

  async function measureLatency(signal) {
    const samples = [];
    for (let i = 0; i < activeServer.probeCount; i++) {
      const t0 = performance.now();
      const res = await fetch(activeServer.downloadUrl(0, `${Date.now()}_${i}`), {
        cache: 'no-store',
        signal,
      });
      if (!res.ok) throw new Error(`${activeServer.name} returned HTTP ${res.status}`);
      await res.arrayBuffer();
      const dt = performance.now() - t0;
      if (i > 0) samples.push(dt); // Discard first cold handshake
    }
    const avg = samples.reduce((a, b) => a + b, 0) / samples.length;
    const min = Math.min(...samples);
    let jitterSum = 0;
    for (let i = 1; i < samples.length; i++) {
      jitterSum += Math.abs(samples[i] - samples[i - 1]);
    }
    const jitter = samples.length > 1 ? jitterSum / (samples.length - 1) : 0;
    return { latency: Math.round(min * 0.65 + avg * 0.35), jitter: Math.round(jitter * 10) / 10 };
  }

  async function downloadStream(bytes, signal, onChunk) {
    const res = await fetch(activeServer.downloadUrl(bytes, `${Date.now()}_${Math.random()}`), {
      cache: 'no-store',
      signal,
    });
    if (!res.ok) throw new Error(`${activeServer.name} download returned HTTP ${res.status}`);
    if (!res.body) {
      const buf = await res.arrayBuffer();
      onChunk(buf.byteLength);
      return;
    }
    const reader = res.body.getReader();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      onChunk(value.byteLength);
    }
  }

  async function measureDownload(signal) {
    const startTime = performance.now();
    let totalBytes = 0;
    const samples = [];
    let lastSampleTime = startTime;
    let lastSampleBytes = 0;

    // Warm-up probe to gauge link tier quickly
    const warmStart = performance.now();
    await downloadStream(1_000_000, signal, (n) => {
      totalBytes += n;
    });
    const warmDur = Math.max(0.05, (performance.now() - warmStart) / 1000);
    const estMbps = (1_000_000 * 8) / warmDur / 1_000_000;
    setSpeedDisplay(estMbps);
    els.detailDownload.textContent = `${formatMbps(estMbps)} Mbps`;

    // Choose payload size appropriate for connection speed
    const chunkBytes = activeServer.downloadChunkBytes ||
      (estMbps > 80 ? 25_000_000 : estMbps > 20 ? 10_000_000 : 4_000_000);
    const testDurationMs = activeServer.durationMs;
    const maxDownloadBytes = activeServer.maxDownloadBytes;
    const phaseStart = performance.now();
    totalBytes = 0;
    lastSampleTime = phaseStart;
    lastSampleBytes = 0;

    const record = (n) => {
      totalBytes += n;
      const now = performance.now();
      const elapsedWindow = (now - lastSampleTime) / 1000;
      if (elapsedWindow >= 0.22) {
        const instMbps = ((totalBytes - lastSampleBytes) * 8) / elapsedWindow / 1_000_000;
        samples.push(instMbps);
        const avgMbps = (totalBytes * 8) / Math.max(0.05, (now - phaseStart) / 1000) / 1_000_000;
        // Blend for responsive fast.com-like feel
        const blended = instMbps * 0.45 + avgMbps * 0.55;
        setSpeedDisplay(blended);
        els.detailDownload.textContent = `${formatMbps(blended)} Mbps`;
        lastSampleTime = now;
        lastSampleBytes = totalBytes;
        setProgress(16 + Math.min(54, ((now - phaseStart) / testDurationMs) * 54));
      }
    };

    const phaseController = new AbortController();
    const abortPhase = () => phaseController.abort();
    if (signal.aborted) phaseController.abort();
    else signal.addEventListener('abort', abortPhase, { once: true });

    const workers = Array.from({ length: activeServer.workers }, async () => {
      while (
        performance.now() - phaseStart < testDurationMs &&
        !phaseController.signal.aborted &&
        totalBytes < maxDownloadBytes
      ) {
        const requestBytes = Math.min(chunkBytes, maxDownloadBytes - totalBytes);
        await downloadStream(requestBytes, phaseController.signal, record);
      }
    });

    let timeoutId;
    const workerResults = await Promise.race([
      Promise.allSettled(workers),
      new Promise((resolve) => {
        timeoutId = setTimeout(() => resolve(null), testDurationMs + 2500);
      }),
    ]);
    clearTimeout(timeoutId);
    phaseController.abort();
    signal.removeEventListener('abort', abortPhase);
    if (signal.aborted) {
      const abortError = new Error('Speed test stopped');
      abortError.name = 'AbortError';
      throw abortError;
    }
    const workerError = workerResults?.find(
      (result) => result.status === 'rejected' && result.reason?.name !== 'AbortError'
    );
    if (workerError) throw workerError.reason;

    const totalDur = Math.max(0.1, (performance.now() - phaseStart) / 1000);
    const overallMbps = (totalBytes * 8) / totalDur / 1_000_000;

    // Trimmed mean of steady-state samples for accuracy
    if (samples.length >= 4) {
      const sorted = [...samples].sort((a, b) => a - b);
      const cut = Math.floor(sorted.length * 0.15);
      const trimmed = sorted.slice(cut, sorted.length - cut);
      const trimmedAvg = trimmed.reduce((a, b) => a + b, 0) / trimmed.length;
      return Math.max(overallMbps, trimmedAvg) * 0.6 + overallMbps * 0.4;
    }
    return overallMbps > 0 ? overallMbps : estMbps;
  }

  async function measureUpload(signal, refDownMbps) {
    const payloadSize = activeServer.uploadBytes ||
      (refDownMbps > 50 ? 4_000_000 : refDownMbps > 15 ? 2_000_000 : 1_000_000);
    const payload = new Uint8Array(payloadSize);
    const speeds = [];

    for (let i = 0; i < 3; i++) {
      if (signal.aborted) break;
      const t0 = performance.now();
      const res = await fetch(activeServer.uploadUrl, {
        method: 'POST',
        body: payload,
        headers: { 'Content-Type': 'application/octet-stream' },
        cache: 'no-store',
        signal,
      });
      if (!res.ok) throw new Error(`${activeServer.name} upload returned HTTP ${res.status}`);
      await res.text();
      const dt = Math.max(0.05, (performance.now() - t0) / 1000);
      const mbps = (payloadSize * 8) / dt / 1_000_000;
      speeds.push(mbps);
      const avg = speeds.reduce((a, b) => a + b, 0) / speeds.length;
      els.detailUpload.textContent = `${formatMbps(avg)} Mbps`;
      setProgress(74 + ((i + 1) / 3) * 24);
    }
    return speeds.length ? speeds.reduce((a, b) => a + b, 0) / speeds.length : 0;
  }

  async function startTest() {
    if (running) {
      stopTest();
      return;
    }

    controller = new AbortController();
    const { signal } = controller;

    els.error.hidden = true;
    els.detailDownload.textContent = 'Testing...';
    els.detailUpload.textContent = 'Waiting...';
    els.detailLatency.textContent = 'Testing...';
    els.detailJitter.textContent = 'Testing...';
    els.phase.textContent = 'Measuring latency...';
    els.metaLine.textContent = 'Server: Finding a reachable test endpoint...';
    setSpeedDisplay(0, true);
    setProgress(4);
    setRunningUI(true);

    try {
      const failures = [];
      for (let i = 0; i < TEST_SERVERS.length; i++) {
        activeServer = TEST_SERVERS[i];
        if (i > 0) {
          setSpeedDisplay(0, true);
          els.detailDownload.textContent = 'Testing...';
          els.detailUpload.textContent = 'Waiting...';
          els.detailLatency.textContent = 'Testing...';
          els.detailJitter.textContent = 'Testing...';
          setProgress(4);
          els.phase.textContent = 'Primary test server unavailable; trying backup...';
          els.metaLine.textContent = `Server: ${activeServer.name} · Retrying`;
        }

        try {
          const { latency, jitter } = await measureLatency(signal);
          els.detailLatency.textContent = `${latency} ms`;
          els.detailJitter.textContent = `${jitter} ms`;
          setProgress(15);

          els.phase.textContent = 'Measuring download speed...';
          els.metaLine.textContent = `Server: ${activeServer.name} · Downloading`;
          const downMbps = await measureDownload(signal);
          setSpeedDisplay(downMbps);
          els.detailDownload.textContent = `${formatMbps(downMbps)} Mbps`;
          setProgress(72);

          els.phase.textContent = 'Measuring upload speed...';
          els.metaLine.textContent = `Server: ${activeServer.name} · Uploading`;
          const upMbps = await measureUpload(signal, downMbps);
          els.detailUpload.textContent = `${formatMbps(upMbps)} Mbps`;

          setSpeedDisplay(downMbps);
          setProgress(100);
          els.phase.textContent = 'Test complete';
          const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
          els.metaLine.textContent = `Server: ${activeServer.name} · Tested at ${timeStr}`;
          if (els.navBadge) {
            els.navBadge.textContent = `${formatMbps(downMbps)} Mbps`;
          }
          setRunningUI(false);
          return;
        } catch (err) {
          if (signal.aborted || (err && err.name === 'AbortError')) throw err;
          failures.push(`${activeServer.name}: ${err?.message || 'Unknown error'}`);
          console.warn(`${activeServer.name} speed test failed:`, err);
        }
      }
      throw new Error(failures.join(' | '));
    } catch (err) {
      setRunningUI(false);
      if (err && err.name === 'AbortError') {
        els.phase.textContent = 'Test stopped';
        setProgress(0);
        return;
      }
      console.error('Speed test error:', err);
      els.phase.textContent = 'Connection error';
      els.error.textContent = `Unable to reach the speed-test services. Your internet may still be connected; a browser or network restriction can block these endpoints. Details: ${err?.message || 'Unknown network error'}`;
      els.error.hidden = false;
      setProgress(0);
    }
  }

  function stopTest() {
    if (controller) {
      controller.abort();
      controller = null;
    }
  }

  els.startBtn.addEventListener('click', startTest);

  els.moreBtn.addEventListener('click', () => {
    const expanded = els.moreBtn.getAttribute('aria-expanded') === 'true';
    els.moreBtn.setAttribute('aria-expanded', String(!expanded));
    els.details.hidden = expanded;
    els.moreBtn.textContent = expanded ? 'Show more info' : 'Hide extra info';
  });

  window.SpeedChecker = {
    onViewEnter() {
      if (!autoStarted) {
        autoStarted = true;
        startTest();
      }
    },
    stopTest,
  };
})();
