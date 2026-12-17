import { Game, UPGRADES } from './sim.js';
import { View, QUALITY } from './view.js';
import { wrap, street, PITCH } from './city.js';
import { stickDrive } from './stick.js';
import * as snd from './audio.js';

const $ = (id) => document.getElementById(id);
const money = (n) => '$' + Math.round(n).toLocaleString('en-US');
const touch = matchMedia('(pointer: coarse)').matches || /[?&]touch/.test(location.search);
document.body.classList.toggle('touch', touch);

// ---------- saved progress ----------
let save = { stash: 0, best: 0, runs: 0, up: { engine: 0, hull: 0, coil: 0 }, mute: false, learnt: false, cashed: false, gfx: 'auto' };
try { const s = JSON.parse(localStorage.getItem('tiltaway')); if (s && s.up) save = { ...save, ...s, up: { ...save.up, ...s.up } }; } catch { /* private mode */ }
const store = () => { try { localStorage.setItem('tiltaway', JSON.stringify(save)); } catch { /* private mode */ } };

const game = new Game(save.up);
const firstLook = () => save.autoGfx || (touch ? 'medium' : 'high');
const view = new View($('view'), save.gfx === 'auto' ? firstLook() : save.gfx);
const input = { steer: 0, gas: 0, drift: false };
let mode = 'menu', slow = 1, slowT = 0, freeze = 0, teach = 0, spare = 0;

// ---------- input ----------
const keys = new Set();
const isKey = (...k) => k.some((x) => keys.has(x));
const TILT = { KeyQ: 'l', KeyE: 'r', KeyF: 'f', KeyR: 'f', Space: 'auto' };
addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const onButton = document.activeElement && document.activeElement.tagName === 'BUTTON' && mode !== 'play';
  if (/^(Arrow|Space)/.test(e.code) && !(onButton && e.code === 'Space')) e.preventDefault();
  if (e.repeat) return;
  keys.add(e.code);
  if (e.code === 'KeyM') return toggleMute();
  if (mode === 'play') {
    if (TILT[e.code]) tilt(TILT[e.code]);
    if (e.code === 'Escape' || e.code === 'KeyP') setPause(true);
  } else if (mode === 'pause') { if (e.code === 'Escape' || e.code === 'KeyP' || e.code === 'Enter' && !onButton) { e.preventDefault(); setPause(false); } }
  else if (e.code === 'Enter' && !onButton && performance.now() > spare) play();
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => { keys.clear(); if (mode === 'play') setPause(true); });
document.addEventListener('visibilitychange', () => { if (document.hidden && mode === 'play') setPause(true); });

// The joystick works with a finger or the mouse. Up is speed,
// sideways slows and turns, letting go eases off (see stick.js).
let stick = null, auto = touch, lastKeys = !touch;
const zone = $('stick'), baseEl = $('base'), nub = $('nub');
const moveStick = (e) => {
  if (!stick || e.pointerId !== stick.id) return;
  let x = (e.clientX - stick.x) / 50, y = (e.clientY - stick.y) / 50; const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; }
  stick.dx = Math.abs(x) < 0.12 ? 0 : x; stick.dy = y;
  nub.style.transform = `translate(${x * 40}px, ${y * 40}px)`;
};
const dropStick = (e) => { if (stick && (!e || e.pointerId === stick.id)) { stick = null; nub.style.transform = ''; baseEl.style.transform = ''; } };
zone.addEventListener('pointerdown', (e) => {
  if (stick || mode !== 'play') return; e.preventDefault(); zone.setPointerCapture(e.pointerId); auto = true; lastKeys = e.pointerType === 'mouse';
  baseEl.style.transform = ''; const r = baseEl.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  stick = { id: e.pointerId, x: cx, y: cy, dx: 0, dy: 0 };
  if (e.pointerType !== 'mouse') { stick.x = e.clientX; stick.y = e.clientY; baseEl.style.transform = `translate(${e.clientX - cx}px, ${e.clientY - cy}px)`; }   // the stick comes to your thumb
  moveStick(e);
});
zone.addEventListener('pointermove', moveStick);
for (const t of ['pointerup', 'pointercancel']) zone.addEventListener(t, dropStick);
let touchDrift = false, touchBrake = false;
const bb = $('brake');
bb.addEventListener('pointerdown', (e) => { e.preventDefault(); bb.setPointerCapture(e.pointerId); touchBrake = auto = true; });
for (const t of ['pointerup', 'pointercancel']) bb.addEventListener(t, () => { touchBrake = false; });
const db = $('drift');
db.addEventListener('pointerdown', (e) => { e.preventDefault(); db.setPointerCapture(e.pointerId); touchDrift = true; });
for (const t of ['pointerup', 'pointercancel']) db.addEventListener(t, () => { touchDrift = false; });
$('tilt').addEventListener('pointerdown', (e) => { e.preventDefault(); auto = true; if (mode === 'play') tilt('auto'); });
$('m-vault').querySelector('kbd').addEventListener('pointerdown', (e) => { e.preventDefault(); if (mode === 'play') tilt('auto'); });
addEventListener('contextmenu', (e) => { if (mode === 'play') e.preventDefault(); });

