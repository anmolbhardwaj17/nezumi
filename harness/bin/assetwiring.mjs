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

// ---- P7-192: held images. An approved image no code places may be held, with a reason, in harness/data/art_held.json:
//   unbuilt     its consumer is not built: `waitsFor` lists missions (M13: no src/missions/defs/M13.ts) and regions (konbini: no
//               src/world/regions/konbini); the hold lapses (UNPLACED again) as soon as any of them is built;
//   planned     a backlog task that is not done owns the wiring (`task`); the hold lapses when the task is done or missing;
//   reference   made to guide modelling, never shown in game; styletest: a style test for a choice, never shown itself;
//   superseded  the feature it was for was built another way on purpose (`reason` names the task or decision);
//   unfit       reviewed in its place and left out (`reason`).
// A held id that some code does place is listed as HELD AND PLACED (drop the hold).

export const HELD_FILE = 'harness/data/art_held.json';
export const HELD_KINDS = ['unbuilt', 'planned', 'reference', 'styletest', 'superseded', 'unfit'];

/** Is a mission (`M13`) or a region (`konbini`) built in the tree at `root`? */
export function consumerBuilt(root, name) {
  if (/^M\d\d$/.test(name)) return fs.existsSync(path.join(root, 'src/missions/defs', `${name}.ts`));
  return fs.existsSync(path.join(root, 'src/world/regions', name)) || fs.existsSync(path.join(root, 'src/world/regions', `${name}.ts`));
}

/**
 * Sorts the unplaced ids into still unplaced and held. Pure: `held` is the parsed art_held.json `held` map, `built(name)` says
 * whether a consumer is built, `taskOpen(id)` whether a backlog task exists and is not done. Returns { unplaced: [id],
 * held: [{ id, why, note }], lapsed: [{ id, why, note }] } (a lapsed hold counts as unplaced too).
 */
export function sortHeld(unplaced, held, built, taskOpen) {
  const out = { unplaced: [], held: [], lapsed: [] };
  for (const id of unplaced) {
    const h = held?.[id];
    if (!h || !HELD_KINDS.includes(h.why)) {
      out.unplaced.push(id);
      continue;
    }
    let lapse = null;
    if (h.why === 'unbuilt') {
      const w = Array.isArray(h.waitsFor) ? h.waitsFor : [];
      const now = w.filter((n) => built(n));
      if (!w.length) lapse = 'unbuilt with no waitsFor';
      else if (now.length) lapse = `${now.join(', ')} ${now.length > 1 ? 'are' : 'is'} built now`;
    } else if (h.why === 'planned' && !(h.task && taskOpen(h.task))) lapse = `task ${h.task ?? '(none)'} is done or missing`;
    else if (h.why !== 'planned' && h.why !== 'unbuilt' && !h.reason) lapse = `${h.why} with no reason`;
    const note = h.why === 'unbuilt' ? `waits for ${(h.waitsFor ?? []).join(', ')}${h.reason ? `: ${h.reason}` : ''}` : h.why === 'planned' ? `task ${h.task}${h.reason ? `: ${h.reason}` : ''}` : h.reason;
    if (lapse) {
      out.unplaced.push(id);
      out.lapsed.push({ id, why: h.why, note: lapse });
    } else out.held.push({ id, why: h.why, note });
  }
  return out;
}

/** The held map of the tree at `root` ({} when the file is missing). */
export function heldMap(root) {
  const f = path.join(root, HELD_FILE);
  return fs.existsSync(f) ? (JSON.parse(fs.readFileSync(f, 'utf8')).held ?? {}) : {};
}

/** A task id is in the backlog and not done. */
export function taskOpenIn(root) {
  const f = path.join(root, 'harness/state/backlog.json');
  const tasks = fs.existsSync(f) ? (JSON.parse(fs.readFileSync(f, 'utf8')).tasks ?? []) : [];
  return (id) => tasks.some((t) => t.id === id && t.status !== 'done');
}

// CLI: `node harness/bin/assetwiring.mjs [--ids a,b,c]`. Prints the WIRING rows, then each approved image no game code
// places (UNPLACED), or with --ids where each named id is placed. Exit 1 when a named id is unplaced, or (with no --ids, P7-192) any approved image is neither placed nor held in art_held.json.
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
    const held = heldMap(root);
    const sorted = sortHeld(un, held, (n) => consumerBuilt(root, n), taskOpenIn(root));
    const total = Object.keys(rep).length;
    console.log(`${total} approved images, ${total - un.length} placed, ${sorted.held.length} held, ${sorted.unplaced.length} unplaced${sorted.unplaced.length ? ':' : ''}`);
    for (const id of sorted.unplaced) {
      const l = sorted.lapsed.find((x) => x.id === id);
      console.log(`UNPLACED ${id}${l ? ` (hold lapsed: ${l.note})` : ''}`);
    }
    for (const k of HELD_KINDS) for (const h of sorted.held.filter((x) => x.why === k)) console.log(`HELD ${k} ${h.id}: ${h.note}`);
    for (const id of Object.keys(held)) if (rep[id]?.length) console.log(`HELD AND PLACED ${id}: drop its hold in ${HELD_FILE}`);
    process.exitCode = sorted.unplaced.length ? 1 : 0;
  }
}
