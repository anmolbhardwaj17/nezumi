import { describe, expect, it, vi } from 'vitest';
import { EventBus, type GameEvents } from '../../core/events';
import { Guard, SEAT } from './guard';
import { guardLookKey } from './guard';
import { resolveSpawn, type ActorSpawn } from './spawn';

vi.setConfig({ testTimeout: 30_000 });

// P2-034: a guard on a seat (M10's night cook drinking at the counter): he sits while calm at home, keeps his senses (with
// his eyes lower), swivels to the seat's yaw, gets up when something makes him suspicious and sits down again once home.
const COOK: ActorSpawn = { id: 'cook', archetype: 'night_cook', at: 'stool', bareHands: true };
const anchor = (name: string): { pos: [number, number, number]; yaw: number } | null => (name === 'stool' ? { pos: [0, 0, 0], yaw: Math.PI } : null);
const SEATED = { pos: [0, 0, 0] as [number, number, number], yaw: Math.PI, seat: 0.47, counter: 0.9, footZ: 0.22, handZ: 0.5 };
const quiet = { player: () => null, light: () => 0, occluded: () => false, masking: () => [] };
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

const make = (): Guard => {
  const { spawn } = resolveSpawn(COOK, anchor);
  if (!spawn) throw new Error('spawn did not resolve');
  return new Guard(spawn, new EventBus<GameEvents>(), null, null, null);
};

describe('a guard on a seat (P2-034)', () => {
  it('sits while calm at home: the sit pose, his eyes lower, swivelling to a new yaw on the stool', () => {
    const g = make();
    expect(g.sit(SEATED)).toBe(true);
    for (let i = 0; i < 30; i++) g.step(1 / 60, quiet);
    expect(g.info().seated).toBe(true);
    expect(g.actor.anim.state).toBe('sit');
    expect(g.senses().eyeHeight).toBeCloseTo(SEATED.seat + SEAT.eye);
    // A new yaw swivels him on the spot, at the seat's rate.
    g.sit({ ...SEATED, yaw: 0.8 });
    for (let i = 0; i < 60; i++) g.step(1 / 60, quiet);
    const mid = g.info().bodyYaw;
    expect(Math.abs(wrap(mid - Math.PI))).toBeGreaterThan(1.2);
    for (let i = 0; i < 120; i++) g.step(1 / 60, quiet);
    expect(Math.abs(wrap(g.info().bodyYaw - 0.8))).toBeLessThan(0.05);
    expect(g.info().pos).toEqual([0, 0, 0]);
    expect(g.actor.anim.state).toBe('sit');
    g.dispose();
  });

  it('sees a rat by his cup while seated, gets up once suspicious, and is up while not calm', () => {
    const g = make();
    g.sit(SEATED);
    for (let i = 0; i < 10; i++) g.step(1 / 60, quiet);
    // A rat walking on the counter 0.5 m in front of his face, in a lit spot.
    const rat = { pos: [0.1, 0.9, -0.55] as [number, number, number], movement: 'walk' as const, hidden: false, scale: 1, reared: false };
    const lit = { player: () => rat, light: () => 1, occluded: () => false, masking: () => [] };
    let up = false;
    for (let i = 0; i < 180 && !up; i++) {
      g.step(1 / 60, lit);
      up = g.info().state !== 'idle';
    }
    expect(up).toBe(true);
    for (let i = 0; i < 10; i++) g.step(1 / 60, lit);
    expect(g.info().seated).toBe(false);
    expect(g.actor.anim.state).not.toBe('sit');
    // His eyes are a standing man's again.
    expect(g.senses().eyeHeight).toBeGreaterThan(1.4);
    g.dispose();
  });

  it('a seat taken away stands him up; the bare handed look keys apart from the cook with his mop', () => {
    const g = make();
    g.sit(SEATED);
    for (let i = 0; i < 10; i++) g.step(1 / 60, quiet);
    expect(g.info().seated).toBe(true);
    g.sit(null);
    for (let i = 0; i < 10; i++) g.step(1 / 60, quiet);
    expect(g.info().seated).toBeUndefined();
    expect(g.actor.anim.state).not.toBe('sit');
    expect(guardLookKey(COOK)).not.toBe(guardLookKey({ ...COOK, bareHands: false }));
    expect(g.actor.model.variant.holdR?.item).toBeUndefined();
    g.dispose();
  });
});