let padWas = [];
function readInput(dt) {
  let s = (isKey('KeyD', 'ArrowRight') ? 1 : 0) - (isKey('KeyA', 'ArrowLeft') ? 1 : 0);
  let g = (isKey('KeyW', 'ArrowUp') ? 1 : 0) - (isKey('KeyS', 'ArrowDown') ? 1 : 0);
  let d = isKey('ShiftLeft', 'ShiftRight') || touchDrift;
  if (g || s) { auto = touch; lastKeys = true; }
  if (touchBrake) g = -1;
  s = Math.sign(s) * Math.abs(s) ** 1.35;             // small nudges steer gently
  let rate = s ? 13 : 18; input.cap = undefined;
  if (auto && !g && !touchBrake) {
    const up = game.tilted || game.home;               // on a wall the clock is ticking, so the car keeps going
    if (stick) {
      const w = stickDrive(stick.dx, stick.dy, game.topSpeed); s = w.steer; g = w.gas; input.cap = w.cap; rate = w.rate;
      if (up) { g = game.player.ground ? (g < 0 ? -1 : 1) : -stick.dy; input.cap = Math.max(22, w.cap || 22); }
    } else g = up ? 1 : 0;
  }
  const pad = navigator.getGamepads && [...navigator.getGamepads()].find(Boolean);
  if (pad) {
    const b = pad.buttons.map((x) => x.pressed);
    if (Math.abs(pad.axes[0]) > 0.15) s = pad.axes[0];
    const trig = (pad.buttons[7]?.value || 0) - (pad.buttons[6]?.value || 0); if (Math.abs(trig) > 0.05) g = trig;
    if (b[1]) d = true;
    const hit = (i) => b[i] && !padWas[i];
    if (mode === 'play') { if (hit(0)) tilt('auto'); if (hit(4)) tilt('l'); if (hit(5)) tilt('r'); if (hit(3)) tilt('f'); if (hit(9)) setPause(true); }
    else if (hit(0) || hit(9)) { if (mode === 'pause') setPause(false); else if (performance.now() > spare) play(); }
    padWas = b;
  }
  input.steer += (s - input.steer) * (1 - Math.exp(-rate * dt));
  input.gas = g; input.drift = d;
}
function tilt(k) { if (game.tilt(k)) teach = 0; }

