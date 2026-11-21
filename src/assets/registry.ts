import * as THREE from 'three';
import { PLACEHOLDER_HINTS, type ImageId, type MusicId, type SfxId, type TextureId, type VoiceId } from './ids.generated';
import { makePlaceholderPixels, type PlaceholderHint } from './placeholders';
import { roughnessField, type RoughnessSpec } from './roughnessField';
import { texAnisotropy } from '../render/textureQuality';

export type AudioId = SfxId | MusicId | VoiceId;

export interface ManifestImage {
  path: string;
  w?: number;
  h?: number;
  normal?: string | null;
  /** P2B-008: 'roughness' when ingest packed the roughness field into the normal map's alpha. */
  normalAlpha?: string;
  kind?: string;
}
export interface ManifestAudio {
  path: string;
  duration?: number | null;
  type?: string;
}
/** A rigged character model (P2-042): `model_human_<archetype>` written by ingest to public/assets/models/. */
export interface ManifestModel {
  path: string;
  triangles?: number;
  materials?: number;
  bones?: number;
  kind?: string;
}
/** Shape written by `harness/bin/ingest.mjs` to public/assets/manifest.json. */
export interface AssetManifest {
  images: Record<string, ManifestImage>;
  audio: Record<string, ManifestAudio>;
  /** Optional: absent in manifests older than P2-042. */
  models?: Record<string, ManifestModel>;
}

/**
 * P7-197: a ship build renames the manifest by its content (`assets/manifest-<hash>.json`) and names it in a meta tag of
 * index.html (src/web/shipPlan.ts MANIFEST_META); the verify and dev builds have no tag and keep `assets/manifest.json`.
 */
function manifestPath(): string {
  const meta = typeof document === 'undefined' ? null : document.querySelector('meta[name="nezumi-asset-manifest"]');
  const v = meta?.getAttribute('content') ?? '';
  return /^assets\/[A-Za-z0-9._-]+\.json$/.test(v) ? v : 'assets/manifest.json';
}

const PLACEHOLDER_SIZE = 128;
const FALLBACK_HINT: PlaceholderHint = { color: '#1f2533', pattern: 'noise', scale: 1 };

interface ModelEntry {
  /** The parsed glTF scene. Shared and never drawn itself: users clone it (SkeletonUtils.clone shares geometry and textures). */
  scene: THREE.Object3D;
  /** Every texture, geometry and material the scene owns; the registry disposes them on unload. */
  textures: Set<THREE.Texture>;
  geometries: Set<THREE.BufferGeometry>;
  materials: Set<THREE.Material>;
  refs: number;
}

interface TextureEntry {
  texture: THREE.Texture;
  /** The ingested normal map, when the manifest lists one. Lives and dies with the entry. */
  normal?: THREE.Texture;
  /** P2B-008: the normal map's alpha holds the roughness field. */
  packed?: boolean;
  refs: number;
}

/**
 * Asset registry. Textures and audio are looked up by id only. If the id has an ingested file in the manifest it is
 * used, otherwise a procedural placeholder is built from the request's hint. Textures are ref-counted: every
 * `getTexture` needs a matching `releaseTexture`; the GPU texture is disposed when the count reaches zero.
 */
export class AssetRegistry {
  private manifest: AssetManifest = { images: {}, audio: {}, models: {} };
  private readonly textures = new Map<string, TextureEntry>();
  private readonly models = new Map<string, ModelEntry>();
  private readonly modelLoads = new Map<string, Promise<boolean>>();
  private baseUrl = './';

  /** Loads public/assets/manifest.json. A missing or broken manifest just means "all placeholders". */
  async init(baseUrl = './'): Promise<void> {
    this.baseUrl = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
    try {
      const res = await fetch(`${this.baseUrl}${manifestPath()}`, { cache: 'no-cache' });
      if (res.ok) this.setManifest((await res.json()) as Partial<AssetManifest>);
    } catch {
      /* no manifest: placeholders only */
    }
  }

  setManifest(m: Partial<AssetManifest>): void {
    this.manifest = { images: m.images ?? {}, audio: m.audio ?? {}, models: m.models ?? {} };
  }

  // ---- rigged character models (P2-042). The manifest decides: an id that is not listed is never requested. ----

  /** True when the manifest lists a model for the id (it may not be loaded yet). */
  hasModel(id: string): boolean {
    return !!this.manifest.models?.[id];
  }

  /** Ids of the models the manifest lists. */
  modelIds(): string[] {
    return Object.keys(this.manifest.models ?? {});
  }

  /** True when the model is parsed and ready for `acquireModel`. */
  modelReady(id: string): boolean {
    return this.models.has(id);
  }

