// P7-197: the ship build and the download size report, as a Vite plugin.
// Every build (`npm run build`, the verify build in dist/, and `npm run build:ship` in dist-ship/) prints the download size
// per region and writes <outDir>/size-report.json (the per-region file lists are in it).
// The ship build (vite mode `ship`) also:
//   - renames every delivered asset file (public/assets, listed in the asset manifest) by its content hash and rewrites the
//     manifest, which itself is saved as assets/manifest-<hash>.json and named in a meta tag of index.html;
//   - writes sw.js (src/web/swSource.ts; the version is the page's hash) and _headers (Cloudflare Pages cache rules).
// P7-198: every build also adds the compressed twins of the delivered files (build/mediaEncode.mjs: KTX2 textures, Opus WebM
// and AAC m4a audio, cached in node_modules/.cache/nezumi-media). The ship build writes them into its hashed manifest; the
// verify build writes assets/variants.json and names it in a meta tag (src/assets/variants.ts), because verify serves
// public/assets/manifest.json before dist/. `NEZUMI_MEDIA=0` skips them (the game then uses the webp and mp3 files).
// The pure rules are in src/web/shipPlan.ts (unit tested).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  HASHED_ASSET_RE,
  MANIFEST_META,
  assetBuckets,
  downloadPaths,
  formatSizeReport,
  hashFromDigest,
  hashedName,
  headersFile,
  isHashedAsset,
  keepHashes,
  manifestFiles,
  resolveOpening,
  rewriteManifest,
} from '../src/web/shipPlan.ts';
import { serviceWorkerSource } from '../src/web/swSource.ts';
import { VARIANTS_META, applyVariants } from '../src/assets/variants.ts';
import { encodeMedia } from './mediaEncode.mjs';

const readJson = (file, fallback) => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
};
const hashOf = (buf) => hashFromDigest(crypto.createHash('sha256').update(buf).digest());
const sizeOf = (file) => {
  try {
    return fs.statSync(file).size;
  } catch {
    return 0;
  }
};
const walk = (dir, base = dir, out = []) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, base, out);
    else out.push(path.relative(base, p).split(path.sep).join('/'));
  }
  return out;
};

/** The chunk graph Rollup hands over: entry, static imports, region chunks, CSS and the bake files. */
function collectGraph(bundle) {
  const chunks = new Map();
  let entry = null;
  for (const item of Object.values(bundle)) {
    if (item.type !== 'chunk') continue;
    chunks.set(item.fileName, item);
    if (item.isEntry) entry = item.fileName;
  }
  const closure = (start) => {
    const seen = new Set();
    const stack = [start];
    while (stack.length) {
      const f = stack.pop();
      if (!f || seen.has(f)) continue;
      seen.add(f);
      for (const i of chunks.get(f)?.imports ?? []) stack.push(i);
    }
    return seen;
  };
  const cssOf = (files) => {
    const css = new Set();
    for (const f of files) for (const c of chunks.get(f)?.viteMetadata?.importedCss ?? []) css.add(c);
    return css;
  };
  const boot = entry ? closure(entry) : new Set();
  const regionChunks = new Map();
  for (const c of chunks.values()) {
    const m =
      c.isDynamicEntry && c.facadeModuleId ? /\/src\/world\/regions\/([A-Za-z0-9_]+)(?:\/index)?\.ts$/.exec(c.facadeModuleId) : null;
    if (!m) continue;
    const own = [...closure(c.fileName)].filter((f) => !boot.has(f));
    regionChunks.set(m[1], [...own, ...cssOf(own)]);
  }
  return { boot: [...boot, ...cssOf(boot)], regionChunks };
}

/** Which region a bake or probe file belongs to: `assets/den.night-<hash>.bin` -> den, `conn_*` -> connectors. */
const binRegion = (rel) => {
  const m = /^assets\/([A-Za-z0-9_]+)\.[A-Za-z0-9_]+-[A-Za-z0-9_-]{8}\.bin$/.exec(rel);
  if (!m) return null;
  return m[1].startsWith('conn_') ? 'connectors' : m[1];
};

