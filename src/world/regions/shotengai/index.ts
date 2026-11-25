import * as THREE from 'three';
import { boxFromBounds, type ColliderDesc } from '../../../physics/colliders';
import type { Surface } from '../../../systems/noise';
import { practicalLevel, type Practical } from '../../../render/materials';
import type { RegionLook, ResolvedLook } from '../../../render/look';
import type { BakeLookTweak } from '../../../render/bake';
import { createPuddleSet, skipInReflections, type PuddleSpot } from '../../../render/puddle';
import { addBakeFill } from '../../../render/bakeData';
import { woodGrainTexture } from '../../../render/detailTex';
import { softenMap } from '../../../render/mapSoften';
import type { ReflectionCardSpec } from '../../../render/reflectionCards';
import type { LightVolume } from '../../../render/volumes';
import type { GlareSource } from '../../../render/glare';
import type { BuildContext, BuiltRegion, CameraPose, RegionModule } from '../../region';
import { DecalBatch, type DecalPlacement } from '../../prefabs/decals';
import { PropBatch } from '../../prefabs/batch';
import { mergeStaticMeshes } from '../../prefabs/mergeStatic';
import { SurfaceKit, tileForMaterial, tileOf, tiledBox } from '../../prefabs/geom';
import type { V3 } from '../../prefabs/parts';
import { floorSlab, holedSlab, openingShape, OPENING_PREFABS } from '../../prefabs/openings';
import type { Placement } from '../../prefabs/placement';
import { PropKit } from '../../prefabs/propKit';
import { scatter, splitScatter, type ScatterItem } from '../../prefabs/scatter';
import { clutterCluster, splitClutter } from '../../clutter/clutter';
import { ClutterSet } from '../../clutter/clutterSet';
import { buildSign, signFrameMaterial, type SignBuild } from '../../prefabs/sign';
import { ensureSignageFonts } from '../../signage/draw';
import { lightMotionFor, quadCard } from '../../../render/lightMotion';
import { AWNING_LOOK, awningValance, SHOTENGAI_PREFABS, tobaccoLitQuads, vendingLitQuads, vendingVariant, VENDING_PANEL } from './props';
import { litQuadGeometry, makeVendingAtlas } from './vendingAtlas';
import { addWindPiece } from '../../prefabs/windCloth';
import { linearAverage, RAMEN_GLOW_ATLAS, ramenGlowAtlas, ramenGlowPictures } from './pixels';
import { brickTilePixels, buildStreetEndSliced, endTime, haloPixels } from './streetEnds';
import { clothNorenFromSign } from '../../prefabs/noren';
import { instanceSwayer, WindGeometry, WindSet } from '../../../render/wind';
import type { SteamEmitter } from '../../prefabs/steam';
import type { DripEmitter } from '../../../render/drips';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createGroundMist, mistBanks } from '../../prefabs/groundMist';
import { addCarrierLights } from '../../../actors/ai/carrierLights';
import { roarZone } from '../../../systems/noiseWindows';
import type { DecalPlacement as DecalSpot } from '../../prefabs/decals';
import { buildEast, type EastBuilt } from './east';
import { makeHallPicture } from './hallPicture';
import { buildFaceAtlas, type FaceAtlas, type FacePiece } from '../../prefabs/faceAtlas';
import { textureAverage } from '../../../render/reflectionCards';
import { SHOP_FRONT, shopInteriorGeometry, shopInteriorPixels, type ShopBay } from './shopFronts';
import { SG_DRESS_PREFABS, dressFootprints, dressShotengai, halfDressingDef, type ShutterSpan } from './dressing';
import {
  ALLEY,
  AWNING_RAMEN,
  AWNING_TOBACCO,
  BIKES,
  BROKEN_PANES,
  CAN_CRATE,
  DRAIN_A,
  DRAIN_B,
  floorPieces,
  FLOOR_SURFACES,
  HALVES,
  halfOf,
  lanternLineAt,
  lanternLinePoints,
  LANTERN_LINE,
  RAMEN,
  RAMEN_DOOR_X,
  RAMEN_KOSHI,
  RAMEN_LEAF,
  RAMEN_VENT,
  RECYCLE_BIN,
  roofY,
  ROUTES,
  SCATTER_AVOID,
  SG_CLUSTERS,
  SG,
  SHOTENGAI_ANCHORS,
  SHOTENGAI_BALANCE,
  SHOTENGAI_HIDE_SPOTS,
  ROOF_HOOKS,
  ROOF_HOOK_RELEASE_ARC,
  SHOTENGAI_POLES,
  SHOTENGAI_SIGNS,
  type PlacedSign,
  SHUTTER_GAP,
  SODIUM_LAMPS,
  TOBACCO,
  TOBACCO_DROP,
  TOBACCO_FRONT,
  UMBRELLA_STAND,
  VENDING,
  VENDING_GAPS,
  type HalfId,
} from './layout';
import { texAnisotropy } from '../../../render/textureQuality';

/** P2B-026: the vending machine whose display stutters (index in `VENDING.xs`). */
const VENDING_FAILING = 2;

/**
 * Kurohama Shotengai (regions.json "shotengai", P2-019): a 40 x 8 m covered shopping arcade at rat scale. Numbers live in
 * `layout.ts`, the arcade only props in `props.ts`, the pure pixel pictures in `pixels.ts`.
 *
 * Two halves (x 0 to 20 and 20 to 40, `HALVES`): every drawn mesh is built into its half's group, merged per half, and
 * the prop and decal batches are one per half, so the region can be split into two streamed regions if perf asks for it.
 * The west half is fully dressed (the ramen front, the vending row, the tobacco machine drop, the bicycle rack, the
 * umbrella stand, the pawn shop's shutter gap, the alley mouth, lanterns, cables and signs); the east half (P3-023,
 * `east.ts`) has the Golden Dragon pachinko front and its automatic doors, the koban, the east lantern line, the cable tray,
 * the roof walkway, drain_grate_b and the railway past the east exit.
 *
 * It is covered (`indoor`: no rain falls inside) but the floor stays wet from the weather; in rain and heavy rain water
 * drips through two broken roof panes. Light: one sodium pendant per 10 m, the vending glow, the warm ramen front, the red
 * lanterns, the izakaya neon, the teal drop light at the tobacco machine, the pachinko front.
 */
const HALF_PI = Math.PI / 2;
type Row = -1 | 1;

/**
 * P2B-021 shotengai look pass numbers (render only: none reaches the light gem, the probes or the bake's layout hash; the
 * light intensities, reaches and places stay as they were). `aoScale` on the preset's AO, `look` the region look with a
 * layer per time and weather (`applyRegionLook`), `bake` the baked light look per time (rebake after changing it: the
 * bake fills are compensated with its gain and curve), and the material numbers below, picked per time at build.
 */
/** P7-327: the entrance mats' coir (base colour, metres per fibre repeat along the mat, the fibre's strength). */
export const MAT_COIR = { color: 0x3e3028, tile: 0.35, strength: 0.95 } as const;

export const SHOTENGAI_LOOK = {
  aoScale: 1.4,
  look: {
    envScale: 0.7,
    fillReach: 2.6,
    times: {
      // Night: a shorter follow fill (the rat and the tile round it; the walls keep their own falloff between the lamps).
      night: { fillReach: 2.2 },
      // Dawn: a low warm sun slants in through the south slope of the roof glass onto the north row; pale blue mist.
      dawn: { keyElevationDeg: 32, keyAzimuthDeg: 35, fogColor: 0x8a9ab0, envScale: 0.8 },
      // P6-038 the morning after the typhoon (M50): sun through the washed glass, a clean blue sky, wet tile that shines.
      day: { keyElevationDeg: 58, keyAzimuthDeg: 28, skyTop: 0x5f9ad4, skyHorizon: 0xd6e6f2, fogColor: 0xc6d8e6, fogScale: 0.4, envScale: 1.1, wetness: 0.7, exposureScale: 0.82, vignette: 0.22 },
    },
    weathers: {
      // Heavy rain: a denser cold grey haze down the arcade (the grade washes the colour out).
      heavy_rain: { fogColor: 0x252c38, fogScale: 1.3 },
    },
  } as RegionLook,
  bake: {
    night: { bounceGain: 30, bouncePow: 1.4 },
    dawn: { bounceGain: 30, bouncePow: 1.4 },
    day: { bounceGain: 8, bouncePow: 1.2, aoPow: 1.3 },
  } as Partial<Record<string, BakeLookTweak>>,
  /** Painted roll-up shutters: dielectric paint (was 0.3 metal), and a lift on the dark blue paint (P7-090: near black at night). */
  shutter: { metalness: 0.1, roughness: 0.5, wetDarken: 0.92, lift: { night: 3.2, dawn: 1.3 } as Partial<Record<string, number>> },
  /** The floor tile's tint per time, and its wet roughness (a crisper mirror of the signs: the SSR smear and the cards). */
  tile: { tint: { night: 0x9ea2a6, dawn: 0xa8acb2 } as Partial<Record<string, number>>, wetRoughness: 0.28 },
  /**
   * Bake fills by night (render only: no light gem, no probes, no GPU cost): each sodium lamp's spill on the shop fronts
   * and the upper walls of both rows (`facade`, cd; the lamps light the floor, the fronts stayed under L 0.03), and the
   * hung pharmacy sign's cold white on the wall behind it. Rebake after changing any.
   */
  fills: { facade: 5.0, facadeReach: 6, facadeY: 2.6, sign: 1.0 },
  /** The pachinko doors' and the koban's lit glass (emissive; their reflection cards follow it). */
  doors: { pachinko: 0.45, koban: 0.45 },
  /** The teal drop accent (M04's objective): its reflection card on the wet tile and its teal bake fill by night. */
  drop: { card: 0.9, fill: 1.2, fillReach: 1.8, halo: 1.6, haloReach: 1.6 },
  /** Dawn mist banks on the floor (`groundMist.ts`): one every `step` m along the arcade, pale cold blue. */
  mist: { step: 2.6, color: 0x7c8ca4, opacity: 0.4 },
  /** Vending row: the lit displays' emissive, their reflection cards (display, body) and the body tints by night. */
  vending: { panel: 0.3, cardPanel: 0.4, cardBody: 0.45, tints: [0x80868c, 0x8c302a, 0x3c5c94, 0x8c887e] as readonly number[] },
} as const;

/**
 * P2B-024 light shafts (render only, `src/render/volumes.ts`): a sodium cone under each pendant at night (from the shade's
 * mouth to the tile), and at dawn broad sun shafts through the south slope of the roof glass (between the trusses).
 * Strength is display light per metre.
 */
export const SHOTENGAI_VOLUMES = {
  lamp: { shape: 'cone', dir: [0, -1, 0], length: 4.75, radius: [0.2, 1.6], color: 0xffa24c, strength: 0.13, fade: [0.04, 0.03], noise: { scale: 1.2, scroll: [0.02, -0.03, 0.01], amount: 0.45 }, moteBand: [0.74, 0.98], motes: 1 },
  sun: { shape: 'box', length: 13, side: [1, 0, 0], half: [0.7, 1.5], color: 0xffd8a8, strength: 0.2, fade: [0.05, 0.04], noise: { scale: 0.9, scroll: [0.03, -0.02, 0.02], amount: 0.5 }, moteBand: [0.56, 0.78], motes: 1, moteGain: 2.5 },
  /** Dawn shaft centres along the arcade (between the trusses, in the west half and the first east bays). */
  sunXs: [6.0, 10.0, 14.0, 22.0],
} as const satisfies { lamp: Omit<LightVolume, 'id' | 'from'>; sun: Omit<LightVolume, 'id' | 'from' | 'dir'>; sunXs: readonly number[] };

/**
 * P2B-032 glare (render only, `src/render/glare.ts`): each sodium pendant's bulb (strongest from under the shade, a third
 * of it from the side) and, at dawn, the sunlit roof panes where each sun shaft comes through the south slope's glass. The
 * sun itself (32 degrees up) is always behind the south facade from the arcade floor (its eave is 41 degrees up from the
 * north shutters), so the dawn glare is the low sun through the glass: brightest looking up along a shaft, never faded by
 * distance (sunlit glass is as bright from anywhere), hidden by the trusses and purlins (the glass writes no depth).
 */
export const SHOTENGAI_GLARE = {
  lamp: { kind: 'point', color: 0xffa24c, strength: 0.75, axis: [0, -1, 0], spread: [0.55, -0.15], side: 0.35, clear: 0.5, size: 0.06 },
  sun: { kind: 'point', color: 0xffd2a0, strength: 0.75, spread: [0.92, 0.55], side: 0.3, clear: 0.6, size: 0.5, near: 30, spreadScale: 1.2 },
} as const satisfies { lamp: Omit<GlareSource, 'id' | 'at'>; sun: Omit<GlareSource, 'id' | 'at' | 'axis'> };

/** P2B-021: base vertex density of the bake per surface (m; `bakeTessOf`). Rebake after a change (`bakelight.mjs shotengai`). */
export const SHOTENGAI_BAKE_TESS = { floor: 1.0, upper: 2.5, street: 2.5, front: 1.2 } as const;
/** P6-038: coarser by day (no lamp pools to hold, only AO): the patch's cost on High was over its cap at the night's density. */
export const SHOTENGAI_BAKE_TESS_DAY = { floor: 2.0, upper: 5, street: 5, front: 2.4 } as const;
/** P6-038: the bake's added triangles per group by day (at the default it filled its whole budget: 20k, 0.57 ms on High). */
const SHOTENGAI_DAY_BAKE_BUDGET = { floor: 2500, walls: 3000 } as const;
/** P6-038: the floor grime the typhoon washed off. Each id is a draw of its own: leaving them out by day keeps Medium inside 250. */
const WASHED_BY_THE_STORM: ReadonlySet<string> = new Set(['decal_clog_prints', 'decal_grime_smudge', 'decal_puddle_oil', 'decal_water_ring', 'decal_takoyaki_dropped']);

/**
 * P3-023 far half detail cull (the draw call budget of a full length view, 250 at Medium): the half the camera is more than
 * `gap` m away from (past the middle) hides its tiny things: the reacting clutter, the decals and the small props' instanced
 * meshes (coins, butts, caps at 12 m and more are under a pixel), and its puddles (on High the west set is a planar
 * reflection that re-renders the scene). Render only; it starts after `afterFrames` frames (the load's warm up draws
 * everything once).
 */
export const FAR_DETAIL = { gap: 12, afterFrames: 30 } as const;

/** Bay kinds along each row, one per 4 m bay (x = 4 i to 4 i + 4). North row faces +z, south row faces -z. */
const NORTH = ['shutter', 'ramen', 'shutter', 'pawn', 'shutter', 'shutter', 'pachinko', 'shutter', 'shutter', 'shutter'] as const;
const SOUTH = ['shutter', 'shutter', 'shutter', 'shutter', 'alley', 'shutter', 'shutter', 'shutter', 'koban', 'shutter'] as const;
/** P7-272: the pachinko front's signs whose faces go on the region's face atlas with the marquee bulbs (one draw). */
const FACE_ATLAS_SIGNS = new Set(['pachinko_neon', 'kinryu_neon', 'pachinko_auto_door', 'pachinko_open', 'pachinko_nobori']);

/**
 * P7-272: a built sign's face as a face atlas piece: its plane moved into the half's space, its canvases, its roughness and
 * metalness; the plane itself stays in the sign's group, hidden. With a glow, the reflection card the face had on its own
 * (its emissive picture's average, at its base), without the intensity (the caller adds it).
 */
