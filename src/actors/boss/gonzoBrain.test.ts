import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../core/events';
import { initRapier } from '../../physics/rapier';
import { PhysicsWorld } from '../../physics/world';
import { boxFromBounds } from '../../physics/colliders';
import type { DamageResult } from '../../systems/health';
import { FightBrain, FightGroup } from '../dobu/fightBrain';
import { DOBU } from '../dobu/tuning';
import { flatArena, type ArenaPose } from './bossArena';
import { GonzoActor } from './gonzoActor';
import { GONZO_GROUP, GonzoBrain } from './gonzoBrain';
import { bodyPushOut, knockFor, BODY_SOLID } from './gonzoMoves';
import { GONZO, GONZO_BRAIN } from './tuning';

// P5-028: Gonzo's brain headless in a walled 6 m room (a flat arena of radius 2.95 round the middle): the phases, the
// telegraphs, the bars, the shared token with a grunt, the junk, the retry.

const DT = 1 / 60;

beforeAll(async () => {
  await initRapier();
});

interface Lab {
  g: GonzoActor;
  brain: GonzoBrain;
  bus: EventBus<GameEvents>;
  events: Array<{ type: string; data: unknown; t: number }>;
  foe: { pos: Vec3Tuple; yaw: number; out: boolean };
  hits: Array<{ n: number; source: string; t: number }>;
  summons: ArenaPose[][];
  resets: ArenaPose[];
  group: FightGroup;
  arena: ReturnType<typeof flatArena>;
  clock: () => number;
  run(sec: number, each?: () => void): void;
}

function makeLab(
  o: { guard?: () => 'none' | 'block' | 'perfect'; group?: FightGroup; haru?: Vec3Tuple; half?: number; extra?: Array<[Vec3Tuple, Vec3Tuple]> } = {},
): Lab {
  const physics = new PhysicsWorld();
  // A walled room `half` m each way (default 3: the 6 m room), plus any `extra` boxes (a junk pile in the way).
  const h = o.half ?? 3;
  const e = h + 1;
  physics.addStatics([
    boxFromBounds([-e, -0.2, -e], [e, 0, e]),
    boxFromBounds([-e, 0, h], [e, 1, e]),
    boxFromBounds([-e, 0, -e], [e, 1, -h]),
    boxFromBounds([h, 0, -e], [e, 1, e]),
    boxFromBounds([-e, 0, -e], [-h, 1, e]),
    ...(o.extra ?? []).map(([lo, hi]) => boxFromBounds(lo, hi)),
  ]);
  physics.step();
  const bus = new EventBus<GameEvents>();
  let t = 0;
  const events: Lab['events'] = [];
  bus.onAny((type, data) => void events.push({ type, data, t }));
  const foe = { pos: o.haru ?? ([0, 0, 1.6] as Vec3Tuple), yaw: Math.PI, out: false };
  const hits: Lab['hits'] = [];
  const g = new GonzoActor(
    { at: [0, 0, -1.5], yaw: 0 },
    {
      bus,
      physics,
      scene: new THREE.Scene(),
      foe: () => ({ pos: foe.pos, yaw: foe.yaw, grounded: true, out: foe.out }),
      damage: (n, source): DamageResult => {
        hits.push({ n, source, t });
        return { applied: n, blocked: null, pips: 2, max: 3, knockout: false } as DamageResult;
      },
      guard: () => o.guard?.() ?? 'none',
    },
  );
  const arena = flatArena({ cx: 0, cz: 0, r: h - 0.05 });
  const group = o.group ?? new FightGroup(GONZO_GROUP);
  const summons: ArenaPose[][] = [];
  const resets: ArenaPose[] = [];
  const brain = new GonzoBrain(g, {
    bus,
    arena,
    foe: () => ({ ...foe }),
    group,
    ownsGroup: true,
    summon: (doors) => {
      summons.push([...doors]);
      return doors.map((_, i) => `grunt_${summons.length}_${i + 1}`);
    },
    callOff: () => {},
    removeRats: () => {},
    resetHaru: (p) => {
      resets.push(p);
      foe.pos = [...p.pos];
      foe.out = false;
    },
  });
  const run = (sec: number, each?: () => void): void => {
    for (let s = 0; s < sec - 1e-9; s += DT) {
      t += DT;
      each?.();
      brain.step(DT);
      g.step(DT);
    }
  };
  return { g, brain, bus, events, foe, hits, summons, resets, group, arena, clock: () => t, run };
}

