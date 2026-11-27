import * as THREE from 'three';
import { assets } from '../assets/registry';
import { isSharedTexture } from '../render/sharedTextures';
import { REGION_DEFS, type RegionDef } from '../data/regions';
import type { RegionVariant } from '../render/look';
import type { BuildContext, BuiltRegion, RegionLink, RegionModule } from './region';


/**
 * P7-114 / P7-108: the work a sliced build does before it gives a frame back (ms; 0: every stage its own frame, a background
 * build's pace), or a function read at every slice (P7-108: a retry's build ahead is light while the fade is still light).
 */
export type SliceBudget = number | (() => number);
/** The slice budget now. */
export const sliceBudgetNow = (b: SliceBudget): number => (typeof b === 'function' ? b() : b);

export type RegionLoaders = Record<string, () => Promise<RegionModule>>;

/** A spawn or arrival point: world position plus facing. */
export interface RegionPose {
  pos: THREE.Vector3;
  yaw: number;
}

const FALLBACK: Record<string, string[]> = {
  // Preferred substitutes when a region does not offer the asked look (order matters, first one it has wins).
  heavy_rain: ['storm', 'rain', 'clear'],
  storm: ['heavy_rain', 'rain', 'clear'],
  rain: ['heavy_rain', 'clear'],
  fog: ['clear', 'rain'],
  dusk: ['night', 'day'],
  dawn: ['day', 'night'],
};

const pick = (wanted: string, allowed: string[]): string => {
  if (allowed.length === 0 || allowed.includes(wanted)) return wanted;
  return (FALLBACK[wanted] ?? []).find((v) => allowed.includes(v)) ?? allowed[0] ?? wanted;
};

/**
 * Clamps a variant to the looks a region supports (regions.json times, weathers, eras). Regions without a
 * definition (test regions) take any variant.
 */
export function resolveVariant(def: Pick<RegionDef, 'times' | 'weathers' | 'eras'> | undefined, v: RegionVariant): RegionVariant {
  if (!def) return v;
  return {
    time: pick(v.time, def.times) as RegionVariant['time'],
    weather: pick(v.weather, def.weathers) as RegionVariant['weather'],
    era: pick(v.era, def.eras) as RegionVariant['era'],
  };
}

/** Anchor names a region's design entry lists but the built region does not define. Empty means the contract is met. */
export function missingAnchors(def: Pick<RegionDef, 'anchors'>, built: Pick<BuiltRegion, 'anchors'>): string[] {
  return def.anchors.filter((a) => !(a in built.anchors));
}

export function anchorPose(a: BuiltRegion['anchors'][string]): RegionPose {
  return 'pos' in a ? { pos: a.pos.clone(), yaw: a.yaw } : { pos: a.clone(), yaw: 0 };
}

/**
 * Releases everything a built region owns on the GPU: its own `dispose()` first (textures acquired from the registry
 * are released there, ref-counted), then a sweep over the scene graph so a geometry, material, render target, shadow
 * map or canvas texture a region forgot cannot leak. Registry owned textures are skipped (the registry disposes them
 * when the last region releases them), and so are shared ones (`markSharedTexture`: the PMREM environments, the label and
 * prize atlases). Safe to call twice.
 */
export function disposeRegion(built: BuiltRegion): void {
  try {
    built.dispose();
  } finally {
    // P2B-026: the light sweeps leave the planar reflections' skip list (their cards go with the root below).
    built.lightMotion?.dispose();
    built.wind?.dispose();
    deepDispose(built.root);
    built.root.removeFromParent();
  }
}

/**
 * P7-448: `disposeRegion` spread over frames, for a region a trip left behind (a phone at 4x spent one long frame on a
 * whole region's dispose sweep, every geometry, material and texture freed on the GL in a row). The same work in the same
 * order: the region's own `dispose()`, its light sweeps and wind, then the scene graph's geometries, its materials and
 * their textures. `step(budgetMs)` does about that much and says whether it is done; `finish()` does the rest at once (a
 * load that comes before the slices end). Registry and shared textures are skipped as in `deepDispose`.
 */
const STAGES = ['own', 'objects', 'materials', 'textures'];

export class RegionDisposal {
  private stage = 0;
  private objs: THREE.Object3D[] = [];
  private mats: THREE.Material[] = [];
  private texs: THREE.Texture[] = [];
  private readonly matSet = new Set<THREE.Material>();
  private readonly texSet = new Set<THREE.Texture>();
  private i = 0;
  private error: unknown = null;
  /** Steps taken, the longest one (ms) and the total (ms), for the trip record. */
  readonly stats = { steps: 0, longest: 0, ms: 0, longestAt: '' };