// ---------- what happens when things happen ----------
let toastT = 0;
function toast(big, small = '') {
  const el = $('toast'); $('toast-big').textContent = big; $('toast-small').textContent = small;
  el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); toastT = 1.7;
}
const NAMES = { l: 'left', r: 'right', f: 'ahead' };
game.on((type, d) => {
  if (game.attract) { if (type === 'explode') view.explode(d.p, .7); return; }
  const p = game.player;
  switch (type) {
    case 'tilt': snd.play('tilt'); slow = 0.3; slowT = 0.32; view.kick = 16; buzz(20); break;
    case 'untilt': snd.play('untilt'); view.kick = 8; break;
    case 'empty': snd.play('empty'); $('tilts').classList.remove('no'); void $('tilts').offsetWidth; $('tilts').classList.add('no'); break;
    case 'land': snd.play('land', d.impact); view.shake = Math.min(0.8, d.impact / 60); break;
    case 'slam':
      snd.play('slam'); view.shake = 1.5; freeze = 0.07; view.kick = 12; buzz(60);
      view.burst(p.p, 34, 24, ['#3a3b3f', '#6d6a66', '#8f8a82'], 0.34, 0.9, false, game.U); view.smoke(p.p, 16, 13, view.dust[0], view.dust[1], 2.8, 1.1, 0.5); break;
    case 'crash': snd.play('crash', d.n); view.shake = Math.max(view.shake, Math.min(0.9, d.n / 40)); view.burst(p.p, 14, 16, ['spark'], 0.08, 0.5); view.burst(p.p, 6, 10, ['#c8d4da', '#2b2d31'], 0.16, 0.8); break;
    case 'scrape': snd.play('crash', d.n * 0.6); view.shake = Math.max(view.shake, Math.min(0.6, d.n / 50)); view.burst(p.p, 10, 13, ['spark'], 0.07, 0.4); break;
    case 'hurt': $('hurt').style.opacity = Math.min(0.85, 0.25 + d.n / 18); buzz(40); break;
    case 'explode': {
      const dist = d.p.distanceTo(p.p); if (dist > 170) break;
      view.explode(d.p, dist < 70 ? 1 : .45); snd.play('boom', Math.max(0.12, 1 - dist / 120)); break;
    }
    case 'boost': snd.play('boost'); view.kick = 14; break;
    case 'style':
      if (d.label === 'Near miss') snd.play('near'); else snd.play('style', d.chain);
      feed(d.chain > 1 ? `${d.label} x${d.chain}` : d.label, money(d.cash)); break;
    case 'vault': snd.play('vault'); view.burst(d.p, 60, 24, ['#4f7a4a', '#7d9b6a', '#c9d3b4'], 0.34, 1.5); view.kick = 10;
      toast(`${money(d.value)} loot`, game.guided ? 'Now follow the pink arrows to the hideout' : game.bags === 1 ? 'Cash in at the hideout, or grab another first' : `All your loot now pays x${game.mult}`); if (game.guided) { slow = 0.25; slowT = 1.6; } buzz(40); break;
    case 'bank': snd.play('bank'); view.burst(d.p, 80, 26, ['#4f7a4a', '#7d9b6a', '#c9d3b4'], 0.4, 1.5, false, game.U);
      toast(`${money(d.total)} safe`, 'Car repaired, power full, fewer cops'); if (!save.cashed) { save.cashed = true; store(); } game.guided = false; buzz(80); break;
    case 'over': finish(d.why); break;
  }
});
const buzz = (n) => { if (touch && navigator.vibrate) try { navigator.vibrate(n); } catch { /* not allowed */ } };
function feed(label, cash) {
  const li = document.createElement('li'); li.innerHTML = '<b></b><span></span>'; li.firstChild.textContent = label; li.lastChild.textContent = cash;
  $('feed').prepend(li); while ($('feed').children.length > 4) $('feed').lastChild.remove(); setTimeout(() => li.remove(), 2400);
}

