/**
 * attendance.js — NIT Calicut Winter Semester 2026–27 (B.Tech EP01)
 * Self-contained 80% attendance tracker with daily check-in prompts,
 * tri-state session toggles, extra/makeup classes, pinned bottom strip,
 * and per-subject detail modal.
 */
(function () {
  'use strict';

  const STORAGE_KEY = 'abyssal_attendance_v1';
  const SEMESTER_START = '2026-12-29';
  const SEMESTER_END = '2027-04-20';
  const VALID_STATUSES = Object.freeze(['attended', 'missed', 'cancelled']);
  const VALID_STATUS_SET = new Set(VALID_STATUSES);

  const WEEKDAY_SHORT = Object.freeze(['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']);
  const WEEKDAY_LONG = Object.freeze([
    'Sunday',
    'Monday',
    'Tuesday',
    'Wednesday',
    'Thursday',
    'Friday',
    'Saturday',
  ]);
  const MONTH_SHORT = Object.freeze([
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ]);
  const MONTH_LONG = Object.freeze([
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
  ]);
  const DP_DOW = Object.freeze(['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']);

  // Authoritative Academic Calendar — NIT Calicut Winter 2026–27
  const SPECIAL_DAYS = Object.freeze({
    '2026-12-28': Object.freeze({ type: 'event', label: 'Mandatory Physical Reporting' }),
    '2027-01-15': Object.freeze({ type: 'holiday', label: 'Pongal' }),
    '2027-01-26': Object.freeze({ type: 'holiday', label: 'Republic Day' }),
    '2027-02-16': Object.freeze({ type: 'exam', label: 'Mid-Semester Examinations' }),
    '2027-02-17': Object.freeze({ type: 'exam', label: 'Mid-Semester Examinations' }),
    '2027-02-18': Object.freeze({ type: 'exam', label: 'Mid-Semester Examinations' }),
    '2027-02-19': Object.freeze({ type: 'exam', label: 'Mid-Semester Examinations' }),
    '2027-02-20': Object.freeze({ type: 'exam', label: 'Mid-Semester Exam (Optional)' }),
    '2027-02-22': Object.freeze({ type: 'exam', label: 'Mid-Semester Examinations' }),
    '2027-02-23': Object.freeze({ type: 'exam', label: 'Mid-Semester Examinations' }),
    '2027-02-24': Object.freeze({ type: 'exam', label: 'Mid-Semester Examinations' }),
    '2027-02-25': Object.freeze({ type: 'exam', label: 'Mid-Semester Examinations' }),
    '2027-02-26': Object.freeze({ type: 'exam', label: 'Mid-Semester Examinations' }),
    '2027-03-10': Object.freeze({ type: 'holiday', label: 'Eid-Ul-Fitr* (Ramzan)' }),
    '2027-03-19': Object.freeze({ type: 'fest', label: 'Ragam' }),
    '2027-03-20': Object.freeze({ type: 'fest', label: 'Ragam' }),
    '2027-03-21': Object.freeze({ type: 'fest', label: 'Ragam' }),
    '2027-03-26': Object.freeze({ type: 'holiday', label: 'Good Friday' }),
    '2027-04-15': Object.freeze({ type: 'holiday', label: 'Rama Navami' }),
    '2027-04-19': Object.freeze({ type: 'holiday', label: 'Mahavir Jayanti' }),
    '2027-04-21': Object.freeze({ type: 'buffer', label: 'Buffer Day' }),
    '2027-04-22': Object.freeze({ type: 'exam', label: 'End-Semester Examinations' }),
    '2027-04-23': Object.freeze({ type: 'exam', label: 'End-Semester Examinations' }),
    '2027-04-24': Object.freeze({ type: 'exam', label: 'End-Semester Exam (Optional)' }),
    '2027-04-26': Object.freeze({ type: 'exam', label: 'End-Semester Examinations' }),
    '2027-04-27': Object.freeze({ type: 'exam', label: 'End-Semester Examinations' }),
    '2027-04-28': Object.freeze({ type: 'exam', label: 'End-Semester Examinations' }),
    '2027-04-29': Object.freeze({ type: 'exam', label: 'End-Semester Examinations' }),
    '2027-04-30': Object.freeze({ type: 'exam', label: 'End-Semester Examinations' }),
    '2027-05-03': Object.freeze({ type: 'exam', label: 'End-Semester Examinations' }),
    '2027-05-04': Object.freeze({ type: 'exam', label: 'End-Semester Examinations' }),
    '2027-05-05': Object.freeze({ type: 'exam', label: 'End-Semester Examinations' }),
  });

  // Instructional days that still have regular classes but carry an academic note
  const INSTRUCTIONAL_NOTES = Object.freeze({
    '2027-01-08': 'Last date for Add/Drop & Late Registration',
  });

  // Instructional days following a different weekday timetable
  const TIMETABLE_OVERRIDES = Object.freeze({
    '2027-03-29': Object.freeze({
      effectiveWeekday: 5,
      note: "Follows Friday's timetable",
    }),
    '2027-04-20': Object.freeze({
      effectiveWeekday: 5,
      note: "Last instructional day · Follows Friday's timetable",
    }),
  });

  // Authoritative 7-Course Semester II Timetable (EP01)
  const COURSES = Object.freeze([
    Object.freeze({
      code: 'PH1113E',
      title: 'Electromagnetics',
      short: 'Electromagnetics',
      credits: 3,
      slot: 'A1',
      instructor: 'Aswathi G',
      isLab: false,
    }),
    Object.freeze({
      code: 'MS1001E',
      title: 'Professional Communication',
      short: 'Prof. Comm.',
      credits: 3,
      slot: 'B1',
      instructor: 'Reju George Mathew',
      isLab: false,
    }),
    Object.freeze({
      code: 'PH1112E',
      title: 'Analog Electronics',
      short: 'Analog Electronics',
      credits: 3,
      slot: 'C1',
      instructor: 'Lokesh Kumar',
      isLab: false,
    }),
    Object.freeze({
      code: 'PH1111E',
      title: 'Classical Mechanics',
      short: 'Classical Mechanics',
      credits: 3,
      slot: 'D1',
      instructor: 'Ram Ajor Maurya',
      isLab: false,
    }),
    Object.freeze({
      code: 'MA1012E',
      title: 'Mathematics II',
      short: 'Mathematics II',
      credits: 3,
      slot: 'E1+',
      instructor: 'M S Sunitha',
      isLab: false,
    }),
    Object.freeze({
      code: 'PH1192E',
      title: 'Electronics Lab I',
      short: 'Electronics Lab I',
      credits: 2,
      slot: 'P1 Lab',
      instructor: 'Lokesh Kumar',
      isLab: true,
    }),
    Object.freeze({
      code: 'PH1193E',
      title: 'EM Simulation Lab',
      short: 'EM Sim. Lab',
      credits: 2,
      slot: 'S1 Lab',
      instructor: 'Natesan Yogesh',
      isLab: true,
    }),
  ]);

  const COURSE_MAP = Object.freeze(
    COURSES.reduce((acc, course) => {
      acc[course.code] = course;
      return acc;
    }, Object.create(null))
  );

  // Weekly slots keyed by weekday (1 = Mon .. 5 = Fri)
  const WEEKLY_SLOTS = Object.freeze({
    1: Object.freeze([
      Object.freeze({ id: 'mon-0900-ph1113e', startTime: '09:00', endTime: '09:50', courseCode: 'PH1113E', slot: 'A1' }),
      Object.freeze({ id: 'mon-1000-ms1001e', startTime: '10:00', endTime: '10:50', courseCode: 'MS1001E', slot: 'B1' }),
      Object.freeze({ id: 'mon-1100-ph1112e', startTime: '11:00', endTime: '11:50', courseCode: 'PH1112E', slot: 'C1' }),
      Object.freeze({ id: 'mon-1400-ph1192e', startTime: '14:00', endTime: '16:50', courseCode: 'PH1192E', slot: 'P1 Lab' }),
    ]),
    2: Object.freeze([
      Object.freeze({ id: 'tue-0900-ms1001e', startTime: '09:00', endTime: '09:50', courseCode: 'MS1001E', slot: 'B1' }),
      Object.freeze({ id: 'tue-1000-ph1112e', startTime: '10:00', endTime: '10:50', courseCode: 'PH1112E', slot: 'C1' }),
      Object.freeze({ id: 'tue-1100-ph1111e', startTime: '11:00', endTime: '11:50', courseCode: 'PH1111E', slot: 'D1' }),
      Object.freeze({ id: 'tue-1200-ma1012e', startTime: '12:00', endTime: '12:50', courseCode: 'MA1012E', slot: 'E1+' }),
    ]),
    3: Object.freeze([
      Object.freeze({ id: 'wed-0900-ph1112e', startTime: '09:00', endTime: '09:50', courseCode: 'PH1112E', slot: 'C1' }),
      Object.freeze({ id: 'wed-1000-ph1111e', startTime: '10:00', endTime: '10:50', courseCode: 'PH1111E', slot: 'D1' }),
      Object.freeze({ id: 'wed-1100-ma1012e', startTime: '11:00', endTime: '11:50', courseCode: 'MA1012E', slot: 'E1' }),
    ]),
    4: Object.freeze([
      Object.freeze({ id: 'thu-0900-ph1111e', startTime: '09:00', endTime: '09:50', courseCode: 'PH1111E', slot: 'D1' }),
      Object.freeze({ id: 'thu-1000-ma1012e', startTime: '10:00', endTime: '10:50', courseCode: 'MA1012E', slot: 'E1' }),
      Object.freeze({ id: 'thu-1100-ph1113e', startTime: '11:00', endTime: '11:50', courseCode: 'PH1113E', slot: 'A1' }),
      Object.freeze({ id: 'thu-1400-ph1193e', startTime: '14:00', endTime: '16:50', courseCode: 'PH1193E', slot: 'S1 Lab' }),
    ]),
    5: Object.freeze([
      Object.freeze({ id: 'fri-0900-ma1012e', startTime: '09:00', endTime: '09:50', courseCode: 'MA1012E', slot: 'E1' }),
      Object.freeze({ id: 'fri-1000-ph1113e', startTime: '10:00', endTime: '10:50', courseCode: 'PH1113E', slot: 'A1' }),
      Object.freeze({ id: 'fri-1100-ms1001e', startTime: '11:00', endTime: '11:50', courseCode: 'MS1001E', slot: 'B1' }),
    ]),
  });

  // ---- Local Date Helpers (never UTC ISO string parsing) ----

  function pad2(n) {
    return n < 10 ? `0${n}` : String(n);
  }

  function formatLocalISO(date) {
    return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
  }

  function parseLocalISO(iso) {
    if (typeof iso !== 'string') return null;
    const match = iso.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!match) return null;
    const y = Number(match[1]);
    const m = Number(match[2]);
    const d = Number(match[3]);
    if (m < 1 || m > 12 || d < 1 || d > 31) return null;
    const dt = new Date(y, m - 1, d);
    if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) {
      return null;
    }
    return dt;
  }

  function todayISO() {
    return formatLocalISO(new Date());
  }

  function addDaysISO(iso, deltaDays) {
    const dt = parseLocalISO(iso);
    if (!dt) return iso;
    return formatLocalISO(new Date(dt.getFullYear(), dt.getMonth(), dt.getDate() + deltaDays));
  }

  function formatLongDate(iso) {
    const dt = parseLocalISO(iso);
    if (!dt) return iso;
    return `${WEEKDAY_LONG[dt.getDay()]}, ${dt.getDate()} ${MONTH_SHORT[dt.getMonth()]} ${dt.getFullYear()}`;
  }

  function formatShortDate(iso) {
    const dt = parseLocalISO(iso);
    if (!dt) return iso;
    return `${WEEKDAY_SHORT[dt.getDay()]}, ${dt.getDate()} ${MONTH_SHORT[dt.getMonth()]}`;
  }

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatPct(pct) {
    if (pct === null || !Number.isFinite(pct)) return '—';
    return `${pct.toFixed(1)}%`;
  }

  // ---- Build 65 Instructional Days Programmatically ----

  const INSTRUCTIONAL_DAYS = [];
  const INSTRUCTIONAL_DAY_MAP = Object.create(null);
  const SCHEDULED_BY_COURSE = Object.create(null);
  const VALID_SCHEDULED_KEYS = new Set();

  COURSES.forEach((c) => {
    SCHEDULED_BY_COURSE[c.code] = [];
  });

  (function buildAcademicCalendar() {
    const start = parseLocalISO(SEMESTER_START);
    const end = parseLocalISO(SEMESTER_END);
    if (!start || !end) return;

    let dayNumber = 0;
    for (
      let cursor = new Date(start.getFullYear(), start.getMonth(), start.getDate());
      cursor <= end;
      cursor = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate() + 1)
    ) {
      const dow = cursor.getDay();
      if (dow === 0 || dow === 6) continue;
      const iso = formatLocalISO(cursor);
      if (Object.prototype.hasOwnProperty.call(SPECIAL_DAYS, iso)) continue;

      dayNumber += 1;
      const override = TIMETABLE_OVERRIDES[iso] || null;
      const effectiveWeekday = override ? override.effectiveWeekday : dow;
      const slots = WEEKLY_SLOTS[effectiveWeekday] || [];

      const entry = Object.freeze({
        date: iso,
        dayNumber,
        actualWeekday: dow,
        effectiveWeekday,
        overrideNote: override ? override.note : null,
        specialNote: INSTRUCTIONAL_NOTES[iso] || null,
        slots,
      });

      INSTRUCTIONAL_DAYS.push(entry);
      INSTRUCTIONAL_DAY_MAP[iso] = entry;

      for (let i = 0; i < slots.length; i += 1) {
        const slot = slots[i];
        const key = `${iso}::${slot.id}`;
        VALID_SCHEDULED_KEYS.add(key);
        if (SCHEDULED_BY_COURSE[slot.courseCode]) {
          SCHEDULED_BY_COURSE[slot.courseCode].push({
            key,
            date: iso,
            dayNumber,
            slotId: slot.id,
            startTime: slot.startTime,
            endTime: slot.endTime,
            courseCode: slot.courseCode,
            slot: slot.slot,
            isExtra: false,
          });
        }
      }
    }
  })();

  // ---- Storage & Sanitization ----

  let state = {
    version: 1,
    records: Object.create(null),
    extras: [],
  };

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

  function normalizeTime(value) {
    if (typeof value !== 'string') return '';
    const match = value.trim().match(/^(\d{1,2}):(\d{2})$/);
    if (!match) return '';
    const h = Number(match[1]);
    const m = Number(match[2]);
    if (!Number.isInteger(h) || !Number.isInteger(m) || h < 0 || h > 23 || m < 0 || m > 59) {
      return '';
    }
    return `${pad2(h)}:${pad2(m)}`;
  }

  function normalizeNote(value) {
    if (typeof value !== 'string') return '';
    return value.trim().slice(0, 120);
  }

  function normalizeStatus(value) {
    return typeof value === 'string' && VALID_STATUS_SET.has(value) ? value : null;
  }

  function createExtraId(existingSet) {
    for (let attempt = 0; attempt < 8; attempt += 1) {
      let id = '';
      try {
        if (typeof window !== 'undefined' && window.crypto && typeof window.crypto.randomUUID === 'function') {
          id = `ext_${window.crypto.randomUUID()}`;
        }
      } catch (_) {
        id = '';
      }
      if (!id) {
        id = `ext_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
      }
      if (!existingSet || !existingSet.has(id)) return id;
    }
    return `ext_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`;
  }

  function sanitizeLoadedData(raw) {
    const cleanRecords = Object.create(null);
    const cleanExtras = [];

    if (raw && typeof raw === 'object') {
      if (raw.records && typeof raw.records === 'object' && !Array.isArray(raw.records)) {
        const keys = Object.keys(raw.records);
        for (let i = 0; i < keys.length; i += 1) {
          const k = keys[i];
          if (!VALID_SCHEDULED_KEYS.has(k)) continue;
          const status = normalizeStatus(raw.records[k]);
          if (status) cleanRecords[k] = status;
        }
      }

      if (Array.isArray(raw.extras)) {
        const seenIds = new Set();
        for (let i = 0; i < raw.extras.length; i += 1) {
          const item = raw.extras[i];
          if (!item || typeof item !== 'object') continue;
          const date = typeof item.date === 'string' && parseLocalISO(item.date) ? item.date.trim() : null;
          if (!date) continue;
          const courseCode = typeof item.courseCode === 'string' ? item.courseCode.trim() : '';
          if (!COURSE_MAP[courseCode]) continue;

          let id = typeof item.id === 'string' ? item.id.trim().slice(0, 80) : '';
          if (!id || seenIds.has(id)) {
            id = createExtraId(seenIds);
          }
          seenIds.add(id);

          cleanExtras.push({
            id,
            date,
            courseCode,
            startTime: normalizeTime(item.startTime),
            note: normalizeNote(item.note),
            status: normalizeStatus(item.status),
          });
        }
      }
    }

    return {
      version: 1,
      records: cleanRecords,
      extras: cleanExtras,
    };
  }

  function loadState() {
    const storage = getStorage();
    if (!storage) return;
    try {
      const raw = storage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      state = sanitizeLoadedData(parsed);
    } catch (_) {
      state = {
        version: 1,
        records: Object.create(null),
        extras: [],
      };
    }
  }

  function saveState() {
    const storage = getStorage();
    if (!storage) return;
    try {
      const serializableRecords = {};
      const keys = Object.keys(state.records);
      for (let i = 0; i < keys.length; i += 1) {
        serializableRecords[keys[i]] = state.records[keys[i]];
      }
      storage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          version: 1,
          records: serializableRecords,
          extras: state.extras,
        })
      );
    } catch (_) {
      // Ignore quota or privacy mode errors
    }
  }

  // ---- Session Queries & Exact 80% Math ----

  function getDaySessions(iso) {
    const sessions = [];
    const inst = INSTRUCTIONAL_DAY_MAP[iso] || null;
    if (inst) {
      for (let i = 0; i < inst.slots.length; i += 1) {
        const slot = inst.slots[i];
        const key = `${iso}::${slot.id}`;
        sessions.push({
          key,
          date: iso,
          courseCode: slot.courseCode,
          startTime: slot.startTime,
          endTime: slot.endTime,
          slot: slot.slot,
          note: '',
          isExtra: false,
          extraId: null,
          status: state.records[key] || null,
        });
      }
    }

    for (let i = 0; i < state.extras.length; i += 1) {
      const ex = state.extras[i];
      if (ex.date !== iso) continue;
      sessions.push({
        key: `extra::${ex.id}`,
        date: ex.date,
        courseCode: ex.courseCode,
        startTime: ex.startTime || '',
        endTime: '',
        slot: 'Extra',
        note: ex.note || '',
        isExtra: true,
        extraId: ex.id,
        status: ex.status || null,
      });
    }

    sessions.sort((a, b) => {
      const ta = a.startTime || '99:99';
      const tb = b.startTime || '99:99';
      if (ta < tb) return -1;
      if (ta > tb) return 1;
      if (a.isExtra !== b.isExtra) return a.isExtra ? 1 : -1;
      return a.key.localeCompare(b.key);
    });

    return sessions;
  }

  function getDayInfo(isoDate) {
    const dt = parseLocalISO(isoDate);
    if (!dt) return null;
    const iso = formatLocalISO(dt);
    const inst = INSTRUCTIONAL_DAY_MAP[iso] || null;
    const specialDay = SPECIAL_DAYS[iso] || null;
    const inSemester = iso >= SEMESTER_START && iso <= SEMESTER_END;

    return {
      date: iso,
      weekday: dt.getDay(),
      isInstructional: Boolean(inst),
      instructionalDayNumber: inst ? inst.dayNumber : null,
      effectiveWeekday: inst ? inst.effectiveWeekday : dt.getDay(),
      overrideNote: inst ? inst.overrideNote : null,
      specialDay,
      specialNote: inst ? inst.specialNote : null,
      inSemester,
      sessions: getDaySessions(iso),
    };
  }

  function computeCourseStats(course) {
    const scheduled = SCHEDULED_BY_COURSE[course.code] || [];
    let attended = 0;
    let missed = 0;
    let cancelled = 0;
    let unmarkedRemaining = 0;

    for (let i = 0; i < scheduled.length; i += 1) {
      const st = state.records[scheduled[i].key] || null;
      if (st === 'attended') attended += 1;
      else if (st === 'missed') missed += 1;
      else if (st === 'cancelled') cancelled += 1;
      else unmarkedRemaining += 1;
    }

    let extraCount = 0;
    for (let i = 0; i < state.extras.length; i += 1) {
      const ex = state.extras[i];
      if (ex.courseCode !== course.code) continue;
      extraCount += 1;
      const st = ex.status || null;
      if (st === 'attended') attended += 1;
      else if (st === 'missed') missed += 1;
      else if (st === 'cancelled') cancelled += 1;
      else unmarkedRemaining += 1;
    }

    const conducted = attended + missed;
    const pct = conducted > 0 ? (attended / conducted) * 100 : null;
    const isSafe = conducted === 0 ? true : 5 * attended >= 4 * conducted;
    const mustAttendNext = conducted > 0 && !isSafe ? 4 * conducted - 5 * attended : 0;
    const effectiveSemTotal = conducted + unmarkedRemaining;
    const maxSemMisses = Math.floor(effectiveSemTotal / 5);
    const semMissesLeft = maxSemMisses - missed;
    const rawCanMissNow = Math.floor((5 * attended - 4 * conducted) / 4);
    const canMissNow = Math.max(0, Math.min(rawCanMissNow, unmarkedRemaining, semMissesLeft));
    const maxPossiblePct =
      effectiveSemTotal > 0 ? ((attended + unmarkedRemaining) / effectiveSemTotal) * 100 : null;

    let statusClass = 'is-safe';
    if (conducted === 0) statusClass = 'is-empty';
    else if (!isSafe) statusClass = 'is-danger';
    else if (canMissNow === 0 && missed > 0) statusClass = 'is-warn';

    return {
      course,
      scheduledTotal: scheduled.length,
      extraCount,
      attended,
      missed,
      cancelled,
      conducted,
      pct,
      isSafe,
      canMissNow,
      mustAttendNext,
      unmarkedRemaining,
      effectiveSemTotal,
      maxSemMisses,
      semMissesLeft,
      maxPossiblePct,
      statusClass,
    };
  }

  function computePendingInfo(today) {
    const todaySessions = getDaySessions(today);
    let todayLogged = 0;
    let todayPending = 0;
    for (let i = 0; i < todaySessions.length; i += 1) {
      if (todaySessions[i].status) todayLogged += 1;
      else todayPending += 1;
    }

    const pendingDatesSet = new Set();
    let earlierPendingCount = 0;

    for (let i = 0; i < INSTRUCTIONAL_DAYS.length; i += 1) {
      const day = INSTRUCTIONAL_DAYS[i];
      if (day.date >= today) break;
      for (let j = 0; j < day.slots.length; j += 1) {
        const key = `${day.date}::${day.slots[j].id}`;
        if (!state.records[key]) {
          earlierPendingCount += 1;
          pendingDatesSet.add(day.date);
        }
      }
    }

    for (let i = 0; i < state.extras.length; i += 1) {
      const ex = state.extras[i];
      if (ex.date < today && !ex.status) {
        earlierPendingCount += 1;
        pendingDatesSet.add(ex.date);
      }
    }

    const pendingPastDates = Array.from(pendingDatesSet).sort();
    const hasPendingCheckin = todayPending > 0 || earlierPendingCount > 0;

    return {
      todayTotal: todaySessions.length,
      todayLogged,
      todayPending,
      earlierPendingCount,
      earlierPendingDays: pendingPastDates.length,
      latestPendingPastDate: pendingPastDates.length > 0 ? pendingPastDates[pendingPastDates.length - 1] : null,
      hasPendingCheckin,
    };
  }

  function getStats() {
    const courses = COURSES.map(computeCourseStats);
    let totalAttended = 0;
    let totalMissed = 0;
    let totalCancelled = 0;
    let belowCount = 0;

    for (let i = 0; i < courses.length; i += 1) {
      totalAttended += courses[i].attended;
      totalMissed += courses[i].missed;
      totalCancelled += courses[i].cancelled;
      if (courses[i].conducted > 0 && !courses[i].isSafe) {
        belowCount += 1;
      }
    }

    const totalConducted = totalAttended + totalMissed;
    const overallPct = totalConducted > 0 ? (totalAttended / totalConducted) * 100 : null;
    const pending = computePendingInfo(todayISO());

    return {
      courses,
      overall: {
        totalAttended,
        totalMissed,
        totalCancelled,
        totalConducted,
        overallPct,
        belowCount,
      },
      pending,
    };
  }

  // ---- Mutations ----

  function setSessionStatus(sessionKey, nextStatus, toggleOffIfSame) {
    const status = normalizeStatus(nextStatus);
    if (sessionKey.startsWith('extra::')) {
      const extraId = sessionKey.slice(7);
      const found = state.extras.find((ex) => ex.id === extraId);
      if (!found) return false;
      const updated = toggleOffIfSame && found.status === status ? null : status;
      if (found.status === updated) return false;
      found.status = updated;
      saveState();
      return true;
    }

    if (!VALID_SCHEDULED_KEYS.has(sessionKey)) return false;
    const current = state.records[sessionKey] || null;
    const updated = toggleOffIfSame && current === status ? null : status;
    if (current === updated) return false;
    if (updated) state.records[sessionKey] = updated;
    else delete state.records[sessionKey];
    saveState();
    return true;
  }

  function markAllForDay(iso, status) {
    const sessions = getDaySessions(iso);
    if (sessions.length === 0) return false;
    const normalized = status === null ? null : normalizeStatus(status);
    let changed = false;
    for (let i = 0; i < sessions.length; i += 1) {
      const s = sessions[i];
      if (s.isExtra) {
        const found = state.extras.find((ex) => ex.id === s.extraId);
        if (found && found.status !== normalized) {
          found.status = normalized;
          changed = true;
        }
      } else {
        const current = state.records[s.key] || null;
        if (current !== normalized) {
          if (normalized) state.records[s.key] = normalized;
          else delete state.records[s.key];
          changed = true;
        }
      }
    }
    if (changed) saveState();
    return changed;
  }

  function addExtraSession(dateISO, courseCode, startTime, note) {
    if (!parseLocalISO(dateISO) || !COURSE_MAP[courseCode]) return null;
    const existingIds = new Set(state.extras.map((ex) => ex.id));
    const created = {
      id: createExtraId(existingIds),
      date: dateISO,
      courseCode,
      startTime: normalizeTime(startTime),
      note: normalizeNote(note),
      status: null,
    };
    state.extras.push(created);
    saveState();
    return created;
  }

  function removeExtraSession(extraId) {
    const idx = state.extras.findIndex((ex) => ex.id === extraId);
    if (idx === -1) return false;
    state.extras.splice(idx, 1);
    saveState();
    return true;
  }

  function findAdjacentInstructionalDate(iso, direction) {
    if (direction < 0) {
      for (let i = INSTRUCTIONAL_DAYS.length - 1; i >= 0; i -= 1) {
        if (INSTRUCTIONAL_DAYS[i].date < iso) return INSTRUCTIONAL_DAYS[i].date;
      }
      return null;
    }
    for (let i = 0; i < INSTRUCTIONAL_DAYS.length; i += 1) {
      if (INSTRUCTIONAL_DAYS[i].date > iso) return INSTRUCTIONAL_DAYS[i].date;
    }
    return null;
  }

  // ---- UI State & DOM ----

  let selectedDate = todayISO();
  let lastTodayISO = selectedDate;
  let extraFormOpen = false;
  let datePickerOpen = false;
  let datePickerAnchorRatio = 0.5;
  const initialSelectedDt = parseLocalISO(selectedDate) || new Date();
  let pickerYear = initialSelectedDt.getFullYear();
  let pickerMonth = initialSelectedDt.getMonth();
  let lastWeekClickAt = 0;
  let lastWeekClickIso = '';
  let activeModalCourse = null;
  let previouslyFocusedEl = null;
  let viewBound = false;
  let modalBound = false;
  let backdropBound = false;
  let globalBound = false;

  function syncPickerToSelected() {
    const dt = parseLocalISO(selectedDate) || new Date();
    pickerYear = dt.getFullYear();
    pickerMonth = dt.getMonth();
  }

  function shiftPickerMonth(delta) {
    const shifted = new Date(pickerYear, pickerMonth + delta, 1);
    pickerYear = shifted.getFullYear();
    pickerMonth = shifted.getMonth();
    render();
    const { view } = getEls();
    if (view) {
      const btn = view.querySelector(`[data-att-dp="${delta < 0 ? 'prev-month' : 'next-month'}"]`);
      if (btn && typeof btn.focus === 'function') btn.focus();
    }
  }

  function closeDatePicker() {
    if (!datePickerOpen) return;
    datePickerOpen = false;
    render();
  }

  function updateDatePickerAnchor(event, fallbackEl) {
    const { view } = getEls();
    const wrap = view && view.querySelector('.att-week-strip-wrap');
    if (!wrap) return;
    const wrapRect = wrap.getBoundingClientRect();
    if (!wrapRect.width) return;
    let clientX = event && typeof event.clientX === 'number' && event.clientX > 0 ? event.clientX : null;
    if (clientX === null && fallbackEl && typeof fallbackEl.getBoundingClientRect === 'function') {
      const r = fallbackEl.getBoundingClientRect();
      clientX = r.left + r.width * 0.5;
    }
    if (clientX === null) return;
    datePickerAnchorRatio = Math.max(0, Math.min(1, (clientX - wrapRect.left) / wrapRect.width));
  }

  function positionDatePopover() {
    if (!datePickerOpen) return;
    const { view } = getEls();
    if (!view) return;
    const wrap = view.querySelector('.att-week-strip-wrap');
    const pop = view.querySelector('.att-date-popover');
    if (!wrap || !pop) return;
    const wrapW = wrap.clientWidth;
    const popW = pop.offsetWidth;
    if (!wrapW || !popW) return;
    const rawLeft = datePickerAnchorRatio * wrapW - popW * 0.5;
    const clampedLeft = Math.max(0, Math.min(Math.max(0, wrapW - popW), rawLeft));
    pop.style.left = `${Math.round(clampedLeft)}px`;
  }

  function getEls() {
    return {
      view: document.getElementById('view-attendance'),
      navDot: document.getElementById('attendanceNavDot'),
      navMenuDot: document.getElementById('navMenuDot'),
      modalBackdrop: document.getElementById('attendanceModalBackdrop'),
      modal: document.getElementById('attendanceModal'),
    };
  }

  function updateNavDot(pendingInfo) {
    const { navDot, navMenuDot } = getEls();
    if (!navDot && !navMenuDot) return;
    const pending = pendingInfo || computePendingInfo(todayISO());

    if (navDot) {
      navDot.hidden = !pending.hasPendingCheckin;
      const parentBtn = navDot.closest('button');
      if (parentBtn) {
        if (pending.todayPending > 0) {
          parentBtn.title = `${pending.todayPending} unmarked ${pending.todayPending === 1 ? 'class' : 'classes'} today`;
        } else if (pending.earlierPendingCount > 0) {
          parentBtn.title = `${pending.earlierPendingCount} earlier ${pending.earlierPendingCount === 1 ? 'class' : 'classes'} pending check-in`;
        } else {
          parentBtn.removeAttribute('title');
        }
      }
    }

    if (navMenuDot) {
      navMenuDot.hidden = !pending.hasPendingCheckin;
    }
  }

  // ---- SVG Snippets ----

  const SVG_CHEVRON_LEFT =
    '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M10 3.5L5.5 8L10 12.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const SVG_CHEVRON_RIGHT =
    '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M6 3.5L10.5 8L6 12.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const SVG_CHECK =
    '<svg width="12" height="12" viewBox="0 0 14 14" fill="none" aria-hidden="true"><path d="M2.6 7.3L5.6 10.2L11.4 3.8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const SVG_CROSS =
    '<svg width="11" height="11" viewBox="0 0 14 14" fill="none" aria-hidden="true"><path d="M3.5 3.5L10.5 10.5M10.5 3.5L3.5 10.5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>';
  const SVG_MINUS =
    '<svg width="11" height="11" viewBox="0 0 14 14" fill="none" aria-hidden="true"><path d="M3.2 7H10.8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
  const SVG_CLOSE =
    '<svg width="16" height="16" viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M5 5l10 10M15 5L5 15" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';

  function renderCheckGlyph(status) {
    if (status === 'attended') return SVG_CHECK;
    if (status === 'missed') return SVG_CROSS;
    if (status === 'cancelled') return SVG_MINUS;
    return '';
  }

  function getDateDotClass(iso, today) {
    const sessions = getDaySessions(iso);
    if (sessions.length === 0) return null;
    let logged = 0;
    for (let j = 0; j < sessions.length; j += 1) {
      if (sessions[j].status) logged += 1;
    }
    if (logged === sessions.length) return 'is-complete';
    if (logged > 0) return 'is-partial';
    if (iso > today) return 'is-future';
    return 'is-pending';
  }

  function renderDatePopover(today) {
    const firstOfMonth = new Date(pickerYear, pickerMonth, 1);
    const firstDow = firstOfMonth.getDay();
    const leadDays = firstDow === 0 ? 6 : firstDow - 1;
    const daysInMonth = new Date(pickerYear, pickerMonth + 1, 0).getDate();
    const totalCells = Math.ceil((leadDays + daysInMonth) / 7) * 7;

    const dowHtml = DP_DOW.map((d) => `<span>${d}</span>`).join('');
    const cells = [];
    for (let i = 0; i < totalCells; i += 1) {
      const cellDate = new Date(pickerYear, pickerMonth, 1 - leadDays + i);
      const iso = formatLocalISO(cellDate);
      const isOutside = cellDate.getMonth() !== pickerMonth;
      const inst = INSTRUCTIONAL_DAY_MAP[iso] || null;
      const dotClass = getDateDotClass(iso, today);

      const cls = ['att-dp-day'];
      if (isOutside) cls.push('is-outside');
      if (iso === selectedDate) cls.push('is-selected');
      if (iso === today) cls.push('is-today');
      if (!inst) cls.push('is-non-inst');

      cells.push(
        `<button type="button" class="${cls.join(' ')}" data-att-dp-date="${iso}" aria-label="${esc(formatLongDate(iso))}"${
          iso === selectedDate ? ' aria-current="date"' : ''
        }>` +
          `<span class="att-dp-num">${cellDate.getDate()}</span>` +
          (dotClass ? `<span class="att-dp-dot ${dotClass}" aria-hidden="true"></span>` : '') +
        `</button>`
      );
    }

    return (
      `<div class="att-date-popover" role="dialog" aria-label="Choose date">` +
        `<div class="att-dp-head">` +
          `<button type="button" class="att-dp-nav" data-att-dp="prev-month" aria-label="Previous month">${SVG_CHEVRON_LEFT}</button>` +
          `<span class="att-dp-month">${esc(MONTH_LONG[pickerMonth])} ${pickerYear}</span>` +
          `<button type="button" class="att-dp-nav" data-att-dp="next-month" aria-label="Next month">${SVG_CHEVRON_RIGHT}</button>` +
          `<button type="button" class="att-dp-today" data-att-action="today">Today</button>` +
        `</div>` +
        `<div class="att-dp-dow" aria-hidden="true">${dowHtml}</div>` +
        `<div class="att-dp-grid">${cells.join('')}</div>` +
      `</div>`
    );
  }

  function renderWeekStrip(today) {
    const dt = parseLocalISO(selectedDate) || new Date();
    const dow = dt.getDay();
    const offsetToMon = dow === 0 ? -6 : 1 - dow;
    const mondayISO = addDaysISO(selectedDate, offsetToMon);

    const buttons = [];
    for (let i = 0; i < 5; i += 1) {
      const iso = addDaysISO(mondayISO, i);
      const dayDt = parseLocalISO(iso);
      const inst = INSTRUCTIONAL_DAY_MAP[iso] || null;
      const dotClass = getDateDotClass(iso, today) || 'is-holiday';

      const cls = ['att-week-day'];
      if (iso === selectedDate) cls.push('is-selected');
      if (iso === today) cls.push('is-today');
      if (!inst) cls.push('is-non-inst');

      buttons.push(
        `<button type="button" class="${cls.join(' ')}" data-att-date="${iso}" aria-label="${esc(formatLongDate(iso))}"${
          iso === selectedDate ? ' aria-current="date"' : ''
        }>` +
          `<span class="att-week-dow">${WEEKDAY_SHORT[i + 1]}</span>` +
          `<span class="att-week-num">${dayDt ? dayDt.getDate() : ''}</span>` +
          `<span class="att-week-dot ${dotClass}" aria-hidden="true"></span>` +
        `</button>`
      );
    }

    return (
      `<div class="att-week-strip-wrap">` +
        `<button type="button" class="att-week-arrow" data-att-action="prev-week" aria-label="Previous week">${SVG_CHEVRON_LEFT}</button>` +
        `<div class="att-week-strip" role="group" aria-label="Week days" title="Double-click to pick any date">${buttons.join('')}</div>` +
        `<button type="button" class="att-week-arrow" data-att-action="next-week" aria-label="Next week">${SVG_CHEVRON_RIGHT}</button>` +
        (datePickerOpen ? renderDatePopover(today) : '') +
      `</div>`
    );
  }

  function renderExtraForm() {
    if (!extraFormOpen) return '';
    const options = COURSES.map(
      (c) => `<option value="${esc(c.code)}">${esc(c.code)} — ${esc(c.title)}</option>`
    ).join('');

    return (
      `<form class="att-extra-form" data-att-extra-form autocomplete="off">` +
        `<select name="courseCode" class="att-extra-select" aria-label="Course">${options}</select>` +
        `<input type="time" name="startTime" class="att-extra-time" value="17:00" aria-label="Start time" />` +
        `<input type="text" name="note" class="att-extra-note" maxlength="120" placeholder="Optional note (e.g. makeup class)" aria-label="Note" />` +
        `<button type="submit" class="att-extra-submit">Add</button>` +
        `<button type="button" class="att-bulk-btn att-bulk-btn--muted" data-att-action="toggle-extra">Cancel</button>` +
      `</form>`
    );
  }

  function renderSessionRow(session) {
    const course = COURSE_MAP[session.courseCode];
    if (!course) return '';

    const statusCls = session.status ? `is-${session.status}` : 'is-unmarked';
    const timeLabel = session.isExtra
      ? session.startTime || 'Extra'
      : `${session.startTime} – ${session.endTime}`;

    const badges = [];
    if (course.isLab) badges.push('<span class="att-badge att-badge--lab">Lab</span>');
    if (session.isExtra) badges.push('<span class="att-badge att-badge--extra">Extra</span>');

    const metaParts = [course.code];
    if (!session.isExtra && session.slot) metaParts.push(session.slot);
    metaParts.push(course.instructor);
    if (session.isExtra && session.note) metaParts.push(session.note);

    const removeBtn = session.isExtra
      ? `<button type="button" class="att-extra-remove" data-att-remove-extra="${esc(session.extraId)}" aria-label="Remove extra class" title="Remove extra class">${SVG_CROSS}</button>`
      : '';

    return (
      `<div class="att-row ${statusCls}">` +
        `<button type="button" class="att-check" data-att-check="${esc(session.key)}" aria-label="Toggle attended for ${esc(course.title)}" aria-pressed="${
          session.status === 'attended' ? 'true' : 'false'
        }">${renderCheckGlyph(session.status)}</button>` +
        `<div class="att-time">${esc(timeLabel)}</div>` +
        `<div class="att-info">` +
          `<div class="att-subject">${esc(course.title)}${badges.length ? ' ' + badges.join(' ') : ''}</div>` +
          `<div class="att-meta">${esc(metaParts.join(' · '))}</div>` +
        `</div>` +
        `<div class="att-state-group" role="group" aria-label="Attendance status for ${esc(course.title)}">` +
          `<button type="button" class="att-state-btn att-state-btn--attended${
            session.status === 'attended' ? ' is-active' : ''
          }" data-att-set="${esc(session.key)}" data-status="attended">Attended</button>` +
          `<button type="button" class="att-state-btn att-state-btn--missed${
            session.status === 'missed' ? ' is-active' : ''
          }" data-att-set="${esc(session.key)}" data-status="missed">Missed</button>` +
          `<button type="button" class="att-state-btn att-state-btn--cancelled${
            session.status === 'cancelled' ? ' is-active' : ''
          }" data-att-set="${esc(session.key)}" data-status="cancelled">Cancelled</button>` +
          removeBtn +
        `</div>` +
      `</div>`
    );
  }

  function renderEmptyDay(dayInfo) {
    let heading = 'No classes scheduled';
    let desc = 'You can still add an extra or makeup class for this day.';

    if (dayInfo.specialDay) {
      heading = dayInfo.specialDay.label;
      if (dayInfo.specialDay.type === 'holiday') {
        desc = 'Institute holiday — no scheduled classes.';
      } else if (dayInfo.specialDay.type === 'exam') {
        desc = 'Examination period — no regular classes scheduled.';
      } else if (dayInfo.specialDay.type === 'fest') {
        desc = 'Campus festival — no scheduled classes.';
      } else if (dayInfo.specialDay.type === 'buffer') {
        desc = 'Buffer day ahead of end-semester examinations.';
      } else {
        desc = 'Academic calendar event — regular classes begin Tue, 29 Dec 2026.';
      }
    } else if (dayInfo.date < SEMESTER_START) {
      heading = 'Before semester';
      desc = 'Winter 2026–27 classes begin on Tue, 29 Dec 2026.';
    } else if (dayInfo.date > SEMESTER_END) {
      heading = 'After semester';
      desc = 'Regular classes for Winter 2026–27 concluded on Tue, 20 Apr 2027.';
    } else if (dayInfo.weekday === 0 || dayInfo.weekday === 6) {
      heading = 'Weekend';
      desc = 'No regular classes scheduled. Use + Extra class to record a makeup session.';
    }

    const prevInst = findAdjacentInstructionalDate(dayInfo.date, -1);
    const nextInst = findAdjacentInstructionalDate(dayInfo.date, 1);

    return (
      `<div class="att-empty-day">` +
        `<h3 class="att-empty-title">${esc(heading)}</h3>` +
        `<p class="att-empty-desc">${esc(desc)}</p>` +
        `<div class="att-empty-actions">` +
          `<button type="button" class="att-bulk-btn" data-att-action="prev-inst"${
            prevInst ? '' : ' disabled'
          }>Previous class day</button>` +
          `<button type="button" class="att-bulk-btn" data-att-action="next-inst"${
            nextInst ? '' : ' disabled'
          }>Next class day</button>` +
        `</div>` +
      `</div>`
    );
  }

  function renderBottomReminder(stats) {
    const overall = stats.overall;
    let overallHtml = '';
    if (overall.totalConducted > 0) {
      const alertHtml =
        overall.belowCount > 0
          ? ` <span class="att-reminder-alert">${overall.belowCount} below 80%</span>`
          : '';
      overallHtml = `Overall ${formatPct(overall.overallPct)}${alertHtml}`;
    }

    const cards = stats.courses
      .map((s) => {
        const fillWidth = s.pct !== null ? Math.min(100, Math.max(0, s.pct)).toFixed(1) : '0';
        let hint = '';
        if (s.conducted === 0) {
          hint = `0/0 · ${s.effectiveSemTotal} sem`;
        } else if (!s.isSafe) {
          hint = `${s.attended}/${s.conducted} · Need ${s.mustAttendNext}`;
        } else if (s.canMissNow === 0 && s.missed === 0) {
          const semLeft = s.semMissesLeft >= 0 ? s.semMissesLeft : 0;
          hint = `${s.attended}/${s.conducted} · ${semLeft} left sem`;
        } else if (s.canMissNow === 0) {
          hint = `${s.attended}/${s.conducted} · On 80% edge`;
        } else {
          const semLeft = s.semMissesLeft >= 0 ? s.semMissesLeft : 0;
          hint = `${s.attended}/${s.conducted} · Skip ${s.canMissNow} (${semLeft} sem)`;
        }

        return (
          `<button type="button" class="att-subj-item ${s.statusClass}" data-att-course="${esc(s.course.code)}">` +
            `<span class="att-subj-top">` +
              `<span class="att-subj-code">${esc(s.course.code)}</span>` +
              `<span class="att-subj-pct">${esc(formatPct(s.pct))}</span>` +
            `</span>` +
            `<span class="att-subj-name">${esc(s.course.short)}</span>` +
            `<span class="att-subj-bar" aria-hidden="true">` +
              `<span class="att-subj-fill" style="width:${fillWidth}%"></span>` +
              `<span class="att-subj-marker"></span>` +
            `</span>` +
            `<span class="att-subj-hint">${esc(hint)}</span>` +
          `</button>`
        );
      })
      .join('');

    return (
      `<aside class="att-bottom-reminder" aria-label="Per-subject attendance summary">` +
        `<div class="att-reminder-head">` +
          `<span class="att-reminder-title">80% target</span>` +
          `<span class="att-reminder-overall">${overallHtml}</span>` +
        `</div>` +
        `<div class="att-subject-grid">${cards}</div>` +
      `</aside>`
    );
  }

  function renderModal() {
    const { modal, modalBackdrop } = getEls();
    if (!modal || !activeModalCourse) return;
    const course = COURSE_MAP[activeModalCourse];
    if (!course) {
      closeModal();
      return;
    }

    const s = computeCourseStats(course);
    const today = todayISO();

    let advice = '';
    if (s.conducted === 0) {
      advice = `No classes conducted yet. Across ${s.effectiveSemTotal} scheduled sessions this semester, you can miss up to ${s.maxSemMisses} and stay at or above 80%.`;
    } else if (s.semMissesLeft < 0) {
      if (s.unmarkedRemaining === 0) {
        advice = `Semester classes are complete — final attendance is ${formatPct(s.pct)} (below the 80% target).`;
      } else {
        const remNoun = s.unmarkedRemaining === 1 ? 'session' : 'sessions';
        advice = `Even by attending all ${s.unmarkedRemaining} remaining ${remNoun}, the maximum reachable attendance is ${formatPct(s.maxPossiblePct)} (below 80%).`;
      }
    } else if (!s.isSafe) {
      const clsNoun = s.mustAttendNext === 1 ? 'class' : 'classes';
      const semNote = ` (${s.semMissesLeft} semester ${s.semMissesLeft === 1 ? 'miss' : 'misses'} remaining in budget)`;
      advice = `Attend the next ${s.mustAttendNext} ${clsNoun} consecutively to climb back to 80%${semNote}.`;
    } else if (s.canMissNow === 0) {
      const semLeft = Math.max(0, s.semMissesLeft);
      advice = `Right on the 80% edge — attend the next class before skipping any (${semLeft} ${semLeft === 1 ? 'miss' : 'misses'} remaining across the full semester).`;
    } else {
      const nowNoun = s.canMissNow === 1 ? 'class' : 'classes';
      const semLeft = Math.max(0, s.semMissesLeft);
      advice = `You can miss ${s.canMissNow} more ${nowNoun} right now and stay at or above 80% (${semLeft} ${semLeft === 1 ? 'miss' : 'misses'} remaining across the full semester).`;
    }

    // Collect course history: scheduled up to today + logged future + all extras
    const history = [];
    const scheduled = SCHEDULED_BY_COURSE[course.code] || [];
    for (let i = 0; i < scheduled.length; i += 1) {
      const item = scheduled[i];
      const st = state.records[item.key] || null;
      if (item.date <= today || st) {
        history.push({
          key: item.key,
          date: item.date,
          startTime: item.startTime,
          endTime: item.endTime,
          isExtra: false,
          note: '',
          status: st,
        });
      }
    }

    for (let i = 0; i < state.extras.length; i += 1) {
      const ex = state.extras[i];
      if (ex.courseCode !== course.code) continue;
      history.push({
        key: `extra::${ex.id}`,
        date: ex.date,
        startTime: ex.startTime || '',
        endTime: '',
        isExtra: true,
        note: ex.note || '',
        status: ex.status || null,
      });
    }

    history.sort((a, b) => {
      if (a.date > b.date) return -1;
      if (a.date < b.date) return 1;
      const ta = a.startTime || '00:00';
      const tb = b.startTime || '00:00';
      if (ta > tb) return -1;
      if (ta < tb) return 1;
      return b.key.localeCompare(a.key);
    });

    const historyHtml =
      history.length === 0
        ? `<p class="att-hist-empty">No sessions held or logged yet for this course.</p>`
        : history
            .map((h) => {
              const statusCls = h.status ? `is-${h.status}` : 'is-unmarked';
              const timeStr = h.startTime ? ` · ${h.startTime}` : '';
              const extraTag = h.isExtra ? ' <span class="att-badge att-badge--extra">Extra</span>' : '';
              const noteHtml = h.note ? `<span class="att-hist-note">${esc(h.note)}</span>` : '';
              return (
                `<div class="att-hist-row ${statusCls}">` +
                  `<div class="att-hist-meta">` +
                    `<div class="att-hist-date">${esc(formatShortDate(h.date))}${esc(timeStr)}${extraTag}</div>` +
                    noteHtml +
                  `</div>` +
                  `<div class="att-hist-actions" role="group" aria-label="Status for ${esc(formatShortDate(h.date))}">` +
                    `<button type="button" class="att-hist-btn${
                      h.status === 'attended' ? ' is-active' : ''
                    }" data-att-set="${esc(h.key)}" data-status="attended">Attended</button>` +
                    `<button type="button" class="att-hist-btn${
                      h.status === 'missed' ? ' is-active' : ''
                    }" data-att-set="${esc(h.key)}" data-status="missed">Missed</button>` +
                    `<button type="button" class="att-hist-btn${
                      h.status === 'cancelled' ? ' is-active' : ''
                    }" data-att-set="${esc(h.key)}" data-status="cancelled">Cancelled</button>` +
                  `</div>` +
                `</div>`
              );
            })
            .join('');

    const semLeftDisplay = s.semMissesLeft >= 0 ? String(s.semMissesLeft) : 'Over budget';

    const prevHistoryEl = modal.querySelector('.att-modal-history');
    const prevScrollTop = prevHistoryEl ? prevHistoryEl.scrollTop : 0;

    modal.innerHTML =
      `<div class="modal-header">` +
        `<div class="att-modal-title-wrap">` +
          `<h2 id="attModalTitle" class="modal-title">${esc(course.title)}</h2>` +
          `<div class="att-modal-sub">${esc(course.code)} · ${esc(course.slot)} · ${esc(course.instructor)} · ${course.credits} cr</div>` +
        `</div>` +
        `<button type="button" id="attModalCloseBtn" class="modal-close-btn" data-att-modal-close aria-label="Close">${SVG_CLOSE}</button>` +
      `</div>` +
      `<div class="att-modal-stats">` +
        `<div class="att-modal-stat ${s.statusClass}"><span class="att-modal-stat-val">${esc(formatPct(s.pct))}</span><span class="att-modal-stat-lbl">Current</span></div>` +
        `<div class="att-modal-stat"><span class="att-modal-stat-val">${s.attended}</span><span class="att-modal-stat-lbl">Attended</span></div>` +
        `<div class="att-modal-stat"><span class="att-modal-stat-val">${s.missed}</span><span class="att-modal-stat-lbl">Missed</span></div>` +
        `<div class="att-modal-stat"><span class="att-modal-stat-val">${s.cancelled}</span><span class="att-modal-stat-lbl">Cancelled</span></div>` +
        `<div class="att-modal-stat${s.semMissesLeft < 0 ? ' is-danger' : ''}"><span class="att-modal-stat-val">${esc(semLeftDisplay)}</span><span class="att-modal-stat-lbl">Sem misses left</span></div>` +
      `</div>` +
      `<p class="att-modal-advice ${s.statusClass}">${esc(advice)}</p>` +
      `<div class="att-modal-history">${historyHtml}</div>`;

    if (prevScrollTop > 0) {
      const nextHistoryEl = modal.querySelector('.att-modal-history');
      if (nextHistoryEl) nextHistoryEl.scrollTop = prevScrollTop;
    }

    if (modalBackdrop) modalBackdrop.hidden = false;
    modal.hidden = false;
  }

  function openModal(courseCode) {
    if (!COURSE_MAP[courseCode]) return;
    if (datePickerOpen) {
      datePickerOpen = false;
      const { view } = getEls();
      const pop = view ? view.querySelector('.att-date-popover') : null;
      if (pop) pop.remove();
    }
    if (!activeModalCourse) {
      previouslyFocusedEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    }
    activeModalCourse = courseCode;
    renderModal();

    const closeBtn = document.getElementById('attModalCloseBtn');
    if (closeBtn) {
      closeBtn.focus();
    } else {
      const { modal } = getEls();
      if (modal) {
        if (!modal.hasAttribute('tabindex')) modal.setAttribute('tabindex', '-1');
        modal.focus();
      }
    }
  }

  function closeModal() {
    const { modal, modalBackdrop, view } = getEls();
    const closedCourse = activeModalCourse;
    const toRestore = previouslyFocusedEl;
    previouslyFocusedEl = null;
    activeModalCourse = null;
    if (datePickerOpen) {
      datePickerOpen = false;
      const pop = view ? view.querySelector('.att-date-popover') : null;
      if (pop) pop.remove();
    }
    if (modalBackdrop) modalBackdrop.hidden = true;
    if (modal) modal.hidden = true;
    if (toRestore && toRestore.isConnected && typeof toRestore.focus === 'function') {
      toRestore.focus();
    } else if (closedCourse && view && !view.hidden) {
      const rebuiltBtn = view.querySelector(`[data-att-course="${closedCourse}"]`);
      if (rebuiltBtn && typeof rebuiltBtn.focus === 'function') {
        rebuiltBtn.focus();
      }
    }
  }

  function render() {
    const today = todayISO();
    lastTodayISO = today;
    const stats = getStats();
    updateNavDot(stats.pending);

    const { view } = getEls();
    if (!view) return;

    const dayInfo = getDayInfo(selectedDate) || getDayInfo(today);
    if (!dayInfo) return;
    selectedDate = dayInfo.date;

    const tags = [];
    if (dayInfo.overrideNote) {
      tags.push(`<span class="att-day-tag att-day-tag--override">${esc(dayInfo.overrideNote)}</span>`);
    }
    if (dayInfo.specialDay) {
      tags.push(`<span class="att-day-tag att-day-tag--muted">${esc(dayInfo.specialDay.label)}</span>`);
    }

    const bulkSessionBtns =
      dayInfo.sessions.length > 0
        ? `<button type="button" class="att-bulk-btn" data-att-action="mark-all-attended">All attended</button>` +
          `<button type="button" class="att-bulk-btn" data-att-action="mark-all-cancelled">All cancelled</button>` +
          `<button type="button" class="att-bulk-btn att-bulk-btn--muted" data-att-action="clear-day">Clear</button>`
        : '';

    const bodyContent =
      dayInfo.sessions.length > 0
        ? `<div class="att-class-list">${dayInfo.sessions.map(renderSessionRow).join('')}</div>`
        : renderEmptyDay(dayInfo);

    const todayPillHtml =
      selectedDate !== today
        ? `<button type="button" class="att-today-pill" data-att-action="today">Today</button>`
        : '';

    const prevMainScroll = view.querySelector('.att-main-scroll');
    const prevMainScrollTop = prevMainScroll ? prevMainScroll.scrollTop : 0;

    view.innerHTML =
      `<div class="att-shell">` +
        `<header class="att-header">` +
          `<h1 class="view-title">Attendance</h1>` +
          todayPillHtml +
        `</header>` +
        renderWeekStrip(today) +
        `<div class="att-main-scroll">` +
          `<div class="att-day-bar">` +
            `<div class="att-day-heading-wrap">` +
              `<h2 class="att-day-heading">${esc(formatLongDate(selectedDate))}</h2>` +
              (tags.length ? `<div class="att-day-tags">${tags.join('')}</div>` : '') +
            `</div>` +
            `<div class="att-bulk-actions">` +
              bulkSessionBtns +
              `<button type="button" class="att-bulk-btn att-bulk-btn--accent" data-att-action="toggle-extra" aria-expanded="${extraFormOpen ? 'true' : 'false'}">+ Extra class</button>` +
            `</div>` +
          `</div>` +
          renderExtraForm() +
          bodyContent +
        `</div>` +
        renderBottomReminder(stats) +
      `</div>`;

    if (prevMainScrollTop > 0) {
      const nextMainScroll = view.querySelector('.att-main-scroll');
      if (nextMainScroll) nextMainScroll.scrollTop = prevMainScrollTop;
    }

    if (datePickerOpen) {
      positionDatePopover();
    }

    if (activeModalCourse) {
      renderModal();
    }
  }

  // ---- Event Delegation (bound once) ----

  function setDate(isoDate) {
    const dt = parseLocalISO(isoDate);
    if (!dt) return false;
    selectedDate = formatLocalISO(dt);
    extraFormOpen = false;
    datePickerOpen = false;
    render();
    return true;
  }

  function handleAction(action) {
    if (action === 'prev-week') {
      lastWeekClickAt = 0;
      lastWeekClickIso = '';
      setDate(addDaysISO(selectedDate, -7));
    } else if (action === 'next-week') {
      lastWeekClickAt = 0;
      lastWeekClickIso = '';
      setDate(addDaysISO(selectedDate, 7));
    } else if (action === 'today') {
      lastWeekClickAt = 0;
      lastWeekClickIso = '';
      setDate(todayISO());
    } else if (action === 'prev-inst') {
      const prev = findAdjacentInstructionalDate(selectedDate, -1);
      if (prev) setDate(prev);
    } else if (action === 'next-inst') {
      const next = findAdjacentInstructionalDate(selectedDate, 1);
      if (next) setDate(next);
    } else if (action === 'mark-all-attended') {
      if (markAllForDay(selectedDate, 'attended')) render();
    } else if (action === 'mark-all-cancelled') {
      if (markAllForDay(selectedDate, 'cancelled')) render();
    } else if (action === 'clear-day') {
      if (markAllForDay(selectedDate, null)) render();
    } else if (action === 'toggle-extra') {
      extraFormOpen = !extraFormOpen;
      render();
    }
  }

  function bindEvents() {
    const { view, modal, modalBackdrop } = getEls();

    if (view && !viewBound) {
      viewBound = true;
      view.addEventListener('click', (e) => {
        const target = e.target;
        if (!(target instanceof Element)) return;

        const dpNavBtn = target.closest('[data-att-dp]');
        if (dpNavBtn && view.contains(dpNavBtn)) {
          const dpAction = dpNavBtn.getAttribute('data-att-dp');
          if (dpAction === 'prev-month') shiftPickerMonth(-1);
          else if (dpAction === 'next-month') shiftPickerMonth(1);
          return;
        }

        const dpDateBtn = target.closest('[data-att-dp-date]');
        if (dpDateBtn && view.contains(dpDateBtn)) {
          const iso = dpDateBtn.getAttribute('data-att-dp-date');
          if (iso) {
            lastWeekClickAt = 0;
            lastWeekClickIso = '';
            setDate(iso);
          }
          return;
        }

        const checkBtn = target.closest('[data-att-check]');
        if (checkBtn && view.contains(checkBtn)) {
          const key = checkBtn.getAttribute('data-att-check');
          if (key && setSessionStatus(key, 'attended', true)) render();
          return;
        }

        const setBtn = target.closest('[data-att-set]');
        if (setBtn && view.contains(setBtn)) {
          const key = setBtn.getAttribute('data-att-set');
          const status = setBtn.getAttribute('data-status');
          if (key && status && setSessionStatus(key, status, true)) render();
          return;
        }

        const removeExtraBtn = target.closest('[data-att-remove-extra]');
        if (removeExtraBtn && view.contains(removeExtraBtn)) {
          const extraId = removeExtraBtn.getAttribute('data-att-remove-extra');
          if (extraId && removeExtraSession(extraId)) render();
          return;
        }

        const courseBtn = target.closest('[data-att-course]');
        if (courseBtn && view.contains(courseBtn)) {
          const code = courseBtn.getAttribute('data-att-course');
          if (code) openModal(code);
          return;
        }

        const dateBtn = target.closest('[data-att-date]');
        if (dateBtn && view.contains(dateBtn)) {
          const iso = dateBtn.getAttribute('data-att-date');
          if (iso) {
            const now = Date.now();
            if (now - lastWeekClickAt < 500 && lastWeekClickIso === iso) {
              lastWeekClickAt = 0;
              lastWeekClickIso = '';
              datePickerOpen = !datePickerOpen;
              if (datePickerOpen) {
                syncPickerToSelected();
                updateDatePickerAnchor(e, dateBtn);
              }
              render();
              return;
            }
            lastWeekClickAt = now;
            lastWeekClickIso = iso;
            setDate(iso);
          }
          return;
        }

        const actionBtn = target.closest('[data-att-action]');
        if (actionBtn && view.contains(actionBtn)) {
          const action = actionBtn.getAttribute('data-att-action');
          if (action) handleAction(action);
        }
      });

      view.addEventListener('dblclick', (e) => {
        const target = e.target;
        if (!(target instanceof Element)) return;
        if (target.closest('.att-week-arrow')) return;
        const strip = target.closest('.att-week-strip');
        if (strip && view.contains(strip)) {
          if (!datePickerOpen) {
            datePickerOpen = true;
            syncPickerToSelected();
            updateDatePickerAnchor(e, target.closest('[data-att-date]') || strip);
            render();
          }
        }
      });

      view.addEventListener('submit', (e) => {
        const form = e.target;
        if (!(form instanceof HTMLFormElement) || !form.matches('[data-att-extra-form]')) return;
        e.preventDefault();
        const fd = new FormData(form);
        const courseCode = String(fd.get('courseCode') || '').trim();
        const startTime = String(fd.get('startTime') || '').trim();
        const note = String(fd.get('note') || '').trim();
        if (addExtraSession(selectedDate, courseCode, startTime, note)) {
          extraFormOpen = false;
          render();
          if (typeof window.showToast === 'function') {
            window.showToast('Extra class added');
          }
        }
      });
    }

    if (modal && !modalBound) {
      modalBound = true;
      modal.addEventListener('click', (e) => {
        const target = e.target;
        if (!(target instanceof Element)) return;

        if (target.closest('[data-att-modal-close]') || target.closest('#attModalCloseBtn')) {
          closeModal();
          return;
        }

        const setBtn = target.closest('[data-att-set]');
        if (setBtn && modal.contains(setBtn)) {
          const key = setBtn.getAttribute('data-att-set');
          const status = setBtn.getAttribute('data-status');
          if (key && status && setSessionStatus(key, status, true)) {
            render();
          }
        }
      });
    }

    if (modalBackdrop && !backdropBound) {
      backdropBound = true;
      modalBackdrop.addEventListener('click', closeModal);
    }

    if (!globalBound) {
      globalBound = true;
      document.addEventListener('click', (e) => {
        if (!datePickerOpen) return;
        const target = e.target;
        if (!(target instanceof Element)) return;
        if (target.closest('.att-date-popover') || target.closest('.att-week-strip')) {
          return;
        }
        datePickerOpen = false;
        render();
      });

      document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        if (activeModalCourse) {
          e.stopPropagation();
          closeModal();
        } else if (datePickerOpen) {
          e.stopPropagation();
          datePickerOpen = false;
          render();
          const { view } = getEls();
          const selectedBtn = view && view.querySelector('.att-week-day.is-selected');
          if (selectedBtn && typeof selectedBtn.focus === 'function') selectedBtn.focus();
        }
      });

      // Lightweight midnight rollover check (60s, skipped when hidden)
      setInterval(() => {
        if (document.hidden) return;
        checkDateRollover();
      }, 60000);

      document.addEventListener('visibilitychange', () => {
        if (!document.hidden) {
          checkDateRollover();
        }
      });

      window.addEventListener('resize', () => {
        if (datePickerOpen) positionDatePopover();
      }, { passive: true });
    }
  }

  function checkDateRollover() {
    const nowToday = todayISO();
    if (nowToday !== lastTodayISO) {
      const wasOnOldToday = selectedDate === lastTodayISO;
      lastTodayISO = nowToday;
      if (wasOnOldToday) selectedDate = nowToday;
      render();
    }
  }

  function onViewEnter() {
    bindEvents();
    checkDateRollover();
    render();
  }

  function getCourses() {
    return COURSES.map((c) => Object.assign({}, c));
  }

  // ---- Init ----

  loadState();
  bindEvents();
  updateNavDot();

  if (typeof window !== 'undefined') {
    window.AbyssalAttendance = {
      onViewEnter,
      setDate,
      closeModal,
      closeDatePicker,
      getStats,
      getDayInfo,
      getCourses,
      render,
    };
  }
})();
