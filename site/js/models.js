// Cars, trees and street lamps, shaped in code.
import * as T from '../vendor/three.module.min.js';

const C = (h) => new T.Color(h);
// surface: [roughness, metalness, takes the car's paint colour, glow]
const PAINT = [0.24, 0.45, 1, 0], GLASS = [0.04, 0.55, 0, 0], TRIM = [0.55, 0.1, 0, 0], RUBBER = [0.9, 0, 0, 0], ALLOY = [0.25, 0.9, 0, 0];
const glow = (g) => [0.3, 0, 0, g];

class Build {
  constructor() { this.p = []; this.n = []; this.c = []; this.s = []; }
  tri(v, n, col, surf) { for (let i = 0; i < 3; i++) { this.p.push(...v[i]); this.n.push(...n[i]); this.c.push(col.r, col.g, col.b); this.s.push(...surf); } }
  add(g0, color, surf, x = 0, y = 0, z = 0) {
    const g = g0.index ? g0.toNonIndexed() : g0, a = g.attributes.position, n = g.attributes.normal, c = C(color);
    for (let i = 0; i < a.count; i++) { this.p.push(a.getX(i) + x, a.getY(i) + y, a.getZ(i) + z); this.n.push(n.getX(i), n.getY(i), n.getZ(i)); this.c.push(c.r, c.g, c.b); this.s.push(...surf); }
    return this;
  }
  join(g, x, y, z) {                   // add a finished part, keeping its own colours
    const a = g.attributes; for (let i = 0; i < a.position.count; i++) this.p.push(a.position.getX(i) + x, a.position.getY(i) + y, a.position.getZ(i) + z);
    for (const v of a.normal.array) this.n.push(v); for (const v of a.color.array) this.c.push(v); for (const v of a.surf.array) this.s.push(v); return this;
  }
  // skin a row of cross-sections; pick(i, j) gives each panel its material
  loft(rows, pick) {
    const H = rows.length, W = rows[0].length, N = rows.map((r) => r.map(() => new T.Vector3()));
    const v = (i, j) => new T.Vector3(...rows[i][j]), a = new T.Vector3(), b = new T.Vector3();
    for (let i = 0; i < H - 1; i++) for (let j = 0; j < W - 1; j++) {
      a.subVectors(v(i + 1, j), v(i, j + 1)); b.subVectors(v(i + 1, j + 1), v(i, j)); const k = new T.Vector3().crossVectors(a, b);
      N[i][j].add(k); N[i + 1][j].add(k); N[i][j + 1].add(k); N[i + 1][j + 1].add(k);
    }
    for (const r of N) for (const x of r) x.normalize();
    for (let i = 0; i < H - 1; i++) for (let j = 0; j < W - 1; j++) {
      const [col, surf] = pick(i, j), q = [rows[i][j], rows[i + 1][j], rows[i + 1][j + 1], rows[i][j + 1]], m = [N[i][j], N[i + 1][j], N[i + 1][j + 1], N[i][j + 1]].map((x) => x.toArray());
      this.tri([q[0], q[1], q[2]], [m[0], m[1], m[2]], col, surf); this.tri([q[0], q[2], q[3]], [m[0], m[2], m[3]], col, surf);
    }
    for (const [i, flip] of [[0, 1], [H - 1, 0]]) {                                   // close the ends
      const r = rows[i], mid = [0, r.reduce((s, x) => s + x[1], 0) / W, r[0][2]], n = [0, 0, flip ? -1 : 1], [col, surf] = pick(Math.min(i, H - 2), W >> 1);
      for (let j = 0; j < W - 1; j++) this.tri(flip ? [mid, r[j], r[j + 1]] : [mid, r[j + 1], r[j]], [n, n, n], col, surf);
    }
    return this;
  }
  done() {
    const g = new T.BufferGeometry();
    for (const [k, d, n] of [['position', this.p, 3], ['normal', this.n, 3], ['color', this.c, 3], ['surf', this.s, 4]]) g.setAttribute(k, new T.Float32BufferAttribute(d, n));
    return g;
  }
}
const spline = (pts, n) => {           // smooth curve through rows of numbers
  const out = [], K = pts.length - 1;
  for (let k = 0; k <= n; k++) {
    const t = (k / n) * K, i = Math.min(K - 1, Math.floor(t)), f = t - i, P = (j) => pts[Math.max(0, Math.min(K, j))];
    out.push(pts[0].map((_, c) => { const a = P(i - 1)[c], b = P(i)[c], d = P(i + 1)[c], e = P(i + 2)[c]; return b + 0.5 * f * (d - a + f * (2 * a - 5 * b + 4 * d - e + f * (3 * (b - d) + e - a))); }));
  }
  return out;
};
const B = -1.2;                        // the road, relative to the middle of a car

