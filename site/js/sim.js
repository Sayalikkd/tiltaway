// Game rules and physics. No drawing, sound or page code in here, so the
// whole game can be played by a script (see tools/playtest.mjs).
import { Vector3, Quaternion, Matrix4 } from '../vendor/three.module.min.js';
import { PITCH, L, HALF_ROAD, collide, raycast, faces, wrap, street, mod } from './city.js';

const V = (x = 0, y = 0, z = 0) => new Vector3(x, y, z);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const Y = V(0, 1, 0);
const R = 1.2;                    // every car collides as a sphere of this radius
const G_NORMAL = 32, G_TILT = 36, TERMINAL = 78;
const COPS = [0, 2, 4, 5, 7, 9];
const MAGS = [0, 0, 0, 1, 2, 4];  // cops whose tyres grip any wall

const t1 = V(), t2 = V(), t3 = V(), q1 = new Quaternion(), m1 = new Matrix4();

export const UPGRADES = {
  engine: { name: 'Engine', note: 'Higher top speed', cost: [4000, 12000, 30000, 70000] },
  hull: { name: 'Hull', note: 'Takes more hits', cost: [4000, 12000, 30000, 70000] },
  coil: { name: 'Coil', note: 'Longer tilts', cost: [4000, 12000, 30000, 70000] },
};

export function snap(v, out = V()) {
  return Math.abs(v.x) > Math.abs(v.z) ? out.set(Math.sign(v.x) || 1, 0, 0) : out.set(0, 0, Math.sign(v.z) || 1);
}

function body(type) {
  return {
    type, state: 'drive', p: V(), v: V(), u: V(0, 1, 0), f: V(0, 0, 1), w: V(),
    q: new Quaternion(), air: 0, ground: false, t: 0, hitT: 9, smoke: 0, color: 0, stuck: 0, near: 99, live: true,
  };
}

export class Game {
  constructor(upgrades = {}) {
    this.handlers = [];
    this.time = 0;
    this.reset(upgrades);
  }
  on(fn) { this.handlers.push(fn); }
  emit(type, data = {}) { for (const h of this.handlers) h(type, data); }

  reset(up = {}) {
    this.up = { engine: 0, hull: 0, coil: 0, ...up };
    this.down = V(0, -1, 0);      // which way things fall
    this.U = V(0, 1, 0);
    this.tilted = false;
    this.tiltKey = '';
    this.energy = 100; this.aim = false;
    this.home = null; this.want = 0; this.returnT = 0;
    this.maxHull = 100 + this.up.hull * 30;
    this.hull = this.maxHull;
    this.heat = 0;
    this.bag = 0; this.bags = 0; this.banked = 0;
    this.chain = 0; this.chainT = 0;
    this.bust = 0;
    this.over = null;
    this.attract = false;
    this.runT = 0;
    this.stats = { dropped: 0, vaults: 0, fall: 0, banks: 0, bestBag: 0 };
    this.copT = 0;
    const p = (this.player = body('player'));
    p.p.set(4 * PITCH + 4, R, 92);
    p.f.set(0, 0, -1);
    this.orient(p, 1);
    this.cars = [];
    for (let i = 0; i < 52; i++) {
      const c = body('traffic');
      c.parked = i % 2 === 1;
      c.color = Math.floor(Math.random() * 7);
      this.cars.push(c);
      this.placeTraffic(c, 25);
    }
    this.vault = null; this.drop = null;
    this.pickVault(true);
    this.fallStart = null;
  }

  get stars() { return Math.min(5, Math.floor(this.heat)); }
  // New players carry one vault to the hideout before the next one opens.
  get locked() { return !!this.guided && this.bags > 0; }
  get mult() { return 1 + 0.5 * Math.max(0, this.bags - 1); }
  get topSpeed() { return 46 + this.up.engine * 3.5; }

  // ---------- gravity ----------
  axis(key) {                     // direction a tilt key would make "down"
    const f = snap(this.player.f, V());
    if (key === 'f') return f;
    if (key === 'b') return f.negate();
    const r = V().crossVectors(f, Y);
    return key === 'r' ? r : r.negate();
  }
  tilt(key) {
    if (this.over || this.home) return false;
    if (this.tilted) { this.untilt(); return true; }
    if (this.energy < 20) { this.emit('empty'); return false; }
    if (key === 'auto' && !(key = this.smart())) { this.want = 1.8; return true; }
    this.want = 0;
    const aimed = this.hint() === key;
    this.setDown(this.axis(key));
    this.tilted = true; this.tiltKey = key;
    if (aimed || key !== 'f') this.noseUp(aimed);
    this.loosen();
    this.returnT = 0;
    this.emit('tilt', { key });
    return true;
  }
  // One button: the vault's wall if it is in reach, otherwise whichever wall is
  // closest. Pressed a moment early on the way to a vault, it waits (returns '').
  smart() {
    const hint = this.hint(); if (hint) return hint;
    const p = this.player, d = t1.copy(this.vault.p).sub(p.p), cop = this.cars.some((c) => c.type !== 'traffic' && c.state === 'drive' && c.p.distanceToSquared(p.p) < 1600);
    const across = Math.abs(d.dot(this.vault.n)), along = Math.abs(this.vault.n.x ? d.z : d.x);
    if (this.target === 'vault' && !cop && across < 22 && along < 100 && d.dot(p.f) > 0) return '';
    const l = raycast(p.p, this.axis('l'), 40), r = raycast(p.p, this.axis('r'), 40);
    return Math.min(l, r) > 24 ? 'f' : l < r ? 'l' : 'r';
  }

