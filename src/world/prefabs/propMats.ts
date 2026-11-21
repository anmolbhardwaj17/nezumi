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
  /** Textured entries only: meters per repeat and normal strength instead of the table's (a finer grain on small parts). */
  tile?: number;
  normalScale?: number;
  /** Textured entries only (P7-213): decode the colour map at this width with no normal map (`SurfaceOpts.width`). */
  width?: number;
  /**
   * Textured entries only (P7-302): soften the colour map round its mean (`softenMap`), so stains and moulding marks stay
   * faint under a pale vertex colour. Its own material, the same texture (no new texture MB).
   */
  soften?: { mean: number; strength: number; min?: number; max?: number };
  /** Rain behaviour for plain surfaces (textured ones use the table). */
  wet?: Pick<WetSpec, 'wetRoughness' | 'darken' | 'envBoost'> | null;
  /** LEDs and flames: unlit vertex colours pushed above 1 so only they bloom. */
  glow?: number;
  /**
   * Soft overlays (P2-048) that keep the UVs their part was built with (0..1 over the part, never box projected):
   * `haze` adds light (vertex colour, black adds nothing, no edge can read as an object), `dust` is a soft edged film
   * (procedural alpha falloff, vertex colour tint), `scratch` is the delivered scratch decal (carved grooves).
   */
  overlay?: 'haze' | 'dust' | 'scratch';
  /**
   * A surface made in code, not from an asset: `paintedMetal`, `clayBrick` or `shreddedPaper` (overlayTex.ts), tinted by vertex colour,
   * `tile` meters per repeat.
   */
  procedural?: 'paintedMetal' | 'clayBrick' | 'shreddedPaper';
  /**
   * Procedural entries only (P7-264): near detail (Medium and High): the shared grain (`useDetail` grain, 0 MB) over the
   * 256 px map near the camera, where one texel of a small `tile` still spans several pixels at the rat's eye. `k` grain
   * repeats per map repeat (default `grainRepeats` of the tile).
   */
  detail?: { strength: number; k?: number };
  /**
   * P7-241: printed on a shared canvas atlas (`labelAtlas.ts`), tinted by vertex colour. Parts keep the UVs their helper
   * gave them (`labelWrap`, `labelDisc`, `labelBox`, `labelQuad`), never box projected.
   */
  atlas?: 'label';
}

const GLOSS_WET = { wetRoughness: 0.18, darken: 0.85, envBoost: 1.6 } as const;
const MATTE_WET = { wetRoughness: 0.45, darken: 0.7, envBoost: 1.2 } as const;

