import type { Vec3Tuple } from '../../../core/events';
import type { CatSpawn } from '../../../actors/cat/cat';
import type { BalanceLine } from '../../../systems/balance';
import type { Climbable } from '../../../systems/climb';
import type { HideSpot } from '../../../systems/hide';
import type { FlowZone } from '../../../systems/water';
import type { SignSpec } from '../../signage/draw';
import { baitSpot } from '../../../actors/ai/humanWork';

/**
 * The back alley (regions.json "back_alley", P2-022) in meters: pure data shared by the build, the unit tests and the
 * verify scripts. x runs west (0, the arcade's back) to east (25, the street), z north (-1.5, the backs of the arcade's
 * shops) to south (+1.5, the apartment block), y up. The alley is 3 m wide and about 10 m tall: a vertical route.
 *
 *   west end: the arcade's back service step (a dry concrete landing 0.2 m up across the whole width, arcade_back)
 *   north wall (arcade backs): the AC stack (AC1 on blocks, AC2 on a bracket over it, AC3 high up), gas meters, the
 *     Hotaru Ramen kitchen's back door on its stoop under the sodium lamp, the police junction box, trash bags, the drain
 *     culvert (drain_entrance, down to the den), the roof ladder
 *   south wall (apartments): the low gas pipe along the wall foot, the meter box, AC4 on a bracket, the beer crate stack
 *     (cat_crate), the broken vent (denki_vent, Denki's workshop), the external steel stairs to the second floor
 *   across: the laundry line, from the top of AC2 diagonally over the alley to the top of AC4, clothes hanging under it
 *   east end: the curb down to the street (street_end); in heavy rain the flood pours off it there
 */
export const BA = {
  x0: 0,
  x1: 25,
  /** Wall faces. */
  zN: -1.5,
  zS: 1.5,
  /** Wall heights: the arcade backs (two floors) and the apartment block (three floors and a parapet). */
  hN: 7.4,
  hS: 9.6,
  /** Where the alley floor ends at the curb down to the street. */
  curbX: 24.0,
  /** The street is this far under the alley floor. */
  street: -0.12,
} as const;

const HALF_PI = Math.PI / 2;

/** The arcade's back service landing at the west end (dry, over the flood). */
export const WEST_LANDING = { x0: 0, x1: 1.25, top: 0.2 } as const;
/** The arcade's back door in the west wall (ajar, warm light inside). */
export const ARCADE_DOOR = { z0: -0.55, z1: 0.35, h: 2.0 } as const;

/**
 * AC units (outdoor units: a steel housing, a fan grille on the front, the coil guard on the west side). Each is a box
 * against its wall (x0..x1, y0..y1, depth d from the wall).
 *   AC1 stands on two concrete blocks against the north wall; AC2 hangs on a steel bracket over AC1's east half, its west
 *   side 0.5 m in from AC1's (AC1's top is a step); AC3 is high on the wall (out of reach, its LEDs light the stack); AC4
 *   hangs on a bracket on the south wall and takes the laundry line's south end.
 */
export interface AcUnit {
  id: string;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  d: number;
  /** -1 north wall (front faces +z), +1 south wall (front faces -z). */
  row: -1 | 1;
}
export const AC_DEPTH = 0.33;
export const AC1: AcUnit = { id: 'ac1', x0: 1.25, x1: 2.05, y0: 0.1, y1: 0.7, d: AC_DEPTH, row: -1 };
export const AC2: AcUnit = { id: 'ac2', x0: 1.75, x1: 2.55, y0: 0.98, y1: 1.4, d: AC_DEPTH, row: -1 };
export const AC3: AcUnit = { id: 'ac3', x0: 2.9, x1: 3.7, y0: 2.92, y1: 3.36, d: AC_DEPTH, row: -1 };
export const AC4: AcUnit = { id: 'ac4', x0: 5.5, x1: 6.3, y0: 0.98, y1: 1.4, d: AC_DEPTH, row: 1 };
/**
 * P3-029: AC5 hangs on a bracket on the north wall just east of the kitchen's stoop, straight across the alley from AC4 (the
 * Thread-Line course swings from AC4's top to its top under the line set's hooks, and zips back from it).
 */
export const AC5: AcUnit = { id: 'ac5', x0: 5.8, x1: 6.6, y0: 0.98, y1: 1.4, d: AC_DEPTH, row: -1 };
export const AC_UNITS: readonly AcUnit[] = [AC1, AC2, AC3, AC4, AC5];
/** The wall side z range of a unit (min, max). */
export const acZ = (u: AcUnit): [number, number] => (u.row < 0 ? [BA.zN, BA.zN + u.d] : [BA.zS - u.d, BA.zS]);

/** The south wall's low steel meter box under AC4's west side: Route B jumps onto it off the gas pipe. */
export const METER_BOX = { x0: 5.0, x1: 5.5, z0: 1.18, z1: BA.zS, top: 0.3 } as const;

/** The gas pipe along the foot of the south wall (Route B's balance line): over the west landing to the meter box. */
export const GAS_PIPE = { x0: 0.95, x1: 5.1, y: 0.178, z: 1.42, r: 0.025 } as const;

/** The kitchen back door (north wall) on its concrete stoop, the sodium lamp over it. */
export const KITCHEN_DOOR = { x0: 4.6, x1: 5.5, h: 2.0, stoop: { x0: 4.4, x1: 5.7, z1: -1.05, top: 0.18 } } as const;
export const KITCHEN_DOOR_X = (KITCHEN_DOOR.x0 + KITCHEN_DOOR.x1) / 2;

/**
 * The beer crate stack against the south wall east of AC4 (cat_crate): two columns of two crates, set long side out from
 * the wall (P2-025: 46 cm deep, so a rat can pass the M05 cat curled against the wall along the stack's front edge).
 */
