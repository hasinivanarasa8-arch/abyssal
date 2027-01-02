import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const CONFIG_DIR = path.join(
  process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'),
  'Abyssal'
);
const CONFIG_FILE = path.join(CONFIG_DIR, 'campus-net.json');

const DEFAULT_PROFILES = [
  {
    id: 'hostel',
    label: 'Hostel',
    ssids: ['LH_RM_WIFI', 'NITC-LH'],
    portalUrl: '',
    username: '',
    passwordEnc: '',
    enabled: true,
  },
  {
    id: 'library',
    label: 'Library',
    ssids: ['NITC_Library'],
    portalUrl: '',
    username: '',
    passwordEnc: '',
    enabled: true,
  },
  {
    id: 'academic',
    label: 'Academic',
    ssids: ['NITC-WIFI-Academic'],
    portalUrl: '',
    username: '',
    passwordEnc: '',
    enabled: true,
  },
];

const CONNECTIVITY_PROBES = [
  { url: 'http://connectivitycheck.gstatic.com/generate_204', expectedStatus: 204 },
  { url: 'http://www.msftconnecttest.com/connecttest.txt', expectedBody: 'Microsoft Connect Test' },
  { url: 'http://captive.apple.com/hotspot-detect.html', expectedBody: 'Success' },
];

function isPrivateHost(hostname) {
  if (!hostname || typeof hostname !== 'string') return false;
  const host = hostname.toLowerCase();
  if (host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]') return true;
  if (!net.isIPv4(host)) return false;
  const parts = host.split('.').map(Number);
  if (parts[0] === 10) return true;
  if (parts[0] === 192 && parts[1] === 168) return true;
  if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
  return false;
}

function sanitizePortalUrl(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Invalid portal URL: ${trimmed}`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Unsupported portal URL protocol: ${parsed.protocol}`);
  }
  return parsed.toString();
}

// Encrypt/decrypt strings locally using Windows DPAPI (bound to current Windows user)
async function dpapiEncrypt(plainText) {
  if (!plainText) return '';
  if (process.platform !== 'win32') {
    throw new Error('DPAPI encryption is only supported on Windows');
  }
  const b64 = Buffer.from(plainText, 'utf8').toString('base64');
  const psScript = `
    $plain = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String($env:ABYSSAL_SECRET_B64))
    $sec = ConvertTo-SecureString -String $plain -AsPlainText -Force
    ConvertFrom-SecureString -SecureString $sec
  `;
  const { stdout } = await execFileAsync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', psScript],
    {
      env: { ...process.env, ABYSSAL_SECRET_B64: b64 },
      timeout: 8000,
      windowsHide: true,
    }
  );
  const enc = stdout.trim();
  if (!enc) throw new Error('Failed to encrypt credential with Windows DPAPI');
  return `dpapi:${enc}`;
}

async function dpapiDecrypt(cipherText) {
  if (!cipherText) return '';
  if (typeof cipherText !== 'string' || !cipherText.startsWith('dpapi:')) return '';
  const payload = cipherText.slice(6);
  const psScript = `
    $sec = ConvertTo-SecureString -String $env:ABYSSAL_CIPHER
    $bstr = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec)
    try {
      $plain = [System.Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)
      [System.Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($plain))
    } finally {
      [System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
    }
  `;
  const { stdout } = await execFileAsync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', psScript],
    {
      env: { ...process.env, ABYSSAL_CIPHER: payload },
      timeout: 8000,
      windowsHide: true,
    }
  );
  const out = stdout.trim();
  return out ? Buffer.from(out, 'base64').toString('utf8') : '';
}

function defaultConfig() {
  return {
    enabled: true,
    autoSwitchIntervalMs: 20000,
    sharedUsername: '',
    sharedPasswordEnc: '',
    profiles: DEFAULT_PROFILES.map((p) => ({ ...p, ssids: [...p.ssids] })),
  };
}

