import raw from './materials.json';
import type { ImageId, TextureId } from '../assets/ids.generated';
import type { WetSpec } from '../render/materials';
import { roughnessSpecFor, type RoughnessSpec } from '../assets/roughnessField';

/**
 * World scale and surface parameters per texture and decal id (src/data/materials.json). Regions never hard code a tile
 * size: they ask here, so one number fixes a texture in every region and the art bench shows the same thing.
 */
export type PropKind = 'box' | 'pipe' | 'sack' | 'mat';

export interface PropSpec {
  kind: PropKind;
  /** Meters: [x, y, z] for a box or mat, [diameter, length, diameter] for a pipe, [width, height, depth] for a sack. */
  size: [number, number, number];
  label: string;
}

export interface TextureMaterial {
  /** Meters of world surface covered by one repeat of the texture. */
  tile: number;
  /** Dry roughness, also the mean of the packed roughness field (P2B-008). */
  roughness: number;
  metalness: number;
  /** P2B-008: lowest and highest roughness of the field ingest packs into the normal map's alpha (default roughness -0.15 to +0.1). */
  roughnessRange?: [number, number];
  /** P2B-008: bright texels are smooth (glazed tile, paint over rust) instead of rough. */
  roughnessInvert?: boolean;
  /** P2B-008: contrast of the field about its middle (default 1). */
  roughnessContrast?: number;
  /** P2B-008: edge wear weight (default 0.25; positive: grout and cracks rougher, negative: worn edges smoother). */
  roughnessEdge?: number;
  /** How the surface changes in rain; null = never wet (cloth, foam, mats). */
  wet: Pick<WetSpec, 'wetRoughness' | 'darken' | 'envBoost' | 'cover'> | null;
  /** Strength of the ingested normal map (three normalScale). */
  normalScale: number;
  /** A typical object this surface belongs to; the art bench puts the texture on one. */
  prop?: PropSpec;
  /**
   * P7-253: near detail (src/render/detailTex.ts): the map sampled again finer near the camera, Medium and High. Only for
   * stochastic textures (concrete, asphalt, gravel) sample their own map (`true`); patterned ones (tiles, brick, slabs)
   * take the shared grain (`{source: 'grain'}`, k from the tile size); `{k, strength, near, far}` override.
   */
  detail?: boolean | { source?: 'self' | 'grain' | 'wood'; k?: number; strength?: number; near?: number; far?: number };
  note: string;
}

export interface DecalMaterial {
  /** Meters across the (square) decal image. */
  size: number;
  surface: 'ground' | 'wall';
  roughness: number;
  /** Colour multiplier 0..1 (default 1): below 1 darkens a decal that glows under bright night lights. */
  brightness?: number;
  /**
   * P4-049: water (mop arcs, a wet sheen, wet prints): the art's alpha only shapes a wet film (the floor under it darker and
   * glossy, `makeDecalMaterial`), its painted colour is never drawn (painted white streaks read as a swirl decal).
   */
  wet?: boolean;
  /**
   * P7-213: decode the art at this width (px) instead of its delivered 512: a small decal (a sticker, a takoyaki) at 256 px
   * costs 0.35 MB of GPU memory instead of 1.4 MB, for regions near their texture budget.
   */
  width?: number;
  note: string;
}

interface MaterialsFile {
  textures: Record<string, TextureMaterial>;
  decals: Record<string, DecalMaterial>;
}

const FILE = raw as unknown as MaterialsFile;

export const TEXTURE_MATERIALS = FILE.textures as Record<TextureId, TextureMaterial>;
export const DECAL_MATERIALS = FILE.decals as Record<string, DecalMaterial>;

/**
 * Normal map strength for a texture with no `normalScale` of its own (P2-072: was 0.6; the ingested maps are baked from the
 * albedo and are grainy, so a strong scale turns every stain into a bump).
 */
export const DEFAULT_NORMAL_SCALE = 0.25;

/** Fallback for a texture id with no entry (the materials test makes that a failure, so it only guards a half added id). */
const DEFAULT_MATERIAL: TextureMaterial = { tile: 1, roughness: 0.85, metalness: 0, wet: null, normalScale: DEFAULT_NORMAL_SCALE, note: 'no entry in materials.json' };

export const materialFor = (id: TextureId): TextureMaterial => TEXTURE_MATERIALS[id] ?? DEFAULT_MATERIAL;

/** The roughness field settings of a texture (ingest and placeholders use the same). */
export const roughnessSpec = (id: TextureId): RoughnessSpec => roughnessSpecFor(materialFor(id));

/** Meters per texture repeat for `id`. */
export const tileMeters = (id: TextureId): number => materialFor(id).tile;

export const decalFor = (id: ImageId | string): DecalMaterial | undefined => DECAL_MATERIALS[id];

/** Wet spec for `makeWettable` (dry roughness comes from the material it is applied to), or null when the surface never gets wet. */
export function wetSpecFor(id: TextureId): Partial<WetSpec> | null {
  const m = materialFor(id);
  return m.wet ? { ...m.wet } : null;
}
