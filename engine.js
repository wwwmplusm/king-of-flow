const mtof = m => 440 * Math.pow(2, (m - 69) / 12);
const rand = (a, b) => a + Math.random() * (b - a);
const randInt = (a, b) => Math.floor(rand(a, b + 1));
const pick = arr => arr[Math.floor(Math.random() * arr.length)];
const chance = p => Math.random() < p;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// The control sets peak-to-trough depth. Keep average power constant as it moves.
function modulation(depth, category) {
  const d = depth * (category === 'Сон' ? .35 : category === 'Расслабление' ? .6 : 1);
  const ratio = d / (2 - d);
  const base = 1 / Math.sqrt(1 + ratio * ratio / 2);
  return [base, base * ratio];
}

function rampGain(param, target, time, duration) {
  if (param.cancelAndHoldAtTime) param.cancelAndHoldAtTime(time);
  else {
    const value = param.value;
    param.cancelScheduledValues(time);
    param.setValueAtTime(value, time);
  }
  if (duration > 0) param.linearRampToValueAtTime(target, time + duration);
  else param.setValueAtTime(target, time);
}

function overlapNoise(out, raw, fade) {
  for (let i = 0; i < fade; i++) {
    const angle = i / fade * Math.PI / 2;
    out[i] = raw[i] * Math.sin(angle) + raw[out.length + i] * Math.cos(angle);
  }
}

class Engine {
  static depths = [0, .10, .22, .38];

  constructor() {
    this.ctx = null;
    this.active = [];
    this.depth = Engine.depths[2];
    this.volume = .8 ** 2;
  }

  init() {
    if (this.ctx) return;
    const ctx = this.ctx = new (window.AudioContext || window.webkitAudioContext)();

    this.mix = ctx.createBiquadFilter();
    this.mix.type = 'highpass';
    this.mix.frequency.value = 25;
    this.mix.Q.value = -3;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.knee.value = 12;
    comp.ratio.value = 3;
    comp.attack.value = 0.005;
    comp.release.value = 0.25;
    this.master = ctx.createGain();
    this.master.gain.value = this.volume;
    this.transport = ctx.createGain();
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 2048;
    this.analyser.smoothingTimeConstant = 0.82;
    this.mix.connect(comp);
    comp.connect(this.master);
    this.master.connect(this.transport);
    this.transport.connect(this.analyser);
    this.analyser.connect(ctx.destination);

    this.noise = {
      white: this.makeNoise('white'),
      pink: this.makeNoise('pink'),
      brown: this.makeNoise('brown'),
    };
    this.loops = {};
    this.beds = null;
    this.impulse = this.makeImpulse(3.8, 2.6);

    setInterval(() => this.tick(), 25);
  }

  noiseLoop(kind) {
    if (!this.loops[kind]) {
      const raw = this.noise[kind].getChannelData(0);
      const fade = Math.floor(this.ctx.sampleRate * .35);
      const loop = this.ctx.createBuffer(1, raw.length - fade, this.ctx.sampleRate);
      const out = loop.getChannelData(0);
      out.set(raw.subarray(0, out.length));
      overlapNoise(out, raw, fade);
      this.loops[kind] = loop;
    }
    return this.loops[kind];
  }

