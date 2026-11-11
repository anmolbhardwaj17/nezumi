import { describe, expect, it } from 'vitest';
import { HINT_MAX, STEP_VERBS, firstWord } from '../audit/stepLint';
import { ROOF_HOOK_SPOTS, ROOF_HOOKS } from '../../world/regions/shotengai/layout';
import type { Vec3Tuple } from '../../core/events';
import { LAMP_STOP, WORKER_STOPS, partAt } from './data';
import { ROOF_HINTS, hookPoint, lookingUp, partOfHook, roofGuide, type RoofGuideIn } from './roofGuide';
import type { RoofPartId } from '../../world/regions/shotengai/layout';

const [WEST, EAST] = WORKER_STOPS;
const deck = (x: number, z = -2.6): Vec3Tuple => [x, 4.9, z];
const checking = (x: number, t = 5): RoofGuideIn['worker'] => ({ pos: [x, 4.9, -2.6], state: 'patrol', work: { kind: 'lamp', t, pose: 'up', holding: true } });
const walking = (x: number): RoofGuideIn['worker'] => ({ pos: [x, 4.9, -2.6], state: 'patrol', work: null });
const guide = (o: Omit<Partial<RoofGuideIn>, 'taken'> & { taken?: RoofPartId[] }) =>
  roofGuide({ taken: new Set(o.taken ?? []), feet: o.feet ?? deck(29.5, -3.6), line: o.line ?? null, worker: o.worker === undefined ? walking(30) : o.worker }, partAt);

describe('M18 roof guide (P7-172)', () => {
  it('every hint is short, plain and starts with a verb or a button', () => {
    for (const [id, text] of Object.entries(ROOF_HINTS)) {
      expect(text.length, id).toBeLessThanOrEqual(HINT_MAX);
      expect(/[—–]/.test(text), id).toBe(false);
      const w = firstWord(text);
      expect(w === '{' || STEP_VERBS.has(w), `${id}: ${w}`).toBe(true);
    }
  });

  it('waits for the worker to look up at the lamp by the ladder, then says go to the spring hook', () => {
    expect(guide({ worker: walking(30) }).hint).toBe('springWait');
    expect(guide({ worker: checking(EAST) }).hint).toBe('springWait');
    // His first 1.5 s at the lamp he turns to it; near the end of the check there is no time left for the swing.
    expect(guide({ worker: checking(WEST, 1.0) }).hint).toBe('springWait');
    expect(guide({ worker: checking(WEST, LAMP_STOP - 3) }).hint).toBe('springWait');
    const go = guide({ worker: checking(WEST, 4) });
    expect(go.hint).toBe('springGo');
    expect(go.next).toBe('spring');
    // The marker on the deck spot under the hook (the ring: where to stand), the halo on the hook.
    expect(go.marker).toEqual([...ROOF_HOOK_SPOTS.spring]);
    expect(go.halo).toBe('hook_roof_spring');
  });

  it('at the throw spot says face the box and press the gadget, the marker lifts to the hook itself', () => {
    const g = guide({ feet: deck(32.1, -2.55), worker: checking(WEST, 6) });
    expect(g.hint).toBe('springAim');
    expect(g.marker).toEqual(hookPoint('hook_roof_spring'));
    expect(ROOF_HINTS.springAim).toContain('{gadget}');
  });

  it('on the spring line: pump toward the part (marker on it); with it taken: back over the walkway and let go', () => {
    const on = guide({ line: 'hook_roof_spring', feet: [32, 5.3, -1.5] });
    expect(on.hint).toBe('springLine');
    expect(on.marker).toEqual(partAt('spring'));
    expect(on.halo).toBeNull();
    const back = guide({ line: 'hook_roof_spring', feet: [32, 5.3, -1.5], taken: ['spring'] });
    expect(back.hint).toBe('back');
    expect(back.marker).toEqual([...ROOF_HOOK_SPOTS.spring]);
    expect(ROOF_HINTS.back).toContain('{jump}');
    // The coil's old hook (x 28) holds nothing since P4-056: straight back.
    expect(partOfHook('hook_roof_coil')).toBeNull();
    expect(guide({ line: 'hook_roof_coil' }).hint).toBe('back');
  });

  it('after the spring: the coil on the walkway, then the LED bead once he looks up at a lamp', () => {
    const coil = guide({ taken: ['spring'], feet: deck(32.5) });
    expect(coil.hint).toBe('coil');
    expect(coil.marker).toEqual(partAt('coil'));
    expect(guide({ taken: ['spring', 'coil'], feet: deck(37.8), worker: walking(31) }).hint).toBe('ledWait');
    expect(guide({ taken: ['spring', 'coil'], feet: deck(37.8), worker: checking(EAST, 3) }).hint).toBe('ledGo');
    expect(guide({ taken: ['spring', 'coil'], feet: deck(36.15, -2.5), worker: checking(EAST, 3) }).hint).toBe('ledAim');
    const line = guide({ taken: ['spring', 'coil'], line: 'hook_roof_led', feet: [36, 5.6, -1.5] });
    expect(line.hint).toBe('ledLine');
    expect(line.marker).toEqual(partAt('led'));
    expect(ROOF_HINTS.ledLine).toContain('{sprint}');
  });

  it('an alerted worker always means hide', () => {
    const w: RoofGuideIn['worker'] = { pos: [30, 4.9, -2.6], state: 'suspicious', work: null };
    expect(guide({ worker: w }).hint).toBe('calm');
    expect(lookingUp(w, 30, 0)).toBe(false);
  });

  it('every roof hook has a point', () => {
    for (const h of ROOF_HOOKS) expect(hookPoint(h.id)).not.toBeNull();
  });
});
