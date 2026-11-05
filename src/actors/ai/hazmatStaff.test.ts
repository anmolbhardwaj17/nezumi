import { describe, expect, it } from 'vitest';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../core/events';
import { footstepRadius } from '../../systems/noise';
import { Guard, breathGain, type GuardEnv } from './guard';
import { hear } from './hearing';
import { LookUp } from './lookUp';
import { perceive, sighted, type SightEnv } from './perception';
import { resolveSpawn, type HumanSpawn } from './spawn';
import { ARCHETYPES, LOOK_UP, NOTICE_FLOOR } from './tuning';

// P6-013 (GAME.md "Chapter 5 systems", Hazmat staff): the Kujo hazmat staff's senses. Sight x1.3 (8 m) with a light floor of 0.12,
// hearing x0.4 (a sprint heard at about 1.2 m, never a sneak), a look up only for a noise 1.5 m or more above his feet, the filter
// breath every 3 s heard 5 m. The dock worker has normal guard senses.
const K = ARCHETYPES.kujo_staff;
const DT = 1 / 60;
const EARS = K.eyeHeight;
const heardAt = (style: 'sneak' | 'walk' | 'sprint', d: number, listener: 'kujo_staff' | 'night_cook' = 'kujo_staff'): boolean =>
  hear({ kind: 'step', pos: [0, 0, d], radius: footstepRadius(style), lure: false }, { archetype: listener, pos: [0, 0, 0], height: EARS }).heard;

describe('Kujo hazmat staff senses (P6-013)', () => {
  it('the table row: 8 m sight, light floor 0.12, hearing x0.4, look up from 1.5 m; the dock worker is a normal guard', () => {
    expect(K.visionRange).toBe(8);
    expect(K.lightFloor).toBe(0.12);
    expect(K.hearing).toBe(0.4);
    expect(K.lookUpRise).toBe(1.5);
    expect(K.peripheralHalfAngleDeg).toBeGreaterThan(K.visionHalfAngleDeg);
    expect(ARCHETYPES.dock_worker).toEqual(ARCHETYPES.night_cook);
  });

  it('hears a sprint at 1.0 m behind him, never a sneak at 0.5 m (a cook hears both farther)', () => {
    expect(heardAt('sprint', 1.0)).toBe(true);
    expect(heardAt('sprint', 1.0, 'night_cook')).toBe(true);
    expect(heardAt('sneak', 0.5)).toBe(false);
    expect(heardAt('sneak', 0.3)).toBe(false);
    // The sprint's reach is about 1.2 m; a walk about 0.56 m.
    expect(heardAt('sprint', 1.15)).toBe(true);
    expect(heardAt('sprint', 1.25)).toBe(false);
    expect(heardAt('walk', 0.5)).toBe(true);
    expect(heardAt('walk', 0.6)).toBe(false);
    // A cook hears the same sneak at 0.3 m.
    expect(heardAt('sneak', 0.3, 'night_cook')).toBe(true);
  });

  it('sees a lit walking rat 7.5 m ahead in his cone (past a cook-class guard\'s reach at the same fill); not past 8 m', () => {
    const lit: SightEnv = { light: 1, occluded: () => false };
    const me = { archetype: 'kujo_staff' as const, pos: [0, 0, 0] as Vec3Tuple, yaw: 0 };
    const at = (z: number, x = 0) => ({ pos: [x, 0, z] as Vec3Tuple, movement: 'walk' as const, hidden: false });
    const p = perceive(me, at(7.5), lit);
    expect(sighted(p)).toBe(true);
    expect(p.zone).toBe('central');
    expect(p.rate).toBeGreaterThan(NOTICE_FLOOR);
    // Off to the side inside the cone too.
    const side = perceive(me, at(7.2, 2.0), lit);
    expect(sighted(side) && side.rate > NOTICE_FLOOR).toBe(true);
    expect(perceive(me, at(8.1), lit).reason).toBe('out_of_range');
    // The light floor: a walking rat 3 m ahead in a dark corner (light 0.05) still fills his meter; a cook's does not.
    const dark: SightEnv = { light: 0.05, occluded: () => false };
    expect(perceive(me, at(3), dark).rate).toBeGreaterThan(NOTICE_FLOOR);
    expect(perceive({ ...me, archetype: 'night_cook' }, at(3), dark).rate).toBeLessThan(perceive(me, at(3), dark).rate / 2);
    // A sneaking rat behind him at 0.6 m: out of both cones.
    expect(perceive(me, { ...at(-0.6), movement: 'sneak' }, lit).reason).toBe('out_of_cone');
  });

  it('looks up only for a noise 1.5 m or more above his feet (1.2 m does not, 1.6 m does); a cook looks up from 1.0 m', () => {
    const k = new LookUp(K.lookUpRise);
    expect(k.hear([0, 1.2, 1], 0)).toBe(false);
    expect(k.active).toBe(false);
    expect(k.hear([0, 1.6, 1], 0)).toBe(true);
    expect(k.active).toBe(true);
    const cook = new LookUp();
    expect(cook.minRise).toBe(LOOK_UP.minRise);
    expect(cook.hear([0, 1.2, 1], 0)).toBe(true);
  });
});