const of = (lab: Lab, type: string) => lab.events.filter((e) => e.type === type);
const missionOf = (lab: Lab, kind: string) => lab.events.filter((e) => e.type === 'mission:event' && (e.data as { type: string }).type === kind);
const hit = (kind: 'bite' | 'lunge') => ({ by: 'haru', kind, n: kind === 'lunge' ? 2 : 1, dir: [0, 1] as [number, number], knock: 0, stagger: 0.5, pos: [0, 0.05, 0] as Vec3Tuple });

describe('GonzoBrain (P5-028)', () => {
  it('phase 1: a 0.9 s scrape tell, a straight 4.0 m/s run, a wall stun of 3.0 s', () => {
    const lab = makeLab({ haru: [0, 0, 1.2] });
    lab.brain.start(1);
    expect(of(lab, 'boss:phase').map((e) => e.data)).toEqual([{ id: 'gonzo', n: 1, retry: false }]);
    expect(missionOf(lab, 'gonzo_enters')).toHaveLength(1);
    const track: Array<{ t: number; z: number; act: string; phase: string }> = [];
    lab.run(GONZO_BRAIN.enter + 0.2 + GONZO.charge.tell + 2.5 + GONZO.charge.stun, () => {
      const i = lab.g.info();
      track.push({ t: lab.clock(), z: i.pos[2], act: i.act, phase: i.phase });
    });
    const acts = of(lab, 'gonzo:act').map((e) => e.data as { act: string; phase: string; move: string | null });
    const tell = track.find((r) => r.act === 'charge' && r.phase === 'tell');
    const run = track.find((r) => r.act === 'charge' && r.phase === 'strike');
    expect(tell && run).toBeTruthy();
    // The scrape: 0.9 s (to the step) before the run.
    expect((run?.t ?? 0) - (tell?.t ?? 0)).toBeCloseTo(GONZO.charge.tell, 1);
    // The run at full speed: 4.0 m/s (the steps after the speed up), straight along z.
    const runRows = track.filter((r) => r.act === 'charge' && r.phase === 'strike');
    const fast = runRows.slice(-6);
    const v = ((fast[fast.length - 1]?.z ?? 0) - (fast[0]?.z ?? 0)) / ((fast[fast.length - 1]?.t ?? 0) - (fast[0]?.t ?? 1));
    expect(v).toBeGreaterThan(3.9);
    expect(v).toBeLessThan(4.05);
    // The north wall stuns him for 3.0 s.
    const stunRows = track.filter((r) => r.act === 'stun');
    expect(stunRows.length * DT).toBeCloseTo(GONZO.charge.stun, 1);
    expect(of(lab, 'gonzo:stun')).toHaveLength(1);
    expect(acts.some((a) => a.act === 'stun')).toBe(true);
    // The run hit Haru standing on the line (1 pip, unblockable), and the brain logged the strike with its full tell.
    expect(lab.hits.map((h) => h.source)).toContain('gonzo:charge');
    const s = lab.brain.info().strikes.find((x) => x.move === 'charge');
    expect(s?.tell ?? 0).toBeGreaterThanOrEqual(GONZO_BRAIN.minTell);
    expect(missionOf(lab, 'gonzo_charge_tell').length).toBeGreaterThan(0);
    expect(missionOf(lab, 'gonzo_stunned').length).toBe(1);
    lab.brain.dispose();
    lab.g.dispose();
  });

  it('the slam when Haru stands close: a tell of 1.2 s (the 0.8 s raised paw) and the ring', () => {
    const lab = makeLab({ haru: [0, 0, -0.9] });
    lab.brain.start(1);
    lab.run(GONZO_BRAIN.enter + 0.1 + 2);
    const s = lab.brain.info().strikes.find((x) => x.move === 'slam');
    expect(s).toBeTruthy();
    expect(s?.tell ?? 0).toBeGreaterThanOrEqual(1.19);
    expect(lab.hits.map((h) => h.source)).toContain('gonzo:slam');
    lab.g.dispose();
  });

  it('bar 1 needs 3 wall stuns and 6 ticks; its end starts phase 2 (boss:phase 2, the roar, 3 grunts)', () => {
    const lab = makeLab({ haru: [0, 0, 1.4] });
    lab.brain.start(1);
    const per = lab.g.health.perBar;
    // Bites on a stunned Gonzo take 2; the bar holds at its last tick until the third wall stun.
    let stuns = 0;
    let bitten = 0;
    lab.run(60, () => {
      const i = lab.g.info();
      if (i.act === 'stun' && i.t > 0.3 && i.t < 0.32 && lab.brain.phase === 1) {
        stuns = i.health.wallStuns;
        for (let k = 0; k < 3; k++) {
          lab.g.takeHit(hit('bite'));
          bitten++;
        }
        if (stuns < 3) expect(lab.g.health.ticks).toBe(3 * per - 5);
      }
      // Haru steps back into the charge's way after each stun.
      if (i.act === 'idle') lab.foe.pos = [0, 0, i.pos[2] > 0 ? -1.4 : 1.4];
    });
    expect(stuns).toBeGreaterThanOrEqual(3);
    expect(bitten).toBeGreaterThanOrEqual(9);
    const phases = of(lab, 'boss:phase').map((e) => (e.data as { n: number }).n);
    expect(phases).toEqual([1, 2]);
    expect(missionOf(lab, 'gonzo_roar')).toHaveLength(1);
    expect(lab.summons).toHaveLength(1);
    expect(lab.summons[0]).toHaveLength(GONZO_BRAIN.grunts);
    expect(missionOf(lab, 'grunts_summoned')).toHaveLength(1);
    lab.g.dispose();
  });

  it('the token is shared with a grunt: never two strikes inside 1.2 s, every strike telegraphed 0.8 s or more', () => {
    const group = new FightGroup(GONZO_GROUP);
    const lab = makeLab({ group, haru: [0, 0, 1.0] });
    const grunt = new FightBrain('grunt_a', 'grunt', group);
    // Gonzo's grunts hold their windups 0.8 s (`RivalSpec.minTell`).
    grunt.minWindup = GONZO_BRAIN.minTell;
    lab.brain.start(2);
    const strikes: number[] = [];
    const tells: number[] = [];
    let windAt = 0;
    let gt = 0;
    lab.run(70, () => {
      gt += DT;
      // The grunt stands in bite range of Haru all along (it strikes whenever the token is its).
      const r = grunt.step(DT, { dist: 0.4 });
      for (const e of r.events) {
        if (e.kind === 'windup') windAt = gt;
        if (e.kind === 'strike') {
          strikes.push(gt);
          tells.push(gt - windAt);
        }
      }
      // Haru moves between near (the slam) and far (the junk, the charge).
      const k = Math.floor(gt / 6) % 3;
      lab.foe.pos = k === 0 ? [0, 0, 1.0] : k === 1 ? [0.6, 0, 2.2] : [-1.6, 0, 1.6];
    });
    const mine = lab.brain.strikes.map((s) => s.at);
    expect(mine.length).toBeGreaterThan(5);
    expect(strikes.length).toBeGreaterThan(3);
    const all = [...mine, ...strikes].sort((a, b) => a - b);
    let minGap = Infinity;
    for (let i = 1; i < all.length; i++) minGap = Math.min(minGap, (all[i] as number) - (all[i - 1] as number));
    expect(minGap).toBeGreaterThanOrEqual(GONZO_BRAIN.gap);
    for (const s of lab.brain.strikes) expect(s.tell).toBeGreaterThanOrEqual(GONZO_BRAIN.minTell);
    for (const t of tells) expect(t).toBeGreaterThanOrEqual(GONZO_BRAIN.minTell - 1e-6);
    // The token's gap after a strike covers the 1.2 s rule whoever strikes next.
    expect(DOBU.token.gap).toBeGreaterThanOrEqual(GONZO_BRAIN.gap);
    lab.g.dispose();
  });

  it('phase 2 lobs junk: the shadow on the floor 0.8 s before it lands, 1 pip on Haru in it, the shield blocks it', () => {
    let guard: 'none' | 'block' = 'none';
    const lab = makeLab({ haru: [0, 0, 1.6], guard: () => guard });
    lab.brain.start(2);
    let landed = 0;
    let shadowFrom: number | null = null;
    let flight = 0;
    lab.run(25, () => {
      const i = lab.g.info();
      if (i.junk && shadowFrom === null) shadowFrom = lab.clock();
      if (!i.junk && shadowFrom !== null) {
        flight = lab.clock() - shadowFrom;
        shadowFrom = null;
        landed++;
        guard = 'block';
      }
      // Haru stands still in his throws' range (no charge: off his straight line to the wall).
    });
    expect(landed).toBeGreaterThan(0);
    expect(flight).toBeGreaterThanOrEqual(GONZO.throwJunk.flight - DT - 1e-6);
    const throws = lab.brain.strikes.filter((s) => s.move === 'throw');
    expect(throws.length).toBeGreaterThan(0);
    expect(throws[0]?.tell ?? 0).toBeGreaterThanOrEqual(GONZO.throwJunk.release + GONZO.throwJunk.flight - 0.05);
    expect(lab.hits.filter((h) => h.source === 'gonzo:throw').length).toBeGreaterThanOrEqual(1);
    const blocked = of(lab, 'gonzo:strike').filter((e) => (e.data as { move: string; phase: string }).move === 'throw' && (e.data as { phase: string }).phase === 'blocked');
    if (landed > 1) expect(blocked.length).toBeGreaterThan(0);
    expect(missionOf(lab, 'junk_throw').length).toBeGreaterThan(0);
    lab.g.dispose();
  });

  // P5-115: Haru where no charge line fits (the wall behind him out of reach, or a junk pile on the line): Gonzo threw for
  // ever and phase 2 never ended. Now at most `throwsInRow` throws, then he walks to a line with a wall in reach and charges.
  for (const c of [
    { name: 'the wall behind Haru out of reach (a 12 m room)', half: 6, haru: [2.5, 0, 1.0] as Vec3Tuple, extra: [] as Array<[Vec3Tuple, Vec3Tuple]> },
    { name: 'a junk pile on the straight line', half: 3, haru: [0, 0, 1.6] as Vec3Tuple, extra: [[[-0.35, 0, 0.1], [0.35, 0.25, 0.4]]] as Array<[Vec3Tuple, Vec3Tuple]> },
  ]) {
    it(`P5-115 phase 2, no charge line from his place (${c.name}): he charges within ${GONZO_BRAIN.throwsInRow} throws and a wall stuns him`, () => {
      expect(GONZO_BRAIN.throwsInRow).toBeLessThanOrEqual(3);
      const lab = makeLab({ haru: c.haru, half: c.half, extra: c.extra });
      lab.brain.start(2);
      // At the phase start no charge line fits from where he stands (the case under test).
      const me = lab.g.feet;
      const d = Math.hypot(c.haru[0] - me[0], c.haru[2] - me[2]);
      const line = lab.g.chargeLength(Math.atan2(c.haru[0] - me[0], c.haru[2] - me[2]));
      expect(d).toBeGreaterThanOrEqual(GONZO_BRAIN.throwFrom);
      expect(d).toBeLessThanOrEqual(GONZO_BRAIN.throwTo);
      expect(line > d - GONZO.nose && line < GONZO.charge.maxDist - 0.05).toBe(false);
      let stunned = false;
      lab.run(40, () => {
        if (lab.g.currentAct === 'stun') stunned = true;
      });
      const moves = of(lab, 'gonzo:act')
        .map((e) => e.data as { act: string; phase: string })
        .filter((a) => a.phase === 'tell')
        .map((a) => a.act);
      const first = moves.indexOf('charge');
      expect(first, `moves ${moves.join(' ')}`).toBeGreaterThan(0);
      const throwsBefore = moves.slice(0, first).filter((m) => m === 'throw').length;
      expect(throwsBefore).toBeLessThanOrEqual(GONZO_BRAIN.throwsInRow);
      // He never throws more than `throwsInRow` in a row the whole time.
      let row = 0;
      for (const m of moves) {
        row = m === 'throw' ? row + 1 : m === 'roar' ? row : 0;
        expect(row).toBeLessThanOrEqual(GONZO_BRAIN.throwsInRow);
      }
      expect(stunned).toBe(true);
      expect(lab.brain.info().log.some((l) => l.kind === 'charge_spot')).toBe(true);
      lab.g.dispose();
    });
  }

  // P5-117: a charge spot whose line grazes a far wall: from the spot it fits, from where he stops (a few cm off) it runs past the
  // charge's reach. Out of throws he stood there for ever (M40's 345 s stall, the bot waiting at its bait spot). Haru stands
  // still here; a sweep of 711 places found 82 such stand offs before the fix (10 to 35 s with no move), none after (4.5 s at most).
  for (const c of [
    { half: 4.5, haru: [0.85, 0, -2.45] as Vec3Tuple },
    { half: 4.5, haru: [-0.25, 0, 2.5] as Vec3Tuple },
    { half: 4.5, haru: [-1.9, 0, -2.45] as Vec3Tuple },
    { half: 3, haru: [1.25, 0, -0.95] as Vec3Tuple },
  ]) {
    it(`P5-117 phase 2, Haru still at ${c.haru[0]},${c.haru[2]} (a ${c.half * 2} m room): never 7 s without a move`, () => {
      const lab = makeLab({ haru: c.haru, half: c.half });
      lab.brain.start(2);
      let last = 0;
      let worst = 0;
      lab.run(45, () => {
        const a = lab.g.currentAct;
        if (a !== 'idle' && a !== 'walk') last = lab.clock();
        worst = Math.max(worst, lab.clock() - last);
      });
      expect(worst, JSON.stringify(lab.brain.info().log.slice(-6))).toBeLessThan(7);
      lab.g.dispose();
    });
  }

  it('bar 2 gone: phase 3 (boss:phase 3, arena:phase 3); his bite is the parry cue; a perfect block staggers him 2.0 s; only the slam ends it', () => {
    let guard: 'none' | 'perfect' = 'none';
    const lab = makeLab({ haru: [0, 0, -0.95], guard: () => guard });
    lab.brain.start(2);
    lab.run(0.5);
    // Phase 2's bar down to its last tick, then the hit that ends it.
    lab.g.setHealth(lab.g.health.perBar + 1);
    lab.g.takeHit(hit('bite'));
    lab.run(GONZO_BRAIN.barPause + 0.1);
    expect(of(lab, 'boss:phase').map((e) => (e.data as { n: number }).n)).toEqual([2, 3]);
    expect(of(lab, 'arena:phase').map((e) => (e.data as { phase: number }).phase)).toEqual([3]);
    expect(missionOf(lab, 'arena_flood')).toHaveLength(1);
    // The roar, then the bite (Haru within 0.48 m).
    let biteAt: number | null = null;
    lab.run(8, () => {
      const i = lab.g.info();
      if (i.act === 'bite' && biteAt === null) biteAt = lab.clock();
      if (biteAt !== null && i.act === 'bite' && i.t >= 0.95) guard = 'perfect';
    });
    expect(biteAt).not.toBeNull();
    const bite = lab.brain.strikes.find((s) => s.move === 'bite');
    expect(bite?.tell ?? 0).toBeCloseTo(GONZO.bite.tell, 1);
    expect(missionOf(lab, 'gonzo_parry_cue').length).toBeGreaterThan(0);
    expect(missionOf(lab, 'gonzo_staggered').length).toBeGreaterThan(0);
    const st = of(lab, 'gonzo:act').filter((e) => (e.data as { act: string }).act === 'stagger');
    expect(st.length).toBeGreaterThan(0);
    // The last bar holds at its last tick against bites.
    for (let k = 0; k < 12; k++) lab.g.takeHit(hit('lunge'));
    expect(lab.g.health.ticks).toBe(1);
    expect(lab.g.alive()).toBe(true);
    // The current slams him: knocked out, the fight ends.
    lab.g.knockOut();
    lab.run(0.1);
    expect(of(lab, 'boss:end').map((e) => e.data)).toEqual([{ id: 'gonzo', outcome: 'won' }]);
    expect(lab.brain.mode).toBe('over');
    lab.g.dispose();
  });

  it('P5-105: after a parried stagger he rests restAfterParry before his next bite (a whole 3 s valve turn fits)', () => {
    let guard: 'none' | 'perfect' = 'none';
    const lab = makeLab({ haru: [0, 0, -0.95], guard: () => guard });
    lab.brain.start(3);
    let staggerEnd: number | null = null;
    let nextBite: number | null = null;
    let wasStagger = false;
    lab.run(14, () => {
      const i = lab.g.info();
      // Parry the first bite only.
      guard = staggerEnd === null && i.act === 'bite' && i.t >= 0.95 ? 'perfect' : 'none';
      if (wasStagger && i.act !== 'stagger' && staggerEnd === null) staggerEnd = lab.clock();
      wasStagger = i.act === 'stagger';
      if (staggerEnd !== null && nextBite === null && i.act === 'bite') nextBite = lab.clock();
    });
    expect(staggerEnd).not.toBeNull();
    expect(nextBite).not.toBeNull();
    // From the stagger's end to the next bite's tell: the parry rest (Haru stands in reach, so he bites as soon as he may).
    expect((nextBite ?? 0) - (staggerEnd ?? 0)).toBeGreaterThanOrEqual(GONZO_BRAIN.restAfterParry - 0.05);
    // The parry to his next snap leaves a whole 3 s turn plus a second to reach the wheel.
    expect(GONZO.bite.parryStagger + GONZO_BRAIN.restAfterParry + GONZO.bite.tell).toBeGreaterThanOrEqual(4.5);
    lab.g.dispose();
  });

  it('P5-103: the stare down is true for gruntHold s after the roar called the grunts', () => {
    const lab = makeLab({ haru: [0, 0, 1.6] });
    lab.brain.start(2);
    lab.run(2.5);
    expect(lab.summons).toHaveLength(1);
    expect(lab.brain.stareDown).toBe(true);
    lab.run(GONZO_BRAIN.gruntHold);
    expect(lab.brain.stareDown).toBe(false);
    lab.g.dispose();
  });

  it('a retry puts Gonzo at the phase start (place, health, grunts called again) and Haru at its start with full pips', () => {
    const lab = makeLab({ haru: [0, 0, 1.6] });
    lab.brain.start(2);
    lab.run(3);
    expect(lab.summons).toHaveLength(1);
    lab.g.takeHit(hit('lunge'));
    lab.g.takeHit(hit('bite'));
    expect(lab.g.health.ticks).toBe(2 * lab.g.health.perBar - 3);
    lab.foe.out = true;
    expect(lab.brain.retry()).toBe(true);
    const start = lab.arena.phaseStart(2);
    expect(lab.g.health.ticks).toBe(2 * lab.g.health.perBar);
    expect(lab.g.feet[0]).toBeCloseTo(start.gonzo.pos[0], 3);
    expect(lab.g.feet[2]).toBeCloseTo(start.gonzo.pos[2], 3);
    expect(lab.resets.at(-1)?.pos).toEqual(start.haru.pos);
    expect(of(lab, 'boss:phase').map((e) => e.data)).toEqual([
      { id: 'gonzo', n: 2, retry: false },
      { id: 'gonzo', n: 2, retry: true },
    ]);
    expect(missionOf(lab, 'retry_phase2')).toHaveLength(1);
    lab.run(3);
    expect(lab.summons).toHaveLength(2);
    // Phase 1's retry: full health, no wall stuns.
    const lab1 = makeLab({ haru: [0, 0, 1.4] });
    lab1.brain.start(1);
    lab1.run(8);
    lab1.g.takeHit(hit('bite'));
    lab1.brain.retry();
    expect(lab1.g.health.ticks).toBe(3 * lab1.g.health.perBar);
    expect(lab1.g.health.wallStuns).toBe(0);
    expect(missionOf(lab1, 'retry_phase1')).toHaveLength(1);
    lab.g.dispose();
    lab1.g.dispose();
  });
});

