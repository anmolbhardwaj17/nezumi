import * as THREE from 'three';
import { roughUniforms, setPackedWet } from './roughness';
import { useSsrMarker } from './ssrMarker';

/** How a surface changes when wet: smoother, darker, more reflective. */
export interface WetSpec {
  dryRoughness: number;
  wetRoughness: number;
  /** Albedo multiplier when fully wet (0.55 = 45% darker). */
  darken: number;
  /** envMapIntensity multiplier when fully wet. */
  envBoost: number;
  /**
   * P2B-008, surfaces with a packed roughness field only: the share of the surface that turns to mirror patches when wet
   * (default 0.5). The rest keeps its dry roughness; the mirror roughness keeps the mean at `wetRoughness`.
   */
  cover?: number;
}

export const WET_DEFAULT: WetSpec = { dryRoughness: 0.9, wetRoughness: 0.28, darken: 0.6, envBoost: 2.4 };

export interface WetState {
  roughness: number;
  colorMul: number;
  envMapIntensity: number;
}

/** Pure: surface parameters at a given wetness 0..1. */
export function wetState(spec: WetSpec, wetness: number): WetState {
  const w = Math.min(1, Math.max(0, wetness));
  return {
    roughness: spec.dryRoughness + (spec.wetRoughness - spec.dryRoughness) * w,
    colorMul: 1 + (spec.darken - 1) * w,
    envMapIntensity: 1 + (spec.envBoost - 1) * w,
  };
}

interface WetData {
  spec: WetSpec;
  baseColor: THREE.Color;
}
const WET_KEY = 'wet';

/** Marks a standard material as wet-capable. `setWetness` then drives it. */
export function makeWettable<M extends THREE.MeshStandardMaterial>(mat: M, spec: Partial<WetSpec> = {}): M {
  const full: WetSpec = { ...WET_DEFAULT, dryRoughness: mat.roughness, ...spec };
  const data: WetData = { spec: full, baseColor: mat.color.clone() };
  mat.userData[WET_KEY] = data;
  return mat;
}

/** Environment map and its intensity scale (time of day) for reflections on wettable and metallic materials. */
export interface EnvSetting {
  map: THREE.Texture | null;
  scale: number;
}

export function applyWetness(mat: THREE.Material, wetness: number, env?: EnvSetting): void {
  if (!(mat instanceof THREE.MeshStandardMaterial)) return;
  const data = mat.userData[WET_KEY] as WetData | undefined;
  if (data) {
    // P2B-009: wet opaque surfaces write their mirror share for the High SSR (a uniform, 0 off High: no program variant).
    if (!mat.transparent) useSsrMarker(mat);
    const s = wetState(data.spec, wetness);
    if (roughUniforms(mat)) {
      // P2B-008: the packed field keeps its dry roughness; the world space mask lowers it in patches (roughness.ts).
      mat.roughness = data.spec.dryRoughness;
      setPackedWet(mat, wetness, data.spec.dryRoughness, data.spec.wetRoughness, data.spec.cover);
    } else mat.roughness = s.roughness;
    mat.color.copy(data.baseColor).multiplyScalar(s.colorMul);
    mat.envMapIntensity = s.envMapIntensity * (env?.scale ?? 1);
    if (env && mat.envMap !== env.map) {
      mat.envMap = env.map;
      mat.needsUpdate = true;
    }
  } else if (env && mat.metalness > 0.3) {
    mat.envMapIntensity = env.scale;
    if (mat.envMap !== env.map) {
      mat.envMap = env.map;
      mat.needsUpdate = true;
    }
  }
}

/** Applies wetness (and the reflection environment) to every wettable or metallic material under `root`. */
export function setWetness(root: THREE.Object3D, wetness: number, env?: EnvSetting): void {
  root.traverse((o) => {
    const m = (o as THREE.Mesh).material;
    if (!m) return;
    if (Array.isArray(m)) m.forEach((x) => applyWetness(x, wetness, env));
    else applyWetness(m, wetness, env);
  });
}

/**
 * A practical light source in a region: a light and/or an emissive material whose strength follows the time of day
 * (`look.lighting.practicals`). `minOn` keeps it partly lit even in daylight (indoor-ish lamps).
 */
export interface Practical {
  light?: THREE.Light;
  lightBase?: number;
  material?: THREE.MeshStandardMaterial;
  emissiveBase?: number;
  minOn?: number;
}

/** Effective on-level 0..1 of a practical for a given time-of-day scale. */
export function practicalLevel(p: Practical, scale: number): number {
  return Math.max(p.minOn ?? 0, Math.min(1, Math.max(0, scale)));
}

export function applyPracticals(list: readonly Practical[], scale: number, flicker = 1): void {
  for (const p of list) {
    const k = practicalLevel(p, scale);
    if (p.light && p.lightBase !== undefined) p.light.intensity = p.lightBase * k * flicker;
    if (p.material && p.emissiveBase !== undefined) p.material.emissiveIntensity = p.emissiveBase * k;
  }
}
