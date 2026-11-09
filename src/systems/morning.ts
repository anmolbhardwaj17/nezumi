import type { HumanSpawn } from '../actors/ai/spawn';
import type { Vec3Tuple } from '../core/events';
import type { ImageId, SfxId } from '../assets/ids.generated';
import type { PuddleSpot } from '../render/puddle';
import { ROOFTOPS_PUDDLES } from '../world/regions/rooftops/layout';

/**
 * P6-038 morning after the typhoon (GAME.md "Chapter 5 systems", Epilogue morning): the washed dressing laid over the arcade
 * and the rooftops for M50 (day, clear). Pure data: where the puddles that mirror the sky, the wet leaves, the torn umbrellas
 * and the brush marks lie, the storm debris, the cleanup crew and their routes, the cameo spots and the morning's sound.
 * The runtime (`src/world/morning/morningRun.ts`) builds them over a loaded region.
 *
 * Like the raid it is a flag on a mission (`MissionDef.morning`, region ids), never a region variant: the rooftops keep the
 * M22 day build and its bake. It is laid at the load over the region as built, and nothing of it reaches the bake's layout
 * hash (no lights, no statics under the region's own batches). The arcade's first day (`time: 'day'`) is its morning always:
 * the region build has its half raised shutters and sun, and the runtime lays this dressing on every day load.
 * Staged with `region('morning', {on: true})`.
 */
export const MORNING_REGIONS = ['shotengai', 'rooftops'] as const;
export type MorningRegion = (typeof MORNING_REGIONS)[number];
export const isMorningRegion = (id: string | null | undefined): id is MorningRegion => !!id && (MORNING_REGIONS as readonly string[]).includes(id);

/** A flat thing lying on the floor: a decal, at (x, z), on the floor the physics finds under `y` (m). */
export interface MorningDecal {
  id: ImageId;
  x: number;
  z: number;
  y?: number;
  yaw: number;
  scale?: number;
  opacity?: number;
  /** Multiplies the art's colour: the painted sky is toned to the morning's floor. */
  tint?: number;
}

/** A lump of storm debris (`morningDebris.ts`): a kind, where it lies, its turn. Flat (under 4 cm): no collider. */
export interface MorningDebris {
  kind: 'tile' | 'plank' | 'twig' | 'cloth' | 'sign';
  x: number;
  z: number;
  y?: number;
  yaw: number;
  size?: number;
}

/** A spot for a mission script to stage a cameo: an anchor name. */
export interface MorningCameo {
  id: 'kobu' | 'karasu' | 'denki';
  anchor: string;
}

export interface MorningSpec {
  region: MorningRegion;
  anchors: Record<string, { pos: Vec3Tuple; yaw: number }>;
  /** Puddle films over the morning's wet floors (`createPuddleSet`, per floor height), none on the arcade: it has its own. */
  puddles: Array<{ y: number; spots: readonly PuddleSpot[] }>;
  decals: readonly MorningDecal[];
  debris: readonly MorningDebris[];
  humans: readonly HumanSpawn[];
  cameos: readonly MorningCameo[];
  ambience?: { id: SfxId; at: Vec3Tuple; radius: number; gain: number };
  /** The rooftops' skyline card swapped for the washed one. */
  backdrop?: ImageId;
}

const SKY_PUDDLE: ImageId = 'decal_puddle_sky_morning';
/** The painted sky toned down so the puddle reads as water, not a white patch (the rat height lightcheck's top). */
const SKY_TINT = 0xb2c0cc;
const LEAVES: ImageId = 'decal_wet_leaves_morning';
const UMBRELLA: ImageId = 'decal_broken_umbrella';
const BRUSH: ImageId = 'decal_cleanup_brush_marks';

