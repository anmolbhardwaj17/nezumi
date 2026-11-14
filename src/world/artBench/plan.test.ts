import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CAT_LOOKS } from '../../actors/cat/catLook';
import { COSMETIC_MAKERS } from '../../actors/rat/cosmetics';
import { RAT_VARIANTS } from '../../actors/rat/params';
import { Image_IDS, Texture_IDS } from '../../assets/ids.generated';
import {
  BACKDROP_LOOK,
  GADGET_ICONS,
  LOOKS,
  PORTRAIT_CAT,
  PORTRAIT_VARIANT,
  WARDROBE_ICONS,
  groundDecalPose,
  iconRole,
  kindOfId,
  propPose,
  shotName,
  splitView,
  viewsFor,
  wallDecalPose,
  wallDecalY,
} from './plan';

// The art bench shows pictures; rigged models (kind model) are checked in human_lab_glb instead.
const requests = (JSON.parse(readFileSync('harness/requests/assets.json', 'utf8')).requests as Array<{ id: string; kind: string; used_by?: string[] }>).filter((r) => r.kind !== 'model');
const ALL = [...Texture_IDS, ...Image_IDS] as string[];

describe('art bench plan', () => {
  it('gives every asset id at least one view, with unique shot names', () => {
    const names = new Set<string>();
    for (const id of ALL) {
      const views = viewsFor(id);
      expect(views.length, id).toBeGreaterThan(0);
      for (const v of views) {
        const n = shotName(id, v.view);
        expect(names.has(n), n).toBe(false);
        names.add(n);
        expect(v.view).toBe(`${v.base}_${v.look}`);
      }
    }
  });

  it('knows the kind of every id and agrees with the requests file', () => {
    for (const r of requests) expect(kindOfId(r.id), r.id).toBe(r.kind);
  });

  it('textures get floor and wall views at rat height and from above, under night and day', () => {
    const v = viewsFor('tex_concrete_wet').map((x) => x.view);
    for (const base of ['floor_rat', 'floor_high', 'wall_rat', 'wall_high']) for (const look of ['night', 'day']) expect(v).toContain(`${base}_${look}`);
  });

  it('textures with a typical prop get prop views and the others do not', () => {
    expect(viewsFor('tex_cardboard').some((x) => x.base === 'prop')).toBe(true);
    expect(viewsFor('tex_asphalt_wet').some((x) => x.base === 'prop')).toBe(false);
  });

  it('decals go on asphalt and concrete; wall decals also on the wall', () => {
    const ground = viewsFor('decal_puddle_oil').map((x) => x.base);
    expect(ground).toEqual(expect.arrayContaining(['asphalt', 'concrete']));
    expect(viewsFor('decal_graffiti_shapes').map((x) => x.base)).toContain('wall');
  });

  it('classifies every icon the same way the requests file says it is used', () => {
    for (const r of requests.filter((x) => x.kind === 'icon')) {
      const used = r.used_by ?? [];
      const role = iconRole(r.id);
      if (used.includes('wardrobe') || used.includes('shop')) expect(role, r.id).toBe('wardrobe');
      else if (used.includes('cooking')) expect(role, r.id).toBe('dish');
      else if (used.includes('denki')) expect(role, r.id).toBe('gadget');
      else expect(role, r.id).toBe('hud');
    }
    expect(GADGET_ICONS.length).toBeGreaterThan(0);
  });

  it('wardrobe icons only point at cosmetics that exist', () => {
    for (const [id, e] of Object.entries(WARDROBE_ICONS)) {
      expect(id.startsWith('icon_')).toBe(true);
      if (e.cosmetic) expect(Object.keys(COSMETIC_MAKERS), id).toContain(e.cosmetic.id);
    }
  });

  it('every portrait and backdrop is mapped', () => {
    for (const id of Image_IDS.filter((i) => i.startsWith('portrait_'))) {
      expect(id in PORTRAIT_VARIANT, `${id}: add \`${id}: null,\` (or its RAT_VARIANTS id) to PORTRAIT_VARIANT in src/world/artBench/plan.ts`).toBe(true);
      const v = PORTRAIT_VARIANT[id];
      if (v) expect(Object.keys(RAT_VARIANTS)).toContain(v);
    }
    for (const id of Image_IDS.filter((i) => i.startsWith('backdrop_'))) {
      expect(BACKDROP_LOOK[id], `${id}: add it with its look to BACKDROP_LOOK in src/world/artBench/plan.ts`).toBeDefined();
    }
  });

  it('cat portraits map to real cat looks and no rat variant', () => {
    expect(Object.keys(PORTRAIT_CAT).sort()).toEqual(['portrait_kit_shiro', 'portrait_market_cat', 'portrait_shiro']);
    for (const [id, look] of Object.entries(PORTRAIT_CAT)) {
      expect(Object.keys(CAT_LOOKS), id).toContain(look);
      expect(Image_IDS as readonly string[], id).toContain(id);
      expect(PORTRAIT_VARIANT[id], id).toBeNull();
    }
  });

  it('looks resolve to real time and weather values', () => {
    expect(LOOKS.night).toEqual({ time: 'night', weather: 'rain' });
    expect(LOOKS.day.time).toBe('day');
  });

  it('splits view names into framing and look', () => {
    expect(splitView('floor_rat_night')).toEqual({ base: 'floor_rat', look: 'night' });
    expect(splitView('wall_high_day')).toEqual({ base: 'wall_high', look: 'day' });
    expect(splitView('floor_rat')).toEqual({ base: 'floor_rat', look: null });
  });

  it('camera poses look at the subject from about rat height', () => {
    const p = propPose([0.45, 0.35, 0.35]);
    expect(p.pos[1]).toBeGreaterThanOrEqual(0.1);
    expect(p.pos[1]).toBeLessThan(0.5);
    expect(p.pos[2]).toBeGreaterThan(p.target[2]);
    const flat = propPose([0.9, 0.05, 1.8]);
    expect(flat.pos[1]).toBeGreaterThan(0.3); // a mat is seen from above
    const d = groundDecalPose(0.5);
    expect(d.pos[1]).toBeLessThan(0.2);
    const w = wallDecalPose(0.8, wallDecalY(0.8));
    expect(w.target[2]).toBeLessThan(w.pos[2]);
  });
});