export function wheelGeo(r = 0.37, w = 0.27, rim = '#b9bcc2', fine = 1) {
  const b = new Build(), pr = [[r * .6, -w / 2], [r * .93, -w / 2], [r, -w * .32], [r, w * .32], [r * .93, w / 2], [r * .6, w / 2]].map(([x, y]) => new T.Vector2(x, y));
  b.add(new T.LatheGeometry(pr, fine ? 28 : 14).rotateZ(Math.PI / 2), '#0b0b0d', RUBBER);
  b.add(new T.CylinderGeometry(r * .66, r * .66, w * .5, fine ? 22 : 12).rotateZ(Math.PI / 2), '#101114', TRIM);
  for (const s of [-1, 1]) {
    b.add(new T.TorusGeometry(r * .65, .022, fine ? 6 : 3, fine ? 24 : 12).rotateY(Math.PI / 2), rim, ALLOY, s * w * .47);
    b.add(new T.CylinderGeometry(.06, .06, .03, 10).rotateZ(Math.PI / 2), rim, ALLOY, s * w * .46);
    for (let i = 0; i < 5; i++) b.add(new T.BoxGeometry(.035, r * .6, .06).translate(0, r * .33, 0).rotateX((i / 5) * Math.PI * 2), rim, ALLOY, s * w * .42);
  }
  return b.done();
}

