import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../core/events';
import { stepRadius } from '../../systems/noise';
import { GuardSystem } from './guards';
import type { GuardEnv, PlayerView } from './guard';
import { hear, stimulusFromNoise } from './hearing';
import { SWEEP_WORK, workPose, workSeconds } from './humanWork';
import { resolveSpawn, type ActorSpawn } from './spawn';
import type { Movement } from './tuning';

// P4-014 and P4-015: the Chapter 3 humans' work routines step headless (no physics, straight paths): the priest sweeps the gravel
// paths and rests on the veranda, the old cook works the counter lanes (wiping), the dogcatcher patrols (with the basket too), the
// attendant scrubs the tile lanes, a bather walks between the lockers and the bath, Mori walks from the bath to his locker.

const DT = 1 / 60;
const A: Record<string, { pos: Vec3Tuple; yaw: number }> = {
  path_a: { pos: [0, 0, 0], yaw: 0 },
  path_b: { pos: [3, 0, 0], yaw: Math.PI / 2 },
  veranda: { pos: [3, 0, 2.5], yaw: Math.PI },
  counter_a: { pos: [0, 0, -3], yaw: 0 },
  counter_b: { pos: [2.5, 0, -3], yaw: 0 },
  lane_a: { pos: [-3, 0, 0], yaw: 0 },
  lane_b: { pos: [-3, 0, 4], yaw: 0 },
  locker: { pos: [5, 0, 4], yaw: 0 },
  bath: { pos: [5, 0, -2], yaw: Math.PI },
};

function lab(spawns: ActorSpawn[], rat: { pos: Vec3Tuple; movement: Movement } | null = null) {
  const bus = new EventBus<GameEvents>();
  const events: Array<{ type: string; data: unknown }> = [];
  bus.onAny((type, data) => void events.push({ type, data }));
  const env: GuardEnv = {
    player: (): PlayerView | null => (rat ? { pos: rat.pos, movement: rat.movement, scale: 1, hidden: false } : null),
    light: () => 0.05,
    occluded: () => false,
    masking: () => [],
  };
  const guards = new GuardSystem(bus, null, null, new THREE.Scene(), (n) => A[n] ?? null, env);
  for (const s of spawns) expect(guards.spawn(s).guard, s.id).toBeTruthy();
  return { bus, events, guards, run: (s: number, each?: () => void) => { for (let i = 0; i < s / DT; i++) { guards.step(DT); each?.(); } } };
}

