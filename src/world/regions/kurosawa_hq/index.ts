import * as THREE from 'three';
import type { Vec3Tuple } from '../../../core/events';
import { boxFromBounds, type ColliderDesc } from '../../../physics/colliders';
import { assets, getTexture, releaseTexture } from '../../../assets/registry';
import { atmosphereClock } from '../../../render/atmosphere';
import { addBakeFill, type BakeFill } from '../../../render/bakeData';
import { setStealthIntensity } from '../../../systems/lightSources';
import { hashUnit } from '../../../render/flicker';
import { lightMotionCalm } from '../../../render/lightMotion';
import { CARRIED_DECAY, READABILITY_DECAY } from '../../../render/lightingRig';
import type { RegionLook } from '../../../render/look';
import type { Practical } from '../../../render/materials';
import { createPuddleSet, type PuddleSpot } from '../../../render/puddle';
import type { ReflectionCardSpec } from '../../../render/reflectionCards';
import type { FoleySpot } from '../../../audio/foley';
import type { Gnawable } from '../../../systems/gnaw';
import { gnawStage } from '../../../systems/gnawSets';
import type { Surface } from '../../../systems/noise';
import { PropBatch } from '../../prefabs/batch';
import { DecalBatch, type DecalPlacement } from '../../prefabs/decals';
import { tiledBox, tileForMaterial } from '../../prefabs/geom';
import { mergeStaticMeshes } from '../../prefabs/mergeStatic';
import { PartBuilder, type V3 } from '../../prefabs/parts';
import { castsShadow, type PropMatId } from '../../prefabs/propMats';
import { PropKit } from '../../prefabs/propKit';
import { dressRoofParts, ROOF_EDGE_DECALS, ROOF_EDGE_PUDDLES, ROOF_EDGE_SMALLS } from './dressing';
import type { Placement } from '../../prefabs/placement';
import type { BuildContext, BuiltRegion, CameraPose, RegionModule, RegionPhysicsApi, RegionVariant } from '../../region';
import { StormSky } from '../harbor/stormFx';
import { DrainStorm, type StormLightSpec } from '../storm_drains/storm';
import { ARENA_BOUNDS, ARENA_SPOTS, OPEN_LINES, openLine, roofArena } from './arena';
import { buildCity } from './city';
import { ParapetSpray } from './spray';
import { BOLT_SPOTS, letterGap, ROOF_HAZ, RoofHazards, slamTarget, type LetterState } from './hazards';
import { BoltHeads, LaneMark, LetterView, MastBendView, type LetterParts } from './hazardView';
import { buildGlyphTubes, standoffs, type GlyphId } from './signGlyphs';
import {
  BOLT,
  BOLTS,
  CATWALK,
  COLLAR,
  FALL_KILL,
  FEED,
  FRAME,
  GALLERY,
  GANTRY,
  GAP,
  GUY,
  GUY_BLOCK,
  GUY_FEET,
  HALF_PI,
  KUROSAWA_ANCHORS,
  KUROSAWA_POLES,
  TAIL_HOLD_SPOT,
  kurosawaLines,
  LADDER,
  LETTER_FALL,
  MAST,
  MAST_BEND,
  PARAPET,
  PLANT,
  ROOF,
  ROOF_GUSTS,
  ROUTES,
  SIGN,
  SKYLIGHT,
  SLICK,
  STAIR,
  STRUT,
  TANK,
  TANK_LEGS,
  VENT,
  VENTS,
} from './layout';

const ID = 'kurosawa_hq';

/**
 * Kurosawa-gumi HQ (regions.json "kurosawa_hq", P6-027): the roof, the typhoon arena of M49. Numbers, anchors and routes in `layout.ts`, the
 * fight's view of it in `arena.ts`. Night; clear, rain and storm.
 *
 * Systems: the tank's ladder and the frame's strut (poles), the south guy and the feed pipe (balance lines), the typhoon zone over the roof in
 * the storm with its lees, a wet strip before the gap in the parapet, the fall past the frame (a knock out), the human floor (navmesh).
 *
 * The storm is the harbor's: `StormSky` for the sky, `DrainStorm` for the lightning, the render system's slanted rain; this file sets only the
 * lights it flares. The two letters are groups of their own: 黒 stands on its hinge line for the fall (P6-029: `hazards.ts`, `hazardView.ts`),
 * out of the bake, and its light is left out of the bounce (`bakeSkip`): when it falls and goes dark nothing of it stays on the roof.
 * The look (P6-032, STYLE "Kurosawa roof"): the sign's red is the key, on the wet roof, in the puddles and on wet fur; the cold fills are render only and keep the far roof
 * readable; the lightning flares the same lights; `spray.ts` tears spray off the parapets; `city.ts` is the city far under it. When 黒 is down the pocket fill takes over what
 * its light gave the south side, and the over fill lifts the fallen panel's back.
 */
export const KUROSAWA_LOOK = {
  ambient: 0.8,
  exposureBoost: 1.3,
  aoScale: 1.1,
  look: {
    envScale: 0.9,
    hemiGround: 0x3a3238,
    fogColor: 0x10161c,
    vignette: 0.4,
    fillReach: 2.4,
    wetness: 0.4,
    weathers: { storm: { skyTop: 0x0a0d10, skyHorizon: 0x1c2327, fogColor: 0x171d21, fogScale: 0.5, wetness: 0.95, envScale: 1.1 }, rain: { wetness: 0.8, skyTop: 0x0c1116, skyHorizon: 0x262e34 }, clear: { skyTop: 0x0c1218, skyHorizon: 0x2c363e } },
  } satisfies RegionLook,
  /** The neon: its tubes' strength, the panel's own stripes, the storm flash's gains (P5-030 method). */
  neon: { color: 0xff2c1c, core: 0xff5a44, tube: 2.3, halo: 0.34, panel: 0.22 },
  flash: { neon: 0.3, fill: 3.0, dome: 2.4 },
  /** The floor's mirror of a letter: soft sides, wider than the letter (P6-029: the card's edge drew a hard line at z 9.8 once 黒 was down). */
  card: { blurX: 0.09, blurX0: 0.22 },
  /** A dark wet concrete keeps a low lift of its own (the parapets' and the kerb's faces under the rain). */
  concreteLift: 0.2,
  /** The storm dome's level: a rat pressed to a parapet sees mostly sky. */
  skyLift: 1.5,
} as const;

/** The bake's triangle budget per part (a 20 x 16 m roof). */
export const KUROSAWA_BAKE_BUDGET = { floor: 700, walls: 500, props: 700 } as const;

/**
 * The lights. Gem read: the neon, the door's lamp, the tank's work lamp. Render only (`fill`): the cold fills that keep the far roof readable.
 * P7-311: each neon light is drawn weaker and shorter (`drawn`, `drawnDist`) than the gem reads it (`cd`, `dist`, set with
 * `setStealthIntensity`): at 34 and 30 cd over 14 m it washed the whole wet roof red to the door (M49_climb s4, s5); now the red
 * lies on the panels, the bay at the sign's foot and the roof's mirror of the tubes, and the stealth numbers do not move.
 */
const NEON_LIGHTS: ReadonlyArray<{ id: string; at: Vec3Tuple; cd: number; dist: number; drawn: number; drawnDist: number }> = [
  { id: 'neon_kuro', at: [15.2, 3.4, 7.1], cd: 34, dist: 14, drawn: 11, drawnDist: 8 },
  { id: 'neon_sawa', at: [15.2, 3.4, 11.7], cd: 30, dist: 14, drawn: 10, drawnDist: 8 },
];
/** P7-311: the roof's mirror of a letter (a reflection card, rain and storm): weaker, so the bay reads wet, not painted red. */
const NEON_CARD = 0.4;
const DOOR_LAMP = { at: [4.14, 2.12, 7.4] as Vec3Tuple, color: 0xffcf98, cd: 7, dist: 6.5 } as const;
const TANK_LAMP = { at: [16.6, 2.3, 0.7] as Vec3Tuple, aim: [18.4, 0, 2.6] as Vec3Tuple, color: 0xd8e6f0, cd: 8, dist: 7 } as const;
const FILLS: ReadonlyArray<readonly [number, number, number, number, number, number]> = [
  // x, y, z, candela, reach, colour.
  [6.0, 2.6, 3.4, 6.0, 9, 0xb4c8dc],
  [6.4, 2.6, 12.2, 5.6, 9, 0xb4c8dc],
  [11.6, 2.4, 3.2, 5.4, 7, 0xb4c8dc],
  // Behind the sign: its red spilling round the frame.
  [18.6, 3.6, 9.0, 8, 9, 0xc87074],
  // P7-311: a pale cool fill over the roof in front of the sign, so the wet concrete between the door and the bay reads grey.
  [11.0, 2.2, 10.4, 6, 8, 0xdfe5f2],
  // The wall under the edge, from far out.
  [26.0, -0.2, 2.4, 42, 11, 0x9aa6b8],
];
/** Shiro's pocket: the sign's red round the frame's south end; more of it once 黒 is down (`down`: its strength then). Render only. */
const POCKET_FILL = { at: [18.2, 2.6, 4.0] as Vec3Tuple, cd: 7, down: 15, dist: 8, color: 0xd06a6a } as const;
/** Over the fallen panel: nothing until 黒 is down, then a dusky red on its back and the bay at its foot. Render only. */
const OVER_FILL = { at: [15.2, 2.4, 7.1] as Vec3Tuple, down: 44, dist: 7.5, color: 0xc86a68 } as const;
const SKYLIGHT_GLOW = { color: 0xffc890, intensity: 0.42, tile: 0.3 } as const;

/** The skylight's wired glass, one tile: the wire's square mesh, dirt in the corners of each pane. A flat emissive plane reads as a cream sheet from the boss camera. */
function wiredGlass(): THREE.DataTexture {
  const n = 32;
  const px = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const wire = x % 16 < 2 || y % 16 < 2;
      const u = (x % 16) / 15 - 0.5;
      const v = (y % 16) / 15 - 0.5;
      const dirt = 1 - 0.55 * Math.min(1, (u * u + v * v) * 1.6);
      const k = wire ? 0.22 : dirt * (0.72 + 0.28 * hashUnit(Math.floor(x / 16) + Math.floor(y / 16) * 3, 6033));
      const i = (y * n + x) * 4;
      px[i] = px[i + 1] = px[i + 2] = Math.round(255 * k);
      px[i + 3] = 255;
    }
  }
  const t = new THREE.DataTexture(px, n, n, THREE.RGBAFormat);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

const BAKE_FILLS: ReadonlyArray<readonly [V3, BakeFill]> = [
  // The neon's glow on the roof, from 沢's side of the sign: it must still be true with 黒 down.
  [[12.2, 1.6, 11.0], { color: 0xff5040, intensity: 3.0, distance: 8, decay: 1.4 }],
  [[8.9, 1.0, 7.3], { color: SKYLIGHT_GLOW.color, intensity: 1.6, distance: 4, decay: 1.4 }],
];

const PUDDLES: PuddleSpot[] = [
  { x: 12.4, z: 7.2, rx: 1.2, rz: 0.7, seed: 1.3, yaw: 0.3 },
  { x: 6.2, z: 8.4, rx: 0.9, rz: 0.5, seed: 2.7, yaw: 0.8 },
  { x: 14.0, z: 11.6, rx: 0.8, rz: 0.46, seed: 4.1 },
  { x: 11.2, z: 3.6, rx: 0.9, rz: 0.42, seed: 5.2, yaw: -0.4 },
  { x: 5.2, z: 3.4, rx: 0.7, rz: 0.4, seed: 6.4, yaw: 0.2 },
  { x: 17.4, z: 3.0, rx: 0.7, rz: 0.4, seed: 7.1, yaw: 1.1 },
];

