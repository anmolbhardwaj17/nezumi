import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../core/events';
import { InputManager } from '../../core/input';
import { initRapier } from '../../physics/rapier';
import { PhysicsWorld } from '../../physics/world';
import { PropWorld } from '../../systems/props';
import { WaterZones } from '../../systems/water';
import { waterZonesOf } from '../../systems/currents';
import { QUALITY_PRESETS } from '../../render/quality';
import type { BuiltRegion } from '../../world/region';
import { moveCourse } from '../../world/regions/move_course';
import { SWIM_POOL } from '../../world/regions/move_course/layout';
import { forwardOf, PlayerSystem, rightOf } from './player';
import { MOVE, setMovePreset } from './moveTuning';

/**
 * P4-012 swimming with the real player, Rapier and input, headless on the move_course swim pool (Weighty default): the
 * float, the speeds, the stamina drain, no jumps, the climb out onto the 0.12 m glass edge and not onto the 0.2 m wall,
 * the current's push, and walking in off the deck.
 */
beforeAll(async () => {
  await initRapier();
  setMovePreset('weighty');
});

let built: BuiltRegion;
beforeAll(async () => {
  built = await moveCourse.build({ quality: QUALITY_PRESETS.medium }, { time: 'night', weather: 'clear', era: 'present' });
});
afterAll(() => built?.dispose?.());

interface Rig {
  player: PlayerSystem;
  input: InputManager;
  tick: (n: number) => void;
  stick: (w: [number, number] | null) => void;
  events: Array<{ type: string; data: unknown }>;
}

function rig(at: Vec3Tuple, yaw: number): Rig {
  const phys = new PhysicsWorld();
  phys.addStatics(built.colliders);
  const input = new InputManager();
  const bus = new EventBus<GameEvents>();
  const props = new PropWorld(phys, bus, new THREE.Group());
  const water = new WaterZones(waterZonesOf(built.water, built.flows));
  const events: Array<{ type: string; data: unknown }> = [];
  bus.on('player:swim', (e) => events.push({ type: 'swim', data: e }));
  bus.on('player:mode', (e) => events.push({ type: 'mode', data: e }));
  bus.on('player:damage', (e) => events.push({ type: 'damage', data: e }));
  const player = new PlayerSystem(phys, input, at, yaw, 'haru', {
    bus,
    climbables: [],
    slides: [],
    launchers: [],
    squeezeGaps: [],
    gnawables: [],
    interactables: [],
    props,
    water: (f) => water.sample(f),
    waterSurface: (x, z) => water.surfaceAt(x, z)?.y ?? null,
  });
  player.place([...at], yaw);
  const tick = (n: number): void => {
    for (let i = 0; i < n; i++) {
      input.poll(1 / 60);
      player.preStep(1 / 60);
      phys.step(1 / 60);
      props.step(1 / 60);
      player.postStep(1 / 60);
      player.sync(1, 1 / 60);
      input.endStep();
    }
  };
  const stick = (w: [number, number] | null): void => {
    if (!w) return input.inject('move', [0, 0]);
    const r = player.rig as unknown as { moveRef: { locked: number | null }; yaw: number };
    if (r.moveRef.locked !== null) r.yaw = r.moveRef.locked;
    const f = forwardOf(r.yaw);
    const rt = rightOf(r.yaw);
    input.inject('move', [w[0] * rt[0] + w[1] * rt[1], w[0] * f[0] + w[1] * f[1]]);
  };
  return { player, input, tick, stick, events };
}

const P = SWIM_POOL;
const floatY = P.surface - MOVE.swim.float;
const start: Vec3Tuple = [P.start, floatY, P.lane];

