(() => {
  const $ = id => document.getElementById(id);
  const key = 'potok.desk.v1';
  const fresh = phase => ({ phase, elapsed: 0, start: null, round: 1 });
  let state = {
    mode: 'focus', focus: fresh('focus'), timer: fresh('timer'), watch: fresh('watch'),
    prefs: { focus: 25, short: 5, long: 15, every: 4, autoRest: false, autoWork: false, minutes: 10, seconds: 0 },
    tasks: [], notes: '', laps: []
  };
  const warn = () => $('saved').textContent = 'Не удалось сохранить данные в браузере';
  try { state = JSON.parse(localStorage.getItem(key)) || state; } catch { warn(); }
  function save() {
    try { localStorage.setItem(key, JSON.stringify(state)); } catch { warn(); }
  }
  const p = state.prefs;
  const names = { focus: 'Фокус', short: 'Перерыв', long: 'Долгий отдых', timer: 'Таймер', watch: 'Секундомер' };
  const current = () => state[state.mode];
  const elapsed = (clock, now) => clock.elapsed + (clock.start === null ? 0 : Math.max(0, now - clock.start));
  const duration = clock => clock.phase === 'timer' ? (p.minutes * 60 + p.seconds) * 1000 : p[clock.phase] * 60000;
  function format(seconds) {
    const parts = [Math.floor(seconds / 60) % 60, seconds % 60];
    if (seconds >= 3600) parts.unshift(Math.floor(seconds / 3600));
    return parts.map(n => String(n).padStart(2, '0')).join(':');
  }

  const historyKey = 'potok.history.';
  const clocks = [state.focus, state.timer, state.watch];
  for (const c of clocks) {
    if (c.started == null && (c.start !== null || c.elapsed > 0) &&
        !(c === state.timer && c.start === null && c.elapsed >= duration(c))) {
      c.started = (c.start ?? Date.now()) - c.elapsed;
    }
  }
  if (state.notes) {
    current().draft = state.notes;
    delete state.notes;
  }
  const stamp = at => new Date(at).toLocaleString('ru-RU', {
    day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit'
  });
  function element(tag, text) {
    const node = document.createElement(tag);
    node.textContent = text;
    return node;
  }
  const lineTime = at => new Date(at).toLocaleTimeString('ru-RU');
  function lines(note) {
    return note.text.split(/\r?\n/).filter(text => text.trim()).map(text => ({ ...note, text }));
  }
  function noteRow(note) {
    const row = element('div', '');
    row.className = 'journal-note';
    const time = element('time', lineTime(note.at));
    time.dateTime = new Date(note.at).toISOString();
    time.title = stamp(note.at) + (note.offset == null ? '' : ', +' + format(Math.floor(note.offset / 1000)));
    row.append(time, element('span', note.text));
    return row;
  }
  function draftStatus(c) {
    $('draft-time').textContent = c.draft && c.draftAt != null ? lineTime(c.draftAt) : '';
    $('add-note').disabled = !c.draft?.trim();
  }
  function renderNotes() {
    const c = current();
    draftStatus(c);
    $('notes').value = c.draft || '';
    $('entries').replaceChildren(...(c.entries || []).flatMap(lines).map(noteRow));
  }
  function draftLines(c, now) {
    return lines({ text: c.draft || '', at: c.draftAt ?? now, offset: c.draftOffset ?? null });
  }
  function archive(c, end, completed = false) {
    const notes = [...draftLines(c, end), ...(c.entries || [])];
    if (c.started == null && !notes.length) return;
    const record = {
      phase: c.phase, start: c.started ?? notes.at(-1).at, end,
      ms: c.started == null ? 0 : elapsed(c, end), completed,
      tasks: state.tasks, notes, laps: c === state.watch ? state.laps : []
    };
    try {
      localStorage.setItem(historyKey + end + '.' + c.phase + '.' + record.start, JSON.stringify(record));
    } catch {
      warn();
      return false;
    }
    delete c.started;
    delete c.entries;
    delete c.draft;
    delete c.draftAt;
    delete c.draftOffset;
    if (c === current()) renderNotes();
    if ($('archive').open) renderHistory();
  }
  function renderHistory() {
    const list = $('records');
    list.replaceChildren();
    let keys;
    try {
      keys = Object.keys(localStorage).filter(k => k.startsWith(historyKey)).sort().reverse();
    } catch { warn(); return; }
    if (!keys.length) list.append(element('p', 'Здесь появятся завершённые сессии.'));
    for (const k of keys) {
      const r = JSON.parse(localStorage.getItem(k));
      const item = document.createElement('details');
      const summary = element('summary', names[r.phase] + ', ' + format(Math.floor(r.ms / 1000)) + ', ' + stamp(r.start));
      item.append(summary);
      item.ontoggle = () => {
        if (!item.open || item.children.length > 1) return;
        item.append(element('small', (r.completed ? 'По таймеру' : 'Вручную') + ', ' + stamp(r.end)));
        for (const task of r.tasks) item.append(element('p', (task.done ? '✓ ' : '○ ') + task.text));
        if (r.laps.length) item.append(element('p', 'Отсечки: ' + r.laps.map(ms => format(Math.floor(ms / 1000))).join(', ')));
        item.append(...r.notes.flatMap(lines).map(noteRow));
      };
      list.append(item);
    }
  }
  $('history-open').onclick = () => { renderHistory(); $('archive').showModal(); };
  function panel() {
    $('workspace').hidden = !!state.hidden;
    $('toggle-desk').setAttribute('aria-expanded', String(!state.hidden));
    $('toggle-desk').querySelector('span').textContent = state.hidden ? 'Показать панель' : 'Скрыть панель';
  }
  $('toggle-desk').onkeydown = e => e.stopPropagation();
  $('toggle-desk').onclick = () => {
    state.hidden = !state.hidden;
    panel();
    save();
  };
  panel();

  function advance(clock, start) {
    if (clock.phase === 'focus') {
      clock.phase = clock.round === p.every ? 'long' : 'short';
    } else {
      clock.round = clock.phase === 'long' ? 1 : clock.round + 1;
      clock.phase = 'focus';
    }
    clock.start = start;
    clock.elapsed = 0;
  }

  const modes = document.querySelectorAll('[data-mode]');
  let playerTitle = document.title;
  document.addEventListener('player-title', e => {
    playerTitle = e.detail;
    tick();
  });

  function displayTime(clock, ms) {
    return format(clock === state.watch ? Math.floor(ms / 1000) :
      Math.max(0, Math.ceil((duration(clock) - ms) / 1000)));
  }

  let permissionAsked = false;
  async function requestAlerts() {
    if (permissionAsked || window.Notification?.permission !== 'default') return;
    permissionAsked = true;
    try {
      await Notification.requestPermission();
    } catch {
      // The in-page alert also works where browser notifications are unavailable.
    }
  }

  const alertBox = $('pomodoro-alert');
  let alertTimeout;
  function clearNotice() {
    alertBox.textContent = '';
    $('notice').textContent = '';
  }
  function expireAlert() {
    clearTimeout(alertTimeout);
    if (!document.hidden && alertBox.textContent) {
      alertTimeout = setTimeout(() => { alertBox.textContent = ''; }, 12000);
    }
  }
  document.addEventListener('visibilitychange', expireAlert);

  function notifyPhaseEnd(focus) {
    const title = focus.phase === 'focus' ? 'Перерыв окончен' : 'Помодоро завершён';
    const next = names[focus.phase] + ' на ' + p[focus.phase] + ' мин';
    const body = focus.start === null ? 'Далее — ' + next : next + '. Отсчёт уже идёт.';
    $('notice').textContent = '';
    alertBox.textContent = title + '. ' + body;
    expireAlert();
    if (document.hasFocus() || window.Notification?.permission !== 'granted') return;
    try {
      new Notification(title, { body, tag: 'potok-pomodoro' });
    } catch {
      // Some mobile browsers only support notifications via service workers.
    }
  }

  // Carry overshoot into the next phase if a background tab wakes late.
  function tick() {
    const now = Date.now();
    const { focus, timer } = state;
    if (timer.start !== null && elapsed(timer, now) >= duration(timer)) {
      archive(timer, timer.start + duration(timer) - timer.elapsed, true);
      timer.start = null;
      timer.elapsed = duration(timer);
      $('notice').textContent = 'Время вышло';
      save();
    }
    if (focus.start !== null && elapsed(focus, now) >= duration(focus)) {
      do {
        const end = focus.start + duration(focus) - focus.elapsed;
        const auto = focus.phase === 'focus' ? p.autoRest : p.autoWork;
        archive(focus, end, true);
        advance(focus, auto ? end : null);
        if (auto) focus.started = end;
      } while (focus.start !== null && elapsed(focus, now) >= duration(focus));
      save();
      notifyPhaseEnd(focus);
    }
    const c = current();
    const watch = c === state.watch;
    const ms = elapsed(c, now);
    const done = !watch && ms >= duration(c);
    const value = displayTime(c, ms);
    $('remaining').classList.toggle('hours', value.length > 5);
    if ($('remaining').textContent !== value) $('remaining').textContent = value;
    $('arc').style.strokeDasharray = (watch ? ms % 60000 / 600 : Math.max(0, 100 - 100 * ms / duration(c))) + ' 100';
    if ($('phase').textContent !== names[c.phase]) $('phase').textContent = names[c.phase];
    const detail = c === focus ? 'Раунд ' + c.round + ' из ' + p.every :
      watch ? 'Отсечек: ' + state.laps.length : 'Из ' + format(duration(c) / 1000);
    if ($('round').textContent !== detail) $('round').textContent = detail;
    let prefix = c.start !== null ? value + ' ' + names[c.phase] : '';
    for (const button of modes) {
      const clock = state[button.dataset.mode];
      if (clock !== c && clock.start !== null) {
        const time = displayTime(clock, elapsed(clock, now));
        if (button.dataset.time !== time) button.dataset.time = time;
        if (!prefix) prefix = time + ' ' + names[clock.phase];
      } else if (button.hasAttribute('data-time')) {
        button.removeAttribute('data-time');
      }
    }
    prefix ||= $('notice').textContent || alertBox.textContent;
    const title = prefix ? prefix + ' — ' + playerTitle : playerTitle;
    if (document.title !== title) document.title = title;
    for (const b of $('phases').children) {
      const on = b.dataset.phase === c.phase;
      if (b.getAttribute('aria-pressed') === String(on)) continue;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on);
    }
    const action = c.start !== null ? 'Пауза' : done ? 'Повторить' : c.elapsed ? 'Продолжить' : 'Старт';
    if ($('run').textContent !== action) $('run').textContent = action;
    $('finish').disabled = c.started == null && !c.entries?.length && !c.draft?.trim();
    $('advance').disabled = watch && c.start === null;
  }

  function renderMode() {
    renderNotes();
    const mode = state.mode;
    modes.forEach(b => {
      b.classList.toggle('on', b.dataset.mode === mode);
      b.setAttribute('aria-pressed', b.dataset.mode === mode);
    });
    $('phases').hidden = mode !== 'focus';
    $('preferences').querySelector('summary span').textContent = mode === 'timer' ? 'Длительность' : 'Интервалы';
    $('preferences').hidden = mode === 'watch';
    $('preferences').open = mode === 'timer' && state.timer.start === null;
    $('cycle').disabled = $('cycle').hidden = mode !== 'focus';
    $('countdown').disabled = $('countdown').hidden = mode !== 'timer';
    $('advance').hidden = mode === 'timer';
    $('advance').textContent = mode === 'watch' ? 'Круг' : 'Далее';
    $('laps').hidden = mode !== 'watch';
    for (const [name, value] of Object.entries(p)) {
      const input = $('durations').elements[name];
      input[input.type === 'checkbox' ? 'checked' : 'value'] = value;
    }
    tick();
  }
  modes.forEach(b => b.onclick = () => {
    if (state.mode === b.dataset.mode) return;
    edited = false;
    state.mode = b.dataset.mode;
    renderMode();
    save();
  });
  for (const b of $('phases').children) b.onclick = () => {
    if (state.focus.phase === b.dataset.phase) return;
    if (state.focus.started != null) archive(state.focus, Date.now());
    Object.assign(state.focus, { phase: b.dataset.phase, elapsed: 0, start: null });
    clearNotice();
    save();
    tick();
  };
  let edited = false;
  $('durations').oninput = () => { edited = true; };
  $('durations').onsubmit = e => {
    e.preventDefault();
    const fields = e.target.elements;
    if (state.mode === 'timer' && !+fields.minutes.value && !+fields.seconds.value) {
      $('notice').textContent = 'Укажите хотя бы одну секунду';
      return;
    }
    if (current().started != null) archive(current(), Date.now());
    for (const name of Object.keys(p)) {
      const input = fields[name];
      if (!input.matches(':disabled')) p[name] = input.type === 'checkbox' ? input.checked : +input.value;
    }
    edited = false;
    Object.assign(current(), fresh(state.mode));
    $('preferences').open = false;
    clearNotice();
    save();
    tick();
  };
  $('run').onclick = () => {
    if (edited && current().start === null) {
      $('preferences').open = true;
      $('durations').requestSubmit();
      if (edited) return;
    }
    tick();
    const c = current();
    const now = Date.now();
    if (c.start === null) {
      if (c === state.timer && c.elapsed >= duration(c)) c.elapsed = 0;
      if (c === state.focus) requestAlerts();
      c.started ??= now;
      c.start = now;
      $('preferences').open = false;
    } else {
      c.elapsed = elapsed(c, now);
      c.start = null;
    }
    clearNotice();
    save();
    tick();
  };
  $('finish').onclick = $('restart').onclick = e => {
    const c = current();
    const finishing = e.currentTarget === $('finish');
    if ((c.started != null || finishing) && archive(c, Date.now()) === false) return;
    c.elapsed = 0;
    c.start = null;
    if (c === state.watch) {
      state.laps = [];
      renderLaps();
    }
    clearNotice();
    if (finishing) $('notice').textContent = 'Сессия сохранена';
    save();
    tick();
  };
  function renderLaps() {
    $('laps').replaceChildren(...state.laps.map(ms => {
      const li = document.createElement('li');
      li.textContent = format(Math.floor(ms / 1000)) + '.' + String(Math.floor(ms / 10) % 100).padStart(2, '0');
      return li;
    }));
    $('laps').scrollTop = $('laps').scrollHeight;
  }
  $('advance').onclick = () => {
    const c = current();
    if (c === state.watch) {
      state.laps.push(elapsed(c, Date.now()));
      renderLaps();
    } else {
      if (c.started != null) archive(c, Date.now());
      advance(c, null);
    }
    clearNotice();
    save();
    tick();
  };

  function count() {
    const done = state.tasks.filter(t => t.done).length;
    const total = state.tasks.length;
    $('count').hidden = !total;
    $('count').textContent = done + ' / ' + total;
    $('count').style.setProperty('--progress', total ? 100 * done / total + '%' : '0%');
  }
  function addRow(task) {
    const li = document.createElement('li');
    const label = document.createElement('label');
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = task.done;
    box.onchange = () => { task.done = box.checked; count(); save(); };
    label.append(box, task.text);
    const remove = document.createElement('button');
    remove.append($('remove-icon').content.cloneNode(true));
    remove.title = 'Удалить задачу';
    remove.setAttribute('aria-label', 'Удалить задачу ' + task.text);
    remove.onclick = () => {
      state.tasks.splice(state.tasks.indexOf(task), 1);
      li.remove();
      count();
      save();
    };
    li.append(label, remove);
    $('todo').append(li);
  }
  $('add-task').onsubmit = e => {
    e.preventDefault();
    const text = $('task').value.trim();
    if (!text) return;
    const task = { text, done: false };
    state.tasks.push(task);
    addRow(task);
    count();
    save();
    e.target.reset();
    $('task').focus();
  };
  function writeLines() {
    const c = current();
    if (!c.draft?.trim()) return;
    const now = Date.now();
    c.draftAt = now;
    c.draftOffset = c.started == null ? null : elapsed(c, now);
    (c.entries ??= []).unshift(...draftLines(c, now));
    c.draft = '';
    renderNotes();
    save();
    $('notes').focus();
  }
  $('notes').oninput = e => {
    const c = current();
    if (!c.draft?.trim()) {
      c.draftAt = Date.now();
      c.draftOffset = c.started == null ? null : elapsed(c, c.draftAt);
    }
    c.draft = e.target.value;
    if (c.draft.includes('\n') && c.draft.trim()) return writeLines();
    draftStatus(c);
    save();
  };
  $('add-note').onclick = writeLines;
  $('notes').onkeydown = e => {
    if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
      writeLines();
    }
  };
  state.tasks.forEach(addRow);
  count();
  renderMode();
  renderLaps();
  setInterval(tick, 250);
  document.addEventListener('visibilitychange', tick);
  if (new URLSearchParams(location.search).has('upload')) document.getElementById('upload-panel').open = true;
})();
