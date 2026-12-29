/*
 * Abyssal in-app auto-updater (Tauri v2).
 * Uses window.__TAURI__.updater & window.__TAURI__.process when running inside
 * the desktop app; safely no-ops inside a regular web browser.
 */
(function () {
  'use strict';

  const tauri = window.__TAURI__;
  if (!tauri || !tauri.updater || typeof tauri.updater.check !== 'function') return;

  const CHECK_DELAY_MS = 2600;
  const RECHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
  let bannerEl = null;
  let activeUpdate = null;
  let busy = false;

  function ensureStyles() {
    if (document.getElementById('abyssal-updater-style')) return;
    const style = document.createElement('style');
    style.id = 'abyssal-updater-style';
    style.textContent = `
      .abyssal-update-banner {
        position: fixed;
        left: 50%;
        bottom: 22px;
        transform: translate(-50%, 16px);
        z-index: 90;
        display: flex;
        align-items: center;
        gap: 14px;
        padding: 11px 14px 11px 16px;
        max-width: min(92vw, 448px);
        border-radius: 14px;
        background: rgba(7, 20, 40, 0.90);
        border: 1px solid rgba(168, 212, 240, 0.16);
        box-shadow: 0 16px 40px rgba(0, 6, 16, 0.56);
        backdrop-filter: blur(18px);
        -webkit-backdrop-filter: blur(18px);
        color: #e6f2fa;
        font-family: var(--font-body, 'Inter', system-ui, sans-serif);
        font-size: 0.84rem;
        opacity: 0;
        transition: opacity 0.24s ease, transform 0.28s cubic-bezier(0.22, 1, 0.36, 1);
      }
      .abyssal-update-banner.is-visible {
        opacity: 1;
        transform: translate(-50%, 0);
      }
      .abyssal-update-dot {
        width: 7px;
        height: 7px;
        border-radius: 50%;
        background: #67c5e8;
        flex-shrink: 0;
      }
      .abyssal-update-copy {
        display: flex;
        flex-direction: column;
        gap: 4px;
        min-width: 0;
        flex: 1;
      }
      .abyssal-update-title {
        font-weight: 500;
        color: #e6f2fa;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .abyssal-update-progress {
        height: 2px;
        width: 100%;
        border-radius: 999px;
        background: rgba(168, 212, 240, 0.16);
        overflow: hidden;
      }
      .abyssal-update-progress-bar {
        height: 100%;
        width: 0%;
        border-radius: 999px;
        background: #67c5e8;
        transition: width 0.18s linear;
      }
      .abyssal-update-actions {
        display: flex;
        align-items: center;
        gap: 6px;
        flex-shrink: 0;
      }
      .abyssal-update-btn {
        border: 1px solid transparent;
        border-radius: 9px;
        padding: 6px 12px;
        font-size: 0.78rem;
        font-weight: 500;
        cursor: pointer;
        white-space: nowrap;
        transition: background 0.16s ease, border-color 0.16s ease, opacity 0.16s ease;
      }
      .abyssal-update-btn--primary {
        background: #67c5e8;
        color: #051324;
      }
      .abyssal-update-btn--primary:hover:not(:disabled) {
        background: #84d3f0;
      }
      .abyssal-update-btn--ghost {
        background: transparent;
        border-color: rgba(168, 212, 240, 0.16);
        color: rgba(214, 234, 248, 0.84);
      }
      .abyssal-update-btn--ghost:hover:not(:disabled) {
        background: rgba(168, 212, 240, 0.08);
        border-color: rgba(168, 212, 240, 0.28);
      }
      .abyssal-update-btn:disabled {
        opacity: 0.55;
        cursor: default;
      }
      @media (max-width: 520px) {
        .abyssal-update-banner {
          border-radius: 14px;
          flex-wrap: wrap;
          justify-content: space-between;
          width: calc(100vw - 24px);
        }
      }
    `;
    document.head.appendChild(style);
  }

  function removeBanner() {
    if (!bannerEl) return;
    const el = bannerEl;
    bannerEl = null;
    el.classList.remove('is-visible');
    window.setTimeout(() => el.remove(), 300);
  }

  function showBanner(update) {
    ensureStyles();
    if (bannerEl) bannerEl.remove();

    const el = document.createElement('div');
    el.className = 'abyssal-update-banner';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');

    const dot = document.createElement('span');
    dot.className = 'abyssal-update-dot';

    const copy = document.createElement('div');
    copy.className = 'abyssal-update-copy';
    const title = document.createElement('span');
    title.className = 'abyssal-update-title';
    title.textContent = `Update available · v${update.version}`;
    const progress = document.createElement('div');
    progress.className = 'abyssal-update-progress';
    progress.hidden = true;
    const bar = document.createElement('div');
    bar.className = 'abyssal-update-progress-bar';
    progress.appendChild(bar);
    copy.append(title, progress);

    const actions = document.createElement('div');
    actions.className = 'abyssal-update-actions';
    const installBtn = document.createElement('button');
    installBtn.type = 'button';
    installBtn.className = 'abyssal-update-btn abyssal-update-btn--primary';
    installBtn.textContent = 'Update now';
    const laterBtn = document.createElement('button');
    laterBtn.type = 'button';
    laterBtn.className = 'abyssal-update-btn abyssal-update-btn--ghost';
    laterBtn.textContent = 'Later';
    actions.append(installBtn, laterBtn);

    el.append(dot, copy, actions);
    document.body.appendChild(el);
    bannerEl = el;
    requestAnimationFrame(() => el.classList.add('is-visible'));

    laterBtn.addEventListener('click', () => {
      if (!busy) removeBanner();
    });

    installBtn.addEventListener('click', async () => {
      if (busy || !activeUpdate) return;
      busy = true;
      installBtn.disabled = true;
      laterBtn.hidden = true;
      progress.hidden = false;
      title.textContent = 'Downloading update…';

      let total = 0;
      let downloaded = 0;
      try {
        await activeUpdate.downloadAndInstall((event) => {
          if (event.event === 'Started') {
            total = (event.data && event.data.contentLength) || 0;
            downloaded = 0;
          } else if (event.event === 'Progress') {
            downloaded += (event.data && event.data.chunkLength) || 0;
            if (total > 0) {
              const pct = Math.min(100, Math.round((downloaded / total) * 100));
              bar.style.width = `${pct}%`;
              title.textContent = `Downloading update… ${pct}%`;
            }
          } else if (event.event === 'Finished') {
            bar.style.width = '100%';
            title.textContent = 'Installing & restarting…';
          }
        });

        if (tauri.process && typeof tauri.process.relaunch === 'function') {
          await tauri.process.relaunch();
        } else {
          title.textContent = 'Update installed — reopen Abyssal';
          laterBtn.textContent = 'Close';
          laterBtn.hidden = false;
          busy = false;
        }
      } catch (err) {
        console.warn('Abyssal update install failed:', err);
        busy = false;
        installBtn.disabled = false;
        installBtn.textContent = 'Retry';
        laterBtn.textContent = 'Later';
        laterBtn.hidden = false;
        progress.hidden = true;
        title.textContent = 'Update failed — try again';
      }
    });
  }

  async function checkForUpdates() {
    if (busy) return;
    try {
      const update = await tauri.updater.check();
      if (update && update.version) {
        activeUpdate = update;
        showBanner(update);
      }
    } catch (err) {
      // Fail silently when offline or when GitHub Releases is unreachable.
      console.debug('Abyssal update check skipped:', err);
    }
  }

  window.setTimeout(checkForUpdates, CHECK_DELAY_MS);
  window.setInterval(checkForUpdates, RECHECK_INTERVAL_MS);
})();