export const CRATES = { x0: 6.32, x1: 7.12, z0: 1.02, z1: 1.48, h: 0.36, rows: 2 } as const;
/** The stack's top: the crates plus the flattened cardboard laid over them. */
export const CRATE_TOP = CRATES.h * CRATES.rows + 0.006;

/**
 * The concrete ledge (an old AC pad) under the broken vent east of the crates, and the vent in the wall over it. As deep as
 * the crate stack (P2-025), so the step down off the crates' front edge lands on it.
 */
export const VENT_SILL = { x0: 7.14, x1: 7.76, z0: 1.02, top: 0.64 } as const;
export const VENT = { x: 7.45 } as const;

/** The police junction box on the north wall (a grey box on a conduit, the blue tag). */
export const JUNCTION_BOX = { x0: 8.0, x1: 8.5, y0: 0.95, y1: 1.55, d: 0.18 } as const;

/** The drain culvert in the foot of the north wall (drain_entrance, down to the den's drain_exit). */
export const CULVERT = { x: 12.5 } as const;

/**
 * External steel stairs on the south wall: a lower flight rising east from the floor to a landing at 1.44 m, an upper
 * flight on to the second floor door landing at 2.88 m. 8 risers of 0.18 m, treads 0.25 m, 0.75 m wide.
 */
export const STAIRS = { x0: 9.6, run: 0.25, rise: 0.18, steps: 8, z0: 0.75, landing: { x0: 11.6, x1: 12.8 }, top: { x0: 14.8, x1: 15.8 } } as const;
export const STAIR_LANDING_Y = STAIRS.rise * STAIRS.steps;

/**
 * P5-018: the koban's old exhaust vent low in the north wall near the street end (a louvred steel vent, render only: the link to
 * koban.exit_vent through conn_koban_alley hands over on its anchor, `koban_vent`), and its draw scale.
 */
export const KOBAN_VENT = { x: 18.8, scale: 1.3 } as const;

/** The steel ladder up the north wall to the roof (roof_ladder, link rooftops). */
export const ROOF_LADDER = { x: 21.5, w: 0.42, top: 7.4 } as const;

/**
 * The laundry line: a cotton rope about 3 cm wide strung from the top of AC2 (north) diagonally across the alley to the
 * top of AC4 (south) at about 1.4 m. It lies on each unit's top for its first and last stretch (so the rat walks onto it
 * from the unit) and sags 7 cm in the middle of the span.
 */
export const LAUNDRY = {
  radius: 0.015,
  /** The line's centre sits this far over the AC tops where it lies on them (its top is 1.8 cm over the unit). */
  lift: 0.003,
  from: [2.0, -1.45] as [number, number],
  to: [6.05, 1.45] as [number, number],
  sag: 0.07,
} as const;

const lineY = AC2.y1 + LAUNDRY.lift;
const lerp2 = (a: [number, number], b: [number, number], u: number): [number, number] => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
/** Where the line leaves AC2's front (north unit) and reaches AC4's front (south unit), as fractions along it. */
const uLeave = (BA.zN + AC2.d - LAUNDRY.from[1]) / (LAUNDRY.to[1] - LAUNDRY.from[1]);
const uReach = (BA.zS - AC4.d - LAUNDRY.from[1]) / (LAUNDRY.to[1] - LAUNDRY.from[1]);
export const LAUNDRY_SPAN = { uLeave, uReach } as const;

/** The laundry line's centre at fraction `u` along it (0 on AC2, 1 on AC4). Level over the units, sagging between them. */
export function laundryAt(u: number): Vec3Tuple {
  const [x, z] = lerp2(LAUNDRY.from, LAUNDRY.to, u);
  const k = u <= uLeave || u >= uReach ? 0 : (u - uLeave) / (uReach - uLeave);
  return [x, lineY - LAUNDRY.sag * 4 * k * (1 - k), z];
}

/** The line as a polyline: the stretch on AC2, the sagging span in `n` pieces, the stretch on AC4. */
export function laundryPoints(n = 14): Vec3Tuple[] {
  const us = [0, uLeave];
  for (let i = 1; i < n; i++) us.push(uLeave + ((uReach - uLeave) * i) / n);
  us.push(uReach, 1);
  return us.map((u) => laundryAt(u));
}

/**
 * Clothes pegged on the line: [fraction along the line, kind, colour, drop below the line (m)]. Shirts, towels, a pair
 * of trousers and socks; their hems stay over 0.85 m so the line reads from rat height and the rat's drop to the crates
 * is clear.
 */
export const CLOTHES: ReadonlyArray<{ u: number; kind: 'shirt' | 'towel' | 'trousers' | 'socks' | 'tshirt'; color: number; drop: number }> = [
  { u: 0.2, kind: 'towel', color: 0xd8c8a8, drop: 0.42 },
  { u: 0.31, kind: 'shirt', color: 0x6a8aa8, drop: 0.5 },
  { u: 0.42, kind: 'socks', color: 0xe8e0d0, drop: 0.14 },
  { u: 0.5, kind: 'trousers', color: 0x3a3e4a, drop: 0.52 },
  { u: 0.62, kind: 'tshirt', color: 0xc8402e, drop: 0.4 },
  { u: 0.73, kind: 'towel', color: 0x4a7a6a, drop: 0.38 },
];

export const BACK_ALLEY_BALANCE: BalanceLine[] = [
  // The laundry line: cotton rope, quiet under the paws. Strung taut (the drawn rope is the line itself).
  { id: 'laundry_line', points: laundryPoints(), radius: LAUNDRY.radius, surface: 'cloth' },
  // The gas pipe along the south wall's foot: painted steel, every step rings.
  {
    id: 'gas_pipe',
    points: [
      [GAS_PIPE.x0, GAS_PIPE.y, GAS_PIPE.z],
      // The line ends at the meter box's face (the drawn pipe runs on into the box): the rat is driven along a line without
      // collisions, so it must never lead into a solid.
      [METER_BOX.x0 - 0.04, GAS_PIPE.y, GAS_PIPE.z],
    ],
    radius: GAS_PIPE.r,
    surface: 'metal',
  },
];

