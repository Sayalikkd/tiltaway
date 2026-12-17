// After any tilt, does the player end up back on the road, upright and soon?
//   node tools/return-test.mjs
import { Game } from '../site/js/sim.js';
import { street, raycast } from '../site/js/city.js';
const N = 400, late = [], off = []; let max = 0, sum = 0, bad = 0;
for (let n = 0; n < N; n++) {
  const g = new Game(), p = g.player, key = ['l', 'r', 'f'][n % 3];
  p.p.set(60 * (n % 8) + (Math.random() - 0.5) * 12, 1.2, Math.random() * 480); p.f.set((Math.random() - 0.5), 0, Math.random() < 0.5 ? 1 : -1).normalize(); p.v.copy(p.f).multiplyScalar(20 + Math.random() * 25); g.heat = n % 4;
  g.tilt(key); const inp = { steer: (Math.random() - 0.5) * 2, gas: 1, drift: n % 5 === 0 }; let t = 0, home = 0;
  while (t < 20 && !home && !g.over) { g.hull = 100; g.bust = 0; g.step(1 / 60, inp); t += 1 / 60; if (!g.tilted && p.ground && p.p.y < 2) home = t; }
  if (!Number.isFinite(p.p.x)) bad++;
  const onStreet = Math.min(Math.abs(p.p.x - street(p.p.x)), Math.abs(p.p.z - street(p.p.z))) < 10;
  if (!home) late.push(key + '@' + p.p.y.toFixed(0)); else { sum += home; max = Math.max(max, home); if (!onStreet) off.push(key); }
}
console.log(`${N} tilts: never came back within 20 s ${late.length}, came back off the street ${off.length}, average ${(sum / (N - late.length)).toFixed(1)} s, slowest ${max.toFixed(1)} s, bad ${bad}`);
if (late.length || off.length || bad) process.exitCode = 1;
