import { describe, expect, it } from 'vitest';
import type { Vec3Tuple } from '../../core/events';
import { CrowBrain, type CrowEvent, type CrowHome, type CrowSense } from './crowBrain';
import { CROW } from './tuning';

const DT = 1 / 60;
const home = (o: Partial<CrowHome> = {}): CrowHome => ({ center: [0, 0, 0], radius: 4, height: 7.6, roost: [3, 1.2, 3], roostYaw: 0.5, dir: 1, phase: 0, ...o });

type Timed = CrowEvent & { at: number };

/** Steps `sec` s of sim; `sense` is asked each step with the time since the run began. */
function run(b: CrowBrain, sec: number, sense: (t: number) => CrowSense, out: Timed[] = [], t0 = 0): Timed[] {
  const n = Math.round(sec / DT);
  for (let i = 1; i <= n; i++) {
    const t = t0 + i * DT;
    for (const e of b.step(DT, sense(t))) out.push({ ...e, at: t });
  }
  return out;
}

const openAt = (rat: Vec3Tuple, o: Partial<CrowSense> = {}): CrowSense => ({ rat, open: true, dodging: false, night: false, ...o });
const first = (ev: Timed[], phase: CrowEvent['phase']): Timed | undefined => ev.find((e) => e.phase === phase);

