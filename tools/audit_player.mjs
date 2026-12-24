// Offline meter for the existing player. No sound device and no audio export.
// From the project root: node --expose-gc tools/audit_player.mjs [options] [ids...]
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { OfflineAudioContext } from 'node-web-audio-api';

const { values, positionals: ids } = parseArgs({
  options: {
    seed: { type: 'string', default: '9173' },
    depth: { type: 'string', default: '2' },
    volume: { type: 'string' },
    seconds: { type: 'string' },
    native: { type: 'boolean' },
  },
  allowPositionals: true,
});
const rate = 48000, seed = Number(values.seed), depth = Number(values.depth);
if (!Number.isInteger(seed) || ![0, 1, 2, 3].includes(depth)) throw Error('Invalid seed or depth');
if (values.seconds !== undefined && (!Number.isInteger(+values.seconds) || +values.seconds < 10)) {
  throw Error('Use at least 10 whole seconds');
}
if (values.volume !== undefined && !(+values.volume > 0 && +values.volume <= 100)) {
  throw Error('Use a nonzero volume percentage up to 100');
}

// Run the same scripts as the page. Only the playback clock and RNG are controlled.
const read = name => readFileSync(name, 'utf8');
const scripts = [...read('index.html').matchAll(/<script src="([^"]+\.js)"/g)].map(m => m[1]);
const source = scripts.slice(0, scripts.indexOf('constructor.js') + 1).map(read).join('\n');
const load = new Function('window', 'document', 'setInterval', 'Math',
  source + '\nreturn {Engine, TrackRuntime, NoiseRig, ModulationStage, TRACKS, RIG_PRESETS};');
const math = Object.create(Math);
let state, seconds;
math.random = () => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296);
function AudioContext() { return new OfflineAudioContext(2, seconds * rate, rate); }
const { Engine, TrackRuntime, NoiseRig, ModulationStage, TRACKS, RIG_PRESETS } =
  load({ AudioContext }, { hidden: false }, () => {}, math);
const entries = TRACKS.concat(RIG_PRESETS.map(p => ({
  id: 'rig-' + p.id, category: 'Конструктор', name: p.name, rig: p,
})));
for (const id of ids) if (!entries.some(t => t.id === id)) throw Error('Unknown track ' + id);

function duration(id) {
  if (values.seconds) return +values.seconds;
  if (id.endsWith('-drone') || id.startsWith('pad-')) return 160;
  const long = ['cabinet', 'ocean', 'window', 'strings', 'jazzclub', 'jazzhop', 'modal', 'bossa', 'ballad'];
  return long.includes(id) || /-(swell|night|electric)$/.test(id) ? 100 : 72;
}

function playRecording(engine, track) {
  const ctx = engine.ctx;
  const file = track.recording + (values.native ? depth : 0) + '.mp3';
  const pcm = spawnSync('ffmpeg', [
    '-nostdin', '-v', 'error', '-threads', '1', '-i', file, '-t', String(seconds),
    '-ar', String(rate), '-ac', '2', '-f', 'f32le', 'pipe:1',
  ], { maxBuffer: rate * seconds * 8 + 65536 });
  if (pcm.status || pcm.stdout.length !== rate * seconds * 8) throw Error('Cannot decode ' + file);
  const samples = new Float32Array(pcm.stdout.buffer, pcm.stdout.byteOffset, pcm.stdout.length / 4);
  const buffer = ctx.createBuffer(2, rate * seconds, rate);
  const left = buffer.getChannelData(0), right = buffer.getChannelData(1);
  for (let i = 0; i < left.length; i++) {
    left[i] = samples[2 * i];
    right[i] = samples[2 * i + 1];
  }
  const audio = ctx.createBufferSource(), fade = ctx.createGain();
  audio.buffer = buffer;
  if (values.native) audio.connect(fade);
  else {
    const pulse = new ModulationStage(ctx, track, engine.depth);
    audio.connect(pulse.input);
    pulse.input.connect(fade);
  }
  fade.gain.setValueAtTime(0, 0);
  fade.gain.linearRampToValueAtTime(1, 1.2);
  fade.connect(engine.master);
  audio.start();
}