const C = { steel: 0x5c6468, dark: 0x343a3e, red: 0x8a2a20, white: 0xc8cac4, lag: 0xa09888, tank: 0x56687a, coping: 0x8a8e88 } as const;

async function build(ctx: BuildContext, variant: RegionVariant): Promise<BuiltRegion> {
  const root = new THREE.Group();
  root.name = ID;
  const propKit = new PropKit();
  const kit = propKit.surfaces;
  const pb = new PartBuilder();
  const colliders: ColliderDesc[] = [];
  const practicals: Practical[] = [];
  const geosOwn: THREE.BufferGeometry[] = [];
  const statics: THREE.Mesh[] = [];
  const navSources: THREE.Mesh[] = [];
  const disposers: Array<() => void> = [];
  // P7-182: the world casts the key light's shadows on every preset (Low draws them into a 512 px map): a floor
  // lit where Medium shades it changed a whole view's colour.
  const shadowsOn = true;
  const stormy = variant.weather === 'storm';
  const rainy = stormy || variant.weather === 'rain';

  // ---- Materials. The two art textures of B-ch5-rooftop-finale; everything else is painted.
  const roofMat = kit.surface({ texture: 'tex_roof_concrete_storm', tint: 0xe4e4e0 });
  // `tex_concrete_wet` and `tex_corrugated_metal` stay resident in every region: no texture memory of their own here.
  const wallMat = kit.surface({ texture: 'tex_concrete_wet', wet: false, tint: 0xa0a6a8 });
  wallMat.emissive = new THREE.Color(0xffffff);
  wallMat.emissiveMap = wallMat.map;
  wallMat.emissiveIntensity = KUROSAWA_LOOK.concreteLift * 0.5;
  const parapetMat = kit.surface({ texture: 'tex_concrete_wet', wet: false, tint: 0xd8dad6 });
  parapetMat.emissive = new THREE.Color(0xffffff);
  parapetMat.emissiveMap = parapetMat.map;
  parapetMat.emissiveIntensity = KUROSAWA_LOOK.concreteLift;
  // Dull lead: at a mirror's gloss the tank lamp sits on it as a pale hook.
  const leadMat = kit.surface({ color: 0x4a5056, roughness: 0.42, metalness: 0.2, wet: false });
  const housingMat = kit.surface({ texture: 'tex_concrete_wet', wet: false, tint: 0xaeb0aa });
  const landingMat = kit.surface({ color: 0x5c5a52, roughness: 0.82, wet: false });
  const plantMat = kit.surface({ texture: 'tex_corrugated_metal', wet: false, tint: 0xa8aeac });
  plantMat.metalness = 0.15;
  plantMat.roughness = 0.65;
  // Each letter has its own neon materials and practicals: 黒 goes dark when it falls, 沢 stays lit.
  const neonOf = (): { panelMat: THREE.MeshStandardMaterial; tubeMat: THREE.MeshStandardMaterial; haloMat: THREE.MeshBasicMaterial; panel: Practical; tube: Practical } => {
    const panelMat = kit.surface({ texture: 'tex_neon_panel_red_tube', wet: false, tint: 0x8a7a78 });
    panelMat.userData['tileMeters'] = SIGN.h;
    // Rough paint: at the table's gloss the neon's point lights sit on the panels as two hot spots.
    panelMat.roughness = 0.82;
    panelMat.metalness = 0.05;
    panelMat.emissive = new THREE.Color(0xffffff);
    panelMat.emissiveMap = panelMat.map;
    panelMat.emissiveIntensity = KUROSAWA_LOOK.neon.panel;
    // The glass: a hot core inside a red halo, so a tube close to the camera has a round edge instead of one flat colour.
    const tubeMat = kit.track(new THREE.MeshStandardMaterial({ color: 0x401010, emissive: KUROSAWA_LOOK.neon.core, emissiveIntensity: KUROSAWA_LOOK.neon.tube, roughness: 0.3 }));
    const haloMat = kit.track(new THREE.MeshBasicMaterial({ color: new THREE.Color(KUROSAWA_LOOK.neon.color).multiplyScalar(KUROSAWA_LOOK.neon.halo), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    haloMat.name = 'kurosawa_tube_halo';
    haloMat.userData['noOccluderDither'] = true;
    const tube: Practical = { material: tubeMat, emissiveBase: KUROSAWA_LOOK.neon.tube, minOn: 1 };
    const panel: Practical = { material: panelMat, emissiveBase: KUROSAWA_LOOK.neon.panel, minOn: 1 };
    practicals.push(tube, panel);
    return { panelMat, tubeMat, haloMat, panel, tube };
  };
  const kuroNeon = neonOf();
  const sawaNeon = neonOf();
  const skyPane = kit.track(new THREE.MeshStandardMaterial({ color: 0x2a2620, emissive: SKYLIGHT_GLOW.color, emissiveIntensity: SKYLIGHT_GLOW.intensity, roughness: 0.25, metalness: 0.1 }));
  const beaconMat = kit.track(new THREE.MeshStandardMaterial({ color: 0x401010, emissive: 0xff2010, emissiveIntensity: 5, roughness: 0.4 }));
  const lampMat = kit.track(new THREE.MeshStandardMaterial({ color: 0xe8e0d0, emissive: 0xffd8a8, emissiveIntensity: 3, roughness: 0.3 }));
  practicals.push({ material: lampMat, emissiveBase: 3, minOn: 1 }, { material: skyPane, emissiveBase: SKYLIGHT_GLOW.intensity, minOn: 1 }, { material: beaconMat, emissiveBase: 5, minOn: 1 });

  // ---- Helpers.
  const mesh = (geo: THREE.BufferGeometry, mat: THREE.Material, pos: V3 = [0, 0, 0], cast = false): THREE.Mesh => {
    geosOwn.push(geo);
    const m = new THREE.Mesh(geo, mat);
    m.position.set(...pos);
    m.castShadow = cast && shadowsOn;
    m.receiveShadow = true;
    root.add(m);
    statics.push(m);
    return m;
  };
  const box = (min: V3, max: V3, mat: THREE.Material, tag: string, surface: Surface | null, o: { cast?: boolean; nav?: boolean; wet?: boolean } = {}): THREE.Mesh => {
    if (surface) colliders.push({ ...boxFromBounds(min, max, { tag, surface }), ...(o.wet ? { wet: true } : {}) });
    const m = mesh(tiledBox(max[0] - min[0], max[1] - min[1], max[2] - min[2], tileForMaterial(mat)), mat, [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2], o.cast ?? false);
    m.name = tag;
    if (o.nav) {
      m.userData['nav'] = 'floor';
      navSources.push(m);
    }
    return m;
  };
  const col = (min: V3, max: V3, tag: string, surface: Surface): void => {
    colliders.push(boxFromBounds(min, max, { tag, surface }));
  };
  const pbox = (mat: PropMatId, color: number, min: V3, max: V3, rot?: V3): void => {
    pb.box(mat, color, [max[0] - min[0], max[1] - min[1], max[2] - min[2]], { at: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2], ...(rot ? { rot } : {}) });
  };
  const pcyl = (mat: PropMatId, color: number, a: V3, c: V3, r: number, seg = 8): void => {
    const d = new THREE.Vector3(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
    const e = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()));
    pb.cyl(mat, color, r, r, d.length(), { at: [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2, (a[2] + c[2]) / 2], rot: [e.x, e.y, e.z] }, seg);
  };

  // ---- The roof slab: the main floor, the strip by the gap (a `wet` floor under its lead sheet), the rest of the east side. The building under it.
  box([ROOF.x0, -0.3, ROOF.z0], [SLICK.x0, 0, ROOF.z1], roofMat, 'roof_floor', 'concrete', { nav: true });
  box([SLICK.x0, -0.3, SLICK.z1], [ROOF.x1, 0, ROOF.z1], roofMat, 'roof_floor', 'concrete', { nav: true });
  box([SLICK.x0, -0.3, ROOF.z0], [ROOF.x1, 0, SLICK.z1], roofMat, 'roof_slick', 'metal', { nav: true, wet: true });
  pbox('paint', 0x3a4046, [SLICK.x0, 0.0008, SLICK.z0], [ROOF.x1 - 0.005, 0.0024, SLICK.z1]);
  box([ROOF.x0, ROOF.streetY, ROOF.z0], [ROOF.x1, -0.3, ROOF.z1], wallMat, 'building', null, { cast: false });
  {
    const lead = new THREE.PlaneGeometry(ROOF.x1 - SLICK.x0 - 0.01, SLICK.z1 - SLICK.z0);
    lead.rotateX(-HALF_PI);
    const m = mesh(lead, leadMat, [(ROOF.x1 + SLICK.x0) / 2 - 0.005, 0.003, (SLICK.z0 + SLICK.z1) / 2]);
    m.name = 'roof_lead';
    // Fold lines where the sheets were dressed over the parapet's stub.
    for (const z of [1.2, 2.4, 3.3]) pbox('paint', 0x4a5258, [SLICK.x0, 0.003, z - 0.006], [ROOF.x1, 0.0065, z + 0.006]);
  }

  // ---- The parapet: west, south, north, and the east side either side of the gap; a pale coping; the drip lip across the gap.
  const P = PARAPET;
  const parapet = (min: V3, max: V3, tag: string): void => {
    box(min, max, parapetMat, tag, 'concrete');
    pbox('concrete', C.coping, [min[0] - 0.02, max[1], min[2] - 0.02], [max[0] + 0.02, max[1] + 0.018, max[2] + 0.02]);
  };
  parapet([ROOF.x0, 0, ROOF.z0], [ROOF.x0 + P.t, P.h, ROOF.z1], 'parapet_w');
  parapet([ROOF.x0 + P.t, 0, ROOF.z0], [ROOF.x1 - P.t, P.h, ROOF.z0 + P.t], 'parapet_s');
  parapet([ROOF.x0 + P.t, 0, ROOF.z1 - P.t], [ROOF.x1 - P.t, P.h, ROOF.z1], 'parapet_n');
  parapet([ROOF.x1 - P.t, 0, ROOF.z0], [ROOF.x1, P.h, GAP.z0], 'parapet_e_s');
  parapet([ROOF.x1 - P.t, 0, GAP.z1], [ROOF.x1, P.h, ROOF.z1], 'parapet_e_n');
  col([ROOF.x1 - 0.03, 0, GAP.z0], [ROOF.x1, P.lip, GAP.z1], 'gap_lip', 'metal');
  pbox('metal', 0x8a9298, [ROOF.x1 - 0.03, 0.002, GAP.z0], [ROOF.x1 + 0.01, P.lip, GAP.z1]);
  // The stub the parapet was cut back to, chain across nothing, a rusted bracket: someone took this piece out for the frame's lift.
  for (const z of [GAP.z0 + 0.02, GAP.z1 - 0.02]) pbox('concrete', 0x5a6060, [ROOF.x1 - P.t - 0.01, 0, z - 0.03], [ROOF.x1 + 0.01, P.h - 0.03, z + 0.03]);

  // ---- The stair housing: four walls with the door's hole, a cap, the shutter that closes the stairs, the leaf swung out in the wind.
  const S = STAIR;
  const D = S.door;
  const hs = (min: V3, max: V3, tag: string): void => void box(min, max, housingMat, tag, 'concrete', { cast: true });
  hs([S.x0, 0, S.z0], [S.x1, S.h, S.z0 + S.T], 'stair_s');
  hs([S.x0, 0, S.z1 - S.T], [S.x1, S.h, S.z1], 'stair_n');
  hs([S.x0, 0, S.z0 + S.T], [S.x0 + S.T, S.h, S.z1 - S.T], 'stair_w');
  hs([S.x1 - S.T, 0, S.z0 + S.T], [S.x1, S.h, D.z0], 'stair_e');
  hs([S.x1 - S.T, 0, D.z1], [S.x1, S.h, S.z1 - S.T], 'stair_e');
  hs([S.x1 - S.T, D.h, D.z0], [S.x1, S.h, D.z1], 'stair_lintel');
  box([S.x0 - 0.08, S.h, S.z0 - 0.08], [S.x1 + 0.08, S.h + 0.12, S.z1 + 0.08], parapetMat, 'stair_cap', 'concrete', { cast: true });
  box([S.shutterX - 0.04, 0, S.z0 + S.T], [S.shutterX, S.h, S.z1 - S.T], landingMat, 'stair_shutter', 'metal');
  for (let y = 0.15; y < S.h; y += 0.15) pbox('metal', 0x7a7a70, [S.shutterX + 0.002, y, S.z0 + S.T + 0.04], [S.shutterX + 0.014, y + 0.02, S.z1 - S.T - 0.04]);
  for (const z of [D.z0 - 0.05, D.z1]) pbox('paint', 0x4a5054, [S.x1 - S.T - 0.01, 0, z], [S.x1 + 0.012, D.h, z + 0.05]);
  pbox('paint', 0x4a5054, [S.x1 - S.T - 0.01, D.h - 0.04, D.z0 - 0.05], [S.x1 + 0.012, D.h + 0.02, D.z1 + 0.05]);
  const door = new THREE.Group();
  door.position.set(S.x1 + 0.01, 0, D.z1);
  door.rotation.y = -D.open;
  door.name = 'roof_door_leaf';
  const leafGeo = new THREE.BoxGeometry(0.045, D.h - 0.02, D.z1 - D.z0);
  geosOwn.push(leafGeo);
  const leaf = new THREE.Mesh(leafGeo, kit.surface({ color: 0x6e3a30, roughness: 0.55, metalness: 0.25 }));
  leaf.position.set(0, (D.h - 0.02) / 2 + 0.012, -(D.z1 - D.z0) / 2);
  leaf.castShadow = shadowsOn;
  leaf.receiveShadow = true;
  door.add(leaf);
  root.add(door);
  // The leaf's face (the side a rat sees): a kick plate, a wired pane with the landing's lamp behind it, the pull, the closer's arm torn off its bracket.
  const leafParts = new PartBuilder();
  const w = D.z1 - D.z0;
  for (const f of [1, -1]) {
    leafParts.box('metal', 0x7e8488, [0.006, 0.3, w - 0.06], { at: [f * 0.024, 0.17, -w / 2] });
    leafParts.box('paint', 0x4a2a26, [0.006, 0.6, 0.34], { at: [f * 0.024, 1.46, -w / 2] });
    leafParts.box('glow', 0xc89a60, [0.004, 0.5, 0.26], { at: [f * 0.028, 1.46, -w / 2] });
    leafParts.box('metal', 0x8a9298, [0.03, 0.14, 0.03], { at: [f * 0.04, 1.02, -w + 0.08] });
    leafParts.cyl('metal', 0x8a9298, 0.012, 0.012, 0.16, { at: [f * 0.06, 1.02, -w + 0.16], rot: [HALF_PI, 0, 0] }, 6);
    // Rust run down from the pane's frame and the hinges, no two alike.
    for (const [z, top, len, wide, col] of [[-0.09, 1.86, 0.5, 0.016, 0x4e2c26], [-0.27, 1.15, 0.34, 0.03, 0x54302a], [-0.34, 1.15, 0.72, 0.012, 0x46261f], [-0.5, 1.15, 0.2, 0.02, 0x54302a], [-0.61, 1.15, 0.5, 0.034, 0x4a2a24]] as const) {
      leafParts.box('paint', col, [0.004, len, wide], { at: [f * 0.0245, top - len / 2, z] });
      leafParts.box('paint', col, [0.004, len * 0.3, wide * 0.5], { at: [f * 0.0245, top - len - len * 0.15, z + wide * 0.15] });
    }
  }
  for (const y of [0.3, 1.0, 1.7]) leafParts.box('metal', 0x5a6268, [0.03, 0.1, 0.03], { at: [0, y, -0.012] });
  leafParts.box('metal', 0x7a8288, [0.02, 0.03, 0.3], { at: [0.03, 1.88, -0.2], rot: [0.5, 0, 0] });
  for (const [mat, geo] of leafParts.build()) {
    geosOwn.push(geo);
    const m = new THREE.Mesh(geo, propKit.material(mat));
    m.receiveShadow = true;
    m.name = `roof_door_${mat}`;
    door.add(m);
  }
  {
    const a = D.open;
    colliders.push({ shape: 'box', pos: [S.x1 + 0.01 + (Math.sin(a) * w) / 2, D.h / 2, D.z1 - (Math.cos(a) * w) / 2], half: [0.03, D.h / 2, w / 2], yaw: -a, tag: 'roof_door_leaf', surface: 'metal' });
  }
  // The door's lamp, its cage, a conduit down the wall.
  pbox('metal', 0x7a8288, [S.x1, DOOR_LAMP.at[1] - 0.1, DOOR_LAMP.at[2] - 0.08], [S.x1 + 0.1, DOOR_LAMP.at[1] + 0.08, DOOR_LAMP.at[2] + 0.08]);
  {
    const g = new THREE.SphereGeometry(0.055, 10, 8);
    const m = mesh(g, lampMat, [S.x1 + 0.12, DOOR_LAMP.at[1], DOOR_LAMP.at[2]]);
    m.name = 'door_lamp';
    m.userData['reflectCard'] = false;
    for (const z of [-0.05, 0, 0.05]) pb.torus('metal', 0x5a6268, 0.075, 0.005, { at: [S.x1 + 0.12, DOOR_LAMP.at[1], DOOR_LAMP.at[2] + z], rot: [0, 0, 0] }, 5, 12);
  }
  pcyl('metal', 0x7a8288, [S.x1 + 0.02, 0.06, 8.7], [S.x1 + 0.02, S.h - 0.1, 8.7], 0.012, 6);
  pcyl('metal', 0x7a8288, [S.x1 + 0.02, S.h - 0.1, 8.7], [S.x1 + 0.02, S.h - 0.1, DOOR_LAMP.at[2] + 0.1], 0.012, 6);

  await ctx.slice?.();

  // ---- The skylight box: a low kerb, wired panes lit from the office under it, ribs a rat walks on.
  {
    const K = SKYLIGHT;
    box([K.x0, 0, K.z0], [K.x1, K.top, K.z1], parapetMat, 'skylight', 'metal');
    const g = new THREE.PlaneGeometry(K.x1 - K.x0 - 0.16, K.z1 - K.z0 - 0.16);
    g.rotateX(-HALF_PI);
    const glass = wiredGlass();
    glass.repeat.set((K.x1 - K.x0 - 0.16) / SKYLIGHT_GLOW.tile, (K.z1 - K.z0 - 0.16) / SKYLIGHT_GLOW.tile);
    skyPane.emissiveMap = glass;
    disposers.push(() => glass.dispose());
    const m = mesh(g, skyPane, [(K.x0 + K.x1) / 2, K.top + 0.002, (K.z0 + K.z1) / 2]);
    m.name = 'skylight_pane';
    m.userData['reflectCard'] = false;
    for (let x = K.x0 + 0.08; x < K.x1; x += 0.61) pbox('metal', 0x5a6268, [x - 0.02, K.top, K.z0], [x + 0.02, K.top + 0.022, K.z1]);
    pbox('metal', 0x5a6268, [K.x0, K.top, (K.z0 + K.z1) / 2 - 0.02], [K.x1, K.top + 0.022, (K.z0 + K.z1) / 2 + 0.02]);
    // The kerb's upstand: a lead apron under its lip, a weep hole or two, the rain's dirt run down from each.
    const o = 0.006;
    for (const [x0, x1, z0, z1] of [[K.x0 - o, K.x1 + o, K.z0 - o, K.z0], [K.x0 - o, K.x1 + o, K.z1, K.z1 + o], [K.x0 - o, K.x0, K.z0, K.z1], [K.x1, K.x1 + o, K.z0, K.z1]] as const) {
      pbox('paint', 0x6a7074, [x0, K.top - 0.075, z0], [x1, K.top - 0.008, z1]);
    }
    for (const [x, len, wide] of [[K.x0 + 0.5, 0.2, 0.05], [K.x0 + 1.3, 0.13, 0.03], [K.x0 + 1.9, 0.22, 0.07], [K.x0 + 2.8, 0.16, 0.04]] as const) {
      for (const z of [K.z0 - o - 0.001, K.z1 + 0.001]) pbox('paint', 0x4c3a30, [x, Math.max(0.01, K.top - 0.075 - len), z], [x + wide, K.top - 0.075, z + o]);
    }
  }

  // ---- The condenser plant: Tetsu's corner's west wall. Steel cabinets, fan guards, a pipe bundle over the roof.
  {
    const K = PLANT;
    box([K.x0, 0, K.z0], [K.x1, K.top, K.z1], plantMat, 'plant', 'metal', { cast: true });
    for (let x = K.x0 + 0.2; x < K.x1 - 0.1; x += 0.2) pbox('paint', 0x565c5c, [x - 0.01, 0.1, K.z0 - 0.012], [x + 0.01, K.top - 0.1, K.z0]);
    for (const [x, z] of [[9.2, 14.8], [10.4, 14.8]] as const) {
      pb.cyl('paint', 0x3e4446, 0.42, 0.42, 0.04, { at: [x, K.top + 0.02, z] }, 18);
      for (let i = 0; i < 5; i++) pb.torus('metal', 0x7a8288, 0.08 + i * 0.08, 0.004, { at: [x, K.top + 0.045, z], rot: [HALF_PI, 0, 0] }, 4, 18);
    }
    pcyl('rubber', 0x24282a, [K.x1 + 0.02, 0.22, 14.2], [12.0, 0.14, 15.72], 0.018, 6);
    pcyl('rubber', 0x24282a, [K.x1 + 0.02, 0.26, 14.26], [12.1, 0.14, 15.72], 0.014, 6);
    for (const x of [8.9, 9.9, 10.7]) pbox('concrete', 0x8a8e88, [x - 0.12, 0, K.z0 - 0.05], [x + 0.12, 0.08, K.z0 + 0.02]);
  }

  // ---- The mushroom vents.
  for (const v of VENTS) {
    pcyl('paint', 0x7a8086, [v.x, 0, v.z], [v.x, VENT.top - 0.08, v.z], VENT.r * 0.62, 12);
    pb.cyl('paint', 0x6a7076, VENT.r * 0.5, VENT.r, 0.08, { at: [v.x, VENT.top - 0.04, v.z] }, 14);
    pb.cyl('concrete', C.coping, VENT.r * 0.9, VENT.r, 0.05, { at: [v.x, 0.025, v.z] }, 14);
    colliders.push({ shape: 'cylinder', pos: [v.x, VENT.top / 2, v.z], halfHeight: VENT.top / 2, radius: VENT.r, tag: v.id, surface: 'metal' });
  }

  // ---- The tank: four legs, the gallery, the riveted drum and its cone, the ladder, the lagged feed down to the catwalk.
  {
    const T = TANK;
    const G = GALLERY;
    const y1 = T.y0 + T.h;
    for (const l of TANK_LEGS) {
      const h = T.legT / 2;
      pbox('paint', C.steel, [l.x - h, 0, l.z - h], [l.x + h, G.top - G.t, l.z + h]);
      pbox('concrete', C.coping, [l.x - 0.2, 0, l.z - 0.2], [l.x + 0.2, 0.05, l.z + 0.2]);
      col([l.x - h, 0, l.z - h], [l.x + h, G.top - G.t, l.z + h], l.id, 'metal');
    }
    // Ties high between the legs: over a rat's and a cat's back.
    const [nw, ne, sw, se] = TANK_LEGS as unknown as readonly [V2, V2, V2, V2];
    for (const [a, b] of [[nw, ne], [ne, se], [se, sw], [sw, nw]] as const) {
      pcyl('paint', C.steel, [a.x, 0.86, a.z], [b.x, 0.86, b.z], 0.022, 6);
      pcyl('paint', C.steel, [a.x, 0.86, a.z], [b.x, G.top - 0.06, b.z], 0.012, 6);
      pcyl('paint', C.steel, [b.x, 0.86, b.z], [a.x, G.top - 0.06, a.z], 0.012, 6);
    }
    box([G.x0, G.top - G.t, G.z0], [G.x1, G.top, G.z1], kit.surface({ color: 0x4e565a, roughness: 0.55, metalness: 0.4 }), 'gallery', 'metal', { cast: true });
    for (const [x0, z0, x1, z1] of [[G.x0, G.z0, G.x1, G.z0 + 0.02], [G.x0, G.z1 - 0.02, G.x1, G.z1], [G.x0, G.z0, G.x0 + 0.02, G.z1], [G.x1 - 0.02, G.z0, G.x1, G.z1]] as const) pbox('paint', C.dark, [x0, G.top - 0.13, z0], [x1, G.top + 0.006, z1]);
    // P7-300: the drum in three courses of eight riveted plates (each a little off the others' tone), every course lapped
    // inside the one under it, a riveted strap over each vertical seam, a rivet row over each lap, three steel hoops with
    // their tensioner lugs, thin rust runs under the rivets and hoops, a rusty foot; the cone with its rim angle, an access
    // hatch toward the ladder and a vent cap. Weathered grey green paint (the neon's red only lights it).
    // P7-300: `C.tank` is a cool weathered grey, its red channel the weakest: under the neon it goes a dull red, not a painted one.
    const ch = T.h / 3;
    // P7-329: the seams and rivets read at the follow camera's 5 m: bigger, darker rivet heads (dots on the lit plate), darker
    // straps, a stronger plate to plate tone step, and a dark lap line where each course tucks into the one under it.
    const rivet = new THREE.CylinderGeometry(0.005, 0.009, 0.007, 6, 1).rotateX(HALF_PI);
    const rivetAt = (rr: number, th: number, y: number): void => {
      pb.add('metal', 0x353b3e, rivet.clone(), { at: [T.x + Math.sin(th) * (rr + 0.002), y, T.z + Math.cos(th) * (rr + 0.002)], rot: [0, th, 0] });
    };
    const courseR = (k: number): number => T.r + (2 - k) * 0.005;
    // Each plate is 5 flat facets: where a facet's face is at angle `th` (a facet's middle sits 3.5 mm inside the radius).
    const FACET = Math.PI / 20;
    const facet = (k: number, th: number): { r: number; yaw: number } => {
      const off = k % 2 ? Math.PI / 8 : 0;
      const j = Math.floor((th - off) / FACET);
      const yaw = off + (j + 0.5) * FACET;
      return { r: (courseR(k) * Math.cos(FACET / 2)) / Math.cos(th - yaw), yaw };
    };
    for (let k = 0; k < 3; k++) {
      const rr = courseR(k);
      const off = k % 2 ? Math.PI / 8 : 0;
      for (let p = 0; p < 8; p++) {
        const th = off + (p * Math.PI) / 4;
        const tone = new THREE.Color(C.tank).multiplyScalar(0.8 + 0.38 * hashUnit(k * 8 + p, 31)).getHex();
        pb.add('paintOld', tone, new THREE.CylinderGeometry(rr, rr, ch + 0.006, 5, 1, true, th, Math.PI / 4), { at: [T.x, T.y0 + ch * (k + 0.5), T.z] });
        // The strap over the seam where this plate starts, five rivets down it.
        pb.box('paintOld', 0x3a454c, [0.034, ch - 0.01, 0.005], { at: [T.x + Math.sin(th) * (rr + 0.0025), T.y0 + ch * (k + 0.5), T.z + Math.cos(th) * (rr + 0.0025)], rot: [0, th, 0] });
        for (let i = 0; i < 5; i++) rivetAt(rr + 0.004, th, T.y0 + ch * k + 0.06 + (i * (ch - 0.12)) / 4);
      }
      // The rivet row along the lap at this course's top (the next course tucks inside it).
      if (k < 2) {
        for (let i = 0; i < 80; i++) {
          const th = (k % 2 ? Math.PI / 8 : 0) + ((i + 0.5) * FACET) / 2;
          const f = facet(k, th);
          const at: V3 = [T.x + Math.sin(th) * f.r + Math.sin(f.yaw) * 0.002, T.y0 + ch * (k + 1) - 0.022, T.z + Math.cos(th) * f.r + Math.cos(f.yaw) * 0.002];
          pb.add('metal', 0x353b3e, rivet.clone(), { at, rot: [0, f.yaw, 0] });
        }
        // The lap's shadow line on the next course, just over this course's top edge (a ring on that course's own facets).
        const offN = (k + 1) % 2 ? Math.PI / 8 : 0;
        pb.add('paintOld', 0x262e32, new THREE.CylinderGeometry(courseR(k + 1) + 0.0015, courseR(k + 1) + 0.0015, 0.016, 40, 1, true, offN, Math.PI * 2), { at: [T.x, T.y0 + ch * (k + 1) + 0.009, T.z] });
      }
    }
    rivet.dispose();
    pb.cyl('paint', C.dark, T.r, T.r, 0.012, { at: [T.x, T.y0 + 0.006, T.z] }, 24);
    // The seat ring the drum stands on, on the gallery's deck.
    pb.cyl('paint', C.dark, T.r + 0.05, T.r + 0.05, 0.06, { at: [T.x, T.y0 - 0.03, T.z] }, 32);
    // The hoops, one round the middle of each course, a tensioner lug (two ears and a bolt) on the west side of each.
    for (let k = 0; k < 3; k++) {
      const y = T.y0 + ch * (k + 0.5);
      const R = courseR(k) + 0.012;
      pb.torus('metal', 0x6a7276, R, 0.011, { at: [T.x, y, T.z], rot: [HALF_PI, 0, 0] }, 4, 40);
      const th = -HALF_PI + 0.35 + k * 0.5;
      for (const d of [-0.035, 0.035]) pb.box('metal', 0x5a6266, [0.022, 0.04, 0.03], { at: [T.x + Math.sin(th) * R + Math.cos(th) * d, y, T.z + Math.cos(th) * R - Math.sin(th) * d], rot: [0, th, 0] });
      pb.cyl('metal', 0x7a8288, 0.007, 0.007, 0.11, { at: [T.x + Math.sin(th) * (R + 0.012), y, T.z + Math.cos(th) * (R + 0.012)], rot: [0, th, HALF_PI] }, 6);
    }
    // Rust runs: thin brown stains from a rivet or a hoop down the plate, each a short wide head and a long thin tail.
    for (let i = 0; i < 18; i++) {
      const th = 0.3 + i * 0.37 + 0.2 * hashUnit(i, 7);
      const k = i % 3;
      const f = facet(k, th);
      const rr = f.r + 0.0012;
      const yTop = i % 2 ? T.y0 + ch * (k + 1) - 0.03 : T.y0 + ch * (k + 0.5) - 0.015;
      const len = 0.12 + 0.3 * hashUnit(i, 11);
      const w = 0.014 + 0.016 * hashUnit(i, 13);
      const tone = i % 3 === 1 ? 0x463a30 : 0x3a2e28;
      const at = (y: number): V3 => [T.x + Math.sin(th) * rr, y, T.z + Math.cos(th) * rr];
      pb.box('paintOld', tone, [w, 0.05, 0.0015], { at: at(yTop - 0.025), rot: [0, f.yaw, 0] });
      pb.box('paintOld', tone, [w * 0.45, len, 0.0012], { at: at(yTop - 0.05 - len / 2), rot: [0, f.yaw, 0] });
    }
    // The foot of the drum: rust blooms where the rain stands on the gallery.
    for (let i = 0; i < 4; i++) {
      // On the bottom course's own facets (its plates start at 0), 1.5 mm proud.
      const th0 = (4 + i * 10) * FACET;
      const rb = courseR(0) + 0.0015 / Math.cos(FACET / 2);
      pb.add('paintOld', 0x58463a, new THREE.CylinderGeometry(rb, rb, 0.05 + 0.03 * (i % 2), 3, 1, true, th0, 3 * FACET), { at: [T.x, T.y0 + 0.022 + 0.015 * (i % 2), T.z] });
    }
    // The cone, its rim angle, the access hatch toward the ladder and the vent cap at the top.
    pb.cyl('paintOld', 0x4e5c5a, 0.05, T.r + 0.04, T.cap, { at: [T.x, y1 + T.cap / 2, T.z] }, 32);
    pb.torus('paintOld', 0x3e4846, T.r + 0.035, 0.014, { at: [T.x, y1 + 0.006, T.z], rot: [HALF_PI, 0, 0] }, 4, 40);
    {
      const th = Math.atan2(LADDER.x - T.x, LADDER.z - T.z);
      const rad = 0.62;
      const slope = Math.atan2(T.cap, T.r + 0.04 - 0.05);
      const hy = y1 + T.cap * (1 - (rad - 0.05) / (T.r + 0.04 - 0.05));
      pb.group({ at: [T.x + Math.sin(th) * rad, hy, T.z + Math.cos(th) * rad], rot: [0, th, 0] }, () => {
        pb.group({ rot: [slope, 0, 0] }, () => {
          pb.box('paintOld', 0x56625e, [0.34, 0.03, 0.3], { at: [0, 0.012, 0] });
          pb.box('metal', 0x6a7276, [0.12, 0.012, 0.02], { at: [0, 0.03, 0.12] });
          for (const d of [-0.1, 0.1]) pb.box('metal', 0x5a6266, [0.05, 0.02, 0.02], { at: [d, 0.025, -0.15] });
        });
      });
    }
    pb.cyl('paintOld', 0x4a5654, 0.05, 0.05, 0.12, { at: [T.x, y1 + T.cap + 0.04, T.z] }, 10);
    pb.cyl('paintOld', 0x3e4846, 0.012, 0.11, 0.05, { at: [T.x, y1 + T.cap + 0.125, T.z] }, 12);
    pcyl('metal', 0x8a9298, [T.x - T.r - 0.05, T.y0 + 0.2, T.z + 0.2], [T.x - T.r - 0.05, y1 - 0.2, T.z + 0.2], 0.012, 6);
    colliders.push({ shape: 'cylinder', pos: [T.x, T.y0 + T.h / 2, T.z], halfHeight: T.h / 2 + 0.06, radius: T.r, tag: 'tank', surface: 'metal' });
    // The ladder: two rails, rungs a rat's stride apart.
    for (const dx of [-LADDER.half, LADDER.half]) {
      pcyl('metal', 0x7a8288, [LADDER.x + dx, 0, LADDER.z], [LADDER.x + dx, G.top + 0.04, LADDER.z], 0.012, 6);
      pbox('paint', C.dark, [LADDER.x + dx - 0.02, G.top - 0.05, G.z1], [LADDER.x + dx + 0.02, G.top - 0.02, LADDER.z + 0.02]);
    }
    for (let y = 0.12; y < G.top; y += 0.13) pcyl('metal', 0x8a9298, [LADDER.x - LADDER.half, y, LADDER.z], [LADDER.x + LADDER.half, y, LADDER.z], LADDER.r, 6);
    // The feed: out of the drum, over the gallery's corner, down onto the catwalk's end, in lagging with bands.
    const a = FEED.from;
    const b = FEED.to;
    pb.tube('cloth', C.lag, [[15.55, T.y0 + 0.14, 3.0], [15.82, T.y0 + 0.02, 3.36], [a[0], a[1] - FEED.r + 0.002, a[2]], [b[0], b[1] - FEED.r + 0.002, b[2]]], FEED.r + 0.002, undefined, 8, 16);
    for (let i = 1; i < 5; i++) {
      const t = i / 5;
      const at: V3 = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - FEED.r, a[2] + (b[2] - a[2]) * t];
      pb.torus('metal', 0x8a9298, FEED.r + 0.004, 0.004, { at, rot: [HALF_PI + 0.33, 0, 0] }, 4, 12);
    }
    pbox('paint', C.dark, [b[0] - 0.05, CATWALK.top - 0.1, b[2] - 0.05], [b[0] + 0.05, CATWALK.top, b[2] + 0.05]);
  }

  await ctx.slice?.();

  // ---- The sign's frame: two rows of columns on concrete pads, beams, braces; the struts to the deck on the wall under the edge.
  {
    const F = FRAME;
    const p = F.post;
    for (const x of [F.x0, F.x1]) {
      for (const z of F.zs) {
        pbox('paint', C.steel, [x - p, 0, z - p], [x + p, F.top, z + p]);
        pbox('concrete', C.coping, [x - 0.2, 0, z - 0.2], [x + 0.2, 0.06, z + 0.2]);
        col([x - p, 0, z - p], [x + p, F.top, z + p], 'sign_col', 'metal');
      }
      for (const y of F.beams) pbox('paint', C.dark, [x - 0.05, y - 0.05, F.zs[0] - p], [x + 0.05, y + 0.05, (F.zs[2] as number) + p]);
    }
    // Back braces: each bay a cross of steel, west to east ties at every beam.
    for (const [z0, z1] of [[F.zs[0], F.zs[1]], [F.zs[1], F.zs[2]]] as const) {
      pcyl('paint', C.steel, [F.x1, 1.02, z0], [F.x1, 3.2, z1], 0.02, 6);
      pcyl('paint', C.steel, [F.x1, 3.2, z0], [F.x1, 1.02, z1], 0.02, 6);
      pcyl('paint', C.steel, [F.x1, 3.2, z0], [F.x1, 5.5, z1], 0.02, 6);
      pcyl('paint', C.steel, [F.x1, 5.5, z0], [F.x1, 3.2, z1], 0.02, 6);
    }
    for (const z of F.zs) for (const y of F.beams) pbox('paint', C.dark, [SIGN.x + SIGN.t, y - 0.04, z - 0.04], [F.x1, y + 0.04, z + 0.04]);
    // The transformer cabinets behind the letters and their conduit.
    for (const z of [7.1, 11.7]) {
      pbox('enamel', 0x4a5258, [F.x0 + 0.12, 1.2, z - 0.25], [F.x1 - 0.12, 1.8, z + 0.25]);
      pcyl('metal', 0x7a8288, [F.x1 - 0.2, 1.8, z], [F.x1 - 0.2, 2.9, z], 0.012, 6);
    }
    // The deck on the wall under the edge, its brackets, the struts up to the frame over the parapet.
    const Y = GANTRY;
    box([Y.x0, Y.top - Y.t, Y.z0], [Y.x1, Y.top, Y.z1], kit.surface({ color: 0x4e565a, roughness: 0.55, metalness: 0.4 }), 'frame_low', 'metal');
    for (let z = Y.z0 + 0.3; z < Y.z1; z += 2.4) {
      pcyl('paint', C.steel, [ROOF.x1, Y.top - 0.9, z], [Y.x1 - 0.1, Y.top - Y.t, z], 0.024, 6);
      pbox('paint', C.dark, [ROOF.x1, Y.top - 0.08, z - 0.05], [Y.x1, Y.top - Y.t, z + 0.05]);
    }
    for (const z of F.zs) {
      pcyl('paint', C.steel, [Y.x1 - 0.14, Y.top, z], [F.x1 + 0.04, 3.2, z], 0.03, 8);
      pcyl('paint', C.steel, [Y.x0 + 0.2, Y.top, z], [F.x1 + 0.04, 1.02, z], 0.026, 8);
    }
    pcyl('metal', 0x7a8288, [STRUT.x, Y.top, STRUT.z], [STRUT.x, -0.01, STRUT.z], STRUT.r, 8);
  }

  // ---- The catwalk: open steel grating on legs, a rail along the 沢 bay only (黒's bay was cleared for the bolts), a toe at the panels.
  {
    const K = CATWALK;
    col([K.x0, K.top - K.t, K.z0], [K.x1, K.top, K.z1], 'catwalk', 'metal');
    pbox('paint', C.dark, [K.x0, K.top - 0.1, K.z0], [K.x0 + 0.04, K.top, K.z1]);
    pbox('paint', C.dark, [K.x1 - 0.04, K.top - 0.1, K.z0], [K.x1, K.top, K.z1]);
    for (let z = K.z0; z <= K.z1 + 1e-6; z += 0.09) pbox('metal', 0x6e767a, [K.x0, K.top - 0.03, z - 0.012], [K.x1, K.top, z + 0.012]);
    for (const x of [K.x0 + 0.3, K.x0 + 0.6]) pbox('metal', 0x5e666a, [x - 0.008, K.top - 0.045, K.z0], [x + 0.008, K.top - 0.03, K.z1]);
    for (let z = K.z0 + 0.1; z < K.z1; z += K.legsEvery) {
      for (const x of [K.x0 + 0.03, K.x1 - 0.03]) {
        pbox('paint', C.steel, [x - 0.03, 0, z - 0.03], [x + 0.03, K.top - 0.04, z + 0.03]);
        col([x - 0.03, 0, z - 0.03], [x + 0.03, K.top - 0.06, z + 0.03], 'catwalk_leg', 'metal');
      }
      pcyl('paint', C.steel, [K.x0 + 0.03, 0.05, z], [K.x1 - 0.03, K.top - 0.1, z], 0.012, 6);
    }
    for (let z = SIGN.sawa.z0; z < K.z1; z += 1.2) {
      pbox('paint', C.steel, [K.x0 + 0.01, K.top, z - 0.012], [K.x0 + 0.035, K.top + 0.7, z + 0.012]);
      col([K.x0 + 0.01, K.top, z - 0.012], [K.x0 + 0.035, K.top + 0.7, z + 0.012], 'catwalk_rail', 'metal');
    }
    pcyl('metal', 0x7a8288, [K.x0 + 0.022, K.top + 0.7, SIGN.sawa.z0], [K.x0 + 0.022, K.top + 0.7, K.z1 - 0.2], 0.012, 6);
    pcyl('metal', 0x7a8288, [K.x0 + 0.022, K.top + 0.36, SIGN.sawa.z0], [K.x0 + 0.022, K.top + 0.36, K.z1 - 0.2], 0.008, 6);
    // The sill the letters stand on, at the deck's back edge.
    pbox('paint', C.dark, [K.x1, K.top - 0.06, SIGN.kuro.z0], [SIGN.x + SIGN.t, SIGN.y0, SIGN.sawa.z1]);
    col([K.x1, K.top - 0.06, SIGN.kuro.z0], [SIGN.x + SIGN.t, SIGN.y0, SIGN.sawa.z1], 'sign_sill', 'metal');
    // The three bolt plates at 黒's foot, each a steel plate with the head on it (the decal is the plate's face).
    for (const b of BOLTS) {
      const h = BOLT.plate / 2;
      pbox('paint', 0x6a6e70, [b.x - h, K.top, b.z - h], [b.x + h, K.top + BOLT.proud, b.z + h]);
      // The stud under the head (`BoltHeads` draws the head, which comes off): bright where the teeth reach it.
      pb.cyl('metal', 0xa8a498, 0.015, 0.016, 0.012, { at: [b.x, K.top + BOLT.proud + 0.006, b.z] }, 6);
      col([b.x - h, K.top, b.z - h], [b.x + h, K.top + BOLT.proud, b.z + h], b.id, 'metal');
    }
  }

  const mastUp = new PartBuilder();
  const guysUp = new PartBuilder();
  let mastBeacon: THREE.Mesh | null = null;

  // ---- The antenna: a banded steel mast on a pad, the collar deck, three guy wires, whips and a beacon up in the rain.
  {
    const M = MAST;
    pb.cyl('concrete', C.coping, 0.24, 0.28, 0.1, { at: [M.x, 0.05, M.z] }, 14);
    pcyl('paint', C.steel, [M.x, 0.05, M.z], [M.x, MAST_BEND.from, M.z], M.r, 12);
    pb.torus('metal', 0x8a9298, M.r + 0.012, 0.012, { at: [M.x, 1.74, M.z], rot: [HALF_PI, 0, 0] }, 5, 14);
    // P6-029: over the collar the mast bends with each slam: one mesh of its own (`MastBendView`), in plain paint.
    const up = (b: PartBuilder, color: number, a: V3, c: V3, r: number, seg = 5): void => {
      const d = new THREE.Vector3(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
      const e = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()));
      b.cyl('paint', color, r, r, d.length(), { at: [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2, (a[2] + c[2]) / 2], rot: [e.x, e.y, e.z] }, seg);
    };
    for (let i = 0; i < 6; i++) {
      const y0 = MAST_BEND.from + i * 0.86;
      up(mastUp, i % 2 ? C.white : C.red, [M.x, y0, M.z], [M.x, y0 + 0.86, M.z], M.r - i * 0.004, 12);
    }
    mastUp.torus('paint', 0x8a9298, M.r + 0.012, 0.012, { at: [M.x, MAST_BEND.ring, M.z], rot: [HALF_PI, 0, 0] }, 5, 14);
    up(mastUp, 0x8a9298, [M.x + 0.14, 5.0, M.z], [M.x + 0.14, 7.8, M.z], 0.008);
    up(mastUp, 0x8a9298, [M.x - 0.12, 5.4, M.z + 0.08], [M.x - 0.12, 7.2, M.z + 0.08], 0.006);
    for (let i = 0; i < 4; i++) up(mastUp, 0x7a8288, [M.x - 0.34, 5.8 + i * 0.3, M.z], [M.x + 0.34, 5.8 + i * 0.3, M.z], 0.006);
    for (const foot of GUY_FEET) up(guysUp, 0x98a0a4, foot as V3, [M.x, MAST_BEND.ring, M.z], 0.006);
    {
      const g = new THREE.SphereGeometry(0.05, 10, 8);
      geosOwn.push(g);
      const m = new THREE.Mesh(g, beaconMat);
      m.position.set(M.x, M.top + 0.02, M.z);
      m.name = 'mast_beacon';
      m.userData['reflectCard'] = false;
      root.add(m);
      mastBeacon = m;
    }
    colliders.push({ shape: 'cylinder', pos: [M.x, M.top / 2, M.z], halfHeight: M.top / 2, radius: M.r, tag: 'mast', surface: 'metal' });
    const K = COLLAR;
    col([K.x0, K.top - K.t, K.z0], [K.x1, K.top, K.z1], 'collar', 'metal');
    pbox('paint', C.dark, [K.x0, K.top - 0.07, K.z0], [K.x1, K.top - 0.03, K.z0 + 0.03]);
    pbox('paint', C.dark, [K.x0, K.top - 0.07, K.z1 - 0.03], [K.x1, K.top - 0.03, K.z1]);
    pbox('paint', C.dark, [K.x0, K.top - 0.07, K.z0], [K.x0 + 0.03, K.top - 0.03, K.z1]);
    pbox('paint', C.dark, [K.x1 - 0.03, K.top - 0.07, K.z0], [K.x1, K.top - 0.03, K.z1]);
    for (let z = K.z0 + 0.02; z < K.z1; z += 0.08) pbox('metal', 0x6e767a, [K.x0 + 0.03, K.top - 0.03, z - 0.012], [K.x1 - 0.03, K.top, z + 0.012]);
    for (const [x, z] of [[K.x0 + 0.08, K.z0 + 0.08], [K.x0 + 0.08, K.z1 - 0.08], [K.x1 - 0.08, K.z0 + 0.08], [K.x1 - 0.08, K.z1 - 0.08]] as const) pcyl('paint', C.steel, [M.x, 1.1, M.z], [x, K.top - 0.05, z], 0.012, 6);
    // The block and the wire: a turnbuckle at its foot, the wire on past the deck's edge to the mast's ring.
    const B = GUY_BLOCK;
    box([B.x0, 0, B.z0], [B.x1, B.top, B.z1], parapetMat, 'guy_block', 'concrete', { cast: true });
    const f = GUY.from;
    const t = GUY.to;
    pbox('metal', 0x8a9298, [f[0] - 0.04, B.top, f[2] - 0.04], [f[0] + 0.04, B.top + 0.012, f[2] + 0.04]);
    pcyl('metal', 0xa0a8ac, [f[0], B.top - GUY.r, f[2]], [t[0], t[1] - GUY.r, t[2]], GUY.r, 5);
    pcyl('metal', 0xa0a8ac, [t[0], t[1] - GUY.r, t[2]], [M.x, 1.74, M.z], GUY.r, 5);
    pcyl('metal', 0x8a9298, [f[0] + 0.03, B.top + 0.1, f[2] + 0.34], [f[0] + 0.05, B.top + 0.26, f[2] + 0.88], 0.016, 6);
    for (const foot of GUY_FEET) {
      pbox('metal', 0x8a9298, [foot[0] - 0.05, PARAPET.h, foot[2] - 0.05], [foot[0] + 0.05, PARAPET.h + 0.03, foot[2] + 0.05]);
    }
  }

  await ctx.slice?.();

  // ---- The letters: each its panel, its edge frame, its glass, on a group of its own at the panel's foot (P6-029 tips 黒 about it).
  const letterGeos: THREE.BufferGeometry[] = [];
  const uprightKuro: ColliderDesc[] = [];
  const letter = (id: GlyphId, z0: number, neon: typeof kuroNeon): { group: THREE.Group; glass: THREE.Mesh; halo: THREE.Mesh } => {
    const g = new THREE.Group();
    g.name = `sign_${id}`;
    g.position.set(SIGN.x, SIGN.y0, z0);
    root.add(g);
    const size = SIGN.h;
    const panelGeo = tiledBox(SIGN.t, size, size, tileForMaterial(neon.panelMat));
    const panel = new THREE.Mesh(panelGeo, neon.panelMat);
    panel.position.set(SIGN.t / 2, size / 2, size / 2);
    panel.castShadow = shadowsOn;
    panel.receiveShadow = true;
    panel.name = `sign_${id}_panel`;
    g.add(panel);
    const tubes = buildGlyphTubes(id, { size, proud: 0.14, radius: 0.05 });
    const glass = new THREE.Mesh(tubes, neon.tubeMat);
    glass.name = `sign_${id}_tubes`;
    glass.userData['reflectCard'] = false;
    const haloGeo = buildGlyphTubes(id, { size, proud: 0.14, radius: 0.095 });
    const halo = new THREE.Mesh(haloGeo, neon.haloMat);
    halo.name = `sign_${id}_halo`;
    halo.userData['reflectCard'] = false;
    halo.renderOrder = 3;
    g.add(glass, halo);
    letterGeos.push(panelGeo, tubes, haloGeo);
    const trim = new PartBuilder();
    const R = 0.05;
    trim.box('paint', C.dark, [0.05, R * 2, size + 0.1], { at: [-0.02, R - 0.05, size / 2] });
    trim.box('paint', C.dark, [0.05, R * 2, size + 0.1], { at: [-0.02, size - R + 0.05, size / 2] });
    trim.box('paint', C.dark, [0.05, size, R * 2], { at: [-0.02, size / 2, R - 0.05] });
    trim.box('paint', C.dark, [0.05, size, R * 2], { at: [-0.02, size / 2, size - R + 0.05] });
    for (const [u, v] of standoffs(id, size)) trim.cyl('metal', 0x8a9298, 0.018, 0.024, 0.08, { at: [-0.05, v * size, u * size], rot: [0, 0, HALF_PI] }, 6);
    for (const [mat, geo] of trim.build()) {
      letterGeos.push(geo);
      const m = new THREE.Mesh(geo, propKit.material(mat));
      m.receiveShadow = true;
      m.name = `sign_${id}_${mat}`;
      g.add(m);
    }
    const upright = boxFromBounds([SIGN.x, SIGN.y0, z0], [SIGN.x + SIGN.t, SIGN.y0 + size, z0 + size], { tag: `sign_${id}`, surface: 'metal' });
    colliders.push(upright);
    if (id === 'kuro') uprightKuro.push(upright);
    return { group: g, glass, halo };
  };
  const kuro = letter('kuro', SIGN.kuro.z0, kuroNeon);
  const sawa = letter('sawa', SIGN.sawa.z0, sawaNeon);

  // ---- The lights.
  const stormLights: StormLightSpec[] = [];
  const reflectionCards: ReflectionCardSpec[] = [];
  let kuroLight: { light: THREE.PointLight; practical: Practical } | null = null;
  for (const l of NEON_LIGHTS) {
    const p = new THREE.PointLight(KUROSAWA_LOOK.neon.color, l.drawn, l.drawnDist, 1.25);
    p.name = l.id;
    p.position.set(...l.at);
    root.add(p);
    // P7-311: the gem reads the neon at its old strength and reach, whatever is drawn.
    setStealthIntensity(p, l.cd);
    p.userData['stealthDistance'] = l.dist;
    const practical: Practical = { light: p, lightBase: l.drawn, minOn: 1 };
    practicals.push(practical);
    // 黒's light dies with the letter (P6-029): live only, so its bounce is not left on the roof.
    if (l.id === 'neon_kuro') {
      p.userData['bakeSkip'] = true;
      kuroLight = { light: p, practical };
    }
    stormLights.push({ light: p, gain: KUROSAWA_LOOK.flash.neon, practical: true, keepColor: true });
    if (rainy) reflectionCards.push({ center: [SIGN.x - 0.05, SIGN.y0 + 1.8, l.at[2]], half: [0.02, 1.7, 1.9], color: KUROSAWA_LOOK.neon.color, intensity: NEON_CARD, facing: [-1, 0, 0], practical });
  }
  {
    const p = new THREE.PointLight(DOOR_LAMP.color, DOOR_LAMP.cd, DOOR_LAMP.dist, 1.2);
    p.name = 'door_lamp';
    p.position.set(...DOOR_LAMP.at);
    root.add(p);
    practicals.push({ light: p, lightBase: DOOR_LAMP.cd, minOn: 1 });
    stormLights.push({ light: p, gain: KUROSAWA_LOOK.flash.neon, practical: true });
    // The carried lamp's decay on purpose: it keeps 15% of its specular, or the lamp lies on the wet roof as a pale hook.
    const t = new THREE.SpotLight(TANK_LAMP.color, TANK_LAMP.cd, TANK_LAMP.dist, 0.9, 0.7, CARRIED_DECAY);
    t.name = 'tank_lamp';
    t.position.set(...TANK_LAMP.at);
    t.target.position.set(...TANK_LAMP.aim);
    root.add(t, t.target);
    practicals.push({ light: t, lightBase: TANK_LAMP.cd, minOn: 1 });
    stormLights.push({ light: t, gain: KUROSAWA_LOOK.flash.neon, practical: true });
    pbox('paint', C.dark, [TANK_LAMP.at[0] - 0.14, TANK_LAMP.at[1] - 0.1, TANK_LAMP.at[2] - 0.06], [TANK_LAMP.at[0] + 0.14, TANK_LAMP.at[1] + 0.1, TANK_LAMP.at[2] + 0.06]);
    pcyl('paint', C.steel, [15.6, 1.3, 0.76], [TANK_LAMP.at[0], TANK_LAMP.at[1], TANK_LAMP.at[2]], 0.016, 6);
    const lamp = new THREE.PlaneGeometry(0.22, 0.14);
    lamp.rotateY(HALF_PI * 0.55);
    const m = mesh(lamp, lampMat, [TANK_LAMP.at[0] + 0.05, TANK_LAMP.at[1] - 0.02, TANK_LAMP.at[2] + 0.07]);
    m.name = 'tank_lamp_lens';
    m.userData['reflectCard'] = false;
    const inner = new THREE.PointLight(0xffd0a0, 0.7, 2.2, 1.2);
    inner.position.set(3.4, 1.9, 7.4);
    inner.userData['noLight'] = true;
    root.add(inner);
  }
  const fills: THREE.PointLight[] = [];
  const fill = (x: number, y: number, z: number, cd: number, dist: number, color: number, gain: number = KUROSAWA_LOOK.flash.fill): THREE.PointLight => {
    // The readability decay: no specular, so a fill over the wet roof lays no blob of its own (P6-032) and it stays out of the bake.
    const f = new THREE.PointLight(color, cd, dist, READABILITY_DECAY);
    f.position.set(x, y, z);
    f.userData['noLight'] = true;
    root.add(f);
    fills.push(f);
    stormLights.push({ light: f, gain });
    return f;
  };
  for (const [x, y, z, cd, dist, color] of FILLS) fill(x, y, z, cd, dist, color);
  const pocketFill = fill(...POCKET_FILL.at, POCKET_FILL.cd, POCKET_FILL.dist, POCKET_FILL.color, KUROSAWA_LOOK.flash.neon);
  // Built at 0, raised when the letter lands: it is never added or hidden in play. No bake: the letter's fall must leave the bake as it was.
  const overFill = fill(...OVER_FILL.at, 0, OVER_FILL.dist, OVER_FILL.color, KUROSAWA_LOOK.flash.neon);
  for (const [pos, fill] of BAKE_FILLS) addBakeFill(root, pos, fill, 'kurosawa_bake_fill');

  // ---- The city under the storm, the skyline past it (the art that exists; none in a test with no assets).
  const skylineId = 'backdrop_city_storm' as const;
  const hasSkyline = stormy && assets.hasFile(skylineId);
  const city = buildCity(root, hasSkyline ? getTexture(skylineId) : null);
  disposers.push(city.dispose);
  if (hasSkyline) disposers.push(() => releaseTexture(skylineId));

  // ---- The small things.
  const smalls: Placement[] = [];
  const small = (id: string, x: number, y: number, z: number, yaw = 0): void => {
    smalls.push({ id, pos: [x, y + (y !== 0 ? 0.003 : 0), z], yaw });
  };
  for (const [id, x, z, yaw] of [
    ['cigarette_butt', 5.2, 6.4, 0.5], ['bottle_cap', 5.6, 7.3, 1.2], ['pull_tab', 6.2, 6.0, 2.3], ['paper_scrap', 5.0, 8.0, 0.9],
    ['cigarette_butt', 7.0, 5.0, 1.6], ['bottle_cap', 9.4, 4.8, 0.4], ['rubber_band', 11.2, 4.5, 2.0], ['paper_scrap', 12.5, 4.5, 1.1], ['cigarette_butt', 13.2, 4.4, 2.6], ['bottle_cap', 14.1, 4.3, 0.8],
    ['pull_tab', 7.8, 9.3, 1.0], ['cigarette_butt', 10.2, 9.1, 2.2], ['bottle_cap', 12.4, 9.3, 0.3], ['paper_scrap', 13.8, 9.7, 1.7], ['rubber_band', 14.2, 9.2, 0.6],
    ['cigarette_butt', 12.8, 14.4, 1.3], ['bottle_cap', 11.9, 15.1, 2.4], ['pull_tab', 13.1, 15.2, 0.7], ['paper_scrap', 14.6, 13.3, 1.9], ['cigarette_butt', 14.9, 14.7, 0.4],
    ['bottle_cap', 18.1, 1.4, 1.1], ['cigarette_butt', 18.6, 3.1, 2.1], ['pull_tab', 17.2, 1.9, 0.5], ['paper_scrap', 19.1, 1.0, 1.4],
    ['bottle_cap', 11.4, 8.5, 1.5], ['paper_scrap', 10.8, 9.6, 0.3], ['cigarette_butt', 16.0, 1.2, 2.2],
  ] as const) small(id, x, 0, z, yaw);
  // On the tops the routes cross.
  for (const [id, x, y, z, yaw] of [
    ['bottle_cap', 14.2, 1.3, 3.5, 0.4], ['cigarette_butt', 15.2, 1.3, 3.52, 1.8], ['pull_tab', 16.4, 0.9, 5.4, 0.9], ['cigarette_butt', 16.2, 0.9, 6.7, 2.2], ['bottle_cap', 16.5, 0.9, 8.1, 1.3],
    ['pull_tab', 16.3, 0.9, 11.2, 0.5], ['paper_scrap', 16.5, 0.9, 12.9, 1.4], ['bottle_cap', 15.8, 1.8, 13.75, 2.4], ['cigarette_butt', 15.1, 0.34, 9.5, 0.7],
  ] as const) small(id, x, y, z, yaw);
  // Roof stock: buckets and bricks left by the men who took the parapet out, a crate by the plant, a coil by the tank, a drum at the housing.
  for (const [x, z, yaw] of [[18.1, 0.75, 0.4], [14.0, 15.2, 1.6]] as const) small('bucket', x, 0, z, yaw);
  small('brick_stack', 19.1, 4.9, 0.5);
  small('brick', 18.6, 4.75, 1.2);
  small('crate_beer', 11.4, 13.5, 0.4);
  small('cable_coil', 12.9, 1.0, 1.1);
  small('drum_steel', 4.7, 5.1, 0.9);
  small('drain_grate', 3.0, 3.0, 0.2);
  // P7-287: the parapets' edges (litter blown against them, two cable runs, the old AC in the far corner): `dressing.ts`.
  dressRoofParts(pb, colliders);
  // P7-104: one 22 m cell over the 20 x 16 m roof (20 m cells from x -1 split every surface at x 19).
  const batch = new PropBatch(propKit, { origin: [-1, -1], cell: 22 });
  batch.placeAll([...smalls, ...ROOF_EDGE_SMALLS]);
  await batch.prebuild(ctx.slice);
  const batched = await batch.buildSliced(ctx.slice); // P7-270: the merge spread over frames too
  root.add(batched.group);
  colliders.push(...batched.colliders);
  disposers.push(() => batched.dispose());

  // P7-104: the decals keep their cells: merging them moves each decal mesh's sort centre against the puddle set.
  const decals = new DecalBatch(20, [-1, 0]);
  const g = (id: string, x: number, z: number, yaw: number, scale: number, y = 0.003, o: { tint?: number; opacity?: number } = {}): DecalPlacement => ({ id, pos: [x, y, z], yaw, scale, orient: 'ground', ...o });
  decals.addAll([
    ...BOLTS.map((b, i) => g('decal_bolt_ring_rust', b.x, b.z, 0.2 + i, 1.15, CATWALK.top + BOLT.proud + 0.001)),
    g('decal_roof_puddle_storm', 8.2, 10.6, 0.5, 1.6, 0.003, { opacity: 0.8 }),
    g('decal_roof_puddle_storm', 13.6, 5.6, 1.9, 1.3, 0.003, { opacity: 0.8 }),
    g('decal_roof_puddle_storm', 3.2, 11.6, 0.2, 1.4, 0.003, { opacity: 0.75 }),
    g('decal_roof_puddle_storm', 17.8, 12.6, 2.4, 1.2, 0.003, { opacity: 0.75 }),
    g('decal_roof_puddle_storm', 10.0, 12.2, 1.1, 1.0, 0.003, { opacity: 0.7 }),
    // Shiro has been up here: a line of wet prints from the plant toward the tank, tufts at the corner.
    g('decal_shiro_paw_prints_wet', 12.0, 12.8, -0.6, 1.2, 0.003, { opacity: 0.8 }),
    g('decal_shiro_paw_prints_wet', 13.1, 7.0, -0.2, 1.2, 0.003, { opacity: 0.75 }),
    g('decal_white_fur_tufts', 11.8, 14.6, 0.8, 1.2),
    g('decal_storm_debris_scatter', 2.0, 2.0, 0.7, 1.3, 0.003, { opacity: 0.85 }),
    g('decal_storm_debris_scatter', 5.6, 14.5, 2.0, 1.4, 0.003, { opacity: 0.85 }),
    g('decal_grime_smudge', 8.9, 5.5, 0.8, 1.5, 0.003, { opacity: 0.45 }),
    g('decal_grime_smudge', 14.2, 8.6, 2.2, 1.4, 0.003, { opacity: 0.45 }),
    g('decal_cigarette_butts', 5.0, 6.3, 1.3, 0.7),
    ...ROOF_EDGE_DECALS,
  ]);
  const decalsBuilt = decals.build();
  root.add(decalsBuilt.group);

  const puddleSet = createPuddleSet({ ...ctx.quality, planarPuddles: false }, [...PUDDLES, ...ROOF_EDGE_PUDDLES], { y: 0.004, opacity: 0.65, reflectTint: 0xc8a0a0, tint: 0x38343c });
  puddleSet.name = 'puddles';
  root.add(puddleSet);
  geosOwn.push(puddleSet.geometry);
  const foleySpots: FoleySpot[] = [...PUDDLES, ...ROOF_EDGE_PUDDLES].map((p) => ({ x: p.x, z: p.z, rx: p.rx * 0.85, rz: p.rz * 0.85, yaw: p.yaw ?? 0, surface: 'water' }));

  await ctx.slice?.();

  // ---- Merge the statics, the parts per prop material.
  const merged = mergeStaticMeshes(root, statics, 'kurosawa_static');
  geosOwn.push(...merged.geos);
  const tessOf = new Map<THREE.Material, number>([[roofMat, 1.6], [wallMat, 8], [parapetMat, 1.2], [housingMat, 0.9]]);
  const groupOf = new Map<THREE.Material, keyof typeof KUROSAWA_BAKE_BUDGET>([[roofMat, 'floor'], [wallMat, 'walls'], [parapetMat, 'walls'], [housingMat, 'walls']]);
  let nStatic = 0;
  for (const m of [...merged.meshes, ...statics.filter((x) => x.parent === root)]) {
    if (m.userData['bake'] !== 'target') continue;
    const mat = m.material as THREE.Material;
    const t = tessOf.get(mat);
    if (t) m.userData['bakeTess'] = t;
    const group = groupOf.get(mat) ?? 'props';
    m.userData['bakeBudget'] = { group, max: KUROSAWA_BAKE_BUDGET[group] };
    m.name = `kurosawa_static_${group}_${nStatic++}`;
    if (mat === lampMat || mat === skyPane) m.userData['reflectCard'] = false;
  }
  const partGeos: THREE.BufferGeometry[] = [];
  for (const [mat, geo] of pb.build()) {
    partGeos.push(geo);
    const m = new THREE.Mesh(geo, propKit.material(mat));
    m.castShadow = castsShadow(mat) && shadowsOn && mat !== 'glow';
    m.receiveShadow = true;
    m.name = `kurosawa_${mat}`;
    root.add(m);
  }

  // ---- The storm: the harbor's sky, the drains' lightning on this roof's lights.
  let physApi: RegionPhysicsApi | null = null;
  const rain = rainy
    ? new DrainStorm(root, {
        columns: [],
        lights: stormLights,
        thunder: 'sfx_amb_thunder_far',
        rumbleAt: () => [10, 6, 8],
        emit: (id, pos, gain) => {
          if (stormy) physApi?.bus.emit('sfx:play', { id, pos: [...pos] as Vec3Tuple, gain });
        },
      })
    : null;
  if (rain && !stormy) rain.pin(0);
  const stormSky = stormy ? new StormSky(root, KUROSAWA_LOOK.flash.dome, KUROSAWA_LOOK.skyLift) : null;
  // P7-381: built on Medium and High only; a live preset switch builds it, or frees it, in place (`onQuality`).
  let spray: ParapetSpray | null = stormy && ctx.quality.level !== 'low' ? new ParapetSpray(root) : null;
  disposers.push(() => spray?.dispose());
  const setSprayPreset = (level: string): void => {
    if (!stormy) return;
    if (level !== 'low' && !spray) spray = new ParapetSpray(root);
    else if (level === 'low' && spray) {
      spray.dispose();
      spray = null;
    }
  };
  const camPos = new THREE.Vector3();

  // ---- The hazards of Shiro's fight (P6-029): the state in `hazards.ts`, drawn by `hazardView.ts`, joined to the physics here.
  const lane = new LaneMark(root);
  const boltHeads = new BoltHeads(root, propKit);
  const mastView = new MastBendView(root, propKit, mastUp, guysUp, mastBeacon);
  disposers.push(() => lane.dispose(), () => boltHeads.dispose(), () => mastView.dispose());
  const kl = kuroLight as { light: THREE.PointLight; practical: Practical } | null;
  if (!kl) throw new Error('kurosawa_hq: no neon_kuro light');
  const kuroParts: LetterParts = {
    group: kuro.group,
    glass: kuro.glass,
    halo: kuro.halo,
    tubeMat: kuroNeon.tubeMat,
    haloMat: kuroNeon.haloMat,
    panelMat: kuroNeon.panelMat,
    tube: kuroNeon.tube,
    panel: kuroNeon.panel,
    lightP: kl.practical,
    light: kl.light,
    stealthBase: (NEON_LIGHTS[0] as { cd: number }).cd,
    setLightBase: (cd) => {
      // The fills follow the letter's light down (P6-032): the south side keeps its red, the panel's back reads.
      const out = 1 - cd / (NEON_LIGHTS[0] as { drawn: number }).drawn;
      const pocket = POCKET_FILL.cd + (POCKET_FILL.down - POCKET_FILL.cd) * out;
      if (rain) {
        rain.setBase(kl.light, cd);
        rain.setBase(pocketFill, pocket);
        rain.setBase(overFill, OVER_FILL.down * out);
      } else {
        kl.light.intensity = cd;
        pocketFill.intensity = pocket;
        overFill.intensity = OVER_FILL.down * out;
      }
    },
  };
  const letterView = new LetterView(kuroParts);
  /** The letter's collider at `angle`. `thick`: how far it stands off the west face (the lens's box takes the tubes in). */
  const letterBox = (angle: number, tag: string, thick: number, group?: 'lens'): ColliderDesc => {
    const size = SIGN.h + LETTER_FALL.edge * 2;
    const cx = (SIGN.t - thick) / 2;
    const cy = SIGN.h / 2;
    const c = Math.cos(angle);
    const sn = Math.sin(angle);
    return {
      shape: 'box',
      pos: [SIGN.x + cx * c - cy * sn, SIGN.y0 + cx * sn + cy * c, (SIGN.kuro.z0 + SIGN.kuro.z1) / 2],
      half: [(SIGN.t + thick) / 2, size / 2, size / 2],
      rot: [0, 0, Math.sin(angle / 2), Math.cos(angle / 2)],
      tag,
      surface: 'metal',
      ...(group ? { group } : {}),
    };
  };
  let lensCam: THREE.Camera | null = null;
  const LENS = 'sign_kuro_lens';
  const DOWN = 'sign_kuro_down';
  let upright = true;
  const applyLetter = (state: LetterState, angle: number): void => {
    if (!physApi) return;
    if (state === 'up') {
      physApi.removeStatics(LENS);
      physApi.removeStatics(DOWN);
      if (!upright) physApi.addStatics(uprightKuro);
      upright = true;
    } else if (state === 'fall') {
      if (upright) {
        physApi.removeStatics('sign_kuro');
        upright = false;
        physApi.addStatics([letterBox(angle, LENS, 0.16, 'lens')]);
      } else {
        const b = letterBox(angle, LENS, 0.16) as { pos: Vec3Tuple; rot: [number, number, number, number] };
        physApi.moveStatic?.(LENS, b.pos, b.rot);
      }
    } else if (state === 'down') {
      physApi.removeStatics(LENS);
      if (hazards.downHeld) return;
      const b = letterBox(angle, DOWN, LETTER_FALL.back) as { pos: Vec3Tuple; rot: [number, number, number, number] };
      if (!physApi.moveStatic?.(DOWN, b.pos, b.rot)) physApi.addStatics([b as ColliderDesc]);
    }
  };
  const hazards = new RoofHazards({
    emit: (type, pos, data) => physApi?.bus.emit('roof:hazard', { type, pos, data }),
    sfx: (id, pos, gain) => physApi?.bus.emit('sfx:play', { id, pos: [...pos] as Vec3Tuple, ...(gain !== undefined ? { gain } : {}) }),
    noise: (radius, pos, source) => physApi?.bus.emit('noise:emit', { kind: 'knock', pos: [...pos] as Vec3Tuple, radius, surface: 'metal', source }),
    // P6-031: the letter ignores the hit window too: under it is a knock out, whatever just hit him.
    knockOut: () => physApi?.bus.emit('player:damage', { n: 99, source: 'neon_letter', pierce: true }),
    letter: applyLetter,
    setGnaw: (id, k) => {
      physApi?.gnawAmount?.(id, k);
      const i = BOLTS.findIndex((b) => b.id === id);
      if (i >= 0) boltHeads.set(i, Math.min(2, gnawStage(k)), k >= 1, true);
    },
    shiro: () => physApi?.shiro?.()?.feet ?? null,
    slide: (edge) => physApi?.shiro?.()?.slip(edge),
  });
  const gnawables: Gnawable[] = BOLT_SPOTS.map((b, i) => ({
    id: b.id,
    kind: 'wire',
    prompt: 'Bite through the bolt',
    pos: b.bite,
    time: ROOF_HAZ.bolt.time,
    reach: ROOF_HAZ.bolt.reach,
    onStage: (stage) => boltHeads.set(i, stage, false),
    onDone: () => {
      boltHeads.set(i, 2, true);
      hazards.boltCut(b.id);
    },
    enabled: () => hazards.boltOpen(b.id),
  }));
  /** A staged pounce at `to`: into steel when its path ends in some. */
  const stagePounce = (to: Vec3Tuple, gust: boolean): Record<string, unknown> => {
    const s = physApi?.shiro?.();
    if (!s) return { error: 'no shiro_boss: region(shiroBoss, {op: spawn})' };
    const post = slamTarget(s.feet, to);
    const started = s.pounce(to, { gust, ...(post ? { into: post } : {}) });
    return { started, post: post?.id ?? null };
  };

  /**
   * P6-029 debug `region('kurosawa', {op, ...})`, staging only. No op: the hazards' state, the view's and the colliders'. `bolts {k: [a, b, c]}` the bolts as
   * if gnawed (1 cuts; the third cut starts the creak), `fall` the creak now, `slam {to, gust}` Shiro's pounce at `to`, into steel when its path ends in some;
   * `slam {post, from}` the slam itself with no Shiro; `reset {keep}` a restart.
   */
  const hazardCommand = (a: Record<string, unknown>): unknown => {
    const vec = (v: unknown): Vec3Tuple | null => (Array.isArray(v) && v.length >= 3 ? [Number(v[0]), Number(v[1]), Number(v[2])] : null);
    const read = (): Record<string, unknown> => ({
      ...hazards.info(),
      view: { lane: lane.shown, level: Math.round(letterView.level * 1000) / 1000, heads: BOLTS.map((_, i) => boltHeads.headAt(i)), rotZ: Math.round(kuro.group.rotation.z * 1000) / 1000 },
      colliders: { upright, lens: upright ? false : hazards.letter === 'fall', down: hazards.letter === 'down' && !hazards.downHeld },
    });
    switch (a['op']) {
      case 'bolts':
        hazards.stageBolts(Array.isArray(a['k']) ? (a['k'] as number[]) : [1, 1, 1]);
        break;
      case 'fall':
        hazards.stageFall();
        break;
      case 'slam': {
        const to = vec(a['to']);
        if (to) return { ...stagePounce(to, a['gust'] === true), ...read() };
        const from = vec(a['from']) ?? ARENA_SPOTS.tank;
        return { post: hazards.slam(typeof a['post'] === 'string' ? a['post'] : null, from)?.id ?? null, ...read() };
      }
      case 'reset':
        hazards.restart({ keep: a['keep'] === true });
        break;
      case 'views': {
        // The hazards' own meshes off, for a draw call count of what they add.
        const on = a['on'] !== false;
        boltHeads.mesh.visible = on;
        mastView.mesh.visible = on;
        break;
      }
      case 'lensGap':
        return { ...letterGap(lensCam ? [lensCam.position.x, lensCam.position.y, lensCam.position.z] : [0, 0, 0], hazards.angle(), hazards.letter !== 'down'), angle: Math.round(hazards.angle() * 1000) / 1000 };
      default:
        break;
    }
    return read();
  };

  const anchors: BuiltRegion['anchors'] = {};
  for (const [name, a] of Object.entries(KUROSAWA_ANCHORS)) anchors[name] = { pos: new THREE.Vector3(...a.pos), yaw: a.yaw, ...(a.pitch !== undefined ? { pitch: a.pitch } : {}) };
  const pose = (pos: V3, target: V3): CameraPose => ({ pos, target });
  const cameraPoses: Record<string, CameraPose> = {
    overview: pose([1.6, 3.6, 1.4], [14.0, 1.6, 9.0]),
    sign: pose([6.0, 0.7, 9.4], [17.0, 3.0, 9.4]),
    tank: pose([9.6, 0.6, 5.2], [14.6, 1.8, 2.2]),
    antenna: pose([11.0, 0.7, 10.6], [15.7, 2.6, 14.0]),
    edge: pose([15.0, 0.8, 4.2], [20.4, -0.4, 2.0]),
    tetsu: pose([13.6, 0.5, 11.6], [12.2, 0.3, 15.0]),
  };

  return {
    id: ID,
    root,
    colliders,
    navSources,
    anchors,
    cameraPoses,
    // The links come from regions.json; both stand behind the shutter (M48's and M45's work, side jobs): none fires on the roof.
    links: [],
    linkAt: { roof_door: 'stairwell', genkan: 'genkan' },
    linkRadius: { roof_door: 0.3, genkan: 0.3 },
    poles: KUROSAWA_POLES,
    balanceLines: kurosawaLines(),
    gusts: stormy ? ROOF_GUSTS : [],
    tailHold: TAIL_HOLD_SPOT,
    shiroArena: roofArena(hazards),
    killVolumes: [{ min: FALL_KILL.min, max: FALL_KILL.max }],
    practicals,
    foleySpots,
    reflectionCards,
    cardLook: KUROSAWA_LOOK.card,
    shadow: { center: new THREE.Vector3(10, 0, 8), halfSize: 14, follow: true },
    groundY: 0,
    // No rain in the housing; past the east edge it falls on to the street (the box keeps round the camera on the catwalk and the mast).
    rainRoof: { box: [STAIR.x0, STAIR.z0, STAIR.x1, STAIR.z1], off: [ROOF.x1, -40, 80, 80], seaY: ROOF.streetY, on: [ROOF.x0, ROOF.z0, ROOF.x1, ROOF.z1] },
    ownLightning: true,
    wetFloor: rainy,
    exposureBoost: KUROSAWA_LOOK.exposureBoost,
    ambientScale: KUROSAWA_LOOK.ambient,
    aoScale: KUROSAWA_LOOK.aoScale,
    look: KUROSAWA_LOOK.look,
    rim: { color: 0xd8c4cc, scale: 0.9 },
    env: 'interior',
    reverb: 'kitchen',
    ratNav: { min: [ARENA_BOUNDS.x0, ARENA_BOUNDS.z0], max: [ARENA_BOUNDS.x1, ARENA_BOUNDS.z1] },
    gnawables,
    onQuality: (q) => setSprayPreset(q.level),
    onPhysics: (a) => {
      physApi = a;
      a.warm?.([lane.mesh]);
      a.bus.on('gnaw:progress', (e) => {
        if (BOLTS.some((b) => b.id === e.id)) hazards.boltGnaw(e.id, e.progress);
      });
      // A slam into steel, whoever started it (the brain's pounce into a post, or staging).
      a.bus.on('shiro:boss', (e) => {
        if (e.type === 'slam') hazards.slam(typeof e.data['post'] === 'string' ? e.data['post'] : null, e.pos);
      });
      // A phase restart asks (`roof:restart`); a mission's own start or restart clears the roof.
      a.bus.on('roof:restart', (e) => hazards.restart({ keep: e.keep }));
      a.bus.on('mission:event', (e) => {
        if ((e.type === 'start' || e.type === 'restart') && (hazards.letter !== 'up' || hazards.cut > 0 || hazards.bends > 0)) hazards.restart();
      });
    },
    stepActors: (dt, _humans, rat) => {
      hazards.step(dt, rat);
    },
    update: (t, dt, _look, camera) => {
      const cam = camera ? camPos.copy(camera.position) : null;
      const calm = !stormy || (lightMotionCalm.force ?? lightMotionCalm.on);
      if (camera) lensCam = camera;
      rain?.update(t, cam, calm, atmosphereClock.hold ?? t);
      const flash = rain?.flashLevel ?? 0;
      stormSky?.update(cam, flash);
      city.update(flash);
      spray?.update(atmosphereClock.hold ?? t, flash);
      letterView.update(hazards.letter, hazards.angle(), t, lightMotionCalm.force ?? lightMotionCalm.on);
      lane.update(dt, hazards.letter === 'creak' || hazards.letter === 'fall', t, lightMotionCalm.force ?? lightMotionCalm.on);
      boltHeads.update(dt);
      const top = hazards.mastTop();
      mastView.set(top[0], top[1]);
    },
    debugCommand: (cmd, args) => {
      if (cmd === 'kurosawa') return hazardCommand((args ?? {}) as Record<string, unknown>);
      if (cmd === 'kurosawaSmall') return smalls.map((p) => [p.id, p.pos[0], p.pos[1], p.pos[2]]);
      if (cmd === 'kurosawaInfo') {
        return {
          id: ID,
          routes: ROUTES,
          colliders: colliders.length,
          smalls: smalls.length,
          bounds: ARENA_BOUNDS,
          spots: ARENA_SPOTS,
          lines: OPEN_LINES.map(([a, b]) => ({ a, b, open: openLine(ARENA_SPOTS[a], ARENA_SPOTS[b]) })),
          letters: [kuro.group.name, sawa.group.name],
        };
      }
      // P7-381: the parapet spray: built on Medium and High, freed on Low.
      if (cmd === 'spray') return { stormy, built: spray !== null, ...(spray ? { ...spray.info(), inScene: spray.mesh.parent === root } : {}) };
      if (cmd === 'storm') {
        if (!rain || !stormy) return { on: false };
        const a = (args ?? {}) as Record<string, unknown>;
        if ('pin' in a) rain.pin(typeof a['pin'] === 'number' ? a['pin'] : null);
        return { on: true, ...rain.info() };
      }
      return undefined;
    },
    dispose: () => {
      for (const fn of disposers) fn();
      for (const g2 of partGeos) g2.dispose();
      for (const g2 of geosOwn) g2.dispose();
      for (const g2 of letterGeos) g2.dispose();
      rain?.dispose();
      stormSky?.dispose();
      propKit.dispose();
      decalsBuilt.dispose();
    },
  };
}

interface V2 {
  x: number;
  z: number;
}

export const kurosawaHq: RegionModule = { id: ID, build: (ctx, variant) => build(ctx, variant) };