  makeNoise(kind) {
    const ctx = this.ctx, len = ctx.sampleRate * 6;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      if (kind === 'white') {
        d[i] = w * 0.5;
      } else if (kind === 'pink') {
        b0 = 0.99886 * b0 + w * 0.0555179;
        b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.969 * b2 + w * 0.153852;
        b3 = 0.8665 * b3 + w * 0.3104856;
        b4 = 0.55 * b4 + w * 0.5329522;
        b5 = -0.7616 * b5 - w * 0.016898;
        d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
        b6 = w * 0.115926;
      } else {
        last = (last + 0.02 * w) / 1.02;
        d[i] = last * 3.5;
      }
    }
    return buf;
  }

  ensureBeds() {
    if (this.beds) return;
    this.beds = {
      white: this.makeBed('white'),
      pink: this.makeBed('pink'),
      brown: this.makeBed('brown'),
    };
  }

  makeBed(kind) {
    const ctx = this.ctx, sr = ctx.sampleRate;
    const seconds = 16, fade = Math.floor(sr * 0.8), len = Math.floor(sr * seconds);
    const buf = ctx.createBuffer(2, len, sr);
    const leak = Math.exp(-2 * Math.PI * 18 / sr);
    for (let ch = 0; ch < 2; ch++) {
      const raw = new Float32Array(len + fade);
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, last = 0, dc = 0;
      for (let i = 0; i < raw.length; i++) {
        const w = Math.random() * 2 - 1;
        let x;
        if (kind === 'white') {
          x = w;
        } else if (kind === 'pink') {
          b0 = 0.99886 * b0 + w * 0.0555179;
          b1 = 0.99332 * b1 + w * 0.0750759;
          b2 = 0.969 * b2 + w * 0.153852;
          b3 = 0.8665 * b3 + w * 0.3104856;
          b4 = 0.55 * b4 + w * 0.5329522;
          b5 = -0.7616 * b5 - w * 0.016898;
          x = b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362;
          b6 = w * 0.115926;
        } else {
          last = (last + 0.02 * w) / 1.02;
          x = last * 3.5;
        }
        dc = leak * dc + (1 - leak) * x;
        raw[i] = x - dc;
      }
      const out = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) out[i] = raw[i];
      overlapNoise(out, raw, fade);
      let sum = 0, peak = 0;
      for (let i = 0; i < len; i++) {
        const s = out[i];
        sum += s * s;
        const a = s < 0 ? -s : s;
        if (a > peak) peak = a;
      }
      let g = 0.15 / Math.sqrt(sum / len);
      if (peak * g > 0.95) g = 0.95 / peak;
      for (let i = 0; i < len; i++) out[i] *= g;
    }
    return buf;
  }

  makeImpulse(seconds, decay) {
    const ctx = this.ctx, len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
    return buf;
  }

  tick() {
    const ahead = document.hidden ? 1.5 : 0.15;
    const until = this.ctx.currentTime + ahead;
    for (const r of this.active) {
      if (r.stopping && this.ctx.currentTime >= r.stopAt) r.dispose();
      else r.schedule(until);
    }
  }

  wake() {
    if (this.ctx.state === 'suspended') this.ctx.resume();
    rampGain(this.transport.gain, 1, this.ctx.currentTime, .12);
  }

  setDepth(d) {
    this.depth = d;
    for (const r of this.active) r.setDepth(d);
  }

  setVolume(v) {
    this.volume = v;
    if (this.ctx) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05);
  }
}

class ModulationStage {
  constructor(ctx, def, depth) {
    this.ctx = ctx;
    this.category = def.category;
    this.input = ctx.createGain();
    this.depth = ctx.createGain();
    this.lfo = ctx.createOscillator();
    this.lfo.frequency.value = def.mod;
    this.lfo.connect(this.depth);
    this.depth.connect(this.input.gain);
    const [base, amount] = modulation(depth, this.category);
    this.input.gain.value = base;
    this.depth.gain.value = amount;
    this.lfo.start();
  }

  setDepth(d) {
    const [base, amount] = modulation(d, this.category);
    this.input.gain.setTargetAtTime(base, this.ctx.currentTime, .15);
    this.depth.gain.setTargetAtTime(amount, this.ctx.currentTime, .15);
  }
}

class TrackRuntime {
  constructor(engine, def) {
    this.e = engine;
    this.ctx = engine.ctx;
    this.def = def;
    this.s = {};
    this.sources = [];
    this.stopping = false;
    const ctx = this.ctx;

    this.fade = ctx.createGain();
    this.fade.gain.value = 0;
    this.pulse = new ModulationStage(ctx, def, engine.depth);
    this.dry = this.pulse.input;
    this.wet = ctx.createGain();
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = engine.impulse;
    this.wet.connect(this.reverb);
    // Leave the room tone steady under the pulsing direct signal.
    this.reverb.connect(this.fade);
    this.dry.connect(this.fade);
    this.fade.connect(engine.mix);

    this.pitch = def.vary === false ? 1 : Math.pow(2, randInt(-2, 2) / 12);
    this.bpm = (def.bpm || 120) * rand(0.96, 1.04);
    this.stepDur = 60 / this.bpm / 4;
    this.label = '';
    this.step = 0;
    this.nextTime = ctx.currentTime + 0.05;
  }

  start(fadeIn = 1.5) {
    const t = this.ctx.currentTime;
    this.def.setup(this);
    this.fade.gain.setValueAtTime(0, t);
    this.fade.gain.linearRampToValueAtTime(this.def.level || 1, t + fadeIn);
    this.e.active.push(this);
    this.e.tick();
  }

