import { describe, expect, it } from 'vitest';
import type { GameEvents, Vec3Tuple } from '../../../core/events';
import { levelAt, WaterLevel, type RiseSpec } from '../../../systems/waterLevel';
import { sampleWater } from '../../../systems/water';
import { floats, bedDepth } from '../../../actors/player/swim';
import type { BossBody } from '../../region';
import { ARENA, ARENA_FLOW, ARENA_RISING, ARENA_WATER, arenaPoint, LOW_FLOOR, PLATFORMS, RING_WALK, VALVE, VALVES } from './arenaLayout';
import { actorMul, ARENA_HAZ, ArenaHazards, floodRise, inCurrentPath, sinkDepth, sinkStart, slamCatches, slamWallX, valveGuide } from './arenaHazards';

type Ev = { type: string; data: unknown };
/** The hazards on a fake world: the bus as a list, the rising water a real `WaterLevel` stepped by `run`. */
function rig(): { hz: ArenaHazards; ev: Ev[]; wl: WaterLevel; zone: () => unknown; drops: Map<string, number>; run: (sec: number, dt?: number, boss?: BossBody | null) => void } {
  const ev: Ev[] = [];
  const wl = new WaterLevel(ARENA_RISING);
  let zone: unknown = null;
  const drops = new Map<string, number>();
  const hz: ArenaHazards = new ArenaHazards({
    emit: <K extends keyof GameEvents>(type: K, data: GameEvents[K]) => void ev.push({ type, data }),
    rise: (r: RiseSpec) => {
      wl.start(r);
      hz.setLevel(wl.level);
    },
    zone: (z) => {
      zone = z;
    },
    cues: () => undefined,
    platform: (id, d) => void drops.set(id, d),
  });
  const run = (sec: number, dt = 1 / 60, boss: BossBody | null = null): void => {
    for (let t = 0; t < sec - 1e-9; t += dt) {
      if (wl.rising) {
        wl.step(dt);
        hz.setLevel(wl.level);
      }
      hz.step(dt);
      hz.stepBoss(dt, boss);
    }
  };
  return { hz, ev, wl, zone: () => zone, drops, run };
}

/** A Gonzo body on a flat low ring with the walkway's face as the wall east (the slam's wall at `slamWallX`). */
function fakeGonzo(at: Vec3Tuple, act: string): BossBody & { pos: Vec3Tuple; carrying: boolean; out: boolean; act: string } {
  const g = {
    id: 'gonzo',
    pos: [...at] as Vec3Tuple,
    act,
    carrying: false,
    out: false,
    get feet(): Vec3Tuple {
      return [...g.pos];
    },
    get currentAct(): string {
      return g.act;
    },
    alive: () => !g.out,
    carry: (on: boolean) => {
      g.carrying = on;
    },
    shove: (dx: number, dz: number): 'moved' | 'wall' | 'blocked' => {
      const wall = slamWallX(g.pos[2]) - 0.14;
      const x = g.pos[0] + dx;
      if (x >= wall) {
        g.pos = [wall, g.pos[1], g.pos[2] + dz];
        return 'wall';
      }
      g.pos = [x, g.pos[1], g.pos[2] + dz];
      return 'moved';
    },
    knockOut: () => {
      g.out = true;
      g.act = 'fall';
    },
  };
  return g;
}

