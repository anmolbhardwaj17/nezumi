// Asset wiring check (P2B-099). A new image request needs more than its id: textures and decals need a row in
// src/data/materials.json, portraits a PORTRAIT_VARIANT entry and backdrops a BACKDROP_LOOK entry in
// src/world/artBench/plan.ts, wardrobe and gadget icons a WARDROBE_ICONS or GADGET_ICONS entry there.
// materials.test.ts and artBench/plan.test.ts fail without them. `assets.mjs add` and `npm run assets:sync` print
// what is missing, with the file to edit and a starter entry, so an art pass cannot break the tests silently.
import fs from 'node:fs';
import path from 'node:path';

export const MATERIALS_FILE = 'src/data/materials.json';
export const PLAN_FILE = 'src/world/artBench/plan.ts';

/** Keys of `export const <name> ... = { ... };` in a TS source, read as text (the plan is TS, this runs in plain node). */
export function objectKeys(src, name) {
  const start = src.search(new RegExp(`export const ${name}\\b[^=]*=\\s*\\{`));
  if (start < 0) return new Set();
  const end = src.indexOf('\n};', start);
  const body = src.slice(src.indexOf('{', start) + 1, end < 0 ? undefined : end);
  return new Set([...body.matchAll(/^\s*([A-Za-z0-9_]+)\s*:/gm)].map((m) => m[1]));
}

/** Quoted strings of `export const <name> ... = [ ... ];`. */
export function arrayItems(src, name) {
  const m = new RegExp(`export const ${name}\\b[^=]*=\\s*\\[([^\\]]*)\\]`).exec(src);
  return new Set(m ? [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]) : []);
}

const TEXTURE_STARTER = '{ "tile": 1, "roughness": 0.8, "metalness": 0, "wet": null, "normalScale": 0.2, "note": "what it is, repeat size; footsteps: <surface>" }';
const DECAL_STARTER = '{ "size": 0.3, "surface": "ground", "roughness": 0.8, "note": "what it is and its real size" }';

/**
 * What each image request still needs outside the requests file. Pure: pass the parsed requests, the parsed
 * materials table and the plan.ts source. Returns one row per missing entry: { id, file, fix }.
 */
export function missingWiring(requests, materials, planSrc) {
  const tex = materials?.textures ?? {};
  const dec = materials?.decals ?? {};
  const portraits = objectKeys(planSrc, 'PORTRAIT_VARIANT');
  const backdrops = objectKeys(planSrc, 'BACKDROP_LOOK');
  const wardrobe = objectKeys(planSrc, 'WARDROBE_ICONS');
  const gadgets = arrayItems(planSrc, 'GADGET_ICONS');
  const out = [];
  for (const r of requests) {
    const id = r.id;
    const used = r.used_by ?? [];
    if (r.kind === 'texture' && !(id in tex)) {
      out.push({ id, file: MATERIALS_FILE, fix: `add "${id}": ${TEXTURE_STARTER} under "textures" (tile 0.1 to 2 m, normalScale up to 0.5)` });
    } else if (r.kind === 'decal' && !(id in dec)) {
      out.push({ id, file: MATERIALS_FILE, fix: `add "${id}": ${DECAL_STARTER} under "decals" (size 0.03 to 1.5 m, surface ground or wall)` });
    } else if (r.kind === 'portrait' && !portraits.has(id)) {
      out.push({ id, file: PLAN_FILE, fix: `add \`${id}: null,\` to PORTRAIT_VARIANT (or the RAT_VARIANTS id of its 3D rat)` });
    } else if (r.kind === 'backdrop' && !backdrops.has(id)) {
      out.push({ id, file: PLAN_FILE, fix: `add \`${id}: 'night',\` to BACKDROP_LOOK (the look it is judged under)` });
    } else if (r.kind === 'icon' && (used.includes('wardrobe') || used.includes('shop')) && !wardrobe.has(id)) {
      out.push({ id, file: PLAN_FILE, fix: `add \`${id}: { cosmetic: null, frame: 'head' },\` to WARDROBE_ICONS (it is used by the wardrobe or shop)` });
    } else if (r.kind === 'icon' && used.includes('denki') && !used.includes('wardrobe') && !used.includes('shop') && !used.includes('cooking') && !gadgets.has(id)) {
      out.push({ id, file: PLAN_FILE, fix: `add '${id}' to GADGET_ICONS (it is used by denki)` });
    }
  }
  return out;
}

/** Reads the real files under `root` and returns the missing rows. */
export function wiringReport(root) {
  const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
  // A scratch root (NEZUMI_ROOT in ingest tests) has no source tree: nothing to check there.
  if (![MATERIALS_FILE, PLAN_FILE, 'harness/requests/assets.json'].every((p) => fs.existsSync(path.join(root, p)))) return [];
  const requests = JSON.parse(read('harness/requests/assets.json')).requests ?? [];
  return missingWiring(requests, JSON.parse(read(MATERIALS_FILE)), read(PLAN_FILE));
}

/** Human lines for a CLI. Empty when nothing is missing. */
export function formatWiring(rows) {
  if (!rows.length) return [];
  return [
    `WIRING: ${rows.length} image id(s) need entries outside harness/requests, or npm test fails (materials.test.ts, artBench/plan.test.ts):`,
    ...rows.map((r) => `  ${r.id}: ${r.file}: ${r.fix}`),
  ];
}
