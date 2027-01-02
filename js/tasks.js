/**
 * tasks.js — To-Do List with auto-priority, deadlines, notes, search, filter,
 * sort, edit modal, and localStorage persistence.
 */
(function () {
  const STORAGE_KEY = 'abyssal_tasks_v1';
  const INIT_KEY = 'abyssal_tasks_init_v1';

  const els = {
    form: document.getElementById('taskForm'),
    titleInput: document.getElementById('taskTitleInput'),
    priorityInput: document.getElementById('taskPriorityInput'),
    priorityPills: document.querySelectorAll('.priority-pill'),
    dateInput: document.getElementById('taskDateInput'),
    timeInput: document.getElementById('taskTimeInput'),
    noteInput: document.getElementById('taskNoteInput'),
    filterTabs: document.querySelectorAll('.filter-tab'),
    searchInput: document.getElementById('taskSearchInput'),
    sortSelect: document.getElementById('taskSortSelect'),
    clearCompletedBtn: document.getElementById('clearCompletedBtn'),
    tasksScroll: document.getElementById('tasksScroll'),
    taskList: document.getElementById('taskList'),
    emptyState: document.getElementById('taskEmptyState'),
    emptyTitle: document.getElementById('emptyStateTitle'),
    emptyDesc: document.getElementById('emptyStateDesc'),
    statActive: document.getElementById('statActive'),
    statHigh: document.getElementById('statHigh'),
    statDone: document.getElementById('statDone'),
    statOverdueMeta: document.getElementById('statOverdueMeta'),
    statDueTodayMeta: document.getElementById('statDueTodayMeta'),
    navBadge: document.getElementById('navTaskBadge'),
    // Edit modal
    editBackdrop: document.getElementById('editModalBackdrop'),
    editModal: document.getElementById('editModal'),
    editCloseBtn: document.getElementById('editModalCloseBtn'),
    editCancelBtn: document.getElementById('editCancelBtn'),
    editForm: document.getElementById('editTaskForm'),
    editId: document.getElementById('editTaskId'),
    editTitle: document.getElementById('editTaskTitle'),
    editPriority: document.getElementById('editTaskPriority'),
    editPrioHint: document.getElementById('editPrioHint'),
    editDate: document.getElementById('editTaskDate'),
    editTime: document.getElementById('editTaskTime'),
    editDuration: document.getElementById('editTaskDuration'),
    editNote: document.getElementById('editTaskNote'),
  };

  let tasks = [];
  let currentFilter = 'all';
  let searchQuery = '';
  let sortMode = 'priority';
  const listeners = new Set();

  function notifyChange(meta) {
    listeners.forEach((fn) => {
      try {
        fn(tasks, meta);
      } catch (_) {
        // ignore listener errors
      }
    });
  }

  function formatDateISO(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function cryptoId() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return `t_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
  }

  function loadTasks() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        tasks = JSON.parse(raw);
        return;
      }
    } catch (_) {
      tasks = [];
    }

    if (!localStorage.getItem(INIT_KEY)) {
      const today = new Date();
      const tomorrow = new Date(today);
      tomorrow.setDate(today.getDate() + 1);
      const nextWeek = new Date(today);
      nextWeek.setDate(today.getDate() + 4);

      tasks = [
        {
          id: cryptoId(),
          title: 'Finish project presentation deck',
          note: 'Review charts and final summary slide before meeting',
          priority: 'high',
          dueDate: formatDateISO(today),
          dueTime: '18:00',
          completed: false,
          createdAt: Date.now() - 3600_000 * 3,
        },
        {
          id: cryptoId(),
          title: 'Deep focus study session (25 min)',
          note: 'Use the Timer view to stay locked in',
          priority: 'medium',
          dueDate: formatDateISO(tomorrow),
          dueTime: '10:30',
          completed: false,
          createdAt: Date.now() - 3600_000 * 2,
        },
        {
          id: cryptoId(),
          title: 'Check evening internet speed stability',
          note: 'Open Speed from the top bar',
          priority: 'low',
          dueDate: formatDateISO(nextWeek),
          dueTime: '',
          completed: false,
          createdAt: Date.now() - 3600_000,
        },
      ];
      localStorage.setItem(INIT_KEY, '1');
      saveTasks();
    }
  }

  function saveTasks() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks));
    } catch (_) {
      // ignore storage quota errors
    }
  }

  function getDeadlineInfo(task) {
    if (!task.dueDate) return { ts: Infinity, state: 'none', label: '' };
    const timePart = task.dueTime || '23:59';
    const due = new Date(`${task.dueDate}T${timePart}:00`);
    const now = new Date();
    const todayStr = formatDateISO(now);
    const tomorrow = new Date(now);
    tomorrow.setDate(now.getDate() + 1);
    const tomorrowStr = formatDateISO(tomorrow);

    const dateStr = due.toLocaleDateString([], { month: 'short', day: 'numeric' });
    const timeSuffix = task.dueTime ? ` ${task.dueTime}` : '';

    if (task.completed) {
      return {
        ts: due.getTime(),
        state: 'done',
        label: `${dateStr}${timeSuffix}`,
      };
    }

    if (due.getTime() < now.getTime()) {
      return {
        ts: due.getTime(),
        state: 'overdue',
        label: `Overdue ${dateStr}${timeSuffix}`,
      };
    }

    if (task.dueDate === todayStr) {
      return {
        ts: due.getTime(),
        state: 'today',
        label: `Today${timeSuffix}`,
      };
    }

    if (task.dueDate === tomorrowStr) {
      return {
        ts: due.getTime(),
        state: 'upcoming',
        label: `Tomorrow${timeSuffix}`,
      };
    }

    return {
      ts: due.getTime(),
      state: 'upcoming',
      label: `${dateStr}${timeSuffix}`,
    };
  }

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  const PRIO_RANK = { 'very-high': 0, high: 1, medium: 2, low: 3, none: 4 };
  const PRIO_LABELS = { 'very-high': 'Very high', high: 'High', medium: 'Medium', low: 'Low' };

  function computeCalendarPriority(dueDate) {
    if (!dueDate) return null;
    const parts = String(dueDate).split('-').map(Number);
    if (parts.length !== 3 || parts.some(Number.isNaN)) return null;
    const now = new Date();
    const todayUTC = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
    const dueUTC = Date.UTC(parts[0], parts[1] - 1, parts[2]);
    const diffDays = Math.round((dueUTC - todayUTC) / 86_400_000);
    if (diffDays <= 0) return 'very-high';
    if (diffDays === 1) return 'high';
    if (diffDays === 2) return 'medium';
    return 'low';
  }

  function getEffectivePriority(task) {
    return computeCalendarPriority(task && task.dueDate) || (task && task.priority) || 'none';
  }

  function updateStats() {
    const active = tasks.filter((t) => !t.completed);
    const done = tasks.filter((t) => t.completed);
    const highActive = active.filter((t) => {
      const p = getEffectivePriority(t);
      return p === 'very-high' || p === 'high';
    });
    const overdue = active.filter((t) => getDeadlineInfo(t).state === 'overdue');
    const today = active.filter((t) => getDeadlineInfo(t).state === 'today');

    if (els.statActive) els.statActive.textContent = String(active.length);
    if (els.statHigh) els.statHigh.textContent = String(highActive.length);
    if (els.statDone) els.statDone.textContent = String(done.length);

    if (els.statOverdueMeta) {
      els.statOverdueMeta.textContent = overdue.length ? `${overdue.length} overdue` : 'All on track';
    }
    if (els.statDueTodayMeta) {
      els.statDueTodayMeta.textContent = `${today.length} due today`;
    }

    if (els.clearCompletedBtn) {
      const doneCount = done.length;
      els.clearCompletedBtn.hidden = doneCount === 0;
      els.clearCompletedBtn.classList.toggle('is-hidden', doneCount === 0);
      els.clearCompletedBtn.textContent = doneCount > 0 ? `Clear done (${doneCount})` : 'Clear done';
    }

    if (els.navBadge) {
      els.navBadge.textContent = `${active.length} open`;
    }
  }

  function getFilteredTasks() {
    const q = searchQuery.trim().toLowerCase();
    const list = tasks.filter((t) => {
      const dl = getDeadlineInfo(t);
      const effPrio = getEffectivePriority(t);
      if (currentFilter === 'active' && t.completed) return false;
      if (currentFilter === 'completed' && !t.completed) return false;
      if (currentFilter === 'high' && ((effPrio !== 'very-high' && effPrio !== 'high') || t.completed)) return false;
      if (currentFilter === 'today' && (dl.state !== 'today' || t.completed)) return false;
      if (currentFilter === 'overdue' && (dl.state !== 'overdue' || t.completed)) return false;
      if (q) {
        const hay = `${t.title} ${t.note || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      if (a.completed !== b.completed) return a.completed ? 1 : -1;
      if (sortMode === 'priority') {
        const p = (PRIO_RANK[getEffectivePriority(a)] ?? 4) - (PRIO_RANK[getEffectivePriority(b)] ?? 4);
        if (p !== 0) return p;
        return getDeadlineInfo(a).ts - getDeadlineInfo(b).ts;
      }
      if (sortMode === 'deadline') {
        const d = getDeadlineInfo(a).ts - getDeadlineInfo(b).ts;
        if (d !== 0) return d;
        return (PRIO_RANK[getEffectivePriority(a)] ?? 4) - (PRIO_RANK[getEffectivePriority(b)] ?? 4);
      }
      if (sortMode === 'title' || sortMode === 'alpha') {
        return a.title.localeCompare(b.title);
      }
      return b.createdAt - a.createdAt;
    });

    return list;
  }

  function render(options) {
    const isPeriodic = Boolean(options && options.periodic);
    const changeMeta = isPeriodic ? { periodic: true } : undefined;
    updateStats();
    const visible = getFilteredTasks();
    if (!els.taskList) {
      notifyChange(changeMeta);
      return;
    }
    const prevScrollTop = els.tasksScroll ? els.tasksScroll.scrollTop : 0;
    els.taskList.innerHTML = '';

    if (!visible.length) {
      if (els.emptyState) els.emptyState.hidden = false;
      if (els.emptyTitle && els.emptyDesc) {
        if (searchQuery.trim()) {
          els.emptyTitle.textContent = 'No matching tasks';
          els.emptyDesc.textContent = 'Try adjusting your search or filter selection.';
        } else if (currentFilter === 'overdue') {
          els.emptyTitle.textContent = 'No overdue tasks';
          els.emptyDesc.textContent = 'Smooth sailing — you are on track.';
        } else if (currentFilter === 'completed') {
          els.emptyTitle.textContent = 'No completed tasks yet';
          els.emptyDesc.textContent = 'Check off a task to see it archived here.';
        } else {
          els.emptyTitle.textContent = 'Calm waters ahead';
          els.emptyDesc.textContent = 'Add your first task above.';
        }
      }
      notifyChange(changeMeta);
      return;
    }

    if (els.emptyState) els.emptyState.hidden = true;
    const frag = document.createDocumentFragment();

    for (const task of visible) {
      const dl = getDeadlineInfo(task);
      const effPrio = getEffectivePriority(task);
      const item = document.createElement('article');
      item.className = `task-item${task.completed ? ' is-completed' : ''}`;
      item.dataset.id = task.id;
      item.dataset.priority = effPrio;

      const prioLabel = PRIO_LABELS[effPrio] || '';
      const prioHtml = prioLabel
        ? `<span class="task-prio" data-priority="${effPrio}"><span class="prio-dot" aria-hidden="true"></span>${prioLabel}</span>`
        : '';

      const dueClass = dl.state === 'overdue'
        ? 'is-overdue'
        : dl.state === 'today'
          ? 'is-today'
          : dl.state === 'done'
            ? 'is-done'
            : '';
      const dueHtml = dl.state !== 'none'
        ? `<span class="task-due${dueClass ? ` ${dueClass}` : ''}">${escapeHtml(dl.label)}</span>`
        : '';

      const metaHtml = prioHtml || dueHtml
        ? `<div class="task-meta">${prioHtml}${dueHtml}</div>`
        : '';

      item.innerHTML = `
        <button type="button" class="task-check" data-action="toggle" aria-label="${task.completed ? 'Mark task incomplete' : 'Mark task complete'}">
          <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path d="M3.5 8.5l3 3 6-6.5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
        </button>
        <div class="task-body">
          <div class="task-title">${escapeHtml(task.title)}</div>
          ${task.note ? `<p class="task-note">${escapeHtml(task.note)}</p>` : ''}
        </div>
        ${metaHtml}
        <div class="task-actions">
          <button type="button" class="task-action-btn" data-action="edit" aria-label="Edit task" title="Edit">
            <svg viewBox="0 0 18 18" fill="none" aria-hidden="true">
              <path d="M12.4 3.1l2.5 2.5-8.6 8.6-3.1.6.6-3.1 8.6-8.6z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" />
            </svg>
          </button>
          <button type="button" class="task-action-btn" data-action="delete" aria-label="Delete task" title="Delete">
            <svg viewBox="0 0 18 18" fill="none" aria-hidden="true">
              <path d="M4 5.2h10M7.2 3.2h3.6M5.4 5.2l.6 9.2a1.2 1.2 0 0 0 1.2 1.1h3.6a1.2 1.2 0 0 0 1.2-1.1l.6-9.2" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
          </button>
        </div>
      `;

      frag.appendChild(item);
    }

    els.taskList.appendChild(frag);
    if (els.tasksScroll && prevScrollTop > 0) {
      els.tasksScroll.scrollTop = prevScrollTop;
    }
    notifyChange(changeMeta);
  }

  // Priority pills (optional legacy controls if present)
  els.priorityPills.forEach((pill) => {
    pill.addEventListener('click', () => {
      els.priorityPills.forEach((p) => p.classList.remove('is-selected'));
      pill.classList.add('is-selected');
      if (els.priorityInput) els.priorityInput.value = pill.dataset.priority;
    });
  });

  function addTask() {
    if (!els.titleInput) return;
    const title = els.titleInput.value.trim();
    if (!title) {
      els.titleInput.focus();
      window.showToast && window.showToast('Type a task first');
      return;
    }

    const newTask = {
      id: cryptoId(),
      title,
      note: els.noteInput ? els.noteInput.value.trim() : '',
      priority: els.priorityInput ? (els.priorityInput.value || 'none') : 'none',
      dueDate: els.dateInput ? (els.dateInput.value || '') : '',
      dueTime: els.timeInput ? (els.timeInput.value || '') : '',
      completed: false,
      createdAt: Date.now(),
    };

    tasks.unshift(newTask);
    currentFilter = 'all';
    els.filterTabs.forEach((tab) => tab.classList.toggle('is-active', tab.dataset.filter === 'all'));
    searchQuery = '';
    if (els.searchInput) els.searchInput.value = '';
    saveTasks();
    if (els.tasksScroll) els.tasksScroll.scrollTop = 0;
    render();

    els.titleInput.value = '';
    if (els.noteInput) els.noteInput.value = '';
    els.titleInput.focus();
    window.showToast && window.showToast('Task added');
  }

  const addButton = document.getElementById('taskSubmitBtn');
  if (addButton) {
    addButton.addEventListener('click', (e) => {
      e.preventDefault();
      addTask();
    });
  }
  if (els.titleInput) {
    els.titleInput.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.isComposing) return;
      e.preventDefault();
      addTask();
    });
  }
  if (els.form) {
    els.form.addEventListener('submit', (e) => {
      e.preventDefault();
      addTask();
    });
  }

  // List actions
  if (els.taskList) {
    els.taskList.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      const card = btn.closest('.task-item');
      if (!card) return;
      const id = card.dataset.id;
      const task = tasks.find((t) => t.id === id);
      if (!task) return;

      const action = btn.dataset.action;
      if (action === 'toggle') {
        task.completed = !task.completed;
        saveTasks();
        render();
        window.showToast && window.showToast(task.completed ? 'Task completed' : 'Task reopened');
      } else if (action === 'delete') {
        tasks = tasks.filter((t) => t.id !== id);
        saveTasks();
        render();
        window.showToast && window.showToast('Task removed');
      } else if (action === 'edit') {
        openEditModal(task);
      }
    });
  }

  // Filters, search, sort, clear completed
  els.filterTabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      els.filterTabs.forEach((t) => t.classList.remove('is-active'));
      tab.classList.add('is-active');
      currentFilter = tab.dataset.filter;
      if (els.tasksScroll) els.tasksScroll.scrollTop = 0;
      render();
    });
  });

  if (els.searchInput) {
    els.searchInput.addEventListener('input', () => {
      searchQuery = els.searchInput.value;
      if (els.tasksScroll) els.tasksScroll.scrollTop = 0;
      render();
    });
  }

  if (els.sortSelect) {
    els.sortSelect.addEventListener('change', () => {
      sortMode = els.sortSelect.value;
      if (els.tasksScroll) els.tasksScroll.scrollTop = 0;
      render();
    });
  }

  if (els.clearCompletedBtn) {
    els.clearCompletedBtn.addEventListener('click', () => {
      const before = tasks.length;
      tasks = tasks.filter((t) => !t.completed);
      const removed = before - tasks.length;
      if (removed > 0) {
        saveTasks();
        render();
        window.showToast && window.showToast(`Cleared ${removed} completed task${removed > 1 ? 's' : ''}`);
      } else {
        window.showToast && window.showToast('No completed tasks to clear');
      }
    });
  }

  // Edit modal
  function syncEditPriorityFromDate() {
    if (!els.editDate || !els.editPriority) return;
    const autoPrio = computeCalendarPriority(els.editDate.value);
    if (autoPrio) {
      els.editPriority.value = autoPrio;
      els.editPriority.disabled = true;
      if (els.editPrioHint) els.editPrioHint.hidden = false;
    } else {
      els.editPriority.disabled = false;
      if (els.editPrioHint) els.editPrioHint.hidden = true;
    }
  }

  function openEditModal(task) {
    if (!els.editModal || !els.editBackdrop) return;
    els.editId.value = task.id;
    els.editTitle.value = task.title;
    els.editDate.value = task.dueDate || '';
    els.editPriority.value = getEffectivePriority(task) !== 'none' ? getEffectivePriority(task) : 'medium';
    els.editTime.value = task.dueTime || '';
    if (window.AbyssalTimePicker) window.AbyssalTimePicker.sync('editTaskTime');
    if (els.editDuration) els.editDuration.value = String(task.durationMins || 60);
    els.editNote.value = task.note || '';
    syncEditPriorityFromDate();
    els.editBackdrop.hidden = false;
    els.editModal.hidden = false;
    els.editTitle.focus();
  }

  if (els.editDate) {
    els.editDate.addEventListener('input', syncEditPriorityFromDate);
    els.editDate.addEventListener('change', syncEditPriorityFromDate);
  }

  function closeEditModal() {
    if (window.AbyssalTimePicker) window.AbyssalTimePicker.close();
    if (els.editBackdrop) els.editBackdrop.hidden = true;
    if (els.editModal) els.editModal.hidden = true;
  }

  if (els.editCloseBtn) els.editCloseBtn.addEventListener('click', closeEditModal);
  if (els.editCancelBtn) els.editCancelBtn.addEventListener('click', closeEditModal);
  if (els.editBackdrop) els.editBackdrop.addEventListener('click', closeEditModal);

  if (els.editForm) {
    els.editForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const id = els.editId.value;
      const task = tasks.find((t) => t.id === id);
      if (!task) return;
      task.title = els.editTitle.value.trim() || task.title;
      task.dueDate = els.editDate.value;
      task.priority = computeCalendarPriority(task.dueDate) || els.editPriority.value;
      task.dueTime = els.editTime.value;
      if (els.editDuration) task.durationMins = Number(els.editDuration.value) || 60;
      task.note = els.editNote.value.trim();
      saveTasks();
      render();
      closeEditModal();
      window.showToast && window.showToast('Task updated');
    });
  }

  window.addEventListener('keydown', (e) => {
    if (
      e.key === 'Escape' &&
      els.editModal &&
      !els.editModal.hidden &&
      !(window.AbyssalTimePicker && window.AbyssalTimePicker.isOpen())
    ) {
      closeEditModal();
    }
  });

  // Public bridge for Calendar view & Day Current ribbon
  window.AbyssalTasks = {
    getTasks: () => tasks,
    formatDateISO,
    computeCalendarPriority,
    getEffectivePriority,
    PRIO_LABELS,
    toggleTask(id) {
      const task = tasks.find((t) => t.id === id);
      if (!task) return;
      task.completed = !task.completed;
      saveTasks();
      render();
      window.showToast && window.showToast(task.completed ? 'Task completed' : 'Task reopened');
    },
    openEdit(id) {
      const task = tasks.find((t) => t.id === id);
      if (task) openEditModal(task);
    },
    scheduleTask(id, dueDate, dueTime, durationMins) {
      const task = tasks.find((t) => t.id === id);
      if (!task) return;
      task.dueDate = dueDate || '';
      task.dueTime = dueTime || '';
      task.priority = computeCalendarPriority(task.dueDate) || task.priority || 'medium';
      if (durationMins) task.durationMins = Number(durationMins) || 60;
      saveTasks();
      render();
      window.showToast && window.showToast(dueTime ? `Scheduled at ${dueTime}` : 'Task updated');
    },
    unscheduleTask(id) {
      const task = tasks.find((t) => t.id === id);
      if (!task) return;
      task.dueTime = '';
      saveTasks();
      render();
      window.showToast && window.showToast('Moved to untimed tasks');
    },
    addTaskFromCalendar({ title, dueDate, dueTime, durationMins, priority }) {
      const clean = (title || '').trim();
      if (!clean) return null;
      const newTask = {
        id: cryptoId(),
        title: clean,
        note: '',
        priority: computeCalendarPriority(dueDate) || priority || 'medium',
        dueDate: dueDate || '',
        dueTime: dueTime || '',
        durationMins: Number(durationMins) || 60,
        completed: false,
        createdAt: Date.now(),
      };
      tasks.unshift(newTask);
      saveTasks();
      render();
      window.showToast && window.showToast(dueTime ? `Scheduled for ${dueTime}` : 'Task added');
      return newTask;
    },
    highlightTaskCard(id) {
      const task = tasks.find((t) => t.id === id);
      if (!task || !els.taskList) return;
      const currentlyVisible = getFilteredTasks().some((t) => t.id === id);
      if (!currentlyVisible) {
        currentFilter = 'all';
        searchQuery = '';
        if (els.searchInput) els.searchInput.value = '';
        els.filterTabs.forEach((tab) => tab.classList.toggle('is-active', tab.dataset.filter === 'all'));
        render();
      }
      const card = els.taskList.querySelector(`.task-item[data-id="${CSS.escape(id)}"]`);
      if (card) {
        card.scrollIntoView({ behavior: 'smooth', block: 'center' });
        card.classList.remove('is-calendar-pulse');
        void card.offsetWidth;
        card.classList.add('is-calendar-pulse');
        setTimeout(() => card.classList.remove('is-calendar-pulse'), 1600);
      }
    },
    subscribe(fn) {
      if (typeof fn === 'function') listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };

  loadTasks();
  render();

  // Refresh relative deadline labels every minute
  setInterval(() => render({ periodic: true }), 60_000);
})();
