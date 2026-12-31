/**
 * spotify.js — Local-Only Spotify player for Timer view:
 * automatic Windows native SMTC bridge (/api/media/*) with zero login,
 * optional Spotify Web API (PKCE) for playlists,
 * plus silent local calendar inbox sync (http://127.0.0.1:4173 / localhost:4173).
 */
(function () {
  'use strict';

  const STORAGE_KEY = 'abyssal_spotify_v1';
  const SAVED_PLAYLISTS_KEY = 'abyssal_sp_saved_v1';
  const PKCE_KEY = 'abyssal_sp_pkce';
  const LOCAL_ORIGIN = 'http://127.0.0.1:4173';
  const REDIRECT_URI = `${LOCAL_ORIGIN}/callback`;
  const DEFAULT_CLIENT_ID = '326ca5ab348f475b984c6788d00903c3';
  const SPOTIFY_URI_RE = /^spotify:(track|album|playlist|artist|episode):[A-Za-z0-9]{10,40}$/i;
  const SCOPES = [
    'user-read-playback-state',
    'user-modify-playback-state',
    'user-read-currently-playing',
    'playlist-read-private',
    'playlist-read-collaborative',
  ].join(' ');
  const POLL_MS = 3500;
  const NATIVE_POLL_MS = 2000;
  const INBOX_POLL_MS = 5000;

  const cardEl = document.getElementById('spotifyPlayerCard');
  if (!cardEl) return;

  function escHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function artSvg(c1, c2, c3, ringY) {
    const id = `spg_${String(ringY).replace(/[^0-9]/g, '')}_${c1.slice(1)}`;
    return `<svg viewBox="0 0 80 80" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="${c1}" />
          <stop offset="55%" stop-color="${c2}" />
          <stop offset="100%" stop-color="${c3}" />
        </linearGradient>
      </defs>
      <rect width="80" height="80" fill="url(#${id})" />
      <circle cx="40" cy="${ringY}" r="18" fill="#bae6fd" fill-opacity="0.16" />
      <circle cx="40" cy="${ringY}" r="11" fill="#e0f2fe" fill-opacity="0.22" />
      <path d="M0 54 Q20 44 40 54 T80 54 L80 80 L0 80 Z" fill="#020c22" fill-opacity="0.45" />
      <path d="M0 63 Q20 55 40 63 T80 63 L80 80 L0 80 Z" fill="#010612" fill-opacity="0.62" />
    </svg>`;
  }

  const FALLBACK_ART = artSvg('#0c4a8a', '#062148', '#010612', 30);

  const CURATED_PLAYLISTS = [
    { uri: 'spotify:playlist:37i9dQZF1DX8NTLI2TtZa6', title: 'Intense Studying', meta: 'Spotify · Focus playlist', thumb: '' },
    { uri: 'spotify:playlist:37i9dQZF1DWZeKCadgRdKQ', title: 'Deep Focus', meta: 'Spotify · Focus playlist', thumb: '' },
    { uri: 'spotify:playlist:37i9dQZF1DWWQRwui0ExPn', title: 'lofi beats', meta: 'Spotify · Study beats', thumb: '' },
    { uri: 'spotify:playlist:37i9dQZF1DX4sWSpwq3LiO', title: 'Peaceful Piano', meta: 'Spotify · Piano focus', thumb: '' },
  ];

  const DEMO_PLAYLISTS = [
    {
      id: 'demo-pl1',
      name: 'Deep Ocean Focus',
      meta: '42 tracks · Ambient',
      title: 'Pelagic Drift',
      artist: 'North Tide · Quiet Waters',
      duration: 228,
      art: artSvg('#0c4a8a', '#062148', '#010612', 30),
    },
    {
      id: 'demo-pl2',
      name: 'Late Night Lo-Fi',
      meta: '68 tracks · Instrumental',
      title: 'Midnight Window',
      artist: 'Harbor Tape · Study Beats',
      duration: 194,
      art: artSvg('#1d4ed8', '#0b2c66', '#02081a', 26),
    },
    {
      id: 'demo-pl3',
      name: 'Minimal Piano & Rain',
      meta: '31 tracks · Classical',
      title: 'Glass Horizon',
      artist: 'Elena Sol · Solo Keys',
      duration: 256,
      art: artSvg('#0284c7', '#083264', '#020b1e', 34),
    },
    {
      id: 'demo-pl4',
      name: 'Synthwave Drift',
      meta: '54 tracks · Electronic',
      title: 'Starlight Current',
      artist: 'Kuro Analog · Night Dive',
      duration: 215,
      art: artSvg('#0369a1', '#1e3a8a', '#020617', 28),
    },
  ];

  const auth = {
    clientId: DEFAULT_CLIENT_ID,
    accessToken: '',
    refreshToken: '',
    expiresAt: 0,
  };

  const state = {
    isTimerViewActive: document.body.dataset.view === 'timer',
    demoMode: false,
    demoIdx: 0,
    demoPlaying: true,
    demoElapsed: 124,
    demoShuffle: false,
    drawerOpen: false,
    setupExpanded: true,
    setupError: '',
    loadingPlaylists: false,
    playlistsLoaded: false,
    playlists: [],
    activeContextUri: '',
    trackId: '',
    title: '',
    artist: '',
    artUrl: '',
    deviceName: '',
    isPlaying: false,
    progressMs: 0,
    durationMs: 0,
    shuffle: false,
    volume: 68,
    lastVolume: 68,
    hasActivePlayback: false,
    backoffUntil: 0,
    lastRenderSig: '',
    nativeAvailable: false,
    nativeChecked: false,
    nativeOffline: false,
    nativeSpotifyRunning: false,
    nativeHasSession: false,
    nativeAppLabel: '',
    nativeIsSpotify: false,
    nativeCanSeek: false,
    nativeCanShuffle: false,
    nativeMuted: false,
    nativeDrawerOpen: false,
    savedPlaylists: [],
    addingLink: false,
    addLinkError: '',
    addLinkDraft: '',
    showApiSetup: false,
  };

  let pollTimer = null;
  let tickTimer = null;
  let volDebounceTimer = null;
  let launchTimer1 = null;
  let launchTimer2 = null;
  let pendingNativeUnmute = false;
  let nativeReqSeq = 0;
  let nativeAppliedSeq = 0;
  let refreshPromise = null;
  let lastDeviceToastAt = 0;
  let lastPremiumToastAt = 0;

  function toast(msg) {
    if (window.showToast) window.showToast(msg);
  }

  function loadAuth() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      auth.clientId = String(parsed.clientId || DEFAULT_CLIENT_ID).trim();
      auth.accessToken = String(parsed.accessToken || '');
      auth.refreshToken = String(parsed.refreshToken || '');
      auth.expiresAt = Number(parsed.expiresAt || 0);
    } catch {
      /* ignore corrupt storage */
    }
  }

  function saveAuth() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        clientId: auth.clientId,
        accessToken: auth.accessToken,
        refreshToken: auth.refreshToken,
        expiresAt: auth.expiresAt,
      }));
    } catch {
      /* ignore storage errors */
    }
  }

  function clearTokens() {
    auth.accessToken = '';
    auth.refreshToken = '';
    auth.expiresAt = 0;
    state.hasActivePlayback = false;
    state.trackId = '';
    state.isPlaying = false;
    state.playlists = [];
    state.playlistsLoaded = false;
    state.drawerOpen = false;
    state.activeContextUri = '';
    clearTimeout(volDebounceTimer);
    volDebounceTimer = null;
    saveAuth();
    stopPolling();
  }

  function isConnected() {
    return Boolean(auth.accessToken && auth.clientId);
  }

  function isLocalServer() {
    return (
      (window.location.hostname === '127.0.0.1' || window.location.hostname === 'localhost') &&
      window.location.port === '4173'
    );
  }

  function canUseNativeBridge() {
    return isLocalServer() ||
      window.location.protocol === 'file:' ||
      Boolean(window.__TAURI__ || window.__TAURI_INTERNALS__);
  }

  const BRIDGE_BASE = isLocalServer() ? '' : 'http://127.0.0.1:4173';

  function isNativeMode() {
    return canUseNativeBridge() && !isConnected() && !state.demoMode && state.nativeAvailable;
  }

  function showNativeCard() {
    return canUseNativeBridge() && (!state.nativeChecked || state.nativeAvailable || state.nativeOffline);
  }

  function isValidSpotifyUri(uri) {
    return typeof uri === 'string' && SPOTIFY_URI_RE.test(uri.trim());
  }

  function formatSpotifyMeta(type) {
    const t = String(type || '').trim().toLowerCase();
    const labels = {
      playlist: 'Spotify · Playlist',
      album: 'Spotify · Album',
      track: 'Spotify · Track',
      artist: 'Spotify · Artist',
      episode: 'Spotify · Episode',
    };
    return labels[t] || 'Spotify · Saved';
  }

  function sanitizeCoverImgUrl(url) {
    if (typeof url !== 'string') return '';
    const trimmed = url.trim();
    if (!trimmed) return '';
    if (trimmed.startsWith('data:image/')) {
      return /^data:image\/(png|jpeg|jpg|webp|gif|bmp);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)
        ? trimmed
        : '';
    }
    if (!/^https:\/\/[a-z0-9.-]+\.(scdn\.co|spotifycdn\.com)\/[^\s"'<>\\\x00-\x1f\x7f]+$/i.test(trimmed)) {
      return '';
    }
    try {
      const parsed = new URL(trimmed);
      if (
        parsed.protocol === 'https:' &&
        !parsed.username &&
        !parsed.password &&
        /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+(scdn\.co|spotifycdn\.com)$/i.test(parsed.hostname)
      ) {
        return trimmed;
      }
    } catch {
      return '';
    }
    return '';
  }

  function loadSavedPlaylists() {
    try {
      const raw = localStorage.getItem(SAVED_PLAYLISTS_KEY);
      if (!raw) {
        state.savedPlaylists = [];
        return;
      }
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) {
        state.savedPlaylists = [];
        return;
      }
      const seen = new Set();
      const list = [];
      for (const item of parsed) {
        if (!item || typeof item !== 'object') continue;
        const uri = String(item.uri || '').trim();
        if (!isValidSpotifyUri(uri) || seen.has(uri)) continue;
        seen.add(uri);
        list.push({
          uri,
          title: String(item.title || '').trim() || 'Spotify Item',
          meta: String(item.meta || '').trim() || 'Spotify · Saved',
          thumb: sanitizeCoverImgUrl(item.thumb),
        });
      }
      state.savedPlaylists = list;
    } catch {
      state.savedPlaylists = [];
    }
  }

  function saveSavedPlaylists() {
    try {
      localStorage.setItem(SAVED_PLAYLISTS_KEY, JSON.stringify(state.savedPlaylists));
    } catch {
      /* ignore storage errors */
    }
  }

  function hasFocusedNativeInput() {
    const active = document.activeElement;
    if (!active) return false;
    return (
      active.id === 'spVolSlider' ||
      active.id === 'spClientIdInput' ||
      active.id === 'spAddLinkInput'
    );
  }

  function stopNativePollTimer() {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  }

  function ensureNativePolling() {
    if (!state.isTimerViewActive || document.hidden || isConnected() || state.demoMode || !canUseNativeBridge()) return;
    if (!pollTimer) {
      pollTimer = setInterval(() => pollNativeMedia(false), NATIVE_POLL_MS);
    }
  }

  function clearLaunchTimers() {
    if (launchTimer1) {
      clearTimeout(launchTimer1);
      launchTimer1 = null;
    }
    if (launchTimer2) {
      clearTimeout(launchTimer2);
      launchTimer2 = null;
    }
  }

  function fmtTimeMs(ms) {
    const s = Math.max(0, Math.floor(ms / 1000));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }

  function randomString(len) {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~';
    const bytes = new Uint8Array(len);
    window.crypto.getRandomValues(bytes);
    let out = '';
    for (let i = 0; i < len; i += 1) {
      out += chars[bytes[i] % chars.length];
    }
    return out;
  }

  function base64UrlEncode(buffer) {
    const bytes = new Uint8Array(buffer);
    let bin = '';
    for (let i = 0; i < bytes.byteLength; i += 1) {
      bin += String.fromCharCode(bytes[i]);
    }
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  async function startLogin(rawClientId) {
    const cid = String(rawClientId || '').trim();
    if (!cid) {
      state.setupError = 'Paste your Spotify Client ID first.';
      state.setupExpanded = true;
      state.showApiSetup = true;
      render(true);
      toast('Enter a Spotify Client ID');
      return;
    }

    auth.clientId = cid;
    saveAuth();

    if (window.location.origin !== LOCAL_ORIGIN || !window.crypto || !window.crypto.subtle) {
      state.setupError = 'Open Abyssal via Start-Abyssal-Local.bat (http://127.0.0.1:4173/#timer) to sign in with Spotify PKCE.';
      state.setupExpanded = true;
      state.showApiSetup = true;
      render(true);
      toast('Launch via http://127.0.0.1:4173/#timer');
      return;
    }

    state.setupError = '';
    const verifier = randomString(64);
    const oauthState = randomString(24);
    const digest = await window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
    const challenge = base64UrlEncode(digest);

    sessionStorage.setItem(PKCE_KEY, JSON.stringify({ verifier, state: oauthState }));

    const params = new URLSearchParams({
      response_type: 'code',
      client_id: cid,
      scope: SCOPES,
      redirect_uri: REDIRECT_URI,
      state: oauthState,
      code_challenge_method: 'S256',
      code_challenge: challenge,
    });
    window.location.assign(`https://accounts.spotify.com/authorize?${params.toString()}`);
  }

  function refreshAccessToken() {
    if (refreshPromise) return refreshPromise;
    refreshPromise = (async () => {
      if (!auth.refreshToken || !auth.clientId) {
        clearTokens();
        render(true);
        return false;
      }

      try {
        const body = new URLSearchParams({
          grant_type: 'refresh_token',
          refresh_token: auth.refreshToken,
          client_id: auth.clientId,
        });
        const res = await fetch('https://accounts.spotify.com/api/token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body,
        });

        if (!res.ok) {
          if (res.status === 400 || res.status === 401) {
            clearTokens();
            state.setupExpanded = true;
            state.showApiSetup = true;
            state.setupError = 'Spotify session expired. Sign in again to reconnect.';
            render(true);
            if (canUseNativeBridge() && state.isTimerViewActive) startPolling(false);
            toast('Spotify session expired');
          }
          return false;
        }

        const data = await res.json();
        auth.accessToken = data.access_token || '';
        if (data.refresh_token) auth.refreshToken = data.refresh_token;
        auth.expiresAt = Date.now() + ((Number(data.expires_in) || 3600) * 1000);
        saveAuth();
        return Boolean(auth.accessToken);
      } catch {
        return false;
      }
    })().finally(() => {
      refreshPromise = null;
    });
    return refreshPromise;
  }

  async function ensureToken() {
    if (!auth.accessToken) return false;
    if (Date.now() < auth.expiresAt - 60_000) return true;
    return refreshAccessToken();
  }

  async function handleCallback() {
    const urlParams = new URLSearchParams(window.location.search);
    const hashQuery = window.location.hash.includes('?')
      ? new URLSearchParams(window.location.hash.split('?')[1])
      : new URLSearchParams('');
    const wantsDemo = urlParams.get('demo') === '1' || hashQuery.get('demo') === '1';
    const error = urlParams.get('error');
    const code = urlParams.get('code');
    const returnedState = urlParams.get('state');

    if (error) {
      history.replaceState(null, '', '/#timer');
      toast('Spotify sign-in cancelled');
      return;
    }

    if (code && returnedState) {
      let stored = null;
      try {
        stored = JSON.parse(sessionStorage.getItem(PKCE_KEY) || 'null');
      } catch {
        stored = null;
      }
      sessionStorage.removeItem(PKCE_KEY);

      if (!stored || stored.state !== returnedState || !auth.clientId) {
        history.replaceState(null, '', '/#timer');
        state.setupError = 'Sign-in verification failed. Please try connecting again.';
        state.showApiSetup = true;
        toast('Spotify verification failed');
        return;
      }

      try {
        const body = new URLSearchParams({
          grant_type: 'authorization_code',
          code,
          redirect_uri: REDIRECT_URI,
          client_id: auth.clientId,
          code_verifier: stored.verifier,
        });
        const res = await fetch('https://accounts.spotify.com/api/token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body,
        });
        history.replaceState(null, '', '/#timer');

        if (!res.ok) {
          state.setupError = 'Spotify rejected the token exchange. Double-check your Client ID and Redirect URI.';
          state.showApiSetup = true;
          toast('Spotify login failed');
          return;
        }

        const data = await res.json();
        auth.accessToken = data.access_token || '';
        auth.refreshToken = data.refresh_token || '';
        auth.expiresAt = Date.now() + ((Number(data.expires_in) || 3600) * 1000);
        state.demoMode = false;
        state.showApiSetup = false;
        state.setupError = '';
        saveAuth();
        toast('Spotify connected');
        if (window.AppRouter && document.body.dataset.view !== 'timer') {
          window.AppRouter.switchView('timer', false);
        }
        await pollPlayback(true);
        fetchPlaylists();
      } catch {
        history.replaceState(null, '', '/#timer');
        state.setupError = 'Network error while finishing Spotify sign-in.';
        state.showApiSetup = true;
        toast('Spotify connection error');
      }
      return;
    }

    if (wantsDemo && !isConnected()) {
      state.demoMode = true;
      state.drawerOpen = true;
    }
  }

  async function spFetch(endpoint, options = {}, retried = false) {
    if (Date.now() < state.backoffUntil) return { ok: false, status: 429, data: null };
    const ready = await ensureToken();
    if (!ready) return { ok: false, status: 401, data: null };

    const headers = Object.assign({}, options.headers || {}, {
      Authorization: `Bearer ${auth.accessToken}`,
    });
    if (options.body && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json';
    }

    try {
      const res = await fetch(`https://api.spotify.com${endpoint}`, {
        method: options.method || 'GET',
        headers,
        body: options.body,
      });

      if (res.status === 204) return { ok: true, status: 204, data: null };

      if (res.status === 401 && !retried) {
        const refreshed = await refreshAccessToken();
        if (refreshed) return spFetch(endpoint, options, true);
        return { ok: false, status: 401, data: null };
      }

      if (res.status === 429) {
        const waitSec = Number(res.headers.get('Retry-After')) || 4;
        state.backoffUntil = Date.now() + (waitSec * 1000);
        return { ok: false, status: 429, data: null };
      }

      if (res.status === 404) {
        if (endpoint.startsWith('/v1/me/player/') && Date.now() - lastDeviceToastAt > 3500) {
          lastDeviceToastAt = Date.now();
          toast('Open Spotify on your laptop or phone first');
        }
        return { ok: false, status: 404, data: null };
      }

      if (res.status === 403) {
        if (endpoint.startsWith('/v1/me/player/') && Date.now() - lastPremiumToastAt > 4000) {
          lastPremiumToastAt = Date.now();
          toast('Spotify Premium required for playback control');
        }
        return { ok: false, status: 403, data: null };
      }

      const text = await res.text();
      let data = null;
      if (text) {
        try {
          data = JSON.parse(text);
        } catch {
          data = null;
        }
      }

      if (!res.ok) {
        const reason = data && data.error && data.error.reason;
        if (reason === 'NO_ACTIVE_DEVICE' && Date.now() - lastDeviceToastAt > 3500) {
          lastDeviceToastAt = Date.now();
          toast('Open Spotify on your laptop or phone first');
        }
        return { ok: false, status: res.status, data };
      }

      return { ok: true, status: res.status, data };
    } catch {
      return { ok: false, status: 0, data: null };
    }
  }

  function applyPlaybackData(data) {
    if (!data || !data.item) {
      state.hasActivePlayback = false;
      state.isPlaying = false;
      state.trackId = '';
      render(false);
      return;
    }

    const item = data.item;
    const images = (item.album && Array.isArray(item.album.images)) ? item.album.images : [];
    const chosenImg = images[1] || images[0] || null;
    const artists = Array.isArray(item.artists) ? item.artists.map((a) => a.name).join(', ') : '';
    const albumName = item.album && item.album.name ? item.album.name : '';

    state.hasActivePlayback = true;
    state.trackId = item.id || item.uri || '';
    state.title = item.name || 'Unknown Track';
    state.artist = albumName ? `${artists} · ${albumName}` : (artists || 'Spotify');
    state.artUrl = chosenImg && chosenImg.url ? sanitizeCoverImgUrl(chosenImg.url) : '';
    state.deviceName = (data.device && data.device.name) ? data.device.name : 'Spotify Connect';
    state.isPlaying = Boolean(data.is_playing);
    state.progressMs = Number(data.progress_ms) || 0;
    state.durationMs = Number(item.duration_ms) || 0;
    state.shuffle = Boolean(data.shuffle_state);
    state.activeContextUri = (data.context && data.context.uri) ? data.context.uri : '';

    if (data.device && typeof data.device.volume_percent === 'number') {
      const volSlider = document.getElementById('spVolSlider');
      if (!volSlider || document.activeElement !== volSlider) {
        state.volume = data.device.volume_percent;
        if (state.volume > 0) state.lastVolume = state.volume;
        if (volSlider) {
          volSlider.value = String(state.volume);
          volSlider.style.setProperty('--vol', `${state.volume}%`);
        }
      }
    }

    render(false);
  }

  async function pollPlayback(forceRender) {
    if (!isConnected() || state.demoMode) return;
    if (!state.isTimerViewActive || document.hidden) return;
    const volSlider = document.getElementById('spVolSlider');
    if (volSlider && document.activeElement === volSlider) return;

    const res = await spFetch('/v1/me/player');
    if (res.status === 204) {
      state.hasActivePlayback = false;
      state.isPlaying = false;
      render(Boolean(forceRender));
      return;
    }
    if (res.ok) {
      applyPlaybackData(res.data);
      if (forceRender) render(true);
    }
  }

  function applyNativeState(data, forceRender) {
    if (!data || typeof data !== 'object' || data.ok === false) return;
    state.nativeChecked = true;
    state.nativeOffline = false;
    state.nativeAvailable = Boolean(data.available);
    state.nativeSpotifyRunning = Boolean(data.spotifyRunning);
    state.nativeHasSession = Boolean(data.available && data.hasSession);
    state.nativeAppLabel = typeof data.appLabel === 'string' ? data.appLabel.trim() : '';
    state.nativeIsSpotify = Boolean(data.isSpotify);
    state.nativeCanSeek = Boolean(data.canSeek);
    state.nativeCanShuffle = Boolean(data.canShuffle);

    const volSlider = document.getElementById('spVolSlider');
    const volFocused = Boolean(volSlider && document.activeElement === volSlider);
    const inputFocused = hasFocusedNativeInput();

    if (!volFocused) {
      state.nativeMuted = Boolean(data.muted);
      if (
        typeof data.volume === 'number' &&
        Number.isFinite(data.volume) &&
        data.volume >= 0 &&
        data.volume <= 100
      ) {
        state.volume = Math.round(data.volume);
        if (state.volume > 0) state.lastVolume = state.volume;
      }
      if (volSlider) {
        const displayVol = state.nativeMuted ? 0 : state.volume;
        volSlider.value = String(displayVol);
        volSlider.style.setProperty('--vol', `${displayVol}%`);
      }
    }

    if (state.nativeHasSession) {
      const title = (typeof data.title === 'string' && data.title.trim()) || 'Unknown Track';
      const rawArtist = (typeof data.artist === 'string' && data.artist.trim()) || '';
      const rawAlbum = (typeof data.album === 'string' && data.album.trim()) || '';
      const artistLine = rawAlbum
        ? (rawArtist ? `${rawArtist} · ${rawAlbum}` : rawAlbum)
        : (rawArtist || (state.nativeIsSpotify ? 'Spotify' : (state.nativeAppLabel || 'Windows Media')));
      const safeArt = sanitizeCoverImgUrl(data.artDataUrl);

      state.title = title;
      state.artist = artistLine;
      state.artUrl = safeArt;
      state.trackId = `${state.nativeAppLabel}|${title}|${artistLine}|${safeArt.length}:${safeArt.slice(-16)}`;
      state.isPlaying = Boolean(data.isPlaying);
      state.progressMs = Math.max(0, Number(data.progressMs) || 0);
      state.durationMs = Math.max(0, Number(data.durationMs) || 0);
      state.shuffle = Boolean(data.shuffle);
    } else {
      state.isPlaying = false;
      state.trackId = '';
      state.artUrl = '';
      state.progressMs = 0;
      state.durationMs = 0;
      state.shuffle = false;
    }

    if (inputFocused && !forceRender) {
      updateProgressDom();
      return;
    }
    render(Boolean(forceRender));
  }

  async function pollNativeMedia(forceRender) {
    if (!canUseNativeBridge() || isConnected() || state.demoMode) return;
    if (!state.isTimerViewActive || document.hidden) return;

    const seq = ++nativeReqSeq;
    try {
      const res = await fetch(`${BRIDGE_BASE}/api/media/state`, { cache: 'no-store' });
      if (!res.ok) {
        if (seq < nativeAppliedSeq || !canUseNativeBridge() || isConnected() || state.demoMode) return;
        nativeAppliedSeq = seq;
        if (res.status === 404) {
          state.nativeChecked = true;
          state.nativeOffline = false;
          state.nativeAvailable = false;
          stopNativePollTimer();
          if (hasFocusedNativeInput() && !forceRender) return;
          render(Boolean(forceRender));
        } else if (!state.nativeAvailable) {
          state.nativeChecked = true;
          state.nativeAvailable = false;
          if (hasFocusedNativeInput() && !forceRender) return;
          render(Boolean(forceRender));
        }
        return;
      }
      const data = await res.json();
      if (seq < nativeAppliedSeq || !canUseNativeBridge() || isConnected() || state.demoMode) return;
      nativeAppliedSeq = seq;
      state.nativeOffline = false;
      applyNativeState(data, forceRender);
    } catch {
      if (seq < nativeAppliedSeq || !canUseNativeBridge() || isConnected() || state.demoMode) return;
      nativeAppliedSeq = seq;
      state.nativeChecked = true;
      state.nativeOffline = true;
      state.nativeAvailable = false;
      state.nativeHasSession = false;
      state.isPlaying = false;
      stopNativePollTimer();
      if (hasFocusedNativeInput() && !forceRender) return;
      render(Boolean(forceRender));
    }
  }

  async function sendNativeControl(payload, options = {}) {
    if (!canUseNativeBridge() || isConnected() || state.demoMode) return null;
    const forceRender = options.forceRender !== false;
    const seq = ++nativeReqSeq;
    try {
      const res = await fetch(`${BRIDGE_BASE}/api/media/control`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) return null;
      const data = await res.json();
      if (seq < nativeAppliedSeq || !canUseNativeBridge() || isConnected() || state.demoMode) return null;
      nativeAppliedSeq = seq;
      state.nativeOffline = false;
      applyNativeState(data, forceRender);
      ensureNativePolling();
      return data;
    } catch {
      if (seq < nativeAppliedSeq || !canUseNativeBridge() || isConnected() || state.demoMode) return null;
      nativeAppliedSeq = seq;
      state.nativeChecked = true;
      state.nativeOffline = true;
      state.nativeAvailable = false;
      state.nativeHasSession = false;
      state.isPlaying = false;
      stopNativePollTimer();
      if (hasFocusedNativeInput() && !forceRender) return null;
      render(forceRender);
      return null;
    }
  }

  async function launchNativeSpotify() {
    if (!canUseNativeBridge()) return;
    toast('Connecting Spotify...');
    clearLaunchTimers();
    let data = null;
    let offline = false;
    try {
      const res = await fetch(`${BRIDGE_BASE}/api/media/launch`, { method: 'POST' });
      if (res.ok) {
        data = await res.json();
      } else if (res.status === 404) {
        state.nativeChecked = true;
        state.nativeOffline = false;
        state.nativeAvailable = false;
        stopNativePollTimer();
        render(true);
        toast('Local media bridge endpoint unavailable');
        return;
      }
    } catch {
      offline = true;
    }
    if (offline) {
      state.nativeChecked = true;
      state.nativeOffline = true;
      state.nativeAvailable = false;
      state.nativeHasSession = false;
      state.isPlaying = false;
      stopNativePollTimer();
      render(true);
      toast('Local bridge offline — run Start-Abyssal-Local.bat');
      return;
    }
    state.nativeOffline = false;
    if (data && data.ok !== false && data.available && !isConnected() && !state.demoMode) {
      nativeAppliedSeq = ++nativeReqSeq;
      applyNativeState(data, true);
    }
    ensureNativePolling();
    toast(data?.hasSession ? 'Spotify connected' : 'Connecting Spotify...');
    launchTimer1 = setTimeout(() => {
      launchTimer1 = null;
      pollNativeMedia(false);
    }, 1500);
    launchTimer2 = setTimeout(() => {
      launchTimer2 = null;
      pollNativeMedia(false);
    }, 3500);
  }

  async function handleAddLinkSubmit(rawInput) {
    const raw = String(rawInput || '').trim();
    state.addLinkDraft = raw;
    if (!raw) {
      state.addLinkError = 'Paste a Spotify playlist, album, or track link first.';
      render(true);
      return;
    }
    if (state.addingLink) return;

    state.addingLink = true;
    state.addLinkError = '';
    render(true);

    try {
      const res = await fetch(`${BRIDGE_BASE}/api/media/oembed?url=${encodeURIComponent(raw)}`, {
        cache: 'no-store',
      });
      let data = null;
      try {
        data = await res.json();
      } catch {
        data = null;
      }
      if (!res.ok || !data || !data.ok || !isValidSpotifyUri(data.uri)) {
        state.addingLink = false;
        state.addLinkError = (data && data.error)
          ? String(data.error)
          : 'Enter a valid Spotify playlist, album, track, or episode link.';
        render(true);
        return;
      }

      const uri = String(data.uri).trim();
      const title = String(data.title || '').trim() || 'Spotify Item';
      const meta = formatSpotifyMeta(data.type);
      const thumb = sanitizeCoverImgUrl(data.thumbnailUrl);

      state.savedPlaylists = [
        { uri, title, meta, thumb },
        ...state.savedPlaylists.filter((item) => item.uri !== uri),
      ];
      saveSavedPlaylists();

      state.addingLink = false;
      state.addLinkError = '';
      state.addLinkDraft = '';
      render(true);

      const ctrlRes = await sendNativeControl({ action: 'play_uri', uri });
      if (ctrlRes && ctrlRes.ok !== false) {
        toast(`Playing ${title}`);
      } else {
        toast(state.nativeOffline ? 'Saved — start local bridge to play' : `Saved ${title} (could not start playback)`);
      }
    } catch {
      state.addingLink = false;
      state.addLinkError = 'Local bridge offline — start Abyssal local server to add links.';
      state.nativeChecked = true;
      state.nativeOffline = true;
      state.nativeAvailable = false;
      state.nativeHasSession = false;
      state.isPlaying = false;
      stopNativePollTimer();
      render(true);
    }
  }

  async function fetchPlaylists() {
    if (!isConnected() || state.demoMode || state.loadingPlaylists) return;
    state.loadingPlaylists = true;
    if (state.drawerOpen) render(true);

    const res = await spFetch('/v1/me/playlists?limit=25');
    state.loadingPlaylists = false;
    if (res.ok && res.data && Array.isArray(res.data.items)) {
      state.playlists = res.data.items
        .filter((p) => p && p.uri && p.name)
        .map((p) => {
          const imgs = Array.isArray(p.images) ? p.images : [];
          const trackCount = (p.items && typeof p.items.total === 'number')
            ? p.items.total
            : ((p.tracks && typeof p.tracks.total === 'number') ? p.tracks.total : 0);
          const owner = (p.owner && p.owner.display_name) ? p.owner.display_name : 'Playlist';
          return {
            id: p.id || p.uri,
            uri: p.uri,
            name: p.name,
            meta: `${trackCount} track${trackCount === 1 ? '' : 's'} · ${owner}`,
            img: imgs[0] && imgs[0].url ? sanitizeCoverImgUrl(imgs[0].url) : '',
          };
        });
      state.playlistsLoaded = true;
    }
    render(true);
  }

  function buildRenderSig() {
    if (state.demoMode) {
      return `demo|${state.demoIdx}|${state.demoPlaying}|${state.demoShuffle}|${state.drawerOpen}|${state.nativeAvailable}|${state.volume === 0}`;
    }
    if (!isConnected()) {
      if (showNativeCard()) {
        const savedSig = state.savedPlaylists.map((p) => p.uri).join(',');
        const drawerSig = `${state.nativeDrawerOpen}|${savedSig}|${state.addingLink}|${state.addLinkError}|${state.showApiSetup}|${state.setupError}|${auth.clientId}`;
        if (state.nativeAvailable && state.nativeHasSession) {
          const isMuted = state.nativeMuted || state.volume === 0;
          return `native-live|${state.trackId}|${state.title}|${state.isPlaying}|${state.nativeIsSpotify}|${state.nativeSpotifyRunning}|${state.nativeHasSession}|${state.nativeAppLabel}|${state.shuffle}|${state.nativeCanSeek}|${state.nativeCanShuffle}|${state.durationMs > 0}|${state.nativeMuted}|${isMuted}|${drawerSig}`;
        }
        return `native-idle|${state.nativeChecked}|${state.nativeAvailable}|${state.nativeOffline}|${state.nativeSpotifyRunning}|${state.nativeHasSession}|${state.nativeIsSpotify}|${state.nativeAppLabel}|${state.nativeCanSeek}|${state.nativeCanShuffle}|${state.nativeMuted}|${state.title}|${state.isPlaying}|${drawerSig}`;
      }
      return `setup|${state.setupExpanded}|${state.setupError}|${auth.clientId}`;
    }
    if (!state.hasActivePlayback) {
      return `idle|${state.drawerOpen}|${state.loadingPlaylists}|${state.playlists.length}`;
    }
    return `live|${state.trackId}|${state.isPlaying}|${state.deviceName}|${state.shuffle}|${state.drawerOpen}|${state.loadingPlaylists}|${state.playlists.length}|${state.activeContextUri}|${state.volume === 0}`;
  }

  function buildApiSetupFormHtml() {
    return `
      <form class="sp-setup-form" id="spSetupForm">
        <div class="sp-setup-hint">
          One-time local setup: create a free Personal app in Spotify’s Developer Dashboard, set redirect URI to <code>${REDIRECT_URI}</code>, and paste your Client ID below.
          ${isLocalServer() ? '' : `<br/>Launch via <code>Start-Abyssal-Local.bat</code> so sign-in opens at <code>${LOCAL_ORIGIN}/#timer</code>.`}
          ${state.setupError ? `<br/><span class="sp-setup-error">${escHtml(state.setupError)}</span>` : ''}
        </div>
        <div class="sp-setup-row">
          <input type="text" class="sp-setup-input" id="spClientIdInput" value="${escHtml(auth.clientId)}" placeholder="Paste Spotify Client ID..." autocomplete="off" spellcheck="false" />
          <button type="submit" class="sp-connect-btn">Save &amp; Log In</button>
        </div>
      </form>
    `;
  }

  function updateProgressDom() {
    const el = document.getElementById('spElapsed');
    const scrub = document.getElementById('spScrub');
    const fill = document.getElementById('spScrubFill');
    const totalEl = document.getElementById('spDuration');
    if (state.demoMode) {
      const track = DEMO_PLAYLISTS[state.demoIdx];
      const pct = Math.min(100, Math.max(0, (state.demoElapsed / track.duration) * 100));
      if (el) el.textContent = fmtTimeMs(state.demoElapsed * 1000);
      if (totalEl) totalEl.textContent = fmtTimeMs(track.duration * 1000);
      if (fill) fill.style.width = `${pct.toFixed(2)}%`;
      if (scrub) scrub.setAttribute('aria-valuenow', String(Math.round(pct)));
      return;
    }
    const pct = state.durationMs > 0
      ? Math.min(100, Math.max(0, (state.progressMs / state.durationMs) * 100))
      : 0;
    if (el) el.textContent = fmtTimeMs(state.progressMs);
    if (totalEl) totalEl.textContent = fmtTimeMs(state.durationMs);
    if (fill) fill.style.width = `${pct.toFixed(2)}%`;
    if (scrub) scrub.setAttribute('aria-valuenow', String(Math.round(pct)));
  }

  function buildDrawerHtml(isDemo) {
    if (isDemo) {
      return `
        <div class="sp-playlist-drawer">
          <div class="sp-drawer-head">
            <span>Your Playlists</span>
            <span>${DEMO_PLAYLISTS.length} focus mixes</span>
          </div>
          <div class="sp-playlist-list">
            ${DEMO_PLAYLISTS.map((pl, idx) => `
              <button type="button" class="sp-pl-item ${idx === state.demoIdx ? 'is-active' : ''}" data-sp-playlist="${idx}">
                <span class="sp-pl-thumb">${pl.art}</span>
                <span class="sp-pl-info">
                  <span class="sp-pl-name">${escHtml(pl.name)}</span>
                  <span class="sp-pl-count">${escHtml(pl.meta)}</span>
                </span>
                <span class="sp-pl-play">${idx === state.demoIdx && state.demoPlaying ? 'Playing' : 'Play'}</span>
              </button>
            `).join('')}
          </div>
        </div>
      `;
    }

    if (state.loadingPlaylists && state.playlists.length === 0) {
      return `
        <div class="sp-playlist-drawer">
          <div class="sp-drawer-head">
            <span>Your Playlists</span>
            <span>Loading...</span>
          </div>
          <div class="sp-empty-note">Fetching your Spotify playlists...</div>
        </div>
      `;
    }

    if (state.playlists.length === 0) {
      return `
        <div class="sp-playlist-drawer">
          <div class="sp-drawer-head">
            <span>Your Playlists</span>
            <span>0 found</span>
          </div>
          <div class="sp-empty-note">No playlists found yet in this Spotify account.</div>
        </div>
      `;
    }

    return `
      <div class="sp-playlist-drawer">
        <div class="sp-drawer-head">
          <span>Your Playlists</span>
          <span>${state.playlists.length} playlist${state.playlists.length === 1 ? '' : 's'}</span>
        </div>
        <div class="sp-playlist-list">
          ${state.playlists.map((pl) => {
            const active = state.activeContextUri === pl.uri;
            const thumb = pl.img
              ? `<img src="${escHtml(pl.img)}" alt="" loading="lazy" />`
              : FALLBACK_ART;
            return `
              <button type="button" class="sp-pl-item ${active ? 'is-active' : ''}" data-sp-uri="${escHtml(pl.uri)}">
                <span class="sp-pl-thumb">${thumb}</span>
                <span class="sp-pl-info">
                  <span class="sp-pl-name">${escHtml(pl.name)}</span>
                  <span class="sp-pl-count">${escHtml(pl.meta)}</span>
                </span>
                <span class="sp-pl-play">${active && state.isPlaying ? 'Playing' : 'Play'}</span>
              </button>
            `;
          }).join('')}
        </div>
      </div>
    `;
  }

  function buildNativeDrawerHtml() {
    const savedUris = new Set(state.savedPlaylists.map((item) => item.uri));
    const curatedItems = CURATED_PLAYLISTS.filter((item) => !savedUris.has(item.uri));
    const totalCount = state.savedPlaylists.length + curatedItems.length;

    const savedRowsHtml = state.savedPlaylists.map((item) => {
      const safeThumb = sanitizeCoverImgUrl(item.thumb);
      const thumbHtml = safeThumb
        ? `<img src="${escHtml(safeThumb)}" alt="" loading="lazy" />`
        : FALLBACK_ART;
      return `
        <div class="sp-pl-row">
          <button type="button" class="sp-pl-item" data-sp-native-uri="${escHtml(item.uri)}" data-sp-native-title="${escHtml(item.title)}">
            <span class="sp-pl-thumb">${thumbHtml}</span>
            <span class="sp-pl-info">
              <span class="sp-pl-name">${escHtml(item.title)}</span>
              <span class="sp-pl-count">${escHtml(item.meta)}</span>
            </span>
            <span class="sp-pl-play">Play</span>
          </button>
          <button type="button" class="sp-pl-del" data-sp-remove-uri="${escHtml(item.uri)}" aria-label="Remove saved item" title="Remove">&times;</button>
        </div>
      `;
    }).join('');

    const curatedRowsHtml = curatedItems.map((pl) => `
      <button type="button" class="sp-pl-item" data-sp-native-uri="${escHtml(pl.uri)}" data-sp-native-title="${escHtml(pl.title)}">
        <span class="sp-pl-thumb">${FALLBACK_ART}</span>
        <span class="sp-pl-info">
          <span class="sp-pl-name">${escHtml(pl.title)}</span>
          <span class="sp-pl-count">${escHtml(pl.meta)}</span>
        </span>
        <span class="sp-pl-play">Play</span>
      </button>
    `).join('');

    return `
      <div class="sp-playlist-drawer">
        <form class="sp-add-link-form" id="spAddLinkForm">
          <input type="text" class="sp-add-input" id="spAddLinkInput" value="${escHtml(state.addLinkDraft)}" placeholder="Paste Spotify playlist, album, or track link..." autocomplete="off" spellcheck="false" />
          <button type="submit" class="sp-add-btn"${state.addingLink ? ' disabled' : ''}>${state.addingLink ? 'Adding...' : 'Add &amp; Play'}</button>
        </form>
        ${state.addLinkError ? `<div class="sp-setup-error">${escHtml(state.addLinkError)}</div>` : ''}
        <div class="sp-drawer-head">
          <span>Focus Playlists</span>
          <span>${totalCount} item${totalCount === 1 ? '' : 's'}</span>
        </div>
        <div class="sp-playlist-list">
          ${savedRowsHtml}
          ${curatedRowsHtml}
        </div>
        <div class="sp-drawer-footer">
          <button type="button" class="sp-link-btn" data-sp-action="toggle-api-setup">Optional: Spotify Web API login</button>
        </div>
      </div>
    `;
  }

  function render(force) {
    const sig = buildRenderSig();
    if (!force && sig === state.lastRenderSig) {
      updateProgressDom();
      return;
    }
    state.lastRenderSig = sig;

    const musicIcon = `<svg width="17" height="17" viewBox="0 0 24 24" fill="none"><path d="M9 18V5l12-2v13" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><circle cx="6" cy="18" r="3" stroke="currentColor" stroke-width="1.8"/><circle cx="18" cy="16" r="3" stroke="currentColor" stroke-width="1.8"/></svg>`;
    const disconnectIcon = `<svg viewBox="0 0 24 24" fill="none"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

    if (!isConnected() && !state.demoMode) {
      if (showNativeCard()) {
        if (state.nativeAvailable && state.nativeHasSession) {
          const sourceLabel = state.nativeIsSpotify
            ? 'Spotify · Connected automatically'
            : `${state.nativeAppLabel || 'Media'} · Windows Native`;
          const artHtml = state.artUrl
            ? `<img src="${escHtml(state.artUrl)}" alt="" />`
            : FALLBACK_ART;
          const playing = state.isPlaying;
          const shuffle = state.shuffle;
          const canSeek = state.nativeCanSeek && state.durationMs > 0;
          const canShuffle = state.nativeCanShuffle;
          const pct = state.durationMs > 0
            ? Math.min(100, Math.max(0, (state.progressMs / state.durationMs) * 100))
            : 0;
          const isMuted = state.nativeMuted || state.volume === 0;
          const displayVol = state.nativeMuted ? 0 : state.volume;

          cardEl.classList.toggle('is-playing', playing);
          cardEl.innerHTML = `
            <div class="sp-track-row">
              <div class="sp-cover">${artHtml}</div>
              <div class="sp-meta">
                <div class="sp-title-line">
                  <span class="sp-title">${escHtml(state.title)}</span>
                  <span class="sp-eq" aria-hidden="true"><i></i><i></i><i></i></span>
                </div>
                <div class="sp-artist">${escHtml(state.artist)}</div>
                <div class="sp-device">
                  <span class="sp-device-dot" aria-hidden="true"></span>
                  <span>${escHtml(sourceLabel)}</span>
                </div>
              </div>
              <div class="sp-header-actions">
                ${(!state.nativeIsSpotify && !state.nativeSpotifyRunning)
                  ? `<button type="button" class="sp-ghost-btn" data-sp-action="launch-spotify" data-tip="Launch Spotify desktop app">Open Spotify</button>`
                  : ''}
                <button type="button" class="sp-playlist-toggle ${state.nativeDrawerOpen ? 'is-open' : ''}" data-sp-action="drawer" data-tip="${state.nativeDrawerOpen ? 'Hide playlists' : 'Show playlists'}">
                  <span>Playlists</span>
                  <span class="sp-chevron">▾</span>
                </button>
              </div>
            </div>

            <div class="sp-progress-row">
              <span class="sp-time" id="spElapsed">${fmtTimeMs(state.progressMs)}</span>
              <div class="sp-scrub ${canSeek ? '' : 'is-disabled'}" id="spScrub" data-tip="${canSeek ? 'Click to seek' : 'Seeking unavailable'}" role="slider" tabindex="${canSeek ? '0' : '-1'}" aria-label="Seek track" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(pct)}"${canSeek ? '' : ' aria-disabled="true"'}>
                <div class="sp-scrub-rail">
                  <div class="sp-scrub-fill" id="spScrubFill" style="width:${pct.toFixed(2)}%">
                    <span class="sp-scrub-thumb"></span>
                  </div>
                </div>
              </div>
              <span class="sp-time sp-time--right" id="spDuration">${fmtTimeMs(state.durationMs)}</span>
            </div>

            <div class="sp-controls-row">
              <div class="sp-left-ctrl">
                <button type="button" class="sp-icon-btn ${shuffle ? 'is-active' : ''}" data-sp-action="shuffle" data-tip="${shuffle ? 'Shuffle on' : 'Shuffle'}" aria-label="Shuffle"${canShuffle ? '' : ' disabled'}>
                  <svg viewBox="0 0 24 24" fill="none"><path d="M16 3h5v5M4 20L21 3M21 16v5h-5M15 15l6 6M4 4l5 5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
                </button>
              </div>

              <div class="sp-center-ctrl">
                <button type="button" class="sp-icon-btn" data-sp-action="prev" data-tip="Previous" aria-label="Previous track">
                  <svg viewBox="0 0 24 24" fill="none"><path d="M19 20L9 12l10-8v16zM5 19V5" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>
                </button>
                <button type="button" class="sp-play-btn" data-sp-action="play" data-tip="${playing ? 'Pause' : 'Play'}" aria-label="${playing ? 'Pause' : 'Play'}">
                  ${playing
                    ? '<svg viewBox="0 0 24 24" fill="none"><rect x="6" y="5" width="4" height="14" rx="1.2" fill="currentColor"/><rect x="14" y="5" width="4" height="14" rx="1.2" fill="currentColor"/></svg>'
                    : '<svg viewBox="0 0 24 24" fill="none"><path d="M7 5l12 7-12 7V5z" fill="currentColor"/></svg>'}
                </button>
                <button type="button" class="sp-icon-btn" data-sp-action="next" data-tip="Next" aria-label="Next track">
                  <svg viewBox="0 0 24 24" fill="none"><path d="M5 4l10 8-10 8V4zM19 5v14" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>
                </button>
              </div>

              <div class="sp-right-ctrl">
                <button type="button" class="sp-icon-btn" data-sp-action="mute" data-tip="${isMuted ? 'Unmute' : 'Mute'}" aria-label="Toggle mute">
                  ${isMuted
                    ? '<svg viewBox="0 0 24 24" fill="none"><path d="M11 5L6 9H2v6h4l5 4V5zM23 9l-6 6M17 9l6 6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>'
                    : '<svg viewBox="0 0 24 24" fill="none"><path d="M11 5L6 9H2v6h4l5 4V5zM15.5 8.5a5 5 0 0 1 0 7M18.8 5.5a9 9 0 0 1 0 13" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>'}
                </button>
                <input type="range" min="0" max="100" value="${displayVol}" class="sp-vol-slider" id="spVolSlider" style="--vol:${displayVol}%" aria-label="Volume" />
              </div>
            </div>

            ${state.nativeDrawerOpen ? buildNativeDrawerHtml() : ''}
            ${state.showApiSetup ? buildApiSetupFormHtml() : ''}
          `;
          return;
        }

        const idleTitle = state.nativeOffline
          ? 'Spotify · Local bridge offline'
          : (state.nativeSpotifyRunning
            ? 'Spotify connected · Nothing playing'
            : 'Spotify · Automatic bridge ready');
        const idleSub = state.nativeOffline
          ? 'Start Abyssal local bridge or click Connect to retry'
          : (state.nativeSpotifyRunning
            ? 'Press Play on Spotify to control it here'
            : 'Open Spotify or play any track — connects automatically');

        cardEl.classList.remove('is-playing');
        cardEl.innerHTML = `
          <div class="sp-idle-row">
            <div class="sp-idle-copy">
              <span class="sp-idle-icon" aria-hidden="true">${musicIcon}</span>
              <div>
                <div class="sp-idle-title">${escHtml(idleTitle)}</div>
                <div class="sp-idle-sub">${escHtml(idleSub)}</div>
              </div>
            </div>
            <div class="sp-header-actions">
              <button type="button" class="sp-connect-btn" data-sp-action="launch-spotify" data-tip="${state.nativeSpotifyRunning ? 'Start Spotify playback and connect' : 'Launch Spotify and connect automatically'}">${state.nativeSpotifyRunning ? 'Play Spotify' : 'Connect Spotify'}</button>
              <button type="button" class="sp-ghost-btn" data-sp-action="enter-demo" data-tip="Preview player UI">Preview</button>
              <button type="button" class="sp-playlist-toggle ${state.nativeDrawerOpen ? 'is-open' : ''}" data-sp-action="drawer" data-tip="${state.nativeDrawerOpen ? 'Hide playlists' : 'Show playlists'}">
                <span>Playlists</span>
                <span class="sp-chevron">▾</span>
              </button>
            </div>
          </div>
          ${state.nativeDrawerOpen ? buildNativeDrawerHtml() : ''}
          ${state.showApiSetup ? buildApiSetupFormHtml() : ''}
        `;
        return;
      }

      cardEl.classList.remove('is-playing');
      cardEl.innerHTML = `
        <div class="sp-idle-row">
          <div class="sp-idle-copy">
            <span class="sp-idle-icon" aria-hidden="true">${musicIcon}</span>
            <div>
              <div class="sp-idle-title">Connect Spotify Premium</div>
              <div class="sp-idle-sub">Playback, scrubbing &amp; playlists while you focus</div>
            </div>
          </div>
          <div class="sp-header-actions">
            <button type="button" class="sp-ghost-btn" data-sp-action="enter-demo" data-tip="Preview player UI">Preview UI</button>
            <button type="button" class="sp-connect-btn" data-sp-action="toggle-setup" data-tip="Spotify setup">${state.setupExpanded ? 'Hide' : 'Connect'}</button>
          </div>
        </div>
        ${state.setupExpanded ? buildApiSetupFormHtml() : ''}
      `;
      return;
    }

    if (!state.demoMode && !state.hasActivePlayback) {
      cardEl.classList.remove('is-playing');
      cardEl.innerHTML = `
        <div class="sp-idle-row">
          <div class="sp-idle-copy">
            <span class="sp-idle-icon" aria-hidden="true">${musicIcon}</span>
            <div>
              <div class="sp-idle-title">Spotify Connected · Nothing playing</div>
              <div class="sp-idle-sub">Pick a playlist or press Play on Spotify</div>
            </div>
          </div>
          <div class="sp-header-actions">
            <button type="button" class="sp-playlist-toggle ${state.drawerOpen ? 'is-open' : ''}" data-sp-action="drawer" data-tip="${state.drawerOpen ? 'Hide playlists' : 'Show playlists'}">
              <span>Playlists</span>
              <span class="sp-chevron">▾</span>
            </button>
            <button type="button" class="sp-icon-btn sp-icon-btn--sm" data-sp-action="disconnect" data-tip="Disconnect Spotify" aria-label="Disconnect Spotify">${disconnectIcon}</button>
          </div>
        </div>
        ${state.drawerOpen ? buildDrawerHtml(false) : ''}
      `;
      return;
    }

    const isDemo = state.demoMode;
    const demoTrack = isDemo ? DEMO_PLAYLISTS[state.demoIdx] : null;
    const title = isDemo ? demoTrack.title : state.title;
    const artist = isDemo ? demoTrack.artist : state.artist;
    const deviceLabel = isDemo ? 'Preview Demo · Connect Spotify' : `${state.deviceName} · Spotify Connect`;
    const artHtml = isDemo
      ? demoTrack.art
      : (state.artUrl ? `<img src="${escHtml(state.artUrl)}" alt="" />` : FALLBACK_ART);
    const playing = isDemo ? state.demoPlaying : state.isPlaying;
    const shuffle = isDemo ? state.demoShuffle : state.shuffle;
    const curMs = isDemo ? state.demoElapsed * 1000 : state.progressMs;
    const totalMs = isDemo ? demoTrack.duration * 1000 : state.durationMs;
    const pct = totalMs > 0 ? Math.min(100, Math.max(0, (curMs / totalMs) * 100)) : 0;
    const vol = state.volume;

    cardEl.classList.toggle('is-playing', playing);

    cardEl.innerHTML = `
      <div class="sp-track-row">
        <div class="sp-cover">${artHtml}</div>
        <div class="sp-meta">
          <div class="sp-title-line">
            <span class="sp-title">${escHtml(title)}</span>
            <span class="sp-eq" aria-hidden="true"><i></i><i></i><i></i></span>
          </div>
          <div class="sp-artist">${escHtml(artist)}</div>
          <div class="sp-device">
            <span class="sp-device-dot" aria-hidden="true"></span>
            <span>${escHtml(deviceLabel)}</span>
          </div>
        </div>
        <div class="sp-header-actions">
          ${isDemo ? `<button type="button" class="sp-ghost-btn" data-sp-action="exit-demo" data-tip="${state.nativeAvailable ? 'Return to live player' : 'Connect your Spotify'}">${state.nativeAvailable ? 'Back' : 'Connect'}</button>` : ''}
          <button type="button" class="sp-playlist-toggle ${state.drawerOpen ? 'is-open' : ''}" data-sp-action="drawer" data-tip="${state.drawerOpen ? 'Hide playlists' : 'Show playlists'}">
            <span>Playlists</span>
            <span class="sp-chevron">▾</span>
          </button>
          ${isDemo ? '' : `<button type="button" class="sp-icon-btn sp-icon-btn--sm" data-sp-action="disconnect" data-tip="Disconnect Spotify" aria-label="Disconnect Spotify">${disconnectIcon}</button>`}
        </div>
      </div>

      <div class="sp-progress-row">
        <span class="sp-time" id="spElapsed">${fmtTimeMs(curMs)}</span>
        <div class="sp-scrub" id="spScrub" data-tip="Click to seek" role="slider" tabindex="0" aria-label="Seek track" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(pct)}">
          <div class="sp-scrub-rail">
            <div class="sp-scrub-fill" id="spScrubFill" style="width:${pct.toFixed(2)}%">
              <span class="sp-scrub-thumb"></span>
            </div>
          </div>
        </div>
        <span class="sp-time sp-time--right" id="spDuration">${fmtTimeMs(totalMs)}</span>
      </div>

      <div class="sp-controls-row">
        <div class="sp-left-ctrl">
          <button type="button" class="sp-icon-btn ${shuffle ? 'is-active' : ''}" data-sp-action="shuffle" data-tip="${shuffle ? 'Shuffle on' : 'Shuffle'}" aria-label="Shuffle">
            <svg viewBox="0 0 24 24" fill="none"><path d="M16 3h5v5M4 20L21 3M21 16v5h-5M15 15l6 6M4 4l5 5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
          </button>
        </div>

        <div class="sp-center-ctrl">
          <button type="button" class="sp-icon-btn" data-sp-action="prev" data-tip="Previous" aria-label="Previous track">
            <svg viewBox="0 0 24 24" fill="none"><path d="M19 20L9 12l10-8v16zM5 19V5" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>
          </button>
          <button type="button" class="sp-play-btn" data-sp-action="play" data-tip="${playing ? 'Pause' : 'Play'}" aria-label="${playing ? 'Pause' : 'Play'}">
            ${playing
              ? '<svg viewBox="0 0 24 24" fill="none"><rect x="6" y="5" width="4" height="14" rx="1.2" fill="currentColor"/><rect x="14" y="5" width="4" height="14" rx="1.2" fill="currentColor"/></svg>'
              : '<svg viewBox="0 0 24 24" fill="none"><path d="M7 5l12 7-12 7V5z" fill="currentColor"/></svg>'}
          </button>
          <button type="button" class="sp-icon-btn" data-sp-action="next" data-tip="Next" aria-label="Next track">
            <svg viewBox="0 0 24 24" fill="none"><path d="M5 4l10 8-10 8V4zM19 5v14" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>
          </button>
        </div>

        <div class="sp-right-ctrl">
          <button type="button" class="sp-icon-btn" data-sp-action="mute" data-tip="${vol === 0 ? 'Unmute' : 'Mute'}" aria-label="Toggle mute">
            ${vol === 0
              ? '<svg viewBox="0 0 24 24" fill="none"><path d="M11 5L6 9H2v6h4l5 4V5zM23 9l-6 6M17 9l6 6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>'
              : '<svg viewBox="0 0 24 24" fill="none"><path d="M11 5L6 9H2v6h4l5 4V5zM15.5 8.5a5 5 0 0 1 0 7M18.8 5.5a9 9 0 0 1 0 13" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>'}
          </button>
          <input type="range" min="0" max="100" value="${vol}" class="sp-vol-slider" id="spVolSlider" style="--vol:${vol}%" aria-label="Volume" />
        </div>
      </div>

      ${state.drawerOpen ? buildDrawerHtml(isDemo) : ''}
    `;
  }

  function startPolling(forceInitial) {
    stopPolling();
    if (!state.isTimerViewActive) return;

    tickTimer = setInterval(() => {
      if (document.hidden || !state.isTimerViewActive) return;
      if (state.demoMode && state.demoPlaying) {
        const track = DEMO_PLAYLISTS[state.demoIdx];
        state.demoElapsed += 1;
        if (state.demoElapsed >= track.duration) {
          state.demoElapsed = 0;
          state.demoIdx = (state.demoIdx + 1) % DEMO_PLAYLISTS.length;
          render(true);
          return;
        }
        updateProgressDom();
      } else if (isConnected() && state.hasActivePlayback && state.isPlaying) {
        state.progressMs = Math.min(state.durationMs, state.progressMs + 1000);
        updateProgressDom();
      } else if (isNativeMode() && state.nativeHasSession && state.isPlaying && state.durationMs > 0) {
        state.progressMs = Math.min(state.durationMs, state.progressMs + 1000);
        updateProgressDom();
      }
    }, 1000);

    if (isConnected() && !state.demoMode) {
      pollPlayback(Boolean(forceInitial));
      pollTimer = setInterval(() => pollPlayback(false), POLL_MS);
    } else if (canUseNativeBridge() && !state.demoMode) {
      pollNativeMedia(Boolean(forceInitial));
      pollTimer = setInterval(() => pollNativeMedia(false), NATIVE_POLL_MS);
    }
  }

  function stopPolling() {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    if (tickTimer) {
      clearInterval(tickTimer);
      tickTimer = null;
    }
    clearTimeout(volDebounceTimer);
    volDebounceTimer = null;
    pendingNativeUnmute = false;
    clearLaunchTimers();
  }

  cardEl.addEventListener('click', async (e) => {
    const scrub = e.target.closest('#spScrub');
    if (scrub) {
      if (scrub.classList.contains('is-disabled') || scrub.getAttribute('aria-disabled') === 'true') return;
      const rect = scrub.getBoundingClientRect();
      if (rect.width <= 0) return;
      const frac = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
      if (state.demoMode) {
        state.demoElapsed = Math.round(DEMO_PLAYLISTS[state.demoIdx].duration * frac);
        updateProgressDom();
      } else if (isNativeMode()) {
        if (state.nativeHasSession && state.nativeCanSeek && state.durationMs > 0) {
          const posMs = Math.round(state.durationMs * frac);
          state.progressMs = posMs;
          updateProgressDom();
          await sendNativeControl({ action: 'seek', positionMs: posMs });
        }
      } else if (isConnected() && state.durationMs > 0) {
        const posMs = Math.round(state.durationMs * frac);
        state.progressMs = posMs;
        updateProgressDom();
        await spFetch(`/v1/me/player/seek?position_ms=${posMs}`, { method: 'PUT' });
      }
      return;
    }

    const demoPlBtn = e.target.closest('[data-sp-playlist]');
    if (demoPlBtn && state.demoMode) {
      state.demoIdx = Number(demoPlBtn.dataset.spPlaylist);
      state.demoElapsed = 0;
      state.demoPlaying = true;
      render(true);
      return;
    }

    const removeBtn = e.target.closest('[data-sp-remove-uri]');
    if (removeBtn) {
      e.stopPropagation();
      const removeUri = removeBtn.dataset.spRemoveUri;
      if (removeUri) {
        state.savedPlaylists = state.savedPlaylists.filter((item) => item.uri !== removeUri);
        saveSavedPlaylists();
        render(true);
        toast('Removed saved item');
      }
      return;
    }

    const nativeUriBtn = e.target.closest('[data-sp-native-uri]');
    if (nativeUriBtn && !state.demoMode && !isConnected()) {
      const uri = nativeUriBtn.dataset.spNativeUri;
      const title = nativeUriBtn.dataset.spNativeTitle || 'Spotify item';
      if (isValidSpotifyUri(uri)) {
        const ctrlRes = await sendNativeControl({ action: 'play_uri', uri });
        if (ctrlRes && ctrlRes.ok !== false) {
          toast(`Playing ${title}`);
        } else {
          toast(state.nativeOffline ? 'Local bridge offline — run Start-Abyssal-Local.bat' : 'Could not start Spotify playback');
        }
      }
      return;
    }

    const uriBtn = e.target.closest('[data-sp-uri]');
    if (uriBtn && !state.demoMode) {
      const uri = uriBtn.dataset.spUri;
      const res = await spFetch('/v1/me/player/play', {
        method: 'PUT',
        body: JSON.stringify({ context_uri: uri }),
      });
      if (res.ok) {
        state.activeContextUri = uri;
        state.isPlaying = true;
        setTimeout(() => pollPlayback(true), 450);
      }
      return;
    }

    const actBtn = e.target.closest('[data-sp-action]');
    if (!actBtn) return;
    const action = actBtn.dataset.spAction;

    if (action === 'toggle-setup') {
      state.setupExpanded = !state.setupExpanded;
      render(true);
      return;
    }
    if (action === 'toggle-api-setup') {
      state.showApiSetup = !state.showApiSetup;
      render(true);
      return;
    }
    if (action === 'launch-spotify') {
      await launchNativeSpotify();
      return;
    }
    if (action === 'enter-demo') {
      state.demoMode = true;
      state.drawerOpen = true;
      render(true);
      startPolling();
      return;
    }
    if (action === 'exit-demo') {
      state.demoMode = false;
      if (!canUseNativeBridge() || (state.nativeChecked && !state.nativeAvailable && !state.nativeOffline)) {
        state.setupExpanded = true;
      }
      render(true);
      startPolling(true);
      return;
    }
    if (action === 'disconnect') {
      clearTokens();
      state.setupError = '';
      if (canUseNativeBridge()) {
        state.showApiSetup = false;
        render(true);
        startPolling(true);
      } else {
        state.setupExpanded = true;
        render(true);
      }
      toast('Spotify disconnected');
      return;
    }
    if (action === 'drawer') {
      if (!isConnected() && !state.demoMode && showNativeCard()) {
        state.nativeDrawerOpen = !state.nativeDrawerOpen;
        render(true);
        return;
      }
      state.drawerOpen = !state.drawerOpen;
      render(true);
      if (state.drawerOpen && !state.demoMode && !state.playlistsLoaded) {
        fetchPlaylists();
      }
      return;
    }

    if (state.demoMode) {
      if (action === 'play') state.demoPlaying = !state.demoPlaying;
      else if (action === 'prev') { state.demoIdx = (state.demoIdx + DEMO_PLAYLISTS.length - 1) % DEMO_PLAYLISTS.length; state.demoElapsed = 0; }
      else if (action === 'next') { state.demoIdx = (state.demoIdx + 1) % DEMO_PLAYLISTS.length; state.demoElapsed = 0; }
      else if (action === 'shuffle') state.demoShuffle = !state.demoShuffle;
      else if (action === 'mute') {
        if (state.volume > 0) { state.lastVolume = state.volume; state.volume = 0; }
        else { state.volume = state.lastVolume || 68; }
      }
      render(true);
      return;
    }

    if (isNativeMode() && state.nativeHasSession) {
      if (action === 'play') {
        await sendNativeControl({ action: state.isPlaying ? 'pause' : 'play' });
      } else if (action === 'prev') {
        await sendNativeControl({ action: 'prev' });
      } else if (action === 'next') {
        await sendNativeControl({ action: 'next' });
      } else if (action === 'shuffle') {
        if (!state.nativeCanShuffle) return;
        await sendNativeControl({ action: 'shuffle', enabled: !state.shuffle });
      } else if (action === 'mute') {
        clearTimeout(volDebounceTimer);
        volDebounceTimer = null;
        pendingNativeUnmute = false;
        if (state.nativeMuted) {
          await sendNativeControl({ action: 'mute', muted: false });
          if (state.volume === 0) {
            await sendNativeControl({ action: 'volume', percent: state.lastVolume || 68 });
          }
        } else if (state.volume === 0) {
          await sendNativeControl({ action: 'volume', percent: state.lastVolume || 68 });
        } else {
          await sendNativeControl({ action: 'mute', muted: true });
        }
      }
      return;
    }

    if (!isConnected()) return;

    if (action === 'play') {
      const targetPlaying = !state.isPlaying;
      const res = await spFetch(targetPlaying ? '/v1/me/player/play' : '/v1/me/player/pause', { method: 'PUT' });
      if (res.ok) {
        state.isPlaying = targetPlaying;
        render(true);
        setTimeout(() => pollPlayback(false), 450);
      }
    } else if (action === 'prev') {
      const res = await spFetch('/v1/me/player/previous', { method: 'POST' });
      if (res.ok) setTimeout(() => pollPlayback(true), 450);
    } else if (action === 'next') {
      const res = await spFetch('/v1/me/player/next', { method: 'POST' });
      if (res.ok) setTimeout(() => pollPlayback(true), 450);
    } else if (action === 'shuffle') {
      const nextShuffle = !state.shuffle;
      const res = await spFetch(`/v1/me/player/shuffle?state=${nextShuffle}`, { method: 'PUT' });
      if (res.ok) {
        state.shuffle = nextShuffle;
        render(true);
      }
    } else if (action === 'mute') {
      const nextVol = state.volume > 0 ? 0 : (state.lastVolume || 68);
      if (state.volume > 0) state.lastVolume = state.volume;
      state.volume = nextVol;
      render(true);
      await spFetch(`/v1/me/player/volume?volume_percent=${nextVol}`, { method: 'PUT' });
    }
  });

  cardEl.addEventListener('input', (e) => {
    if (e.target.id === 'spAddLinkInput') {
      state.addLinkDraft = e.target.value;
      return;
    }
    if (e.target.id !== 'spVolSlider') return;
    const val = Math.min(100, Math.max(0, Number(e.target.value) || 0));
    if (isNativeMode() && state.nativeMuted && val > 0) {
      pendingNativeUnmute = true;
      state.nativeMuted = false;
    }
    state.volume = val;
    if (val > 0) state.lastVolume = val;
    e.target.style.setProperty('--vol', `${val}%`);

    if (state.demoMode) return;
    clearTimeout(volDebounceTimer);
    if (isNativeMode()) {
      volDebounceTimer = setTimeout(async () => {
        volDebounceTimer = null;
        const shouldUnmute = pendingNativeUnmute;
        pendingNativeUnmute = false;
        if (shouldUnmute && val > 0) {
          await sendNativeControl({ action: 'mute', muted: false }, { forceRender: false });
        }
        await sendNativeControl({ action: 'volume', percent: val }, { forceRender: false });
      }, 160);
      return;
    }
    if (!isConnected()) return;
    volDebounceTimer = setTimeout(() => {
      volDebounceTimer = null;
      spFetch(`/v1/me/player/volume?volume_percent=${val}`, { method: 'PUT' });
    }, 200);
  });

  cardEl.addEventListener('keydown', async (e) => {
    if (e.target.id !== 'spScrub') return;
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    if (e.target.classList.contains('is-disabled') || e.target.getAttribute('aria-disabled') === 'true') return;
    e.preventDefault();
    const deltaSec = e.key === 'ArrowRight' ? 5 : -5;
    if (state.demoMode) {
      const dur = DEMO_PLAYLISTS[state.demoIdx].duration;
      state.demoElapsed = Math.min(dur, Math.max(0, state.demoElapsed + deltaSec));
      updateProgressDom();
    } else if (isNativeMode()) {
      if (state.nativeHasSession && state.nativeCanSeek && state.durationMs > 0) {
        const posMs = Math.min(state.durationMs, Math.max(0, state.progressMs + (deltaSec * 1000)));
        state.progressMs = posMs;
        updateProgressDom();
        await sendNativeControl({ action: 'seek', positionMs: posMs });
      }
    } else if (isConnected() && state.durationMs > 0) {
      const posMs = Math.min(state.durationMs, Math.max(0, state.progressMs + (deltaSec * 1000)));
      state.progressMs = posMs;
      updateProgressDom();
      await spFetch(`/v1/me/player/seek?position_ms=${posMs}`, { method: 'PUT' });
    }
  });

  cardEl.addEventListener('submit', (e) => {
    if (e.target.id === 'spAddLinkForm') {
      e.preventDefault();
      const input = document.getElementById('spAddLinkInput');
      handleAddLinkSubmit(input ? input.value : state.addLinkDraft);
      return;
    }
    if (e.target.id !== 'spSetupForm') return;
    e.preventDefault();
    const input = document.getElementById('spClientIdInput');
    startLogin(input ? input.value : '');
  });

  cardEl.addEventListener('error', (e) => {
    const img = e.target;
    if (!img || img.tagName !== 'IMG') return;
    const container = img.closest('.sp-cover, .sp-pl-thumb');
    if (container && cardEl.contains(container)) {
      container.innerHTML = FALLBACK_ART;
    }
  }, true);

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      stopPolling();
    } else if (state.isTimerViewActive) {
      startPolling();
    }
  });

  // ===== Silent Local Calendar Inbox Sync (127.0.0.1:4173 only, zero UI clutter) =====
  async function syncLocalInbox() {
    if (!isLocalServer() || document.hidden || !window.AbyssalTasks) return;
    try {
      const res = await fetch('/api/inbox', { cache: 'no-store' });
      if (!res.ok) return;
      const payload = await res.json();
      const revision = typeof payload.revision === 'string' ? payload.revision : '';
      const items = Array.isArray(payload.items) ? payload.items : [];
      if (items.length === 0) return;

      const existing = new Set(
        window.AbyssalTasks.getTasks().map((t) =>
          `${String(t.title || '').trim().toLowerCase()}|${t.dueDate || ''}|${t.dueTime || ''}`
        )
      );

      let added = 0;
      for (const item of items) {
        const title = String((item && item.title) || '').trim();
        if (!title) continue;
        const dueDate = String(item.dueDate || '');
        const dueTime = String(item.dueTime || '');
        const key = `${title.toLowerCase()}|${dueDate}|${dueTime}`;
        if (existing.has(key)) continue;
        existing.add(key);
        window.AbyssalTasks.addTaskFromCalendar({
          title,
          dueDate,
          dueTime,
          durationMins: Number(item.durationMins) || 60,
          priority: item.priority || undefined,
        });
        added += 1;
      }

      await fetch('/api/inbox/clear', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ revision }),
      });
      if (added > 0) {
        toast(`Added ${added} task${added > 1 ? 's' : ''} from local inbox`);
      }
    } catch {
      /* ignore offline local server */
    }
  }

  window.AbyssalSpotify = {
    onViewChange(view) {
      state.isTimerViewActive = view === 'timer';
      if (state.isTimerViewActive) {
        render(false);
        startPolling(!state.nativeChecked || state.nativeOffline);
      } else {
        stopPolling();
      }
    },
  };

  loadAuth();
  loadSavedPlaylists();
  handleCallback().then(() => {
    render(true);
    if (state.isTimerViewActive) startPolling(true);
    if (isLocalServer()) {
      syncLocalInbox();
      setInterval(syncLocalInbox, INBOX_POLL_MS);
    }
  });
})();
