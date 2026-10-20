import { describe, expect, it } from 'vitest';
import type { Vec3Tuple } from '../../core/events';
import { Trail, type LeaderFrame } from '../ai/follower';
import { advanceStation, DOBU_TRAIL_RULES, leadSpeed, shouldLose, tailPick, tailSpeed, ThiefRun, type RoutePoint } from './chase';
import { DOBU } from './tuning';

const DT = 1 / 60;
const frame = (pos: Vec3Tuple, yaw: number, speed: number, mode = 'ground', lineRadius: number | null = null): LeaderFrame => ({
  pos,
  yaw,
  mode,
  speed,
  sneaking: false,
  sprinting: false,
  airJumps: 1,
  hidden: false,
  lineRadius,
});
const flat = (a: Vec3Tuple, b: Vec3Tuple): number => Math.hypot(a[0] - b[0], a[2] - b[2]);

/**
 * A tailing rat on open floor, the way `RivalRat.tailStep` drives it: its station on the trail, the pick at its gap (a
 * steer point 0.5 m on), the tail speed, a body that walks straight at the steer point with the rival's acceleration.
 */
class TailSim {
  pos: Vec3Tuple;
  station = 0;
  v = 0;
  gap = 0;
  constructor(
    at: Vec3Tuple,
    readonly keep: number,
  ) {
    this.pos = [...at];
  }
  step(trail: Trail, foeSpeed: number): void {
    this.station = advanceStation(trail, this.station, this.pos).station;
    const pick = tailPick(trail, this.station, this.keep, this.pos);
    const steer = tailPick(trail, this.station, Math.max(0.5, this.keep - 0.5), this.pos);
    if (!pick || !steer) return;
    this.gap = pick.gap;
    const left = flat(steer.pos, this.pos);
    const want = Math.min(tailSpeed(pick.gap, this.keep, foeSpeed), left * 4);
    const a = (want > this.v ? DOBU.move.accel : DOBU.move.brake) * DT;
    this.v = Math.abs(want - this.v) <= a ? want : this.v + Math.sign(want - this.v) * a;
    if (left > 1e-6) {
      const k = Math.min(1, (this.v * DT) / left);
      this.pos = [this.pos[0] + (steer.pos[0] - this.pos[0]) * k, steer.pos[1], this.pos[2] + (steer.pos[2] - this.pos[2]) * k];
    }
  }
}

describe('Dobu-kai tail (P3-015)', () => {
  it('keeps its gap 3 to 5 m behind on the trail at a walk and a sprint, and stops when Haru stops', () => {
    const trail = new Trail(DOBU_TRAIL_RULES);
    let haru: Vec3Tuple = [0, 0, 0];
    trail.reset(haru, 0);
    const rats = [new TailSim([0.3, 0, -1.2], 3.6), new TailSim([-0.3, 0, -1.4], 4.4)];
    const gaps: number[][] = [[], []];
    // Walk 12 s (1.1 m/s), a turn at 6 s, then sprint 3 s (2.6 m/s), then stand 4 s.
    let yaw = 0;
    for (let i = 0; i < 60 * 19; i++) {
      const t = i * DT;
      const speed = t < 12 ? 1.1 : t < 15 ? 2.6 : 0;
      if (t > 6 && t < 6.5) yaw += (Math.PI / 2) * (DT / 0.5);
      haru = [haru[0] + Math.sin(yaw) * speed * DT, 0, haru[2] + Math.cos(yaw) * speed * DT];
      trail.record(frame(haru, yaw, speed), DT);
      rats.forEach((r, k) => {
        r.step(trail, speed);
        if (t > 5 && t < 15) gaps[k]?.push(r.gap);
      });
    }
    for (const [k, g] of gaps.entries()) {
      expect(Math.min(...g), `rat ${k} closest`).toBeGreaterThanOrEqual(3);
      expect(Math.max(...g), `rat ${k} farthest`).toBeLessThanOrEqual(5);
    }
    // Stood 4 s: both stopped at their own gap (never on him, never attacking: nothing here closes in).
    for (const r of rats) {
      expect(r.v).toBeLessThan(0.02);
      expect(Math.abs(r.gap - r.keep)).toBeLessThan(0.25);
      expect(flat(r.pos, haru)).toBeGreaterThan(2.9);
    }
  });

  it('a squeeze or a balance line on the trail blocks it: the pick waits at the last sample before it', () => {
    for (const [mode, why, radius] of [['squeeze', 'too_big', null], ['balance', 'balance_line', 0.009]] as const) {
      const trail = new Trail(DOBU_TRAIL_RULES);
      trail.reset([0, 0, 0], 0);
      let z = 0;
      for (let i = 1; i <= 300; i++) {
        z += 0.02;
        const m = i > 150 && i <= 200 ? mode : 'ground';
        trail.record(frame([0, m === 'balance' ? 0.2 : 0, z], 0, 1.1, m, m === 'balance' ? radius : null), DT);
      }
      // A rat 1 m behind the start of the blocked segment, its gap wants it 4 m behind Haru's end (z 6): z 2 is the limit.
      const at: Vec3Tuple = [0, 0, 2.0];
      const st = advanceStation(trail, 0, at).station;
      const pick = tailPick(trail, st, 0.5, at);
      expect(pick?.block?.why).toBe(why);
      // The blocked segment starts at z 3.02: it waits `waitBack` (0.2 m) short of it.
      expect(pick?.pos[2] ?? 9).toBeLessThanOrEqual(3.0 - DOBU.tail.waitBack + 1e-6);
      expect(pick?.pos[2] ?? 0).toBeGreaterThan(2.7);
      // Without the block it would walk to z 5.5.
      const free = new Trail(DOBU_TRAIL_RULES);
      free.reset([0, 0, 0], 0);
      for (let i = 1; i <= 300; i++) free.record(frame([0, 0, i * 0.02], 0, 1.1), DT);
      expect(tailPick(free, advanceStation(free, 0, at).station, 0.5, at)?.pos[2] ?? 0).toBeCloseTo(5.5, 1);
    }
  });

  it('the lose rule: 5 s unseen and no path to the last seen spot', () => {
    expect(shouldLose(4.9, false)).toBe(false);
    expect(shouldLose(5.0, false)).toBe(true);
    expect(shouldLose(12, true)).toBe(false);
    expect(shouldLose(0, false)).toBe(false);
  });

  it('a hop over 0.25 m on the trail is too high for it', () => {
    const trail = new Trail(DOBU_TRAIL_RULES);
    trail.reset([0, 0, 0], 0);
    for (let i = 1; i <= 50; i++) trail.record(frame([0, 0, i * 0.02], 0, 1.1), DT);
    // A jump onto a 0.4 m crate.
    for (let i = 1; i <= 20; i++) trail.record({ ...frame([0, 0.02 * i, 1 + i * 0.02], 0, 1.1, 'air'), airJumps: 1 }, DT);
    for (let i = 1; i <= 50; i++) trail.record(frame([0, 0.4, 1.4 + i * 0.02], 0, 1.1), DT);
    const pick = tailPick(trail, 0, 0.3, [0, 0, 0]);
    expect(pick?.block?.why).toBe('too_high');
  });
});

