import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../core/events';
import { initRapier } from '../../physics/rapier';
import { PhysicsWorld } from '../../physics/world';
import { boxFromBounds } from '../../physics/colliders';
import type { DamageResult } from '../../systems/health';
import { bossSegments } from './gonzoHealth';
import { BossHost, SHIRO_NAME, type BossHostEnv } from './bossHost';
import { ShiroBossActor, type ShiroFoe } from './shiroActor';
import { SHIRO_BOSS } from './shiroTuning';
import { pinLength, pinOver } from './shiroWill';
import { isKnownWord } from '../../world/signage/words';
import { isShiroBossSpawn, type ActorSpawn } from '../ai/spawn';

// P6-028: Shiro headless on a flat roof: the bar, the pin through the damage API, the slam's stun, the tells, the ring, ActorSpawn kind shiro_boss
// through BossHost.

const DT = 1 / 60;

beforeAll(async () => {
  await initRapier();
});

function makeEnv(foeAt: Vec3Tuple | null, o: { blocked?: boolean } = {}) {
  const physics = new PhysicsWorld();
  physics.addStatics([boxFromBounds([-6, -0.2, -6], [6, 0, 6])]);
  physics.step();
  const bus = new EventBus<GameEvents>();
  const events: Array<{ type: string; data: Record<string, unknown> }> = [];
  bus.on('shiro:boss', (e) => void events.push({ type: e.type, data: e.data }));
  const foe: ShiroFoe | null = foeAt ? { pos: foeAt, yaw: 0, grounded: true, out: false } : null;
  const damage: Array<{ n: number; source: string }> = [];
  const held: boolean[] = [];
  let press = false;
  const env = {
    bus,
    physics,
    scene: new THREE.Scene(),
    foe: () => foe,
    damage: (n: number, source: string): DamageResult => {
      damage.push({ n, source });
      return (o.blocked ? { applied: 0, blocked: 'invulnerable', pips: 3, max: 3, knockout: false } : { applied: n, blocked: null, pips: 3 - n, max: 3, knockout: false }) as DamageResult;
    },
    pinHaru: (on: boolean) => void held.push(on),
    struggle: () => press,
  };
  return { env, events, damage, held, foe, press: (v: boolean) => (press = v) };
}

function lab(foeAt: Vec3Tuple | null, o: { blocked?: boolean } = {}) {
  const e = makeEnv(foeAt, o);
  const s = new ShiroBossActor({ at: [0, 0, 0], yaw: 0, fight: true }, e.env);
  const run = (sec: number): void => {
    for (let i = 0, n = Math.round(sec * 60); i < n; i++) s.step(DT);
  };
  return { ...e, s, run };
}

const count = (ev: Array<{ type: string }>, t: string): number => ev.filter((x) => x.type === t).length;

describe('the bar is his will', () => {
  it('3 segments, right one first; a tick never spills into the next segment', () => {
    const { s } = lab(null);
    expect(s.info().will).toMatchObject({ bars: 3, segments: 3, max: 9 });
    expect(bossSegments(s.will.ticks, s.will.bars, s.will.perBar).map((x) => x.fill)).toEqual([1, 1, 1]);
    s.loseWill(1);
    expect(bossSegments(s.will.ticks, s.will.bars, s.will.perBar).map((x) => Number(x.fill.toFixed(2)))).toEqual([1, 1, 0.67]);
    s.loseWill(5);
    expect(s.will.ticks).toBe(6);
    expect(s.info().will.segments).toBe(2);
    s.setWill(3);
    expect(bossSegments(s.will.ticks, s.will.bars, s.will.perBar).map((x) => x.fill)).toEqual([1, 0, 0]);
    expect(s.info().will.segments).toBe(1);
  });
  it('the hud shows Shiro and 白, as his will, while the fight is on', () => {
    expect(isKnownWord(SHIRO_NAME.ja)).toBe(true);
    const e = makeEnv(null);
    const host = new BossHost({ ...e.env, addTarget: () => () => undefined, warm: () => undefined, anchor: () => null } as unknown as BossHostEnv);
    expect(host.hud()).toBeNull();
    const s = host.spawnShiro({ at: [0, 0, 0], yaw: 0 });
    expect(host.hud()).toBeNull();
    s.fightOn = true;
    expect(host.hud()).toMatchObject({ name: 'Shiro', ja: '白', label: 'Will', bars: 3, perBar: 3, ticks: 9, stunned: false });
    host.dispose();
  });
});