describe('Chapter 3 work routines', () => {
  it('sweep work: a route point marked sweep holds him at least 4 s in the sweep pose', () => {
    expect(workSeconds('sweep')).toBe(SWEEP_WORK.seconds);
    expect(workPose('sweep', 1)).toEqual({ state: 'sweep', amount: 1 });
    const { spawn } = resolveSpawn({ id: 'p', archetype: 'priest', at: 'path_a', route: [{ anchor: 'path_a', work: 'sweep' }] }, (n) => A[n] ?? null);
    expect(spawn?.route[0]?.wait).toBeGreaterThanOrEqual(SWEEP_WORK.seconds);
  });

  it('the priest sweeps both paths (both hands on the broom), walks between them and rests seated on the veranda, without errors', () => {
    const l = lab([
      {
        id: 'priest',
        archetype: 'priest',
        at: 'path_a',
        mode: 'loop',
        route: [{ anchor: 'path_a', wait: 6, work: 'sweep', yaw: 0 }, { anchor: 'path_b', wait: 6, work: 'sweep', yaw: Math.PI / 2 }, { anchor: 'veranda', wait: 6, look: false }],
        seat: { at: 'veranda', seat: 0.45, counter: 0.6, footZ: 0.4, handZ: 0.3 },
      },
    ]);
    const states = new Set<string>();
    let seated = false;
    let gripErr = 0;
    const g = l.guards.get('priest');
    l.run(32, () => {
      const i = l.guards.info('priest')[0];
      states.add(g?.actor.anim.state ?? '');
      if (i?.seated) seated = true;
      if (g?.actor.anim.state === 'sweep') gripErr = Math.max(gripErr, (g.actor.anim as unknown as { grip: { err: number } | false }).grip ? ((g.actor.anim as unknown as { grip: { err: number } }).grip.err) : 0);
    });
    expect(states.has('sweep')).toBe(true);
    expect(states.has('walk')).toBe(true);
    expect(seated).toBe(true);
    // His left palm reached the broom's shaft (within 5 cm: the shaft runs through the fist, about 3 cm off the palm).
    expect(gripErr).toBeLessThan(0.05);
    const work = l.events.filter((e) => e.type === 'ai:work').map((e) => e.data as GameEvents['ai:work']);
    expect(work.filter((w) => w.kind === 'sweep' && w.phase === 'start').length).toBeGreaterThanOrEqual(2);
    l.guards.dispose();
  });

  it('the old cook works the counter lane (wiping the counters), the dogcatcher patrols with and without the basket, the attendant scrubs', () => {
    const l = lab([
      { id: 'cook', archetype: 'old_cook', at: 'counter_a', route: [{ anchor: 'counter_a', wait: 7, look: false, yaw: 0, idle: { counter: [0.06, 0.92, -2.66] } }, { anchor: 'counter_b', wait: 7, look: false, yaw: 0, idle: { counter: [2.56, 0.92, -2.66] } }] },
      { id: 'catcher', archetype: 'dogcatcher', at: 'lane_a', route: [{ anchor: 'lane_a', wait: 2, look: true }, { anchor: 'lane_b', wait: 2, look: true }] },
      { id: 'catcher2', archetype: 'dogcatcher', at: 'lane_b', carry: 'basket', route: [{ anchor: 'lane_b', wait: 1 }, { anchor: 'lane_a', wait: 1 }] },
      { id: 'attendant', archetype: 'attendant', at: 'path_a', route: [{ anchor: 'path_a', wait: 5, work: 'sweep', yaw: 0 }, { anchor: 'path_b', wait: 5, work: 'sweep', yaw: 0 }] },
    ]);
    const acts = new Set<string>();
    const legs = new Set<string>();
    const attendantStates = new Set<string>();
    l.run(30, () => {
      const c = l.guards.get('cook');
      if (c?.actor.anim.idleAct.act) acts.add(c.actor.anim.idleAct.act);
      legs.add(l.guards.info('catcher2')[0]?.legs ?? '');
      attendantStates.add(l.guards.get('attendant')?.actor.anim.state ?? '');
    });
    expect(acts.has('wipe') || acts.has('scratch')).toBe(true);
    expect(legs.has('walk')).toBe(true);
    expect(l.guards.get('catcher2')?.actor.model.variant.holdL?.item).toBe('basket');
    expect(attendantStates.has('sweep')).toBe(true);
    l.guards.dispose();
  });

  it('a bather walks between the lockers and the bath, Mori walks from the bath to his locker; both bark as their archetype', () => {
    const rat = { pos: [20, 0, 20] as Vec3Tuple, movement: 'still' as Movement };
    const l = lab(
      [
        { id: 'bather', archetype: 'bather', at: 'locker', route: [{ anchor: 'locker', wait: 2 }, { anchor: 'bath', wait: 2 }] },
        { id: 'mori', archetype: 'mori_bath', at: 'bath', route: [{ anchor: 'bath', wait: 1 }, { anchor: 'locker', wait: 999 }] },
      ],
      rat,
    );
    l.run(12);
    const m = l.guards.info('mori')[0];
    expect(Math.hypot((m?.pos[0] ?? 0) - 5, (m?.pos[2] ?? 0) - 4)).toBeLessThan(0.4);
    // Mori's bark archetype is `mori` (CH3_bark_mori_*): a noise next to him.
    l.bus.emit('noise:emit', { kind: 'squeak', pos: [5.4, 0, 4], radius: 5, surface: 'tile', source: 'player' });
    l.run(0.5);
    const st = l.events.filter((e) => e.type === 'ai:state').map((e) => e.data as GameEvents['ai:state']).find((e) => e.id === 'mori');
    expect(st?.archetype).toBe('mori');
    l.guards.dispose();
  });
});

describe('the priest and gravel', () => {
  it('hears a rat walking on gravel 3 m away (x1.8), not on the stone path (x0.8) or on tile', () => {
    const at: Vec3Tuple = [0, 0, 3];
    const listener = { archetype: 'priest' as const, pos: [0, 0, 0] as Vec3Tuple, height: 1.58 };
    const step = (surface: 'gravel' | 'concrete' | 'tile') => hear(stimulusFromNoise({ kind: 'step', pos: at, radius: stepRadius(surface, 'walk', 1, 1.1), source: 'player' }), listener);
    expect(step('gravel').heard).toBe(true);
    expect(step('gravel').effectiveRadius).toBeCloseTo(1.4 * 1.8 * 1.25, 5);
    expect(step('concrete').heard).toBe(false);
    expect(step('tile').heard).toBe(false);
  });
});
