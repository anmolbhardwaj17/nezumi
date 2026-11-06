import { describe, expect, it } from 'vitest';
import type { Vec3Tuple } from '../../core/events';
import { RatModel } from '../rat';
import type { LeaderFrame } from '../ai/follower';
import { LENS_HIDE, lensHideNext } from '../pup/pupEscort';
import { PUPS, PupLine, type LineBelt, type PupEvent, type PupSpot } from '../pup/pupLine';
import { PRISONER_LINE, PRISONER_LOOKS, PRISONER_RULES, PRISONERS } from './prisonerLine';

const DT = 1 / 60;
const SPOTS: PupSpot[] = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => ({ id: `p${i + 1}`, nest: [-1 + (i % 4) * 0.5, 0, i < 4 ? -0.5 : -1] as Vec3Tuple, yaw: 0 }));
const frame = (pos: Vec3Tuple, yaw: number, speed: number, o: Partial<LeaderFrame> = {}): LeaderFrame => ({ pos: [...pos], yaw, mode: 'ground', speed, sneaking: false, sprinting: false, airJumps: 1, hidden: false, ...o });
const flat = (a: Vec3Tuple, b: Vec3Tuple): number => Math.hypot(a[0] - b[0], a[2] - b[2]);

/** A scripted Haru: straight legs at `speed`, the line stepped every sim step. */
class Haru {
  pos: Vec3Tuple;
  yaw = 0;
  readonly events: PupEvent[] = [];
  constructor(
    readonly line: PupLine,
    start: Vec3Tuple,
  ) {
    this.pos = [...start];
  }
  tick(f: LeaderFrame): void {
    this.events.push(...this.line.step(DT, f));
  }
  walk(to: Vec3Tuple, speed = 1, o: Partial<LeaderFrame> = {}): void {
    const dx = to[0] - this.pos[0];
    const dy = to[1] - this.pos[1];
    const dz = to[2] - this.pos[2];
    if (Math.hypot(dx, dz) > 1e-6) this.yaw = Math.atan2(dx, dz);
    const n = Math.max(1, Math.ceil(Math.hypot(dx, dy, dz) / (speed * DT)));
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

const makeLine = (spots: PupSpot[] = SPOTS): PupLine => new PupLine(spots, PRISONER_LINE);
const posOf = (line: PupLine, id: string): Vec3Tuple => line.all.find((p) => p.id === id)?.pos as Vec3Tuple;
const stateOf = (line: PupLine, id: string): string | undefined => line.all.find((p) => p.id === id)?.out.state;

describe('Mass escort: the prisoner line (P6-019)', () => {
  it('eight rats follow in a line, each on the one ahead, at a steady spacing', () => {
    const line = makeLine();
    const haru = new Haru(line, [0, 0, 0.5]);
    haru.stand(0.1);
    expect(haru.squeak()).toHaveLength(8);
    expect(line.counts()).toMatchObject({ with: 8, total: 8, line: 8, lost: 0 });
    haru.walk([0, 0, 8]);
    haru.walk([6, 0, 8]);
    haru.stand(1);
    expect(line.order).toHaveLength(8);
    let ahead = haru.pos;
    for (const id of line.order) {
      const p = posOf(line, id);
      const d = flat(p, ahead);
      expect(d).toBeGreaterThan(0.25);
      expect(d).toBeLessThan(0.8);
      // On Haru's own path: the z 8 leg.
      expect(Math.abs(p[2] - 8)).toBeLessThan(0.02);
      ahead = p;
    }
  });

  it('a squeak calls only those within 6 m; a caged rat comes only after free', () => {
    const near: PupSpot = { id: 'near', nest: [0, 0, 5.9], yaw: 0 };
    const far: PupSpot = { id: 'far', nest: [0, 0, 6.2], yaw: 0 };
    const caged: PupSpot = { id: 'caged', nest: [0, 0, 1], yaw: 0, caged: true };
    const line = makeLine([near, far, caged]);
    const haru = new Haru(line, [0, 0, 0]);
    haru.stand(0.1);
    expect(PUPS.callRadius).toBe(6);
    expect(haru.squeak()).toEqual(['near']);
    expect(line.state('far')).toBe('nest');
    expect(line.state('caged')).toBe('nest');
    expect(line.gather(['caged'], haru.pos)).toEqual([]);
    expect(line.free(['caged'])).toEqual(['caged']);
    expect(line.free(['caged'])).toEqual([]);
    expect(haru.squeak()).toEqual(['caged']);
  });

  it('1.5 s of sneaking sits the whole line, and a squeak gets it up', () => {
    const line = makeLine();
    const haru = new Haru(line, [0, 0, 0.5]);
    haru.stand(0.1);
    haru.squeak();
    haru.walk([0, 0, 6]);
    haru.walk([0, 0, 6 + 0.2 * 1.4], 0.2, { sneaking: true });
    expect(line.counts().waiting).toBe(0);
    haru.walk([0, 0, 6.28 + 0.2 * 0.2], 0.2, { sneaking: true });
    expect(line.counts()).toMatchObject({ with: 0, waiting: 8, line: 8 });
    expect(haru.squeak()).toHaveLength(8);
    expect(line.counts()).toMatchObject({ with: 8, waiting: 0 });
  });

  it('a grab loses one for good: the count falls, the line closes up', () => {
    const line = makeLine();
    const haru = new Haru(line, [0, 0, 0.5]);
    haru.stand(0.1);
    haru.squeak();
    haru.walk([0, 0, 7]);
    const id = line.order[3] as string;
    const behind = line.order[4] as string;
    expect(line.grab(id)).toBe(true);
    expect(line.grab(id)).toBe(false);
    expect(line.counts()).toMatchObject({ with: 7, lost: 1, line: 7, total: 8 });
    expect(line.order).not.toContain(id);
    haru.walk([0, 0, 9]);
    haru.stand(1);
    expect(flat(posOf(line, behind), posOf(line, line.order[2] as string))).toBeLessThan(0.8);
    expect(haru.squeak()).not.toContain(id);
  });

  it('gas sends a rat back to where it started', () => {
    const line = makeLine();
    const haru = new Haru(line, [0, 0, 0.5]);
    haru.stand(0.1);
    haru.squeak();
    haru.walk([0, 0, 4]);
    const id = line.order[7] as string;
    expect(line.gas(id)).toBe(true);
    expect(line.counts()).toMatchObject({ fleeing: 1, line: 7 });
    haru.stand(12);
    expect(line.state(id)).toBe('nest');
  });

  it('squeezes and hops 0.25 m with Haru; a 0.3 m hop stops it', () => {
    const line = makeLine(SPOTS.slice(0, 1));
    const haru = new Haru(line, [-1, 0, 0]);
    haru.stand(0.1);
    haru.squeak();
    haru.walk([0, 0, 1]);
    haru.walk([0, 0, 1.4], 0.25, { mode: 'squeeze' });
    haru.walk([0, 0, 2]);
    haru.walk([0, 0.25, 2.5], 1, { mode: 'air' });
    haru.walk([0, 0.25, 3.5]);
    haru.stand(1);
    const seen = line.follower('p1')?.trail.segments.filter((s) => s.verb === 'squeeze' || s.verb === 'jump') ?? [];
    expect(seen.every((s) => s.followable)).toBe(true);
    expect(posOf(line, 'p1')[1]).toBeCloseTo(0.25, 2);
    haru.walk([0, 0.55, 3.8], 1, { mode: 'air' });
    haru.walk([0, 0.55, 5]);
    haru.stand(1);
    const hop = line.follower('p1')?.trail.segments.find((s) => s.why === 'too high');
    expect(hop).toBeTruthy();
    expect(posOf(line, 'p1')[1]).toBeCloseTo(0.25, 2);
    expect(stateOf(line, 'p1')).toBe('blocked');
  });

  it.each([
    ['a pole', 'climb', 'no climb'],
    ['a balance line', 'balance', 'no balance'],
    ['a swing cord', 'swing', 'mode swing'],
  ] as const)('stops and waits at %s (blocked), never takes it', (_what, mode, why) => {
    expect(PRISONER_RULES.climb).toBe(false);
    const line = makeLine(SPOTS.slice(0, 2));
    const haru = new Haru(line, [-1, 0, 0]);
    haru.stand(0.1);
    haru.squeak();
    haru.walk([0, 0, 2]);
    haru.walk([0, 1.5, 2.2], 0.6, { mode });
    haru.walk([0, 1.5, 4]);
    haru.stand(3);
    expect(line.follower(line.order[0] as string)?.trail.segments.some((s) => s.why === why)).toBe(true);
    const front = line.order[0] as string;
    expect(posOf(line, front)[1]).toBeLessThan(0.01);
    expect(stateOf(line, front)).toBe('blocked');
  });

  describe('the belt', () => {
    const belt: LineBelt = { id: 'b', speed: 0.4, velocity: [0, 0.4] };
    /** A belt along z 2 to 7 at floor height (a test floor: only the carry matters). */
    const beltAt = (p: Vec3Tuple): LineBelt | null => (p[2] >= 2 && p[2] <= 7 ? belt : null);

    it('boards and leaves with Haru, carried at the belt speed while it stands', () => {
      const line = makeLine(SPOTS.slice(0, 4));
      line.beltAt = beltAt;
      const haru = new Haru(line, [0, 0, 0.5]);
      haru.stand(0.1);
      haru.squeak();
      haru.walk([0, 0, 2.2]);
      // Haru stands on the belt: it moves him (speed 0 is his own, over the belt).
      const n = Math.round(4.8 / 0.4 / DT);
      let moved = 0;
      for (let k = 0; k < n; k++) {
        haru.pos = [0, 0, haru.pos[2] + 0.4 * DT];
        const id = line.order[1] as string;
        const a = posOf(line, id)[2];
        haru.tick(frame(haru.pos, 0, 0));
        moved = Math.max(moved, posOf(line, id)[2] - a);
      }
      expect(line.counts().with).toBe(4);
      expect(moved).toBeGreaterThanOrEqual(0.4 * DT * 0.9);
      haru.walk([0, 0, 11]);
      haru.stand(1);
      const rides = haru.events.filter((e): e is Extract<PupEvent, { kind: 'ride' }> => e.kind === 'ride');
      expect(rides.filter((e) => e.phase === 'board').map((e) => e.id).sort()).toEqual(['p1', 'p2', 'p3', 'p4']);
      expect(rides.filter((e) => e.phase === 'off').map((e) => e.id).sort()).toEqual(['p1', 'p2', 'p3', 'p4']);
    });

    it('a rat told to sit on the belt is carried on, sitting', () => {
      const line = makeLine(SPOTS.slice(0, 1));
      line.beltAt = beltAt;
      const haru = new Haru(line, [-1, 0, 0]);
      haru.stand(0.1);
      haru.squeak();
      haru.walk([0, 0, 1]);
      haru.walk([0, 0, 3.2]);
      haru.walk([0, 0, 3.6 + 0.2 * 1.7], 0.2, { sneaking: true });
      expect(line.counts().waiting).toBe(1);
      const z0 = posOf(line, 'p1')[2];
      expect(z0).toBeGreaterThan(2);
      haru.walk([0, 0, 7.6], 0.4);
      expect(line.state('p1')).toBe('sit');
      expect(line.all[0]?.out.rate).toBe(0);
      expect(posOf(line, 'p1')[2]).toBeGreaterThan(z0 + 0.5);
    });
  });

  it('eight looks: four clan, four Dobu-kai, each its own build, at most 15k triangles and 2 draw calls, the squeeze gap fits', () => {
    expect(PRISONER_LOOKS).toHaveLength(PRISONERS.max);
    expect(PRISONER_LOOKS.filter((l) => l.id?.includes('clan'))).toHaveLength(4);
    expect(PRISONER_LOOKS.filter((l) => l.id?.includes('dobu'))).toHaveLength(4);
    expect(new Set(PRISONER_LOOKS.map((l) => `${l.scale}:${l.build}:${l.snout}`)).size).toBe(8);
    for (const look of PRISONER_LOOKS) {
      const m = new RatModel({ ...look });
      const a = m.anatomy();
      expect(a.triangles).toBeLessThanOrEqual(PRISONERS.trianglesEach);
      expect(a.drawCalls).toBe(PRISONERS.drawCallsEach);
      expect(m.bone('skull')).toBeTruthy();
      expect(a.bones.length).toBeGreaterThan(30);
      // The Dobu-kai are olive: green about equal to red, blue well under; the clan browns have red over green.
      const f = look.fur as number;
      const [r, g, b] = [(f >> 16) & 255, (f >> 8) & 255, f & 255];
      if (look.id?.includes('dobu')) expect(g - b).toBeGreaterThan(20);
      if (look.id?.includes('dobu')) expect(Math.abs(r - g)).toBeLessThan(6);
      else expect(r - g).toBeGreaterThan(5);
      m.dispose();
    }
  });

  it('P6-022: a rat freed by a rescue has a new home where its release beat left it; a squeak calls it from there', () => {
    const line = new PupLine(SPOTS.map((s) => ({ ...s, caged: s.id === 'p8' })), PRISONER_LINE);
    const at: Vec3Tuple = [3, 0, 3];
    expect(line.free(['p8'])).toEqual(['p8']);
    line.rehome('p8', at, 1);
    const p8 = () => line.all.find((p) => p.id === 'p8');
    expect(p8()?.pos).toEqual(at);
    line.step(DT, frame([3.5, 0, 3.5], 0, 0));
    expect(p8()?.pos).toEqual(at);
    expect(line.squeak(at, [3.5, 0, 3.5])).toContain('p8');
  });
});

describe('a line rat against the lens (LENS_HIDE, P6-054)', () => {
  it('hides inside r, shows again past the band, never flickers inside it', () => {
    expect(lensHideNext(false, LENS_HIDE.r + 0.001)).toBe(false);
    expect(lensHideNext(false, LENS_HIDE.r - 0.001)).toBe(true);
    const mid = (LENS_HIDE.r + LENS_HIDE.show) / 2;
    expect(lensHideNext(true, mid)).toBe(true);
    expect(lensHideNext(false, mid)).toBe(false);
    expect(lensHideNext(true, LENS_HIDE.show + 0.001)).toBe(false);
  });
});
