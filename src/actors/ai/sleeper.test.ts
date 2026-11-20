import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../core/events';
import { STEP_DISTANCE, stepRadius, knockRadius } from '../../systems/noise';
import { GuardSystem } from './guards';
import type { GuardEnv, PlayerView } from './guard';
import type { MaskingZone } from './hearing';
import { SLEEPER, SleeperBrain, sleeperLoudness, snoreFactor } from './sleeper';
import type { ActorSpawn } from './spawn';
import type { Movement } from './tuning';

// P4-015 (GAME.md "Chapter 3 systems": Sleeping humans): the wake meter with the human tuning, the seated look and the call, the
// snores. Headless: a GuardSystem without physics or a navmesh (paths are straight lines), noises sent on the bus as the player
// sends them, the rat's view from a stub.

const DT = 1 / 60;
// The bather dozes on a bench at the origin facing south (-z); the attendant scrubs 4.5 m east of him.
const SLEEPER_AT: Vec3Tuple = [0, 0, 0];
const ANCHORS: Record<string, { pos: Vec3Tuple; yaw: number }> = {
  bench: { pos: SLEEPER_AT, yaw: Math.PI },
  mop_a: { pos: [4.5, 0, -1], yaw: 0 },
  mop_b: { pos: [4.5, 0, 1], yaw: 0 },
};

function makeLab(o: { attendant?: boolean; masking?: MaskingZone[] } = {}) {
  const bus = new EventBus<GameEvents>();
  const events: Array<{ type: string; data: unknown; t: number }> = [];
  let time = 0;
  bus.onAny((type, data) => void events.push({ type, data, t: time }));
  const rat = { pos: [0, 0, -3] as Vec3Tuple, movement: 'still' as Movement, present: true, light: 0.7 };
  const env: GuardEnv = {
    player: (): PlayerView | null => (rat.present ? { pos: rat.pos, movement: rat.movement, scale: 1, hidden: false } : null),
    light: () => rat.light,
    occluded: () => false,
    masking: () => o.masking ?? [],
  };
  const guards = new GuardSystem(bus, null, null, new THREE.Scene(), (n) => ANCHORS[n] ?? null, env);
  const spawns: ActorSpawn[] = [{ id: 'bather', archetype: 'bather', at: 'bench', sleep: { seat: 0.42, footZ: 0.4 } }];
  if (o.attendant !== false) spawns.push({ id: 'attendant', archetype: 'attendant', at: 'mop_a', route: [{ anchor: 'mop_a', wait: 6, work: 'sweep', yaw: 0 }, { anchor: 'mop_b', wait: 6, work: 'sweep', yaw: 0 }] });
  for (const s of spawns) guards.spawn(s);
  const step = (): void => {
    guards.step(DT);
    time += DT;
  };
  /** Walks the rat from `a` to `b` at `speed`, sending a step noise every `STEP_DISTANCE` on tile, as the player does. */
  const walk = (a: Vec3Tuple, b: Vec3Tuple, style: 'sneak' | 'walk' | 'sprint', speed: number): void => {
    const len = Math.hypot(b[0] - a[0], b[2] - a[2]);
    const n = Math.ceil(len / (speed * DT));
    let acc = 0;
    rat.movement = style;
    for (let i = 1; i <= n; i++) {
      const k = i / n;
      rat.pos = [a[0] + (b[0] - a[0]) * k, 0, a[2] + (b[2] - a[2]) * k];
      acc += len / n;
      if (acc >= STEP_DISTANCE[style]) {
        acc -= STEP_DISTANCE[style];
        bus.emit('noise:emit', { kind: 'step', pos: [...rat.pos], radius: stepRadius('tile', style, 1, speed), surface: 'tile', source: 'player' });
      }
      step();
    }
    rat.movement = 'still';
  };
  const sleepEvents = (): Array<GameEvents['ai:sleeper'] & { t: number }> => events.filter((e) => e.type === 'ai:sleeper').map((e) => ({ ...(e.data as GameEvents['ai:sleeper']), t: e.t }));
  const bather = () => guards.info('bather')[0] as NonNullable<ReturnType<GuardSystem['info']>[number]>;
  const attendant = () => guards.info('attendant')[0] as NonNullable<ReturnType<GuardSystem['info']>[number]>;
  return { bus, events, guards, rat, step, walk, sleepEvents, bather, attendant, now: () => time, run: (s: number) => { for (let i = 0; i < s / DT; i++) step(); } };
}