// ---------- screens ----------
function show(id) { for (const s of document.querySelectorAll('.screen')) s.hidden = s.id !== id; document.body.dataset.mode = mode; }
function attract() {
  game.reset(save.up); game.attract = true; game.player.p.set(4 * PITCH, 1.2, 30); game.heat = 0; game.vault = null; view.snapCamera(game);
  for (let i = 0; i < 4; i++) game.spawnCop('cop');
  for (const c of game.cars) if (c.type === 'cop') { c.state = 'lane'; c.speed = 18; c.v.set(0, 0, 0); }
}
function menu() { mode = 'menu'; attract(); drawGarage(); show('menu'); $('best').textContent = save.best ? `Best getaway ${money(save.best)}` : ''; }
function play() {
  snd.start(); snd.mute(save.mute);
  game.reset(save.up); game.guided = !save.cashed; dropStick(); touchDrift = touchBrake = false; view.snapCamera(game); $('feed').textContent = ''; toastT = 0; $('toast').classList.remove('pop');
  slow = 1; slowT = 0; freeze = 0; teach = save.learnt ? 0 : 1; input.steer = 0; acc = 0;
  mode = 'play'; show(''); if (document.activeElement) document.activeElement.blur();
}
function setPause(v) { mode = v ? 'pause' : 'play'; show(v ? 'paused' : ''); snd.pause(v); if (v) { keys.clear(); dropStick(); touchDrift = touchBrake = false; $('resume').focus(); } }
function finish(why) {
  snd.play(why === 'wrecked' ? 'boom' : 'over', 1); if (why === 'wrecked') view.explode(game.player.p, 2.2);
  view.shake = 1.4; slow = 0.25; slowT = 1;
  const best = game.banked > save.best;
  save.stash += game.banked; save.runs++; if (best) save.best = game.banked; if (game.stats.vaults) save.learnt = true; store();
  setTimeout(() => {
    mode = 'over'; spare = performance.now() + 500;
    $('over-title').textContent = why === 'wrecked' ? 'Wrecked' : 'Busted';
    $('over-cash').textContent = money(game.banked);
    $('over-note').textContent = best ? 'Your best getaway yet' : game.lost > 0 ? `${money(game.lost)} of loot never reached the hideout` : save.best ? `Best is ${money(save.best)}` : '';
    const s = game.stats;
    $('s-vaults').textContent = s.vaults; $('s-cops').textContent = s.dropped; $('s-fall').textContent = Math.round(s.fall) + ' m'; $('s-time').textContent = Math.floor(game.runT / 60) + ':' + String(Math.floor(game.runT % 60)).padStart(2, '0');
    drawGarage(); show('over'); $('again').focus({ preventScroll: true });
  }, 1500);
}
function drawGarage() {
  for (const el of document.querySelectorAll('.garage')) {
    el.querySelector('.stash').textContent = money(save.stash);
    const ul = el.querySelector('ul'); ul.textContent = '';
    for (const [k, u] of Object.entries(UPGRADES)) {
      const lv = save.up[k], cost = u.cost[lv], li = document.createElement('li');
      li.innerHTML = '<div><b></b><small></small></div><i></i><button type="button"></button>';
      li.querySelector('b').textContent = u.name; li.querySelector('small').textContent = u.note;
      li.querySelector('i').innerHTML = u.cost.map((_, i) => `<s class="${i < lv ? 'on' : ''}"></s>`).join('');
      li.querySelector('i').setAttribute('aria-label', `Level ${lv} of ${u.cost.length}`);
      const b = li.querySelector('button'); b.textContent = cost ? money(cost) : 'Maxed'; b.disabled = !cost || save.stash < cost; b.setAttribute('aria-label', cost ? `Upgrade ${u.name} for ${money(cost)}` : `${u.name} is maxed`);
      b.onclick = () => { save.stash -= cost; save.up[k]++; store(); drawGarage(); snd.start(); snd.play('vault'); };
      ul.append(li);
    }
  }
}
function toggleMute() { save.mute = !save.mute; store(); snd.mute(save.mute); for (const b of document.querySelectorAll('.mute')) b.textContent = save.mute ? 'Sound off' : 'Sound on'; }
for (const b of document.querySelectorAll('.mute')) { b.onclick = toggleMute; b.textContent = save.mute ? 'Sound off' : 'Sound on'; }
const gfxLabel = () => { for (const b of document.querySelectorAll('.gfx')) b.textContent = 'Graphics: ' + save.gfx; };
for (const b of document.querySelectorAll('.gfx')) b.onclick = () => { const o = ['auto', ...Object.keys(QUALITY)]; save.gfx = o[(o.indexOf(save.gfx) + 1) % o.length]; delete save.autoGfx; store(); view.setQuality(save.gfx === 'auto' ? firstLook() : save.gfx); gfxLabel(); };
gfxLabel();
for (const b of document.querySelectorAll('.go')) b.onclick = play;
$('resume').onclick = () => setPause(false);
$('quit').onclick = () => { snd.pause(false); menu(); };
$('home').onclick = menu;
$('pause').onclick = () => setPause(true);
$('share').onclick = async () => {
  const s = game.stats, text = `I got away with ${money(game.banked)} in Tiltaway. ${s.vaults} vaults, ${s.dropped} cops dropped, longest fall ${Math.round(s.fall)} m.`;
  try {
    if (navigator.share && touch) await navigator.share({ text, url: location.origin });
    else { await navigator.clipboard.writeText(`${text} ${location.origin}`); $('share').textContent = 'Copied'; setTimeout(() => { $('share').textContent = 'Share'; }, 1500); }
  } catch { /* cancelled */ }
};

