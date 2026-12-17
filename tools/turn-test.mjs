// How tight is a 90 degree turn taken from full speed?
//   node tools/turn-test.mjs
import { Game } from '../site/js/sim.js';
import { stickDrive } from '../site/js/stick.js';
for (const [name, dx, dy] of [['stick fully sideways', 1, 0], ['stick diagonal', 0.71, -0.71]]) {
  const g = new Game(), p = g.player; g.cars = []; g.heat = 0;
  p.p.set(0, 200, 0); p.f.set(0, 0, -1); p.v.set(0, 0, -44);
  const inp = { steer: 0, gas: 1, drift: false }; let t = 0;
  // a bare road: keep the car level so only steering matters
  while (p.f.x < 0.97 && t < 6) { const s = stickDrive ? stickDrive(dx, dy, g.topSpeed) : { steer: dx, gas: 1 }; inp.steer += (s.steer - inp.steer) * (1 - Math.exp(-(s.rate || 11) / 60)); inp.gas = s.gas; inp.cap = s.cap; p.ground = true; p.air = 0; g.drive(p, 1 / 60, inp, g.topSpeed, true); p.p.y = 200; p.v.y = 0; t += 1 / 60; }
  console.log(`${name}: ${t.toFixed(2)} s, ${Math.abs(p.p.z).toFixed(0)} m past the point where you turned`);
}