/**
 * Climbable faces: the coil guards and refrigerant pipes up the west side of AC1 (from the landing) and AC2 (from AC1's
 * top), the bracket upright and pipes up AC4's west side (from the meter box), and the bath towel hung over AC4's east
 * side from the laundry line's tie (from the crate stack: the way back up).
 */
const acSide = (u: AcUnit, fromY: number, kind: Climbable['kind'] = 'pipe'): Climbable => {
  const [z0, z1] = acZ(u);
  return { id: `${u.id}_side`, kind, base: [u.x0, fromY, (z0 + z1) / 2], normal: [-1, 0], halfWidth: (z1 - z0) / 2 - 0.035, height: u.y1 - fromY };
};
export const TOWEL_AC4 = { x: AC4.x1, z: (BA.zS - AC4.d + BA.zS) / 2, w: 0.3, color: 0xc8a050 } as const;
export const BACK_ALLEY_CLIMBABLES: Climbable[] = [
  acSide(AC1, WEST_LANDING.top),
  acSide(AC2, AC1.y1),
  acSide(AC4, METER_BOX.top),
  { id: 'towel_ac4', kind: 'cloth', base: [TOWEL_AC4.x, CRATE_TOP, TOWEL_AC4.z], normal: [1, 0], halfWidth: TOWEL_AC4.w / 2 - 0.03, height: AC4.y1 - CRATE_TOP },
  // P4-019: the steel roof ladder up the north wall (the rat climbs the wall behind its rungs, 16 cm off it), mantled onto
  // the wall's top, where the link to the rooftops fires (`linkAt`).
  { id: 'roof_ladder', kind: 'pipe', base: [ROOF_LADDER.x, 0, BA.zN], normal: [0, 1], halfWidth: ROOF_LADDER.w / 2 - 0.04, height: BA.hN },
];

// ---- Water (heavy rain and storm) -------------------------------------------------------------------------------------

/** The flood: 3 cm of dark water running east along the whole alley floor and off the curb into the street. */
export const FLOOD = { depth: 0.03, strength: 0.5, x0: WEST_LANDING.x1, x1: BA.curbX + 0.05, sweepFrom: BA.curbX - 0.3 } as const;

/** The alley floor's flow zone in heavy rain and storm: swept off the curb, the rat climbs out on the stairs' first step. */
export const FLOOD_ZONE: FlowZone = {
  id: 'alley_flood',
  shape: { kind: 'box', min: [FLOOD.x0, BA.zN], max: [FLOOD.x1, BA.zS] },
  floorY: 0,
  depth: FLOOD.depth,
  dir: [1, 0],
  strength: FLOOD.strength,
  sweep: { min: [FLOOD.sweepFrom, BA.zN], max: [FLOOD.x1, BA.zS], anchor: 'w_reset' },
};

/** True when the weather floods the alley floor. */
export const floods = (weather: string): boolean => weather === 'heavy_rain' || weather === 'storm';

// ---- Chapter 2 (P3-029): the Thread-Line test course (M18) ---------------------------------------------------------------

/**
 * AC5's line set: its insulated pipe pair runs up the north wall from the unit and across the alley on a galvanised steel
 * angle (the messenger) to the apartment wall, `y` its underside, at `x` (straight over AC4's top east of the laundry line's
 * tie and over AC5's middle). Denki screwed two eyes into the angle (the hooks, P3-017 `HookPoint`): `south` over the gap
 * 0.85 m out from AC4's front, `north` the same out from AC5's, each a screw eye `HOOK_DROP` under the angle.
 */
export const AC_BRIDGE = { x: 6.2, y: 2.8, w: 0.045 } as const;
export const HOOK_DROP = 0.057;
export const COURSE_HOOKS = [
  { id: 'hook_ac_s', z: 0.45 },
  { id: 'hook_ac_n', z: -0.45 },
] as const;
/** P4-056: a jump off either course hook is meant for the unit across (the swing assist holds it until the swing can get there). */
export const COURSE_HOOK_LAND = 'far' as const;
export const HOOK_Y = AC_BRIDGE.y - HOOK_DROP;

/**
 * The second laundry line (M18's zip line, "zip along the laundry line"): a thin nylon line strung from a wall hook over
 * AC5's west end down across the alley, over the first laundry line, to a hook on the apartment wall over the arcade's back
 * landing. Standing on AC5's top under its high end the gadget hangs Haru from it; he slides down the alley toward the
 * arcade's back door and drops off its last 0.25 m onto the dry landing (P4-056, Anmol 2026-10-27: the zip carries him
 * forward, it no longer ends back at the vent where the course began). A slight sag (`sag`) in the middle.
 */
export const LAUNDRY_ZIP = {
  from: [6.0, 2.55, BA.zN + 0.025] as Vec3Tuple,
  to: [0.35, 0.66, BA.zS - 0.025] as Vec3Tuple,
  radius: 0.004,
  sag: 0.03,
  color: 0xd8d2c4,
} as const;

/** The zip line as a polyline (`n` pieces, the sag in the middle). */
export function laundryZipPoints(n = 8): Vec3Tuple[] {
  const { from: a, to: b, sag } = LAUNDRY_ZIP;
  const out: Vec3Tuple[] = [];
  for (let i = 0; i <= n; i++) {
    const u = i / n;
    out.push([a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u - sag * 4 * u * (1 - u), a[2] + (b[2] - a[2]) * u]);
  }
  return out;
}

// ---- Chapter 2 (P3-029): M16 "White Vans" at dusk -----------------------------------------------------------------------

/**
 * The Kujo Pest Control van (M16, dusk): a white light van parked in the street past the alley's end barrier, nose in toward
 * the mouth just north of the street lamp, angled a touch south. Now and then the driver noses it round toward the north
 * wall and backs it off again (`turn` rad about its rear axle, `axle` m in from the back) with the headlights up: the beams
 * sweep the alley's east half from its south side to the north wall and back (a light motion sweep card, and a stealth light
 * the gem reads while it shines, `VAN_BEAM`). `nose` is the front bumper's centre on the street, `yaw` the way the nose
 * points at rest.
 */
