import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { BASE_HUE_LIMIT, BASE_LOOK, BASE_LOOK_REGIONS, COOL_CAST_HUE, LIT_COOL_HUE, LIT_RED_HUE, LIT_WARM_HUE, WARM_HUE, baseLookProblems, chromaOf, litCastLimit } from './baseLook';
import { GRADE_BOOK } from './grade';
import { DEN_LOOK } from '../world/regions/den';
import { PACHINKO_LOOK } from '../world/regions/pachinko';
import { SENTO_LOOK } from '../world/regions/sento';
import { KITCHEN_LOOK } from '../world/regions/ramen_kitchen';
import { SHOTENGAI_LOOK } from '../world/regions/shotengai';
import { BACK_ALLEY_LOOK } from '../world/regions/back_alley';
import { GADOSHITA_LOOK } from '../world/regions/gadoshita';
import { ROOFTOPS_LOOK } from '../world/regions/rooftops';
import { SHRINE_LOOK } from '../world/regions/inari_shrine';
import { DRAINS_LOOK } from '../world/regions/storm_drains';
import { KOBAN_LOOK } from '../world/regions/koban';
import { KUJO_LOOK } from '../world/regions/kujo_facility';
import { HARBOR_LOOK } from '../world/regions/harbor';
import { KUROSAWA_LOOK } from '../world/regions/kurosawa_hq';
import { CONN_LOOK } from '../world/regions/connectors/denKitchen';
import { CONN_KA_LOOK } from '../world/regions/connectors/kobanAlley';
import { CONN_SD_LOOK } from '../world/regions/connectors/sentoDrains';
import { CONN_FH_LOOK } from '../world/regions/connectors/facilityHarbor';
import { knownRegionIds } from '../world/regions';
import type { RegionLook } from './look';

// P7-229, P7-230: the base look rule (src/render/baseLook.ts) holds for every story region and connector.
const LOOKS: Record<(typeof BASE_LOOK_REGIONS)[number], RegionLook> = {
  den: DEN_LOOK.look,
  pachinko: PACHINKO_LOOK.look,
  sento: SENTO_LOOK.look,
  ramen_kitchen: KITCHEN_LOOK.look,
  shotengai: SHOTENGAI_LOOK.look,
  back_alley: BACK_ALLEY_LOOK.look,
  gadoshita: GADOSHITA_LOOK.look,
  rooftops: ROOFTOPS_LOOK.look,
  inari_shrine: SHRINE_LOOK.look,
  storm_drains: DRAINS_LOOK.look,
  koban: KOBAN_LOOK.look,
  kujo_facility: KUJO_LOOK.look,
  harbor: HARBOR_LOOK.look,
  kurosawa_hq: KUROSAWA_LOOK.look,
  conn_den_kitchen: CONN_LOOK.look,
  conn_koban_alley: CONN_KA_LOOK.look,
  conn_sento_drains: CONN_SD_LOOK.look,
  conn_facility_harbor: CONN_FH_LOOK.look,
};
const gradesOf = (region: string): Array<{ key: string; grade: NonNullable<(typeof GRADE_BOOK.overrides)[string]> }> =>
  Object.entries(GRADE_BOOK.overrides)
    .filter(([k]) => k.startsWith(`${region}/`) && !k.split('/')[1]?.startsWith('day'))
    .map(([key, grade]) => ({ key, grade }));

