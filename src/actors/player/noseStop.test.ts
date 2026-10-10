import { beforeAll, describe, expect, it } from 'vitest';
import { boxFromBounds, type ColliderDesc } from '../../physics/colliders';
import { initRapier } from '../../physics/rapier';
import { PhysicsWorld } from '../../physics/world';
import { NOSE_STOP, noseStopTarget, stepNoseBack } from './noseStop';

beforeAll(async () => {
  await initRapier();
});

/** A world with a floor (top y 0) and `extra` statics, stepped once so queries work. */
function world(extra: ColliderDesc[]): PhysicsWorld {
  const p = new PhysicsWorld();
  p.addStatics([boxFromBounds([-2, -0.5, -2], [2, 0, 2], { tag: 'floor' }), ...extra]);
  p.step();
  return p;
}

const REACH = NOSE_STOP.neck + NOSE_STOP.head + NOSE_STOP.margin;
const target = (p: PhysicsWorld, x: number): number => noseStopTarget((o, d, m, s) => p.raycastWorld(o, d, m, s), [x, 0, 0], Math.PI / 2, 1);

describe('nose stop (P2-150)', () => {
  it('holds the body back by exactly the snout depth a wall ahead would take', () => {
    const p = world([boxFromBounds([0.5, 0, -1], [0.7, 0.4, 1], { tag: 'wall' })]);
    // Feet 0.47 m: the capsule (3 cm) touches the wall face at 0.5, the snout would be 12.6 cm in.
    expect(target(p, 0.47)).toBeCloseTo(Math.min(NOSE_STOP.maxBack, REACH + NOSE_STOP.clear - 0.03), 3);
    // Far away: nothing.
    expect(target(p, 0.2)).toBe(0);
    // In between: the snout tip just reaches the wall.
    const x = 0.5 - REACH - NOSE_STOP.clear + 0.05;
    expect(target(p, x)).toBeCloseTo(0.05, 3);
    p.dispose();
  });

  it('at a wall met at 45 degrees the head turned further toward it is kept out too', () => {
    const p = world([boxFromBounds([0.5, 0, -1], [0.7, 0.4, 1], { tag: 'wall' })]);
    const yaw = Math.PI / 4;
    const t = noseStopTarget((o, d, m, s) => p.raycastWorld(o, d, m, s), [0.44, 0, 0], yaw, 1);
    // The tip of a head turned 8 degrees toward the wall: neck along the heading, the head 53 degrees from the normal.
    const a = ((45 + 8) * Math.PI) / 180;
    const head = NOSE_STOP.head + NOSE_STOP.margin;
    const tipX = 0.44 + NOSE_STOP.neck * Math.sin(yaw) + head * Math.sin(a);
    // The clear gap lies along the ray from the feet, nearly along the normal here.
    expect(t).toBeCloseTo((tipX - 0.5) / Math.sin(yaw), 2);
    p.dispose();
  });

  it('starts from the drawn tip: a head already turned 25 degrees toward the wall needs more', () => {
    const p = world([boxFromBounds([0.5, 0, -1], [0.7, 0.4, 1], { tag: 'wall' })]);
    const ray = (o: Parameters<typeof p.raycastWorld>[0], d: Parameters<typeof p.raycastWorld>[1], m: number, s?: boolean) => p.raycastWorld(o, d, m, s);
    const yaw = Math.PI / 4;
    const straight = noseStopTarget(ray, [0.40, 0, 0], yaw, 1, [0, 0.05, NOSE_STOP.neck + NOSE_STOP.head]);
    const a = (25 * Math.PI) / 180; // x is the rat's left: at this heading the wall (+x world) is on its left
    const turned = noseStopTarget(ray, [0.40, 0, 0], yaw, 1, [Math.sin(a) * NOSE_STOP.head, 0.05, NOSE_STOP.neck + Math.cos(a) * NOSE_STOP.head]);
    expect(turned).toBeGreaterThan(straight + 0.005);
    p.dispose();
  });

  it('a step the rat walks up, a stair riser and a ramp are not walls', () => {
    // A 1.5 cm step (lower than the rays) and a stair of 2 cm risers.
    const stairs = [0, 1, 2, 3, 4].map((i) => boxFromBounds([0.55 + i * 0.05, 0, -1], [1.5, 0.02 * (i + 1), 1], { tag: `stair${i}` }));
    const p = world(stairs);
    expect(target(p, 0.45)).toBe(0);
    p.dispose();
    // A 30 degree ramp face ahead.
    const a = Math.PI / 6;
    const ramp = boxFromBounds([0.5, -0.2, -1], [1.5, 0.0, 1], { rot: [0, 0, Math.sin(a / 2), Math.cos(a / 2)], tag: 'ramp' });
    const q = world([ramp]);
    expect(target(q, 0.35)).toBe(0);
    q.dispose();
  });

  it('a 6 cm box ahead is a wall (the capsule cannot step it and the snout would go in)', () => {
    const p = world([boxFromBounds([0.5, 0, -0.2], [0.8, 0.06, 0.2], { tag: 'box6' })]);
    expect(target(p, 0.47)).toBeGreaterThan(0.1);
    p.dispose();
  });

  it('grows quickly and lets go slowly', () => {
    expect(stepNoseBack(0, 0.12, 1 / 60)).toBeCloseTo(0.1, 5);
    expect(stepNoseBack(0.1, 0.12, 1 / 60)).toBeCloseTo(0.12, 5);
    expect(stepNoseBack(0.12, 0, 1 / 60)).toBeCloseTo(0.12 - NOSE_STOP.shrink / 60, 5);
  });
});