describe('P5-027 the arena hazards (world side of the Gonzo fight)', () => {
  it('valve A: the 3 s turn opens it and floods the low ring to 0.06 over 6 s, a straight rise (a wade: under the 0.08 swim rule)', () => {
    const { hz, ev, wl, run } = rig();
    const pos: Vec3Tuple = [0, 0.6, 0];
    hz.turnStart('valve_a', pos);
    expect(hz.valves['valve_a']).toBe('turning');
    expect(ev.map((e) => e.type)).toContain('valve:turn');
    const noise = ev.filter((e) => e.type === 'noise:emit').map((e) => (e.data as GameEvents['noise:emit']).radius);
    expect(noise).toEqual([1.0]);
    // A creak (noise 1.0 m) each second of turning.
    for (let i = 1; i <= 180; i++) hz.turnStep('valve_a', i / 180, pos);
    expect(ev.filter((e) => e.type === 'noise:emit').length).toBe(3);
    hz.open('valve_a', pos);
    const flood = ev.find((e) => e.type === 'arena:flood')?.data as GameEvents['arena:flood'];
    expect(flood).toEqual({ level: 0.06, over: 6, why: 'valve_a' });
    expect(ARENA_WATER.low).toBe(0.06);
    const curve: number[] = [];
    for (let s = 0; s < 7; s++) {
      curve.push(+wl.level.toFixed(4));
      run(1);
    }
    expect(curve).toEqual([0, 0.01, 0.02, 0.03, 0.04, 0.05, 0.06]);
    expect(wl.level).toBeCloseTo(0.06, 6);
    // The rise curve is the rising water's straight line.
    expect(levelAt({ from: 0, to: 0.06, over: 6 }, 3)).toBeCloseTo(0.03, 6);
    // A wade for both rats: Haru on the floor in it does not float (the swim rule is 0.08).
    const z = wl.zone();
    const s = z ? sampleWater([z], [ARENA.cx + 1, LOW_FLOOR, ARENA.cz + 2]) : null;
    expect(s?.depth).toBeCloseTo(0.06, 4);
    expect(floats(bedDepth(wl.surface, LOW_FLOOR))).toBe(false);
    // Opening it again does nothing.
    hz.open('valve_a', pos);
    expect(ev.filter((e) => e.type === 'valve:open').length).toBe(1);
  });

  it('a let go before the 3 s cancels the turn (the valve stays shut, nothing floods)', () => {
    const { hz, ev } = rig();
    hz.turnStart('valve_b', [0, 0.6, 0]);
    hz.turnCancel('valve_b', 0.4);
    expect(hz.valves['valve_b']).toBe('shut');
    expect(ev.find((e) => e.type === 'valve:cancel')?.data).toEqual({ id: 'valve_b', k: 0.4 });
    expect(ev.some((e) => e.type === 'arena:flood' || e.type === 'valve:open')).toBe(false);
  });

  it('a flood rises at its own pace from where the water is (phase 3 from the wade to 0.3); none when the water is there', () => {
    expect(floodRise(0, 0.06, 6)).toEqual({ from: 0, to: 0.06, over: 6 });
    const r = floodRise(0.06, 0.3, 8);
    expect(r?.from).toBe(0.06);
    expect(r?.over).toBeCloseTo(6.4, 6);
    expect(floodRise(0.3, 0.06, 6)).toBeNull();
  });

  it('the x0.6 rule: Gonzo and the grunts wading in the flooded low ring; dry, on the walkway or before the flood they are not slowed', () => {
    const low: Vec3Tuple = [ARENA.cx + 2, LOW_FLOOR, ARENA.cz + 3];
    const walk: Vec3Tuple = [...arenaPoint(6.3, Math.PI), RING_WALK.top] as unknown as Vec3Tuple;
    const onWalk: Vec3Tuple = [walk[0], RING_WALK.top, walk[1]];
    const flooded = { level: ARENA_WATER.low, current: false };
    expect(actorMul(low, flooded, 'boss')).toBe(0.6);
    expect(actorMul(low, flooded, 'rival')).toBe(0.6);
    expect(actorMul(onWalk, flooded, 'boss')).toBe(1);
    expect(actorMul(low, { level: 0, current: false }, 'rival')).toBe(1);
    // Under the wade's minimum depth (a film) nothing slows.
    expect(actorMul(low, { level: ARENA_HAZ.wade.min - 0.01, current: false }, 'boss')).toBe(1);
    // Outside the arena (the yard) never.
    expect(actorMul([ARENA.cx + 9, 0, ARENA.cz], flooded, 'boss')).toBe(1);
    // In the current's path an unstaggered Gonzo is only slowed more (it never carries him); the grunts keep x0.6.
    const lane: Vec3Tuple = [ARENA.cx, LOW_FLOOR, ARENA.cz];
    expect(inCurrentPath(lane[0], lane[2])).toBe(true);
    expect(actorMul(lane, { level: ARENA_WATER.low, current: true }, 'boss')).toBe(ARENA_HAZ.current.bossMul);
    expect(actorMul(lane, { level: ARENA_WATER.low, current: true }, 'rival')).toBe(0.6);
  });

  it('phase 3 floods the middle to 0.3 (swim depth) and sinks the platforms in order east to west, each to 0.1 under the flood', () => {
    const { hz, ev, wl, drops, run } = rig();
    hz.open('valve_a', [0, 0.6, 0]);
    run(7);
    hz.phase(3);
    expect((ev.filter((e) => e.type === 'arena:flood').pop()?.data as GameEvents['arena:flood']).level).toBe(0.3);
    run(16);
    expect(wl.level).toBeCloseTo(ARENA_WATER.full, 6);
    const z = wl.zone();
    expect(floats(bedDepth(wl.surface, LOW_FLOOR))).toBe(true);
    expect(z?.depth).toBeCloseTo(0.3, 6);
    const sinks = ev.filter((e) => e.type === 'arena:sink').map((e) => e.data as GameEvents['arena:sink']);
    expect(sinks.map((x) => x.id)).toEqual(PLATFORMS.map((p) => p.id));
    expect(sinks.map((x) => x.order)).toEqual([1, 2, 3, 4, 5]);
    for (const [i, p] of PLATFORMS.entries()) {
      expect(drops.get(p.id), p.id).toBeCloseTo(p.sink, 6);
      expect(p.top - p.sink, p.id).toBeCloseTo(ARENA_WATER.full - 0.1, 6);
      // Each starts after the one before, none before its start.
      expect(sinkDepth(i, sinkStart(i) - 0.01)).toBe(0);
      expect(sinkDepth(i, sinkStart(i) + 0.1)).toBeGreaterThan(0);
      if (i > 0) expect(sinkStart(i)).toBeGreaterThan(sinkStart(i - 1));
    }
    // A second phase 3 does nothing new.
    hz.phase(3);
    expect(ev.filter((e) => e.type === 'arena:sink').length).toBe(5);
  });

  it('valve B opens the current (0.9 m/s toward the outflow) and brings a dry ring up to the wade; its zone follows the level', () => {
    const { hz, ev, wl, zone, run } = rig();
    hz.open('valve_b', [0, 0.6, 0]);
    expect(hz.current).toBe(true);
    expect(ev.find((e) => e.type === 'arena:current')?.data).toEqual({ on: true });
    expect((ev.find((e) => e.type === 'arena:flood')?.data as GameEvents['arena:flood']).why).toBe('valve_b');
    run(7);
    expect(wl.level).toBeCloseTo(ARENA_WATER.low, 6);
    const z = zone() as { depth: number; strength: number; dir: [number, number]; current: boolean };
    expect(z.depth).toBeCloseTo(ARENA_WATER.low, 6);
    expect(z.strength).toBe(0.9);
    expect(z.dir).toEqual([1, 0]);
    expect(z.current).toBe(true);
  });

  it('the slam only takes a staggered Gonzo in the current\'s path: carried into the wall and knocked out', () => {
    const on = { level: ARENA_WATER.low, current: true };
    const lane: Vec3Tuple = [slamWallX(ARENA.cz) - 5.0, LOW_FLOOR, ARENA.cz];
    expect(slamCatches({ feet: lane, act: 'stagger', alive: true }, on)).toBe(true);
    expect(slamCatches({ feet: lane, act: 'idle', alive: true }, on)).toBe(false);
    expect(slamCatches({ feet: lane, act: 'stun', alive: true }, on)).toBe(false);
    expect(slamCatches({ feet: lane, act: 'stagger', alive: true }, { ...on, current: false })).toBe(false);
    expect(slamCatches({ feet: lane, act: 'stagger', alive: true }, { level: 0.01, current: true })).toBe(false);
    expect(slamCatches({ feet: [lane[0], LOW_FLOOR, ARENA.cz + 1.5], act: 'stagger', alive: true }, on)).toBe(false);
    expect(slamCatches({ feet: [lane[0], RING_WALK.top, lane[2]], act: 'stagger', alive: true }, on)).toBe(false);

    const { hz, ev, run } = rig();
    hz.open('valve_b', [0, 0.6, 0]);
    run(7);
    const g = fakeGonzo(lane, 'stagger');
    run(1, 1 / 60, g);
    expect(ev.some((e) => e.type === 'gonzo:swept')).toBe(true);
    run(4, 1 / 60, g);
    const slam = ev.find((e) => e.type === 'gonzo:slam')?.data as GameEvents['gonzo:slam'] | undefined;
    expect(slam).toBeDefined();
    expect(slam?.carried).toBeGreaterThan(4.7);
    expect(slam?.carried).toBeLessThan(5.0);
    expect(g.out).toBe(true);
    expect(g.carrying).toBe(false);
    expect(g.pos[0]).toBeCloseTo(slamWallX(ARENA.cz) - 0.14, 6);
    expect(hz.counts.slams).toBe(1);

    // Not staggered: he stays where he stands (the current only slows his own moves).
    const { hz: h2, ev: e2, run: run2 } = rig();
    h2.open('valve_b', [0, 0.6, 0]);
    run2(7);
    const g2 = fakeGonzo(lane, 'idle');
    run2(5, 1 / 60, g2);
    expect(e2.some((e) => e.type === 'gonzo:swept' || e.type === 'gonzo:slam')).toBe(false);
    expect(g2.pos).toEqual(lane);
    expect(g2.out).toBe(false);
  });

  it('the current path runs from the inflow to the outflow wall, which the slam ends on', () => {
    expect(slamWallX(ARENA.cz)).toBeCloseTo(ARENA_FLOW.max[0], 6);
    expect(inCurrentPath(ARENA.cx, ARENA.cz + 0.7)).toBe(false);
  });

  it('the valve camera: at a valve it looks along the walkway, toward the side the rats are on, the wheel and every rat in range in the frame, the lens inside the wall', () => {
    const v = VALVES[0];
    const [rx, rz] = arenaPoint(VALVE.promptR, v.a);
    const feet: Vec3Tuple = [rx, RING_WALK.top, rz];
    const t: [number, number] = [Math.cos(v.a), -Math.sin(v.a)];
    const look = (g: { yaw: number } | null): [number, number] => [Math.sin(g?.yaw ?? 0), Math.cos(g?.yaw ?? 0)];
    const g0 = valveGuide(feet, []);
    expect(g0?.id).toBe('valve_a');
    // Nothing near: along the walkway toward the larger angle (the room on the frame's left), the wheel well inside the frame.
    const l0 = look(g0);
    expect(l0[0] * t[0] + l0[1] * t[1]).toBeGreaterThan(0.85);
    expect(g0?.worst).toBeLessThan(0.5);
    expect(g0?.pitch).toBe(0.32);
    const at = (along: number, inward: number, y: number = RING_WALK.top): Vec3Tuple => [rx + t[0] * along - Math.sin(v.a) * inward, y, rz + t[1] * along - Math.cos(v.a) * inward];
    // A grunt along the walkway the other way (and a little in): framed with the wheel (in a 40 degree half frame), turning
    // to his side or backing the lens past him.
    const g1 = valveGuide(feet, [at(-1.8, 0.4)]);
    expect(g1?.worst).toBeLessThan(0.7);
    expect(g1?.arm).toBeGreaterThan(g0?.arm ?? 9);
    // Nothing near: the plain arm.
    expect(g0?.arm).toBeLessThanOrEqual(1.35);
    // Rats on the larger angle's side, two down in the low ring: all framed (worst under 40 degrees), the view tipped down.
    const g2 = valveGuide(feet, [at(1.8, 0.3), at(1.5, 1.5, 0), at(1.0, 1.8, 0)]);
    expect(g2?.side).toBe(1);
    expect(g2?.worst).toBeLessThan(0.7);
    expect(g2?.pitch).toBe(0.58);
    // The lens stays inside the wall: its flat distance from the centre under the wall's radius.
    for (const g of [g0, g1, g2]) {
      if (!g) throw new Error('no guide');
      const [lx, lz] = look(g);
      const cx = feet[0] - lx * g.arm;
      const cz = feet[2] - lz * g.arm;
      expect(Math.hypot(cx - ARENA.cx, cz - ARENA.cz)).toBeLessThan(ARENA.r - 0.1);
    }
    // The side held keeps (a rat walking past does not flip it) unless the other side is clearly better.
    const held = valveGuide(feet, [at(-0.2, 2.0)], () => true, { side: -1, lean: 0, arm: 1.35 });
    expect(held?.side).toBe(-1);
    // The lean and arm held stay while nearly as good as the best.
    const g3 = valveGuide(feet, [at(1.8, 0.3)]);
    if (!g3) throw new Error('no guide');
    const near = valveGuide(feet, [at(1.82, 0.3)], () => true, { side: g3.side, lean: g3.lean, arm: g3.arm });
    expect([near?.lean, near?.arm]).toEqual([g3.lean, g3.arm]);
    // Off the ring, and when its valve is not live, none.
    expect(valveGuide([rx - 0.6 * Math.sin(v.a), RING_WALK.top, rz - 0.6 * Math.cos(v.a)], [])).toBeNull();
    expect(valveGuide(feet, [], () => false)).toBeNull();
  });
});