function loadConfig() {
  try {
    if (!fs.existsSync(CONFIG_FILE)) return defaultConfig();
    const raw = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
    const base = defaultConfig();
    const mergedProfiles = Array.isArray(raw.profiles) && raw.profiles.length
      ? raw.profiles.map((p) => ({
          id: String(p.id || '').trim() || `net_${Math.random().toString(36).slice(2, 7)}`,
          label: String(p.label || 'Network').trim(),
          ssids: Array.isArray(p.ssids)
            ? p.ssids.map((s) => String(s).trim()).filter(Boolean)
            : [],
          portalUrl: String(p.portalUrl || '').trim(),
          username: String(p.username || '').trim(),
          passwordEnc: String(p.passwordEnc || ''),
          enabled: p.enabled !== false,
        }))
      : base.profiles;
    return {
      enabled: raw.enabled !== false,
      autoSwitchIntervalMs: Number(raw.autoSwitchIntervalMs) || 20000,
      sharedUsername: String(raw.sharedUsername || '').trim(),
      sharedPasswordEnc: String(raw.sharedPasswordEnc || ''),
      profiles: mergedProfiles,
    };
  } catch {
    return defaultConfig();
  }
}

function saveConfig(cfg) {
  fs.mkdirSync(CONFIG_DIR, { recursive: true });
  fs.writeFileSync(CONFIG_FILE, `${JSON.stringify(cfg, null, 2)}\n`, {
    encoding: 'utf8',
    mode: 0o600,
  });
}

async function getCurrentWifiSsid() {
  if (process.platform !== 'win32') return null;
  try {
    const { stdout } = await execFileAsync('netsh', ['wlan', 'show', 'interfaces'], {
      timeout: 4000,
      windowsHide: true,
    });
    const stateMatch = stdout.match(/^\s*State\s*:\s*(.+)$/im);
    if (!stateMatch || !/connected/i.test(stateMatch[1])) return null;
    const ssidMatch = stdout.match(/^\s*SSID\s*:\s*(.+)$/im);
    return ssidMatch ? ssidMatch[1].trim() : null;
  } catch {
    return null;
  }
}

async function getVisibleWifiSsids() {
  if (process.platform !== 'win32') return [];
  try {
    const { stdout } = await execFileAsync('netsh', ['wlan', 'show', 'networks'], {
      timeout: 5000,
      windowsHide: true,
    });
    const seen = new Set();
    const ssids = [];
    for (const line of stdout.split(/\r?\n/)) {
      const m = line.match(/^\s*SSID\s+\d+\s*:\s*(.+)$/i);
      if (!m) continue;
      const name = m[1].trim();
      if (name && !seen.has(name)) {
        seen.add(name);
        ssids.push(name);
      }
    }
    return ssids;
  } catch {
    return [];
  }
}

async function connectWifiProfile(ssid) {
  if (process.platform !== 'win32') {
    throw new Error('Wi-Fi switching is supported on Windows only');
  }
  const clean = String(ssid || '').trim();
  if (!clean || /[\r\n"&|<>]/.test(clean)) {
    throw new Error('Invalid Wi-Fi profile name');
  }
  try {
    await execFileAsync('netsh', ['wlan', 'connect', `name=${clean}`, `ssid=${clean}`], {
      timeout: 8000,
      windowsHide: true,
    });
  } catch {
    await execFileAsync('netsh', ['wlan', 'connect', `name=${clean}`], {
      timeout: 8000,
      windowsHide: true,
    });
  }
}

async function waitForWifiAssociation(expectedSsid, maxWaitMs = 7000) {
  const expectedNorm = String(expectedSsid || '').trim().toLowerCase();
  const deadline = Date.now() + maxWaitMs;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 600));
    const current = await getCurrentWifiSsid();
    if (current && (!expectedNorm || current.trim().toLowerCase() === expectedNorm)) {
      return current;
    }
  }
  return getCurrentWifiSsid();
}