const SHAPES = {
  //        z, half width, sill, shoulder, centre line          z, half width at base and top, roof
  sedan: { body: [[-2.32, .7, .48, .84, .9], [-2.18, .86, .34, .95, 1.02], [-1.5, .93, .24, 1.0, 1.07], [-.5, .95, .2, .97, 1.04], [.6, .95, .2, .92, 1.0], [1.4, .93, .23, .86, .95], [2.0, .87, .28, .75, .83], [2.3, .7, .38, .6, .66]],
    top: [[-1.82, .72, .68, 1.06], [-1.15, .8, .6, 1.4], [-.5, .82, .62, 1.5], [.15, .82, .62, 1.48], [.6, .8, .62, 1.3], [1.12, .74, .7, .99]], axle: [-1.42, 1.42], r: .35, roof: [.2, .66] },
  suv: { body: [[-2.3, .78, .5, 1.02, 1.08], [-2.2, .9, .4, 1.12, 1.18], [-1.4, .98, .32, 1.15, 1.2], [-.3, 1, .3, 1.13, 1.18], [.8, .99, .3, 1.1, 1.18], [1.5, .97, .32, 1.06, 1.14], [2.1, .92, .36, .96, 1.04], [2.34, .78, .46, .8, .86]],
    top: [[-2.2, .84, .74, 1.2], [-2.0, .86, .7, 1.7], [-1.0, .88, .7, 1.82], [0, .88, .7, 1.8], [.5, .86, .7, 1.6], [1.1, .8, .74, 1.18]], axle: [-1.42, 1.45], r: .42, roof: [.13, .7] },
  hero: { body: [[-2.3, .82, .46, .86, .88], [-2.16, .96, .32, .98, .98], [-1.4, 1.04, .2, 1.02, 1.0], [-.5, .99, .15, .86, .92], [.5, .97, .14, .78, .86], [1.35, 1.01, .15, .84, .78], [2.0, .95, .17, .62, .58], [2.42, .76, .22, .42, .42]],
    top: [[-1.95, .6, .5, .99], [-1.2, .74, .5, 1.17], [-.5, .8, .54, 1.25], [0, .8, .55, 1.23], [.55, .76, .58, 1.06], [1.2, .68, .62, .82]], axle: [-1.42, 1.45], r: .37, roof: [.3, .58] },
};
export function carGeo(kind) {
  const police = kind === 'cop', mag = kind === 'mag', hero = kind === 'player', S = SHAPES[hero ? 'hero' : mag || kind === 'suv' ? 'suv' : 'sedan'], b = new Build(), NB = hero ? 40 : 18, NT = hero ? 22 : 14;
  const paint = C(hero ? '#a4d100' : mag ? '#0b0c10' : police ? '#0a0b0e' : '#ffffff'), white = C('#e9e9e6'), dark = C('#0b0c0f'), glass = C('#0d1216');
  const z0 = S.body[0][0], z1 = S.body[S.body.length - 1][0];
  const rows = spline(S.body, NB).map(([z, w, y0, y1, yc]) => {
    const side = [[0, y0 - .02], [w * .72, y0], [w * .95, y0 + .07], [w, y0 + (y1 - y0) * .42], [w * .985, y0 + (y1 - y0) * .72], [w * .93, y1 - .025], [w * .84, y1 + .015], [w * .5, yc - .008], [0, yc]];
    return [...side.map(([x, y]) => [-x, B + y, z]), ...side.slice(0, -1).reverse().map(([x, y]) => [x, B + y, z])];
  });
  b.loft(rows, (i, j) => {
    const k = j < 8 ? j : 15 - j, z = z0 + (z1 - z0) * ((i + .5) / NB);
    if (k < 2) return [dark, TRIM];
    if (police && z > -.95 && z < .95 && k < 6) return [white, PAINT];
    if (hero && k === 2) return [dark, TRIM];
    return [paint, mag ? [0.5, .3, 1, 0] : PAINT];
  });
  const top = spline(S.top, NT).map(([z, wb, wt, y]) => {
    const base = Math.min(y - .02, S.body.reduce((m, r, i) => (i && z <= r[0] && z >= S.body[i - 1][0] ? S.body[i - 1][4] + (r[4] - S.body[i - 1][4]) * (z - S.body[i - 1][0]) / (r[0] - S.body[i - 1][0]) : m), 1) - .06);
    const side = [[wb, base], [wb * .97, base + .04], [wt + (wb - wt) * .22, y - .08], [wt, y - .03], [wt * .9, y], [wt * .45, y + .02], [0, y + .025]];
    return [...side.map(([x, v]) => [-x, B + v, z]), ...side.slice(0, -1).reverse().map(([x, v]) => [x, B + v, z])];
  });
  const roofC = police ? white : paint;
  b.loft(top, (i, j) => {
    const k = j < 6 ? j : 11 - j, t = (i + .5) / NT, isRoof = t > S.roof[0] && t < S.roof[1];
    if (k === 2 || k === 0) return [hero ? dark : roofC, hero ? GLASS : PAINT];
    if (k >= 3) return isRoof ? [roofC, PAINT] : [glass, GLASS];
    return !hero && (i === (NT * .45 | 0) || (kind === 'suv' || mag) && i === (NT * .2 | 0)) ? [dark, TRIM] : [glass, GLASS];
  });
  const box = (w, h, d) => new T.BoxGeometry(w, h, d), front = z1, rear = z0, w0 = S.body[2][1];
  for (const x of [-1, 1]) for (const z of S.axle) {
    b.add(new T.CylinderGeometry(S.r + .075, S.r + .075, .22, hero ? 28 : 16).rotateZ(Math.PI / 2), '#050506', RUBBER, x * (w0 - .1), B + S.r, z);
    if (!hero) b.join(wheelGeo(S.r, .25, mag ? '#26282c' : '#a9acb2', 0), x * (w0 - .09), B + S.r, z);
  }
  const yl = hero ? .5 : mag || kind === 'suv' ? .84 : .66, yr = hero ? .78 : mag || kind === 'suv' ? .95 : .8, wl = S.body.at(-1)[1], wr = S.body[0][1];
  for (const x of [-1, 1]) {
    b.add(box(hero ? .36 : .34, hero ? .045 : .12, .3).rotateY(-x * .42), '#fff3d8', glow(5), x * (wl - .02), B + yl, front - (hero ? .16 : .1));
    b.add(box(hero ? .62 : .36, hero ? .05 : .13, .1), '#ff1508', glow(hero ? 4 : 2), x * (wr - (hero ? .34 : .16)), B + yr, rear - .015);
    b.add(box(.2, .12, .14), '#' + (police || mag ? paint : hero ? dark : white).getHexString(), police || mag || hero ? TRIM : PAINT, x * (S.body[4][1] + .06), B + S.body[4][4] + .06, S.top[4][0] + .08);
  }
  b.add(box(wl * 1.2, hero ? .1 : .2, .08), '#08090b', TRIM, 0, B + (hero ? .31 : yl - .16), front - .03);
  b.add(box(.52, .12, .03), '#d8d6cc', TRIM, 0, B + (hero ? .52 : .6), rear - (hero ? .03 : .06));
  b.add(box(1.5, .14, .12), '#0c0d10', TRIM, 0, B + .34, rear + .02);
  if (hero) {
    b.add(box(1.9, .035, .34), '#0b0c0f', [.3, .3, 0, 0], 0, B + 1.22, -2.08); for (const x of [-.62, .62]) b.add(box(.04, .24, .2), '#0b0c0f', TRIM, x, B + 1.1, -2.05);
    for (const x of [-.22, .22]) b.add(new T.CylinderGeometry(.065, .065, .12, 14).rotateX(Math.PI / 2), '#888c92', ALLOY, x, B + .38, rear - .06);
    for (let i = 0; i < 4; i++) b.add(box(.82, .02, .09), '#0b0c0f', TRIM, 0, B + 1.14 - i * .045, -1.36 - i * .16);
    b.add(box(.12, .03, 1.1), '#0b0c0f', TRIM, 0, B + .2, 2.3);
  }
  if (police) b.add(box(1.12, .09, .3), '#15171b', TRIM, 0, B + 1.55, -.3);
  if (mag) { b.add(box(1.2, .09, .3), '#15171b', TRIM, 0, B + 1.87, -.3); b.add(box(1.7, .42, .12), '#1a1c20', ALLOY, 0, B + .62, front + .12); b.add(box(.1, .6, .1), '#1a1c20', ALLOY, -.5, B + .74, front + .2); b.add(box(.1, .6, .1), '#1a1c20', ALLOY, .5, B + .74, front + .2);
    for (const x of [-1, 1]) b.add(box(.04, .05, 2.4), '#ff2412', glow(4), x * 1.0, B + .42, 0); }
  return b.done();
}
// lettering on police cars
export function decals(top) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 128; const x = c.getContext('2d');
  x.font = '900 104px "Arial Black", Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = '#0a1a4a'; x.fillText('POLICE', 256, 70, 490);
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4;
  const a = new T.PlaneGeometry(1.35, .34).rotateY(Math.PI / 2).translate(.965, B + .66, 0), b = new T.PlaneGeometry(1.35, .34).rotateY(-Math.PI / 2).translate(-.965, B + .66, 0), p = [], n = [], u = [];
  for (const g of [a, b].map((g) => g.toNonIndexed())) { p.push(...g.attributes.position.array); n.push(...g.attributes.normal.array); u.push(...g.attributes.uv.array); }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(n, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(u, 2));
  return [g, new T.MeshStandardMaterial({ map: t, transparent: true, depthWrite: false, roughness: .4, polygonOffset: true, polygonOffsetFactor: -3 })];
}

