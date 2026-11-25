import * as THREE from 'three';
import { boxFromBounds, type ColliderDesc } from '../../../physics/colliders';
import type { Surface } from '../../../systems/noise';
import type { PropSpec } from '../../../systems/props';
import { practicalLevel, type Practical } from '../../../render/materials';
import type { ResolvedLook } from '../../../render/look';
import { createPuddleSet, type PuddleSpot } from '../../../render/puddle';
import type { LightVolume } from '../../../render/volumes';
import { lightMotionFor } from '../../../render/lightMotion';
import { WindSet } from '../../../render/wind';
import { clothNorenFromSign } from '../../prefabs/noren';
import { tubeStutterStealth } from '../../../render/flicker';
import { setStealthIntensity } from '../../../systems/lightSources';
import type { SteamEmitter } from '../../prefabs/steam';
import { createRng } from '../../../core/rng';
import type { BuildContext, BuiltRegion, CameraPose, RegionModule } from '../../region';
import { DecalBatch, type DecalPlacement } from '../../prefabs/decals';
import { PropBatch } from '../../prefabs/batch';
import { SurfaceKit, tileForMaterial, tiledBox, tiledPlane } from '../../prefabs/geom';
import { PartBuilder, type V3 } from '../../prefabs/parts';
import { floorPieces, floorSlab, holedSlab, openingShape, OPENING_PREFABS, rectOutline, SILL_SINK, wallSlab, type Pt } from '../../prefabs/openings';
import { eraFilter, type Placement } from '../../prefabs/placement';
import { PropKit } from '../../prefabs/propKit';
import { addBakeFill, type BakeFill } from '../../../render/bakeData';
import { mergeStaticMeshes } from '../../prefabs/mergeStatic';
import { scatter, splitScatter } from '../../prefabs/scatter';
import { clutterCluster, splitClutter } from '../../clutter/clutter';
import { ClutterSet } from '../../clutter/clutterSet';
import { buildSign, type SignBuild } from '../../prefabs/sign';
import { ensureSignageFonts } from '../../signage/draw';
import { JAR_IDS, KITCHEN_PREFABS } from './props';
import { KITCHEN_DRESS_PLACEMENTS, KITCHEN_DRESS_PREFABS } from './dressing';
import {
  BIN,
  CLOG,
  COUNTER_A,
  COUNTER_B,
  COUNTER_H,
  DISH_RACK,
  DOOR,
  DOOR_MAT,
  DRAIN,
  FLOOR_SURFACES,
  FRIDGE,
  FRIDGE_CZ,
  FRIDGE_GAP,
  ISLAND,
  KITCHEN,
  KITCHEN_ANCHORS,
  KITCHEN_BALANCE,
  KITCHEN_CLIMBABLES,
  KITCHEN_CLUSTERS,
  KITCHEN_HIDE_SPOTS,
  KITCHEN_POLES,
  KITCHEN_SIGNS,
  M07_TRAP,
  MOP_BUCKET,
  MOUSE_HOLE,
  NOREN,
  CONDUIT,
  POT_Z,
  RACK,
  RANGE,
  RANGE_H,
  SACKS,
  SCATTER_AVOID,
  SHELF,
  STEP_BOARD,
  KITTEN_BASKET,
  WINDOW,
} from './layout';

/**
 * Hotaru Ramen kitchen (regions.json "ramen_kitchen"): a 5 x 4 m steel canyon from rat height. Numbers live in
 * `layout.ts`, the kitchen only props in `props.ts`. Light: two cool fluorescent tubes (one flickers), the blue pilot
 * glow of the range, amber leaking out from under the fridge, a red exit sign by the back door, the rain light of the
 * window over the sink and the sodium alley light under the back door. Era `past`: older fridge, no rice cooker, a kitten basket.
 */
const HALF_PI = Math.PI / 2;

/**
 * P2B-020 kitchen look pass numbers (render only: none reaches the light gem, the probes or the bake file's hash). `aoScale`
 * on the preset's AO intensity, `look` the region look (`applyRegionLook`), `bake` the baked light look over `BAKE_LOOK`.
 * Rebake after changing `bake` (the bake fills are compensated with its gain and curve): bakelight.mjs ramen_kitchen.
 */
export const KITCHEN_LOOK = {
  aoScale: 1.6,
  // P4-026: on the past's rainy day (M24) the pale tile and the old steel ran into the sepia's top end (flat cream, no
  // shapes): a little less exposure keeps them in the ramp (render only).
  look: { envScale: 0.6, fogColor: 0x0c1714, vignette: 0.6, past: { day: { exposureScale: 0.78 } } },
  bake: { bounceGain: 35, bouncePow: 3.0, aoPow: 3.2 },
} as const;

/** P2B-020 light colours (colour only: the gem reads intensity, reach and place, which stay as they were). */
/**
 * P2B-024 light shafts (render only, `src/render/volumes.ts`): the window's cold street light slanting into the room, and
 * the fridge slot's warm leak spread low over the tile (a flat fan). Strength is display light per metre.
 */
export const KITCHEN_VOLUMES = {
  window: { shape: 'box', dir: [0.1, -0.62, 1], length: 3.4, side: [1, 0, 0], up: [0, 1, 0], color: 0x8fb8ff, strength: 0.6, fade: [0.06, 0.12], noise: { scale: 1.8, scroll: [0.03, -0.02, 0.01], amount: 0.5 }, moteBand: [0.2, 0.75], motes: 1.4 },
  fridge: { shape: 'cone', dir: [-1, -0.06, 0], length: 0.75, radius: [0.05, 0.34], aspect: 0.3, color: 0xff9a3a, strength: 1.0, fade: [0.05, 0.4], noise: { scale: 4, scroll: [-0.02, 0.01, 0], amount: 0.35 }, motes: 0.6 },
} satisfies Record<string, Omit<LightVolume, 'id' | 'from'>>;

/** P2B-020 brushed steel of the counters, range, fridge and frames (was 0.45 metal at 0.45 roughness: it read as planks). */
const STEEL = { metalness: 0.7, roughness: 0.28 } as const;
/** P4-026: the past era's older, duller steel (scrubbed matte; reads as steel, not dark wood, under the sepia). */
const PAST_STEEL = { metalness: 0.3, roughness: 0.42, color: 0x868a90, env: 0.6 } as const;

export const KITCHEN_LIGHT_COLORS = {
  /** Cool fluorescent, a touch of green (STYLE_BIBLE kitchen: cool tubes, green shadows). */
  tube: 0xc6ecea,
  /** The range's pilot: a deep gas blue. */
  pilot: 0x3f86ff,
  /** The amber leak from under the fridge. */
  fridge: 0xff8a2a,
  /** The red exit sign over the back door. */
  exit: 0xff2a1e,
} as const;

interface Tube {
  practical: Practical;
  flicker: number;
}

/** A soft window picture: night is a navy sheet with blurred neon, sodium and window bokeh, day a pale overcast with dark roof lines. Pure pixels (no DOM), so it builds in tests. */
export function windowPixels(time: string, rainy: boolean, size = 64): Uint8Array {
  const rng = createRng(rainy ? 77 : 51);
  const day = time === 'day';
  const blobs: Array<{ x: number; y: number; r: number; c: [number, number, number]; k: number }> = [];
  const palette: Array<[number, number, number]> = [[46, 230, 214], [255, 61, 139], [255, 158, 61], [255, 230, 190], [90, 160, 255]];
  for (let i = 0; i < 26; i++) blobs.push({ x: rng() * size, y: size * (0.35 + rng() * 0.65), r: (rainy ? 4.5 : 2.6) + rng() * 4, c: palette[Math.floor(rng() * palette.length)] ?? [255, 255, 255], k: 0.55 + rng() * 0.6 });
  const out = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const v = y / size; // 0 top .. 1 bottom (texture rows run bottom to top, so flip below)
      let r: number;
      let g: number;
      let b: number;
      if (day) {
        const roof = Math.sin(x * 0.45) * 2 + Math.sin(x * 0.17) * 3 + 14 > size - y - size * 0.45;
        const k = roof ? 0.55 : 1;
        r = (178 - v * 24) * k;
        g = (190 - v * 24) * k;
        b = (200 - v * 22) * k;
      } else {
        r = 10 + (1 - v) * 6;
        g = 16 + (1 - v) * 10;
        b = 30 + (1 - v) * 18;
        for (const bl of blobs) {
          const d2 = ((x - bl.x) * (x - bl.x) + (y - bl.y) * (y - bl.y)) / (bl.r * bl.r);
          const w = Math.exp(-d2 * 1.4) * bl.k;
          r += bl.c[0] * w;
          g += bl.c[1] * w;
          b += bl.c[2] * w;
        }
      }
      const o = ((size - 1 - y) * size + x) * 4;
      out[o] = Math.min(255, r);
      out[o + 1] = Math.min(255, g);
      out[o + 2] = Math.min(255, b);
      out[o + 3] = 255;
    }
  }
  return out;
}

