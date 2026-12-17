import { Game, UPGRADES } from './sim.js';
import { View, FACE } from './view.js';
import { wrap, street, PITCH } from './city.js';
import * as snd from './audio.js';

const $ = (id) => document.getElementById(id);
const money = (n) => '$' + Math.round(n).toLocaleString('en-US');
const touch = matchMedia('(pointer: coarse)').matches || /[?&]touch/.test(location.search);
document.body.classList.toggle('touch', touch);

// ---------- saved progress ----------
let save = { stash: 0, best: 0, runs: 0, up: { engine: 0, hull: 0, coil: 0 }, mute: false, learnt: false };
try { const s = JSON.parse(localStorage.getItem('tiltaway')); if (s && s.up) save = { ...save, ...s, up: { ...save.up, ...s.up } }; } catch { /* private mode */ }
const store = () => { try { localStorage.setItem('tiltaway', JSON.stringify(save)); } catch { /* private mode */ } };

const game = new Game(save.up);
const view = new View($('view'));
const input = { steer: 0, gas: 0, drift: false };
let mode = 'menu', slow = 1, slowT = 0, freeze = 0, teach = 0, spare = 0;

// ---------- input ----------
const keys = new Set();
const isKey = (...k) => k.some((x) => keys.has(x));
const TILT = { KeyQ: 'l', KeyE: 'r', KeyF: 'f', KeyR: 'f' };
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

let stick = null;
const zone = $('stick');
const moveStick = (e) => {
  if (!stick || e.pointerId !== stick.id) return;
  stick.dx = Math.max(-1, Math.min(1, (e.clientX - stick.x) / 52)); stick.dy = Math.max(-1, Math.min(1, (e.clientY - stick.y) / 60));
  $('nub').style.transform = `translate(${stick.x + stick.dx * 44}px, ${stick.y + stick.dy * 44}px)`;
};
zone.addEventListener('pointerdown', (e) => { if (stick) return; zone.setPointerCapture(e.pointerId); stick = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, dy: 0 }; $('nub').hidden = false; moveStick(e); });
zone.addEventListener('pointermove', moveStick);
for (const t of ['pointerup', 'pointercancel']) zone.addEventListener(t, (e) => { if (stick && e.pointerId === stick.id) { stick = null; $('nub').hidden = true; } });
let touchDrift = false;
const db = $('drift');
db.addEventListener('pointerdown', (e) => { e.preventDefault(); db.setPointerCapture(e.pointerId); touchDrift = true; });
for (const t of ['pointerup', 'pointercancel']) db.addEventListener(t, () => { touchDrift = false; });
for (const b of document.querySelectorAll('[data-tilt]')) b.addEventListener('pointerdown', (e) => { e.preventDefault(); if (mode === 'play') tilt(b.dataset.tilt); });
addEventListener('contextmenu', (e) => { if (mode === 'play') e.preventDefault(); });

