import type { Surface } from '../../../systems/noise';
import type { PartBuilder, V3 } from '../parts';
import type { PropMatId } from '../propMats';

export type PrefabFamily = 'utility' | 'container' | 'masonry' | 'furniture' | 'trap' | 'small' | 'vehicle';

/** Collider pieces in prefab space (origin on the floor, meters). Euler angles are XYZ radians. */
export type ColliderSpec =
  | { shape: 'box'; pos: V3; half: V3; rot?: V3 }
  | { shape: 'cylinder'; pos: V3; halfHeight: number; radius: number; rot?: V3 }
  | { shape: 'convex'; points: number[] }
  | { shape: 'trimesh'; vertices: number[]; indices: number[] };

export interface PrefabDef {
  id: string;
  label: string;
  family: PrefabFamily;
  /** Real size in meters [width x, height y, depth z] as measured from the built geometry (a test keeps them in step). */
  size: V3;
  /** Regions (regions.json ids or tests) that want it. */
  usedBy: string[];
  build(b: PartBuilder): void;
  /**
   * P7-272: the same parts as `build`, made in stages (yield between them). A background build (`PropKit.prefabSliced`)
   * gives the frame back between stages: a big prefab built cold (the first vending machine, about 220 parts) was one
   * 60 ms frame. Optional; `build` must make the same parts.
   */
  steps?(b: PartBuilder): Generator<void, void, void>;
  /**
   * Solid pieces for the rat to walk on or bump into. Leave it out for things lower than the rat's 2 cm auto-step
   * (coins, receipts, cables, caps) so they never snag; those are visual only.
   */
  colliders?(): ColliderSpec[];
  /** Footstep surface of the top (default concrete). */
  surface?: Surface;
  /** Newer than the flood thirty years ago: hidden when a region builds its past (flashback) era (`eraFilter`). */
  modern?: boolean;
  /**
   * Casts shadows (default: taller than 10 cm). Shadow passes count as draw calls, so small things stay out. A merged
   * (surface, cell) mesh casts when any member casts; a default small member then casts with it, but an explicit `false`
   * is left out of that mesh's shadow pass (P7-323).
   */
  shadow?: boolean;
  /**
   * P7-257: its print is a can wrap from the label atlas: each placement shows one of the 8 can designs, picked from
   * where it stands (`canVariantAt`), with no new draw. A placement tint is ignored (the design is the colour).
   */
  labelVariety?: boolean;
  /**
   * P7-302: the surfaces a placement tint colours (default: every surface). A lighter's tint is its plastic body's colour:
   * its chrome hood, steel wheel and printed label keep their own colours.
   */
  tintSurfaces?: readonly PropMatId[];
  /**
   * P7-301: parts the region builds beside this prefab on their own (the ramen awning's valance is a wind mesh that sways),
   * in the prefab's coordinates. Only the prop studio (`prop_studio`) draws them, so the audit judges the whole thing.
   */
  studio?(b: PartBuilder): void;
}

export const def = (d: PrefabDef): PrefabDef => d;