  // Coming back always ends on the nearest street, upright, facing the way you
  // need to go. Left to physics, a quarter of tilts used to strand you on a roof.
  goHome() {
    const p = this.player, sx = street(p.p.x), sz = street(p.p.z), alongZ = Math.abs(p.p.x - sx) <= Math.abs(p.p.z - sz), ax = alongZ ? 'z' : 'x';
    const goal = this.target === 'hideout' ? this.drop.p : this.vault.p, go = goal[ax] - p.p[ax], flat = Math.hypot(p.v.x, p.v.z);
    const sign = Math.abs(p.v[ax]) > 20 && p.p.y < 6 ? Math.sign(p.v[ax]) : Math.sign(go) || 1;
    const dir = V(); dir[ax] = sign; p.f.copy(dir); p.u.copy(Y);
    const off = alongZ ? p.p.x - sx : p.p.z - sz;
    if (p.p.y < 5 && Math.abs(off) < 8) { p.v.copy(dir).multiplyScalar(Math.max(flat, 22)); return; }   // already down: keep the speed
    const T = clamp(0.5 + p.p.y / 75, 0.5, 1.4), to = V(sx, R, sz); to[ax] = p.p[ax] + sign * 9; to[alongZ ? 'x' : 'z'] += (alongZ ? -sign : sign) * 3.6;
    this.home = { t: 0, T, from: p.p.clone(), to, dir, hop: Math.abs(off) > 10.5 ? 5 : 0 };
  }
  stepHome(dt) {
    const h = this.home, p = this.player; h.t += dt;
    const k = Math.min(1, h.t / h.T), e = 1 - (1 - k) ** 2.4, was = t3.copy(p.p);
    p.p.set(h.from.x + (h.to.x - h.from.x) * e, h.from.y + (h.to.y - h.from.y) * k * k + h.hop * 4 * k * (1 - k), h.from.z + (h.to.z - h.from.z) * e);
    p.v.copy(p.p).sub(was).divideScalar(dt); p.ground = false; p.air = 1;
    if (k < 1) return;
    this.home = null; p.v.copy(h.dir).multiplyScalar(30); p.air = 0;
    this.land(Math.sqrt(2 * G_NORMAL * Math.max(0, h.from.y - R))); p.ground = true;
  }

  // Hands off the stick, the car keeps itself straight on a street and aims for
  // the vault on a wall. Any steering of yours wins.
  assist(inp) {
    const p = this.player; if (Math.abs(inp.steer) > 0.06 || !p.ground || inp.drift || p.v.length() < 6) return inp;
    const to = t2; let gain = 2.2;
    if (this.tilted) { if (this.locked || this.vault.n.dot(this.U) < 0.9) return inp; to.copy(this.vault.p).sub(p.p); }
    else {
      const s = snap(p.f, t3), z = Math.abs(s.z) > 0.5, off = z ? p.p.x - street(p.p.x) : p.p.z - street(p.p.z);
      if (s.dot(p.f) < 0.72 || Math.abs(off) > 10) return inp;
      to.copy(s).multiplyScalar(22); const pull = Math.abs(off) > 6 ? -(off - Math.sign(off) * 5) : 0; if (z) to.x += pull; else to.z += pull; gain = 1.6;
    }
    to.addScaledVector(p.u, -to.dot(p.u)); const r = t1.crossVectors(p.f, p.u);
    return { ...inp, steer: clamp(Math.atan2(to.dot(r), to.dot(p.f)) * gain, -0.8, 0.8) };
  }