// ---------- HUD ----------
const map = $('map').getContext('2d');
let shownBag = 0;
const mark = (el, pos, label, extra = '', quiet = false) => {
  const s = view.project(pos), W = innerWidth, H = innerHeight, tall = W < 760 && H > W; el.hidden = quiet && !s.out; if (el.hidden) return;
  // keep labels clear of the panels, the map and the controls
  const x = Math.max(tall ? 62 : $('map').offsetWidth + 90, Math.min(W - 62, s.x * W)), y = Math.max(tall ? (extra ? 385 : 330) : extra ? 236 : 134, Math.min(H - (tall ? 270 : Math.min(250, H * .5)), s.y * H));
  el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
  el.classList.toggle('out', s.out); el.style.setProperty('--a', s.a + 'rad');
  el.querySelector('span').textContent = label; const k = el.querySelector('kbd'); if (k) { k.hidden = !extra; k.textContent = extra; }
};
function hud(dt) {
  const g = game, p = g.player, on = mode === 'play' || mode === 'pause';
  $('hud').hidden = !on; $('hurt').style.opacity = Math.max(0, $('hurt').style.opacity - dt * 1.6);
  if (!on) return;
  shownBag += (g.bag - shownBag) * Math.min(1, dt * 9); if (Math.abs(g.bag - shownBag) < 1) shownBag = g.bag;
  $('bag').textContent = money(shownBag); $('mult').textContent = g.bags > 1 ? `pays x${g.mult}` : ''; $('banked').textContent = money(g.banked);
  [...$('stars').children].forEach((s, i) => s.classList.toggle('on', i < g.stars)); $('stars').setAttribute('aria-label', `Heat ${g.stars} of 5`);
  $('hull').style.transform = `scaleX(${g.hull / g.maxHull})`; $('hull').classList.toggle('low', g.hull / g.maxHull < 0.35);
  $('coil').style.transform = `scaleX(${g.energy / 100})`; $('coil').classList.toggle('low', g.energy < 20);
  $('speed').textContent = Math.round(p.v.length() * 3.6);
  const hint = g.hint(), low = g.energy < 20;
  const tb = $('tilt'); tb.classList.toggle('hot', !!hint && !low); tb.classList.toggle('back', g.tilted); tb.classList.toggle('wait', !g.tilted && (low || !!g.home));
  $('tilt-big').textContent = g.tilted ? 'BACK TO ROAD' : g.home ? 'LANDING' : low ? 'CHARGING' : g.want > 0 ? 'READY' : 'TILT';
  $('tilt-label').textContent = g.tilted ? `Back on the road in ${Math.max(1, Math.ceil(g.energy / (20 * (1 - 0.11 * g.up.coil))))}` : 'Tilt power';
  $('tilts').classList.toggle('active', g.tilted);
$('tilts').style.setProperty('--down', '#d4ff3a');

  const name = hint ? (lastKeys ? 'SPACE' : 'TILT') : '';
  const home = g.target === 'hideout';
  if (g.vault && !g.locked) mark($('m-vault'), g.vault.p, `Vault ${Math.round(p.p.distanceTo(g.vault.p))} m`, low ? '' : name); else $('m-vault').hidden = true;
  const far = g.drop ? Math.round(p.p.distanceTo(g.drop.p)) : 0;
  if (g.drop) mark($('m-drop'), { x: g.drop.p.x, y: 3, z: g.drop.p.z }, `Hideout ${far} m`, '', far < 90); else $('m-drop').hidden = true;

  // the current job, always on screen
  $('goal').classList.toggle('home', home);
  $('goal-big').textContent = home ? 'Cash in at the hideout' : 'Grab the vault';
  $('goal-small').textContent = home ? (far < 45 && p.p.y < 8 ? 'Drive into the pink light' : g.locked ? 'Follow the pink arrows' : `Pink arrows, or another vault for x${1 + 0.5 * g.bags}`) : 'Follow the green arrows';

  // one line of advice at a time
  let tip = '';
  if (g.bust > 0.3) tip = 'Move! They are cuffing you';
  else if (!save.cashed) {
    if (!g.tilted && !g.home && !stick && auto && p.v.length() < 4) tip = 'Push the joystick up to drive';
    else if (home) tip = g.tilted ? 'Got it! Taking you back to the road' : far > 60 && g.cars.some((c) => c.type !== 'traffic' && c.state === 'drive' && c.p.distanceTo(p.p) < 40) ? `Cops close? Press ${lastKeys ? 'Space' : 'TILT'} and they fall off the road` : '';
    else if (g.tilted) tip = p.ground ? 'The wall is the road now. Drive to the vault' : 'Falling. Steer to choose where you land';
    else if (name) tip = `Press ${lastKeys ? 'SPACE' : 'the glowing TILT button'} to drive up that wall`;
    else if (g.runT < 6) tip = lastKeys ? 'Push the joystick up to drive, or use WASD' : 'Push the joystick up to drive, sideways to turn';
  }
  $('tip').textContent = tip; $('tip').hidden = !tip; $('tip').classList.toggle('warn', g.bust > 0.3);
  if (toastT > 0 && (toastT -= dt) <= 0) $('toast').classList.remove('pop');

  // map: heading up, streets as lines
  const S = 148, r = 74; map.setTransform(1, 0, 0, 1, 0, 0); map.clearRect(0, 0, S, S);
  map.save(); map.beginPath(); map.arc(r, r, r - 1, 0, 7); map.clip(); map.fillStyle = 'rgba(16,18,24,.82)'; map.fillRect(0, 0, S, S);
  const c = view.cam, e = c.matrixWorld.elements; let fx = p.f.x, fz = p.f.z; if (Math.hypot(fx, fz) < 0.3) { fx = -e[8]; fz = -e[10]; }
  map.translate(r, r); map.rotate(-Math.atan2(fx, -fz)); const z = 0.46; map.scale(z, z);
  map.strokeStyle = '#5f6573'; map.lineWidth = 16; map.beginPath();
  for (let i = -3; i <= 3; i++) { const x = street(p.p.x) + i * PITCH - p.p.x, y = street(p.p.z) + i * PITCH - p.p.z; map.moveTo(x, -200); map.lineTo(x, 200); map.moveTo(-200, y); map.lineTo(200, y); }
  map.stroke();
  if (g.vault && !g.over) {                         // the route, same colour as the arrows on the road
    map.strokeStyle = home ? '#ff35c8' : '#d4ff3a'; map.lineWidth = 11; map.lineJoin = 'round'; map.beginPath();
    g.route().forEach((w, i) => (i ? map.lineTo(w.x - p.p.x, w.z - p.p.z) : map.moveTo(w.x - p.p.x, w.z - p.p.z))); map.stroke();
  }
  const dot = (q, col, rad) => { let x = wrap(q.x - p.p.x), y = wrap(q.z - p.p.z); const l = Math.hypot(x, y), m = 142; if (l > m) { x *= m / l; y *= m / l; } map.fillStyle = col; map.beginPath(); map.arc(x, y, rad, 0, 7); map.fill(); };
  for (const k of g.cars) if (k.type !== 'traffic' && k.state !== 'wreck') dot(k.p, Math.floor(view.t * 6) % 2 ? '#ff2348' : '#5b96ff', 9);
  if (g.vault && !g.locked) dot(g.vault.p, '#d4ff3a', 14); if (g.drop) { dot(g.drop.p, '#fff6ea', 22); dot(g.drop.p, '#ff35c8', 16); }
  map.restore(); map.fillStyle = '#fff6ea'; map.beginPath(); map.moveTo(r, r - 8); map.lineTo(r + 6, r + 6); map.lineTo(r - 6, r + 6); map.fill();
}