/** Renames the delivered asset files by content and writes the hashed manifest. Returns the manifest's new name. */
function hashPublicAssets(outDir, log) {
  const manFile = path.join(outDir, 'assets', 'manifest.json');
  const man = readJson(manFile, null);
  if (!man) throw new Error(`ship build: ${manFile} is missing or broken`);
  const rename = new Map();
  for (const rel of manifestFiles(man)) {
    const from = path.join(outDir, rel);
    if (!fs.existsSync(from)) continue;
    const to = hashedName(rel, hashOf(fs.readFileSync(from)));
    fs.renameSync(from, path.join(outDir, to));
    rename.set(rel, to);
  }
  const text = `${JSON.stringify(rewriteManifest(man, rename))}\n`;
  const manName = hashedName('assets/manifest.json', hashOf(Buffer.from(text)));
  fs.writeFileSync(path.join(outDir, manName), text);
  fs.rmSync(manFile);
  const loose = walk(path.join(outDir, 'assets'), outDir).filter((f) => !isHashedAsset(f));
  if (loose.length)
    log(
      `ship build: ${loose.length} file(s) under assets/ have no content hash and must not be cached for good: ${loose.slice(0, 5).join(', ')}`,
    );
  return { manName, manifest: rewriteManifest(man, rename) };
}

/** The download size report over the written output. */
function sizeReport(root, outDir, graph, manifest) {
  const regionsData = readJson(path.join(root, 'harness', 'data', 'regions.json'), { regions: [] });
  const missionsData = readJson(path.join(root, 'harness', 'data', 'missions.json'), []);
  const regionIds = (regionsData.regions ?? []).map((r) => r.id);
  const missionList = Array.isArray(missionsData) ? missionsData : (missionsData.missions ?? []);
  const ctx = {
    regions: new Set(regionIds),
    missionRegions: new Map(missionList.map((m) => [m.id, m.regions ?? []])),
  };
  const usedBy = new Map();
  for (const f of ['assets', 'music', 'sfx']) {
    for (const r of readJson(path.join(root, 'harness', 'requests', `${f}.json`), { requests: [] }).requests ?? [])
      usedBy.set(r.id, r.used_by ?? []);
  }

  const rows = new Map();
  const files = new Map();
  const row = (name) => {
    if (!rows.has(name)) rows.set(name, { name, js: 0, bake: 0, images: 0, audio: 0 });
    return rows.get(name);
  };
  const add = (bucket, kind, rel) => {
    const b = sizeOf(path.join(outDir, rel));
    row(bucket)[kind] += b;
    if (!files.has(bucket)) files.set(bucket, []);
    files.get(bucket).push(rel);
  };

  const all = walk(outDir);
  const manRel = all.find((f) => /^assets\/manifest(?:-[A-Za-z0-9_-]{8})?\.json$/.test(f));
  for (const f of graph.boot) add('boot', 'js', f);
  // The page and what a browser fetches with it (not the share image or the install icons).
  for (const f of all) if (/^(index\.html|sw\.js|favicon\.svg|site\.webmanifest)$/.test(f)) add('boot', 'js', f);
  if (manRel) add('boot', 'js', manRel);
  if (all.includes('assets/variants.json')) add('boot', 'js', 'assets/variants.json');
  for (const [region, list] of graph.regionChunks) if (ctx.regions.has(region)) for (const f of list) add(`region:${region}`, 'js', f);
  for (const f of all) {
    const r = binRegion(f);
    if (r) add(r === 'connectors' ? 'region:connectors' : `region:${r}`, 'bake', f);
  }
  for (const [section, kind] of [
    ['images', 'images'],
    ['audio', 'audio'],
    ['models', 'images'],
  ]) {
    for (const [id, e] of Object.entries(manifest[section] ?? {})) {
      const rels = downloadPaths(e);
      for (const bucket of assetBuckets(id, usedBy.get(id), ctx)) for (const rel of rels) add(bucket, kind, rel);
    }
  }
  const fontsBytes = all.filter((f) => f.endsWith('.woff2')).reduce((s, f) => s + sizeOf(path.join(outDir, f)), 0);
  const totalBytes = all.reduce((s, f) => s + sizeOf(path.join(outDir, f)), 0);
  const name = (b) => b.replace(/^(region|mission):/, '');
  const pick = (b) => ({ ...row(b), name: name(b) });
  const regionRows = [...regionIds, 'connectors'].filter((r) => rows.has(`region:${r}`)).map((r) => pick(`region:${r}`));
  const missionRows = [...rows.keys()]
    .filter((k) => k.startsWith('mission:'))
    .sort()
    .map(pick);
  // Files in several first load buckets count once.
  const firstSet = new Set(['boot', 'menu', 'region:den'].flatMap((b) => files.get(b) ?? []));
  const firstLoadBytes = [...firstSet].reduce((s, f) => s + sizeOf(path.join(outDir, f)), 0);
  const report = {
    boot: pick('boot'),
    menu: pick('menu'),
    core: pick('core'),
    later: [
      ['cards', 'cards ch2 to 5'],
      ['share', 'share image'],
    ]
      .filter(([b]) => rows.has(b))
      .map(([b, label]) => ({ ...pick(b), name: label })),
    regions: regionRows,
    missions: missionRows,
    fontsBytes,
    totalBytes,
    totalFiles: all.length,
    firstLoadBytes,
  };
  return {
    report,
    files: Object.fromEntries([...files].map(([k, v]) => [k, [...new Set(v)].sort()])),
  };
}