describe('sleeper rules (pure)', () => {
  it('the human tuning: stir 0.45, wake 1, a 6 s look, the seated cone 4 m, the shout 4 m, snores x0.6 within 1 m', () => {
    expect(SLEEPER.wake.stir).toBe(0.45);
    expect(SLEEPER.wake.wake).toBe(1);
    expect(SLEEPER.wake.awakeSeconds).toBe(SLEEPER.look);
    expect(SLEEPER.look).toBe(6);
    expect(SLEEPER.seated.visionRange).toBe(4);
    expect(SLEEPER.shoutRadius).toBe(4);
    expect(snoreFactor([[0, 0, 0]], [0.9, 0, 0.3])).toBeCloseTo(0.6, 5);
    expect(snoreFactor([[0, 0, 0]], [0.6, 0.5, -0.6])).toBeCloseTo(0.6, 5);
    expect(snoreFactor([[0, 0, 0]], [1.05, 0, 0])).toBe(1);
    expect(snoreFactor([], [0, 0, 0])).toBe(1);
    // A gallop's step is about twice as loud as a walk's for him.
    expect(sleeperLoudness(stepRadius('tile', 'walk', 1, 1.1))).toBeCloseTo(1, 5);
    expect(sleeperLoudness(stepRadius('tile', 'sprint', 1, 2.6))).toBeCloseTo(3.0 / 1.4, 5);
  });

  it('a knock within 3 m wakes him at once; farther it only adds', () => {
    const near = new SleeperBrain();
    expect(near.hear('knock', 2.9, knockRadius(0.75, 'metal'), knockRadius(0.75, 'metal'))?.type).toBe('wake');
    const far = new SleeperBrain();
    const r = 4.0;
    const e = far.hear('knock', 3.3, r, r);
    expect(e?.type === 'wake').toBe(false);
    expect(far.phase).not.toBe('awake');
  });

  it('awake he shouts once when his sight meter reaches the mark, then dozes off after the look', () => {
    const b = new SleeperBrain();
    b.wakeNow();
    expect(b.phase).toBe('awake');
    expect(b.step(0.5, 0.1)).toEqual([]);
    expect(b.step(0.5, SLEEPER.shoutAt)).toEqual([{ type: 'shout' }]);
    expect(b.step(0.5, 0.9)).toEqual([]);
    let doze = false;
    for (let i = 0; i < 6 / DT && !doze; i++) doze = b.step(DT, 0).some((e) => e.type === 'doze');
    expect(doze).toBe(true);
    expect(b.phase).toBe('asleep');
    expect(b.snoring).toBe(true);
    expect(b.shouted).toBe(false);
  });
});

