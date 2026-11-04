import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../core/events';
import { initRapier } from '../../physics/rapier';
import { PhysicsWorld } from '../../physics/world';
import { boxFromBounds } from '../../physics/colliders';
import type { DamageResult } from '../../systems/health';
import { GonzoActor, type GonzoFoe } from './gonzoActor';
import { GONZO } from './tuning';
import { maxTicks } from './gonzoHealth';

// P5-025: Gonzo headless on a floor with a wall 2.5 m north: his moves, his strikes on Haru through the damage API, Haru's
// hits on him by state, the wall stun.

const DT = 1 / 60;

beforeAll(async () => {
  await initRapier();
});

function makeLab(foeAt: Vec3Tuple | null, o: { guard?: 'none' | 'block' | 'perfect' } = {}) {
  const physics = new PhysicsWorld();
  physics.addStatics([boxFromBounds([-4, -0.2, -4], [4, 0, 4]), boxFromBounds([-4, 0, 2.5], [4, 1, 2.8])]);
  physics.step();
  const bus = new EventBus<GameEvents>();
  const events: Array<{ type: string; data: unknown }> = [];
  bus.onAny((type, data) => void events.push({ type, data }));
  const foe: GonzoFoe | null = foeAt ? { pos: foeAt, yaw: Math.PI, grounded: true, out: false } : null;
  const damage: Array<{ n: number; source: string }> = [];
  const scene = new THREE.Scene();
  const g = new GonzoActor(
    { at: [0, 0, 0], yaw: 0, fight: true },
    {
      bus,
      physics,
      scene,
      foe: () => foe,
      damage: (n, source): DamageResult => {
        damage.push({ n, source });
        return { applied: n, blocked: null, pips: 3 - n, max: 3, knockout: false } as DamageResult;
      },
      guard: () => o.guard ?? 'none',
    },
  );
  const run = (sec: number): void => {
    for (let t = 0; t < sec - 1e-9; t += DT) g.step(DT);
  };
  return { g, bus, events, damage, foe, run, scene };
}

const hit = (kind: 'bite' | 'lunge') => ({ by: 'haru', kind, n: kind === 'lunge' ? 2 : 1, dir: [0, 1] as [number, number], knock: 0, stagger: 0.5, pos: [0, 0.05, 0.1] as Vec3Tuple });