/** The arcade: the sweeper hoses the north lane toward the pawn shop, the shopkeeper sweeps his stretch of the south row. */
const SHOTENGAI: MorningSpec = {
  region: 'shotengai',
  anchors: {
    morning_shop_0: { pos: [13.6, 0, 3.05], yaw: 0 },
    morning_shop_1: { pos: [17.4, 0, 3.05], yaw: 0 },
    morning_sweep_0: { pos: [13.0, 0, -1.2], yaw: Math.PI },
    morning_sweep_1: { pos: [8.0, 0, -1.2], yaw: Math.PI },
    morning_kobu: { pos: [2.5, 0, -3.15], yaw: 0.6 },
  },
  puddles: [],
  decals: [
    { id: SKY_PUDDLE, x: 4.2, z: 1.1, yaw: 0.4, scale: 1.05, tint: SKY_TINT, opacity: 0.85 },
    { id: SKY_PUDDLE, x: 9.3, z: -0.7, yaw: 2.3, scale: 0.9, tint: SKY_TINT, opacity: 0.85 },
    { id: SKY_PUDDLE, x: 14.1, z: 0.6, yaw: 1.1, scale: 1.15, tint: SKY_TINT, opacity: 0.85 },
    { id: SKY_PUDDLE, x: 18.6, z: -1.6, yaw: 3.7, scale: 0.85, tint: SKY_TINT, opacity: 0.85 },
    { id: SKY_PUDDLE, x: 24.8, z: 1.4, yaw: 0.9, scale: 1.1, tint: SKY_TINT, opacity: 0.85 },
    { id: SKY_PUDDLE, x: 31.5, z: -0.8, yaw: 2.0, scale: 1.0, tint: SKY_TINT, opacity: 0.85 },
    { id: LEAVES, x: 2.1, z: 2.3, yaw: 0.3 },
    { id: LEAVES, x: 6.8, z: 2.9, yaw: 1.7 },
    { id: LEAVES, x: 11.3, z: -2.6, yaw: 3.1, scale: 1.2 },
    { id: LEAVES, x: 16.0, z: -2.9, yaw: 4.4 },
    { id: LEAVES, x: 22.4, z: 2.5, yaw: 0.9 },
    { id: LEAVES, x: 28.0, z: -2.4, yaw: 2.6 },
    { id: LEAVES, x: 35.2, z: 2.3, yaw: 1.2 },
    { id: UMBRELLA, x: 3.3, z: 2.8, yaw: 0.8 },
    { id: UMBRELLA, x: 19.1, z: 2.7, yaw: 2.4 },
    { id: UMBRELLA, x: 30.4, z: -3.0, yaw: 3.8 },
    { id: BRUSH, x: 9.6, z: -1.3, yaw: 1.5, scale: 1.6 },
    { id: BRUSH, x: 12.0, z: -1.2, yaw: 1.5, scale: 1.6 },
    { id: BRUSH, x: 15.1, z: 2.9, yaw: 1.5, scale: 1.3 },
  ],
  debris: [
    { kind: 'tile', x: 5.1, z: 2.5, yaw: 0.5 },
    { kind: 'tile', x: 5.4, z: 2.8, yaw: 2.1 },
    { kind: 'plank', x: 10.8, z: 2.5, yaw: 0.9, size: 0.7 },
    { kind: 'twig', x: 7.5, z: 1.9, yaw: 1.3 },
    { kind: 'twig', x: 12.9, z: 2.3, yaw: 2.8 },
    { kind: 'cloth', x: 16.8, z: 2.0, yaw: 0.2, size: 0.5 },
    { kind: 'sign', x: 20.9, z: 2.9, yaw: 1.8 },
    { kind: 'plank', x: 26.3, z: -2.7, yaw: 2.5, size: 0.9 },
    { kind: 'tile', x: 33.1, z: 1.7, yaw: 3.3 },
    { kind: 'twig', x: 37.0, z: -1.7, yaw: 0.4 },
  ],
  humans: [
    { id: 'morning_sweeper', archetype: 'sweeper', crew: true, hose: true, mode: 'pingpong', route: [{ anchor: 'morning_sweep_0', wait: 5 }, { anchor: 'morning_sweep_1', wait: 5 }] },
    { id: 'morning_shopkeeper', archetype: 'shopkeeper', crew: true, mode: 'pingpong', route: [{ anchor: 'morning_shop_0', wait: 7, yaw: 0 }, { anchor: 'morning_shop_1', wait: 7, yaw: 0 }] },
  ],
  cameos: [{ id: 'kobu', anchor: 'morning_kobu' }],
  ambience: { id: 'sfx_amb_morning_after_storm', at: [20, 4, 0], radius: 40, gain: 0.7 },
};

/** The rooftops (M22's day build with M50's washed dressing): no crew up here (no human nav on the roofs), two cameo perches. */
const ROOFTOPS: MorningSpec = {
  region: 'rooftops',
  anchors: {
    morning_denki: { pos: [5.6, 0, 6.5], yaw: 2.4 },
  },
  puddles: [
    { y: 0, spots: ROOFTOPS_PUDDLES.top },
    { y: -1.4, spots: ROOFTOPS_PUDDLES.b },
  ],
  decals: [
    { id: SKY_PUDDLE, x: 2.8, z: 3.0, yaw: 0.6, scale: 1.05, tint: SKY_TINT, opacity: 0.85 },
    { id: SKY_PUDDLE, x: 21.2, z: 5.8, yaw: 2.0, scale: 1.05, tint: SKY_TINT, opacity: 0.85 },
    { id: SKY_PUDDLE, x: 30.1, z: 3.6, yaw: 1.2, tint: SKY_TINT, opacity: 0.85 },
    { id: LEAVES, x: 7.4, z: 5.2, yaw: 2.2 },
    { id: LEAVES, x: 19.6, z: 4.0, yaw: 0.7, scale: 1.3 },
    { id: LEAVES, x: 28.8, z: 8.1, yaw: 3.0 },
    { id: UMBRELLA, x: 5.6, z: 2.2, yaw: 1.1 },
    { id: UMBRELLA, x: 33.1, z: 5.7, yaw: 2.7 },
  ],
  debris: [
    { kind: 'tile', x: 4.1, z: 4.1, yaw: 0.3 },
    { kind: 'plank', x: 8.5, z: 3.6, yaw: 1.1, size: 0.8 },
    { kind: 'twig', x: 21.4, z: 3.2, yaw: 2.0 },
    { kind: 'cloth', x: 29.5, z: 5.3, yaw: 0.6, size: 0.45 },
  ],
  humans: [],
  cameos: [
    { id: 'karasu', anchor: 'karasu_nest' },
    { id: 'denki', anchor: 'morning_denki' },
  ],
  backdrop: 'backdrop_city_morning_washed',
};

export const MORNING_SPECS: Readonly<Record<MorningRegion, MorningSpec>> = { shotengai: SHOTENGAI, rooftops: ROOFTOPS };
export const morningSpec = (region: string): MorningSpec | null => (isMorningRegion(region) ? MORNING_SPECS[region] : null);