  // Come out of a sideways tilt climbing: nothing useful is ever below you.
  // If the prompt was showing, throw the car so it lands on the vault's wall.
  noseUp(aimed) {
    const c = this.player;
    if (!aimed) { c.f.y = Math.max(Math.abs(c.f.y), 0.3); this.square(c); return; }
    const { p, n, b } = this.vault, axis = n.x ? 'z' : 'x';
    const out = Math.max(1, t2.copy(c.p).sub(p).dot(n)), t = Math.sqrt((2 * out) / G_TILT) + 0.1;
    const half = (b[axis + '1'] - b[axis + '0']) / 2 - 4, side = c.p[axis] - p[axis];
    const land = clamp(side + c.v[axis] * t, -half, half);
    c.v.set(0, clamp((Math.min(p.y, 9) - c.p.y) / t, -6, 14), 0);
    c.v[axis] = (land - side) / t;
    c.f.copy(p); c.f.sub(t3.copy(c.p).addScaledVector(c.v, t));
    this.square(c);
    this.aim = true;
  }
  untilt() {
    if (!this.tilted) return;
    this.aim = false;
    this.setDown(V(0, -1, 0));
    this.tilted = false; this.tiltKey = '';
    this.loosen();
    if (!this.over && !this.attract) this.goHome();
    this.emit('untilt');
  }
  setDown(d) {
    const u = V().copy(d).negate();
    for (const c of [this.player, ...this.cars]) {
      if (c === this.player || c.type === 'mag') {
        q1.setFromUnitVectors(c.u, u);
        c.f.applyQuaternion(q1); c.u.copy(u); this.square(c);
      }
    }
    this.down.copy(d); this.U.copy(u);
    this.player.ground = false;
    this.fallStart = this.player.p.clone();
  }
  loosen() {                      // everything without special tyres lets go of the road
    for (const c of this.cars) {
      if (c.type === 'mag' || c.state === 'wreck') continue;
      if (c.state !== 'loose') {
        if (c.state === 'lane') c.v.copy(c.f).multiplyScalar(c.parked ? 0 : c.speed);
        c.w.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(5);
      }
      c.state = 'loose'; c.t = 0; c.ground = false;
    }
  }
  square(c) {
    c.f.addScaledVector(c.u, -c.f.dot(c.u));
    if (c.f.lengthSq() < 1e-4) c.f.set(c.u.y, c.u.z, c.u.x).addScaledVector(c.u, -t1.set(c.u.y, c.u.z, c.u.x).dot(c.u));
    c.f.normalize();
  }
  orient(c, k) {                  // ease the drawn rotation towards the driven one
    t1.crossVectors(c.u, c.f);
    m1.makeBasis(t1, c.u, c.f);
    c.q.slerp(q1.setFromRotationMatrix(m1), k);
  }

  // ---------- frame ----------
  step(dt, input) {
    this.time += dt;
    const p = this.player;
    if (this.attract) { this.stepCars(dt); return; }
    if (this.over) { this.stepCars(dt); this.spin(p, dt); return; }
    this.runT += dt;

    if (this.tilted) {
      this.energy -= dt * (100 / 5) * (1 - 0.11 * this.up.coil);
      if (this.returnT > 0 && (this.returnT -= dt) <= 0) this.untilt();          // got the vault: straight back down
      else if (this.energy <= 0) { this.energy = 0; this.untilt(); }
    } else this.energy = Math.min(100, this.energy + 13 * dt);

    if (this.want > 0 && !this.tilted && !this.home) { this.want -= dt; const h = this.hint(); if (h) this.tilt(h); }
    if (this.home) this.stepHome(dt);
    else { const inp = this.assist(input); for (let i = 0; i < 2; i++) this.drive(p, dt / 2, inp, this.topSpeed, true); }
    this.orient(p, 1 - Math.exp(-11 * dt));
    this.stepCars(dt);
    this.touch(dt);
    this.goals();

    if (this.heat > 0 && this.heat < 5) this.heat = Math.min(5.5, this.heat + dt * 0.011);
    if (this.chain && (this.chainT -= dt) <= 0) this.chain = 0;

    const near = this.cars.some((c) => c.state === 'drive' && c.type !== 'traffic' && c.p.distanceToSquared(p.p) < 64);
    if (near && p.v.length() < 4) {
      this.bust += dt;
      if (this.bust > 3.6) this.end('busted');
    } else this.bust = Math.max(0, this.bust - dt * 2);
  }

  end(why) {
    if (this.over) return;
    this.over = why;
    this.lost = this.bag;
    this.stats.bestBag = Math.max(this.stats.bestBag, this.bag);
    if (why === 'wrecked') { this.player.w.set(3, 2, 4); this.player.v.addScaledVector(this.U, 14); }
    if (this.tilted) this.untilt();
    this.emit('over', { why });
  }

  hurt(n) {
    if (this.over || n <= 0) return;
    this.hull -= n;
    this.emit('hurt', { n });
    if (this.hull <= 0) { this.hull = 0; this.end('wrecked'); }
  }

  style(label, cash, energy = 0) {
    this.chain = Math.min(10, this.chain + 1); this.chainT = 5;
    const got = cash * this.chain;
    this.bag += got;
    if (!this.tilted) this.energy = Math.min(100, this.energy + energy);   // a tilt always runs out on time
    this.emit('style', { label, cash: got, chain: this.chain });
  }

