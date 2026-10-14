import { describe, expect, it } from 'vitest';
import type { Vec3Tuple } from '../../core/events';
import { ESCORT, EscortFollower, Trail, type LeaderFrame, type TrailVerb } from './follower';

const DT = 1 / 60;

/** A scripted leader: legs of motion in a straight line (a verb mode, a speed), recorded and followed step by step. */
interface Leg {
  mode: string;
  to: Vec3Tuple;
  speed: number;
  sneak?: boolean;
  airJumps?: number;
  lineRadius?: number;
  hidden?: boolean;
  /** Stand still this long (s) at the end. */
  hold?: number;
}

function frame(pos: Vec3Tuple, yaw: number, leg: Leg, moving: boolean): LeaderFrame {
  return {
    pos: [...pos],
    yaw,
    mode: leg.mode,
    speed: moving ? leg.speed : 0,
    sneaking: leg.sneak === true,
    sprinting: false,
    airJumps: leg.airJumps ?? 1,
    hidden: leg.hidden === true,
    lineRadius: leg.lineRadius ?? null,
  };
}

/** Runs the legs; `each` sees every step's follower output. Returns the leader's end and the follower. */
function run(start: Vec3Tuple, legs: Leg[], each?: (o: ReturnType<EscortFollower['step']>, leader: LeaderFrame, t: number) => void, follower = new EscortFollower(), behind = 0.45): { f: EscortFollower; end: Vec3Tuple } {
  let pos: Vec3Tuple = [...start];
  let yaw = 0;
  const first = legs[0] as Leg;
  const d0 = Math.hypot(first.to[0] - start[0], first.to[2] - start[2]) || 1;
  const back: Vec3Tuple = [start[0] - ((first.to[0] - start[0]) / d0) * behind, start[1], start[2] - ((first.to[2] - start[2]) / d0) * behind];
  follower.start(back, Math.atan2(first.to[0] - start[0], first.to[2] - start[2]), pos);
  let t = 0;
  const tick = (f: LeaderFrame): void => {
    follower.trail.record(f, DT);
    const o = follower.step(DT, f);
    each?.(o, f, t);
    t += DT;
  };
  for (const leg of legs) {
    const dx = leg.to[0] - pos[0];
    const dy = leg.to[1] - pos[1];
    const dz = leg.to[2] - pos[2];
    const d = Math.hypot(dx, dy, dz);
    if (Math.hypot(dx, dz) > 1e-6) yaw = Math.atan2(dx, dz);
    const n = Math.max(1, Math.ceil(d / (leg.speed * DT)));
    for (let k = 1; k <= n; k++) {
      pos = [pos[0] + dx / n, pos[1] + dy / n, pos[2] + dz / n];
      tick(frame(pos, yaw, leg, true));
    }
    for (let h = 0; h < Math.round((leg.hold ?? 0) / DT); h++) tick(frame(pos, yaw, leg, false));
  }
  return { f: follower, end: pos };
}

const flat = (a: Vec3Tuple, b: Vec3Tuple): number => Math.hypot(a[0] - b[0], a[2] - b[2]);