describe('GonzoActor (P5-025)', () => {
  it('a bite flinches him for 1 tick and a lunge staggers him for 2 when he is open', () => {
    const { g } = makeLab(null);
    expect(g.takeHit(hit('bite'))).toBe(true);
    expect(g.info().health.ticks).toBe(maxTicks(g.health) - 1);
    expect(g.info().act).toBe('idle');
    g.takeHit(hit('lunge'));
    expect(g.info().health.ticks).toBe(maxTicks(g.health) - 3);
    expect(g.info().act).toBe('stagger');
    expect(g.stunned()).toBe(false);
    g.dispose();
  });

  it('stunned by a wall: hits take the stun bonus, he stays down; the charge to the wall counts a wall stun', () => {
    const { g, events, run } = makeLab(null);
    expect(g.startMove('charge', { yaw: 0 })).toBe(true);
    // The tell, then the run to the wall 2.5 m north (his nose at 0.24 m).
    run(GONZO.charge.tell + 1.2);
    const i = g.info();
    expect(i.act).toBe('stun');
    expect(i.health.wallStuns).toBe(1);
    expect(g.stunned()).toBe(true);
    expect(events.some((e) => e.type === 'gonzo:stun')).toBe(true);
    expect(i.pos[2]).toBeGreaterThan(2.1);
    expect(i.pos[2]).toBeLessThan(2.5 - GONZO.nose + 0.03);
    const before = g.health.ticks;
    g.takeHit(hit('lunge'));
    expect(before - g.health.ticks).toBe(2 + GONZO.health.stunBonus);
    expect(g.info().act).toBe('stun');
    run(GONZO.charge.stun + 0.1);
    expect(g.info().act).toBe('idle');
    g.dispose();
  });

  it('his charge hits Haru in its path once for 1 pip', () => {
    const { g, damage, run } = makeLab([0, 0, 1.4]);
    g.startMove('charge');
    run(GONZO.charge.tell + 1.0);
    expect(damage).toEqual([{ n: 1, source: 'gonzo:charge' }]);
    g.dispose();
  });

  it('his bite lands after the 1.0 s tell for 1 pip; a perfect block staggers him 2.0 s and opens him', () => {
    const a = makeLab([0, 0, 0.42]);
    a.g.startMove('bite');
    a.run(0.95);
    expect(a.damage.length).toBe(0);
    a.run(0.3);
    expect(a.damage).toEqual([{ n: 1, source: 'gonzo:bite' }]);
    a.g.dispose();
    const b = makeLab([0, 0, 0.42], { guard: 'perfect' });
    b.g.startMove('bite');
    b.run(1.25);
    expect(b.damage.length).toBe(0);
    expect(b.g.info().act).toBe('stagger');
    expect(b.g.stunned()).toBe(true);
    b.run(GONZO.bite.parryStagger + 0.05);
    expect(b.g.info().act).toBe('idle');
    b.g.dispose();
  });

  it('the slam ring hits Haru on the floor within 1.2 m, not past it', () => {
    const near = makeLab([0, 0, 1.0]);
    near.g.startMove('slam');
    near.run(2.1);
    expect(near.damage).toEqual([{ n: 1, source: 'gonzo:slam' }]);
    near.g.dispose();
    const far = makeLab([0, 0, 1.8]);
    far.g.startMove('slam');
    far.run(2.1);
    expect(far.damage.length).toBe(0);
    far.g.dispose();
  });

  it('the junk lands on the spot after its flight and hits Haru there', () => {
    const { g, damage, run, events } = makeLab([0.3, 0, 1.6]);
    g.startMove('throw');
    run(GONZO.throwJunk.release + GONZO.throwJunk.flight - 0.05);
    expect(damage.length).toBe(0);
    run(0.2);
    expect(damage).toEqual([{ n: 1, source: 'gonzo:throw' }]);
    expect(events.some((e) => e.type === 'gonzo:strike' && (e.data as { phase: string }).phase === 'land')).toBe(true);
    g.dispose();
  });

  it('armoured in the charge: a lunge takes 2 ticks and does not stop it; beaten he falls and takes no more', () => {
    const { g, run } = makeLab(null);
    g.startMove('charge', { yaw: 0 });
    run(0.3);
    g.takeHit(hit('lunge'));
    expect(g.info().act).toBe('charge');
    g.health.wallStuns = 3;
    g.setHealth(1);
    g.takeHit(hit('bite'));
    expect(g.info().act).toBe('fall');
    expect(g.alive()).toBe(false);
    expect(g.takeHit(hit('lunge'))).toBe(false);
    g.dispose();
  });
});

describe('P5-034 Gonzo staged down for CH4_end', () => {
  it('lies beaten at once (the fall held at its end, the fight off), laughs with the stir over the lie, and stays down when the laugh stops', () => {
    const { g, run } = makeLab([0, 0, -1]);
    g.stageDown({ laugh: true, rim: 2 });
    expect(g.currentAct).toBe('fall');
    expect(g.fightOn).toBe(false);
    expect(g.alive()).toBe(false);
    expect(g.anim.clips.isPlaying('gonzo_stun_stir')).toBe(true);
    run(2);
    // The laugh over: the lie comes back (the stir had the override), he never gets up.
    g.stageDown({ laugh: false, face: 'smug' });
    expect(g.anim.clips.isPlaying('gonzo_stun_stir')).toBe(false);
    expect(g.anim.clips.isPlaying('gonzo_fall')).toBe(true);
    run(5);
    expect(g.currentAct).toBe('fall');
    expect(g.anim.clips.isPlaying('gonzo_fall')).toBe(true);
  });
});