  // ---------- driving, shared by the player and the police ----------
  drive(c, dt, inp, top, isPlayer) {
    const U = c.u;
    const r = t1.crossVectors(c.f, U).clone();
    const vu = c.v.dot(U);
    let s = c.v.dot(c.f), lat = c.v.dot(r);
    if (c.ground) {
      const k = clamp(Math.abs(s) / 9, 0, 1) * (s < -0.5 ? -1 : 1);
      const yaw = -inp.steer * k * (inp.drift ? 3.1 : isPlayer ? 3.5 : 2.35) / (1 + Math.max(0, s) / (isPlayer ? 48 : 110));
      c.f.applyAxisAngle(U, yaw * dt); this.square(c);
      r.crossVectors(c.f, U);
      s = c.v.dot(c.f); lat = c.v.dot(r);
      const held = isPlayer && inp.cap !== undefined && s > inp.cap;
      if (held) s = Math.max(inp.cap, s - 75 * dt);                       // the stick asks for less speed: give it at once
      else if (isPlayer && !inp.drift && s > 20) s -= Math.abs(inp.steer) * (s - 20) * 0.9 * dt;   // hard steering scrubs speed
      if (inp.gas > 0 && !held) s += inp.gas * 36 * Math.max(0, 1 - s / top) * dt + (s < 14 ? 14 * dt : 0);
      if (inp.gas < 0) s = Math.max(-14, s - (s > 0 ? 58 : 22) * dt);
      if (!inp.gas) s *= Math.exp(-0.5 * dt);
      if (s > top) s -= (s - top) * 0.7 * dt;        // speed from a dive bleeds off slowly
      lat *= Math.exp(-(inp.drift ? 1.7 : isPlayer ? 14 : 8.5) * dt);
      if (isPlayer) {
        const sliding = inp.drift && Math.abs(lat) > 6;
        if (sliding) { c.driftT = (c.driftT || 0) + dt; if (!this.tilted) this.energy = Math.min(100, this.energy + 12 * dt); }
        else if (c.driftT) {
          if (c.driftT > 0.45 && !inp.drift) { s += Math.min(14, 7 + c.driftT * 6); this.emit('boost'); this.style('Drift', 40, 0); }
          if (!inp.drift) c.driftT = 0;
        }
        c.sliding = sliding;
      }
      c.v.set(0, 0, 0).addScaledVector(c.f, s).addScaledVector(r, lat).addScaledVector(U, vu);
    } else {
      const a = this.tilted ? 46 : 20;
      c.v.addScaledVector(r, inp.steer * a * dt);
      // in a dive ahead, gas means fall faster: you come out at street level with all that speed
      if (isPlayer && this.tiltKey === 'f') c.v.addScaledVector(U, -Math.max(0, inp.gas) * 24 * dt).addScaledVector(c.f, Math.min(0, inp.gas) * a * dt);
      else c.v.addScaledVector(c.f, inp.gas * a * 0.8 * dt);
      if (!this.tilted) { c.f.applyAxisAngle(U, -inp.steer * 1.6 * dt); this.square(c); }
      else { const l = c.v.dot(r); c.v.addScaledVector(r, -l * 1.2 * dt); }
      c.sliding = false;
    }
    c.v.addScaledVector(U, -(this.tilted ? G_TILT : G_NORMAL) * dt);
    const fall = -c.v.dot(U);
    if (fall > TERMINAL) c.v.addScaledVector(U, fall - TERMINAL);
    c.p.addScaledVector(c.v, dt);

    let landed = false;
    collide(c.p, R, (n) => {
      const vn = c.v.dot(n);
      if (n.dot(U) > 0.6) {
        landed = true;
        if (vn < 0) {
          c.v.addScaledVector(n, -vn);
          if (isPlayer && !c.ground) this.land(-vn);
        }
      } else if (vn < 0) {
        c.v.addScaledVector(n, -vn * 1.15);
        if (isPlayer && -vn > 9) {
          this.emit('scrape', { n: -vn });
          if (-vn > 20) this.hurt((-vn - 18) * 0.45);
        }
        // turn the nose along the wall, so a clipped corner is not a dead stop
        const fn = c.f.dot(n);
        if (fn < 0 && fn > -0.93 && c.ground) { c.f.addScaledVector(n, -fn * Math.min(1, 14 * dt)); this.square(c); }
      }
    });
    if (landed) c.air = 0; else c.air += dt;
    const was = c.ground;
    c.ground = c.air < 0.08;
    if (isPlayer && this.aim && c.ground) {          // touched down on the vault's wall: point at it
      this.aim = false;
      const sp = t2.copy(c.v).addScaledVector(U, -c.v.dot(U)).length();
      c.f.copy(this.vault.p).sub(c.p); this.square(c);
      c.v.copy(c.f).multiplyScalar(sp);
    }
    if (isPlayer && was && !c.ground) this.fallStart = c.p.clone();
  }

