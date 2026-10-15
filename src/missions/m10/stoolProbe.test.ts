import { beforeAll, describe, expect, it, vi } from 'vitest';
import { initRapier } from '../../physics/rapier';
import { setMovePreset } from '../../actors/player/moveTuning';
import { DEFAULT_MOVE_PRESET } from '../../actors/player/movePresets';
import { QUALITY_PRESETS } from '../../render/quality';
import { ramenKitchen } from '../../world/regions/ramen_kitchen/index';
import type { BuiltRegion } from '../../world/region';
import { candleCollider, m10Colliders } from './props';
import { stoolApproach, type StoolApproach } from './stoolProbe';

vi.setConfig({ testTimeout: 240_000 }); // above the vite.config.ts default (P2B-108)

/**
 * P2-175: the jump onto M10's empty stool with plain inputs (the stick held at the cushion, jump pressed at a distance and
 * held). Before the lip catch only take offs 0.4 to 0.7 m from the cushion's middle at a walk (0.55 to 0.8 at a run) got
 * up: closer, the rat went in under the cushion and ended on the tile under the stool.
 */
let kitchen: BuiltRegion;
beforeAll(async () => {
  await initRapier();
  setMovePreset(DEFAULT_MOVE_PRESET);
  const k = await ramenKitchen.build({ quality: QUALITY_PRESETS.medium }, { time: 'night', weather: 'clear', era: 'present' });
  kitchen = { ...k, colliders: [...k.colliders, ...m10Colliders('m10_set'), ...candleCollider('m10_candle')] };
});

/** From the west (running east), the south west and the south (the counter is north, his stool east). */
const ANGLES = [
  ['W', Math.PI / 2],
  ['SW', (3 * Math.PI) / 4],
  ['S', Math.PI],
] as const;

function sweep(cases: Array<{ name: string; a: StoolApproach }>): string[] {
  const bad: string[] = [];
  for (const c of cases) {
    const r = stoolApproach(kitchen, c.a);
    if (!r.onCushion) bad.push(`${c.name}: end ${r.end.map((v) => v.toFixed(2))} max ${r.maxY.toFixed(2)} ${r.modes.join(' ')}`);
  }
  return bad;
}

describe('M10 empty stool: plain-input jumps reach the cushion (P2-175)', () => {
  it('walking: take offs 0.25 to 0.7 m from the middle, from three sides', () => {
    const cases = ANGLES.flatMap(([n, heading]) => [0.25, 0.3, 0.4, 0.5, 0.6, 0.7].map((takeoff) => ({ name: `${n} walk ${takeoff}`, a: { heading, takeoff } })));
    const bad = sweep(cases);
    expect(bad, bad.join('\n')).toEqual([]);
  });

  it('sprinting: take offs 0.25 to 0.8 m, from three sides', () => {
    const cases = ANGLES.flatMap(([n, heading]) => [0.25, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8].map((takeoff) => ({ name: `${n} run ${takeoff}`, a: { heading, takeoff, sprint: true } })));
    const bad = sweep(cases);
    expect(bad, bad.join('\n')).toEqual([]);
  });

  it('aimed off the middle (8 cm either side) and sneaking up close', () => {
    const cases = [
      ...ANGLES.flatMap(([n, heading]) => [-0.08, 0.08].flatMap((aimOff) => [0.3, 0.5].map((takeoff) => ({ name: `${n} off ${aimOff} ${takeoff}`, a: { heading, takeoff, aimOff } })))),
      ...ANGLES.map(([n, heading]) => ({ name: `${n} sneak 0.3`, a: { heading, takeoff: 0.3, sneak: true } })),
    ];
    const bad = sweep(cases);
    expect(bad, bad.join('\n')).toEqual([]);
  });

  it('the drawn snout goes no deeper into the cushion than on a plain grab (3.5 cm on the grab frames, P2-109 look)', () => {
    for (const [n, heading] of ANGLES) {
      for (const a of [{ takeoff: 0.25 }, { takeoff: 0.3, sprint: true }]) {
        const r = stoolApproach(kitchen, { heading, ...a, pose: true });
        expect(r.onCushion, `${n} ${JSON.stringify(a)}`).toBe(true);
        expect(r.snoutDepth, `${n} ${JSON.stringify(a)}: ${r.snoutAt}`).toBeLessThan(0.037);
      }
    }
  });
});
