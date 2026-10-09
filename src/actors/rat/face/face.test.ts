import { describe, expect, it, vi } from 'vitest';
import { RatAnimator } from '../animator';
import { earGap } from '../clips/probe';
import { RAT_VARIANT_IDS } from '../params';
import { RatModel } from '../ratModel';
import { BLEND, FaceBlend } from './blend';
import { BlinkClock } from './blink';
import { clampGaze, FACE, RatFace } from './faceRig';
import { blinkSpec, channelRange, FACE_CHANNELS, FACE_PRESETS, resolvePreset } from './presets';

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

describe('blinks (P2-073)', () => {
  it('a calm rat blinks every 2 to 6 s over a long sample, for every variant', () => {
    for (const id of RAT_VARIANT_IDS) {
      const spec = blinkSpec(id);
      expect(spec.min, id).toBeGreaterThanOrEqual(2);
      expect(spec.max, id).toBeLessThanOrEqual(6);
      const b = new BlinkClock(spec, 7);
      b.keepStarts = true;
      for (let t = 0; t < 4000; t += 1 / 60) b.update(1 / 60, 0);
      const gaps = b.starts.slice(1).map((s, i) => s - (b.starts[i] as number));
      expect(gaps.length, id).toBeGreaterThan(500);
      expect(Math.min(...gaps), id).toBeGreaterThanOrEqual(2 - 1e-6);
      expect(Math.max(...gaps), id).toBeLessThanOrEqual(6 + 1e-6);
      // Some of them are double blinks.
      expect(b.doubles, id).toBeGreaterThan(0);
      expect(b.count, id).toBeGreaterThan(b.starts.length);
    }
  });

  it('blinks more often when nervous', () => {
    const calm = new BlinkClock(blinkSpec('haru'), 3);
    const nerv = new BlinkClock(blinkSpec('haru'), 3);
    for (let t = 0; t < 2000; t += 1 / 60) {
      calm.update(1 / 60, 0);
      nerv.update(1 / 60, 1);
    }
    expect(nerv.count).toBeGreaterThan(calm.count * 1.7);
  });

  it('a blink shuts the eye fully, and Tetsu blinks slower', () => {
    const b = new BlinkClock(blinkSpec('haru'));
    const t = new BlinkClock(blinkSpec('tetsu'));
    expect(b.shape(0.085)).toBe(1);
    expect(t.duration).toBeGreaterThan(b.duration * 1.5);
    const f = new RatFace('haru');
    f.frozen = true;
    f.blink.trigger();
    for (let i = 0; i < 6; i++) f.update(1 / 60);
    const fr = f.solve(1 / 60);
    expect(fr.blink).toBe(1);
    for (const k of [0, 1]) expect((fr.lidU[k] as number) + Math.abs(fr.tiltU[k] as number)).toBeLessThan((fr.lidL[k] as number) - Math.abs(fr.tiltL[k] as number));
  });
});

describe('presets (P2-073)', () => {
  it('every preset is defined for every variant, inside the channel ranges', () => {
    for (const id of RAT_VARIANT_IDS) {
      for (const p of FACE_PRESETS) {
        const c = resolvePreset(id, p);
        for (const ch of FACE_CHANNELS) {
          const [lo, hi] = channelRange(ch);
          expect(Number.isFinite(c[ch]), `${id} ${p} ${ch}`).toBe(true);
          expect(c[ch], `${id} ${p} ${ch}`).toBeGreaterThanOrEqual(lo);
          expect(c[ch], `${id} ${p} ${ch}`).toBeLessThanOrEqual(hi);
        }
        if (p !== 'neutral') expect(FACE_CHANNELS.some((ch) => Math.abs(c[ch] - resolvePreset(id, 'neutral')[ch]) > 0.2), `${id} ${p} differs from neutral`).toBe(true);
      }
      // Sleepy shuts the eyes for every rat; neutral smiles a little (Anmol: a cute, happy rat).
      expect(resolvePreset(id, 'sleepy').lidUpper, id).toBe(0);
      expect(resolvePreset(id, 'neutral').smile, id).toBeGreaterThan(0);
    }
    // Per variant looks: Tetsu's heavy lids, Gonzo's low heavy brows.
    expect(resolvePreset('tetsu', 'neutral').lidUpper).toBeLessThan(resolvePreset('haru', 'neutral').lidUpper);
    expect(resolvePreset('gonzo', 'neutral').browRaise).toBeLessThan(resolvePreset('haru', 'neutral').browRaise);
  });

  it('blend weights always sum to 1 and reach 90% of a new preset in about 0.2 s', () => {
    const b = new FaceBlend('haru');
    let seed = 5;
    const rnd = (): number => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296);
    for (let i = 0; i < 400; i++) {
      if (i % 7 === 0) b.set(FACE_PRESETS[Math.floor(rnd() * FACE_PRESETS.length)] ?? 'neutral');
      if (i % 31 === 0) b.setMix({ scared: rnd(), curious: rnd(), sad: rnd() });
      b.update(rnd() * 0.05);
      expect(Math.abs(b.sum() - 1)).toBeLessThan(1e-9);
      for (const p of FACE_PRESETS) expect(b.weights[p]).toBeGreaterThanOrEqual(0);
    }
    const c = new FaceBlend('haru');
    c.set('angry');
    for (let t = 0; t < BLEND.time - 1e-9; t += 1 / 120) c.update(1 / 120);
    expect(c.weights.angry).toBeGreaterThan(0.89);
    expect(c.weights.angry).toBeLessThan(0.95);
  });

  it('gaze stays inside the eye', () => {
    for (const d of [[1, 0, 0], [0, -1, 0.1], [0.3, 0.2, 1], [0, 0, -1]] as Array<[number, number, number]>) {
      const g = clampGaze(d, FACE.gaze.max);
      expect(Math.acos(Math.min(1, g[2]))).toBeLessThanOrEqual(FACE.gaze.max + 1e-9);
    }
  });
});

describe('the face on every rat (P2-073)', () => {
  it('ears stay seated, lids shut in sleepy and open otherwise, in every preset of every variant', () => {
    const problems: string[] = [];
    for (const id of RAT_VARIANT_IDS) {
      const m = new RatModel(id);
      const a = new RatAnimator(m, 0);
      a.face.frozen = true;
      for (const p of FACE_PRESETS) {
        a.face.setPreset(p, true);
        for (let i = 0; i < 4; i++) a.update(1 / 60, { speed: 0 });
        m.object.updateMatrixWorld(true);
        const g = earGap(m);
        if (Math.max(g.L, g.R) > 0.0015 * m.params.scale) problems.push(`${id} ${p}: ear gap ${(Math.max(g.L, g.R) * 1000).toFixed(2)} mm`);
        const fr = a.face.frame;
        const shut = [0, 1].every((k) => (fr.lidU[k] as number) + Math.abs(fr.tiltU[k] as number) < (fr.lidL[k] as number) - Math.abs(fr.tiltL[k] as number));
        if ((p === 'sleepy') !== shut) problems.push(`${id} ${p}: shut ${shut}`);
      }
      m.dispose();
    }
    expect(problems).toEqual([]);
  });
});
