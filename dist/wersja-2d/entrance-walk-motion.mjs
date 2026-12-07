export const FRAME_COUNT = 721;
export const HOLD_RATIO = 2 / 9;
export const CROP_BOTTOM = 140;
export const MAX_SPEED = 96;
export const MAX_ACCELERATION = 360;
export const HERO_REVEAL_RATIO = .88;
export function heroAtFrame(frame, count = FRAME_COUNT) {
  return frame >= (count - 1) * HERO_REVEAL_RATIO;
}
export function frameAtProgress(progress, count = FRAME_COUNT) {
  return Math.max(0, Math.min(count - 1, progress / (1 - HOLD_RATIO) * (count - 1)));
}
// Carry velocity across wheel events, with bounded acceleration and fixed-size
// integration steps. This avoids the abrupt speed changes of position-only easing.
export function advanceFrame(position, velocity, target, seconds) {
  let remaining = Math.min(Math.max(seconds, 0), .05);
  while (remaining > 1e-8) {
    const dt = Math.min(remaining, 1 / 120);
    const difference = target - position;
    const acceleration = Math.max(-MAX_ACCELERATION, Math.min(MAX_ACCELERATION, 49 * difference - 14 * velocity));
    const nextVelocity = Math.max(-MAX_SPEED, Math.min(MAX_SPEED, velocity + acceleration * dt));
    const next = position + (velocity + nextVelocity) * .5 * dt;
    if ((target - position) * (target - next) <= 0 || (Math.abs(target - next) < .015 && Math.abs(nextVelocity) < .2)) {
      position = target; velocity = 0;
    } else { position = next; velocity = nextVelocity; }
    remaining -= dt;
  }
  return { position, velocity };
}
