import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../core/events';
import { InputManager } from '../../core/input';
import { boxFromBounds } from '../../physics/colliders';
import { initRapier } from '../../physics/rapier';
import { PhysicsWorld } from '../../physics/world';
import { TrainingDummy } from '../../systems/fight';
import { PropWorld } from '../../systems/props';
import { COMBAT } from './combat';
import { PlayerSystem } from './player';
import type { VerbContext } from './verbs';

beforeAll(async () => {
  await initRapier();
});

/** P3-013: Haru's combat verbs headless with real Rapier and input: open tile, a sparring sack ahead when asked. */
function rig(o: { dummyAt?: number | null; dummyPos?: Vec3Tuple; humans?: Vec3Tuple[]; fightOn?: boolean } = {}) {
  const phys = new PhysicsWorld();
  phys.addStatics([boxFromBounds([-4, -0.3, -4], [4, 0, 4], { tag: 'floor', surface: 'tile' })]);
  const input = new InputManager();
  const bus = new EventBus<GameEvents>();
  const combat: string[] = [];
  const noises: Array<{ kind: string; radius: number }> = [];
  bus.on('player:combat', (e) => combat.push(`${e.act}:${e.phase}${e.target ? `:${e.target}` : ''}`));
  bus.on('noise:emit', (e) => noises.push({ kind: e.kind, radius: e.radius }));
  const props = new PropWorld(phys, bus, new THREE.Group());
  const at: Vec3Tuple | null = o.dummyPos ?? (o.dummyAt != null ? [0, 0, o.dummyAt] : null);
  const dummy = at ? new TrainingDummy({ id: 'dummy', pos: at, radius: 0.045, height: 0.11 }) : null;
  const ctx: VerbContext = { bus, climbables: [], squeezeGaps: [], gnawables: [], interactables: [], props, fightTargets: dummy ? [dummy] : [], nonCombatants: () => o.humans ?? [], fightOn: () => o.fightOn === true };
  const player = new PlayerSystem(phys, input, [0, 0, 0], 0, 'haru', ctx);
  const tick = (n: number, each?: (i: number) => void): void => {
    for (let i = 0; i < n; i++) {
      each?.(i);
      input.poll(1 / 60);
      player.preStep(1 / 60);
      phys.step(1 / 60);
      props.step(1 / 60);
      player.postStep(1 / 60);
      player.sync(1, 1 / 60);
      input.endStep();
    }
  };
  const press = (a: 'dodge' | 'attack' | 'jump'): void => {
    input.inject(a, true);
    tick(1);
    input.inject(a, false);
  };
  tick(30);
  return { player, input, tick, press, dummy, combat, noises };
}

