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
    const { loop } = make({ maxFrameSec: 0.25, maxSteps: 8 });
    const r = loop.advance(10);
    expect(r.steps).toBe(8);
    expect(loop.advance(S).steps).toBe(1);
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
});
