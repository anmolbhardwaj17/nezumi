import { describe, expect, it } from 'vitest';
import type { Vec3Tuple } from '../../core/events';
import { Trail, type LeaderFrame } from '../ai/follower';
import { PUP_RULES, PUPS, PupLine, type PupEvent, type PupSpot } from './pupLine';

const DT = 1 / 60;

/** Four nests side by side at z = 0, Haru standing just south of them. */
const NESTS: PupSpot[] = [0, 1, 2, 3].map((i) => ({ id: `pup${i + 1}`, nest: [-0.33 + i * 0.22, 0, 0] as Vec3Tuple, yaw: 0 }));

const frame = (pos: Vec3Tuple, yaw: number, speed: number, o: Partial<LeaderFrame> = {}): LeaderFrame => ({ pos: [...pos], yaw, mode: 'ground', speed, sneaking: false, sprinting: false, airJumps: 1, hidden: false, ...o });

/** A scripted Haru: walks straight legs at `speed`, steps the line every sim step; `each` sees the events. */
class Haru {
  pos: Vec3Tuple;
  yaw = 0;
  t = 0;
  readonly events: PupEvent[] = [];
  constructor(
    readonly line: PupLine,
    start: Vec3Tuple,
  ) {
    this.pos = [...start];
  }
  private tick(f: LeaderFrame): void {
    this.events.push(...this.line.step(DT, f));
    this.t += DT;
  }
  walk(to: Vec3Tuple, speed = 0.9, o: Partial<LeaderFrame> = {}): void {
    const dx = to[0] - this.pos[0];
    const dy = to[1] - this.pos[1];
    const dz = to[2] - this.pos[2];
    const d = Math.hypot(dx, dy, dz);
    if (Math.hypot(dx, dz) > 1e-6) this.yaw = Math.atan2(dx, dz);
    const n = Math.max(1, Math.ceil(d / (speed * DT)));
    for (let k = 1; k <= n; k++) {
      this.pos = [this.pos[0] + dx / n, this.pos[1] + dy / n, this.pos[2] + dz / n];
      this.tick(frame(this.pos, this.yaw, speed, o));
    }
  }
  stand(sec: number, o: Partial<LeaderFrame> = {}): void {
    for (let i = 0; i < Math.round(sec / DT); i++) this.tick(frame(this.pos, this.yaw, 0, o));
  }
  squeak(): string[] {
    return this.line.squeak(this.pos, this.pos);
  }
}

const flat = (a: Vec3Tuple, b: Vec3Tuple): number => Math.hypot(a[0] - b[0], a[2] - b[2]);
const pos = (line: PupLine, id: string): Vec3Tuple => line.all.find((p) => p.id === id)?.pos as Vec3Tuple;