describe('combat verbs in the player (P3-013)', () => {
  it('a dodge with no stick rolls 0.6 m straight back in 0.35 s, spends 15 stamina and makes a 0.8 m scuffle on tile', () => {
    const r = rig();
    const z0 = r.player.snapshot().pos[2];
    r.press('dodge');
    let steps = 1;
    while (r.player.combatInfo().act === 'dodge' && steps < 60) {
      r.tick(1);
      steps++;
    }
    const p = r.player.snapshot();
    // 21 steps in the roll (the act ends on the 22nd step's decision).
    expect(steps - 1).toBe(21);
    expect(z0 - p.pos[2]).toBeGreaterThan(0.57);
    expect(z0 - p.pos[2]).toBeLessThan(0.63);
    expect(Math.abs(p.pos[0])).toBeLessThan(0.01);
    expect(p.yaw).toBeCloseTo(0, 6);
    expect(1 - p.stamina).toBeGreaterThan(0.14);
    const sc = r.noises.filter((n) => n.kind === 'scuffle');
    expect(sc).toHaveLength(1);
    expect(sc[0]?.radius).toBeCloseTo(0.8, 6);
    // No footsteps during the roll.
    expect(r.noises.filter((n) => n.kind === 'step')).toHaveLength(0);
  });

  it('the first 0.25 s of the dodge is dodged damage, after that it lands', () => {
    const r = rig();
    r.press('dodge');
    r.tick(13);
    expect(r.player.dodges('bite:dobu')).toBe(true);
    expect(r.player.dodges('gas')).toBe(false);
    r.tick(2);
    expect(r.player.combatInfo().act).toBe('dodge');
    expect(r.player.dodges('bite:dobu')).toBe(false);
  });

  it('a bite in reach of the sack hits it once for 1 with a 0.4 s stagger', () => {
    const r = rig({ dummyAt: 0.2 });
    r.press('attack');
    r.tick(25);
    expect(r.dummy?.info()).toMatchObject({ hits: 1, damage: 1 });
    expect(r.dummy?.hits[0]).toMatchObject({ kind: 'bite', n: 1, stagger: COMBAT.bite.stagger, knock: 0 });
    expect(r.combat).toEqual(['bite:start', 'bite:hit:dummy']);
  });

  it('dodge, then attack inside 0.3 s: a 0.7 m lunge (on open floor it misses and leaves a 0.5 s opening)', () => {
    // P3-037: a fight target within 2 m keeps attack live; the sack stands off to the side, out of the dash.
    const r = rig({ dummyPos: [1.5, 0, -0.3] });
    r.press('dodge');
    r.tick(25); // the roll ends at 0.35 s; 0.08 s after it
    const z0 = r.player.snapshot().pos[2];
    const st0 = r.player.snapshot().stamina;
    r.press('attack');
    expect(r.player.combatInfo().act).toBe('lunge');
    r.tick(25);
    const z1 = r.player.snapshot().pos[2];
    expect(z1 - z0).toBeGreaterThan(0.66);
    expect(z1 - z0).toBeLessThan(0.74);
    expect(st0 - r.player.snapshot().stamina).toBeGreaterThan(0.29);
    expect(r.combat).toEqual(['dodge:start', 'lunge:start', 'lunge:miss']);
    expect(r.player.combatInfo()).toMatchObject({ act: 'recover', missed: true });
  });

  it('a dodge forward then a lunge at the sack hits it for 2 with knockback and stops the dash', () => {
    const r = rig({ dummyAt: 1.3 });
    // The stick forward (toward the sack 1.3 m ahead) and dodge: a roll 0.6 m toward it, then attack.
    r.input.inject('move', [0, 1]);
    r.press('dodge');
    r.input.inject('move', [0, 0]);
    r.tick(21);
    const gap = 1.3 - r.player.snapshot().pos[2];
    expect(gap).toBeGreaterThan(0.65);
    expect(gap).toBeLessThan(0.75);
    r.press('attack');
    r.tick(30);
    expect(r.combat.filter((c) => c.startsWith('lunge'))).toEqual(['lunge:start', 'lunge:hit:dummy']);
    expect(r.dummy?.hits.at(-1)).toMatchObject({ kind: 'lunge', n: 2, knock: COMBAT.lunge.knock });
  });

  it('vs rats only: with a cook close by, attack does nothing', () => {
    const r = rig({ humans: [[0.5, 0, 0.4]] });
    r.press('attack');
    r.tick(5);
    expect(r.combat).toEqual([]);
    // A dodge is still fine (it is not an attack).
    r.press('dodge');
    expect(r.combat).toEqual(['dodge:start']);
  });

  it('P3-037: with no fight target near and no fight on, attack does nothing: no act, no noise, no stamina', () => {
    for (const o of [{}, { dummyPos: [0, 0, 2.3] as Vec3Tuple }]) {
      const r = rig(o);
      const st0 = r.player.snapshot().stamina;
      r.press('attack');
      r.tick(20);
      expect(r.combat).toEqual([]);
      expect(r.noises.filter((n) => n.kind === 'scuffle')).toHaveLength(0);
      expect(r.player.snapshot().stamina).toBeCloseTo(st0, 6);
      // After a dodge (the lunge window) it still does nothing: only the dodge's own stamina goes.
      r.press('dodge');
      r.tick(22);
      const st1 = r.player.snapshot().stamina;
      r.press('attack');
      r.tick(20);
      expect(r.combat).toEqual(['dodge:start']);
      expect(r.noises.filter((n) => n.kind === 'scuffle')).toHaveLength(1);
      expect(r.player.snapshot().stamina).toBeGreaterThanOrEqual(st1 - 1e-6);
    }
  });

  it('P3-037: a gallop with nothing near does not lunge (no 30 stamina gone)', () => {
    const r = rig();
    r.input.inject('sprint', true);
    r.input.inject('move', [0, 1]);
    r.tick(50);
    const s0 = r.player.snapshot();
    expect(s0.speed).toBeGreaterThan(1.9);
    r.press('attack');
    r.tick(3);
    expect(r.combat).toEqual([]);
    expect(s0.stamina - r.player.snapshot().stamina).toBeLessThan(0.05);
  });

  it('P3-037: a fight on makes attack live with no target near (the lunge after a dodge misses on open floor)', () => {
    const r = rig({ fightOn: true });
    r.press('dodge');
    r.tick(25);
    r.press('attack');
    expect(r.player.combatInfo().act).toBe('lunge');
  });

  it('in the air nothing starts', () => {
    const r = rig();
    r.press('jump');
    r.tick(8);
    expect(r.player.mode).toBe('air');
    r.press('dodge');
    r.press('attack');
    expect(r.combat).toEqual([]);
  });
});