  land(impact) {
    const p = this.player;
    const d = this.fallStart ? Math.abs(t2.copy(p.p).sub(this.fallStart).dot(this.U)) : 0;
    this.stats.fall = Math.max(this.stats.fall, d);
    this.fallStart = p.p.clone();
    if (impact < 12) return;
    this.emit('land', { impact });
    if (impact < 29) return;
    const rad = 8 + impact * 0.13;                   // meteor landing
    let n = 0;
    for (const c of this.cars) {
      const d2 = c.p.distanceTo(p.p);
      if (d2 > rad || c.state === 'wreck') continue;
      c.v.copy(c.p).sub(p.p).normalize().multiplyScalar(26).addScaledVector(this.U, 14);
      c.w.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(14);
      if (c.type === 'traffic') { c.state = 'loose'; c.t = 0; }
      else { this.wreck(c, true); n++; }
    }
    this.emit('slam', { impact, rad });
    if (n) this.style(n > 1 ? `Meteor x${n}` : 'Meteor', 400 * n, 12 * n);
  }

  // ---------- everyone else ----------
  placeTraffic(c, min = 130) {
    const p = this.player.p;
    for (let tries = 0; tries < 12; tries++) {
      const alongZ = Math.random() < 0.5, dir = Math.random() < 0.5 ? 1 : -1;
      const line = street((alongZ ? p.x : p.z) + (Math.random() - 0.5) * 420);
      const s = (alongZ ? p.z : p.x) + (Math.random() - 0.5) * 460;
      const off = c.parked ? 7.4 : 3.6;
      // drive on the right
      c.f.set(alongZ ? 0 : dir, 0, alongZ ? dir : 0);
      const right = t3.crossVectors(c.f, Y);
      c.p.set(alongZ ? line : s, R, alongZ ? s : line).addScaledVector(right, off);
      if (c.parked && Math.abs(s - street(s)) < 15) continue;
      if (c.p.distanceTo(p) > min) break;
    }
    c.u.set(0, 1, 0); c.v.set(0, 0, 0); c.w.set(0, 0, 0);
    c.speed = c.parked ? 0 : 10 + Math.random() * 5;
    c.state = 'lane'; c.t = 0; c.near = 99; c.hitT = 9; c.smoke = 0;
    this.orient(c, 1);
    if (this.tilted) { c.state = 'loose'; }
  }

  wreck(c, quiet) {
    if (c.state === 'wreck') return;
    c.state = 'wreck'; c.t = 0;
    this.emit('explode', { p: c.p, cop: c.type !== 'traffic' });
    if (c.type !== 'traffic' && !this.attract && !this.over) {
      this.stats.dropped++;
      this.heat = Math.min(5.5, Math.max(this.heat, 1) + 0.05);
      if (!quiet) this.style(c.byRam ? 'Takedown' : 'Dropped', 200, 7);
    }
  }

  spawnCop(type) {
    const p = this.player;
    const c = body(type);
    const f = snap(p.f.lengthSq() && Math.abs(p.f.y) < 0.7 ? p.f : t2.copy(p.v).setY(0), V());
    const back = Math.random() < 0.65 ? -1 : 1;
    const gap = 75 + Math.random() * 45;
    if (Math.abs(f.x) > 0.5) c.p.set(p.p.x + f.x * back * gap, R, street(p.p.z) + (Math.random() - 0.5) * 8);
    else c.p.set(street(p.p.x) + (Math.random() - 0.5) * 8, R, p.p.z + f.z * back * gap);
    c.f.copy(f).multiplyScalar(-back);
    c.u.set(0, 1, 0);
    c.v.copy(c.f).multiplyScalar(26);
    this.orient(c, 1);
    if (this.tilted) {
      if (type === 'mag') { q1.setFromUnitVectors(c.u, this.U); c.f.applyQuaternion(q1); c.u.copy(this.U); this.square(c); }
      else c.state = 'loose';
    }
    this.cars.push(c);
  }

  // the next crossing in the direction a car is already facing
  ahead(v, f) { return (f > 0 ? Math.floor(v / PITCH + 0.2) + 1 : Math.ceil(v / PITCH - 0.2) - 1) * PITCH; }

