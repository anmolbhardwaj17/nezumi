import type { Object3D } from 'three';
import type { ActorSpawn } from '../actors/ai/spawn';
import type { CatLook } from '../actors/cat/catLook';
import type { RivalKind } from '../actors/dobu/tuning';

/**
 * P4-050: the looks of the actors a mission adds to a region at run time, mid play (`MissionDef.runtimeActors`): moving cats
 * and Dobu-kai rivals. Their bodies are meshed in workers and their programs compiled with the region's load
 * (`ActorStandIns`), so the spawn costs no long frame.
 */
export interface RuntimeActorLooks {
  cats?: readonly CatLook[];
  /**
   * `pool` (P7-185): this many more models of the look are built and drawn with the load and handed to the spawns
   * (`ActorStandIns.takeRival`), so a group stepping out at once builds no model mid play (M20's three grunts).
   */
  rivals?: ReadonlyArray<{ kind: RivalKind; carry?: 'capsule'; pool?: number }>;
  /**
   * P4-078: stand-ins for the other things the script adds to this region soon after any load, a fresh start too (M28's
   * flood boards, pups and drain foam laid after its card): drawn in the load's warm up (or a connector trip's precompile),
   * then parked and held until the next load, so their first frame compiles nothing. `RegionArrival.warm` only reaches
   * connector trips (the script does not exist yet when a fresh start loads its region).
   */
  warm?: () => { objects: Object3D[]; dispose(): void };
}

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
