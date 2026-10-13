import type { Object3D } from 'three';
import type { ActorSpawn } from '../actors/ai/spawn';

/**
 * P2-164: what a mission adds to a region the moment it loads (the M02 cook, lid and scraps). A connector trip into that
 * region builds the guards and compiles everything with the region in the background (`RegionRuntime.prewarm`), so the
 * first frame after the hand over does not build or compile them on the black.
 */
export interface RegionArrival {
  /** Guards spawned on arrival: their bodies are built ahead and handed to the spawn whose id, body and senses match. */
  actors?: readonly ActorSpawn[];
  /**
   * Stand-ins for the other things added on arrival (props, a lid): compiled and drawn once with the region, then held
   * until the next region load so their shader programs stay alive for the real copies.
   */
  warm?: () => { objects: Object3D[]; dispose(): void };
}