export const PEST_VAN = { nose: [26.2, BA.street, -0.25] as Vec3Tuple, yaw: -Math.PI / 2 + 0.06, length: 4.0, width: 1.7, height: 1.95, axle: 0.8, turn: 0.24 } as const;

/**
 * The van's beams as stealth sees them (P3-029): one spot at the alley mouth just inside the end barrier (the shadow rays
 * start there; the barrier is a collider), aimed down the alley along the van's heading. Candela at the pass's full strength,
 * its cone (half angle, rad), penumbra and reach. The pass runs `every` (s) apart, `dur` long.
 */
export const VAN_BEAM = { at: [25.45, 0.55, -0.2] as Vec3Tuple, cd: 220, angle: 0.3, penumbra: 0.6, distance: 15, decay: 1.5, every: { min: 14, max: 22, dur: 6, seed: 1607 } } as const;

/**
 * Four pup nests (M16 gathers them, `pup_nest_1..4`, P3-016 `pupLine`): shredded paper nests under the stairs' lower flight,
 * tucked behind the trash bags' west end, inside a beer crate lying on its side by the north wall, and under the gas meters.
 * `at` is the nest's centre on its floor; the pup sits on it.
 */
export const PUP_NESTS: ReadonlyArray<{ id: string; label: string; at: Vec3Tuple; yaw: number }> = [
  { id: 'pup_nest_1', label: 'under the stairs', at: [10.95, 0.012, 1.27], yaw: -HALF_PI },
  { id: 'pup_nest_2', label: 'behind the trash bags', at: [8.93, 0.012, -1.3], yaw: HALF_PI },
  { id: 'pup_nest_3', label: 'in a beer crate', at: [14.35, 0.026, -1.31], yaw: 0 },
  { id: 'pup_nest_4', label: 'by the gas meters', at: [3.4, 0.012, -1.3], yaw: 0.2 },
];
/** The beer crate on its side round nest 3 (opening to the alley, +z). */
export const NEST_CRATE = { x: 14.35, z: -1.3 } as const;

/**
 * Bait spots and the exterminators' lanes (M16, P3-031 spawns the men; P3-012 route work `bait`): each spot is where a man
 * kneels facing the wall (`yaw`), and his box goes down under his left hand (`baitSpot`). Two lanes up the alley from the
 * street end: the north lane past the culvert to the trash corner, the south lane along the apartments to the stairs and the
 * meter box. `laid` spots already have a box from the van's first visit (with a collider).
 */
export const BAIT_SPOTS: ReadonlyArray<{ id: string; at: Vec3Tuple; yaw: number; laid?: boolean }> = [
  { id: 'bait_culvert', at: [13.3, 0, -0.95], yaw: Math.PI },
  { id: 'bait_trash', at: [8.6, 0, -0.9], yaw: Math.PI },
  { id: 'bait_stairs', at: [8.95, 0, 0.95], yaw: 0 },
  { id: 'bait_meter', at: [4.55, 0, 0.95], yaw: 0, laid: true },
  { id: 'bait_street', at: [21.2, 0, 0.95], yaw: 0, laid: true },
];
/** Where the bait box of a spot goes down (the man's left hand in the kneel, P3-012 `baitSpot`). */
export const baitBoxAt = (b: { at: Vec3Tuple; yaw: number }): Vec3Tuple => baitSpot(b.at, b.yaw);
export const PEST_LANES = {
  north: ['pest_n_mouth', 'pest_n_mid', 'bait_culvert', 'pest_n_trash', 'bait_trash'],
  south: ['pest_s_mouth', 'bait_street', 'pest_s_mid', 'bait_stairs', 'pest_s_west', 'bait_meter'],
} as const;

// ---- Anchors -------------------------------------------------------------------------------------------------------------

type Anchor = { pos: Vec3Tuple; yaw: number; pitch?: number };
const A = (x: number, y: number, z: number, yaw: number, pitch?: number): Anchor => ({ pos: [x, y, z], yaw, ...(pitch !== undefined ? { pitch } : {}) });
const stepTop = (i: number): number => STAIRS.rise * (i + 1);
const lineMid = laundryAt(0.5);

