import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { ColliderDesc } from '../../../physics/colliders';
import { boxFromBounds } from '../../../physics/colliders';
import type { Surface } from '../../../systems/noise';
import type { Vec3Tuple } from '../../../core/events';
import type { Practical } from '../../../render/materials';
import type { ReflectionCardSpec } from '../../../render/reflectionCards';
import { addBakeFill } from '../../../render/bakeData';
import { softenMap } from '../../../render/mapSoften';
import { instanceSwayer, type WindSet } from '../../../render/wind';
import type { RegionPhysicsApi } from '../../region';
import type { SurfaceKit } from '../../prefabs/geom';
import type { V3 } from '../../prefabs/parts';
import type { Placement } from '../../prefabs/placement';
import type { DecalPlacement } from '../../prefabs/decals';
import { AutoDoor, type AutoDoorSpec } from '../../prefabs/autoDoor';
import { mergeStaticMeshes } from '../../prefabs/mergeStatic';
import { glassStreakTexture, hallCrop } from './hallPicture';
import {
  AWNING_PACHINKO,
  AWNING_TOP,
  CABINET,
  EAST_BIKES,
  eastLineAt,
  KOBAN,
  LADDER,
  LANTERN_LINE_EAST,
  linePoints,
  NOBORI,
  PACHINKO,
  PACHINKO_DOOR_X,
  ROOF_PARTS,
  ROOF_VENT,
  roofY,
  SG,
  TRACKS,
  TIE_Y,
  TRAY,
  SOUTH_WALL_LAMPS,
  WALKWAY,
  type HalfId,
} from './layout';

/**
 * P3-023: the arcade's east half dressed for the night (x 20 to 40): the Golden Dragon pachinko front with its live neon
 * marquee and automatic glass doors into a windbreak vestibule, the koban standing out of the south row with its lit
 * door and red lamp, the east lantern line from the parlour's canopy to the koban roof, the steel cable tray along the
 * south row (from over the tobacconist's awning in the west half to the cabinet at the east end), the roof walkway under
 * the trusses with its ladder, landing, hatch ladder and M18's three part spots, more bicycles, and past the east exit the
 * elevated railway (the gadoshita link) over the street.
 *
 * Built by `index.ts` through `EastHost` (its mesh, collider and light helpers), so every mesh goes into its half and the
 * statics are merged with the rest. Pure layout numbers are in `layout.ts`.
 */
type Row = -1 | 1;

export interface EastHost {
  kit: SurfaceKit;
  time: string;
  halves: Record<HalfId, THREE.Group>;
  colliders: ColliderDesc[];
  practicals: Practical[];
  reflectionCards: ReflectionCardSpec[];
  geos: THREE.BufferGeometry[];
  textures: THREE.Texture[];
  /** A drawn mesh (static ones are merged per half at the end of the build). */
  mesh(geo: THREE.BufferGeometry, mat: THREE.Material, pos: V3, opts?: { cast?: boolean; receive?: boolean; rot?: V3; dynamic?: boolean; half?: HalfId }): THREE.Mesh;
  /** An axis aligned tiled box and its collider (none with `surface` null). */
  solid(min: V3, max: V3, mat: THREE.Material, tag: string, surface?: Surface | null, o?: { cast?: boolean; half?: HalfId }): THREE.Mesh;
  /** A row's plain shutter bay piece (x0 to x1). */
  shutterBay(row: Row, i: number, x0: number, x1: number): void;
  /** A prop placement into its half's batch. */
  at(id: string, x: number, y: number, z: number, yaw?: number, extra?: Partial<Placement>): void;
  decal(p: DecalPlacement): void;
  addLight(name: string, pos: V3, color: number, intensity: number, distance: number, minOn?: number, decay?: number): THREE.PointLight;
  glowTex(px: Uint8Array, w: number, h: number): THREE.DataTexture;
  /** P7-256: the hall seen through the parlour's glass (`makeHallPicture`: the machines with the hall's own boards). */
  hallTex: THREE.Texture;
  wind: WindSet;
  mats: {
    housing: THREE.MeshStandardMaterial;
    rail: THREE.MeshStandardMaterial;
    steelDark: THREE.MeshStandardMaterial;
    black: THREE.MeshStandardMaterial;
    rope: THREE.MeshStandardMaterial;
    pachinkoGlow: THREE.MeshStandardMaterial;
    kobanGlow: THREE.MeshStandardMaterial;
    redLamp: THREE.MeshStandardMaterial;
    lantern: THREE.MeshStandardMaterial;
    /** P7-243: the pale pillar concrete (the koban's stone step and base course share it, no draw of their own). */
    stone: THREE.MeshStandardMaterial;
  };
}

/** P3-023 render numbers for the east half (render only: none reaches the light gem). */
export const EAST_LOOK = {
  /** The hall seen through the doors and windows (emissive of its picture), and the vestibule's ceiling glow. P7-256: 0.75
   *  (the hall boxes' surfaces are darker pictures than the old flat card: lit machines in a dim room). */
  hall: 0.75,
  /** The marquee bulbs: lit and dimmed level, chase rate (steps a second). */
  bulbs: { on: 2.2, off: 0.35, rate: 3.2 },
  /** Bake fills by night: the marquee's gold on the canopy and tile, the doors' warm spill, the koban's red lamp and cool
   *  front, the walkway's caged work lamps, the south upper wall's bulkhead lamps (P3-034, `wall`, `wallReach`), the
   *  gadoshita's warm glow on the street past the exit. */
  fills: { marquee: 2.6, doors: 1.8, kobanRed: 1.1, kobanFront: 1.4, work: 1.3, street: 3.2, line: 0.9, wall: 40, wallReach: 4.2 },
  /** The walkway's caged work lamps (emissive). */
  work: 1.6,
  /** P7-262: the koban booth's pale wall: its tint and how much of the soot map's variation shows (mean measured, linear). */
  kobanPale: { tint: 0xd8dcdc, soften: { mean: 0.06, strength: 0.22, min: 0.7, max: 1.1 } },
  /** P7-256: the parlour's glass opacity under its streak alpha map (0.59 of it between the streaks: about the old 0.2). */
  glassOpacity: 0.32,
} as const;

/** The pachinko door's sensors and timing (`AutoDoor`): walkers out front and in the vestibule, the rat only inside. */
export const PACHINKO_DOOR: AutoDoorSpec = {
  id: 'pachinko_doors',
  outside: { min: [PACHINKO.door.x0 - 0.5, -SG.front], max: [PACHINKO.door.x1 + 0.5, -2.2] },
  inside: { min: [PACHINKO.door.x0, -(SG.front + PACHINKO.vestibule)], max: [PACHINKO.door.x1, -PACHINKO.glassZ - 0.03] },
  line: { min: [PACHINKO.door.x0, -PACHINKO.glassZ - 0.14], max: [PACHINKO.door.x1, -PACHINKO.glassZ + 0.14] },
  travel: 0.55,
  hold: 1.6,
  passable: 0.2,
};

export interface EastBuilt {
  /** Per fixed step: the doors read the walkers and the rat, slide and swap their collider. */
  stepActors(dt: number, humans: readonly Vec3Tuple[], rat: Vec3Tuple | null): void;
  /** The physics api from `onPhysics` (the door's collider goes in and out through it). */
  onPhysics(api: RegionPhysicsApi): void;
  /** Per frame (nothing now: the region writes the marquee chase, `bulbs.levels`, into its face atlas). */
  update(t: number, level: number): void;
  /**
   * P7-272: the marquee's two bulb sets as plain geometry (world space, uv anywhere: one colour), for the region's face
   * atlas (one draw with the signs' faces), their colours (sRGB hex: the unlit glass, the glow) and the chase's levels now.
   */
  bulbs: { sets: [THREE.BufferGeometry, THREE.BufferGeometry]; color: number; glow: number; roughness: number; levels(t: number, level: number): [number, number] };
  /** Debug state (`region('shotengaiDoors')`). */
  debug(): unknown;
  /** Emissive materials whose merged meshes get explicit reflection cards instead of one automatic card for the lot. */
  explicitCards: THREE.Material[];
}

const HALF_PI = Math.PI / 2;