describe('base look rule (P7-229, P7-230)', () => {
  it('the shared base colours pass their own limits', () => {
    expect(baseLookProblems('BASE_LOOK', { look: BASE_LOOK.indoor, rim: BASE_LOOK.rimWarm })).toEqual([]);
    expect(baseLookProblems('BASE_LOOK', { look: BASE_LOOK.outdoor })).toEqual([]);
  });

  for (const region of BASE_LOOK_REGIONS) {
    it(`${region}: look numbers and grades keep the base calm`, () => {
      expect(baseLookProblems(region, { look: LOOKS[region], grades: gradesOf(region) })).toEqual([]);
    });
  }

  it('every story region and connector is audited (labs and test rooms are not story scenes)', () => {
    const story = knownRegionIds().filter((r) => !/_lab$|_lab_|^test_|^move_course$|^art_bench$|^prefab_gallery$|^prop_studio$/.test(r));
    expect(story.filter((r) => !(BASE_LOOK_REGIONS as readonly string[]).includes(r))).toEqual([]);
  });

  it('catches the shotengai magenta shadow tint before P7-230 (negative control)', () => {
    const before = baseLookProblems('shotengai', { grades: [{ key: 'shotengai/night/*', grade: { saturation: 1.1, shadowTint: { color: '#c040d0', amount: 0.11 } } }] });
    expect(before.join(' ')).toMatch(/warm shadow tint #c040d0/);
    // A violet shadow (gadoshita's #5a3a8a) and the cool navies stay free.
    expect(baseLookProblems('gadoshita', { grades: [{ key: 'gadoshita/night/clear', grade: { shadowTint: { color: '#5a3a8a', amount: 0.05 } } }] })).toEqual([]);
  });

  it('catches the den look before P7-229 (negative control)', () => {
    const before = baseLookProblems('den', {
      look: { fogColor: 0x1a1209, fillColor: 0xffd9b0 },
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

  it('huecheck.mjs and the hue_all gate measure with the same hue limit', () => {
    const src = fs.readFileSync(path.resolve(__dirname, '../../harness/bin/huecheck.mjs'), 'utf8');
    const m = /export const HUE_LIMIT = \{ cast: ([\d.]+), warm: ([\d.]+), baseShare: ([\d.]+), chroma: ([\d.]+), coolCast: ([\d.]+), warmHue: \[(\d+), (\d+)\], coolHue: \[(\d+), (\d+)\], litCast: ([\d.]+), litFrom: ([\d.]+), litTo: ([\d.]+), litMin: ([\d.]+), litWarmHue: \[(\d+), (\d+)\], litCoolHue: \[(\d+), (\d+)\], litRedCast: ([\d.]+), litRedHue: \[(\d+), (\d+)\]/.exec(src);
    expect(m).not.toBeNull();
    const L = BASE_HUE_LIMIT;
    const want = [L.cast, L.warm, L.baseShare, L.chroma, L.coolCast, ...WARM_HUE, ...COOL_CAST_HUE, L.litCast, L.litFrom, L.litTo, L.litMin, ...LIT_WARM_HUE, ...LIT_COOL_HUE, L.litRedCast, ...LIT_RED_HUE];
    expect(m?.slice(1, 21).map(Number)).toEqual(want);
    const gate = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../harness/verify/hue_all.json'), 'utf8')).limit;
    expect([gate.cast, gate.warm, gate.baseShare, gate.chroma, gate.coolCast, ...gate.warmHue, ...gate.coolHue, gate.litCast, gate.litFrom, gate.litTo, gate.litMin, ...gate.litWarmHue, ...gate.litCoolHue, gate.litRedCast, ...gate.litRedHue]).toEqual(want);
  });

  it('P7-292: a magenta or cyan lit cast is held to litCast, a warm one is left to the warm share, a blue one takes coolCast', () => {
    expect(litCastLimit(340)).toBe(BASE_HUE_LIMIT.litCast);
    expect(litCastLimit(5)).toBe(BASE_HUE_LIMIT.litCast);
    expect(litCastLimit(195)).toBe(BASE_HUE_LIMIT.litCast);
    expect(litCastLimit(40)).toBeNull();
    expect(litCastLimit(70)).toBeNull();
    expect(litCastLimit(250)).toBe(BASE_HUE_LIMIT.coolCast);
  });

  it('P7-311: a red to red orange lit cast (a red neon flood) takes litRedCast, between the magenta and no limit', () => {
    expect(litCastLimit(10)).toBe(BASE_HUE_LIMIT.litRedCast);
    expect(litCastLimit(17)).toBe(BASE_HUE_LIMIT.litRedCast);
    expect(litCastLimit(39.5)).toBe(BASE_HUE_LIMIT.litRedCast);
    expect(litCastLimit(9.5)).toBe(BASE_HUE_LIMIT.litCast);
    expect(BASE_HUE_LIMIT.litRedCast).toBeGreaterThan(BASE_HUE_LIMIT.litCast);
    // The old M49 neon on the wet roof (s4 0.107 at 17, s5 0.075 at 19) is over it.
    expect(0.075).toBeGreaterThan(litCastLimit(19) as number);
  });
});
