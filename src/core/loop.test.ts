import { describe, expect, it } from 'vitest';
import { FixedStepLoop } from './loop';

const S = 1 / 60;

function make(opts?: ConstructorParameters<typeof FixedStepLoop>[1]) {
  const dts: number[] = [];
  const loop = new FixedStepLoop((dt) => dts.push(dt), opts);
  return { loop, dts };
}

describe('FixedStepLoop', () => {
  it('runs exactly one step per 1/60 s frame', () => {
    const { loop, dts } = make();
    for (let i = 0; i < 60; i++) loop.advance(S);
    expect(dts.length).toBe(60);
    expect(loop.simTime).toBeCloseTo(1, 6);
  });

  it('runs two steps for a 33 ms frame and carries the remainder', () => {
    const { loop } = make();
    expect(loop.advance(0.0334).steps).toBe(2);
    const r = loop.advance(0.01);
    expect(r.steps).toBe(0);
    expect(r.alpha).toBeGreaterThan(0.5);
  });

  it('is frame-rate independent over time (144 Hz display)', () => {
    const { loop } = make();
    for (let i = 0; i < 144; i++) loop.advance(1 / 144);
    expect(loop.stepCount).toBeGreaterThanOrEqual(59);
    expect(loop.stepCount).toBeLessThanOrEqual(60);
  });

  it('returns alpha in [0,1]', () => {
    const { loop } = make();
    for (let i = 0; i < 100; i++) {
      const { alpha } = loop.advance(0.0071);
      expect(alpha).toBeGreaterThanOrEqual(0);
      expect(alpha).toBeLessThanOrEqual(1);
    }
  });

  it('clamps long frames and caps steps (no spiral of death)', () => {
    const { loop } = make({ maxFrameSec: 0.25, maxSteps: 8, stallSec: 1e9 });
    const r = loop.advance(10);
    expect(r.steps).toBe(8);
    expect(loop.advance(S).steps).toBe(1);
  });

  it('P7-356: a stalled frame runs at most stallSteps steps (times the time scale) and drops the rest', () => {
    const { loop } = make({ stallSec: 0.1, stallSteps: 2 });
    expect(loop.advance(1.4).steps).toBe(2);
    expect(loop.stallStats.frames).toBe(1);
    expect(loop.advance(S).steps).toBe(1);
    // A slow device (a 90 ms frame is not a stall) still catches up in full.
    expect(loop.advance(0.09).steps).toBeGreaterThanOrEqual(5);
    const fast = make({ stallSec: 0.1, stallSteps: 2 });
    fast.loop.setTimeScale(4);
    expect(fast.loop.advance(0.5).steps).toBe(8);
    // Lockstep ignores the rule (every frame is worth timeScale steps).
    const lock = make({ stallSec: 0.1, stallSteps: 2 });
    lock.loop.setLockstep(true);
    lock.loop.setTimeScale(4);
    expect(lock.loop.advance(1.4).steps).toBe(4);
  });

  it('timeScale 2 doubles steps, 0.5 halves them', () => {
    const fast = make();
    fast.loop.setTimeScale(2);
    for (let i = 0; i < 60; i++) fast.loop.advance(S);
    expect(fast.dts.length).toBe(120);
    const slow = make();
    slow.loop.setTimeScale(0.5);
    for (let i = 0; i < 60; i++) slow.loop.advance(S);
    expect(slow.dts.length).toBe(30);
  });

  it('a step run ahead (P7-098) is the next frame\'s step: same sim times, one step fewer in that frame', () => {
    const plain = make();
    const ahead = make();
    for (const m of [plain, ahead]) m.loop.setLockstep(true);
    const times = (m: ReturnType<typeof make>, ahead: boolean): number[] => {
      const out: number[] = [];
      for (let f = 0; f < 6; f++) {
        if (ahead && f === 2) expect(m.loop.stepAhead()).toBe(true);
        out.push(m.loop.advance(S).steps);
      }
      return out;
    };
    expect(times(plain, false)).toEqual([1, 1, 1, 1, 1, 1]);
    expect(times(ahead, true)).toEqual([1, 1, 0, 1, 1, 1]);
    expect(ahead.loop.simTime).toBeCloseTo(plain.loop.simTime, 12);
    expect(ahead.dts.length).toBe(plain.dts.length);
    // In real time too: over a second the same steps run, and paused it runs nothing.
    const rt = make();
    rt.loop.advance(S);
    rt.loop.stepAhead();
    for (let i = 0; i < 59; i++) rt.loop.advance(S);
    expect(rt.loop.stepCount).toBe(60);
    rt.loop.setPaused(true);
    expect(rt.loop.stepAhead()).toBe(false);
    expect(rt.loop.stepCount).toBe(60);
  });

  it('clamps timeScale to 0.25..4 and ignores NaN', () => {
    const { loop } = make();
    loop.setTimeScale(100);
    expect(loop.timeScale).toBe(4);
    loop.setTimeScale(0);
    expect(loop.timeScale).toBe(0.25);
    loop.setTimeScale(Number.NaN);
    expect(loop.timeScale).toBe(0.25);
  });

  it('pause freezes simulation and resume continues', () => {
    const { loop, dts } = make();
    loop.setPaused(true);
    for (let i = 0; i < 30; i++) loop.advance(S);
    expect(dts.length).toBe(0);
    loop.setPaused(false);
    loop.advance(S);
    expect(dts.length).toBe(1);
  });

  it('a step that pauses the loop is the last step of the frame (the debug sim hold)', () => {
    let n = 0;
    const loop: FixedStepLoop = new FixedStepLoop(() => {
      n++;
      if (n === 2) loop.setPaused(true);
    });
    loop.advance(0.1); // six steps worth
    expect(n).toBe(2);
    expect(loop.stepCount).toBe(2);
    loop.setPaused(false);
    loop.advance(S);
    expect(n).toBeGreaterThan(2);
  });

  it('ignores zero, negative and NaN frame times', () => {
    const { loop, dts } = make();
    loop.advance(0);
    loop.advance(-1);
    loop.advance(Number.NaN);
    expect(dts.length).toBe(0);
  });

  it('every step gets the fixed dt', () => {
    const { loop, dts } = make();
    loop.advance(0.1);
    expect(dts.every((d) => d === S)).toBe(true);
  });

  describe('lockstep (P2-093, verify)', () => {
    it('runs timeScale steps per frame whatever the real frame took', () => {
      const { loop, dts } = make();
      loop.setLockstep(true);
      loop.setTimeScale(2);
      // A loaded page: long and short frames alike are worth exactly two steps, and the render shows the latest step.
      for (const f of [0.001, 0.25, 0.016, 3, Number.NaN]) {
        const r = loop.advance(f);
        expect(r.steps).toBe(2);
        expect(r.alpha).toBe(1);
      }
      expect(dts.length).toBe(10);
      expect(loop.lockFrameSec()).toBeCloseTo(2 * S, 9);
    });

    it('carries fractions: time scale 0.5 runs a step every other frame', () => {
      const { loop } = make();
      loop.setLockstep(true);
      loop.setTimeScale(0.5);
      const steps = Array.from({ length: 6 }, () => loop.advance(0.1).steps);
      expect(steps).toEqual([0, 1, 0, 1, 0, 1]);
    });

    it('the same frames give the same steps on a fast and a slow page', () => {
      const run = (frame: (i: number) => number): number[] => {
        const { loop } = make();
        loop.setLockstep(true);
        loop.setTimeScale(2);
        return Array.from({ length: 30 }, (_, i) => loop.advance(frame(i)).steps);
      };
      expect(run(() => 1 / 60)).toEqual(run((i) => (i % 3 === 0 ? 0.2 : 0.005)));
    });

    it('stops and reports 0 sim per frame while paused', () => {
      const { loop } = make();
      loop.setLockstep(true);
      loop.setPaused(true);
      expect(loop.advance(S).steps).toBe(0);
      expect(loop.lockFrameSec()).toBe(0);
    });
  });

  describe('exact pause (the debug sim hold)', () => {
    it('renders the held step itself and drops the leftover real time', () => {
      let n = 0;
      const loop: FixedStepLoop = new FixedStepLoop(() => {
        if (++n === 2) loop.setPaused(true, true);
      });
      // A frame worth 2.6 steps: the hold lands after step 2, the render shows that step (alpha 1, not 0.6).
      const r = loop.advance(2.6 * S);
      expect(r.steps).toBe(2);
      expect(r.alpha).toBe(1);
      expect(loop.advance(S).alpha).toBe(1);
      loop.setPaused(false);
      // No leftover: the first frame after the release runs exactly one step for one step of real time.
      expect(loop.advance(S).steps).toBe(1);
    });

    it('a pause after a capped long frame never reports alpha over 1 (no extrapolated render time)', () => {
      const { loop } = make({ maxFrameSec: 0.25, maxSteps: 6 });
      let n = 0;
      const l2 = new FixedStepLoop(() => {
        if (++n === 6) l2.setPaused(true);
      });
      l2.advance(0.25);
      expect(l2.advance(S).alpha).toBeLessThanOrEqual(1);
      loop.advance(0.1);
      loop.setPaused(true);
      expect(loop.advance(S).alpha).toBeLessThanOrEqual(1);
    });

    it('a normal pause keeps its interpolation', () => {
      const { loop } = make();
      loop.advance(1.5 * S);
      loop.setPaused(true);
      expect(loop.advance(S).alpha).toBeCloseTo(0.5, 6);
    });
  });

  describe('P4-067 fight feel: hit stop and slow motion', () => {
    it('a hit stop holds the sim for its game seconds, then runs on with nothing lost or added', () => {
      const { loop } = make();
      loop.setLockstep(true);
      loop.hitStop(3 * S);
      const steps = [0, 0, 0, 0, 0].map(() => loop.advance(S).steps);
      expect(steps).toEqual([0, 0, 0, 1, 1]);
      expect(loop.feelStats.heldFrames).toBe(3);
      expect(loop.feelStats.held).toBeCloseTo(3 * S, 9);
      expect(loop.feelInfo().hold).toBeCloseTo(0, 9);
    });

    it('a hit stop scales with the time scale (game seconds, not real ones)', () => {
      const { loop } = make();
      loop.setLockstep(true);
      loop.setTimeScale(4);
      loop.hitStop(4 * S);
      expect(loop.advance(S).steps).toBe(0);
      expect(loop.advance(S).steps).toBe(4);
    });

    it('slow motion runs its game seconds at k of the speed', () => {
      const { loop } = make();
      loop.setLockstep(true);
      loop.slowMo(8 * S, 0.25);
      let n = 0;
      for (let i = 0; i < 8; i++) n += loop.advance(S).steps;
      expect(n).toBe(2);
      expect(loop.advance(S).steps).toBe(1);
      expect(loop.feelInfo()).toEqual({ hold: 0, slow: 0, k: 1 });
    });

    it('a longer hold already running is kept; nothing holds while paused', () => {
      const { loop } = make();
      loop.setLockstep(true);
      loop.hitStop(2 * S);
      loop.hitStop(S);
      loop.setPaused(true);
      loop.advance(S);
      expect(loop.feelInfo().hold).toBeCloseTo(2 * S, 9);
      loop.setPaused(false);
      expect(loop.advance(S).steps + loop.advance(S).steps + loop.advance(S).steps).toBe(1);
    });
  });
});
