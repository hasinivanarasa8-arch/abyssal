/**
 * tasks.js — To-Do List with priorities, deadlines, notes, search, filter, sort & localStorage persistence.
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
    editDate: document.getElementById('editTaskDate'),
    editTime: document.getElementById('editTaskTime'),
    editNote: document.getElementById('editTaskNote'),
  };

  let tasks = [];
  let currentFilter = 'all';
  let searchQuery = '';
  let sortMode = 'priority';

  function formatDateISO(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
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
          note: 'Open Network Speed from the corner menu',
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

  function cryptoId() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return `t_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
  }

  function pad2(n) {
    return String(n).padStart(2, '0');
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

    const timeLabel = task.dueTime ? ` · ${task.dueTime}` : '';
    if (task.completed) {
      return {
        ts: due.getTime(),
        state: 'done',
        label: due.toLocaleDateString([], { month: 'short', day: 'numeric' }) + timeLabel,
      };
    }

    if (due.getTime() < now.getTime()) {
      return {
        ts: due.getTime(),
        state: 'overdue',
        label: `Overdue · ${due.toLocaleDateString([], { month: 'short', day: 'numeric' })}${timeLabel}`,
      };
    }

    if (task.dueDate === todayStr) {
      return {
        ts: due.getTime(),
        state: 'today',
        label: `Today${timeLabel}`,
      };
    }

    if (task.dueDate === tomorrowStr) {
      return {
        ts: due.getTime(),
        state: 'upcoming',
        label: `Tomorrow${timeLabel}`,
      };
    }

    return {
      ts: due.getTime(),
      state: 'upcoming',
      label: due.toLocaleDateString([], { month: 'short', day: 'numeric' }) + timeLabel,
    };
  }

  function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }

  function updateStats() {
    const active = tasks.filter((t) => !t.completed);
    const done = tasks.filter((t) => t.completed);
    const highActive = active.filter((t) => t.priority === 'high');
    const overdue = active.filter((t) => getDeadlineInfo(t).state === 'overdue');
    const today = active.filter((t) => getDeadlineInfo(t).state === 'today');

    els.statActive.textContent = pad2(active.length);
    els.statHigh.textContent = pad2(highActive.length);
    els.statDone.textContent = pad2(done.length);

    els.statOverdueMeta.textContent = overdue.length ? `${overdue.length} overdue` : 'All on track';
    els.statDueTodayMeta.textContent = `${today.length} due today`;

    if (els.navBadge) {
      els.navBadge.textContent = `${active.length} open`;
    }
  }

  const PRIO_RANK = { high: 0, medium: 1, low: 2, none: 3 };

  function getFilteredTasks() {
    const q = searchQuery.trim().toLowerCase();
    const list = tasks.filter((t) => {
      const dl = getDeadlineInfo(t);
      if (currentFilter === 'active' && t.completed) return false;
      if (currentFilter === 'completed' && !t.completed) return false;
      if (currentFilter === 'high' && (t.priority !== 'high' || t.completed)) return false;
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
        const p = (PRIO_RANK[a.priority] ?? 3) - (PRIO_RANK[b.priority] ?? 3);
        if (p !== 0) return p;
        return getDeadlineInfo(a).ts - getDeadlineInfo(b).ts;
      }
      if (sortMode === 'deadline') {
        const d = getDeadlineInfo(a).ts - getDeadlineInfo(b).ts;
        if (d !== 0) return d;
        return (PRIO_RANK[a.priority] ?? 3) - (PRIO_RANK[b.priority] ?? 3);
      }
      if (sortMode === 'title') {
        return a.title.localeCompare(b.title);
      }
      return b.createdAt - a.createdAt;
    });

    return list;
  }

  function render() {
    updateStats();
    const visible = getFilteredTasks();
    els.taskList.innerHTML = '';

    if (!visible.length) {
      els.emptyState.hidden = false;
      if (searchQuery.trim()) {
        els.emptyTitle.textContent = 'No matching tasks';
        els.emptyDesc.textContent = 'Try adjusting your search or filter selection.';
      } else if (currentFilter === 'overdue') {
        els.emptyTitle.textContent = 'Zero overdue tasks';
        els.emptyDesc.textContent = 'Smooth sailing — you are ahead of schedule.';
      } else if (currentFilter === 'completed') {
        els.emptyTitle.textContent = 'No completed tasks yet';
        els.emptyDesc.textContent = 'Check off a task to see it archived here.';
      } else {
        els.emptyTitle.textContent = 'Calm waters ahead';
        els.emptyDesc.textContent = 'Add your first task above.';
      }
      return;
    }

    els.emptyState.hidden = true;
    const frag = document.createDocumentFragment();

    for (const task of visible) {
      const dl = getDeadlineInfo(task);
      const item = document.createElement('article');
      item.className = `task-item tilt-card${task.completed ? ' is-completed' : ''}`;
      item.dataset.id = task.id;
      item.dataset.priority = task.priority;
      item.dataset.tiltStrength = '4';

      const prioBadge =
        task.priority === 'high' || task.priority === 'low'
          ? `<span class="badge badge--${task.priority}">${task.priority.charAt(0).toUpperCase() + task.priority.slice(1)}</span>`
          : '';
      const deadlineBadge =
        dl.state !== 'none'
          ? `<span class="badge badge--deadline${dl.state === 'overdue' ? ' badge--overdue' : dl.state === 'today' ? ' badge--today' : ''}">
              <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <rect x="2" y="3" width="12" height="11" rx="2" stroke="currentColor" stroke-width="1.3" />
                <path d="M5 1.8v2.4M11 1.8v2.4M2 6.5h12" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" />
              </svg>
              ${escapeHtml(dl.label)}
            </span>`
          : '';
      const badgesHtml = prioBadge || deadlineBadge
        ? `<div class="task-badges">${prioBadge}${deadlineBadge}</div>`
        : '';

      item.innerHTML = `
        <span class="card-glare" aria-hidden="true"></span>
        <button type="button" class="task-check" data-action="toggle" aria-label="${task.completed ? 'Mark task incomplete' : 'Mark task complete'}">
          <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path d="M3.5 8.5l3 3 6-6.5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
        </button>
        <div class="task-content">
          <div class="task-title-row">
            <span class="task-title">${escapeHtml(task.title)}</span>
          </div>
          ${task.note ? `<p class="task-note">${escapeHtml(task.note)}</p>` : ''}
          ${badgesHtml}
        </div>
        <div class="task-actions">
          <button type="button" class="task-action-btn" data-action="edit" aria-label="Edit task" title="Edit">
            <svg viewBox="0 0 18 18" fill="none">
              <path d="M12.4 3.1l2.5 2.5-8.6 8.6-3.1.6.6-3.1 8.6-8.6z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" />
            </svg>
          </button>
          <button type="button" class="task-action-btn" data-action="delete" aria-label="Delete task" title="Delete">
            <svg viewBox="0 0 18 18" fill="none">
              <path d="M4 5.2h10M7.2 3.2h3.6M5.4 5.2l.6 9.2a1.2 1.2 0 0 0 1.2 1.1h3.6a1.2 1.2 0 0 0 1.2-1.1l.6-9.2" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
          </button>
        </div>
      `;

      frag.appendChild(item);
    }

    els.taskList.appendChild(frag);
    if (window.TiltFX) window.TiltFX.scan(els.taskList);
  }

  // Priority pills
  els.priorityPills.forEach((pill) => {
    pill.addEventListener('click', () => {
      els.priorityPills.forEach((p) => p.classList.remove('is-selected'));
      pill.classList.add('is-selected');
      els.priorityInput.value = pill.dataset.priority;
    });
  });

  function addTask() {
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
    els.searchInput.value = '';
    saveTasks();
    render();

    els.titleInput.value = '';
    if (els.noteInput) els.noteInput.value = '';
    els.titleInput.focus();
    window.showToast && window.showToast('Task added');
  }

  const addButton = document.getElementById('taskSubmitBtn');
  addButton?.addEventListener('click', (e) => {
    e.preventDefault();
    addTask();
  });
  els.titleInput.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing) return;
    e.preventDefault();
    addTask();
  });
  els.form.addEventListener('submit', (e) => {
    e.preventDefault();
    addTask();
  });

  // List actions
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

  // Filters, search, sort, clear completed
  els.filterTabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      els.filterTabs.forEach((t) => t.classList.remove('is-active'));
      tab.classList.add('is-active');
      currentFilter = tab.dataset.filter;
      render();
    });
  });

  els.searchInput.addEventListener('input', () => {
    searchQuery = els.searchInput.value;
    render();
  });

  els.sortSelect.addEventListener('change', () => {
    sortMode = els.sortSelect.value;
    render();
  });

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

  // Edit modal
  function openEditModal(task) {
    els.editId.value = task.id;
    els.editTitle.value = task.title;
    els.editPriority.value = task.priority;
    els.editDate.value = task.dueDate || '';
    els.editTime.value = task.dueTime || '';
    els.editNote.value = task.note || '';
    els.editBackdrop.hidden = false;
    els.editModal.hidden = false;
    els.editTitle.focus();
  }

  function closeEditModal() {
    els.editBackdrop.hidden = true;
    els.editModal.hidden = true;
  }

  els.editCloseBtn.addEventListener('click', closeEditModal);
  els.editCancelBtn.addEventListener('click', closeEditModal);
  els.editBackdrop.addEventListener('click', closeEditModal);

  els.editForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const id = els.editId.value;
    const task = tasks.find((t) => t.id === id);
    if (!task) return;
    task.title = els.editTitle.value.trim() || task.title;
    task.priority = els.editPriority.value;
    task.dueDate = els.editDate.value;
    task.dueTime = els.editTime.value;
    task.note = els.editNote.value.trim();
    saveTasks();
    render();
    closeEditModal();
    window.showToast && window.showToast('Task updated');
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !els.editModal.hidden) {
      closeEditModal();
    }
  });

  loadTasks();
  render();

  // Refresh relative deadline labels every minute
  setInterval(render, 60_000);
})();