  brain(c) {
    const p = this.player.p, me = c.p;
    const inp = { steer: 0, gas: 1, drift: false };
    const to = t2.copy(p).addScaledVector(this.player.v, 0.25).sub(me);
    const dist = to.length();
    if (!this.tilted && dist > 20) {                 // follow the streets
      const sx = street(me.x), sz = street(me.z), onX = Math.abs(me.x - sx) < HALF_ROAD, onZ = Math.abs(me.z - sz) < HALF_ROAD;
      const px = street(p.x), pz = street(p.z);
      const sameX = onX && px === sx && Math.abs(p.x - px) < 14, sameZ = onZ && pz === sz && Math.abs(p.z - pz) < 14;
      if (!sameX && !sameZ) {
        let goX;
        if (onX && onZ) goX = Math.abs(px - me.x) > Math.abs(pz - me.z);
        else if (onX) goX = false;
        else if (onZ) goX = true;
        else goX = null;
        if (goX === null) to.set(sx - me.x, 0, sz - me.z);
        else if (goX) to.set((px === sx ? this.ahead(me.x, c.f.x) : px) - me.x, 0, sz - me.z);
        else to.set(sx - me.x, 0, (pz === sz ? this.ahead(me.z, c.f.z) : pz) - me.z);
      }
    }
    to.addScaledVector(c.u, -to.dot(c.u));
    const r = t3.crossVectors(c.f, c.u);
    const a = Math.atan2(to.dot(r), to.dot(c.f));
    inp.steer = clamp(a * 2.2, -1, 1);
    if (Math.abs(a) > 0.9 && c.v.length() > 17) inp.gas = -1;
    if (c.v.length() < 2.5) c.stuck += 1 / 60; else c.stuck = Math.max(0, c.stuck - 1 / 60);
    if (c.stuck > 1) { inp.gas = -1; inp.steer *= -1; if (c.stuck > 2) c.stuck = 0; }
    return { inp, dist };
  }

  spin(c, dt) {                   // a car nobody is steering
    const g = this.tilted ? G_TILT : G_NORMAL;
    c.v.addScaledVector(this.down, g * dt);
    const fall = c.v.dot(this.down);
    if (fall > TERMINAL) c.v.addScaledVector(this.down, TERMINAL - fall);
    c.p.addScaledVector(c.v, dt);
    let hit = 0, floor = false;
    collide(c.p, R, (n) => {
      const vn = c.v.dot(n);
      if (n.dot(this.down) < -0.6) floor = true;
      if (vn < 0) { hit = Math.max(hit, -vn); c.v.addScaledVector(n, -vn * 1.28); }
    });
    if (floor) { c.v.multiplyScalar(Math.exp(-1.8 * dt)); c.w.multiplyScalar(Math.exp(-3 * dt)); }
    const a = c.w.length();
    if (a > 0.01) { q1.setFromAxisAngle(t1.copy(c.w).divideScalar(a), a * dt); c.q.premultiply(q1); }
    c.ground = floor;
    return hit;
  }

  stepCars(dt) {
    const p = this.player;
    for (const c of this.cars) {
      // keep everyone on the copy of the city nearest the player
      c.p.x = p.p.x + wrap(c.p.x - p.p.x);
      c.p.z = p.p.z + wrap(c.p.z - p.p.z);
      c.t += dt; c.hitT += dt;
      if (c.state === 'lane') {
        if (!c.parked) {
          let v = c.speed;
          for (const o of this.cars) {
            if (o === c || o.state === 'drive') continue;
            t1.copy(o.p).sub(c.p);
            const d = t1.dot(c.f);
            if (d > 0 && d < 10 && Math.abs(t1.x * c.f.z - t1.z * c.f.x) < 2.2 && (o.state !== 'lane' || o.f.dot(c.f) > 0.5)) v = 0;
          }
          c.v.lerp(t1.copy(c.f).multiplyScalar(v), 1 - Math.exp(-4 * dt));
          c.p.addScaledVector(c.v, dt);
        }
      } else if (c.state === 'drive') {
        if (this.over) { c.v.multiplyScalar(Math.exp(-1.5 * dt)); this.drive(c, dt, { steer: 0, gas: 0 }, 10); }
        else {
          const { inp, dist } = this.brain(c);
          const top = (this.topSpeed * (0.86 + 0.035 * this.stars)) * (dist > 70 ? 1.35 : dist > 32 ? 1.2 : 1);
          this.drive(c, dt, inp, top);
        }
        this.orient(c, 1 - Math.exp(-10 * dt));
      } else {
        const hit = this.spin(c, dt);
        if (c.state === 'loose') {
          if (hit > (c.type === 'traffic' ? 30 : 25)) this.wreck(c);
          else if (c.ground && !this.tilted) {
            c.u.set(0, 1, 0);
            t1.set(0, 0, 1).applyQuaternion(c.q).setY(0);
            if (t1.lengthSq() > 0.01) c.f.copy(t1).normalize();
            this.orient(c, 1 - Math.exp(-5 * dt));
            if (c.type !== 'traffic' && c.t > 1.1 && c.v.length() < 9) c.state = 'drive';
          }
        }
      }
      const d = c.p.distanceTo(p.p);
      if (c.type === 'traffic') {
        if ((c.state === 'wreck' && c.t > 5 && d > 45) || (c.state === 'loose' && c.ground && !this.tilted && c.t > 6 && d > 70)) this.placeTraffic(c);
      } else if ((c.state === 'wreck' && c.t > 5) || d > 190) c.live = false;
    }
    if (this.cars.some((c) => !c.live)) this.cars = this.cars.filter((c) => c.live);

    // keep the right number of police on the street
    if (!this.over && !this.attract && this.heat >= 1) {
      this.copT -= dt;
      if (this.copT <= 0) {
        const mags = this.cars.filter((c) => c.type === 'mag' && c.state !== 'wreck').length;
        const cops = this.cars.filter((c) => c.type === 'cop' && c.state !== 'wreck').length;
        if (mags < MAGS[this.stars]) this.spawnCop('mag');
        else if (cops + mags < COPS[this.stars]) this.spawnCop('cop');
        this.copT = 1.5 - this.stars * 0.2;
      }
    }

    // cars hitting cars
    const cs = this.cars;
    for (let i = 0; i < cs.length; i++) {
      const a = cs[i];
      if (a.state === 'lane') continue;
      for (let j = 0; j < cs.length; j++) {
        const b = cs[j];
        if (i === j || (b.state !== 'lane' && j < i)) continue;
        this.bump(a, b, 1, 1);
      }
    }
  }

