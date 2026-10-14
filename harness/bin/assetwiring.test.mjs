import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { arrayItems, formatWiring, missingWiring, objectKeys, wiringReport } from './assetwiring.mjs';

// P2B-099: an art pass added textures, decals and a portrait with no materials.json or PORTRAIT_VARIANT entries.
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');

const PLAN = `
export const WARDROBE_ICONS: Record<string, WardrobeEntry> = {
  icon_hat: { cosmetic: { slot: 'head', id: 'hat' }, frame: 'head' },
};
export const GADGET_ICONS: readonly string[] = ['icon_thread_line'];
export const PORTRAIT_VARIANT: Record<string, RatVariantId | null> = {
  portrait_haru: 'haru',
  // a comment
  portrait_human_cook: null,
};
export const BACKDROP_LOOK: Record<string, LookName> = {
  backdrop_city_night: 'night',
};
`;

describe('asset wiring check', () => {
  it('reads object keys and array items from TS source text', () => {
    expect([...objectKeys(PLAN, 'PORTRAIT_VARIANT')]).toEqual(['portrait_haru', 'portrait_human_cook']);
    expect([...objectKeys(PLAN, 'WARDROBE_ICONS')]).toEqual(['icon_hat']);
    expect([...arrayItems(PLAN, 'GADGET_ICONS')]).toEqual(['icon_thread_line']);
    expect(objectKeys(PLAN, 'NOPE').size).toBe(0);
  });

  it('names the file and the entry each new image id still needs', () => {
    const requests = [
      { id: 'tex_new', kind: 'texture' },
      { id: 'tex_old', kind: 'texture' },
      { id: 'decal_new', kind: 'decal' },
      { id: 'portrait_new', kind: 'portrait' },
      { id: 'portrait_haru', kind: 'portrait' },
      { id: 'backdrop_new', kind: 'backdrop' },
      { id: 'icon_cap', kind: 'icon', used_by: ['shop'] },
      { id: 'icon_hat', kind: 'icon', used_by: ['wardrobe'] },
      { id: 'icon_magnet', kind: 'icon', used_by: ['denki'] },
      { id: 'icon_hud', kind: 'icon', used_by: ['hud'] },
      { id: 'keyart_x', kind: 'keyart' },
    ];
    const rows = missingWiring(requests, { textures: { tex_old: {} }, decals: {} }, PLAN);
    expect(rows.map((r) => r.id)).toEqual(['tex_new', 'decal_new', 'portrait_new', 'backdrop_new', 'icon_cap', 'icon_magnet']);
    expect(rows[0].file).toBe('src/data/materials.json');
    expect(rows[0].fix).toContain('"textures"');
    expect(rows[1].fix).toContain('"decals"');
    expect(rows[2].file).toBe('src/world/artBench/plan.ts');
    expect(rows[2].fix).toContain('PORTRAIT_VARIANT');
    const lines = formatWiring(rows);
    expect(lines[0]).toContain('6 image id(s)');
    expect(formatWiring([])).toEqual([]);
  });

  it('the repo has every image id wired (run npm run assets:sync to see what to add)', () => {
    expect(formatWiring(wiringReport(ROOT)).join('\n')).toBe('');
  });

  it('a scratch root without the source tree reports nothing', () => {
    expect(wiringReport(path.join(ROOT, 'harness', 'reports', 'no_such_root'))).toEqual([]);
  });
});
