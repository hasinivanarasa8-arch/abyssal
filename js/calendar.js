/**
 * calendar.js — Dedicated Depth-Zone Calendar view & minimalist Day Current strip.
 * Syncs live with window.AbyssalTasks (abyssal_tasks_v1) and window.AbyssalRecurring (abyssal_recurring_v1).
 */
(function () {
  const DAY_START_HR = 8;
  const DAY_END_HR = 23;
  const DAY_SPAN = DAY_END_HR - DAY_START_HR;
  const PX_PER_HR = 54;
  const TRACK_TOP_PAD = 14;

  const ribbonEl = document.getElementById('dayCurrentCard');
  const viewEl = document.getElementById('view-calendar');
  if (!ribbonEl && !viewEl) return;

  function toISO(date) {
    if (window.AbyssalTasks && window.AbyssalTasks.formatDateISO) {
      return window.AbyssalTasks.formatDateISO(date);
    }
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  }

  function parseISO(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(y, m - 1, d);
  }

  function shiftISO(iso, deltaDays) {
    const dt = parseISO(iso);
    dt.setDate(dt.getDate() + deltaDays);
    return toISO(dt);
  }

  function todayISO() {
    return toISO(new Date());
  }

  function nowDecimalHour() {
    const n = new Date();
    return n.getHours() + n.getMinutes() / 60;
  }

  function parseTimeToHour(hhmm) {
    if (!hhmm || typeof hhmm !== 'string') return null;
    const parts = hhmm.split(':');
    if (parts.length < 2) return null;
    const h = Number(parts[0]);
    const m = Number(parts[1]);
    if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
    return h + m / 60;
  }

  function fmtHour(hr) {
    const totalMins = Math.round(hr * 60);
    const h = Math.floor(totalMins / 60) % 24;
    const m = totalMins % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }

  function fmtDur(mins) {
    const m = Math.round(mins);
    const h = Math.floor(m / 60);
    const rem = m % 60;
    if (h && rem) return `${h}h ${rem}m`;
    if (h) return `${h}h`;
    return `${rem}m`;
  }

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatShortDate(iso) {
    if (!iso) return '';
    const dt = parseISO(iso);
    if (Number.isNaN(dt.getTime())) return iso;
    const mon = dt.toLocaleDateString([], { month: 'short' });
    return `${dt.getDate()} ${mon}`;
  }

  function formatDayHeading(iso) {
    const dt = parseISO(iso);
    const dow = dt.toLocaleDateString([], { weekday: 'short' });
    const mon = dt.toLocaleDateString([], { month: 'short' });
    return {
      dow,
      mon,
      day: dt.getDate(),
      year: dt.getFullYear(),
      full: `${dow}, ${dt.getDate()} ${mon} ${dt.getFullYear()}`,
      short: `${dow}, ${dt.getDate()} ${mon}`,
    };
  }

  const initDate = parseISO(todayISO());
  const state = {
    selectedDate: todayISO(),
    calYear: initDate.getFullYear(),
    calMonth: initDate.getMonth(),
    calMode: 'day', // 'day' | 'week'
    prefillTime: '',
    dragTaskId: null,
  };

  function allTasks() {
    return window.AbyssalTasks ? window.AbyssalTasks.getTasks() : [];
  }

  function timedTasksForDate(iso) {
    return allTasks()
      .filter((t) => t.dueDate === iso && t.dueTime)
      .map((t) => {
        const startHr = parseTimeToHour(t.dueTime);
        const durMins = Number(t.durationMins) || 60;
        return { type: 'task', task: t, startHr, durMins, durHr: durMins / 60 };
      })
      .filter((item) => item.startHr !== null)
      .sort((a, b) => a.startHr - b.startHr);
  }

  function recurringForDate(iso) {
    if (!window.AbyssalRecurring || !window.AbyssalRecurring.getEventsForDate) {
      return [];
    }
    return window.AbyssalRecurring.getEventsForDate(iso)
      .map((ev) => {
        const startHr = parseTimeToHour(ev.startTime);
        const durMins = Number(ev.durationMins) || 50;
        return { type: 'recurring', event: ev, startHr, durMins, durHr: durMins / 60 };
      })
      .filter((item) => item.startHr !== null)
      .sort((a, b) => a.startHr - b.startHr);
  }

  function combinedTimelineForDate(iso) {
    return [...timedTasksForDate(iso), ...recurringForDate(iso)].sort((a, b) => {
      if (a.startHr !== b.startHr) return a.startHr - b.startHr;
      if (a.type !== b.type) return a.type === 'recurring' ? -1 : 1;
      const aTitle = a.type === 'recurring' ? a.event.title : a.task.title;
      const bTitle = b.type === 'recurring' ? b.event.title : b.task.title;
      return aTitle.localeCompare(bTitle);
    });
  }

  function formatRecurringMeta(ev) {
    return [ev.code, ev.slot, ev.instructor].filter(Boolean).join(' · ');
  }

  function assignOverlapColumns(items, minDurHr) {
    if (!items.length) return [];
    const prepared = items
      .map((item) => {
        const clampedStart = Math.max(DAY_START_HR, Math.min(DAY_END_HR - 0.5, item.startHr));
        const clampedEnd = Math.min(DAY_END_HR, item.startHr + item.durHr);
        const clampedDur = Math.max(minDurHr, Math.min(DAY_END_HR - clampedStart, clampedEnd - clampedStart));
        return {
          ...item,
          clampedStart,
          clampedDur,
          visStart: clampedStart,
          visEnd: clampedStart + clampedDur,
          col: 0,
          totalCols: 1,
        };
      })
      .sort((a, b) => a.visStart - b.visStart);

    const clusters = [];
    let currentCluster = [];
    let clusterMaxEnd = -Infinity;

    for (const item of prepared) {
      if (!currentCluster.length || item.visStart >= clusterMaxEnd - 1e-6) {
        if (currentCluster.length) clusters.push(currentCluster);
        currentCluster = [item];
        clusterMaxEnd = item.visEnd;
      } else {
        currentCluster.push(item);
        if (item.visEnd > clusterMaxEnd) clusterMaxEnd = item.visEnd;
      }
    }
    if (currentCluster.length) clusters.push(currentCluster);

    for (const cluster of clusters) {
      const colEnds = [];
      for (const item of cluster) {
        let assignedCol = -1;
        for (let c = 0; c < colEnds.length; c++) {
          if (colEnds[c] <= item.visStart + 1e-6) {
            assignedCol = c;
            colEnds[c] = item.visEnd;
            break;
          }
        }
        if (assignedCol === -1) {
          assignedCol = colEnds.length;
          colEnds.push(item.visEnd);
        }
        item.col = assignedCol;
      }
      const totalCols = colEnds.length;
      for (const item of cluster) {
        item.totalCols = totalCols;
      }
    }

    return prepared;
  }

  function untimedActiveTasks() {
    return allTasks().filter((t) => !t.completed && (!t.dueDate || !t.dueTime));
  }

  function findFreeSlots(timedList, minHours = 1.0) {
    const slots = [];
    let cursor = 9.0;
    const endBound = 21.0;
    for (const item of timedList) {
      if (cursor >= endBound) break;
      const s = Math.min(endBound, Math.max(cursor, item.startHr));
      const e = item.startHr + item.durHr;
      if (s - cursor >= minHours) {
        slots.push({ start: cursor, end: s, durHr: s - cursor });
      }
      if (e > cursor) cursor = Math.min(e, endBound);
    }
    if (endBound - cursor >= minHours) {
      slots.push({ start: cursor, end: endBound, durHr: endBound - cursor });
    }
    return slots.slice(0, 3);
  }

  function syncMonthToSelected() {
    const dt = parseISO(state.selectedDate);
    state.calYear = dt.getFullYear();
    state.calMonth = dt.getMonth();
  }

  function scrollTimelineSmart(smooth = false) {
    if (state.calMode !== 'day') return;
    const scroller = document.getElementById('calTimelineScroll');
    if (!scroller) return;

    const viewHrs = (scroller.clientHeight || 480) / PX_PER_HR;
    const isToday = state.selectedDate === todayISO();
    const nowHr = nowDecimalHour();
    const timed = combinedTimelineForDate(state.selectedDate);
    const firstTaskHr = timed.length ? timed[0].startHr : null;
    const nextActive = isToday
      ? timed.find((item) => (item.type === 'recurring' || !item.task.completed) && item.startHr + item.durHr >= nowHr)
      : null;

    let targetHr;
    if (isToday && nowHr >= DAY_START_HR && nowHr <= DAY_END_HR) {
      targetHr = nowHr - 1;
      const focusTaskHr = nextActive ? nextActive.startHr : firstTaskHr;
      if (focusTaskHr !== null) {
        if (focusTaskHr > targetHr + viewHrs - 2) {
          targetHr = focusTaskHr - Math.min(2.5, viewHrs * 0.35);
        } else if (focusTaskHr < targetHr + 0.5) {
          targetHr = focusTaskHr - 1;
        }
      }
    } else if (firstTaskHr !== null) {
      targetHr = firstTaskHr - 1;
    } else {
      targetHr = 9;
    }

    const maxScroll = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
    const targetY = Math.max(0, Math.min(maxScroll, TRACK_TOP_PAD + (targetHr - DAY_START_HR) * PX_PER_HR));
    if (smooth && typeof scroller.scrollTo === 'function') {
      scroller.scrollTo({ top: targetY, behavior: 'smooth' });
    } else {
      scroller.scrollTop = targetY;
    }
  }

  // ==================== DAY CURRENT STRIP ====================
  function renderDayCurrent() {
    if (!ribbonEl) return;
    const iso = state.selectedDate;
    const tIso = todayISO();
    const isToday = iso === tIso;
    const info = formatDayHeading(iso);
    const timed = combinedTimelineForDate(iso);
    const untimedCount = allTasks().filter((t) => !t.completed && (!t.dueTime || (t.dueDate === iso && !t.dueTime))).length;
    const nowHr = nowDecimalHour();

    const stripItems = timed.map((item) => {
      const clampedStart = Math.max(DAY_START_HR, Math.min(DAY_END_HR - 0.5, item.startHr));
      const clampedEnd = Math.min(DAY_END_HR, item.startHr + item.durHr);
      const visibleDurHr = Math.max(0.25, clampedEnd - clampedStart);
      const leftPct = ((clampedStart - DAY_START_HR) / DAY_SPAN) * 100;
      const rawWidthPct = (visibleDurHr / DAY_SPAN) * 100;
      return { ...item, clampedStart, leftPct, rawWidthPct };
    });

    const capsules = stripItems.map((item) => {
      const { leftPct, rawWidthPct } = item;
      let nextLeftPct = null;
      for (const other of stripItems) {
        if (other.leftPct > leftPct + 0.1 && (nextLeftPct === null || other.leftPct < nextLeftPct)) {
          nextLeftPct = other.leftPct;
        }
      }
      const maxAvail = Math.max(0, 100 - leftPct);
      const minCapWidth = Math.min(4.2, maxAvail);
      const desiredWidth = Math.max(rawWidthPct, 8);
      const maxNoOverlap = nextLeftPct !== null
        ? Math.max(rawWidthPct, nextLeftPct - leftPct - 0.35)
        : maxAvail;
      const widthPct = Math.min(maxAvail, Math.max(minCapWidth, Math.min(desiredWidth, maxNoOverlap)));
      return {
        ...item,
        widthPct,
        rightPct: leftPct + widthPct,
        lane: 0,
        totalLanes: 1,
      };
    });

    const capClusters = [];
    let currentCapCluster = [];
    let clusterMaxRight = -Infinity;

    for (const cap of capsules) {
      if (!currentCapCluster.length || cap.leftPct >= clusterMaxRight - 0.05) {
        if (currentCapCluster.length) capClusters.push(currentCapCluster);
        currentCapCluster = [cap];
        clusterMaxRight = cap.rightPct;
      } else {
        currentCapCluster.push(cap);
        if (cap.rightPct > clusterMaxRight) clusterMaxRight = cap.rightPct;
      }
    }
    if (currentCapCluster.length) capClusters.push(currentCapCluster);

    for (const cluster of capClusters) {
      const laneEnds = [];
      for (const cap of cluster) {
        let assignedLane = -1;
        for (let l = 0; l < laneEnds.length; l++) {
          if (laneEnds[l] <= cap.leftPct + 0.05) {
            assignedLane = l;
            laneEnds[l] = cap.rightPct;
            break;
          }
        }
        if (assignedLane === -1) {
          assignedLane = laneEnds.length;
          laneEnds.push(cap.rightPct);
        }
        cap.lane = assignedLane;
      }
      const totalLanes = laneEnds.length;
      for (const cap of cluster) {
        cap.totalLanes = totalLanes;
      }
    }

    const capsulesHtml = capsules.length
      ? capsules.map((item) => {
          const { startHr, durMins, durHr, leftPct, widthPct, lane, totalLanes } = item;
          const rangeText = `${fmtHour(startHr)}–${fmtHour(startHr + durHr)}`;
          const tipEdge = leftPct < 14 ? 'tip-left' : (leftPct + widthPct > 86 ? 'tip-right' : '');
          const laneStyle = totalLanes > 1
            ? `;top:calc(2px + (100% - 4px) * ${lane} / ${totalLanes});height:calc((100% - 4px) / ${totalLanes} - 1px);bottom:auto;`
            : '';

          if (item.type === 'recurring') {
            const ev = item.event;
            const isLive = isToday && nowHr >= startHr && nowHr < startHr + durHr;
            const minsLeft = isLive ? Math.max(1, Math.round((startHr + durHr - nowHr) * 60)) : 0;
            const tip = [
              ev.title,
              `${rangeText} (${fmtDur(durMins)})`,
              formatRecurringMeta(ev),
              'Weekly',
              isLive ? `In progress, ${minsLeft}m left` : '',
            ].filter(Boolean).join(' — ');
            const cls = [
              'dc-capsule',
              'is-recurring',
              isLive ? 'is-inprogress' : '',
              tipEdge,
            ].filter(Boolean).join(' ');

            return `
              <button type="button" class="${cls}" style="left:${leftPct.toFixed(2)}%;width:${widthPct.toFixed(2)}%${laneStyle}" data-dc-recurring="${esc(ev.id)}" aria-label="${esc(tip)}">
                <span class="dc-capsule-label">${esc(ev.title)}</span>
                <span class="dc-tooltip">${esc(tip)}</span>
              </button>
            `;
          }

          const { task } = item;
          const isLive = !task.completed && isToday && nowHr >= startHr && nowHr <= startHr + durHr;
          const minsLeft = isLive ? Math.max(1, Math.round((startHr + durHr - nowHr) * 60)) : 0;
          const effPrio = window.AbyssalTasks && window.AbyssalTasks.getEffectivePriority
            ? window.AbyssalTasks.getEffectivePriority(task)
            : task.priority;
          const prioLabel = window.AbyssalTasks && window.AbyssalTasks.PRIO_LABELS
            ? window.AbyssalTasks.PRIO_LABELS[effPrio]
            : '';
          const tipParts = [
            task.title,
            `${rangeText} (${fmtDur(durMins)})`,
            prioLabel && !task.completed ? prioLabel : '',
            isLive ? `In progress, ${minsLeft}m left` : (task.completed ? 'Completed' : ''),
          ].filter(Boolean);
          const tip = tipParts.join(' — ');
          const cls = [
            'dc-capsule',
            task.completed ? 'is-done' : '',
            isLive ? 'is-inprogress' : '',
            !task.completed && effPrio === 'very-high' ? 'is-very-high' : '',
            !task.completed && effPrio === 'high' ? 'is-high' : '',
            tipEdge,
          ].filter(Boolean).join(' ');

          return `
            <button type="button" class="${cls}" style="left:${leftPct.toFixed(2)}%;width:${widthPct.toFixed(2)}%${laneStyle}" data-dc-task="${esc(task.id)}" aria-label="${esc(tip)}">
              <span class="dc-capsule-label">${task.completed ? '✓ ' : ''}${esc(task.title)}</span>
              <span class="dc-tooltip">${esc(tip)}</span>
            </button>
          `;
        }).join('')
      : `<button type="button" class="dc-empty-btn" data-dc-open="1">No timed blocks on ${esc(info.short)}</button>`;

    const showNow = isToday && nowHr >= 7.5 && nowHr <= 23.5;
    const nowClamped = Math.max(DAY_START_HR, Math.min(DAY_END_HR, nowHr));
    const nowPct = ((nowClamped - DAY_START_HR) / DAY_SPAN) * 100;
    const nowHtml = showNow
      ? `<div class="dc-now" style="left:${nowPct.toFixed(2)}%"><span class="dc-now-label">Now ${fmtHour(nowHr)}</span></div>`
      : '';

    ribbonEl.innerHTML = `
      <div class="dc-head">
        <div class="dc-left">
          <button type="button" class="dc-mini-btn" data-dc-shift="-1" aria-label="Previous day">‹</button>
          <span class="dc-date">${esc(info.short)}</span>
          <button type="button" class="dc-mini-btn" data-dc-shift="1" aria-label="Next day">›</button>
          ${!isToday ? '<button type="button" class="dc-today-chip" data-dc-today="1">Today</button>' : ''}
        </div>
        <div class="dc-right">
          ${untimedCount ? `<button type="button" class="dc-untimed-badge" data-dc-open="1">${untimedCount} untimed</button>` : ''}
          <button type="button" class="dc-open-btn" data-dc-open="1">Open calendar</button>
        </div>
      </div>
      <div class="dc-track-wrap">
        <div class="dc-track">
          ${capsulesHtml}
          ${nowHtml}
        </div>
        <div class="dc-ticks">
          <span>08:00</span><span>12:00</span><span>16:00</span><span>20:00</span><span>23:00</span>
        </div>
      </div>
    `;
  }

  // ==================== DEDICATED CALENDAR VIEW ====================
  function buildMiniMonthHTML() {
    const dows = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
    const first = new Date(state.calYear, state.calMonth, 1);
    const startOffset = (first.getDay() + 6) % 7; // Mon-first
    const daysInMonth = new Date(state.calYear, state.calMonth + 1, 0).getDate();
    const prevDays = new Date(state.calYear, state.calMonth, 0).getDate();
    const tIso = todayISO();
    const busyDates = new Set(allTasks().filter((t) => t.dueDate && !t.completed).map((t) => t.dueDate));

    let html = dows.map((d) => `<span class="mini-dow">${d}</span>`).join('');
    for (let i = startOffset - 1; i >= 0; i--) {
      const day = prevDays - i;
      const dt = new Date(state.calYear, state.calMonth - 1, day);
      const iso = toISO(dt);
      html += `<button type="button" class="mini-day is-dim" data-cal-pick="${iso}">${day}</button>`;
    }
    for (let day = 1; day <= daysInMonth; day++) {
      const iso = `${state.calYear}-${String(state.calMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const cls = [
        'mini-day',
        iso === state.selectedDate ? 'is-selected' : '',
        iso === tIso ? 'is-today' : '',
        busyDates.has(iso) ? 'has-dot' : '',
      ].filter(Boolean).join(' ');
      html += `<button type="button" class="${cls}" data-cal-pick="${iso}">${day}</button>`;
    }
    const totalCells = startOffset + daysInMonth;
    const trailing = (7 - (totalCells % 7)) % 7;
    for (let day = 1; day <= trailing; day++) {
      const dt = new Date(state.calYear, state.calMonth + 1, day);
      const iso = toISO(dt);
      html += `<button type="button" class="mini-day is-dim" data-cal-pick="${iso}">${day}</button>`;
    }
    return html;
  }

  function buildDayTimelineHTML(iso) {
    const totalH = DAY_SPAN * PX_PER_HR + TRACK_TOP_PAD + 14;
    const timed = assignOverlapColumns(combinedTimelineForDate(iso), 0.45);
    const isToday = iso === todayISO();
    const nowHr = nowDecimalHour();
    const showNow = isToday && nowHr >= 7.5 && nowHr <= 23.5;
    const nowClamped = Math.max(DAY_START_HR, Math.min(DAY_END_HR, nowHr));
    const repeatIcon = '<span class="tl-repeat-icon" aria-hidden="true"><svg width="12" height="12" viewBox="0 0 16 16" fill="none"><path d="M12.5 5.5A4.8 4.8 0 0 0 4.3 4.3L3 5.5M3 2.8v2.7h2.7M3.5 10.5a4.8 4.8 0 0 0 8.2 1.2L13 10.5M13 13.2v-2.7h-2.7" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"/></svg></span>';

    let hoursHtml = '';
    let slotsHtml = '';
    for (let h = DAY_START_HR; h <= 22; h++) {
      const y = TRACK_TOP_PAD + (h - DAY_START_HR) * PX_PER_HR;
      const isMajor = h % 2 === 0;
      const isNearNow = showNow && isMajor && Math.abs(nowClamped - h) <= 0.48;
      const hh = String(h).padStart(2, '0');
      hoursHtml += `
        <div class="hour-row ${isMajor ? 'is-major' : ''} ${isNearNow ? 'is-near-now' : ''}" style="top:${y}px">
          ${isMajor ? `<span class="hour-label">${hh}:00</span>` : ''}
          <span class="hour-line"></span>
        </div>
      `;
      slotsHtml += `
        <button type="button" class="tl-hour-slot" style="top:${y}px;height:${PX_PER_HR}px" data-cal-fill="${hh}:00" aria-label="Schedule at ${hh}:00">
          <span class="tl-hour-slot-cue">+ Schedule at ${hh}:00</span>
        </button>
      `;
    }

    const zonesHtml = `
      <span class="zone-label" style="top:${TRACK_TOP_PAD + 6}px">Morning</span>
      <span class="zone-label" style="top:${TRACK_TOP_PAD + (12 - DAY_START_HR) * PX_PER_HR + 8}px">Afternoon</span>
      <span class="zone-label" style="top:${TRACK_TOP_PAD + (18 - DAY_START_HR) * PX_PER_HR + 8}px">Evening</span>
    `;

    const eventsHtml = timed.map((item) => {
      const { startHr, durMins, durHr, clampedStart, clampedDur, col, totalCols } = item;
      const top = TRACK_TOP_PAD + (clampedStart - DAY_START_HR) * PX_PER_HR + 2;
      const h = Math.max(clampedDur * PX_PER_HR - 4, 28);
      const isCompact = h < 48;
      const range = `${fmtHour(startHr)}–${fmtHour(startHr + durHr)}`;
      const overlapStyle = totalCols > 1
        ? `;left:calc(56px + (100% - 68px) * ${col} / ${totalCols} + ${col > 0 ? 2 : 0}px);width:calc((100% - 68px) / ${totalCols} - ${(col > 0 ? 2 : 0) + (col < totalCols - 1 ? 2 : 0)}px)`
        : '';

      if (item.type === 'recurring') {
        const ev = item.event;
        const isLive = isToday && nowHr >= startHr && nowHr < startHr + durHr;
        const pct = isLive ? Math.min(100, Math.max(8, Math.round(((nowHr - startHr) / durHr) * 100))) : 0;
        const minsLeft = isLive ? Math.max(1, Math.round((startHr + durHr - nowHr) * 60)) : 0;
        const courseMeta = formatRecurringMeta(ev);
        const cls = [
          'tl-event',
          'is-recurring',
          isLive ? 'is-inprogress' : '',
          isCompact ? 'is-compact' : '',
          totalCols > 1 ? 'is-overlap' : '',
        ].filter(Boolean).join(' ');

        if (isCompact) {
          return `
            <div class="${cls}" style="top:${top}px;height:${h}px${overlapStyle}">
              <div class="tl-ev-left">
                ${repeatIcon}
                <span class="tl-ev-title">${esc(ev.title)}</span>
                ${courseMeta ? `<span class="tl-ev-course-meta">${esc(courseMeta)}</span>` : ''}
              </div>
              <div class="tl-ev-right">
                ${isLive ? `<span class="tl-live-chip">${minsLeft}m left</span>` : ''}
                <span class="tl-ev-meta">${range}</span>
                <button type="button" class="tl-unsched-btn" data-tl-remove-rec="${esc(ev.id)}" title="Remove weekly event" aria-label="Remove weekly ${esc(ev.title)}">×</button>
              </div>
            </div>
          `;
        }

        return `
          <div class="${cls}" style="top:${top}px;height:${h}px${overlapStyle}">
            <div class="tl-ev-top">
              <div class="tl-ev-left">
                ${repeatIcon}
                <span class="tl-ev-title">${esc(ev.title)}</span>
              </div>
              <div class="tl-ev-right">
                <span class="tl-ev-meta">Weekly · ${fmtDur(durMins)}</span>
                <button type="button" class="tl-unsched-btn" data-tl-remove-rec="${esc(ev.id)}" title="Remove weekly event" aria-label="Remove weekly ${esc(ev.title)}">×</button>
              </div>
            </div>
            <div class="tl-ev-sub">
              <span>${range}</span>
              ${courseMeta ? `<span>${esc(courseMeta)}</span>` : ''}
              ${isLive ? `<span class="tl-live-chip">In progress · ${minsLeft}m left</span><span class="tl-progress"><span class="tl-progress-bar" style="width:${pct}%"></span></span>` : ''}
            </div>
          </div>
        `;
      }

      const { task } = item;
      const isLive = !task.completed && isToday && nowHr >= startHr && nowHr <= startHr + durHr;
      const pct = isLive ? Math.min(100, Math.max(8, Math.round(((nowHr - startHr) / durHr) * 100))) : 0;
      const minsLeft = isLive ? Math.max(1, Math.round((startHr + durHr - nowHr) * 60)) : 0;
      const effPrio = window.AbyssalTasks && window.AbyssalTasks.getEffectivePriority
        ? window.AbyssalTasks.getEffectivePriority(task)
        : task.priority;
      const prioLabel = (window.AbyssalTasks && window.AbyssalTasks.PRIO_LABELS && window.AbyssalTasks.PRIO_LABELS[effPrio]) || '';
      const cls = [
        'tl-event',
        task.completed ? 'is-done' : '',
        isLive ? 'is-inprogress' : '',
        !task.completed && effPrio === 'very-high' ? 'is-very-high' : '',
        !task.completed && effPrio === 'high' ? 'is-high' : '',
        isCompact ? 'is-compact' : '',
        totalCols > 1 ? 'is-overlap' : '',
      ].filter(Boolean).join(' ');
      const prioTag = !task.completed && (effPrio === 'very-high' || effPrio === 'high')
        ? `<span class="task-prio" data-priority="${esc(effPrio)}"><span class="prio-dot" aria-hidden="true"></span>${esc(prioLabel)}</span>`
        : '';

      if (isCompact) {
        return `
          <div class="${cls}" style="top:${top}px;height:${h}px${overlapStyle}" draggable="true" data-tl-task="${esc(task.id)}" data-drag-id="${esc(task.id)}">
            <div class="tl-ev-left">
              <button type="button" class="tl-check" data-tl-toggle="${esc(task.id)}" aria-label="Toggle ${esc(task.title)}">${task.completed ? '✓' : ''}</button>
              <span class="tl-ev-title">${esc(task.title)}</span>
            </div>
            <div class="tl-ev-right">
              <span class="tl-ev-meta">${fmtHour(startHr)} · ${fmtDur(durMins)}</span>
              <button type="button" class="tl-unsched-btn" data-tl-unsched="${esc(task.id)}" title="Remove time (move to untimed)" aria-label="Unschedule task">×</button>
            </div>
          </div>
        `;
      }

      return `
        <div class="${cls}" style="top:${top}px;height:${h}px${overlapStyle}" draggable="true" data-tl-task="${esc(task.id)}" data-drag-id="${esc(task.id)}">
          <div class="tl-ev-top">
            <div class="tl-ev-left">
              <button type="button" class="tl-check" data-tl-toggle="${esc(task.id)}" aria-label="Toggle ${esc(task.title)}">${task.completed ? '✓' : ''}</button>
              <span class="tl-ev-title">${esc(task.title)}</span>
            </div>
            <div class="tl-ev-right">
              ${prioTag}
              <span class="tl-ev-meta">${fmtDur(durMins)}</span>
              <button type="button" class="tl-unsched-btn" data-tl-unsched="${esc(task.id)}" title="Remove time (move to untimed)" aria-label="Unschedule task">×</button>
            </div>
          </div>
          <div class="tl-ev-sub">
            <span>${range}</span>
            ${isLive ? `<span class="tl-live-chip">In progress · ${minsLeft}m left</span><span class="tl-progress"><span class="tl-progress-bar" style="width:${pct}%"></span></span>` : ''}
          </div>
        </div>
      `;
    }).join('');

    const emptyHtml = !timed.length
      ? `<div class="tl-empty-hint">Click any hour to schedule, or drag an untimed task onto the timeline.</div>`
      : '';

    const nowHtml = showNow
      ? `<div class="now-indicator" style="top:${TRACK_TOP_PAD + (nowClamped - DAY_START_HR) * PX_PER_HR}px"><span class="now-pill">Now ${fmtHour(nowHr)}</span><span class="now-dot"></span><span class="now-line"></span></div>`
      : '';

    return `
      <div class="depth-timeline-shell" id="calTimelineScroll">
        <div class="depth-track" id="calDropTrack" style="height:${totalH}px">
          ${hoursHtml}
          ${zonesHtml}
          ${slotsHtml}
          ${eventsHtml}
          ${emptyHtml}
          ${nowHtml}
          <div class="tl-drop-ghost" id="calDropGhost" hidden></div>
        </div>
      </div>
    `;
  }

  function buildWeekGridHTML() {
    const base = parseISO(state.selectedDate);
    const monOffset = (base.getDay() + 6) % 7;
    const monday = new Date(base);
    monday.setDate(base.getDate() - monOffset);
    const weekDates = Array.from({ length: 7 }, (_, i) => {
      const dt = new Date(monday);
      dt.setDate(monday.getDate() + i);
      return toISO(dt);
    });
    const tIso = todayISO();
    const nowHr = nowDecimalHour();
    const pxHr = 42;
    const topPad = 10;
    const totalH = DAY_SPAN * pxHr + topPad + 14;

    const head = `<div class="week-dow-row"><span></span>${weekDates.map((iso) => {
      const info = formatDayHeading(iso);
      const cls = ['week-dow-cell', iso === tIso ? 'is-today' : '', iso === state.selectedDate ? 'is-selected' : ''].filter(Boolean).join(' ');
      return `<button type="button" class="${cls}" data-week-pick="${iso}">${esc(info.dow)}<br><strong>${info.day}</strong></button>`;
    }).join('')}</div>`;

    let axis = '';
    let gridLines = '';
    for (let h = 8; h <= 22; h += 2) {
      const y = topPad + (h - DAY_START_HR) * pxHr;
      axis += `<span class="week-axis-lbl" style="top:${y}px">${String(h).padStart(2, '0')}:00</span>`;
      gridLines += `<span class="week-grid-line" style="top:${y}px" aria-hidden="true"></span>`;
    }

    const cols = weekDates.map((iso) => {
      const timed = assignOverlapColumns(combinedTimelineForDate(iso), 0.5);
      const isToday = iso === tIso;
      const evs = timed.map((item) => {
        const { startHr, durMins, durHr, clampedStart, clampedDur, col, totalCols } = item;
        const top = topPad + (clampedStart - DAY_START_HR) * pxHr + 2;
        const h = Math.max(clampedDur * pxHr - 4, 24);
        const overlapStyle = totalCols > 1
          ? `;left:calc(3px + (100% - 6px) * ${col} / ${totalCols} + ${col > 0 ? 1 : 0}px);width:calc((100% - 6px) / ${totalCols} - ${(col > 0 ? 1 : 0) + (col < totalCols - 1 ? 1 : 0)}px)`
          : '';

        if (item.type === 'recurring') {
          const ev = item.event;
          const isLive = isToday && nowHr >= startHr && nowHr < startHr + durHr;
          const isCompact = h < 28;
          const range = `${fmtHour(startHr)}–${fmtHour(startHr + durHr)}`;
          const tip = [ev.title, `${range} (${fmtDur(durMins)})`, formatRecurringMeta(ev), 'Weekly'].filter(Boolean).join(' — ');
          const cls = [
            'week-event',
            'is-recurring',
            isLive ? 'is-inprogress' : '',
            isCompact ? 'is-compact' : '',
            totalCols > 1 ? 'is-overlap' : '',
          ].filter(Boolean).join(' ');
          return `<button type="button" class="${cls}" style="top:${top}px;height:${h}px${overlapStyle}" data-week-rec-date="${iso}" title="${esc(tip)}"><strong>${esc(ev.title)}</strong><span>${range}</span></button>`;
        }

        const { task } = item;
        const isCompact = h < 30;
        const isLive = !task.completed && isToday && nowHr >= startHr && nowHr <= startHr + durHr;
        const effPrio = window.AbyssalTasks && window.AbyssalTasks.getEffectivePriority
          ? window.AbyssalTasks.getEffectivePriority(task)
          : task.priority;
        const cls = [
          'week-event',
          task.completed ? 'is-done' : '',
          isLive ? 'is-inprogress' : '',
          !task.completed && effPrio === 'very-high' ? 'is-very-high' : '',
          !task.completed && effPrio === 'high' ? 'is-high' : '',
          isCompact ? 'is-compact' : '',
          totalCols > 1 ? 'is-overlap' : '',
        ].filter(Boolean).join(' ');
        return `<button type="button" class="${cls}" style="top:${top}px;height:${h}px${overlapStyle}" data-tl-task="${esc(task.id)}"><strong>${task.completed ? '✓ ' : ''}${esc(task.title)}</strong><span>${fmtHour(startHr)} · ${fmtDur(durMins)}</span></button>`;
      }).join('');
      const nowLine = isToday && nowHr >= 7.5 && nowHr <= 23.5
        ? `<div class="week-now-line" style="top:${topPad + (Math.max(DAY_START_HR, Math.min(DAY_END_HR, nowHr)) - DAY_START_HR) * pxHr}px"></div>`
        : '';
      return `<div class="week-col ${iso === state.selectedDate ? 'is-selected' : ''}" style="height:${totalH}px">${gridLines}${evs}${nowLine}</div>`;
    }).join('');

    return `<div class="week-grid-shell">${head}<div class="week-body"><div class="week-axis" style="height:${totalH}px">${axis}</div>${cols}</div></div>`;
  }

  function isCalendarInteractive() {
    if (state.dragTaskId) return true;
    if (window.AbyssalTimePicker && window.AbyssalTimePicker.isOpen()) return true;
    const editBackdrop = document.getElementById('editModalBackdrop');
    if (editBackdrop && (!editBackdrop.hidden || editBackdrop.classList.contains('is-open'))) {
      return true;
    }
    const quickForm = viewEl && viewEl.querySelector('#calQuickForm');
    if (quickForm && document.activeElement && quickForm.contains(document.activeElement)) {
      return true;
    }
    return false;
  }

  function renderCalendarView(preserveScroll = true) {
    if (!viewEl) return;
    const openTpTrigger = document.querySelector('.tp-trigger.is-open');
    if (window.AbyssalTimePicker && openTpTrigger && viewEl.contains(openTpTrigger)) {
      window.AbyssalTimePicker.close();
    }
    const prevScroller = viewEl.querySelector('#calTimelineScroll');
    const prevScrollTop = prevScroller ? prevScroller.scrollTop : null;
    const prevTitleEl = viewEl.querySelector('#calQuickTitle');
    const prevDraft = prevTitleEl ? prevTitleEl.value : '';
    const prevTime = state.prefillTime || (viewEl.querySelector('#calQuickTime')?.value || '');
    const prevDur = viewEl.querySelector('#calQuickDur')?.value || '60';
    const prevRepeat = Boolean(viewEl.querySelector('#calQuickRepeat')?.checked);
    const monthName = new Date(state.calYear, state.calMonth, 1).toLocaleDateString([], { month: 'long', year: 'numeric' });
    const info = formatDayHeading(state.selectedDate);
    const isToday = state.selectedDate === todayISO();
    const untimed = untimedActiveTasks();
    const autoPrio = window.AbyssalTasks && window.AbyssalTasks.computeCalendarPriority
      ? window.AbyssalTasks.computeCalendarPriority(state.selectedDate)
      : 'medium';
    const autoPrioLabel = (window.AbyssalTasks && window.AbyssalTasks.PRIO_LABELS && window.AbyssalTasks.PRIO_LABELS[autoPrio]) || 'Medium';

    viewEl.innerHTML = `
      <div class="cal-layout">
        <aside class="cal-rail">
          <div class="cal-rail-section">
            <div class="mini-cal-head">
              <span class="mini-cal-title">${esc(monthName)}</span>
              <div class="mini-cal-nav">
                <button type="button" class="dc-mini-btn" data-cal-month="-1" aria-label="Previous month">‹</button>
                <button type="button" class="dc-mini-btn" data-cal-month="1" aria-label="Next month">›</button>
              </div>
            </div>
            <div class="mini-cal-grid">${buildMiniMonthHTML()}</div>
          </div>

          <div class="cal-rail-divider"></div>

          <div class="cal-rail-section">
            <div class="cal-section-head">
              <p class="cal-section-label">Quick schedule</p>
              <span class="cal-section-date">${esc(`${info.day} ${info.mon}`)}</span>
            </div>
            <form class="cal-quick-form" id="calQuickForm" autocomplete="off">
              <input type="text" id="calQuickTitle" class="field-input field-input--compact" placeholder="${prevRepeat ? 'Weekly event title...' : 'Task title...'}" maxlength="160" value="${esc(prevDraft)}" required />
              <div class="cal-quick-row">
                <input type="hidden" id="calQuickTime" value="${esc(prevTime)}" />
                <button type="button" class="field-input field-input--compact tp-trigger ${prevTime ? '' : 'is-empty'}" id="calQuickTimeBtn" data-tp-target="calQuickTime" aria-label="Start time">
                  <span class="tp-val">${prevTime ? esc(prevTime) : '--:--'}</span>
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <circle cx="12" cy="12" r="8.5" stroke="currentColor" stroke-width="1.7" />
                    <path d="M12 7.5v4.5l3 1.8" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" />
                  </svg>
                </button>
                <select id="calQuickDur" class="field-input field-input--compact" aria-label="Duration">
                  <option value="15">15m</option>
                  <option value="30">30m</option>
                  <option value="45">45m</option>
                  <option value="60" selected>1h</option>
                  <option value="90">1h 30m</option>
                  <option value="120">2h</option>
                  <option value="180">3h</option>
                </select>
              </div>
              <label class="cal-quick-repeat">
                <input type="checkbox" id="calQuickRepeat" ${prevRepeat ? 'checked' : ''} />
                <span>Repeat weekly</span>
              </label>
              <div class="cal-quick-bottom">
                <span class="cal-auto-prio" id="calQuickAutoPrio" ${prevRepeat ? 'hidden' : ''}>
                  <span class="task-prio" data-priority="${esc(autoPrio)}"><span class="prio-dot" aria-hidden="true"></span>${esc(autoPrioLabel)}</span>
                </span>
                <span class="cal-quick-repeat-hint" id="calQuickRepeatHint" ${prevRepeat ? '' : 'hidden'}>Every ${esc(info.dow)} · Calendar only</span>
                <button type="submit" class="cal-quick-btn">Add</button>
              </div>
            </form>
          </div>

          <div class="cal-rail-divider"></div>

          <div class="cal-rail-section">
            <div class="cal-section-head">
              <p class="cal-section-label">Untimed</p>
              ${untimed.length ? `<span class="cal-section-count">${untimed.length}</span>` : ''}
            </div>
            <div class="unsched-list">
              ${untimed.length ? untimed.map((t) => {
                const uPrio = window.AbyssalTasks && window.AbyssalTasks.getEffectivePriority
                  ? window.AbyssalTasks.getEffectivePriority(t)
                  : t.priority;
                const uLabel = (window.AbyssalTasks && window.AbyssalTasks.PRIO_LABELS && window.AbyssalTasks.PRIO_LABELS[uPrio]) || '';
                return `
                <button type="button" class="unsched-item" draggable="true" data-unsched-place="${esc(t.id)}" data-drag-id="${esc(t.id)}">
                  <span class="drag-dots" aria-hidden="true">⋮⋮</span>
                  <span class="unsched-body">
                    <span class="unsched-title">${esc(t.title)}</span>
                    <span class="unsched-meta">${fmtDur(Number(t.durationMins) || 60)}${uLabel ? ` · ${esc(uLabel)}` : ''}${t.dueDate ? ` · ${esc(formatShortDate(t.dueDate))}` : ''}</span>
                  </span>
                  <span class="unsched-plus" aria-hidden="true">+</span>
                </button>
              `;
              }).join('') : '<div class="unsched-empty">All active tasks are scheduled.</div>'}
            </div>
          </div>
        </aside>

        <div class="cal-main">
          <div class="cal-main-head">
            <div class="cal-head-left">
              <button type="button" class="dc-mini-btn" data-cal-shift="${state.calMode === 'week' ? -7 : -1}" aria-label="Previous">‹</button>
              <h1 class="cal-head-title">${esc(info.full)}</h1>
              <button type="button" class="dc-mini-btn" data-cal-shift="${state.calMode === 'week' ? 7 : 1}" aria-label="Next">›</button>
              ${!isToday ? '<button type="button" class="dc-today-chip" data-cal-today="1">Today</button>' : ''}
            </div>
            <div class="cal-seg-switch" role="tablist" aria-label="Calendar view mode">
              <button type="button" class="cal-seg-btn ${state.calMode === 'day' ? 'is-active' : ''}" data-cal-mode="day">Day</button>
              <button type="button" class="cal-seg-btn ${state.calMode === 'week' ? 'is-active' : ''}" data-cal-mode="week">Week</button>
            </div>
          </div>
          ${state.calMode === 'day' ? buildDayTimelineHTML(state.selectedDate) : buildWeekGridHTML()}
        </div>
      </div>
    `;

    state.prefillTime = '';

    const nextDurEl = viewEl.querySelector('#calQuickDur');
    if (nextDurEl && Array.from(nextDurEl.options).some((opt) => opt.value === prevDur)) {
      nextDurEl.value = prevDur;
    }

    if (preserveScroll && prevScrollTop !== null) {
      const nextScroller = viewEl.querySelector('#calTimelineScroll');
      if (nextScroller) nextScroller.scrollTop = prevScrollTop;
    }
  }

  function renderAll(options) {
    const isPeriodic = Boolean(options && options.periodic);
    const autoScroll = Boolean(options && options.autoScroll);
    renderDayCurrent();
    if (viewEl && !viewEl.hidden) {
      if (isPeriodic && isCalendarInteractive()) return;
      renderCalendarView(!autoScroll);
      if (autoScroll && state.calMode === 'day') {
        requestAnimationFrame(() => scrollTimelineSmart(Boolean(options && options.smooth)));
      }
    }
  }

  // ==================== EVENTS ====================
  if (ribbonEl) {
    ribbonEl.addEventListener('click', (e) => {
      const shift = e.target.closest('[data-dc-shift]');
      if (shift) {
        state.selectedDate = shiftISO(state.selectedDate, Number(shift.dataset.dcShift));
        syncMonthToSelected();
        renderAll({ autoScroll: true, smooth: true });
        return;
      }
      if (e.target.closest('[data-dc-today]')) {
        state.selectedDate = todayISO();
        syncMonthToSelected();
        renderAll({ autoScroll: true, smooth: true });
        return;
      }
      if (e.target.closest('[data-dc-open]')) {
        if (window.AppRouter) window.AppRouter.switchView('calendar');
        return;
      }
      const recCap = e.target.closest('[data-dc-recurring]');
      if (recCap) {
        if (window.AppRouter) window.AppRouter.switchView('calendar');
        return;
      }
      const cap = e.target.closest('[data-dc-task]');
      if (cap && window.AbyssalTasks) {
        window.AbyssalTasks.highlightTaskCard(cap.dataset.dcTask);
      }
    });
  }

  if (viewEl) {
    viewEl.addEventListener('click', (e) => {
      const m = e.target.closest('[data-cal-month]');
      if (m) {
        const dt = new Date(state.calYear, state.calMonth + Number(m.dataset.calMonth), 1);
        state.calYear = dt.getFullYear();
        state.calMonth = dt.getMonth();
        renderCalendarView(true);
        return;
      }
      const pick = e.target.closest('[data-cal-pick]');
      if (pick) {
        state.selectedDate = pick.dataset.calPick;
        syncMonthToSelected();
        renderAll({ autoScroll: true, smooth: true });
        return;
      }
      const wPick = e.target.closest('[data-week-pick]');
      if (wPick) {
        state.selectedDate = wPick.dataset.weekPick;
        state.calMode = 'day';
        syncMonthToSelected();
        renderAll({ autoScroll: true, smooth: false });
        return;
      }
      const wRec = e.target.closest('[data-week-rec-date]');
      if (wRec) {
        state.selectedDate = wRec.dataset.weekRecDate;
        state.calMode = 'day';
        syncMonthToSelected();
        renderAll({ autoScroll: true, smooth: false });
        return;
      }
      const s = e.target.closest('[data-cal-shift]');
      if (s) {
        state.selectedDate = shiftISO(state.selectedDate, Number(s.dataset.calShift));
        syncMonthToSelected();
        renderAll({ autoScroll: true, smooth: true });
        return;
      }
      if (e.target.closest('[data-cal-today]')) {
        state.selectedDate = todayISO();
        syncMonthToSelected();
        renderAll({ autoScroll: true, smooth: true });
        return;
      }
      const mode = e.target.closest('[data-cal-mode]');
      if (mode) {
        state.calMode = mode.dataset.calMode;
        renderCalendarView(false);
        if (state.calMode === 'day') {
          requestAnimationFrame(() => scrollTimelineSmart(false));
        }
        return;
      }
      const fill = e.target.closest('[data-cal-fill]');
      if (fill) {
        if (window.AbyssalTimePicker) {
          window.AbyssalTimePicker.setValue('calQuickTime', fill.dataset.calFill);
        } else {
          const tInput = viewEl.querySelector('#calQuickTime');
          if (tInput) tInput.value = fill.dataset.calFill;
        }
        const titleInput = viewEl.querySelector('#calQuickTitle');
        if (titleInput) titleInput.focus();
        return;
      }
      const place = e.target.closest('[data-unsched-place]');
      if (place && window.AbyssalTasks) {
        const timed = combinedTimelineForDate(state.selectedDate);
        const slots = findFreeSlots(timed, 0.75);
        const targetHr = slots.length ? slots[0].start : 18.0;
        window.AbyssalTasks.scheduleTask(place.dataset.unschedPlace, state.selectedDate, fmtHour(targetHr));
        return;
      }
      const rm = e.target.closest('[data-tl-remove-rec]');
      if (rm && window.AbyssalRecurring) {
        e.stopPropagation();
        window.AbyssalRecurring.removeEvent(rm.dataset.tlRemoveRec);
        return;
      }
      const un = e.target.closest('[data-tl-unsched]');
      if (un && window.AbyssalTasks) {
        e.stopPropagation();
        window.AbyssalTasks.unscheduleTask(un.dataset.tlUnsched);
        return;
      }
      const tog = e.target.closest('[data-tl-toggle]');
      if (tog && window.AbyssalTasks) {
        e.stopPropagation();
        window.AbyssalTasks.toggleTask(tog.dataset.tlToggle);
        return;
      }
      const ev = e.target.closest('[data-tl-task]');
      if (ev && window.AbyssalTasks) {
        window.AbyssalTasks.openEdit(ev.dataset.tlTask);
      }
    });

    viewEl.addEventListener('change', (e) => {
      if (e.target.id !== 'calQuickRepeat') return;
      const isWeekly = Boolean(e.target.checked);
      const prioEl = viewEl.querySelector('#calQuickAutoPrio');
      const hintEl = viewEl.querySelector('#calQuickRepeatHint');
      const titleEl = viewEl.querySelector('#calQuickTitle');
      if (prioEl) prioEl.hidden = isWeekly;
      if (hintEl) hintEl.hidden = !isWeekly;
      if (titleEl) titleEl.placeholder = isWeekly ? 'Weekly event title...' : 'Task title...';
    });

    viewEl.addEventListener('submit', (e) => {
      if (e.target.id !== 'calQuickForm') return;
      e.preventDefault();
      const title = (viewEl.querySelector('#calQuickTitle')?.value || '').trim();
      const time = viewEl.querySelector('#calQuickTime')?.value || '';
      const dur = Number(viewEl.querySelector('#calQuickDur')?.value) || 60;
      const isWeekly = Boolean(viewEl.querySelector('#calQuickRepeat')?.checked);
      if (!title) return;

      if (isWeekly) {
        if (!time) {
          if (window.showToast) window.showToast('Select a start time for weekly events');
          const timeBtn = viewEl.querySelector('#calQuickTimeBtn');
          if (timeBtn) timeBtn.focus();
          return;
        }
        if (window.AbyssalRecurring && window.AbyssalRecurring.addEvent) {
          const weekday = parseISO(state.selectedDate).getDay();
          const created = window.AbyssalRecurring.addEvent({
            title,
            weekday,
            startTime: time,
            durationMins: dur,
            kind: 'recurring',
          });
          if (created) {
            const titleEl = viewEl.querySelector('#calQuickTitle');
            if (titleEl) {
              titleEl.value = '';
              titleEl.focus();
            }
          }
        }
        return;
      }

      const prio = (window.AbyssalTasks && window.AbyssalTasks.computeCalendarPriority && window.AbyssalTasks.computeCalendarPriority(state.selectedDate)) || 'medium';
      if (!window.AbyssalTasks) return;
      window.AbyssalTasks.addTaskFromCalendar({
        title,
        dueDate: state.selectedDate,
        dueTime: time,
        durationMins: dur,
        priority: prio,
      });
      const titleEl = viewEl.querySelector('#calQuickTitle');
      if (titleEl) {
        titleEl.value = '';
        titleEl.focus();
      }
    });

    // HTML5 drag-and-drop scheduling onto the Depth-Zone timeline (30-min snap)
    viewEl.addEventListener('dragstart', (e) => {
      const item = e.target.closest('[data-drag-id]');
      if (!item) return;
      state.dragTaskId = item.dataset.dragId;
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', state.dragTaskId);
    });

    viewEl.addEventListener('dragend', () => {
      state.dragTaskId = null;
      const track = viewEl.querySelector('#calDropTrack');
      const ghost = viewEl.querySelector('#calDropGhost');
      if (track) track.classList.remove('is-drag-over');
      if (ghost) ghost.hidden = true;
    });

    function snapDropHour(e, track) {
      const rect = track.getBoundingClientRect();
      const rawHr = DAY_START_HR + (e.clientY - rect.top - TRACK_TOP_PAD) / PX_PER_HR;
      const snapped = Math.round(rawHr * 2) / 2;
      return Math.max(DAY_START_HR, Math.min(22.5, snapped));
    }

    viewEl.addEventListener('dragover', (e) => {
      const track = e.target.closest('#calDropTrack');
      if (!track || !state.dragTaskId) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      track.classList.add('is-drag-over');
      const hr = snapDropHour(e, track);
      const ghost = viewEl.querySelector('#calDropGhost');
      if (ghost) {
        ghost.hidden = false;
        ghost.style.top = `${TRACK_TOP_PAD + (hr - DAY_START_HR) * PX_PER_HR}px`;
        ghost.textContent = `Drop at ${fmtHour(hr)}`;
      }
    });

    viewEl.addEventListener('dragleave', (e) => {
      const track = e.target.closest('#calDropTrack');
      if (track && !track.contains(e.relatedTarget)) {
        track.classList.remove('is-drag-over');
        const ghost = viewEl.querySelector('#calDropGhost');
        if (ghost) ghost.hidden = true;
      }
    });

    viewEl.addEventListener('drop', (e) => {
      const track = e.target.closest('#calDropTrack');
      if (!track) return;
      e.preventDefault();
      const id = e.dataTransfer.getData('text/plain') || state.dragTaskId;
      track.classList.remove('is-drag-over');
      const ghost = viewEl.querySelector('#calDropGhost');
      if (ghost) ghost.hidden = true;
      state.dragTaskId = null;
      if (!id || !window.AbyssalTasks) return;
      const hr = snapDropHour(e, track);
      window.AbyssalTasks.scheduleTask(id, state.selectedDate, fmtHour(hr));
    });
  }

  if (window.AbyssalTasks && window.AbyssalTasks.subscribe) {
    window.AbyssalTasks.subscribe((_tasks, meta) => {
      renderAll(meta && meta.periodic ? { periodic: true } : undefined);
    });
  }

  if (window.AbyssalRecurring && window.AbyssalRecurring.subscribe) {
    window.AbyssalRecurring.subscribe(() => {
      renderAll();
    });
  }

  window.AbyssalCalendar = {
    onViewEnter() {
      syncMonthToSelected();
      renderCalendarView(false);
      if (state.calMode === 'day') {
        requestAnimationFrame(() => scrollTimelineSmart(false));
      }
    },
    setDate(iso) {
      state.selectedDate = iso;
      syncMonthToSelected();
      renderAll({ autoScroll: true, smooth: true });
    },
    renderAll(options) {
      renderAll(options);
    },
  };

  renderAll();
  setInterval(() => {
    renderAll({ periodic: true });
  }, 30_000);
})();