describe('Trail recording (P2-029)', () => {
  it('splits the leader trail into verb segments and skips standing still', () => {
    const tr = new Trail();
    tr.reset([0, 0, 0], 0);
    const leg = (mode: string, p: Vec3Tuple, extra: Partial<LeaderFrame> = {}): boolean => tr.record({ pos: p, yaw: 0, mode, speed: 1, sneaking: false, sprinting: false, airJumps: 1, hidden: false, ...extra }, DT);
    expect(leg('ground', [0, 0, 0.02])).toBe(true);
    expect(leg('ground', [0, 0, 0.02])).toBe(false); // stood still: not recorded
    leg('ground', [0, 0, 0.04]);
    leg('climb', [0, 0.02, 0.05]);
    leg('climb', [0, 0.04, 0.05]);
    leg('mantle', [0, 0.06, 0.06]);
    leg('ground', [0, 0.06, 0.1]);
    leg('squeeze', [0, 0.06, 0.12]);
    leg('ground', [0, 0.06, 0.14]);
    expect(tr.segments.map((s) => s.verb)).toEqual(['walk', 'climb', 'hang', 'walk', 'squeeze', 'walk']);
    expect(tr.segments.every((s) => s.followable)).toBe(true);
    expect(tr.segments.filter((s) => s.open).length).toBe(1);
    // Arc length and trail time grow per recorded sample only.
    const last = tr.last;
    expect(last?.tau).toBeCloseTo(8 * DT, 9);
    expect(last?.s).toBeGreaterThan(0.14);
    expect(last?.s).toBeLessThan(0.2);
  });

  it('marks a double jump, a thin line and an unknown mode as moves Kobu cannot follow', () => {
    const tr = new Trail();
    tr.reset([0, 0, 0], 0);
    const rec = (mode: string, p: Vec3Tuple, extra: Partial<LeaderFrame> = {}): boolean => tr.record({ pos: p, yaw: 0, mode, speed: 1, sneaking: false, sprinting: false, airJumps: 1, hidden: false, ...extra }, DT);
    rec('air', [0, 0.05, 0.02]);
    rec('air', [0, 0.1, 0.04]);
    rec('ground', [0, 0, 0.1]);
    rec('air', [0, 0.05, 0.12]);
    rec('air', [0, 0.1, 0.14], { airJumps: 0 }); // the double jump
    rec('ground', [0, 0, 0.3]);
    rec('balance', [0, 0, 0.35], { lineRadius: 0.03 });
    rec('ground', [0, 0, 0.4]);
    rec('balance', [0, 0.2, 0.45], { lineRadius: 0.003 });
    rec('ground', [0, 0, 0.5]);
    rec('swing', [0, 0.3, 0.6]);
    const segs = tr.segments.map((s) => `${s.verb}:${s.followable ? 'ok' : s.why}`);
    expect(segs).toEqual(['walk:ok', 'jump:ok', 'walk:ok', 'jump:double jump', 'walk:ok', 'balance:ok', 'walk:ok', 'balance:thin line', 'walk:ok', 'walk:mode swing']);
  });

  it('keeps a bounded trail and trims behind the follower', () => {
    const tr = new Trail();
    tr.reset([0, 0, 0], 0);
    for (let i = 1; i <= ESCORT.maxSamples + 500; i++) tr.record({ pos: [0, 0, i * 0.01], yaw: 0, mode: 'ground', speed: 0.6, sneaking: false, sprinting: false, airJumps: 1, hidden: false }, DT);
    expect(tr.length).toBe(ESCORT.maxSamples);
    expect(tr.first).toBe(501);
    expect(tr.at(tr.first).pos[2]).toBeCloseTo(5.01, 6);
  });
});