  bump(a, b, ma, mb) {
    const n = t1.copy(b.p).sub(a.p), d = n.length();
    if (d > 2.7 || d < 1e-4) return 0;
    n.divideScalar(d);
    const over = 2.7 - d, tot = ma + mb;
    a.p.addScaledVector(n, -over * mb / tot); b.p.addScaledVector(n, over * ma / tot);
    const va = a.v.dot(n), vb = b.v.dot(n), rel = va - vb;
    if (rel <= 0) return 0;
    const j = rel * 1.35 / tot;
    a.v.addScaledVector(n, -j * mb); b.v.addScaledVector(n, j * ma);
    for (const c of [a, b]) {
      if (c.type === 'traffic' && c.state === 'lane') { c.state = 'loose'; c.t = 0; }
      if (c.state === 'loose' && rel > 6) { c.w.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(rel * 0.45); c.v.y += rel * 0.12; }
    }
    return rel;
  }

  touch() {
    const p = this.player, sp = p.v.length();
    for (const c of this.cars) {
      const d = c.p.distanceTo(p.p);
      if (d > 9) { if (c.near < 4.4 && c.hitT > 1.2 && c.state === 'lane' && !c.parked) { this.style('Near miss', 60, 8); } c.near = 99; continue; }
      if (c.state === 'lane' && sp > 26) c.near = Math.min(c.near, d);
      if (d > 2.7) continue;
      const n = t2.copy(c.p).sub(p.p).normalize();
      const mine = p.v.dot(n), theirs = -c.v.dot(n);
      const rel = this.bump(p, c, 1.6, 1);
      const fresh = c.hitT > 0.5;
      c.hitT = 0;
      if (rel < 5 || !fresh) continue;
      this.emit('crash', { n: rel });
      if (c.type !== 'traffic') {
        if (mine > 25 && mine > theirs * 1.4 && c.state !== 'wreck') { c.byRam = true; c.v.addScaledVector(this.U, 9); this.wreck(c); }
        else if (theirs > mine * 0.6) this.hurt(clamp(rel * 0.42, 3, 13) * (c.type === 'mag' ? 1.3 : 1));
      } else if (rel > 24) this.hurt((rel - 20) * 0.28);
    }
  }