describe('the pin', () => {
  it('the clock: 1.5 s, 0.8 s with a struggle press', () => {
    expect(pinLength(null)).toBe(1.5);
    expect(pinLength(0.1)).toBe(0.8);
    expect(pinLength(1.1)).toBeCloseTo(1.1);
    expect(pinOver(0.79, 0.1)).toBe(false);
    expect(pinOver(0.8, 0.1)).toBe(true);
    expect(pinOver(1.49, null)).toBe(false);
    expect(pinOver(1.5, null)).toBe(true);
  });
  it('costs 1 pip through the damage API and holds Haru 1.5 s', () => {
    const { s, damage, held, run, events } = lab([0, 0, 0.22]);
    expect(s.pinNow()).toBe(true);
    expect(damage).toEqual([{ n: 1, source: 'pin:shiro' }]);
    expect(s.currentAct).toBe('pin');
    run(1.45);
    expect(s.info().pin).not.toBeNull();
    expect(held.every((h) => h)).toBe(true);
    run(0.1);
    expect(s.info().pin).toBeNull();
    expect(held[held.length - 1]).toBe(false);
    expect(events.find((e) => e.type === 'pin_end')?.data['t']).toBeCloseTo(1.5, 1);
    run(SHIRO_BOSS.pin.release + 0.05);
    expect(s.currentAct).toBe('idle');
  });
  it('a struggle press lets go at 0.8 s', () => {
    const { s, run, press, events } = lab([0, 0, 0.22]);
    s.pinNow();
    run(0.2);
    press(true);
    run(0.1);
    press(false);
    run(0.45);
    expect(s.info().pin).not.toBeNull();
    run(0.1);
    expect(s.info().pin).toBeNull();
    expect(events.find((e) => e.type === 'pin_end')?.data['t']).toBeCloseTo(0.8, 1);
  });
  it('a held button is no press: it must come down in the pin', () => {
    const { s, run, press } = lab([0, 0, 0.22]);
    press(true);
    s.pinNow();
    run(1.0);
    expect(s.info().pin?.press).toBeNull();
    expect(s.info().pin).not.toBeNull();
  });
  it("a dodge's invulnerable window beats the pin", () => {
    const { s, events } = lab([0, 0, 0.22], { blocked: true });
    expect(s.pinNow()).toBe(false);
    expect(s.currentAct).toBe('idle');
    expect(count(events, 'pin_miss')).toBe(1);
  });
});

