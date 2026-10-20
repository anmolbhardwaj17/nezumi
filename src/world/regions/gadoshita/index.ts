import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BuildContext, BuiltRegion, CameraPose, RegionModule, RegionVariant } from '../../region';
import { boxFromBounds, type ColliderDesc } from '../../../physics/colliders';
import type { Surface } from '../../../systems/noise';
import type { PropSpec } from '../../../systems/props';
import type { HeatZone, SmokeVolume } from '../../../systems/hazards';
import type { ActorSpawn } from '../../../actors/ai/spawn';
import type { Practical } from '../../../render/materials';
import type { RegionLook, ResolvedLook } from '../../../render/look';
import { lightMotionFor, quadCard } from '../../../render/lightMotion';
import { trainZone } from '../../../systems/noiseWindows';
import { PropKit } from '../../prefabs/propKit';
import { PropBatch } from '../../prefabs/batch';
import { mergeStaticMeshes } from '../../prefabs/mergeStatic';
import { tileOf, tiledBox, tileForMaterial } from '../../prefabs/geom';
import { PartBuilder, type V3 } from '../../prefabs/parts';
import type { Placement } from '../../prefabs/placement';
import { castsShadow } from '../../prefabs/propMats';
import { holedSlab, wallSlab } from '../../prefabs/openings/cut';
import type { Pt } from '../../prefabs/openings/outline';
import { buildSign, type SignBuild } from '../../prefabs/sign';
import { ensureSignageFonts, type SignSpec } from '../../signage/draw';
import {
  ARCH,
  archX,
  BENCH,
  BENCH_SEATS,
  CHARCOAL_BOX,
  CONDUIT,
  CORD,
  COUNTER,
  CRATE,
  CROSS_X,
  DECK_A,
  END_ARCH,
  GADOSHITA_ANCHORS,
  GADOSHITA_BALANCE,
  GADOSHITA_CORDS,
  GADOSHITA_POLES,
  GD,
  GIRDER,
  GIRDER_N,
  GIRDER_S,
  GRILL,
  HALF_PI,
  LANTERN_POST,
  OPEN_NORTH,
  PILLAR,
  PILLARS,
  ROD,
  ROUTES,
  SEAT_P1,
  SMOKE,
  STAIR,
  stairCol,
  STOOLS_X,
  STOOLS_Z,
  WIRE,
  WIRE_Y0,
  WIRE_Y1,
  YAKI_COUNTER,
} from './layout';

/**
 * Under the tracks (regions.json "gadoshita", P3-026): the lane under the elevated railway, west part. Numbers in
 * `layout.ts` (routes A and B there too). Geometry, routes, systems and readable light only: the look and sound pass is
 * P3-027.
 *
 * Systems: the train (`trainZone`, P3-008: every 45 +- 5 s a 2 s warning and a 6 s window masking the whole lane at 0.2;
 * the shake may drop the loose bottles near a track pillar; the train's lit windows run along the lane floor as a band
 * through the gap between the two track decks), the yakitori grill and the charcoal box (heat zones, P3-007) and the
 * grill's smoke (smoke cover), two salarymen on the drunk bench (ambient humans: no perception), the rat nav bounds for
 * the Dobu-kai rivals (M17: the lane floor only), the lantern cord (P2-063).
 *
 * Light: a sodium lamp past the west arch, the yakitori stall's bulb and the grill's glow, the lanterns' red glow under the
 * wire, two warm lamps in the izakaya, a wall lamp over the bench, a dim lamp by the east arch. The lanterns are emissive.
 */
const ID = 'gadoshita';

/** Readable light numbers (render only, except the lights' candela, which the light gem reads). */
export const GADOSHITA_LOOK = {
  exposureBoost: 2.5,
  look: { envScale: 0.8, fogColor: 0x1a1418, fogScale: 1.2, vignette: 0.34, fillReach: 2.4 } satisfies RegionLook,
  brick: 0xe0c0b0,
  brickBack: 0xa08478,
  asphalt: 0xd0ccc4,
  steel: 0x8a8c90,
  deck: 0x6a6a6e,
  counter: 0xd8c0a0,
  shutterTints: [0x8a9a8c, 0xa08a70, 0x7a8698] as const,
  lanternGlow: 1.15,
} as const;

/** Light colours and strengths (cd). The gem reads these. */
const LIGHTS = {
  street: { color: 0xffb060, cd: 9, dist: 7 },
  west: { color: 0xffb468, cd: 5, dist: 4.8 },
  yakitori: { color: 0xffc888, cd: 7, dist: 4.6 },
  grill: { color: 0xff7a30, cd: 1.6, dist: 2.0 },
  lanterns: { color: 0xff6a40, cd: 3, dist: 3.4 },
  izakayaW: { color: 0xffcf98, cd: 8, dist: 5 },
  izakayaE: { color: 0xffcf98, cd: 7, dist: 5 },
  bench: { color: 0xffa860, cd: 6, dist: 4.8 },
  east: { color: 0xc8d0e0, cd: 8, dist: 5.5 },
  shutter: { color: 0xd8dce8, cd: 7, dist: 4.6 },
} as const;

/** A segmental arch outline (x right, y up from the sill), closed. */
function archOutline(w: number, spring: number, rise: number, n = 12): Pt[] {
  const half = w / 2;
  const R = (half * half + rise * rise) / (2 * rise);
  const cy = spring + rise - R;
  const a0 = Math.atan2(spring - cy, half);
  const pts: Pt[] = [[-half, 0], [half, 0]];
  for (let i = 0; i <= n; i++) {
    const a = a0 + ((Math.PI - 2 * a0) * i) / n;
    pts.push([R * Math.cos(a), cy + R * Math.sin(a)]);
  }
  return pts;
}

/** The arch's soffit height at x (from its centre), for colliders and the shutter's infill. */
function archTopAt(w: number, spring: number, rise: number, dx: number): number {
  const half = w / 2;
  const R = (half * half + rise * rise) / (2 * rise);
  const cy = spring + rise - R;
  return cy + Math.sqrt(Math.max(0, R * R - dx * dx));
}