describe('crow brain (P4-006)', () => {
  it('locks on a rat in the open within 8 m across, dives after the 1.2 s lock', () => {
    const b = new CrowBrain(home());
    const ev = run(b, 3, () => openAt([1, 0, 0]));
    const lock = first(ev, 'lock');
    const dive = first(ev, 'dive');
    expect(lock).toBeDefined();
    expect(dive).toBeDefined();
    expect(lock!.at).toBeLessThan(0.05);
    expect(dive!.at - lock!.at).toBeCloseTo(CROW.lock, 1);
  });

  it('never locks on a rat 8.5 m across, and sees one 7.9 m across even 7.6 m up', () => {
    const b = new CrowBrain(home({ radius: 0.01 }));
    expect(run(b, 5, () => openAt([8.5, 0, 0])).some((e) => e.phase === 'lock')).toBe(false);
    const c = new CrowBrain(home({ radius: 0.01 }));
    expect(first(run(c, 0.5, () => openAt([7.9, 0, 0])), 'lock')).toBeDefined();
  });

  it('telegraphs for 1.0 s: the spot is fixed 0.4 s before the hit', () => {
    const b = new CrowBrain(home());
    const ev = run(b, 4, () => openAt([1, 0, 0]));
    const dive = first(ev, 'dive')!;
    const aim = first(ev, 'aim')!;
    const hit = first(ev, 'hit')!;
    expect(hit.at - dive.at).toBeCloseTo(CROW.dive.time, 2);
    expect(hit.at - aim.at).toBeCloseTo(CROW.dive.aimFix, 2);
    // At the strike the crow is just over the spot.
    expect(hit.pos[1]).toBeCloseTo(CROW.dive.strikeY, 2);
    expect(Math.hypot(hit.pos[0] - 1, hit.pos[2])).toBeLessThan(0.01);
  });

  it('hits within the 0.35 m circle round the spot locked 0.4 s before impact, misses past it', () => {
    // The rat walks east at 0.5 m/s: a dry run finds when the spot is fixed.
    const walk = (t: number): CrowSense => openAt([1 + 0.5 * t, 0, 0]);
    const aimT = first(run(new CrowBrain(home()), 4, walk), 'aim')!.at;
    for (const [away, phase] of [
      [0.33, 'hit'],
      [0.37, 'miss'],
    ] as const) {
      const b = new CrowBrain(home());
      // After the aim the rat stands `away` m east of the fixed spot for the strike.
      const ev = run(b, 4, (t) => (t > aimT + 0.05 && b.spot ? openAt([b.spot[0] + away, 0, b.spot[2]]) : walk(t)));
      const strike = ev.find((e) => e.phase === 'hit' || e.phase === 'miss')!;
      expect(strike.phase, `${away} m from the spot`).toBe(phase);
      // The spot is where the rat was at the aim time (it followed him until then).
      expect(strike.spot![0]).toBeCloseTo(1 + 0.5 * aimT, 1);
      if (phase === 'miss') expect(strike.why).toBe('out');
    }
  });

  it('cover breaks the lock (no dive), and cover in the dive aborts it', () => {
    const b = new CrowBrain(home());
    const ev = run(b, 3, (t) => openAt([1, 0, 0], { open: t < 0.8 }));
    expect(first(ev, 'lock')).toBeDefined();
    expect(first(ev, 'lost')?.why).toBe('cover');
    expect(first(ev, 'dive')).toBeUndefined();
    expect(b.mode).toBe('circle');
    // Under cover the whole time: never locks.
    const c = new CrowBrain(home());
    expect(run(c, 20, () => openAt([1, 0, 0], { open: false })).length).toBe(0);
    // Into cover in the middle of the dive: it pulls up without a hit.
    const diveAt = first(run(new CrowBrain(home()), 3, () => openAt([1, 0, 0])), 'dive')!.at;
    const d = new CrowBrain(home());
    const ev2 = run(d, 4, (t) => openAt([1, 0, 0], { open: t < diveAt + 0.5 }));
    expect(first(ev2, 'miss')?.why).toBe('cover');
    expect(first(ev2, 'hit')).toBeUndefined();
    expect(d.cooldown).toBeGreaterThan(0);
  });

  it('a dodge on the telegraph avoids the hit', () => {
    const b = new CrowBrain(home());
    const dive = first(run(b, 3, () => openAt([1, 0, 0])), 'dive')!;
    const c = new CrowBrain(home());
    // The rat stays on the spot but rolls 0.5 s into the dive (a dodge that does not even leave the circle).
    const ev = run(c, 4, (t) => openAt([1, 0, 0], { dodging: t > dive.at + 0.5 && t < dive.at + 0.6 }));
    const strike = ev.find((e) => e.phase === 'hit' || e.phase === 'miss');
    expect(strike?.phase).toBe('miss');
    expect(strike?.why).toBe('dodge');
    // A dodge during the lock (before the dive) does not save it.
    const d = new CrowBrain(home());
    const ev2 = run(d, 4, (t) => openAt([1, 0, 0], { dodging: t > 0.3 && t < 0.6 }));
    expect(first(ev2, 'hit')).toBeDefined();
  });

  it('cools down 4 s after a strike before it locks again', () => {
    const b = new CrowBrain(home());
    const ev = run(b, 12, () => openAt([1, 0, 0]));
    const hits = ev.filter((e) => e.phase === 'hit');
    const locks = ev.filter((e) => e.phase === 'lock');
    expect(hits.length).toBeGreaterThanOrEqual(1);
    expect(locks.length).toBeGreaterThanOrEqual(2);
    const relock = locks.find((l) => l.at > hits[0]!.at)!;
    expect(relock.at - hits[0]!.at).toBeGreaterThanOrEqual(CROW.cooldown - 1e-6);
    expect(relock.at - hits[0]!.at).toBeLessThan(CROW.cooldown + 0.1);
  });

  it('roosts at night (never locks), and takes off by day', () => {
    const b = new CrowBrain(home(), true);
    expect(b.mode).toBe('roost');
    expect(b.pos).toEqual([3, 1.2, 3]);
    expect(run(b, 20, () => openAt([3, 0, 2.5], { night: true })).length).toBe(0);
    expect(b.pos).toEqual([3, 1.2, 3]);
    // Dusk turns to night mid circle: it goes to roost (a lock in progress is lost).
    const c = new CrowBrain(home());
    const ev = run(c, 1, (t) => openAt([1, 0, 0], { night: t > 0.5 }));
    expect(first(ev, 'roost')).toBeDefined();
    expect(c.mode).toBe('roost');
    // Morning: it takes off, climbs back to its circle and can lock again.
    const ev2 = run(b, 6, () => openAt([1, 0, 0]));
    expect(first(ev2, 'wake')).toBeDefined();
    expect(first(ev2, 'lock')).toBeDefined();
  });

  it('circles 6 to 10 m over the roof and stays on its circle', () => {
    const b = new CrowBrain(home({ center: [2, 3, -1] }));
    let lo = Infinity;
    let hi = -Infinity;
    run(b, 30, () => {
      lo = Math.min(lo, b.pos[1] - 3);
      hi = Math.max(hi, b.pos[1] - 3);
      expect(Math.hypot(b.pos[0] - 2, b.pos[2] + 1)).toBeCloseTo(4, 3);
      return openAt([40, 3, 40]);
    });
    expect(lo).toBeGreaterThanOrEqual(6);
    expect(hi).toBeLessThanOrEqual(10);
  });

  it('flies continuously: no jump over 0.35 m in a step through lock, dive, strike and recovery', () => {
    const b = new CrowBrain(home());
    let prev: Vec3Tuple = [...b.pos] as Vec3Tuple;
    let worst = 0;
    run(b, 14, () => {
      worst = Math.max(worst, Math.hypot(b.pos[0] - prev[0], b.pos[1] - prev[1], b.pos[2] - prev[2]));
      prev = [...b.pos] as Vec3Tuple;
      return openAt([1, 0, 0]);
    });
    expect(worst).toBeLessThan(0.35);
  });
});

