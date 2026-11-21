import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { arrayItems, consumerBuilt, formatWiring, heldMap, missingWiring, objectKeys, placementReport, placements, sortHeld, taskOpenIn, wiringReport } from './assetwiring.mjs';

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

describe('placement check (P7-186)', () => {
  it('a comment, a note, the materials row, the art bench and tests do not place an image; code and data do', () => {
    const src = [
      { file: 'src/data/materials.json', text: '{"decals":{"decal_a":{"size":1}}}' },
      { file: 'src/world/artBench/plan.ts', text: "export const X = { decal_b: 1 };" },
      { file: 'src/x.test.ts', text: "expect('decal_c')" },
      { file: 'src/y.ts', text: "// decal_d lies here\n/* decal_e */ const url = 'https://x/y'; place('decal_f');" },
      { file: 'src/data/cut.json', text: '{"note":"decal_g is named","shots":[{"image":"decal_h"}]}' },
      { file: 'src/z.ts', text: "const icon = `icon_dish_${d.id}`; const dishes = ['onigiri']; const k = `keyart_chapter${n}`;" },
    ];
    const r = placements(['decal_a', 'decal_b', 'decal_c', 'decal_d', 'decal_e', 'decal_f', 'decal_g', 'decal_h', 'icon_dish_onigiri', 'icon_dish_eel', 'keyart_chapter3', 'icon_eel'], src, ['{"items":[{"id":"eel"}]}']);
    for (const id of ['decal_a', 'decal_b', 'decal_c', 'decal_d', 'decal_e', 'decal_g']) expect(r[id], id).toEqual([]);
    expect(r.decal_f).toEqual(['src/y.ts']);
    expect(r.decal_h).toEqual(['src/data/cut.json']);
    expect(r.icon_dish_onigiri[0]).toContain('src/z.ts');
    expect(r.icon_dish_eel[0]).toContain('src/z.ts');
    expect(r.keyart_chapter3[0]).toContain('src/z.ts');
    expect(r.icon_eel).toEqual([]);
  });

  it('the art the P6 fit recheck found unused is placed in the game', () => {
    const rep = placementReport(ROOT);
    for (const id of ['decal_boot_prints_wet_heavy', 'decal_gas_haze_floor', 'decal_spilled_stock_pot', 'decal_trampled_flyers', 'icon_exit_marker_east', 'keyart_m41_raid', 'keyart_m41_tetsu_caught', 'portrait_shiro_wet', 'portrait_tetsu_rooftop', 'portrait_tetsu_caged', 'keyart_credits_epilogue']) {
      expect(rep[id]?.length ?? 0, id).toBeGreaterThan(0);
    }
  });
});

describe('held images (P7-192)', () => {
  it('a hold counts only with a reason; an unbuilt hold lapses once a consumer is built, a planned one once its task is done', () => {
    const held = {
      a: { why: 'unbuilt', waitsFor: ['M13', 'konbini'] },
      b: { why: 'unbuilt', waitsFor: ['M13', 'den'] },
      c: { why: 'planned', task: 'P1' },
      d: { why: 'planned', task: 'P2' },
      e: { why: 'superseded', reason: 'built as geometry' },
      f: { why: 'unfit' },
      g: { why: 'nonsense', reason: 'x' },
      h: { why: 'unbuilt', waitsFor: [] },
    };
    const built = (n) => n === 'den';
    const open = (t) => t === 'P1';
    const r = sortHeld(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'], held, built, open);
    expect(r.held.map((x) => x.id)).toEqual(['a', 'c', 'e']);
    expect(r.unplaced).toEqual(['b', 'd', 'f', 'g', 'h', 'i']);
    expect(r.lapsed.find((x) => x.id === 'b')?.note).toContain('den');
    expect(r.lapsed.map((x) => x.id)).toEqual(['b', 'd', 'f', 'h']);
  });

  // Not asserted on the real tree: a new approval (the art reviewer runs beside builders) must not turn npm test red; the
  // CLI (`node harness/bin/assetwiring.mjs`, exit 1 on any unplaced) is the check.
  it('reads consumers and the held file of the real tree', () => {
    expect(consumerBuilt(ROOT, 'M01')).toBe(true);
    expect(consumerBuilt(ROOT, 'den')).toBe(true);
    expect(consumerBuilt(ROOT, 'subway')).toBe(false);
    const held = heldMap(ROOT);
    expect(Object.values(held).every((h) => typeof h.why === 'string')).toBe(true);
    expect(typeof taskOpenIn(ROOT)('P0-000')).toBe('boolean');
  });
});