describe('Gonzo body and knockback (P5-095)', () => {
  it('pushes Haru out of his body (a capsule along his heading), never on another floor', () => {
    const g: Vec3Tuple = [0, 0, 0];
    // Haru at his flank, 5 cm off his spine: out to the capsule's edge.
    const p = bodyPushOut(g, 0, [0.05, 0, 0.05]);
    expect(p).not.toBeNull();
    expect(Math.hypot(0.05 + (p?.[0] ?? 0), 0) - (BODY_SOLID.r + BODY_SOLID.haruR)).toBeCloseTo(0, 6);
    // In front of his nose and well off his flank: nothing.
    expect(bodyPushOut(g, 0, [0, 0, 0.32])).toBeNull();
    expect(bodyPushOut(g, 0, [0.2, 0, 0])).toBeNull();
    // Dead on his spine: out to his left; on the walkway over him: nothing.
    expect(bodyPushOut(g, 0, [0, 0, 0])).not.toBeNull();
    expect(bodyPushOut(g, 0, [0, 0.6, 0])).toBeNull();
    // Walking nose first into his flank: his feet 0.19 m off, his head (0.09 m ahead) would be inside: pushed back along it
    // (P7-147: his flank is 0.115 m round at scale 2.0).
    const head = bodyPushOut(g, 0, [0.19, 0, 0], -Math.PI / 2);
    expect(head).not.toBeNull();
    expect(head?.[0] ?? 0).toBeGreaterThan(0.04);
    // Facing away from him a little further off: nothing.
    expect(bodyPushOut(g, 0, [0.26, 0, 0], Math.PI / 2)).toBeNull();
  });

  it('the charge throws Haru out of the run (forward and to his side), the slam out from the paw; the bite and junk none', () => {
    const c = knockFor('charge', { pos: [0, 0, 0], yaw: 0, chargeYaw: 0, slamAt: null }, [0.05, 0, 0.4]);
    expect(c).not.toBeNull();
    expect(c?.dir[1] ?? 0).toBeGreaterThan(0.4);
    expect(c?.dir[0] ?? 0).toBeGreaterThan(0.4);
    const c2 = knockFor('charge', { pos: [0, 0, 0], yaw: 0, chargeYaw: 0, slamAt: null }, [-0.05, 0, 0.4]);
    expect(c2?.dir[0] ?? 0).toBeLessThan(-0.4);
    const s = knockFor('slam', { pos: [0, 0, 0], yaw: 0, chargeYaw: 0, slamAt: [0, 0, 0.2] }, [0, 0, 1.0]);
    expect(s?.dir).toEqual([0, 1]);
    expect(knockFor('bite', { pos: [0, 0, 0], yaw: 0, chargeYaw: 0, slamAt: null }, [0, 0, 0.3])).toBeNull();
    expect(knockFor('throw', { pos: [0, 0, 0], yaw: 0, chargeYaw: 0, slamAt: null }, [0, 0, 0.3])).toBeNull();
  });

  it('a landed charge and slam emit gonzo:knock (the runtime moves Haru back)', () => {
    const lab = makeLab({ haru: [0.03, 0, 1.2] });
    lab.brain.start(1);
    lab.run(GONZO_BRAIN.enter + 0.2 + GONZO.charge.tell + 1.0);
    const k = of(lab, 'gonzo:knock').map((e) => e.data as { move: string; dist: number });
    expect(k.map((x) => x.move)).toContain('charge');
    lab.g.dispose();
    const lab2 = makeLab({ haru: [0, 0, -0.9] });
    lab2.brain.start(1);
    lab2.run(GONZO_BRAIN.enter + 0.1 + 2);
    expect(of(lab2, 'gonzo:knock').map((e) => (e.data as { move: string }).move)).toContain('slam');
    lab2.g.dispose();
  });
});