export function shipPlugin({ ship = false } = {}) {
  let root = process.cwd();
  let outDir = path.resolve('dist');
  let graph = { boot: [], regionChunks: new Map() };
  return {
    name: 'nezumi-ship',
    apply: 'build',
    configResolved(config) {
      root = config.root;
      outDir = path.resolve(root, config.build.outDir);
    },
    generateBundle(_opts, bundle) {
      graph = collectGraph(bundle);
    },
    closeBundle: {
      order: 'post',
      sequential: true,
      async handler() {
        const log = (s) => console.log(s);
        let openingList = null;
        const manFile = path.join(outDir, 'assets', 'manifest.json');
        let manifest = readJson(manFile, {
          images: {},
          audio: {},
          models: {},
        });
        // P7-198: the compressed twins of the delivered files.
        if (process.env.NEZUMI_MEDIA !== '0' && fs.existsSync(manFile)) {
          const { variants, stats } = await encodeMedia({ root, outDir, manifest, log });
          const nTex = Object.keys(variants.images).length;
          const nAud = Object.keys(variants.audio).length;
          log(
            `media twins: ${nTex} textures as KTX2 (${stats.ktx2Encoded} files encoded now), ${nAud} audio files as WebM and m4a (${stats.audioEncoded} encoded now), ${stats.seconds} s${stats.failed.length ? `; FAILED ${stats.failed.length}: ${stats.failed.slice(0, 3).join(' | ')}` : ''}`,
          );
          manifest = applyVariants(manifest, variants);
          if (ship) fs.writeFileSync(manFile, `${JSON.stringify(manifest)}\n`);
          else if (nTex + nAud > 0) {
            fs.writeFileSync(path.join(outDir, 'assets', 'variants.json'), `${JSON.stringify(variants)}\n`);
            const indexFile = path.join(outDir, 'index.html');
            const html = fs.readFileSync(indexFile, 'utf8');
            fs.writeFileSync(indexFile, html.replace('</head>', `  <meta name="${VARIANTS_META}" content="assets/variants.json">\n  </head>`));
          }
        }
        if (ship) {
          const r = hashPublicAssets(outDir, log);
          manifest = r.manifest;
          const indexFile = path.join(outDir, 'index.html');
          let html = fs.readFileSync(indexFile, 'utf8');
          html = html.replace('</head>', `  <meta name="${MANIFEST_META}" content="${r.manName}">\n  </head>`);
          fs.writeFileSync(indexFile, html);
          // P7-372: the worker knows this build's files (it prunes what older builds left) and the opening's prefetch list.
          const files = walk(outDir);
          const recorded = readJson(path.join(root, 'src', 'web', 'openingFiles.json'), { files: [] }).files ?? [];
          const opening = resolveOpening(recorded, files, manifest);
          if (opening.missing.length)
            log(`opening prefetch: ${opening.missing.length} recorded name(s) not in this build (rerecord with shipcheck --record-opening): ${opening.missing.slice(0, 4).join(', ')}`);
          openingList = opening.files;
          const plan = { manifest: r.manName, keep: keepHashes(files, manifest), opening: opening.files };
          fs.writeFileSync(path.join(outDir, 'sw.js'), serviceWorkerSource(hashOf(Buffer.from(html)), HASHED_ASSET_RE, plan));
          fs.writeFileSync(path.join(outDir, '_headers'), headersFile());
        }
        const { report, files } = sizeReport(root, outDir, graph, manifest);
        if (openingList) {
          report.openingFiles = openingList.length;
          report.openingBytes = openingList.reduce((s, f) => s + sizeOf(path.join(outDir, f)), 0);
          files.opening = openingList;
        }
        fs.writeFileSync(path.join(outDir, 'size-report.json'), `${JSON.stringify({ ship, ...report, files }, null, 1)}\n`);
        log(
          `\n${formatSizeReport(report)}\n(${ship ? 'ship build' : 'verify build, debug hooks on ?debug=1'}; per-region file lists in ${path.relative(root, outDir)}/size-report.json)`,
        );
      },
    },
  };
}