/** Every anchor harness/data/regions.json lists for the alley, plus helpers. Yaw 0 faces +z (south). */
export const BACK_ALLEY_ANCHORS: Record<string, Anchor> = {
  /** On the arcade's back landing, facing east down the alley (link shotengai.alley_mouth). */
  arcade_back: A(0.62, WEST_LANDING.top, 0.05, HALF_PI, 0.25),
  /**
   * P7-204: on the same landing near its east edge and north of the door, facing east: M20's cp_alley (a retry or a skip
   * lands here). On arcade_back the arcade's back door, ajar into the alley, stands right behind the rat, so the camera sat
   * behind the door leaf with Haru in the dither.
   */
  arcade_step: A(1.0, WEST_LANDING.top, -0.45, HALF_PI, 0.25),
  /** On the floor in front of the AC stack, facing it. */
  ac_units: A(2.0, 0, -0.55, Math.PI, 0.3),
  trash_bags: A(9.9, 0, -0.6, Math.PI, 0.25),
  /** On the laundry line, half way across (a respawn here starts on the line). */
  laundry_line: A(lineMid[0], lineMid[1] + LAUNDRY.radius, lineMid[2], 0.95),
  /** At the foot of the external stairs, facing up them. */
  stairs: A(STAIRS.x0 - 0.35, 0, 1.12, HALF_PI, 0.25),
  junction_box: A((JUNCTION_BOX.x0 + JUNCTION_BOX.x1) / 2, 0, -0.85, Math.PI, 0.35),
  /** On the vent's ledge, facing the broken vent (the end of M05: Denki's workshop). */
  denki_vent: A(VENT.x, VENT_SILL.top, 1.37, 0, 0.2),
  /** On the beer crates (where the cat sleeps in M05). */
  cat_crate: A(6.52, CRATE_TOP, 1.32, HALF_PI, 0.3),
  /** In front of the drain culvert, coming out of it (link den.drain_exit). */
  drain_entrance: A(CULVERT.x, 0, -1.08, 0, 0.25),
  /** On the kitchen's back stoop, coming out of the door (link ramen_kitchen.back_door_gap). */
  kitchen_back_door: A(KITCHEN_DOOR_X, KITCHEN_DOOR.stoop.top, -1.22, 0, 0.25),
  /** At the foot of the roof ladder, facing it (link rooftops). */
  roof_ladder: A(ROOF_LADDER.x, 0, -1.12, Math.PI, 0.35),
  /** P4-019: the roof ladder's top on the north wall (the link to the rooftops fires here: the ladder is climbed). */
  roof_ladder_top: A(ROOF_LADDER.x, BA.hN, BA.zN - 0.25, Math.PI, 0.3),
  /** On the street past the curb, facing back up the alley. */
  street_end: A(24.55, BA.street, 0.1, -HALF_PI, 0.2),
  /** P5-018: out of the koban's wall vent low in the arcade backs, facing into the alley (link koban.exit_vent through its duct). */
  koban_vent: A(KOBAN_VENT.x, 0, BA.zN + 0.28, 0, 0.2),
  // Helpers (not in regions.json).
  start: A(0.62, WEST_LANDING.top, 0.05, HALF_PI, 0.25),
  /** Where a rat swept off the curb by the flood climbs out: the stairs' first step. */
  w_reset: A(STAIRS.x0 + STAIRS.run / 2, stepTop(0), 1.12, -HALF_PI, 0.3),
  /** Route A: facing AC1's coil guard on the landing, on AC1's top facing AC2's side, on AC2 at the line's start, on AC4. */
  a_ac1: A(WEST_LANDING.x1 - 0.06, WEST_LANDING.top, -1.335, HALF_PI),
  a_ac1_top: A(AC2.x0 - 0.06, AC1.y1, -1.335, HALF_PI),
  a_line_start: A(LAUNDRY.from[0] + 0.06, AC2.y1, -1.405, Math.atan2(LAUNDRY.to[0] - LAUNDRY.from[0], LAUNDRY.to[1] - LAUNDRY.from[1])),
  a_ac4_top: A(6.15, AC4.y1, 1.33, HALF_PI),
  /** Route B: on the landing at the gas pipe's start (facing along it), on the meter box facing AC4's side. */
  b_pipe_start: A(1.05, WEST_LANDING.top, GAS_PIPE.z, HALF_PI),
  b_box: A(METER_BOX.x1 - 0.07, METER_BOX.top, 1.335, HALF_PI),
  /** In the flood (heavy rain): mid alley on the floor, for the push scenario. */
  w_flood: A(14.0, 0, -0.2, HALF_PI, 0.3),
  /**
   * P3-029 route C, the Thread-Line course (M18): on AC4's top east of the laundry line's tie facing the south hook across the
   * alley; on AC5's top where the swing lands; on AC5's top under the zip line's high end.
   */
  c_ac4_hook: A(AC_BRIDGE.x, AC4.y1, 1.31, Math.PI, 0.1),
  c_ac5_top: A(AC_BRIDGE.x, AC5.y1, -1.33, 0, 0.1),
  c_zip_start: A(LAUNDRY_ZIP.from[0], AC5.y1, -1.3, Math.atan2(LAUNDRY_ZIP.to[0] - LAUNDRY_ZIP.from[0], LAUNDRY_ZIP.to[2] - LAUNDRY_ZIP.from[2]), 0.1),
  /** P4-056: on the arcade's back landing where the zip line drops Haru, facing the back door (M18's checkpoint after the ride). */
  c_zip_end: A(0.45, WEST_LANDING.top, 1.05, Math.atan2(0.62 - 0.45, 0.05 - 1.05), 0.15),
  // P3-029 M16 at dusk: the pup nests, the bait spots (where a man kneels) and the exterminators' lane points.
  ...Object.fromEntries(PUP_NESTS.map((n) => [n.id, A(n.at[0], n.at[1], n.at[2], n.yaw, 0.3)])),
  ...Object.fromEntries(BAIT_SPOTS.map((b) => [b.id, A(b.at[0], b.at[1], b.at[2], b.yaw)])),
  pest_n_mouth: A(23.2, 0, -0.45, -HALF_PI),
  pest_n_mid: A(17.5, 0, -0.5, -HALF_PI),
  pest_n_trash: A(11.6, 0, -0.45, -HALF_PI),
  pest_s_mouth: A(23.2, 0, 0.5, -HALF_PI),
  pest_s_mid: A(16.6, 0, 0.45, -HALF_PI),
  pest_s_west: A(7.6, 0, 0.55, -HALF_PI),
  /**
   * P3-031 M16: up the alley by the nests (beat 1's goal and the first checkpoint: on the floor west of the nest crate, facing
   * west down the alley), and the floor in front of the drain culvert (beat 3's goal, the pups gathered behind).
   */
  m16_nests: A(14.95, 0, -0.35, -HALF_PI, 0.25),
  m16_drain_mouth: A(CULVERT.x, 0, -0.35, Math.PI, 0.25),
  // P4-062: M16's restart once the four pups are gathered: 1.5 m west of the drain mouth (out of its 0.8 m reach, so the
  // last steps to the drain are still walked with the line), facing it; the pups stand in the line behind.
  m16_line: A(CULVERT.x - 1.5, 0, -0.35, HALF_PI, 0.25),
  /**
   * P4-031 M27: Mori's walk down the alley (the tail's first stretch), along the south half, clear of the trash bags and the
   * stairs. P4-066: east, from just past the arcade's back step (Haru starts at m27_start below it, 5.6 m behind) to the curb, where he stops at
   * the street end (the hand over to the rooftops' street) 2.5 m from the roof ladder: no walk back to it.
   */
  m27_start: A(2.0, 0, 0.3, HALF_PI, 0.2),
  m27_mori_start: A(7.6, 0, 0.3, HALF_PI),
  m27_mori_mid: A(12.6, 0, 0.35, HALF_PI),
  m27_mori_east: A(18.6, 0, 0.3, HALF_PI),
  m27_mori_curb: A(23.55, 0, 0.3, HALF_PI),
};

