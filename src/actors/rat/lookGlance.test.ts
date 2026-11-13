import { describe, expect, it } from 'vitest';
import { GLANCE_LOOK, GlanceEnvelope, LOOK_BLEND, LookBlend } from './lookGlance';
import { LOOK_PICK, LookChooser, type LookPoint } from './lookTargets';

const DEG = Math.PI / 180;
const rat = { pos: { x: 0, y: 0.05, z: 0 }, yaw: 0 };
/** A point `d` m from the rat, `off` deg off its heading (yaw 0 faces +z), on its eye level. */
const at = (off: number, d = 1, y = 0.05): LookPoint => ({ x: Math.sin(off * DEG) * d, y, z: Math.cos(off * DEG) * d });

describe('P7-226 glance cone: the objective only ahead, not over the shoulder', () => {
  it('takes the objective within about 70 degrees of the heading and drops it beyond', () => {
    const c = new LookChooser();
    expect(GLANCE_LOOK.cone).toBeGreaterThan(65 * DEG);
    expect(GLANCE_LOOK.cone).toBeLessThan(75 * DEG);
    for (const off of [0, 30, -45, 65, -65]) expect(c.pick(0, rat, [], [], 1, at(off))?.kind, `${off} deg`).toBe('objective');
    for (const off of [75, -80, 100, 130, -130, 180]) expect(c.pick(0, rat, [], [], 1, at(off)), `${off} deg`).toBeNull();
    // Before P7-226 the 130 degree target was taken: the negative control keeps the old rule.
    expect(c.pick(0, rat, [], [], 1, at(120), { old: true })?.kind).toBe('objective');
  });

  it('interactables use the same cone; a guard and a sound keep the wide limit', () => {
    const c = new LookChooser();
    expect(c.pick(0, rat, [], [at(40, 0.5)])?.kind).toBe('interactable');
    expect(c.pick(0, rat, [], [at(100, 0.5)])).toBeNull();
    expect(c.pick(0, rat, [at(100, 1, 0)], [])?.kind).toBe('guard');
    c.hear(at(110), 0);
    expect(c.pick(0.2, rat, [], [])?.kind).toBe('sound');
  });

  it('no glance at a goal steeply over or under the eyes', () => {
    const c = new LookChooser();
    expect(c.pick(0, rat, [], [], 1, { x: 0, y: 0.05 + 0.5, z: 1 })?.kind).toBe('objective');
    expect(c.pick(0, rat, [], [], 1, { x: 0, y: 0.05 + 1.5, z: 0.6 })).toBeNull();
  });

  it('no glance while the owner says no (running, jumping); a guard is still watched', () => {
    const c = new LookChooser();
    expect(c.pick(0, rat, [], [at(10, 0.5)], 1, at(10), { glance: false })).toBeNull();
    expect(c.pick(0, rat, [at(10, 1, 0)], [], 1, at(10), { glance: false })?.kind).toBe('guard');
  });
});

describe('P7-226 line of sight: nothing looked at through a wall', () => {
  // A wall along z = 0.5 for x in [-1, 1]: a target beyond it is hidden.
  const sees = (p: LookPoint): boolean => !(p.z > 0.5 && Math.abs(p.x * (0.5 / p.z)) < 1);
  it('skips the objective and a guard behind the wall, and falls through to what is seen', () => {
    const c = new LookChooser();
    expect(c.pick(0, rat, [], [], 1, at(10, 1.5), { sees })).toBeNull();
    expect(c.pick(0, rat, [], [], 1, at(10, 0.4), { sees })?.kind).toBe('objective');
    // The near guard is behind the wall, the far one is seen round its end.
    const guards = [{ x: 0.1, y: 0, z: 1 }, { x: -2.0, y: 0, z: 0.8 }];
    const g = c.pick(0, rat, guards, [], 1, null, { sees });
    expect(g?.kind).toBe('guard');
    expect(g?.pos.x).toBeCloseTo(-2.0);
    // Hidden objective: the seen interactable in front of the wall instead.
    expect(c.pick(0, rat, [], [at(20, 0.3)], 1, at(0, 1.5), { sees })?.kind).toBe('interactable');
    // A sound is heard through the wall.
    c.hear(at(0, 1.5), 0);
    expect(c.pick(0.1, rat, [], [], 1, null, { sees })?.kind).toBe('sound');
  });
});

