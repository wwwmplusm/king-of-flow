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

  // Carry overshoot into the next phase if a background tab wakes late.
  let playerTitle = document.title;
  let lastTitle;
  function tick() {
    const now = Date.now();
    const { focus, timer } = state;
    if (timer.start !== null && elapsed(timer, now) >= duration(timer)) {
      timer.start = null;
      timer.elapsed = duration(timer);
      $('notice').textContent = 'Время вышло';
      save();
    }
    if (focus.start !== null && elapsed(focus, now) >= duration(focus)) {
      do {
        const end = focus.start + duration(focus) - focus.elapsed;
        const auto = focus.phase === 'focus' ? p.autoRest : p.autoWork;
        advance(focus, auto ? end : null);
      } while (focus.start !== null && elapsed(focus, now) >= duration(focus));
      $('notice').textContent = 'Pomodoro · ' + names[focus.phase];
      save();
    }
    const c = current();
    const watch = c === state.watch;
    const ms = elapsed(c, now);
    const done = !watch && ms >= duration(c);
    const value = format(watch ? Math.floor(ms / 1000) : Math.max(0, Math.ceil((duration(c) - ms) / 1000)));
    $('remaining').classList.toggle('hours', value.length > 5);
    if ($('remaining').textContent !== value) $('remaining').textContent = value;
    $('arc').style.strokeDasharray = (watch ? ms % 60000 / 600 : Math.max(0, 100 - 100 * ms / duration(c))) + ' 100';
    if ($('phase').textContent !== names[c.phase]) $('phase').textContent = names[c.phase];
    const detail = c === focus ? 'Раунд ' + c.round + ' из ' + p.every :
      watch ? 'Отсечек · ' + state.laps.length : 'Из ' + format(duration(c) / 1000);
    if ($('round').textContent !== detail) $('round').textContent = detail;
    if (lastTitle !== document.title) playerTitle = document.title;
    const prefix = c.start !== null ? value + ' · ' + names[c.phase] : $('notice').textContent;
    lastTitle = prefix ? prefix + ' — ' + playerTitle : playerTitle;
    if (document.title !== lastTitle) document.title = lastTitle;
    for (const b of $('phases').children) {
      const on = b.dataset.phase === c.phase;
      if (b.getAttribute('aria-pressed') === String(on)) continue;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on);
    }
    const action = c.start !== null ? 'Пауза' : done ? 'Повторить' : c.elapsed ? 'Продолжить' : 'Старт';
    if ($('run').textContent !== action) $('run').textContent = action;
    $('advance').disabled = watch && c.start === null;
  }

  function renderMode() {
    const mode = state.mode;
    document.querySelectorAll('[data-mode]').forEach(b => {
      b.classList.toggle('on', b.dataset.mode === mode);
      b.setAttribute('aria-pressed', b.dataset.mode === mode);
    });
    $('phases').hidden = mode !== 'focus';
    $('preferences').querySelector('summary').textContent = mode === 'timer' ? 'Длительность' : 'Настройки интервалов';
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
  document.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => {
    if (state.mode === b.dataset.mode) return;
    edited = false;
    state.mode = b.dataset.mode;
    renderMode();
    save();
  });
  for (const b of $('phases').children) b.onclick = () => {
    if (state.focus.phase === b.dataset.phase) return;
    Object.assign(state.focus, { phase: b.dataset.phase, elapsed: 0, start: null });
    $('notice').textContent = '';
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
    for (const name of Object.keys(p)) {
      const input = fields[name];
      if (!input.matches(':disabled')) p[name] = input.type === 'checkbox' ? input.checked : +input.value;
    }
    edited = false;
    state[state.mode] = fresh(state.mode);
    $('preferences').open = false;
    $('notice').textContent = '';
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
      c.start = now;
      $('preferences').open = false;
    } else {
      c.elapsed = elapsed(c, now);
      c.start = null;
    }
    $('notice').textContent = '';
    save();
    tick();
  };
  $('restart').onclick = () => {
    const c = current();
    c.elapsed = 0;
    c.start = null;
    if (c === state.watch) {
      state.laps = [];
      renderLaps();
    }
    $('notice').textContent = '';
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
    } else advance(c, null);
    $('notice').textContent = '';
    save();
    tick();
  };

  function count() {
    $('count').textContent = state.tasks.filter(t => t.done).length + ' / ' + state.tasks.length;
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
    remove.textContent = '×';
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
  $('notes').value = state.notes;
  $('notes').oninput = e => { state.notes = e.target.value; save(); };
  state.tasks.forEach(addRow);
  count();
  renderMode();
  renderLaps();
  setInterval(tick, 250);
  document.addEventListener('visibilitychange', tick);
})();

(() => {
  const waves = document.getElementById('waves');
  for (let i = 0; i < 32; i++) {
    const line = document.createElementNS(waves.namespaceURI, 'path');
    const t = i / 31;
    line.setAttribute('d', `M-10 ${90 - 32*t} C130 ${155 - 155*t} 180 ${-92 + 270*t} 350 ${74 + 12*t} S540 ${-14 + 204*t} 730 ${82 - 44*t}`);
    line.setAttribute('opacity', 0.32 + 0.6*t);
    waves.append(line);
  }
  if (new URLSearchParams(location.search).has('upload')) document.getElementById('upload-panel').open = true;
})();