export function tree() {
  const cv = document.createElement('canvas'); cv.width = cv.height = 256; const x = cv.getContext('2d');
  let s = 7; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 300; i++) {
    const a = r() * 6.28, d = Math.sqrt(r()) * 112; x.save(); x.translate(128 + Math.cos(a) * d, 128 + Math.sin(a) * d); x.rotate(r() * 6.28);
    x.fillStyle = `hsl(${78 + r() * 36},${36 + r() * 22}%,${17 + r() * 24}%)`; x.beginPath(); x.ellipse(0, 0, 14, 5.5, 0, 0, 7); x.fill(); x.restore();
  }
  const map = new T.CanvasTexture(cv); map.colorSpace = T.SRGBColorSpace;
  const p = [], n = [], u = [], v = new T.Vector3();
  for (let i = 0; i < 74; i++) {
    const th = r() * 6.28, ph = Math.acos(2 * r() - 1), R = 1.2 + r() * 1.3, c = new T.Vector3(Math.sin(ph) * Math.cos(th) * R * 1.15, 5.1 + Math.cos(ph) * R, Math.sin(ph) * Math.sin(th) * R * 1.15);
    const g = new T.PlaneGeometry(2.1, 2.1).rotateX(r() * 3).rotateY(r() * 6.28).toNonIndexed(), a = g.attributes.position;
    for (let k = 0; k < a.count; k++) { v.fromBufferAttribute(a, k).add(c); p.push(v.x, v.y, v.z); v.sub(new T.Vector3(0, 4.4, 0)).normalize(); n.push(v.x, v.y, v.z); }   // round normals: soft canopy light
    u.push(...g.attributes.uv.array);
  }
  const leaf = new T.BufferGeometry(); leaf.setAttribute('position', new T.Float32BufferAttribute(p, 3)); leaf.setAttribute('normal', new T.Float32BufferAttribute(n, 3)); leaf.setAttribute('uv', new T.Float32BufferAttribute(u, 2));
  const b = new Build().add(new T.CylinderGeometry(.11, .2, 4, 8), '#3a2c20', RUBBER, 0, 2, 0);
  for (let i = 0; i < 4; i++) b.add(new T.CylinderGeometry(.04, .09, 2, 5).translate(0, 1, 0).rotateZ(.6).rotateY(i * 1.6), '#3a2c20', RUBBER, 0, 3.2, 0);
  return { trunk: b.done(), leaf, leafMat: new T.MeshStandardMaterial({ map, alphaTest: .45, side: T.DoubleSide, roughness: .75, envMapIntensity: .6 }) };
}
export function lamp() {
  const b = new Build();
  b.add(new T.CylinderGeometry(.055, .1, 7.6, 8), '#1c2024', TRIM, 0, 3.8, 0).add(new T.CylinderGeometry(.16, .2, .6, 8), '#1c2024', TRIM, 0, .3, 0);
  b.add(new T.BoxGeometry(.07, .07, 2.2), '#1c2024', TRIM, 0, 7.55, 1.05).add(new T.BoxGeometry(.26, .1, .7), '#1c2024', TRIM, 0, 7.5, 2.2).add(new T.BoxGeometry(.2, .03, .56), '#ffd9a0', glow(6), 0, 7.44, 2.2);
  return b.done();
}
export function safe() {
  const b = new Build(), steel = [.32, .85, 0, 0];
  b.add(new T.BoxGeometry(3, 3, 1.6), '#4a4e55', steel).add(new T.BoxGeometry(3.15, 3.15, .5), '#24272c', steel, 0, 0, -.5);
  b.add(new T.CylinderGeometry(1.2, 1.2, .3, 32).rotateX(Math.PI / 2), '#9a9fa8', steel, 0, 0, .9).add(new T.TorusGeometry(.62, .06, 8, 28), '#d9b65a', [.2, 1, 0, 0], 0, 0, 1.2);
  for (let i = 0; i < 4; i++) b.add(new T.BoxGeometry(.07, 1.24, .07).rotateZ((i * Math.PI) / 4), '#d9b65a', [.2, 1, 0, 0], 0, 0, 1.18);
  for (let i = 0; i < 10; i++) b.add(new T.CylinderGeometry(.07, .07, .1, 10).rotateX(Math.PI / 2), '#d7dade', steel, Math.cos(i * .628) * 1.02, Math.sin(i * .628) * 1.02, 1.07);
  return b.done();
}
