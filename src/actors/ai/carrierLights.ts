import * as THREE from 'three';
import type { LightSource } from '../../systems/light';

/**
 * Carrier lights (P2-020): the spot lights flashlights and bicycle headlights borrow. A light added to or hidden in a live
 * scene recompiles every shader (knowledge.md "Rendering and lights"), so a region that expects carried lights builds them
 * up front, under its root and at intensity 0 (`addCarrierLights`), where the load's warm up (and a connector's
 * background precompile) sees them; a guard takes one when he spawns and gives it back when he goes. Only the
 * intensity, colour, cone and position of a carrier light ever change. A guard spawned with none left gets a new light
 * (it costs one recompile, at a load it is free).
 *
 * The STYLE_BIBLE limit stays: one spot light per carrier, no shadow.
 *
 * P2B-003: the pooled lights are built hidden. Two spot lights at intensity 0 still cost every lit pixel their whole
 * evaluation (4.3 ms of GPU in the arcade at DPR 2 on Medium, measured), so they are shown only for a load whose mission
 * brings a carried light (`showCarrierLights` before the warm up or the trip's compile; `RegionRuntime.setCarrierForecast`).
 * A guard that takes one from a hidden pool shows the whole pool (one recompile, debug spawns only).
 */
export const CARRIER_TAG = 'carrierLight';

/**
 * Builds `n` carrier lights under a region's root (intensity 0, no shadow, ignored by `collectRegionLights`), hidden
 * unless `shown` (a lab that builds them only when it uses them).
 */
export function addCarrierLights(root: THREE.Object3D, n: number, opts: { shown?: boolean } = {}): THREE.SpotLight[] {
  const out: THREE.SpotLight[] = [];
  for (let i = 0; i < n; i++) {
    const l = makeCarrierLight(`carrier_${i}`);
    l.visible = opts.shown === true;
    root.add(l, l.target);
    out.push(l);
  }
  return out;
}

/** Shows a region's pooled carrier lights (before the load's warm up compiles the scene). Returns how many it showed. */
export function showCarrierLights(root: THREE.Object3D): number {
  let n = 0;
  for (const l of findCarrierLights(root)) {
    if (l.visible) continue;
    l.visible = true;
    n++;
  }
  return n;
}

function makeCarrierLight(name: string): THREE.SpotLight {
  const l = new THREE.SpotLight(0xffffff, 0, 6, 0.4, 0.5, 1);
  l.name = name;
  l.castShadow = false;
  l.userData['noLight'] = true;
  l.userData[CARRIER_TAG] = true;
  l.target.name = `${name}_target`;
  return l;
}

/** The carrier lights a built region made (`addCarrierLights`). */
export function findCarrierLights(root: THREE.Object3D): THREE.SpotLight[] {
  const out: THREE.SpotLight[] = [];
  root.traverse((o) => {
    if ((o as THREE.SpotLight).isSpotLight && o.userData[CARRIER_TAG] === true) out.push(o as THREE.SpotLight);
  });
  return out;
}

/** What a guard needs to carry a light: a spot light to drive and a way to register its stealth source. */
export interface CarrierHost {
  take(): THREE.SpotLight;
  give(light: THREE.SpotLight): void;
  /** Registers a live light source with the region's stealth light sampler; returns the remover. */
  register(src: LightSource): () => void;
}

/** The pool of one region (owned by `GuardSystem`). */
export class CarrierLights implements CarrierHost {
  private readonly free: THREE.SpotLight[];
  private readonly made: THREE.SpotLight[] = [];
  private n = 0;

  constructor(
    private readonly scene: THREE.Object3D,
    private readonly pooled: readonly THREE.SpotLight[],
    private readonly registerFn: ((src: LightSource) => () => void) | null,
  ) {
    this.free = [...pooled];
  }

  take(): THREE.SpotLight {
    const l = this.free.pop();
    if (l) {
      // P2B-003: a hidden pool (no carried light was forecast for this load) is shown whole: one light count change.
      if (!l.visible) for (const p of this.pooled) p.visible = true;
      return l;
    }
    // None left: a new one (a recompile if the scene is already drawn). Regions with carried lights pool enough.
    const m = makeCarrierLight(`carrier_extra_${this.n++}`);
    this.scene.add(m, m.target);
    this.made.push(m);
    return m;
  }

  /**
   * P6-011: makes sure `n` lights are free, making the missing ones now, all at once, in the scene (outside the region root,
   * so the bake's layout hash never sees them): the raid's torches cost one light count change, not one per man. Returns
   * how many it made.
   */
  reserve(n: number): number {
    let made = 0;
    while (this.free.length < n) {
      const m = makeCarrierLight(`carrier_extra_${this.n++}`);
      m.visible = true;
      this.scene.add(m, m.target);
      this.made.push(m);
      this.free.unshift(m);
      made++;
    }
    return made;
  }

  give(light: THREE.SpotLight): void {
    light.intensity = 0;
    if (!this.free.includes(light)) this.free.push(light);
  }

  register(src: LightSource): () => void {
    return this.registerFn ? this.registerFn(src) : () => undefined;
  }

  /** Lights left in the pool, and lights made beyond it. */
  stats(): { free: number; extra: number } {
    return { free: this.free.length, extra: this.made.length };
  }

  /** Frees the lights this pool made (the pooled ones belong to the region's root and go with it). */
  dispose(): void {
    for (const l of this.made) {
      l.removeFromParent();
      l.target.removeFromParent();
      l.dispose();
    }
    this.made.length = 0;
    this.free.length = 0;
  }
}