function facePieceOf(s: PlacedSign, b: SignBuild, half: THREE.Object3D, hidden: THREE.Material): { piece: FacePiece; card: Omit<ReflectionCardSpec, 'intensity'> } | null {
  const plane = b.group.children.find((c) => c.name.startsWith('sign:')) as THREE.Mesh | undefined;
  const map = b.face.map?.image as HTMLCanvasElement | undefined;
  if (!plane || !map) return null;
  const glowTex = s.spec.style === 'neon' ? b.face.emissiveMap : null;
  half.updateMatrixWorld(true);
  const rel = new THREE.Matrix4().copy(half.matrixWorld).invert().multiply(plane.matrixWorld);
  const geo = plane.geometry.clone().applyMatrix4(rel);
  plane.visible = false;
  plane.material = hidden;
  const avg = glowTex ? textureAverage(glowTex) : null;
  const centre = new THREE.Vector3().setFromMatrixPosition(plane.matrixWorld);
  const card: Omit<ReflectionCardSpec, 'intensity'> = {
    center: [centre.x, centre.y, centre.z],
    half: [s.spec.width / 2, s.spec.height / 2, 0],
    color: avg ? new THREE.Color().setRGB(avg.r, avg.g, avg.b, THREE.LinearSRGBColorSpace).getHex() : 0xffffff,
    facing: [Math.sin(s.yaw), 0, Math.cos(s.yaw)],
  };
  return {
    piece: {
      name: s.id,
      map,
      glow: (glowTex?.image as HTMLCanvasElement | undefined) ?? null,
      geo,
      roughness: b.face.roughness,
      metalness: b.face.metalness,
      ...(s.spec.height > s.spec.width ? { rotate: true } : {}),
      level: glowTex ? b.face.emissiveIntensity : 0,
    },
    card,
  };
}

/** P7-272: a flat colour picture and its glow (16 px canvases) for a face atlas piece of one colour (the marquee bulbs). */
function solidPicture(color: number, glow: number): { map: HTMLCanvasElement; glow: HTMLCanvasElement } {
  const one = (hex: number): HTMLCanvasElement => {
    const c = document.createElement('canvas');
    c.width = 16;
    c.height = 16;
    const g = c.getContext('2d');
    if (g) {
      g.fillStyle = `#${hex.toString(16).padStart(6, '0')}`;
      g.fillRect(0, 0, 16, 16);
    }
    return c;
  };
  return { map: one(color), glow: one(glow) };
}

/** P7-272: every uv of a geometry at the picture's middle (a one colour piece). */
function oneUV(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const n = geo.getAttribute('position').count;
  geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2).fill(0.5), 2));
  return geo;
}

/** Shutter paint tints (the delivered painted shutter is blue: these push some toward grey, green and rust). */
const SHUTTER_TINTS = [0xffffff, 0xc8c4bc, 0xb8d0c4, 0xd8b8a8, 0xe0e4e8, 0xa8b0c0];

/**
 * P7-442: the ramen front's glow pictures, their atlas and the linear averages its reflection cards take, made once a page
 * (pure: no variant reads them). They were about 40 ms of pixel loops in each build (160 ms on a phone at 4x, in one stretch
 * of a background build). The arrays are only read (each build wraps the atlas in its own texture).
 */
let ramenGlowMemo: { pics: ReturnType<typeof ramenGlowPictures>; atlas: Uint8Array } | null = null;
const linearAverageMemo = new WeakMap<Uint8Array, [number, number, number]>();
const linearAverageOnce = (px: Uint8Array): [number, number, number] => {
  let v = linearAverageMemo.get(px);
  if (!v) {
    v = linearAverage(px);
    linearAverageMemo.set(px, v);
  }
  return v;
};

