import * as THREE from 'three';
import { PLACEHOLDER_HINTS, type ImageId, type MusicId, type SfxId, type TextureId, type VoiceId } from './ids.generated';
import { makePlaceholderPixels, type PlaceholderHint } from './placeholders';

export type AudioId = SfxId | MusicId | VoiceId;

export interface ManifestImage {
  path: string;
  w?: number;
  h?: number;
  normal?: string | null;
  kind?: string;
}
export interface ManifestAudio {
  path: string;
  duration?: number | null;
  type?: string;
}
/** Shape written by `harness/bin/ingest.mjs` to public/assets/manifest.json. */
export interface AssetManifest {
  images: Record<string, ManifestImage>;
  audio: Record<string, ManifestAudio>;
}

const PLACEHOLDER_SIZE = 128;
const FALLBACK_HINT: PlaceholderHint = { color: '#1f2533', pattern: 'noise', scale: 1 };

interface TextureEntry {
  texture: THREE.Texture;
  /** The ingested normal map, when the manifest lists one. Lives and dies with the entry. */
  normal?: THREE.Texture;
  refs: number;
}

/**
 * Asset registry. Textures and audio are looked up by id only. If the id has an ingested file in the manifest it is
 * used, otherwise a procedural placeholder is built from the request's hint. Textures are ref-counted: every
 * `getTexture` needs a matching `releaseTexture`; the GPU texture is disposed when the count reaches zero.
 */
export class AssetRegistry {
  private manifest: AssetManifest = { images: {}, audio: {} };
  private readonly textures = new Map<string, TextureEntry>();
  private baseUrl = './';

  /** Loads public/assets/manifest.json. A missing or broken manifest just means "all placeholders". */
  async init(baseUrl = './'): Promise<void> {
    this.baseUrl = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
    try {
      const res = await fetch(`${this.baseUrl}assets/manifest.json`, { cache: 'no-cache' });
      if (res.ok) this.setManifest((await res.json()) as Partial<AssetManifest>);
    } catch {
      /* no manifest: placeholders only */
    }
  }

  setManifest(m: Partial<AssetManifest>): void {
    this.manifest = { images: m.images ?? {}, audio: m.audio ?? {} };
  }

  /** True when a real ingested image exists for the id (not a placeholder). */
  hasFile(id: TextureId | ImageId): boolean {
    return !!this.manifest.images[id];
  }

  /** URL of an ingested image file (portrait, icon, backdrop), or null when it has not been delivered. Never a placeholder. */
  getImageUrl(id: string): string | null {
    const e = this.manifest.images[id];
    return e ? this.resolve(e.path) : null;
  }

  /** URL of the ingested audio file, or null when Anmol has not delivered it yet (the AudioBus then synthesizes). */
  getAudioUrl(id: AudioId): string | null {
    const e = this.manifest.audio[id];
    return e ? this.resolve(e.path) : null;
  }

  /** Acquires a texture (ref-count +1). Pair with `releaseTexture`. Repeat/tiling is set by the caller per material. */
  getTexture(id: TextureId | ImageId): THREE.Texture {
    const hit = this.textures.get(id);
    if (hit) {
      hit.refs++;
      return hit.texture;
    }
    const file = this.manifest.images[id];
    const texture = file ? this.fromFile(id, file) : this.placeholderTexture(id);
    const entry: TextureEntry = { texture, refs: 1 };
    if (file?.normal) entry.normal = this.normalFromFile(id, file.normal);
    this.textures.set(id, entry);
    return texture;
  }

  /** The normal map of a texture that is currently acquired (null for placeholders and ids without one). No ref-count of its own. */
  getNormalTexture(id: TextureId | ImageId): THREE.Texture | null {
    return this.textures.get(id)?.normal ?? null;
  }

  /** Ref-count -1; disposes at zero. Releasing an unknown id is a no-op. */
  releaseTexture(id: TextureId | ImageId): void {
    const e = this.textures.get(id);
    if (!e) return;
    e.refs--;
    if (e.refs <= 0) {
      e.texture.dispose();
      e.normal?.dispose();
      this.textures.delete(id);
    }
  }

