// All sound is synthesised, so there is nothing to download.
let ac, out, musicBus, filter, noiseBuf, eng, wind, siren, next = 0, beat = 0, timer;
export let muted = false;
const st = { heat: 0, tilted: false, live: false };

export function start() {
  if (ac) { ac.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ac = new AC();
  out = ac.createGain(); out.gain.value = muted ? 0 : 0.8;
  const comp = ac.createDynamicsCompressor(); out.connect(comp).connect(ac.destination);
  musicBus = ac.createGain(); musicBus.gain.value = 0.42;
  filter = ac.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = 9000; filter.Q.value = 4;
  musicBus.connect(filter).connect(out);
  noiseBuf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
  const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

  const g = ac.createGain(); g.gain.value = 0;
  const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 500;
  const a = ac.createOscillator(), b = ac.createOscillator(); a.type = 'sawtooth'; b.type = 'square';
  a.connect(f); b.connect(f); f.connect(g).connect(out); a.start(); b.start();
  eng = { a, b, f, g };
  const w = ac.createBufferSource(); w.buffer = noiseBuf; w.loop = true;
  const wf = ac.createBiquadFilter(); wf.type = 'bandpass'; wf.Q.value = 0.8;
  const wg = ac.createGain(); wg.gain.value = 0; w.connect(wf).connect(wg).connect(out); w.start();
  wind = { f: wf, g: wg };
  const s = ac.createOscillator(); s.type = 'triangle';
  const lfo = ac.createOscillator(), lg = ac.createGain(); lfo.frequency.value = 0.42; lg.gain.value = 330; lfo.connect(lg).connect(s.frequency); s.frequency.value = 880; lfo.start();
  const sg = ac.createGain(); sg.gain.value = 0; s.connect(sg).connect(out); s.start();
  siren = { g: sg, lfo };
  next = ac.currentTime + 0.1;
  timer = setInterval(schedule, 40);
}
export function mute(v) { muted = v; if (out) out.gain.setTargetAtTime(v ? 0 : 0.8, ac.currentTime, 0.03); }
export function pause(v) { if (ac) v ? ac.suspend() : ac.resume(); }

export function update({ live, speed, gas, air, tilted, heat, cop }) {
  Object.assign(st, { live, tilted, heat });
  if (!ac) return;
  const t = ac.currentTime, set = (p, v, k = 0.06) => p.setTargetAtTime(v, t, k);
  // a fake gearbox, so the note keeps climbing
  const gear = Math.min(4, Math.floor(speed / 12)), in_ = (speed - gear * 12) / 12, f = 48 + gear * 9 + Math.min(1.2, in_) * 46 + (air ? 34 : 0);
  set(eng.a.frequency, f); set(eng.b.frequency, f * 0.502);
  set(eng.f.frequency, 320 + speed * 22 + (gas > 0 ? 500 : 0));
  set(eng.g.gain, live ? 0.075 + (gas > 0 ? 0.05 : 0) : 0);
  set(wind.f.frequency, 300 + speed * 22); set(wind.g.gain, live ? Math.min(0.34, (speed / 80) ** 2 * (air ? 0.42 : 0.2)) : 0);
  set(siren.g.gain, live && cop < 130 ? 0.07 * (1 - cop / 130) ** 1.3 : 0, 0.15);
  set(siren.lfo.frequency, heat >= 3 ? 2.6 : 0.42, 0.3);
  set(filter.frequency, !live ? 900 : tilted ? 620 : 4000 + heat * 1200, 0.12);
}

function tone(type, f0, f1, dur, vol, when = 0, bus = out) {
  const t = ac.currentTime + when, o = ac.createOscillator(), g = ac.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(bus); o.start(t); o.stop(t + dur + 0.02);
}
function hiss(f0, f1, dur, vol, type = 'lowpass', when = 0, bus = out) {
  const t = ac.currentTime + when, s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
  s.buffer = noiseBuf; f.type = type; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  s.connect(f).connect(g).connect(bus); s.start(t, Math.random()); s.stop(t + dur + 0.02);
}
let lastBoom = 0;
export const sfx = {
  tilt() { tone('sine', 420, 38, 0.7, 0.55); hiss(5000, 200, 0.7, 0.3, 'bandpass'); tone('sawtooth', 110, 30, 0.5, 0.16); },
  untilt() { tone('sine', 50, 330, 0.35, 0.4); hiss(300, 4000, 0.35, 0.2, 'bandpass'); },
  land(n) { tone('sine', 120, 32, 0.28, Math.min(0.7, n / 60)); hiss(900, 100, 0.2, Math.min(0.5, n / 80)); },
  slam() { tone('sine', 190, 24, 0.75, 1); hiss(2600, 60, 0.7, 0.8); tone('square', 70, 25, 0.35, 0.25); },
  crash(n) { hiss(3400, 300, 0.22, Math.min(0.55, n / 45)); tone('square', 170, 50, 0.12, 0.16); },
  boom(v) { if (ac.currentTime - lastBoom < 0.07) return; lastBoom = ac.currentTime; hiss(1500, 60, 0.6, 0.5 * v); tone('sine', 110, 26, 0.5, 0.5 * v); },
  vault() { [523, 659, 784, 1047, 1319].forEach((f, i) => tone('square', f, f, 0.16, 0.13, i * 0.055)); tone('sine', 90, 40, 0.4, 0.5); },
  bank() { [392, 523, 659, 784, 1047, 1319, 1568].forEach((f, i) => tone('triangle', f, f, 0.3, 0.2, i * 0.06)); hiss(6000, 9000, 0.5, 0.12, 'highpass'); },
  near() { hiss(900, 3800, 0.2, 0.28, 'bandpass'); },
  style(c) { const f = 520 * 2 ** (Math.min(10, c) / 12); tone('square', f, f * 1.5, 0.1, 0.1); },
  boost() { hiss(400, 5000, 0.4, 0.35, 'bandpass'); tone('sawtooth', 90, 240, 0.3, 0.16); },
  empty() { tone('square', 130, 90, 0.16, 0.2); },
  over() { [392, 330, 262, 196].forEach((f, i) => tone('sawtooth', f, f * 0.97, 0.4, 0.16, i * 0.17)); },
};
export const play = (name, ...a) => { if (ac && !muted && ac.state === 'running') sfx[name](...a); };

// Music: layers join as the heat climbs, and it sinks underwater during a tilt.
const BASS = [0, 0, 12, 0, 0, 10, 0, 7, 0, 0, 12, 0, 3, 3, 5, 7], ROOT = [0, 0, -4, -2];
const LEAD = [12, null, 15, null, 19, null, 15, 22, null, 19, null, 15, 24, null, 22, 19];
function schedule() {
  if (!ac || ac.state !== 'running') return;
  const step = 60 / (st.live ? 128 + st.heat * 6 : 104) / 4;
  if (next < ac.currentTime - 0.3) next = ac.currentTime;
  while (next < ac.currentTime + 0.12) {
    const i = beat % 16, w = next - ac.currentTime, root = 41.2 * 2 ** ((ROOT[Math.floor(beat / 32) % 4] + (st.tilted ? -2 : 0)) / 12), h = st.live ? st.heat : 0;
    if (i % 4 === 0 && (st.live || i % 8 === 0)) tone('sine', 150, 42, 0.2, 0.85, w, musicBus);
    const f = root * 2 ** (BASS[i] / 12); tone('sawtooth', f, f, step * 1.5, 0.3, w, musicBus);
    if (h >= 1 && i % 8 === 4) { hiss(2600, 900, 0.16, 0.5, 'highpass', w, musicBus); tone('triangle', 220, 130, 0.1, 0.35, w, musicBus); }
    if (st.live && (i % 4 === 2 || (h >= 2 && i % 2 === 0))) hiss(8000, 7000, 0.045, 0.26, 'highpass', w, musicBus);
    if (h >= 3 && LEAD[i] !== null) { const l = root * 4 * 2 ** (LEAD[i] / 12); tone('square', l, l, step * 1.2, 0.09, w, musicBus); }
    if (!st.live && i % 8 === 0) { const l = root * 4 * 2 ** (LEAD[i] / 12); tone('triangle', l, l, 0.7, 0.14, w, musicBus); }
    next += step; beat++;
  }
}
