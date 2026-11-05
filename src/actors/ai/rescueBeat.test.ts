import { describe, expect, it } from 'vitest';
import type { Vec3Tuple } from '../../core/events';
import { RELEASE_BEAT } from '../../systems/gnawSets';
import { NUZZLE_SPOT, rescueAt, rescueCameraYaw, rescuePath, rescuePhase, rescueSide } from './rescueBeat';

const BY: Vec3Tuple = [0, 0, 0];
describe('the release of a held rat (P6-051)', () => {
  it('goes in order: slip, come, nuzzle, done', () => {
    const p = rescuePath([0.2, 0, 0.1], BY, 0, RELEASE_BEAT.seconds, 1);
    expect(rescuePhase(p, 0)).toBe('slip');
    expect(rescuePhase(p, RELEASE_BEAT.slip + 0.1)).toBe('come');
    expect(rescuePhase(p, RELEASE_BEAT.slip + RELEASE_BEAT.come + 0.1)).toBe('nuzzle');
    expect(rescuePhase(p, RELEASE_BEAT.seconds)).toBe('done');
  });

  it('stays put in the slip and ends beside Haru on the side it came from, facing her', () => {
    const from: Vec3Tuple = [0.2, 0, 0.1];
    const p = rescuePath(from, BY, 0, RELEASE_BEAT.seconds, 1);
    expect(rescueAt(p, RELEASE_BEAT.slip, 1).pos).toEqual(from);
    const end = rescueAt(p, RELEASE_BEAT.seconds - 0.01, 1);
    expect(end.pos[0]).toBeCloseTo(NUZZLE_SPOT.side, 5);
    expect(end.pos[2]).toBeCloseTo(NUZZLE_SPOT.along, 5);
    // Facing back toward her (negative x).
    expect(Math.sin(end.yaw)).toBeLessThan(-0.5);
    expect(rescueSide([-0.2, 0, 0.1], BY, 0)).toBe(-1);
    expect(rescuePath([-0.2, 0, 0.1], BY, 0, 2, 0).to[0]).toBeCloseTo(-NUZZLE_SPOT.side, 5);
  });

  it('never steps far in one sim step, so the gait walks it', () => {
    const p = rescuePath([0.25, 0, 0.2], BY, 0.7, RELEASE_BEAT.seconds, 0);
    let last = rescueAt(p, 0, 0).pos;
    let worst = 0;
    for (let t = 1 / 60; t < RELEASE_BEAT.seconds; t += 1 / 60) {
      const at = rescueAt(p, t, 0).pos;
      worst = Math.max(worst, Math.hypot(at[0] - last[0], at[2] - last[2]));
      last = at;
    }
    expect(worst).toBeLessThan(0.02);
  });

  it('the camera stands on the rat\'s side of Haru, a little behind her', () => {
    // Haru faces +z: her left is +x. A rat on her left: the view looks toward -x, a little forward.
    const y = rescueCameraYaw(0, 1);
    expect(Math.sin(y)).toBeLessThan(-0.8);
    expect(Math.cos(y)).toBeGreaterThan(0);
  });
});