describe('Group escort: the line (P3-016)', () => {
  it('a squeak gathers the pups into a line on the trail, each following the one ahead', () => {
    const line = new PupLine(NESTS);
    const haru = new Haru(line, [0, 0, 0.5]);
    haru.stand(0.1);
    expect(haru.squeak()).toEqual(['pup2', 'pup3', 'pup1', 'pup4']);
    expect(line.counts()).toMatchObject({ with: 4, waiting: 0, lost: 0, home: 0 });
    // An L: 5 m south, then 4 m east. Each pup records the one ahead of it.
    haru.walk([0, 0, 5.5]);
    haru.walk([4, 0, 5.5]);
    haru.stand(1.0);
    const order = line.order;
    expect(order).toHaveLength(4);
    // In line order along the way: each pup is behind the one ahead (0.25 to 0.8 m apart), the first behind Haru.
    let ahead = haru.pos;
    for (const id of order) {
      const p = pos(line, id);
      const d = flat(p, ahead);
      expect(d).toBeGreaterThan(0.25);
      expect(d).toBeLessThan(0.8);
      ahead = p;
    }
    // They kept to the trail round the corner: nobody cut across the L's inside (x 0 to 4 at z 5.5 is the second leg).
    for (const id of order) {
      const p = pos(line, id);
      const onFirst = Math.abs(p[0]) < 0.06 && p[2] <= 5.56;
      const onSecond = Math.abs(p[2] - 5.5) < 0.06 && p[0] >= -0.06;
      expect(onFirst || onSecond).toBe(true);
    }
    // The pup at the back follows the trail of the pup ahead of it, not Haru's: its trail's end is where that pup stands.
    const last = order[3] as string;
    const tr = line.follower(last)?.trail;
    expect(tr?.last && flat(tr.last.pos, pos(line, order[2] as string))).toBeLessThan(0.02);
  });

  it('a squeak calls only the pups within 6 m', () => {
    const far: PupSpot[] = [
      { id: 'near', nest: [0, 0, 0], yaw: 0 },
      { id: 'edge', nest: [0, 0, PUPS.callRadius - 0.05], yaw: 0 },
      { id: 'far', nest: [0, 0, PUPS.callRadius + 0.3], yaw: 0 },
      { id: 'high', nest: [0, 6.5, 0], yaw: 0 },
    ];
    const line = new PupLine(far);
    const called = line.squeak([0, 0, 0.2], [0, 0, 0.2]);
    expect(new Set(called)).toEqual(new Set(['near', 'edge']));
    expect(line.state('far')).toBe('nest');
    expect(line.state('high')).toBe('nest');
    expect(line.counts()).toMatchObject({ with: 2, home: 2 });
  });

  it('standing still or sneaking 1.5 s sits them down; they stay until a squeak calls them', () => {
    const line = new PupLine(NESTS);
    const haru = new Haru(line, [0, 0, 0.5]);
    haru.squeak();
    haru.walk([0, 0, 4]);
    // Standing still: 1.4 s is not enough, 1.5 s is.
    haru.stand(1.4);
    expect(line.counts().with).toBe(4);
    haru.stand(0.12);
    expect(line.counts()).toMatchObject({ with: 0, waiting: 4 });
    const sat = line.all.map((p) => [...p.pos] as Vec3Tuple);
    // Haru walks on 3 m: the pups stay where they sat.
    haru.walk([0, 0, 7]);
    line.all.forEach((p, i) => expect(flat(p.pos, sat[i] as Vec3Tuple)).toBeLessThan(0.01));
    // A squeak within 6 m: they come along the trail and catch up.
    expect(haru.squeak()).toHaveLength(4);
    expect(line.counts().with).toBe(4);
    haru.walk([0, 0, 8]);
    // Haru waits for them: the pups still on their way come all the way, then sit (not halfway).
    haru.stand(4);
    expect(line.counts().waiting).toBe(4);
    let ahead2 = haru.pos;
    for (const id of line.order) {
      expect(flat(pos(line, id), ahead2)).toBeLessThan(0.8);
      ahead2 = pos(line, id);
    }
    expect(haru.squeak()).toHaveLength(4);
    // Sneaking for 1.5 s (moving) sits them too.
    haru.walk([0, 0, 9.4], 0.45, { sneaking: true });
    expect(line.counts().waiting).toBe(4);
    // A sitting pup the squeak does not reach drops out of the line and keeps waiting; the rest come.
    haru.walk([0, 0, 13.4]);
    const back = line.order[3] as string;
    expect(flat(pos(line, back), haru.pos)).toBeGreaterThan(PUPS.callRadius - 2.2);
    haru.walk([0, 0, 14.0]);
    const called = haru.squeak();
    const left = line.all.filter((p) => !called.includes(p.id)).map((p) => p.id);
    expect(left.length).toBeGreaterThan(0);
    for (const id of left) expect(line.state(id)).toBe('sit');
    expect(line.order).toEqual(called);
    haru.walk([0, 0, 16]);
    haru.stand(5);
    // The first called pup walks the trail up to Haru past where the left pups sit; the ones left stay put.
    expect(flat(pos(line, called[0] as string), haru.pos)).toBeLessThan(0.8);
    for (const id of left) expect(pos(line, id)[2]).toBeLessThan(8.5);
  });

  it('gas sends a pup back to its nest along its own way; the line closes up behind it', () => {
    const line = new PupLine(NESTS);
    const haru = new Haru(line, [0, 0, 0.5]);
    haru.squeak();
    haru.walk([0, 0, 3]);
    haru.walk([2, 0, 3]);
    const mid = line.order[1] as string;
    const behind = line.order[2] as string;
    expect(line.gas(mid)).toBe(true);
    expect(line.state(mid)).toBe('flee');
    expect(line.order).not.toContain(mid);
    expect(line.gas('nobody')).toBe(false);
    // Running home it keeps to the way it came (the L), never across the corner.
    const nest = NESTS.find((n) => n.id === mid)?.nest as Vec3Tuple;
    let home = false;
    for (let i = 0; i < 60 * 8 && !home; i++) {
      haru.stand(DT);
      const p = pos(line, mid);
      if (line.state(mid) === 'flee' && p[2] > 1.2 && p[2] < 2.8) expect(Math.abs(p[0])).toBeLessThan(0.08);
      home = line.state(mid) === 'nest';
    }
    expect(home).toBe(true);
    expect(flat(pos(line, mid), nest)).toBeLessThan(0.01);
    // The pup behind it took over its trail and follows the pup ahead: it catches up with it.
    haru.walk([3, 0, 3]);
    haru.stand(0.5);
    expect(flat(pos(line, behind), pos(line, line.order[0] as string))).toBeLessThan(0.8);
    // At the nest it is gathered again with a squeak (from within 6 m).
    expect(line.squeak([0, 0, 2], haru.pos)).toContain(mid);
    expect(line.order[line.order.length - 1]).toBe(mid);
    expect(haru.events.some((e) => e.kind === 'state' && e.id === mid && e.to === 'nest')).toBe(true);
  });

  it('a grabbed pup is lost for good; a squeak never calls it back', () => {
    const line = new PupLine(NESTS);
    const haru = new Haru(line, [0, 0, 0.5]);
    haru.squeak();
    haru.walk([0, 0, 2.5]);
    const first = line.order[0] as string;
    expect(line.grab(first)).toBe(true);
    expect(line.state(first)).toBe('lost');
    expect(line.counts()).toMatchObject({ with: 3, lost: 1 });
    expect(line.grab(first)).toBe(false);
    expect(line.gas(first)).toBe(false);
    haru.stand(2);
    expect(haru.squeak()).not.toContain(first);
    // The next pup now follows Haru directly.
    haru.walk([0, 0, 4]);
    expect(flat(pos(line, line.order[0] as string), haru.pos)).toBeLessThan(0.8);
  });
});

