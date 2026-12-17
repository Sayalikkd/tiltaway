// Plays the game with a simple driver, no graphics, and prints how runs go.
//   node tools/playtest.mjs [runs] [seconds]
import { Game } from '../site/js/sim.js';
import { street } from '../site/js/city.js';
const runs = +process.argv[2] || 8, secs = +process.argv[3] || 240;
const ang = (g, t) => {
  const p = g.player, d = t.clone().sub(p.p); d.addScaledVector(p.u, -d.dot(p.u));
  const r = p.f.clone().cross(p.u);
  return Math.atan2(d.dot(r), d.dot(p.f));
};
const route = (g, goal) => {                    // follow streets towards goal
  const p = g.player.p, t = goal.clone(); t.y = 1.2;
  const sx = street(p.x), sz = street(p.z), gx = street(goal.x), gz = street(goal.z);
  const onX = Math.abs(p.x - sx) < 10, onZ = Math.abs(p.z - sz) < 10;
  if (Math.abs(goal.x - p.x) < 15 && onX || Math.abs(goal.z - p.z) < 15 && onZ) { return t; }
  if (onX && onZ) return Math.abs(gx - p.x) > Math.abs(gz - p.z) ? t.set(gx, 1.2, sz) : t.set(sx, 1.2, gz);
  if (onX) return t.set(sx, 1.2, gz === sz ? g.ahead(p.z, g.player.f.z) : gz);
  if (onZ) return t.set(gx === sx ? g.ahead(p.x, g.player.f.x) : gx, 1.2, sz);
  return t.set(sx, 1.2, sz);
};
const all = [];
for (let n = 0; n < runs; n++) {
  const g = new Game(), log = {}; let stuck = 0, bad = 0, firstVault = 0;
  g.on((e) => { log[e] = (log[e] || 0) + 1; if (e === 'vault' && !firstVault) firstVault = g.runT; });
  const inp = { steer: 0, gas: 1, drift: false };
  while (!g.over && g.runT < secs) {
    const p = g.player;
    if (g.tilted) {
      const a = p.ground ? ang(g, g.vault.p) : 0;
      inp.steer = Math.max(-1, Math.min(1, a * 2)); inp.gas = Math.abs(a) > 1.2 && p.v.length() > 12 ? -1 : 1;
      if (g.vault.p.distanceTo(p.p) > 110) g.untilt();
    } else {
      const bank = g.drop && (g.bags >= 2 || g.hull < 40);
      const a = ang(g, route(g, bank ? g.drop.p : g.vault.p));
      inp.steer = Math.max(-1, Math.min(1, a * 2)); inp.gas = Math.abs(a) > 0.8 && p.v.length() > 16 ? -1 : 1;
      const h = g.hint();
      if (!bank && h && h !== 'turn' && g.energy > 45 && p.ground) g.tilt(h);
      if (p.v.length() < 2 && p.ground) stuck++; else stuck = 0;
      if (stuck > 40) { inp.gas = -1; inp.steer *= -1; if (stuck > 100) stuck = 0; }
    }
    g.step(1 / 60, inp);
    if (![p.p.x, p.p.y, p.p.z, p.v.x, p.f.x].every(Number.isFinite) || p.p.y < 1 || p.p.y > 600) bad++;
  }
  all.push(g);
  console.log(`run ${n + 1}: ${g.runT.toFixed(0)}s ${g.over || 'alive'} stars ${g.stars} banked $${g.banked} vaults ${g.stats.vaults} (first ${firstVault.toFixed(1)}s) dropped ${g.stats.dropped} banks ${g.stats.banks} fall ${g.stats.fall.toFixed(0)}m cars ${g.cars.length} bad ${bad}`, JSON.stringify(log));
  if (bad) process.exitCode = 1;
}
