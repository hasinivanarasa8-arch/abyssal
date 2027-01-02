import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { campusNet } from './campus-net.mjs';
import { getMediaState, sendMediaControl, launchSpotify, resolveSpotifyOembed, getLocalSpotifyPlaylists, sendSystemNotification, warmMediaWorker, stopMediaWorker } from './media-bridge.mjs';

const HOST = '127.0.0.1';
const PORT = 4173;
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const INBOX_FILE = path.join(ROOT, 'abyssal-inbox.json');
const ALLOWED_HOSTS = new Set([`${HOST}:${PORT}`, `localhost:${PORT}`]);
const STRICT_LOCAL_ORIGINS = new Set([
  `http://${HOST}:${PORT}`,
  `http://localhost:${PORT}`,
  'http://tauri.localhost',
  'https://tauri.localhost',
  'tauri://localhost',
]);
const ALLOWED_STATIC_FILES = new Set(['index.html', 'abyssal-icon.ico']);
const ALLOWED_STATIC_PREFIXES = ['css/', 'js/', 'vendor/'];

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.ico': 'image/x-icon',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
};

function sendJson(res, status, payload, extraHeaders = {}) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(JSON.stringify(payload));
}

function readInbox() {
  try {
    if (!fs.existsSync(INBOX_FILE)) return { items: [], revision: '' };
    const raw = fs.readFileSync(INBOX_FILE, 'utf8').trim();
    if (!raw) return { items: [], revision: '' };
    const revision = crypto.createHash('sha256').update(raw, 'utf8').digest('hex');
    const parsed = JSON.parse(raw);
    return parsed && Array.isArray(parsed.items)
      ? { items: parsed.items, revision }
      : { items: [], revision };
  } catch {
    return { items: [], revision: '' };
  }
}

function isAllowedHost(req) {
  const host = String(req.headers.host || '').trim().toLowerCase();
  return ALLOWED_HOSTS.has(host);
}

function normalizeStaticRelPath(pathname) {
  if (pathname === '/') return 'index.html';
  if (pathname.includes('\\')) return null;
  const stripped = pathname.replace(/^\/+/, '');
  if (!stripped) return 'index.html';
  const rawSegments = stripped.split('/');
  if (rawSegments.some((seg) => seg.startsWith('.'))) return null;
  const normalized = path.posix.normalize(stripped);
  if (
    !normalized ||
    normalized === '.' ||
    normalized.startsWith('/') ||
    normalized.startsWith('..') ||
    normalized.includes(':')
  ) {
    return null;
  }
  const segments = normalized.split('/');
  if (segments.some((seg) => !seg || seg.startsWith('.') || seg.endsWith('.') || seg.endsWith(' '))) {
    return null;
  }
  const lower = normalized.toLowerCase();
  const allowed =
    ALLOWED_STATIC_FILES.has(lower) ||
    ALLOWED_STATIC_PREFIXES.some((prefix) => lower.startsWith(prefix));
  return allowed ? normalized : null;
}

function isStrictLocalOrigin(req) {
  const origin = req.headers.origin;
  if (origin) return STRICT_LOCAL_ORIGINS.has(origin);
  const fetchSite = String(req.headers['sec-fetch-site'] || '').trim().toLowerCase();
  return fetchSite !== 'cross-site';
}

function hasJsonContentType(req) {
  const ct = String(req.headers['content-type'] || '').trim().toLowerCase();
  return ct === 'application/json' || ct.startsWith('application/json;');
}