  /**
   * Loads and parses a listed model (once). Resolves false when the id is not listed or the file is broken: the caller keeps
   * the procedural version, nothing is logged as an error.
   */
  loadModel(id: string): Promise<boolean> {
    const entry = this.manifest.models?.[id];
    if (!entry) return Promise.resolve(false);
    if (this.models.has(id)) return Promise.resolve(true);
    const running = this.modelLoads.get(id);
    if (running) return running;
    const url = this.resolve(entry.path);
    const job = (async (): Promise<boolean> => {
      try {
        const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
        // A plain fetch and parse (the loader's own FileLoader shows up as an aborted request in the browser logs).
        const res = await fetch(url);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const gltf = await new GLTFLoader().parseAsync(await res.arrayBuffer(), url.slice(0, url.lastIndexOf('/') + 1));
        this.registerModelScene(id, gltf.scene);
        return true;
      } catch (e) {
        console.warn(`model ${id} could not be loaded, using the procedural version (${e instanceof Error ? e.message : String(e)})`);
        return false;
      } finally {
        this.modelLoads.delete(id);
      }
    })();
    this.modelLoads.set(id, job);
    return job;
  }

  /** Loads every model the manifest lists (boot). Failures are skipped. */
  async preloadModels(): Promise<void> {
    await Promise.all(this.modelIds().map((id) => this.loadModel(id)));
  }

