import { describe, expect, it } from 'vitest';
import { captionAt, swayAt, validateCutscene, type CutsceneDef } from '../../narrative/cutscene';
import { hash01, parallaxShift, streakAt, withAlpha } from './stillFx';

describe('P7-222 cinematic cutscene parts (pure)', () => {
  it('a caption types on at its rate, shows the kicker and the Japanese at once, fades in and out, and is gone outside its time', () => {
    const c = { t: 1, kind: 'rule' as const, kicker: 'RULE 1', ja: '黒浜', text: 'Stay unseen.', sub: 'Quiet' };
    expect(captionAt(c, 0.9, 6)).toBeNull();
    const a = captionAt(c, 1.1, 6);
    expect(a?.kicker).toBe('RULE 1');
    expect(a?.ja).toBe('黒浜');
    expect(a?.text).toBe('Sta');
    expect(a?.typing).toBe(true);
    expect(a?.alpha ?? 0).toBeLessThan(1);
    const b = captionAt(c, 2.5, 6);
    expect(b?.text).toBe('Stay unseen.');
    expect(b?.sub).toBe('Quiet');
    expect(b?.typing).toBe(false);
    expect(b?.alpha).toBe(1);
    // Default end: 0.3 s before the shot ends, fading over the last 0.35 s.
    expect(captionAt(c, 5.6, 6)?.alpha ?? 1).toBeLessThan(0.5);
    expect(captionAt(c, 5.75, 6)).toBeNull();
    expect(captionAt({ ...c, dur: 2 }, 3.1, 6)).toBeNull();
  });

  it('the hand held drift is smooth, small, the same every run and zero without an amplitude', () => {
    expect(swayAt(3, 0).aim).toEqual([0, 0, 0]);
    let maxStep = 0;
    let maxAbs = 0;
    for (let t = 0; t < 20; t += 1 / 60) {
      const a = swayAt(t, 0.01).aim;
      const b = swayAt(t + 1 / 60, 0.01).aim;
      maxStep = Math.max(maxStep, Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]));
      maxAbs = Math.max(maxAbs, ...a.map(Math.abs));
    }
    expect(maxAbs).toBeLessThanOrEqual(0.0101);
    expect(maxAbs).toBeGreaterThan(0.004);
    expect(maxStep).toBeLessThan(0.0008);
    expect(swayAt(7.3, 0.01)).toEqual(swayAt(7.3, 0.01));
  });

  it('rain streaks fall, wrap, and are the same at the same time; near layers move more with the pan', () => {
    expect(hash01(5)).toBe(hash01(5));
    expect(hash01(5)).not.toBe(hash01(6));
    const a = streakAt(1, 3, 0, 0.1);
    const b = streakAt(1, 3, 0.05, 0.1);
    expect(b.y).not.toBe(a.y);
    expect(streakAt(1, 3, 0.05, 0.1)).toEqual(b);
    for (let t = 0; t < 5; t += 0.37) {
      const s = streakAt(2, 7, t, 0);
      expect(s.y).toBeGreaterThanOrEqual(0);
      expect(s.y).toBeLessThan(1);
    }
    const far = parallaxShift([0.3, 0.5, 1.2], 0.15);
    const near = parallaxShift([0.3, 0.5, 1.2], 1.1);
    expect(Math.abs(near[0])).toBeGreaterThan(Math.abs(far[0]) * 5);
    expect(parallaxShift(undefined, 1)).toEqual([0, 0]);
    expect(withAlpha('#ff3d8b', 0.5)).toBe('rgba(255, 61, 139, 0.500)');
  });

  it('validation: a carry is the player rat\'s and a known prop, a caption needs text, sway stays small', () => {
    const def: CutsceneDef = {
      id: 'X',
      shots: [
        {
          id: 'a',
          place: { region: 'den', anchor: 'shrine' },
          actors: [
            { who: 'haru', do: 'carry', prop: 'capsule' },
            { who: 'haru', do: 'carry' },
            { who: 'miso', do: 'carry', prop: 'capsule' },
            { who: 'haru', do: 'carry', prop: 'cheese' },
          ],
          captions: [{ text: '' }, { text: 'ok', sound: 'beep' }],
          camera: { from: { anchor: 'shrine' }, sway: 0.2 },
        },
      ],
    };
    const p = validateCutscene(def);
    expect(p.filter((x) => x.includes('carry'))).toHaveLength(2);
    expect(p.some((x) => x.includes('caption needs text'))).toBe(true);
    expect(p.some((x) => x.includes('caption sound'))).toBe(true);
    expect(p.some((x) => x.includes('sway'))).toBe(true);
  });
});