describe('a bather asleep on the bench (human wake tuning)', () => {
  it('sneaking past at 0.4 m: nothing; a walk passing at 0.6 m stirs him and does not wake him', () => {
    const lab = makeLab({ attendant: false });
    lab.run(0.5);
    lab.walk([0.4, 0, -2.2], [0.4, 0, 2.2], 'sneak', 0.45);
    expect(lab.sleepEvents()).toEqual([]);
    expect(lab.bather().sleep?.wake).toBe(0);
    let max = 0;
    const sample = (): void => void (max = Math.max(max, lab.bather().sleep?.wake ?? 0));
    for (const [a, b] of [[[0.6, 0, -2.2], [0.6, 0, 2.2]]] as Array<[Vec3Tuple, Vec3Tuple]>) {
      const len = Math.hypot(b[2] - a[2]);
      const n = Math.ceil(len / (1.1 * DT));
      let acc = 0;
      lab.rat.movement = 'walk';
      for (let i = 1; i <= n; i++) {
        lab.rat.pos = [a[0], 0, a[2] + (b[2] - a[2]) * (i / n)];
        acc += len / n;
        if (acc >= STEP_DISTANCE.walk) {
          acc -= STEP_DISTANCE.walk;
          lab.bus.emit('noise:emit', { kind: 'step', pos: [...lab.rat.pos], radius: stepRadius('tile', 'walk', 1, 1.1), surface: 'tile', source: 'player' });
        }
        lab.step();
        sample();
      }
    }
    const ev = lab.sleepEvents();
    expect(ev.some((e) => e.phase === 'stir')).toBe(true);
    expect(ev.some((e) => e.phase === 'wake')).toBe(false);
    expect(max).toBeGreaterThanOrEqual(SLEEPER.wake.stir);
    expect(max).toBeLessThan(SLEEPER.wake.wake);
    expect(lab.bather().sleep?.phase).toBe('stirred');
    // Left alone he calms back into deep sleep.
    lab.run(5);
    expect(lab.bather().sleep?.phase).toBe('asleep');
    expect(lab.sleepEvents().some((e) => e.phase === 'calm')).toBe(true);
  });

  it('a sprint passing within 2 m wakes him (1.9 m); a sprint 3.2 m off does not', () => {
    const far = makeLab({ attendant: false });
    far.run(0.5);
    far.walk([3.2, 0, -3], [3.2, 0, 3], 'sprint', 2.6);
    expect(far.sleepEvents().some((e) => e.phase === 'wake')).toBe(false);
    const lab = makeLab({ attendant: false });
    lab.run(0.5);
    lab.walk([1.9, 0, -3], [1.9, 0, 3], 'sprint', 2.6);
    const wake = lab.sleepEvents().find((e) => e.phase === 'wake');
    expect(wake).toBeTruthy();
    expect(wake?.by).toBe('step');
    expect(wake?.dist ?? 9).toBeLessThanOrEqual(2.6);
    expect(lab.bather().sleep?.phase).toBe('awake');
    // He sits up: the suspicious bark, his cone on, the 6 s look.
    expect(lab.events.some((e) => e.type === 'ai:state' && (e.data as GameEvents['ai:state']).to === 'suspicious' && (e.data as GameEvents['ai:state']).archetype === 'bather')).toBe(true);
    expect(lab.bather().sleep?.look ?? 0).toBeGreaterThan(3);
    expect(lab.bather().sleep?.look ?? 9).toBeLessThanOrEqual(SLEEPER.look);
  });

  it('a knock 2.8 m away wakes him at once', () => {
    const lab = makeLab({ attendant: false });
    lab.run(0.3);
    lab.bus.emit('noise:emit', { kind: 'knock', pos: [2.8, 0, -0.2], radius: knockRadius(0.6, 'tile'), surface: 'tile', source: 'prop:can' });
    expect(lab.sleepEvents().find((e) => e.phase === 'wake')?.by).toBe('knock');
  });

  it('P7-162: a source only zone masks the noises made in it, not the sleeper sitting in it', () => {
    const knock = (zone: MaskingZone): boolean => {
      const lab = makeLab({ attendant: false, masking: [zone] });
      lab.run(0.3);
      lab.bus.emit('noise:emit', { kind: 'knock', pos: [2.8, 0, -0.2], radius: knockRadius(0.6, 'tile'), surface: 'tile', source: 'prop:can' });
      return lab.sleepEvents().some((e) => e.phase === 'wake');
    };
    // A conveyor's hum that covers the bench but not the can: it masks noises made on the belt only, so the knock still wakes him.
    expect(knock({ id: 'belt', center: [0, 0, 0], radius: 1, factor: 0.2, at: 'source' })).toBe(true);
    // The same zone round the can: the knock is drowned and he sleeps on.
    expect(knock({ id: 'belt', center: [2.8, 0, -0.2], radius: 1, factor: 0.2, at: 'source' })).toBe(false);
    // A listener zone round the bench still masks what he hears.
    expect(knock({ id: 'hum', center: [0, 0, 0], radius: 1, factor: 0.2 })).toBe(false);
  });
});