// The guard: the same rules in the brain (a heard noise from a shelf), the bark bank, the breath clock.
const ANCHORS: Record<string, { pos: Vec3Tuple; yaw: number }> = { post: { pos: [0, 0, 0], yaw: 0 } };
const make = (spec: HumanSpawn, bus: EventBus<GameEvents>): Guard => {
  const { spawn, missing } = resolveSpawn(spec, (n) => ANCHORS[n] ?? null);
  if (!spawn) throw new Error(`spawn did not resolve: ${missing.join(',')}`);
  return new Guard(spawn, bus, null, null, null);
};
const STAFF: HumanSpawn = { id: 'kujo', archetype: 'kujo_staff', at: 'post', route: [{ anchor: 'post', wait: 9999, look: false, yaw: 0 }] };
const envAt = (rat: Vec3Tuple | null): GuardEnv => ({
  player: () => (rat ? { pos: rat, movement: 'still', scale: 1, hidden: false } : null),
  light: () => 0,
  occluded: () => false,
  masking: () => [],
});

describe('Kujo hazmat staff as a guard (P6-013)', () => {
  it('a knock heard 1.2 m over his feet does not lift his head; one 1.6 m over it does (the look up band)', () => {
    for (const [y, up] of [[1.2, false], [1.6, true]] as const) {
      const bus = new EventBus<GameEvents>();
      const g = make(STAFF, bus);
      g.step(DT, envAt(null));
      bus.emit('noise:emit', { kind: 'knock', pos: [0, y, -0.6], radius: 4, source: 'prop:can' });
      expect(g.info().lookUp.at !== null, `noise at ${y} m`).toBe(up);
      g.dispose();
    }
  });

  it('breathes every 3 s on his clock: ai:breath each time, the sound only with the rat within 5 m (quieter far off)', () => {
    const bus = new EventBus<GameEvents>();
    const breaths: Array<GameEvents['ai:breath'] & { t: number }> = [];
    const sounds: Array<GameEvents['sfx:play']> = [];
    let t = 0;
    bus.on('ai:breath', (e) => breaths.push({ ...e, t }));
    bus.on('sfx:play', (e) => {
      if (e.id === 'sfx_hazmat_breath_filter') sounds.push(e);
    });
    const g = make(STAFF, bus);
    // 13 s with the rat 3 m off, then 9 s with it 7 m off.
    for (let i = 0; i < 60 * 13; i++) {
      t += DT;
      g.step(DT, envAt([0, 0, -3]));
    }
    const near = breaths.length;
    expect(near).toBeGreaterThanOrEqual(4);
    expect(sounds.length).toBe(near);
    for (const b of breaths) expect(b.heard).toBe(true);
    for (let i = 0; i < 60 * 9; i++) {
      t += DT;
      g.step(DT, envAt([0, 0, -7]));
    }
    expect(breaths.length).toBe(near + 3);
    expect(sounds.length).toBe(near);
    for (const b of breaths.slice(near)) expect(b.heard).toBe(false);
    for (let i = 1; i < breaths.length; i++) expect((breaths[i] as { t: number }).t - (breaths[i - 1] as { t: number }).t).toBeCloseTo(3, 1);
    expect(breathGain(1.5, 5)).toBe(1);
    expect(breathGain(5, 5)).toBeCloseTo(0.3, 5);
    g.dispose();
  });

  it('his state changes carry the CH5 bark bank (in a lab too)', () => {
    const bus = new EventBus<GameEvents>();
    const states: Array<GameEvents['ai:state']> = [];
    bus.on('ai:state', (e) => states.push(e));
    const g = make(STAFF, bus);
    g.step(DT, envAt(null));
    bus.emit('noise:emit', { kind: 'knock', pos: [0, 0, -0.5], radius: 4, source: 'prop:can' });
    for (let i = 0; i < 30; i++) g.step(DT, envAt(null));
    const s = states.find((e) => e.id === 'kujo' && e.to !== 'patrol' && e.to !== 'idle');
    expect(s, JSON.stringify(states)).toBeDefined();
    expect(s?.archetype).toBe('kujo_staff');
    expect(s?.barkChapter).toBe(5);
    g.dispose();
  });
});
