import type { TextureId } from '../../assets/ids.generated';
import type { WetSpec } from '../../render/materials';

/**
 * The small set of surfaces every prop is built from (P1-005). A prop part names one of these ids and a vertex colour,
 * so a whole prefab merges into a handful of meshes and a hundred bottle caps are one instanced draw.
 * Textured entries take roughness, metalness, wetness, tile size and the normal map from src/data/materials.json
 * (asset ids only); plain entries are painted surfaces tinted by vertex colour.
 */
export interface PropMatDef {
  /** Asset id. Registered ids fall back to a placeholder until the file is delivered. */
  texture?: TextureId;
  roughness?: number;
  metalness?: number;
  /** Rain behaviour for plain surfaces (textured ones use the table). */
  wet?: Pick<WetSpec, 'wetRoughness' | 'darken' | 'envBoost'> | null;
  /** LEDs and flames: unlit vertex colours pushed above 1 so only they bloom. */
  glow?: number;
}

const GLOSS_WET = { wetRoughness: 0.18, darken: 0.85, envBoost: 1.6 } as const;
const MATTE_WET = { wetRoughness: 0.45, darken: 0.7, envBoost: 1.2 } as const;

export const PROP_MATS = {
  /** Painted or moulded surface: crates, bins, tool handles. */
  paint: { roughness: 0.55, metalness: 0.05, wet: MATTE_WET },
  plastic: { roughness: 0.38, metalness: 0, wet: GLOSS_WET },
  rubber: { roughness: 0.92, metalness: 0, wet: MATTE_WET },
  /** Black bin bags: stretched, shiny. */
  bag: { roughness: 0.28, metalness: 0, wet: GLOSS_WET },
  glass: { roughness: 0.12, metalness: 0.05, wet: GLOSS_WET },
  /** Aluminium cans, caps, coins, thimbles. Vertex colour tints it. */
  metal: { roughness: 0.32, metalness: 0.85, wet: GLOSS_WET },
  paper: { roughness: 0.95, metalness: 0, wet: MATTE_WET },
  wax: { roughness: 0.5, metalness: 0, wet: null },
  cloth: { roughness: 0.95, metalness: 0, wet: MATTE_WET },
  /** Glue trap surface: wet looking at all times. */
  glue: { roughness: 0.06, metalness: 0, wet: null },
  rust: { texture: 'tex_metal_rust' },
  steel: { texture: 'tex_steel_brushed' },
  wood: { texture: 'tex_wood_old' },
  cardboard: { texture: 'tex_cardboard' },
  brick: { texture: 'tex_sewer_brick_wet' },
  concrete: { texture: 'tex_concrete_wet' },
  burlap: { texture: 'tex_burlap_climb' },
  styrofoam: { texture: 'tex_styrofoam' },
  bamboo: { texture: 'tex_bamboo_mat' },
  tatami: { texture: 'tex_tatami' },
  lacquer: { texture: 'tex_red_lacquer' },
  glow: { glow: 2.6 },
} as const satisfies Record<string, PropMatDef>;

export type PropMatId = keyof typeof PROP_MATS;

export const PROP_MAT_IDS = Object.keys(PROP_MATS) as PropMatId[];

export const propMatDef = (id: PropMatId): PropMatDef => PROP_MATS[id];