describe('Dobu-kai thief run (P3-015)', () => {
  // A straight 40 m route with a hop up 0.2 m at 10 m and a drop at 11 m.
  const route: RoutePoint[] = [{ at: [0, 0, 0] }, { at: [0, 0, 10] }, { at: [0, 0.2, 10.4], move: 'hop' }, { at: [0, 0.2, 10.8] }, { at: [0, 0, 11.2], move: 'drop' }, { at: [0, 0, 40] }];

  it('lead control: a full run within the lead, slowing to a trot far behind', () => {
    const T = DOBU.thief;
    expect(leadSpeed(0)).toBe(DOBU.move.run);
    expect(leadSpeed(T.lead)).toBe(DOBU.move.run);
    expect(leadSpeed(T.lead + T.span / 2)).toBeCloseTo((DOBU.move.run + T.slow) / 2, 6);
    expect(leadSpeed(T.lead + T.span)).toBe(T.slow);
    expect(leadSpeed(30)).toBe(T.slow);
    expect(T.slow).toBeGreaterThan(0);
  });

  it('keeps about its lead on a sprinting Haru, hops and drops on its own pace, reaches the goal, never lost', () => {
    const run = new ThiefRun(route);
    let haru: Vec3Tuple = [0, 0, -2];
    const behind: number[] = [];
    let goal = -1;
    let lost = -1;
    let air = 0;
    for (let i = 0; i < 60 * 30 && goal < 0; i++) {
      // Haru sprints along the route (2.6 m/s) a little behind the thief.
      haru = [0, 0, Math.min(haru[2] + 2.6 * DT, run.pose(run.s).pos[2] - 0.2)];
      const ev = run.step(DT, haru);
      if (run.pose(run.s).air) air++;
      if (i > 120) behind.push(run.behind);
      if (ev.includes('goal')) goal = i * DT;
      if (ev.includes('lost')) lost = i * DT;
    }
    expect(goal).toBeGreaterThan(0);
    expect(lost).toBe(-1);
    expect(Math.min(...behind)).toBeGreaterThan(DOBU.thief.lead - 0.6);
    expect(Math.max(...behind)).toBeLessThan(DOBU.thief.lead + 1.2);
    // The hop and the drop each took about hopTime (0.3 s), in the air.
    expect(air * DT).toBeGreaterThan(0.45);
    expect(air * DT).toBeLessThan(0.7);
    // Hop arc: mid hop is above both ends.
    expect(run.pose(10.2).pos[1]).toBeGreaterThan(0.15);
    expect(run.pose(10.2).pos[1]).toBeLessThan(0.3);
  });

  it('Haru standing still: the thief slows, and once Haru is more than 8 m behind for 6 s it is lost (once)', () => {
    const run = new ThiefRun(route);
    const haru: Vec3Tuple = [0, 0, -2];
    let over8 = -1;
    let lost = -1;
    let lostCount = 0;
    let minSpeed = 99;
    for (let i = 0; i < 60 * 25; i++) {
      const t = (i + 1) * DT;
      const ev = run.step(DT, haru);
      if (over8 < 0 && run.behind > DOBU.thief.far) over8 = t;
      if (ev.includes('lost')) {
        lost = t;
        lostCount++;
      }
      if (!run.lost && run.moveOf(run.pose(run.s).seg) === 'run' && run.behind > DOBU.thief.lead + DOBU.thief.span + 0.1) minSpeed = Math.min(minSpeed, run.speed);
    }
    expect(over8).toBeGreaterThan(0);
    expect(lost - over8).toBeGreaterThan(5.95);
    expect(lost - over8).toBeLessThan(6.05);
    expect(lostCount).toBe(1);
    expect(minSpeed).toBeCloseTo(DOBU.thief.slow, 6);
    // Once lost he runs flat out.
    expect(run.lost).toBe(true);
    expect(run.speed).toBe(DOBU.move.run);
  });

  it('Haru coming back within 8 m resets the far timer', () => {
    const run = new ThiefRun(route);
    for (let i = 0; i < 60 * 9; i++) run.step(DT, [0, 0, -2]);
    expect(run.farT).toBeGreaterThan(0);
    run.step(DT, [0, 0, run.s - 1]);
    expect(run.farT).toBe(0);
  });
});