function requestRaw(urlStr, options = {}) {
  return new Promise((resolve, reject) => {
    const urlObj = new URL(urlStr);
    if (urlObj.protocol !== 'http:' && urlObj.protocol !== 'https:') {
      throw new Error(`Unsupported URL protocol: ${urlObj.protocol}`);
    }
    const isHttps = urlObj.protocol === 'https:';
    const mod = isHttps ? https : http;
    const method = options.method || 'GET';
    const headers = {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AbyssalCampusNet/1.0',
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      ...(options.headers || {}),
    };
    const body = options.body != null ? Buffer.from(options.body, 'utf8') : null;
    if (body && !headers['Content-Length']) {
      headers['Content-Length'] = String(body.length);
    }

    const reqOpts = {
      protocol: urlObj.protocol,
      hostname: urlObj.hostname,
      port: urlObj.port || (isHttps ? 443 : 80),
      path: `${urlObj.pathname}${urlObj.search}`,
      method,
      headers,
      timeout: options.timeoutMs || 8000,
    };

    if (isHttps && isPrivateHost(urlObj.hostname)) {
      reqOpts.rejectUnauthorized = false;
    }

    const req = mod.request(reqOpts, (res) => {
      const chunks = [];
      let total = 0;
      const maxBytes = 512 * 1024;
      res.on('data', (chunk) => {
        total += chunk.length;
        if (total <= maxBytes) chunks.push(chunk);
      });
      res.on('end', () => {
        resolve({
          url: urlStr,
          status: res.statusCode || 0,
          headers: res.headers,
          body: Buffer.concat(chunks).toString('utf8'),
        });
      });
    });

    req.on('timeout', () => {
      req.destroy(new Error(`Request timed out: ${urlObj.hostname}`));
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

function updateCookieJar(jar, setCookieHeader, urlObj) {
  if (!setCookieHeader || !urlObj) return;
  const host = urlObj.hostname.toLowerCase();
  let hostJar = jar.get(host);
  const list = Array.isArray(setCookieHeader) ? setCookieHeader : [setCookieHeader];
  for (const raw of list) {
    const parts = String(raw).split(';');
    const first = parts[0];
    const eq = first.indexOf('=');
    if (eq <= 0) continue;
    const name = first.slice(0, eq).trim();
    const value = first.slice(eq + 1).trim();
    if (!name) continue;
    const secure = parts.slice(1).some((attr) => attr.trim().toLowerCase() === 'secure');
    if (!hostJar) {
      hostJar = new Map();
      jar.set(host, hostJar);
    }
    hostJar.set(name, { value, secure });
  }
}

function formatCookieHeader(jar, urlObj) {
  if (!urlObj) return '';
  const hostJar = jar.get(urlObj.hostname.toLowerCase());
  if (!hostJar) return '';
  const isHttps = urlObj.protocol === 'https:';
  const pairs = [];
  for (const [k, entry] of hostJar.entries()) {
    if (entry.secure && !isHttps) continue;
    pairs.push(`${k}=${entry.value}`);
  }
  return pairs.join('; ');
}

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>');
}

function extractRedirectFromHtml(html, baseUrl) {
  const metaMatch = html.match(
    /<meta[^>]+http-equiv\s*=\s*["']?refresh["']?[^>]+content\s*=\s*["'][^"']*url\s*=\s*([^"';\s>]+)/i
  );
  if (metaMatch && metaMatch[1]) {
    try {
      return new URL(decodeHtmlEntities(metaMatch[1]), baseUrl).toString();
    } catch {}
  }
  const jsMatch = html.match(
    /(?:window\.location(?:\.href)?|location\.href|location\.replace)\s*(?:=|\()\s*["']([^"']+)["']/i
  );
  if (jsMatch && jsMatch[1] && !jsMatch[1].startsWith('#')) {
    try {
      return new URL(decodeHtmlEntities(jsMatch[1]), baseUrl).toString();
    } catch {}
  }
  return null;
}

function hasCaptcha(html) {
  return /g-recaptcha|h-captcha|cf-turnstile|captcha[_-]?img|id=["']?captcha|name=["']?captcha/i.test(
    html
  );
}

function parseAttributes(tagStr) {
  const attrs = {};
  const regex = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let m;
  while ((m = regex.exec(tagStr)) !== null) {
    const key = m[1].toLowerCase();
    const val = m[2] ?? m[3] ?? m[4] ?? '';
    attrs[key] = decodeHtmlEntities(val);
  }
  return attrs;
}

function parseLoginForm(html, pageUrl) {
  // Check Sophos / Cyberoam XML login portal first
  if (/httpclient\.html|cyberoam|sophos/i.test(html) && /mode["']?\s*value=["']?191/i.test(html)) {
    const actionUrl = new URL('/login.xml', pageUrl).toString();
    return {
      vendor: 'sophos',
      action: actionUrl,
      method: 'POST',
      fields: { mode: '191', producttype: '0', a: String(Date.now()) },
      userField: 'username',
      passField: 'password',
    };
  }

  const formRegex = /<form\b([^>]*)>([\s\S]*?)<\/form>/gi;
  let formMatch;
  let bestForm = null;

  while ((formMatch = formRegex.exec(html)) !== null) {
    const formAttrs = parseAttributes(formMatch[1]);
    const formBody = formMatch[2];
    const inputRegex = /<input\b([^>]*)>/gi;
    const inputs = [];
    let inpMatch;
    while ((inpMatch = inputRegex.exec(formBody)) !== null) {
      inputs.push(parseAttributes(inpMatch[1]));
    }

    let userField = null;
    let passField = null;
    const fields = {};

    for (const inp of inputs) {
      const name = inp.name;
      if (!name) continue;
      const type = (inp.type || 'text').toLowerCase();
      if (type === 'password') {
        passField = name;
      } else if (
        (type === 'text' || type === 'email') &&
        (!userField || /user|uname|login|uid|roll|email|id/i.test(name))
      ) {
        userField = name;
      } else if (type === 'hidden') {
        fields[name] = inp.value ?? '';
      } else if (type === 'checkbox' && inp.checked !== undefined) {
        fields[name] = inp.value || 'on';
      } else if (type === 'radio' && inp.checked !== undefined) {
        fields[name] = inp.value ?? '';
      } else if (type === 'submit' && inp.name && inp.value) {
        fields[name] = inp.value;
      }
    }

    if (passField) {
      const actionRaw = formAttrs.action || pageUrl;
      let action = pageUrl;
      try {
        action = new URL(actionRaw, pageUrl).toString();
      } catch {}
      const method = (formAttrs.method || 'POST').toUpperCase();
      bestForm = {
        vendor: fields.magic ? 'fortinet' : 'generic',
        action,
        method: method === 'GET' ? 'GET' : 'POST',
        fields,
        userField: userField || 'username',
        passField,
      };
      break;
    }
  }

  return bestForm;
}

async function checkConnectivity(probes = CONNECTIVITY_PROBES) {
  let portalUrl = null;
  let portalHtml = '';
  let lastErr = null;

  for (const probe of probes) {
    try {
      const res = await requestRaw(probe.url, { method: 'GET', timeoutMs: 4500 });
      if (probe.expectedStatus && res.status === probe.expectedStatus) {
        return { online: true, portalUrl: null, portalHtml: '' };
      }
      if (probe.expectedBody && res.status === 200 && res.body.includes(probe.expectedBody)) {
        return { online: true, portalUrl: null, portalHtml: '' };
      }
      if (res.status >= 300 && res.status < 400 && res.headers.location) {
        portalUrl = new URL(res.headers.location, probe.url).toString();
        return { online: false, portalUrl, portalHtml: '' };
      }
      if (res.status === 200 && res.body) {
        const htmlRedirect = extractRedirectFromHtml(res.body, probe.url);
        portalUrl = htmlRedirect || probe.url;
        portalHtml = htmlRedirect ? '' : res.body;
        return { online: false, portalUrl, portalHtml };
      }
    } catch (err) {
      lastErr = err;
    }
  }

  return { online: false, portalUrl, portalHtml, error: lastErr?.message || 'Offline' };
}

export async function performCaptivePortalLogin({ portalUrl, initialHtml, username, password }) {
  const jar = new Map();
  let currentUrl = portalUrl;
  let html = initialHtml || '';

  // Follow up to 6 redirects (HTTP 3xx, meta-refresh, or JS location) to land on the login form
  for (let hop = 0; hop < 6; hop++) {
    if (!html) {
      const currentUrlObj = new URL(currentUrl);
      const headers = {};
      const cookieStr = formatCookieHeader(jar, currentUrlObj);
      if (cookieStr) headers.Cookie = cookieStr;
      const res = await requestRaw(currentUrl, { method: 'GET', headers, timeoutMs: 8000 });
      updateCookieJar(jar, res.headers['set-cookie'], currentUrlObj);

      if (res.status >= 300 && res.status < 400 && res.headers.location) {
        currentUrl = new URL(res.headers.location, currentUrl).toString();
        html = '';
        continue;
      }
      html = res.body || '';
    }

    if (hasCaptcha(html)) {
      return { ok: false, reason: 'captcha_required', message: 'Portal requires CAPTCHA — please sign in manually.' };
    }

    const form = parseLoginForm(html, currentUrl);
    if (form) {
      const params = new URLSearchParams();
      for (const [k, v] of Object.entries(form.fields)) {
        params.set(k, v);
      }
      params.set(form.userField, username);
      params.set(form.passField, password);

      const targetUrlObj = new URL(form.action);
      if (form.method === 'GET') {
        for (const [k, v] of params.entries()) targetUrlObj.searchParams.set(k, v);
      }

      const submitHeaders = {
        Referer: currentUrl,
      };
      const cookieStr = formatCookieHeader(jar, targetUrlObj);
      if (cookieStr) submitHeaders.Cookie = cookieStr;

      let submitRes;
      if (form.method === 'GET') {
        submitRes = await requestRaw(targetUrlObj.toString(), {
          method: 'GET',
          headers: submitHeaders,
          timeoutMs: 9000,
        });
      } else {
        submitHeaders['Content-Type'] = 'application/x-www-form-urlencoded';
        submitRes = await requestRaw(targetUrlObj.toString(), {
          method: 'POST',
          headers: submitHeaders,
          body: params.toString(),
          timeoutMs: 9000,
        });
      }
      updateCookieJar(jar, submitRes.headers['set-cookie'], targetUrlObj);

      // Follow one redirect if the portal issues a post-login confirmation redirect
      let redirectRes = null;
      if (submitRes.status >= 300 && submitRes.status < 400 && submitRes.headers.location) {
        try {
          const nextUrlObj = new URL(submitRes.headers.location, form.action);
          if (nextUrlObj.protocol === 'http:' || nextUrlObj.protocol === 'https:') {
            const nextHeaders = {};
            const nextCookie = formatCookieHeader(jar, nextUrlObj);
            if (nextCookie) nextHeaders.Cookie = nextCookie;
            redirectRes = await requestRaw(nextUrlObj.toString(), {
              method: 'GET',
              headers: nextHeaders,
              timeoutMs: 6000,
            });
            updateCookieJar(jar, redirectRes.headers['set-cookie'], nextUrlObj);
          }
        } catch {}
      }

      const failureRe = /invalid\s+(user|cred|pass)|authentication\s+failed|wrong\s+password|incorrect/i;
      const bodyCombined = `${submitRes.body || ''}\n${redirectRes?.body || ''}`;
      if (failureRe.test(bodyCombined)) {
        return {
          ok: false,
          reason: 'invalid_credentials',
          message: 'Portal rejected username or password.',
          vendor: form.vendor,
        };
      }
      if (redirectRes?.body && hasCaptcha(redirectRes.body)) {
        return {
          ok: false,
          reason: 'captcha_required',
          message: 'Portal requires CAPTCHA — please sign in manually.',
          vendor: form.vendor,
        };
      }
      if (redirectRes?.body && parseLoginForm(redirectRes.body, redirectRes.url)) {
        return {
          ok: false,
          reason: 'invalid_credentials',
          message: 'Portal redirected back to the login form.',
          vendor: form.vendor,
        };
      }

      return {
        ok: true,
        vendor: form.vendor,
        portalHost: targetUrlObj.host,
        message: `Signed in via ${form.vendor} portal`,
      };
    }

    const nextRedirect = extractRedirectFromHtml(html, currentUrl);
    if (nextRedirect && nextRedirect !== currentUrl) {
      currentUrl = nextRedirect;
      html = '';
      continue;
    }
    break;
  }

  return {
    ok: false,
    reason: 'no_login_form',
    message: 'Could not find a username/password form on the captive portal page.',
  };
}

class CampusNetManager {
  constructor() {
    this.state = {
      status: 'idle', // idle | checking | online | signing_in | authenticated | needs_credentials | error
      ssid: null,
      matchedProfileId: null,
      matchedProfileLabel: null,
      message: 'Ready',
      lastCheckedAt: null,
      lastSignedInAt: null,
      history: [],
    };
    this.inFlight = null;
    this.timer = null;
    this.wakeTimer = null;
    this.lastAttemptSsid = null;
    this.lastAuthFailureAt = 0;
    this.lastAutoJoinAt = 0;
  }

  pushHistory(text) {
    this.state.history.unshift({
      time: new Date().toISOString(),
      text,
    });
    if (this.state.history.length > 8) this.state.history.length = 8;
  }

  matchProfile(cfg, ssid) {
    if (!ssid) return null;
    const norm = ssid.trim().toLowerCase();
    return (
      cfg.profiles.find(
        (p) => p.enabled !== false && p.ssids.some((s) => s.trim().toLowerCase() === norm)
      ) || null
    );
  }

  async resolveCredentials(cfg, profile) {
    const username = (profile?.username || cfg.sharedUsername || '').trim();
    const enc = profile?.passwordEnc || cfg.sharedPasswordEnc || '';
    const password = enc ? await dpapiDecrypt(enc) : '';
    return { username, password };
  }

  async getPublicStatus() {
    const cfg = loadConfig();
    const ssid = await getCurrentWifiSsid();
    const matched = this.matchProfile(cfg, ssid);
    return {
      ...this.state,
      ssid: ssid ?? this.state.ssid,
      matchedProfileId: matched ? matched.id : null,
      matchedProfileLabel: matched ? matched.label : null,
      config: {
        enabled: cfg.enabled,
        sharedUsername: cfg.sharedUsername,
        hasSharedPassword: Boolean(cfg.sharedPasswordEnc),
        profiles: cfg.profiles.map((p) => ({
          id: p.id,
          label: p.label,
          ssids: p.ssids,
          portalUrl: p.portalUrl,
          username: p.username,
          hasPassword: Boolean(p.passwordEnc),
          enabled: p.enabled,
        })),
      },
    };
  }

  async updateConfig(payload) {
    const cfg = loadConfig();
    if (typeof payload.enabled === 'boolean') cfg.enabled = payload.enabled;
    if (typeof payload.sharedUsername === 'string') {
      cfg.sharedUsername = payload.sharedUsername.trim();
    }
    if (typeof payload.sharedPassword === 'string' && payload.sharedPassword.length > 0) {
      cfg.sharedPasswordEnc = await dpapiEncrypt(payload.sharedPassword);
    }
    if (Array.isArray(payload.profiles)) {
      const existingById = new Map(cfg.profiles.map((p) => [p.id, p]));
      const nextProfiles = [];
      for (const item of payload.profiles) {
        const id = String(item.id || '').trim() || `net_${Math.random().toString(36).slice(2, 7)}`;
        const prev = existingById.get(id);
        let passwordEnc = prev?.passwordEnc || '';
        if (item.clearPassword) {
          passwordEnc = '';
        } else if (typeof item.password === 'string' && item.password.length > 0) {
          passwordEnc = await dpapiEncrypt(item.password);
        }
        const ssids = Array.isArray(item.ssids)
          ? item.ssids.map((s) => String(s).trim()).filter(Boolean)
          : String(item.ssids || '')
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean);
        nextProfiles.push({
          id,
          label: String(item.label || prev?.label || 'Network').trim(),
          ssids,
          portalUrl: sanitizePortalUrl(item.portalUrl),
          username: String(item.username || '').trim(),
          passwordEnc,
          enabled: item.enabled !== false,
        });
      }
      if (nextProfiles.length) cfg.profiles = nextProfiles;
    }
    saveConfig(cfg);
    this.lastAuthFailureAt = 0; // Reset failure backoff after config change
    this.pushHistory('Saved encrypted campus network settings');
    return this.checkAndSignIn({ force: true });
  }

  async clearCredentials() {
    const cfg = loadConfig();
    cfg.sharedUsername = '';
    cfg.sharedPasswordEnc = '';
    cfg.profiles = cfg.profiles.map((p) => ({ ...p, username: '', passwordEnc: '' }));
    saveConfig(cfg);
    this.state.status = 'needs_credentials';
    this.state.message = 'Credentials cleared';
    this.pushHistory('Cleared stored credentials');
    return this.getPublicStatus();
  }

  async switchAndSignIn(profileId) {
    const cfg = loadConfig();
    const profile = cfg.profiles.find((p) => p.id === profileId);
    if (!profile) throw new Error('Unknown campus profile');

    const run = async () => {
      const ssids = (profile.ssids || []).map((s) => String(s || '').trim()).filter(Boolean);
      if (ssids.length > 0) {
        const visible = await getVisibleWifiSsids();
        const visibleSet = new Set(visible.map((s) => s.toLowerCase()));
        const orderedSsids = [
          ...ssids.filter((s) => visibleSet.has(s.toLowerCase())),
          ...ssids.filter((s) => !visibleSet.has(s.toLowerCase())),
        ];
        let joinedSsid = null;
        for (const candidateSsid of orderedSsids) {
          this.state.status = 'checking';
          this.state.message = `Connecting to ${candidateSsid}...`;
          try {
            await connectWifiProfile(candidateSsid);
          } catch (err) {
            this.pushHistory(`Could not join ${candidateSsid}: ${err?.message || 'Unknown error'}`);
            continue;
          }
          this.pushHistory(`Requested Wi-Fi switch to ${candidateSsid}`);
          const associated = await waitForWifiAssociation(candidateSsid, 7000);
          if (associated && associated.trim().toLowerCase() === candidateSsid.toLowerCase()) {
            joinedSsid = associated;
            break;
          }
          if (associated && ssids.some((s) => s.toLowerCase() === associated.trim().toLowerCase())) {
            joinedSsid = associated;
            break;
          }
        }
        if (!joinedSsid) {
          const currentSsid = await getCurrentWifiSsid();
          const currentMatched =
            currentSsid &&
            ssids.some((s) => s.toLowerCase() === currentSsid.trim().toLowerCase());
          if (!currentMatched) {
            const targetLabel = profile.label || ssids[0];
            this.state.status = 'error';
            this.state.message = `Could not join ${targetLabel} (network may be out of range)`;
            this.pushHistory(`Could not join ${targetLabel} (network may be out of range)`);
            return this.getPublicStatus();
          }
        }
      }
      this.lastAuthFailureAt = 0;
      return this._runCheck({ force: true, skipAutoJoin: true });
    };

    while (this.inFlight) {
      try {
        await this.inFlight;
      } catch {}
    }

    const task = run().finally(() => {
      if (this.inFlight === task) this.inFlight = null;
    });
    this.inFlight = task;
    return task;
  }

  async checkAndSignIn({ force = false } = {}) {
    if (this.inFlight) return this.inFlight;
    const task = this._runCheck({ force }).finally(() => {
      if (this.inFlight === task) this.inFlight = null;
    });
    this.inFlight = task;
    return task;
  }

  async _runCheck({ force, skipAutoJoin = false }) {
    const cfg = loadConfig();
    let ssid = await getCurrentWifiSsid();
    let matched = this.matchProfile(cfg, ssid);
    this.state.ssid = ssid;
    this.state.matchedProfileId = matched ? matched.id : null;
    this.state.matchedProfileLabel = matched ? matched.label : null;
    this.state.lastCheckedAt = new Date().toISOString();

    if (!cfg.enabled && !force) {
      this.state.status = 'idle';
      this.state.message = 'Auto-login paused';
      return this.getPublicStatus();
    }

    if (
      !ssid &&
      !skipAutoJoin &&
      (cfg.enabled || force) &&
      (force || Date.now() - this.lastAutoJoinAt >= 15_000)
    ) {
      const visible = await getVisibleWifiSsids();
      const visibleSet = new Set(visible.map((s) => s.toLowerCase()));
      const candidates = [];
      const seenCandidates = new Set();
      for (const p of cfg.profiles) {
        if (p.enabled === false) continue;
        for (const candidate of p.ssids || []) {
          const clean = String(candidate || '').trim();
          const key = clean.toLowerCase();
          if (clean && !seenCandidates.has(key) && visibleSet.has(key)) {
            seenCandidates.add(key);
            candidates.push(clean);
          }
        }
      }
      // If WLAN scan returned empty (e.g. radio still scanning after wake), try saved
      // campus profile SSIDs directly only when forced; otherwise wait for the next tick.
      if (candidates.length === 0 && visible.length === 0 && force) {
        for (const p of cfg.profiles) {
          if (p.enabled === false) continue;
          for (const candidate of p.ssids || []) {
            const clean = String(candidate || '').trim();
            const key = clean.toLowerCase();
            if (clean && !seenCandidates.has(key)) {
              seenCandidates.add(key);
              candidates.push(clean);
            }
          }
        }
      }

      for (const targetSsid of candidates) {
        this.lastAutoJoinAt = Date.now();
        this.state.status = 'checking';
        this.state.message = `Connecting to ${targetSsid}...`;
        try {
          await connectWifiProfile(targetSsid);
          this.pushHistory(`Auto-joining ${targetSsid}`);
          ssid = await waitForWifiAssociation(targetSsid, 7000);
          matched = this.matchProfile(cfg, ssid);
          this.state.ssid = ssid;
          this.state.matchedProfileId = matched ? matched.id : null;
          this.state.matchedProfileLabel = matched ? matched.label : null;
          this.state.lastCheckedAt = new Date().toISOString();
          if (ssid) break;
        } catch (err) {
          this.pushHistory(`Auto-join failed for ${targetSsid}: ${err?.message || 'Unknown error'}`);
        }
      }
    }

    if (!matched && !force) {
      this.state.status = 'idle';
      this.state.message = ssid
        ? `On ${ssid} (not a campus profile)`
        : 'Not connected to Wi-Fi';
      return this.getPublicStatus();
    }

    // Check internet connectivity first
    const probe = await checkConnectivity();
    if (probe.online) {
      this.state.status = 'online';
      this.state.message = matched
        ? `Connected on ${matched.label} (${ssid})`
        : ssid
          ? `Online (${ssid})`
          : 'Online';
      return this.getPublicStatus();
    }

    // Never submit saved campus credentials to an unknown/non-campus network, even on force: true
    if (!matched) {
      this.state.status = 'idle';
      this.state.message = `Not on a configured campus Wi-Fi profile (${ssid || 'none'})`;
      return this.getPublicStatus();
    }

    // Avoid spamming failed login attempts on invalid credentials every 20s
    if (
      !force &&
      this.lastAuthFailureAt &&
      this.lastAttemptSsid === ssid &&
      Date.now() - this.lastAuthFailureAt < 5 * 60 * 1000
    ) {
      return this.getPublicStatus();
    }

    const portalUrl = probe.portalUrl || matched?.portalUrl || '';
    if (!portalUrl) {
      this.state.status = 'error';
      this.state.message = probe.error || 'No captive portal detected (network offline)';
      return this.getPublicStatus();
    }

    const { username, password } = await this.resolveCredentials(cfg, matched);
    if (!username || !password) {
      this.state.status = 'needs_credentials';
      this.state.message = `Portal detected on ${ssid || 'network'} — save credentials once to auto-sign in`;
      return this.getPublicStatus();
    }

    this.state.status = 'signing_in';
    this.state.message = `Signing into ${matched ? matched.label : 'campus'} portal...`;
    this.lastAttemptSsid = ssid;

    try {
      const result = await performCaptivePortalLogin({
        portalUrl,
        initialHtml: probe.portalHtml,
        username,
        password,
      });

      if (!result.ok) {
        if (result.reason === 'invalid_credentials' || result.reason === 'captcha_required') {
          this.lastAuthFailureAt = Date.now();
        }
        this.state.status = 'error';
        this.state.message = result.message;
        this.pushHistory(`Sign-in failed on ${ssid || 'portal'}: ${result.message}`);
        return this.getPublicStatus();
      }

      // Verify connectivity is now online
      await new Promise((r) => setTimeout(r, 800));
      const verify = await checkConnectivity();
      if (verify.online) {
        this.state.status = 'authenticated';
        this.state.lastSignedInAt = new Date().toISOString();
        this.lastAuthFailureAt = 0;
        this.state.message = `Auto-signed into ${matched ? matched.label : ssid || 'campus network'}`;
        this.pushHistory(`Signed into ${matched ? matched.label : ssid || 'campus'} (${result.vendor})`);
      } else {
        this.state.status = 'error';
        this.lastAuthFailureAt = Date.now();
        this.state.message = 'Login submitted, but portal did not grant internet access yet.';
        this.pushHistory(`Login submitted on ${matched ? matched.label : ssid || 'campus'}, access not verified`);
      }
    } catch (err) {
      this.state.status = 'error';
      this.state.message = `Sign-in error: ${err?.message || 'Unknown error'}`;
      this.pushHistory(`Error on ${ssid || 'network'}: ${err?.message || 'Unknown error'}`);
    }

    return this.getPublicStatus();
  }

  startWatcher() {
    if (this.timer) return;
    setTimeout(() => {
      this.checkAndSignIn().catch(() => {});
    }, 1200);
    const interval = Math.max(10000, loadConfig().autoSwitchIntervalMs || 20000);
    this.timer = setInterval(() => {
      this.checkAndSignIn().catch(() => {});
    }, interval);
    this.timer.unref?.();

    let lastHeartbeatAt = Date.now();
    this.wakeTimer = setInterval(() => {
      const now = Date.now();
      const gap = now - lastHeartbeatAt;
      lastHeartbeatAt = now;
      // Wall-clock jump > 12s indicates laptop just resumed from sleep/hibernate/lid-open
      if (gap > 12000) {
        this.lastAutoJoinAt = 0;
        this.lastAuthFailureAt = 0;
        this.pushHistory('Laptop resumed — checking campus Wi-Fi');
        setTimeout(() => {
          this.checkAndSignIn({ force: false }).catch(() => {});
        }, 1800).unref?.();
        setTimeout(() => {
          this.checkAndSignIn({ force: false }).catch(() => {});
        }, 7000).unref?.();
      }
    }, 5000);
    this.wakeTimer.unref?.();
  }
}

export const campusNet = new CampusNetManager();
export {
  dpapiEncrypt,
  dpapiDecrypt,
  isPrivateHost,
  sanitizePortalUrl,
  parseLoginForm,
  hasCaptcha,
  getVisibleWifiSsids,
  CONFIG_FILE,
};
