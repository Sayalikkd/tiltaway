// The city is a fixed, seeded layout that repeats forever in x and z.
// Everything solid is an axis-aligned box, which is what makes it possible
// to drive on any face of it once gravity points somewhere new.
import { Vector3 } from '../vendor/three.module.min.js';

export const PITCH = 60;          // distance between street centres
export const N = 8;               // blocks per side before the city repeats
export const L = PITCH * N;       // size of one repeat
export const HALF_ROAD = 9;       // street centre to block edge

export function rng(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const mod = (a, n) => ((a % n) + n) % n;
// shortest signed distance on the repeating city
export const wrap = (d) => mod(d + L / 2, L) - L / 2;
export const street = (v) => Math.round(v / PITCH) * PITCH;

export const boxes = [];
export const trees = [];
export const faces = [];          // facades next to a street: places a vault can hang
const cells = Array.from({ length: N * N }, () => []);

function add(x0, x1, y0, y1, z0, z1, kind) {
  const b = { x0, x1, y0, y1, z0, z1, kind, stamp: 0 };
  boxes.push(b);
  for (let i = Math.floor(x0 / PITCH); i <= Math.floor((x1 - 0.001) / PITCH); i++)
    for (let k = Math.floor(z0 / PITCH); k <= Math.floor((z1 - 0.001) / PITCH); k++)
      cells[mod(i, N) * N + mod(k, N)].push(b);
  return b;
}

(function build() {
  const r = rng(4242);
  for (let i = 0; i < N; i++) for (let k = 0; k < N; k++) {
    const x = i * PITCH + 11, z = k * PITCH + 11, w = 38;
    // taller towards the middle of each repeat, so there is a skyline
    const c = 1 - Math.min(1, Math.hypot(i + 0.5 - N / 2, k + 0.5 - N / 2) / (N * 0.6));
    const h = () => 18 + c * 52 + r() * (22 + c * 34);
    const t = r();
    if (t < 0.12) {                                   // plaza
      add(x + 14, x + 24, 0, 9 + r() * 8, z + 14, z + 24, 'stone');
      for (let a = 0; a < 8; a++) {
        const e = [4, 14, 24, 34][a % 4];
        trees.push([x + e, z + (a < 4 ? 4 : 34)]);
      }
    } else if (t < 0.38) add(x, x + w, 0, h(), z, z + w, 'tower');
    else if (t < 0.60) {                              // podium and tower
      const p = 10 + r() * 8;
      add(x, x + w, 0, p, z, z + w, 'tower');
      add(x + 7, x + 31, p, p + h(), z + 7, z + 31, 'tower');
    } else if (t < 0.80) {                            // two slabs, alley between
      if (r() < 0.5) { add(x, x + 14, 0, h(), z, z + w, 'tower'); add(x + 24, x + w, 0, h(), z, z + w, 'tower'); }
      else { add(x, x + w, 0, h(), z, z + 14, 'tower'); add(x, x + w, 0, h(), z + 24, z + w, 'tower'); }
    } else for (const a of [0, 23]) for (const b of [0, 23]) add(x + a, x + a + 15, 0, h(), z + b, z + b + 15, 'tower');
  }
  // sky bridges: the only thing that can catch you when you fall down an avenue
  const solid = (x, y, z) => boxes.some((b) => x > b.x0 && x < b.x1 && y > b.y0 && y < b.y1 && z > b.z0 && z < b.z1);
  const bridges = [];
  for (let i = 1; i < N; i++) for (let k = 0; k < N; k++) {
    const s = i * PITCH, m = k * PITCH + 18, y = 20 + Math.floor(r() * 3) * 5;
    if (r() < 0.34 && solid(s - 12, y + 5, m) && solid(s + 12, y + 5, m)) bridges.push([s - 11, s + 11, y, y + 5, m - 3.5, m + 3.5]);
    else if (r() < 0.34 && solid(m, y + 5, s - 12) && solid(m, y + 5, s + 12)) bridges.push([m - 3.5, m + 3.5, y, y + 5, s - 11, s + 11]);
  }
  for (const b of bridges) add(...b, 'bridge');

  for (const b of boxes) {
    if (b.kind !== 'tower' || b.y0 > 0 || b.y1 < 30) continue;
    const mx = (b.x0 + b.x1) / 2, mz = (b.z0 + b.z1) / 2;
    const near = (v) => Math.abs(v - street(v)) < 12;
    if (near(b.x0)) faces.push({ b, n: [-1, 0, 0], x: b.x0, z: mz });
    if (near(b.x1)) faces.push({ b, n: [1, 0, 0], x: b.x1, z: mz });
    if (near(b.z0)) faces.push({ b, n: [0, 0, -1], x: mx, z: b.z0 });
    if (near(b.z1)) faces.push({ b, n: [0, 0, 1], x: mx, z: b.z1 });
  }
})();

const _n = new Vector3();

// Push a sphere out of the ground and any building. hit(normal) fires per contact.
export function collide(p, r, hit) {
  if (p.y < r) { p.y = r; hit(_n.set(0, 1, 0), null); }
  const i0 = Math.floor((p.x - r) / PITCH), i1 = Math.floor((p.x + r) / PITCH);
  const k0 = Math.floor((p.z - r) / PITCH), k1 = Math.floor((p.z + r) / PITCH);
  for (let i = i0; i <= i1; i++) for (let k = k0; k <= k1; k++) {
    const ox = Math.floor(i / N) * L, oz = Math.floor(k / N) * L;
    for (const b of cells[mod(i, N) * N + mod(k, N)]) {
      const x0 = b.x0 + ox, x1 = b.x1 + ox, z0 = b.z0 + oz, z1 = b.z1 + oz;
      const cx = Math.min(Math.max(p.x, x0), x1), cy = Math.min(Math.max(p.y, b.y0), b.y1), cz = Math.min(Math.max(p.z, z0), z1);
      const dx = p.x - cx, dy = p.y - cy, dz = p.z - cz, d2 = dx * dx + dy * dy + dz * dz;
      if (d2 >= r * r) continue;
      if (d2 > 1e-8) {
        const d = Math.sqrt(d2);
        _n.set(dx / d, dy / d, dz / d);
        p.addScaledVector(_n, r - d);
      } else {                                       // centre got inside: leave by the nearest face
        const e = [p.x - x0, x1 - p.x, b.y0 > 0 ? p.y - b.y0 : 1e9, b.y1 - p.y, p.z - z0, z1 - p.z];
        let m = 0;
        for (let j = 1; j < 6; j++) if (e[j] < e[m]) m = j;
        _n.set(m === 0 ? -1 : m === 1 ? 1 : 0, m === 2 ? -1 : m === 3 ? 1 : 0, m === 4 ? -1 : m === 5 ? 1 : 0);
        p.addScaledVector(_n, e[m] + r);
      }
      hit(_n, b);
    }
  }
}

let stamp = 0;
// Distance along a unit direction to the first solid thing, or max.
export function raycast(o, d, max) {
  let best = max;
  if (d.y < -1e-6) best = Math.min(best, o.y / -d.y);
  stamp++;
  for (let s = 0; s <= max + 20; s += 20) {
    const t = Math.min(s, max);
    const i = Math.floor((o.x + d.x * t) / PITCH), k = Math.floor((o.z + d.z * t) / PITCH);
    const ox = Math.floor(i / N) * L, oz = Math.floor(k / N) * L;
    for (const b of cells[mod(i, N) * N + mod(k, N)]) {
      if (b.stamp === stamp && b.sx === ox && b.sz === oz) continue;
      b.stamp = stamp; b.sx = ox; b.sz = oz;
      let a = 0, z = best;
      const lo = [b.x0 + ox, b.y0, b.z0 + oz], hi = [b.x1 + ox, b.y1, b.z1 + oz], oo = [o.x, o.y, o.z], dd = [d.x, d.y, d.z];
      let ok = true;
      for (let j = 0; j < 3 && ok; j++) {
        if (Math.abs(dd[j]) < 1e-7) { if (oo[j] < lo[j] || oo[j] > hi[j]) ok = false; continue; }
        let t0 = (lo[j] - oo[j]) / dd[j], t1 = (hi[j] - oo[j]) / dd[j];
        if (t0 > t1) [t0, t1] = [t1, t0];
        a = Math.max(a, t0); z = Math.min(z, t1);
        if (a > z) ok = false;
      }
      if (ok && a < best) best = a;
    }
    if (s >= max) break;
  }
  return Math.max(0, best);
}