export function buildEast(H: EastHost): EastBuilt {
  const { kit, mats: M } = H;
  const night = H.time === 'night';
  const east = { half: 'east' as const };
  // Gold anodised panels: a deep warm gold (a pale one read as a flat yellow sheet under the parlour's light).
  const gold = kit.surface({ color: 0x8a6526, roughness: 0.42, metalness: 0.5 });
  const carpet = kit.surface({ color: 0x7c1c22, roughness: 1, wet: false });
  const kobanWall = kit.surface({ texture: 'tex_concrete_soot', tint: 0xeceff2 });
  // P7-262: the booth itself is a white box. The soot concrete's dark map won over the white tint (it read dark brown at
  // night), so the booth's front, sides and roof edge keep the same map softened round its mean (`softenMap`): faint joints
  // and streaks on a pale wall, no new texture. The strip and the wall over the roof stay the building's soot.
  const kobanPale = softenMap(kit.surface({ texture: 'tex_concrete_soot', tint: EAST_LOOK.kobanPale.tint }), EAST_LOOK.kobanPale.soften);
  const tarp = kit.surface({ color: 0x2c4468, roughness: 0.75, wet: false });
  // The glass of the automatic doors: transparent (never mirrored, never a wet mask), a cool tint over the lit vestibule.
  const doorGlass = kit.track(new THREE.MeshStandardMaterial({ color: 0x9fc4d8, roughness: 0.06, metalness: 0.1, transparent: true, opacity: 0.2, depthWrite: false }));
  // P7-256: streaks on the glass (map and alpha map: denser and brighter along two diagonal streaks).
  const streaks = glassStreakTexture();
  if (streaks) {
    doorGlass.map = streaks;
    doorGlass.alphaMap = streaks;
    doorGlass.opacity = EAST_LOOK.glassOpacity;
    H.textures.push(streaks);
  }
  const hallTex = H.hallTex;
  const hallMat = kit.track(new THREE.MeshStandardMaterial({ color: 0x140e08, emissive: 0xffffff, emissiveMap: hallTex, emissiveIntensity: EAST_LOOK.hall, roughness: 0.6 }));
  H.practicals.push({ material: hallMat, emissiveBase: EAST_LOOK.hall, minOn: 0.9 });
  const work = kit.track(new THREE.MeshStandardMaterial({ color: 0x3a2a12, emissive: 0xffd49a, emissiveIntensity: EAST_LOOK.work, roughness: 0.5 }));
  // P3-034: the yellow warning labels on M18's junction boxes.
  const label = kit.track(new THREE.MeshStandardMaterial({ color: 0xc9a227, roughness: 0.6 }));
  H.practicals.push({ material: work, emissiveBase: EAST_LOOK.work, minOn: 0.2 });

  const zN = (a: number): number => -a;

  // ================= The Golden Dragon (N6): windows, doors, vestibule, fascia, marquee, canopy, nobori.
  const P = PACHINKO;
  const D = P.door;
  const front = -SG.front;
  // P7-256 (Anmol: the view through the glass must look rich, with depth): behind each display window and the vestibule's
  // inner doors the hall is a box of real depth (`hallBox`): an aisle between two islands of machines (their faces down its
  // sides), the cross island at its end, the carpet and the mirrored ceiling with its light strips, every surface a crop of
  // the hall picture (`hallPicture.ts`, the hall's own boards). All on the hall material: one merged mesh, out of the bake.
  const hallPieces: THREE.Mesh[] = [];
  // P7-256: the vestibule's side walls reach 12 cm out of the doors' frame (20 before): the window boxes beside them reach
  // past their windows' edges, and the door box's sides stand just inside the window boxes' (no face shows the other box).
  const VEST_SIDE = 0.12;
  const HALL_H = 2.4;
  const hallPlane = (geo: THREE.BufferGeometry, pos: V3, rot: V3): void => {
    hallPieces.push(H.mesh(geo, hallMat, pos, { rot, receive: false, dynamic: true, ...east }));
  };
  /** The hall box behind an opening: the aisle from x0 to x1, from z0 (the wall's back face) `depth` m in. */
  const hallBox = (x0: number, x1: number, z0: number, depth: number): void => {
    const w = x1 - x0;
    const zb = z0 - depth;
    hallPlane(cropUV(new THREE.PlaneGeometry(w, HALL_H), ...hallCrop('back', w)), [(x0 + x1) / 2, HALL_H / 2, zb], [0, 0, 0]);
    // The sides run their crop from the front (u 0) back: the west one turned to face east, the east one mirrored.
    hallPlane(cropUV(new THREE.PlaneGeometry(depth, HALL_H), ...hallCrop('side', depth)), [x0, HALL_H / 2, z0 - depth / 2], [0, HALF_PI, 0]);
    hallPlane(flipU(cropUV(new THREE.PlaneGeometry(depth, HALL_H), ...hallCrop('side', depth))), [x1, HALL_H / 2, z0 - depth / 2], [0, -HALF_PI, 0]);
    hallPlane(cropUV(new THREE.PlaneGeometry(w, depth), ...hallCrop('floor', w, depth)), [(x0 + x1) / 2, 0.002, z0 - depth / 2], [-HALF_PI, 0, 0]);
    hallPlane(cropUV(new THREE.PlaneGeometry(w, depth), ...hallCrop('ceil', w, depth)), [(x0 + x1) / 2, HALL_H, z0 - depth / 2], [HALF_PI, 0, 0]);
  };
  /** Glass panes that never move: placed as more instances of the door leaves' glass (scaled), no draw of their own. */
  const panes: THREE.Matrix4[] = [];
  const pane = (x0: number, x1: number, y0: number, y1: number, z: number): void => {
    const gw = P.panelW - 0.04;
    const gh = D.h - 0.06;
    panes.push(new THREE.Matrix4().makeTranslation((x0 + x1) / 2, (y0 + y1) / 2, z).multiply(new THREE.Matrix4().makeScale((x1 - x0) / gw, (y1 - y0) / gh, 1)));
  };
  // The two wall pieces either side of the doors, each with a display window looking into the hall.
  for (const [w, a, b] of [
    [P.windows[0], P.x0, D.x0 - 0.05],
    [P.windows[1], D.x1 + 0.05, P.x1],
  ] as const) {
    // The wall's collider whole (the window is shut glass); drawn round the window's opening, its reveal dark steel.
    H.colliders.push(boxFromBounds([a, 0, -SG.wall], [b, AWNING_TOP, front - 0.03], { tag: 'pachinko_front', surface: 'metal' }));
    const [wy0, wy1] = P.windowY;
    const zf = front - 0.03;
    for (const [x0, y0, x1, y1] of [
      [a, 0, w.x0 - 0.04, AWNING_TOP],
      [w.x1 + 0.04, 0, b, AWNING_TOP],
      [w.x0 - 0.04, 0, w.x1 + 0.04, wy0 - 0.04],
      [w.x0 - 0.04, wy1 + 0.04, w.x1 + 0.04, AWNING_TOP],
    ] as const)
      H.solid([x0, y0, -SG.wall], [x1, y1, zf], gold, 'pachinko_front', null, east);
    for (const [x0, y0, x1, y1] of [
      [w.x0 - 0.04, wy0 - 0.04, w.x0, wy1 + 0.04],
      [w.x1, wy0 - 0.04, w.x1 + 0.04, wy1 + 0.04],
      [w.x0, wy0 - 0.04, w.x1, wy0],
      [w.x0, wy1, w.x1, wy1 + 0.04],
    ] as const)
      H.solid([x0, y0, -SG.wall], [x1, y1, zf], M.steelDark, 'pachinko_reveal', null, east);
    pane(w.x0, w.x1, wy0, wy1, front - 0.015);
    // The aisle stops 1 cm short of the vestibule's side walls (they stand in the wall's depth next to the window).
    const westOfDoors = w.x1 < D.x0;
    hallBox(westOfDoors ? w.x0 - 0.1 : Math.max(w.x0 - 0.1, D.x1 + VEST_SIDE + 0.01), westOfDoors ? Math.min(w.x1 + 0.1, D.x0 - VEST_SIDE - 0.01) : w.x1 + 0.1, -SG.wall, 1.6);
    H.solid([w.x0 - 0.04, P.windowY[0] - 0.04, front - 0.03], [w.x1 + 0.04, P.windowY[0], front], M.steelDark, 'pachinko_sill', 'metal', east);
    H.solid([w.x0 - 0.04, P.windowY[1], front - 0.03], [w.x1 + 0.04, P.windowY[1] + 0.04, front], M.steelDark, 'pachinko_head', null, east);
    for (const x of [w.x0 - 0.04, w.x1]) H.solid([x, P.windowY[0], front - 0.03], [x + 0.04, P.windowY[1], front], M.steelDark, 'pachinko_jamb', null, east);
    H.solid([w.x0 - 0.04, P.windowY[1] + 0.04, front - 0.03], [w.x1 + 0.04, AWNING_TOP, front - 0.005], gold, 'pachinko_over_window', null, east);
    H.solid([a, 0, front - 0.03], [b, P.windowY[0] - 0.04, front - 0.005], gold, 'pachinko_kick', null, east);
    for (const [x0, x1] of [
      [a, w.x0 - 0.04],
      [w.x1 + 0.04, b],
    ] as const)
      if (x1 - x0 > 0.01) H.solid([x0, 0, front - 0.03], [x1, AWNING_TOP, front], gold, 'pachinko_post', null, east);
  }
  // The door frame: jambs, the head with the door motor, a floor track.
  for (const [x0, x1] of [
    [D.x0 - 0.05, D.x0],
    [D.x1, D.x1 + 0.05],
  ] as const)
    H.solid([x0, 0, front - 0.03], [x1, D.h + 0.15, -P.glassZ - 0.015], M.steelDark, 'pachinko_door_jamb', 'metal', east);
  H.solid([D.x0 - 0.05, D.h, front - 0.03], [D.x1 + 0.05, AWNING_TOP, front + 0.06], M.housing, 'pachinko_door_head', 'metal', east);
  H.mesh(new THREE.BoxGeometry(2 * P.panelW + P.slide * 2, 0.004, 0.05), M.rail, [PACHINKO_DOOR_X, 0.002, zN(P.glassZ)], east);
  // The fascia over the canopy up to the upper wall.
  H.solid([P.x0, AWNING_TOP, -SG.wall], [P.x1, SG.shutterH + 0.25, front + 0.02], gold, 'pachinko_fascia', 'metal', east);

  // The vestibule: red carpet, gold side walls, a lit ceiling, the hall's inner glass at its back.
  const back = SG.front + P.vestibule;
  H.solid([D.x0 - 0.05, -0.3, -back], [D.x1 + 0.05, 0.008, front], carpet, 'pachinko_vestibule_floor', 'cloth', east);
  for (const [x0, x1] of [
    [D.x0 - VEST_SIDE, D.x0 - 0.05],
    [D.x1 + 0.05, D.x1 + VEST_SIDE],
  ] as const)
    H.solid([x0, 0, -back - 0.05], [x1, P.vestibuleH + 0.1, -SG.wall], gold, 'pachinko_vestibule_wall', 'metal', east);
  H.solid([D.x0 - VEST_SIDE, P.vestibuleH, -back - 0.05], [D.x1 + VEST_SIDE, P.vestibuleH + 0.1, front - 0.03], M.housing, 'pachinko_vestibule_ceiling', null, east);
  hallPlane(cropUV(new THREE.PlaneGeometry(D.x1 - D.x0 - 0.1, P.vestibule - 0.2), ...hallCrop('ceil', D.x1 - D.x0 - 0.1, P.vestibule - 0.2)), [PACHINKO_DOOR_X, P.vestibuleH - 0.002, -(SG.front + P.vestibule / 2)], [HALF_PI, 0, 0]);
  // The vestibule's back: the inner glass doors (collider whole), their frame, and the hall box behind them.
  H.colliders.push(boxFromBounds([D.x0 - 0.05, 0, -back - 0.05], [D.x1 + 0.05, P.vestibuleH, -back], { tag: 'pachinko_vestibule_back', surface: 'metal' }));
  {
    const innerH = D.h + 0.05;
    for (const [x0, y0, x1, y1] of [
      [D.x0 - 0.05, 0, D.x0, P.vestibuleH],
      [D.x1, 0, D.x1 + 0.05, P.vestibuleH],
      [D.x0, innerH, D.x1, P.vestibuleH],
    ] as const)
      H.solid([x0, y0, -back - 0.05], [x1, y1, -back], M.steelDark, 'pachinko_vestibule_back', null, east);
    for (const [x0, x1] of [
      [D.x0, PACHINKO_DOOR_X],
      [PACHINKO_DOOR_X, D.x1],
    ] as const)
      pane(x0, x1, 0, innerH, -back - 0.025);
    hallBox(D.x0 - VEST_SIDE, D.x1 + VEST_SIDE, -back - 0.05, 1.85);
    // The inner doors' frame: a mullion and a push bar each.
    H.mesh(new THREE.BoxGeometry(0.05, D.h + 0.05, 0.03), M.steelDark, [PACHINKO_DOOR_X, (D.h + 0.05) / 2, -back - 0.025], east);
    for (const s of [-1, 1]) H.mesh(new THREE.BoxGeometry(0.5, 0.035, 0.04), M.rail, [PACHINKO_DOOR_X + s * 0.4, 1.0, -back + 0.04], east);
  }

  // P7-256: the hall boxes' planes as one mesh (render only: out of the bake, no reflection card of their own).
  {
    const merged = mergeStaticMeshes(H.halves.east, hallPieces, 'pachinko_hall');
    H.geos.push(...merged.geos);
    for (const m of merged.meshes) {
      delete m.userData['bake'];
      m.userData['reflectCard'] = false;
    }
  }

  // The sliding panels (moving): glass in a thin steel frame. P7-272: the two leaves are two instances of one leaf (the
  // east one the west one turned half round: its push plate lands on the meeting edge too), so both frames are one draw
  // and both panes one draw (they were four meshes).
  const panels: Array<{ x0: number; dir: number }> = [];
  const panelH = D.h - 0.02;
  const glassGeo = new THREE.BoxGeometry(P.panelW - 0.04, panelH - 0.04, 0.012);
  H.geos.push(glassGeo);
  const bars: THREE.BufferGeometry[] = [];
  for (const [w, h, x, y] of [
    [P.panelW, 0.03, 0, panelH / 2 - 0.015],
    [P.panelW, 0.06, 0, -panelH / 2 + 0.03],
    [0.03, panelH, -P.panelW / 2 + 0.015, 0],
    [0.03, panelH, P.panelW / 2 - 0.015, 0],
  ] as const)
    bars.push(new THREE.BoxGeometry(w, h, 0.024).translate(x, y, 0));
  // A push plate at hand height on the meeting edge (the west leaf's east edge).
  bars.push(new THREE.BoxGeometry(0.03, 0.3, 0.03).translate(P.panelW / 2 - 0.05, 0.05, 0));
  const frameGeo = mergeBoxes(bars);
  H.geos.push(frameGeo);
  const leafFrames = new THREE.InstancedMesh(frameGeo, M.steelDark, 2);
  leafFrames.name = 'pachinko_door_frames';
  leafFrames.castShadow = false;
  leafFrames.receiveShadow = true;
  const leafGlass = new THREE.InstancedMesh(glassGeo, doorGlass, 2 + panes.length);
  leafGlass.name = 'pachinko_door_glass';
  leafGlass.renderOrder = 3;
  leafGlass.castShadow = false;
  leafGlass.receiveShadow = false;
  leafGlass.userData['reflectCard'] = false;
  H.halves.east.add(leafFrames, leafGlass);
  for (const dir of [-1, 1]) panels.push({ x0: PACHINKO_DOOR_X + (dir * P.panelW) / 2, dir });
  const doorColliders: ColliderDesc[] = [boxFromBounds([D.x0, 0, zN(P.glassZ) - 0.02], [D.x1, D.h, zN(P.glassZ) + 0.02], { tag: 'pachinko_doors', surface: 'metal' })];
  H.colliders.push(...doorColliders);

  // The marquee: two rows of bulbs along the fascia that chase (two sets, alternate bulbs). P7-272: plain geometry for the
  // region's face atlas (one draw with the parlour's sign faces, each set its own emissive level), not two instanced sets.
  const bulbSpots: Vec3Tuple[] = [];
  for (const y of [2.3, 2.76]) for (let x = P.x0 + 0.12; x < P.x1 - 0.08; x += 0.1) bulbSpots.push([x, y, front + 0.04]);
  const bulbSets = [0, 1].map((k) => {
    // P7-247: 36 triangles a bulb (80 before), lit dots 2.3 m up.
    const list = bulbSpots
      .filter((_, i) => i % 2 === k)
      .map((p) => {
        const sphere = new THREE.SphereGeometry(0.017, 6, 4).translate(p[0], p[1], p[2]);
        const flat = sphere.toNonIndexed();
        sphere.dispose();
        return flat;
      });
    const g = mergeGeometries(list, false) ?? new THREE.BufferGeometry();
    for (const b of list) b.dispose();
    return g;
  }) as [THREE.BufferGeometry, THREE.BufferGeometry];
  // The parlour's light out front (the gem reads it), the bulbs' gold and the doors' glow in the wet tile (Medium cards).
  H.addLight('pachinko', [26, 1.6, -3.0], 0xfff0d8, 4, 5.5, 0.9);
  const pachinkoLight = H.practicals.find((p) => p.light?.name === 'pachinko');
  const pl = pachinkoLight ? { practical: pachinkoLight } : {};
  H.reflectionCards.push(
    { center: [PACHINKO_DOOR_X, 2.53, front + 0.04], half: [(P.x1 - P.x0) / 2 - 0.1, 0.25, 0.01], color: 0xffc860, intensity: 0.32, facing: [0, 0, 1], ...pl },
    { center: [PACHINKO_DOOR_X, 1.05, zN(P.glassZ) + 0.01], half: [(D.x1 - D.x0) / 2, 1.0, 0.01], color: 0xfff0d8, intensity: 0.3, facing: [0, 0, 1], ...pl },
    ...P.windows.map((w): ReflectionCardSpec => ({ center: [(w.x0 + w.x1) / 2, 1.1, front + 0.01], half: [(w.x1 - w.x0) / 2, 0.8, 0.01], color: 0xffd8b0, intensity: 0.22, facing: [0, 0, 1], ...pl })),
  );
  H.at('sg_awning_pachinko', (AWNING_PACHINKO.x0 + AWNING_PACHINKO.x1) / 2, 0, front, 0);
  // The nobori: a steel pole on a weighted foot plate, a cross arm at the top (the banner is the sign `pachinko_nobori`).
  {
    const len = NOBORI.drawTop;
    H.mesh(new THREE.CylinderGeometry(NOBORI.r, NOBORI.r, len, 10), M.rail, [NOBORI.x, len / 2, NOBORI.z], { cast: true, ...east });
    H.colliders.push({ shape: 'cylinder', pos: [NOBORI.x, len / 2, NOBORI.z], halfHeight: len / 2, radius: NOBORI.r, tag: 'nobori_pole', surface: 'metal' });
    H.solid([NOBORI.x - 0.15, 0, NOBORI.z - 0.15], [NOBORI.x + 0.15, 0.012, NOBORI.z + 0.15], M.black, 'nobori_foot', 'metal', east);
    H.mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.42, 6), M.rail, [NOBORI.x - 0.2, 2.86, NOBORI.z], { rot: [0, 0, HALF_PI], ...east });
    H.mesh(new THREE.SphereGeometry(0.022, 8, 6), gold, [NOBORI.x, len + 0.01, NOBORI.z], east);
    for (const y of [0.9, 1.6, 2.3]) H.mesh(new THREE.TorusGeometry(NOBORI.r + 0.004, 0.004, 4, 10), M.black, [NOBORI.x, y, NOBORI.z], { rot: [HALF_PI, 0, 0], ...east });
  }
  // The door: a pachinko ball or two that rolled out, the customers' smoking stand and their butts.
  H.at('steel_ball', 25.6, 0, -3.25, 0);
  H.at('steel_ball', 26.9, 0, -2.85, 0);
  H.at('steel_ball', 24.75, 0, -2.6, 0);
  H.at('sg_ashtray', 27.65, 0, -3.25, 0);
  for (const [x, z, r] of [
    [27.5, -3.05, 0.4],
    [27.85, -3.0, 2.2],
    [27.3, -2.9, 1.3],
  ] as const)
    H.at('cigarette_butt', x, 0, z, r);
  H.at('coin', 25.95, 0, -2.7, 0.7, { tint: 0xd8b04a });

  // ================= The koban (S8): the booth out of the south row.
  const K = KOBAN;
  H.shutterBay(1, 8, 32.15, K.x0);
  // The booth's own building: a wall strip to the next pillar, and the wall over its roof up to the second floor.
  H.solid([K.x1, 0, SG.front], [35.85, SG.shutterH + 0.25, SG.wall], kobanWall, 'koban_strip', 'concrete', east);
  H.solid([K.x0, K.roof - 0.1, SG.front], [K.x1, SG.shutterH + 0.25, SG.wall], kobanWall, 'koban_back', 'concrete', east);
  {
    const zf = K.z0;
    const zt = zf + 0.1;
    const wall = (x0: number, x1: number, y0: number, y1: number): void => void H.solid([x0, y0, zf], [x1, y1, zt], kobanPale, 'koban_front', 'concrete', east);
    wall(K.x0, K.door.x0, 0, K.roof - 0.1);
    wall(K.door.x0, K.door.x1, K.door.h, K.roof - 0.1);
    wall(K.door.x1, K.window.x0, 0, K.roof - 0.1);
    wall(K.window.x0, K.window.x1, 0, K.window.y0);
    wall(K.window.x0, K.window.x1, K.window.y1, K.roof - 0.1);
    wall(K.window.x1, K.x1, 0, K.roof - 0.1);
    for (const [x0, x1] of [
      [K.x0, K.x0 + 0.1],
      [K.x1 - 0.1, K.x1],
    ] as const)
      H.solid([x0, 0, zt], [x1, K.roof - 0.1, SG.front], kobanPale, 'koban_side', 'concrete', east);
    // The roof slab with a weighted tarp (cloth underfoot: route D lands on it), the tarp's bricks at the back.
    H.solid([K.x0 - 0.04, K.roof - 0.1, zf - 0.05], [K.x1 + 0.04, K.roof - 0.005, SG.front], kobanPale, 'koban_roof', 'cloth', east);
    H.mesh(new THREE.BoxGeometry(K.x1 - K.x0 - 0.1, 0.005, SG.front - zf - 0.05), tarp, [(K.x0 + K.x1) / 2, K.roof - 0.0025, (zf + SG.front) / 2], east);
    H.colliders.push(boxFromBounds([K.x0 - 0.04, K.roof - 0.005, zf - 0.05], [K.x1 + 0.04, K.roof, SG.front], { tag: 'koban_tarp', surface: 'cloth' }));
    for (const x of [33.2, 34.6, 35.3]) H.at('brick', x, K.roof, 3.72, x * 0.7);
    // The frosted door and window lit from inside, their steel frames and a handle; the door is shut (a collider).
    H.mesh(new THREE.PlaneGeometry(K.door.x1 - K.door.x0, K.door.h), M.kobanGlow, [(K.door.x0 + K.door.x1) / 2, K.door.h / 2, zf + 0.05], { rot: [0, Math.PI, 0], receive: false, ...east });
    H.colliders.push(boxFromBounds([K.door.x0, 0, zf], [K.door.x1, K.door.h, zt], { tag: 'koban_door', surface: 'metal' }));
    H.mesh(new THREE.PlaneGeometry(K.window.x1 - K.window.x0, K.window.y1 - K.window.y0), M.kobanGlow, [(K.window.x0 + K.window.x1) / 2, (K.window.y0 + K.window.y1) / 2, zf + 0.05], { rot: [0, Math.PI, 0], receive: false, ...east });
    // P7-243 (audit row 9): an aluminium sash (pale rail metal, not dark steel): the two leaves' stiles and rails, a kick
    // plate and a push bar across each leaf on two stand offs, the window's frame all round and its sill.
    const dm = (K.door.x0 + K.door.x1) / 2;
    for (const [x0, x1, y0, y1] of [
      [K.door.x0, K.door.x0 + 0.05, 0, K.door.h],
      [K.door.x1 - 0.05, K.door.x1, 0, K.door.h],
      [dm - 0.025, dm + 0.025, 0, K.door.h],
      [K.door.x0, K.door.x1, K.door.h - 0.05, K.door.h],
      [K.door.x0, K.door.x1, 0, 0.05],
      [K.door.x0, K.door.x1, 0.98, 1.02],
      [K.window.x0 - 0.02, K.window.x0 + 0.03, K.window.y0, K.window.y1],
      [K.window.x1 - 0.03, K.window.x1 + 0.02, K.window.y0, K.window.y1],
      [K.window.x0 - 0.02, K.window.x1 + 0.02, K.window.y1 - 0.03, K.window.y1 + 0.02],
      [(K.window.x0 + K.window.x1) / 2 - 0.015, (K.window.x0 + K.window.x1) / 2 + 0.015, K.window.y0, K.window.y1],
    ] as const)
      H.mesh(new THREE.BoxGeometry(x1 - x0, y1 - y0, 0.03), M.rail, [(x0 + x1) / 2, (y0 + y1) / 2, zf + 0.035], east);
    for (const [x0, x1] of [
      [K.door.x0 + 0.05, dm - 0.025],
      [dm + 0.025, K.door.x1 - 0.05],
    ] as const) {
      H.mesh(new THREE.BoxGeometry(x1 - x0, 0.22, 0.006), M.rail, [(x0 + x1) / 2, 0.16, zf + 0.045], east);
      H.mesh(new THREE.CylinderGeometry(0.014, 0.014, x1 - x0 - 0.08, 10), M.rail, [(x0 + x1) / 2, 1.0, zf - 0.035], { rot: [0, 0, HALF_PI], ...east });
      for (const x of [x0 + 0.05, x1 - 0.05]) H.mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.06, 6), M.rail, [x, 1.0, zf - 0.005], { rot: [HALF_PI, 0, 0], ...east });
    }
    H.mesh(new THREE.BoxGeometry(K.window.x1 - K.window.x0 + 0.1, 0.03, 0.07), M.rail, [(K.window.x0 + K.window.x1) / 2, K.window.y0 - 0.005, zf - 0.005], east);
    // The step at the door: a pale stone slab (the pillars' concrete), the collider as before. A stone base course along
    // the front, 1 cm proud (drawn only). The notice board left of the door (a prop); the red lamp at the roof's edge.
    H.solid([K.door.x0 - 0.1, 0, zf - 0.12], [K.door.x1 + 0.1, 0.03, zf], M.stone, 'koban_step', 'concrete', east);
    for (const [x0, x1] of [
      [K.x0 - 0.01, K.door.x0 - 0.1],
      [K.door.x1 + 0.1, K.x1 + 0.01],
    ] as const)
      H.solid([x0, 0, zf - 0.012], [x1, 0.16, zf + 0.002], M.stone, 'koban_base', null, east);
    H.at('sg_koban_board', 33.22, 0, zf - 0.002, Math.PI);
    H.mesh(new THREE.BoxGeometry(0.06, 0.12, 0.08), M.steelDark, [K.lamp[0], K.roof + 0.04, K.lamp[2] + 0.04], east);
    H.mesh(new THREE.CylinderGeometry(0.045, 0.06, 0.03, 12), M.steelDark, [K.lamp[0], K.lamp[1] + 0.075, K.lamp[2]], east);
    H.mesh(new THREE.SphereGeometry(0.07, 14, 10), M.redLamp, K.lamp as unknown as V3, { receive: false, ...east });
    const red = H.practicals.find((p) => p.material === M.redLamp);
    H.reflectionCards.push(
      { center: [K.lamp[0], K.lamp[1], K.lamp[2]], half: [0.07, 0.07, 0.07], color: 0xff2a1a, intensity: 0.9, ...(red ? { practical: red } : {}) },
      { center: [(K.door.x0 + K.door.x1) / 2, 1.0, zf - 0.01], half: [(K.door.x1 - K.door.x0) / 2, 1.0, 0.01], color: 0xdceeff, intensity: 0.3, facing: [0, 0, -1] },
      { center: [(K.window.x0 + K.window.x1) / 2, (K.window.y0 + K.window.y1) / 2, zf - 0.01], half: [(K.window.x1 - K.window.x0) / 2, (K.window.y1 - K.window.y0) / 2, 0.01], color: 0xdceeff, intensity: 0.25, facing: [0, 0, -1] },
    );
    // A torn flyer left on the wall under the board (rat eye detail).
    H.decal({ id: 'decal_torn_flyer', pos: [33.05, 0.55, zf - 0.004], yaw: Math.PI, scale: 0.42, orient: 'wall', roll: 0.06 });
    // A grey downpipe down the booth's east side from the roof's edge, on three brackets, its shoe kicking out at the foot.
    const px = K.x1 + 0.04;
    const pz = 3.15;
    H.mesh(new THREE.CylinderGeometry(0.034, 0.034, K.roof - 0.16, 12), M.housing, [px, 0.08 + (K.roof - 0.16) / 2, pz], east);
    H.mesh(new THREE.CylinderGeometry(0.034, 0.034, 0.2, 12), M.housing, [px, 0.05, pz + 0.07], { rot: [1.05, 0, 0], ...east });
    for (const y of [0.5, 1.2, 1.9]) H.mesh(new THREE.BoxGeometry(px - K.x1 + 0.03, 0.025, 0.085), M.steelDark, [(K.x1 + px + 0.03) / 2, y, pz], east);
    H.colliders.push({ shape: 'cylinder', pos: [px, (K.roof - 0.1) / 2, pz], halfHeight: (K.roof - 0.1) / 2, radius: 0.034, tag: 'koban_downpipe', surface: 'metal' });
  }
  // No point light of its own (a 12th light costs every lit pixel on High, 0.1 to 0.6 ms at a full length view): the koban's
  // frosted glass is emissive, its spill a bake fill and its reflection cards, and the east pendant (x 35) lights the rat there.
  // More bicycles: the parlour's customers' and the koban's.
  for (const b of EAST_BIKES) H.at('bicycle', b.x, 0, b.z, b.yaw);
  H.at('trash_bin', 35.95, 0, 2.55, 0.3);
  H.at('cardboard_box', 38.4, 0, -3.55, 0.4);
  H.at('cardboard_flat', 37.6, 0.0, -3.62, 0.1);
  H.at('crate_beer', 20.7, 0, 3.6, 0.3);
  H.at('can_crushed', 30.6, 0, 0.9, 1.2);
  H.at('paper_ball', 29.4, 0, 0.1, 0.5);
  H.at('cigarette_butt', 30.35, 0, 0.75, 2.4);
  H.at('bottle_cap', 30.8, 0, 0.2, 0.3, { tint: 0xc8281f });
  // Small things by the koban's mat, at the east exit, and the maintenance worker's leavings on the walkway and landing.
  H.at('coin', 33.55, 0, 1.55, 0.4, { tint: 0xd8b04a });
  H.at('cigarette_butt', 34.95, 0, 1.62, 1.9);
  H.at('cigarette_butt', 38.75, 0, 0.62, 0.5);
  H.at('can_crushed', 38.95, 0, -0.45, 2.0);
  H.at('paper_scrap', 38.3, 0, 0.95, 0.8);
  H.at('cigarette_butt', 31.35, WALKWAY.top, -2.48, 0.3);
  H.at('pull_tab', 30.55, WALKWAY.top, -2.72, 1.1);
  H.at('bottle_cap', 29.4, WALKWAY.top, -3.55, 0.6);
  H.at('cigarette_butt', 34.2, WALKWAY.top, -2.7, 2.6);

  // ================= The east lantern line (route D): rope, colliders, lanterns under it.
  const L = LANTERN_LINE_EAST;
  {
    const pts = linePoints(L, 32).map((p) => new THREE.Vector3(...p));
    H.mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 80, L.radius, 6, false), M.rope, [0, 0, 0], { cast: true, ...east });
    const seg = linePoints(L, 6);
    for (let i = 0; i < seg.length - 1; i++) {
      const a = new THREE.Vector3(...(seg[i] as Vec3Tuple));
      const b = new THREE.Vector3(...(seg[i + 1] as Vec3Tuple));
      const d = b.clone().sub(a);
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize());
      const mid = a.clone().add(b).multiplyScalar(0.5);
      H.colliders.push({ shape: 'cylinder', pos: [mid.x, mid.y, mid.z], halfHeight: d.length() / 2, radius: L.radius, rot: [q.x, q.y, q.z, q.w], tag: 'lantern_line_east', surface: 'cloth' });
    }
    // Tie off rings: on the canopy's front tube and an eye bolt on the koban roof.
    for (const p of [L.from, L.to]) H.mesh(new THREE.TorusGeometry(0.012, 0.003, 4, 10), M.steelDark, [p[0], p[1] + 0.004, p[2]], { rot: [HALF_PI, 0, 0], ...east });
  }
  {
    const prof: THREE.Vector2[] = [];
    const LH = 0.3;
    for (let k = 0; k <= 10; k++) prof.push(new THREE.Vector2(0.035 + 0.075 * Math.sin((Math.PI * k) / 10), (k / 10) * LH));
    const body = new THREE.LatheGeometry(prof, 14);
    const cap = new THREE.CylinderGeometry(0.04, 0.04, 0.025, 12);
    H.geos.push(body, cap);
    // [x, bottom y, z, cord]: along the line, and four under the railway girder past the exit (the gadoshita's).
    const spots: Array<[number, number, number, number]> = L.lanterns.map((u) => {
      const p = eastLineAt(u);
      return [p[0], p[1] - 0.06 - LH, p[2], 0.06 - L.radius];
    });
    for (const z of [-2.4, -0.8, 0.8, 2.4]) spots.push([TRACKS.x - 0.45, TRACKS.y - 0.12 - LH, z, 0.12]);
    const bodies = new THREE.InstancedMesh(body, M.lantern, spots.length);
    const caps = new THREE.InstancedMesh(cap, M.black, spots.length * 2);
    const m4 = new THREE.Matrix4();
    spots.forEach((s, i) => {
      bodies.setMatrixAt(i, m4.makeTranslation(s[0], s[1], s[2]));
      caps.setMatrixAt(i * 2, m4.makeTranslation(s[0], s[1] + 0.005, s[2]));
      caps.setMatrixAt(i * 2 + 1, m4.makeTranslation(s[0], s[1] + LH - 0.005, s[2]));
      H.mesh(new THREE.CylinderGeometry(0.0025, 0.0025, s[3], 4), M.black, [s[0], s[1] + LH + s[3] / 2, s[2]], east);
    });
    bodies.name = 'lanterns_east';
    caps.name = 'lantern_caps_east';
    bodies.castShadow = false;
    H.halves.east.add(bodies, caps);
    H.wind.addSwayer(
      instanceSwayer(
        'lantern_east',
        'lantern',
        spots.map((s, i) => ({ instances: [[bodies, i], [caps, i * 2], [caps, i * 2 + 1]] as Array<[THREE.InstancedMesh, number]>, hinge: [s[0], s[1] + LH, s[2]], hem: [s[0], s[1], s[2]], axis: [0.9 + 0.15 * Math.sin(i * 1.7), 0, 0], side: [0, 0, 0.3], phase: 1.3 + i * 1.9 })),
      ),
    );
  }

  // ================= The cable tray (route C) along the south row, one piece per half, on brackets off the pillars.
  {
    const T = TRAY;
    for (const [half, x0, x1] of [
      ['west', T.x0, SG.mid],
      ['east', SG.mid, T.x1],
    ] as const) {
      const o = { half: half as HalfId };
      H.solid([x0, T.top - T.h, T.z0], [x1, T.top, T.z1], M.rail, `cable_tray_${half}`, 'metal', o);
      // The front lip (keeps a rat on the tray) and the cable bundle along the back half (rubber, its own collider).
      H.solid([x0, T.top, T.z0], [x1, T.top + 0.025, T.z0 + 0.008], M.rail, `cable_tray_lip_${half}`, 'metal', o);
      H.solid([x0, T.top, T.z1 - 0.008], [x1, T.top + 0.05, T.z1], M.rail, `cable_tray_back_${half}`, 'metal', o);
      H.colliders.push(boxFromBounds([x0, T.top, T.cableZ], [x1, T.top + 0.035, T.z1 - 0.008], { tag: `cable_tray_cables_${half}`, surface: 'cloth' }));
      for (const [dz, dy, r] of [
        [0.012, 0.012, 0.011],
        [0.035, 0.013, 0.012],
        [0.024, 0.031, 0.01],
        [0.052, 0.012, 0.009],
      ] as const) {
        const z = T.cableZ + dz;
        H.mesh(new THREE.CylinderGeometry(r, r, x1 - x0, 6), M.black, [(x0 + x1) / 2, T.top + dy, z], { rot: [0, 0, HALF_PI], ...o });
      }
      // Cable ties every metre.
      for (let x = Math.ceil(x0) + 0.5; x < x1; x += 1) H.mesh(new THREE.BoxGeometry(0.012, 0.05, 0.075), M.black, [x, T.top + 0.022, T.cableZ + 0.035], o);
    }
    // Brackets off each pillar face under the tray (an arm and a brace), and a hanger rod at its west end.
    for (let x = 12; x <= 36; x += 4) {
      const o = { half: (x < SG.mid ? 'west' : 'east') as HalfId };
      H.mesh(new THREE.BoxGeometry(0.04, 0.04, SG.pillar - T.z0), M.rail, [x, T.top - T.h - 0.02, (SG.pillar + T.z0) / 2], o);
      const brace = new THREE.BoxGeometry(0.03, 0.03, 0.42);
      H.mesh(brace, M.rail, [x, T.top - T.h - 0.2, (SG.pillar + T.z0) / 2 + 0.06], { rot: [-0.82, 0, 0], ...o });
    }
    // On the cable side, out of the rat's path along the front half.
    H.mesh(new THREE.CylinderGeometry(0.008, 0.008, 3.35 - T.top, 6), M.steelDark, [T.x0 + 0.12, (3.35 + T.top) / 2, T.z1 - 0.02], { half: 'west' });
    H.mesh(new THREE.CylinderGeometry(0.008, 0.008, 3.35 - T.top, 6), M.steelDark, [T.x1 - 0.1, (3.35 + T.top) / 2, T.z1 - 0.02], east);
    // The conduit from the tray's end down into the cabinet (on the cable side, clear of the route's drop).
    H.mesh(new THREE.CylinderGeometry(0.02, 0.02, T.top - T.h - CABINET.h, 8), M.rail, [T.x1 - 0.06, (T.top - T.h + CABINET.h) / 2, T.z1 - 0.03], east);
    // Its doors face the arcade (a prefab's front is +z: turned to face -z).
    H.at('sg_cabinet', (CABINET.x0 + CABINET.x1) / 2, 0, (CABINET.z0 + CABINET.z1) / 2, Math.PI);
  }

  // ================= The roof walkway (route E, M18): deck, kick plates, handrails, hangers, landing, ladder, hatch.
  {
    const W = WALKWAY;
    const top = W.top;
    const zc = (W.z0 + W.z1) / 2;
    H.solid([W.x0, top - 0.04, W.z0], [W.x1, top - 0.015, W.z1], M.steelDark, 'walkway', 'metal', east);
    // The grating's bars across the deck (drawn), the deck's collider at their top.
    for (let x = W.x0 + 0.06; x < W.x1; x += 0.15) H.mesh(new THREE.BoxGeometry(0.014, 0.015, W.z1 - W.z0 - 0.02), M.rail, [x, top - 0.0075, zc], east);
    H.colliders.push(boxFromBounds([W.x0, top - 0.015, W.z0], [W.x1, top, W.z1], { tag: 'walkway_grating', surface: 'metal' }));
    // Side channels (kick plates) along both edges: the north one leaves the landing open.
    const kick = (x0: number, x1: number, z0: number, z1: number): void => void H.solid([x0, top - 0.04, z0], [x1, top + 0.09, z1], M.rail, 'walkway_kick', 'metal', east);
    kick(W.x0, W.x1, W.z1 - 0.012, W.z1);
    kick(W.x0, W.landing.x0, W.z0, W.z0 + 0.012);
    kick(W.landing.x1, W.x1, W.z0, W.z0 + 0.012);
    kick(W.x1 - 0.012, W.x1, W.z0, W.z1);
    kick(W.x0, W.x0 + 0.012, W.z0, W.z1);
    // Handrail posts every metre on both edges, a top and a mid rail, the hangers up to the truss ties.
    for (let x = W.x0 + 0.05; x <= W.x1; x += 1.0) {
      for (const z of [W.z0 + 0.006, W.z1 - 0.006]) {
        if (z < zc && x > W.landing.x0 - 0.05 && x < W.landing.x1 + 0.05) continue;
        H.mesh(new THREE.CylinderGeometry(0.012, 0.012, 1.05, 6), M.steelDark, [x, top + 0.525, z], east);
      }
    }
    for (const y of [top + 0.55, top + 1.05]) {
      H.mesh(new THREE.BoxGeometry(W.x1 - W.x0, 0.025, 0.025), M.steelDark, [(W.x0 + W.x1) / 2, y, W.z1 - 0.006], east);
      for (const [x0, x1] of [
        [W.x0, W.landing.x0],
        [W.landing.x1, W.x1],
      ] as const)
        H.mesh(new THREE.BoxGeometry(x1 - x0, 0.025, 0.025), M.steelDark, [(x0 + x1) / 2, y, W.z0 + 0.006], east);
    }
    const tie = SG.eave - 0.35;
    for (const x of [24, 28, 32, 36]) for (const z of [W.z0 + 0.006, W.z1 - 0.006]) H.mesh(new THREE.CylinderGeometry(0.009, 0.009, tie - (top + 1.05), 6), M.steelDark, [x, (tie + top + 1.05) / 2, z], east);
    // The landing against the north row at the ladder, on two braces to the wall.
    const Ld = W.landing;
    H.solid([Ld.x0, top - 0.04, Ld.z0], [Ld.x1, top, W.z0], M.steelDark, 'walkway_landing', 'metal', east);
    for (let x = Ld.x0 + 0.06; x < Ld.x1; x += 0.15) H.mesh(new THREE.BoxGeometry(0.014, 0.015, W.z0 - Ld.z0), M.rail, [x, top - 0.0075, (Ld.z0 + W.z0) / 2], east);
    H.solid([Ld.x1 - 0.012, top - 0.04, Ld.z0], [Ld.x1, top + 0.09, W.z0], M.rail, 'walkway_kick', 'metal', east);
    for (const x of [Ld.x0 + 0.1, Ld.x1 - 0.1]) H.mesh(new THREE.BoxGeometry(0.03, 0.03, 0.9), M.steelDark, [x, top - 0.38, -3.56], { rot: [0.72, 0, 0], ...east });
    H.mesh(new THREE.BoxGeometry(0.025, 1.05, 0.025), M.steelDark, [Ld.x1 - 0.006, top + 0.525, Ld.z0 + 0.03], east);
    H.mesh(new THREE.BoxGeometry(0.025, 0.025, W.z0 - Ld.z0), M.steelDark, [Ld.x1 - 0.006, top + 1.05, (Ld.z0 + W.z0) / 2], east);
    // The ladder: two rails standing off the N7 shutter (the east rail is route E's pole), rungs, wall brackets.
    const La = LADDER;
    for (const x of [La.x0, La.x1]) {
      H.mesh(new THREE.CylinderGeometry(La.r, La.r, La.top, 10), M.rail, [x, La.top / 2, La.z], { cast: true, ...east });
      H.colliders.push({ shape: 'cylinder', pos: [x, top / 2, La.z], halfHeight: top / 2, radius: La.r, tag: 'walkway_ladder', surface: 'metal' });
    }
    for (let y = 0.3; y < La.top - 0.2; y += 0.3) H.mesh(new THREE.CylinderGeometry(0.013, 0.013, La.x1 - La.x0 - 0.02, 6), M.rail, [(La.x0 + La.x1) / 2, y, La.z], { rot: [0, 0, HALF_PI], ...east });
    for (const y of [0.9, 2.4, 3.6, 4.6]) for (const x of [La.x0, La.x1]) H.mesh(new THREE.BoxGeometry(0.03, 0.03, SG.front - Math.abs(La.z)), M.steelDark, [x, y, -(SG.front + Math.abs(La.z)) / 2], east);
    // The hatch ladder at the east end up to a hatch in the glass roof (the rooftops link), and the hatch's frame.
    const hx = W.hatchX;
    const roofAt = roofY(zc);
    for (const z of [W.z0 + 0.12, W.z1 - 0.12]) H.mesh(new THREE.CylinderGeometry(0.016, 0.016, roofAt - top + 0.3, 8), M.rail, [hx, (roofAt + top + 0.3) / 2, z], east);
    for (let y = top + 0.3; y < roofAt; y += 0.3) H.mesh(new THREE.CylinderGeometry(0.012, 0.012, W.z1 - W.z0 - 0.24, 6), M.rail, [hx, y, zc], { rot: [HALF_PI, 0, 0], ...east });
    const slope = Math.atan2(SG.ridge - SG.eave, SG.wall);
    for (const [w, d, dx, dz] of [
      [0.9, 0.06, 0, -0.42],
      [0.9, 0.06, 0, 0.42],
      [0.06, 0.9, -0.42, 0],
      [0.06, 0.9, 0.42, 0],
    ] as const)
      H.mesh(new THREE.BoxGeometry(w, 0.08, d), M.housing, [hx + dx, roofY(zc + dz) - 0.02, zc + dz], { rot: [-slope, 0, 0], ...east });
    // Caged work lamps on the north rail every 4 m (the worker checks the roof lights by them).
    for (const x of [24.5, 28.0, 32.5, 36.5]) {
      H.mesh(new THREE.SphereGeometry(0.035, 10, 8), work, [x, top + 0.75, W.z0 + 0.05], { receive: false, ...east });
      H.mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.1, 6, 1, true), M.steelDark, [x, top + 0.75, W.z0 + 0.05], east);
      H.mesh(new THREE.BoxGeometry(0.02, 0.12, 0.05), M.steelDark, [x, top + 0.69, W.z0 + 0.02], east);
    }
    // P3-034: bulkhead lamps on the south row's upper wall across from the hooks: a steel back plate, a frosted oval glass
    // (the warm emissive the work lamps use) under two cage bars, a conduit stub up into the wall. Their light is a bake fill.
    for (const [x, y, zw] of SOUTH_WALL_LAMPS) {
      const glass = new THREE.SphereGeometry(0.05, 12, 8);
      glass.scale(1.5, 1, 0.7);
      H.mesh(new THREE.BoxGeometry(0.19, 0.13, 0.02), M.steelDark, [x, y, zw - 0.01], east);
      H.mesh(glass, work, [x, y, zw - 0.045], { receive: false, ...east });
      for (const dy of [-0.025, 0.025]) H.mesh(new THREE.BoxGeometry(0.17, 0.008, 0.008), M.steelDark, [x, y + dy, zw - 0.082], east);
      H.mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.3, 6), M.steelDark, [x + 0.07, y + 0.21, zw - 0.012], east);
    }
    // P3-034 M18's part spots: junction boxes the walkway cannot reach (colliders: a part lies on each; a swing that hits one
    // bounces). Two hang on conduit drops from the truss ties out over the arcade, one is bracketed to a tie's side by its hook.
    for (const [k, p] of Object.entries(ROOF_PARTS)) {
      const c = p.box.c;
      const s = p.box.s;
      const top = c[1] + s[1] / 2;
      H.solid([c[0] - s[0] / 2, c[1] - s[1] / 2, c[2] - s[2] / 2], [c[0] + s[0] / 2, top, c[2] + s[2] / 2], M.housing, `roof_part_${k}`, 'metal', east);
      // A lid seam, a cable gland under it and a small yellow warning label on the face toward the walkway.
      H.mesh(new THREE.BoxGeometry(s[0] + 0.006, 0.008, s[2] + 0.006), M.steelDark, [c[0], top - 0.012, c[2]], east);
      H.mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.03, 6), M.black, [c[0], c[1] - s[1] / 2 - 0.015, c[2]], east);
      H.mesh(new THREE.BoxGeometry(s[0] * 0.45, s[1] * 0.35, 0.003), label, [c[0], c[1] - 0.005, c[2] - s[2] / 2 - 0.002], east);
      if (p.mount === 'drop') {
        // A grey steel conduit from the tie's underside to the box (off the box's back half, so the part lies clear of it).
        const len = TIE_Y - top;
        const z = c[2] + s[2] * 0.3;
        H.mesh(new THREE.CylinderGeometry(0.011, 0.011, len, 8), M.steelDark, [c[0], top + len / 2, z], { cast: true, ...east });
        H.mesh(new THREE.BoxGeometry(0.05, 0.02, 0.05), M.steelDark, [c[0], TIE_Y - 0.01, z], east);
        H.colliders.push({ shape: 'cylinder', pos: [c[0], top + len / 2, z], halfHeight: len / 2, radius: 0.012, tag: `roof_part_${k}_conduit`, surface: 'metal' });
      } else {
        // An arm off the tie's east face over to the box, and a strap down its east end to the box.
        const x0 = 36.025;
        const x1 = c[0] + s[0] / 2 - 0.012;
        H.mesh(new THREE.BoxGeometry(x1 - x0 + 0.012, 0.012, 0.03), M.steelDark, [(x0 + x1) / 2, TIE_Y - 0.006, c[2]], east);
        H.mesh(new THREE.BoxGeometry(0.012, TIE_Y - top, 0.03), M.steelDark, [x1, (TIE_Y + top) / 2, c[2]], east);
      }
    }
    // P3-034: the roof vent on the landing (Ginko's "Down, behind the vent"): a galvanised fan box on four angle legs (the rat
    // tucks in under it), louvres on its south face, a square duct from its back into the north wall.
    {
      const V = ROOF_VENT;
      const y0 = top + V.under;
      const y1 = y0 + V.h;
      H.solid([V.x0, y0, V.z0 + 0.02], [V.x1, y1, V.z1], M.housing, 'roof_vent', 'metal', east);
      for (const x of [V.x0 + 0.015, V.x1 - 0.015]) {
        for (const z of [V.z0 + 0.035, V.z1 - 0.015]) {
          H.mesh(new THREE.BoxGeometry(0.02, V.under, 0.02), M.steelDark, [x, top + V.under / 2, z], east);
          H.colliders.push(boxFromBounds([x - 0.01, top, z - 0.01], [x + 0.01, y0, z + 0.01], { tag: 'roof_vent_leg', surface: 'metal' }));
        }
      }
      for (let y = y0 + 0.05; y < y1 - 0.03; y += 0.045) H.mesh(new THREE.BoxGeometry(V.x1 - V.x0 - 0.05, 0.012, 0.02), M.steelDark, [(V.x0 + V.x1) / 2, y, V.z1 + 0.006], { rot: [0.5, 0, 0], ...east });
      H.mesh(new THREE.BoxGeometry(0.2, 0.18, -SG.front - V.z0 + 0.02), M.housing, [(V.x0 + V.x1) / 2, y1 - 0.1, (V.z0 - SG.front) / 2], east);
    }
  }

  // ================= Past the east exit: the elevated railway over the street.
  {
    const T = TRACKS;
    H.mesh(new THREE.BoxGeometry(0.8, T.h, 16), M.steelDark, [T.x, T.y + T.h / 2, 0], { receive: false, ...east });
    for (const y of [T.y, T.y + T.h]) H.mesh(new THREE.BoxGeometry(1.0, 0.06, 16), M.steelDark, [T.x, y, 0], { receive: false, ...east });
    for (const z of T.zCols) H.mesh(new THREE.BoxGeometry(0.4, T.y, 0.4), M.steelDark, [T.x, T.y / 2, z], { receive: false, ...east });
  }

  // ================= Bake fills by night (render only: no gem, no probes, no GPU cost).
  if (night) {
    const F = EAST_LOOK.fills;
    const g = H.halves.east;
    addBakeFill(g, [PACHINKO_DOOR_X, 2.45, -3.2], { color: 0xffc060, intensity: F.marquee, distance: 3.2, decay: 1.6 }, 'fill_pachinko_marquee');
    addBakeFill(g, [PACHINKO_DOOR_X, 1.0, -3.4], { color: 0xffe2c0, intensity: F.doors, distance: 2.6, decay: 1.7 }, 'fill_pachinko_doors');
    addBakeFill(g, [KOBAN.lamp[0], KOBAN.lamp[1] - 0.15, KOBAN.lamp[2] - 0.3], { color: 0xff3a24, intensity: F.kobanRed, distance: 2.2, decay: 1.7 }, 'fill_koban_red');
    addBakeFill(g, [(KOBAN.x0 + KOBAN.x1) / 2, 1.2, KOBAN.z0 - 0.5], { color: 0xdceeff, intensity: F.kobanFront, distance: 2.8, decay: 1.7 }, 'fill_koban_front');
    for (const x of [24.5, 28.0, 32.5, 36.5]) addBakeFill(g, [x, WALKWAY.top + 0.7, WALKWAY.z0 + 0.15], { color: 0xffd49a, intensity: F.work, distance: 2.4, decay: 1.7 }, `fill_walkway_${x}`);
    for (const [x, y, zw] of SOUTH_WALL_LAMPS) addBakeFill(g, [x, y - 0.05, zw - 0.25], { color: 0xffc888, intensity: F.wall, distance: F.wallReach, decay: 1.5 }, `fill_south_wall_${x}`);
    addBakeFill(g, [TRACKS.x - 1.5, 1.6, 0], { color: 0xff9a5a, intensity: F.street, distance: 6, decay: 1.5 }, 'fill_gadoshita_street');
    const mid = eastLineAt(0.5);
    addBakeFill(g, [mid[0], mid[1] - 0.4, mid[2]], { color: 0xff5030, intensity: F.line, distance: 2.6, decay: 1.7 }, 'fill_lantern_line_east');
  }

  // ================= The automatic doors at run time.
  const door = new AutoDoor(PACHINKO_DOOR);
  let api: RegionPhysicsApi | null = null;
  let lastBy: string | null = null;
  /** The marquee chase: the two bulb sets swap every 1 / rate s with a soft edge (each set's emissive level). */
  const bulbLevels = (t: number, level: number): [number, number] => {
    const ph = 0.5 + 0.5 * Math.sin(t * Math.PI * EAST_LOOK.bulbs.rate);
    const k = Math.min(1, Math.max(0, (ph - 0.25) / 0.5));
    const B = EAST_LOOK.bulbs;
    return [(B.off + (B.on - B.off) * k) * level, (B.off + (B.on - B.off) * (1 - k)) * level];
  };
  const leafM = new THREE.Matrix4();
  const leafTurn = new THREE.Matrix4().makeRotationY(Math.PI);
  const applyPanels = (open: number): void => {
    panels.forEach((p, i) => {
      leafM.makeTranslation(p.x0 + p.dir * P.slide * open, panelH / 2 + 0.01, zN(P.glassZ) + p.dir * 0.006);
      if (p.dir > 0) leafM.multiply(leafTurn);
      leafFrames.setMatrixAt(i, leafM);
      leafGlass.setMatrixAt(i, leafM);
    });
    leafFrames.instanceMatrix.needsUpdate = true;
    leafGlass.instanceMatrix.needsUpdate = true;
  };
  // The fixed panes after the two leaves (written once).
  panes.forEach((m, i) => leafGlass.setMatrixAt(2 + i, m));
  // Culled as a whole: the bounds of both leaves shut (and the panes), grown by the slide (they stay inside it open).
  applyPanels(0);
  for (const m of [leafFrames, leafGlass]) {
    m.computeBoundingSphere();
    if (m.boundingSphere) m.boundingSphere.radius += P.slide;
  }
  return {
    explicitCards: [hallMat, M.kobanGlow],
    onPhysics: (a) => {
      api = a;
      door.reset();
      applyPanels(0);
    },
    stepActors: (dt, humans, rat) => {
      const s = door.step(dt, humans, rat);
      applyPanels(s.open);
      if (s.by) lastBy = s.by;
      if (s.changed && api) {
        if (s.changed === 'open') api.removeStatics('pachinko_doors');
        else api.addStatics(doorColliders);
        const pos: Vec3Tuple = [PACHINKO_DOOR_X, 1.0, zN(P.glassZ)];
        api.bus.emit('world:door', { id: PACHINKO_DOOR.id, open: s.changed === 'open', by: s.by ?? lastBy ?? 'none', pos });
        api.bus.emit('sfx:play', { id: 'sfx_door_auto_slide', pos, gain: 0.7 });
        if (s.changed === 'shut') lastBy = null;
      }
    },
    update: () => undefined,
    bulbs: { sets: bulbSets, color: 0x3a2a0a, glow: 0xffc860, roughness: 0.3, levels: (t, level) => bulbLevels(t, level) },
    debug: () => ({ id: PACHINKO_DOOR.id, open: +door.open.toFixed(3), passable: door.passable, holder: door.holder, opens: door.opens }),
  };
}