/**
 * P4-026 the past era (M24, M28: thirty years ago). The kitten's wicker basket on the kitchen's stoop, east of the door (the
 * broom stands west of it; the bucket is not there yet); where the dogcatcher's van stops at the street end (M28: it parks
 * along the street across the alley's mouth, its back doors to the alley).
 */
export const PAST_BASKET = { x: 5.46, z: -1.29, yaw: 0.4, feetY: 0.1 } as const;
export const PAST_VAN_SPOT = { x: BA.x1 + 2.2, z: 0.2, yaw: 0 } as const;

/**
 * Anchors only the past build has (P4-026): on the basket's blanket, and the van's spot on the street (facing along it).
 * P4-029 (M24): where the old cook steps out of the kitchen door (the floor in front of the stoop, facing the alley) and
 * where he stands looking down the alley toward the trash corner, and the floor in front of the stairs' landing, by the
 * hide spot under the stairs (where young Tetsu leads the kitten).
 */
export const BACK_ALLEY_PAST_ANCHORS: Record<string, Anchor> = {
  kitten_basket: A(PAST_BASKET.x, KITCHEN_DOOR.stoop.top + PAST_BASKET.feetY, PAST_BASKET.z, -HALF_PI, 0.3),
  dogcatcher_van: A(PAST_VAN_SPOT.x, BA.street, PAST_VAN_SPOT.z, PAST_VAN_SPOT.yaw),
  m24_cook_door: A(KITCHEN_DOOR_X, 0, KITCHEN_DOOR.stoop.z1 + 0.28, 0),
  m24_cook_look: A(7.75, 0, -0.45, HALF_PI),
  m24_stairs: A(12.25, 0, 0.42, -HALF_PI, 0.25),
  /**
   * P4-033 M28's flood scene (src/data/cutscenes/M28_flood.json, past night storm): the dogcatcher in the mouth by his van's
   * side (on the street, turned south west into the alley, so the shot from the north gutter sees him lit against it), the same man on the alley floor in front of the stoop facing the basket,
   * and young Tetsu's stand off spot on the arcade's dry back landing (the player is placed there while the shots are in the
   * alley: he is in the den under it).
   */
  m28_cut_catcher_van: A(BA.x1 + 0.2, BA.street, 0.5, -1.2),
  m28_cut_catcher_basket: A(PAST_BASKET.x - 0.04, 0, KITCHEN_DOOR.stoop.z1 + 0.42, Math.PI),
  m28_cut_away: A(0.35, WEST_LANDING.top, 1.0, HALF_PI),
};

/**
 * P4-033 the dogcatcher's van of M28's flood scene (`floodNight.ts`): a light box van of thirty years ago parked along the
 * street across the alley's mouth (`PAST_VAN_SPOT`'s x, facing +z, its sliding door toward the alley; parked at `parkZ`, a
 * little south of the old tyre tracks, so the shot behind it on the street sees all of its back), then pulling away south
 * along the street. `length`, `width`, `height` (m); `leave` the pull away: the acceleration (m/s^2), its top speed (m/s)
 * and where it is gone (z, past the street's end in the dark).
 */
export const FLOOD_VAN = { length: 4.1, width: 1.69, height: 1.92, parkZ: 1.4, leave: { accel: 1.5, top: 5, goneZ: 15 } } as const;

// ---- Stealth data ----------------------------------------------------------------------------------------------------------

export const BACK_ALLEY_HIDE_SPOTS: HideSpot[] = [
  // Between the trash bags against the north wall, and behind the meter box.
  { id: 'hide_trash_bags', kind: 'bag', pos: [9.55, 0, -1.28], radius: 0.18 },
  { id: 'hide_under_stairs', kind: 'under', pos: [11.9, 0, 1.3], radius: 0.2 },
];

/**
 * The sleeping cat's spot on the crates (P2-023 cat): M05 spawns it here (the region itself has none, so free roam is safe).
 * P2-025: curled on the stack's east column against the wall, facing west toward AC4. Its 0.15 m body cylinder leaves the
 * stack's front 15 cm (z 1.02 to 1.17) free: the way past it, close enough that only a sneak keeps it asleep. A light sleeper
 * (`lightSleep` 1.8, loud noises weigh more): along that edge a sneak stays silent, a walk stirs it and a sprint wakes it (as a
 * plain cat a sprint past there only stirred it: wake peak 0.88 of 1.5).
 */
export const ALLEY_CAT: CatSpawn = { id: 'alley_cat', at: [6.84, CRATE_TOP, 1.33], yaw: -HALF_PI, seed: 5, lightSleep: 1.8 };