  // ---------- money ----------
  pickVault(first) {
    const p = this.player.p;
    let best = null, score = 1e9;
    for (const fc of faces) {
      const dx = wrap(fc.x - p.x), dz = wrap(fc.z - p.z), d = Math.hypot(dx, dz);
      let s;
      if (first) s = Math.abs(dz + 122) + Math.abs(dx - 7) * 6 + (fc.n[0] === -1 ? 0 : 500);   // up ahead on the right
      else s = Math.abs(d - 125) + Math.random() * 90 + (this.vault && d < 60 ? 300 : 0);
      if (s < score) { score = s; best = fc; }
    }
    const top = Math.min(best.b.y1 - 6, 75);
    const y = first ? 24 : 16 + Math.random() * (top - 16);
    this.vault = { p: V(best.x + best.n[0] * 1.6, y, best.z + best.n[2] * 1.6), n: V(...best.n), b: best.b, first: !!first, value: Math.round((1000 + y * 25) / 50) * 50 };
  }
  pickDrop() {
    const p = this.player.p, a = Math.random() * 6.28, d = this.stats.banks ? 110 + Math.random() * 50 : 75;
    this.drop = { p: V(street(p.x + Math.cos(a) * d), 0, street(p.z + Math.sin(a) * d)) };
  }
  near(o) {
    const p = this.player.p;
    o.x = p.x + wrap(o.x - p.x); o.z = p.z + wrap(o.z - p.z);
    return o.distanceTo(p);
  }
  goals() {
    if (this.near(this.vault.p) < 7 && !this.locked) {
      const v = Math.round(this.vault.value * (1 + 0.25 * this.stars));
      this.bag += v; this.bags++; this.stats.vaults++;
      this.heat = Math.min(5.5, this.heat + (this.heat < 1 ? 1.05 : 0.7));
      if (this.tilted) this.returnT = 0.35; else this.energy = Math.min(100, this.energy + 35);
      this.emit('vault', { value: v, p: this.vault.p.clone() });
      this.pickVault();
      if (!this.drop) this.pickDrop();
    }
    if (this.drop && this.near(this.drop.p) < 12) {
      const total = Math.round(this.bag * this.mult);
      this.banked += total;
      this.stats.bestBag = Math.max(this.stats.bestBag, total);
      this.emit('bank', { total, mult: this.mult, p: this.drop.p.clone() });
      this.bag = 0; this.bags = 0; this.stats.banks++;
      this.hull = Math.min(this.maxHull, this.hull + 30);
      this.energy = 100;
      this.heat = Math.max(1, this.heat - 1.1);
      this.drop = null;
    }
  }

  // Where to go now, and the way there along the streets: [{x, z}, ...]
  get target() { return this.drop && (this.locked || this.bags > 0) ? 'hideout' : 'vault'; }
  route() {
    const p = this.player.p, f = this.player.f, home = this.target === 'hideout';
    const g = home ? this.drop.p : t1.copy(this.vault.p).addScaledVector(this.vault.n, 9.4);
    const ends = (x, z) => {                          // the crossings either side of a spot on a street
      const sx = street(x), sz = street(z), lo = Math.floor, hi = Math.ceil;
      if (Math.abs(x - sx) <= Math.abs(z - sz)) return [[sx, lo(z / PITCH) * PITCH], [sx, hi(z / PITCH) * PITCH]];
      return [[lo(x / PITCH) * PITCH, sz], [hi(x / PITCH) * PITCH, sz]];
    };
    const a = ends(p.x, p.z), b = ends(g.x, g.z), goal = { x: g.x, z: g.z };
    for (const i of [0, 1]) if (a[0][i] === a[1][i] && a[0][i] === b[0][i] && b[0][i] === b[1][i] && Math.abs((i ? p.x - g.x : p.z - g.z)) < PITCH) return [i ? { x: p.x, z: a[0][1] } : { x: a[0][0], z: p.z }, goal];
    let best = 1e9, way = null;
    for (const s of a) for (const e of b) {
      const back = (s[0] - p.x) * f.x + (s[1] - p.z) * f.z < -4 ? 30 : 0;
      const d = Math.hypot(s[0] - p.x, s[1] - p.z) + Math.abs(s[0] - e[0]) + Math.abs(s[1] - e[1]) + Math.hypot(e[0] - g.x, e[1] - g.z) + back;
      if (d < best) { best = d; way = [s, e]; }
    }
    const [s, e] = way, alongX = Math.abs(a[0][0] - a[1][0]) > 1;
    const start = alongX ? { x: p.x, z: s[1] } : { x: s[0], z: p.z };
    const out = [start, { x: s[0], z: s[1] }, alongX ? { x: e[0], z: s[1] } : { x: s[0], z: e[1] }, { x: e[0], z: e[1] }, goal];
    for (let i = 1; i < out.length - 1; i++) {        // never go past a point and straight back
      const [u, v, w] = [out[i - 1], out[i], out[i + 1]], ax = v.x - u.x, az = v.z - u.z, bx = w.x - v.x, bz = w.z - v.z;
      if (Math.abs(ax * bz - az * bx) < 1 && ax * bx + az * bz <= 0) { out.splice(i, 1); i = 0; }
    }
    return out;
  }

  // Which tilt key turns the vault's wall into the floor, seen from here?
  hint() {
    if (this.tilted || !this.vault || this.locked) return '';
    const p = this.player, d = t1.copy(this.vault.p).sub(p.p), out = d.dot(this.vault.n);
    if (out > -1 || out < -34) return '';            // not in front of that wall
    const side = Math.abs(this.vault.n.x) ? d.z : d.x;
    const ax = this.vault.n.x ? 'z' : 'x', half = (this.vault.b[ax + '1'] - this.vault.b[ax + '0']) / 2;
    if (Math.abs(side) > half + 25) return '';
    for (const k of ['l', 'r', 'f', 'b']) if (this.axis(k).dot(this.vault.n) < -0.9) return k;
    return '';
  }
  shadowAt(p) { return raycast(p, this.down, 140); }
}
