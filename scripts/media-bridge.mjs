import { spawn } from 'node:child_process';
import readline from 'node:readline';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const IS_WINDOWS = process.platform === 'win32';
const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const WORKER_SCRIPT = path.join(SCRIPT_DIR, 'media-worker.ps1');
const REQUEST_TIMEOUT_MS = 6000;
const LONG_REQUEST_TIMEOUT_MS = 12000;
const LONG_TIMEOUT_ACTIONS = new Set(['play_uri', 'launch', 'play', 'toggle']);
const MAX_BACKOFF_MS = 10000;
const MAX_SEEK_POSITION_MS = Math.floor(Number.MAX_SAFE_INTEGER / 10000);

const ALLOWED_ACTIONS = new Set([
  'state',
  'play',
  'pause',
  'toggle',
  'next',
  'prev',
  'seek',
  'shuffle',
  'volume',
  'mute',
  'launch',
  'play_uri',
]);

const SPOTIFY_URI_RE = /^spotify:(track|album|playlist|artist|episode):([A-Za-z0-9]{10,40})$/i;
const SPOTIFY_URL_RE =
  /^https:\/\/open\.spotify\.com\/(?:intl-[a-z]{2}\/)?(track|album|playlist|artist|episode)\/([A-Za-z0-9]{10,40})(?:[?#].*)?$/i;
const SPOTIFY_THUMBNAIL_UNSAFE_RE = /[\s"'<>\\\x00-\x1f\x7f]/;
const SPOTIFY_THUMBNAIL_RE = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+(?:scdn\.co|spotifycdn\.com)$/i;

const UNAVAILABLE_RESPONSE = Object.freeze({
  ok: true,
  available: false,
  hasSession: false,
});

let workerProc = null;
let workerRl = null;
let stopping = false;
let nextRequestId = 0;
let consecutiveFailures = 0;
let nextSpawnAllowedAt = 0;
let backoffTimer = null;
let backoffReject = null;

/** @type {Map<string, { resolve: Function, reject: Function, timer: ReturnType<typeof setTimeout> }>} */
const pendingRequests = new Map();

let queueTail = Promise.resolve();
let inFlightStatePromise = null;
let signalHooksInstalled = false;

function handleProcessExit() {
  stopMediaWorker();
}

function handleSigInt() {
  const onlyListener = process.listenerCount('SIGINT') <= 1;
  stopMediaWorker();
  if (onlyListener) {
    process.exit(130);
  }
}

function handleSigTerm() {
  const onlyListener = process.listenerCount('SIGTERM') <= 1;
  stopMediaWorker();
  if (onlyListener) {
    process.exit(143);
  }
}

function installSignalHooks() {
  if (signalHooksInstalled) return;
  signalHooksInstalled = true;
  process.on('exit', handleProcessExit);
  process.on('SIGINT', handleSigInt);
  process.on('SIGTERM', handleSigTerm);
}

function removeSignalHooks() {
  if (!signalHooksInstalled) return;
  signalHooksInstalled = false;
  process.removeListener('exit', handleProcessExit);
  process.removeListener('SIGINT', handleSigInt);
  process.removeListener('SIGTERM', handleSigTerm);
}

function rejectAllPending(err) {
  for (const [id, entry] of pendingRequests.entries()) {
    clearTimeout(entry.timer);
    pendingRequests.delete(id);
    entry.reject(err);
  }
}

function cancelBackoffWait(err) {
  if (backoffTimer !== null) {
    clearTimeout(backoffTimer);
    backoffTimer = null;
  }
  if (backoffReject) {
    const rejectFn = backoffReject;
    backoffReject = null;
    rejectFn(err);
  }
}

function detachWorker(proc) {
  if (!proc || workerProc !== proc) return;
  if (workerRl) {
    try {
      workerRl.removeAllListeners();
      workerRl.close();
    } catch {}
    workerRl = null;
  }
  workerProc = null;
  removeSignalHooks();
}

function spawnWorker() {
  if (!IS_WINDOWS || stopping) return null;
  if (workerProc && !workerProc.killed && workerProc.exitCode === null) {
    return workerProc;
  }

  const proc = spawn(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-ExecutionPolicy',
      'Bypass',
      '-File',
      WORKER_SCRIPT,
    ],
    {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    }
  );

  workerProc = proc;
  installSignalHooks();

  if (proc.stdin) {
    proc.stdin.on('error', () => {});
  }
  if (proc.stderr) {
    // Drain stderr so pipe buffer never blocks the child process
    proc.stderr.resume();
  }

  const rl = readline.createInterface({
    input: proc.stdout,
    crlfDelay: Infinity,
  });
  workerRl = rl;

  rl.on('line', (line) => {
    const trimmed = String(line || '').trim();
    if (!trimmed) return;

    let msg;
    try {
      msg = JSON.parse(trimmed);
    } catch {
      return;
    }

    const id = msg && msg.id !== undefined ? String(msg.id) : '';
    const entry = pendingRequests.get(id);
    if (!entry) return;

    clearTimeout(entry.timer);
    pendingRequests.delete(id);
    consecutiveFailures = 0;
    nextSpawnAllowedAt = 0;
    entry.resolve(msg);
  });

  proc.on('error', (err) => {
    if (workerProc !== proc) return;
    detachWorker(proc);
    if (!stopping) {
      consecutiveFailures += 1;
      const delay = Math.min(
        MAX_BACKOFF_MS,
        500 * Math.pow(2, Math.min(consecutiveFailures - 1, 4))
      );
      nextSpawnAllowedAt = Date.now() + delay;
    }
    rejectAllPending(err || new Error('Media worker process error'));
  });

  proc.on('exit', () => {
    if (workerProc !== proc) return;
    detachWorker(proc);
    if (!stopping) {
      consecutiveFailures += 1;
      const delay = Math.min(
        MAX_BACKOFF_MS,
        500 * Math.pow(2, Math.min(consecutiveFailures - 1, 4))
      );
      nextSpawnAllowedAt = Date.now() + delay;
    }
    rejectAllPending(new Error('Media worker exited'));
  });

  return proc;
}

function resetHungWorker() {
  const proc = workerProc;
  detachWorker(proc);
  if (proc) {
    try {
      proc.stdin?.end();
    } catch {}
    try {
      proc.kill();
    } catch {}
  }
  consecutiveFailures += 1;
  const delay = Math.min(
    MAX_BACKOFF_MS,
    500 * Math.pow(2, Math.min(consecutiveFailures - 1, 4))
  );
  nextSpawnAllowedAt = Date.now() + delay;
}

async function executeWorkerCommand(payload) {
  if (stopping) {
    throw new Error('Media bridge is shutting down');
  }

  const now = Date.now();
  if (!workerProc && nextSpawnAllowedAt > now) {
    const waitMs = nextSpawnAllowedAt - now;
    if (waitMs > 1500) {
      throw new Error('Media worker temporarily backing off after crash');
    }
    await new Promise((resolve, reject) => {
      backoffReject = reject;
      backoffTimer = setTimeout(() => {
        backoffTimer = null;
        backoffReject = null;
        resolve();
      }, waitMs);
    });
    if (stopping) {
      throw new Error('Media bridge is shutting down');
    }
  }

  const proc = spawnWorker();
  if (!proc || !proc.stdin || proc.stdin.destroyed) {
    throw new Error('Media worker unavailable');
  }

  return new Promise((resolve, reject) => {
    const id = String(++nextRequestId);
    const wirePayload = { ...payload, id };

    const timeoutMs = LONG_TIMEOUT_ACTIONS.has(payload?.action)
      ? LONG_REQUEST_TIMEOUT_MS
      : REQUEST_TIMEOUT_MS;

    const timer = setTimeout(() => {
      if (!pendingRequests.has(id)) return;
      pendingRequests.delete(id);
      resetHungWorker();
      reject(new Error(`Media worker timed out (${payload.action})`));
    }, timeoutMs);

    pendingRequests.set(id, { resolve, reject, timer });

    try {
      proc.stdin.write(`${JSON.stringify(wirePayload)}\n`, 'utf8');
    } catch (err) {
      clearTimeout(timer);
      pendingRequests.delete(id);
      resetHungWorker();
      reject(err);
    }
  });
}

function enqueueCommand(payload) {
  const run = () => executeWorkerCommand(payload);
  const promise = queueTail.then(run, run);
  // Keep queueTail always resolved so one error never poisons future commands
  queueTail = promise.then(
    () => {},
    () => {}
  );
  return promise;
}

export function normalizeSpotifyUri(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  const match = trimmed.match(SPOTIFY_URI_RE) || trimmed.match(SPOTIFY_URL_RE);
  if (!match) return null;
  const type = match[1].toLowerCase();
  const id = match[2];
  return {
    uri: `spotify:${type}:${id}`,
    webUrl: `https://open.spotify.com/${type}/${id}`,
    type,
    id,
  };
}

export async function resolveSpotifyOembed(rawUrl) {
  const parsed = normalizeSpotifyUri(rawUrl);
  if (!parsed) {
    throw new Error('Invalid Spotify URL or URI');
  }

  const endpoint = `https://open.spotify.com/oembed?url=${encodeURIComponent(parsed.webUrl)}`;
  const res = await fetch(endpoint, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!res.ok) {
    throw new Error(`Spotify oEmbed returned HTTP ${res.status}`);
  }

  let data;
  try {
    data = await res.json();
  } catch {
    throw new Error('Invalid JSON response from Spotify oEmbed');
  }
  if (!data || typeof data !== 'object') {
    throw new Error('Invalid response payload from Spotify oEmbed');
  }

  let thumbnailUrl = '';
  const rawThumb = typeof data.thumbnail_url === 'string' ? data.thumbnail_url : '';
  if (rawThumb && !SPOTIFY_THUMBNAIL_UNSAFE_RE.test(rawThumb)) {
    try {
      const u = new URL(rawThumb);
      if (
        u.protocol === 'https:' &&
        !u.username &&
        !u.password &&
        !u.port &&
        SPOTIFY_THUMBNAIL_RE.test(u.hostname)
      ) {
        thumbnailUrl = u.href;
      }
    } catch {
      thumbnailUrl = '';
    }
  }

  return {
    ok: true,
    uri: parsed.uri,
    webUrl: parsed.webUrl,
    type: parsed.type,
    id: parsed.id,
    title: String(data.title || '').trim() || 'Spotify Item',
    thumbnailUrl,
  };
}

function validateControlInput(input) {
  if (!input || typeof input !== 'object') {
    throw new Error('Invalid media control payload');
  }

  const action = typeof input.action === 'string' ? input.action.trim().toLowerCase() : '';
  if (!ALLOWED_ACTIONS.has(action)) {
    throw new Error(`Unsupported media action: ${action || '(empty)'}`);
  }

  const normalized = { action };

  if (action === 'seek') {
    if (
      typeof input.positionMs !== 'number' ||
      !Number.isFinite(input.positionMs) ||
      input.positionMs < 0 ||
      input.positionMs > MAX_SEEK_POSITION_MS
    ) {
      throw new Error('Invalid positionMs: expected a finite number within valid seek bounds');
    }
    normalized.positionMs = Math.round(input.positionMs);
  } else if (action === 'volume') {
    if (
      typeof input.percent !== 'number' ||
      !Number.isFinite(input.percent) ||
      input.percent < 0 ||
      input.percent > 100
    ) {
      throw new Error('Invalid percent: expected a finite number between 0 and 100');
    }
    normalized.percent = Math.round(input.percent);
  } else if (action === 'shuffle') {
    if (typeof input.enabled !== 'boolean') {
      throw new Error('Invalid enabled: expected a boolean');
    }
    normalized.enabled = input.enabled;
  } else if (action === 'mute') {
    if (typeof input.muted !== 'boolean') {
      throw new Error('Invalid muted: expected a boolean');
    }
    normalized.muted = input.muted;
  } else if (action === 'play_uri') {
    const parsed = normalizeSpotifyUri(input.uri);
    if (!parsed) {
      throw new Error('Invalid Spotify URI or URL');
    }
    normalized.uri = parsed.uri;
  }

  return normalized;
}

export async function getMediaState() {
  if (!IS_WINDOWS) {
    return { ...UNAVAILABLE_RESPONSE };
  }
  if (inFlightStatePromise) {
    return inFlightStatePromise;
  }
  const p = enqueueCommand({ action: 'state' }).finally(() => {
    if (inFlightStatePromise === p) {
      inFlightStatePromise = null;
    }
  });
  inFlightStatePromise = p;
  return p;
}

export async function sendMediaControl({ action, positionMs, enabled, percent, muted, uri } = {}) {
  const normalized = validateControlInput({
    action,
    positionMs,
    enabled,
    percent,
    muted,
    uri,
  });

  if (!IS_WINDOWS) {
    return { ...UNAVAILABLE_RESPONSE };
  }

  if (normalized.action === 'state') {
    return getMediaState();
  }

  // Ensure any state poll queued after a control command fetches fresh post-control state
  inFlightStatePromise = null;
  return enqueueCommand(normalized);
}

export async function launchSpotify() {
  if (!IS_WINDOWS) {
    return { ...UNAVAILABLE_RESPONSE };
  }
  inFlightStatePromise = null;
  return enqueueCommand({ action: 'launch' });
}

export function stopMediaWorker() {
  stopping = true;
  inFlightStatePromise = null;
  cancelBackoffWait(new Error('Media bridge is shutting down'));
  const proc = workerProc;
  detachWorker(proc);
  rejectAllPending(new Error('Media worker stopped'));
  if (proc) {
    try {
      proc.stdin?.end();
    } catch {}
    try {
      if (!proc.killed && proc.exitCode === null) {
        proc.kill();
      }
    } catch {}
  }
}
