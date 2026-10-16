import * as THREE from 'three';
import type { RegionBuildHook } from '../world/region';
import { DripSet } from './drips';
import { SteamPool, steamLightOf, type SteamLight } from '../world/prefabs/steam';
import type { QualityPreset } from './quality';
import type { RegionVariant } from './look';
import { skipInReflections } from './puddle';

/**
 * Atmosphere particles of a region (P2B-025): its drips (`BuiltRegion.drips`, `DripSet`) and its steam
 * (`BuiltRegion.steam`, `SteamPool`), one instanced draw each, built by a region build hook (so a connector trip's
 * background build compiles them with the region) and updated by RenderSystem every frame on the sim clock, capped by
 * the preset (`dripDrops`, `steamPuffs`). Render only: no collider, no light, nothing the light gem reads. The drip
 * sounds are played by the region runtime on the sim step from the same timing (`dripLandingsIn`).
 */
export class AtmosphereSet {
  readonly root: THREE.Object3D;
  readonly drips: DripSet | null;
  readonly steam: SteamPool | null;
  /** The region's own lights (point and spot), for the steam's light. */
  readonly lights: THREE.Light[] = [];
  private readonly unskip: Array<() => void> = [];

  constructor(root: THREE.Object3D, built: { drips?: DripSet['emitters']; steam?: SteamPool['emitters'] }, caps: { drips: number }) {
    this.root = root;
    this.drips = built.drips && built.drips.length > 0 ? new DripSet(root, built.drips, caps.drips) : null;
    this.steam = built.steam && built.steam.length > 0 ? new SteamPool(root, built.steam) : null;
    // Never in a planar reflection (the SSR never sees them: they are transparent).
    for (const m of [this.drips?.mesh, this.steam?.mesh]) if (m) this.unskip.push(skipInReflections(m));
    root.traverse((o) => {
      const l = o as THREE.Light;
      // The follow fill and rim (decay 1.625, readability lights for the rat) are never region lights.
      if (((l as THREE.PointLight).isPointLight || (l as THREE.SpotLight).isSpotLight) && (l as THREE.PointLight).decay !== 1.625) this.lights.push(l);
    });
  }

  dispose(): void {
    for (const u of this.unskip) u();
    this.drips?.dispose();
    this.steam?.dispose();
  }
}

const liveSets = new Set<AtmosphereSet>();
const byRoot = new WeakMap<THREE.Object3D, AtmosphereSet>();

/** The atmosphere set built for a region root, or null. */
export function atmosphereOf(root: THREE.Object3D): AtmosphereSet | null {
  return byRoot.get(root) ?? null;
}

/**
 * Debug (`region('visualClock', {at})`, P2B-105): a held clock for the drips and steam, so a still shows a drop at the same
 * place on every run; null runs them on the sim clock.
 */
export const atmosphereClock: { hold: number | null } = { hold: null };

/** Debug (`region('particles', {on: false})`): holds the drips, steam and lens drops off for a same page A/B. */
export const atmospherePin: { on: boolean } = { on: true };

/** What the last frame drew (the `region('particles')` probe). */
export const atmosphereInfo = { drips: 0, dripCap: 0, steamDrawn: 0, steam: 0, steamCap: 0, sets: 0, ms: 0, maxMs: 0 };

/** Builds the drips and steam of every region that authors them (RegionRuntime.addBuildHook). */
export function createAtmosphereHook(quality: () => QualityPreset): RegionBuildHook {
  return (job) => {
    const b = job.built;
    if ((b.drips?.length ?? 0) === 0 && (b.steam?.length ?? 0) === 0) return;
    // Built for High's cap (a quality switch only changes how many draw); the first frame sets the real counts.
    const set = new AtmosphereSet(b.root, { ...(b.drips ? { drips: b.drips } : {}), ...(b.steam ? { steam: b.steam } : {}) }, { drips: Math.max(quality().dripDrops, 48) });
    byRoot.set(b.root, set);
    liveSets.add(set);
    const prevDispose = b.dispose.bind(b);
    b.dispose = () => {
      liveSets.delete(set);
      byRoot.delete(b.root);
      set.dispose();
      prevDispose();
    };
  };
}