/** Maps a plane's UVs (0..1) onto the picture's crop: u0 + u * du across, v from v0 to v1. */
function cropUV(g: THREE.PlaneGeometry, u0: number, du: number, v0: number, v1: number): THREE.PlaneGeometry {
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  for (let k = 0; k < uv.count; k++) uv.setXY(k, u0 + uv.getX(k) * du, v0 + uv.getY(k) * (v1 - v0));
  uv.needsUpdate = true;
  return g;
}

/** Mirrors a plane's uv across (u to the crop's other end), for a face turned the other way. */
function flipU(g: THREE.PlaneGeometry): THREE.PlaneGeometry {
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  let lo = Infinity;
  let hi = -Infinity;
  for (let k = 0; k < uv.count; k++) {
    lo = Math.min(lo, uv.getX(k));
    hi = Math.max(hi, uv.getX(k));
  }
  for (let k = 0; k < uv.count; k++) uv.setX(k, lo + hi - uv.getX(k));
  uv.needsUpdate = true;
  return g;
}

/** Merges plain box geometries (non indexed attributes alike) into one. */
function mergeBoxes(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  let base = 0;
  for (const g of list) {
    const p = g.getAttribute('position') as THREE.BufferAttribute;
    const n = g.getAttribute('normal') as THREE.BufferAttribute;
    const u = g.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      pos.push(p.getX(i), p.getY(i), p.getZ(i));
      nor.push(n.getX(i), n.getY(i), n.getZ(i));
      uv.push(u.getX(i), u.getY(i));
    }
    const ix = g.getIndex();
    if (ix) for (let i = 0; i < ix.count; i++) idx.push(base + ix.getX(i));
    base += p.count;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  out.setIndex(idx);
  return out;
}
