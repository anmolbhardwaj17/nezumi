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

// ---- P7-186: placement. An approved image whose id no game code names is art the player never sees (the FIT RECHECK
// at P6 found seven). Text check over src/: comments, `note` fields and the files that only describe an image (its
// materials row, its art bench entry, its key art crop, the generated id list, tests) do not count as placing it.

/** Source files that name an image without placing it. */
export const NOT_PLACEMENT = [
  /(^|\/)ids\.generated\.ts$/,
  /\.test\.ts$/,
  /^src\/data\/materials\.json$/,
  /^src\/world\/artBench\//,
  /^src\/world\/regions\/art_bench\.ts$/,
  /^src\/ui\/keyartFit\.ts$/,
  /^src\/assets\/placeholders\.ts$/,
];

/** The text of a source file with its comments (TS) or its `note` fields (JSON) taken out. */
export function placementText(file, text) {
  if (file.endsWith('.json')) {
    try {
      return JSON.stringify(JSON.parse(text), (k, v) => (k === 'note' || k === '_note' || k === 'notes' ? undefined : v));
    } catch {
      return text;
    }
  }
  return text.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1');
}

/** Approved images (a delivered file reviewed ok) of the placeable kinds. */
export function approvedImages(requests) {
  const kinds = new Set(['texture', 'decal', 'icon', 'portrait', 'keyart', 'backdrop', 'ui']);
  return requests.filter((r) => kinds.has(r.kind) && r.review?.verdict === 'ok' && !r.redo?.removed);
}

/** Ids a source builds at run time: the literal start of each template string such as `icon_dish_${id}`, with its file. */
export function templatePrefixes(sources) {
  const out = [];
  for (const s of sources) for (const m of s.text.matchAll(/`((?:tex|decal|icon|portrait|keyart|backdrop|ui)_[a-z0-9_]*)\$\{/g)) out.push({ prefix: m[1], file: s.file });
  return out;
}

/**
 * Where each id is placed. `sources` is [{ file, text }] (paths relative to the repo). Returns { id: [files] } with an empty
 * list for an id no placing file names. An id a source builds at run time (`icon_dish_${id}`, `portrait_${speaker}`) counts
 * as placed when the rest of the id is a quoted name somewhere in the placing files (a dish id, a speaker) or a number
 * (`keyart_chapter${n}`); `nameTexts` adds data the game imports from outside src (harness/data/items.json: item, cosmetic and
 * gadget ids). Its row then reads "<file> (`<prefix>${...}`)".
 */
export function placements(ids, sources, nameTexts = []) {
  const texts = sources.filter((s) => !NOT_PLACEMENT.some((re) => re.test(s.file))).map((s) => ({ file: s.file, text: placementText(s.file, s.text) }));
  const prefixes = templatePrefixes(texts);
  const all = [...texts.map((t) => t.text), ...nameTexts].join('\n');
  const out = {};
  for (const id of ids) {
    const re = new RegExp(`(^|[^A-Za-z0-9_])${id}($|[^A-Za-z0-9_])`);
    out[id] = texts.filter((t) => re.test(t.text)).map((t) => t.file);
    if (out[id].length) continue;
    for (const p of prefixes) {
      const rest = id.slice(p.prefix.length);
      if (!id.startsWith(p.prefix) || !rest) continue;
      if (/^\d+$/.test(rest) || all.includes(`'${rest}'`) || all.includes(`"${rest}"`)) {
        out[id].push(`${p.file} (\`${p.prefix}\${...}\`)`);
        break;
      }
    }
  }
  return out;
}

const walk = (dir, root, acc = []) => {
  for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const rel = `${dir}/${e.name}`;
    if (e.isDirectory()) walk(rel, root, acc);
    // build/ (the web head plugin places icon_favicon and keyart_og_share) is read too, for .mjs files (P7-214).
    else if (/\.(ts|json)$/.test(e.name) || (dir.startsWith('build') && /\.mjs$/.test(e.name))) acc.push({ file: rel, text: fs.readFileSync(path.join(root, rel), 'utf8') });
  }
  return acc;
};

/** Reads the real tree: { id: [files] } for every approved image. */
export function placementReport(root) {
  if (!fs.existsSync(path.join(root, 'src')) || !fs.existsSync(path.join(root, 'harness/requests/assets.json'))) return {};
  const requests = JSON.parse(fs.readFileSync(path.join(root, 'harness/requests/assets.json'), 'utf8')).requests ?? [];
  const names = ['harness/data/items.json'].filter((f) => fs.existsSync(path.join(root, f))).map((f) => fs.readFileSync(path.join(root, f), 'utf8'));
  return placements(approvedImages(requests).map((r) => r.id), [...walk('src', root), ...(fs.existsSync(path.join(root, 'build')) ? walk('build', root) : [])], names);
}

// CLI: `node harness/bin/assetwiring.mjs [--ids a,b,c]`. Prints the WIRING rows, then each approved image no game code
// places (UNPLACED), or with --ids where each named id is placed. Exit 1 when a named id (or, with no --ids, nothing) is unplaced.
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
  const ia = process.argv.indexOf('--ids');
  const only = ia > 0 ? String(process.argv[ia + 1] ?? '').split(',').filter(Boolean) : null;
  for (const l of formatWiring(wiringReport(root))) console.log(l);
  const rep = placementReport(root);
  if (only) {
    let bad = 0;
    for (const id of only) {
      const files = rep[id];
      if (files === undefined) { console.log(`NOT APPROVED ${id}: no approved image with this id`); bad++; }
      else if (!files.length) { console.log(`UNPLACED ${id}`); bad++; }
      else console.log(`PLACED ${id}: ${files.join(', ')}`);
    }
    console.log(bad ? `${bad} of ${only.length} not placed` : `all ${only.length} placed`);
    process.exitCode = bad ? 1 : 0;
  } else {
    const un = Object.entries(rep).filter(([, f]) => !f.length).map(([id]) => id);
    console.log(`${Object.keys(rep).length} approved images, ${un.length} unplaced${un.length ? ':' : ''}`);
    for (const id of un) console.log(`UNPLACED ${id}`);
  }
}
