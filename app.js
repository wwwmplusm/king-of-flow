(() => {
  const engine = new Engine();
  const DEPTHS = [0, 0.3, 0.55, 0.8];
  const $ = s => document.querySelector(s);

  const SHUFFLE_MIN = [4, 8];

  let idx = 0, rt = null, playing = false, trackStart = 0, timerMin = 0, timerEnd = null, filter = '';
  let shuffle = localStorage.getItem('potok.shuffle') === '1', history = [], autoAt = null;
  let mode = 'track', rig = null;
  let rigParams = loadRig();

  const visible = () => TRACKS.map((tr, k) => k).filter(k => !filter || TRACKS[k].category === filter || TRACKS[k].tags?.includes(filter));
  const randomNext = () => {
    const v = visible(), recent = history.slice(-Math.floor(v.length / 2));
    const pool = v.filter(k => k !== idx && !recent.includes(k));
    return pick(pool.length ? pool : v.filter(k => k !== idx).concat(v.length === 1 ? v : []));
  };
  const shift = d => {
    if (mode === 'rig') {
      const cur = rigMatch(rigParams);
      if (shuffle && d > 0) return applyPreset(pick(RIG_PRESETS.filter(p => p !== cur)));
      const i = RIG_PRESETS.indexOf(cur);
      const n = RIG_PRESETS.length;
      return applyPreset(RIG_PRESETS[i < 0 ? (d > 0 ? 0 : n - 1) : (i + d + n) % n]);
    }
    if (shuffle) {
      if (d > 0) return play(randomNext());
      if (history.length) return play(history.pop(), false);
      return;
    }
    const v = visible(), p = v.indexOf(idx);
    play(p < 0 ? v[0] : v[(p + d + v.length) % v.length]);
  };
  const scheduleAuto = () => {
    const live = mode === 'rig' ? rig && rig.running : rt;
    const hold = mode === 'track' && TRACKS[idx] && TRACKS[idx].study;
    autoAt = shuffle && playing && !hold && engine.ctx && live ? engine.ctx.currentTime + rand(...SHUFFLE_MIN) * 60 : null;
  };
  const setShuffle = on => {
    shuffle = on;
    localStorage.setItem('potok.shuffle', on ? '1' : '0');
    $('#shuffle').classList.toggle('on', on);
    scheduleAuto();
  };

  const band = hz => hz >= 12 ? 'β-ритм' : hz >= 8 ? 'α-ритм' : hz >= 4 ? 'θ-ритм' : 'δ-ритм';
  const inkOn = hex => {
    const n = parseInt(hex.slice(1), 16);
    const lin = c => ((c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    const L = 0.2126 * lin(n >> 16) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
    return L > 0.18 ? '#141415' : '#ededed';
  };
  const fmt = s => {
    s = Math.max(0, Math.floor(s));
    const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, sec = s % 60;
    const mm = String(m).padStart(2, '0'), ss = String(sec).padStart(2, '0');
    return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
  };

  function renderList() {
    const ul = $('#tracks');
    ul.innerHTML = '';
    visible().forEach(k => {
      const tr = TRACKS[k], li = document.createElement('li');
      const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
      li.innerHTML = `
        <button>
          <span class="sw" style="--a:${tr.colors[0]};--b:${tr.colors[1]}"></span>
          <span><div class="name">${esc(tr.name)}</div><div class="sub">${esc(tr.subtitle)}</div></span>
          <span class="right">${esc(tr.category)}</span>
        </button>`;
      li.querySelector('button').dataset.k = k;
      li.querySelector('button').onclick = () => play(k);
      ul.appendChild(li);
    });
  }

  function loadRig() {
    const p = {};
    for (const k of RIG_KEYS) p[k] = RIG_PRESETS[0][k];
    try {
      const saved = JSON.parse(localStorage.getItem('potok.rig') || 'null');
      if (saved) for (const k of RIG_KEYS) if (typeof saved[k] === 'number') p[k] = saved[k];
    } catch (_) {}
    return p;
  }

  function saveRig() {
    localStorage.setItem('potok.rig', JSON.stringify(rigParams));
  }

  function refreshRig(p) {
    for (const k of RIG_KEYS) {
      const out = document.getElementById('rig-' + k + '-v');
      if (!out) continue;
      if (k === 'bright') out.textContent = hzText(rigBrightHz(p.bright));
      else if (k === 'lowcut') out.textContent = hzText(rigLowHz(p.lowcut));
      else if (k === 'mod') out.textContent = p.mod ? `${p.mod} Гц` : 'выкл';
      else if (k === 'width') out.textContent = p.width === 0 ? 'моно' : p.width === 100 ? 'стерео' : `${p.width}%`;
      else out.textContent = String(p[k]);
    }
    const bar = $('#rig-balance');
    const parts = [['#d6d3d1', p.white], ['#f472b6', p.pink], ['#c2410c', p.brown]];
    const sum = parts.reduce((s, x) => s + x[1], 0);
    bar.innerHTML = sum ? parts.map(([c, v]) => `<span style="flex:${v} 1 0;background:${c}"></span>`).join('') : '';
    const m = rigMatch(p);
    document.querySelectorAll('#rig-presets button').forEach(b => b.classList.toggle('on', !!(m && b.dataset.id === m.id)));
  }

  function writeRig(p) {
    for (const k of RIG_KEYS) document.getElementById('rig-' + k).value = p[k];
    refreshRig(p);
  }

  function readRig() {
    const p = {};
    for (const k of RIG_KEYS) p[k] = +document.getElementById('rig-' + k).value;
    return p;
  }

  function applyPreset(pre) {
    rigParams = {};
    for (const k of RIG_KEYS) rigParams[k] = pre[k];
    writeRig(rigParams);
    saveRig();
    if (rig && rig.built) rig.apply(rigParams);
    if (playing && mode === 'track') return playRig();
    if (mode === 'rig') updateUI();
  }

  function onRigInput() {
    rigParams = readRig();
    saveRig();
    refreshRig(rigParams);
    if (rig && rig.built) rig.apply(rigParams);
    if (playing && mode === 'track') playRig();
    else if (mode === 'rig') updateUI();
  }

  function presentation() {
    if (mode === 'rig') {
      return {
        name: rigTitle(rigParams),
        subtitle: rigBlurb(rigParams),
        category: 'Конструктор',
        mod: rigParams.mod,
        colors: rigPalette(rigParams),
        tune: rigTune(rigParams),
      };
    }
    return TRACKS[idx];
  }

  function updateUI() {
    const tr = presentation();
    document.documentElement.style.setProperty('--c1', tr.colors[0]);
    document.documentElement.style.setProperty('--c2', tr.colors[1]);
    document.documentElement.style.setProperty('--ink', inkOn(tr.colors[0]));
    $('#title').textContent = tr.name;
    $('#subtitle').textContent = tr.subtitle;
    $('#tune').textContent = tr.tune || (rt && mode !== 'rig' ? rt.label : '');
    $('#mod').textContent = tr.mod ? `Модуляция ${tr.mod} Гц · ${band(tr.mod)}` : 'Модуляция выкл';
    document.querySelectorAll('#tracks button').forEach(b => b.classList.toggle('active', mode === 'track' && +b.dataset.k === idx));
    $('#play').classList.toggle('playing', playing);
    document.title = playing ? `${tr.name} — Поток` : 'Поток';
    if ('mediaSession' in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({ title: tr.name, artist: 'Поток', album: tr.category });
      navigator.mediaSession.playbackState = playing ? 'playing' : 'paused';
    }
  }

  function playRig() {
    engine.init();
    if (!rig) rig = new NoiseRig(engine);
    rig.params = rigParams;
    const ctx = engine.ctx;
    if (ctx.state === 'suspended') ctx.resume();
    engine.master.gain.cancelScheduledValues(ctx.currentTime);
    engine.master.gain.setTargetAtTime(engine.volume, ctx.currentTime, 0.05);
    const cross = (rt && !rt.stopping) || (rig.running && playing);
    if (rt && !rt.stopping) rt.stop(2.5);
    const was = rig.running;
    rig.start(cross ? 2.5 : 1.2);
    if (!was) trackStart = ctx.currentTime;
    mode = 'rig';
    playing = true;
    if (timerMin && !timerEnd) timerEnd = ctx.currentTime + timerMin * 60;
    scheduleAuto();
    updateUI();
  }

  function play(k, remember = true) {
    if (k === undefined) return;
    mode = 'track';
    engine.init();
    const ctx = engine.ctx;
    if (remember && rt && k !== idx) history = [...history, idx].slice(-50);
    idx = (k + TRACKS.length) % TRACKS.length;
    const cross = (rt && !rt.stopping) || (rig && rig.built);
    if (rig && rig.built) rig.stop(2.5);
    if (ctx.state === 'suspended') ctx.resume();
    engine.master.gain.cancelScheduledValues(ctx.currentTime);
    engine.master.gain.setTargetAtTime(engine.volume, ctx.currentTime, 0.05);
    const fadeIn = cross ? 2.5 : 1.2;
    if (rt && !rt.stopping) rt.stop(2.5);
    rt = new TrackRuntime(engine, TRACKS[idx]);
    rt.start(fadeIn);
    trackStart = ctx.currentTime;
    playing = true;
    if (timerMin && !timerEnd) timerEnd = ctx.currentTime + timerMin * 60;
    scheduleAuto();
    updateUI();
  }

  async function pause() {
    if (!engine.ctx || !playing) return;
    playing = false;
    updateUI();
    engine.master.gain.setTargetAtTime(0, engine.ctx.currentTime, 0.08);
    await new Promise(r => setTimeout(r, 400));
    if (!playing) await engine.ctx.suspend();
  }

  async function resume() {
    playing = true;
    updateUI();
    await engine.ctx.resume();
    engine.master.gain.setTargetAtTime(engine.volume, engine.ctx.currentTime, 0.1);
  }

  function toggle() {
    if (mode === 'rig') {
      if (!playing || !rig || !rig.running) return playRig();
      return pause();
    }
    if (!rt) return play(shuffle ? pick(visible()) : idx);
    playing ? pause() : resume();
  }

  function setSeg(id, v) {
    document.querySelectorAll(`#${id} button`).forEach(b => b.classList.toggle('on', +b.dataset.v === v));
  }

  $('#play').onclick = toggle;
  $('#next').onclick = () => shift(1);
  $('#prev').onclick = () => shift(-1);
  $('#shuffle').onclick = () => setShuffle(!shuffle);

  document.querySelectorAll('#filter button').forEach(b => b.onclick = () => {
    document.querySelectorAll('#filter button').forEach(x => x.classList.toggle('on', x === b));
    const cons = b.dataset.v === 'constructor';
    $('#constructor').classList.toggle('on', cons);
    $('#tracks').style.display = cons ? 'none' : '';
    if (cons) {
      if (playing && mode === 'track') playRig();
      else { mode = 'rig'; updateUI(); }
      return;
    }
    filter = b.dataset.v;
    if (mode === 'rig' && (!rig || !rig.running)) mode = 'track';
    renderList();
    updateUI();
  });

  document.querySelectorAll('#depth button').forEach(b => b.onclick = () => {
    const v = +b.dataset.v;
    setSeg('depth', v);
    engine.setDepth(DEPTHS[v]);
    if (rig) rig.setDepth(DEPTHS[v]);
  });

  document.querySelectorAll('#timer button').forEach(b => b.onclick = () => {
    timerMin = +b.dataset.v;
    setSeg('timer', timerMin);
    timerEnd = timerMin && engine.ctx && playing ? engine.ctx.currentTime + timerMin * 60 : null;
  });

  $('#vol').oninput = e => engine.setVolume(Math.pow(e.target.value / 100, 2));

  document.addEventListener('keydown', e => {
    if (e.target.closest('input, textarea, .desk, #scene')) return;
    if (e.code === 'Space') { e.preventDefault(); toggle(); }
    else if (e.code === 'ArrowRight') shift(1);
    else if (e.code === 'ArrowLeft') shift(-1);
    else if (e.code === 'KeyS') setShuffle(!shuffle);
    else if (/^Digit[1-9]$/.test(e.code)) {
      if ($('#constructor').classList.contains('on')) {
        const pre = RIG_PRESETS[+e.code.slice(5) - 1];
        if (pre) applyPreset(pre);
        return;
      }
      const k = visible()[+e.code.slice(5) - 1];
      if (k !== undefined) play(k);
    }
  });

  if ('mediaSession' in navigator) {
    navigator.mediaSession.setActionHandler('play', () => {
      if (playing) return;
      if (mode === 'rig') return rig && rig.running ? resume() : playRig();
      return rt ? resume() : play(idx);
    });
    navigator.mediaSession.setActionHandler('pause', pause);
    navigator.mediaSession.setActionHandler('nexttrack', () => shift(1));
    navigator.mediaSession.setActionHandler('previoustrack', () => shift(-1));
  }

  const cv = $('#viz'), g = cv.getContext('2d');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let data, lastFrame = 0, phase = 0, level = 0, still;

  const scene = $('#scene');
  let waves = localStorage.getItem('potok.scene') === 'waves';
  function updateScene() {
    scene.title = waves ? 'Показать горы' : 'Показать волны';
    scene.setAttribute('aria-label', scene.title);
    scene.classList.toggle('waves', waves);
  }
  updateScene();
  scene.onclick = () => {
    waves = !waves;
    updateScene();
    draw();
    localStorage.setItem('potok.scene', waves ? 'waves' : 'mountains');
  };
  const volume = $('#vol');
  const paintVolume = () => volume.style.setProperty('--volume', volume.value + '%');
  volume.addEventListener('input', paintVolume);
  paintVolume();

  function draw() {
    const now = performance.now();
    const live = playing && !reducedMotion.matches;
    if (live && now - lastFrame < 32 && lastFrame) return;
    const w = cv.clientWidth, h = cv.clientHeight, dpr = window.devicePixelRatio || 1;
    const { colors } = presentation();
    const key = [waves, w, h, dpr, ...colors].join();
    if (!live && still === key) return;
    still = live ? null : key;
    if (cv.width !== Math.round(w*dpr) || cv.height !== Math.round(h*dpr)) {
      cv.width = Math.round(w*dpr);
      cv.height = Math.round(h*dpr);
    }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    if (live && engine.analyser) {
      data ??= new Uint8Array(engine.analyser.frequencyBinCount);
      engine.analyser.getByteFrequencyData(data);
      level += (data.subarray(0, 64).reduce((a, b) => a + b, 0) / (64 * 255) - level) * .12;
    } else level = 0;
    if (live) phase += Math.min(50, now - lastFrame) * .00065;
    lastFrame = now;

    if (!waves) {
      g.save();
      drawLandscape(g, w, h, colors, phase, level);
      g.restore();
      return;
    }
    const grad = g.createLinearGradient(0, 0, w, 0);
    grad.addColorStop(0, colors[0]);
    grad.addColorStop(.68, colors[1]);
    grad.addColorStop(1, colors[0]);
    g.strokeStyle = grad;
    g.globalCompositeOperation = 'lighter';
    // Bundles of fine contours converge at the crests and fan out in the troughs.
    for (let band = 0; band < 2; band++) {
      for (let i = 0; i <= 44; i++) {
        const t = i / 44, a = phase + band * 2.4;
        g.beginPath();
        for (let j = 0; j <= 120; j++) {
          const x = j / 120;
          const y = Math.sin(x * 7.6 + a + t * 1.45) * (.18 + level * .1)
            + Math.sin(x * 13 - a * .7 - t * 1.7) * .105
            + (t - .5) * .17 + band * .06;
          g.lineTo(x * w, (.48 + y) * h);
        }
        g.globalAlpha = (.12 + .48 * t ** 5) * (band ? .48 : 1);
        g.lineWidth = .75;
        g.stroke();
      }
    }
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
  }

  function frame() {
    draw();
    if (engine.ctx && (rt || rig)) {
      const now = engine.ctx.currentTime;
      $('#clock').textContent = fmt(now - trackStart);
      const tune = mode === 'rig' ? rigTune(rigParams) : (rt ? rt.label : '');
      if ($('#tune').textContent !== tune) $('#tune').textContent = tune;
      $('#upnext').textContent = autoAt ? `Дальше через ${fmt(autoAt - now)}` : '';
      if (autoAt && playing && now >= autoAt) shift(1);
      if (timerEnd) {
        $('#session').textContent = `Осталось ${fmt(timerEnd - now)}`;
        if (now >= timerEnd) {
          timerEnd = null;
          timerMin = 0;
          setSeg('timer', 0);
          $('#session').textContent = 'Сессия завершена';
          pause();
        }
      } else if ($('#session').textContent.startsWith('Осталось')) {
        $('#session').textContent = '';
      }
    }
    requestAnimationFrame(frame);
  }

  const canRemoveVocals = location.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(location.hostname);
  const studyModes = canRemoveVocals ? ['auto', 'stack', 'whole', 'one'] : ['stack', 'whole', 'one'];
  let studyMode = canRemoveVocals && new URLSearchParams(location.search).has('upload')
    ? 'auto' : localStorage.getItem('potok.studyMode');
  let studySpeed = localStorage.getItem('potok.studySpeed') || '0.85';
  if (!studyModes.includes(studyMode)) studyMode = studyModes[0];
  if (!['1', '0.85', '0.7'].includes(studySpeed)) studySpeed = '0.85';
  let studyHold = null, studyJob = 0;

  function markSeg(id, v) {
    document.querySelectorAll(`#${id} button`).forEach(b => b.classList.toggle('on', b.dataset.v === String(v)));
  }

  function studyName(file) {
    const base = file.name.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
    return (base || 'Композиция').slice(0, 48);
  }

  function studySubtitle(meta) {
    const sec = meta.seconds.toFixed(1).replace('.', ',');
    const many = meta.repeats % 10 === 1 && meta.repeats % 100 !== 11 ? 'повтора' : 'повторов';
    const what = meta.kind === 'whole' ? 'целиком, без обработки' : meta.kind === 'stack' ? `из ${meta.repeats} ${many}` : meta.kind === 'even' ? 'ровный кусок' : 'один момент';
    const rate = Math.abs(meta.speed - 1) < 0.01 ? 'исходный темп' : `×${String(meta.speed).replace('.', ',')}`;
    return `${meta.trimmed ? 'первые 6 мин · ' : ''}${sec} с · ${what} · ${rate}`;
  }

  function studyTrack(name, subtitle, buffer) {
    return {
      name, subtitle, category: 'Учёба', mod: 14, study: true, vary: false, bpm: 40, level: 0.9,
      colors: ['#6f8f72', '#d9c7a1'],
      setup(r) {
        const src = r.ctx.createBufferSource();
        src.buffer = buffer;
        src.loop = true;
        const lp = r.filter('lowpass', 9800, 0.7);
        src.connect(lp);
        lp.connect(r.bus(0.74, 0.38));
        src.start(r.ctx.currentTime);
        r.sources.push(src);
      },
      step() {},
    };
  }

  function mountStudy(tr) {
    let k = TRACKS.findIndex(t => t.study);
    if (k >= 0) TRACKS[k] = tr;
    else {
      TRACKS.unshift(tr);
      k = 0;
      history = history.map(h => h + 1);
    }
    history = history.filter(h => h !== k && h < TRACKS.length);
    filter = 'Учёба';
    $('#constructor').classList.remove('on');
    $('#tracks').style.display = '';
    document.querySelectorAll('#filter button').forEach(b => b.classList.toggle('on', b.dataset.v === 'Учёба'));
    renderList();
    play(k);
  }

  async function renderStudy(id) {
    if (!studyHold || id !== studyJob) return;
    const card = $('#study');
    card.classList.add('busy');
    document.querySelectorAll('#study-speed button').forEach(b => { b.disabled = studyMode === 'whole' || studyMode === 'auto'; });
    $('#study-text').textContent = studyMode === 'whole' ? 'Готовим воспроизведение целиком…' : studyMode === 'stack' ? 'Складываем повторы…' : 'Ищем повтор…';
    await new Promise(r => setTimeout(r, 30));
    if (id !== studyJob) return;
    let result = null;
    try {
      result = Study.prepare(studyHold.channels, studyHold.sampleRate, {
        mode: studyMode,
        speed: Number(studySpeed),
        trimmed: studyHold.trimmed,
      });
    } catch (_) {}
    if (id !== studyJob) return;
    card.classList.remove('busy');
    if (!result) {
      $('#study-text').textContent = 'В этом файле почти нет звука. Скинь другую композицию.';
      return;
    }
    const buf = engine.ctx.createBuffer(2, result.channels[0].length, result.sampleRate);
    buf.copyToChannel(result.channels[0], 0);
    buf.copyToChannel(result.channels[1], 1);
    mountStudy(studyTrack(studyHold.name, studySubtitle(result.meta), buf));
    $('#study-text').textContent = 'Готово. Скинь другую композицию, чтобы заменить.';
  }

  let songBusy = false;
  async function uploadSong(file) {
    if (songBusy) return;
    const status = $('#study-text');
    if (file.size > 100 * 1024 * 1024) { status.textContent = 'Максимум 100 МБ.'; return; }
    songBusy = true;
    $('#study-file').disabled = true;
    document.querySelectorAll('#study-mode button').forEach(b => b.disabled = true);
    $('#song-results').replaceChildren();
    studyHold = null;
    ++studyJob;
    try {
      status.textContent = 'Загружаем песню на локальную обработку…';
      const response = await fetch('/api/jobs', {method:'POST', headers:{'X-Potok-Upload':'1'}, body:file});
      const task = await response.json();
      if (!response.ok) throw new Error(task.message || 'Не удалось начать обработку.');
      let job;
      do {
        await new Promise(resolve => setTimeout(resolve, 2000));
        const poll = await fetch('/api/jobs/' + task.id);
        job = await poll.json();
        if (!poll.ok || job.status === 'error') throw new Error(job.message);
        status.textContent = job.message || 'Готовим варианты…';
      } while (job.status !== 'done');
      status.textContent = 'Готово. Выберите вариант ниже — он будет играть по кругу.';
      for (const [i, candidate] of job.candidates.entries()) {
        const row = document.createElement('div'); row.className = 'row';
        const button = document.createElement('button'); button.type = 'button';
        button.textContent = `▶ Вариант ${i+1} · ${Math.round(candidate.end-candidate.start)} с`;
        button.onclick = async () => {
          button.disabled = true;
          try {
            engine.init(); await engine.ctx.resume();
            const audio = await fetch(candidate.url);
            if (!audio.ok) throw new Error('Не удалось загрузить петлю.');
            const buffer = await engine.ctx.decodeAudioData(await audio.arrayBuffer());
            mountStudy(studyTrack(studyName(file), `Вариант ${i+1} · без вокала · ${Math.round(buffer.duration)} с`, buffer));
          } catch (error) { status.textContent = error.message; }
          finally { button.disabled = false; }
        };
        const download = document.createElement('a'); download.href = candidate.url;
        download.download = `potok-${i+1}.wav`; download.textContent = 'Скачать';
        row.append(button, download);
        if (candidate.warnings.length) {
          const note = document.createElement('span'); note.textContent = candidate.warnings.join(' · '); row.append(note);
        }
        $('#song-results').append(row);
      }
    } catch (error) { status.textContent = error.message || 'Сервер обработки недоступен.'; }
    finally {
      songBusy = false; $('#study-file').disabled = false;
      document.querySelectorAll('#study-mode button').forEach(b => b.disabled = false);
    }
  }

  async function loadStudy(file) {
    if (songBusy) return;
    if (studyMode === 'auto') return uploadSong(file);
    if (!file) return;
    const id = ++studyJob;
    engine.init();
    const card = $('#study');
    card.classList.add('busy');
    $('#study-text').textContent = 'Читаем файл…';
    try {
      const audio = await engine.ctx.decodeAudioData(await file.arrayBuffer());
      if (id !== studyJob) return;
      const cap = Math.min(audio.length, Math.floor(6 * 60 * audio.sampleRate));
      const channels = [];
      for (let c = 0; c < Math.min(2, audio.numberOfChannels); c++) {
        const data = audio.getChannelData(c);
        channels.push(cap === data.length ? data : data.subarray(0, cap));
      }
      studyHold = {
        audio, channels, sampleRate: audio.sampleRate, name: studyName(file),
        trimmed: audio.length > cap + audio.sampleRate,
      };
    } catch (_) {
      if (id !== studyJob) return;
      card.classList.remove('busy');
      $('#study-text').textContent = 'Не получилось прочитать этот файл.';
      return;
    }
    await renderStudy(id);
  }

  function chooseStudy(kind, value) {
    if (kind === 'mode') {
      studyMode = value;
      localStorage.setItem('potok.studyMode', value);
      markSeg('study-mode', value);
    } else {
      studySpeed = value;
      localStorage.setItem('potok.studySpeed', value);
      markSeg('study-speed', value);
    }
    document.querySelectorAll('#study-speed button').forEach(b => b.disabled = ['auto', 'whole'].includes(studyMode));
    if (studyMode !== 'auto' && studyHold && !$('#study').classList.contains('busy')) renderStudy(++studyJob);
  }

  if (canRemoveVocals) $('#study-text').textContent = 'Выберите песню, чтобы подготовить петлю. Удаление голоса может занять несколько минут.';
  else $('#study-mode button[data-v="auto"]').remove();
  markSeg('study-mode', studyMode);
  markSeg('study-speed', studySpeed);
  document.querySelectorAll('#study-speed button').forEach(b => b.disabled = ['auto', 'whole'].includes(studyMode));
  document.querySelectorAll('#study-mode button').forEach(b => { b.onclick = () => chooseStudy('mode', b.dataset.v); });
  document.querySelectorAll('#study-speed button').forEach(b => { b.onclick = () => chooseStudy('speed', b.dataset.v); });
  $('#study-file').addEventListener('change', e => {
    const f = e.target.files && e.target.files[0];
    e.target.value = '';
    if (f) loadStudy(f);
  });
  const studyCard = $('#study');
  ['dragenter', 'dragover'].forEach(ev => studyCard.addEventListener(ev, e => {
    e.preventDefault();
    studyCard.classList.add('over');
  }));
  studyCard.addEventListener('dragleave', e => {
    if (!studyCard.contains(e.relatedTarget)) studyCard.classList.remove('over');
  });
  studyCard.addEventListener('drop', e => {
    e.preventDefault();
    studyCard.classList.remove('over');
    const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (f) loadStudy(f);
  });

  for (const pre of RIG_PRESETS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.id = pre.id;
    b.textContent = pre.name;
    b.onclick = () => applyPreset(pre);
    $('#rig-presets').appendChild(b);
  }
  for (const k of RIG_KEYS) document.getElementById('rig-' + k).addEventListener('input', onRigInput);
  writeRig(rigParams);

  renderList();
  setSeg('depth', 2);
  setSeg('timer', 0);
  document.querySelector('#filter button').classList.add('on');
  $('#shuffle').classList.toggle('on', shuffle);
  updateUI();
  frame();
})();
