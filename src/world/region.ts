import type * as THREE from 'three';
import type { Practical } from '../render/materials';
import type { ShadowBounds } from '../render/lightingRig';
import type { QualityPreset } from '../render/quality';
import type { RegionVariant, ResolvedLook } from '../render/look';
import type { ColliderDesc } from '../physics/colliders';

export type { RegionVariant } from '../render/look';

export interface CameraPose {
  pos: [number, number, number];
  target: [number, number, number];
}

export interface BuildContext {
  quality: QualityPreset;
}

/**
 * What a region hands the world. A subset of the TECH.md BuiltRegion (colliders, nav, hide spots and links arrive with
 * the systems that consume them); everything here is what the render baseline needs.
 */
export interface BuiltRegion {
  id: string;
  root: THREE.Group;
  /** Static physics colliders (meters, world space). A region with colliders and a `start` anchor gets a player. */
  colliders: ColliderDesc[];
  anchors: Record<string, THREE.Vector3 | { pos: THREE.Vector3; yaw: number }>;
  /** Named camera poses for visual review (`debug.setCamera('name')`, `screenshotPoses()`). `default` is the start pose. */
  cameraPoses: Record<string, CameraPose>;
  /** Lights and emissive signs that follow the time of day. */
  practicals: Practical[];
  shadow: ShadowBounds;
  /** Ground height for rain splashes. */
  groundY: number;
  /** Per-frame hook (flicker, wind sway). */
  update?(simTime: number, dt: number, look: ResolvedLook): void;
  dispose(): void;
}

export interface RegionModule {
  id: string;
  build(ctx: BuildContext, variant: RegionVariant): Promise<BuiltRegion>;
}