async function playback(track) {
  state = seed;
  seconds = duration(track.id);
  const engine = new Engine();
  if (values.volume !== undefined) engine.setVolume((+values.volume / 100) ** 2);
  engine.init();
  engine.setDepth(Engine.depths[depth]);
  let runtime;
  if (track.recording) playRecording(engine, track);
  else if (track.rig) {
    const rig = new NoiseRig(engine);
    rig.params = track.rig;
    rig.start(1.2);
  } else {
    runtime = new TrackRuntime(engine, track);
    runtime.start(1.2);
    runtime.schedule(2.1);
    for (let t = 2; t < seconds; t += 2) {
      engine.ctx.suspend(t).then(() => {
        runtime.schedule(t + 2.1);
        return engine.ctx.resume();
      });
    }
    // Let the native implementation register all offline suspension points first.
    await new Promise(resolve => setTimeout(resolve, 65));
  }
  const result = await engine.ctx.startRendering();
  if (runtime && runtime.nextTime < seconds) throw Error('Incomplete playback of ' + track.id);
  return result;
}

function measure(buffer) {
  const a = buffer.getChannelData(0), b = buffer.getChannelData(1);
  const stereo = new Float32Array(a.length * 2);
  const block = rate / 20, power = [];
  let sum = 0, aa = 0, bb = 0, ab = 0;
  for (let i = 0; i < a.length; i++) {
    const x = stereo[2 * i] = a[i], y = stereo[2 * i + 1] = b[i];
    aa += x * x;
    bb += y * y;
    ab += x * y;
    sum += x * x + y * y;
    if ((i + 1) % block === 0) {
      power.push(sum / (block * 2));
      sum = 0;
    }
  }
  if (!Number.isFinite(aa + bb) || !(aa * bb > 0)) throw Error('Silence or invalid samples');
  const meter = spawnSync('ffmpeg', [
    '-nostdin', '-hide_banner', '-nostats', '-threads', '1', '-f', 'f32le', '-ar', String(rate),
    '-ac', '2', '-i', 'pipe:0', '-filter_threads', '1', '-af', 'ebur128=peak=true:framelog=verbose',
    '-f', 'null', '-',
  ], { input: Buffer.from(stereo.buffer), encoding: 'utf8' });
  if (meter.status !== 0) throw Error(meter.stderr || meter.error);
  const metric = re => {
    const value = Number(meter.stderr.match(re)?.[1]);
    if (!Number.isFinite(value)) throw Error('Missing EBU metric ' + re);
    return value;
  };
  // First eight seconds include the start fade. Exclude them from local dynamics only.
  const db = v => 10 * Math.log10(Math.max(v, 1e-12));
  const sorted = power.slice(160).sort((a, b) => a - b);
  const percentile = p => db(sorted[Math.floor(p * sorted.length)]);
  const round = v => Number(v.toFixed(2));
  let maxRise = -Infinity, when;
  for (let k = 160; k < power.length; k++) {
    const previous = power.slice(k - 20, k).reduce((s, v) => s + v, 0) / 20;
    const rise = db(power[k]) - db(previous);
    if (rise > maxRise) { maxRise = rise; when = k / 20; }
  }
  return {
    I: metric(/I:\s*([\d.-]+) LUFS/),
    LRA: metric(/LRA:\s*([\d.-]+) LU/),
    tp: metric(/Peak:\s*([\d.-]+) dBFS/),
    corr: round(ab / Math.sqrt(aa * bb)),
    spread: round(percentile(.95) - percentile(.05)),
    accent: round(percentile(.99) - percentile(.50)),
    maxRise: round(maxRise), when,
  };
}

for (const track of entries.filter(t => !ids.length || ids.includes(t.id))) {
  const stats = measure(await playback(track));
  console.log(JSON.stringify({
    id: track.id, name: track.name, category: track.category,
    sr: rate, sec: seconds, seed, depth, volume: Number(values.volume ?? 80),
    source: track.recording ? (values.native ? 'file' : 'stream') : 'Web Audio', ...stats,
  }));
  global.gc?.();
}