describe('crow swoop (P4-034)', () => {
  it('a roosting crow at night stoops from its roost onto the spot in the dive time, strikes it (never the rat) and pulls up, then roosts again', () => {
    const b = new CrowBrain(home(), true);
    expect(b.mode).toBe('roost');
    const spot: Vec3Tuple = [0, 0, -2];
    const start = b.swoop(spot);
    expect(start.phase).toBe('swoop');
    expect(b.mode).toBe('dive');
    // The rat right under the spot, dodging nothing: no hit, no miss: a strike.
    const ev = run(b, CROW.dive.time + 0.05, () => openAt([0, 0, -2], { night: true }));
    expect(ev.some((e) => e.phase === 'hit' || e.phase === 'miss')).toBe(false);
    const strike = first(ev, 'strike');
    expect(strike).toBeDefined();
    expect(Math.hypot(strike!.pos[0] - spot[0], strike!.pos[2] - spot[2])).toBeLessThan(0.05);
    expect(b.mode).toBe('recover');
    const back = run(b, CROW.recover + 0.1, () => openAt([0, 0, -2], { night: true }));
    expect(first(back, 'roost')).toBeDefined();
    expect(b.mode).toBe('roost');
  });

  it('P7-178: a taught lock holds lockExtra s longer, keeps the lock at the edge of range, breaks only for cover; the dive is the usual one', () => {
    const b = new CrowBrain(home());
    const ev: Timed[] = [];
    run(b, 0.1, () => openAt([1, 0, 0]), ev);
    expect(b.mode).toBe('lock');
    b.lockExtra = 1.5;
    expect(b.lockNeed).toBeCloseTo(CROW.lock + 1.5, 6);
    // Out past 8 m across for a moment: a taught lock is not lost for range.
    run(b, 0.5, () => openAt([14, 0, 0]), ev, 0.1);
    expect(b.mode).toBe('lock');
    run(b, 2.6, () => openAt([1, 0, 0]), ev, 0.6);
    const lock = first(ev, 'lock');
    const dive = first(ev, 'dive');
    expect(dive!.at - lock!.at).toBeCloseTo(CROW.lock + 1.5, 1);
    expect(b.lockExtra).toBe(0);
    const hit = first(run(b, 1.2, () => openAt([1, 0, 0]), [], 3.2), 'hit');
    expect(hit).toBeDefined();
    // Cover still breaks a taught lock; `calm` drops a lock and holds the crow off.
    const c = new CrowBrain(home());
    run(c, 0.1, () => openAt([1, 0, 0]));
    c.lockExtra = 2;
    expect(first(run(c, 0.1, () => openAt([1, 0, 0], { open: false })), 'lost')?.why).toBe('cover');
    const d = new CrowBrain(home());
    run(d, 0.1, () => openAt([1, 0, 0]));
    expect(d.calm(5)).toBe(true);
    expect(d.mode).toBe('circle');
    expect(run(d, 4.5, () => openAt([1, 0, 0])).some((e) => e.phase === 'lock')).toBe(false);
  });
});