let padWas = [];
function readInput(dt) {
  let s = (isKey('KeyD', 'ArrowRight') ? 1 : 0) - (isKey('KeyA', 'ArrowLeft') ? 1 : 0);
  let g = (isKey('KeyW', 'ArrowUp') ? 1 : 0) - (isKey('KeyS', 'ArrowDown') ? 1 : 0);
  let d = isKey('Space', 'ShiftLeft', 'ShiftRight') || touchDrift;
  if (touch) { g = 1; if (stick) { s = stick.dx; if (game.tilted && !game.player.ground) g = -stick.dy; else if (stick.dy > 0.8) g = -1; } }
  const pad = navigator.getGamepads && [...navigator.getGamepads()].find(Boolean);
  if (pad) {
    const b = pad.buttons.map((x) => x.pressed);
    if (Math.abs(pad.axes[0]) > 0.15) s = pad.axes[0];
    const trig = (pad.buttons[7]?.value || 0) - (pad.buttons[6]?.value || 0); if (Math.abs(trig) > 0.05) g = trig;
    if (b[0]) d = true;
    const hit = (i) => b[i] && !padWas[i];
    if (mode === 'play') { if (hit(4)) tilt('l'); if (hit(5)) tilt('r'); if (hit(3)) tilt('f'); if (hit(9)) setPause(true); }
    else if (hit(0) || hit(9)) { if (mode === 'pause') setPause(false); else if (performance.now() > spare) play(); }
    padWas = b;
  }
  input.steer += (s - input.steer) * (1 - Math.exp(-(s ? 11 : 16) * dt));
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
  if (game.attract) { if (type === 'explode') view.burst(d.p, 14, 16, ['#ffbd33', '#ff6f59', '#fff6ea'], 0.9); return; }
  const p = game.player;
  switch (type) {
    case 'tilt': snd.play('tilt'); slow = 0.3; slowT = 0.32; view.kick = 16; buzz(20); break;
    case 'untilt': snd.play('untilt'); view.kick = 8; break;
    case 'empty': snd.play('empty'); $('tilts').classList.remove('no'); void $('tilts').offsetWidth; $('tilts').classList.add('no'); break;
    case 'land': snd.play('land', d.impact); view.shake = Math.min(0.8, d.impact / 60); break;
    case 'slam':
      snd.play('slam'); view.shake = 1.5; freeze = 0.07; view.kick = 12; buzz(60);
      view.burst(p.p, 46, 26, ['#fff6ea', '#d4ff3a', '#ffbd33'], 0.8, 0.8, false, game.U); break;
    case 'crash': snd.play('crash', d.n); view.shake = Math.max(view.shake, Math.min(0.9, d.n / 40)); view.burst(p.p, 10, 14, ['#ffbd33', '#fff6ea'], 0.35, 0.5); break;
    case 'scrape': snd.play('crash', d.n * 0.6); view.shake = Math.max(view.shake, Math.min(0.6, d.n / 50)); view.burst(p.p, 6, 10, ['#ffbd33', '#fff6ea'], 0.25, 0.4); break;
    case 'hurt': $('hurt').style.opacity = Math.min(0.85, 0.25 + d.n / 18); buzz(40); break;
    case 'explode': {
      const dist = d.p.distanceTo(p.p); if (dist > 170) break;
      view.burst(d.p, dist < 70 ? 18 : 8, 18, d.cop ? ['#ff2348', '#2f7bff', '#fff6ea', '#ffbd33'] : ['#ffbd33', '#ff6f59', '#fff6ea'], 0.9);
      view.burst(d.p, 3, 4, ['#5a5268'], 2.2, 1.2, true); snd.play('boom', Math.max(0.12, 1 - dist / 120)); break;
    }
    case 'boost': snd.play('boost'); view.kick = 14; break;
    case 'style':
      if (d.label === 'Near miss') snd.play('near'); else snd.play('style', d.chain);
      feed(d.chain > 1 ? `${d.label} x${d.chain}` : d.label, money(d.cash)); break;
    case 'vault': snd.play('vault'); view.burst(d.p, 60, 24, ['#d4ff3a', '#fff6ea'], 0.4, 1.2); view.kick = 10;
      toast(money(d.value), game.bags === 1 ? 'Take it to the drop, or grab another first' : `Bag pays x${game.mult}`); buzz(40); break;
    case 'bank': snd.play('bank'); view.burst(d.p, 80, 26, ['#d4ff3a', '#fff6ea', '#ffbd33'], 0.8, 1.5, false, game.U);
      toast(`${money(d.total)} banked`, 'Hull patched, coil charged, heat down'); buzz(80); break;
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
  game.reset(save.up); view.snapCamera(game); $('feed').textContent = ''; toastT = 0; $('toast').classList.remove('pop');
  slow = 1; slowT = 0; freeze = 0; teach = save.learnt ? 0 : 1; input.steer = 0; acc = 0;
  mode = 'play'; show(''); if (document.activeElement) document.activeElement.blur();
}
function setPause(v) { mode = v ? 'pause' : 'play'; show(v ? 'paused' : ''); snd.pause(v); if (v) { keys.clear(); $('resume').focus(); } }
function finish(why) {
  snd.play(why === 'wrecked' ? 'boom' : 'over', 1); if (why === 'wrecked') view.burst(game.player.p, 70, 26, ['#ffbd33', '#ff6f59', '#fff6ea', '#d4ff3a'], 1, 1.4);
  view.shake = 1.4; slow = 0.25; slowT = 1;
  const best = game.banked > save.best;
  save.stash += game.banked; save.runs++; if (best) save.best = game.banked; if (game.stats.vaults) save.learnt = true; store();
  setTimeout(() => {
    mode = 'over'; spare = performance.now() + 500;
    $('over-title').textContent = why === 'wrecked' ? 'Wrecked' : 'Busted';
    $('over-cash').textContent = money(game.banked);
    $('over-note').textContent = best ? 'Your best getaway yet' : game.lost > 0 ? `${money(game.lost)} was still in the bag` : save.best ? `Best is ${money(save.best)}` : '';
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
const mark = (el, pos, label, extra = '') => {
  const s = view.project(pos); el.hidden = false;
  el.style.transform = `translate(${Math.max(58, Math.min(innerWidth - 58, s.x * innerWidth)).toFixed(1)}px, ${(s.y * innerHeight).toFixed(1)}px)`;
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
  for (const b of document.querySelectorAll('[data-tilt]')) { b.classList.toggle('hot', b.dataset.tilt === hint && !low); b.classList.toggle('on', g.tiltKey === b.dataset.tilt); }
  $('tilts').classList.toggle('active', g.tilted);
  const d = g.down; $('tilts').style.setProperty('--down', d.x > 0 ? FACE.nx : d.x < 0 ? FACE.px : d.z > 0 ? FACE.nz : d.z < 0 ? FACE.pz : '#fff6ea');

  const key = { l: touch ? '◄' : 'Q', r: touch ? '►' : 'E', f: touch ? '▲' : 'F' }[hint] || '';
  if (g.vault) mark($('m-vault'), g.vault.p, `${Math.round(p.p.distanceTo(g.vault.p))} m`, low ? '' : key);
  if (g.drop) mark($('m-drop'), { x: g.drop.p.x, y: 3, z: g.drop.p.z }, `Drop ${Math.round(p.p.distanceTo(g.drop.p))} m`); else $('m-drop').hidden = true;

  // one line of advice at a time
  let tip = '';
  if (g.bust > 0.3) tip = 'Move! They are cuffing you';
  else if (!save.learnt && g.stats.vaults === 0) {
    if (g.tilted) tip = p.ground ? 'The wall is the road now. Drive to the vault' : 'Falling. Steer to choose where you land';
    else if (key) tip = `${touch ? 'Tap' : 'Press'} ${key} to make that wall the ground`;
    else tip = touch ? 'Drag on the left to steer. Find the vault on the wall' : 'WASD to drive. The vault is up on a wall';
  } else if (hint === 'turn' && !low) tip = 'Turn around to tilt onto that wall';
  else if (!save.learnt && g.stats.vaults === 1 && !g.tilted && g.stars > 0 && !g.stats.dropped) tip = touch ? 'Cops behind? Tap any tilt and they fall' : 'Cops behind? Tilt with Q, E or F and they fall';
  $('tip').textContent = tip; $('tip').hidden = !tip; $('tip').classList.toggle('warn', g.bust > 0.3);
  if (toastT > 0 && (toastT -= dt) <= 0) $('toast').classList.remove('pop');

  // map: heading up, streets as lines
  const S = 148, r = 74; map.setTransform(1, 0, 0, 1, 0, 0); map.clearRect(0, 0, S, S);
  map.save(); map.beginPath(); map.arc(r, r, r - 1, 0, 7); map.clip(); map.fillStyle = 'rgba(29,26,51,.82)'; map.fillRect(0, 0, S, S);
  const c = view.cam, e = c.matrixWorld.elements; let fx = p.f.x, fz = p.f.z; if (Math.hypot(fx, fz) < 0.3) { fx = -e[8]; fz = -e[10]; }
  map.translate(r, r); map.rotate(-Math.atan2(fx, -fz)); const z = 0.46; map.scale(z, z);
  map.strokeStyle = '#6d6790'; map.lineWidth = 16; map.beginPath();
  for (let i = -3; i <= 3; i++) { const x = street(p.p.x) + i * PITCH - p.p.x, y = street(p.p.z) + i * PITCH - p.p.z; map.moveTo(x, -200); map.lineTo(x, 200); map.moveTo(-200, y); map.lineTo(200, y); }
  map.stroke();
  const dot = (q, col, rad) => { let x = wrap(q.x - p.p.x), y = wrap(q.z - p.p.z); const l = Math.hypot(x, y), m = 142; if (l > m) { x *= m / l; y *= m / l; } map.fillStyle = col; map.beginPath(); map.arc(x, y, rad, 0, 7); map.fill(); };
  for (const k of g.cars) if (k.type !== 'traffic' && k.state !== 'wreck') dot(k.p, Math.floor(view.t * 6) % 2 ? '#ff2348' : '#5b96ff', 9);
  if (g.vault) dot(g.vault.p, '#d4ff3a', 12); if (g.drop) { dot(g.drop.p, '#d4ff3a', 15); dot(g.drop.p, '#1d1a33', 8); }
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
  else if (teach && mode === 'play' && game.hint() && game.hint() !== 'turn' && game.stats.vaults === 0) k = 0.22;   // first time: hold the moment open
  if (game.attract && (attractT -= dt) < 0) {
    if (game.tilted) { game.untilt(); attractT = 4.5; } else { game.energy = 100; game.tilt(['l', 'r', 'f'][Math.floor(Math.random() * 3)]); attractT = 3; }
  }
  acc = Math.min(acc + dt * k, 0.1);
  while (acc >= 1 / 60) { game.step(1 / 60, input); acc -= 1 / 60; }
  // draw between steps, so slow motion and fast screens stay smooth
  const p = game.player, hold = p.p.clone(); if (!game.attract) p.p.addScaledVector(p.v, acc);
  view.render(game, mode === 'pause' ? 0 : dt * Math.max(k, 0.15), input);
  hud(dt);
  p.p.copy(hold);
  let cop = 999; for (const c of game.cars) if (c.type !== 'traffic' && c.state === 'drive') cop = Math.min(cop, c.p.distanceTo(p.p));
  snd.update({ live: mode === 'play' && !game.over, speed: p.v.length(), gas: input.gas, air: !p.ground, tilted: game.tilted, heat: game.stars, cop });
}
function loop(now) {
  const raw = (now - last) / 1000; last = now;
  if (!window.__hold) frame(Math.min(raw, 0.05));
  // too slow for this screen? draw fewer pixels
  if (mode === 'play' && raw > 0.024 && raw < 0.2) { if (++slowFrames > 70 && view.ratio > 0.7) { view.ratio = Math.max(0.7, view.ratio * 0.82); view.resize(); slowFrames = 0; } } else slowFrames = Math.max(0, slowFrames - 0.5);
  requestAnimationFrame(loop);
}
addEventListener('resize', () => view.resize());
if (/[?&]debug/.test(location.search)) window.__tilt = { game, view, input, frame, play, save };
menu();
requestAnimationFrame(loop);
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