export const PROP_MATS = {
  /** Painted or moulded surface: crates, bins, tool handles. */
  paint: { roughness: 0.55, metalness: 0.05, wet: MATTE_WET },
  /** P7-300: old paint gone chalky in the weather (the Kurosawa water tank): no sheen for a neon to lay a hot stripe on. */
  paintOld: { roughness: 0.86, metalness: 0.04, wet: MATTE_WET },
  plastic: { roughness: 0.38, metalness: 0, wet: GLOSS_WET },
  rubber: { roughness: 0.92, metalness: 0, wet: MATTE_WET },
  /** Black bin bags: stretched, shiny. */
  /** P7-240: satin, not a mirror (0.28 read as wet glass under the street lamps). */
  bag: { roughness: 0.4, metalness: 0, wet: GLOSS_WET },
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
  /**
   * Painted or galvanised sheet metal (vent grilles, cabinet doors, kickplates, fridge bodies, hatch doors). P2-048
   * attempt 3: the brushed steel grain read as wooden slats under warm light, so it has its own procedural paint: a cool
   * flat grey with a soft mottle and a fine orange peel (`paintedMetalTextures`), a little sheen, low metalness.
   */
  /** P7-264: a fine grain (2.6 cm tile, faint) near the camera: an orange peel under the paint, never a plaster mottle. */
  enamel: { procedural: 'paintedMetal', metalness: 0.2, roughness: 0.45, tile: 0.18, normalScale: 0.04, detail: { strength: 0.15, k: 7 } },
  /** Fired clay of a single loose or broken brick (P2-086): grain, specks, pits, no mortar lines; the vertex colour is the brick's red. */
  clay: { procedural: 'clayBrick', metalness: 0, roughness: 0.88, tile: 0.14, normalScale: 0.5 },
  /** A pile of shredded receipts (P2-114, the den nests): thin curled strips with shadowed gaps, tinted by vertex colour. */
  shreds: { procedural: 'shreddedPaper', metalness: 0, roughness: 0.92, tile: 0.16, normalScale: 0.25 },
  wood: { texture: 'tex_wood_old' },
  cardboard: { texture: 'tex_cardboard' },
  brick: { texture: 'tex_sewer_brick_wet' },
  concrete: { texture: 'tex_concrete_wet' },
  /** P2-076 connectors: slimy drain blocks (trough), sooty slab (the underside of a floor), oily concrete (footings). */
  slime: { texture: 'tex_drain_slime' },
  /** Cavity walls seen close by a climbing rat under a grazing lamp: the brick with a gentler normal map (rubric 16). */
  wallbrick: { texture: 'tex_sewer_brick_wet', normalScale: 0.12 },
  /**
   * The inside of an old iron pipe (P2-076 connectors): the rust texture caked dull. With the table's metalness and normal
   * strength a pipe lit by a grazing spot read as wrinkled chrome (rubric 16).
   */
  pipe: { texture: 'tex_metal_rust', metalness: 0.08, roughness: 0.85, normalScale: 0.06 },
  soot: { texture: 'tex_concrete_soot' },
  oily: { texture: 'tex_concrete_oily' },
  burlap: { texture: 'tex_burlap_climb' },
  /** P7-302: the fish box's foam read as rusty concrete: its stains and panel joints kept at a quarter, beads still in the normal map. */
  styrofoam: { texture: 'tex_styrofoam', soften: { mean: 0.413, strength: 0.25, min: 0.8, max: 1.06 } },
  bamboo: { texture: 'tex_bamboo_mat' },
  tatami: { texture: 'tex_tatami' },
  lacquer: { texture: 'tex_red_lacquer' },
  /**
   * P7-213: delivered region art on parts that had a plain stand in, each decoded at a small width with no normal map
   * (`width`), so a region near its GPU texture budget pays about 0.35 to 1.4 MB, not 11 MB.
   */
  dockPlank: { texture: 'tex_dock_planks_wet', width: 512 },
  foxBib: { texture: 'tex_fox_bib_cloth', width: 256 },
  straw: { texture: 'tex_shimenawa_rope', width: 256 },
  pipeRust: { texture: 'tex_pipe_rust_wet', width: 512, metalness: 0.2, roughness: 0.8, normalScale: 0.06 },
  tatamiOld: { texture: 'tex_tatami_aged_sepia', width: 512 },
  /** P7-192: the rooftop neon sign's steel case and back (`tex_steel_sign_frame`: dark steel panels and bracing). */
  signSteel: { texture: 'tex_steel_sign_frame', width: 512, metalness: 0.5, roughness: 0.55 },
  /** P7-241: printed packaging (can wraps, jar labels, the cigarette pack, stickers, the fire extinguisher): one shared 256 x 320 atlas. */
  label: { atlas: 'label', roughness: 0.5, metalness: 0.15, wet: GLOSS_WET },
  glow: { glow: 2.6 },
  /** P7-326: woven trim (an obi, a hem band) that keeps its colour in a dim corner: unlit, under 1 so it never blooms. */
  trim: { glow: 0.5 },
  /** Light leaking round the far end of a tunnel: additive, under the bloom threshold. */
  haze: { overlay: 'haze' },
  /** Dust and grime films with soft edges (floors under furniture, tunnel floors, streaks under a vent). */
  dust: { overlay: 'dust', roughness: 0.98 },
  /** Gnaw grooves and scratches: the scratch decal, tinted by vertex colour. */
  scratch: { overlay: 'scratch', roughness: 0.8 },
} as const satisfies Record<string, PropMatDef>;

export type PropMatId = keyof typeof PROP_MATS;

export const PROP_MAT_IDS = Object.keys(PROP_MATS) as PropMatId[];

export const propMatDef = (id: PropMatId): PropMatDef => PROP_MATS[id];

/**
 * Overlays (haze, dust, scratch) are see-through films: they never cast shadows. P7-241: nor do `label` prints, so the
 * label family adds one draw to a batch cell, not two (its shadow pass); a labelled prop that casts carries a plain
 * core inside its print (`labelShadowCore`).
 */
export const castsShadow = (id: PropMatId): boolean => {
  const d = PROP_MATS[id] as PropMatDef;
  return !d.overlay && !d.atlas;
};