/** Footprints the clutter scatter must leave alone (x then z). */
export const SCATTER_AVOID: Array<{ min: [number, number]; max: [number, number] }> = [
  { min: [0, BA.zN], max: [WEST_LANDING.x1 + 0.1, BA.zS] },
  { min: [AC1.x0 - 0.05, BA.zN], max: [AC1.x1 + 0.1, BA.zN + AC_DEPTH + 0.1] },
  { min: [KITCHEN_DOOR.stoop.x0 - 0.1, BA.zN], max: [KITCHEN_DOOR.stoop.x1 + 0.1, KITCHEN_DOOR.stoop.z1 + 0.1] },
  { min: [METER_BOX.x0 - 0.05, METER_BOX.z0 - 0.08], max: [VENT_SILL.x1 + 0.05, BA.zS] },
  { min: [STAIRS.x0 - 0.15, STAIRS.z0 - 0.1], max: [STAIRS.top.x1 + 0.1, BA.zS] },
  { min: [CULVERT.x - 0.5, BA.zN], max: [CULVERT.x + 0.5, -0.9] },
  { min: [9.1, BA.zN], max: [10.8, -0.95] },
  { min: [ROOF_LADDER.x - 0.4, BA.zN], max: [ROOF_LADDER.x + 0.4, -1.0] },
  { min: [BA.curbX - 0.2, BA.zN], max: [BA.x1 + 1, BA.zS] },
  // P3-029: the pup nests (and the beer crate round nest 3) and where the bait boxes go down.
  ...PUP_NESTS.map((n) => ({ min: [n.at[0] - 0.32, n.at[2] - 0.3] as [number, number], max: [n.at[0] + 0.32, n.at[2] + 0.3] as [number, number] })),
  ...BAIT_SPOTS.map((b) => {
    const c = baitBoxAt(b);
    return { min: [c[0] - 0.2, c[2] - 0.2] as [number, number], max: [c[0] + 0.2, c[2] + 0.2] as [number, number] };
  }),
];

// ---- Signs -----------------------------------------------------------------------------------------------------------------

export interface PlacedSign {
  id: string;
  spec: SignSpec;
  pos: Vec3Tuple;
  yaw: number;
}

/** Signs. Every text is a word from src/data/signage/words.json (the tests check it). Wall plates face into the alley. */
export const BACK_ALLEY_SIGNS: PlacedSign[] = [
  // The kitchen's back door: staff only, and the kitchen's name plate. P7-278: the staff only plate was inside the door's
  // slab (a plate's 4.5 cm frame cannot sit on a door): now a sticker on the door's steel plate (props.ts `kitchenDoor`),
  // a pull sticker by the handle, a no smoking sticker on the wall where the cooks smoke anyway.
  { id: 'kitchen_staff_only', spec: { style: 'sticker', lines: ['関係者以外立入禁止'], orientation: 'h', width: 0.5, height: 0.09, color: '#e8e0d0', ink: '#c8281f', seed: 301 }, pos: [KITCHEN_DOOR_X, KITCHEN_DOOR.stoop.top + 1.32, BA.zN + 0.0585], yaw: 0 },
  { id: 'kitchen_pull', spec: { style: 'sticker', lines: ['引く'], orientation: 'h', width: 0.07, height: 0.045, color: '#c8281f', ink: '#f4f0e6', seed: 309 }, pos: [KITCHEN_DOOR_X + 0.25, KITCHEN_DOOR.stoop.top + 0.82, BA.zN + 0.0566], yaw: 0 },
  { id: 'kitchen_no_smoking', spec: { style: 'sticker', lines: ['禁煙'], orientation: 'h', width: 0.1, height: 0.055, color: '#e8e0d0', ink: '#c8281f', seed: 310 }, pos: [KITCHEN_DOOR.x1 + 0.18, 0.8, BA.zN + 0.004], yaw: 0 },
  { id: 'kitchen_plate', spec: { style: 'wood', lines: ['厨房'], orientation: 'v', width: 0.1, height: 0.24, color: '#efe6cf', seed: 302 }, pos: [KITCHEN_DOOR.x1 + 0.12, 1.4, BA.zN + 0.012], yaw: 0 },
  // The gas meters: no open flame.
  { id: 'gas_no_flame', spec: { style: 'plate', lines: ['火気厳禁'], orientation: 'h', width: 0.26, height: 0.09, color: '#e3b916', hazard: true, seed: 303 }, pos: [3.4, 1.55, BA.zN + 0.02], yaw: 0 },
  // The trash corner and the junction box's danger plate.
  { id: 'trash_plate', spec: { style: 'plate', lines: ['ゴミ'], orientation: 'h', width: 0.24, height: 0.1, color: '#2a62c8', ground: '#e8e0d0', ink: '#173f73', seed: 304 }, pos: [9.9, 1.05, BA.zN + 0.012], yaw: 0 },
  { id: 'junction_danger', spec: { style: 'sticker', lines: ['危険'], orientation: 'h', width: 0.1, height: 0.05, color: '#c8281f', ground: '#e3b916', seed: 305 }, pos: [(JUNCTION_BOX.x0 + JUNCTION_BOX.x1) / 2, 1.42, BA.zN + JUNCTION_BOX.d + 0.003], yaw: 0 },
  // The roof ladder: rooftop. The apartment stairs: caution (slippery when wet).
  { id: 'ladder_roof', spec: { style: 'plate', lines: ['屋上'], orientation: 'h', width: 0.2, height: 0.09, color: '#e8e0d0', ground: '#e8e0d0', ink: '#1a1408', seed: 306 }, pos: [ROOF_LADDER.x + 0.42, 1.6, BA.zN + 0.012], yaw: 0 },
  { id: 'stairs_caution', spec: { style: 'plate', lines: ['注意'], orientation: 'h', width: 0.2, height: 0.09, color: '#e3b916', hazard: true, seed: 307 }, pos: [STAIRS.x0 - 0.3, 1.1, BA.zS - 0.012], yaw: Math.PI },
  // P7-278: no bicycle parking, over the parked bicycle at the upper flight's foot.
  { id: 'stairs_no_bikes', spec: { style: 'plate', lines: ['駐輪禁止'], orientation: 'h', width: 0.3, height: 0.09, color: '#e8e0d0', ground: '#e8e0d0', ink: '#c8281f', seed: 316 }, pos: [12.95, 1.0, BA.zS - 0.012], yaw: Math.PI },
  // At the street end: one way (the street the alley runs onto).
  { id: 'street_one_way', spec: { style: 'plate', lines: ['一方通行'], orientation: 'h', width: 0.42, height: 0.14, color: '#2a62c8', ground: '#2a62c8', ink: '#f4f4f4', seed: 308 }, pos: [23.6, 2.3, BA.zS - 0.012], yaw: Math.PI },
];