describe('Escort follower replay (P2-029)', () => {
  // The den route in miniature: walk, climb a 0.7 m wall, walk on top, a single jump down, walk, squeeze, walk.
  const route: Leg[] = [
    { mode: 'ground', to: [0, 0, 1.0], speed: 1.1 },
    { mode: 'climb', to: [0, 0.7, 1.05], speed: 0.32 },
    { mode: 'mantle', to: [0, 0.7, 1.16], speed: 0.4 },
    { mode: 'ground', to: [0, 0.7, 1.6], speed: 1.1 },
    { mode: 'air', to: [0, 0, 2.0], speed: 2.0 },
    { mode: 'ground', to: [0, 0, 2.6], speed: 1.1 },
    { mode: 'squeeze', to: [0, 0, 2.95], speed: 0.22 },
    { mode: 'ground', to: [0, 0, 3.8], speed: 1.1, hold: 3 },
  ];

  it('replays the segments in the order the leader made them and ends 0.3 to 0.6 m behind him', () => {
    const visited: TrailVerb[] = [];
    let maxWalkGap = 0;
    const { f, end } = run([0, 0, 0], route, (o, l, t) => {
      const v = o.sample.verb;
      if (visited[visited.length - 1] !== v) visited.push(v);
      if (t > 1 && l.mode === 'ground' && o.sample.verb === 'walk' && o.state === 'follow') maxWalkGap = Math.max(maxWalkGap, o.gap);
    });
    expect(visited).toEqual(['walk', 'climb', 'hang', 'walk', 'jump', 'walk', 'squeeze', 'walk']);
    const gap = flat(f.pos, end);
    expect(gap).toBeGreaterThanOrEqual(0.3);
    expect(gap).toBeLessThanOrEqual(0.6);
    expect(f.state).toBe('wait');
    // A slow climb replayed while Haru already walks on opens the gap (he climbs at most `maxVerb` x the pace); he catches up after.
    expect(maxWalkGap).toBeLessThan(2.2);
  });

  it('replays the climb with the leader pace, never faster than the climb allows', () => {
    const climbRates: number[] = [];
    run([0, 0, 0], route, (o) => {
      if (o.sample.verb === 'climb' && o.rate > 0) climbRates.push(o.rate);
    });
    expect(climbRates.length).toBeGreaterThan(30);
    expect(Math.max(...climbRates)).toBeLessThanOrEqual(ESCORT.maxVerb + 1e-9);
  });

  it('freezes within 0.5 s when Haru sneaks and moves again within 0.5 s after', () => {
    const legs: Leg[] = [
      { mode: 'ground', to: [0, 0, 2], speed: 1.1 },
      { mode: 'ground', to: [0, 0, 2.6], speed: 0.45, sneak: true },
      { mode: 'ground', to: [0, 0, 4], speed: 1.1 },
    ];
    let sneakAt = -1;
    let stoppedAt = -1;
    let releaseAt = -1;
    let movedAt = -1;
    let prev: Vec3Tuple | null = null;
    run([0, 0, 0], legs, (o, l, t) => {
      const moved = prev ? flat(o.pos, prev) > 1e-5 : false;
      prev = [...o.pos];
      if (l.sneaking && sneakAt < 0) sneakAt = t;
      if (sneakAt >= 0 && stoppedAt < 0 && !moved) stoppedAt = t;
      if (stoppedAt >= 0 && l.sneaking) expect(moved).toBe(false);
      if (sneakAt >= 0 && !l.sneaking && releaseAt < 0) releaseAt = t;
      if (releaseAt >= 0 && movedAt < 0 && moved) movedAt = t;
    });
    expect(stoppedAt - sneakAt).toBeLessThan(0.5);
    expect(movedAt - releaseAt).toBeLessThan(0.5);
  });

  it('finishes a jump it started even when Haru sneaks mid air', () => {
    const legs: Leg[] = [
      { mode: 'ground', to: [0, 0, 1], speed: 1.1 },
      { mode: 'air', to: [0, 0, 1.6], speed: 2 },
      { mode: 'ground', to: [0, 0, 1.8], speed: 1.1, sneak: true, hold: 2 },
    ];
    const f = new EscortFollower();
    let airFrozen = 0;
    run([0, 0, 0], legs, (o) => {
      if (o.sample.verb === 'jump' && o.rate === 0) airFrozen++;
    }, f);
    expect(airFrozen).toBe(0);
  });

  it('waits before a double jump, squeaks once left behind, and rejoins when Haru comes back', () => {
    const legs: Leg[] = [
      { mode: 'ground', to: [0, 0, 1], speed: 1.1 },
      { mode: 'air', to: [0, 0.2, 1.2], speed: 2 },
      { mode: 'air', to: [0, 0.5, 1.4], speed: 2, airJumps: 0 },
      { mode: 'ground', to: [0, 0.5, 4.6], speed: 1.1, hold: 2 },
    ];
    const f = new EscortFollower();
    let squeaks = 0;
    let barks: string[] = [];
    run([0, 0, 0], legs, (o) => {
      for (const e of o.events) {
        if (e.kind === 'squeak') squeaks++;
        if (e.kind === 'bark') barks.push(e.bark);
      }
    }, f);
    expect(f.state).toBe('blocked');
    expect(f.pos[2]).toBeLessThanOrEqual(1.0 + 1e-6);
    expect(f.pos[2]).toBeGreaterThan(0.95);
    expect(squeaks).toBeGreaterThanOrEqual(1);
    expect(barks).toContain('left_behind');
    // Haru drops back down and walks back to him: he follows again.
    barks = [];
    let resumed = false;
    run([0, 0, 1.3], [{ mode: 'ground', to: [0, 0, 3], speed: 1.1, hold: 2 }], (o) => {
      if (o.state === 'follow') resumed = true;
    }, f);
    expect(resumed).toBe(true);
    expect(f.pos[2]).toBeGreaterThan(2.3);
  });

  it('hides in the spot Haru hides in and comes out after him', () => {
    const legs: Leg[] = [
      { mode: 'ground', to: [0, 0, 1.5], speed: 1.1 },
      { mode: 'hide', to: [0, 0, 1.6], speed: 0.4, hidden: true, hold: 2 },
    ];
    const f = new EscortFollower();
    let last: ReturnType<EscortFollower['step']> | null = null;
    const { end } = run([0, 0, 0], legs, (o) => (last = o), f);
    const o = last as unknown as ReturnType<EscortFollower['step']>;
    expect(o.hidden).toBe(true);
    expect(o.state).toBe('hide');
    expect(flat(o.pos, end)).toBeLessThan(0.15);
    let out = false;
    run([0, 0, 1.6], [{ mode: 'ground', to: [0, 0, 3], speed: 1.1, hold: 2 }], (r) => {
      if (!r.hidden && r.state === 'follow') out = true;
    }, f);
    expect(out).toBe(true);
  });

  it('a trap holds him until he is freed, squeaking for Haru', () => {
    const f = new EscortFollower();
    f.start([0, 0, 0], 0, [0, 0, 2], { stuck: true });
    let squeaks = 0;
    for (let i = 0; i < 12 * 60; i++) {
      const o = f.step(DT, { pos: [0, 0, 2], yaw: 0, mode: 'ground', speed: 0, sneaking: false, sprinting: false, airJumps: 1, hidden: false });
      expect(o.state).toBe('stuck');
      expect(o.pos[2]).toBe(0);
      squeaks += o.events.filter((e) => e.kind === 'squeak').length;
    }
    expect(squeaks).toBe(Math.floor((12 - 1) / ESCORT.stuckEvery) + 1);
    f.free([0, 0, 2]);
    let z = 0;
    for (let i = 0; i < 4 * 60; i++) z = f.step(DT, { pos: [0, 0, 2], yaw: 0, mode: 'ground', speed: 0, sneaking: false, sprinting: false, airJumps: 1, hidden: false }).pos[2];
    expect(z).toBeGreaterThan(2 - 0.6);
    expect(z).toBeLessThan(2 - 0.3 + 1e-6);
  });

  it('never walks onto a leader pacing back and forth (no shortcut onto him; P2-030: he stops when she is close in a straight line)', () => {
    const legs: Leg[] = [{ mode: 'ground', to: [0, 0, 1.2], speed: 1.1, hold: 1 }];
    for (let i = 0; i < 12; i++) legs.push({ mode: 'ground', to: [0, 0, i % 2 ? 1.2 : 0.95], speed: 0.8 });
    let minDist = Infinity;
    let closing = 0;
    let last: Vec3Tuple | null = null;
    run([0, 0, 0], legs, (o, l, t) => {
      if (t > 2) minDist = Math.min(minDist, flat(o.pos, l.pos));
      // How far one step of his brings him toward her while she is inside the near stop: walking would be 1.3 cm a step;
      // only the sidestep easing back onto his trail (a millimetre or two) may.
      if (last && t > 2 && flat(o.pos, l.pos) < ESCORT.nearStop - 0.01) closing = Math.max(closing, flat(last, l.pos) - flat(o.pos, l.pos));
      last = [...o.pos];
    });
    expect(minDist).toBeGreaterThanOrEqual(0.1);
    expect(closing).toBeLessThan(0.004);
  });

  it('is put back with Haru after a teleport', () => {
    const f = new EscortFollower();
    f.start([0, 0, 0], 0, [0, 0, 0.45]);
    const o = f.step(DT, { pos: [3, 0, 3], yaw: 0, mode: 'ground', speed: 0, sneaking: false, sprinting: false, airJumps: 1, hidden: false });
    // No world hooks: on her spot (and already starting to step out of her way, P2-030).
    expect(flat(o.pos, [3, 0, 3])).toBeLessThan(0.03);
  });

  it('P2-030: after a teleport stands behind Haru where the world has room, not on her', () => {
    const f = new EscortFollower();
    f.world = { place: (_l, want) => want, free: () => true };
    f.start([0, 0, 0], 0, [0, 0, 0.45]);
    const lead = { pos: [3, 0, 3] as [number, number, number], yaw: 0, mode: 'ground', speed: 0, sneaking: false, sprinting: false, airJumps: 1, hidden: false };
    let o = f.step(DT, lead);
    for (let i = 0; i < 60; i++) o = f.step(DT, lead);
    const d = flat(o.pos, lead.pos);
    expect(d).toBeGreaterThan(ESCORT.teleportBack - 0.05);
    // Behind her (she faces +z): at smaller z.
    expect(o.pos[2]).toBeLessThan(lead.pos[2] - 0.25);
  });

  it('P2-030: steps aside when Haru walks onto him (no collider), only where the world says it is free', () => {
    const f = new EscortFollower();
    f.world = { free: () => true };
    f.start([0, 0, 0], 0, null);
    const at = (p: [number, number, number]) => ({ pos: p, yaw: Math.PI, mode: 'ground', speed: 0.3, sneaking: false, sprinting: false, airJumps: 1, hidden: false });
    // Haru walks back from 0.5 m ahead straight through his spot.
    let o = f.step(DT, at([0, 0, 0.5]));
    let minD = Infinity;
    for (let i = 0; i < 120; i++) {
      const z = Math.max(-0.02, 0.5 - i * 0.01);
      f.trail.record(at([0.01, 0, z]), DT);
      o = f.step(DT, at([0.01, 0, z]));
      if (i > 60) minD = Math.min(minD, flat(o.pos, [0.01, 0, z]));
    }
    expect(minD).toBeGreaterThan(ESCORT.personal * 0.7);
    // A wall on every side: he stays put (on his trail, under her).
    const g = new EscortFollower();
    g.world = { free: () => false };
    g.start([0, 0, 0], 0, null);
    for (let i = 0; i < 60; i++) o = g.step(DT, at([0, 0, 0]));
    expect(flat(o.pos, [0, 0, 0])).toBeLessThan(1e-6);
  });
});