describe('P7-226 glance envelope: brief, eased in and out', () => {
  const run = (env: GlanceEnvelope, s: number, eligible: boolean | ((t: number) => boolean), dt = 1 / 60): number[] => {
    const w: number[] = [];
    for (let t = 0; t < s; t += dt) w.push(env.step(dt, typeof eligible === 'function' ? eligible(t) : eligible));
    return w;
  };

  it('waits, eases in, holds, eases out and rests while the target stays in sight', () => {
    const env = new GlanceEnvelope();
    const w = run(env, 12, true);
    const dt = 1 / 60;
    const first = w.findIndex((x) => x > 0);
    expect(first * dt).toBeGreaterThanOrEqual(GLANCE_LOOK.delay - dt);
    // Never a jump: the weight moves at most a smoothstep's top slope a frame.
    const top = (1.5 * dt) / Math.min(GLANCE_LOOK.easeIn, GLANCE_LOOK.easeOut, GLANCE_LOOK.lose);
    for (let i = 1; i < w.length; i++) expect(Math.abs((w[i] as number) - (w[i - 1] as number))).toBeLessThanOrEqual(top + 1e-9);
    // Glances, not a constant pull: on less than half the time, at least two separate glances in 12 s.
    const on = w.filter((x) => x > 0.01).length / w.length;
    expect(on).toBeLessThan(0.5);
    let starts = 0;
    for (let i = 1; i < w.length; i++) if ((w[i - 1] as number) === 0 && (w[i] as number) > 0) starts++;
    expect(starts).toBeGreaterThanOrEqual(2);
    // Each glance reaches full weight and lasts about in + hold + out.
    const full = w.filter((x) => x >= 0.999).length * dt;
    expect(full).toBeGreaterThan(GLANCE_LOOK.hold);
  });

  it('losing the target eases out from where it is, no snap', () => {
    const env = new GlanceEnvelope();
    const dt = 1 / 60;
    const w = run(env, 1.5, (t) => t < GLANCE_LOOK.delay + GLANCE_LOOK.easeIn * 0.6);
    const peak = Math.max(...w);
    expect(peak).toBeGreaterThan(0.3);
    expect(peak).toBeLessThan(1);
    for (let i = 1; i < w.length; i++) expect(Math.abs((w[i] as number) - (w[i - 1] as number))).toBeLessThan(0.06);
    expect(w[w.length - 1]).toBe(0);
    expect(env.phase).toBe('rest');
    // It does not start again at once when the target comes back (it rests first).
    const again = run(env, GLANCE_LOOK.rest[0] - 0.2, true, dt);
    expect(Math.max(...again)).toBe(0);
  });
});

describe('P7-226 look blend: a change of target turns, it does not snap', () => {
  const eyes = { x: 0, y: 0.05, z: 0 };
  const yawOf = (p: LookPoint): number => Math.atan2(p.x - eyes.x, p.z - eyes.z);

  it('turns from the old target to the new over LOOK_BLEND.time, smoothly, round the rat', () => {
    const b = new LookBlend();
    const A = at(-60, 1);
    const B = at(60, 1.5);
    const dt = 1 / 60;
    for (let i = 0; i < 30; i++) b.step(dt, eyes, A, 'objective');
    expect(yawOf(b.step(dt, eyes, A, 'objective') as LookPoint)).toBeCloseTo(-60 * DEG, 5);
    const yaws: number[] = [];
    const dists: number[] = [];
    for (let t = 0; t < LOOK_BLEND.time + 0.1; t += dt) {
      const p = b.step(dt, eyes, B, 'guard') as LookPoint;
      yaws.push(yawOf(p));
      dists.push(Math.hypot(p.x - eyes.x, p.y - eyes.y, p.z - eyes.z));
    }
    // First frame still near the old target; the end on the new one.
    expect(Math.abs((yaws[0] as number) + 60 * DEG)).toBeLessThan(3 * DEG);
    expect(yaws[yaws.length - 1]).toBeCloseTo(60 * DEG, 5);
    // Monotonic, no step over the smoothstep's top slope (120 deg over 0.4 s: 7.5 deg a frame).
    for (let i = 1; i < yaws.length; i++) {
      const d = (yaws[i] as number) - (yaws[i - 1] as number);
      expect(d).toBeGreaterThanOrEqual(-1e-9);
      expect(d).toBeLessThanOrEqual(((1.5 * 120 * DEG) / LOOK_BLEND.time) * dt + 1e-6);
    }
    // In direction space the look point stays out at the targets' distance (it never sweeps through the rat's head).
    expect(Math.min(...dists)).toBeGreaterThan(0.99);
  });

  it('a target moving smoothly is followed exactly; a jump counts as a new target; null clears', () => {
    const b = new LookBlend();
    const dt = 1 / 60;
    let p: LookPoint | null = null;
    for (let i = 0; i < 20; i++) p = b.step(dt, eyes, { x: 0.5 + i * 0.01, y: 0, z: 1 }, 'guard');
    expect(p?.x).toBeCloseTo(0.69, 6);
    expect(b.blending).toBe(false);
    b.step(dt, eyes, { x: -0.8, y: 0, z: 1 }, 'guard');
    expect(b.blending).toBe(true);
    expect(b.step(dt, eyes, null, 'guard')).toBeNull();
    // After null the next target starts straight on it (the look layer eases its strength in).
    expect(b.step(dt, eyes, { x: 1, y: 0, z: 1 }, 'objective')?.x).toBe(1);
  });
});

describe('P7-226 numbers', () => {
  it('the glance turns the head less than the threat look, and the eyes cover the rest', () => {
    expect(GLANCE_LOOK.turnLimit).toBeLessThan(45 * DEG);
    expect(GLANCE_LOOK.gain).toBeLessThan(1);
    expect(LOOK_PICK.behind).toBeGreaterThan(GLANCE_LOOK.cone);
  });
});