describe('a woken bather looks round, shouts at the rat and calls the attendant', () => {
  it('sees a walking rat 2 m away in the light: shouts (alert bark, a 4 m noise, detected), the attendant walks to the spot; dozes off after 6 s', () => {
    const lab = makeLab();
    lab.run(1);
    expect(lab.attendant().work?.kind).toBe('sweep');
    lab.guards.wakeSleeper('bather');
    const t0 = lab.now();
    // The rat walks back and forth 2 m in front of him (he faces -z), lit.
    lab.rat.pos = [-0.6, 0, -2];
    lab.rat.movement = 'walk';
    let shoutAt = -1;
    for (let i = 0; i < 6 / DT && shoutAt < 0; i++) {
      lab.rat.pos = [-0.6 + 1.2 * Math.abs(Math.sin(i * DT * 0.8)), 0, -2];
      lab.step();
      if (lab.sleepEvents().some((e) => e.phase === 'shout')) shoutAt = lab.now();
    }
    expect(shoutAt).toBeGreaterThan(t0);
    expect(shoutAt - t0).toBeLessThan(SLEEPER.look);
    const shout = lab.sleepEvents().find((e) => e.phase === 'shout');
    expect(shout?.called).toBe('attendant');
    const noise = lab.events.find((e) => e.type === 'noise:emit' && (e.data as GameEvents['noise:emit']).kind === 'shout')?.data as GameEvents['noise:emit'];
    expect(noise.radius).toBe(4);
    expect(noise.source).toBe('human:bather');
    expect(lab.events.some((e) => e.type === 'mission:event' && (e.data as { type: string }).type === 'detected')).toBe(true);
    expect(lab.events.some((e) => e.type === 'ai:state' && (e.data as GameEvents['ai:state']).to === 'alert' && (e.data as GameEvents['ai:state']).id === 'bather')).toBe(true);
    // The attendant leaves her scrubbing for the spot.
    const spot = shout?.at as Vec3Tuple;
    const d0 = Math.hypot(lab.attendant().pos[0] - spot[0], lab.attendant().pos[2] - spot[2]);
    lab.rat.present = false;
    lab.run(3);
    const a = lab.attendant();
    expect(['investigate', 'suspicious']).toContain(a.state);
    const d1 = Math.hypot(a.pos[0] - spot[0], a.pos[2] - spot[2]);
    expect(d1).toBeLessThan(d0 - 1.5);
    // He dozes off once his 6 s look is over (the shout does not keep him up).
    lab.run(4);
    expect(lab.bather().sleep?.phase).toBe('asleep');
    expect(lab.sleepEvents().some((e) => e.phase === 'doze')).toBe(true);
  });

  it('a rat beyond his 4 m seated cone is not seen while he looks round', () => {
    const lab = makeLab({ attendant: false });
    lab.run(0.5);
    lab.guards.wakeSleeper('bather');
    lab.rat.pos = [0, 0, -4.6];
    lab.rat.movement = 'walk';
    lab.run(5.5);
    expect(lab.sleepEvents().some((e) => e.phase === 'shout')).toBe(false);
    expect(lab.bather().meter).toBe(0);
  });
});

describe('snores mask what everyone hears near a snorer', () => {
  it('a noise within 1 m of the snoring bather carries 0.6 of its radius to the attendant; 1.2 m from him it carries in full', () => {
    const lab = makeLab();
    lab.run(0.2);
    expect(lab.guards.snoreFactor([0.8, 0, 0.2])).toBeCloseTo(0.6, 5);
    expect(lab.guards.snoreFactor([1.2, 0, 0])).toBe(1);
    // The attendant scrubs 4.5 m east: a 4.2 m noise 0.85 m from the snorer (3.9 m from her) is masked to 2.5 m (her ears x0.85
    // make it 2.1 m): not heard. The same noise 1.4 m from him (3.2 m from her) reaches her at 3.6 m: heard.
    const a0 = lab.attendant().meter;
    lab.bus.emit('noise:emit', { kind: 'skid', pos: [0.6, 0, -0.6], radius: 4.2, surface: 'tile', source: 'player' });
    lab.step();
    expect(lab.attendant().meter).toBe(a0);
    lab.bus.emit('noise:emit', { kind: 'skid', pos: [1.3, 0, -0.6], radius: 4.2, surface: 'tile', source: 'player' });
    lab.step();
    expect(lab.attendant().meter).toBeGreaterThan(a0);
  });

  it('awake he does not snore (no masking), asleep again he does', () => {
    const lab = makeLab({ attendant: false });
    lab.run(0.2);
    expect(lab.bather().sleep?.snoring).toBe(true);
    lab.guards.wakeSleeper('bather');
    lab.step();
    expect(lab.bather().sleep?.snoring).toBe(false);
    expect(lab.guards.snoreFactor([0.5, 0, 0])).toBe(1);
  });
});
