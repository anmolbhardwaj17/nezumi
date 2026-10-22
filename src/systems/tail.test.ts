import { describe, expect, it } from 'vitest';
import { LookBackClock, TAIL, TailMeter, lookBackSeed, tailBand } from './tail';

const DT = 1 / 60;
const run = (m: TailMeter, seconds: number, s: { dist: number; sees: boolean; inView?: boolean; targetAlert?: boolean }) => {
  const events = [];
  for (let i = 0; i < Math.round(seconds / DT); i++) events.push(...m.step(DT, { dist: s.dist, sees: s.sees, inView: s.inView ?? false, targetAlert: s.targetAlert ?? false }));
  return events;
};

describe('tail meter bands (GAME.md Chapter 3 systems, Tail a human)', () => {
  it('is green 4 to 12 m with a sight in the last 3 s', () => {
    for (const d of [4, 6, 8, 12]) expect(tailBand({ dist: d, unseen: 0, inView: false })).toEqual({ band: 'green', why: 'ok' });
    expect(tailBand({ dist: 8, unseen: 3, inView: false }).band).toBe('green');
  });
  it('is amber past 12 m, unseen 3 to 6 s, or closer than 4 m', () => {
    expect(tailBand({ dist: 12.5, unseen: 0, inView: false })).toEqual({ band: 'amber', why: 'far' });
    expect(tailBand({ dist: 16, unseen: 0, inView: false })).toEqual({ band: 'amber', why: 'far' });
    expect(tailBand({ dist: 8, unseen: 3.5, inView: false })).toEqual({ band: 'amber', why: 'unseen' });
    expect(tailBand({ dist: 8, unseen: 6, inView: false })).toEqual({ band: 'amber', why: 'unseen' });
    expect(tailBand({ dist: 3.5, unseen: 0, inView: false })).toEqual({ band: 'amber', why: 'close' });
    // Close but out of his view is only amber, even within 3 m.
    expect(tailBand({ dist: 2, unseen: 0, inView: false })).toEqual({ band: 'amber', why: 'close' });
  });
  it('is red past 16 m, unseen over 6 s, or within 3 m in his view', () => {
    expect(tailBand({ dist: 16.1, unseen: 0, inView: false })).toEqual({ band: 'red', why: 'lost' });
    expect(tailBand({ dist: 8, unseen: 6.1, inView: false })).toEqual({ band: 'red', why: 'out_of_sight' });
    expect(tailBand({ dist: 2.9, unseen: 0, inView: true })).toEqual({ band: 'red', why: 'in_view' });
    expect(tailBand({ dist: 3.2, unseen: 0, inView: true })).toEqual({ band: 'amber', why: 'close' });
  });
});

describe('tail meter fails', () => {
  it('fails "lost" after 5 s of red in a row, not before', () => {
    const m = new TailMeter();
    run(m, 2, { dist: 8, sees: true });
    expect(m.band).toBe('green');
    const ev = run(m, 4.9, { dist: 17, sees: true });
    expect(ev).toEqual([{ type: 'band', from: 'green', to: 'red', why: 'lost' }]);
    expect(m.failed).toBeNull();
    expect(m.failIn).toBeCloseTo(0.1, 1);
    const ev2 = run(m, 0.2, { dist: 17, sees: true });
    expect(ev2).toEqual([{ type: 'fail', why: 'lost' }]);
    expect(m.failed).toBe('lost');
    // Failed once: nothing more.
    expect(run(m, 1, { dist: 8, sees: true })).toEqual([]);
  });
  it('a break in the red restarts the 5 s', () => {
    const m = new TailMeter();
    run(m, 4, { dist: 17, sees: true });
    run(m, 0.5, { dist: 10, sees: true });
    run(m, 4, { dist: 17, sees: true });
    expect(m.failed).toBeNull();
    run(m, 1.1, { dist: 17, sees: true });
    expect(m.failed).toBe('lost');
  });
  it('out of sight: amber after 3 s, red after 6 s, lost 5 s later (11 s)', () => {
    const m = new TailMeter();
    const ev = run(m, 10.9, { dist: 8, sees: false });
    expect(ev.map((e) => (e.type === 'band' ? `${e.to}:${e.why}` : e.why))).toEqual(['amber:unseen', 'red:out_of_sight']);
    expect(m.failed).toBeNull();
    run(m, 0.2, { dist: 8, sees: false });
    expect(m.failed).toBe('lost');
  });
  it('fails "seen" the step his meter reaches alert', () => {
    const m = new TailMeter();
    run(m, 1, { dist: 8, sees: true });
    const ev = m.step(DT, { dist: 8, sees: true, inView: false, targetAlert: true });
    expect(ev).toEqual([{ type: 'fail', why: 'seen' }]);
  });
  it('a paused meter (a hand over between regions) keeps its state', () => {
    const m = new TailMeter();
    run(m, 2, { dist: 8, sees: false });
    m.paused = true;
    run(m, 30, { dist: 40, sees: false });
    expect(m.band).toBe('green');
    expect(m.unseen).toBeCloseTo(2, 5);
    m.paused = false;
    run(m, 1.1, { dist: 8, sees: false });
    expect(m.band).toBe('amber');
  });
});

