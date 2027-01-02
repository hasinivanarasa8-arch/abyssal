import { spawn, execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import readline from 'node:readline';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const IS_WINDOWS = process.platform === 'win32';
const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const WORKER_SCRIPT = path.join(SCRIPT_DIR, 'media-worker.ps1');
const REQUEST_TIMEOUT_MS = 15000;
const LONG_REQUEST_TIMEOUT_MS = 20000;
const BOOT_REQUEST_TIMEOUT_MS = 60000;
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
const SPOTIFY_PLAYLIST_URI_EXACT_RE = /^spotify:playlist:[A-Za-z0-9]{22}$/;
const SPOTIFY_PLAYLIST_URI_GLOBAL_RE = /spotify:playlist:[A-Za-z0-9]{22}/g;
const SPOTIFY_THUMBNAIL_UNSAFE_RE = /[\s"'<>\\\x00-\x1f\x7f]/;
const SPOTIFY_THUMBNAIL_RE = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+(?:scdn\.co|spotifycdn\.com)$/i;

const MAX_PLAYLIST_CANDIDATES = 36;
const MAX_RETURNED_PLAYLISTS = 25;
const MAX_SCAN_LDB_FILES = 16;
const MAX_SCAN_FILE_BYTES = 16 * 1024 * 1024;
const ROOTLIST_WINDOW_BYTES = 6000;
const OEMBED_CONCURRENCY = 5;
const OEMBED_HIT_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const OEMBED_MISS_TTL_MS = 6 * 60 * 60 * 1000;
const USER_DIR_CACHE_TTL_MS = 60 * 1000;

const UNAVAILABLE_RESPONSE = Object.freeze({
  ok: true,
  available: false,
  hasSession: false,
});

let workerProc = null;
let workerRl = null;
let workerReady = false;
let cachedArtDataUrl = null;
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
let oembedCacheMap = null;
let playlistResultCache = null;
let inFlightPlaylistsPromise = null;
let cachedSpotifyUserDir = null;
let cachedSpotifyUserDirAt = 0;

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
  workerReady = false;
  cachedArtDataUrl = null;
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
  workerReady = false;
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
    workerReady = true;
    consecutiveFailures = 0;
    nextSpawnAllowedAt = 0;
    if (
      msg &&
      typeof msg === 'object' &&
      ('hasSession' in msg || 'artUnchanged' in msg || 'artDataUrl' in msg)
    ) {
      if (msg.artUnchanged === true && cachedArtDataUrl) {
        msg.artDataUrl = cachedArtDataUrl;
      } else if (typeof msg.artDataUrl === 'string' && msg.artDataUrl.length > 0) {
        cachedArtDataUrl = msg.artDataUrl;
      } else if (msg.hasSession === false || msg.artUnchanged === false) {
        cachedArtDataUrl = null;
      }
      delete msg.artUnchanged;
    }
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

    const timeoutMs = !workerReady
      ? BOOT_REQUEST_TIMEOUT_MS
      : (LONG_TIMEOUT_ACTIONS.has(payload?.action)
          ? LONG_REQUEST_TIMEOUT_MS
          : REQUEST_TIMEOUT_MS);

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

function sanitizeSpotifyThumbnailUrl(rawThumb) {
  if (typeof rawThumb !== 'string' || !rawThumb || SPOTIFY_THUMBNAIL_UNSAFE_RE.test(rawThumb)) {
    return '';
  }
  try {
    const u = new URL(rawThumb);
    if (
      u.protocol === 'https:' &&
      !u.username &&
      !u.password &&
      !u.port &&
      SPOTIFY_THUMBNAIL_RE.test(u.hostname)
    ) {
      return u.href;
    }
  } catch {
    return '';
  }
  return '';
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
    const err = new Error(`Spotify oEmbed returned HTTP ${res.status}`);
    err.status = res.status;
    throw err;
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

  const thumbnailUrl = sanitizeSpotifyThumbnailUrl(
    typeof data.thumbnail_url === 'string' ? data.thumbnail_url : ''
  );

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

function getLocalAppDataDir() {
  return process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
}

function getRoamingAppDataDir() {
  return process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
}

function getPlaylistCacheFilePath() {
  return path.join(getLocalAppDataDir(), 'Abyssal', 'spotify-playlists-cache.json');
}

function isOembedEntryFresh(entry, now) {
  if (!entry || typeof entry !== 'object' || typeof entry.ts !== 'number' || !Number.isFinite(entry.ts)) {
    return false;
  }
  const ttl = entry.ok ? OEMBED_HIT_TTL_MS : OEMBED_MISS_TTL_MS;
  return now - entry.ts >= 0 && now - entry.ts < ttl;
}

function loadOembedCache() {
  if (oembedCacheMap) return oembedCacheMap;
  const map = new Map();
  const now = Date.now();
  try {
    const filePath = getPlaylistCacheFilePath();
    if (fs.existsSync(filePath)) {
      const raw = fs.readFileSync(filePath, 'utf8');
      const parsed = JSON.parse(raw);
      const entries = parsed && typeof parsed === 'object' && parsed.entries && typeof parsed.entries === 'object'
        ? parsed.entries
        : null;
      if (entries) {
        for (const [uri, entry] of Object.entries(entries)) {
          if (!SPOTIFY_PLAYLIST_URI_EXACT_RE.test(uri)) continue;
          if (!isOembedEntryFresh(entry, now)) continue;
          if (entry.ok) {
            const title = typeof entry.title === 'string' ? entry.title.trim() : '';
            if (!title) continue;
            map.set(uri, {
              ok: true,
              title,
              thumbnailUrl: sanitizeSpotifyThumbnailUrl(entry.thumbnailUrl),
              ts: entry.ts,
            });
          } else {
            map.set(uri, {
              ok: false,
              ts: entry.ts,
            });
          }
        }
      }
    }
  } catch {
    /* ignore corrupt or unreadable cache */
  }
  oembedCacheMap = map;
  return map;
}

function saveOembedCache(cacheMap) {
  try {
    const now = Date.now();
    const entries = {};
    for (const [uri, entry] of cacheMap.entries()) {
      if (!isOembedEntryFresh(entry, now)) {
        cacheMap.delete(uri);
        continue;
      }
      entries[uri] = entry;
    }
    const filePath = getPlaylistCacheFilePath();
    const dir = path.dirname(filePath);
    fs.mkdirSync(dir, { recursive: true });
    const serialized = JSON.stringify({ version: 1, entries });
    const tmpPath = `${filePath}.${process.pid}.tmp`;
    try {
      fs.writeFileSync(tmpPath, serialized, 'utf8');
      fs.renameSync(tmpPath, filePath);
    } catch {
      try {
        if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
      } catch {}
      fs.writeFileSync(filePath, serialized, 'utf8');
    }
  } catch {
    /* ignore cache write failure */
  }
}

function safeStat(targetPath) {
  try {
    return fs.statSync(targetPath);
  } catch {
    return null;
  }
}

function getUserDirRecency(userDir) {
  const baseStat = safeStat(userDir);
  if (!baseStat || !baseStat.isDirectory()) return -1;
  let newest = baseStat.mtimeMs || 0;
  for (const child of ['primary.ldb', 'list_player_play_history', 'frecency.pb', 'cached']) {
    const st = safeStat(path.join(userDir, child));
    if (st && st.mtimeMs > newest) {
      newest = st.mtimeMs;
    }
  }
  return newest;
}

function collectUserDirsFromBase(usersBaseDir, out) {
  try {
    if (!fs.existsSync(usersBaseDir)) return;
    const entries = fs.readdirSync(usersBaseDir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory() || !entry.name.endsWith('-user')) continue;
      const fullPath = path.join(usersBaseDir, entry.name);
      const recency = getUserDirRecency(fullPath);
      if (recency >= 0) {
        out.push({ path: fullPath, recency });
      }
    }
  } catch {
    /* ignore missing or inaccessible directory */
  }
}

function findLatestSpotifyUserDir(force = false) {
  const now = Date.now();
  if (
    !force &&
    cachedSpotifyUserDir &&
    now - cachedSpotifyUserDirAt < USER_DIR_CACHE_TTL_MS
  ) {
    const st = safeStat(cachedSpotifyUserDir);
    if (st && st.isDirectory()) {
      return cachedSpotifyUserDir;
    }
  }

  const candidates = [];

  // 1. Microsoft Store Spotify: %LOCALAPPDATA%\Packages\SpotifyAB.SpotifyMusic_*\LocalState\Spotify\Users\*-user
  try {
    const packagesDir = path.join(getLocalAppDataDir(), 'Packages');
    if (fs.existsSync(packagesDir)) {
      const pkgs = fs.readdirSync(packagesDir, { withFileTypes: true });
      for (const pkg of pkgs) {
        if (!pkg.isDirectory() || !pkg.name.startsWith('SpotifyAB.SpotifyMusic_')) continue;
        const usersDir = path.join(packagesDir, pkg.name, 'LocalState', 'Spotify', 'Users');
        collectUserDirsFromBase(usersDir, candidates);
      }
    }
  } catch {
    /* ignore Packages scan errors */
  }

  // 2. Classic Desktop Spotify: %APPDATA%\Spotify\Users\*-user
  try {
    const classicUsersDir = path.join(getRoamingAppDataDir(), 'Spotify', 'Users');
    collectUserDirsFromBase(classicUsersDir, candidates);
  } catch {
    /* ignore APPDATA scan errors */
  }

  if (candidates.length === 0) {
    cachedSpotifyUserDir = null;
    cachedSpotifyUserDirAt = now;
    return null;
  }
  candidates.sort((a, b) => b.recency - a.recency);
  cachedSpotifyUserDir = candidates[0].path;
  cachedSpotifyUserDirAt = now;
  return cachedSpotifyUserDir;
}

function collectSpotifySourceFiles(userDir) {
  const logFiles = [];
  const ldbFiles = [];

  try {
    const primaryDir = path.join(userDir, 'primary.ldb');
    if (fs.existsSync(primaryDir)) {
      const entries = fs.readdirSync(primaryDir, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isFile()) continue;
        const lower = entry.name.toLowerCase();
        const isLog = lower.endsWith('.log');
        const isLdb = lower.endsWith('.ldb');
        if (!isLog && !isLdb) continue;
        const fullPath = path.join(primaryDir, entry.name);
        const st = safeStat(fullPath);
        if (!st || !st.isFile() || st.size <= 0) continue;
        const meta = {
          name: `primary.ldb/${entry.name}`,
          path: fullPath,
          size: st.size,
          mtimeMs: st.mtimeMs || 0,
        };
        if (isLog) logFiles.push(meta);
        else ldbFiles.push(meta);
      }
    }
  } catch {
    /* ignore primary.ldb scan errors */
  }

  logFiles.sort((a, b) => b.mtimeMs - a.mtimeMs);
  ldbFiles.sort((a, b) => b.mtimeMs - a.mtimeMs);
  const rootlistFiles = [...logFiles, ...ldbFiles.slice(0, MAX_SCAN_LDB_FILES)];

  let frecencyFile = null;
  const frecencyPath = path.join(userDir, 'frecency.pb');
  const frecencyStat = safeStat(frecencyPath);
  if (frecencyStat && frecencyStat.isFile() && frecencyStat.size > 0) {
    frecencyFile = {
      name: 'frecency.pb',
      path: frecencyPath,
      size: frecencyStat.size,
      mtimeMs: frecencyStat.mtimeMs || 0,
    };
  }

  let historyFile = null;
  const historyPath = path.join(userDir, 'list_player_play_history');
  const historyStat = safeStat(historyPath);
  if (historyStat && historyStat.isFile() && historyStat.size > 0) {
    historyFile = {
      name: 'list_player_play_history',
      path: historyPath,
      size: historyStat.size,
      mtimeMs: historyStat.mtimeMs || 0,
    };
  }

  const sigParts = [userDir];
  for (const f of rootlistFiles) {
    sigParts.push(`${f.name}:${f.size}:${Math.trunc(f.mtimeMs)}`);
  }
  if (frecencyFile) {
    sigParts.push(`${frecencyFile.name}:${frecencyFile.size}:${Math.trunc(frecencyFile.mtimeMs)}`);
  }
  if (historyFile) {
    sigParts.push(`${historyFile.name}:${historyFile.size}:${Math.trunc(historyFile.mtimeMs)}`);
  }

  return {
    rootlistFiles,
    frecencyFile,
    historyFile,
    signature: sigParts.join('|'),
  };
}

function scanLocalPlaylistCandidates(files) {
  const seen = new Set();
  const candidates = [];

  const addUri = (uri, source) => {
    if (candidates.length >= MAX_PLAYLIST_CANDIDATES) return;
    if (seen.has(uri)) return;
    seen.add(uri);
    candidates.push({ uri, source });
  };

  // 1. Your Library (rootlist): scan .log and newest .ldb files in primary.ldb/
  for (const f of files.rootlistFiles) {
    if (candidates.length >= MAX_PLAYLIST_CANDIDATES) break;
    if (f.size > MAX_SCAN_FILE_BYTES) continue;
    let content = '';
    try {
      content = fs.readFileSync(f.path, 'latin1');
    } catch {
      continue;
    }
    let pos = 0;
    while (candidates.length < MAX_PLAYLIST_CANDIDATES) {
      const idx = content.indexOf(':rootlist', pos);
      if (idx === -1) break;
      const start = Math.max(0, idx - ROOTLIST_WINDOW_BYTES);
      const end = Math.min(content.length, idx + 9 + ROOTLIST_WINDOW_BYTES);
      const slice = content.slice(start, end);
      SPOTIFY_PLAYLIST_URI_GLOBAL_RE.lastIndex = 0;
      let match;
      while ((match = SPOTIFY_PLAYLIST_URI_GLOBAL_RE.exec(slice)) !== null) {
        addUri(match[0], 'library');
        if (candidates.length >= MAX_PLAYLIST_CANDIDATES) break;
      }
      pos = idx + 9;
    }
  }

  // 2. Recently/Frequently played (frecency.pb)
  if (candidates.length < MAX_PLAYLIST_CANDIDATES && files.frecencyFile && files.frecencyFile.size <= MAX_SCAN_FILE_BYTES) {
    try {
      const content = fs.readFileSync(files.frecencyFile.path, 'latin1');
      SPOTIFY_PLAYLIST_URI_GLOBAL_RE.lastIndex = 0;
      let match;
      while ((match = SPOTIFY_PLAYLIST_URI_GLOBAL_RE.exec(content)) !== null) {
        addUri(match[0], 'recent');
        if (candidates.length >= MAX_PLAYLIST_CANDIDATES) break;
      }
    } catch {
      /* ignore read errors */
    }
  }

  // 3. Play history (list_player_play_history)
  if (candidates.length < MAX_PLAYLIST_CANDIDATES && files.historyFile && files.historyFile.size <= MAX_SCAN_FILE_BYTES) {
    try {
      const content = fs.readFileSync(files.historyFile.path, 'latin1');
      SPOTIFY_PLAYLIST_URI_GLOBAL_RE.lastIndex = 0;
      let match;
      while ((match = SPOTIFY_PLAYLIST_URI_GLOBAL_RE.exec(content)) !== null) {
        addUri(match[0], 'recent');
        if (candidates.length >= MAX_PLAYLIST_CANDIDATES) break;
      }
    } catch {
      /* ignore read errors */
    }
  }

  return candidates;
}

async function computeLocalSpotifyPlaylists(refresh) {
  if (!IS_WINDOWS) {
    return { ok: true, playlists: [], count: 0, source: 'none' };
  }

  const userDir = findLatestSpotifyUserDir(refresh);
  if (!userDir) {
    return { ok: true, playlists: [], count: 0, source: 'none' };
  }

  const files = collectSpotifySourceFiles(userDir);
  if (!refresh && playlistResultCache && playlistResultCache.signature === files.signature) {
    return {
      ok: true,
      playlists: playlistResultCache.playlists,
      count: playlistResultCache.playlists.length,
    };
  }

  const candidates = scanLocalPlaylistCandidates(files);
  const cacheMap = loadOembedCache();
  const now = Date.now();

  const toResolve = [];
  let confirmedHits = 0;
  for (const candidate of candidates) {
    if (confirmedHits >= MAX_RETURNED_PLAYLISTS) break;
    const cached = cacheMap.get(candidate.uri);
    const fresh = cached && isOembedEntryFresh(cached, now);
    if (fresh && cached.ok) {
      confirmedHits += 1;
      continue;
    }
    if (fresh && !cached.ok && !refresh) {
      continue;
    }
    toResolve.push(candidate.uri);
  }

  let cacheDirty = false;
  let hadTransientError = false;

  if (toResolve.length > 0) {
    let cursor = 0;
    const workerCount = Math.min(OEMBED_CONCURRENCY, toResolve.length);
    const workers = Array.from({ length: workerCount }, async () => {
      while (cursor < toResolve.length) {
        const uri = toResolve[cursor++];
        try {
          const resolved = await resolveSpotifyOembed(uri);
          const title = typeof resolved?.title === 'string' ? resolved.title.trim() : '';
          if (resolved && resolved.ok && title) {
            cacheMap.set(uri, {
              ok: true,
              title,
              thumbnailUrl: sanitizeSpotifyThumbnailUrl(resolved.thumbnailUrl),
              ts: Date.now(),
            });
            cacheDirty = true;
          } else {
            cacheMap.set(uri, { ok: false, ts: Date.now() });
            cacheDirty = true;
          }
        } catch (err) {
          const status = err && typeof err.status === 'number' ? err.status : 0;
          if (status === 404 || status === 400 || status === 403 || status === 410) {
            cacheMap.set(uri, { ok: false, ts: Date.now() });
            cacheDirty = true;
          } else {
            hadTransientError = true;
          }
        }
      }
    });
    await Promise.all(workers);
  }

  if (cacheDirty) {
    saveOembedCache(cacheMap);
  }

  const playlists = [];
  const afterNow = Date.now();
  for (const candidate of candidates) {
    if (playlists.length >= MAX_RETURNED_PLAYLISTS) break;
    const entry = cacheMap.get(candidate.uri);
    if (!entry || !entry.ok || !entry.title || !isOembedEntryFresh(entry, afterNow)) continue;
    playlists.push({
      uri: candidate.uri,
      title: entry.title,
      meta: candidate.source === 'library' ? 'Your Library' : 'Spotify · Recent',
      thumb: entry.thumbnailUrl || '',
    });
  }

  if (!hadTransientError) {
    playlistResultCache = {
      signature: files.signature,
      playlists,
    };
  }

  return {
    ok: true,
    playlists,
    count: playlists.length,
  };
}

export async function getLocalSpotifyPlaylists({ refresh = false } = {}) {
  if (!IS_WINDOWS) {
    return { ok: true, playlists: [], count: 0, source: 'none' };
  }
  if (!refresh && inFlightPlaylistsPromise) {
    return inFlightPlaylistsPromise;
  }
  const p = computeLocalSpotifyPlaylists(Boolean(refresh)).finally(() => {
    if (inFlightPlaylistsPromise === p) {
      inFlightPlaylistsPromise = null;
    }
  });
  if (!refresh) {
    inFlightPlaylistsPromise = p;
  }
  return p;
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

function sanitizeNotificationText(value, fallback, maxCodePoints) {
  if (typeof value !== 'string') return fallback;
  const cleaned = value
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    .replace(/[\r\n\t]+/g, ' ')
    .trim();
  if (!cleaned) return fallback;
  const truncated = Array.from(cleaned).slice(0, maxCodePoints).join('').trim();
  return truncated || fallback;
}

const WINDOWS_TOAST_PS = [
  "$ErrorActionPreference = 'Stop'",
  '[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null',
  '[Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime] | Out-Null',
  '$safeTitle = [System.Security.SecurityElement]::Escape($env:ABYSSAL_TOAST_TITLE)',
  '$safeBody = [System.Security.SecurityElement]::Escape($env:ABYSSAL_TOAST_BODY)',
  "$audioTag = if ($env:ABYSSAL_TOAST_SOUND -eq '1') { '<audio src=\"ms-winsoundevent:Notification.Looping.Alarm2\" loop=\"false\"/>' } else { '<audio silent=\"true\"/>' }",
  '$xmlStr = \'<toast scenario="alarm"><visual><binding template="ToastGeneric"><text>\' + $safeTitle + \'</text><text>\' + $safeBody + \'</text></binding></visual>\' + $audioTag + \'</toast>\'',
  '$xml = New-Object Windows.Data.Xml.Dom.XmlDocument',
  '$xml.LoadXml($xmlStr)',
  '$toast = [Windows.UI.Notifications.ToastNotification]::new($xml)',
  "$appId = '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe'",
  '$notifier = [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($appId)',
  '$notifier.Show($toast)',
  "Write-Output 'OK'",
].join('\n');
const WINDOWS_TOAST_PS_B64 = Buffer.from(WINDOWS_TOAST_PS, 'utf16le').toString('base64');

let notifyInFlight = false;
let lastNotifyAt = 0;
const NOTIFY_COOLDOWN_MS = 1500;

export async function sendSystemNotification({ title, body, sound = true } = {}) {
  if (!IS_WINDOWS) {
    return { ok: false, shown: false, available: false };
  }
  const now = Date.now();
  if (notifyInFlight || now - lastNotifyAt < NOTIFY_COOLDOWN_MS) {
    return { ok: true, shown: false, throttled: true };
  }
  notifyInFlight = true;
  lastNotifyAt = now;
  const safeTitle = sanitizeNotificationText(title, 'Abyssal Timer', 100);
  const safeBody = sanitizeNotificationText(body, 'Timer complete', 220);
  const playSound = typeof sound === 'boolean' ? sound : true;
  try {
    return await new Promise((resolve) => {
      execFile(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', WINDOWS_TOAST_PS_B64],
        {
          windowsHide: true,
          timeout: 12000,
          env: {
            ...process.env,
            ABYSSAL_TOAST_TITLE: safeTitle,
            ABYSSAL_TOAST_BODY: safeBody,
            ABYSSAL_TOAST_SOUND: playSound ? '1' : '0',
          },
        },
        (err, stdout) => {
          const shown = !err && String(stdout || '').trim().endsWith('OK');
          resolve({ ok: shown, shown });
        }
      );
    });
  } finally {
    notifyInFlight = false;
  }
}

export function warmMediaWorker() {
  if (!IS_WINDOWS || stopping) return;
  getMediaState().catch(() => {});
  getLocalSpotifyPlaylists().catch(() => {});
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