function setCorsHeaders(req, res) {
  const headers = { Vary: 'Origin' };
  const origin = req.headers.origin;
  if (origin && STRICT_LOCAL_ORIGINS.has(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS';
    headers['Access-Control-Allow-Headers'] = 'Content-Type';
  }
  for (const [key, value] of Object.entries(headers)) {
    res.setHeader(key, value);
  }
  return headers;
}

function readJsonBody(req, maxBytes = 64 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('Request body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

const server = http.createServer((req, res) => {
  if (!isAllowedHost(req)) {
    sendJson(res, 403, { error: 'Forbidden host' });
    return;
  }

  let reqUrl;
  let pathname;
  try {
    reqUrl = new URL(req.url || '/', `http://${HOST}:${PORT}`);
    pathname = decodeURIComponent(reqUrl.pathname);
  } catch {
    sendJson(res, 400, { error: 'Bad Request' });
    return;
  }

  if (pathname.includes('\0')) {
    sendJson(res, 400, { error: 'Bad Request' });
    return;
  }

  if (pathname === '/api/health') {
    const cors = setCorsHeaders(req, res);
    if (!isStrictLocalOrigin(req)) {
      sendJson(res, 403, { error: 'Forbidden origin' }, cors);
      return;
    }
    if (req.method === 'OPTIONS') {
      res.writeHead(204, { 'Cache-Control': 'no-store', ...cors });
      res.end();
      return;
    }
    if (req.method === 'GET') {
      sendJson(res, 200, { ok: true, app: 'abyssal-local', port: PORT }, cors);
      return;
    }
    sendJson(res, 405, { error: 'Method not allowed' }, cors);
    return;
  }

  if (pathname === '/api/inbox') {
    const cors = setCorsHeaders(req, res);
    if (!isStrictLocalOrigin(req)) {
      sendJson(res, 403, { error: 'Forbidden origin' }, cors);
      return;
    }
    if (req.method === 'OPTIONS') {
      res.writeHead(204, { 'Cache-Control': 'no-store', ...cors });
      res.end();
      return;
    }
    if (req.method === 'GET') {
      sendJson(res, 200, readInbox(), cors);
      return;
    }
    sendJson(res, 405, { error: 'Method not allowed' }, cors);
    return;
  }

  if (pathname === '/api/inbox/clear') {
    const cors = setCorsHeaders(req, res);
    if (!isStrictLocalOrigin(req)) {
      sendJson(res, 403, { error: 'Forbidden origin' }, cors);
      return;
    }
    if (req.method === 'OPTIONS') {
      res.writeHead(204, { 'Cache-Control': 'no-store', ...cors });
      res.end();
      return;
    }
    if (req.method === 'POST') {
      if (!hasJsonContentType(req)) {
        sendJson(res, 415, { error: 'Content-Type must be application/json' }, cors);
        return;
      }
      readJsonBody(req)
        .then((body) => {
          const current = readInbox();
          if (
            body &&
            typeof body.revision === 'string' &&
            body.revision.length > 0 &&
            body.revision !== current.revision
          ) {
            sendJson(res, 200, { ok: true, cleared: false, reason: 'stale_revision' }, cors);
            return;
          }
          try {
            if (fs.existsSync(INBOX_FILE)) {
              fs.writeFileSync(INBOX_FILE, `${JSON.stringify({ items: [] }, null, 2)}\n`, 'utf8');
            }
            sendJson(res, 200, { ok: true, cleared: true }, cors);
          } catch (err) {
            sendJson(res, 500, { error: err?.message || 'Failed to clear inbox' }, cors);
          }
        })
        .catch((err) => sendJson(res, 400, { error: err?.message || 'Invalid JSON body' }, cors));
      return;
    }
    sendJson(res, 405, { error: 'Method not allowed' }, cors);
    return;
  }

  if (pathname.startsWith('/api/campus-net/')) {
    const cors = setCorsHeaders(req, res);
    if (!isStrictLocalOrigin(req)) {
      sendJson(res, 403, { error: 'Forbidden origin' }, cors);
      return;
    }

    if (req.method === 'OPTIONS') {
      if (
        pathname === '/api/campus-net/status' ||
        pathname === '/api/campus-net/connect' ||
        pathname === '/api/campus-net/config' ||
        pathname === '/api/campus-net/clear-credentials'
      ) {
        res.writeHead(204, { 'Cache-Control': 'no-store', ...cors });
        res.end();
        return;
      }
      sendJson(res, 404, { error: 'Not found' }, cors);
      return;
    }

    if (req.method === 'GET' && pathname === '/api/campus-net/status') {
      campusNet
        .getPublicStatus()
        .then((status) => sendJson(res, 200, status, cors))
        .catch((err) => sendJson(res, 500, { error: err?.message || 'Status error' }, cors));
      return;
    }

    if (req.method === 'POST' && pathname === '/api/campus-net/config') {
      if (!hasJsonContentType(req)) {
        sendJson(res, 415, { error: 'Content-Type must be application/json' }, cors);
        return;
      }
      readJsonBody(req)
        .then((body) => campusNet.updateConfig(body))
        .then((status) => sendJson(res, 200, status, cors))
        .catch((err) => sendJson(res, 400, { error: err?.message || 'Failed to save config' }, cors));
      return;
    }

    if (req.method === 'POST' && pathname === '/api/campus-net/connect') {
      if (!hasJsonContentType(req)) {
        sendJson(res, 415, { error: 'Content-Type must be application/json' }, cors);
        return;
      }
      readJsonBody(req)
        .then((body) =>
          body && body.profileId
            ? campusNet.switchAndSignIn(body.profileId)
            : campusNet.checkAndSignIn({ force: true })
        )
        .then((status) => sendJson(res, 200, status, cors))
        .catch((err) => sendJson(res, 500, { error: err?.message || 'Connect failed' }, cors));
      return;
    }

    if (req.method === 'POST' && pathname === '/api/campus-net/clear-credentials') {
      campusNet
        .clearCredentials()
        .then((status) => sendJson(res, 200, status, cors))
        .catch((err) => sendJson(res, 500, { error: err?.message || 'Clear failed' }, cors));
      return;
    }

    sendJson(res, 404, { error: 'Not found' }, cors);
    return;
  }

  if (pathname.startsWith('/api/media/')) {
    const cors = setCorsHeaders(req, res);
    if (!isStrictLocalOrigin(req)) {
      sendJson(res, 403, { error: 'Forbidden origin' }, cors);
      return;
    }

    if (req.method === 'OPTIONS') {
      res.writeHead(204, { 'Cache-Control': 'no-store', ...cors });
      res.end();
      return;
    }

    if (req.method === 'GET' && pathname === '/api/media/state') {
      Promise.resolve()
        .then(() => getMediaState())
        .then((state) => sendJson(res, 200, state, cors))
        .catch((err) => sendJson(res, 500, { error: err?.message || 'Media state error' }, cors));
      return;
    }

    if (req.method === 'GET' && pathname === '/api/media/playlists') {
      const refresh = reqUrl.searchParams.get('refresh') === '1';
      Promise.resolve()
        .then(() => getLocalSpotifyPlaylists({ refresh }))
        .then((data) => sendJson(res, 200, data, cors))
        .catch((err) => sendJson(res, 500, { error: err?.message || 'Failed to load playlists' }, cors));
      return;
    }

    if (req.method === 'GET' && pathname === '/api/media/oembed') {
      const targetUrl = reqUrl.searchParams.get('url');
      if (!targetUrl || !targetUrl.trim()) {
        sendJson(res, 400, { error: 'Missing Spotify URL' }, cors);
        return;
      }
      Promise.resolve()
        .then(() => resolveSpotifyOembed(targetUrl))
        .then((data) => sendJson(res, 200, data, cors))
        .catch((err) => sendJson(res, 400, { error: err?.message || 'Invalid Spotify URL' }, cors));
      return;
    }

    if (req.method === 'POST' && pathname === '/api/media/control') {
      if (!hasJsonContentType(req)) {
        sendJson(res, 415, { error: 'Content-Type must be application/json' }, cors);
        return;
      }
      readJsonBody(req)
        .then((body) => sendMediaControl(body))
        .then((state) => sendJson(res, 200, state, cors))
        .catch((err) => sendJson(res, 400, { error: err?.message || 'Media control failed' }, cors));
      return;
    }

    if (req.method === 'POST' && pathname === '/api/media/launch') {
      Promise.resolve()
        .then(() => launchSpotify())
        .then((result) => sendJson(res, 200, result, cors))
        .catch((err) => sendJson(res, 500, { error: err?.message || 'Launch failed' }, cors));
      return;
    }

    sendJson(res, 404, { error: 'Not found' }, cors);
    return;
  }

  if (pathname === '/api/notify') {
    const cors = setCorsHeaders(req, res);
    if (!isStrictLocalOrigin(req)) {
      sendJson(res, 403, { error: 'Forbidden origin' }, cors);
      return;
    }
    if (req.method === 'OPTIONS') {
      res.writeHead(204, { 'Cache-Control': 'no-store', ...cors });
      res.end();
      return;
    }
    if (req.method === 'POST') {
      if (!hasJsonContentType(req)) {
        sendJson(res, 415, { error: 'Content-Type must be application/json' }, cors);
        return;
      }
      readJsonBody(req)
        .then(
          (body) =>
            Promise.resolve()
              .then(() => sendSystemNotification(body && typeof body === 'object' ? body : {}))
              .then((result) => sendJson(res, 200, result, cors))
              .catch((err) => sendJson(res, 500, { error: err?.message || 'Notification failed' }, cors)),
          (err) => sendJson(res, 400, { error: err?.message || 'Invalid JSON body' }, cors)
        );
      return;
    }
    sendJson(res, 405, { error: 'Method not allowed' }, cors);
    return;
  }

  if (req.method === 'GET' && pathname === '/callback') {
    res.writeHead(302, {
      Location: `/${reqUrl.search}#timer`,
      'Cache-Control': 'no-store',
    });
    res.end();
    return;
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return;
  }

  const relPath = normalizeStaticRelPath(pathname);
  if (!relPath) {
    sendJson(res, 403, { error: 'Forbidden' });
    return;
  }

  const resolved = path.resolve(ROOT, relPath);

  if (resolved !== ROOT && !resolved.startsWith(ROOT + path.sep)) {
    sendJson(res, 403, { error: 'Forbidden' });
    return;
  }

  try {
    fs.stat(resolved, (statErr, stat) => {
      if (statErr || !stat || !stat.isFile()) {
        sendJson(res, 404, { error: 'Not found' });
        return;
      }

      const ext = path.extname(resolved).toLowerCase();
      const contentType = MIME_TYPES[ext] || 'application/octet-stream';
      res.writeHead(200, {
        'Content-Type': contentType,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      });

      if (req.method === 'HEAD') {
        res.end();
        return;
      }

      const stream = fs.createReadStream(resolved);
      stream.on('error', () => {
        if (!res.headersSent) {
          sendJson(res, 404, { error: 'Not found' });
        } else {
          res.destroy();
        }
      });
      stream.pipe(res);
    });
  } catch {
    sendJson(res, 400, { error: 'Bad Request' });
  }
});

server.on('error', (err) => {
  if (err && err.code === 'EADDRINUSE') {
    console.log(`Abyssal local server already running on http://${HOST}:${PORT}`);
    process.exit(0);
  }
  console.error('Abyssal local server error:', err);
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  console.log(`Abyssal local server listening on http://${HOST}:${PORT}`);
  campusNet.startWatcher();
  warmMediaWorker();
  getLocalSpotifyPlaylists().catch(() => {});
});

let shuttingDown = false;
function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  Promise.resolve()
    .then(() => stopMediaWorker())
    .catch(() => {})
    .finally(() => {
      const forceExit = setTimeout(() => process.exit(0), 1000);
      forceExit.unref();
      server.close(() => {
        clearTimeout(forceExit);
        process.exit(0);
      });
      if (typeof server.closeIdleConnections === 'function') {
        server.closeIdleConnections();
      }
    });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
