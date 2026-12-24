const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const test = require('node:test');
const read = file => readFileSync(join(__dirname, '..', file), 'utf8');
const scripts = [...read('index.html').matchAll(/<script src="([^"]+\.js)"/g)].map(m => m[1]);
const sources = scripts.slice(0, scripts.indexOf('constructor.js') + 1).map(read);
const { Engine, TrackRuntime, TRACKS, RIG_PRESETS, modulation, PAD_IN, PAD_OUT, overlapNoise, rampGain } =
  new Function('document', sources.join('\n') +
    '\nreturn {Engine, TrackRuntime, TRACKS, RIG_PRESETS, modulation, PAD_IN, PAD_OUT, overlapNoise, rampGain};')({ hidden: true });

test('every catalog entry has one identifier and a usable mix', () => {
  assert.equal(TRACKS.length, 289);
  assert.equal(new Set(TRACKS.map(t => t.id)).size, TRACKS.length);
  assert.equal(RIG_PRESETS.length, 10);
  for (const t of TRACKS) {
    assert.ok(Number.isFinite(t.mod) && t.mod >= 0, t.id);
    assert.ok(Number.isFinite(t.level ?? 1) && (t.level ?? 1) > 0, t.id);
    if (t.recording) assert.match(t.recording, /^audio\/mix\/acoustic-$/);
    else {
      assert.equal(typeof t.setup, 'function', t.id);
      assert.equal(typeof t.step, 'function', t.id);
    }
  }
});

test('changing depth preserves average power and never gates the mix', () => {
  for (const [category, scale] of [['Фокус', 1], ['Расслабление', .6], ['Сон', .35]]) {
    for (const d of Engine.depths) {
      const [center, excursion] = modulation(d, category);
      assert.ok(center - excursion > 0);
      assert.ok(Math.abs(center ** 2 + excursion ** 2 / 2 - 1) < 1e-10);
      const depth = 1 - (center - excursion) / (center + excursion);
      assert.ok(Math.abs(depth - d * scale) < 1e-10);
      if (!d) assert.deepEqual([center, excursion], [1, 0]);
    }
  }
});

test('pad handover maintains equal power through the entire overlap', () => {
  assert.equal(PAD_IN[0], 0);
  assert.equal(PAD_OUT.at(-1), 0);
  for (let i = 0; i < PAD_IN.length; i++) {
    assert.ok(Math.abs(PAD_IN[i] ** 2 + PAD_OUT[i] ** 2 - 1) < 1e-6);
  }
});

test('the noise loop wraps to the immediately adjacent source sample', () => {
  const raw = Float32Array.from({ length: 128 }, (_, i) => i);
  const out = raw.slice(0, 96);
  overlapNoise(out, raw, 32);
  assert.equal(out.at(-1), raw[95]);
  assert.equal(out[0], raw[96]);
  assert.deepEqual(out.slice(32), raw.slice(32, 96));
});

test('late scheduling preserves sequence without replaying missed attacks', () => {
  const events = [];
  const rt = Object.assign(Object.create(TrackRuntime.prototype), {
    ctx: { currentTime: 60 }, step: 103, nextTime: 50, stepDur: .125,
    def: { step: (_, step, time) => events.push({ step, time }) },
  });
  rt.schedule(61);
  assert.deepEqual(events.map(e => e.step), [103, 104, 105, 106, 107, 108, 109, 110]);
  assert.ok(events.every(e => e.time > 60 && e.time < 61));
  rt.stopping = true;
  rt.stopAt = 61.2;
  rt.schedule(65);
  assert.ok(events.at(-1).time < rt.stopAt);
  assert.equal(events.length, 10);
});

test('suspending the audio clock cannot retire an unfinished crossfade', () => {
  const engine = new Engine();
  engine.ctx = { currentTime: 1 };
  const rt = Object.create(TrackRuntime.prototype);
  let released = 0;
  Object.assign(rt, { stopping: true, stopAt: 2, e: engine, schedule() {},
    fade: { disconnect: () => released++ } });
  engine.active = [rt];
  engine.tick();
  assert.equal(released, 0);
  engine.ctx.currentTime = 2;
  engine.tick();
  assert.equal(released, 1);
  assert.equal(engine.active.length, 0);
});

test('reversing a fade holds its instantaneous level, zero-time changes are exact', () => {
  const events = [];
  const param = {
    cancelAndHoldAtTime: t => events.push(['hold', t]),
    linearRampToValueAtTime: (v, t) => events.push(['ramp', v, t]),
    setValueAtTime: (v, t) => events.push(['set', v, t]),
  };
  rampGain(param, 0, 3, .25);
  rampGain(param, 1, 3.1, 0);
  assert.deepEqual(events, [['hold', 3], ['ramp', 0, 3.25], ['hold', 3.1], ['set', 1, 3.1]]);
});