describe('the moves', () => {
  it('a slam is down 2.5 s: the reel, then the stun, then up', () => {
    const { s, run, events } = lab(null);
    s.slam('leg_nw');
    expect(s.stunned()).toBe(true);
    expect(s.currentAct).toBe('slam');
    run(SHIRO_BOSS.slam.reel + 0.05);
    expect(s.currentAct).toBe('stun');
    run(1.8);
    expect(s.stunned()).toBe(true);
    run(0.15);
    expect(s.stunned()).toBe(false);
    expect(s.currentAct).toBe('idle');
    expect(count(events, 'slam')).toBe(1);
    expect(count(events, 'stunned')).toBe(1);
  });
  it('the pounce: 0.8 s of tell with the ring, then the leap; Haru in the ring is pinned', () => {
    const { s, run, damage, events } = lab([0, 0, 1.2]);
    expect(s.pounce([0, 0, 1.2])).toBe(true);
    run(0.75);
    s.sync(1);
    expect(s.info().phase).toBe('tell');
    expect(s.info().fx.ring).toBeGreaterThan(0);
    expect(count(events, 'leap')).toBe(0);
    run(0.1);
    expect(count(events, 'leap')).toBe(1);
    run(0.8);
    expect(events.find((e) => e.type === 'land')?.data['hit']).toBe(true);
    expect(damage).toHaveLength(1);
    expect(s.currentAct).toBe('pin');
    // Fore paws on the ring's centre: the feet stop short of it.
    expect(s.feet[2]).toBeCloseTo(1.2 - SHIRO_BOSS.pounce.pawAhead, 1);
  });
  it('the pounce misses a rat out of the ring', () => {
    const { s, run, damage, events } = lab([0.6, 0, 1.2]);
    s.pounce([0, 0, 1.2]);
    run(2.2);
    expect(events.find((e) => e.type === 'land')?.data['hit']).toBe(false);
    expect(damage).toHaveLength(0);
    expect(s.currentAct).toBe('idle');
  });
  it('reach: 1.8 m, 1.5x with a gust (the ring shows it)', () => {
    const a = lab(null);
    a.s.pounce([0, 0, 5]);
    expect(a.s.info().aim?.[2]).toBeCloseTo(1.8);
    const b = lab(null);
    b.s.pounce([0, 0, 5], { gust: true });
    expect(b.s.info().aim?.[2]).toBeCloseTo(2.7);
  });
  it('a pounce into steel is a slam', () => {
    const { s, run, events, damage } = lab(null);
    s.pounce([0, 0, 1.5], { into: { id: 'mast', x: 0, z: 1.5, r: 0.07 } });
    run(1.5);
    expect(events.find((e) => e.type === 'slam')?.data['post']).toBe('mast');
    expect(s.stunned()).toBe(true);
    expect(damage).toHaveLength(0);
  });
  it('the swipe: 0.8 s of tell, then a 0.6 m arc', () => {
    const { s, run, damage, events } = lab([0.1, 0, 0.5]);
    s.swipe();
    run(0.78);
    expect(s.info().phase).toBe('tell');
    expect(damage).toHaveLength(0);
    run(0.2);
    expect(count(events, 'strike')).toBe(1);
    expect(damage).toHaveLength(1);
  });
  it('a swipe misses behind him and past 0.6 m', () => {
    const a = lab([0, 0, -0.4]);
    a.s.swipe(0);
    a.run(1.6);
    expect(a.damage).toHaveLength(0);
    const b = lab([0, 0, 1.0]);
    b.s.swipe(0);
    b.run(1.6);
    expect(b.damage).toHaveLength(0);
  });
  it('the slip ends hanging by the claws; the tail hold; pulled up, he walks away and leaves the bell', () => {
    const { s, run, events } = lab(null);
    s.slip([0.5, 0, 0]);
    run(SHIRO_BOSS.slip.time + 0.1);
    expect(s.currentAct).toBe('hang_claws');
    expect(s.feet[0]).toBeCloseTo(0.5, 2);
    s.hangTail();
    run(0.6);
    expect(s.currentAct).toBe('hang_tail');
    s.pullUp([0.5, 0, 0]);
    run(SHIRO_BOSS.pullUp.time + 0.1);
    expect(count(events, 'pulled_up')).toBe(1);
    expect(s.feet[0]).toBeLessThan(0.5);
    expect(s.feet[1]).toBeCloseTo(0, 2);
    s.sit(0);
    run(0.5);
    expect(s.currentAct).toBe('sit');
    s.walkAway([0, 0, 3]);
    run(0.8);
    expect(s.info().bellOff).toBe(true);
    expect(count(events, 'bell')).toBe(1);
    s.sync(1);
    expect(s.info().fx.bell).toBe(true);
    run(4);
    expect(count(events, 'gone')).toBe(1);
  });
  it('a missed window: from the claws he hauls back over the lip and stands inside it, ready to slip again', () => {
    const { s, run, events } = lab(null);
    s.slip([0.5, 0, 0]);
    run(SHIRO_BOSS.slip.time + 0.1);
    s.climbBack([0.5, 0, 0]);
    run(SHIRO_BOSS.climbBack.time + 0.1);
    expect(count(events, 'climbed_back')).toBe(1);
    expect(s.currentAct).toBe('ambush');
    expect(s.feet[0]).toBeLessThan(0.5 - SHIRO_BOSS.pullUp.in + 0.02);
    s.slip([0.5, 0, 0]);
    run(SHIRO_BOSS.slip.time + 0.1);
    expect(s.currentAct).toBe('hang_claws');
  });
  it('a let go: he drops to the frame, lands once and stands there', () => {
    const { s, run, events } = lab(null);
    s.slip([0.5, 0, 0]);
    run(SHIRO_BOSS.slip.time + 0.1);
    s.hangTail();
    run(0.5);
    const to: Vec3Tuple = [1.0, -0.2, 0];
    s.drop(to);
    run(SHIRO_BOSS.drop.time / 2);
    expect(s.feet[1]).toBeGreaterThan(-0.2);
    run(SHIRO_BOSS.drop.time / 2 + SHIRO_BOSS.drop.land + 0.1);
    expect(count(events, 'landed')).toBe(1);
    expect(s.currentAct).toBe('idle');
    expect(s.feet[1]).toBeCloseTo(-0.2, 2);
    expect(s.feet[0]).toBeCloseTo(1.0, 2);
  });
  it('reset clears every move and clock', () => {
    const { s, run } = lab([0, 0, 0.22]);
    s.pinNow();
    run(0.3);
    s.loseWill(4);
    s.reset([1, 0, 1], 0.5);
    expect(s.info()).toMatchObject({ act: 'idle', phase: 'hold', pin: null, aim: null, bellOff: false });
    expect(s.will.ticks).toBe(9);
    expect(s.feet[0]).toBeCloseTo(1);
  });
  it('the same steps give the same pose', () => {
    const a = lab(null);
    const b = lab(null);
    for (const x of [a, b]) {
      x.s.slam();
      x.run(1.1);
    }
    expect(a.s.feet).toEqual(b.s.feet);
    expect(a.s.info().t).toBe(b.s.info().t);
  });
});