/**
 * P4-026 the past era's signs (thirty years ago): no junction box (so no danger sticker); the kitchen's staff plate is an
 * old painted wooden board, the trash plate a faded tin one, the gas plate an older yellow, and a rusting enamel sake advert
 * hangs on the arcade's wall where the junction box will be (the kind of tin sign every back street had). Words from the word list.
 */
export const BACK_ALLEY_PAST_SIGNS: PlacedSign[] = [
  // P7-278: on the wall west of the door (on the door it was inside the slab).
  { id: 'kitchen_staff_only_old', spec: { style: 'wood', lines: ['立入禁止'], orientation: 'h', width: 0.34, height: 0.1, color: '#d8c8a8', seed: 311 }, pos: [KITCHEN_DOOR.x0 - 0.3, 1.6, BA.zN + 0.02], yaw: 0 },
  { id: 'kitchen_plate', spec: { style: 'wood', lines: ['厨房'], orientation: 'v', width: 0.1, height: 0.24, color: '#efe6cf', seed: 302 }, pos: [KITCHEN_DOOR.x1 + 0.12, 1.4, BA.zN + 0.012], yaw: 0 },
  { id: 'gas_no_flame', spec: { style: 'plate', lines: ['火気厳禁'], orientation: 'h', width: 0.26, height: 0.09, color: '#d8a820', seed: 313 }, pos: [3.4, 1.55, BA.zN + 0.02], yaw: 0 },
  { id: 'trash_plate_old', spec: { style: 'plate', lines: ['ゴミ'], orientation: 'h', width: 0.24, height: 0.1, color: '#5a7aa8', ground: '#d8d0bc', ink: '#2a3a58', seed: 314 }, pos: [9.9, 1.05, BA.zN + 0.012], yaw: 0 },
  { id: 'sake_enamel', spec: { style: 'plate', lines: ['酒'], orientation: 'v', width: 0.18, height: 0.5, color: '#c8281f', ground: '#e8dcc0', ink: '#1a1408', seed: 315 }, pos: [(JUNCTION_BOX.x0 + JUNCTION_BOX.x1) / 2, 1.3, BA.zN + 0.012], yaw: 0 },
  { id: 'ladder_roof', spec: { style: 'plate', lines: ['屋上'], orientation: 'h', width: 0.2, height: 0.09, color: '#e8e0d0', ground: '#e8e0d0', ink: '#1a1408', seed: 306 }, pos: [ROOF_LADDER.x + 0.42, 1.6, BA.zN + 0.012], yaw: 0 },
  { id: 'stairs_caution', spec: { style: 'plate', lines: ['注意'], orientation: 'h', width: 0.2, height: 0.09, color: '#e3b916', hazard: true, seed: 307 }, pos: [STAIRS.x0 - 0.3, 1.1, BA.zS - 0.012], yaw: Math.PI },
  { id: 'street_one_way', spec: { style: 'plate', lines: ['一方通行'], orientation: 'h', width: 0.42, height: 0.14, color: '#2a62c8', ground: '#2a62c8', ink: '#f4f4f4', seed: 308 }, pos: [23.6, 2.3, BA.zS - 0.012], yaw: Math.PI },
];

// ---- Traversal routes (GAME.md "Traversal routes in every region") ---------------------------------------------------------

/**
 * Two routes off the floor from arcade_back to denki_vent (and the Thread-Line course C from the vent and back, P3-029), each a real choice against wading the flood:
 *   A "AC stack and laundry line" (quiet, above the eye line, slow): climb AC1's coil guard, mantle onto AC1, climb AC2's
 *     side, mantle onto AC2 (steel tops: they ring under a run, so sneak), walk onto the laundry line and balance 4.9 m
 *     across the alley over the water, step off onto AC4, drop 0.68 m onto the beer crates (cat_crate), step down onto the
 *     vent's ledge, denki_vent. Rope, cloth and plastic under the paws: almost silent if the steel is sneaked.
 *   B "gas pipe" (fast, low, loud): from the landing onto the gas pipe at the south wall's foot and sprint it 4 m just over
 *     the water (steel, every step rings, at a guard's eye level), jump onto the steel meter box, climb AC4's bracket and
 *     pipes, mantle onto AC4, then the same drop to the crates and the vent.
 *   Back up from the vent: climb the towel hung over AC4's east side from the crates, then either way back.
 */
export const ROUTES = {
  A: { from: 'arcade_back', to: 'denki_vent', via: 'ac_units, laundry_line, cat_crate', moves: ['climb (coil guard)', 'mantle', 'climb (AC bracket)', 'mantle', 'balance line (rope)', 'drop onto the crates'], surfaces: ['metal (sneak)', 'cloth', 'plastic'] },
  B: { from: 'arcade_back', to: 'denki_vent', via: 'gas pipe, meter box, AC4, cat_crate', moves: ['balance line (sprint, steel)', 'jump', 'climb (AC bracket)', 'mantle', 'drop onto the crates'], surfaces: ['metal', 'metal', 'plastic'] },
  /**
   * P3-029 C "Thread-Line course" (M18, needs the Thread-Line): denki_vent, hop onto the crates, climb the towel onto AC4,
   * fire the line at the south hook in AC5's line set over the alley, pump the swing and jump off at its far peak onto AC5's
   * top, walk under the second laundry line's high end, zip down it west along the alley (P4-056) and drop onto the arcade's
   * back landing, arcade_back. The north hook swings the other way (AC5 back to AC4).
   */
  C: { from: 'denki_vent', to: 'arcade_back', via: 'cat_crate, AC4, hook_ac_s, AC5, laundry_zip', moves: ['climb (towel)', 'hook swing (pump)', 'jump off the swing', 'zip line', 'drop onto the landing'], surfaces: ['cloth', 'metal', 'concrete'] },
} as const;
