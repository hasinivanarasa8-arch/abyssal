/**
 * campus-net.js — Campus Network Auto-Login modal & status polling.
 * Communicates with the local bridge (/api/campus-net/*) when available.
 */
(function () {
  const trigger = document.getElementById('campusNetTrigger');
  const backdrop = document.getElementById('campusNetBackdrop');
  const modal = document.getElementById('campusNetModal');
  const closeBtn = document.getElementById('campusNetClose');
  const ssidEl = document.getElementById('campusStatusSsid');
  const msgEl = document.getElementById('campusStatusMsg');
  const checkNowBtn = document.getElementById('campusCheckNowBtn');
  const form = document.getElementById('campusNetForm');
  const enabledToggle = document.getElementById('campusEnabledToggle');
  const usernameInput = document.getElementById('campusUsername');
  const passwordInput = document.getElementById('campusPassword');
  const profilesList = document.getElementById('campusProfilesList');
  const clearBtn = document.getElementById('campusClearBtn');
  const saveBtn = document.getElementById('campusSaveBtn');

  if (!trigger || !modal) return;

  const isLocalServer = () =>
    (window.location.hostname === '127.0.0.1' || window.location.hostname === 'localhost') &&
    window.location.port === '4173';
  const canReachLocalBridge = () =>
    isLocalServer() ||
    window.location.protocol === 'file:' ||
    Boolean(window.__TAURI__ || window.__TAURI_INTERNALS__);
  const BRIDGE_BASE = isLocalServer() ? '' : 'http://127.0.0.1:4173';
  const FILE_ORIGIN_EDIT_MSG =
    'Open http://127.0.0.1:4173 to edit saved credentials (auto-sign-in is active in background)';

  let bridgeAvailable = false;
  let lastStatus = null;
  let pollTimer = null;
  let connectInFlight = false;

  function startPolling() {
    if (pollTimer !== null || !canReachLocalBridge()) return;
    pollTimer = setInterval(() => {
      if (!document.hidden) fetchStatus(false);
    }, 15000);
  }

  function syncProfileButtons() {
    const disabled = !bridgeAvailable || connectInFlight;
    modal.querySelectorAll('.campus-profile-row .campus-mini-btn').forEach((btn) => {
      btn.disabled = disabled;
    });
  }

  function renderProfiles(profiles) {
    if (!profilesList) return;
    profilesList.innerHTML = '';
    for (const p of profiles || []) {
      const row = document.createElement('div');
      row.className = 'campus-profile-row';
      row.dataset.profileId = p.id;

      const lbl = document.createElement('span');
      lbl.className = 'campus-profile-label';
      lbl.textContent = p.label;

      const inp = document.createElement('input');
      inp.type = 'text';
      inp.className = 'field-input';
      inp.value = (p.ssids || []).join(', ');
      inp.placeholder = 'Wi-Fi SSID(s)';
      inp.dataset.role = 'ssids';

      const swBtn = document.createElement('button');
      swBtn.type = 'button';
      swBtn.className = 'campus-mini-btn';
      swBtn.textContent = 'Connect';
      swBtn.disabled = !bridgeAvailable || connectInFlight;
      swBtn.addEventListener('click', () => triggerConnect(p.id));

      row.append(lbl, inp, swBtn);
      profilesList.appendChild(row);
    }
  }

  function applyStatus(data, hydrateForm = false) {
    lastStatus = data;
    const state = data?.status || 'idle';
    trigger.dataset.state = state;

    const ssidLabel = data?.ssid
      ? data.matchedProfileLabel
        ? `${data.ssid} (${data.matchedProfileLabel})`
        : data.ssid
      : 'Not connected to Wi-Fi';
    if (ssidEl) ssidEl.textContent = ssidLabel;
    if (msgEl) msgEl.textContent = data?.message || 'Ready';

    const cfg = data?.config;
    if (hydrateForm && cfg) {
      if (enabledToggle) enabledToggle.checked = cfg.enabled !== false;
      if (usernameInput) usernameInput.value = cfg.sharedUsername || '';
      if (passwordInput) {
        passwordInput.value = '';
        passwordInput.placeholder = cfg.hasSharedPassword
          ? '•••••••• (saved encrypted)'
          : 'Enter password';
      }
      renderProfiles(cfg.profiles || []);
    }
  }

  async function fetchStatus(hydrateForm = false) {
    try {
      if (!canReachLocalBridge()) throw new Error('Local bridge unavailable');
      const res = await fetch(`${BRIDGE_BASE}/api/campus-net/status`, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const shouldHydrate = hydrateForm || (!lastStatus && !modal.hidden);
      bridgeAvailable = true;
      if (checkNowBtn) checkNowBtn.disabled = connectInFlight;
      if (saveBtn) saveBtn.disabled = false;
      applyStatus(data, shouldHydrate);
      syncProfileButtons();
      startPolling();
      return data;
    } catch {
      bridgeAvailable = false;
      startPolling();
      trigger.dataset.state = 'idle';
      if (saveBtn) saveBtn.disabled = true;
      syncProfileButtons();
      if (hydrateForm) {
        if (ssidEl) ssidEl.textContent = 'Local bridge inactive';
        if (msgEl) msgEl.textContent = 'Launch via Start-Abyssal-Local.bat to enable automatic sign-in';
      }
      return null;
    }
  }

  async function triggerConnect(profileId = null) {
    if (connectInFlight) return;
    if (!bridgeAvailable) {
      await fetchStatus(false);
      if (!bridgeAvailable) {
        const offlineMsg =
          'Local bridge offline — start Abyssal (Local) or Start-Abyssal-Local.bat';
        if (msgEl) msgEl.textContent = offlineMsg;
        if (window.showToast) window.showToast(offlineMsg);
        return;
      }
    }
    connectInFlight = true;
    modal.querySelectorAll('.campus-mini-btn').forEach((btn) => {
      btn.disabled = true;
    });
    if (msgEl) {
      msgEl.textContent = profileId ? 'Switching Wi-Fi & checking portal...' : 'Checking portal...';
    }
    trigger.dataset.state = 'signing_in';
    try {
      const res = await fetch(`${BRIDGE_BASE}/api/campus-net/connect`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(profileId ? { profileId } : {}),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Connect failed');
      applyStatus(data, false);
      if (window.showToast && data.message) window.showToast(data.message);
    } catch (err) {
      if (msgEl) msgEl.textContent = err?.message || 'Could not sign in';
      trigger.dataset.state = 'error';
    } finally {
      connectInFlight = false;
      if (checkNowBtn) checkNowBtn.disabled = false;
      syncProfileButtons();
    }
  }

  function openModal() {
    if (backdrop) backdrop.hidden = false;
    modal.hidden = false;
    fetchStatus(true);
  }

  function closeModal() {
    if (backdrop) backdrop.hidden = true;
    modal.hidden = true;
  }

  trigger.addEventListener('click', openModal);
  if (closeBtn) closeBtn.addEventListener('click', closeModal);
  if (backdrop) backdrop.addEventListener('click', closeModal);
  if (checkNowBtn) checkNowBtn.addEventListener('click', () => triggerConnect(null));

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !modal.hidden) closeModal();
  });

  if (form) {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!bridgeAvailable) return;
      if (window.location.protocol === 'file:') {
        if (msgEl) msgEl.textContent = FILE_ORIGIN_EDIT_MSG;
        return;
      }
      if (saveBtn) saveBtn.disabled = true;
      const rows = profilesList
        ? Array.from(profilesList.querySelectorAll('.campus-profile-row'))
        : [];
      const existingProfiles = lastStatus?.config?.profiles || [];
      const profiles = rows.map((row) => {
        const id = row.dataset.profileId;
        const prev = existingProfiles.find((p) => p.id === id) || {};
        const ssidsRaw = row.querySelector('[data-role="ssids"]')?.value || '';
        return {
          id,
          label: prev.label || id,
          ssids: ssidsRaw
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          portalUrl: prev.portalUrl || '',
          username: prev.username || '',
          enabled: prev.enabled !== false,
        };
      });

      const payload = {
        enabled: enabledToggle ? enabledToggle.checked : true,
        sharedUsername: usernameInput ? usernameInput.value.trim() : '',
        profiles,
      };
      if (passwordInput && passwordInput.value) {
        payload.sharedPassword = passwordInput.value;
      }

      try {
        const res = await fetch(`${BRIDGE_BASE}/api/campus-net/config`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        if (res.status === 403 && window.location.protocol === 'file:') {
          if (msgEl) msgEl.textContent = FILE_ORIGIN_EDIT_MSG;
          return;
        }
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to save');
        applyStatus(data, true);
        if (window.showToast) window.showToast('Campus auto-login saved & active');
      } catch (err) {
        if (msgEl) msgEl.textContent = err?.message || 'Save failed';
      } finally {
        if (saveBtn) saveBtn.disabled = false;
      }
    });
  }

  if (clearBtn) {
    clearBtn.addEventListener('click', async () => {
      if (!bridgeAvailable) return;
      if (window.location.protocol === 'file:') {
        if (msgEl) msgEl.textContent = FILE_ORIGIN_EDIT_MSG;
        return;
      }
      try {
        const res = await fetch(`${BRIDGE_BASE}/api/campus-net/clear-credentials`, {
          method: 'POST',
        });
        if (res.status === 403 && window.location.protocol === 'file:') {
          if (msgEl) msgEl.textContent = FILE_ORIGIN_EDIT_MSG;
          return;
        }
        const data = await res.json();
        if (res.ok) {
          applyStatus(data, true);
          if (window.showToast) window.showToast('Saved campus credentials cleared');
        }
      } catch {}
    });
  }

  window.AbyssalCampusNet = {
    closeModal,
    refresh: () => fetchStatus(false),
  };

  // Silent status sync on boot & every 15s (server runs auto-login automatically in background)
  if (canReachLocalBridge()) {
    fetchStatus(false);
  }
})();