async function build(ctx: BuildContext, variant: RegionVariant): Promise<BuiltRegion> {
  const root = new THREE.Group();
  root.name = ID;
  const propKit = new PropKit();
  const kit = propKit.surfaces;
  const pb = new PartBuilder();
  const colliders: ColliderDesc[] = [];
  const disposers: Array<() => void> = [];
  const practicals: Practical[] = [];
  const geosOwn: THREE.BufferGeometry[] = [];
  const matsOwn: THREE.Material[] = [];
  const statics: THREE.Mesh[] = [];
  const hasDom = typeof document !== 'undefined';
  const LK = GADOSHITA_LOOK;

  // ---- Materials.
  const brick = kit.surface({ texture: 'tex_brick_railway', tint: LK.brick, wet: false });
  const brickBack = kit.surface({ texture: 'tex_brick_railway', tint: LK.brickBack, wet: false });
  const asphalt = kit.surface({ texture: 'tex_asphalt_wet', tint: LK.asphalt, wet: false });
  const steel = kit.surface({ texture: 'tex_steel_girder', tint: LK.steel, wet: false });
  const deckMat = kit.surface({ texture: 'tex_steel_girder', tint: LK.deck, wet: false });
  const counterMat = kit.surface({ texture: 'tex_wood_counter_izakaya', tint: LK.counter, wet: false });
  const crateMat = kit.surface({ texture: 'tex_plastic_crate', tint: 0xffffff, wet: false });
  const shutterMats = LK.shutterTints.map((t) => kit.surface({ texture: 'tex_shutter_painted', tint: t, wet: false }));
  // The noren's indigo cloth: no environment sheen (a dark cloth back lit by the kitchen read as a pale sheet with it).
  const norenMat = kit.surface({ color: 0x141e48, roughness: 1, wet: false });
  const norenHem = kit.surface({ color: 0xb8b0a0, roughness: 1, wet: false });
  for (const m of [norenMat, norenHem]) m.envMapIntensity = 0.1;
  const lanternMat = kit.surface({ texture: 'tex_paper_lantern', tint: 0xffffff, emissive: 0xff5a2a, emissiveIntensity: LK.lanternGlow, wet: false });
  lanternMat.emissiveMap = lanternMat.map;
  practicals.push({ material: lanternMat, emissiveBase: LK.lanternGlow, minOn: 0.2 });

  const mesh = (geo: THREE.BufferGeometry, mat: THREE.Material, pos: V3 = [0, 0, 0], o: { cast?: boolean; dynamic?: boolean; rot?: V3 } = {}): THREE.Mesh => {
    geosOwn.push(geo);
    const m = new THREE.Mesh(geo, mat);
    m.position.set(...pos);
    if (o.rot) m.rotation.set(...o.rot);
    m.castShadow = o.cast ?? false;
    m.receiveShadow = true;
    root.add(m);
    if (!o.dynamic) statics.push(m);
    return m;
  };
  /** A textured axis aligned box (drawn), with its collider when `surface` is given. */
  const tbox = (min: V3, max: V3, mat: THREE.Material, tag: string, surface: Surface | null): void => {
    if (surface) colliders.push(boxFromBounds(min, max, { tag, surface }));
    mesh(tiledBox(max[0] - min[0], max[1] - min[1], max[2] - min[2], tileForMaterial(mat)), mat, [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2]);
  };
  const col = (min: V3, max: V3, tag: string, surface: Surface = 'concrete'): void => {
    colliders.push(boxFromBounds(min, max, { tag, surface }));
  };
  const pbox = (mat: Parameters<PartBuilder['box']>[0], color: number, min: V3, max: V3): void => {
    pb.box(mat, color, [max[0] - min[0], max[1] - min[1], max[2] - min[2]], { at: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2] });
  };
  const cylCol = (a: V3, b: V3, r: number, tag: string, surface: Surface): void => {
    const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize());
    colliders.push({ shape: 'cylinder', pos: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], halfHeight: d.length() / 2, radius: r, rot: [q.x, q.y, q.z, q.w], tag, surface });
  };
  /** A drawn cylinder between two points (PartBuilder, along its own y). */
  const pcyl = (mat: Parameters<PartBuilder['cyl']>[0], color: number, a: V3, b: V3, r: number, seg = 8): void => {
    const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const e = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()));
    pb.cyl(mat, color, r, r, d.length(), { at: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], rot: [e.x, e.y, e.z] }, seg);
  };

  // ---- The floor: wet looking asphalt under the whole lane, the arch recesses and the west passage (one slab).
  tbox([-2.6, -0.1, -1.4], [GD.x1 + GD.endT, 0, GD.z1 + GD.wallT + 0.2], asphalt, 'lane_floor', 'concrete');
  // A cast iron drain cover in the lane and a kerb of dark stone along the south wall's foot.
  pb.cyl('metal', 0x2a2a2c, 0.26, 0.26, 0.012, { at: [10.2, 0.006, 2.2] }, 24);
  for (let x = 0.3; x < GD.x1; x += 0.9) pbox('concrete', 0x5a5650, [x, 0, 0], [x + 0.88, 0.06, 0.14]);

  // ---- The side walls: brick, five segmental arches each (a 1.4 m recess through the wall to its back wall).
  const arch = archOutline(ARCH.w, ARCH.spring, ARCH.rise);
  const brickTile = tileOf('tex_brick_railway');
  const H = GD.deck;
  const walls: Array<{ face: number; facing: '-z' | '+z'; min: V3; max: V3; back: [number, number]; open: readonly number[]; side: 'n' | 's' }> = [
    { face: GD.z1, facing: '-z', min: [-GD.endT, -0.02, GD.z1], max: [GD.x1 + GD.endT, H, GD.z1 + GD.wallT], back: [GD.z1 + GD.wallT, GD.z1 + GD.wallT + 0.2], open: OPEN_NORTH, side: 'n' },
    { face: GD.z0, facing: '+z', min: [-GD.endT, -0.02, GD.z0 - GD.wallT], max: [GD.x1 + GD.endT, H, GD.z0], back: [GD.z0 - GD.wallT - 0.2, GD.z0 - GD.wallT], open: [], side: 's' },
  ];
  for (const w of walls) {
    const geo = holedSlab(wallSlab(w.min, w.max, w.facing, ARCH.x.map((x) => ({ x, z: w.face, y: -0.02, outline: arch })), brickTile));
    mesh(geo, brick);
    // Colliders: the piers between the arches (full height) and the wall over each arch's soffit (its shoulders and crown).
    const z0 = Math.min(w.min[2], w.max[2]);
    const z1 = Math.max(w.min[2], w.max[2]);
    let x = w.min[0];
    for (const cx of ARCH.x) {
      col([x, -0.02, z0], [cx - ARCH.w / 2, H, z1], `wall_${w.side}_pier`);
      for (const [dx0, dx1] of [[-1.8, -1.2], [-1.2, -0.6], [-0.6, 0.6], [0.6, 1.2], [1.2, 1.8]] as const) {
        const y = archTopAt(ARCH.w, ARCH.spring, ARCH.rise, Math.max(Math.abs(dx0), Math.abs(dx1)) === 1.8 ? 1.8 : Math.min(Math.abs(dx0), Math.abs(dx1)));
        col([cx + dx0, Math.min(y, ARCH.spring + ARCH.rise), z0], [cx + dx1, H, z1], `wall_${w.side}_over`);
      }
      x = cx + ARCH.w / 2;
    }
    col([x, -0.02, z0], [w.max[0], H, z1], `wall_${w.side}_pier`);
    // The recesses' back wall (darker brick).
    tbox([w.min[0], -0.02, w.back[0]], [w.max[0], H, w.back[1]], brickBack, `wall_${w.side}_back`, 'concrete');
    // Shutters in the closed arches: a painted rolling shutter to the springing, its box, and a dark steel infill over it.
    ARCH.x.forEach((cx, i) => {
      if (w.open.includes(i)) return;
      const sz = w.side === 'n' ? GD.z1 + 0.18 : GD.z0 - 0.18;
      const mat = shutterMats[(i + (w.side === 'n' ? 0 : 1)) % shutterMats.length] as THREE.MeshStandardMaterial;
      tbox([cx - ARCH.w / 2, 0, sz - 0.02], [cx + ARCH.w / 2, ARCH.spring - 0.12, sz + 0.02], mat, `shutter_${w.side}${i + 1}`, 'metal');
      pbox('enamel', 0x4a4c50, [cx - ARCH.w / 2, ARCH.spring - 0.12, sz - 0.08], [cx + ARCH.w / 2, ARCH.spring + 0.06, sz + 0.06]);
      // The infill over the box: the arch's segment as a flat steel panel.
      const seg = new THREE.Shape();
      const top = arch.filter((p) => p[1] >= ARCH.spring - 1e-6);
      top.forEach(([px, py], k) => (k === 0 ? seg.moveTo(px, py) : seg.lineTo(px, py)));
      seg.closePath();
      const g = new THREE.ShapeGeometry(seg, 1);
      if (w.side === 'n') g.rotateY(Math.PI);
      g.translate(cx, 0, w.side === 'n' ? sz + 0.03 : sz - 0.03);
      pb.add('enamel', 0x34363a, g);
      // A bottom rail and a padlock.
      pbox('metal', 0x6a6c70, [cx - ARCH.w / 2, 0, sz - 0.035], [cx + ARCH.w / 2, 0.05, sz + 0.035]);
      const lz = w.side === 'n' ? sz - 0.04 : sz + 0.04;
      pbox('metal', 0xb0a060, [cx + 0.3, 0.05, Math.min(lz, sz)], [cx + 0.36, 0.11, Math.max(lz, sz)]);
    });
  }

  // ---- The end walls: the west arch open to the arcade side, the east arch shut with a shutter (the konbini side).
  const endArch = archOutline(END_ARCH.w, END_ARCH.spring, END_ARCH.rise);
  const ez0 = END_ARCH.z - END_ARCH.w / 2;
  const ez1 = END_ARCH.z + END_ARCH.w / 2;
  const endCrown = END_ARCH.spring + END_ARCH.rise;
  for (const [x0, x1, facing, tag] of [[-GD.endT, 0, '+x', 'west'], [GD.x1, GD.x1 + GD.endT, '-x', 'east']] as const) {
    const face = facing === '+x' ? x1 : x0;
    mesh(holedSlab(wallSlab([x0, -0.02, GD.z0], [x1, H, GD.z1], facing, [{ x: face, z: END_ARCH.z, y: -0.02, outline: endArch }], brickTile)), brick);
    col([x0, -0.02, GD.z0], [x1, H, ez0], `end_${tag}`);
    col([x0, -0.02, ez1], [x1, H, GD.z1], `end_${tag}`);
    col([x0, endCrown - 0.25, ez0], [x1, H, ez1], `end_${tag}_over`);
  }
  {
    // The east shutter, its box and the infill over it.
    const sx = GD.x1 + 0.2;
    tbox([sx - 0.02, 0, ez0], [sx + 0.02, END_ARCH.spring - 0.1, ez1], shutterMats[2] as THREE.MeshStandardMaterial, 'shutter_east', 'metal');
    pbox('enamel', 0x4a4c50, [sx - 0.08, END_ARCH.spring - 0.1, ez0], [sx + 0.06, END_ARCH.spring + 0.05, ez1]);
    const seg = new THREE.Shape();
    endArch.filter((p) => p[1] >= END_ARCH.spring - 1e-6).forEach(([px, py], k) => (k === 0 ? seg.moveTo(px, py) : seg.lineTo(px, py)));
    seg.closePath();
    const g = new THREE.ShapeGeometry(seg, 1);
    g.rotateY(-HALF_PI);
    g.translate(sx - 0.03, 0, END_ARCH.z);
    pb.add('enamel', 0x34363a, g);
    pbox('metal', 0x6a6c70, [sx - 0.035, 0, ez0], [sx + 0.035, 0.05, ez1]);
  }
  // Past the west arch: the street toward the arcade's east exit (an emissive card of its lights, a stop for the rat).
  const streetMat = new THREE.MeshBasicMaterial({ vertexColors: true });
  matsOwn.push(streetMat);
  {
    const g = new THREE.PlaneGeometry(END_ARCH.w + 1.6, 3.4);
    g.rotateY(HALF_PI);
    const cols = new Float32Array(4 * 3);
    const top = new THREE.Color(0x141a2a);
    const bot = new THREE.Color(0x5a3428);
    for (let i = 0; i < 4; i++) {
      const c = i < 2 ? top : bot;
      cols.set([c.r, c.g, c.b], i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    g.translate(-2.4, 1.7, END_ARCH.z);
    const m = mesh(g, streetMat, [0, 0, 0], { dynamic: true });
    m.name = 'gd_street';
    m.userData['reflectCard'] = false;
    col([-1.2, 0, ez0], [-1.0, 2.0, ez1], 'west_stop');
    // The passage's floor out there reads a little wet (a darker strip).
    pbox('oily', 0x3a3a3c, [-2.4, 0.001, ez0 + 0.2], [-0.6, 0.004, ez1 - 0.2]);
  }

  await ctx.slice?.();

  // ---- The steel deck: two track decks with a gap between them (sleepers over it, the night above), the plate girders,
  // the cross girders.
  const GAP = { z0: 2.85, z1: 3.15 };
  tbox([-GD.endT, H, -GD.wallT], [GD.x1 + GD.endT, H + GD.slab, GAP.z0], deckMat, 'deck_s', 'metal');
  tbox([-GD.endT, H, GAP.z1], [GD.x1 + GD.endT, H + GD.slab, GD.z1 + GD.wallT], deckMat, 'deck_n', 'metal');
  for (let x = -0.4; x < GD.x1 + 0.4; x += 0.5) pbox('wood', 0x3a2a20, [x, H + 0.1, GAP.z0 - 0.05], [x + 0.2, H + 0.22, GAP.z1 + 0.05]);
  const skyMat = new THREE.MeshBasicMaterial({ color: 0x06080e });
  matsOwn.push(skyMat);
  {
    const g = new THREE.PlaneGeometry(GD.x1 + 2, GAP.z1 - GAP.z0 + 0.4);
    g.rotateX(HALF_PI);
    g.translate(GD.x1 / 2, H + 0.5, (GAP.z0 + GAP.z1) / 2);
    const m = mesh(g, skyMat, [0, 0, 0], { dynamic: true });
    m.name = 'gd_sky_gap';
    m.userData['reflectCard'] = false;
  }
  for (const G of [GIRDER_N, GIRDER_S]) {
    const f0 = G.z - G.flange / 2;
    const f1 = G.z + G.flange / 2;
    col([-GD.endT, G.y0, f0], [GD.x1 + GD.endT, G.y1, f1], 'plate_girder', 'metal');
    tbox([-GD.endT, G.y0, f0], [GD.x1 + GD.endT, G.y0 + 0.03, f1], steel, 'plate_girder_flange', null);
    tbox([-GD.endT, G.y0 + 0.03, G.z - 0.012], [GD.x1 + GD.endT, G.y1 - 0.03, G.z + 0.012], steel, 'plate_girder_web', null);
    tbox([-GD.endT, G.y1 - 0.03, f0], [GD.x1 + GD.endT, G.y1, f1], steel, 'plate_girder_top', null);
    // Stiffeners every 0.6 m both sides of the web, rivet heads along the bottom flange.
    for (let x = 0.3; x < GD.x1; x += 0.6) {
      for (const s of [-1, 1]) pbox('steel', 0x7a7c80, [x - 0.008, G.y0 + 0.03, Math.min(G.z + s * 0.012, G.z + s * G.flange * 0.45)], [x + 0.008, G.y1 - 0.03, Math.max(G.z + s * 0.012, G.z + s * G.flange * 0.45)]);
      for (const s of [-1, 1]) pb.sphere('steel', 0x6a6c70, 0.009, { at: [x + 0.3, G.y0 - 0.002, G.z + s * 0.1] }, 6);
    }
  }
  for (const x of CROSS_X) {
    tbox([x - 0.09, H - 0.3, GIRDER_S.z + GIRDER_S.flange / 2], [x + 0.09, H, GIRDER_N.z - GIRDER_N.flange / 2], steel, `cross_girder_${x}`, 'metal');
  }

  // ---- The track pillars: steel box columns on base plates, rust at the feet, rivet strips up the corners.
  for (const p of PILLARS) {
    const h = PILLAR.half;
    tbox([p.x - h, 0, PILLAR.z - h], [p.x + h, PILLAR.top, PILLAR.z + h], steel, `pillar_${p.id}`, 'metal');
    pbox('steel', 0x5a5c60, [p.x - h - 0.06, 0, PILLAR.z - h - 0.06], [p.x + h + 0.06, 0.025, PILLAR.z + h + 0.06]);
    for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) pb.cyl('steel', 0x4a4c50, 0.014, 0.014, 0.03, { at: [p.x + dx * (h + 0.035), 0.035, PILLAR.z + dz * (h + 0.035)] }, 6);
    pbox('rust', 0x7a4a30, [p.x - h - 0.003, 0.025, PILLAR.z - h - 0.003], [p.x + h + 0.003, 0.22, PILLAR.z + h + 0.003]);
    // A cap plate under the girder.
    pbox('steel', 0x6a6c70, [p.x - h - 0.05, PILLAR.top - 0.03, PILLAR.z - h - 0.05], [p.x + h + 0.05, PILLAR.top, PILLAR.z + h + 0.05]);
  }

  // ---- Route B: the conduit up P1's west face, the bracket seats on P1 and P2, the steel girder between them.
  {
    const C = CONDUIT;
    colliders.push({ shape: 'cylinder', pos: [C.x, PILLAR.top / 2, C.z], halfHeight: PILLAR.top / 2, radius: C.r, tag: 'pillar_conduit', surface: 'metal' });
    pb.cyl('steel', 0x8a8e94, C.r, C.r, PILLAR.top, { at: [C.x, PILLAR.top / 2, C.z] }, 12);
    // Saddle straps to the pillar every 0.7 m (on its pillar side), a junction box under the girder, the cable's entry at the foot.
    for (let y = 0.5; y < PILLAR.top - 0.3; y += 0.7) pbox('steel', 0x6a6e74, [C.x - 0.004, y, C.z - C.r - 0.006], [C.x + C.r + 0.004, y + 0.02, C.z + C.r + 0.006]);
    pbox('enamel', 0x5a5e64, [C.x - 0.05, 3.0, C.z - 0.08], [C.x + 0.03, 3.25, C.z + 0.08]);
    pbox('enamel', 0x5a5e64, [C.x - 0.05, 0, C.z - 0.06], [C.x + 0.03, 0.12, C.z + 0.06]);
    // A yellow and black warning band on the pillar at eye height (no text).
    pbox('paint', 0xd8b020, [P1x() - PILLAR.half - 0.003, 1.45, PILLAR.z - PILLAR.half - 0.003], [P1x() + PILLAR.half + 0.003, 1.55, PILLAR.z + PILLAR.half + 0.003]);
  }
  for (const [S, tag, px] of [[SEAT_P1, 'seat_p1', PILLARS[0].x], [DECK_A, 'deck_a', PILLARS[1].x]] as const) {
    col([S.x0, S.top - S.t, S.z0], [S.x1, S.top, S.z1], tag, 'metal');
    pbox('steel', 0x8a8c90, [S.x0, S.top - S.t, S.z0], [S.x1, S.top, S.z1]);
    // A raised edge along the front, the bolts.
    pbox('steel', 0x6a6c70, [S.x0, S.top - S.t - 0.06, S.z0], [S.x1, S.top - S.t, S.z0 + 0.02]);
    for (const x of [S.x0 + 0.08, S.x1 - 0.08]) pb.sphere('steel', 0x5a5c60, 0.008, { at: [x, S.top + 0.002, S.z0 + 0.06] }, 6);
    // Two knee braces from the pillar's face down to it (no collider: under the seat, out of every path).
    for (const dx of [-0.08, 0.08]) pcyl('steel', 0x6a6c70, [px + dx, S.top - 0.65, PILLAR.z - PILLAR.half], [px + dx, S.top - S.t, (S.z0 + S.z1) / 2 - 0.05], 0.018, 6);
  }
  {
    const G = GIRDER;
    // A light I-beam: the 6 cm top flange (the balance line), the web, the bottom flange; one collider box, bolts at the seats.
    col([G.x0, G.top - G.web, G.z - G.r], [G.x1, G.top, G.z + G.r], 'steel_girder', 'metal');
    tbox([G.x0, G.top - 0.022, G.z - G.r], [G.x1, G.top, G.z + G.r], steel, 'steel_girder_top', null);
    tbox([G.x0, G.top - G.web + 0.02, G.z - 0.006], [G.x1, G.top - 0.022, G.z + 0.006], steel, 'steel_girder_web', null);
    tbox([G.x0, G.top - G.web, G.z - G.flange / 2], [G.x1, G.top - G.web + 0.02, G.z + G.flange / 2], steel, 'steel_girder_bottom', null);
    for (let x = G.x0 + 0.4; x < G.x1; x += 0.5) for (const s of [-1, 1]) pb.sphere('steel', 0x5a5c60, 0.007, { at: [x, G.top - G.web / 2, G.z + s * 0.008] }, 6);
  }

  // ---- The lantern cord's lantern: a red lantern under a strap bracket off the north girder (the cord hangs from its ring).
  const lanterns: Array<{ x: number; y: number; z: number; s: number }> = [];
  {
    const [px, py, pz] = CORD.pivot;
    pbox('steel', 0x4a4c50, [px - 0.015, GIRDER_N.y0 - 0.012, pz - 0.02], [px + 0.015, GIRDER_N.y0, GIRDER_N.z - GIRDER_N.flange / 2 + 0.05]);
    lanterns.push({ x: px, y: py + 0.006, z: pz, s: 0.8 });
    pb.cyl('metal', 0x1a1a1a, 0.003, 0.003, GIRDER_N.y0 - (py + 0.006 + 0.3 * 0.8), { at: [px, (GIRDER_N.y0 + py + 0.006 + 0.3 * 0.8) / 2, pz] }, 4);
    pb.torus('metal', 0x2a2a2a, 0.012, 0.003, { at: [px, py + 0.002, pz], rot: [HALF_PI, 0, 0] });
  }

  await ctx.slice?.();

  // ---- The yakitori stall in arch A2: the counter, the grill on its stand in front, the charcoal box, the back shelves.
  {
    const C = YAKI_COUNTER;
    col([C.x0, 0, C.z0], [C.x1, C.top, C.z1], 'yakitori_counter', 'wood');
    tbox([C.x0, 0, C.z0 + 0.03], [C.x1, C.top - 0.04, C.z1], counterMat, 'yakitori_counter_body', null);
    pbox('wood', 0xb89870, [C.x0 - 0.02, C.top - 0.04, C.z0 - 0.02], [C.x1 + 0.02, C.top, C.z1 + 0.02]);
    pbox('paint', 0x2a1a14, [C.x0, 0, C.z0], [C.x1, 0.1, C.z0 + 0.03]);
    // The grill: a long steel trough on four legs, the coals glowing in it, a bar grate, skewers lying across.
    const G = GRILL;
    col([G.x0, G.legs - 0.02, G.z0], [G.x1, G.top, G.z1], 'grill', 'metal');
    pbox('steel', 0x3a3a3c, [G.x0, G.legs, G.z0], [G.x1, G.top - 0.02, G.z1]);
    pbox('steel', 0x2a2a2c, [G.x0 - 0.01, G.top - 0.02, G.z0 - 0.01], [G.x1 + 0.01, G.top, G.z0 + 0.012]);
    pbox('steel', 0x2a2a2c, [G.x0 - 0.01, G.top - 0.02, G.z1 - 0.012], [G.x1 + 0.01, G.top, G.z1 + 0.01]);
    for (const [x, z] of [[G.x0 + 0.03, G.z0 + 0.03], [G.x1 - 0.03, G.z0 + 0.03], [G.x0 + 0.03, G.z1 - 0.03], [G.x1 - 0.03, G.z1 - 0.03]] as const) pcyl('steel', 0x2a2a2c, [x, 0, z], [x, G.legs, z], 0.012, 6);
    pbox('glow', 0xff5a1a, [G.x0 + 0.02, G.top - 0.05, G.z0 + 0.02], [G.x1 - 0.02, G.top - 0.035, G.z1 - 0.02]);
    for (let x = G.x0 + 0.04; x < G.x1 - 0.02; x += 0.04) pcyl('metal', 0x5a5a5c, [x, G.top - 0.004, G.z0 + 0.01], [x, G.top - 0.004, G.z1 - 0.01], 0.0022, 5);
    for (let i = 0; i < 9; i++) {
      const x = G.x0 + 0.12 + i * 0.12;
      pcyl('wood', 0xc8b083, [x, G.top + 0.006, G.z0 - 0.05], [x + 0.01, G.top + 0.006, G.z1 + 0.03], 0.0018, 5);
      for (let k = 0; k < 4; k++) pb.box('wood', 0x7a4126, [0.018, 0.014, 0.018], { at: [x + k * 0.0025, G.top + 0.013, G.z0 + 0.04 + k * 0.045], rot: [0, k * 0.5, 0] });
    }
    // The charcoal box: a dented tin box of glowing charcoal on the floor by P1.
    const B = CHARCOAL_BOX;
    col([B.x0, 0, B.z0], [B.x1, B.h, B.z1], 'charcoal_box', 'metal');
    pbox('rust', 0x8a6a50, [B.x0, 0, B.z0], [B.x1, B.h, B.z0 + 0.012]);
    pbox('rust', 0x8a6a50, [B.x0, 0, B.z1 - 0.012], [B.x1, B.h, B.z1]);
    pbox('rust', 0x8a6a50, [B.x0, 0, B.z0], [B.x0 + 0.012, B.h, B.z1]);
    pbox('rust', 0x8a6a50, [B.x1 - 0.012, 0, B.z0], [B.x1, B.h, B.z1]);
    pbox('glow', 0xff6a2a, [B.x0 + 0.012, B.h - 0.06, B.z0 + 0.012], [B.x1 - 0.012, B.h - 0.03, B.z1 - 0.012]);
    for (let i = 0; i < 10; i++) pb.box('soot', 0x1a1612, [0.04, 0.025, 0.03], { at: [B.x0 + 0.05 + (i % 5) * 0.08, B.h - 0.02, B.z0 + 0.08 + Math.floor(i / 5) * 0.13], rot: [i * 0.7, i * 1.3, 0] });
    // Inside the arch: the back shelf with sake bottles and jars, a small fridge, a menu board.
    const ax = archX(1);
    pbox('wood', 0x6a5040, [ax - 1.6, 0, GD.z1 + 1.0], [ax + 1.6, 0.9, GD.z1 + 1.38]);
    for (const y of [1.3, 1.7]) pbox('wood', 0x5a4434, [ax - 1.5, y, GD.z1 + 1.1], [ax + 1.5, y + 0.025, GD.z1 + 1.38]);
    for (let i = 0; i < 12; i++) {
      const x = ax - 1.35 + i * 0.24;
      for (const y of [1.325, 1.725]) pb.cyl('glass', (i * 37 + (y > 1.5 ? 11 : 0)) % 3 === 0 ? 0x2a4a2a : 0x4a2a12, 0.035, 0.035, 0.24, { at: [x, y + 0.12, GD.z1 + 1.24] }, 8);
    }
    pbox('steel', 0x9a9ea4, [ax + 0.5, 0, GD.z1 + 0.4], [ax + 1.2, 1.1, GD.z1 + 0.95]);
    pbox('glow', 0x5a6a70, [ax + 0.55, 0.62, GD.z1 + 0.396], [ax + 1.15, 1.02, GD.z1 + 0.4]);
  }

  // ---- The lantern post and the beer crate stair (route A).
  {
    const L = LANTERN_POST;
    col([L.x - L.half, 0, L.z - L.half], [L.x + L.half, L.h, L.z + L.half], 'lantern_post', 'wood');
    pbox('wood', 0x5a3e2a, [L.x - L.half, 0, L.z - L.half], [L.x + L.half, L.h, L.z + L.half]);
    // A cross arm out over the lane (south) at the top with a lantern hanging at its end (clear of the girder and the stair).
    pbox('wood', 0x5a3e2a, [L.x - 0.02, L.h - 0.06, L.z - 0.34], [L.x + 0.02, L.h - 0.02, L.z + 0.04]);
    lanterns.push({ x: L.x, y: L.h - 0.4, z: L.z - 0.3, s: 1.0 });
    pb.cyl('metal', 0x1a1a1a, 0.003, 0.003, 0.06, { at: [L.x, L.h - 0.09, L.z - 0.3] }, 4);
    // The wire's tie round the post.
    pb.torus('cloth', 0x6a3a28, L.half + 0.006, 0.006, { at: [L.x, WIRE_Y0, L.z], rot: [HALF_PI, 0, 0] });
  }
  for (let k = 0; k < STAIR.cols; k++) {
    const c = stairCol(k);
    col([STAIR.x0, 0, c.z0], [STAIR.x1, c.top, c.z1], `crates_${k}`, 'cardboard');
    for (let j = 0; j <= k; j++)
      for (let i = 0; i < 2; i++) {
        const x0 = STAIR.x0 + i * CRATE.w;
        const y0 = j * CRATE.h;
        // A slight offset per crate so the stack is not a perfect block.
        const o = (((k * 7 + j * 3 + i * 5) % 5) - 2) * 0.004;
        tbox([x0 + 0.004 + o, y0, c.z0 + 0.004], [x0 + CRATE.w - 0.004 + o, y0 + CRATE.h - 0.004, c.z1 - 0.004], crateMat, 'crate', null);
      }
    // The flattened carton on each column's top (the customers' seat pad).
    pb.box('cardboard', 0xd8c8a8, [STAIR.x1 - STAIR.x0 - 0.04, CRATE.pad, CRATE.d - 0.05], { at: [(STAIR.x0 + STAIR.x1) / 2 + ((k % 2) - 0.5) * 0.02, c.top - CRATE.pad / 2, (c.z0 + c.z1) / 2], rot: [0, (k - 2) * 0.04, 0] });
  }

  // ---- The lantern wire (a rope, cloth): drawn as tube segments with its collider, red lanterns hanging under it.
  {
    const pts = GADOSHITA_BALANCE[0]?.points ?? [];
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1] as V3;
      const b = pts[i] as V3;
      pcyl('cloth', 0x8a4a30, a, b, WIRE.r, 6);
      cylCol(a, b, WIRE.r, 'lantern_wire', 'cloth');
    }
    for (const x of [9.95, 10.65, 11.3]) {
      const u = (x - WIRE.xFlat) / (WIRE.x1 - WIRE.xFlat);
      const y = WIRE_Y0 + (WIRE_Y1 - WIRE_Y0) * u;
      lanterns.push({ x, y: y - WIRE.r - 0.4 - 0.24, z: WIRE.z, s: 0.8 });
      pb.cyl('metal', 0x1a1a1a, 0.0025, 0.0025, 0.4, { at: [x, y - WIRE.r - 0.2, WIRE.z] }, 4);
    }
  }

  // ---- The izakaya: the counter, the noren rod on its posts, the noren, the stools, the kitchen in arches A3 and A4.
  {
    const C = COUNTER;
    col([C.x0, 0, C.z0], [C.x1, C.top, C.z1], 'izakaya_counter', 'wood');
    tbox([C.x0, 0, C.z0 + 0.03], [C.x1, C.top - 0.045, C.z1], counterMat, 'izakaya_counter_body', null);
    tbox([C.x0 - 0.02, C.top - 0.045, C.z0 - 0.025], [C.x1 + 0.02, C.top, C.z1 + 0.01], counterMat, 'izakaya_counter_top', null);
    // The front: vertical planks with dark gaps, a kick board.
    for (let x = C.x0 + 0.15; x < C.x1; x += 0.3) pbox('wood', 0x3a2618, [x - 0.006, 0.1, C.z0 + 0.026], [x + 0.006, C.top - 0.05, C.z0 + 0.03]);
    pbox('paint', 0x1e1410, [C.x0, 0, C.z0], [C.x1, 0.1, C.z0 + 0.03]);
    // The rod's posts and their arms; the rod (bamboo) with its collider.
    for (const px of ROD.posts) {
      col([px - 0.03, 0, ROD.postZ - 0.03], [px + 0.03, ROD.y - ROD.r - 0.002, ROD.postZ + 0.03], 'noren_post', 'wood');
      pbox('wood', 0x4a3020, [px - 0.03, 0, ROD.postZ - 0.03], [px + 0.03, ROD.y - ROD.r - 0.002, ROD.postZ + 0.03]);
      pbox('wood', 0x4a3020, [px - 0.025, ROD.y - ROD.r - 0.04, ROD.postZ], [px + 0.025, ROD.y - ROD.r - 0.002, ROD.z + 0.02]);
    }
    pcyl('bamboo', 0xc8b080, [ROD.x0, ROD.y, ROD.z], [ROD.x1, ROD.y, ROD.z], ROD.r, 10);
    cylCol([ROD.x0, ROD.y, ROD.z], [ROD.x1, ROD.y, ROD.z], ROD.r, 'noren_rod', 'wood');
    for (let i = 0; i < 9; i++) pb.torus('bamboo', 0xa89060, ROD.r + 0.001, 0.0025, { at: [ROD.x0 + 0.2 + i * 0.42, ROD.y, ROD.z], rot: [0, HALF_PI, 0] }, 5, 12);
    // The noren: four indigo panels hanging from the rod with a white band at the hem (cloth, no collider).
    for (let i = 0; i < 4; i++) {
      const x0 = 12.08 + i * 0.74;
      tbox([x0, ROD.y - ROD.r - ROD.noren, ROD.z - 0.004], [x0 + 0.7, ROD.y - ROD.r - 0.004, ROD.z + 0.004], norenMat, 'noren', null);
      tbox([x0, ROD.y - ROD.r - ROD.noren + 0.03, ROD.z - 0.005], [x0 + 0.7, ROD.y - ROD.r - ROD.noren + 0.06, ROD.z + 0.005], norenHem, 'noren_hem', null);
      for (let k = 0; k < 3; k++) pb.torus('cloth', 0x1c2440, ROD.r + 0.004, 0.004, { at: [x0 + 0.08 + k * 0.27, ROD.y, ROD.z], rot: [0, HALF_PI, 0] }, 4, 10);
    }
    // The kitchen: a back counter in each arch, shelves of bottles, a hot plate with a pot, a fridge.
    for (const ai of [2, 3]) {
      const ax = archX(ai);
      pbox('steel', 0xa0a4a8, [ax - 1.6, 0, GD.z1 + 0.9], [ax + 1.6, 0.9, GD.z1 + 1.38]);
      for (const y of [1.35, 1.75]) pbox('wood', 0x5a4434, [ax - 1.5, y, GD.z1 + 1.12], [ax + 1.5, y + 0.025, GD.z1 + 1.38]);
      for (let i = 0; i < 11; i++) {
        const x = ax - 1.3 + i * 0.26;
        for (const y of [1.375, 1.775]) pb.cyl('glass', (i * 13 + ai * 5 + (y > 1.5 ? 3 : 0)) % 4 === 0 ? 0xd8d0c0 : 0x3a2a12, 0.04, 0.04, 0.28, { at: [x, y + 0.14, GD.z1 + 1.25] }, 8);
      }
      pb.cyl('steel', 0xb8bcc0, 0.16, 0.15, 0.2, { at: [ax - 0.6, 1.0, GD.z1 + 1.15] }, 14);
    }
    // A steel drinks fridge with a glass door (lit inside), its handle and its vent.
    {
      const fx0 = GD.x1 - 7.6;
      const fx1 = GD.x1 - 6.9;
      const fz0 = GD.z1 + 0.4;
      pbox('steel', 0x9a9ea4, [fx0, 0, fz0], [fx1, 1.6, GD.z1 + 0.95]);
      pbox('glow', 0x6a7a80, [fx0 + 0.06, 0.25, fz0 - 0.004], [fx1 - 0.06, 1.5, fz0 + 0.002]);
      for (const y of [0.55, 0.85, 1.15]) pbox('metal', 0x5a5e64, [fx0 + 0.07, y, fz0 - 0.008], [fx1 - 0.07, y + 0.012, fz0 - 0.002]);
      for (let i = 0; i < 5; i++) for (const y of [0.56, 0.86, 1.16]) pb.cyl('glass', i % 2 ? 0x3a5a2a : 0x6a3a1a, 0.028, 0.028, 0.2, { at: [fx0 + 0.15 + i * 0.1, y + 0.11, fz0 + 0.12] }, 8);
      pbox('metal', 0x3a3a3c, [fx1 - 0.1, 0.7, fz0 - 0.03], [fx1 - 0.08, 1.2, fz0 - 0.005]);
      pbox('paint', 0x2a2a2c, [fx0 + 0.05, 0.03, fz0 - 0.004], [fx1 - 0.05, 0.2, fz0]);
    }
    // A stool under every customer, a beer crate as an extra seat.
    // (The stools are batch props, placed below.)
  }

  // ---- The drunk bench against the south wall (two salarymen sit on it), beer crates as its tables.
  {
    const B = BENCH;
    col([B.x0, B.seat - 0.05, B.z0], [B.x1, B.seat, B.z1], 'bench_seat', 'wood');
    pbox('wood', 0x7a5a3a, [B.x0, B.seat - 0.05, B.z0], [B.x1, B.seat, B.z1]);
    for (const x of [B.x0 + 0.08, B.x1 - 0.08]) {
      col([x - 0.03, 0, B.z0 + 0.04], [x + 0.03, B.seat - 0.05, B.z1 - 0.04], 'bench_leg', 'wood');
      pbox('wood', 0x5a3e2a, [x - 0.03, 0, B.z0 + 0.04], [x + 0.03, B.seat - 0.05, B.z1 - 0.04]);
    }
  }

  // ---- Lanterns (one instanced draw): the cord's, the post's, under the wire, the yakitori pair, the izakaya pair.
  for (const x of [5.7, 7.5]) lanterns.push({ x, y: 3.12, z: GIRDER_N.z - GIRDER_N.flange / 2 + 0.04, s: 0.9 });
  for (const x of [12.2, 15.3]) lanterns.push({ x, y: 3.1, z: GIRDER_N.z - GIRDER_N.flange / 2 + 0.04, s: 1.0 });
  {
    const prof: THREE.Vector2[] = [];
    const LH = 0.3;
    for (let k = 0; k <= 10; k++) prof.push(new THREE.Vector2(0.035 + 0.085 * Math.sin((Math.PI * k) / 10), (k / 10) * LH));
    const body = new THREE.LatheGeometry(prof, 14);
    const cap = new THREE.CylinderGeometry(0.045, 0.045, 0.025, 12);
    geosOwn.push(body, cap);
    const bodies = new THREE.InstancedMesh(body, lanternMat, lanterns.length);
    const caps = new THREE.InstancedMesh(cap, propKit.material('paint'), lanterns.length * 2);
    const m4 = new THREE.Matrix4();
    const s4 = new THREE.Matrix4();
    lanterns.forEach((l, i) => {
      s4.makeScale(l.s, l.s, l.s);
      bodies.setMatrixAt(i, m4.makeTranslation(l.x, l.y, l.z).multiply(s4));
      caps.setMatrixAt(i * 2, m4.makeTranslation(l.x, l.y + 0.005 * l.s, l.z).multiply(s4));
      caps.setMatrixAt(i * 2 + 1, m4.makeTranslation(l.x, l.y + (LH - 0.005) * l.s, l.z).multiply(s4));
      // Their hangers from the girder (the yakitori and izakaya pairs).
      if (l.y > 2.9 && Math.abs(l.z - CORD.pivot[2]) > 0.01) pb.cyl('metal', 0x1a1a1a, 0.0025, 0.0025, GIRDER_N.y0 - (l.y + LH * l.s), { at: [l.x, (GIRDER_N.y0 + l.y + LH * l.s) / 2, l.z] }, 4);
    });
    bodies.name = 'gd_lanterns';
    caps.name = 'gd_lantern_caps';
    bodies.castShadow = false;
    bodies.userData['reflectCard'] = false;
    root.add(bodies, caps);
  }

  await ctx.slice?.();

  // ---- The shakeable bottles (P3-008): loose empties near the track pillars a passing train may knock over.
  const props: PropSpec[] = [];
  const bottleMat = kit.surface({ color: 0x4a2a12, roughness: 0.15, metalness: 0.05, wet: false });
  {
    const prof: THREE.Vector2[] = [
      new THREE.Vector2(0.0, 0),
      new THREE.Vector2(0.031, 0),
      new THREE.Vector2(0.033, 0.01),
      new THREE.Vector2(0.033, 0.13),
      new THREE.Vector2(0.026, 0.16),
      new THREE.Vector2(0.012, 0.19),
      new THREE.Vector2(0.012, 0.22),
      new THREE.Vector2(0.0, 0.22),
    ];
    const geo = new THREE.LatheGeometry(prof, 12);
    geo.translate(0, -0.11, 0);
    geosOwn.push(geo);
    const spots: Array<{ id: string; pos: V3 }> = [
      { id: 'shake_bottle_counter_a', pos: [13.32, COUNTER.top + 0.111, 4.75] },
      { id: 'shake_bottle_counter_b', pos: [13.48, COUNTER.top + 0.111, 4.73] },
      { id: 'shake_bottle_yakitori', pos: [5.55, YAKI_COUNTER.top + 0.111, 5.2] },
      { id: 'shake_bottle_p4', pos: [18.15, 0.111, 5.1] },
    ];
    for (const s of spots) {
      const m = new THREE.Mesh(geo, bottleMat);
      m.castShadow = true;
      props.push({ id: s.id, shape: 'cylinder', half: [0.033, 0.11, 0.033], pos: s.pos, mass: 0.35, mesh: m, shakeable: true });
    }
  }

  // ---- Loose props: stools, crates as seats, bins and bags in the east end, the small things everywhere.
  const place: Placement[] = [];
  for (const [i, x] of STOOLS_X.entries()) place.push({ id: 'stool_round', pos: [x, 0, STOOLS_Z + ((i * 3) % 4) * 0.01], yaw: i * 1.1 });
  for (const [x, z, yaw] of [[4.9, 0.4, 0.1], [7.9, 0.5, -0.2], [8.2, 1.0, 0.6], [2.2, 5.5, 0.3], [19.4, 0.4, 0.2], [16.6, 4.3, 1.2]] as const) place.push({ id: 'crate_beer', pos: [x, 0, z], yaw });
  for (const [x, z, yaw] of [[21.0, 5.55, 0.4], [21.5, 5.6, 1.6], [20.6, 0.4, 0.8]] as const) place.push({ id: 'trash_bag', pos: [x, 0, z], yaw });
  place.push({ id: 'trash_bin', pos: [3.2, 0, 0.35], yaw: 0.2 });
  place.push({ id: 'bucket', pos: [10.6, 0, 5.6], yaw: 0.4 });
  place.push({ id: 'crate_wood', pos: [17.0, 0, 5.75], yaw: 0.1 });
  const smalls: Placement[] = [];
  const sm = (id: string, x: number, y: number, z: number, yaw: number, tint?: number): void => {
    smalls.push({ id, pos: [x, y, z], yaw, ...(tint !== undefined ? { tint } : {}) });
  };
  // By the west arch and along the lane.
  for (const [x, z] of [[1.1, 2.6], [1.6, 3.9], [2.8, 2.2], [3.9, 4.6], [5.0, 3.6], [6.2, 2.9], [8.8, 2.4], [10.1, 3.4], [11.2, 4.1], [12.9, 3.9], [14.6, 4.0], [16.9, 3.2], [19.8, 2.6], [22.6, 3.4]] as const) sm('cigarette_butt', x, 0, z, x * 2.3);
  for (const [x, z, t] of [[1.9, 3.3, 0xc8281f], [4.4, 4.9, 0xd8c040], [6.8, 4.3, 0xc8281f], [9.4, 3.0, 0xe8e0d0], [13.5, 4.1, 0xd8c040], [15.9, 3.6, 0xc8281f], [6.3, 1.0, 0xe8e0d0]] as const) sm('bottle_cap', x, 0, z, x, t);
  for (const [x, z] of [[2.4, 3.6], [7.4, 3.9], [11.9, 3.7], [6.0, 1.2], [17.8, 2.4]] as const) sm('paper_scrap', x, 0, z, z * 1.7);
  for (const [x, z] of [[3.3, 2.9], [10.8, 2.9], [14.1, 3.5], [7.1, 1.3]] as const) sm('coin', x, 0, z, x * 1.3);
  sm('can_crushed', 5.2, 0, 1.4, 0.7);
  sm('can_drink', 7.6, 0, 0.75, 1.2);
  sm('pull_tab', 6.7, 0, 1.15, 0.4);
  sm('matchbox', 4.6, 0, 3.0, 0.9);
  sm('lighter', 12.6, 0, 3.8, 0.2, 0xc02a2a);
  sm('rubber_band', 9.9, 0, 2.6, 0.5);
  sm('chopsticks', 13.9, 0, 4.0, 2.2);
  sm('chopsticks', 6.9, 0, 4.4, 0.3);
  sm('bottle_beer', 4.95, 0.25, 0.35, 0.3);
  sm('bottle_beer', 7.95, 0.25, 0.48, 0.9);
  // On the counters (the izakaya's front strip only: route B walks the middle, route A drops onto the east end).
  sm('bottle_beer', 12.5, COUNTER.top, 4.76, 0.2);
  sm('chopsticks', 12.9, COUNTER.top, 4.78, 1.4);
  sm('bowl_ramen', 14.2, COUNTER.top, 4.82, 0.3);
  sm('chopsticks', 14.35, COUNTER.top, 4.74, 1.9);
  sm('cigarette_box', 14.7, COUNTER.top, 4.76, 0.5);
  sm('lighter', 14.82, COUNTER.top, 4.78, 1.1, 0x2a6ac0);
  sm('bottle_beer', 6.0, YAKI_COUNTER.top, 5.25, 0.5);
  sm('bowl_ramen', 6.6, YAKI_COUNTER.top, 5.3, 1.0);
  sm('chopsticks', 7.2, YAKI_COUNTER.top, 5.2, 0.4);
  // Under and round the grill and the stair: dropped skewers, ash, a cap on a crate.
  sm('chopsticks', 6.7, 0, 4.5, 1.7);
  sm('bottle_cap', 8.5, stairCol(1).top, 3.55, 0.6, 0xd8c040);
  sm('cigarette_butt', 8.3, stairCol(2).top, 3.95, 1.1);
  const batch = new PropBatch(propKit, { origin: [-3, -2], cell: 30 });
  batch.placeAll([...place, ...smalls]);
  const batched = batch.build();
  root.add(batched.group);
  disposers.push(() => batched.dispose());
  colliders.push(...batched.colliders);

  // ---- Signs (DOM only; every text from the word list).
  const signs: SignBuild[] = [];
  if (hasDom) {
    await ensureSignageFonts();
    for (const s of GADOSHITA_SIGNS) {
      const b = buildSign(s.spec, kit);
      b.group.position.set(...s.pos);
      b.group.rotation.y = s.yaw;
      root.add(b.group);
      signs.push(b);
      if (b.practical) practicals.push(b.practical);
    }
  }

  // ---- Lights.
  const point = (pos: V3, l: { color: number; cd: number; dist: number }, name: string): THREE.PointLight => {
    const p = new THREE.PointLight(l.color, l.cd, l.dist, 1.5);
    p.position.set(...pos);
    p.castShadow = false;
    p.name = name;
    root.add(p);
    practicals.push({ light: p, lightBase: l.cd, minOn: 1 });
    return p;
  };
  point([-1.4, 2.8, END_ARCH.z], LIGHTS.street, 'gd_street_lamp');
  point([6.6, 1.88, 5.66], LIGHTS.yakitori, 'gd_yakitori_bulb');
  point([7.0, 1.15, 4.5], LIGHTS.grill, 'gd_grill_glow');
  point([10.1, 1.2, 4.5], LIGHTS.lanterns, 'gd_lantern_glow');
  point([12.9, 2.45, 6.25], LIGHTS.izakayaW, 'gd_izakaya_w');
  point([15.6, 2.45, 6.25], LIGHTS.izakayaE, 'gd_izakaya_e');
  // Bare bulbs hanging from the south girder over the lane's south side (the bench, the west end, the east end).
  const bulbs: Array<[number, { color: number; cd: number; dist: number }, string, number]> = [
    [6.5, LIGHTS.bench, 'gd_bench_lamp', 0xffc078],
    [1.9, LIGHTS.west, 'gd_west_lamp', 0xffc078],
    [20.6, LIGHTS.east, 'gd_east_lamp', 0xd8e0f0],
  ];
  for (const [x, l, name] of bulbs) point([x, 2.62, 0.75], l, name);
  point([GD.x1 - 0.3, 3.15, END_ARCH.z], LIGHTS.shutter, 'gd_shutter_lamp');
  // The bulbs those lights hang from (small glowing parts) and the bench lamp's cage.
  pb.sphere('glow', 0xb89a70, 0.03, { at: [6.6, 1.92, 5.66] }, 10);
  pb.sphere('glow', 0xb8c0d0, 0.035, { at: [GD.x1 - 0.08, 3.15, END_ARCH.z] }, 10);
  pbox('metal', 0x3a3a3a, [GD.x1 - 0.12, 3.2, END_ARCH.z - 0.08], [GD.x1, 3.23, END_ARCH.z + 0.08]);
  pb.cyl('metal', 0x1a1a1a, 0.003, 0.003, GIRDER_N.y0 - 1.95, { at: [6.6, (GIRDER_N.y0 + 1.95) / 2, 5.66] }, 4);
  for (const [x, , , c] of bulbs) {
    pb.sphere('glow', c, 0.03, { at: [x, 2.66, 0.75] }, 10);
    // An enamel shade over the bulb and its flex up to the deck.
    pb.cyl('enamel', 0x2e3a32, 0.03, 0.11, 0.07, { at: [x, 2.72, 0.75] }, 14, true);
    pb.cyl('metal', 0x1a1a1a, 0.003, 0.003, H - 2.755, { at: [x, (H + 2.755) / 2, 0.75] }, 4);
  }

  await ctx.slice?.();

  // ---- The train (P3-008): one scheduled masking zone over the lane; the shake may drop the bottles near a pillar; the
  // lit windows' band runs along the floor under the gap between the two track decks.
  const motion = lightMotionFor(root);
  {
    const band = { from: GD.x1 + 4, to: -4, half: 2.6, period: 1.1, duty: 0.5, y: [-1, 0] as [number, number] };
    const geo = quadCard([{ o: [-GD.endT, 0.012, 2.35], a: [GD.x1 + 2 * GD.endT, 0, 0], b: [0, 0, 1.3], fade: [0, 0, 0.45, 0.45] }]);
    motion.addSweep({ id: 'train_band', kind: 'train', mode: 'band', geometry: geo, color: 0xd8e4ff, gain: 0.2, window: { zone: 'train_overhead' }, band, focus: (u) => [band.from + (band.to - band.from) * u, 0, 3.0], focusRadius: 1.5 });
  }
  const masking = [trainZone({ center: [GD.x1 / 2, 1.5, GD.z1 / 2], radius: 16, seed: 'gadoshita_train', shake: { pillars: PILLARS.map((p) => [p.x, 0, PILLAR.z]) } })];

  // ---- Hazards: the grill and the charcoal box are heat zones; the grill smokes.
  const heatZones: HeatZone[] = [
    {
      id: 'yakitori_grill_heat',
      min: [GRILL.x0 - 0.1, GRILL.legs, GRILL.z0 - 0.12],
      max: [GRILL.x1 + 0.1, GRILL.top + 0.42, GRILL.z1 + 0.12],
      cue: { min: [GRILL.x0 + 0.03, GRILL.top, GRILL.z0 + 0.03], max: [GRILL.x1 - 0.03, GRILL.top + 0.02, GRILL.z1 - 0.03] },
    },
    {
      id: 'charcoal_box_heat',
      min: [CHARCOAL_BOX.x0 - 0.13, 0, CHARCOAL_BOX.z0 - 0.13],
      max: [CHARCOAL_BOX.x1 + 0.13, CHARCOAL_BOX.h + 0.42, CHARCOAL_BOX.z1 + 0.13],
      cue: { min: [CHARCOAL_BOX.x0 + 0.02, CHARCOAL_BOX.h - 0.03, CHARCOAL_BOX.z0 + 0.02], max: [CHARCOAL_BOX.x1 - 0.02, CHARCOAL_BOX.h, CHARCOAL_BOX.z1 - 0.02] },
    },
  ];
  const smokeVolumes: SmokeVolume[] = SMOKE.map((s) => ({ id: s.id, pos: [...s.pos], radii: [...s.radii] }));

  // ---- The two salarymen on the drunk bench: ambient humans (no perception, no barks), seated.
  const actors: ActorSpawn[] = BENCH_SEATS.map((s, i) => ({
    id: `salaryman_${i === 0 ? 'a' : 'b'}`,
    archetype: 'customer' as const,
    at: s.id,
    ambient: true,
    seat: { at: s.id, seat: BENCH.seat, counter: 0.62, footZ: 0.34, handZ: 0.2 },
  }));

  // ---- Merge: the hand built statics by material, the PartBuilder parts by surface.
  const merged = mergeStaticMeshes(root, statics, 'gadoshita_static');
  geosOwn.push(...merged.geos);
  const geos = pb.build();
  for (const [mat, geo] of geos) {
    const m = new THREE.Mesh(geo, propKit.material(mat));
    m.castShadow = castsShadow(mat);
    m.receiveShadow = true;
    m.name = `gd_${mat}`;
    root.add(m);
  }

  // ---- Anchors, camera poses.
  const anchors: BuiltRegion['anchors'] = {};
  for (const [name, a] of Object.entries(GADOSHITA_ANCHORS)) anchors[name] = { pos: new THREE.Vector3(...a.pos), yaw: a.yaw, ...(a.pitch !== undefined ? { pitch: a.pitch } : {}) };
  // The bench seats (the spot on the floor under each seat, where a salaryman sits: not a stand on spot).
  for (const s of BENCH_SEATS) anchors[s.id] = { pos: new THREE.Vector3(s.x, 0, s.z), yaw: 0 };
  const pose = (pos: V3, target: V3): CameraPose => ({ pos, target });
  const cameraPoses: Record<string, CameraPose> = {
    overview: pose([0.8, 2.6, 1.0], [12.0, 0.8, 4.5]),
    lane: pose([0.6, 0.35, 3.0], [12.0, 0.8, 3.2]),
    stalls: pose([5.0, 0.6, 2.0], [9.5, 1.2, 5.0]),
    izakaya: pose([10.5, 0.6, 2.8], [14.5, 1.1, 5.0]),
    route_b: pose([3.0, 1.6, 3.6], [9.0, 2.3, 5.2]),
  };

  const update = (t: number, _dt: number, _look: ResolvedLook): void => {
    motion.update(t);
  };

  void variant;
  return {
    id: ID,
    root,
    colliders,
    anchors,
    cameraPoses,
    links: [{ to: 'shotengai', via: 'west_arch' }],
    linkRadius: { west_arch: 0.9 },
    poles: GADOSHITA_POLES,
    balanceLines: GADOSHITA_BALANCE,
    swingCords: GADOSHITA_CORDS,
    // P3-014/015: the rivals' grid covers the lane floor only (M17); its walls, the stalls and the izakaya bound it.
    ratNav: { min: [0.1, 0.1], max: [19.0, 5.9] },
    practicals,
    props,
    actors,
    heatZones,
    smokeVolumes,
    masking,
    shadow: { center: new THREE.Vector3(10, 1, 3), halfSize: 13, follow: true },
    groundY: 0,
    indoor: true,
    env: 'lantern',
    exposureBoost: LK.exposureBoost,
    look: LK.look,
    reverb: 'arcade',
    lightMotion: motion,
    // The train's rumble builds through the warning and peaks in the window (P3-008).
    ambience: [{ id: 'sfx_amb_train_rumble', pos: [GD.x1 / 2, 3.6, GD.z1 / 2], radius: 30, bed: true, gain: 0.85, env: 'window:train_overhead' }],
    update,
    debugCommand: (cmd) => {
      if (cmd === 'gadoshitaSmall') return smalls.map((p) => [p.id, p.pos[0], p.pos[1], p.pos[2]]);
      if (cmd !== 'gadoshitaInfo') return undefined;
      return {
        id: ID,
        routes: ROUTES,
        smalls: smalls.length,
        props: place.length,
        colliders: colliders.length,
        lanterns: lanterns.length,
        drawn: [...geos.keys()],
        signs: signs.length,
        masking: masking.map((z) => ({ id: z.id, center: z.center, radius: z.radius, factor: z.factor })),
      };
    },
    dispose: () => {
      for (const fn of disposers) fn();
      for (const g of geos.values()) g.dispose();
      for (const g of geosOwn) g.dispose();
      for (const m of matsOwn) m.dispose();
      for (const s of signs) s.dispose();
      propKit.dispose();
    },
  };
}