describe('swimming (P4-012) in the move_course pool', () => {
  it('placed in 0.3 m of water the rat swims at the float height; west at 0.55 m/s, sprinting 0.8 m/s, draining 6 and 15 a second', () => {
    const r = rig(start, -Math.PI / 2);
    r.tick(20);
    expect(r.player.snapshot().mode).toBe('swim');
    expect(r.player.snapshot().pos[1]).toBeCloseTo(floatY, 3);
    // Swim west (world -x) 3 s: the speed from 1.4 s to 2.6 s.
    const speedOver = (sprint: boolean): { v: number; drain: number } => {
      r.input.inject('sprint', sprint);
      r.stick([-1, 0]);
      r.tick(Math.round(1.4 * 60));
      const a = r.player.snapshot();
      r.tick(Math.round(1.2 * 60));
      const b = r.player.snapshot();
      r.stick(null);
      r.input.inject('sprint', false);
      return { v: Math.abs(b.pos[0] - a.pos[0]) / 1.2, drain: (a.stamina - b.stamina) / 1.2 };
    };
    const swim = speedOver(false);
    expect(swim.v).toBeGreaterThan(0.53);
    expect(swim.v).toBeLessThan(0.56);
    expect(swim.drain).toBeCloseTo(0.06, 4);
    expect(r.player.snapshot().mode).toBe('swim');
    expect(Math.abs(r.player.snapshot().pos[1] - floatY)).toBeLessThan(0.002);
    const r2 = rig(start, -Math.PI / 2);
    r2.tick(20);
    r.player.place([...start], -Math.PI / 2);
    const sprint = (() => {
      r2.input.inject('sprint', true);
      r2.stick([-1, 0]);
      r2.tick(Math.round(1.0 * 60));
      const a = r2.player.snapshot();
      r2.tick(Math.round(1.0 * 60));
      const b = r2.player.snapshot();
      return { v: Math.abs(b.pos[0] - a.pos[0]), drain: a.stamina - b.stamina };
    })();
    expect(sprint.v).toBeGreaterThan(0.76);
    expect(sprint.v).toBeLessThan(0.81);
    expect(sprint.drain).toBeCloseTo(0.15, 4);
  });

  it('a jump does nothing in the water', () => {
    const r = rig(start, -Math.PI / 2);
    r.tick(20);
    r.input.inject('jump', true);
    r.tick(3);
    r.input.inject('jump', false);
    r.tick(30);
    expect(r.player.snapshot().mode).toBe('swim');
    expect(r.player.snapshot().pos[1]).toBeCloseTo(floatY, 3);
  });

  it('climbs out onto the 0.12 m glass edge (south) and not onto the 0.2 m wall (west)', () => {
    const r = rig(start, Math.PI);
    r.tick(20);
    r.stick([0, -1]);
    let out = false;
    for (let i = 0; i < 180 && !out; i++) {
      r.tick(1);
      out = r.player.snapshot().mode === 'mantle';
    }
    expect(out).toBe(true);
    r.stick(null);
    r.tick(60);
    const s = r.player.snapshot();
    expect(s.mode).toBe('ground');
    expect(s.pos[1]).toBeCloseTo(P.low, 2);
    expect(s.pos[2]).toBeLessThan(P.z0);
    const w = rig(start, -Math.PI / 2);
    w.tick(20);
    w.stick([-1, 0]);
    const modes = new Set<string>();
    for (let i = 0; i < 60 * 6; i++) {
      w.tick(1);
      modes.add(w.player.snapshot().mode);
    }
    expect([...modes]).toEqual(['swim']);
    expect(w.player.snapshot().pos[0]).toBeLessThan(P.x0 + 0.06);
  });

  it('the current along the north wall carries a still swimmer east at its 0.3 m/s', () => {
    const r = rig([P.currentStart[0], floatY, P.currentStart[1]], Math.PI);
    r.tick(70);
    const a = r.player.snapshot();
    r.tick(60);
    const b = r.player.snapshot();
    expect(b.mode).toBe('swim');
    expect(b.pos[0] - a.pos[0]).toBeGreaterThan(0.27);
    expect(b.pos[0] - a.pos[0]).toBeLessThan(0.31);
  });

  it('walks off the east deck into the water and swims; at 0 stamina it tires and loses a pip every 2 s', () => {
    const r = rig([-5.2, P.low, P.lane], -Math.PI / 2);
    r.tick(20);
    r.stick([-1, 0]);
    r.tick(120);
    const s = r.player.snapshot();
    expect(s.mode).toBe('swim');
    expect(r.events.some((e) => e.type === 'swim' && (e.data as { swimming: boolean }).swimming)).toBe(true);
    r.stick(null);
    // A full bar lasts 1 / 0.06 = 16.7 s; two pips by 21 s in.
    r.tick(60 * 21);
    expect(r.player.snapshot().swim?.tired).toBe(true);
    const pips = r.events.filter((e) => e.type === 'damage');
    expect(pips.length).toBeGreaterThanOrEqual(2);
    expect((pips[0]?.data as { source: string }).source).toBe('drown');
  });
});