describe('Pup trail rules (P3-016): walk, squeeze and hop 0.15 m only', () => {
  const rec = (tr: Trail, mode: string, p: Vec3Tuple, o: Partial<LeaderFrame> = {}): void => void tr.record(frame(p, 0, 1, { mode, ...o }), DT);
  const hop = (tr: Trail, from: Vec3Tuple, rise: number, far = 0.3): void => {
    // A small arc up over and onto a step `rise` m up, `far` m on.
    for (let k = 1; k <= 12; k++) {
      const t = k / 12;
      rec(tr, 'air', [from[0], from[1] + rise * t + 0.12 * Math.sin(Math.PI * t), from[2] + far * t]);
    }
    rec(tr, 'ground', [from[0], from[1] + rise, from[2] + far + 0.02]);
  };

  it('never climbs, hangs or balances', () => {
    const tr = new Trail(PUP_RULES);
    tr.reset([0, 0, 0], 0);
    rec(tr, 'ground', [0, 0, 0.1]);
    rec(tr, 'climb', [0, 0.1, 0.12]);
    rec(tr, 'mantle', [0, 0.2, 0.14]);
    rec(tr, 'ground', [0, 0.2, 0.2]);
    rec(tr, 'balance', [0, 0.2, 0.3], { lineRadius: 0.03 });
    rec(tr, 'squeeze', [0, 0.2, 0.4]);
    rec(tr, 'swing', [0, 0.2, 0.5]);
    const v = tr.segments.map((s) => [s.verb, s.followable, s.why ?? '']);
    expect(v).toEqual([
      ['walk', true, ''],
      ['climb', false, 'no climb'],
      ['hang', false, 'no climb'],
      ['walk', true, ''],
      ['balance', false, 'no balance'],
      ['squeeze', true, ''],
      ['walk', false, 'mode swing'],
    ]);
  });

  it('hops at most 0.15 m up, 0.3 m down, 0.6 m on; a jump into a hang is not a hop', () => {
    const verdict = (rise: number, far = 0.3): string => {
      const tr = new Trail(PUP_RULES);
      tr.reset([0, 0, 0], 0);
      rec(tr, 'ground', [0, 0, 0.05]);
      hop(tr, [0, 0, 0.05], rise, far);
      const j = tr.segments.find((s) => s.verb === 'jump');
      return j?.followable ? 'ok' : (j?.why ?? '?');
    };
    expect(verdict(0.1)).toBe('ok');
    expect(verdict(0.15)).toBe('ok');
    expect(verdict(0.2)).toBe('too high');
    expect(verdict(-0.28)).toBe('ok');
    expect(verdict(-0.4)).toBe('too far down');
    expect(verdict(0, 0.9)).toBe('too far');
    const tr = new Trail(PUP_RULES);
    tr.reset([0, 0, 0], 0);
    rec(tr, 'air', [0, 0.05, 0.05]);
    rec(tr, 'hang', [0, 0.1, 0.1]);
    expect(tr.segments.find((s) => s.verb === 'jump')?.why).toBe('no landing');
    // Kobu's default rules keep any single jump.
    const kobu = new Trail();
    kobu.reset([0, 0, 0], 0);
    rec(kobu, 'ground', [0, 0, 0.05]);
    hop(kobu, [0, 0, 0.05], 0.3);
    expect(kobu.segments.find((s) => s.verb === 'jump')?.followable).toBe(true);
  });

  it('a pup waits before a climb Haru takes and rejoins when he comes back down to it', () => {
    const line = new PupLine([{ id: 'p', nest: [0, 0, 0], yaw: 0 }]);
    const haru = new Haru(line, [0, 0, 0.4]);
    haru.squeak();
    haru.walk([0, 0, 2]);
    // Up a 0.5 m wall and along its top.
    haru.walk([0, 0.5, 2.05], 0.5, { mode: 'climb' });
    haru.walk([0, 0.5, 3], 0.9);
    haru.stand(0.3);
    const p = pos(line, 'p');
    expect(p[1]).toBeLessThan(0.01);
    expect(p[2]).toBeLessThan(2.01);
    expect(line.all[0]?.out.state).toBe('blocked');
    expect(line.state('p')).toBe('follow');
  });
});

