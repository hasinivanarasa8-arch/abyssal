/**
 * app.js — View routing (hash-synced), macOS Tauri window-chrome detection,
 * keyboard shortcuts, and toast notifications.
 */
(function () {
  // Detect macOS desktop Tauri so CSS can add top-bar left clearance for traffic lights
  const isMac =
    /mac/i.test(navigator.platform || '') ||
    /macintosh|mac os x/i.test(navigator.userAgent || '');
  const isTauri = Boolean(window.__TAURI__ || window.__TAURI_INTERNALS__);
  if (isMac && isTauri) {
    document.documentElement.classList.add('is-macos-tauri');
  }

  const VIEW_LABELS = {
    tasks: 'To-Do List',
    calendar: 'Calendar',
    timer: 'Timer & Stopwatch',
    speed: 'Network Speed',
  };

  const els = {
    body: document.body,
    activeLabel: document.getElementById('activeViewLabel'),
    navBtns: document.querySelectorAll('[data-nav]'),
    views: {
      tasks: document.getElementById('view-tasks'),
      calendar: document.getElementById('view-calendar'),
      timer: document.getElementById('view-timer'),
      speed: document.getElementById('view-speed'),
    },
    brandLink: document.getElementById('brandLink'),
    toastContainer: document.getElementById('toastContainer'),
  };

  let currentView = 'tasks';

  function switchView(view, updateHash = true) {
    if (!VIEW_LABELS[view]) view = 'tasks';
    if (window.AbyssalTimePicker) window.AbyssalTimePicker.close();
    if (window.AbyssalCampusNet) window.AbyssalCampusNet.closeModal();
    currentView = view;
    els.body.dataset.view = view;
    if (els.activeLabel) els.activeLabel.textContent = VIEW_LABELS[view];

    Object.entries(els.views).forEach(([key, section]) => {
      if (!section) return;
      const active = key === view;
      section.hidden = !active;
      section.classList.toggle('is-active', active);
    });

    els.navBtns.forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.nav === view);
    });

    if (updateHash && window.location.hash !== `#${view}`) {
      history.pushState(null, '', `#${view}`);
    }

    if (window.OceanFX) window.OceanFX.setView(view, !updateHash);
    if (view === 'calendar' && window.AbyssalCalendar) {
      window.AbyssalCalendar.onViewEnter();
    }
    if (window.TimerModule) window.TimerModule.syncVisibility();
    if (window.AbyssalSpotify) window.AbyssalSpotify.onViewChange(view);
    if (view === 'speed' && window.SpeedChecker) {
      window.SpeedChecker.onViewEnter();
    } else if (view !== 'speed' && window.SpeedChecker) {
      window.SpeedChecker.stopTest();
    }

    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function showToast(message) {
    if (!els.toastContainer) return;
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = message;
    els.toastContainer.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transform = 'translateY(8px)';
      el.style.transition = 'opacity 0.25s ease, transform 0.25s ease';
      setTimeout(() => el.remove(), 260);
    }, 2400);
  }

  // Events
  document.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-nav]');
    if (btn && document.contains(btn)) switchView(btn.dataset.nav);
  });

  if (els.brandLink) {
    els.brandLink.addEventListener('click', (e) => {
      e.preventDefault();
      switchView('tasks');
    });
  }

  window.addEventListener('hashchange', () => {
    const h = window.location.hash.replace('#', '');
    if (VIEW_LABELS[h] && h !== currentView) {
      switchView(h, false);
    }
  });

  // Keyboard shortcuts
  window.addEventListener('keydown', (e) => {
    const tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.ctrlKey || e.metaKey || e.altKey) {
      return;
    }

    if (e.key === '1') switchView('tasks');
    else if (e.key === '2') switchView('timer');
    else if (e.key === '3') switchView('speed');
    else if (e.key === '4' || e.key === 'c' || e.key === 'C') switchView('calendar');
  });

  window.showToast = showToast;
  window.AppRouter = { switchView };

  // Initial route
  const initialHash = window.location.hash.replace('#', '');
  switchView(VIEW_LABELS[initialHash] ? initialHash : 'tasks', false);
})();
