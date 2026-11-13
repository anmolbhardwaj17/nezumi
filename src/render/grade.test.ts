import { describe, expect, it } from 'vitest';
import {
  GRADE_BOOK,
  GRADE_FADE,
  GradeFader,
  LUT_SIZE,
  NEUTRAL_GRADE,
  SNAPSHOT_KEY,
  allGrades,
  buildLut,
  gradeColor,
  gradeProblems,
  luminance,
  mergeGrade,
  mixLut,
  parseGradeBook,
  resolveGrade,
  sampleLut,
  srgbToLinear,
  type Grade,
  type Rgb,
} from './grade';
import { TIMES, WEATHERS } from './look';

const lin = (c: Rgb): Rgb => [srgbToLinear(c[0]), srgbToLinear(c[1]), srgbToLinear(c[2])];

describe('grade LUT', () => {
  it('a neutral grade makes an identity LUT (max error 1/255)', () => {
    const lut = buildLut(NEUTRAL_GRADE);
    expect(lut.length).toBe(LUT_SIZE ** 3 * 4);
    let worst = 0;
    const n = LUT_SIZE - 1;
    for (let b = 0; b < LUT_SIZE; b++)
      for (let g = 0; g < LUT_SIZE; g++)
        for (let r = 0; r < LUT_SIZE; r++) {
          const o = ((b * LUT_SIZE + g) * LUT_SIZE + r) * 4;
          worst = Math.max(worst, Math.abs((lut[o] as number) / 255 - r / n), Math.abs((lut[o + 1] as number) / 255 - g / n), Math.abs((lut[o + 2] as number) / 255 - b / n));
        }
    expect(worst).toBeLessThanOrEqual(1 / 255);
    // Between the nodes too (the GPU's filtered fetch), on a spread of colours.
    for (let i = 0; i < 400; i++) {
      const c: Rgb = [((i * 37) % 101) / 100, ((i * 53) % 97) / 96, ((i * 11) % 89) / 88];
      const s = sampleLut(lut, c);
      for (let k = 0; k < 3; k++) expect(Math.abs((s[k] as number) - (c[k] as number))).toBeLessThanOrEqual(1 / 255);
    }
  });

  it('luminance is monotone along the grey axis for every grade in grades.json', () => {
    const grades = allGrades();
    expect(grades.length).toBeGreaterThanOrEqual(4 + 5);
    for (const { key, grade } of grades) {
      // The grade itself, finely.
      let prev = -1;
      for (let i = 0; i <= 1020; i++) {
        const v = i / 1020;
        const y = luminance(lin(gradeColor(grade, [v, v, v])));
        expect(y, `${key} at grey ${v.toFixed(4)}`).toBeGreaterThanOrEqual(prev - 1e-9);
        prev = y;
      }
      // And the LUT as the GPU reads it (8 bit nodes, trilinear between them).
      const lut = buildLut(grade);
      prev = -1;
      for (let i = 0; i <= 255; i++) {
        const v = i / 255;
        const y = luminance(lin(sampleLut(lut, [v, v, v])));
        expect(y, `${key} LUT at grey ${i}`).toBeGreaterThanOrEqual(prev - 1e-9);
        prev = y;
      }
      // Black stays near black and white near white (no lifted or clipped ends).
      expect(luminance(lin(gradeColor(grade, [0, 0, 0]))), key).toBeLessThan(0.01);
      expect(luminance(lin(gradeColor(grade, [1, 1, 1]))), key).toBeGreaterThan(0.9);
    }
  });

  it('a grade differs from neutral where it should (the region moods are not identity)', () => {
    for (const key of ['den/night/*', 'ramen_kitchen/night/*', 'shotengai/night/*', 'shotengai/dawn/*', 'back_alley/night/heavy_rain']) {
      const g = allGrades().find((x) => x.key === key)?.grade as Grade;
      expect(g, key).toBeTruthy();
      const lut = buildLut(g);
      const id = buildLut(NEUTRAL_GRADE);
      let diff = 0;
      for (let i = 0; i < lut.length; i++) diff = Math.max(diff, Math.abs((lut[i] as number) - (id[i] as number)));
      expect(diff, key).toBeGreaterThan(4);
    }
  });

  it('the shadow tint pushes dark greys toward its hue and the highlight tint the light greys', () => {
    const g = resolveGrade('shotengai', { time: 'night', weather: 'rain', era: 'present' }).grade;
    const dark = gradeColor(g, [0.2, 0.2, 0.2]);
    // P7-230: a slate navy (was magenta, which flooded the arcade pink red): blue over green over red.
    expect(dark[2]).toBeGreaterThan(dark[1]);
    expect(dark[1]).toBeGreaterThan(dark[0]);
    const light = gradeColor(g, [0.85, 0.85, 0.85]);
    expect(light[1]).toBeGreaterThan(light[0]); // cyan: green and blue over red
    expect(light[2]).toBeGreaterThan(light[0]);
  });
});

