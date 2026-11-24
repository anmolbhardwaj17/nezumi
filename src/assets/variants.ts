/**
 * P7-198: compressed twins of delivered files, made by the build (build/mediaEncode.mjs) from public/assets, which never
 * changes: a texture's KTX2 colour and normal maps (with an 8 x 8 thumbnail for code that averages a map's colour), an
 * audio file's Opus WebM and AAC m4a. A ship build writes the fields straight into its hashed manifest; the verify build
 * writes them to `assets/variants.json`, named in a meta tag, and the registry lays them over `assets/manifest.json` at
 * boot (that manifest is served from public/, so a newly ingested file still shows without a rebuild).
 * A twin applies only while its entry is the one it was made from (`from` = the entry's `ingestedAt`, else its path), so a
 * re-ingested file is never shown through a stale twin. Pure: unit tested in variants.test.ts.
 */

export interface ImageVariant {
  /** The entry it was made from: its `ingestedAt`, else its path. */
  from: string;
  ktx2?: string;
  normalKtx2?: string;
  /** Base64 of 8 x 8 RGBA bytes (256): the colour map's thumbnail. */
  thumb?: string;
}
export interface AudioVariant {
  from: string;
  webm?: string;
  m4a?: string;
}
export interface VariantsFile {
  version: number;
  images?: Record<string, ImageVariant>;
  audio?: Record<string, AudioVariant>;
}

/** The meta tag a verify build adds to index.html: the variants file's path. */
export const VARIANTS_META = 'nezumi-asset-variants';

/** The manifest fields a variant adds (registry.ts reads them; shipPlan hashes and counts them). */
export const IMAGE_VARIANT_FIELDS = ['ktx2', 'normalKtx2'] as const;
export const AUDIO_VARIANT_FIELDS = ['webm', 'm4a'] as const;

interface Entry {
  path?: string;
  ingestedAt?: string;
  [k: string]: unknown;
}
type Section = Record<string, Entry>;

const fromOf = (e: Entry): string => (typeof e.ingestedAt === 'string' && e.ingestedAt ? e.ingestedAt : (e.path ?? ''));

/** A copy of the manifest with every matching twin's fields laid over its entry. Unknown or stale twins are left out. */
export function applyVariants<M extends { images?: Record<string, object>; audio?: Record<string, object> }>(m: M, v: VariantsFile | null | undefined): M {
  if (!v || typeof v !== 'object') return m;
  const lay = (sec: Section | undefined, twins: Record<string, ImageVariant | AudioVariant> | undefined, fields: readonly string[]): Section | undefined => {
    if (!sec || !twins) return sec;
    const out: Section = { ...sec };
    for (const [id, t] of Object.entries(twins)) {
      const e = sec[id];
      if (!e || !t || t.from !== fromOf(e)) continue;
      const c: Entry = { ...e };
      for (const f of fields) {
        const val = (t as unknown as Record<string, unknown>)[f];
        if (typeof val === 'string' && val) c[f] = val;
      }
      const thumb = (t as ImageVariant).thumb;
      if (typeof thumb === 'string' && thumb) c['thumb'] = thumb;
      out[id] = c;
    }
    return out;
  };
  const out: Record<string, unknown> = { ...m };
  if (m.images) out['images'] = lay(m.images as Section, v.images, IMAGE_VARIANT_FIELDS);
  if (m.audio) out['audio'] = lay(m.audio as Section, v.audio, AUDIO_VARIANT_FIELDS);
  return out as M;
}

/** Which audio twin this browser plays: `webm` (Opus) where it decodes, else `m4a` (AAC, Safari), else the delivered file. */
export type AudioFormat = 'webm' | 'm4a' | null;

/** The path to fetch for an audio entry in the chosen format (the delivered file when it has no such twin). */
export function audioPath(e: { path: string; webm?: unknown; m4a?: unknown }, fmt: AudioFormat): string {
  if (fmt === 'webm' && typeof e.webm === 'string' && e.webm) return e.webm;
  if (fmt === 'm4a' && typeof e.m4a === 'string' && e.m4a) return e.m4a;
  return e.path;
}

/** Base64 of the 8 x 8 RGBA thumbnail to its bytes, or null when it is not exactly 256 bytes. */
export function decodeThumb(b64: unknown): Uint8Array | null {
  if (typeof b64 !== 'string' || !b64) return null;
  try {
    const bin = atob(b64);
    if (bin.length !== 256) return null;
    const out = new Uint8Array(256);
    for (let i = 0; i < 256; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

/**
 * The mip levels to upload for a texture shown at most `maxWidth` px wide (`getScaledTexture`): the chain from the first level
 * no wider than it. The whole chain when no limit is given or no level is that small.
 */
export function mipsFrom<T extends { width: number }>(mipmaps: readonly T[], maxWidth?: number): T[] {
  if (maxWidth === undefined) return [...mipmaps];
  const i = mipmaps.findIndex((m) => m.width <= maxWidth);
  return i <= 0 ? [...mipmaps] : mipmaps.slice(i);
}