  constructor(readonly built: BuiltRegion) {}

  get done(): boolean {
    return this.stage >= 4;
  }

  step(budgetMs: number): boolean {
    const t0 = performance.now();
    const over = (): boolean => performance.now() - t0 > budgetMs;
    const stage0 = `${STAGES[this.stage] ?? 'done'}${this.stage === 0 ? `:${this.i}` : ''}`;
    while (!this.done) {
      if (this.stage === 0) {
        // The region's own dispose, its light sweeps and wind, then the walk: each its own piece (a step may end between).
        if (this.i === 0) {
          try {
            this.built.dispose();
          } catch (e) {
            this.error = e;
          }
        } else if (this.i === 1) {
          this.built.lightMotion?.dispose();
          this.built.wind?.dispose();
        } else {
          this.built.root.traverse((o) => void this.objs.push(o));
          this.stage = 1;
          this.i = -1;
        }
        this.i++;
      } else if (this.stage === 1) {
        const o = this.objs[this.i++];
        if (!o) {
          this.objs = [];
          this.mats = [...this.matSet];
          this.matSet.clear();
          this.stage = 2;
          this.i = 0;
          continue;
        }
        disposeObject(o, this.matSet);
      } else if (this.stage === 2) {
        const mat = this.mats[this.i++];
        if (!mat) {
          this.mats = [];
          this.texs = [...this.texSet];
          this.texSet.clear();
          this.stage = 3;
          this.i = 0;
          continue;
        }
        disposeMaterial(mat, this.texSet);
      } else {
        const t = this.texs[this.i++];
        if (!t) {
          this.texs = [];
          this.built.root.removeFromParent();
          this.stage = 4;
          break;
        }
        if (!assets.owns(t) && !isSharedTexture(t)) t.dispose();
      }
      if (over()) break;
    }
    const ms = performance.now() - t0;
    this.stats.steps++;
    this.stats.ms += ms;
    if (ms > this.stats.longest) {
      this.stats.longest = ms;
      this.stats.longestAt = stage0;
    }
    if (this.done && this.error) {
      const e = this.error;
      this.error = null;
      throw e;
    }
    return this.done;
  }

  finish(): void {
    this.step(Infinity);
  }
}

function disposeObject(o: THREE.Object3D, materials: Set<THREE.Material>): void {
  const m = o as THREE.Mesh;
  if (m.geometry) m.geometry.dispose();
  const mat = m.material as THREE.Material | THREE.Material[] | undefined;
  if (mat) for (const x of Array.isArray(mat) ? mat : [mat]) materials.add(x);
  const shadow = (o as THREE.Light & { shadow?: THREE.LightShadow }).shadow;
  if ((o as THREE.Light).isLight && shadow?.map) shadow.map.dispose();
  // Objects that own GPU state expose dispose() themselves (pmndrs/three Reflector: its render target).
  // (InstancedMesh, lights and Reflector all do.)
  const own = o as unknown as { dispose?: () => void };
  if (typeof own.dispose === 'function') own.dispose();
}

function disposeMaterial(mat: THREE.Material, textures: Set<THREE.Texture>): void {
  for (const v of Object.values(mat as unknown as Record<string, unknown>)) {
    if (v && (v as THREE.Texture).isTexture) textures.add(v as THREE.Texture);
  }
  // P7-145: the bake atlas lives in the bake's shared uniforms, not on a material property.
  const bakeTex = (mat.userData['bakeUniforms'] as { bakeTex?: { value?: THREE.Texture | null } } | undefined)?.bakeTex?.value;
  if (bakeTex?.isTexture) textures.add(bakeTex);
  mat.dispose();
}

export function deepDispose(root: THREE.Object3D): void {
  const textures = new Set<THREE.Texture>();
  const materials = new Set<THREE.Material>();
  root.traverse((o) => disposeObject(o, materials));
  for (const mat of materials) disposeMaterial(mat, textures);
  // P3-044: registry textures (ref counted) and shared ones (the PMREM environments, the label and prize atlases: their
  // owner frees them) are never disposed here; another region may still draw them.
  for (const t of textures) if (!assets.owns(t) && !isSharedTexture(t)) t.dispose();
}