async function build(ctx: BuildContext, variant: { time: string; weather: string; era: string }): Promise<BuiltRegion> {
  const past = variant.era === 'past';
  const day = variant.time === 'day';
  const rainy = variant.weather === 'rain' || variant.weather === 'storm' || variant.weather === 'heavy_rain';
  // P2B-027: the kitchen's wind is a draught (0.12 of the open alley's): the noren and the flyer barely breathe.
  const wind = new WindSet('ramen_kitchen', variant.weather);
  const root = new THREE.Group();
  root.name = 'ramen_kitchen';
  const propKit = new PropKit().register(KITCHEN_PREFABS).register(KITCHEN_DRESS_PREFABS).register(OPENING_PREFABS);
  const kit: SurfaceKit = propKit.surfaces;
  const colliders: ColliderDesc[] = [];
  const geos: THREE.BufferGeometry[] = [];
  const textures: THREE.Texture[] = [];
  const practicals: Practical[] = [];
  const tubes: Tube[] = [];
  const disposers: Array<() => void> = [];
  const hasDom = typeof document !== 'undefined';

  // ---- Materials. Tile and steel come from the delivered textures (materials.json decides tile size, roughness, metalness).
  // P2-088: the tile tints were 0xd8dcd8 (floor) and 0xb8c0c0 (walls); that pale tile under the tubes read like a lit room at
  // night, and the close follow fill turned it near white under the camera. A greyer, grimier tint keeps the grout and the grime.
  const tile = kit.surface({ texture: 'tex_tile_kitchen_grimy', tint: day ? 0xd8dcd8 : 0xbcc0bc, wet: false });
  const tileWall = kit.surface({ texture: 'tex_tile_kitchen_grimy', tint: day ? 0xb8c0c0 : 0x98a0a0, wet: false });
  const plaster = kit.surface({ color: 0x363a40, roughness: 0.95, wet: false });
  const steel = kit.surface({ texture: 'tex_steel_brushed', tint: 0xe0e4e8 });
  steel.metalness = past ? PAST_STEEL.metalness : STEEL.metalness;
  steel.roughness = past ? PAST_STEEL.roughness : STEEL.roughness;
  const cardboard = kit.surface({ texture: 'tex_cardboard', tint: 0xe0d0b0 });
  // The doormat is woven coir: the burlap weave, tinted. P2-086: at 7 cm a repeat the weave melted into flat brown from the
  // follow camera and the pale ribs read as wooden boards; at 30 cm a repeat (tufts about 1 cm, a coarse coir mat) with a
  // deeper normal the weave still reads at play distance. Wear, mud and frayed ends come from the `kit_door_mat_wear` prefab.
  const matMat = kit.surface({ texture: 'tex_burlap_climb', tint: 0xc8b48e, wet: false, normalScale: 0.9 });
  const matMud = kit.surface({ texture: 'tex_burlap_climb', tint: 0x6a5e50, wet: false, normalScale: 0.9 });
  for (const m of [matMat, matMud]) m.userData['tileMeters'] = 0.3;

  // P2B-020: every hand built mesh that never moves is merged by material at the end of the build (`mergeStaticMeshes`), as
  // the den's (P2-119): fewer draw calls, and the merged meshes are the vertex bake's targets (walls, floor, ceiling, frames).
  const statics: THREE.Mesh[] = [];
  const mesh = (geo: THREE.BufferGeometry, mat: THREE.Material, pos: V3, opts: { cast?: boolean; receive?: boolean; rot?: V3 } = {}): THREE.Mesh => {
    geos.push(geo);
    const m = new THREE.Mesh(geo, mat);
    m.position.set(...pos);
    if (opts.rot) m.rotation.set(...opts.rot);
    m.castShadow = opts.cast ?? false;
    m.receiveShadow = opts.receive ?? true;
    root.add(m);
    statics.push(m);
    return m;
  };

  /** One axis aligned solid: collider and the matching tiled visual. Big flat walls do not cast shadows (acne under the grazing key). */
  const solid = (min: V3, max: V3, mat: THREE.Material, tag: string, surface: Surface = 'concrete', cast = false): THREE.Mesh => {
    colliders.push(boxFromBounds(min, max, { tag, surface }));
    const sx = max[0] - min[0];
    const sy = max[1] - min[1];
    const sz = max[2] - min[2];
    return mesh(tiledBox(sx, sy, sz, tileForMaterial(mat)), mat, [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2], { cast });
  };

  const T = KITCHEN.wallThickness;
  const H = KITCHEN.height;
  const VX = KITCHEN.x0 - NOREN.depth; // back of the dining room alcove behind the noren
  const navFloor: THREE.Mesh[] = [];

  // ---- Floor: tile, running through the doorway into the alcove. The box is the human navmesh floor (hidden: humans walk
  // over the drain grate); what you see is the same slab with the drain pit cut into it (P2-048).
  const floor = solid([VX, -0.3, KITCHEN.z0], [KITCHEN.x1, 0, KITCHEN.z1], tile, 'floor', 'tile');
  floor.userData['nav'] = 'floor';
  floor.visible = false;
  navFloor.push(floor);
  // P7-325: the slab is cut in plain rectangles round a 0.8 m square holding the drain pit (`floorPieces`, as the arcade's
  // P7-309): one slab with the hole in it triangulated into slivers fanning from the pit to the far corners, and the bake's
  // vertex light streaked along them.
  for (const r of floorPieces(VX, KITCHEN.x1, KITCHEN.z0, KITCHEN.z1, [DRAIN], 0.4)) {
    const holes = DRAIN.x > r.x0 && DRAIN.x < r.x1 && DRAIN.z > r.z0 && DRAIN.z < r.z1 ? [{ x: DRAIN.x, z: DRAIN.z, outline: openingShape('open_drain_pit').cut }] : [];
    mesh(holedSlab(floorSlab(r.x0, r.x1, r.z0, r.z1, -0.3, 0, holes, tileForMaterial(tile))), tile, [0, 0, 0]);
  }

  // ---- Walls. The west wall has the noren doorway; the south wall a real door opening behind the back door; the east
  // wall a gnawed mouse hole (P2-048). Walls with holes are extruded with the cut; colliders stay the plain boxes.
  const holedWall = (min: V3, max: V3, facing: '+x' | '-x' | '+z' | '-z', holes: Array<{ x: number; z: number; y: number; outline: readonly Pt[] }>, mat: THREE.Material, tag: string): void => {
    colliders.push(boxFromBounds(min, max, { tag, surface: 'concrete' }));
    // The visual starts 2 cm under the floor so a hole whose sill is on the floor never touches the slab's edge.
    mesh(holedSlab(wallSlab([min[0], min[1] - 0.03, min[2]], max, facing, holes, tileForMaterial(mat))), mat, [0, 0, 0]);
  };
  solid([VX - T, 0, KITCHEN.z0 - T], [KITCHEN.x1 + T, H, KITCHEN.z0], tileWall, 'wall_north');
  holedWall([VX - T, 0, KITCHEN.z1], [KITCHEN.x1 + T, H, KITCHEN.z1 + T], '-z', [{ x: DOOR.cx, z: KITCHEN.z1, y: 0, outline: rectOutline(DOOR.w + 0.02, DOOR.h - 0.02 + SILL_SINK, -SILL_SINK) }], tileWall, 'wall_south');
  holedWall([KITCHEN.x1, 0, KITCHEN.z0], [KITCHEN.x1 + T, H, KITCHEN.z1], '-x', [{ x: KITCHEN.x1, z: MOUSE_HOLE.z, y: 0, outline: openingShape('open_hole_plaster').cut }], tileWall, 'wall_east');
  // Behind the back door: the alley step the gap and the rusted corner look onto (wet asphalt, a sodium lit wall).
  {
    const hw = 0.95;
    const asphalt = kit.surface({ texture: 'tex_asphalt_wet', tint: 0x9aa0a8 });
    const alleyWall = kit.surface({ texture: 'tex_sewer_brick_wet', tint: 0x8a7a70 });
    const z1 = KITCHEN.z1 + T;
    mesh(tiledBox(DOOR.w + 0.02, 0.05, T, tileForMaterial(tile)), tile, [DOOR.cx, -0.025, KITCHEN.z1 + T / 2]);
    mesh(tiledBox(hw * 2, 0.05, 0.9, tileForMaterial(asphalt)), asphalt, [DOOR.cx, -0.035, z1 + 0.45]);
    mesh(tiledBox(hw * 2, 1.4, 0.1, tileForMaterial(alleyWall)), alleyWall, [DOOR.cx, 0.7, z1 + 0.95]);
    for (const sx of [-1, 1]) mesh(tiledBox(0.1, 1.4, 0.9, tileForMaterial(alleyWall)), alleyWall, [DOOR.cx + sx * (hw + 0.05), 0.7, z1 + 0.45]);
    // Alley clutter seen under the door: a crushed can and a leaf.
    mesh(new THREE.CylinderGeometry(0.033, 0.033, 0.05, 10), steel, [DOOR.cx + 0.25, 0.025, z1 + 0.3], { rot: [0.2, 0, 1.4] });
  }
  solid([KITCHEN.x0 - T, 0, KITCHEN.z0], [KITCHEN.x0, H, NOREN.z0], tileWall, 'wall_west_a');
  solid([KITCHEN.x0 - T, 0, NOREN.z1], [KITCHEN.x0, H, KITCHEN.z1], tileWall, 'wall_west_b');
  solid([KITCHEN.x0 - T, NOREN.h, NOREN.z0], [KITCHEN.x0, H, NOREN.z1], tileWall, 'wall_west_lintel');
  // The alcove: side walls, back wall, a low ceiling. A warm lit panel and a stool read as "the dining room".
  solid([VX, 0, NOREN.z0 - 0.1], [KITCHEN.x0 - T, NOREN.h + 0.3, NOREN.z0], plaster, 'alcove_n');
  solid([VX, 0, NOREN.z1], [KITCHEN.x0 - T, NOREN.h + 0.3, NOREN.z1 + 0.1], plaster, 'alcove_s');
  // P2B-020: the dining room glows a little warmer at night, so the night cook in the doorway reads as a silhouette on it.
  const dining = solid([VX - 0.1, 0, NOREN.z0 - 0.1], [VX, NOREN.h + 0.3, NOREN.z1 + 0.1], kit.surface({ texture: 'tex_wood_old', tint: 0xd8b890, emissive: 0x6a3c18, emissiveIntensity: past || day ? 0.9 : 2.6, wet: false }), 'alcove_back', 'wood');
  dining.receiveShadow = false;
  // The doorway is a real opening with a frame (P2-048): wooden jambs and head in the reveal, a worn threshold strip, so
  // the cut wall never reads as a clean hole; the alcove beyond gets a dining counter base and a bottle.
  {
    const frameWood = kit.surface({ texture: 'tex_wood_old', tint: 0x8a6a4a, wet: false });
    const jx = (KITCHEN.x0 - T + KITCHEN.x0 + 0.018) / 2;
    const jw = T + 0.018;
    for (const z of [NOREN.z0 + 0.025, NOREN.z1 - 0.025]) mesh(tiledBox(jw, NOREN.h, 0.05, tileForMaterial(frameWood)), frameWood, [jx, NOREN.h / 2, z], { cast: false });
    mesh(tiledBox(jw, 0.06, NOREN.z1 - NOREN.z0, tileForMaterial(frameWood)), frameWood, [jx, NOREN.h - 0.03, (NOREN.z0 + NOREN.z1) / 2]);
    // Threshold: 6 mm proud, worn pale in the middle where feet cross it.
    mesh(tiledBox(jw, 0.006, NOREN.z1 - NOREN.z0 - 0.1, tileForMaterial(frameWood)), frameWood, [jx, 0.003, (NOREN.z0 + NOREN.z1) / 2]);
    const worn = kit.surface({ texture: 'tex_wood_old', tint: 0xc8a882, wet: false });
    mesh(tiledBox(jw - 0.04, 0.0062, 0.28, tileForMaterial(worn)), worn, [jx, 0.0031, (NOREN.z0 + NOREN.z1) / 2 + 0.04]);
    // A dining counter's base along the alcove's back, dark lacquer with a kick strip.
    const lacquer = kit.surface({ texture: 'tex_red_lacquer', tint: 0x6a3a2a, wet: false });
    mesh(tiledBox(0.1, 0.9, NOREN.z1 - NOREN.z0 + 0.1, tileForMaterial(lacquer)), lacquer, [VX + 0.05, 0.45, (NOREN.z0 + NOREN.z1) / 2], { cast: true });
  }
  // Ceiling (no collider needed: nobody reaches it, the walls end at it). P2-175: the tubes hang 30 cm under it, so away
  // from them it got only grazing light and read as a black void from the shelves: a faint bounce keeps it grey plaster.
  const ceiling = kit.surface({ color: 0x4a4e54, roughness: 0.95, wet: false, emissive: 0x2a2d32, emissiveIntensity: 1 });
  mesh(tiledPlane(KITCHEN.x1 - KITCHEN.x0 + 0.4, KITCHEN.z1 - KITCHEN.z0 + 0.4, 1), ceiling, [0, H, 0], { rot: [HALF_PI, 0, 0], receive: false });

  await ctx.slice?.(); // P7-098: a background build spreads over frames
  // ---- Window over the sink: a steel frame with a mullion, a sill and a glass pane that shows the night (or the day) outside.
  const winTex = new THREE.DataTexture(windowPixels(variant.time, rainy), 64, 64, THREE.RGBAFormat);
  winTex.colorSpace = THREE.SRGBColorSpace;
  winTex.magFilter = THREE.LinearFilter;
  winTex.minFilter = THREE.LinearFilter;
  winTex.generateMipmaps = false;
  winTex.needsUpdate = true;
  textures.push(winTex);
  // P2-047: the night glass (bokeh city lights) filled a third of the counter view; 0.6 keeps it under the bloom knee.
  const glassMat = kit.track(new THREE.MeshStandardMaterial({ color: 0x0a0e14, map: winTex, emissiveMap: winTex, emissive: 0xffffff, emissiveIntensity: day ? 0.85 : 0.6, roughness: 0.2, metalness: 0 }));
  const glass = mesh(new THREE.PlaneGeometry(WINDOW.w, WINDOW.h), glassMat, [WINDOW.cx, WINDOW.cy, KITCHEN.z0 + 0.012], { receive: false });
  glass.rotation.y = 0;
  const fz = KITCHEN.z0 + 0.022;
  for (const [w, h, x, y] of [
    [WINDOW.w + 0.1, 0.05, WINDOW.cx, WINDOW.cy + WINDOW.h / 2 + 0.025],
    [WINDOW.w + 0.1, 0.05, WINDOW.cx, WINDOW.cy - WINDOW.h / 2 - 0.025],
    [0.05, WINDOW.h, WINDOW.cx - WINDOW.w / 2 - 0.025, WINDOW.cy],
    [0.05, WINDOW.h, WINDOW.cx + WINDOW.w / 2 + 0.025, WINDOW.cy],
    [0.03, WINDOW.h, WINDOW.cx, WINDOW.cy],
    [WINDOW.w, 0.03, WINDOW.cx, WINDOW.cy + 0.05],
  ] as Array<[number, number, number, number]>) mesh(new THREE.BoxGeometry(w, h, 0.03), steel, [x, y, fz - 0.005], { cast: false });
  mesh(new THREE.BoxGeometry(WINDOW.w + 0.2, 0.025, 0.12), steel, [WINDOW.cx, WINDOW.cy - WINDOW.h / 2 - 0.07, KITCHEN.z0 + 0.06]);
  // Rain on the glass: a few dozen drops that slide and stop (only in rain).
  const DROPS = rainy ? 46 : 0;
  const dropGeo = new THREE.PlaneGeometry(0.011, 0.028);
  geos.push(dropGeo);
  const dropMat = kit.track(new THREE.MeshBasicMaterial({ color: 0x9ab8e8, transparent: true, opacity: 0.35, depthWrite: false }));
  const drops = new THREE.InstancedMesh(dropGeo, dropMat, Math.max(1, DROPS));
  drops.count = DROPS;
  drops.frustumCulled = false;
  drops.renderOrder = 3;
  root.add(drops);
  const dropRng = createRng(404);
  const dropState = Array.from({ length: DROPS }, () => ({ x: (dropRng() - 0.5) * (WINDOW.w - 0.06), y: dropRng() * WINDOW.h, v: 0.004 + dropRng() * 0.03, s: 0.5 + dropRng() * 0.9, hold: dropRng() * 3 }));
  const dm = new THREE.Matrix4();
  const dq = new THREE.Quaternion();
  const writeDrops = (dt: number): void => {
    for (let i = 0; i < DROPS; i++) {
      const d = dropState[i];
      if (!d) continue;
      if (d.hold > 0) d.hold -= dt;
      else {
        d.y -= d.v * dt;
        if (dropRng() < 0.002) d.hold = 0.8 + dropRng() * 2;
        if (d.y < 0.02) {
          d.y = WINDOW.h - 0.02;
          d.x = (dropRng() - 0.5) * (WINDOW.w - 0.06);
        }
      }
      dm.compose(new THREE.Vector3(WINDOW.cx + d.x, WINDOW.cy - WINDOW.h / 2 + d.y, KITCHEN.z0 + 0.019), dq, new THREE.Vector3(d.s, d.s * (1 + d.v * 30), 1));
      drops.setMatrixAt(i, dm);
    }
    drops.instanceMatrix.needsUpdate = true;
  };
  writeDrops(0);

  // ---- Floor drain (the way down to the den, link den.kitchen_pipe): the `open_drain_pit` prefab under its grate in a real
  // hole in the floor (P2-048), placed with the props below.

  // ---- Floor patches for footstep noise: a cloth mat at the back door, cardboard under the sacks (quiet), tile everywhere else (loud).
  for (const p of FLOOR_SURFACES) {
    const w = p.max[0] - p.min[0];
    const d = p.max[1] - p.min[1];
    const mat = p.surface === 'cloth' ? matMat : cardboard;
    colliders.push(boxFromBounds([p.min[0], 0, p.min[1]], [p.max[0], 0.012, p.max[1]], { tag: p.id, surface: p.surface }));
    const m = mesh(tiledBox(w, 0.012, d, tileForMaterial(mat)), mat, [(p.min[0] + p.max[0]) / 2, 0.006, (p.min[1] + p.max[1]) / 2]);
    m.receiveShadow = true;
    if (p.surface === 'cloth') {
      // A woven doormat: a darker bound edge along the long sides; mud, a trodden path and frayed ends are a prefab (below).
      for (const sz of [-1, 1]) mesh(tiledBox(w, 0.0132, 0.022, tileForMaterial(matMud)), matMud, [(p.min[0] + p.max[0]) / 2, 0.006, (p.min[1] + p.max[1]) / 2 + (sz * (d - 0.022)) / 2]);
    }
  }

  await ctx.slice?.(); // P7-098: a background build spreads over frames
  // ---- Props: every placement goes through one batch (instanced when repeated, merged otherwise).
  const batch = new PropBatch(propKit, { origin: [VX, KITCHEN.z0], cell: 20 });
  const place: Placement[] = [];
  const at = (id: string, x: number, y: number, z: number, yaw = 0, extra: Partial<Placement> = {}): void => {
    place.push({ id, pos: [x, y, z], yaw, ...extra });
  };
  // Architecture.
  at('kit_counter_a', (COUNTER_A.x0 + COUNTER_A.x1) / 2, 0, (COUNTER_A.z0 + COUNTER_A.z1) / 2);
  at('kit_counter_b', (COUNTER_B.x0 + COUNTER_B.x1) / 2, 0, (COUNTER_B.z0 + COUNTER_B.z1) / 2);
  at('kit_range', (RANGE.x0 + RANGE.x1) / 2, 0, (RANGE.z0 + RANGE.z1) / 2);
  at('kit_hood', (RANGE.x0 + RANGE.x1) / 2, 0, KITCHEN.z0);
  at('kit_island', (ISLAND.x0 + ISLAND.x1) / 2, 0, (ISLAND.z0 + ISLAND.z1) / 2);
  at(past ? 'kit_fridge_old' : 'kit_fridge', (FRIDGE.x0 + FRIDGE.x1) / 2, 0, FRIDGE_CZ, -HALF_PI);
  at('kit_spice_shelf', SHELF.cx, 0, KITCHEN.z0);
  at('kit_back_door', DOOR.cx, 0, KITCHEN.z1, Math.PI);
  at('kit_door_mat_wear', (DOOR_MAT.x0 + DOOR_MAT.x1) / 2, 0, (DOOR_MAT.z0 + DOOR_MAT.z1) / 2);
  // Openings (P2-048): the drain pit under its grate, the gnawed mouse hole in the east wall.
  at('open_drain_pit', DRAIN.x, 0, DRAIN.z);
  at('open_hole_plaster', MOUSE_HOLE.x, 0, MOUSE_HOLE.z, -HALF_PI);
  at('shelf_metal', RACK.cx, 0, RACK.cz, -HALF_PI);
  // The range: two stock pots on the back burners.
  // P2-067: the pots stand 5 cm forward of the burners' centres so the steel back shelf behind them is clear for route 1.
  at('kit_pot_open', -0.02, 0.984, POT_Z);
  at('kit_pot_lid', 0.52, 0.984, POT_Z, 0.5, { scale: 0.92 });
  at('kit_ladle', 0.72, RANGE_H + 0.32, -1.86, 0.2);
  // Counters and the island: bowls, the pass, the chashu, menma and scallions.
  at('kit_bowl_stack', 1.05, COUNTER_H, -1.62);
  at('kit_bowl_stack', 1.2, COUNTER_H, -1.66, 0.5, { scale: 0.9 });
  at('kit_rice_cooker', 1.58, COUNTER_H, -1.72, 0.4);
  at('kit_ladle', 1.9, COUNTER_H, -1.55, 0.6);
  // P2-067: clear of where route 2 drops off the fridge top onto counter B (x 2.25, z -1.48).
  at('kit_scallion', 2.38, COUNTER_H, -1.86, 0.3);
  at('kit_chashu_tray', 0.2, COUNTER_H, 0.42, 0.1);
  at('kit_menma_jar', -0.45, COUNTER_H, 0.55);
  at('kit_menma_jar', -0.32, COUNTER_H, 0.5, 0.8);
  at('kit_scallion', 0.6, COUNTER_H, 0.62, 1.1);
  at('bowl_ramen', 0.5, COUNTER_H, 0.3, 0.2);
  at('chopsticks', 0.45, COUNTER_H, 0.5, 0.5);
  at('kit_scallion', -1.0, COUNTER_H, -1.55, 0.2, { scale: 0.9 });
  at('chopsticks', -0.55, COUNTER_H, -1.5, 1.2);
  at('bottle_cap', -0.78, COUNTER_H, -1.62, 0, { tint: 0xe2382b });
  at('rubber_band', -0.5, COUNTER_H, -1.7, 0.7);
  at('kit_bowl_stack', -0.35, COUNTER_H, 0.3, 0.3);
  // The steel shelving unit on the east wall: bowls and jars on its boards (boards at 0.12, 0.5, 0.88, 1.26, 1.64).
  at('kit_bowl_stack', 2.3, 0.507, 0.1, 0.3);
  at('kit_bowl_stack', 2.3, 0.507, 0.35, 0.9, { scale: 0.9 });
  at('kit_menma_jar', 2.25, 0.887, 0.0);
  at('kit_menma_jar', 2.25, 0.887, 0.2, 0.7);
  at('kit_menma_jar', 2.25, 0.887, 0.4, 1.4);
  at('kit_bowl_stack', 2.3, 1.267, 0.2);
  at('kit_scallion', 2.3, 0.127, 0.3, 0.3);
  // Floor level: pantry sacks, dish rack, bin, mop bucket and mop, clogs, traps.
  at('kit_sacks', (SACKS.x0 + SACKS.x1) / 2, 0, (SACKS.z0 + SACKS.z1) / 2, 0);
  at('kit_dish_rack', DISH_RACK.x, 0, DISH_RACK.z);
  at('trash_bin', BIN.x, 0, BIN.z);
  at('bucket', MOP_BUCKET.x, 0, MOP_BUCKET.z, 0.6);
  at('kit_mop', KITCHEN.x0 + 0.01, 0, 1.25, HALF_PI);
  // P7-259: the prefab is the pair (one on its side, its partner upright behind the plank).
  at('kit_clog', CLOG.x, 0, CLOG.z - 0.12);
  if (!past) {
    at('cage_trap', 1.45, 0, 0.95, 1.2);
    at('glue_trap', -1.95, 0, -1.2, 0.3);
    at('glue_trap', 1.2, 0, -1.2, 1.6);
    at('glue_trap', -0.15, 0, 1.2, 0.2);
  } else {
    at('kit_kitten_basket', KITTEN_BASKET.x, 0, KITTEN_BASKET.z, 0.5);
    // P4-011: the cook's low step in front of the sink (the kitten hops onto it).
    at('kit_step_board', STEP_BOARD.x, 0, STEP_BOARD.z, 0);
  }
  // P7-287: the back door corner (a broom hung east of the frame, a sack of rice west of it): `dressing.ts`.
  place.push(...KITCHEN_DRESS_PLACEMENTS);
  at('stool_round', VX + 0.3, 0, 0.55, 0.4);
  at('bottle_beer', VX + 0.48, 0, NOREN.z0 + 0.18, 0);
  // Clutter: seeded scatter of the kitchen theme over the free floor.
  const scattered = scatter({ seed: past ? 'kitchen_past' : 'kitchen_present', area: { min: [KITCHEN.x0 + 0.08, KITCHEN.z0 + 0.08], max: [KITCHEN.x1 - 0.08, KITCHEN.z1 - 0.08] }, theme: 'kitchen', density: past ? 2.4 : 4.4, avoid: SCATTER_AVOID, avoidMargin: 0.06 });
  // P4-011: nothing under the past's step board (the present's scatter is untouched).
  const onBoard = (c: { pos: readonly number[] }): boolean => Math.abs((c.pos[0] ?? 0) - STEP_BOARD.x) < STEP_BOARD.w / 2 + 0.06 && Math.abs((c.pos[2] ?? 0) - STEP_BOARD.z) < STEP_BOARD.d / 2 + 0.06;
  const clutter = past ? scattered.filter((c) => !onBoard(c)) : scattered;
  const split = splitScatter(clutter);
  // P2B-029: the caps, butts, receipts and bands react to the rat (their own instanced set, out of the batch), plus two hand
  // placed clusters on the open tile north of the drain (dropped change and receipts the rat walks through on its way out).
  const loose = splitClutter(split.props);
  place.push(...loose.rest);
  const reactive = [...loose.reactive, ...(past ? [] : [...clutterCluster('kitchen_coins', 'coins', KITCHEN_CLUSTERS.coins), ...clutterCluster('kitchen_receipts', 'receipts', KITCHEN_CLUSTERS.receipts, 0.09)])];
  const clutterSet = new ClutterSet(propKit, eraFilter(reactive, past ? 'past' : 'present', (id) => propKit.def(id)), { seed: past ? 'kitchen_past' : 'kitchen_present' });
  for (const g of clutterSet.groups.values()) root.add(g);
  disposers.push(() => clutterSet.dispose());
  const placed = eraFilter(place, past ? 'past' : 'present', (id) => propKit.def(id));
  batch.placeAll(placed);
  await batch.prebuild(ctx.slice);
  const built = await batch.buildSliced(ctx.slice); // P7-272: the merge spread over frames in a background build
  // Matte steel (STYLE_BIBLE texture rule): the table's 0.8 metalness mirrors the dark room and turns every counter black, so the kitchen's steel is about half metal with a soft grain, reflecting the interior environment (two fluorescent strips) instead of the street neon.
  const steelProp = propKit.material('steel') as THREE.MeshStandardMaterial;
  // P2B-020: more metal and a finer grain (the packed brushed roughness field still varies it), so the counters, the range
  // and the fridge catch the tubes and the pilot as streaks on steel instead of reading as dark planks.
  // P4-026: thirty years ago the steel was older and scrubbed dull (the polished metal read as dark wood grain under the sepia).
  const steelSpec = past ? PAST_STEEL : STEEL;
  steelProp.metalness = steelSpec.metalness;
  steelProp.roughness = steelSpec.roughness;
  steelProp.normalScale.set(0.08, 0.08);
  const steelWet = steelProp.userData['wet'] as { spec: { dryRoughness: number } } | undefined;
  if (steelWet) steelWet.spec.dryRoughness = steelSpec.roughness;
  if (past) {
    // Under the sepia the brushed map's streaks read as dark wood grain on every counter, and the fronts (facing away from
    // the overhead key) sank to one dark brown: the old steel is plain scrubbed metal (no streak map) with a faint self lift.
    for (const m of [steelProp, steel]) {
      m.map = null;
      m.color.setHex(PAST_STEEL.color);
      // The interior room's fluorescent strips mirrored in it burned the counter tops white without the map.
      m.envMapIntensity = PAST_STEEL.env;
      m.needsUpdate = true;
    }
  }
  root.add(built.group);
  colliders.push(...built.colliders);
  disposers.push(() => built.dispose());

  // ---- Knockable spice jars on the lower board: dynamic props that rock when the rat bumps them and ring when they fall onto the steel.
  const props: PropSpec[] = [];
  JAR_IDS.forEach((id, i) => {
    // P2-067: west of the middle of the board, so route 1's ledge grab onto its east end (x -0.55) lands clear of them.
    const x = SHELF.cx - 0.05 + i * 0.07;
    props.push({ id: `jar_${i}`, shape: 'cylinder', half: [0.03, 0.05, 0.03], pos: [x, SHELF.lowTop + 0.052, KITCHEN.z0 + SHELF.depth / 2 - 0.005], mass: 0.04, mesh: propKit.object(id) });
  });

  // ---- P2-067 route 2: the fridge's power conduit (a balance line, layout.ts CONDUIT), a grey steel flex conduit lying on the
  // rack's top board, clipped to its north east post, rising across the gap and lying on the fridge top into the compressor
  // grille at the back. Ribs every 3 cm (the flex), a clip on the post, a strain relief where it goes into the fridge.
  {
    const cb = new PartBuilder();
    const [fx, fy, fz] = CONDUIT.from;
    const [tx, ty, tz] = CONDUIT.to;
    const back: V3 = [tx, ty, FRIDGE.z0 + 0.12];
    const pts: V3[] = [[fx, fy, RACK.z1 - 0.3], [fx, fy, fz], [tx, ty, tz], back];
    cb.tube('steel', 0x7c828a, pts, CONDUIT.r, undefined, 7, 40);
    for (let k = 0; k + 1 < pts.length; k++) {
      const a = pts[k] as V3;
      const b = pts[k + 1] as V3;
      const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      const pitch = Math.atan2(b[1] - a[1], Math.abs(b[2] - a[2]));
      for (let u = 0.015; u < len; u += 0.03) {
        const t = u / len;
        cb.torus('steel', 0x6a7078, CONDUIT.r, 0.0018, { at: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t], rot: [pitch, 0, 0] }, 4, 10);
      }
    }
    // The clip round the rack's north east post (x 2.485, z -0.235) holding the conduit 8 cm off it.
    cb.box('steel', 0x4a4e56, [0.075, 0.012, 0.012], { at: [fx + 0.045, fy + 0.004, RACK.z0 + 0.015] });
    cb.torus('steel', 0x4a4e56, CONDUIT.r + 0.002, 0.002, { at: [fx, fy, RACK.z0 + 0.015] }, 4, 10);
    // Strain relief and a dusty grille square at the back of the fridge top.
    cb.cyl('rubber', 0x1c1e22, CONDUIT.r + 0.004, CONDUIT.r + 0.004, 0.03, { at: [back[0], back[1], back[2] + 0.015], rot: [HALF_PI, 0, 0] }, 10);
    cb.box('steel', 0x3a3e44, [0.3, 0.006, 0.1], { at: [(FRIDGE.x0 + FRIDGE.x1) / 2, FRIDGE.height + 0.003, FRIDGE.z0 + 0.07] });
    for (const [mat, geo] of cb.build()) mesh(geo, propKit.material(mat), [0, 0, 0], { cast: true, receive: true });
  }

  await ctx.slice?.(); // P7-098: a background build spreads over frames
  // ---- Decals (the delivered grime art): broth, mop arcs, clog prints, rings, receipts, wall grime.
  const decals = new DecalBatch(20, [VX, KITCHEN.z0]);
  const d = (id: string, x: number, z: number, yaw: number, scale = 1, y = 0): DecalPlacement => ({ id, pos: [x, y, z], yaw, scale, orient: 'ground' });
  // The scatter's grime smudges are cut to half size here: at full size they read as black ink splats on the pale tile.
  decals.addAll(split.decals.map((it) => d(it.id, it.pos[0], it.pos[2], it.yaw, it.id === 'decal_grime_smudge' ? it.scale * 0.5 : it.scale)));
  decals.addAll([
    d('decal_broth_spill', 0.1, -1.0, 0.4, 1.0),
    // P2-088: was at (1.7, -1.05), running into the fridge slot: from a rat hiding there the glossy broth filled half the view.
    d('decal_broth_spill', 1.48, -1.22, 2.0, 0.7),
    // A greasy rub mark where rats squeeze in and out of the fridge slot (real rats leave these at every run). It also keeps
    // the pale tile under the camera of a rat hiding in the pocket from reading near white under the low follow fill.
    d('decal_grime_smudge', FRIDGE.x0 - 0.04, FRIDGE_CZ + 0.03, 1.6, 0.36),
    // P4-049: off the drain pit (it lay over the open grate: water floating on a hole), still beside the drain's puddles.
    d('decal_mop_streaks', -1.68, 1.2, 0.5, 0.6),
    d('decal_mop_streaks', 0.9, -0.55, 1.9, 0.55),
    d('decal_clog_prints', 0.1, -0.2, 1.0, 1.0),
    d('decal_water_ring', 0.3, 0.2, 0.2, 1.0),
    d('decal_water_ring', -2.0, -1.0, 1.1, 1.2),
    d('decal_receipt_crumpled', -0.4, 1.4, 0.4, 1.0),
    d('decal_receipt_crumpled', 1.9, -0.2, 1.4, 0.9),
    d('decal_cigarette_butts', 0.8, 1.9, 0.3, 0.8),
    d('decal_puddle_oil', 0.4, -0.95, 0.9, 0.6),
  ]);
  const wallDecal = (id: string, x: number, y: number, z: number, yaw: number, scale: number): DecalPlacement => ({ id, pos: [x, y, z], yaw, scale, orient: 'wall' });
  decals.addAll([
    wallDecal('decal_rust_streak', -0.25, 1.1, KITCHEN.z0 + 0.004, 0, 1.2),
    wallDecal('decal_torn_flyer', KITCHEN.x1 - 0.004, 1.25, 1.0, -HALF_PI, 0.7),
    wallDecal('decal_rust_streak', -2.4, 0.8, KITCHEN.z0 + 0.004, 0, 1.2),
  ]);
  const decalsBuilt = decals.build();
  root.add(decalsBuilt.group);
  disposers.push(() => decalsBuilt.dispose());
  wind.addFlyers(decalsBuilt.group);

  // ---- Puddles: wet floor by the mop bucket and under the drain, a leak in front of the range. P2B-008: one puddle set on
  // the one floor plane, so High renders ONE planar reflection for all of them (each `createPuddle` was its own 1024 px
  // Reflector, a whole scene render each).
  const puddleSpots: PuddleSpot[] = [
    { x: -1.75, z: 1.35, rx: 0.34, rz: 0.2, seed: 3.3 },
    { x: -1.25, z: 0.55, rx: 0.16, rz: 0.1, seed: 5.2 },
  ];
  // P2B-020: the mop's wet trail off the bucket (STYLE_BIBLE: wet floor near the mop bucket), clear of the drain and the rack.
  if (!past) puddleSpots.push({ x: 0.5, z: -0.95, rx: 0.22, rz: 0.13, seed: 8.1 }, { x: -2.0, z: 1.02, rx: 0.2, rz: 0.11, seed: 6.4, yaw: 0.6 }, { x: -2.22, z: 1.3, rx: 0.13, rz: 0.08, seed: 9.7, yaw: 1.2 });
  {
    // P2B-020: darker water (wet tile darkens) and a smoother film, so the tubes and the pilot mirror in it as streaks.
    const p = createPuddleSet(ctx.quality, puddleSpots, { y: 0.003, tint: past ? 0x5c6c7c : 0x2c3640 });
    if (!past && p.material instanceof THREE.MeshStandardMaterial) {
      p.material.roughness = 0.12;
      const wet = p.material.userData['wet'] as { spec: { dryRoughness: number; wetRoughness: number } } | undefined;
      if (wet) {
        wet.spec.dryRoughness = 0.12;
        wet.spec.wetRoughness = 0.1;
      }
    }
    root.add(p);
    geos.push(p.geometry);
    const r = p as THREE.Mesh & { dispose?: () => void };
    if (typeof r.dispose === 'function') disposers.push(() => r.dispose?.());
  }

  // P2-088: 0.8 still read like a lit room (rk_rain_* 0.24 to 0.31).
  const KITCHEN_NIGHT_EXPOSURE = 0.7;
  // Tube candela at night (P2-088: 7.5 lit the pale tile like a day room; the day and the past keep 7.5).
  const TUBE_CD = past || day ? 7.5 : 5.5;
  await ctx.slice?.(); // P7-098: a background build spreads over frames
  // ---- Light. Motivated practicals (STYLE_BIBLE): two cool tubes, the range pilot, the fridge glow, the exit sign, the window and the alley.
  const addLight = (pos: V3, color: number, intensity: number, distance: number, minOn = 0.9): THREE.PointLight => {
    const light = new THREE.PointLight(color, intensity, distance, 1.7);
    light.position.set(...pos);
    root.add(light);
    practicals.push({ light, lightBase: intensity, minOn });
    return light;
  };
  const housing = kit.surface({ color: 0x2c3036, roughness: 0.6, metalness: 0.4, wet: false });
  const tubeAt = (x: number, z: number, flicker: number): void => {
    // P2B-020: each tube has its own glass (one shared material made the healthy tube stutter with the failing one).
    const tubeGlass = kit.track(new THREE.MeshStandardMaterial({ color: 0x20262e, emissive: past ? 0xdcecff : 0xd6f6f2, emissiveIntensity: 2.4, roughness: 0.4 }));
    mesh(new THREE.BoxGeometry(1.25, 0.04, 0.14), housing, [x, H - 0.05, z]);
    mesh(new THREE.CylinderGeometry(0.018, 0.018, 1.2, 8), tubeGlass, [x, H - 0.085, z], { rot: [0, 0, HALF_PI], receive: false });
    for (const s of [-1, 1]) mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.09, 4), housing, [x + s * 0.5, H - 0.015, z]);
    const light = new THREE.PointLight(past ? 0xffe2b0 : KITCHEN_LIGHT_COLORS.tube, TUBE_CD, 6.5, 1.6);
    light.position.set(x, H - 0.3, z);
    root.add(light);
    const practical: Practical = { light, lightBase: TUBE_CD, material: tubeGlass, emissiveBase: 2.4, minOn: 0.9 };
    practicals.push(practical);
    tubes.push({ practical, flicker });
  };
  tubeAt(-0.9, -0.3, 0);
  tubeAt(1.0, 0.95, 1);
  // The range pilot glow. P2-047: 15 cm over the range top at 1.6 cd it burnt a rat on the stove white; 30 cm up and dimmer
  // it is a cool pool on the plate.
  addLight([0.25, 1.25, -1.36], past ? 0x58a8ff : KITCHEN_LIGHT_COLORS.pilot, 0.7, 1.8);
  // The warm pool on the floor in front of the fridge slot: low and 30 cm out. At 12 cm in front of the kickplate (before P2-071)
  // it burnt a blown disc onto the fridge front right beside the camera of a rat tucked in the pocket; inside the pocket it lit the
  // hidden rat to BRIGHT.
  // P2-047: as a point light 4 cm over the floor it burnt a blown disc into the tiles in front of the slot (three clamps the
  // falloff at 1 / 0.01, a hundred times the light), lit the rat at the slot BRIGHT, and at 22 cm it put a hot spot on the
  // counter side next to the fridge. Now a soft dim cone 30 cm up pointing at the floor: a warm pool in front of the slot
  // that never reaches a wall or a cabinet (at 0.8 cd the pale tile under the camera of a rat in the slot read near white).
  // P2-088: the slot itself now glows from additive haze and a tucked strip in the pocket (props.ts); this cone is a small
  // warm pool on the tile in front of the slot, 15 cm wide, ending 15 cm short of the kickplate (the tile a hiding rat's camera sees).
  const FRIDGE_GLOW = 0.3;
  const fridgeGlow = new THREE.SpotLight(past ? 0xff9a3c : KITCHEN_LIGHT_COLORS.fridge, FRIDGE_GLOW, 0.9, 0.45, 0.9, 1.7);
  fridgeGlow.position.set(FRIDGE.x0 - 0.3, 0.3, FRIDGE_CZ);
  fridgeGlow.target.position.set(FRIDGE.x0 - 0.32, 0, FRIDGE_CZ);
  fridgeGlow.castShadow = false;
  root.add(fridgeGlow, fridgeGlow.target);
  practicals.push({ light: fridgeGlow, lightBase: FRIDGE_GLOW, minOn: 0.9 });
  addLight([DOOR.cx, 2.1, KITCHEN.z1 - 0.2], past ? 0xff3a2a : KITCHEN_LIGHT_COLORS.exit, 1.0, 2.2);
  const windowLight = addLight([WINDOW.cx, WINDOW.cy + 0.2, KITCHEN.z0 + 0.9], day ? 0xdfe8f0 : 0x7fb4ff, day ? 3.5 : 2.4, 3.6);
  // P2B-024 light shafts (render only): the street light through the window over the sink, slanting down over counter A
  // onto the floor (the counter stops its lower half), and the amber fan out of the fridge slot along the tile.
  // P2B-025: steam off the broth in the open stock pot, and wisps leaking round the lid of the other one on the range (one
  // steam pool, lit by the tubes, the pilot and the window). It rises into the hood.
  const POT_TOP = 0.984 + 0.34;
  const steam: SteamEmitter[] = [
    { id: 'pot_open', pos: [-0.02, POT_TOP - 0.02, POT_Z], count: 16, period: 3.8, rise: 0.6, drift: [0.04, 0, 0.12], spread: 0.11, size: [0.12, 0.5], opacity: 0.5, albedo: 0xe4e0d8 },
    { id: 'pot_lid', pos: [0.52 + 0.14, POT_TOP - 0.01, POT_Z + 0.05], count: 6, period: 3.2, rise: 0.4, drift: [0.06, 0, 0.08], spread: 0.04, size: [0.06, 0.28], opacity: 0.3, albedo: 0xe4e0d8 },
  ];
  const volumes: LightVolume[] = [
    { id: 'kitchen_window', ...KITCHEN_VOLUMES.window, color: day ? 0xdfe8f0 : KITCHEN_VOLUMES.window.color, from: [WINDOW.cx, WINDOW.cy, KITCHEN.z0 + 0.03], half: [WINDOW.w / 2 - 0.03, WINDOW.h / 2 - 0.03], light: windowLight, lightBase: day ? 3.5 : 2.4 },
    { id: 'kitchen_fridge_gap', ...KITCHEN_VOLUMES.fridge, from: [FRIDGE.x0 + 0.03, 0.045, FRIDGE_CZ], light: fridgeGlow, lightBase: FRIDGE_GLOW },
  ];
  // The alley's sodium lamp is outside, behind the door: it lights the alley step seen under the door and leaks onto the
  // kitchen floor in front of it (point lights cast no shadow here), instead of burning a hot spot on the door.
  // P2-088: its 1.9 m reach got to the island's steel doors and put a warm glint on them (M02_05, m02_beat4_clang); 1.35 m
  // still lights the step and the mat in front of the door.
  // P4-026: on the past's rainy day (M24) it is grey daylight under the door, not the sodium lamp.
  const greyDay = past && day;
  addLight([DOOR.cx + 0.2, 0.32, KITCHEN.z1 + 0.55], greyDay ? 0xdfe6ee : 0xff9e3d, greyDay ? 5.0 : 2.6, greyDay ? 1.7 : 1.35);
  addLight([VX + 0.25, 1.3, (NOREN.z0 + NOREN.z1) / 2], 0xffb061, 1.0, 2.6);
  // P2B-020 bake fills (render only: no light gem, no probes, no GPU cost; `addBakeFill`): the spill of the practicals a
  // player reads the room by, onto the walls and the floor. Rebake after changing any (bakelight.mjs ramen_kitchen --time night).
  if (!past) {
    const fills: ReadonlyArray<readonly [V3, BakeFill]> = [
      // The pilot's blue on the tile behind the range.
      [[0.25, 1.15, KITCHEN.z0 + 0.25], { color: KITCHEN_LIGHT_COLORS.pilot, intensity: 1.2, distance: 1.4, decay: 1.7 }],
      // The amber leak on the tile in front of the fridge slot.
      [[FRIDGE.x0 - 0.12, 0.06, FRIDGE_CZ], { color: KITCHEN_LIGHT_COLORS.fridge, intensity: 0.7, distance: 0.9, decay: 1.7 }],
      // The exit sign's red down the wall and the door frame round the back door.
      [[DOOR.cx, 1.75, KITCHEN.z1 - 0.35], { color: KITCHEN_LIGHT_COLORS.exit, intensity: 3.0, distance: 2.2, decay: 1.7 }],
      // The dining room's warm lamp on the alcove's walls and floor: the lit frame the night cook stands against.
      [[VX + 0.35, 0.9, (NOREN.z0 + NOREN.z1) / 2], { color: 0xffa04a, intensity: 1.6, distance: 1.6, decay: 1.7 }],
    ];
    for (const [pos, fill] of fills) addBakeFill(root, pos, fill);
  }

  await ctx.slice?.(); // P7-098: a background build spreads over frames
  // ---- Signage (needs a DOM canvas; skipped in Node tests). Every text is from the word list.
  const signs: SignBuild[] = [];
  if (hasDom) {
    await ensureSignageFonts();
    for (const s of KITCHEN_SIGNS) {
      await ctx.slice?.(); // P7-442: a sign a frame (each paints a canvas)
      const b = buildSign(s.spec, kit);
      b.group.position.set(...s.pos);
      b.group.rotation.y = s.yaw;
      root.add(b.group);
      signs.push(b);
      if (b.practical) practicals.push(b.practical);
      if (s.id === 'noren') {
        // P2B-027 (P7-090): the kitchen side of the noren was a stiff flat panel; it is three split cloth strips now (one
        // mesh, its rod and hooks in it), dyed like the arcade side (indigo, white letters; its white top hid the letters),
        // lit from the dining room behind, breathing in the draught.
        const c = clothNorenFromSign(b.group, s.spec.width, s.spec.height, { panels: 3, gap: 0.014, fold: 0.008, seed: 5, v: [0.11, 0.89], rod: { overhang: 0.05, wall: 0.06, uv: [0.03, 0.2], shade: 0.35 } });
        if (c) {
          wind.adoptMesh(c.noren.mesh, c.noren.pieces);
          disposers.push(() => c.noren.dispose());
        }
      }
    }
  }

  // P2B-020: merge the static hand built meshes by material (walls, floor, ceiling, frames, the alcove, the alley step).
  await ctx.slice?.(); // P7-442: the merge on a frame of its own (the build's tail was 49 ms on a phone at 4x)
  {
    const merged = mergeStaticMeshes(root, statics, 'kitchen_static');
    geos.push(...merged.geos);
  }

  // ---- Anchors, camera poses.
  const anchors: BuiltRegion['anchors'] = {};
  for (const [name, a] of Object.entries(KITCHEN_ANCHORS)) anchors[name] = { pos: new THREE.Vector3(...a.pos), yaw: a.yaw, ...(a.pitch !== undefined ? { pitch: a.pitch } : {}) };
  const pose = (pos: V3, target: V3): CameraPose => ({ pos, target });
  const cameraPoses: BuiltRegion['cameraPoses'] = {
    overview: pose([0.3, 2.7, 1.8], [0, 0, -0.4]),
    drain: pose([-0.6, 0.2, 1.6], [-1.3, 0.1, 0.8]),
    fridge: pose([1.0, 0.18, -0.2], [2.1, 0.1, -1.05]),
    counter: pose([-1.2, 0.2, -0.5], [-1.1, 0.7, -1.4]),
    stove: pose([0.1, 1.05, -1.0], [0.25, 1.0, -1.7]),
    back_door: pose([0.6, 0.2, 0.9], [0.1, 0.15, 1.9]),
  };

  // P2B-018: the kitchen's ambience (fridge, pot, rain on the window, tube, fan, cooler, a far dish) is in src/data/ambience.json.

  // P2B-026 living world (`src/render/lightMotion.ts`): the failing tube's stutter is drawn photosensitive safe (two dips
  // 0.37 s apart instead of a 10 Hz flicker; steady with the no flashing setting or reduced motion). The light gem keeps
  // reading the old stutter (`tubeStutterStealth`), so stealth is unchanged.
  const motion = lightMotionFor(root);
  let tubeScale = 1;
  const drawTube = (p: Practical, f: number): void => {
    if (p.light && p.lightBase !== undefined) p.light.intensity = p.lightBase * practicalLevel(p, tubeScale) * f;
    if (p.material && p.emissiveBase !== undefined) p.material.emissiveIntensity = p.emissiveBase * practicalLevel(p, tubeScale) * (0.35 + 0.65 * f);
  };
  for (const tb of tubes) if (tb.flicker) motion.addFlicker({ id: 'kitchen_tube', kind: 'tube', seed: 0, apply: (sm) => drawTube(tb.practical, sm.level) });
  let lastDrops = 0;
  const update = (t: number, _dt: number, look: ResolvedLook): void => {
    const level = look.lighting.practicals;
    tubeScale = level;
    // Tubes: the second one stutters now and then (a failing starter); the healthy one only hums.
    motion.update(t);
    for (const tb of tubes) {
      const p = tb.practical;
      if (tb.flicker) {
        if (p.light && p.lightBase !== undefined) setStealthIntensity(p.light, p.lightBase * practicalLevel(p, level) * tubeStutterStealth(t));
      } else drawTube(p, 0.985 + 0.015 * Math.sin(t * 100));
    }
    // The window light shivers with the rain; the day light is steady.
    windowLight.intensity = (day ? 3.5 : 2.4) * practicalLevel({ minOn: 0.9 }, level) * (rainy ? 0.9 + 0.1 * Math.sin(t * 7.3) * Math.sin(t * 3.1) : 1);
    fridgeGlow.intensity = FRIDGE_GLOW * practicalLevel({ minOn: 0.9 }, level) * (0.92 + 0.08 * Math.sin(t * 2.2));
    if (DROPS > 0 && t - lastDrops > 0.05) {
      writeDrops(Math.min(0.2, t - lastDrops));
      lastDrops = t;
    }
    // P2B-027: the noren breathes in the draught from the dining room (the region's wind).
    wind.update(t);
  };

  return {
    id: 'ramen_kitchen',
    root,
    colliders,
    navSources: navFloor,
    anchors,
    cameraPoses,
    climbables: KITCHEN_CLIMBABLES,
    poles: KITCHEN_POLES,
    balanceLines: KITCHEN_BALANCE,
    squeezeGaps: [FRIDGE_GAP],
    hideSpots: KITCHEN_HIDE_SPOTS,
    // P2B-018 (P2B-015 foley spots): the claws splash in the puddles and ring on the floor drain's grate; foley only, the
    // floor collider and the noise stay tile.
    foleySpots: [
      ...puddleSpots.map((p) => ({ x: p.x, z: p.z, rx: p.rx * 0.85, rz: p.rz * 0.85, surface: 'water' as const })),
      { x: DRAIN.x, z: DRAIN.z, rx: DRAIN.size / 2, rz: DRAIN.size / 2, surface: 'metal' as const },
    ],
    // P2-172: the dining room doorway is 0.9 m wide: walking out anywhere across it takes the link.
    linkRadius: { noren_doorway: 0.45 },
    props,
    // P2B-013: a small tiled steel room.
    reverb: 'kitchen',
    indoor: true,
    env: 'interior',
    // P2B-024: the window shaft and the fridge slot's fan, with dust motes (Medium and High).
    volumes,
    // P2B-026: the failing tube's stutter (photosensitive safe, steady when calm).
    lightMotion: motion,
    wind,
    steam,
    // P2B-028: cockroaches on the tile, resting along the counter fronts, the bin, the sacks and the west wall; they keep
    // off the glue traps, Kobu's trap and the drain.
    clutter: clutterSet,
    creatures: {
      roaches: [
        {
          id: 'kitchen_floor',
          y: 0,
          min: [KITCHEN.x0, KITCHEN.z0],
          max: [KITCHEN.x1, KITCHEN.z1],
          count: 6,
          homes: [[-1.55, COUNTER_A.z1 + 0.07], [1.75, COUNTER_B.z1 + 0.07], [BIN.x + 0.2, BIN.z - 0.2], [SACKS.x0 - 0.08, SACKS.z0 + 0.1], [RACK.x0 - 0.06, RACK.z1 + 0.12], [KITCHEN.x0 + 0.12, 0.3]],
          avoid: [
            { c: [-1.95, -1.2], r: 0.14 },
            { c: [1.2, -1.2], r: 0.14 },
            { c: [-0.15, 1.2], r: 0.14 },
            { c: [M07_TRAP.x, M07_TRAP.z], r: 0.16 },
            { c: [DRAIN.x, DRAIN.z], r: 0.2 },
          ],
        },
      ],
    },
    // P2-047: the pale tile under two tubes read near day bright at night (mean luminance 0.30, STYLE_BIBLE wants 0.10 to
    // 0.25): a lower night exposure keeps the warm pools and the dark under the counters. Render only (stealth unchanged).
    // P2-088: 0.7 with the dimmer tubes and greyer tile puts the views at 0.15 to 0.25.
    ...(past ? {} : { exposureBoost: KITCHEN_NIGHT_EXPOSURE }),
    // P2B-020 look pass (render only, STYLE_BIBLE "Ramen kitchen"): contact shade under the counters and props, a cool dark
    // haze, the flat environment light lowered so the tube pools and the practicals' spill read. None of it feeds the gem.
    aoScale: KITCHEN_LOOK.aoScale,
    look: KITCHEN_LOOK.look,
    bakeLook: KITCHEN_LOOK.bake,
    practicals,
    shadow: { center: new THREE.Vector3(0, 0, 0), halfSize: 5, follow: true },
    groundY: 0,
    debugCommand: (cmd) => {
      if (cmd === 'hideSpots') return KITCHEN_HIDE_SPOTS;
      // The small things (caps, scallions, bowls, jars, scatter clutter) with their positions: the views check there are some within 2 m of the rat.
      if (cmd === 'kitchenSmall') return [...placed.filter((p) => propKit.def(p.id).family === 'small').map((p) => [p.id, ...p.pos]), ...props.map((p) => [p.id, ...p.pos])];
      if (cmd !== 'kitchenInfo') return undefined;
      return { era: variant.era, time: variant.time, weather: variant.weather, rice_cooker: placed.some((p) => p.id === 'kit_rice_cooker'), kitten_basket: placed.some((p) => p.id === 'kit_kitten_basket'), fridge: placed.find((p) => p.id.startsWith('kit_fridge'))?.id, placed: placed.length, jars: props.length, drops: DROPS, lights: practicals.filter((p) => p.light).length, hideSpots: KITCHEN_HIDE_SPOTS.length, signs: signs.length };
    },
    update,
    dispose: () => {
      for (const fn of disposers) fn();
      for (const g of geos) g.dispose();
      for (const t of textures) t.dispose();
      for (const s of signs) s.dispose();
      propKit.dispose();
    },
  };
}

export const ramenKitchen: RegionModule = {
  id: 'ramen_kitchen',
  build: (ctx, variant) => build(ctx, variant),
};
