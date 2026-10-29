import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../core/events';
import { InputManager } from '../../core/input';
import { initRapier } from '../../physics/rapier';
import { PhysicsWorld } from '../../physics/world';
import { boxFromBounds } from '../../physics/colliders';
import { PropWorld } from '../../systems/props';
import { WaterZones } from '../../systems/water';
import { waterZonesOf, type FlowSpec } from '../../systems/currents';
import { newStamina } from '../../systems/stamina';
import { stepSwimStamina } from './swim';
import { forwardOf, PlayerSystem, rightOf } from './player';
import { MOVE, setMovePreset } from './moveTuning';

/**
 * P5-005 currents with the real player, Rapier and input, headless (Weighty): a 6 m channel (bed y -0.35, surface -0.06)
 * split into a 0.4 m/s and a 0.8 m/s current flowing east, and a shallow 0.03 m current on a dry floor beside it.
 * Swimming west (upstream): 0.55 against 0.4 moves on at about 0.15 m/s, against 0.8 is carried back at about 0.25,
 * the sprint swim 0.8 against 0.8 holds; a still swimmer drifts at the current's speed; a rat standing in a shallow current
 * is not pushed; a stroke in a current is heard at x0.5.
 */
beforeAll(async () => {
  await initRapier();
  setMovePreset('weighty');
});

const SURF = -0.06;
const FLOWS: FlowSpec[] = [
  { id: 'slow', min: [-3, -0.9], max: [0, 0.9], floorY: -0.35, surface: SURF, dir: [1, 0], speed: 0.4 },
  { id: 'fast', min: [0, -0.9], max: [3, 0.9], floorY: -0.35, surface: SURF, dir: [1, 0], speed: 0.8 },
  // A shallow sheet (0.03 m) over the dry floor north of the channel.
  { id: 'shallow', min: [-3, 1.2], max: [3, 2.4], floorY: 0, surface: 0.03, dir: [1, 0], speed: 0.6 },
];

function rig(at: Vec3Tuple, yaw: number) {
  const phys = new PhysicsWorld();
  phys.addStatics([
    boxFromBounds([-4, -0.6, -0.9], [4, -0.35, 0.9], { tag: 'bed', surface: 'concrete' }),
    boxFromBounds([-4, -0.6, 0.9], [4, 0, 3], { tag: 'bank_n', surface: 'concrete' }),
    boxFromBounds([-4, -0.6, -3], [4, 0, -0.9], { tag: 'bank_s', surface: 'concrete' }),
  ]);
  const input = new InputManager();
  const bus = new EventBus<GameEvents>();
  const props = new PropWorld(phys, bus, new THREE.Group());
  const water = new WaterZones(waterZonesOf([], FLOWS));
  const noises: Array<GameEvents['noise:emit']> = [];
  bus.on('noise:emit', (e) => noises.push(e));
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
  return { player, input, tick, stick, noises };
}

const floatY = SURF - MOVE.swim.float;

/** Swims west (upstream) from `x` for 3 s; the mean east-west speed from 1.5 s to 3 s (+ west, upstream). */
function swimAgainst(x: number, sprint: boolean): number {
  const r = rig([x, floatY, 0], -Math.PI / 2);
  r.tick(20);
  expect(r.player.snapshot().mode).toBe('swim');
  r.input.inject('sprint', sprint);
  r.stick([-1, 0]);
  r.tick(90);
  const a = r.player.snapshot().pos[0];
  r.tick(90);
  const b = r.player.snapshot().pos[0];
  expect(r.player.snapshot().mode).toBe('swim');
  return (a - b) / 1.5;
}

describe('currents (P5-005) with the real player', () => {
  it('swimming against 0.4 m/s moves on at swim minus flow (about 0.15 m/s)', () => {
    const v = swimAgainst(-1.0, false);
    expect(v).toBeGreaterThan(0.12);
    expect(v).toBeLessThan(0.17);
  });

  it('swimming against 0.8 m/s does not move on: carried back at about 0.25 m/s', () => {
    const v = swimAgainst(1.0, false);
    expect(v).toBeLessThan(-0.21);
    expect(v).toBeGreaterThan(-0.28);
  });

  it('the sprint swim (0.8) against 0.8 m/s holds its place', () => {
    const v = swimAgainst(1.5, true);
    expect(Math.abs(v)).toBeLessThan(0.03);
  });

  it('a still swimmer is pushed along the current at its speed', () => {
    const r = rig([-2.5, floatY, 0], 0);
    r.tick(80);
    const a = r.player.snapshot().pos[0];
    r.tick(60);
    const b = r.player.snapshot().pos[0];
    expect(b - a).toBeGreaterThan(0.37);
    expect(b - a).toBeLessThan(0.41);
  });

  it('a rat standing in a shallow current (under 0.08 m) is not pushed', () => {
    const r = rig([0, 0, 1.8], 0);
    r.tick(120);
    const s = r.player.snapshot();
    expect(s.mode).toBe('ground');
    expect(Math.abs(s.pos[0])).toBeLessThan(0.005);
    expect(Math.hypot(s.waterCarry[0], s.waterCarry[1])).toBeLessThan(1e-3);
  });

  it('a paddle stroke in a current is heard at x0.5 (0.3 m instead of 0.6 m)', () => {
    const r = rig([-2.5, floatY, 0], Math.PI / 2);
    r.tick(20);
    r.stick([0, 1]);
    r.tick(120);
    const strokes = r.noises.filter((n) => n.source === 'player' && n.surface === 'water');
    expect(strokes.length).toBeGreaterThan(2);
    for (const n of strokes) expect(n.radius).toBeCloseTo(MOVE.swim.noise * 0.5, 6);
  });

  it('the swim stamina rule is unchanged: 6 a second swimming, 15 sprinting, a pip every 2 s at 0', () => {
    const s = newStamina();
    const c = { drownT: 0 };
    for (let i = 0; i < 60; i++) stepSwimStamina(s, c, { dt: 1 / 60, sprint: false });
    expect(s.value).toBeCloseTo(1 - MOVE.swim.drain, 6);
    expect(MOVE.swim.drain).toBe(0.06);
    for (let i = 0; i < 60; i++) stepSwimStamina(s, c, { dt: 1 / 60, sprint: true });
    expect(s.value).toBeCloseTo(1 - 0.06 - 0.15, 6);
    s.value = 0;
    let pips = 0;
    for (let i = 0; i < 60 * 4; i++) if (stepSwimStamina(s, c, { dt: 1 / 60, sprint: false }).pip) pips++;
    expect(pips).toBe(2);
    expect(MOVE.swim.speed).toBe(0.55);
    expect(MOVE.swim.sprint).toBe(0.8);
  });
});
