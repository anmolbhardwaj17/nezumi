/**
 * P7-197: the pure rules of the ship build (`npm run build:ship`, build/shipPlugin.mjs): hashed names for the delivered asset
 * files, the cache rules file, which region or mission each asset belongs to, and the download size report.
 * No file system here: the plugin does the reading and writing, so these rules are unit tested (shipPlan.test.ts).
 */

/** Hash part of a file name: 8 base64url characters after a dash, like Vite's own `index-CBRVFA5l.js`. */
export const HASH_LEN = 8;
/** A content hashed file under assets/ (Vite's chunks and our renamed public files). The service worker caches these for good. */
export const HASHED_ASSET_RE = /^assets\/(?:[^?#]+\/)?[^/?#]+-[A-Za-z0-9_-]{8}\.[A-Za-z0-9]+$/;

/** True when a path relative to the site base is a content hashed asset (safe to cache for ever). */
export const isHashedAsset = (rel: string): boolean => HASHED_ASSET_RE.test(rel);

/** `assets/textures/tex_a.webp` + hash -> `assets/textures/tex_a-<hash>.webp`. */
export function hashedName(rel: string, hash: string): string {
  if (hash.length !== HASH_LEN) throw new Error(`hash must be ${HASH_LEN} characters: ${hash}`);
  const slash = rel.lastIndexOf('/');
  const dot = rel.lastIndexOf('.');
  if (dot <= slash) return `${rel}-${hash}`;
  return `${rel.slice(0, dot)}-${hash}${rel.slice(dot)}`;
}

/** First 6 bytes of a digest as 8 base64url characters. */
export function hashFromDigest(digest: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < 6; i++) bin += String.fromCharCode(digest[i] ?? 0);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_');
}

/** The manifest fields that name a file (registry.ts reads `path` and `normal`; P7-198 adds the compressed twins). */
export const MANIFEST_FILE_FIELDS = ['path', 'normal', 'ktx2', 'normalKtx2', 'webm', 'm4a'] as const;

/**
 * P7-198: the files a current desktop or phone browser downloads for a manifest entry: the KTX2 twins of a texture (when
 * both maps have one, as the registry requires) and the Opus WebM twin of audio, else the delivered files. The size report
 * counts these, not every twin the build carries.
 */
export function downloadPaths(e: Record<string, unknown>): string[] {
  const s = (k: string): string | null => (typeof e[k] === 'string' && e[k] ? (e[k] as string) : null);
  const path = s('path');
  if (!path) return [];
  if (s('webm')) return [s('webm') as string];
  const normal = s('normal');
  if (s('ktx2') && (!normal || s('normalKtx2'))) return [s('ktx2') as string, ...(normal ? [s('normalKtx2') as string] : [])];
  return [path, ...(normal ? [normal] : [])];
}

type ManifestSection = Record<string, Record<string, unknown>>;
export interface ShipManifest {
  images?: ManifestSection;
  audio?: ManifestSection;
  models?: ManifestSection;
  [k: string]: unknown;
}

/** Every file the manifest names (relative to the site base), each once. */
export function manifestFiles(m: ShipManifest): string[] {
  const out = new Set<string>();
  for (const sec of [m.images, m.audio, m.models]) {
    for (const e of Object.values(sec ?? {})) {
      for (const k of MANIFEST_FILE_FIELDS) {
        const v = e[k];
        if (typeof v === 'string' && v) out.add(v);
      }
    }
  }
  return [...out];
}

/** A copy of the manifest with every file name swapped through `rename` (unknown names are kept). */
export function rewriteManifest(m: ShipManifest, rename: ReadonlyMap<string, string>): ShipManifest {
  const sec = (s: ManifestSection | undefined): ManifestSection | undefined => {
    if (!s) return s;
    const o: ManifestSection = {};
    for (const [id, e] of Object.entries(s)) {
      const c = { ...e };
      for (const k of MANIFEST_FILE_FIELDS) {
        const v = c[k];
        if (typeof v === 'string' && rename.has(v)) c[k] = rename.get(v);
      }
      o[id] = c;
    }
    return o;
  };
  const out: ShipManifest = { ...m };
  if (m.images) out.images = sec(m.images);
  if (m.audio) out.audio = sec(m.audio);
  if (m.models) out.models = sec(m.models);
  return out;
}

/** The meta tag index.html carries in a ship build: the hashed asset manifest's name (registry.ts reads it). */
export const MANIFEST_META = 'nezumi-asset-manifest';

/**
 * Cloudflare Pages `_headers` (P7-199 deploys there): hashed files cache for a year, the page and the service worker are
 * checked every visit so a new build is seen at once and a stale worker never pins an old one.
 */
export function headersFile(): string {
  return [
    '/*',
    '  X-Content-Type-Options: nosniff',
    '  Referrer-Policy: strict-origin-when-cross-origin',
    '/',
    '  Cache-Control: no-cache',
    '/index.html',
    '  Cache-Control: no-cache',
    '/sw.js',
    '  Cache-Control: no-cache',
    '/assets/*',
    '  Cache-Control: public, max-age=31536000, immutable',
    '',
  ].join('\n');
}

// ---- size report ---------------------------------------------------------------------------------------------------------

/** Labels of request `used_by` entries that mean the title, its menus and the loading screens. */
const MENU_TAGS = new Set(['title', 'index.html', 'loading', 'menu']);

export interface BucketContext {
  /** Story region ids (harness/data/regions.json). */
  regions: ReadonlySet<string>;
  /** Mission id -> its region ids (harness/data/missions.json). */
  missionRegions: ReadonlyMap<string, readonly string[]>;
}

/**
 * Where an asset's bytes are counted: `region:<id>` for a region it is placed in, `mission:<Mxx>` for a mission's own files
 * (voices, cutscene art), `menu` for the title and loading screens, `core` for files any scene may play (the rat, the HUD).
 * Voice ids carry their mission (`vo_M01_003`). Requests name their users in `used_by`.
 */
export function assetBuckets(id: string, usedBy: readonly string[] | undefined, ctx: BucketContext): string[] {
  const out = new Set<string>();
  const vo = /^vo_(M\d\d)_/.exec(id);
  if (vo?.[1]) out.add(`mission:${vo[1]}`);
  for (const raw of usedBy ?? []) {
    const u = raw.trim();
    if (ctx.regions.has(u)) out.add(`region:${u}`);
    else if (/^M\d\d$/.test(u)) out.add(ctx.missionRegions.has(u) ? `mission:${u}` : 'core');
    else if (/^conn_/.test(u)) out.add('region:connectors');
    else if (MENU_TAGS.has(u) && !/_test_/.test(id)) out.add('menu');
  }
  if (id === 'keyart_title') out.add('menu');
  // P7-372: the share image is only fetched by link previews, and the cards of chapters 2 to 5 show only once a player gets
  // there: neither is part of the first load (they were counted in the menu row, 3.8 MB the first visit never downloads).
  if (id === 'keyart_og_share') return ['share'];
  if (/^keyart_chapter([2-9])$/.test(id)) return ['cards'];
  if (out.size === 0) out.add('core');
  return [...out];
}

// ---- opening prefetch and the cache prune (P7-372) ------------------------------------------------------------------------

/** The 8 character content hash of a hashed file name (`assets/a/b-CBRVFA5l.js` -> `CBRVFA5l`), or null. */
export function fileHash(rel: string): string | null {
  const m = /-([A-Za-z0-9_-]{8})\.[A-Za-z0-9]+$/.exec(rel);
  return m?.[1] ?? null;
}

/**
 * A build independent name for a file of the ship build: `id:<asset id>:<manifest field>` for a delivered asset (the
 * manifest says which), else the path without its hash (`assets/shotengai.js`, `assets/den.night.bin`). Vite chunks that
 * share a name (two `props` chunks) share a logical name; the resolve keeps every match, they are small.
 */
export function logicalName(rel: string, byFile: ReadonlyMap<string, string>): string | null {
  const asset = byFile.get(rel);
  if (asset) return asset;
  if (!isHashedAsset(rel)) return null;
  return rel.replace(/-[A-Za-z0-9_-]{8}(\.[A-Za-z0-9]+)$/, '$1');
}

/** Hashed file -> `id:<asset id>:<field>` for every file the (hashed) manifest names. */
export function manifestIndex(m: ShipManifest): Map<string, string> {
  const out = new Map<string, string>();
  for (const sec of [m.images, m.audio, m.models]) {
    for (const [id, e] of Object.entries(sec ?? {})) {
      for (const k of MANIFEST_FILE_FIELDS) {
        const v = e[k];
        if (typeof v === 'string' && v && !out.has(v)) out.set(v, `id:${id}:${k}`);
      }
    }
  }
  return out;
}

/**
 * The opening list of this build: the recorded logical names (src/web/openingFiles.json, in the order New Game asked for
 * them) turned into this build's hashed files. Names the build no longer has are skipped and counted.
 */
export function resolveOpening(
  logical: readonly string[],
  files: readonly string[],
  m: ShipManifest,
): { files: string[]; missing: string[] } {
  const byLogical = new Map<string, string[]>();
  const index = manifestIndex(m);
  for (const [file, name] of index) byLogical.set(name, [file]);
  for (const f of files) {
    if (index.has(f) || !isHashedAsset(f)) continue;
    const name = logicalName(f, index);
    if (!name) continue;
    const list = byLogical.get(name) ?? [];
    list.push(f);
    byLogical.set(name, list);
  }
  const out: string[] = [];
  const seen = new Set<string>();
  const missing: string[] = [];
  for (const name of logical) {
    const hit = byLogical.get(name);
    if (!hit) {
      missing.push(name);
      continue;
    }
    for (const f of [...hit].sort()) {
      if (seen.has(f)) continue;
      seen.add(f);
      out.push(f);
    }
  }
  return { files: out, missing };
}

/**
 * The hashes of this build's hashed files the manifest does not name (Vite chunks, CSS, fonts, workers, wasm, bake files,
 * the hashed manifest itself). The worker adds the manifest's own files at run time and drops every cached hashed file
 * outside the two: what an older build left behind.
 */
export function keepHashes(files: readonly string[], m: ShipManifest): string[] {
  const named = new Set(manifestFiles(m));
  const out = new Set<string>();
  for (const f of files) {
    if (named.has(f) || !isHashedAsset(f)) continue;
    const h = fileHash(f);
    if (h) out.add(h);
  }
  return [...out].sort();
}

export interface SizeRow {
  name: string;
  js: number;
  bake: number;
  images: number;
  audio: number;
}
export const rowTotal = (r: SizeRow): number => r.js + r.bake + r.images + r.audio;

export interface SizeReport {
  /** The page itself: entry JS, CSS, index.html, the page head files and the asset manifest. */
  boot: SizeRow;
  menu: SizeRow;
  core: SizeRow;
  /** P7-372: files outside the first load and every region: chapter cards 2 to 5, the share image (`cards`, `share`). */
  later?: SizeRow[];
  regions: SizeRow[];
  missions: SizeRow[];
  /** Fonts load by need (a Japanese face only when Japanese text shows). */
  fontsBytes: number;
  /** Every file in the output. */
  totalBytes: number;
  totalFiles: number;
  /** Boot + menu + den: the title and the den hub (what `harness/bin/shipcheck.mjs` visit 1 measures over the wire). */
  firstLoadBytes: number;
  /** P7-372: the files the title prefetches for New Game (src/web/openingFiles.json resolved in this build). */
  openingBytes?: number;
  openingFiles?: number;
}

/** The printed table (MB). Missions fold into one row per chapter of ten to keep it short. */
export function formatSizeReport(r: SizeReport): string {
  const head = `${'part'.padEnd(18)}${'js'.padStart(7)}${'bake'.padStart(7)}${'images'.padStart(7)}${'audio'.padStart(7)}${'total'.padStart(7)}`;
  const fmt = (row: SizeRow): string => {
    const cells = [row.js, row.bake, row.images, row.audio, rowTotal(row)].map((b) => (b / 1_000_000).toFixed(1).padStart(7)).join('');
    return `${row.name.padEnd(18)}${cells}`;
  };
  const chapters = new Map<string, SizeRow>();
  for (const m of r.missions) {
    const n = Number(m.name.slice(1));
    const key = `missions ch${Math.min(5, Math.max(1, Math.ceil(n / 10)))}`;
    const c = chapters.get(key) ?? {
      name: key,
      js: 0,
      bake: 0,
      images: 0,
      audio: 0,
    };
    c.js += m.js;
    c.bake += m.bake;
    c.images += m.images;
    c.audio += m.audio;
    chapters.set(key, c);
  }
  return [
    'Download size per region (MB; a region row is everything that region places, shared files counted in each)',
    head,
    fmt(r.boot),
    fmt(r.menu),
    fmt(r.core),
    ...(r.later ?? []).map(fmt),
    ...r.regions.map(fmt),
    ...[...chapters.values()].map(fmt),
    `fonts (by need)   ${(r.fontsBytes / 1_000_000).toFixed(1).padStart(7)}`,
    `all files         ${(r.totalBytes / 1_000_000).toFixed(1).padStart(7)}  (${r.totalFiles} files)`,
    `FIRST LOAD estimate (boot + menu + den; files, before compression): ${(r.firstLoadBytes / 1_000_000).toFixed(1)} MB`,
    ...(r.openingFiles !== undefined
      ? [`OPENING prefetch (the title fetches these for New Game on a fresh save): ${r.openingFiles} files, ${((r.openingBytes ?? 0) / 1_000_000).toFixed(1)} MB`]
      : []),
  ].join('\n');
}