  /** Takes a parsed scene into the registry (the loader calls it; tests hand in a scene they parsed themselves). */
  registerModelScene(id: string, scene: THREE.Object3D): void {
    this.unloadModel(id, true);
    const entry: ModelEntry = { scene, textures: new Set(), geometries: new Set(), materials: new Set(), refs: 0 };
    scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      entry.geometries.add(mesh.geometry);
      for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        entry.materials.add(m);
        for (const v of Object.values(m)) if (v && (v as THREE.Texture).isTexture) entry.textures.add(v as THREE.Texture);
      }
    });
    this.models.set(id, entry);
  }

  /** The shared scene of a loaded model (ref-count +1), or null. Clone it, never add it to a scene. Pair with `releaseModel`. */
  acquireModel(id: string): THREE.Object3D | null {
    const e = this.models.get(id);
    if (!e) return null;
    e.refs++;
    return e.scene;
  }

  releaseModel(id: string): void {
    const e = this.models.get(id);
    if (e && e.refs > 0) e.refs--;
  }

  modelRefCount(id: string): number {
    return this.models.get(id)?.refs ?? 0;
  }

  /** Frees a loaded model's geometry, materials and textures. Refused while someone still holds it (unless forced). */
  unloadModel(id: string, force = false): boolean {
    const e = this.models.get(id);
    if (!e) return true;
    if (e.refs > 0 && !force) return false;
    for (const g of e.geometries) g.dispose();
    for (const m of e.materials) m.dispose();
    for (const t of e.textures) t.dispose();
    this.models.delete(id);
    return true;
  }

  /** Counts for the memory probe: parsed models and the textures they own. */
  get modelStats(): { models: number; textures: number } {
    let textures = 0;
    for (const e of this.models.values()) textures += e.textures.size;
    return { models: this.models.size, textures };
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

  /**
   * P7-192: a delivered image decoded for drawing into a canvas (a region's atlas paints the art into its slot); null with no DOM,
   * no delivered file, a failed load or after `timeoutMs` (the caller keeps its procedural drawing). Never a placeholder.
   */
  loadImage(id: string, timeoutMs = 4000): Promise<HTMLImageElement | null> {
    const url = this.getImageUrl(id);
    if (!url || typeof Image === 'undefined') return Promise.resolve(null);
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    const load = img.decode().then(
      () => img,
      () => null,
    );
    return Promise.race([load, new Promise<null>((r) => setTimeout(() => r(null), timeoutMs))]);
  }

  /** URL of the ingested audio file, or null when Anmol has not delivered it yet (the AudioBus then synthesizes). */
  getAudioUrl(id: AudioId): string | null {
    const e = this.manifest.audio[id];
    return e ? this.resolve(e.path) : null;
  }

  /**
   * P7-192, check staging only (`audio('stageFiles')`): lays a fixture manifest's audio entries over the real one, so a check
   * can prove a delivered file wins over the placeholder (and a broken one falls back) without shipping a test file.
   */
  stageAudio(entries: Record<string, ManifestAudio>): void {
    this.manifest = { ...this.manifest, audio: { ...this.manifest.audio, ...entries } };
  }

  /** P6-040: every delivered audio file (id and ingest type), for the credits' music and sound sections. */
  deliveredAudio(): Array<{ id: string; type?: string }> {
    return Object.entries(this.manifest.audio).map(([id, e]) => (e.type ? { id, type: e.type } : { id }));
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
    if (file?.normal) {
      entry.normal = this.normalFromFile(id, file.normal);
      entry.packed = file.normalAlpha === 'roughness';
    }
    this.textures.set(id, entry);
    return texture;
  }

  /**
   * P6-038: a delivered image decoded at `maxWidth` px wide (its own ref-counted entry): a backdrop seen small at the end of a
   * street costs a fraction of its GPU memory. A placeholder or a run with no bitmap decoder gets the image as it is.
   */
  getScaledTexture(id: TextureId | ImageId, maxWidth: number): THREE.Texture {
    const key = `${id}@${maxWidth}`;
    const hit = this.textures.get(key);
    if (hit) {
      hit.refs++;
      return hit.texture;
    }
    const file = this.manifest.images[id];
    const texture = file ? this.fromFile(id, file, maxWidth) : this.placeholderTexture(id);
    this.textures.set(key, { texture, refs: 1 });
    return texture;
  }

  /** Pairs with `getScaledTexture`. */
  releaseScaledTexture(id: TextureId | ImageId, maxWidth: number): void {
    this.releaseTexture(`${id}@${maxWidth}` as ImageId);
  }

  /**
   * The normal map of a texture that is currently acquired. No ref-count of its own. A placeholder has none, unless a
   * roughness spec is given (P2B-008): then it gets a flat normal map carrying the roughness field of its own pattern, the
   * same field ingest packs for a delivered file.
   */
  getNormalTexture(id: TextureId | ImageId, rough?: RoughnessSpec): THREE.Texture | null {
    const e = this.textures.get(id);
    if (!e) return null;
    if (!e.normal && rough && e.texture.name.startsWith('placeholder:')) {
      e.normal = this.placeholderNormal(id, rough);
      e.packed = true;
    }
    return e.normal ?? null;
  }

  /** True when the acquired texture's normal map carries the roughness field in its alpha (P2B-008). */
  hasPackedRoughness(id: TextureId | ImageId): boolean {
    return this.textures.get(id)?.packed === true;
  }

  /** Ref-count -1; disposes at zero. Releasing an unknown id is a no-op. */
  releaseTexture(id: TextureId | ImageId): void {
    const e = this.textures.get(id);
    if (!e) return;
    e.refs--;
    if (e.refs <= 0) {
      e.texture.dispose();
      e.normal?.dispose();
      closeBitmap(e.texture);
      if (e.normal) closeBitmap(e.normal);
      this.textures.delete(id);
    }
  }

  /** True when the registry hands out and will dispose this texture (regions must not dispose it themselves). */
  owns(tex: THREE.Texture): boolean {
    for (const e of this.textures.values()) if (e.texture === tex || e.normal === tex) return true;
    for (const m of this.models.values()) if (m.textures.has(tex)) return true;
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

  /** P5-045: texture files still being fetched and decoded (region_leak settles on 0 before it counts GPU textures). */
  get filesLoading(): number {
    return this.loading;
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
    for (const id of [...this.models.keys()]) this.unloadModel(id, true);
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

  /** P2B-008: flat normal (128, 128, 255) with the placeholder pattern's roughness field in alpha. */
  private placeholderNormal(id: string, rough: RoughnessSpec): THREE.DataTexture {
    const px = this.placeholderPixels(id);
    const field = roughnessField(px, PLACEHOLDER_SIZE, PLACEHOLDER_SIZE, rough, true);
    const data = new Uint8Array(PLACEHOLDER_SIZE * PLACEHOLDER_SIZE * 4);
    for (let i = 0; i < field.length; i++) {
      data[i * 4] = 128;
      data[i * 4 + 1] = 128;
      data[i * 4 + 2] = 255;
      data[i * 4 + 3] = field[i] as number;
    }
    const tex = new THREE.DataTexture(data, PLACEHOLDER_SIZE, PLACEHOLDER_SIZE, THREE.RGBAFormat);
    this.configure(tex);
    tex.colorSpace = THREE.NoColorSpace;
    tex.name = `placeholder:${id}:normal`;
    tex.needsUpdate = true;
    return tex;
  }

  private fromFile(id: string, file: ManifestImage, maxWidth?: number): THREE.Texture {
    const tex = new THREE.Texture();
    tex.name = id;
    this.configure(tex);
    this.track(loadPixels(tex, this.resolve(file.path), () => {
      // Expected when a manifest entry points at a missing file: show the placeholder pixels instead, silently.
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = PLACEHOLDER_SIZE;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.putImageData(new ImageData(this.placeholderPixels(id) as ImageDataArray, PLACEHOLDER_SIZE, PLACEHOLDER_SIZE), 0, 0);
      tex.image = canvas;
      tex.flipY = true;
      tex.needsUpdate = true;
    }, maxWidth !== undefined && (file.w ?? Infinity) > maxWidth ? maxWidth : undefined));
    return tex;
  }

  private normalFromFile(id: string, path: string): THREE.Texture {
    const tex = new THREE.Texture();
    tex.name = `${id}:normal`;
    this.configure(tex);
    tex.colorSpace = THREE.NoColorSpace;
    this.track(loadPixels(tex, this.resolve(path), () => undefined));
    return tex;
  }

  /** P7-098: texture files still loading (fetched and decoded off the main thread). */
  private loading = 0;
  private loadWaiters: Array<() => void> = [];

  private track(done: Promise<void>): void {
    this.loading++;
    void done.finally(() => {
      this.loading--;
      if (this.loading === 0) for (const w of this.loadWaiters.splice(0)) w();
    });
  }

  /**
   * P7-098: resolves once every texture file asked for so far has its pixels (or failed), or after `maxMs`. A region load
   * waits for it before the region is drawn, so its surfaces never show for a few frames without their textures.
   */
  whenLoaded(maxMs = 3000): Promise<void> {
    if (this.loading === 0) return Promise.resolve();
    return new Promise((resolve) => {
      const t = setTimeout(resolve, maxMs);
      this.loadWaiters.push(() => {
        clearTimeout(t);
        resolve();
      });
    });
  }

  private configure(tex: THREE.Texture): void {
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.generateMipmaps = true;
    tex.anisotropy = texAnisotropy();
  }

  /**
   * P7-253: gives every live texture the current preset's anisotropy (a preset change). A changed one uploads again on its
   * next use (three sets sampler parameters only at upload), so this runs only on a settings change, never per frame.
   */
  refreshAnisotropy(): number {
    const a = texAnisotropy();
    let n = 0;
    for (const e of this.textures.values())
      for (const t of [e.texture, e.normal]) {
        if (!t || t.anisotropy === a) continue;
        t.anisotropy = a;
        if (t.image) t.needsUpdate = true;
        n++;
      }
    return n;
  }
}

/**
 * P7-098: a texture file decoded off the main thread into an ImageBitmap, already flipped (three leaves pixel store flags
 * alone for a bitmap). An HTMLImageElement upload with three's flags (flip Y, no colour space conversion) decoded the file
 * again on the main thread: 25 ms for a 1024 px colour map and 44 ms for its normal map, the long frames of a connector
 * trip's background compile. Same pixels, checked texel by texel. Falls back to an Image where there is no
 * createImageBitmap or fetch. `onError` runs when the file cannot be read.
 */
function loadPixels(tex: THREE.Texture, url: string, onError: () => void, resizeWidth?: number): Promise<void> {
  const done = (image: ImageBitmap | HTMLImageElement, flipY: boolean): void => {
    tex.image = image;
    tex.flipY = flipY;
    tex.needsUpdate = true;
  };
  if (typeof createImageBitmap === 'function' && typeof fetch === 'function') {
    return fetch(url)
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(String(r.status)))))
      .then((b) => createImageBitmap(b, { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none', ...(resizeWidth !== undefined ? { resizeWidth, resizeQuality: 'high' as const } : {}) }))
      .then((bmp) => done(bmp, false))
      .catch(() => onError());
  }
  if (typeof Image !== 'function') return Promise.resolve();
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      done(img, true);
      resolve();
    };
    img.onerror = () => {
      onError();
      resolve();
    };
    img.src = url;
  });
}

/** Frees a released texture's decoded bitmap (a bitmap is not garbage until closed). */
function closeBitmap(tex: THREE.Texture): void {
  const img = tex.image as unknown;
  if (typeof ImageBitmap !== 'undefined' && img instanceof ImageBitmap) img.close();
}

/** Shared registry instance used by the game. Tests may construct their own `AssetRegistry`. */
export const assets = new AssetRegistry();
export const getTexture = (id: TextureId | ImageId): THREE.Texture => assets.getTexture(id);
export const getNormalTexture = (id: TextureId | ImageId, rough?: RoughnessSpec): THREE.Texture | null => assets.getNormalTexture(id, rough);
export const hasPackedRoughness = (id: TextureId | ImageId): boolean => assets.hasPackedRoughness(id);
export const releaseTexture = (id: TextureId | ImageId): void => assets.releaseTexture(id);
export const getAudioUrl = (id: AudioId): string | null => assets.getAudioUrl(id);
