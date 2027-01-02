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
    attendance: 'Attendance',
    timer: 'Timer & Stopwatch',
    speed: 'Network Speed',
  };

  const els = {
    body: document.body,
    activeLabel: document.getElementById('activeViewLabel'),
    navBtns: document.querySelectorAll('[data-nav]'),
    navMenuBtn: document.getElementById('navMenuBtn'),
    navMenuPanel: document.getElementById('navMenuPanel'),
    navMenuBackdrop: document.getElementById('navMenuBackdrop'),
    views: {
      tasks: document.getElementById('view-tasks'),
      calendar: document.getElementById('view-calendar'),
      attendance: document.getElementById('view-attendance'),
      timer: document.getElementById('view-timer'),
      speed: document.getElementById('view-speed'),
    },
    brandLink: document.getElementById('brandLink'),
    toastContainer: document.getElementById('toastContainer'),
  };

  let currentView = 'tasks';
  let menuOpen = false;
  let menuRafId = null;

  function openMenu() {
    if (menuOpen) return;
    if (window.AbyssalTimePicker) window.AbyssalTimePicker.close();
    if (window.AbyssalAttendance && window.AbyssalAttendance.closeDatePicker) {
      window.AbyssalAttendance.closeDatePicker();
    }
    menuOpen = true;
    if (els.navMenuBtn) {
      els.navMenuBtn.classList.add('is-open');
      els.navMenuBtn.setAttribute('aria-expanded', 'true');
      els.navMenuBtn.setAttribute('aria-label', 'Close navigation menu');
    }
    if (els.navMenuBackdrop) els.navMenuBackdrop.hidden = false;
    if (els.navMenuPanel) {
      els.navMenuPanel.hidden = false;
      void els.navMenuPanel.offsetWidth;
      if (menuRafId !== null) cancelAnimationFrame(menuRafId);
      menuRafId = requestAnimationFrame(() => {
        menuRafId = null;
        if (menuOpen && els.navMenuPanel) {
          els.navMenuPanel.classList.add('is-open');
        }
      });
    }
  }

  function closeMenu(restoreFocus = false) {
    if (menuRafId !== null) {
      cancelAnimationFrame(menuRafId);
      menuRafId = null;
    }
    const wasOpen = menuOpen;
    menuOpen = false;
    if (els.navMenuBtn) {
      els.navMenuBtn.classList.remove('is-open');
      els.navMenuBtn.setAttribute('aria-expanded', 'false');
      els.navMenuBtn.setAttribute('aria-label', 'Open navigation menu');
    }
    if (els.navMenuPanel) {
      els.navMenuPanel.classList.remove('is-open');
      els.navMenuPanel.hidden = true;
    }
    if (els.navMenuBackdrop) els.navMenuBackdrop.hidden = true;
    if (restoreFocus && wasOpen && els.navMenuBtn) {
      els.navMenuBtn.focus();
    }
  }

  function toggleMenu() {
    if (menuOpen) closeMenu(false);
    else openMenu();
  }

  function switchView(view, updateHash = true) {
    if (!VIEW_LABELS[view]) view = 'tasks';
    closeMenu(false);
    if (window.AbyssalTimePicker) window.AbyssalTimePicker.close();
    if (window.AbyssalCampusNet) window.AbyssalCampusNet.closeModal();
    if (window.AbyssalAttendance && window.AbyssalAttendance.closeModal) window.AbyssalAttendance.closeModal();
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
      const isActive = btn.dataset.nav === view;
      btn.classList.toggle('is-active', isActive);
      if (isActive) btn.setAttribute('aria-current', 'page');
      else btn.removeAttribute('aria-current');
    });

    if (updateHash && window.location.hash !== `#${view}`) {
      history.pushState(null, '', `#${view}`);
    }

    if (window.OceanFX) window.OceanFX.setView(view, !updateHash);
    if (view === 'calendar' && window.AbyssalCalendar) {
      window.AbyssalCalendar.onViewEnter();
    }
    if (view === 'attendance' && window.AbyssalAttendance && window.AbyssalAttendance.onViewEnter) {
      window.AbyssalAttendance.onViewEnter();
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
    if (btn && document.contains(btn)) {
      switchView(btn.dataset.nav);
      return;
    }
    if (
      menuOpen &&
      !event.target.closest('#navMenuBtn') &&
      !event.target.closest('#navMenuPanel')
    ) {
      closeMenu(false);
    }
  });

  if (els.navMenuBtn) {
    els.navMenuBtn.addEventListener('click', () => {
      toggleMenu();
    });
  }

  if (els.navMenuBackdrop) {
    els.navMenuBackdrop.addEventListener('click', () => {
      closeMenu(false);
    });
  }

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
    if (e.key === 'Escape' && menuOpen) {
      e.preventDefault();
      closeMenu(true);
      return;
    }

    const tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.ctrlKey || e.metaKey || e.altKey) {
      return;
    }

    if (document.querySelector('[role="dialog"][aria-modal="true"]:not([hidden])')) {
      return;
    }

    if (e.key === '1') switchView('tasks');
    else if (e.key === '2') switchView('timer');
    else if (e.key === '3') switchView('speed');
    else if (e.key === '4' || e.key === 'c' || e.key === 'C') switchView('calendar');
    else if (e.key === '5' || e.key === 'a' || e.key === 'A') switchView('attendance');
    else if (e.key === 'm' || e.key === 'M') toggleMenu();
  });

  window.showToast = showToast;
  window.AppRouter = { switchView, toggleMenu, closeMenu };

  // Initial route
  const initialHash = window.location.hash.replace('#', '');
  switchView(VIEW_LABELS[initialHash] ? initialHash : 'tasks', false);
})();