describe('grade blend', () => {
  it('blending two grades is continuous: no step over 0.02 per frame at 60 fps over 1.2 s', () => {
    const grades = allGrades();
    // The two most different grades of the book, plus neutral to the strongest.
    const luts = grades.map((g) => buildLut(g.grade));
    let pair: [number, number] = [0, 1];
    let most = -1;
    for (let i = 0; i < luts.length; i++)
      for (let j = i + 1; j < luts.length; j++) {
        let d = 0;
        const a = luts[i] as Uint8Array;
        const b = luts[j] as Uint8Array;
        for (let k = 0; k < a.length; k++) d = Math.max(d, Math.abs((a[k] as number) - (b[k] as number)));
        if (d > most) {
          most = d;
          pair = [i, j];
        }
      }
    const cases: Array<[Uint8Array, Uint8Array]> = [
      [luts[pair[0]] as Uint8Array, luts[pair[1]] as Uint8Array],
      [buildLut(NEUTRAL_GRADE), luts[pair[1]] as Uint8Array],
      // The worst case a LUT can be: black to white everywhere.
      [new Uint8Array(LUT_SIZE ** 3 * 4), new Uint8Array(LUT_SIZE ** 3 * 4).fill(255)],
    ];
    for (const [a, b] of cases) {
      const f = new GradeFader();
      f.set('a', 0);
      f.set('b', GRADE_FADE.region);
      // What the shader draws for a draw state: mix(lut a, lut b, mix) per channel (the GPU mixes in float).
      const shown = (k: number): number => {
        const d = f.draw;
        const la = d.a === 'b' ? b : a;
        const lb = d.b === 'b' ? b : a;
        return ((la[k] as number) + ((lb[k] as number) - (la[k] as number)) * d.mix) / 255;
      };
      const idx = Array.from({ length: Math.floor(a.length / 7) }, (_, i) => i * 7);
      let prev = idx.map(shown);
      expect(Math.max(...prev.map((v, i) => Math.abs(v - (a[idx[i] as number] as number) / 255)))).toBe(0);
      let frames = 0;
      let worst = 0;
      while (f.fading) {
        f.step(1 / 60);
        frames++;
        const now = idx.map(shown);
        for (let i = 0; i < now.length; i++) worst = Math.max(worst, Math.abs((now[i] as number) - (prev[i] as number)));
        prev = now;
      }
      // It ends exactly on b.
      expect(Math.max(...prev.map((v, i) => Math.abs(v - (b[idx[i] as number] as number) / 255)))).toBeLessThan(1e-9);
      expect(frames).toBeGreaterThanOrEqual(Math.floor(GRADE_FADE.region * 60) - 1);
      expect(frames).toBeLessThanOrEqual(Math.ceil(GRADE_FADE.region * 60) + 1);
      expect(worst).toBeLessThanOrEqual(0.02);
    }
  });

  it('a new target during a fade starts from what is on screen (snapshot), never a pop', () => {
    const f = new GradeFader();
    f.set('a', 0);
    expect(f.draw).toEqual({ a: 'a', b: 'a', mix: 0 });
    expect(f.set('b', 1.2)).toBe(false);
    for (let i = 0; i < 30; i++) f.step(1 / 60);
    expect(f.draw.mix).toBeCloseTo(30 / 72, 5);
    // Cut: the caller snapshots mix(a, b, t) first, then the fade goes from the snapshot.
    expect(f.set('c', 3)).toBe(true);
    expect(f.draw).toEqual({ a: SNAPSHOT_KEY, b: 'c', mix: 0 });
    f.step(1.5);
    expect(f.draw.mix).toBeCloseTo(0.1 / 3, 6); // one step is capped at 0.1 s (a hitch never jumps a fade)
    for (let i = 0; i < 400; i++) f.step(1 / 60);
    expect(f.draw).toEqual({ a: 'c', b: 'c', mix: 0 });
    // The same target again does nothing; 0 s cuts.
    expect(f.set('c', 3)).toBe(false);
    expect(f.fading).toBe(false);
    f.set('d', 0);
    expect(f.draw).toEqual({ a: 'd', b: 'd', mix: 0 });
  });
});