/** P7-008: the longest a plain load waits for its bodies' workers (a body meshed on the main thread is 0.2 to 0.5 s). */
const SHAPES_CAP_MS = 1500;
const capShapes = (p: Promise<unknown>): Promise<void> => Promise.race([p.then(() => undefined, () => undefined), new Promise<void>((r) => setTimeout(r, SHAPES_CAP_MS))]);
/** The next animation frame (a timer where there is none: tests). */
const nextFrame = (): Promise<void> =>
  new Promise((resolve) => {
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => resolve());
    else setTimeout(resolve, 0);
  });

interface Resident {
  built: BuiltRegion;
  variantKey: string;
}

/**
 * Region streaming. Keeps the current region plus any preloaded ones, loads each through a dynamic import, and
 * disposes every region the mission does not need (`setNeeded`). `prepare` builds without switching, so the runtime can
 * tear down the old region's physics before the swap (`commit`).
 */
export class RegionManager {
  private current: Resident | null = null;
  private readonly preloaded = new Map<string, Resident>();
  private readonly pending = new Map<string, Promise<Resident>>();
  private needed = new Set<string>();
  /** Debug (P7-098): told when a region's module is imported and when its build finished (the trip's wall clock marks). */
  onStage: ((id: string, stage: 'imported' | 'built') => void) | null = null;

  constructor(
    private readonly loaders: RegionLoaders,
    private readonly ctx: () => BuildContext,
    private readonly defs: Record<string, RegionDef> = REGION_DEFS,
  ) {}

  get currentId(): string | undefined {
    return this.current?.built.id;
  }

  get currentRegion(): BuiltRegion | null {
    return this.current?.built ?? null;
  }

  /** Ids of every region held in memory: the current one plus preloaded ones. */
  resident(): string[] {
    return [...(this.current ? [this.current.built.id] : []), ...this.preloaded.keys()];
  }

  has(id: string): boolean {
    return id in this.loaders;
  }

  def(id: string): RegionDef | undefined {
    return this.defs[id];
  }

  /** P7-397: `id` is the current region, built with the look `variant` resolves to (a load of it would build the same). */
  isCurrent(id: string, variant: RegionVariant): boolean {
    return this.current?.built.id === id && this.current.variantKey === JSON.stringify(this.variantFor(id, variant));
  }

  /** The variant a region will actually be built with (clamped to what regions.json says it supports). */
  variantFor(id: string, v: RegionVariant): RegionVariant {
    return resolveVariant(this.defs[id], v);
  }

  /**
   * P7-270 debug: the longest stretches a background build ran between two slices (ms and the call site that ended them),
   * so a hitch mid shot names its stage (`region('cutAhead').sliceGaps`).
   */
  sliceGaps: Array<{ ms: number; at: string; id?: string; w?: number }> = [];
  /**
   * P7-313 debug: the last background builds (wall clock: start, imported, built), each with its longest stretches between
   * slices, the stretch before the first slice and the tail after the last one included (`region('buildLog')`), so a
   * hitch in a trip can be matched to the stage that ran in it even when the build began before the trip.
   */
  buildLog: Array<{ id: string; start: number; imported: number | null; built: number | null; gaps: Array<{ ms: number; at: string; w: number }> }> = [];

  /** P7-399: slices run by background builds so far (a progress beat: `RegionRuntime.workBeat`). */
  beats = 0;

