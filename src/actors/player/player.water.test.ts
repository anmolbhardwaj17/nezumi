import { beforeAll, describe, expect, it, vi } from 'vitest';
import { EventBus, type GameEvents } from '../../core/events';
import { InputManager } from '../../core/input';
import { boxFromBounds } from '../../physics/colliders';
import { initRapier } from '../../physics/rapier';
import { PhysicsWorld } from '../../physics/world';
import { slowFactor, WaterZones, type FlowZone } from '../../systems/water';
import { PlayerSystem } from './player';
import type { VerbContext } from './verbs';

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

beforeAll(async () => {
  await initRapier();
});

/**
 * P2-022 water flow zones with the real controller and real Rapier: a flooded floor (3 cm, flowing +x at 0.5 m/s like the
 * back alley in heavy rain) carries a still rat downstream, slows a walk, and leaves a rat on a crate over it dry.
 */
const DT = 1 / 60;
const FLOOD: FlowZone = { id: 'flood', shape: { kind: 'box', min: [-2, -2], max: [6, 2] }, floorY: 0, depth: 0.03, dir: [1, 0], strength: 0.5 };

function rig(o: { water?: FlowZone[]; start?: [number, number, number]; crate?: boolean } = {}) {
  const phys = new PhysicsWorld();
  const statics = [boxFromBounds([-4, -0.3, -4], [12, 0, 4], { tag: 'floor', surface: 'water' })];
  if (o.crate) statics.push(boxFromBounds([-0.3, 0, -0.3], [0.3, 0.36, 0.3], { tag: 'crate', surface: 'wood' }));
  phys.addStatics(statics);
  phys.step(DT);
  const input = new InputManager();
  const bus = new EventBus<GameEvents>();
  const water = new WaterZones(o.water ?? [FLOOD]);
  const ctx: VerbContext = { bus, climbables: [], squeezeGaps: [], gnawables: [], interactables: [], props: null, hideSpots: [], water: (f) => water.sample(f) };
  const player = new PlayerSystem(phys, input, o.start ?? [0, 0, 0], Math.PI / 2, 'haru', ctx);
  const tick = (n = 1): void => {
    for (let i = 0; i < n; i++) {
      input.poll(DT);
      player.preStep(DT);
      phys.step(DT);
      player.postStep(DT);
      input.endStep();
    }
  };
  return { input, player, tick, water };
}

describe('wading in a flow zone (P2-022, real physics)', () => {
  it('a still rat in the flood is carried over 1 m downstream in 3 s, and not sideways', () => {
    const r = rig();
    r.tick(10);
    const x0 = r.player.snapshot().pos[0];
    const z0 = r.player.snapshot().pos[2];
    expect(r.player.snapshot().wading).toBe('flood');
    r.tick(180);
    const p = r.player.snapshot();
    expect(p.pos[0] - x0).toBeGreaterThan(1.0);
    expect(Math.abs(p.pos[2] - z0)).toBeLessThan(0.02);
    expect(p.waterCarry[0]).toBeGreaterThan(0.45);
    expect(p.waterDepth).toBeCloseTo(0.03, 3);
  });

  it('wading slows a walk: across the flow the rat covers less ground than on a dry floor', () => {
    const across = (water: FlowZone[]): number => {
      const r = rig({ water });
      r.tick(10);
      const z0 = r.player.snapshot().pos[2];
      // Camera relative stick: the rig starts behind the rat (facing +x); push left of it (toward -z or +z).
      r.input.inject('move', [1, 0]);
      r.tick(120);
      return Math.abs(r.player.snapshot().pos[2] - z0);
    };
    const dry = across([]);
    const wet = across([FLOOD]);
    expect(dry).toBeGreaterThan(1.0);
    expect(wet).toBeLessThan(dry * (slowFactor(0.03) + 0.08));
    expect(wet).toBeGreaterThan(dry * (slowFactor(0.03) - 0.15));
  });

  it('a rat on a crate over the flood stays dry and still; a zone turned off does nothing until it is on again', () => {
    const r = rig({ crate: true, start: [0, 0.36, 0] });
    r.tick(60);
    const p = r.player.snapshot();
    expect(p.wading).toBeNull();
    expect(Math.abs(p.pos[0])).toBeLessThan(0.01);
    // A zone turned off (a hose shut) does nothing; turned on again it pushes.
    const off = rig({ water: [{ ...FLOOD, active: false }] });
    off.tick(120);
    expect(Math.abs(off.player.snapshot().pos[0])).toBeLessThan(0.01);
    off.water.set({ ...FLOOD });
    off.tick(120);
    expect(off.player.snapshot().pos[0]).toBeGreaterThan(0.5);
  });

  it('a respawn clears the carried speed (P2-151: every eased value resets on place)', () => {
    const r = rig();
    r.tick(90);
    expect(r.player.snapshot().waterCarry[0]).toBeGreaterThan(0.3);
    r.player.place([0, 0, 0], Math.PI / 2);
    expect(r.player.snapshot().waterCarry).toEqual([0, 0]);
  });
});