  /** True when the registry hands out and will dispose this texture (regions must not dispose it themselves). */
  owns(tex: THREE.Texture): boolean {
    for (const e of this.textures.values()) if (e.texture === tex || e.normal === tex) return true;
    return false;
  }

  /** Ids with a delivered file in the manifest (not placeholders), optionally one kind (`texture`, `decal`, `icon`, `portrait`, `keyart`, `backdrop`). */
  deliveredImages(kind?: string): Array<{ id: string; kind: string }> {
    return Object.entries(this.manifest.images)
      .filter(([, e]) => !kind || e.kind === kind)
      .map(([id, e]) => ({ id, kind: e.kind ?? '' }))
      .sort((a, b) => a.id.localeCompare(b.id));
  }

  refCount(id: TextureId | ImageId): number {
    return this.textures.get(id)?.refs ?? 0;
  }

  /** Number of textures currently resident. */
  get residentCount(): number {
    return this.textures.size;
  }

  /** Resident textures backed by an ingested file (not a placeholder); the leak check uses it to prove files are covered. */
  get residentFileCount(): number {
    let n = 0;
    for (const e of this.textures.values()) if (!e.texture.name.startsWith('placeholder:')) n++;
    return n;
  }

  disposeAll(): void {
    for (const e of this.textures.values()) e.texture.dispose();
    this.textures.clear();
  }

  private resolve(p: string): string {
    return /^(https?:|\/)/.test(p) ? p : `${this.baseUrl}${p}`;
  }

  private placeholderPixels(id: string): Uint8ClampedArray {
    const hint = (PLACEHOLDER_HINTS as Record<string, PlaceholderHint | undefined>)[id] ?? FALLBACK_HINT;
    return makePlaceholderPixels(id, hint, PLACEHOLDER_SIZE);
  }

  private placeholderTexture(id: string): THREE.DataTexture {
    const px = this.placeholderPixels(id);
    const tex = new THREE.DataTexture(new Uint8Array(px.buffer, px.byteOffset, px.byteLength), PLACEHOLDER_SIZE, PLACEHOLDER_SIZE, THREE.RGBAFormat);
    this.configure(tex);
    tex.name = `placeholder:${id}`;
    tex.needsUpdate = true;
    return tex;
  }

  private fromFile(id: string, file: ManifestImage): THREE.Texture {
    const tex = new THREE.Texture();
    tex.name = id;
    const img = new Image();
    img.onload = () => {
      tex.image = img;
      tex.needsUpdate = true;
    };
    img.onerror = () => {
      // Expected when a manifest entry points at a missing file: show the placeholder pixels instead, silently.
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = PLACEHOLDER_SIZE;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.putImageData(new ImageData(this.placeholderPixels(id) as ImageDataArray, PLACEHOLDER_SIZE, PLACEHOLDER_SIZE), 0, 0);
      tex.image = canvas;
      tex.needsUpdate = true;
    };
    img.src = this.resolve(file.path);
    this.configure(tex);
    return tex;
  }

  private normalFromFile(id: string, path: string): THREE.Texture {
    const tex = new THREE.Texture();
    tex.name = `${id}:normal`;
    const img = new Image();
    img.onload = () => {
      tex.image = img;
      tex.needsUpdate = true;
    };
    img.src = this.resolve(path);
    this.configure(tex);
    tex.colorSpace = THREE.NoColorSpace;
    return tex;
  }

  private configure(tex: THREE.Texture): void {
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.generateMipmaps = true;
    tex.anisotropy = 4;
  }
}

/** Shared registry instance used by the game. Tests may construct their own `AssetRegistry`. */
export const assets = new AssetRegistry();
export const getTexture = (id: TextureId | ImageId): THREE.Texture => assets.getTexture(id);
export const getNormalTexture = (id: TextureId | ImageId): THREE.Texture | null => assets.getNormalTexture(id);
export const releaseTexture = (id: TextureId | ImageId): void => assets.releaseTexture(id);
export const getAudioUrl = (id: AudioId): string | null => assets.getAudioUrl(id);