// ---------- loop ----------
let last = performance.now(), acc = 0, attractT = 4, slowFrames = 0;
export function frame(dt) {
  readInput(dt);
  let k = 1;
  if (mode === 'pause') k = 0;
  else if (freeze > 0) { freeze -= dt; k = 0.02; }
  else if (slowT > 0) { slowT -= dt; k = slow; }
  else if (teach && mode === 'play' && game.hint() && game.stats.vaults === 0) k = 0.22;   // first time: hold the moment open
  if (game.attract && (attractT -= dt) < 0) {
    if (game.tilted) { game.untilt(); attractT = 4.5; } else { game.energy = 100; game.tilt(['l', 'r', 'f'][Math.floor(Math.random() * 3)]); attractT = 3; }
  }
  acc = Math.min(acc + dt * k, 0.14);
  while (acc >= 1 / 60) { game.step(1 / 60, input); acc -= 1 / 60; }
  // draw between steps, so slow motion and fast screens stay smooth
  const p = game.player, hold = p.p.clone(); if (!game.attract) p.p.addScaledVector(p.v, acc);
  view.render(game, mode === 'pause' ? 0 : dt * Math.max(k, 0.15), input);
  hud(dt);
  p.p.copy(hold);
  let cop = 999; for (const c of game.cars) if (c.type !== 'traffic' && c.state === 'drive') cop = Math.min(cop, c.p.distanceTo(p.p));
  snd.update({ live: mode === 'play' && !game.over, speed: p.v.length(), gas: input.gas, air: !p.ground, tilted: game.tilted, heat: game.stars, cop });
}
// On Auto, a device that struggles gets a lighter picture, then fewer pixels.
let settle = performance.now() + 1500;
function ease_() {
  if (save.gfx === 'auto' && view.quality !== 'low') { view.setQuality(view.quality === 'high' ? 'medium' : 'low'); save.autoGfx = view.quality; store(); }
  else if (view.ratio > 0.6) { view.ratio = Math.max(0.6, view.ratio * 0.84); view.resize(); }
}
function loop(now) {
  const raw = (now - last) / 1000; last = now;
  // too slow for this screen? change the quality before drawing, so nothing flashes
  if (window.__hold || document.hidden || mode === 'pause' || now < settle) slowFrames = 0;
  else if (raw > 0.024) { if ((slowFrames += Math.min(raw, 0.3)) > 1.1) { slowFrames = 0; settle = now + 900; ease_(); } } else slowFrames = Math.max(0, slowFrames - raw * 0.5);
  if (!window.__hold) frame(Math.min(raw, 0.12));          // keep real speed even at 10 frames a second
  requestAnimationFrame(loop);
}
addEventListener('resize', () => view.resize());
if (/[?&]debug/.test(location.search)) window.__tilt = { game, view, input, frame, play, save };
menu();
requestAnimationFrame(loop);
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
