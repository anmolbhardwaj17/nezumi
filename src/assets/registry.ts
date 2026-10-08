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
      const res = await fetch(`${this.baseUrl}assets/manifest.json`, { cache: 'no-cache' });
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