export interface AtmosphereFrame {
  time: number;
  dt: number;
  quality: QualityPreset;
  variant: RegionVariant;
  /** The no flashing setting: the steam's light follows a flickering lamp slowly. */
  calm: boolean;
  exposure: number;
  /** The lighting rig's hemisphere and key (the steam picks them up). */
  rigLights: readonly THREE.Light[];
  bufferHeight: number;
}

function inScene(o: THREE.Object3D, scene: THREE.Scene): boolean {
  let p: THREE.Object3D | null = o;
  while (p) {
    if (!p.visible) return false;
    if (p === scene) return true;
    p = p.parent;
  }
  return false;
}

const _cam = new THREE.Vector3();
const _color = new THREE.Color();
const DRIP_COLOR = new THREE.Color(0xcfe4ff);
const lightScratch: SteamLight[] = [];

/** Per frame (RenderSystem): every set in the scene draws its live drips and steam, within the preset's caps. */
export function updateAtmosphere(scene: THREE.Scene, camera: THREE.PerspectiveCamera, f: AtmosphereFrame): void {
  const t0 = performance.now();
  const t = atmosphereClock.hold ?? f.time;
  camera.getWorldPosition(_cam);
  const cam: [number, number, number] = [_cam.x, _cam.y, _cam.z];
  const px = f.bufferHeight / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
  const ex = Math.max(0.05, f.exposure);
  // A drop is a bright bead of the street's light: about the same display light in every region (over the exposure),
  // dimmer by day (it reads against a bright frame anyway).
  _color.copy(DRIP_COLOR).multiplyScalar((f.variant.time === 'day' ? 0.7 : 1.15) / ex);
  const ease = 1 - Math.exp(-Math.max(0, f.dt) / (f.calm ? 1.5 : 0.08));
  let drips = 0;
  let steamDrawn = 0;
  let steam = 0;
  let sets = 0;
  for (const set of liveSets) {
    if (set.drips) set.drips.mesh.visible = atmospherePin.on;
    if (set.steam) set.steam.mesh.visible = atmospherePin.on;
    if (!inScene(set.root, scene)) continue;
    sets++;
    if (set.drips && atmospherePin.on) {
      set.drips.update(t, f.variant.weather, f.quality.dripDrops, cam, _color, px);
      drips += set.drips.live;
    }
    if (set.steam && atmospherePin.on) {
      lightScratch.length = 0;
      for (const l of set.lights) {
        const s = steamLightOf(l);
        if (s) lightScratch.push(s);
      }
      for (const l of f.rigLights) {
        const s = steamLightOf(l);
        if (s) lightScratch.push(s);
      }
      set.steam.update(t, f.quality.steamPuffs, f.variant.time, f.variant.weather, lightScratch, ex, ease);
      steamDrawn += set.steam.drawn;
      steam += set.steam.live;
    }
  }
  const ms = performance.now() - t0;
  atmosphereInfo.drips = drips;
  atmosphereInfo.dripCap = f.quality.dripDrops;
  atmosphereInfo.steamDrawn = steamDrawn;
  atmosphereInfo.steam = steam;
  atmosphereInfo.steamCap = f.quality.steamPuffs;
  atmosphereInfo.sets = sets;
  atmosphereInfo.ms = Math.round(ms * 1000) / 1000;
  atmosphereInfo.maxMs = Math.max(atmosphereInfo.maxMs, atmosphereInfo.ms);
}

/** Every set in the scene (debug: the steam's emitters and their light). */
export function atmosphereSetsIn(scene: THREE.Scene): AtmosphereSet[] {
  return [...liveSets].filter((s) => inScene(s.root, scene));
}