describe('grade keys', () => {
  const v = (time: (typeof TIMES)[number], weather: (typeof WEATHERS)[number]) => ({ time, weather, era: 'present' as const });

  it('a missing key falls back to the time of day default', () => {
    for (const t of TIMES) {
      const r = resolveGrade('no_such_region', v(t, 'clear'));
      expect(r.key).toBe(`time:${t}`);
      expect(r.grade).toEqual(GRADE_BOOK.times[t]);
    }
    // A region with an override for one time only falls back for the others.
    expect(resolveGrade('ramen_kitchen', v('day', 'rain')).key).toBe('time:day');
    expect(resolveGrade('back_alley', v('day', 'rain')).key).toBe('time:day');
  });

  it('the most specific key wins and fills over the time default', () => {
    expect(resolveGrade('back_alley', v('night', 'heavy_rain')).key).toBe('back_alley/night/heavy_rain');
    // P2B-022: the alley's other nights take its region wide night grade.
    expect(resolveGrade('back_alley', v('night', 'rain')).key).toBe('back_alley/night/*');
    expect(resolveGrade('shotengai', v('night', 'clear')).key).toBe('shotengai/night/*');
    expect(resolveGrade('shotengai', v('dawn', 'clear')).key).toBe('shotengai/dawn/*');
    expect(resolveGrade('den', v('night', 'rain')).key).toBe('den/night/*');
    expect(resolveGrade('ramen_kitchen', v('night', 'rain')).key).toBe('ramen_kitchen/night/*');
    const den = resolveGrade('den', v('night', 'rain')).grade;
    expect(den.contrast).toBe(GRADE_BOOK.overrides['den/night/*']?.contrast); // the override's own
    // Not in the override: the night default's (P2B-019: the den override sets every field the night default sets, so
    // check a field neither sets against the night default's value).
    expect(den.gamma).toEqual(GRADE_BOOK.times.night.gamma);
    expect(den.lift).toEqual(GRADE_BOOK.times.night.lift);
    // The art bench keeps only the time's saturation (the post look before P2B-010).
    const bench = resolveGrade('art_bench', v('day', 'clear')).grade;
    expect(bench).toEqual({ ...NEUTRAL_GRADE, saturation: GRADE_BOOK.times.day.saturation });
  });

  it('no region is neutral and the past era is the flashback neutral (the sepia does that look)', () => {
    expect(resolveGrade(null, v('night', 'rain'))).toEqual({ key: 'neutral', grade: NEUTRAL_GRADE });
    expect(resolveGrade('den', { time: 'night', weather: 'rain', era: 'past' })).toEqual({ key: 'flashback', grade: NEUTRAL_GRADE });
  });

  it('the time defaults carry the old per time post saturation', () => {
    expect(GRADE_BOOK.times.night.saturation).toBe(1.05);
    expect(GRADE_BOOK.times.dusk.saturation).toBe(1.0); // P7-230: 1.05 lifted every dusk base pink
    expect(GRADE_BOOK.times.dawn.saturation).toBe(0.9);
    expect(GRADE_BOOK.times.day.saturation).toBe(0.72);
  });

  it('rejects grades outside the monotone ranges and bad keys', () => {
    const times = { night: {}, dusk: {}, dawn: {}, day: {} };
    expect(() => parseGradeBook({ times: { ...times, night: { contrast: 2 } } })).toThrow(/contrast/);
    expect(() => parseGradeBook({ times: { ...times, night: { toe: 0.9 } } })).toThrow(/toe/);
    expect(() => parseGradeBook({ times, overrides: { 'den/night': {} } })).toThrow(/region\/time\/weather/);
    expect(() => parseGradeBook({ times, overrides: { 'den/noon/*': {} } })).toThrow(/unknown time/);
    expect(() => parseGradeBook({ times, overrides: { 'den/*/*': { shadowTint: { color: 'red', amount: 0.1 } } } })).toThrow(/shadowTint/);
    expect(() => parseGradeBook({ times: { night: {} } })).toThrow(/times.dusk is missing/);
  });
});

describe('mixLut', () => {
  it('mixes in place (the snapshot may be one of its inputs)', () => {
    const a = buildLut(NEUTRAL_GRADE);
    const b = buildLut(resolveGrade('shotengai', { time: 'night', weather: 'rain', era: 'present' }).grade);
    const fresh = mixLut(a, b, 0.4);
    const inPlace = a.slice();
    mixLut(inPlace, b, 0.4, inPlace);
    expect(inPlace).toEqual(fresh);
    expect(mixLut(a, b, 0)).toEqual(a);
    expect(mixLut(a, b, 1)).toEqual(b);
  });
});

describe('P2B-023 highlight tint grey share', () => {
  it('keeps near grey highs nearly untinted and tints coloured highs in full', () => {
    const base = mergeGrade(NEUTRAL_GRADE, { highlightTint: { color: '#2ee6d6', amount: 0.24 } });
    const spare = mergeGrade(NEUTRAL_GRADE, { highlightTint: { color: '#2ee6d6', amount: 0.24, grey: 0.15 } });
    const sat = (c: number[]): number => (Math.max(...c) - Math.min(...c)) / Math.max(...c);
    const silver: [number, number, number] = [0.82, 0.82, 0.83];
    expect(sat(gradeColor(base, silver))).toBeGreaterThan(0.2);
    expect(sat(gradeColor(spare, silver))).toBeLessThan(0.06);
    const teal: [number, number, number] = [0.45, 0.85, 0.8];
    const a = gradeColor(base, teal);
    const b = gradeColor(spare, teal);
    for (let i = 0; i < 3; i++) expect(b[i]).toBeCloseTo(a[i] as number, 3);
    expect(gradeProblems({ highlightTint: { color: '#2ee6d6', amount: 0.1, grey: 2 } }, 'x')).toEqual(['x: highlightTint.grey 2 is outside 0 to 1']);
    // The den keeps its teal on coloured highs and spares grey ones (grades.json den/night/*).
    expect(resolveGrade('den', { time: 'night', weather: 'clear', era: 'present' }).grade.highlightTint.grey).toBe(0.15);
  });
});
