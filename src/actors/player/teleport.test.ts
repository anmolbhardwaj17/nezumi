import { beforeAll, describe, expect, it, vi } from 'vitest';
import { EventBus, type GameEvents } from '../../core/events';
import { InputManager } from '../../core/input';
import { boxFromBounds } from '../../physics/colliders';
import { initRapier } from '../../physics/rapier';
import { PhysicsWorld } from '../../physics/world';
import { squeezeAt, type SqueezeGap } from '../../systems/squeeze';
import { PlayerSystem } from './player';
import { makeRatGround } from './ratGround';
import type { VerbContext } from './verbs';

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

beforeAll(async () => {
  await initRapier();
});

/**
 * P2-087: a teleport (respawn, checkpoint, debug placement) shows the rat posed for the new place on the very first
 * frame: no crossfade from the old gait, the feet and the body adapt snapped, the tail laid out, and a slot squeezed.
 * A floor, a 13 cm pocket under a slab far from the origin (like the kitchen fridge), and a 9 cm door gap.
 */
const POCKET = { x: 3.2, z: -2.4 };
const gap: SqueezeGap = { id: 'gap', a: [0, 0, 4.96], b: [0, 0, 5.24], height: 0.09, width: 0.12 };

function makeWorld(): { phys: PhysicsWorld; input: InputManager; player: PlayerSystem; tick(n: number): void } {
  const phys = new PhysicsWorld();
  phys.addStatics([
    boxFromBounds([-6, -0.3, -6], [6, 0, 9], { tag: 'floor', surface: 'tile' }),
    // The pocket ceiling: a 2 cm slab whose underside is 13 cm over the floor.
    boxFromBounds([POCKET.x - 0.5, 0.13, POCKET.z - 0.5], [POCKET.x + 0.5, 0.15, POCKET.z + 0.5], { tag: 'fridge' }),
    boxFromBounds([-1, 0, 5], [-0.06, 1, 5.2], { tag: 'door' }),
    boxFromBounds([0.06, 0, 5], [1, 1, 5.2], { tag: 'door' }),
    boxFromBounds([-0.06, 0.09, 5], [0.06, 1, 5.2], { tag: 'door' }),
  ]);
  phys.step(1 / 60);
  const input = new InputManager();
  const bus = new EventBus<GameEvents>();
  const ctx: VerbContext = { bus, climbables: [], squeezeGaps: [gap], gnawables: [], interactables: [], props: null, hideSpots: [] } as unknown as VerbContext;
  const player = new PlayerSystem(phys, input, [-2, 0, 1], 0, 'haru', ctx);
  return {
    phys,
    input,
    player,
    tick(n) {
      for (let i = 0; i < n; i++) {
        input.poll(1 / 60);
        player.preStep(1 / 60);
        phys.step(1 / 60);
        player.postStep(1 / 60);
        input.endStep();
        player.sync(1, 1 / 60);
      }
    },
  };
}

describe('teleport snaps the pose (P2-087)', () => {
  it('the ground under a low slab is the floor, not the slab underside, even from inside the slab', () => {
    const w = makeWorld();
    const g = makeRatGround(w.phys);
    // A sniffing nose sends rays from 6 cm over itself: 14 cm, inside the 13 to 15 cm slab.
    const hit = g(POCKET.x, POCKET.z, 0.14);
    expect(hit?.y ?? NaN).toBeCloseTo(0, 3);
    expect(g(POCKET.x, POCKET.z, 0.08)?.y ?? NaN).toBeCloseTo(0, 3);
  });

  it('home spots are in the body frame wherever the rat first stood', () => {
    const w = makeWorld();
    w.tick(10);
    const homes = w.player.animator.loco.homeSpots();
    for (const h of homes) {
      expect(Math.abs(h.x)).toBeLessThan(0.05);
      expect(Math.abs(h.z)).toBeLessThan(0.08);
    }
  });

  it('walking, then placed in the low pocket: posed for it on the first frame and every frame after', () => {
    const w = makeWorld();
    w.tick(30);
    const ref = w.player.model.poseBounds();
    w.input.inject('move', [0, 1]);
    w.tick(40);
    w.input.inject('move', [0, 0]);
    w.player.place([POCKET.x, 0, POCKET.z], Math.PI / 2);
    for (let f = 0; f < 60; f++) {
      const b = w.player.model.poseBounds();
      expect(b.top, `frame ${f}`).toBeLessThan(0.125);
      expect(b.bottom, `frame ${f}`).toBeGreaterThan(-0.004);
      expect(Math.abs(b.bodyTop - ref.bodyTop), `frame ${f}`).toBeLessThan(0.012);
      expect(b.tailReach, `frame ${f}`).toBeLessThan(0.32);
      w.tick(1);
    }
    expect(w.player.animator.loco.weight).toBe(1);
  });

  it('placed inside a squeeze gap: crawling there at once, on the path, facing along it', () => {
    const w = makeWorld();
    w.tick(10);
    w.player.place([0.01, 0, 5.1], Math.PI);
    const s = w.player.snapshot();
    expect(s.mode).toBe('squeeze');
    expect(s.pos[0]).toBeCloseTo(0, 3);
    expect(s.pos[2]).toBeCloseTo(5.1, 3);
    expect(Math.cos(s.yaw)).toBeLessThan(-0.99);
    // Flat on the first frame (the crawl is a pose: under the 9 cm slot).
    expect(w.player.model.poseBounds().bodyTop).toBeLessThan(0.08);
    w.tick(20);
    expect(w.player.snapshot().mode).toBe('squeeze');
    expect(w.player.model.poseBounds().top).toBeLessThan(0.088);
  });

  it('squeezeAt finds the gap between its mouths only', () => {
    expect(squeezeAt([gap], [0, 0, 5.1], [0, 1])?.entry.from).toBe('a');
    expect(squeezeAt([gap], [0, 0, 5.1], [0, -1])?.entry.from).toBe('b');
    expect(squeezeAt([gap], [0, 0, 5.1], [0, 1])?.s).toBeCloseTo(0.14, 3);
    expect(squeezeAt([gap], [0, 0, 4.9], [0, 1])).toBeNull();
    expect(squeezeAt([gap], [0.07, 0, 5.1], [0, 1])).toBeNull();
    expect(squeezeAt([gap], [0, 0.1, 5.1], [0, 1])).toBeNull();
    expect(squeezeAt([{ ...gap, maxScale: 1 }], [0, 0, 5.1], [0, 1], 1.3)).toBeNull();
  });
});