describe('ActorSpawn kind shiro_boss', () => {
  it('goes through BossHost', () => {
    const spec: ActorSpawn = { kind: 'shiro_boss', id: 'shiro', at: 'roof_edge', fight: true };
    expect(isShiroBossSpawn(spec)).toBe(true);
    const e = makeEnv(null);
    const warmed: number[] = [];
    const host = new BossHost({ ...e.env, addTarget: () => () => undefined, warm: (o: readonly THREE.Object3D[]) => void warmed.push(o.length), anchor: (n: string) => (n === 'roof_edge' ? { pos: [1, 0, 2] as Vec3Tuple, yaw: 0.5 } : null) } as unknown as BossHostEnv);
    if (!isShiroBossSpawn(spec)) throw new Error('kind');
    const s = host.spawnShiroFrom(spec);
    expect(s?.id).toBe('shiro');
    expect(host.shiro).toBe(s);
    expect(s?.fightOn).toBe(true);
    expect(s?.feet[0]).toBeCloseTo(1);
    expect(warmed).toEqual([4]);
    expect(host.spawnShiroFrom({ id: 'x', at: 'nowhere' })).toBeNull();
    // Stepped and drawn by the host; one at a time.
    host.step(DT);
    host.sync(1, DT);
    host.shiroCommand({ op: 'spawn', at: [0, 0, 0], yaw: 0, id: 'second' });
    expect(host.shiro?.id).toBe('second');
    host.shiroCommand({ op: 'remove' });
    expect(host.shiro).toBeNull();
    host.dispose();
  });
  it('debug ops: spawn, pose, slam, pin', () => {
    const e = makeEnv([0, 0, 0.22]);
    const host = new BossHost({ ...e.env, addTarget: () => () => undefined, warm: () => undefined, anchor: () => null } as unknown as BossHostEnv);
    expect(host.shiroCommand({ op: 'pin' })).toEqual({ error: 'no shiro_boss' });
    host.shiroCommand({ op: 'spawn', at: [0, 0, 0], yaw: 0 });
    const held = host.shiroCommand({ op: 'pose', pose: 'pounce', to: [0, 0, 1.2], t: 0.4 }) as { act: string; phase: string; frozen: boolean };
    expect(held).toMatchObject({ act: 'pounce', phase: 'tell', frozen: true });
    expect((host.shiroCommand({ op: 'pose', pose: 'nonsense' }) as { error: string }).error).toContain('pose must be one of');
    host.shiroCommand({ op: 'thaw' });
    host.shiroCommand({ op: 'slam' });
    expect((host.shiroCommand({}) as { act: string }).act).toBe('slam');
    expect((host.shiroCommand({ op: 'pin' }) as { landed: boolean }).landed).toBe(true);
    host.shiroCommand({ op: 'will', segments: 2 });
    expect(host.hud()).toBeNull();
    host.shiroCommand({ op: 'fight', on: true });
    expect(host.hud()?.ticks).toBe(6);
    host.dispose();
  });
});