  stop(fadeOut = 2.5) {
    if (this.stopping) return;
    this.stopping = true;
    const t = this.ctx.currentTime;
    rampGain(this.fade.gain, 0, t, fadeOut);
    this.stopAt = t + fadeOut;
    for (const s of this.sources) s.stop(this.stopAt);
    this.pulse.lfo.stop(this.stopAt);
  }

  dispose() {
    this.fade.disconnect();
    this.e.active = this.e.active.filter(r => r !== this);
  }

  schedule(until) {
    if (this.stopping) until = Math.min(until, this.stopAt);
    // After timer throttling, resume the next beat without replaying a backlog.
    if (this.nextTime < this.ctx.currentTime) this.nextTime = this.ctx.currentTime + .025;
    while (this.nextTime < until) {
      this.def.step(this, this.step, this.nextTime);
      this.nextTime += this.stepDur;
      this.step++;
    }
  }

  setDepth(d) {
    this.pulse.setDepth(d);
  }

  gain(v) {
    const g = this.ctx.createGain();
    g.gain.value = v;
    return g;
  }

  filter(type, freq, q = 0.7) {
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    return f;
  }

  bus(dry = 1, wet = 0, pan = 0) {
    const g = this.ctx.createGain();
    let n = g;
    if (pan) {
      const p = this.ctx.createStereoPanner();
      p.pan.value = pan;
      g.connect(p);
      n = p;
    }
    if (dry) { const d = this.gain(dry); n.connect(d); d.connect(this.dry); }
    if (wet) { const w = this.gain(wet); n.connect(w); w.connect(this.wet); }
    return g;
  }

  loopNoise(kind) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.e.noiseLoop(kind);
    src.loop = true;
    src.start(this.ctx.currentTime, rand(0, src.buffer.duration));
    this.sources.push(src);
    return src;
  }

  drone(type, freq) {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    o.start(this.ctx.currentTime);
    this.sources.push(o);
    return o;
  }

  bed(dest, notes, gain = 0.02) {
    const g = this.gain(1);
    const breath = this.drone('sine', rand(0.015, 0.03));
    const bg = this.gain(0.05);
    breath.connect(bg);
    bg.connect(g.gain);
    g.connect(dest);
    notes.forEach((m, i) => {
      const f = mtof(m) * this.pitch;
      const amp = gain * Math.pow(0.5, i);
      const copies = i === 0 ? [-1.5, 1.5] : [0];
      for (const cents of copies) {
        const o = this.drone('sine', f);
        o.detune.value = cents;
        const og = this.gain(amp / copies.length);
        const dly = this.ctx.createDelay(0.05);
        dly.delayTime.value = rand(0, 0.85) / f;
        o.connect(dly);
        dly.connect(og);
        og.connect(g);
      }
    });
    return g;
  }

  env(param, t, peak, a, hold, r) {
    param.setValueAtTime(0, t);
    param.linearRampToValueAtTime(Math.max(peak, 0.0002), t + a);
    if (hold > 0) param.setValueAtTime(Math.max(peak, 0.0002), t + a + hold);
    param.exponentialRampToValueAtTime(0.0001, t + a + hold + r);
    param.linearRampToValueAtTime(0, t + a + hold + r + .005);
    return t + a + hold + r;
  }

  withPan(node, pan, dest) {
    if (pan === undefined || pan === 0) { node.connect(dest); return; }
    const p = this.ctx.createStereoPanner();
    p.pan.value = pan;
    node.connect(p);
    p.connect(dest);
  }

  tone(dest, o) {
    const { f, type = 'sine', t, a = 0.005, hold = 0, r = 0.5, gain = 0.1, detune = 0, pan } = o;
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = f * this.pitch;
    osc.detune.value = detune;
    const g = this.ctx.createGain();
    osc.connect(g);
    this.withPan(g, pan, dest);
    const end = this.env(g.gain, t, gain, a, hold, r);
    osc.start(t);
    osc.stop(end + 0.05);
    return osc;
  }

  noiseHit(dest, o) {
    const { t, kind = 'white', filter = 'highpass', freq = 6000, q = 0.7, gain = 0.1, a = 0.001, r = 0.05, pan } = o;
    const src = this.ctx.createBufferSource();
    src.buffer = this.e.noise[kind];
    const f = this.filter(filter, freq, q);
    const g = this.ctx.createGain();
    src.connect(f);
    f.connect(g);
    this.withPan(g, pan, dest);
    const end = this.env(g.gain, t, gain, a, 0, r);
    src.start(t, rand(0, 5));
    src.stop(end + 0.05);
  }
}
