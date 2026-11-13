import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { BASE_HUE_LIMIT, BASE_LOOK, BASE_LOOK_REGIONS, baseLookProblems, chromaOf } from './baseLook';
import { GRADE_BOOK } from './grade';
import { DEN_LOOK } from '../world/regions/den';
import { PACHINKO_LOOK } from '../world/regions/pachinko';
import { SENTO_LOOK } from '../world/regions/sento';
import type { RegionLook } from './look';

// P7-229: the base look rule (src/render/baseLook.ts) holds for every region audited so far (P7-230 adds the rest).
const LOOKS: Record<(typeof BASE_LOOK_REGIONS)[number], RegionLook> = { den: DEN_LOOK.look, pachinko: PACHINKO_LOOK.look, sento: SENTO_LOOK.look };
const gradesOf = (region: string): Array<{ key: string; grade: NonNullable<(typeof GRADE_BOOK.overrides)[string]> }> =>
  Object.entries(GRADE_BOOK.overrides)
    .filter(([k]) => k.startsWith(`${region}/`) && !k.split('/')[1]?.startsWith('day'))
    .map(([key, grade]) => ({ key, grade }));

describe('base look rule (P7-229)', () => {
  it('the shared base colours pass their own limits', () => {
    expect(baseLookProblems('BASE_LOOK', { look: BASE_LOOK.indoor, rim: BASE_LOOK.rimWarm })).toEqual([]);
    expect(baseLookProblems('BASE_LOOK', { look: BASE_LOOK.outdoor })).toEqual([]);
  });

  for (const region of BASE_LOOK_REGIONS) {
    it(`${region}: look numbers and grades keep the base calm`, () => {
      expect(baseLookProblems(region, { look: LOOKS[region], grades: gradesOf(region) })).toEqual([]);
    });
  }

  it('catches the den look before P7-229 (negative control)', () => {
    const before = baseLookProblems('den', {
      look: { fogColor: 0x1a1209 },
      rim: 0xffa24e,
      grades: [{ key: 'den/night/*', grade: { saturation: 1.02, shadowTint: { color: '#a8501e', amount: 0.13 } } }],
    });
    expect(before.length).toBe(4);
    expect(before.join(' ')).toMatch(/warm fog/);
    expect(before.join(' ')).toMatch(/warm follow fill/);
    expect(before.join(' ')).toMatch(/warm rim/);
    expect(before.join(' ')).toMatch(/warm shadow tint/);
  });

  it('cool colours are free: the night navy fog and the cyan rim', () => {
    expect(chromaOf(0x131c2e).chroma).toBeGreaterThan(0.03);
    expect(baseLookProblems('night', { look: { fogColor: 0x131c2e, fillColor: 0xdfe6ff }, rim: 0x6fd6ff })).toEqual([]);
  });

  it('huecheck.mjs measures with the same hue limit', () => {
    const src = fs.readFileSync(path.resolve(__dirname, '../../harness/bin/huecheck.mjs'), 'utf8');
    const m = /export const HUE_LIMIT = \{ cast: ([\d.]+), warm: ([\d.]+), baseShare: ([\d.]+), chroma: ([\d.]+)/.exec(src);
    expect(m).not.toBeNull();
    expect(m?.slice(1, 5).map(Number)).toEqual([BASE_HUE_LIMIT.cast, BASE_HUE_LIMIT.warm, BASE_HUE_LIMIT.baseShare, BASE_HUE_LIMIT.chroma]);
  });
});
