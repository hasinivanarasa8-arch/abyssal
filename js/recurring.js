/**
 * recurring.js — Weekly recurring calendar-only events store.
 * Strictly separate from window.AbyssalTasks / abyssal_tasks_v1.
 */
(function () {
  'use strict';

  const STORAGE_KEY = 'abyssal_recurring_v1';
  const SEED_KEY = 'abyssal_recurring_seed_v1';
  const SEED_VERSION = 'sem2_winter_2026_27_v1';

  const WEEKDAY_LABELS = Object.freeze(['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']);

  // Semester II Timetable — NIT Calicut Winter 2026–27 (EP01), excluding afternoon labs PH1192E & PH1193E
  const DEFAULT_SEED = Object.freeze([
    // Monday (1)
    Object.freeze({
      id: 'sem2-mon-0900-ph1113e',
      weekday: 1,
      startTime: '09:00',
      durationMins: 50,
      title: 'Electromagnetics',
      code: 'PH1113E',
      slot: 'A1',
      instructor: 'Aswathi G',
      kind: 'class',
    }),
    Object.freeze({
      id: 'sem2-mon-1000-ms1001e',
      weekday: 1,
      startTime: '10:00',
      durationMins: 50,
      title: 'Professional Communication',
      code: 'MS1001E',
      slot: 'B1',
      instructor: 'Reju George Mathew',
      kind: 'class',
    }),
    Object.freeze({
      id: 'sem2-mon-1100-ph1112e',
      weekday: 1,
      startTime: '11:00',
      durationMins: 50,
      title: 'Analog Electronics',
      code: 'PH1112E',
      slot: 'C1',
      instructor: 'Lokesh Kumar',
      kind: 'class',
    }),
    // Tuesday (2)
    Object.freeze({
      id: 'sem2-tue-0900-ms1001e',
      weekday: 2,
      startTime: '09:00',
      durationMins: 50,
      title: 'Professional Communication',
      code: 'MS1001E',
      slot: 'B1',
      instructor: 'Reju George Mathew',
      kind: 'class',
    }),
    Object.freeze({
      id: 'sem2-tue-1000-ph1112e',
      weekday: 2,
      startTime: '10:00',
      durationMins: 50,
      title: 'Analog Electronics',
      code: 'PH1112E',
      slot: 'C1',
      instructor: 'Lokesh Kumar',
      kind: 'class',
    }),
    Object.freeze({
      id: 'sem2-tue-1100-ph1111e',
      weekday: 2,
      startTime: '11:00',
      durationMins: 50,
      title: 'Classical Mechanics',
      code: 'PH1111E',
      slot: 'D1',
      instructor: 'Ram Ajor Maurya',
      kind: 'class',
    }),
    Object.freeze({
      id: 'sem2-tue-1200-ma1012e',
      weekday: 2,
      startTime: '12:00',
      durationMins: 50,
      title: 'Mathematics II',
      code: 'MA1012E',
      slot: 'E1+',
      instructor: 'M S Sunitha',
      kind: 'class',
    }),
    // Wednesday (3)
    Object.freeze({
      id: 'sem2-wed-0900-ph1112e',
      weekday: 3,
      startTime: '09:00',
      durationMins: 50,
      title: 'Analog Electronics',
      code: 'PH1112E',
      slot: 'C1',
      instructor: 'Lokesh Kumar',
      kind: 'class',
    }),
    Object.freeze({
      id: 'sem2-wed-1000-ph1111e',
      weekday: 3,
      startTime: '10:00',
      durationMins: 50,
      title: 'Classical Mechanics',
      code: 'PH1111E',
      slot: 'D1',
      instructor: 'Ram Ajor Maurya',
      kind: 'class',
    }),
    Object.freeze({
      id: 'sem2-wed-1100-ma1012e',
      weekday: 3,
      startTime: '11:00',
      durationMins: 50,
      title: 'Mathematics II',
      code: 'MA1012E',
      slot: 'E1',
      instructor: 'M S Sunitha',
      kind: 'class',
    }),
    // Thursday (4)
    Object.freeze({
      id: 'sem2-thu-0900-ph1111e',
      weekday: 4,
      startTime: '09:00',
      durationMins: 50,
      title: 'Classical Mechanics',
      code: 'PH1111E',
      slot: 'D1',
      instructor: 'Ram Ajor Maurya',
      kind: 'class',
    }),
    Object.freeze({
      id: 'sem2-thu-1000-ma1012e',
      weekday: 4,
      startTime: '10:00',
      durationMins: 50,
      title: 'Mathematics II',
      code: 'MA1012E',
      slot: 'E1',
      instructor: 'M S Sunitha',
      kind: 'class',
    }),
    Object.freeze({
      id: 'sem2-thu-1100-ph1113e',
      weekday: 4,
      startTime: '11:00',
      durationMins: 50,
      title: 'Electromagnetics',
      code: 'PH1113E',
      slot: 'A1',
      instructor: 'Aswathi G',
      kind: 'class',
    }),
    // Friday (5)
    Object.freeze({
      id: 'sem2-fri-0900-ma1012e',
      weekday: 5,
      startTime: '09:00',
      durationMins: 50,
      title: 'Mathematics II',
      code: 'MA1012E',
      slot: 'E1',
      instructor: 'M S Sunitha',
      kind: 'class',
    }),
    Object.freeze({
      id: 'sem2-fri-1000-ph1113e',
      weekday: 5,
      startTime: '10:00',
      durationMins: 50,
      title: 'Electromagnetics',
      code: 'PH1113E',
      slot: 'A1',
      instructor: 'Aswathi G',
      kind: 'class',
    }),
    Object.freeze({
      id: 'sem2-fri-1100-ms1001e',
      weekday: 5,
      startTime: '11:00',
      durationMins: 50,
      title: 'Professional Communication',
      code: 'MS1001E',
      slot: 'B1',
      instructor: 'Reju George Mathew',
      kind: 'class',
    }),
  ]);

  let events = [];
  const listeners = new Set();

  function getStorage() {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        return window.localStorage;
      }
      if (typeof localStorage !== 'undefined' && localStorage) {
        return localStorage;
      }
    } catch (_) {
      return null;
    }
    return null;
  }

  function safeGetItem(key) {
    const storage = getStorage();
    if (!storage) return { ok: false, value: null };
    try {
      return { ok: true, value: storage.getItem(key) };
    } catch (_) {
      return { ok: false, value: null };
    }
  }

  function safeSetItem(key, value) {
    const storage = getStorage();
    if (!storage) return false;
    try {
      storage.setItem(key, value);
      return true;
    } catch (_) {
      return false;
    }
  }

  function createId(existingIds) {
    const hasId = (candidate) => {
      if (existingIds) return existingIds.has(candidate);
      return events.some((ev) => ev.id === candidate);
    };

    for (let attempt = 0; attempt < 8; attempt += 1) {
      let candidate = '';
      try {
        if (typeof window !== 'undefined' && window.crypto && typeof window.crypto.randomUUID === 'function') {
          candidate = `rec_${window.crypto.randomUUID()}`;
        } else if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
          candidate = `rec_${crypto.randomUUID()}`;
        }
      } catch (_) {
        candidate = '';
      }
      if (!candidate) {
        candidate = `rec_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
      }
      if (!hasId(candidate)) return candidate;
    }
    return `rec_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`;
  }

  function normalizeWeekday(value) {
    if (typeof value === 'boolean' || value === null || value === undefined) return null;
    if (typeof value === 'string') {
      const trimmed = value.trim();
      if (!/^[0-6]$/.test(trimmed)) return null;
      return Number(trimmed);
    }
    if (typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 6) {
      return value;
    }
    return null;
  }

  function normalizeStartTime(value) {
    if (typeof value !== 'string') return null;
    const match = value.trim().match(/^(\d{1,2}):(\d{2})$/);
    if (!match) return null;
    const hours = Number(match[1]);
    const mins = Number(match[2]);
    if (!Number.isInteger(hours) || !Number.isInteger(mins)) return null;
    if (hours < 0 || hours > 23 || mins < 0 || mins > 59) return null;
    return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
  }

  function normalizeDurationMins(value, fallback) {
    const defaultMins = typeof fallback === 'number' ? fallback : 60;
    if (value === undefined || value === null || value === '') return defaultMins;
    const num = Number(value);
    if (!Number.isFinite(num)) return defaultMins;
    return Math.min(720, Math.max(15, Math.round(num)));
  }

  function normalizeText(value, maxLen) {
    if (typeof value !== 'string') return '';
    return value.trim().slice(0, maxLen);
  }

  function normalizeKind(value) {
    return value === 'class' ? 'class' : 'recurring';
  }

  function sanitizeEvent(raw, opts) {
    if (!raw || typeof raw !== 'object') return null;

    const title = normalizeText(raw.title, 160);
    if (!title) return null;

    const weekday = normalizeWeekday(raw.weekday);
    if (weekday === null) return null;

    const startTime = normalizeStartTime(raw.startTime);
    if (!startTime) return null;

    const defaultDuration = opts && typeof opts.defaultDuration === 'number' ? opts.defaultDuration : 60;
    const durationMins = normalizeDurationMins(raw.durationMins, defaultDuration);
    const code = normalizeText(raw.code, 32);
    const slot = normalizeText(raw.slot, 16);
    const instructor = normalizeText(raw.instructor, 80);
    const kind = normalizeKind(raw.kind);

    const existingIds = opts && opts.existingIds ? opts.existingIds : null;
    let id = normalizeText(raw.id, 80);
    if (!id || (existingIds && existingIds.has(id))) {
      id = createId(existingIds);
    }
    if (existingIds) existingIds.add(id);

    return {
      id,
      weekday,
      startTime,
      durationMins,
      title,
      code,
      slot,
      instructor,
      kind,
    };
  }

  function cloneEvent(ev) {
    return {
      id: ev.id,
      weekday: ev.weekday,
      startTime: ev.startTime,
      durationMins: ev.durationMins,
      title: ev.title,
      code: ev.code,
      slot: ev.slot,
      instructor: ev.instructor,
      kind: ev.kind,
    };
  }

  function compareEventsByTime(a, b) {
    if (a.startTime < b.startTime) return -1;
    if (a.startTime > b.startTime) return 1;
    const titleCmp = a.title.localeCompare(b.title);
    if (titleCmp !== 0) return titleCmp;
    return a.id.localeCompare(b.id);
  }

  function compareAllEvents(a, b) {
    if (a.weekday !== b.weekday) return a.weekday - b.weekday;
    return compareEventsByTime(a, b);
  }

  function buildSeedEvents() {
    return DEFAULT_SEED.map(cloneEvent).sort(compareAllEvents);
  }

  function saveEvents() {
    safeSetItem(STORAGE_KEY, JSON.stringify(events));
  }

  function notifyChange(meta) {
    const snapshot = events.map(cloneEvent);
    listeners.forEach((fn) => {
      try {
        fn(snapshot, meta);
      } catch (_) {
        // ignore listener errors
      }
    });
  }

  function showToast(message) {
    if (typeof window !== 'undefined' && typeof window.showToast === 'function') {
      try {
        window.showToast(message);
      } catch (_) {
        // ignore toast errors
      }
    }
  }

  function parseLocalIsoDate(isoDate) {
    if (typeof isoDate !== 'string') return null;
    const match = isoDate.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!match) return null;
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    const date = new Date(year, month - 1, day);
    if (
      date.getFullYear() !== year ||
      date.getMonth() !== month - 1 ||
      date.getDate() !== day
    ) {
      return null;
    }
    return date;
  }

  function loadEvents() {
    const stored = safeGetItem(STORAGE_KEY);
    if (!stored.ok) {
      events = buildSeedEvents();
      return;
    }

    if (stored.value !== null) {
      try {
        const parsed = JSON.parse(stored.value);
        if (Array.isArray(parsed)) {
          const seenIds = new Set();
          const cleaned = [];
          for (let i = 0; i < parsed.length; i += 1) {
            const entry = sanitizeEvent(parsed[i], { existingIds: seenIds, defaultDuration: 60 });
            if (entry) cleaned.push(entry);
          }
          events = cleaned.sort(compareAllEvents);
          return;
        }
      } catch (_) {
        // fall through to seed check
      }
    }

    const seedState = safeGetItem(SEED_KEY);
    if (!seedState.ok || seedState.value !== SEED_VERSION) {
      events = buildSeedEvents();
      safeSetItem(SEED_KEY, SEED_VERSION);
      saveEvents();
      return;
    }

    events = [];
  }

  function getEvents() {
    return events.map(cloneEvent).sort(compareAllEvents);
  }

  function getEventsForWeekday(weekday) {
    const day = normalizeWeekday(weekday);
    if (day === null) return [];
    return events
      .filter((ev) => ev.weekday === day)
      .map(cloneEvent)
      .sort(compareEventsByTime);
  }

  function getEventsForDate(isoDate) {
    const date = parseLocalIsoDate(isoDate);
    if (!date) return [];
    return getEventsForWeekday(date.getDay());
  }

  function getEventById(id) {
    if (typeof id !== 'string' || !id) return null;
    const found = events.find((ev) => ev.id === id);
    return found ? cloneEvent(found) : null;
  }

  function addEvent(input) {
    if (!input || typeof input !== 'object') return null;

    const existingIds = new Set(events.map((ev) => ev.id));
    const created = sanitizeEvent(
      {
        title: input.title,
        weekday: input.weekday,
        startTime: input.startTime,
        durationMins: input.durationMins,
        code: input.code,
        slot: input.slot,
        instructor: input.instructor,
        kind: input.kind,
      },
      { existingIds, defaultDuration: 60 }
    );

    if (!created) return null;

    events.push(created);
    events.sort(compareAllEvents);
    saveEvents();
    notifyChange({ type: 'add', id: created.id });
    showToast('Recurring event added');
    return cloneEvent(created);
  }

  function removeEvent(id) {
    if (typeof id !== 'string' || !id) return false;
    const idx = events.findIndex((ev) => ev.id === id);
    if (idx === -1) return false;

    events.splice(idx, 1);
    saveEvents();
    notifyChange({ type: 'remove', id });
    showToast('Recurring event removed');
    return true;
  }

  function resetDefaults() {
    events = buildSeedEvents();
    safeSetItem(SEED_KEY, SEED_VERSION);
    saveEvents();
    notifyChange({ type: 'reset' });
    return getEvents();
  }

  function subscribe(fn) {
    if (typeof fn === 'function') listeners.add(fn);
    return () => listeners.delete(fn);
  }

  loadEvents();

  if (typeof window !== 'undefined') {
    window.AbyssalRecurring = {
      WEEKDAY_LABELS,
      getEvents,
      getEventsForWeekday,
      getEventsForDate,
      getEventById,
      addEvent,
      removeEvent,
      resetDefaults,
      subscribe,
    };
  }
})();