  /**
   * The yield a background build takes between its stages: the next frame. P7-114: with `budgetMs` (a build under the
   * loading screen) it gives the frame back only once that much work ran since the last one, so the screen repaints a few
   * times a second (no long task) while the build loses few frames to it.
   */
  private timedSlice(id: string, budgetMs: SliceBudget = 0): () => Promise<void> {
    let resumed = performance.now();
    this.sliceGaps = [];
    const rec = this.buildLog.find((b) => b.id === id && b.built === null) ?? null;
    return async () => {
      const ms = performance.now() - resumed;
      const budget = sliceBudgetNow(budgetMs);
      if (budget > 0 && ms < budget) return;
      this.beats++;
      if (ms > Math.max(12, budget * 2)) {
        const at = (new Error().stack ?? '').split('\n').slice(2, 4).map((l) => l.trim().replace(/^at /, '').replace(/\(.*\/(src\/[^)]*)\)/, '$1').replace(/https?:\/\/[^ ]*\/assets\//, '')).join(' < ');
        this.sliceGaps.push({ ms: Math.round(ms), at, id, w: Math.round(resumed) });
        if (this.sliceGaps.length > 40) this.sliceGaps.sort((x, y) => y.ms - x.ms).splice(20);
        if (rec) {
          rec.gaps.push({ ms: Math.round(ms), at, w: Math.round(resumed) });
          if (rec.gaps.length > 24) rec.gaps.sort((x, y) => y.ms - x.ms).splice(12);
        }
      }
      await nextFrame();
      resumed = performance.now();
    };
  }

  private async build(id: string, variant: RegionVariant, onProgress?: (fraction: number, stage: string) => Promise<void> | void, background = false, budgetMs: SliceBudget = 0): Promise<Resident> {
    const loader = this.loaders[id];
    if (!loader) throw new Error(`unknown region: ${id}`);
    const v = this.variantFor(id, variant);
    // P7-114: a build under the loading screen (`budgetMs`) is sliced like a background one, in bigger slices.
    const sliced = background || sliceBudgetNow(budgetMs) > 0;
    const log = sliced ? { id, start: Math.round(performance.now()), imported: null as number | null, built: null as number | null, gaps: [] } : null;
    if (log) {
      this.buildLog.push(log);
      if (this.buildLog.length > 8) this.buildLog.shift();
    }
    const mod = await loader();
    this.onStage?.(id, 'imported');
    if (log) log.imported = Math.round(performance.now());
    // P7-258: in the background, the bodies the build makes are meshed in workers first (off the main thread).
    if (background && mod.shapesAhead) await mod.shapesAhead(v).catch(() => undefined);
    // P7-008: a plain load too: the workers mesh the bodies side by side (the den's pups were 0.6 s in a row on the main
    // thread); bodies started ahead (`shapesAhead` below, on the title) are only waited for. A cap, so a slow worker never
    // holds a load (the build then meshes what is missing itself).
    else if (mod.shapesAhead) await capShapes(mod.shapesAhead(v));
    await onProgress?.(0.25, 'build');
    const ctx = this.ctx();
    const slice = sliced ? this.timedSlice(id, budgetMs) : null;
    // P7-313: a background build starts on a frame of its own (the import's or the workers' task may end a frame late).
    if (slice) await slice();
    // P7-442: under a loading screen, the procedural prop texture pixels are made now (once a page), not in a later trip's
    // background build.
    if (slice && !background && typeof document !== 'undefined') await (await import('./prefabs/overlayTex')).warmPropPixels(slice);
    const built = await mod.build(slice ? { ...ctx, slice } : ctx, v);
    // P7-313: the stretch after a build's last slice (its tail: signs, the static merge, the returned record) ends there,
    // so the prewarm's first stage that follows starts on a new frame.
    if (slice) await slice();
    this.onStage?.(id, 'built');
    if (log) log.built = Math.round(performance.now());
    return { built, variantKey: JSON.stringify(v) };
  }

  /** P7-008: meshes the bodies a region's build makes (its `shapesAhead`) in workers now, without building it (the title). */
  async shapesAhead(id: string, variant: RegionVariant): Promise<unknown> {
    const loader = this.loaders[id];
    if (!loader) return undefined;
    const mod = await loader();
    return mod.shapesAhead?.(this.variantFor(id, variant)).catch(() => undefined);
  }

  /** Builds (or takes the preloaded copy of) a region without making it current. Pair with `commit`. `onProgress` hears the build stages. */
  async prepare(id: string, variant: RegionVariant, onProgress?: (fraction: number, stage: string) => Promise<void> | void, budgetMs = 0): Promise<BuiltRegion> {
    const key = JSON.stringify(this.variantFor(id, variant));
    const pre = this.preloaded.get(id);
    if (pre) {
      this.preloaded.delete(id);
      if (pre.variantKey === key) return pre.built;
      disposeRegion(pre.built); // built for another look
    }
    const inflight = this.pending.get(id);
    if (inflight) {
      const r = await inflight;
      this.preloaded.delete(id);
      if (r.variantKey === key) return r.built;
      disposeRegion(r.built);
    }
    return (await this.build(id, variant, onProgress, false, budgetMs)).built;
  }

  /**
   * Makes a prepared region current; disposes the previous one and any preloaded region nothing needs. P7-098: with
   * `keepOld` the previous region is handed back instead of disposed (the caller disposes it after the swap frame).
   */
  commit(built: BuiltRegion, variant: RegionVariant, keepOld = false): BuiltRegion | null {
    const prev = this.current;
    this.current = { built, variantKey: JSON.stringify(this.variantFor(built.id, variant)) };
    this.sweep();
    if (!prev || prev.built === built) return null;
    if (keepOld) return prev.built;
    disposeRegion(prev.built);
    return null;
  }

  async load(id: string, variant: RegionVariant): Promise<BuiltRegion> {
    const built = await this.prepare(id, variant);
    this.commit(built, variant);
    return built;
  }

  /**
   * Builds a region in the background so the walk through a link has no hitch. Resolves when it is resident. P7-114:
   * `budgetMs` (a load under the loading screen) gives a frame back only after that much work, not after every stage.
   * `again`: the current region in another look (a reload under the loading screen builds its new copy here first).
   */
  async preload(id: string, variant: RegionVariant, o: { budgetMs?: SliceBudget; again?: boolean } = {}): Promise<void> {
    const onScreen = (): boolean => this.current?.built.id === id && !o.again;
    if (onScreen() || this.preloaded.has(id)) return;
    let p = this.pending.get(id);
    if (!p) {
      p = this.build(id, variant, undefined, true, o.budgetMs ?? 0);
      this.pending.set(id, p);
    }
    const r = await p;
    if (this.pending.get(id) !== p) return;
    this.pending.delete(id);
    if (onScreen() || this.preloaded.has(id)) disposeRegion(r.built);
    else this.preloaded.set(id, r);
  }

  /** P7-114: whether the region built in the background for `id` has the look `variant` resolves to (a load would keep it). */
  preloadedAs(id: string, variant: RegionVariant): boolean {
    return this.preloaded.get(id)?.variantKey === JSON.stringify(this.variantFor(id, variant));
  }

  /** A region built in the background and not current yet (P2-076: its shaders are compiled before the swap), or null. */
  preloadedRegion(id: string): BuiltRegion | null {
    return this.preloaded.get(id)?.built ?? null;
  }

  /** True while a background build of `id` runs (`preload` not resolved yet). */
  building(id: string): boolean {
    return this.pending.has(id);
  }

  /**
   * P7-258: disposes the preloaded copy of `id` unless the mission needs it (a cutscene's look ahead that was not used:
   * the cutscene ended or was skipped first). True when one was disposed.
   */
  drop(id: string): boolean {
    const r = this.preloaded.get(id);
    if (!r || this.needed.has(id)) return false;
    this.preloaded.delete(id);
    disposeRegion(r.built);
    return true;
  }

  /** The ids the mission still needs (the next region of its objective graph). Everything else resident is disposed. */
  setNeeded(ids: Iterable<string>): void {
    this.needed = new Set(ids);
    this.sweep();
  }

  private sweep(): void {
    for (const [id, r] of this.preloaded) {
      if (this.needed.has(id)) continue;
      this.preloaded.delete(id);
      disposeRegion(r.built);
    }
  }

  /** Disposes everything (shutdown, tests). */
  disposeAll(): void {
    if (this.current) disposeRegion(this.current.built);
    this.current = null;
    for (const r of this.preloaded.values()) disposeRegion(r.built);
    this.preloaded.clear();
  }

  /** Links of a region: the built region's own plus regions.json ones (built entries win on the same `via`+`to`). */
  links(id?: string): RegionLink[] {
    const rid = id ?? this.currentId;
    if (!rid) return [];
    const built = this.current && this.current.built.id === rid ? this.current.built : this.preloaded.get(rid)?.built;
    const all = [...(built?.links ?? []), ...(this.defs[rid]?.links ?? [])];
    const seen = new Set<string>();
    return all.filter((l) => {
      const k = `${l.via}>${l.to}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }

  /** The link taken from the anchor `via` of the current region (the one to `to` when given), or undefined. */
  linkVia(via: string, to?: string): RegionLink | undefined {
    return this.links().find((l) => l.via === via && (to === undefined || l.to === to));
  }

  /**
   * Where the player arrives in `to` when coming from `from`: the anchor of the target's link back to `from`, else
   * `start`, else the first anchor named like `spawn*`. A region's `arriveAt` (P7-423) moves a link's arrival to another anchor.
   */
  arrivalAnchor(to: BuiltRegion, from: string): string | undefined {
    const back = [...(to.links ?? []), ...(this.defs[to.id]?.links ?? [])].find((l) => l.to === from && l.via in to.anchors);
    if (back) {
      const at = to.arriveAt?.[back.via];
      return at !== undefined && at in to.anchors ? at : back.via;
    }
    if ('start' in to.anchors) return 'start';
    return Object.keys(to.anchors).find((k) => k.startsWith('spawn'));
  }

  /** Anchor of the current region (or of `regionId` when it is resident), as a position and yaw. */
  anchor(name: string, regionId?: string): RegionPose | undefined {
    const rid = regionId ?? this.currentId;
    const built = this.current && this.current.built.id === rid ? this.current.built : rid ? this.preloaded.get(rid)?.built : undefined;
    const a = built?.anchors[name];
    return a ? anchorPose(a) : undefined;
  }
}
