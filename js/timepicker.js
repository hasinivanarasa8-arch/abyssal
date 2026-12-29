/**
 * timepicker.js — Custom translucent Abyssal time picker replacing native browser popups.
 */
(function () {
  const popover = document.getElementById('abyssalTimePopover');
  if (!popover) return;

  const HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'));
  const MINUTES = Array.from({ length: 12 }, (_, i) => String(i * 5).padStart(2, '0'));

  let activeInputId = null;
  let activeTrigger = null;

  function findTrigger(inputId) {
    return document.querySelector(`[data-tp-target="${CSS.escape(inputId)}"]`);
  }

  function sync(inputId) {
    const input = document.getElementById(inputId);
    const btn = findTrigger(inputId);
    if (!input || !btn) return;
    const val = (input.value || '').trim();
    const span = btn.querySelector('.tp-val');
    if (span) span.textContent = val || '--:--';
    btn.classList.toggle('is-empty', !val);
  }

  function setValue(inputId, val) {
    const input = document.getElementById(inputId);
    if (!input) return;
    input.value = val || '';
    sync(inputId);
    if (activeInputId === inputId && !popover.hidden) {
      renderPopover(false);
    }
  }

  function parseParts(val) {
    if (!val || !val.includes(':')) return { h: '', m: '' };
    const [h, m] = val.split(':');
    return { h: (h || '').padStart(2, '0'), m: (m || '').padStart(2, '0') };
  }

  function positionPopover(btn) {
    const rect = btn.getBoundingClientRect();
    const popW = 236;
    const popH = 268;
    let left = rect.left;
    if (left + popW > window.innerWidth - 12) {
      left = Math.max(12, window.innerWidth - popW - 12);
    }
    let top = rect.bottom + 8;
    if (top + popH > window.innerHeight - 12 && rect.top - popH - 8 > 12) {
      top = rect.top - popH - 8;
    } else if (top + popH > window.innerHeight - 12) {
      top = Math.max(12, window.innerHeight - popH - 12);
    }
    popover.style.left = `${Math.round(left)}px`;
    popover.style.top = `${Math.round(top)}px`;
  }

  function renderPopover(scrollSelected = false) {
    if (!activeInputId) return;
    const input = document.getElementById(activeInputId);
    const val = input ? (input.value || '').trim() : '';
    const { h, m } = parseParts(val);
    const prevHourCol = popover.querySelector('#tpHourCol');
    const prevMinCol = popover.querySelector('#tpMinCol');
    const prevH = prevHourCol ? prevHourCol.scrollTop : null;
    const prevM = prevMinCol ? prevMinCol.scrollTop : null;

    popover.innerHTML = `
      <div class="cal-tp-head">
        <span class="cal-tp-title">Select time</span>
        <span class="cal-tp-readout"></span>
      </div>
      <div class="cal-tp-cols">
        <div class="cal-tp-col-wrap">
          <span class="cal-tp-col-lbl">Hour</span>
          <div class="cal-tp-col" id="tpHourCol">
            ${HOURS.map((hh) => `<button type="button" class="cal-tp-opt ${h === hh ? 'is-selected' : ''}" data-tp-hour="${hh}">${hh}</button>`).join('')}
          </div>
        </div>
        <div class="cal-tp-col-wrap">
          <span class="cal-tp-col-lbl">Min</span>
          <div class="cal-tp-col" id="tpMinCol">
            ${MINUTES.map((mm) => `<button type="button" class="cal-tp-opt ${m === mm ? 'is-selected' : ''}" data-tp-min="${mm}">${mm}</button>`).join('')}
          </div>
        </div>
      </div>
      <div class="cal-tp-foot">
        <button type="button" class="cal-tp-clear" data-tp-clear="1">Clear</button>
        <button type="button" class="cal-tp-done" data-tp-done="1">Done</button>
      </div>
    `;

    const readoutEl = popover.querySelector('.cal-tp-readout');
    if (readoutEl) readoutEl.textContent = val || '--:--';

    const hCol = popover.querySelector('#tpHourCol');
    const mCol = popover.querySelector('#tpMinCol');
    if (scrollSelected) {
      const hSel = hCol && (hCol.querySelector('.is-selected') || hCol.querySelector('[data-tp-hour="09"]'));
      const mSel = mCol && mCol.querySelector('.is-selected');
      if (hSel && hCol) hCol.scrollTop = Math.max(0, hSel.offsetTop - hCol.clientHeight / 2 + hSel.offsetHeight / 2);
      if (mSel && mCol) mCol.scrollTop = Math.max(0, mSel.offsetTop - mCol.clientHeight / 2 + mSel.offsetHeight / 2);
    } else {
      if (hCol && typeof prevH === 'number') hCol.scrollTop = prevH;
      if (mCol && typeof prevM === 'number') mCol.scrollTop = prevM;
    }
  }

  function close() {
    if (activeTrigger) activeTrigger.classList.remove('is-open');
    activeTrigger = null;
    activeInputId = null;
    popover.hidden = true;
  }

  function open(inputId, btn) {
    if (activeInputId === inputId && !popover.hidden) {
      close();
      return;
    }
    if (activeTrigger) activeTrigger.classList.remove('is-open');
    activeInputId = inputId;
    activeTrigger = btn;
    btn.classList.add('is-open');
    popover.hidden = false;
    renderPopover(true);
    positionPopover(btn);
  }

  document.addEventListener('click', (e) => {
    const trigger = e.target.closest('[data-tp-target]');
    if (trigger) {
      e.preventDefault();
      open(trigger.dataset.tpTarget, trigger);
      return;
    }
    if (!popover.hidden && !popover.contains(e.target)) {
      close();
    }
  });

  popover.addEventListener('click', (e) => {
    if (!activeInputId) return;
    const input = document.getElementById(activeInputId);
    if (!input) return;

    const hourBtn = e.target.closest('[data-tp-hour]');
    if (hourBtn) {
      const cur = parseParts(input.value);
      const nextM = cur.m || '00';
      setValue(activeInputId, `${hourBtn.dataset.tpHour}:${nextM}`);
      return;
    }

    const minBtn = e.target.closest('[data-tp-min]');
    if (minBtn) {
      const cur = parseParts(input.value);
      const nextH = cur.h || '09';
      setValue(activeInputId, `${nextH}:${minBtn.dataset.tpMin}`);
      return;
    }

    if (e.target.closest('[data-tp-clear]')) {
      setValue(activeInputId, '');
      close();
      return;
    }

    if (e.target.closest('[data-tp-done]')) {
      close();
    }
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !popover.hidden) {
      e.stopPropagation();
      close();
    }
  }, true);

  window.addEventListener('resize', () => {
    if (!popover.hidden && activeTrigger && document.contains(activeTrigger)) {
      positionPopover(activeTrigger);
    } else if (!popover.hidden) {
      close();
    }
  });

  window.AbyssalTimePicker = {
    sync,
    setValue,
    close,
    isOpen: () => !popover.hidden,
  };
})();
