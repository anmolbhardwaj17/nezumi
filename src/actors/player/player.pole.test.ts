import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { EventBus, type GameEvents } from '../../core/events';
import { InputManager } from '../../core/input';
import { boxFromBounds, type ColliderDesc } from '../../physics/colliders';
import { initRapier } from '../../physics/rapier';
import { PhysicsWorld } from '../../physics/world';
import { CLIMB, POLE, type ClimbPole } from '../../systems/climb';
import { PropWorld } from '../../systems/props';
import { PlayerSystem } from './player';
import type { VerbContext } from './verbs';

beforeAll(async () => {
  await initRapier();
});

/**
 * P2-062: the player on a free standing pole (TECH.md "Traversal", Pole climb), headless with real Rapier and input: a
 * 1.2 m pole 0.3 m in front of the start, on its own cylinder collider.
 */
const R = 0.012;
const pole: ClimbPole = { id: 'pole', kind: 'pipe', foot: [0, 0, 0.3], top: [0, 1.2, 0.3], radius: R };
const statics = (): ColliderDesc[] => [boxFromBounds([-2, -0.3, -2], [2, 0, 3], { tag: 'floor', surface: 'tile' }), { shape: 'cylinder', pos: [0, 0.6, 0.3], halfHeight: 0.6, radius: R, surface: 'metal', tag: 'pole' }];

function rig() {
  const phys = new PhysicsWorld();
  phys.addStatics(statics());
  const input = new InputManager();
  const bus = new EventBus<GameEvents>();
  const modes: string[] = [];
  bus.on('player:mode', (e) => modes.push(`${e.to}:${e.reason}`));
  const props = new PropWorld(phys, bus, new THREE.Group());
  const ctx: VerbContext = { bus, climbables: [], poles: [pole], squeezeGaps: [], gnawables: [], interactables: [], props };
  const player = new PlayerSystem(phys, input, [0, 0, 0], 0, 'haru', ctx);
  const tick = (n: number): void => {
    for (let i = 0; i < n; i++) {
      input.poll(1 / 60);
      player.preStep(1 / 60);
      phys.step(1 / 60);
      props.step(1 / 60);
      player.postStep(1 / 60);
      input.endStep();
    }
  };
  tick(30);
  return { player, input, tick, modes };
}

const gap = (p: readonly number[]): number => Math.hypot((p[0] as number) - pole.foot[0], (p[2] as number) - pole.foot[2]) - R;
const angle = (p: readonly number[]): number => Math.atan2((p[0] as number) - pole.foot[0], (p[2] as number) - pole.foot[2]);

describe('pole climb (P2-062)', () => {
  it('walks up to the pole, takes it and climbs at 0.55 m/s facing its axis, CLIMB.offset off its surface', () => {
    const r = rig();
    r.input.inject('move', [0, 1]);
    r.tick(40);
    expect(r.modes).toContain('climb:climb_start');
    const a = r.player.snapshot();
    r.tick(60);
    const b = r.player.snapshot();
    expect(b.mode).toBe('climb');
    expect(b.pos[1] - a.pos[1]).toBeCloseTo(CLIMB.speedUp, 2);
    expect(gap(b.pos)).toBeCloseTo(CLIMB.offset, 3);
    // Facing the axis (+z from the south side).
    expect(Math.cos(b.yaw)).toBeGreaterThan(0.999);
    // Up to the top and no further: a free pole's top is no mantle.
    r.tick(180);
    const c = r.player.snapshot();
    expect(c.mode).toBe('climb');
    expect(c.pos[1]).toBeCloseTo(1.2, 3);
  });

  it('circles the pole at 2.5 rad/s with right held, on round past its side, still facing the axis', () => {
    const r = rig();
    r.input.inject('move', [0, 1]);
    r.tick(70);
    r.input.inject('move', [1, 0]);
    r.tick(3);
    const a = r.player.snapshot();
    r.tick(60);
    const b = r.player.snapshot();
    expect(b.mode).toBe('climb');
    let d = angle(b.pos) - angle(a.pos);
    d = Math.atan2(Math.sin(d), Math.cos(d));
    expect(Math.abs(d)).toBeCloseTo(POLE.circle, 1);
    // The way is latched: half a turn on, it has not stopped at the side.
    r.tick(60);
    const c = r.player.snapshot();
    let e = angle(c.pos) - angle(b.pos);
    e = Math.atan2(Math.sin(e), Math.cos(e));
    expect(Math.sign(e)).toBe(Math.sign(d));
    expect(Math.abs(e)).toBeGreaterThan(2);
    // Facing the axis wherever it is.
    const toAxis = Math.atan2(pole.foot[0] - c.pos[0], pole.foot[2] - c.pos[2]);
    expect(Math.cos(c.yaw - toAxis)).toBeGreaterThan(0.999);
    expect(gap(c.pos)).toBeCloseTo(CLIMB.offset, 3);
  });

  it('sneak slides down at 1.5 m/s and steps off at the foot', () => {
    const r = rig();
    r.input.inject('move', [0, 1]);
    r.tick(100);
    r.input.inject('move', [0, 0]);
    r.input.inject('sneak', true);
    r.tick(2);
    const a = r.player.snapshot();
    r.tick(12);
    const b = r.player.snapshot();
    expect((a.pos[1] - b.pos[1]) / (12 / 60)).toBeCloseTo(CLIMB.speedSlide, 1);
    r.tick(60);
    expect(r.modes).toContain('ground:climb_bottom');
    expect(r.player.snapshot().mode).not.toBe('climb');
  });

  it('jumps off turned away, 0.2 m up, landing 0.3 to 0.45 m out, the press spent (no double jump)', () => {
    const r = rig();
    r.input.inject('move', [0, 1]);
    r.tick(36);
    r.input.inject('move', [0, 0]);
    const from = r.player.snapshot().pos;
    r.input.inject('jump', true);
    let top = from[1];
    let landed: readonly number[] | null = null;
    for (let i = 0; i < 90 && !landed; i++) {
      r.tick(1);
      if (i === 15) r.input.inject('jump', false);
      const s = r.player.snapshot();
      top = Math.max(top, s.pos[1]);
      if (r.modes.includes('ground:land') || r.modes.some((m) => m.startsWith('ground:land'))) landed = s.pos;
    }
    expect(r.modes).toContain('air:climb_jump');
    expect(r.modes).not.toContain('air:double_jump');
    expect(top - from[1]).toBeGreaterThan(0.17);
    expect(top - from[1]).toBeLessThan(0.23);
    expect(landed).not.toBeNull();
    const out = Math.hypot((landed![0] as number) - (from[0] as number), (landed![2] as number) - (from[2] as number));
    expect(out).toBeGreaterThan(0.3);
    expect(out).toBeLessThan(0.45);
    // Turned away from the pole.
    expect(Math.cos(r.player.snapshot().yaw)).toBeLessThan(-0.9);
  });
});