async function build(ctx: BuildContext, variant: { time: string; weather: string; era: string }): Promise<BuiltRegion> {
  const day = variant.time === 'day';
  const root = new THREE.Group();
  root.name = 'shotengai';
  const halves: Record<HalfId, THREE.Group> = { west: new THREE.Group(), east: new THREE.Group() };
  halves.west.name = 'shotengai_west';
  halves.east.name = 'shotengai_east';
  root.add(halves.west, halves.east);
  const propKit = new PropKit().register(SHOTENGAI_PREFABS).register(OPENING_PREFABS).register(SG_DRESS_PREFABS);
  const kit: SurfaceKit = propKit.surfaces;
  const colliders: ColliderDesc[] = [];
  const geos: THREE.BufferGeometry[] = [];
  const textures: THREE.Texture[] = [];
  const practicals: Practical[] = [];
  const reflectionCards: ReflectionCardSpec[] = [];
  const disposers: Array<() => void> = [];
  const hasDom = typeof document !== 'undefined';
  /** What each practical light of the arcade is (debug info and the light budget test). */
  const lightNames: string[] = [];

  // ---- Materials. Textured surfaces take tile size, roughness, metalness and wetness from materials.json.
  // P2B-021: the look pass picks the tile tint, the shutters' paint and the vending numbers per time (night, dawn).
  const L = SHOTENGAI_LOOK;
  const tod = variant.time;
  /** Materials the `shotengaiLook` debug command retunes live (look pass iteration on one page). */
  const lookMats: { panel?: THREE.MeshStandardMaterial; panelPractical?: Practical; noren?: THREE.MeshStandardMaterial } = {};
  // P2B-027: the arcade's wind (open at both ends, the wind funnels down it under the glass roof: 0.8 of the open alley's).
  const wind = new WindSet('shotengai', variant.weather);
  const tile = kit.surface({ texture: 'tex_tile_arcade_wet', tint: day ? 0xd8d4cc : L.tile.tint[tod] ?? 0xc4beb6, wet: { wetRoughness: L.tile.wetRoughness } });
  const shutterLift = day ? 2.2 : L.shutter.lift[tod] ?? 1;
  // P3-023: one painted shutter material for the whole arcade (it was one per tint: 12 draws at a full length view); each
  // shutter's tint rides in its vertex colours (`tintShutter`), so the merged statics are one draw per half.
  const shutterMat = (() => {
    // Under the roof the shutters barely get wet (the rain darkened them like the open street's: 0.75).
    const m = kit.surface({ texture: 'tex_shutter_painted', tint: new THREE.Color(0xffffff).multiplyScalar(shutterLift), wet: { darken: L.shutter.wetDarken } });
    m.metalness = L.shutter.metalness;
    m.roughness = L.shutter.roughness;
    m.vertexColors = true;
    const wet = m.userData['wet'] as { spec: { dryRoughness: number } } | undefined;
    if (wet) wet.spec.dryRoughness = L.shutter.roughness;
    return m;
  })();
  const shutterMats = [shutterMat];
  await ctx.slice?.(); // P7-442: the first stretch of a background build was 104 to 185 ms on a phone at 4x
  /** Paints a shutter mesh's tint into its vertex colours. */
  const tintShutter = (m: THREE.Mesh, tint: number): THREE.Mesh => {
    const g = m.geometry;
    const n = g.getAttribute('position').count;
    const c = new THREE.Color(tint);
    const arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      arr[i * 3] = c.r;
      arr[i * 3 + 1] = c.g;
      arr[i * 3 + 2] = c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    return m;
  };
  // P6-038: by day the soot walls are not black against the sky (the morning's facades, lifted like the shutters' paint).
  const dayLift = (hex: number, k: number): THREE.Color | number => (day ? new THREE.Color(hex).multiplyScalar(k) : hex);
  const soot = kit.surface({ texture: 'tex_concrete_soot', tint: dayLift(0x9a948c, 2.6) });
  const pillarMat = kit.surface({ texture: 'tex_concrete_soot', tint: dayLift(0xc8c0b4, 2.0) });
  const wood = kit.surface({ texture: 'tex_wood_old', tint: 0xdcb48a }); // P7-301: was 0xb08a62 (the front read as dark brick at rat eye)
  const woodDark = kit.surface({ texture: 'tex_wood_old', tint: 0x6a4a32 });
  // P6-038: by day the street past each end is a strip under the sky, painted plain (the texture's 11 MB put the arcade over the Medium budget).
  // P7-213: the washed day asphalt (the morning after the typhoon) decoded at 256 px with no normal map (about 0.35 MB: the
  // night arcade measures 255 of 256 MB at Medium DPR 2).
  const asphalt = day ? kit.surface({ texture: 'tex_asphalt_washed_day', width: 256, tint: new THREE.Color(2.5, 2.35, 2.4), wet: false }) : kit.surface({ texture: 'tex_asphalt_wet', tint: 0x9aa0a8 });
  // GPU memory (P2-019 perf, 256 MB at Medium DPR 2): each delivered texture is 11 MB with its normal map, so the alley
  // walls reuse the sooty concrete, the mats are plain cloth and the drainpipe plain painted steel.
  const brick = kit.surface({ texture: 'tex_concrete_soot', tint: dayLift(0x7a6a62, 2.4) });
  const cardboard = kit.surface({ texture: 'tex_cardboard', tint: 0xc8b490 });
  // P7-327: the entrance mats (ramen, izakaya, pachinko, koban) read as flat bright red rectangles: dark brown coir, its
  // fibre the shared wood grain (R8, 85 KB, no texture MB) run along the mat in rows.
  const matCloth = kit.surface({ color: MAT_COIR.color, roughness: 1, wet: false });
  {
    const fibre = woodGrainTexture().clone();
    fibre.name = 'sg_mat_coir';
    fibre.anisotropy = texAnisotropy();
    matCloth.map = fibre;
    matCloth.userData['tileMeters'] = MAT_COIR.tile;
    softenMap(matCloth, { mean: 0.5, strength: MAT_COIR.strength, min: 0.5, max: 1.5, mono: true });
    textures.push(fibre);
  }
  await ctx.slice?.(); // P7-442
  const housing = kit.surface({ color: 0x4a5058, roughness: 0.55, metalness: 0.4 });
  const rail = kit.surface({ color: 0x6a7078, roughness: 0.45, metalness: 0.5 });
  const steelDark = kit.surface({ color: 0x3a3e44, roughness: 0.5, metalness: 0.5, wet: false });
  const black = kit.surface({ color: 0x0a0b0d, roughness: 0.9, wet: false });
  const rope = kit.surface({ color: 0xc9b088, roughness: 1, wet: false });
  // Warm paper behind the ramen front's lattice windows and the dining room past the noren, lit from inside (P2-181: painted
  // pixel pictures, so the paper shows a lamp's falloff, fibre and a customer's shadow instead of a flat bright slab).
  const glowTex = (px: Uint8Array, w: number, h: number): THREE.DataTexture => {
    const t = new THREE.DataTexture(px, w, h, THREE.RGBAFormat);
    t.colorSpace = THREE.SRGBColorSpace;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearFilter;
    t.generateMipmaps = false;
    t.needsUpdate = true;
    textures.push(t);
    return t;
  };
  const glowMat = (tex: THREE.Texture, k: number): THREE.MeshStandardMaterial => kit.track(new THREE.MeshStandardMaterial({ color: 0x140e08, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: k, roughness: 1 }));
  // P7-442: the first stretch of a background build (the materials, the glow pictures, the floor) was 185 ms on a phone.
  await ctx.slice?.();
  // P7-247: the two shoji pictures and the dining room share one atlas and one material (three planes, one draw).
  if (!ramenGlowMemo) {
    const pics = ramenGlowPictures();
    ramenGlowMemo = { pics, atlas: ramenGlowAtlas(pics) };
  }
  const ramenPics = ramenGlowMemo.pics;
  const ramenGlow = glowMat(glowTex(ramenGlowMemo.atlas, RAMEN_GLOW_ATLAS.w, RAMEN_GLOW_ATLAS.h), RAMEN_GLOW_ATLAS.level);
  /** The reflection card colour each plane had with its own picture (emissive white x its picture's linear average), sRGB. */
  const cardHex = (px: Uint8Array): number => new THREE.Color().setRGB(...linearAverageOnce(px), THREE.LinearSRGBColorSpace).getHex();
  /** A plane of `w` x `h` m showing atlas rect `r` (half a texel in from its edges, so a neighbour never bleeds in). */
  const glowPlane = (w: number, h: number, r: { x: number; y: number; w: number; h: number }): THREE.PlaneGeometry => {
    const g = new THREE.PlaneGeometry(w, h);
    const uv = g.getAttribute('uv') as THREE.BufferAttribute;
    const A = RAMEN_GLOW_ATLAS;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (r.x + 0.5 + uv.getX(i) * (r.w - 1)) / A.w, (r.y + 0.5 + uv.getY(i) * (r.h - 1)) / A.h);
    return g;
  };
  const ramenGlowMeshes: THREE.Mesh[] = [];
  // The pachinko doors and the koban's front: bright cool glass lit from inside (kept under the bloom knee).
  // P2B-021: by night their glass is a little dimmer, so its mirror in the wet tile is a soft streak, not a white column.
  const pachinkoK = day ? 0.7 : L.doors.pachinko;
  const kobanK = day ? 0.6 : L.doors.koban;
  const pachinkoGlow = kit.track(new THREE.MeshStandardMaterial({ color: 0x101418, emissive: 0xfff2d8, emissiveIntensity: pachinkoK, roughness: 0.2 }));
  const kobanGlow = kit.track(new THREE.MeshStandardMaterial({ color: 0x101418, emissive: 0xdceeff, emissiveIntensity: kobanK, roughness: 0.2 }));
  // P3-023: the koban's red lamp glows red, kept under the night bloom knee (at 2.6 its bloom burnt it to a pale orange).
  const redLamp = kit.track(new THREE.MeshStandardMaterial({ color: 0x4a0806, emissive: 0xff1a0c, emissiveIntensity: 0.85, roughness: 0.4 }));
  practicals.push(
    { material: ramenGlow, emissiveBase: RAMEN_GLOW_ATLAS.level, minOn: 0.9 },
    { material: pachinkoGlow, emissiveBase: pachinkoK, minOn: 0.9 },
    { material: kobanGlow, emissiveBase: kobanK, minOn: 0.9 },
    { material: redLamp, emissiveBase: 0.85, minOn: 0.3 },
  );
  await ctx.slice?.(); // P7-442

  // P2-119 practice: every hand built mesh that never moves is merged by material at the end of the build, per half.
  const statics: Record<HalfId, THREE.Mesh[]> = { west: [], east: [] };
  const mesh = (geo: THREE.BufferGeometry, mat: THREE.Material, pos: V3, opts: { cast?: boolean; receive?: boolean; rot?: V3; dynamic?: boolean; half?: HalfId } = {}): THREE.Mesh => {
    geos.push(geo);
    const m = new THREE.Mesh(geo, mat);
    m.position.set(...pos);
    if (opts.rot) m.rotation.set(...opts.rot);
    m.castShadow = opts.cast ?? false;
    m.receiveShadow = opts.receive ?? true;
    const half = opts.half ?? halfOf(pos[0]);
    halves[half].add(m);
    if (!opts.dynamic) statics[half].push(m);
    return m;
  };
  /** An axis aligned box: the drawn tiled box, and its collider unless `surface` is null. */
  const solid = (min: V3, max: V3, mat: THREE.Material, tag: string, surface: Surface | null = 'concrete', o: { cast?: boolean; half?: HalfId } = {}): THREE.Mesh => {
    if (surface) colliders.push(boxFromBounds(min, max, { tag, surface }));
    return mesh(tiledBox(max[0] - min[0], max[1] - min[1], max[2] - min[2], tileForMaterial(mat)), mat, [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2], { cast: o.cast ?? false, ...(o.half ? { half: o.half } : {}) });
  };
  /** A box between |z| a and b on a row (north -1, south +1). */
  const zr = (row: Row, a: number, b: number): [number, number] => (row < 0 ? [-b, -a] : [a, b]);
  const rowBox = (row: Row, x0: number, x1: number, y0: number, y1: number, za: number, zb: number, mat: THREE.Material, tag: string, surface: Surface | null = 'concrete', cast = false): THREE.Mesh => {
    const [z0, z1] = zr(row, za, zb);
    return solid([x0, y0, z0], [x1, y1, z1], mat, tag, surface, { cast, half: halfOf((x0 + x1) / 2) });
  };

  // ---- Floor: wet tile, one slab per half with the drain pits cut into it (P2-048); the street outside both open ends.
  // The colliders are plain boxes (the rat walks over the grates); the human navmesh floor is a hidden box over the arcade.
  const F = SG.wall;
  for (const [id, h] of Object.entries(HALVES) as Array<[HalfId, { x0: number; x1: number }]>) {
    const drains = [DRAIN_A, DRAIN_B].filter((d) => halfOf(d.x) === id);
    // P7-309: the slab is cut in plain rectangles round a small piece holding the drain pit. One slab with the hole in it
    // triangulated into slivers fanning from the hole to the far corners, and the bake's vertex light spread along them in
    // hard edged wedges and lines (the pale wedge by the vending row's west end in the opening's s1).
    for (const r of floorPieces(h.x0, h.x1, -F, F, drains, 0.8)) {
      const holes = drains.filter((d) => d.x > r.x0 && d.x < r.x1 && d.z > r.z0 && d.z < r.z1).map((d) => ({ x: d.x, z: d.z, outline: openingShape('open_gutter_pit').cut }));
      mesh(holedSlab(floorSlab(r.x0, r.x1, r.z0, r.z1, -0.3, 0, holes, tileOf('tex_tile_arcade_wet'))), tile, [0, 0, 0], { half: id });
    }
    colliders.push(boxFromBounds([h.x0, -0.3, -F], [h.x1, 0, F], { tag: `floor_${id}`, surface: 'tile' }));
    await ctx.slice?.(); // P7-442: one half's floor a frame
  }
  const navFloor = new THREE.Mesh(tiledBox(SG.x1 - 0.6, 0.3, 2 * SG.front - 0.1, 1), tile);
  geos.push(navFloor.geometry);
  navFloor.position.set(SG.x1 / 2, -0.15, 0);
  navFloor.userData['nav'] = 'floor';
  navFloor.visible = false;
  root.add(navFloor);
  // The street past each end: wet asphalt and an invisible barrier at the end.
  // P3-023: past the east exit the street runs on under the railway (the gadoshita): its street runs further out.
  for (const [x, dir, half, far, side] of [[0, -1, 'west', 6, 2], [SG.x1, 1, 'east', 11, 8]] as const) {
    solid([Math.min(x, x + dir * far), -0.3, -F - side], [Math.max(x, x + dir * far), -0.005, F + side], asphalt, `street_${half}`, 'concrete', { half });
    colliders.push(boxFromBounds([x + dir * 0.35 - 0.05, 0, -F], [x + dir * 0.35 + 0.05, 3, F], { tag: `end_barrier_${half}` }));
  }
  await ctx.slice?.(); // P7-258: a background build (a cutscene's look ahead) spreads over frames
  // P7-252: what stands past each end is real low poly geometry in depth layers (streetEnds.ts: the gadoshita viaduct and its
  // stalls east, a street of shops and flats west, the city behind both), lit in its vertex colours: no lights, no bake, no
  // probes. It replaced 128 x 64 painted cards (and, by day, the morning city image on a card). At dawn the fog takes it as
  // it took the card (P2B-021). West is one draw (no draw headroom there), east three.
  {
    const tEnd = endTime(variant.time);
    const fog = tEnd === 'dawn';
    const plainMat = kit.track(new THREE.MeshBasicMaterial({ vertexColors: true, fog, side: THREE.DoubleSide }));
    plainMat.name = 'sg_street_end';
    const brickTex = new THREE.DataTexture(brickTilePixels(), 128, 128, THREE.RGBAFormat);
    brickTex.colorSpace = THREE.SRGBColorSpace;
    brickTex.wrapS = THREE.RepeatWrapping;
    brickTex.wrapT = THREE.RepeatWrapping;
    brickTex.magFilter = THREE.LinearFilter;
    brickTex.minFilter = THREE.LinearMipmapLinearFilter;
    brickTex.generateMipmaps = true;
    brickTex.anisotropy = texAnisotropy();
    brickTex.needsUpdate = true;
    textures.push(brickTex);
    const brickMat = kit.track(new THREE.MeshBasicMaterial({ map: brickTex, vertexColors: true, fog, side: THREE.DoubleSide }));
    brickMat.name = 'sg_street_end_brick';
    const haloTex = new THREE.DataTexture(haloPixels(), 32, 32, THREE.RGBAFormat);
    haloTex.magFilter = THREE.LinearFilter;
    haloTex.minFilter = THREE.LinearFilter;
    haloTex.generateMipmaps = false;
    haloTex.needsUpdate = true;
    textures.push(haloTex);
    const glowMat = kit.track(new THREE.MeshBasicMaterial({ map: haloTex, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    glowMat.name = 'sg_street_end_glow';
    for (const side of ['west', 'east'] as const) {
      const built = await buildStreetEndSliced(side, tEnd, ctx.slice); // P7-270: painted a few ms a frame in a background build
      const parts: Array<[THREE.BufferGeometry | null, THREE.Material, string]> = [
        [built.plain, plainMat, 'plain'],
        [built.brick, brickMat, 'brick'],
        [built.glows, glowMat, 'glow'],
      ];
      for (const [geo, mat, part] of parts) {
        if (!geo) continue;
        geos.push(geo);
        const m = new THREE.Mesh(geo, mat);
        m.name = `street_end_${side}_${part}`;
        m.castShadow = false;
        m.receiveShadow = false;
        m.userData['reflectCard'] = false;
        halves[side].add(m);
      }
    }
  }

  await ctx.slice?.(); // P7-258
  // ---- Pillars between the bays, the upper walls (second floors) over the shop fronts, the second floor windows.
  for (const row of [-1, 1] as Row[]) {
    for (let k = 0; k <= 10; k++) {
      const x = k * SG.bay;
      rowBox(row, x - (k === 0 ? 0.3 : 0.15), x + (k === 10 ? 0.3 : 0.15), 0, SG.eave, SG.pillar, SG.wall, pillarMat, `pillar_${row}_${k}`, 'concrete');
    }
    for (const [id, h] of Object.entries(HALVES) as Array<[HalfId, { x0: number; x1: number }]>) rowBox(row, h.x0, h.x1, 2.85, SG.eave, SG.front, SG.wall, soot, `upper_${row}_${id}`, 'concrete');
  }
  {
    // Second floor windows: dark glass, a few lit warm behind curtains. One instanced mesh per half (basic colour, no light).
    const winGeo = new THREE.PlaneGeometry(0.9, 0.75);
    geos.push(winGeo);
    const winMat = kit.track(new THREE.MeshBasicMaterial({ color: 0xffffff }));
    for (const [id, h] of Object.entries(HALVES) as Array<[HalfId, { x0: number; x1: number }]>) {
      const list: Array<{ x: number; y: number; z: number; yaw: number; c: number }> = [];
      for (const row of [-1, 1] as Row[]) {
        for (let x = h.x0 + 1.1; x < h.x1; x += 2) {
          const k = Math.round(x * 7 + row * 3);
          const lit = k % 5 === 0 || k % 7 === 0;
          list.push({ x, y: 4.6 + (k % 2) * 0.05, z: row * (SG.front - 0.006), yaw: row < 0 ? 0 : Math.PI, c: day ? 0x9fb4c4 : lit ? (k % 3 === 0 ? 0x8a6a40 : 0x6a5038) : 0x0c0f14 });
        }
      }
      const inst = new THREE.InstancedMesh(winGeo, winMat, list.length);
      const m4 = new THREE.Matrix4();
      const q = new THREE.Quaternion();
      list.forEach((w, i) => {
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), w.yaw);
        m4.compose(new THREE.Vector3(w.x, w.y, w.z), q, new THREE.Vector3(1, 1, 1));
        inst.setMatrixAt(i, m4);
        inst.setColorAt(i, new THREE.Color(w.c));
      });
      inst.name = `windows_${id}`;
      halves[id].add(inst);
      // Sills and frames: thin dark boxes along each window (merged with the statics).
      for (const w of list) mesh(new THREE.BoxGeometry(1.0, 0.05, 0.06), steelDark, [w.x, w.y - 0.4, w.z], { half: id });
    }
  }

  // ---- Shop fronts, bay by bay.
  const shopBays: ShopBay[] = [];
  /** P7-277: every shutter face (for the grime films along the closed ones' bottoms: `dressing.ts`). */
  const shutterSpans: ShutterSpan[] = [];
  const shutterBay = (row: Row, i: number, x0: number, x1: number, o: { gap?: { x0: number; x1: number; h: number } } = {}): void => {
    const mat = shutterMat;
    const tint = SHUTTER_TINTS[(i * 3 + (row < 0 ? 1 : 4)) % SHUTTER_TINTS.length] ?? 0xffffff;
    const zf = SG.front;
    // P6-038: by day two shutters in three are half up over a lit shop front; the wall behind stays solid (`shopFronts`).
    const halfUp = day && !o.gap && (i * 5 + (row < 0 ? 2 : 7)) % 3 !== 0;
    const parts: Array<[number, number, number]> = o.gap ? [[x0, o.gap.x0, 0], [o.gap.x0, o.gap.x1, o.gap.h], [o.gap.x1, x1, 0]] : [[x0, x1, halfUp ? SHOP_FRONT.halfUpY : 0]];
    if (halfUp) shopBays.push({ row, x0, x1, h: SHOP_FRONT.halfUpY, seed: i + (row < 0 ? 0 : 11) });
    for (const [a, b, y0] of parts) {
      shutterSpans.push({ row, x0: a, x1: b, y0 });
      // The shutter's face, its wall behind (the collider covers both), the bottom bar.
      tintShutter(rowBox(row, a, b, y0, SG.shutterH, zf - 0.03, zf, mat, `shutter_${row}_${i}`, null), tint);
      const [z0, z1] = zr(row, zf - 0.03, SG.wall);
      colliders.push(boxFromBounds([a, halfUp ? 0 : y0, z0], [b, SG.shutterH + 0.25, z1], { tag: `shutter_${row}_${i}`, surface: 'metal' }));
      rowBox(row, a, b, y0, y0 + 0.045, zf - 0.04, zf - 0.03, rail, `shutter_bar_${row}_${i}`, null);
    }
    // Housing over the shutter (proud 15 cm) and the guide rails at each side.
    rowBox(row, x0, x1, SG.shutterH, SG.shutterH + 0.25, zf - 0.15, zf, housing, `housing_${row}_${i}`, 'metal');
    for (const x of [x0, x1 - 0.05]) rowBox(row, x, x + 0.05, 0, SG.shutterH, zf - 0.05, zf, rail, `guide_${row}_${i}`, null);
    if (o.gap) {
      // The bent bottom slat over the gap (pushed out and up), the dark pocket behind it.
      const [bz0, bz1] = zr(row, zf - 0.06, zf - 0.035);
      tintShutter(mesh(tiledBox(o.gap.x1 - o.gap.x0 - 0.04, 0.07, bz1 - bz0, tileForMaterial(mat)), mat, [(o.gap.x0 + o.gap.x1) / 2, o.gap.h + 0.03, (bz0 + bz1) / 2], { rot: [row * 0.35, 0, 0] }), tint);
      rowBox(row, o.gap.x0, o.gap.x1, 0, o.gap.h, SG.front + 0.15, SG.wall, black, 'pawn_pocket_back', 'metal');
      rowBox(row, o.gap.x0, o.gap.x1, 0, 0.002, SG.front - 0.03, SG.front + 0.15, black, 'pawn_pocket_floor', null);
      // P2-172: the pocket's top and ends (the colliders already close them): the hide view looks straight into it, and the
      // void behind the shutter faces showed through as a blue strip over the rat and a blue block at its west end.
      rowBox(row, o.gap.x0, o.gap.x1, o.gap.h, o.gap.h + 0.02, SG.front - 0.01, SG.wall, black, 'pawn_pocket_top', null);
      for (const [ea, eb] of [[o.gap.x0 - 0.02, o.gap.x0], [o.gap.x1, o.gap.x1 + 0.02]] as const) rowBox(row, ea, eb, 0, o.gap.h + 0.02, SG.front - 0.01, SG.wall, black, 'pawn_pocket_end', null);
    }
  };

  /** Hotaru Ramen (N1): a lit wooden front, two lattice paper windows, the doorway and the dining alcove behind the noren. */
  const ramenFront = (row: Row): void => {
    const zf = SG.front;
    const D = RAMEN.door;
    const win = [{ x0: 4.45, x1: 5.35 }, { x0: 6.65, x1: 7.55 }];
    const W = { y0: 0.75, y1: 1.85 };
    const slab = (x0: number, x1: number, y0: number, y1: number): void => {
      rowBox(row, x0, x1, y0, y1, zf - 0.02, SG.wall, wood, 'ramen_front', 'wood');
    };
    // Around the left window, the right window and over the door.
    for (const w of win) {
      const xa = w === win[0] ? RAMEN.x0 : D.x1;
      const xb = w === win[0] ? D.x0 : RAMEN.x1;
      // P7-301: under the windows a shop front at rat eye, not a flat board wall: a stone plinth, a koshi wainscot (dark
      // slats over a paler board, the gaps 1.5 cm deep) and a rail under the sill. Every part is on a material the west
      // statics already merge (+0 draws), none proud of the old face, whose collider stays as it was.
      {
        const [cz0, cz1] = zr(row, zf - 0.02, SG.wall);
        colliders.push(boxFromBounds([xa, 0, cz0], [xb, W.y0, cz1], { tag: 'ramen_front', surface: 'wood' }));
        rowBox(row, xa, xb, 0, RAMEN_KOSHI.plinth, zf - 0.02, SG.wall, pillarMat, 'ramen_plinth', null);
        rowBox(row, xa, xb, RAMEN_KOSHI.plinth, RAMEN_KOSHI.rail, zf - 0.005, SG.wall, wood, 'ramen_koshi_board', null);
        const n = Math.floor((xb - xa - 0.04) / RAMEN_KOSHI.pitch);
        const x0 = (xa + xb) / 2 - ((n - 1) * RAMEN_KOSHI.pitch) / 2;
        for (let k = 0; k < n; k++) {
          const x = x0 + k * RAMEN_KOSHI.pitch;
          rowBox(row, x - RAMEN_KOSHI.slat / 2, x + RAMEN_KOSHI.slat / 2, RAMEN_KOSHI.plinth, RAMEN_KOSHI.rail, zf - 0.02, zf - 0.005, woodDark, 'ramen_koshi', null);
        }
        rowBox(row, xa, xb, RAMEN_KOSHI.rail, W.y0, zf - 0.02, SG.wall, woodDark, 'ramen_rail', null);
      }
      slab(xa, xb, W.y1, SG.shutterH + 0.25);
      slab(xa, w.x0, W.y0, W.y1);
      slab(w.x1, xb, W.y0, W.y1);
      // The paper behind the lattice (lit, a painted plane on the window box), wooden lattice bars in front, a sill.
      rowBox(row, w.x0, w.x1, W.y0, W.y1, zf + 0.01, zf + 0.03, woodDark, 'ramen_window', 'wood');
      const rect = RAMEN_GLOW_ATLAS.shoji[w === win[0] ? 0 : 1];
      ramenGlowMeshes.push(mesh(glowPlane(w.x1 - w.x0, W.y1 - W.y0, rect), ramenGlow, [(w.x0 + w.x1) / 2, (W.y0 + W.y1) / 2, row * (zf + 0.009)], { rot: [0, row < 0 ? 0 : Math.PI, 0], dynamic: true }));
      for (let k = 1; k < 5; k++) rowBox(row, w.x0 + (k * (w.x1 - w.x0)) / 5 - 0.012, w.x0 + (k * (w.x1 - w.x0)) / 5 + 0.012, W.y0, W.y1, zf - 0.005, zf + 0.01, woodDark, 'lattice', null);
      for (let k = 1; k < 4; k++) rowBox(row, w.x0, w.x1, W.y0 + (k * (W.y1 - W.y0)) / 4 - 0.012, W.y0 + (k * (W.y1 - W.y0)) / 4 + 0.012, zf - 0.005, zf + 0.01, woodDark, 'lattice', null);
      rowBox(row, w.x0 - 0.04, w.x1 + 0.04, W.y0 - 0.04, W.y0, zf - 0.07, zf - 0.02, woodDark, 'ramen_sill', 'wood');
    }
    slab(D.x0, D.x1, D.h, SG.shutterH + 0.25);
    // Door jambs and the head, a worn threshold.
    for (const x of [D.x0, D.x1 - 0.05]) rowBox(row, x, x + 0.05, 0, D.h, zf - 0.04, zf + 0.12, woodDark, 'ramen_jamb', 'wood');
    rowBox(row, D.x0, D.x1, D.h - 0.06, D.h, zf - 0.04, zf + 0.12, woodDark, 'ramen_head', 'wood');
    rowBox(row, D.x0 + 0.05, D.x1 - 0.05, 0, 0.008, zf - 0.02, zf + 0.12, woodDark, 'ramen_threshold', null);
    // P7-301: the front's frame: dark corner posts and a beam over the door head and the windows (1.5 cm proud, no colliders).
    for (const [a, b] of [[RAMEN.x0, RAMEN.x0 + 0.1], [RAMEN.x1 - 0.1, RAMEN.x1]] as const) rowBox(row, a, b, 0, SG.shutterH + 0.25, zf - 0.035, zf - 0.02, woodDark, 'ramen_post', null);
    rowBox(row, RAMEN.x0 + 0.1, RAMEN.x1 - 0.1, D.h, D.h + 0.1, zf - 0.035, zf - 0.02, woodDark, 'ramen_beam', null);
    // P7-301: the sliding door, half open: one leaf across the doorway's west half (a kick panel, lit paper panes in a
    // lattice), so the doorway reads as a shop's door and not a blank hole. Its collider leaves the east half open.
    {
      const L = RAMEN_LEAF;
      const top = D.h - 0.06;
      const [lz0, lz1] = zr(row, L.z0, L.z1);
      colliders.push(boxFromBounds([L.x0, 0, lz0], [L.x1, top, lz1], { tag: 'ramen_door_leaf', surface: 'wood' }));
      for (const [a, b] of [[L.x0, L.x0 + L.stile], [L.x1 - L.stile, L.x1]] as const) rowBox(row, a, b, 0.004, top, L.z0, L.z1, woodDark, 'ramen_leaf', null);
      rowBox(row, L.x0 + L.stile, L.x1 - L.stile, top - 0.05, top, L.z0, L.z1, woodDark, 'ramen_leaf', null);
      rowBox(row, L.x0 + L.stile, L.x1 - L.stile, L.panel, L.panel + 0.05, L.z0, L.z1, woodDark, 'ramen_leaf', null);
      rowBox(row, L.x0 + L.stile, L.x1 - L.stile, 0.004, 0.05, L.z0, L.z1, woodDark, 'ramen_leaf', null);
      rowBox(row, L.x0 + L.stile, L.x1 - L.stile, 0.05, L.panel, L.z0 + 0.008, L.z1 - 0.008, wood, 'ramen_leaf_panel', null);
      const p = { x0: L.x0 + L.stile, x1: L.x1 - L.stile, y0: L.panel + 0.05, y1: top - 0.05 };
      ramenGlowMeshes.push(mesh(glowPlane(p.x1 - p.x0, p.y1 - p.y0, RAMEN_GLOW_ATLAS.shoji[1]), ramenGlow, [(p.x0 + p.x1) / 2, (p.y0 + p.y1) / 2, row * (L.z0 + 0.012)], { rot: [0, row < 0 ? 0 : Math.PI, 0], dynamic: true }));
      for (let k = 1; k < 3; k++) rowBox(row, p.x0 + (k * (p.x1 - p.x0)) / 3 - 0.01, p.x0 + (k * (p.x1 - p.x0)) / 3 + 0.01, p.y0, p.y1, L.z0 + 0.002, L.z0 + 0.012, woodDark, 'ramen_leaf_lattice', null);
      const rows = Math.round((p.y1 - p.y0) / 0.22);
      for (let k = 1; k < rows; k++) rowBox(row, p.x0, p.x1, p.y0 + (k * (p.y1 - p.y0)) / rows - 0.01, p.y0 + (k * (p.y1 - p.y0)) / rows + 0.01, L.z0 + 0.002, L.z0 + 0.012, woodDark, 'ramen_leaf_lattice', null);
    }
    // The noren rod (the cloth is the `noren` sign).
    mesh(new THREE.CylinderGeometry(0.012, 0.012, D.x1 - D.x0 + 0.12, 8), woodDark, [RAMEN_DOOR_X, RAMEN.hangTop + 0.02, row * (zf - 0.06)], { rot: [0, 0, HALF_PI] }); // P7-247: no shadow (merges with the front's dark wood)
    // The alcove: floor, side walls, a low ceiling and the warm back wall of the dining room.
    const back = zf + RAMEN.alcove;
    solid([D.x0 - 0.1, -0.3, row < 0 ? -back : SG.wall], [D.x1 + 0.1, 0, row < 0 ? -SG.wall : back], woodDark, 'alcove_floor', 'wood');
    rowBox(row, D.x0 - 0.2, D.x0, 0, D.h + 0.3, SG.wall, back, woodDark, 'alcove_w', 'wood');
    rowBox(row, D.x1, D.x1 + 0.2, 0, D.h + 0.3, SG.wall, back, woodDark, 'alcove_e', 'wood');
    rowBox(row, D.x0 - 0.2, D.x1 + 0.2, D.h + 0.3, D.h + 0.4, zf, back, woodDark, 'alcove_ceiling', null);
    rowBox(row, D.x0 - 0.2, D.x1 + 0.2, 0, D.h + 0.3, back, back + 0.1, woodDark, 'alcove_back', 'wood');
    ramenGlowMeshes.push(mesh(glowPlane(D.x1 - D.x0 + 0.4, D.h + 0.3, RAMEN_GLOW_ATLAS.dining), ramenGlow, [RAMEN_DOOR_X, (D.h + 0.3) / 2, row * (back - 0.001)], { rot: [0, row < 0 ? 0 : Math.PI, 0], dynamic: true }));
    // P7-247: the three lit planes as one mesh (they never move); out of the bake like the planes were. The atlas's average
    // is not any one picture's, so each plane keeps its own reflection card (the colour and level its picture gave it).
    const lit = mergeStaticMeshes(halves[halfOf(RAMEN_DOOR_X)], ramenGlowMeshes, 'ramen_glow');
    geos.push(...lit.geos);
    const practical = practicals.find((p) => p.material === ramenGlow);
    for (const m of lit.meshes) {
      delete m.userData['bake'];
      m.userData['reflectCard'] = false;
    }
    const facing: V3 = [0, 0, -row];
    win.forEach((w, i) => {
      const px = ramenPics.shoji[i === 0 ? 0 : 1];
      reflectionCards.push({ center: [(w.x0 + w.x1) / 2, (W.y0 + W.y1) / 2, row * (zf + 0.009)], half: [(w.x1 - w.x0) / 2, (W.y1 - W.y0) / 2, 0], color: cardHex(px), intensity: RAMEN_GLOW_ATLAS.shojiLevel, facing, ...(practical ? { practical } : {}) });
    });
    {
      // P7-301: the door leaf's paper (the east window's picture).
      const L = RAMEN_LEAF;
      const y0 = L.panel + 0.05;
      const y1 = D.h - 0.11;
      reflectionCards.push({ center: [(L.x0 + L.x1) / 2, (y0 + y1) / 2, row * (L.z0 + 0.012)], half: [(L.x1 - L.x0) / 2 - L.stile, (y1 - y0) / 2, 0], color: cardHex(ramenPics.shoji[1]), intensity: RAMEN_GLOW_ATLAS.shojiLevel, facing, ...(practical ? { practical } : {}) });
    }
    reflectionCards.push({ center: [RAMEN_DOOR_X, (D.h + 0.3) / 2, row * (back - 0.001)], half: [(D.x1 - D.x0 + 0.4) / 2, (D.h + 0.3) / 2, 0], color: cardHex(ramenPics.dining), intensity: RAMEN_GLOW_ATLAS.level, facing, ...(practical ? { practical } : {}) });
    // A dining counter base and a stool leg row inside, so the doorway reads as a room.
    rowBox(row, D.x0 + 0.05, D.x1 - 0.05, 0, 0.95, back - 0.35, back - 0.05, wood, 'alcove_counter', 'wood', true);
  };

  /** The alley mouth (S4): side walls, the alley floor running south, a far wall where the alley turns. */
  const alleyBay = (row: Row, i: number, x0: number, x1: number): void => {
    shutterBay(row, i, x0, ALLEY.x0 - 0.15);
    shutterBay(row, i + 100, ALLEY.x1 + 0.15, x1);
    for (const [a, b] of [[ALLEY.x0 - 0.15, ALLEY.x0], [ALLEY.x1, ALLEY.x1 + 0.15]] as const) rowBox(row, a, b, 0, 4.2, SG.front, SG.front + ALLEY.depth + 0.2, brick, 'alley_wall', 'concrete');
    rowBox(row, ALLEY.x0, ALLEY.x1, SG.shutterH, SG.shutterH + 0.25, SG.front - 0.05, SG.wall, soot, 'alley_lintel', 'concrete');
    rowBox(row, ALLEY.x0, ALLEY.x1, -0.3, 0, SG.wall, SG.front + ALLEY.depth, asphalt, 'alley_floor', 'concrete');
    rowBox(row, ALLEY.x0 - 0.15, ALLEY.x1 + 0.15, 0, 4.2, SG.front + ALLEY.depth, SG.front + ALLEY.depth + 0.2, brick, 'alley_end', 'concrete');
  };

  for (const [row, kinds] of [[-1, NORTH], [1, SOUTH]] as Array<[Row, readonly string[]]>) {
    kinds.forEach((kind, i) => {
      const x0 = i * SG.bay + 0.15;
      const x1 = (i + 1) * SG.bay - 0.15;
      if (kind === 'ramen') ramenFront(row);
      else if (kind === 'pawn') shutterBay(row, i, x0, x1, { gap: SHUTTER_GAP });
      else if (kind === 'alley') alleyBay(row, i, x0, x1);
      // P3-023: the Golden Dragon's front and the koban are the east half's dressing (`east.ts`).
      else if (kind === 'pachinko' || kind === 'koban') return;
      else shutterBay(row, i, x0, x1);
    });
  }

  // ---- Roof: trusses (props), purlins along the arcade, glass panes in steel glazing bars (instanced per half), two broken.
  const slopeLen = Math.hypot(SG.wall, SG.ridge - SG.eave);
  const slopeAng = Math.atan2(SG.ridge - SG.eave, SG.wall);
  const PANES_UP = 4;
  // P6-038: by day the panes are washed clean: pale, thin, the sky shows through.
  const glassMat = kit.track(new THREE.MeshStandardMaterial({ color: day ? 0xb8d6e6 : 0x223040, roughness: 0.15, metalness: 0.2, transparent: true, opacity: day ? 0.18 : 0.32, depthWrite: false, side: THREE.DoubleSide }));
  const paneGeo = new THREE.PlaneGeometry(0.96, slopeLen / PANES_UP - 0.04);
  paneGeo.rotateX(-HALF_PI);
  geos.push(paneGeo);
  const brokenAt = (x: number, z: number): boolean => BROKEN_PANES.some((p) => Math.floor(p.x) === Math.floor(x) && Math.sign(p.z) === Math.sign(z) && Math.abs(Math.abs(p.z) - Math.abs(z)) < SG.wall / PANES_UP / 2 + 1e-6);
  const panePoint = (s: number, u: number): { y: number; z: number } => {
    // u 0..1 from the eave (|z| = wall) up to the ridge (z 0), on side s.
    const z = s * SG.wall * (1 - u);
    return { y: roofY(z), z };
  };
  for (const [id, h] of Object.entries(HALVES) as Array<[HalfId, { x0: number; x1: number }]>) {
    const mats: THREE.Matrix4[] = [];
    for (const s of [-1, 1]) {
      const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), s * slopeAng);
      for (let x = h.x0 + 0.5; x < h.x1; x += 1) {
        for (let k = 0; k < PANES_UP; k++) {
          const p = panePoint(s, (k + 0.5) / PANES_UP);
          if (brokenAt(x, p.z)) continue;
          mats.push(new THREE.Matrix4().compose(new THREE.Vector3(x, p.y, p.z), q, new THREE.Vector3(1, 1, 1)));
        }
      }
      // Glazing bars down the slope every metre and purlins along it at every pane edge.
      for (let x = h.x0; x <= h.x1 + 1e-6; x += 1) {
        if (id === 'east' && x === h.x0) continue;
        const p = panePoint(s, 0.5);
        mesh(new THREE.BoxGeometry(0.03, 0.04, slopeLen), steelDark, [x, p.y - 0.025, p.z], { rot: [s * slopeAng, 0, 0], half: id });
      }
      for (let k = 0; k <= PANES_UP; k++) {
        const p = panePoint(s, k / PANES_UP);
        mesh(new THREE.BoxGeometry(h.x1 - h.x0, 0.06, 0.05), steelDark, [(h.x0 + h.x1) / 2, p.y - 0.04, p.z], { half: id });
      }
    }
    const inst = new THREE.InstancedMesh(paneGeo, glassMat, mats.length);
    mats.forEach((m, i) => inst.setMatrixAt(i, m));
    inst.name = `glass_${id}`;
    inst.renderOrder = 2;
    halves[id].add(inst);
  }
  // Shards left in the broken panes' frames: a few jagged triangles along the bars.
  for (const p of BROKEN_PANES) {
    const s = Math.sign(p.z) || 1;
    const x0 = Math.floor(p.x);
    const shard = new THREE.BufferGeometry();
    const v: number[] = [];
    const tri = (a: [number, number], b: [number, number], c: [number, number]): void => {
      for (const [x, zz] of [a, b, c]) v.push(x0 + x, roofY(zz) - 0.005, zz);
    };
    const zA = p.z - 0.4 * s;
    const zB = p.z + 0.4 * s;
    tri([0.02, zA], [0.35, zA], [0.12, zA + 0.25 * s]);
    tri([0.6, zA], [0.98, zA], [0.85, zA + 0.32 * s]);
    tri([0.98, zB], [0.6, zB], [0.9, zB - 0.2 * s]);
    shard.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    shard.computeVertexNormals();
    mesh(shard, glassMat, [0, 0, 0], { receive: false, dynamic: true, half: halfOf(p.x) });
  }
  // ---- Floor patches for footstep noise: flattened cardboard (quiet) and cloth mats (quiet) on the wet tile (loud).
  for (const p of FLOOR_SURFACES) {
    const w = p.max[0] - p.min[0];
    const d = p.max[1] - p.min[1];
    const mat = p.surface === 'cloth' ? matCloth : cardboard;
    colliders.push(boxFromBounds([p.min[0], 0, p.min[1]], [p.max[0], 0.012, p.max[1]], { tag: p.id, surface: p.surface }));
    const m = mesh(tiledBox(w, 0.012, d, p.surface === 'cloth' ? MAT_COIR.tile : tileForMaterial(mat)), mat, [(p.min[0] + p.max[0]) / 2, 0.006, (p.min[1] + p.max[1]) / 2]);
    m.rotation.y = 0;
    if (p.surface === 'cardboard') {
      // Flattened boxes overlap: a second sheet turned a little, a taped seam.
      mesh(tiledBox(w * 0.55, 0.013, d * 0.7, tileForMaterial(mat)), mat, [p.min[0] + w * 0.3, 0.0065, (p.min[1] + p.max[1]) / 2], { rot: [0, 0.06, 0] });
    }
  }

  // ---- Props: one batch per half (instanced when repeated, merged otherwise).
  const place: Placement[] = [];
  const at = (id: string, x: number, y: number, z: number, yaw = 0, extra: Partial<Placement> = {}): void => {
    place.push({ id, pos: [x, y, z], yaw, ...extra });
  };
  const decalsBy: Record<HalfId, DecalPlacement[]> = { west: [], east: [] };
  // Lights (motivated practicals, STYLE_BIBLE): never added or hidden at run time.
  const addLight = (name: string, pos: V3, color: number, intensity: number, distance: number, minOn = 0.9, decay = 1.7): THREE.PointLight => {
    const light = new THREE.PointLight(color, intensity, distance, decay);
    light.position.set(...pos);
    light.name = name;
    halves[halfOf(pos[0])].add(light);
    practicals.push({ light, lightBase: intensity, minOn });
    lightNames.push(name);
    return light;
  };
  const lanternMat = kit.surface({ texture: 'tex_paper_lantern', tint: 0xffffff, emissive: 0xff5a2a, emissiveIntensity: 1.1, wet: false });
  lanternMat.emissiveMap = lanternMat.map;
  const lanternPractical: Practical = { material: lanternMat, emissiveBase: 1.1, minOn: 0.2 };
  practicals.push(lanternPractical);
  // P7-256: the hall through the pachinko parlour's glass, painted with the hall's own machine boards (a few ms of canvas).
  await ctx.slice?.();
  const hallTex = makeHallPicture();
  textures.push(hallTex);
  await ctx.slice?.();
  // P3-023: the east half's dressing (the pachinko front and its doors, the koban, the east lantern line, the cable tray, the
  // roof walkway, more bicycles, the railway past the exit).
  const eastBuilt: EastBuilt = buildEast({
    kit,
    time: variant.time,
    halves,
    colliders,
    practicals,
    reflectionCards,
    geos,
    textures,
    mesh,
    solid,
    shutterBay: (row, i, x0, x1) => shutterBay(row, i, x0, x1),
    at,
    decal: (p: DecalSpot) => decalsBy[halfOf(p.pos[0])].push(p),
    addLight,
    glowTex,
    hallTex,
    wind,
    mats: { housing, rail, steelDark, black, rope, pachinkoGlow, kobanGlow, redLamp, lantern: lanternMat, stone: pillarMat },
  });
  // P6-038: the shop fronts behind the half raised shutters (render only: Basic material, one draw; no collider change).
  if (shopBays.length > 0) {
    const shopTex = new THREE.DataTexture(shopInteriorPixels(), 512, 256, THREE.RGBAFormat);
    shopTex.colorSpace = THREE.SRGBColorSpace;
    shopTex.magFilter = THREE.LinearFilter;
    shopTex.minFilter = THREE.LinearFilter;
    shopTex.needsUpdate = true;
    textures.push(shopTex);
    const shopMat = kit.track(new THREE.MeshBasicMaterial({ map: shopTex, side: THREE.DoubleSide }));
    shopMat.color.setScalar(0.62);
    // One draw each over the whole arcade (a full length view sees both halves; the budget is 250 at Medium).
    const interior = shopInteriorGeometry(shopBays);
    if (interior) mesh(interior, shopMat, [0, 0, 0], { receive: false, dynamic: true, half: 'west' }).name = 'shop_rooms';
    // No glass (a transparent draw over the Medium budget): a steel sill the rat's height shows where the shop front stops him.
    for (const b of shopBays) rowBox(b.row, b.x0, b.x1, 0, SHOP_FRONT.sillH, SG.front - 0.03, SG.front, housing, `shop_sill_${b.row}`, null);
    for (const b of shopBays) for (const f of [1 / 3, 2 / 3]) rowBox(b.row, b.x0 + (b.x1 - b.x0) * f - 0.015, b.x0 + (b.x1 - b.x0) * f + 0.015, 0, b.h, SG.front - 0.018, SG.front - 0.004, rail, `shop_mullion_${b.row}`, null);
  }
  const vendingTints = day ? [0xffffff, 0xe8584a, 0x6a9ae0, 0xf0f0e8] : L.vending.tints;
  // P7-235: one prefab per machine with its tint baked into the door and body band (a placement tint darkened the chrome,
  // the buttons and the glass too); four single placements merge into the half's surface batches (no instanced draws).
  propKit.register(VENDING.xs.map((_, i) => vendingVariant(i, vendingTints[i] ?? 0xffffff)));
  VENDING.xs.forEach((x, i) => at(`sg_vending_${i}`, x, 0, VENDING.back - VENDING.d / 2, Math.PI));
  at('sg_tobacco', TOBACCO.x, 0, TOBACCO.back - TOBACCO.d / 2, Math.PI);
  at('sg_ashtray', 10.3, 0, 3.7);
  at('sg_umbrella_stand', UMBRELLA_STAND.x, 0, UMBRELLA_STAND.z, 0.4);
  at('sg_bike_rack', (BIKES.rail.x0 + BIKES.rail.x1) / 2, 0, BIKES.rail.z, 0);
  BIKES.xs.forEach((x, i) => at('bicycle', x, 0, BIKES.z, [0.04, -0.03, 0.02, -0.05][i] ?? 0));
  at('sg_recycle_bin', (RECYCLE_BIN.x0 + RECYCLE_BIN.x1) / 2, 0, (RECYCLE_BIN.z0 + RECYCLE_BIN.z1) / 2, Math.PI);
  at('sg_can_crate', CAN_CRATE.x, 0, CAN_CRATE.z, 0);
  at('sg_awning_ramen', (AWNING_RAMEN.x0 + AWNING_RAMEN.x1) / 2, 0, -SG.front, 0);
  at('sg_awning_tobacco', (AWNING_TOBACCO.x0 + AWNING_TOBACCO.x1) / 2, 0, SG.front, Math.PI);
  for (let k = 0; k <= 10; k++) at('sg_truss', k * SG.bay, 0, 0);
  for (const l of SODIUM_LAMPS) at('sg_sodium_lamp', l.x, l.y, l.z);
  // P7-247: the west cables are their own mesh (below, with the half's far detail); their junction box stays in the batch.
  at('sg_junction_box', 3.0, 2.93, -SG.front + 0.06);
  at('sg_cables_east', SG.mid, 0, 0);
  at('sg_crates', 19.3, 0, -3.6, 0.1);
  at('open_gutter_pit', DRAIN_A.x, 0, DRAIN_A.z);
  at('open_gutter_pit', DRAIN_B.x, 0, DRAIN_B.z);
  // Small things the arcade's shop owners leave out: crates and a bucket by the shops, bags at the alley, a cone of flyers.
  at('crate_beer', 3.6, 0, -3.62, 0.2);
  // P7-327: a second crate on it (the north pier x 4's foot read bare and small from street_west by day).
  at('crate_beer', 3.61, 0.25, -3.63, 0.26);
  at('bucket', 12.4, 0, -3.62, 0.5);
  at('cardboard_box', 0.85, 0, -3.55, 0.3);
  at('trash_bag', ALLEY.x0 + 0.3, 0, SG.front + ALLEY.depth - 0.35, 0.4);
  at('trash_bag', ALLEY.x1 - 0.35, 0, SG.front + ALLEY.depth - 0.45, 1.9);
  at('crate_beer', ALLEY.x1 - 0.3, 0, SG.front + 1.4, 1.4);
  // Standing in the gap between the vending row and the tobacco machine (P2-170: a red can lying on its side by the drop
  // read as the capsule).
  at('can_drink', 8.3, 0, 3.72, 0.6, { tint: 0xd8433a });
  at('can_crushed', 11.0, 0, 2.95, 0.7);
  at('coin', TOBACCO.x + 0.1, 0, TOBACCO_FRONT - 0.2, 0.3, { tint: 0xd8b04a });
  at('coin', TOBACCO.x + 0.42, 0, TOBACCO_FRONT - 0.32, 1.1);
  at('cigarette_butt', 10.0, 0.012, 3.15, 0.4);
  at('cigarette_butt', 9.85, 0.012, 3.05, 2.1);
  at('cigarette_butt', 10.2, 0, 3.3, 1.2);
  at('bottle_cap', 6.9, 0, 2.6, 0, { tint: 0x2ee6d6 });
  at('paper_ball', 14.6, 0, 1.6, 0.3);
  // P7-277: the piers' meters and conduits, the shutters' grime, goods at the shop feet, the alley mouth's bin, the koban's
  // planter and cone (`dressing.ts`: on surfaces and decal ids the halves already draw; the west half has no headroom).
  propKit.register([halfDressingDef('west', shutterSpans), halfDressingDef('east', shutterSpans)]);
  dressShotengai({ at, decal: (p) => decalsBy[halfOf(p.pos[0])].push(p) }, shutterSpans);
  const dressFeet = dressFootprints();
  const underDress = (x: number, z: number): boolean => dressFeet.some((f) => x > f.min[0] - 0.05 && x < f.max[0] + 0.05 && z > f.min[1] - 0.05 && z < f.max[1] + 0.05);
  // Clutter: seeded scatter of the street theme, denser in the dressed west half, light in the plain east half. P7-277:
  // what would lie under the new dressing is dropped (the rest of the scatter stays where it was).
  const scattered: ScatterItem[] = [];
  for (const [id, h] of Object.entries(HALVES) as Array<[HalfId, { x0: number; x1: number }]>) {
    scattered.push(...scatter({ seed: `shotengai_${id}`, area: { min: [h.x0 + 0.3, -SG.pillar + 0.1], max: [h.x1 - 0.3, SG.pillar - 0.1] }, theme: 'street', density: id === 'west' ? 1.4 : 0.45, avoid: SCATTER_AVOID, avoidMargin: 0.06 }).filter((it) => !underDress(it.pos[0], it.pos[2])));
  }
  const split = splitScatter(scattered);
  // P2B-029: the scatter's caps, coins, butts, receipts, bands and tabs react to the rat (their own instanced set per half,
  // out of the batches); the hand placed dressing above stays put. Two clusters by the west entrance (dropped change and
  // receipts) lie on the rat's way in. The bodies keep off the open drain pits.
  const loose = splitClutter(split.props);
  place.push(...loose.rest);
  const clutterPlaced = [...loose.reactive, ...clutterCluster('sg_coins', 'coins', SG_CLUSTERS.coins), ...clutterCluster('sg_receipts', 'receipts', SG_CLUSTERS.receipts, 0.09)];
  const clutterSet = new ClutterSet(propKit, clutterPlaced, {
    seed: 'shotengai',
    groupOf: (p) => halfOf(p.pos[0]),
    keepOut: [DRAIN_A, DRAIN_B].map((d) => ({ kind: 'rect' as const, c: [d.x, d.z] as [number, number], h: [0.4, 0.17] as [number, number], yaw: 0 })),
  });
  const farDetail: Record<HalfId, THREE.Object3D[]> = { west: [], east: [] };
  // P7-247: the west half's cable bundles, one rubber mesh (the prefab's only surface) out of the batch, so they go with the
  // half's far detail: 1 to 2 cm cables 12 m and more away are under a pixel. Not a bake occluder (FAR_DETAIL hides it).
  {
    const cables = propKit.prefab('sg_cables_west');
    for (const [mat, geo] of cables.geos) {
      const m = new THREE.Mesh(geo, propKit.material(mat));
      m.name = `cables_west:${mat}`;
      m.castShadow = false;
      m.receiveShadow = true;
      halves.west.add(m);
      farDetail.west.push(m);
    }
  }
  // P7-277: the east half's wall films and pier conduits as its own far detail meshes (hidden from the west half's views
  // down the arcade, where a batched east `dust` mesh was one more draw; never bake occluders).
  {
    const dress = propKit.prefab('sg_dress_east');
    for (const [mat, geo] of dress.geos) {
      const m = new THREE.Mesh(geo, propKit.material(mat));
      m.name = `dress_east:${mat}`;
      m.position.x = HALVES.east.x0;
      m.castShadow = false;
      m.receiveShadow = mat !== 'dust';
      halves.east.add(m);
      farDetail.east.push(m);
    }
  }
  for (const [id, g] of clutterSet.groups) {
    halves[id as HalfId].add(g);
    farDetail[id as HalfId].push(g);
  }
  disposers.push(() => clutterSet.dispose());
  const byHalf = (list: readonly Placement[], id: HalfId): Placement[] => list.filter((p) => halfOf(p.pos[0]) === id);
  let batchStats = { west: 0, east: 0 };
  for (const id of ['west', 'east'] as HalfId[]) {
    const batch = new PropBatch(propKit, { origin: [HALVES[id].x0, -10], cell: 20 });
    batch.placeAll(byHalf(place, id));
    await batch.prebuild(ctx.slice); // P7-258: the prefabs made a few a frame in a background build
    const built = await batch.buildSliced(ctx.slice); // P7-270: the merge spread over frames too
    await ctx.slice?.();
    halves[id].add(built.group);
    // The small props' own instanced meshes (named `<prefab>:<surface>:x<n>`) go with the half's far detail.
    for (const c of built.group.children) {
      const pid = c.name.split(':')[0] ?? '';
      if ((c as THREE.InstancedMesh).isInstancedMesh && propKit.def(pid).family === 'small') {
        farDetail[id].push(c);
        // Too small to shade the bake, and hidden at run time: out of the bake's occluders (its layout hash reads them).
        delete c.userData['bake'];
      }
    }
    colliders.push(...built.colliders);
    disposers.push(() => built.dispose());
    batchStats = { ...batchStats, [id]: built.stats.meshes };
  }
  // P2B-027: the awnings' valances sway in the wind (one mesh for both, its own cloth material with the sway patch; the
  // awnings' tops and their colliders stay in the batch). Each panel swings out off the frame, a little behind the next (a wave runs along the valance).
  {
    const wg = new WindGeometry();
    const awnings = [
      { id: 'ramen', a: AWNING_RAMEN, look: AWNING_LOOK.ramen, at: [(AWNING_RAMEN.x0 + AWNING_RAMEN.x1) / 2, 0, -SG.front] as V3, yaw: 0 },
      { id: 'tobacco', a: AWNING_TOBACCO, look: AWNING_LOOK.tobacco, at: [(AWNING_TOBACCO.x0 + AWNING_TOBACCO.x1) / 2, 0, SG.front] as V3, yaw: Math.PI },
    ];
    awnings.forEach((aw, j) => {
      awningValance(aw.a.x1 - aw.a.x0, aw.a.z1 - aw.a.z0, aw.look.cloth, aw.look.stripe).forEach((p, i) => {
        addWindPiece(wg, `valance_${aw.id}_${i}`, 'valance', { at: aw.at, yaw: aw.yaw }, { pivot: p.pivot, axis: [0, 0, 0.45], phase: j * 2.4 + i * 0.35, oneSided: true }, p.build);
      });
    });
    const m = wind.addMesh(wg, propKit.ownMaterial('cloth', 'wind'), 'wind_valances', true);
    if (m) halves.west.add(m);
  }

  // The bicycle rack's top rail is Route B's balance line: its collider (steel, loud).
  {
    const R = BIKES.rail;
    const len = R.x1 - R.x0;
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), HALF_PI);
    colliders.push({ shape: 'cylinder', pos: [(R.x0 + R.x1) / 2, R.top - R.r, R.z], halfHeight: len / 2, radius: R.r, rot: [q.x, q.y, q.z, q.w], tag: 'bike_rail', surface: 'metal' });
  }

  // P2B-026: the vending display that stutters (its practical and mesh, for the light motion set).
  let vendingFailing: Practical | null = null;
  let vendingFailingMesh: THREE.Mesh | undefined;
  await ctx.slice?.(); // P7-270: the build's tail spread over frames in a background build
  // ---- The vending machines' lit faces (P7-235): one shared atlas (`vendingAtlas.ts`) on one mesh for the three steady
  // machines and the tobacco window, one for the failing machine (its own material stutters). Each drink machine shows its
  // own product picture, header strip and price display; the tobacco machine its backlit window and 24 pack fronts.
  {
    if (hasDom) await ensureSignageFonts();
    const tex = makeVendingAtlas();
    textures.push(tex);
    const panelK = day ? 1.6 : L.vending.panel;
    const panelMat = (lookMats.panel = kit.track(new THREE.MeshStandardMaterial({ color: 0x20262e, map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: panelK, roughness: 0.5 })));
    const panelPractical: Practical = { material: panelMat, emissiveBase: panelK, minOn: 0.45 };
    lookMats.panelPractical = panelPractical;
    practicals.push(panelPractical);
    // P2B-026: the third machine's display has its own material (same program): its tube is going, so it stutters now and
    // then (`vendingLevel`), its reflection cards with it.
    const failingMat = kit.track(panelMat.clone());
    const failing: Practical = { material: failingMat, emissiveBase: panelK, minOn: 0.45 };
    practicals.push(failing);
    vendingFailing = failing;
    // P2B-009 Medium reflection cards, per machine: the display (dimmer than its emissive: the bright white otherwise
    // swamps the body colours in the wet tiles) and the painted body lit by it, so the row's white, blue, red and cream
    // read in the floor. The display meshes themselves are left out of the automatic cards.
    VENDING.xs.forEach((x, i) => {
      const front = VENDING.back - VENDING.d - 0.01;
      // P2B-026: the failing machine's cards follow its own display.
      const pr = i === VENDING_FAILING ? failing : panelPractical;
      reflectionCards.push(
        { center: [x + 0.06, VENDING_PANEL.y, front], half: [VENDING_PANEL.w / 2, VENDING_PANEL.h / 2, 0.01], color: 0xeef2ff, intensity: L.vending.cardPanel, facing: [0, 0, -1], practical: pr },
        { center: [x, 0.62, front], half: [VENDING.w / 2 - 0.04, 0.48, 0.01], color: vendingTints[i] ?? 0xffffff, intensity: L.vending.cardBody, facing: [0, 0, -1], practical: pr },
      );
    });
    // The machines stand turned to face -z (yaw PI about their middle): their prefab frame's quads go through that turn.
    const steady: THREE.BufferGeometry[] = [];
    const flicker: THREE.BufferGeometry[] = [];
    const turned = (x: number, z: number): THREE.Matrix4 => new THREE.Matrix4().makeTranslation(x, 0, z).multiply(new THREE.Matrix4().makeRotationY(Math.PI));
    VENDING.xs.forEach((x, i) => {
      const m = turned(x, VENDING.back - VENDING.d / 2);
      for (const q of vendingLitQuads(i)) (i === VENDING_FAILING ? flicker : steady).push(litQuadGeometry(q, m));
    });
    const tm = turned(TOBACCO.x, TOBACCO.back - TOBACCO.d / 2);
    for (const q of tobaccoLitQuads()) steady.push(litQuadGeometry(q, tm));
    const merge = (list: THREE.BufferGeometry[]): THREE.BufferGeometry => {
      const g = mergeGeometries(list, false);
      list.forEach((x) => x.dispose());
      if (!g) throw new Error('vending display merge failed');
      return g;
    };
    const steadyMesh = mesh(merge(steady), panelMat, [0, 0, 0], { receive: false, dynamic: true, half: 'west' });
    steadyMesh.name = 'vending_displays';
    steadyMesh.userData['reflectCard'] = false;
    const failingMesh = mesh(merge(flicker), failingMat, [0, 0, 0], { receive: false, dynamic: true, half: 'west' });
    failingMesh.name = 'vending_display_failing';
    failingMesh.userData['reflectCard'] = false;
    vendingFailingMesh = failingMesh;
  }

  await ctx.slice?.(); // P7-270: the build's tail spread over frames in a background build
  // ---- Lanterns: red paper chochin under the lantern line, and a pair at the izakaya. One instanced body, one for the caps.
  {
    const prof: THREE.Vector2[] = [];
    const H = 0.3;
    for (let k = 0; k <= 10; k++) {
      const t = k / 10;
      prof.push(new THREE.Vector2(0.035 + 0.075 * Math.sin(Math.PI * t), t * H));
    }
    const body = new THREE.LatheGeometry(prof, 14);
    const cap = new THREE.CylinderGeometry(0.04, 0.04, 0.025, 12);
    geos.push(body, cap);
    // [x, bottom y, z, cord length]: on the line the cord ends at the rope's underside (the rat's paws walk the top).
    const spots: Array<[number, number, number, number]> = [];
    for (const u of LANTERN_LINE.lanterns) {
      const p = lanternLineAt(u);
      spots.push([p[0], p[1] - 0.06 - H, p[2], 0.06 - LANTERN_LINE.radius]);
    }
    for (const x of [16.75, 19.25]) spots.push([x, 2.05, -SG.front + 0.25, 0.07]);
    const bodies = new THREE.InstancedMesh(body, lanternMat, spots.length);
    const caps = new THREE.InstancedMesh(cap, black, spots.length * 2);
    const m4 = new THREE.Matrix4();
    spots.forEach((s, i) => {
      bodies.setMatrixAt(i, m4.makeTranslation(s[0], s[1], s[2]));
      caps.setMatrixAt(i * 2, m4.makeTranslation(s[0], s[1] + 0.005, s[2]));
      caps.setMatrixAt(i * 2 + 1, m4.makeTranslation(s[0], s[1] + H - 0.005, s[2]));
      // The cord up to the rope (or to the izakaya's bracket).
      mesh(new THREE.CylinderGeometry(0.0025, 0.0025, s[3], 4), black, [s[0], s[1] + H + s[3] / 2, s[2]], { half: 'west' });
    });
    bodies.name = 'lanterns';
    caps.name = 'lantern_caps';
    bodies.castShadow = false;
    halves.west.add(bodies, caps);
    // P2B-027: each lantern swings from its top (where the cord ties on) in the wind down the arcade (+x), a little across
    // it, each out of step: paper and a light frame, stiffer than cloth.
    wind.addSwayer(
      instanceSwayer(
        'lantern',
        'lantern',
        spots.map((s, i) => ({ instances: [[bodies, i], [caps, i * 2], [caps, i * 2 + 1]] as Array<[THREE.InstancedMesh, number]>, hinge: [s[0], s[1] + H, s[2]], hem: [s[0], s[1], s[2]], axis: [0.9 + 0.15 * Math.sin(i * 2.3), 0, 0], side: [0, 0, 0.3], phase: 0.8 + i * 2.1 })),
      ),
    );
    // The izakaya's bracket the pair hangs from.
    mesh(new THREE.BoxGeometry(2.7, 0.04, 0.04), woodDark, [18, 2.42, -SG.front + 0.25], { half: 'west' });
    for (const x of [16.7, 19.3]) mesh(new THREE.BoxGeometry(0.04, 0.04, 0.3), woodDark, [x, 2.42, -SG.front + 0.12], { half: 'west' });
  }
  // The lantern line itself: a cotton rope (tube along the line) and its tie off rings on the awning fronts.
  {
    const pts = lanternLinePoints(24).map((p) => new THREE.Vector3(...p));
    const tube = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 64, LANTERN_LINE.radius, 6, false);
    mesh(tube, rope, [0, 0, 0], { cast: true, half: 'west' });
    const segs = 4;
    const lp = lanternLinePoints(segs * 4);
    for (let i = 0; i < segs; i++) {
      const a = new THREE.Vector3(...(lp[i * 4] as V3));
      const b = new THREE.Vector3(...(lp[i * 4 + 4] as V3));
      const d = b.clone().sub(a);
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize());
      const mid = a.clone().add(b).multiplyScalar(0.5);
      colliders.push({ shape: 'cylinder', pos: [mid.x, mid.y, mid.z], halfHeight: d.length() / 2, radius: LANTERN_LINE.radius, rot: [q.x, q.y, q.z, q.w], tag: 'lantern_line', surface: 'cloth' });
    }
  }
  // The drainpipe up the ramen front (Route A's pole), with its brackets.
  {
    const P = SHOTENGAI_POLES[0];
    if (P) {
      const len = P.top[1] - P.foot[1] + 0.35;
      const pipeMat = kit.surface({ color: 0x5e6458, roughness: 0.6, metalness: 0.4 });
      mesh(new THREE.CylinderGeometry(P.radius, P.radius, len, 14), pipeMat, [P.foot[0], len / 2, P.foot[2]], { cast: true, half: 'west' });
      colliders.push({ shape: 'cylinder', pos: [P.foot[0], len / 2, P.foot[2]], halfHeight: len / 2, radius: P.radius, tag: 'ramen_drainpipe', surface: 'metal' });
      for (const y of [0.6, 1.5, 2.45]) mesh(new THREE.TorusGeometry(P.radius + 0.004, 0.005, 5, 14), steelDark, [P.foot[0], y, P.foot[2]], { rot: [HALF_PI, 0, 0], half: 'west' });
      // A shoe at the foot (the outlet) and a wet stain under it.
      mesh(new THREE.CylinderGeometry(P.radius, P.radius * 1.2, 0.08, 12), pipeMat, [P.foot[0], 0.05, P.foot[2] + 0.03], { rot: [0.5, 0, 0], cast: true, half: 'west' }); // P7-247: casts, so it merges with the pipe
    }
  }

  await ctx.slice?.(); // P7-270: the build's tail spread over frames in a background build
  // ---- Decals: receipts, butts, grime and water rings on the tile, flyers and rust on the shutters.
  // P2B-021: the cook's clog prints read as white glowing soles on the cooler tile under the dawn sun: toned down (every copy
  // of the id gets the same tint, so the batch count is unchanged).
  const d = (id: string, x: number, z: number, yaw: number, scale = 1): void => {
    if (day && WASHED_BY_THE_STORM.has(id)) return;
    decalsBy[halfOf(x)].push({ id, pos: [x, 0, z], yaw, scale, orient: 'ground', ...(id === 'decal_clog_prints' ? { tint: 0x8c8c8c } : {}) });
  };
  // The scatter's grime smudges read as dark splats (blood or vomit) on the pale tile from rat height: left out here.
  for (const it of split.decals) if (it.id !== 'decal_grime_smudge') d(it.id, it.pos[0], it.pos[2], it.yaw, it.scale);
  d('decal_water_ring', 6.4, 2.0, 0.3, 1.2);
  d('decal_receipt_crumpled', 5.2, 1.6, 1.2);
  d('decal_cigarette_butts', 9.9, 3.25, 0.4, 0.9);
  d('decal_clog_prints', 3.0, 0.2, HALF_PI, 1.0);
  d('decal_clog_prints', 13.0, -0.4, HALF_PI, 1.0);
  d('decal_grime_smudge', RAMEN_DOOR_X, -3.4, 0.2, 0.5);
  d('decal_puddle_oil', 14.3, 2.0, 0.8, 0.7);
  // P7-213: by the izakaya's door, a dropped takoyaki in its sauce and a scatter of paper scraps with a snapped skewer.
  d('decal_takoyaki_dropped', 17.6, -2.55, 0.6, 0.8);
  d('decal_festival_confetti', 18.35, -2.2, 2.2, 0.9);
  const wallDecal = (id: string, x: number, y: number, row: Row, scale: number, roll = 0): void => {
    // P6-038: by day the flyers keep off the shop fronts under the half raised shutters.
    decalsBy[halfOf(x)].push({ id, pos: [x, day ? Math.max(y, SHOP_FRONT.halfUpY + 0.35) : y, row * (SG.front - 0.032)], yaw: row < 0 ? 0 : Math.PI, scale, orient: 'wall', roll });
  };
  wallDecal('decal_torn_flyer', 1.2, 1.3, -1, 0.8);
  wallDecal('decal_torn_flyer', 9.4, 1.1, -1, 0.7);
  wallDecal('decal_torn_flyer', 14.9, 1.4, 1, 0.75);
  wallDecal('decal_torn_flyer', 3.3, 1.2, 1, 0.7);
  wallDecal('decal_rust_streak', 10.8, 1.6, -1, 1.1);
  wallDecal('decal_rust_streak', 2.2, 1.7, -1, 1.0);
  wallDecal('decal_torn_flyer', 22.6, 1.3, -1, 0.8);
  wallDecal('decal_torn_flyer', 31.4, 1.2, 1, 0.7);
  // P7-213: a peeling cat sticker on a shutter at a rat's eye height (the small detail), and one higher by the tobacconist.
  wallDecal('decal_sticker_cat', 9.55, 0.42, -1, 1.0, 0.12);
  wallDecal('decal_sticker_cat', 25.4, 1.05, -1, 0.9, -0.2);
  for (const id of ['west', 'east'] as HalfId[]) {
    const decals = new DecalBatch(20, [HALVES[id].x0, -10]).addAll(decalsBy[id]).build();
    halves[id].add(decals.group);
    farDetail[id].push(decals.group);
    disposers.push(() => decals.dispose());
    // P2B-027: the torn flyers' loose bottoms lift off the shutters in the wind (taped at the top).
    wind.addFlyers(decals.group);
  }

  await ctx.slice?.(); // P7-270: the build's tail spread over frames in a background build
  // ---- Puddles: the west set mirrors the vending glow and the lanterns (one planar reflection on High); the east set is
  // the cheap env puddle on every preset (each planar set re-renders the scene).
  const westSpots: PuddleSpot[] = [
    { x: 6.6, z: 1.95, rx: 0.8, rz: 0.5, seed: 2.3, yaw: 0.1 },
    { x: 4.9, z: 1.1, rx: 0.3, rz: 0.18, seed: 5.1 },
    { x: 10.2, z: 0.55, rx: 0.4, rz: 0.24, seed: 7.7, yaw: 0.4 },
    { x: 15.2, z: -1.25, rx: 0.55, rz: 0.36, seed: 3.9, yaw: -0.3 },
    { x: 8.4, z: -1.6, rx: 0.32, rz: 0.2, seed: 1.4 },
    { x: 2.4, z: 0.9, rx: 0.36, rz: 0.22, seed: 8.2, yaw: 0.7 },
  ];
  const eastSpots: PuddleSpot[] = [
    { x: 29.6, z: 0.8, rx: 0.5, rz: 0.3, seed: 4.6 },
    { x: 24.5, z: -1.4, rx: 0.4, rz: 0.24, seed: 6.3, yaw: 0.5 },
    { x: 36.0, z: 1.6, rx: 0.36, rz: 0.2, seed: 9.1 },
  ];
  // A thin film the tile shows through (P2-135): at 0.8 cover and a near black tint they read as black stains from above.
  // P6-038: by day the arcade's puddles mirror the washed sky over the glass (a cooler, brighter water).
  const puddleLook = { y: 0.003, resolution: 768, opacity: 0.62, reflectTint: day ? 0xcfe2f4 : 0xb0bccc, tint: day ? 0x4a6e8e : 0x3a4652 };
  {
    // P6-038: no planar pass by day on High (the east set never had one): a clear morning's puddles mirror the sky, and the second pass of the scene cost 1 ms, a third of it the bake's.
    const west = createPuddleSet(day ? { ...ctx.quality, planarPuddles: false } : ctx.quality, westSpots, puddleLook);
    west.name = 'puddles_west';
    halves.west.add(west);
    // P3-023: far from the west half (a full length view from the east end) its planar puddles (High) would still re-render
    // the scene for a few far pixels (0.5 ms of High's budget): they go with the half's far detail.
    farDetail.west.push(west);
    geos.push(west.geometry);
    const r = west as THREE.Mesh & { dispose?: () => void };
    if (typeof r.dispose === 'function') disposers.push(() => r.dispose?.());
    const east = createPuddleSet({ ...ctx.quality, planarPuddles: false }, eastSpots, puddleLook);
    east.name = 'puddles_east';
    halves.east.add(east);
    farDetail.east.push(east);
    geos.push(east.geometry);
  }
  // The west puddles never see the far east half: leave it out of their reflection pass.
  disposers.push(skipInReflections(halves.east));

  // ---- Drips through the two broken panes (rain and heavy rain): drops fall 8 m, a ring spreads where they land (P2B-025:
  // `BuiltRegion.drips`, one instanced draw). One lane per pane in rain, three and a steady trickle in heavy rain; none dry.
  // pane_a falls into the drain pit, pane_b onto the tile (its puddle). A drop at the landing is the pane's drip sound.
  const drips: DripEmitter[] = BROKEN_PANES.map((p) => {
    const floor = p.id === 'pane_a' ? -0.12 : 0.004;
    const top = roofY(p.z) - 0.05;
    return { id: `drip_${p.id}`, pos: [p.x, top, p.z], height: top - floor, rate: 2.1, heavy: 1.9, lanes: 3, lanesRain: 1, spread: p.spread * 0.8, ring: 0.078, weather: 'wet', stream: 'heavy', sfx: 'sfx_drip_pane', hear: 4 };
  });

  await ctx.slice?.(); // P7-270: the build's tail spread over frames in a background build
  // ---- Light. Motivated practicals (STYLE_BIBLE): sodium pendants, the vending glow, the ramen front, the lanterns, the
  // izakaya neon, the teal drop light, the pachinko doors, the koban. Lights are never added or hidden at runtime.
  const volumes: LightVolume[] = [];
  const glare: GlareSource[] = [];
  for (const l of SODIUM_LAMPS) {
    const light = addLight(`sodium_${l.x}`, [l.x, l.y - 0.1, l.z], 0xffa04a, day ? 0 : 13, 12, 0.15, 1.5);
    // P2B-032: the bulb's glare follows the lamp's light (faint at dawn, gone by day).
    glare.push({ id: `sg_lamp_${l.x}`, ...SHOTENGAI_GLARE.lamp, at: [l.x, l.y + 0.06, l.z], light, lightBase: 13 });
    // P2B-024: at night each pendant's cone of sodium light down to the tile (it follows the lamp's light).
    if (variant.time === 'night') volumes.push({ id: `sg_lamp_${l.x}`, ...SHOTENGAI_VOLUMES.lamp, from: [l.x, l.y + 0.07, l.z], light, lightBase: 13 });
  }
  if (variant.time === 'dawn') {
    // P2B-024: the low sun through the south slope's glass, slanting down across the arcade onto the north row's shutters
    // (the key light's direction; the shutters and the floor stop each shaft). Between the trusses, one per bay pair.
    const az = THREE.MathUtils.degToRad(SHOTENGAI_LOOK.look.times?.dawn?.keyAzimuthDeg ?? 35);
    const el = THREE.MathUtils.degToRad(SHOTENGAI_LOOK.look.times?.dawn?.keyElevationDeg ?? 32);
    const sun: [number, number, number] = [-Math.sin(az) * Math.cos(el), -Math.sin(el), -Math.cos(az) * Math.cos(el)];
    const zc = SG.wall * 0.55;
    const slope = new THREE.Vector3(0, roofY(SG.wall) - roofY(0), SG.wall).normalize();
    for (const x of SHOTENGAI_VOLUMES.sunXs) {
      volumes.push({ id: `sg_sun_${x}`, ...SHOTENGAI_VOLUMES.sun, from: [x, roofY(zc) - 0.15, zc], dir: sun, up: [slope.x, slope.y, slope.z] });
      // P2B-032: the sunlit pane where the shaft comes through the glass, glaring down along the light's travel.
      glare.push({ id: `sg_sun_${x}`, ...SHOTENGAI_GLARE.sun, at: [x, roofY(zc) + 0.05, zc], axis: sun });
    }
  }
  // Out in the arcade, 1.5 m off the machines and the floor (the panels glow by themselves): closer, its specular burnt hot
  // spots into the machine fronts and the wet tile.
  addLight('vending', [6.1, 1.4, 1.6], 0xd8f2ff, 3.0, 5, 0.45);
  // Out in the arcade and up: closer, it burnt the noren and the paper windows white.
  addLight('ramen', [RAMEN_DOOR_X, 2.0, -2.3], 0xffb061, 2.4, 4.8, 0.9);
  addLight('lanterns', [lanternLineAt(0.5)[0], 1.7, lanternLineAt(0.5)[2]], 0xff5030, 2.6, 4.2, 0.3);
  addLight('drop_teal', [TOBACCO.x + TOBACCO.cup.dx, 0.32, TOBACCO_FRONT - 0.32], 0x2ee6d6, 0.6, 1.3, 0.6);
  // P2B-021: the objective must read from 20 m down the arcade: the teal cup mirrors in the wet tile (a reflection card, the
  // drop light's level) and, by night, spills a teal pool on the tile and the shutter round it (a bake fill, below).
  {
    const dropPractical = practicals[practicals.length - 1];
    const dp = dropPractical ? { practical: dropPractical } : {};
    reflectionCards.push(
      { center: [TOBACCO.x + TOBACCO.cup.dx, TOBACCO.cup.y + 0.04, TOBACCO_FRONT + 0.03], half: [0.07, 0.05, 0.01], color: 0x2ee6d6, intensity: L.drop.card, facing: [0, 0, -1], ...dp },
      // The teal strip along the machine's top (props.ts): its long streak in the wet tile reads from down the arcade.
      { center: [TOBACCO.x, TOBACCO.h - 0.07, TOBACCO_FRONT + 0.01], half: [TOBACCO.w / 2 - 0.03, 0.02, 0.01], color: 0x2ee6d6, intensity: L.drop.card, facing: [0, 0, -1], ...dp },
    );
  }
  // P3-023: the pachinko's light is the east half's (`east.ts`, with the koban's).
  // The alley's own sodium lamp over its far end (the turn toward the back alley).
  addLight('alley', [(ALLEY.x0 + ALLEY.x1) / 2, 1.7, SG.front + ALLEY.depth - 1.0], 0xff9e3d, 3.6, 4.2, 0.15);
  // Coloured spill from the neon signs that have one (the izakaya's pink onto the tile in front of it).
  for (const s of SHOTENGAI_SIGNS) if (s.spill) addLight(`spill_${s.id}`, [s.pos[0] + s.spill.offset[0], s.pos[1] + s.spill.offset[1], s.pos[2] + s.spill.offset[2]], new THREE.Color(s.spec.color).getHex(), s.spill.intensity, s.spill.distance, 0.04);

  // P2B-021 bake fills by night: the sodium lamps' spill on the shop fronts and upper walls (a pool per lamp, darker between),
  // the pharmacy sign's cold white on its wall. Bake only (`addBakeFill`): no gem, no probes, no GPU cost.
  if (variant.time === 'night') {
    for (const l of SODIUM_LAMPS) {
      for (const row of [-1, 1] as Row[]) addBakeFill(halves[halfOf(l.x)], [l.x, L.fills.facadeY, row * 2.7], { color: 0xffa04a, intensity: L.fills.facade, distance: L.fills.facadeReach, decay: 1.5 }, `fill_sodium_${l.x}_${row}`);
    }
    addBakeFill(halves.west, [11.8, 3.0, -3.0], { color: 0xd8e6ff, intensity: L.fills.sign, distance: 2.5, decay: 1.7 }, 'fill_pharmacy_sign');
    addBakeFill(halves.west, [TOBACCO.x + TOBACCO.cup.dx, 0.25, TOBACCO_FRONT - 0.35], { color: 0x2ee6d6, intensity: L.drop.fill, distance: L.drop.fillReach, decay: 1.7 }, 'fill_drop_teal');
    // The top strip's teal on the shutter over the machine: a patch that shows over the bicycles from down the arcade.
    addBakeFill(halves.west, [TOBACCO.x, TOBACCO.h + 0.1, TOBACCO_FRONT + 0.12], { color: 0x2ee6d6, intensity: L.drop.halo, distance: L.drop.haloReach, decay: 1.7 }, 'fill_drop_halo');
    // P7-301: the dining room's lamp on the ramen alcove's counter and side walls (the doorway read as a black hole at rat eye).
    addBakeFill(halves.west, [RAMEN_DOOR_X + 0.15, 1.5, -(SG.front + RAMEN.alcove * 0.55)], { color: 0xffc080, intensity: 1.4, distance: 1.3, decay: 1.6 }, 'fill_ramen_alcove');
    // P7-301: the lattice windows' glow up on the awning's lining (from rat eye the awning is its underside).
    addBakeFill(halves.west, [(AWNING_RAMEN.x0 + AWNING_RAMEN.x1) / 2, 1.85, (AWNING_RAMEN.z0 + AWNING_RAMEN.z1) / 2], { color: 0xffb878, intensity: 0.9, distance: 1.3, decay: 1.6 }, 'fill_ramen_awning');
    // P7-327: the lattice windows' and the door panes' glow down on the koshi wainscot and the plinth (the front read dim at
    // rat eye), and the alley's lamp on its own walls and floor by the mouth (sg_route_b_alley sat at the light check's edge).
    addBakeFill(halves.west, [RAMEN_DOOR_X, 0.55, -(SG.front - 0.45)], { color: 0xffc488, intensity: 0.8, distance: 1.6, decay: 1.6 }, 'fill_ramen_koshi');
    addBakeFill(halves.west, [(ALLEY.x0 + ALLEY.x1) / 2, 1.3, SG.front + 1.3], { color: 0xffb478, intensity: 1.6, distance: 2.6, decay: 1.5 }, 'fill_alley_mouth');
  }

  // P2-020: pooled carrier lights for the bicycle patrol's headlight (spawned by M04, M05, M09 or a scenario) and, P2-033,
  // Inspector Mori's flashlight (M09): built here at intensity 0 so the load's warm up compiles every shader with them; a
  // carrier only changes its intensity. P2B-003: built hidden; a load whose mission brings a carried light shows them
  // before the warm up (`showCarrierLights`).
  addCarrierLights(root, 2);

  /**
   * P2-181: the noren sign's flat face becomes split cloth (`clothNorenFromSign`): four panels with folds hung from the rod,
   * the sign's picture spread over them, warm light from the shop showing through the dye and the white lettering. P2B-027:
   * one mesh, swayed by the region's wind (the draught out of the doorway and the arcade's gusts).
   */
  const clothNoren = (group: THREE.Group, width: number, height: number): void => {
    const c = clothNorenFromSign(group, width, height, { panels: 4, gap: 0.012, fold: 0.008, seed: 3, v: [0.11, 0.89] });
    if (!c) return;
    lookMats.noren = c.material;
    wind.adoptMesh(c.noren.mesh, c.noren.pieces);
    disposers.push(() => c.noren.dispose());
  };

  // P2B-021: low mist banks lying on the tile at dawn (STYLE_BIBLE "Shotengai arcade": dawn mist near the floor).
  const mist = variant.time === 'dawn' ? createGroundMist(mistBanks(0.5, SG.x1 - 0.5, SG.pillar - 0.6, L.mist.step, 7), { color: L.mist.color, opacity: L.mist.opacity }) : null;
  if (mist) {
    root.add(mist.mesh);
    disposers.push(() => mist.dispose());
  }

  // Steam curling out of the ramen doorway over the noren and up under the awning (P2-181, CH1 intro "behind the steam"),
  // and out of the shop's kitchen vent high on its front (P2B-025: one steam pool for the region, lit by the lights).
  const steam: SteamEmitter[] = [
    { id: 'ramen_noren', pos: [RAMEN_DOOR_X, RAMEN.hangBottom + 0.05, -SG.front + 0.14], count: 14, period: 5, rise: 0.75, drift: [0.05, 0, 0.5], spread: 0.2, size: [0.16, 0.6], opacity: day ? 0.16 : 0.26, albedo: 0xe0d8cc, glow: day ? undefined : 0x3a2412 },
    { id: 'ramen_vent', pos: [RAMEN_VENT.x, RAMEN_VENT.y - 0.04, -SG.front + RAMEN_VENT.d + 0.02], count: 10, period: 4.2, rise: 0.9, drift: [0.12, 0, 0.45], spread: 0.08, size: [0.1, 0.55], opacity: day ? 0.14 : 0.22, albedo: 0xd8d2c8 },
  ];
  {
    // The vent: a small steel hood with a louvred face on the shop's front over the awning.
    // P7-247: the arcade's rail steel (it was its own material, a draw of its own); merged with the statics.
    const parts: THREE.BufferGeometry[] = [new THREE.BoxGeometry(0.34, 0.24, RAMEN_VENT.d).translate(0, 0, RAMEN_VENT.d / 2)];
    for (let k = 0; k < 4; k++) parts.push(new THREE.BoxGeometry(0.3, 0.012, 0.03).rotateX(0.6).translate(0, -0.08 + k * 0.05, RAMEN_VENT.d + 0.006));
    const g = mergeGeometries(parts);
    for (const p of parts) p.dispose();
    if (g) mesh(g, rail, [RAMEN_VENT.x, RAMEN_VENT.y, -SG.front], { half: 'west' });
  }

  // P2B-026 living world (`src/render/lightMotion.ts`): neon buzz, a failing vending display, the train through the roof.
  const motion = lightMotionFor(root);
  let motionScale = 1;
  await ctx.slice?.(); // P7-270: the build's tail spread over frames in a background build
  // ---- Signage (needs a DOM canvas; skipped in Node tests). Every text is from the word list.
  const signs: SignBuild[] = [];
  let faceAtlas: FaceAtlas | null = null;
  const facePieces: FacePiece[] = [];
  const atlasNeon: Array<{ ch: number; base: number; card: Omit<ReflectionCardSpec, 'intensity'> }> = [];
  let bulbCh: [number, number] | null = null;
  // Without a DOM (Node) there are no signs and no atlas: the bulb geometry is only disposed.
  if (!hasDom) geos.push(...eastBuilt.bulbs.sets);
  if (hasDom) {
    await ensureSignageFonts();
    const byId = new Map<string, SignBuild>();
    // P7-247: one frame material for every sign; the frames of a half merge into one mesh (the signs never move): one draw
    // for all of them instead of one each. Out of the bake, as they were (signs need a DOM: a Node build has none, and the
    // bake layout hash must match the browser's).
    const frameMat = signFrameMaterial(kit);
    const frames: Record<HalfId, THREE.Mesh[]> = { west: [], east: [] };
    // P7-272: the pachinko front's sign faces go on one face atlas with the marquee's bulbs (one draw); their own planes
    // stay in the sign groups, hidden (the flicker probe's screen box reads them).
    const hiddenFace = kit.track(new THREE.MeshBasicMaterial({ visible: false }));
    let signT = performance.now();
    for (const s of SHOTENGAI_SIGNS) {
      // P7-270: a sign's canvas costs a few ms: a background build gives the frame back every ~8 ms of them.
      if (ctx.slice && performance.now() - signT > 8) {
        await ctx.slice();
        signT = performance.now();
      }
      const first = s.faceOf ? byId.get(s.faceOf) : undefined;
      const b = buildSign(s.spec, kit, { frameMat, ...(first ? { faceOf: first } : {}) });
      byId.set(s.id, b);
      b.group.position.set(...s.pos);
      b.group.rotation.y = s.yaw;
      halves[halfOf(s.pos[0])].add(b.group);
      // P7-272: every frame receives shadows (the neon ones did not: one merged frame mesh a half, not two; dark steel).
      if (b.frame) {
        b.frame.receiveShadow = true;
        frames[halfOf(s.pos[0])].push(b.frame);
      }
      signs.push(b);
      const onAtlas = FACE_ATLAS_SIGNS.has(s.id) && !first ? facePieceOf(s, b, halves[halfOf(s.pos[0])], hiddenFace) : null;
      if (onAtlas) facePieces.push(onAtlas.piece);
      if (b.practical && !onAtlas) practicals.push(b.practical);
      // P2B-026: the izakaya's and the pachinko parlour's neon buzz (irregular small drops, now and then a drop out).
      const neon = b.practical;
      if (neon && s.spec.style === 'neon') {
        const ch = onAtlas ? facePieces.length - 1 : -1;
        if (onAtlas) atlasNeon.push({ ch, base: neon.emissiveBase ?? 1, card: onAtlas.card });
        motion.addFlicker({
          id: `neon_${s.id}`,
          kind: 'neon',
          seed: s.spec.seed ?? 1,
          where: b.group,
          apply: (sm) => {
            if (neon.emissiveBase === undefined) return;
            const k = neon.emissiveBase * practicalLevel(neon, motionScale) * sm.level;
            if (ch >= 0) faceAtlas?.setLevel(ch, k);
            else if (neon.material) neon.material.emissiveIntensity = k;
          },
        });
      }
      if (s.id === 'noren') clothNoren(b.group, s.spec.width, s.spec.height);
    }
    // P7-272: the marquee's two bulb sets join the atlas (each set its own channel, the chase writes their levels).
    const B = eastBuilt.bulbs;
    bulbCh = [facePieces.length, facePieces.length + 1];
    B.sets.forEach((geo, k) => facePieces.push({ name: `pachinko_bulbs_${k}`, ...solidPicture(B.color, B.glow), geo: oneUV(geo), roughness: B.roughness, metalness: 0, level: B.levels(0, 1)[k] }));
    faceAtlas = buildFaceAtlas(facePieces, 'sg_pachinko_faces');
    halves.east.add(faceAtlas.mesh);
    textures.push(...faceAtlas.textures);
    kit.track(faceAtlas.material);
    geos.push(faceAtlas.geometry);
    const atlas = faceAtlas;
    for (const n of atlasNeon) reflectionCards.push({ ...n.card, intensity: n.base, level: () => atlas.level(n.ch) / n.base });
    for (const id of ['west', 'east'] as HalfId[]) {
      const merged = mergeStaticMeshes(halves[id], frames[id], `sign_frames_${id}`);
      geos.push(...merged.geos);
      for (const m of merged.meshes) {
        delete m.userData['bake'];
        m.userData['reflectCard'] = false;
      }
      // A half with a single frame leaves it as it was, tagged a bake target by the merge: untag it too.
      for (const m of frames[id]) if (m.parent) delete m.userData['bake'];
    }
  }

  await ctx.slice?.(); // P7-270: the build's tail spread over frames in a background build
  // ---- Merge the static hand built meshes by material, per half.
  for (const id of ['west', 'east'] as HalfId[]) {
    await ctx.slice?.(); // P7-270: one half's merge a frame
    const merged = mergeStaticMeshes(halves[id], statics[id], `shotengai_static_${id}`);
    geos.push(...merged.geos);
    // P3-023: the hall pictures and the koban's glass have explicit cards per pane (one automatic card would span them all).
    for (const m of merged.meshes) if (eastBuilt.explicitCards.includes(m.material as THREE.Material)) m.userData['reflectCard'] = false;
  }
  // P2B-021: the vertex bake's base density per surface. At 0.5 m everywhere the arcade's 40 m of floor, upper walls and
  // street added 76k triangles (the bake's cap is 45k): the floor keeps a finer grid than the walls high over the rat.
  {
    const T = day ? SHOTENGAI_BAKE_TESS_DAY : SHOTENGAI_BAKE_TESS;
    const tess = new Map<THREE.Material, number>([
      [tile, T.floor],
      [soot, T.upper],
      [asphalt, T.street],
      [pillarMat, T.front],
      [brick, T.front],
      ...shutterMats.map((m) => [m, T.front] as [THREE.Material, number]),
    ]);
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || m.userData['bake'] !== 'target' || Array.isArray(m.material)) return;
      const t = tess.get(m.material);
      if (t !== undefined) m.userData['bakeTess'] = t;
      // P6-038: a day bake is AO only, and its High cost was spread over the ~24 patched materials (no one of them over the
      // bench's noise, all together 0.4 ms). By day only the big surfaces take it; the small things still shade them as occluders.
      if (day) {
        if (t === undefined) {
          m.userData['bake'] = 'occluder';
          return;
        }
        const big = m.material === tile ? 'floor' : 'walls';
        m.userData['bakeBudget'] = { group: big, max: SHOTENGAI_DAY_BAKE_BUDGET[big] };
      }
    });
  }

  await ctx.slice?.(); // P7-270: the build's tail spread over frames in a background build
  // ---- Anchors, camera poses.
  const anchors: BuiltRegion['anchors'] = {};
  for (const [name, a] of Object.entries(SHOTENGAI_ANCHORS)) anchors[name] = { pos: new THREE.Vector3(...a.pos), yaw: a.yaw, ...(a.pitch !== undefined ? { pitch: a.pitch } : {}) };
  const pose = (pos: V3, target: V3): CameraPose => ({ pos, target });
  const cameraPoses: BuiltRegion['cameraPoses'] = {
    overview: pose([1.4, 4.9, -3.1], [9.8, 0.3, 1.3]),
    overview_east: pose([21.5, 5.2, 2.6], [32, 0.2, -0.4]),
    // P3-023: down the whole arcade from over the east exit, and the east half's dressing.
    overview_full: pose([39.0, 3.2, 1.3], [18.0, 0.4, -0.5]),
    pachinko: pose([26.6, 0.3, -1.2], [25.9, 1.2, -3.9]),
    koban: pose([33.2, 0.3, 0.6], [34.2, 1.2, 2.8]),
    walkway: pose([24.0, 5.35, -2.6], [33.0, 4.7, -2.6]),
    ramen: pose([6.0, 0.25, -1.6], [6.0, 1.0, -3.9]),
    vending: pose([6.2, 0.2, 0.6], [6.1, 0.8, 3.6]),
    puddle: pose([6.3, 0.07, -0.3], [6.1, 0.5, 3.4]),
    tobacco: pose([9.3, 0.18, 1.8], [9.3, 0.4, 3.6]),
    bikes: pose([12.4, 0.35, 0.8], [14.3, 0.4, 3.5]),
    lantern_line: pose([5.0, 1.2, 2.0], [8.2, 2.1, -0.2]),
  };

  // P2B-018: the arcade's ambience (roof rain, pane drips, hums, pachinko, the train, a far bell, shutters, dawn birds) is
  // in src/data/ambience.json.

  // P2B-026: the failing vending display.
  const failingVending = vendingFailing as Practical | null;
  if (failingVending) {
    motion.addFlicker({
      id: 'vending_failing',
      kind: 'vending',
      seed: 6607,
      ...(vendingFailingMesh ? { where: vendingFailingMesh } : {}),
      apply: (sm) => {
        if (failingVending.material && failingVending.emissiveBase !== undefined) failingVending.material.emissiveIntensity = failingVending.emissiveBase * practicalLevel(failingVending, motionScale) * sm.level;
      },
    });
  }
  // P2B-026: the distant train (the ambience one-shot, 45 m east) throws its lit windows through the roof glass: a band of
  // pale light runs along the glass and the upper walls, east to west, peaking with the train's rumble (the audio swell's
  // peak, `lightMotionSync.train`). At night only; cheap: one card, drawn only while the train passes.
  if (variant.time === 'night') {
    const ry = (z: number): number => roofY(z) - 0.03;
    const wallY0 = 4.0;
    const geo = quadCard([
      { o: [SG.x0, ry(-SG.wall), -SG.wall], a: [SG.x1 - SG.x0, 0, 0], b: [0, ry(0) - ry(-SG.wall), SG.wall] },
      { o: [SG.x0, ry(0), 0], a: [SG.x1 - SG.x0, 0, 0], b: [0, ry(SG.wall) - ry(0), SG.wall] },
      { o: [SG.x0, wallY0, -SG.front + 0.012], a: [SG.x1 - SG.x0, 0, 0], b: [0, SG.eave - 0.05 - wallY0, 0] },
      { o: [SG.x0, wallY0, SG.front - 0.012], a: [SG.x1 - SG.x0, 0, 0], b: [0, SG.eave - 0.05 - wallY0, 0] },
    ]);
    const band = { from: SG.x1 + 8, to: SG.x0 - 8, half: 6, period: 1.6, duty: 0.45, y: [wallY0, SG.eave] as [number, number] };
    motion.addSweep({
      id: 'train_roof',
      kind: 'train',
      mode: 'band',
      geometry: geo,
      color: 0xcfe2ff,
      gain: 0.085,
      train: { dur: 6 },
      band,
      focus: (u) => [band.from + (band.to - band.from) * u, SG.eave, 0],
      focusRadius: 4,
    });
  }

  const lanternLight = practicals.find((p) => p.light?.name === 'lanterns');
  let frames = 0;
  const farShown: Record<HalfId, boolean> = { west: true, east: true };
  const showFar = (id: HalfId, on: boolean): void => {
    if (farShown[id] === on) return;
    farShown[id] = on;
    for (const o of farDetail[id]) o.visible = on;
  };
  const update = (t: number, _dt: number, look: ResolvedLook, camera?: THREE.Camera): void => {
    if (camera && ++frames > FAR_DETAIL.afterFrames) {
      const x = camera.position.x;
      showFar('west', x < SG.mid + FAR_DETAIL.gap);
      showFar('east', x > SG.mid - FAR_DETAIL.gap);
    }
    motionScale = look.lighting.practicals;
    motion.update(t);
    // The lanterns breathe a little (a candle like flutter in the paper); P2B-027: the noren, lanterns, valances and flyers
    // sway in the wind.
    if (lanternLight?.light && lanternLight.lightBase !== undefined) lanternLight.light.intensity = lanternLight.lightBase * practicalLevel(lanternLight, look.lighting.practicals) * (0.94 + 0.06 * Math.sin(t * 5.3) * Math.sin(t * 2.1));
    wind.update(t);
    mist?.update(t);
    eastBuilt.update(t, look.lighting.practicals);
    if (faceAtlas && bulbCh) {
      const [a, b] = eastBuilt.bulbs.levels(t, look.lighting.practicals);
      faceAtlas.setLevel(bulbCh[0], a);
      faceAtlas.setLevel(bulbCh[1], b);
    }
  };

  const smallIds = new Set(['coin', 'cigarette_butt', 'bottle_cap', 'paper_ball', 'paper_scrap', 'can_drink', 'can_crushed', 'pull_tab', 'rubber_band', 'chopsticks']);
  return {
    id: 'shotengai',
    clutter: clutterSet,
    root,
    colliders,
    navSources: [navFloor],
    anchors,
    cameraPoses,
    poles: SHOTENGAI_POLES,
    balanceLines: SHOTENGAI_BALANCE,
    squeezeGaps: VENDING_GAPS,
    hideSpots: SHOTENGAI_HIDE_SPOTS,
    // P3-034: M18's Thread-Line hooks under three truss ties over the roof walkway (the runtime draws the eyes and tags).
    // P7-203: each lands `back` (on the walkway the line was thrown from): a jump is held until the swing throws that way, and
    // the Let go cue shows (without it a jump let go at once, over the arcade's 4.9 m drop). The cue from a 34 degree arc: the
    // pumped roof swing only just reaches the default 52.
    hooks: ROOF_HOOKS.map((h) => ({ id: h.id, point: [h.point[0], h.point[1], h.point[2]] as [number, number, number], facing: [0, 0] as [number, number], surface: 'metal' as const, land: 'back' as const, releaseArc: ROOF_HOOK_RELEASE_ARC })),
    // P3-033: M17's Dobu-kai tail walks the west half's floor (the ramen front, the vending row, the bikes, the pawn shop's
    // shutter) and a little past the middle: the rat nav grid covers that much only (built on the tail's spawn).
    ratNav: { min: [0.3, -3.88], max: [22.0, 3.88] },
    // P2-172: the alley mouth is 1.4 m wide and the ramen doorway 0.9 m: walking in anywhere across them takes the link.
    // P3-033: the east exit is the arcade's whole open end (the street barrier at x 40.35): 1.6 m round its anchor covers the
    // middle 2.6 m at the barrier, where the lane runs on under the railway (M17 is the only mission it opens for).
    linkRadius: { alley_mouth: 0.7, ramen_noren: 0.45, east_exit: 1.6 },
    interactables: [TOBACCO_DROP],
    // P3-023: the Golden Dragon's roar leaks out through its glass front (a weak constant zone in front of the doors; the
    // hall's own zone is the pachinko region's).
    masking: [roarZone({ id: 'pachinko_front_roar', center: [26, 0.5, -3.4], radius: 2.2, factor: 0.7 })],
    // P3-023: the automatic doors see the walkers and the rat each step and swap their collider through the physics api.
    stepActors: (dt, humans, rat) => eastBuilt.stepActors(dt, humans, rat),
    onPhysics: (api) => eastBuilt.onPhysics(api),
    // P2B-013: a long covered hall with a glass roof.
    reverb: 'arcade',
    // Covered by the glass roof: no rain falls inside; the floor stays wet from the weather (wetness is the look's).
    // P6-038: the clear morning takes the outdoor sky light (the glass is washed; a covered arcade by day is not a dark room).
    indoor: !(day && variant.weather === 'clear'),
    // P2B-009: the tiles are wet from the weather under the roof: the SSR (High) and reflection cards (Medium) mirror on them.
    wetFloor: true,
    // P2B-015: the claws splash in the puddles (drawn a little larger than where they are deep enough to splash) and ring
    // on the drain grates; foley only, the floor colliders and the noise stay tile.
    foleySpots: [
      ...[...westSpots, ...eastSpots].map((p) => ({ x: p.x, z: p.z, rx: p.rx * 0.85, rz: p.rz * 0.85, ...(p.yaw !== undefined ? { yaw: p.yaw } : {}), surface: 'water' as const })),
      ...[DRAIN_A, DRAIN_B].map((d) => ({ x: d.x, z: d.z, rx: 0.34, rz: 0.12, surface: 'metal' as const })),
    ],
    reflectionCards,
    // P2B-024: the pendants' cones at night, the sun shafts through the roof glass at dawn, with dust motes (Medium and High).
    volumes,
    // P2B-032: glare on the pendants' bulbs and, at dawn, the sun through the roof glass (Medium fainter, High with ghosts).
    glare,
    // P2B-026: neon buzz, the failing vending display, the train's light through the roof glass.
    lightMotion: motion,
    wind,
    drips,
    steam,
    // P2B-028: moths round each sodium pendant at night and dusk (under its shade, over the lane).
    ...(variant.time === 'night' || variant.time === 'dusk'
      ? { creatures: { moths: SODIUM_LAMPS.map((l) => ({ id: `sg_moths_${l.x}`, at: [l.x, l.y + 0.06, l.z] as [number, number, number], radius: 0.42, count: 9, size: 0.05, lit: 0xffd2a0, min: [l.x - 0.75, l.y - 0.5, l.z - 0.75] as [number, number, number], max: [l.x + 0.75, l.y + 0.07, l.z + 0.75] as [number, number, number] })) } }
      : {}),
    // The street neon environment washed the whole wet floor teal and magenta; the arcade reflects its warm sodium lamps.
    // P6-038: by day the default sky environment (the morning's puddles mirror it).
    ...(day ? {} : { env: 'lantern' as const }),
    // Render only night lift (the stealth light is unchanged): with the warm env the views sat at mean 0.07 (lightcheck WARN).
    exposureBoost: 1.5,
    // P2B-021 look pass (render only, STYLE_BIBLE "Shotengai arcade"): none of it feeds the light gem.
    aoScale: L.aoScale,
    look: L.look,
    ...(L.bake[tod] ? { bakeLook: L.bake[tod] } : {}),
    practicals,
    shadow: { center: new THREE.Vector3(6, 0, 0), halfSize: 5, follow: true },
    groundY: 0,
    debugCommand: (cmd, arg) => {
      if (cmd === 'hideSpots') return SHOTENGAI_HIDE_SPOTS;
      // P3-023: the pachinko's automatic doors (how open, whether the collider is out, who holds them, how often they opened).
      if (cmd === 'shotengaiDoors') return eastBuilt.debug();
      if (cmd === 'shotengaiFar') return { ...farShown, objects: { west: farDetail.west.length, east: farDetail.east.length } };
      // The small things (coins, butts, caps, cans, clutter) with their positions: the views check some lie within 2 m of the rat.
      if (cmd === 'shotengaiSmall') return [...place, ...clutterPlaced].filter((p) => smallIds.has(p.id) || propKit.def(p.id).family === 'small').map((p) => [p.id, ...p.pos]);
      if (cmd === 'shotengaiLook') {
        // P2B-021 debug: retune the look pass's material numbers live ({shutterLift, shutterMetal, shutterRough, tileTint,
        // tileWetRough, panel, noren, lanterns}); a region look change afterwards (`regionLook`) reapplies the wetness.
        const a = (arg ?? {}) as Record<string, number>;
        const wetOf = (m: THREE.MeshStandardMaterial): { spec: { dryRoughness: number; wetRoughness: number }; baseColor: THREE.Color } | undefined => m.userData['wet'] as never;
        shutterMats.forEach((m, i) => {
          if (typeof a['shutterLift'] === 'number') wetOf(m)?.baseColor.set(SHUTTER_TINTS[i] ?? 0xffffff).multiplyScalar(a['shutterLift']);
          if (typeof a['shutterMetal'] === 'number') m.metalness = a['shutterMetal'];
          if (typeof a['shutterRough'] === 'number') {
            m.roughness = a['shutterRough'];
            const w = wetOf(m);
            if (w) w.spec.dryRoughness = a['shutterRough'];
          }
        });
        if (typeof a['tileTint'] === 'number') wetOf(tile)?.baseColor.setHex(a['tileTint']);
        if (typeof a['tileWetRough'] === 'number') {
          const w = wetOf(tile);
          if (w) w.spec.wetRoughness = a['tileWetRough'];
        }
        if (typeof a['panel'] === 'number' && lookMats.panelPractical) lookMats.panelPractical.emissiveBase = a['panel'];
        if (typeof a['noren'] === 'number' && lookMats.noren) lookMats.noren.emissiveIntensity = a['noren'];
        if (typeof a['lanterns'] === 'number') lanternPractical.emissiveBase = a['lanterns'];
        return true;
      }
      if (cmd === 'shotengaiSigns') return SHOTENGAI_SIGNS.map((s) => ({ id: s.id, lines: s.spec.lines, pos: s.pos, built: hasDom }));
      if (cmd !== 'shotengaiInfo') return undefined;
      return {
        time: variant.time,
        weather: variant.weather,
        placed: place.length,
        batchMeshes: batchStats,
        lights: [...lightNames],
        signs: signs.length,
        routes: ROUTES,
        surfaces: FLOOR_SURFACES.map((p) => ({ id: p.id, surface: p.surface })),
        halves: { west: halves.west.children.length, east: halves.east.children.length },
      };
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

export const shotengai: RegionModule = {
  id: 'shotengai',
  build: (ctx, variant) => build(ctx, variant),
};