describe('P5-028 phase 3 drain, snapshot and the arena wade', () => {
  it('the full flood with valve B open drains to the wade (Gonzo comes down into it); without B it stays up', () => {
    const r = rig();
    r.hz.phase(3);
    r.run(ARENA_HAZ.full.over + 0.1);
    expect(r.hz.level).toBeCloseTo(ARENA_WATER.full, 3);
    // Valve B shut: it holds.
    r.run(4);
    expect(r.hz.level).toBeCloseTo(ARENA_WATER.full, 3);
    expect(r.hz.goal).toBeCloseTo(ARENA_WATER.full, 3);
    r.hz.open('valve_b', [0, 0.6, 0]);
    r.run(ARENA_HAZ.drain.delay - 0.1);
    expect(r.hz.drained).toBe(false);
    r.run(0.2);
    expect(r.hz.drained).toBe(true);
    expect(r.hz.goal).toBeCloseTo(ARENA_WATER.low, 6);
    const fl = r.ev.filter((e) => e.type === 'arena:flood').map((e) => e.data as { why: string; level: number; over: number });
    expect(fl.at(-1)).toEqual({ level: ARENA_WATER.low, over: ARENA_HAZ.drain.over, why: 'drain' });
    r.run(ARENA_HAZ.drain.over + 0.1);
    expect(r.hz.level).toBeCloseTo(ARENA_WATER.low, 3);
    // The platforms all down: the rival nav grid is stale (once).
    expect(r.ev.filter((e) => e.type === 'nav:changed')).toHaveLength(1);
  });

  it('the snapshot keeps the open valves, the level and phase 3 (a retry restores them)', () => {
    const r = rig();
    r.hz.open('valve_a', [0, 0.6, 0]);
    r.run(ARENA_HAZ.low.over + 0.1);
    expect(r.hz.snapshot()).toEqual({ valves: { valve_a: true, valve_b: false }, level: ARENA_WATER.low, phase3: false });
    r.hz.phase(3);
    expect(r.hz.snapshot().phase3).toBe(true);
  });

  it('Haru wades the arena flood at x0.8 (the region rule); other shallow water keeps WATER.minSlow', () => {
    const wl = new WaterLevel(ARENA_RISING);
    wl.hold(ARENA_WATER.low);
    const z = wl.zone('arena');
    expect(z).not.toBeNull();
    const feet: Vec3Tuple = [ARENA.cx + 1, LOW_FLOOR, ARENA.cz + 1];
    const s = sampleWater(z ? [z] : [], feet);
    expect(s?.slow).toBeCloseTo(0.8, 6);
    const plain = sampleWater([{ ...(z as NonNullable<typeof z>), minSlow: undefined }], feet);
    expect(plain?.slow).toBeCloseTo(0.35, 6);
  });
});