describe('P7-437: the stoop lines up in the view', () => {
  // The camera behind the rat looks along +z: the crow should come in from the +z side, in front of the lens.
  const view: [number, number] = [0, 1];
  const rat: Vec3Tuple = [1, 0, 0];

  it('in a lock the crow leaves its circle for a loop reach m out along the view, the lock and dive times unchanged', () => {
    const b = new CrowBrain(home({ phase: Math.PI }));
    const ev = run(b, 3, () => openAt(rat, { view }));
    const lock = first(ev, 'lock')!;
    const dive = first(ev, 'dive')!;
    expect(dive.at - lock.at).toBeCloseTo(CROW.lock, 1);
    // The dive starts in front of the rat along the view, within the loop of the line up point.
    const ahead = dive.pos[2] - rat[2];
    const side = dive.pos[0] - rat[0];
    expect(Math.abs(ahead - CROW.line.reach)).toBeLessThanOrEqual(CROW.line.loop + 0.05);
    expect(Math.abs(side)).toBeLessThanOrEqual(CROW.line.loop + 0.05);
    const hit = first(ev, 'hit')!;
    expect(hit.at - dive.at).toBeCloseTo(CROW.dive.time, 2);
    expect(hit.pos[1]).toBeCloseTo(CROW.dive.strikeY, 2);
  });

  it('the dive at the rat is a straight line that only comes down toward the rat (seen from a camera behind it)', () => {
    const b = new CrowBrain(home({ phase: Math.PI }));
    const cam: Vec3Tuple = [rat[0], 0.15, rat[2] - 1.2];
    let lastElev = Infinity;
    let diving = 0;
    for (let i = 0; i < 4 * 60; i++) {
      b.step(DT, openAt(rat, { view }));
      if (b.mode !== 'dive') continue;
      diving++;
      const dz = b.pos[2] - cam[2];
      const elev = Math.atan2(b.pos[1] - cam[1], Math.hypot(b.pos[0] - cam[0], dz));
      expect(dz).toBeGreaterThan(0); // never behind the lens
      expect(elev).toBeLessThanOrEqual(lastElev + 1e-6);
      lastElev = elev;
    }
    expect(diving).toBeGreaterThan(50);
  });

  it('a lost lock eases the crow back onto its circle (no jump), and with no view it does not line up', () => {
    const b = new CrowBrain(home({ phase: Math.PI }));
    run(b, 1.1, () => openAt(rat, { view }));
    expect(b.mode).toBe('lock');
    expect(b.lineW).toBe(1);
    let prev: Vec3Tuple = [...b.pos];
    let maxStep = 0;
    for (let i = 0; i < 90; i++) {
      b.step(DT, openAt(rat, { view, open: false }));
      maxStep = Math.max(maxStep, Math.hypot(b.pos[0] - prev[0], b.pos[2] - prev[2]));
      prev = [...b.pos];
    }
    expect(b.mode).toBe('circle');
    expect(b.lineW).toBe(0);
    expect(maxStep).toBeLessThan(0.25); // under 15 m/s, never a jump
    const old = new CrowBrain(home());
    const ev = run(old, 3, () => openAt(rat));
    expect(old.lineW).toBe(0);
    expect(first(ev, 'hit')).toBeDefined();
  });

  it('senses from its circle in a lock and from the old stoop in a dive (range and cover are as before the line up)', () => {
    const lined = new CrowBrain(home({ phase: Math.PI }));
    const plain = new CrowBrain(home({ phase: Math.PI }));
    for (let i = 0; i < 2.1 * 60; i++) {
      lined.step(DT, openAt(rat, { view }));
      plain.step(DT, openAt(rat));
      expect(lined.mode).toBe(plain.mode);
      for (let k = 0; k < 3; k++) expect(lined.sightPos[k]).toBeCloseTo(plain.sightPos[k] ?? 0, 6);
      if (plain.mode === 'lock') for (let k = 0; k < 3; k++) expect(plain.sightPos[k]).toBeCloseTo(plain.pos[k] ?? 0, 6);
      if (plain.mode === 'dive') {
        const g = CrowBrain.divePoint(plain.diveFrom!, plain.spot!, plain.t);
        for (let k = 0; k < 3; k++) expect(plain.sightPos[k]).toBeCloseTo(g[k] ?? 0, 6);
      }
    }
    expect(lined.mode).toBe('dive');
    expect(Math.hypot(lined.pos[0] - plain.pos[0], lined.pos[2] - plain.pos[2])).toBeGreaterThan(1);
  });
});
