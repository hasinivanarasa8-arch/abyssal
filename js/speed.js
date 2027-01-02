/**
 * speed.js — Clean fast.com-inspired real browser network speed test.
 * Proxy-resilient multi-provider engine:
 *   1. Cloudflare Edge (preflight-free upload, resilient workers)
 *   2. M-Lab NDT7 (Google Measurement Lab WebSocket download/upload/RTT)
 *   3. CacheFly CDN (uncompressed raw 1 MB binary)
 *   4. jsDelivr Global CDN (immutable uncompressed binary asset)
 */
(function () {
  const CF_DOWN_URL = 'https://speed.cloudflare.com/__down';
  const CF_UP_URL = 'https://speed.cloudflare.com/__up';
  const MLAB_LOCATE_URL = 'https://locate.measurementlab.net/v2/nearest/ndt/ndt7';
  const CACHEFLY_URL = 'https://cachefly.cachefly.net/1mb.test';
  const JSDELIVR_URL =
    'https://cdn.jsdelivr.net/gh/mrdoob/three.js@r160/examples/textures/2294472375_24a3b8ef46_o.jpg';

  const TEST_PROVIDERS = [
    {
      id: 'cloudflare',
      name: 'Cloudflare Edge',
      type: 'http',
      latencyMethod: 'GET',
      latencyUrl: (token) => `${CF_DOWN_URL}?bytes=0&t=${token}`,
      downloadUrl: (bytes, token) => `${CF_DOWN_URL}?bytes=${bytes}&t=${token}`,
      uploadUrl: CF_UP_URL,
      durationMs: 6500,
      workers: 2,
      probeCount: 5,
      warmupBytes: 500_000,
      maxDownloadBytes: Infinity,
      downloadChunkBytes: null,
      uploadBytes: null,
    },
    {
      id: 'mlab',
      name: 'M-Lab NDT7',
      type: 'ndt7',
      downloadDurationMs: 6500,
      uploadDurationMs: 5500,
    },
    {
      id: 'cachefly',
      name: 'CacheFly CDN',
      type: 'http',
      latencyMethod: 'HEAD',
      latencyUrl: (token) => `${CACHEFLY_URL}?t=${token}`,
      downloadUrl: (_bytes, token) => `${CACHEFLY_URL}?t=${token}`,
      uploadUrl: null,
      durationMs: 6000,
      workers: 2,
      probeCount: 4,
      warmupBytes: 1_048_576,
      maxDownloadBytes: 12_000_000,
      downloadChunkBytes: 1_048_576,
      uploadBytes: null,
    },
    {
      id: 'jsdelivr',
      name: 'jsDelivr CDN',
      type: 'http',
      latencyMethod: 'HEAD',
      latencyUrl: (token) => `${JSDELIVR_URL}?t=${token}`,
      downloadUrl: (_bytes, token) => `${JSDELIVR_URL}?t=${token}`,
      uploadUrl: null,
      durationMs: 6000,
      workers: 2,
      probeCount: 4,
      warmupBytes: 748_648,
      maxDownloadBytes: 12_000_000,
      downloadChunkBytes: 748_648,
      uploadBytes: null,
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
    navBadge: document.getElementById('navSpeedBadge'),
  };

  if (!els.startBtn || !els.value) return;

  let controller = null;
  let running = false;
  let displayedSpeed = 0;
  let targetSpeed = 0;
  let counterRaf = null;
  let autoStarted = false;

  function makeAbortError() {
    const err = new Error('Speed test stopped');
    err.name = 'AbortError';
    return err;
  }

  function isAbortError(err, signal) {
    return Boolean(signal?.aborted || (err && err.name === 'AbortError'));
  }

  function formatMbps(val) {
    if (!Number.isFinite(val) || val <= 0) return '0';
    return Math.round(val).toString();
  }

  function animateCounter() {
    displayedSpeed += (targetSpeed - displayedSpeed) * 0.09;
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
    if (els.progressFill) {
      els.progressFill.style.width = `${Math.min(100, Math.max(0, pct))}%`;
    }
  }

  function setRunningUI(isRunning) {
    running = isRunning;
    els.startBtn.classList.toggle('is-testing', isRunning);
    els.startBtn.setAttribute('aria-label', isRunning ? 'Stop speed test' : 'Start speed test');
    if (els.hint) els.hint.textContent = isRunning ? 'Stop test' : 'Run again';
    els.value.classList.toggle('is-testing', isRunning);
    if (window.OceanFX && typeof window.OceanFX.setSpeedTesting === 'function') {
      window.OceanFX.setSpeedTesting(Boolean(isRunning));
    }
  }

  function createSpeedSmoother(phaseStart) {
    const WINDOW_MS = 1600;
    const MIN_ELAPSED_MS = 300;
    const SETTLE_ELAPSED_MS = 450;
    const MIN_WINDOW_SPAN_MS = 350;
    const UPDATE_INTERVAL_MS = 250;
    const HISTORY_STEP_MS = 50;

    const history = [{ t: phaseStart, bytes: 0 }];
    const samples = [];
    let lastUpdateTime = phaseStart;
    let ema = null;
    let lastDisplayed = null;

    function update(now, totalBytes) {
      if (!Number.isFinite(now) || !Number.isFinite(totalBytes) || now <= phaseStart || totalBytes <= 0) {
        return null;
      }

      const last = history[history.length - 1];
      if (history.length > 1 && now - history[history.length - 2].t < HISTORY_STEP_MS) {
        last.t = now;
        last.bytes = totalBytes;
      } else {
        history.push({ t: now, bytes: totalBytes });
      }
      while (history.length > 2 && now - history[1].t >= WINDOW_MS) {
        history.shift();
      }

      const elapsedMs = now - phaseStart;
      if (elapsedMs < MIN_ELAPSED_MS || now - lastUpdateTime < UPDATE_INTERVAL_MS) {
        return null;
      }
      lastUpdateTime = now;

      const avgMbps = (totalBytes * 8) / (elapsedMs / 1000) / 1_000_000;
      const oldest = history[0];
      const spanMs = now - oldest.t;
      const hasWindow = elapsedMs >= SETTLE_ELAPSED_MS && spanMs >= MIN_WINDOW_SPAN_MS;
      const windowMbps = hasWindow
        ? (Math.max(0, totalBytes - oldest.bytes) * 8) / (spanMs / 1000) / 1_000_000
        : avgMbps;

      if (hasWindow && Number.isFinite(windowMbps) && windowMbps > 0) {
        samples.push(windowMbps);
      }

      const candidate = hasWindow ? windowMbps : avgMbps;
      if (!Number.isFinite(candidate) || !Number.isFinite(avgMbps)) return null;

      ema = ema === null ? candidate : ema * 0.8 + candidate * 0.2;
      const rawDisplay = ema * 0.55 + avgMbps * 0.45;

      let displayMbps = rawDisplay;
      if (lastDisplayed !== null) {
        const maxUp = Math.max(1.2, Math.max(lastDisplayed, rawDisplay) * 0.1);
        const maxDown = Math.max(0.8, lastDisplayed * 0.08);
        if (displayMbps > lastDisplayed + maxUp) {
          displayMbps = lastDisplayed + maxUp;
        } else if (displayMbps < lastDisplayed - maxDown) {
          displayMbps = lastDisplayed - maxDown;
        }
      }

      lastDisplayed = Math.max(0, displayMbps);
      return lastDisplayed;
    }

    return { update, samples };
  }

  function summarizeDownload(samples, totalBytes, elapsedSec, fallbackMbps) {
    const overallMbps = (totalBytes * 8) / Math.max(0.1, elapsedSec) / 1_000_000;
    if (samples.length >= 4) {
      const sorted = [...samples].sort((a, b) => a - b);
      const cut = Math.floor(sorted.length * 0.15);
      const trimmed = sorted.slice(cut, sorted.length - cut);
      const trimmedAvg = trimmed.reduce((a, b) => a + b, 0) / trimmed.length;
      return Math.max(overallMbps, trimmedAvg) * 0.6 + overallMbps * 0.4;
    }
    return overallMbps > 0 ? overallMbps : fallbackMbps;
  }

  async function fetchWithTimeout(url, options, timeoutMs, signal) {
    if (signal?.aborted) throw makeAbortError();
    const local = new AbortController();
    let timedOut = false;
    const onOuterAbort = () => local.abort();
    if (signal) signal.addEventListener('abort', onOuterAbort, { once: true });
    const timer = setTimeout(() => {
      timedOut = true;
      local.abort();
    }, timeoutMs);
    try {
      return await fetch(url, { ...options, signal: local.signal });
    } catch (err) {
      if (signal?.aborted) throw makeAbortError();
      if (timedOut) throw new Error('Request timed out');
      throw err;
    } finally {
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onOuterAbort);
    }
  }

  async function measureHttpLatency(provider, signal) {
    const samples = [];
    for (let i = 0; i < provider.probeCount; i++) {
      const t0 = performance.now();
      const res = await fetchWithTimeout(
        provider.latencyUrl(`${Date.now()}_${i}_${Math.random().toString(36).slice(2, 7)}`),
        { method: provider.latencyMethod || 'GET', cache: 'no-store' },
        6000,
        signal
      );
      if (!res.ok) throw new Error(`${provider.name} returned HTTP ${res.status}`);
      if ((provider.latencyMethod || 'GET') !== 'HEAD') {
        await res.arrayBuffer();
      }
      const dt = performance.now() - t0;
      if (i > 0 || provider.probeCount === 1) samples.push(dt); // Discard first cold handshake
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

  async function downloadStream(provider, bytes, signal, onChunk, idleTimeoutMs = 7000) {
    if (signal?.aborted) throw makeAbortError();
    const local = new AbortController();
    let timedOut = false;
    const onOuterAbort = () => local.abort();
    if (signal) signal.addEventListener('abort', onOuterAbort, { once: true });

    let idleTimer = setTimeout(() => {
      timedOut = true;
      local.abort();
    }, idleTimeoutMs);

    const resetIdle = () => {
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => {
        timedOut = true;
        local.abort();
      }, idleTimeoutMs);
    };

    try {
      const url = provider.downloadUrl(
        bytes,
        `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
      );
      const res = await fetch(url, { cache: 'no-store', signal: local.signal });
      if (!res.ok) throw new Error(`${provider.name} download returned HTTP ${res.status}`);
      resetIdle();
      if (!res.body) {
        const buf = await res.arrayBuffer();
        onChunk(buf.byteLength);
        return;
      }
      const reader = res.body.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        resetIdle();
        onChunk(value.byteLength);
      }
    } catch (err) {
      if (signal?.aborted) throw makeAbortError();
      if (timedOut) throw new Error(`${provider.name} download timed out`);
      throw err;
    } finally {
      clearTimeout(idleTimer);
      if (signal) signal.removeEventListener('abort', onOuterAbort);
    }
  }

  async function measureHttpDownload(provider, signal) {
    let warmBytes = 0;
    const warmStart = performance.now();
    await downloadStream(provider, provider.warmupBytes || 500_000, signal, (n) => {
      warmBytes += n;
    });
    if (warmBytes < 10_000) {
      throw new Error(`${provider.name} returned empty payload`);
    }
    const warmDur = Math.max(0.05, (performance.now() - warmStart) / 1000);
    const estMbps = (warmBytes * 8) / warmDur / 1_000_000;

    const chunkBytes =
      provider.downloadChunkBytes ||
      (estMbps > 80 ? 15_000_000 : estMbps > 20 ? 8_000_000 : 3_000_000);
    const testDurationMs = provider.durationMs;
    const maxDownloadBytes = provider.maxDownloadBytes;
    const phaseStart = performance.now();
    let totalBytes = 0;
    const smoother = createSpeedSmoother(phaseStart);

    const phaseController = new AbortController();
    const abortPhase = () => phaseController.abort();
    if (signal.aborted) phaseController.abort();
    else signal.addEventListener('abort', abortPhase, { once: true });

    const record = (n) => {
      if (phaseController.signal.aborted) return;
      totalBytes += n;
      const now = performance.now();
      const smoothed = smoother.update(now, totalBytes);
      if (smoothed !== null) {
        setSpeedDisplay(smoothed);
        if (els.detailDownload) els.detailDownload.textContent = `${formatMbps(smoothed)} Mbps`;
        setProgress(16 + Math.min(54, ((now - phaseStart) / testDurationMs) * 54));
      }
    };

    const workers = Array.from({ length: provider.workers }, async () => {
      while (
        performance.now() - phaseStart < testDurationMs &&
        !phaseController.signal.aborted &&
        totalBytes < maxDownloadBytes
      ) {
        const requestBytes = Math.min(chunkBytes, maxDownloadBytes - totalBytes);
        await downloadStream(provider, requestBytes, phaseController.signal, record);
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

    if (signal.aborted) throw makeAbortError();

    const workerError = workerResults?.find(
      (result) => result.status === 'rejected' && result.reason?.name !== 'AbortError'
    );
    // Tolerate a transient single-worker reset if we already captured substantial real data
    if (workerError && totalBytes < 250_000) {
      throw workerError.reason;
    }

    const totalDur = Math.max(0.1, (performance.now() - phaseStart) / 1000);
    return summarizeDownload(smoother.samples, totalBytes, totalDur, estMbps);
  }

  async function postSimpleUpload(url, payloadSize, signal, timeoutMs = 10000) {
    // Using text/plain Blob avoids CORS OPTIONS preflight, which strict HTTP proxies often block
    const payload = new Blob([new Uint8Array(payloadSize)], { type: 'text/plain' });
    const t0 = performance.now();
    const res = await fetchWithTimeout(
      url,
      {
        method: 'POST',
        body: payload,
        cache: 'no-store',
      },
      timeoutMs,
      signal
    );
    if (!res.ok) throw new Error(`Upload returned HTTP ${res.status}`);
    await res.text();
    const dt = Math.max(0.05, (performance.now() - t0) / 1000);
    return (payloadSize * 8) / dt / 1_000_000;
  }

  async function measureHttpUpload(provider, signal, refDownMbps) {
    let payloadSize =
      provider.uploadBytes ||
      (refDownMbps > 50 ? 2_000_000 : refDownMbps > 15 ? 1_000_000 : 500_000);
    const speeds = [];

    for (let i = 0; i < 3; i++) {
      if (signal.aborted) throw makeAbortError();
      try {
        const mbps = await postSimpleUpload(provider.uploadUrl, payloadSize, signal, 12000);
        speeds.push(mbps);
      } catch (err) {
        if (isAbortError(err, signal)) throw err;
        // Some hostel proxies enforce a strict small POST body cap; retry once with 250 KB
        if (i === 0 && payloadSize > 250_000) {
          payloadSize = 250_000;
          const mbps = await postSimpleUpload(provider.uploadUrl, payloadSize, signal, 10000);
          speeds.push(mbps);
        } else if (speeds.length > 0) {
          break;
        } else {
          throw err;
        }
      }
      const avg = speeds.reduce((a, b) => a + b, 0) / speeds.length;
      if (els.detailUpload) els.detailUpload.textContent = `${formatMbps(avg)} Mbps`;
      setProgress(74 + ((i + 1) / 3) * 24);
    }
    return speeds.length ? speeds.reduce((a, b) => a + b, 0) / speeds.length : null;
  }

  async function measureFallbackUpload(signal, skipCloudflare = false) {
    // Gentle single-shot upload probes (avoids tripping 429 rate limits on shared NAT IPs)
    const fallbackTargets = [
      ...(skipCloudflare ? [] : [{ url: CF_UP_URL, size: 500_000 }]),
      { url: 'https://httpbin.org/status/204', size: 250_000 },
    ];
    for (const target of fallbackTargets) {
      if (signal.aborted) throw makeAbortError();
      try {
        const mbps = await postSimpleUpload(target.url, target.size, signal, 8000);
        setProgress(98);
        return mbps;
      } catch (err) {
        if (isAbortError(err, signal)) throw err;
      }
    }
    return null;
  }

  function runNdt7Download(wsUrl, durationMs, signal) {
    return new Promise((resolve, reject) => {
      if (signal.aborted) {
        reject(makeAbortError());
        return;
      }

      const connectStart = performance.now();
      let ws;
      try {
        ws = new WebSocket(wsUrl, 'net.measurementlab.ndt.v7');
        ws.binaryType = 'arraybuffer';
      } catch (err) {
        reject(err);
        return;
      }

      let settled = false;
      let stopping = false;
      let opened = false;
      let phaseStart = 0;
      let totalBytes = 0;
      let smoother = null;
      let minRttMs = null;
      let rttVarMs = null;
      const rttSamples = [];
      let handshakeMs = null;
      let runTimer = null;

      const cleanup = () => {
        clearTimeout(connectTimer);
        clearTimeout(runTimer);
        signal.removeEventListener('abort', onAbort);
      };

      const finish = () => {
        if (settled) return;
        settled = true;
        cleanup();
        if (signal.aborted) {
          reject(makeAbortError());
          return;
        }
        if (totalBytes < 100_000) {
          reject(new Error('M-Lab NDT7 download received insufficient data'));
          return;
        }
        const elapsedSec = Math.max(0.1, (performance.now() - phaseStart) / 1000);
        const downMbps = summarizeDownload(smoother ? smoother.samples : [], totalBytes, elapsedSec, 0);

        let latency = handshakeMs != null ? Math.round(handshakeMs) : 0;
        if (minRttMs != null) {
          const avgRtt = rttSamples.length
            ? rttSamples.reduce((a, b) => a + b, 0) / rttSamples.length
            : minRttMs;
          latency = Math.round(minRttMs * 0.65 + avgRtt * 0.35);
        }
        let jitter = rttVarMs != null ? Math.round(rttVarMs * 10) / 10 : 0;
        if (!jitter && rttSamples.length > 1) {
          let sum = 0;
          for (let i = 1; i < rttSamples.length; i++) {
            sum += Math.abs(rttSamples[i] - rttSamples[i - 1]);
          }
          jitter = Math.round((sum / (rttSamples.length - 1)) * 10) / 10;
        }
        resolve({ downMbps, latency, jitter });
      };

      const fail = (err) => {
        if (settled) return;
        settled = true;
        cleanup();
        try {
          ws.close();
        } catch {}
        reject(err);
      };

      const onAbort = () => {
        stopping = true;
        fail(makeAbortError());
      };
      signal.addEventListener('abort', onAbort, { once: true });

      const connectTimer = setTimeout(() => {
        if (!opened) {
          stopping = true;
          fail(new Error('M-Lab NDT7 download connection timed out'));
        }
      }, 7000);

      ws.onopen = () => {
        opened = true;
        clearTimeout(connectTimer);
        handshakeMs = performance.now() - connectStart;
        if (els.detailLatency) els.detailLatency.textContent = `${Math.round(handshakeMs)} ms`;
        if (els.detailJitter) els.detailJitter.textContent = '0 ms';
        setProgress(15);
        if (els.phase) els.phase.textContent = 'Testing download';

        phaseStart = performance.now();
        smoother = createSpeedSmoother(phaseStart);
        runTimer = setTimeout(() => {
          stopping = true;
          try {
            ws.close();
          } catch {}
          finish();
        }, durationMs);
      };

      ws.onmessage = (ev) => {
        if (stopping || settled) return;
        if (typeof ev.data === 'string') {
          totalBytes += ev.data.length;
          try {
            const msg = JSON.parse(ev.data);
            const tcp = msg && msg.TCPInfo;
            if (tcp) {
              if (tcp.MinRTT > 0) minRttMs = tcp.MinRTT / 1000;
              if (tcp.RTT > 0) rttSamples.push(tcp.RTT / 1000);
              if (tcp.RTTVar > 0) rttVarMs = tcp.RTTVar / 1000;
              if (minRttMs != null && els.detailLatency) {
                els.detailLatency.textContent = `${Math.round(minRttMs)} ms`;
              }
              if (rttVarMs != null && els.detailJitter) {
                els.detailJitter.textContent = `${Math.round(rttVarMs * 10) / 10} ms`;
              }
            }
          } catch {}
        } else if (ev.data && ev.data.byteLength) {
          totalBytes += ev.data.byteLength;
        }

        const now = performance.now();
        if (smoother) {
          const smoothed = smoother.update(now, totalBytes);
          if (smoothed !== null) {
            setSpeedDisplay(smoothed);
            if (els.detailDownload) els.detailDownload.textContent = `${formatMbps(smoothed)} Mbps`;
            setProgress(16 + Math.min(54, ((now - phaseStart) / durationMs) * 54));
          }
        }
      };

      ws.onerror = () => {
        if (!stopping && !settled) {
          fail(new Error('M-Lab NDT7 download WebSocket error'));
        }
      };

      ws.onclose = () => {
        finish();
      };
    });
  }

  function runNdt7Upload(wsUrl, durationMs, signal) {
    return new Promise((resolve, reject) => {
      if (signal.aborted) {
        reject(makeAbortError());
        return;
      }

      let ws;
      try {
        ws = new WebSocket(wsUrl, 'net.measurementlab.ndt.v7');
      } catch (err) {
        reject(err);
        return;
      }

      let settled = false;
      let stopping = false;
      let opened = false;
      let phaseStart = 0;
      let sentBytes = 0;
      let serverMbps = null;
      let lastUiUpdate = 0;
      let runTimer = null;
      let pumpTimer = null;
      const chunk = new Uint8Array(65536);

      const cleanup = () => {
        clearTimeout(connectTimer);
        clearTimeout(runTimer);
        clearTimeout(pumpTimer);
        signal.removeEventListener('abort', onAbort);
      };

      const finish = () => {
        if (settled) return;
        settled = true;
        cleanup();
        if (signal.aborted) {
          reject(makeAbortError());
          return;
        }
        const elapsedSec = Math.max(0.1, (performance.now() - phaseStart) / 1000);
        const buffered = ws.bufferedAmount || 0;
        const ackedBytes = Math.max(0, sentBytes - buffered);
        const clientMbps = (ackedBytes * 8) / elapsedSec / 1_000_000;
        const finalMbps = serverMbps != null && serverMbps > 0 ? serverMbps : clientMbps;
        resolve(finalMbps > 0 ? finalMbps : null);
      };

      const fail = (err) => {
        if (settled) return;
        settled = true;
        cleanup();
        try {
          ws.close();
        } catch {}
        reject(err);
      };

      const onAbort = () => {
        stopping = true;
        fail(makeAbortError());
      };
      signal.addEventListener('abort', onAbort, { once: true });

      const connectTimer = setTimeout(() => {
        if (!opened) {
          stopping = true;
          fail(new Error('M-Lab NDT7 upload connection timed out'));
        }
      }, 7000);

      const pump = () => {
        if (stopping || settled || ws.readyState !== WebSocket.OPEN) return;
        try {
          while (ws.bufferedAmount < 1024 * 1024 && !stopping) {
            ws.send(chunk);
            sentBytes += chunk.byteLength;
          }
        } catch {
          return;
        }
        const now = performance.now();
        if (now - lastUiUpdate >= 220) {
          lastUiUpdate = now;
          const elapsedSec = Math.max(0.1, (now - phaseStart) / 1000);
          const clientMbps =
            (Math.max(0, sentBytes - (ws.bufferedAmount || 0)) * 8) / elapsedSec / 1_000_000;
          const liveMbps = serverMbps != null && serverMbps > 0 ? serverMbps : clientMbps;
          if (liveMbps > 0 && els.detailUpload) {
            els.detailUpload.textContent = `${formatMbps(liveMbps)} Mbps`;
          }
          setProgress(74 + Math.min(24, ((now - phaseStart) / durationMs) * 24));
        }
        pumpTimer = setTimeout(pump, 12);
      };

      ws.onopen = () => {
        opened = true;
        clearTimeout(connectTimer);
        phaseStart = performance.now();
        lastUiUpdate = phaseStart;
        runTimer = setTimeout(() => {
          stopping = true;
          try {
            ws.close();
          } catch {}
          finish();
        }, durationMs);
        pump();
      };

      ws.onmessage = (ev) => {
        if (typeof ev.data !== 'string') return;
        try {
          const msg = JSON.parse(ev.data);
          const tcp = msg && msg.TCPInfo;
          if (tcp && tcp.BytesReceived > 0 && tcp.ElapsedTime > 0) {
            serverMbps = (tcp.BytesReceived * 8) / (tcp.ElapsedTime / 1_000_000) / 1_000_000;
          }
        } catch {}
      };

      ws.onerror = () => {
        if (!stopping && !settled) {
          fail(new Error('M-Lab NDT7 upload WebSocket error'));
        }
      };

      ws.onclose = () => {
        finish();
      };
    });
  }

  async function runMlabProvider(provider, signal) {
    const res = await fetchWithTimeout(MLAB_LOCATE_URL, { cache: 'no-store' }, 8000, signal);
    if (!res.ok) throw new Error(`M-Lab locate returned HTTP ${res.status}`);
    const data = await res.json();
    const candidates = Array.isArray(data?.results) ? data.results.slice(0, 2) : [];
    if (!candidates.length) throw new Error('No M-Lab servers available');

    let lastErr = null;
    for (const candidate of candidates) {
      const dlUrl = candidate?.urls?.['wss:///ndt/v7/download'];
      const ulUrl = candidate?.urls?.['wss:///ndt/v7/upload'];
      if (!dlUrl) continue;
      try {
        const { downMbps, latency, jitter } = await runNdt7Download(
          dlUrl,
          provider.downloadDurationMs,
          signal
        );
        if (els.detailLatency) els.detailLatency.textContent = `${latency} ms`;
        if (els.detailJitter) els.detailJitter.textContent = `${jitter} ms`;
        setSpeedDisplay(downMbps);
        if (els.detailDownload) els.detailDownload.textContent = `${formatMbps(downMbps)} Mbps`;
        setProgress(72);

        if (els.phase) els.phase.textContent = 'Testing upload';
        let upMbps = null;
        if (ulUrl) {
          try {
            upMbps = await runNdt7Upload(ulUrl, provider.uploadDurationMs, signal);
          } catch (uploadErr) {
            if (isAbortError(uploadErr, signal)) throw uploadErr;
            console.warn('M-Lab NDT7 upload unavailable:', uploadErr);
          }
        }
        if (upMbps == null) {
          upMbps = await measureFallbackUpload(signal);
        }
        return { downMbps, upMbps };
      } catch (err) {
        if (isAbortError(err, signal)) throw err;
        lastErr = err;
      }
    }
    throw lastErr || new Error('M-Lab NDT7 test failed');
  }

  async function runHttpProvider(provider, signal) {
    const { latency, jitter } = await measureHttpLatency(provider, signal);
    if (els.detailLatency) els.detailLatency.textContent = `${latency} ms`;
    if (els.detailJitter) els.detailJitter.textContent = `${jitter} ms`;
    setProgress(15);

    if (els.phase) els.phase.textContent = 'Testing download';
    const downMbps = await measureHttpDownload(provider, signal);
    setSpeedDisplay(downMbps);
    if (els.detailDownload) els.detailDownload.textContent = `${formatMbps(downMbps)} Mbps`;
    setProgress(72);

    if (els.phase) els.phase.textContent = 'Testing upload';
    let upMbps = null;
    if (provider.uploadUrl) {
      try {
        upMbps = await measureHttpUpload(provider, signal, downMbps);
      } catch (uploadErr) {
        if (isAbortError(uploadErr, signal)) throw uploadErr;
        console.warn(`${provider.name} upload unavailable:`, uploadErr);
      }
    }
    if (upMbps == null) {
      upMbps = await measureFallbackUpload(signal, provider.id === 'cloudflare');
    }
    return { downMbps, upMbps };
  }

  async function startTest() {
    if (running) {
      stopTest();
      return;
    }

    const myController = new AbortController();
    controller = myController;
    const { signal } = myController;

    if (els.error) els.error.hidden = true;
    if (els.detailDownload) els.detailDownload.textContent = 'Testing';
    if (els.detailUpload) els.detailUpload.textContent = 'Waiting';
    if (els.detailLatency) els.detailLatency.textContent = 'Testing';
    if (els.detailJitter) els.detailJitter.textContent = 'Testing';
    if (els.phase) els.phase.textContent = 'Measuring latency';
    setSpeedDisplay(0, true);
    setProgress(4);
    setRunningUI(true);

    try {
      const failures = [];
      for (let i = 0; i < TEST_PROVIDERS.length; i++) {
        if (controller !== myController) return;
        const provider = TEST_PROVIDERS[i];
        if (i > 0) {
          setSpeedDisplay(0, true);
          if (els.detailDownload) els.detailDownload.textContent = 'Testing';
          if (els.detailUpload) els.detailUpload.textContent = 'Waiting';
          if (els.detailLatency) els.detailLatency.textContent = 'Testing';
          if (els.detailJitter) els.detailJitter.textContent = 'Testing';
          setProgress(4);
          if (els.phase) els.phase.textContent = 'Trying backup server';
        }

        try {
          const { downMbps, upMbps } =
            provider.type === 'ndt7'
              ? await runMlabProvider(provider, signal)
              : await runHttpProvider(provider, signal);

          if (controller !== myController) return;

          if (els.detailUpload) {
            els.detailUpload.textContent =
              upMbps != null && upMbps > 0 ? `${formatMbps(upMbps)} Mbps` : 'Unavailable';
          }

          setSpeedDisplay(downMbps);
          setProgress(100);
          if (els.phase) {
            els.phase.textContent =
              upMbps != null && upMbps > 0 ? 'Complete' : 'Complete (upload blocked)';
          }
          if (els.navBadge) {
            els.navBadge.textContent = `${formatMbps(downMbps)} Mbps`;
          }
          return;
        } catch (err) {
          if (controller !== myController || isAbortError(err, signal)) throw err;
          failures.push(`${provider.name}: ${err?.message || 'Unknown error'}`);
          console.warn(`${provider.name} speed test failed:`, err);
        }
      }
      throw new Error(failures.join(' | '));
    } catch (err) {
      if (controller !== myController) return;
      if (isAbortError(err, signal)) {
        if (els.phase) els.phase.textContent = 'Stopped';
        setProgress(0);
        return;
      }
      console.error('Speed test error:', err);
      if (els.phase) els.phase.textContent = 'Connection error';
      if (els.error) {
        els.error.textContent = `Unable to reach any speed-test service. A proxy, firewall, or browser restriction may be blocking external endpoints or requiring sign-in. Details: ${err?.message || 'Unknown network error'}`;
        els.error.hidden = false;
      }
      setProgress(0);
    } finally {
      if (controller === myController) {
        controller = null;
        setRunningUI(false);
      }
    }
  }

  function stopTest() {
    const prev = controller;
    controller = null;
    if (prev) {
      prev.abort();
      if (els.phase) els.phase.textContent = 'Stopped';
      setProgress(0);
    }
    setRunningUI(false);
  }

  els.startBtn.addEventListener('click', startTest);

  if (els.moreBtn && els.details) {
    els.moreBtn.textContent = els.details.hidden ? 'More details' : 'Hide details';
    els.moreBtn.addEventListener('click', () => {
      const expanded = els.moreBtn.getAttribute('aria-expanded') === 'true';
      els.moreBtn.setAttribute('aria-expanded', String(!expanded));
      els.details.hidden = expanded;
      els.moreBtn.textContent = expanded ? 'More details' : 'Hide details';
    });
  }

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