describe('look-back schedule', () => {
  it('stops every 15 to 25 s with a 1 s tell first, seeded', () => {
    const c = new LookBackClock(lookBackSeed('mori'));
    const ev: Array<{ type: string; t: number; index: number }> = [];
    for (let i = 0; i < 60 * 200; i++) for (const e of c.step(DT)) ev.push({ ...e, t: (i + 1) * DT });
    const tells = ev.filter((e) => e.type === 'tell');
    const looks = ev.filter((e) => e.type === 'look');
    const resumes = ev.filter((e) => e.type === 'resume');
    expect(looks.length).toBeGreaterThanOrEqual(6);
    for (let k = 0; k < looks.length; k++) {
      const look = looks[k]!;
      const tell = tells[k]!;
      // The tell is exactly 1 s before the stop.
      expect(look.t - tell.t).toBeCloseTo(TAIL.lookBack.tell, 1);
      // Walking time before this stop (from the start or the last resume) is 15 to 25 s.
      const from = k === 0 ? 0 : resumes[k - 1]!.t;
      const walked = look.t - from;
      expect(walked).toBeGreaterThanOrEqual(TAIL.lookBack.min - 0.02);
      expect(walked).toBeLessThanOrEqual(TAIL.lookBack.max + 0.02);
      expect(walked).toBeCloseTo(c.interval(k), 1);
      // He looks for `look` s, then walks on.
      if (resumes[k]) expect(resumes[k]!.t - look.t).toBeCloseTo(TAIL.lookBack.look, 1);
    }
    // Not all the same length.
    const lens = looks.map((_, k) => c.interval(k));
    expect(Math.max(...lens) - Math.min(...lens)).toBeGreaterThan(1);
  });
  it('is the same for the same seed, whatever the step size', () => {
    const a = new LookBackClock(42);
    const b = new LookBackClock(42);
    const ta: string[] = [];
    const tb: string[] = [];
    for (let i = 0; i < 60 * 90; i++) for (const e of a.step(DT)) ta.push(`${e.type}${e.index}@${Math.round((i + 1) * DT * 10)}`);
    for (let i = 0; i < 30 * 90; i++) for (const e of b.step(2 * DT)) tb.push(`${e.type}${e.index}@${Math.round((i + 1) * 2 * DT * 10)}`);
    expect(tb).toEqual(ta);
  });
  it('the tell eases in over its second; hold freezes the schedule', () => {
    const c = new LookBackClock(7);
    const toTell = c.interval(0) - TAIL.lookBack.tell;
    c.step(toTell + 0.5);
    expect(c.phase).toBe('tell');
    expect(c.tellAmount).toBeCloseTo(0.5, 5);
    expect(c.untilLook).toBeCloseTo(0.5, 5);
    c.hold = true;
    expect(c.step(5)).toEqual([]);
    expect(c.phase).toBe('tell');
    c.hold = false;
    expect(c.step(0.6).map((e) => e.type)).toEqual(['look']);
  });
});