/** P1's x (the warning band's pillar). */
function P1x(): number {
  return PILLARS[0].x;
}

/** Signs (every text a word from src/data/signage/words.json; the test checks it). */
export const GADOSHITA_SIGNS: Array<{ id: string; spec: SignSpec; pos: V3; yaw: number }> = [
  // The yakitori stall's lit box sign hanging from the north girder, the izakaya's.
  { id: 'yakitori_box', spec: { style: 'box', lines: ['焼き鳥'], orientation: 'h', width: 0.78, height: 0.28, color: '#e2382b', ground: '#f4ece0', ink: '#2a1408', seed: 601, ppm: 400 }, pos: [6.6, 3.25, GIRDER_N.z - GIRDER_N.flange / 2 - 0.03], yaw: Math.PI },
  { id: 'izakaya_box', spec: { style: 'box', lines: ['居酒屋'], orientation: 'h', width: 0.9, height: 0.3, color: '#e2382b', ground: '#f4ece0', ink: '#2a1408', seed: 602, ppm: 400 }, pos: [13.75, 3.22, GIRDER_N.z - GIRDER_N.flange / 2 - 0.03], yaw: Math.PI },
  // Open, on the izakaya's west post; beer on the yakitori counter's front; today's pick on the izakaya's back wall; sake on a crate.
  { id: 'open_plate', spec: { style: 'wood', lines: ['営業中'], orientation: 'v', width: 0.1, height: 0.32, color: '#6a4a2a', ground: '#d8c8a0', ink: '#1a1408', seed: 603 }, pos: [ROD.posts[0], 1.2, ROD.postZ - 0.032], yaw: Math.PI },
  { id: 'beer_poster', spec: { style: 'poster', lines: ['ビール'], orientation: 'h', width: 0.4, height: 0.18, color: '#c8281f', ground: '#f0e8d0', seed: 604 }, pos: [6.6, 0.55, YAKI_COUNTER.z0 - 0.002], yaw: Math.PI },
  { id: 'osusume_board', spec: { style: 'wood', lines: ['本日のおすすめ'], orientation: 'v', width: 0.22, height: 0.9, color: '#3a2a1a', ground: '#e8dcc0', ink: '#1a1408', seed: 605 }, pos: [archX(3) + 1.25, 1.5, GD.z1 + 1.395], yaw: Math.PI },
  { id: 'sake_sticker', spec: { style: 'sticker', lines: ['酒'], orientation: 'h', width: 0.08, height: 0.08, color: '#c8281f', ground: '#f4f4f4', seed: 606 }, pos: [STAIR.x0 + 0.15, 0.17, STAIR.z0 - 0.001], yaw: Math.PI },
  { id: 'caution_plate', spec: { style: 'plate', lines: ['注意'], orientation: 'h', width: 0.24, height: 0.1, color: '#f0c020', ground: '#f0c020', ink: '#1a1408', hazard: true, seed: 607 }, pos: [PILLARS[1].x, 1.3, PILLAR.z - PILLAR.half - 0.004], yaw: Math.PI },
];

export const gadoshita: RegionModule = { id: ID, build: (ctx, variant) => build(ctx, variant) };

// (mergeGeometries is kept for later dressing passes that merge shaped parts.)
void mergeGeometries;
