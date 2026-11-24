// P2B look proof poses (harness/look_proof/poses.json): load and validate. Shared by lookproof.mjs and its test.
// A pose file is valid when every view names a known region (harness/data/regions.json or a connector region in
// src/world/regions/index.ts), a variant that region allows, exactly 3 poses with unique ids, numeric feet/yaw/pitch (or an
// anchor plus a talk), and every anchor a pose names (`from`, `anchor`) is defined in that region's source.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, readJSON } from './lib.mjs';

export const POSES_FILE = path.join(ROOT, 'harness', 'look_proof', 'poses.json');
export const POSES_PER_VIEW = 3;
const WEATHERS = ['clear', 'rain', 'heavy_rain', 'storm', 'fog'];
const TIMES = ['night', 'dawn', 'day', 'dusk'];
const TALKERS = ['tetsu', 'ginko', 'miso', 'denki'];

export function loadPoses(file = POSES_FILE) { return readJSON(file); }

/** Region ids the game can load: regions.json plus the connector regions registered in src/world/regions/index.ts. */
export function knownRegions(root = ROOT) {
  const out = new Map();
  for (const r of readJSON(path.join(root, 'harness', 'data', 'regions.json')).regions || []) out.set(r.id, { times: r.times || [], weathers: r.weathers || [], anchors: r.anchors || [] });
  let index = '';
  try { index = fs.readFileSync(path.join(root, 'src', 'world', 'regions', 'index.ts'), 'utf8'); } catch { /* no source tree */ }
  for (const m of index.matchAll(/^\s*(conn_[a-z0-9_]+):/gm)) if (!out.has(m[1])) out.set(m[1], { times: TIMES, weathers: WEATHERS, anchors: [], connector: true });
  return out;
}

/** Anchor names defined in a region's source (`name: A(` or `name: { ...A(`), plus the regions.json list. */
export function anchorNames(region, root = ROOT, regions = knownRegions(root)) {
  const names = new Set(regions.get(region)?.anchors || []);
  const dir = region.startsWith('conn_') ? path.join(root, 'src', 'world', 'regions', 'connectors') : path.join(root, 'src', 'world', 'regions', region);
  let files = [];
  try { files = fs.readdirSync(dir).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts')).map((f) => path.join(dir, f)); } catch { /* single file region */ }
  for (const f of files) for (const m of fs.readFileSync(f, 'utf8').matchAll(/^\s+([a-z][a-z0-9_]*): (?:\{ ?\.\.\.)?A\(/gm)) names.add(m[1]);
  return names;
}

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

/** Problems with a poses object ([] when valid). `opts.root` points at another tree (tests). */
export function validatePoses(poses, { root = ROOT } = {}) {
  const errs = [];
  const regions = knownRegions(root);
  const anchorCache = new Map();
  const anchorsOf = (r) => { if (!anchorCache.has(r)) anchorCache.set(r, anchorNames(r, root, regions)); return anchorCache.get(r); };
  const checkVariant = (where, region, v) => {
    const reg = regions.get(region);
    if (!reg) { errs.push(`${where}: unknown region "${region}"`); return false; }
    if (!v || typeof v !== 'object') { errs.push(`${where}: no variant`); return true; }
    if (!reg.times.includes(v.time)) errs.push(`${where}: region ${region} has no time "${v.time}" (has ${reg.times.join(', ')})`);
    if (!reg.weathers.includes(v.weather)) errs.push(`${where}: region ${region} has no weather "${v.weather}" (has ${reg.weathers.join(', ')})`);
    return true;
  };
  const checkPlace = (where, p) => {
    if (!Array.isArray(p.feet) || p.feet.length !== 3 || !p.feet.every(isNum)) errs.push(`${where}: feet must be 3 numbers`);
    if (!isNum(p.yaw)) errs.push(`${where}: yaw must be a number`);
    if (!isNum(p.pitch)) errs.push(`${where}: pitch must be a number`);
    for (const k of ['camYaw', 'arm']) if (p[k] !== undefined && !isNum(p[k])) errs.push(`${where}: ${k} must be a number`);
  };
  const views = Array.isArray(poses?.views) ? poses.views : [];
  if (!views.length) errs.push('no views');
  const viewIds = new Set();
  for (const v of views) {
    const vw = `view ${v?.id ?? '?'}`;
    if (!v || typeof v.id !== 'string' || !/^[a-z0-9_]+$/.test(v.id)) { errs.push(`${vw}: id must be lower case letters, digits and _`); continue; }
    if (viewIds.has(v.id)) errs.push(`${vw}: duplicate view id`);
    viewIds.add(v.id);
    if (typeof v.sheet !== 'string' || !v.sheet) errs.push(`${vw}: no sheet`);
    const known = checkVariant(vw, v.region, v.variant);
    const list = Array.isArray(v.poses) ? v.poses : [];
    if (list.length !== POSES_PER_VIEW) errs.push(`${vw}: ${list.length} poses, needs ${POSES_PER_VIEW}`);
    const ids = new Set();
    for (const p of list) {
      const pw = `${vw} pose ${p?.id ?? '?'}`;
      if (!p || typeof p.id !== 'string' || !/^[a-z0-9_]+$/.test(p.id)) { errs.push(`${pw}: id must be lower case letters, digits and _`); continue; }
      if (ids.has(p.id)) errs.push(`${pw}: duplicate pose id`);
      ids.add(p.id);
      if (p.talk !== undefined) {
        if (!v.hub) errs.push(`${pw}: a talk pose needs a hub view`);
        if (!TALKERS.includes(p.talk)) errs.push(`${pw}: unknown talker "${p.talk}"`);
        if (typeof p.anchor !== 'string') errs.push(`${pw}: a talk pose needs an anchor`);
      } else checkPlace(pw, p);
      if (known) for (const k of ['from', 'anchor']) {
        if (p[k] !== undefined && !anchorsOf(v.region).has(p[k])) errs.push(`${pw}: unknown ${k} anchor "${p[k]}" in region ${v.region}`);
      }
    }
  }
  const perf = poses?.perf;
  if (!perf || !Array.isArray(perf.views) || !perf.views.length) errs.push('no perf views');
  else {
    for (const q of perf.presets || []) if (!['low', 'medium', 'high'].includes(q)) errs.push(`perf: unknown preset "${q}"`);
    for (const v of perf.views) {
      const vw = `perf view ${v?.id ?? '?'}`;
      if (!checkVariant(vw, v.region, v.variant)) continue;
      // P7-193: a perf view may stand on an anchor (`anchor: 'spawn'` is the rat's own spawn and facing) instead of feet, and run
      // a `setup` (the body of an async function of D and until, returning an error text or nothing) before the camera is placed.
      if (v.setup !== undefined && (typeof v.setup !== 'string' || !v.setup.trim())) errs.push(`${vw}: setup must be a script text`);
      if (v.anchor !== undefined) {
        if (typeof v.anchor !== 'string' || !v.anchor) errs.push(`${vw}: anchor must be a name`);
        if (v.feet !== undefined) errs.push(`${vw}: give feet or an anchor, not both`);
        if (v.anchor !== 'spawn' && !isNum(v.yaw)) errs.push(`${vw}: yaw must be a number`);
        if (v.yaw !== undefined && !isNum(v.yaw)) errs.push(`${vw}: yaw must be a number`);
        if (!isNum(v.pitch)) errs.push(`${vw}: pitch must be a number`);
      } else checkPlace(vw, v);
    }
  }
  return errs;
}

/** The shot file name of a pose (also the scenario's shot name after `look_`). */
export const shotName = (view, pose) => `${view.id}_${pose.id}`;
