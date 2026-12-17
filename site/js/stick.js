// What the joystick asks of the car. dx and dy run from -1 to 1, up is negative.
// Up is speed. The further sideways, the slower and tighter; let go to ease off.
export function stickDrive(dx, dy, top) {
  const side = Math.abs(dx), mag = Math.min(1, Math.hypot(dx, dy)), steer = Math.sign(dx) * side ** 1.15;
  if (dy > 0.5 && side < 0.75) return { steer, gas: -1, rate: 24 };          // pulled back: brake, then reverse
  const cap = Math.max(9, top * mag * (1 - 0.74 * side ** 1.2) * (dy > 0.2 ? 0.7 : 1));
  return { steer, gas: mag < 0.15 ? 0 : 1, cap, rate: 24 };
}
