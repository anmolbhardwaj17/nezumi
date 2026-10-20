import * as THREE from 'three';

/**
 * Debug only (P3-040): names the textures that hold a WebGL texture, so a `renderer.info.memory.textures` count that moves
 * can be diffed (region_travel.js prints the change). It hooks the `uuid` assignment in the Texture constructor (a prototype
 * accessor, so every subclass and every render target attachment is seen) and keeps a weak reference per texture. A texture
 * is on the GPU when the renderer's properties for it carry `__webglTexture` (three sets it in `initTexture` and in
 * `setupRenderTarget`, the same places that count `info.memory.textures`). `setCaptureStacks(true)` (geometryRegistry) also
 * records where each texture was made. Textures made before install are never seen.
 */
interface Rec {
  ref: WeakRef<THREE.Texture>;
  stack: string;
}

let installed = false;
let stacks = false;
const recs: Rec[] = [];
/** Textures `dispose()` was called on: one still on the GPU was uploaded again after its dispose (a stale reference drew it). */
const disposed = new WeakSet<THREE.Texture>();

export function installTextureRegistry(): void {
  if (installed || typeof WeakRef === 'undefined') return;
  installed = true;
  Object.defineProperty(THREE.Texture.prototype, 'uuid', {
    configurable: true,
    enumerable: false,
    get(): undefined {
      return undefined;
    },
    set(this: THREE.Texture, v: string) {
      Object.defineProperty(this, 'uuid', { value: v, writable: true, configurable: true, enumerable: true });
      recs.push({ ref: new WeakRef(this), stack: stacks ? (new Error().stack ?? '') : '' });
      // Drop collected entries now and then so the list does not grow with every short lived texture.
      if (recs.length % 512 === 0) compact();
    },
  });
  const proto = THREE.Texture.prototype as unknown as { dispose: () => void };
  const orig = proto.dispose;
  proto.dispose = function (this: THREE.Texture): void {
    disposed.add(this);
    orig.call(this);
  };
  // three adds its 'dispose' listener when it first gives a texture GPU state (`initTexture`): one on a disposed texture
  // is an upload after the dispose. Recorded with what the game was doing then (`setReuploadContext`).
  const add = THREE.EventDispatcher.prototype.addEventListener;
  (THREE.Texture.prototype as unknown as { addEventListener: typeof add }).addEventListener = function (this: THREE.Texture, type: string, fn: never): void {
    if (type === 'dispose' && disposed.has(this) && reuploads.length < 50) reuploads.push({ name: this.name || this.constructor.name, ctx: safeCtx(), stack: (new Error().stack ?? '').split('\n').slice(2, 9).map((l) => l.trim()).join(' < ') });
    add.call(this as never, type as never, fn);
  };
}

const reuploads: Array<{ name: string; ctx: string; stack: string }> = [];
let ctxOf: () => string = () => '';
const safeCtx = (): string => {
  try {
    return ctxOf();
  } catch {
    return '?';
  }
};

/** What the game is doing now, recorded with each upload after a dispose. */
export function setReuploadContext(fn: () => string): void {
  ctxOf = fn;
}

/** Uploads of disposed textures seen since install (at most 50). */
export function reuploadLog(): ReadonlyArray<{ name: string; ctx: string; stack: string }> {
  return reuploads;
}

/** True when `dispose()` was called on the texture (debug registry installed). */
export function wasDisposed(t: THREE.Texture): boolean {
  return disposed.has(t);
}

function compact(): void {
  let w = 0;
  for (const r of recs) if (r.ref.deref()) recs[w++] = r;
  recs.length = w;
}

export function setTextureStacks(on: boolean): void {
  stacks = on;
}

type Props = { has(o: object): boolean; get(o: object): { __webglTexture?: unknown } };

const siteOf = (stack: string): string => {
  if (!stack) return '';
  const frames = stack.split('\n').slice(2, 14).map((l) => l.trim().replace(/^at /, '').replace(/\(.*\/(assets|src)\//, '('));
  return frames.find((f) => !/^(new )?\w*(Texture|RenderTarget|Target)\b/.test(f) && !/\bset uuid\b|\buuid\b/.test(f)) ?? '?';
};

/** Textures that hold a WebGL texture now, grouped `Type name WxH @ site` to count (the label does not depend on ids). */
export function gpuTextureSummary(renderer: THREE.WebGLRenderer): Record<string, number> {
  if (!installed) return {};
  compact();
  const props = renderer.properties as unknown as Props;
  const out: Record<string, number> = {};
  for (const r of recs) {
    const t = r.ref.deref();
    if (!t || !props.has(t) || props.get(t).__webglTexture === undefined) continue;
    const img = t.image as { width?: number; height?: number; depth?: number } | null | undefined;
    const size = img ? `${img.width ?? 0}x${img.height ?? 0}${img.depth && img.depth > 1 ? 'x' + img.depth : ''}` : '-';
    const site = siteOf(r.stack);
    const key = `${disposed.has(t) ? 'DISPOSED ' : ''}${t.constructor.name} ${t.name || '(no name)'} ${size}${site ? ' @ ' + site : ''}`;
    out[key] = (out[key] ?? 0) + 1;
  }
  return out;
}

/** The entries of two summaries that differ: `+n key` for more now, `-n key` for fewer. */
export function diffSummary(before: Record<string, number>, after: Record<string, number>): string[] {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  const out: string[] = [];
  for (const k of keys) {
    const d = (after[k] ?? 0) - (before[k] ?? 0);
    if (d !== 0) out.push(`${d > 0 ? '+' : ''}${d} ${k}`);
  }
  return out.sort();
}