describe('Group escort: carried over a region link (P3-031)', () => {
  it('gather puts pups in the line behind Haru without a squeak; counts report the line and its spread', () => {
    const behind: PupSpot[] = [0, 1, 2].map((i) => ({ id: `pup${i + 1}`, nest: [0, 0, -0.3 - i * 0.25] as Vec3Tuple, yaw: 0 }));
    const line = new PupLine(behind);
    const haru = new Haru(line, [0, 0, 0]);
    expect(line.gather(['pup2', 'pup1', 'pup3', 'nope'], haru.pos)).toEqual(['pup2', 'pup1', 'pup3']);
    expect(line.order).toEqual(['pup2', 'pup1', 'pup3']);
    // Already in the line: a second gather is a no-op.
    expect(line.gather(['pup1'], haru.pos)).toEqual([]);
    haru.stand(0.05);
    expect(line.counts()).toMatchObject({ with: 3, line: 3, home: 0 });
    expect(line.counts().spread).toBeGreaterThan(0.25);
    haru.walk([0, 0, 4]);
    haru.stand(3);
    const c = line.counts();
    expect(c.line).toBe(3);
    expect(c.spread).toBeLessThan(1.5);
    for (const id of ['pup1', 'pup2', 'pup3']) expect(flat(pos(line, id), haru.pos)).toBeLessThan(1.5);
    // A pup gassed out of the line leaves it (the line count drops, the spread is measured over the rest).
    line.gas('pup3');
    expect(line.counts().line).toBe(2);
  });

  it('P4-084: hold sits the following pups where they are (a squeak calls nobody), and its end lets them follow again', () => {
    const line = new PupLine(NESTS);
    const haru = new Haru(line, [0, 0, 0.5]);
    haru.squeak();
    haru.walk([0, 0, 3]);
    // Haru stops; the pups are still catching up when the talk starts.
    line.hold(true);
    expect(line.holding).toBe(true);
    // P4-095: the pups the hold sat down still count as with Haru (the HUD chip during the talk).
    expect(line.counts()).toMatchObject({ with: 4, waiting: 0, line: 4 });
    expect(line.all.every((p) => p.state === 'sit')).toBe(true);
    const before = line.order.map((id) => pos(line, id));
    // They stop within a stride (the follower eases its pace down).
    haru.stand(2);
    line.order.forEach((id, i) => expect(flat(pos(line, id), before[i] as Vec3Tuple), id).toBeLessThan(0.1));
    expect(haru.squeak()).toEqual([]);
    expect(line.counts().with).toBe(4);
    line.hold(false);
    expect(line.counts()).toMatchObject({ with: 4, waiting: 0, line: 4 });
    // They walk on up to Haru.
    haru.stand(1.4);
    expect(flat(pos(line, line.order[0] as string), haru.pos)).toBeLessThan(0.7);
  });
});
