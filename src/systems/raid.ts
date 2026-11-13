import type { HumanSpawn } from '../actors/ai/spawn';
import type { Vec3Tuple } from '../core/events';
import type { SfxId } from '../assets/ids.generated';
import { GRATE, ceilingAt } from '../world/regions/den/layout';
import { NOREN, WINDOW } from '../world/regions/ramen_kitchen/layout';

/**
 * P6-011 raid state (GAME.md "Chapter 5 systems", Raid state): the Kujo and police raid on the den, the ramen kitchen and the
 * arcade in M41 (night, heavy rain). Pure data: who searches each raided region and where (the raid's own anchors, routes and
 * lanes), the gas sprayers, the Kujo trap that shuts the den's drain exit, the parked Kujo van at the arcade's east end, and
 * the siren sweeps (red and blue, 0.5 Hz). The runtime (`src/world/raid/raidRun.ts`) builds them over a loaded region.
 *
 * The raid is a flag on a mission (`MissionDef.raid`, region ids), never a region variant: a raided region is the same build
 * as always (same bake hash, same lights under its root), with the raid laid over it at the load. Staged with
 * `region('raid', {on: true})`.
 *
 * Render only rule (P5-108): the sirens are light motion cards (additive, no light): no gem light, no bake bounce, no rebake.
 * The torches are pooled carrier lights added to the scene, outside the region root (the bake hash reads the root's lights).
 */

export const RAID_REGIONS = ['den', 'ramen_kitchen', 'shotengai'] as const;
export type RaidRegion = (typeof RAID_REGIONS)[number];
export const isRaidRegion = (id: string | null | undefined): id is RaidRegion => !!id && (RAID_REGIONS as readonly string[]).includes(id);

export const RAID = {
  /** The raid's music bed (it replaces the chapter's stealth bed while a raided region is current) and its HUD chip icon. */
  music: 'mus_ch5_sirens',
  chip: 'icon_raid_alert',
  /** Siren sweeps: one turn of the beacon every 1 / hz s (GAME.md: 0.5 Hz), red and blue half a turn apart. */
  siren: { hz: 0.5, red: 0xff2a24, blue: 0x2f62ff },
  /**
   * The sprayers' drifting clouds (the M16 gas hazard): every `every` s (seeded per man, `min` to `max`) a man with a tank
   * leaves a cloud `behind` m behind him, `lift` m up, drifting along his heading at `drift` m/s. They hide the rat
   * (`GasCloudSpec.hides`: the smoke rule) as well as hurt him.
   */
  gas: { every: { min: 9, max: 13 }, behind: 0.45, lift: 0.22, radius: 0.8, drift: 0.1, life: 14 },
  /** The oath scroll (Bulky scroll carry): its items.json id and HUD icon. */
  scroll: { itemId: 'oath_scroll', icon: 'icon_oath_scroll' },
  /**
   * P6-047: every raid man (`HumanSpawn.reachGiveUp`): alert in front of a rat he sees but cannot reach (up on a counter) for
   * this many seconds, he gives it up and goes back to his beat. Without it he stood under M41's counter A for 100 s and more.
   */
  reachGiveUp: 6,
} as const;

export interface RaidAnchor {
  pos: Vec3Tuple;
  yaw: number;
}

/** The Kujo trap over the den's drain exit: the box its collider fills, and the region link it shuts. */
export interface RaidTrap {
  via: string;
  min: Vec3Tuple;
  max: Vec3Tuple;
  /** The culvert's mouth (the shutter plate on it): x centre, the floor under it, the wall plane. */
  mouth: { x: number; y: number; z: number; w: number; h: number };
}

/** The parked Kujo van: the middle of its rear bumper on the floor, its heading (its nose points along yaw), size. */
export interface RaidVan {
  rear: Vec3Tuple;
  yaw: number;
  length: number;
  width: number;
  height: number;
}

/** A card quad (world): a corner and two edges; the normal is a x b (`quadCard`), fades in m at a=0, a=1, b=0, b=1. */
export interface RaidQuad {
  o: Vec3Tuple;
  a: Vec3Tuple;
  b: Vec3Tuple;
  fade?: [number, number, number, number];
}

/**
 * One siren source: a beacon at `lamp` whose beam's aim point runs round an ellipse (`aim` centre, radii along x and z) once
 * per turn, red and blue half a turn apart. `aperture` (the den grate, the kitchen window and doorway): the light reaches the
 * card only through that opening. `quads`: the surfaces it lights (1 to 2 cm off them).
 */
export interface RaidSiren {
  id: string;
  lamp: Vec3Tuple;
  /** The lamp's own swing round `lamp` (x and z amplitude, m): through an opening, the lit patch then runs across the room. */
  swing?: [number, number];
  aim: { center: Vec3Tuple; rx: number; rz: number };
  /** Spot cone (outer, inner, degrees) and the reach (m) where it is at half. */
  cone: [number, number];
  reach: number;
  gain: number;
  /** Phase of the red beam's turn (rad); blue is half a turn on. */
  phase: number;
  aperture?: { center: Vec3Tuple; x: Vec3Tuple; z: Vec3Tuple; half: [number, number]; soft: number };
  quads: RaidQuad[];
}

/**
 * P6-048: one piece of the raid's floor dressing (delivered decal art, `src/data/materials.json` sizes): laid on the floor under
 * (x, z) at the raid's start. `yaw` as `DecalPlacement` (a boot print's toes point along (-sin yaw, -cos yaw): `walkYaw`).
 */
export interface RaidDecal {
  id: 'decal_boot_prints_wet_heavy' | 'decal_gas_haze_floor' | 'decal_spilled_stock_pot' | 'decal_trampled_flyers';
  x: number;
  z: number;
  yaw: number;
  scale?: number;
  opacity?: number;
  /** Lifts the art's colour (`DecalPlacement.brightness`): muddy prints on a dark wet floor read lighter than the tile. */
  bright?: number;
  /** Multiplies the art's colour (`DecalPlacement.tint`, 0xRRGGBB): a warm tint keeps paper tan under the blue street light. */
  tint?: number;
}

/** P6-048: a stock pot knocked off the range and lying on its side (drawn and a collider), its mouth toward `mouth` (x, z). */
export interface RaidPot {
  x: number;
  z: number;
  mouth: [number, number];
}

export interface RaidSpec {
  region: RaidRegion;
  /** The raid's own anchors, added to the region's at the raid's start (never in regions.json). */
  anchors: Record<string, RaidAnchor>;
  humans: HumanSpawn[];
  /** Ids of the men whose tanks leave drifting clouds. */
  sprayers: readonly string[];
  trap?: RaidTrap;
  van?: RaidVan;
  sirens: RaidSiren[];
  /** A region bed the raid adds (sfx id), at the region's middle. */
  ambience?: { id: SfxId; at: Vec3Tuple; radius: number; gain: number };
  /** Where the oath scroll lies at the raid's start in this region, if it does (Tetsu's mat). */
  scroll?: RaidAnchor;
  /** P6-048: the floor dressing: the men's wet boot prints, gas haze low on the floor, a spill, trampled flyers. */
  decals?: RaidDecal[];
  /** P6-048: the kitchen's stock pot knocked over by the search. */
  pot?: RaidPot;
}

/** P6-048 boot prints: the real size of one pair (the art's 1.2 m table size shows a 0.85 m boot; a work boot is about 0.3 m). */
export const BOOT_SCALE = 0.36;
/** Boot print opacity: the first pairs of a trail (wet from the street), then the rest. */
export const BOOT_WET = [0.85, 0.68] as const;
/** The decal yaw whose boot print toes point along (dx, dz). */
export const walkYaw = (dx: number, dz: number): number => Math.atan2(-dx, -dz);

/**
 * P6-048: a trail of wet boot prints along a walk (polyline of floor points), one pair every `step` m, toes along the walk,
 * a few cm to either side of the line, the first three wetter than the rest (two looks: one draw call each per cell).
 */
export function bootTrail(points: ReadonlyArray<readonly [number, number]>, step = 0.75, bright?: number): RaidDecal[] {
  const out: RaidDecal[] = [];
  // `next`: the walked distance of the next pair, `walked`: the distance at the segment's start.
  let next = step * 0.5;
  let walked = 0;
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i]!;
    const b = points[i + 1]!;
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const len = Math.hypot(dx, dz);
    if (len < 1e-6) continue;
    const ux = dx / len;
    const uz = dz / len;
    for (; next <= walked + len; next += step) {
      const d = next - walked;
      const k = out.length;
      const side = (k % 2 === 0 ? 1 : -1) * 0.04;
      out.push({ id: 'decal_boot_prints_wet_heavy', x: a[0] + ux * d - uz * side, z: a[1] + uz * d + ux * side, yaw: walkYaw(ux, uz) + ((k % 3) - 1) * 0.08, scale: BOOT_SCALE, opacity: k < 3 ? BOOT_WET[0] : BOOT_WET[1], ...(bright !== undefined ? { bright } : {}) });
    }
    walked += len;
  }
  return out;
}

const HALF_PI = Math.PI / 2;

// ---- The den (x -3 to 4.8, z -2 to 2; the drain basin x 0.45 to 2.65 is 0.1 m down; the east room past it).
// No human navmesh here: each man walks a lane (`HumanSpawn.walkway`) through his half. A: the north side of the east room,
// between the hatch and Denki's bench. B: the middle room's west side, from the stove to the arch over Miso's drawer chest,
// where he turns his chest torch west across Haru's room (the nest). P6-012 (M41): both lanes keep 2 m or more off Tetsu's mat
// (lit under the grate) and the drain bed's middle, where Kobu hides.
const DEN_A = { hatch: [4.25, 0, -1.05] as Vec3Tuple, bench: [3.15, 0, -1.25] as Vec3Tuple };
const DEN_B = { pantry: [-0.3, 0, -1.0] as Vec3Tuple, mid: [-0.35, 0, 0.35] as Vec3Tuple, arch: [-0.33, 0, 1.15] as Vec3Tuple };
/** The den's culvert (the trench's south end, `den/index.ts` CULVERT_X) and the drain basin floor. */
export const DEN_CULVERT = { x: 1.55, floor: -0.1, wall: 2 } as const;

/** The grate over Tetsu's mat (`den/index.ts`: in the vault, 1.2 cm under it). */
const DEN_GRATE_Y = ceilingAt(GRATE.z) - 0.012;

/** P6-048: the den's warm brown floor hides dark mud: its prints are lifted a little (the arcade's more, `ARCADE_PRINTS`). */
const DEN_PRINTS = 1.8;

const DEN: RaidSpec = {
  region: 'den',
  anchors: {
    raid_den_a_hatch: { pos: DEN_A.hatch, yaw: HALF_PI },
    raid_den_a_bench: { pos: DEN_A.bench, yaw: Math.PI },
    raid_den_b_pantry: { pos: DEN_B.pantry, yaw: Math.PI },
    raid_den_b_mid: { pos: DEN_B.mid, yaw: 0 },
    raid_den_b_arch: { pos: DEN_B.arch, yaw: -HALF_PI },
    // Staging spots for the raid lab (raid_lab.js), never on a raid route: a floor spot in Haru's room, and a post by the
    // pier there facing Haru's nest (the lab stands one raid man there: the drawer chest hides the room's floor from the arch).
    raid_den_west_floor: { pos: [-1.55, 0, 0.35], yaw: HALF_PI },
    raid_den_west_post: { pos: [-1.35, 0, -0.55], yaw: -0.44 },
  },
  humans: [
    {
      id: 'raid_ext_a',
      archetype: 'exterminator',
      at: 'raid_den_a_hatch',
      flashlight: true,
      mode: 'pingpong',
      walkway: [DEN_A.hatch, DEN_A.bench],
      // P6-012 (M41): he searches the north half of the east room (the hatch, the pups' nests, Denki's bench) with his back to
      // Tetsu's mat, where the mission starts: the mat and the walk west to the drain bed are out of his torch at his stops (no
      // look around there: his torch stays on what he searches).
      route: [
        { anchor: 'raid_den_a_hatch', wait: 4, yaw: HALF_PI },
        { anchor: 'raid_den_a_bench', wait: 5, yaw: Math.PI },
      ],
    },
    {
      id: 'raid_ext_b',
      archetype: 'exterminator',
      at: 'raid_den_b_pantry',
      flashlight: true,
      mode: 'pingpong',
      walkway: [DEN_B.pantry, DEN_B.mid, DEN_B.arch],
      route: [
        { anchor: 'raid_den_b_pantry', wait: 2, look: true, yaw: Math.PI },
        { anchor: 'raid_den_b_mid', wait: 2, look: true },
        { anchor: 'raid_den_b_arch', wait: 10, yaw: -HALF_PI },
      ],
    },
  ],
  sprayers: ['raid_ext_a', 'raid_ext_b'],
  // A steel box trap bolted into the culvert's mouth, its shutter down over the opening: the drain exit (the anchor 0.8 m in
  // from the wall, in the basin) is inside its collider, so the way out is the kitchen pipe.
  trap: {
    via: 'drain_exit',
    min: [DEN_CULVERT.x - 0.36, DEN_CULVERT.floor, 0.98],
    max: [DEN_CULVERT.x + 0.36, DEN_CULVERT.floor + 0.42, DEN_CULVERT.wall],
    mouth: { x: DEN_CULVERT.x, y: DEN_CULVERT.floor, z: DEN_CULVERT.wall - 0.012, w: 0.78, h: 0.52 },
  },
  // The patrol cars stand in the street over the den: their beacons through the grate over Tetsu's mat (x 3.93, the vault's
  // south side) light the east room's floor, the mat and the north wall.
  sirens: [
    {
      id: 'den_grate',
      lamp: [GRATE.x, DEN_GRATE_Y - 0.06, GRATE.z - 0.04],
      aim: { center: [3.7, 0, 0.1], rx: 1.0, rz: 1.35 },
      cone: [18, 7],
      reach: 2.6,
      gain: 0.24,
      phase: 0,
      quads: [
        { o: [2.68, 0.012, 1.98], a: [2.1, 0, 0], b: [0, 0, -3.96], fade: [0.4, 0.05, 0.1, 0.1] },
        { o: [3.2, 0.087, 1.65], a: [1.1, 0, 0], b: [0, 0, -0.7], fade: [0.03, 0.03, 0.03, 0.03] },
        { o: [2.68, 0.02, -1.988], a: [2.1, 0, 0], b: [0, 1.55, 0], fade: [0.4, 0.05, 0.05, 0.4] },
      ],
    },
  ],
  scroll: { pos: [3.62, 0.075, 1.22], yaw: 0.25 },
  // P6-048: man A's prints in from the hatch along his lane to Denki's bench, man B's from the arch down the middle room to
  // Miso's pantry; the gas haze low in the east room (north of the grate's pool in front of the mat) and the middle room.
  decals: [
    ...bootTrail([[4.72, -0.45], [4.5, -1.2], [3.85, -1.32], [3.2, -1.3]], 0.75, DEN_PRINTS),
    ...bootTrail([[-0.3, 1.35], [-0.36, 0.35], [-0.3, -0.95]], 0.75, DEN_PRINTS),
    { id: 'decal_gas_haze_floor', x: 3.75, z: -0.55, yaw: 0.4, scale: 0.75, opacity: 0.4 },
    { id: 'decal_gas_haze_floor', x: -0.15, z: 0.45, yaw: 1.9, scale: 0.75, opacity: 0.45 },
  ],
};

/** P6-047: kitchen man 1's facing at both his stops (0 faces +z; a little north of due east). */
export const KIT_1_YAW = 1.6;

// ---- The ramen kitchen (x -2.5 to 2.5, z -2 to 2; the counters on the north wall, the island in the middle, the noren
// doorway in the west wall, the back door in the south wall). Three exterminators. The sirens come in through the
// window over counter A and through the noren doorway.
const KITCHEN: RaidSpec = {
  region: 'ramen_kitchen',
  // P6-012 (M41): Mori is with the police in the arcade (M41_200), not here. The three exterminators search the middle and
  // east of the kitchen (the range and counter B, the rack and the sacks, the back door the pups went out of); the floor
  // west of the island is in their torches as they turn, counter A (the stove run's first leg) is behind them.
  // P6-047: man 1 stands facing east (KIT_1_YAW): his look round sweeps about 85 degrees each way, so facing north it reached
  // due west and his torch lay on counter A by Obaa Miso (a rat waiting for her lines filled his meter). Facing east it runs
  // from the back door round to the range and counter B, and stops some 15 degrees short of counter A's east end.
  anchors: {
    raid_kit_1a: { pos: [1.0, 0, -0.3], yaw: KIT_1_YAW },
    raid_kit_1b: { pos: [1.0, 0, -0.95], yaw: KIT_1_YAW },
    raid_kit_2a: { pos: [1.85, 0, 0.1], yaw: HALF_PI },
    raid_kit_2b: { pos: [1.85, 0, 0.95], yaw: HALF_PI },
    raid_kit_3a: { pos: [1.15, 0, 1.05], yaw: 0 },
    raid_kit_3b: { pos: [1.15, 0, 1.55], yaw: 0 },
    // M41's counter step (the cord's top on counter A) and the floor by the west wall where the counter leg comes down.
    raid_kit_counter: { pos: [-1.1, 0.9, -1.6], yaw: -HALF_PI },
    raid_kit_wall: { pos: [-2.3, 0, -1.05], yaw: 0 },
  },
  humans: [
    {
      id: 'raid_kit_1',
      archetype: 'exterminator',
      at: 'raid_kit_1a',
      flashlight: true,
      route: [
        { anchor: 'raid_kit_1a', wait: 4, look: true, yaw: KIT_1_YAW },
        { anchor: 'raid_kit_1b', wait: 4, look: true, yaw: KIT_1_YAW },
      ],
    },
    {
      id: 'raid_kit_2',
      archetype: 'exterminator',
      at: 'raid_kit_2b',
      route: [
        { anchor: 'raid_kit_2a', wait: 3, look: true, yaw: HALF_PI },
        { anchor: 'raid_kit_2b', wait: 3, look: true, yaw: HALF_PI },
      ],
    },
    {
      id: 'raid_kit_3',
      archetype: 'exterminator',
      at: 'raid_kit_3b',
      route: [
        { anchor: 'raid_kit_3a', wait: 4, look: true, yaw: 0 },
        { anchor: 'raid_kit_3b', wait: 4, look: true, yaw: 0 },
      ],
    },
  ],
  sprayers: ['raid_kit_1', 'raid_kit_2', 'raid_kit_3'],
  // P6-048: the men's prints in from the back door, round the island's east end to their posts; gas haze where they spray;
  // the stock pot knocked off the range on its side, its broth spilt across the tiles toward the island.
  decals: [
    ...bootTrail([[0.15, 1.85], [0.95, 1.15], [1.0, 0.3], [1.0, -0.6]]),
    ...bootTrail([[0.95, 1.15], [1.85, 0.55]]),
    { id: 'decal_gas_haze_floor', x: 1.4, z: 0.35, yaw: 0.9, scale: 0.9, opacity: 0.5 },
    { id: 'decal_gas_haze_floor', x: 1.65, z: -0.75, yaw: 2.6, scale: 0.75, opacity: 0.45 },
    { id: 'decal_spilled_stock_pot', x: 0.13, z: -0.5, yaw: 2.3, scale: 0.85 },
  ],
  pot: { x: 0.4, z: -0.96, mouth: [-0.45, 0.89] },
  sirens: [
    {
      id: 'kitchen_window',
      // A beacon over the patrol car out the back (3.2 m up the street side, 2.2 m out): its light falls through the window
      // onto the floor by the island, the car's two beacons swinging it along the room.
      lamp: [WINDOW.cx, 3.2, -4.2],
      swing: [1.6, 0],
      aim: { center: [WINDOW.cx, WINDOW.cy, -2], rx: 0, rz: 0 },
      cone: [26, 12],
      reach: 4.5,
      gain: 0.36,
      phase: 0,
      aperture: { center: [WINDOW.cx, WINDOW.cy, -2], x: [1, 0, 0], z: [0, 1, 0], half: [WINDOW.w / 2, WINDOW.h / 2], soft: 0.05 },
      quads: [
        { o: [-2.48, 0.012, 1.98], a: [4.96, 0, 0], b: [0, 0, -3.36], fade: [0.1, 0.1, 0.1, 0.3] },
        { o: [-2.48, 0.02, 1.988], a: [4.96, 0, 0], b: [0, 2.7, 0], fade: [0.1, 0.1, 0.05, 0.5] },
        { o: [-0.7, 0.912, 0.8], a: [1.5, 0, 0], b: [0, 0, -0.7] },
      ],
    },
    {
      id: 'kitchen_noren',
      // The beacons out in the arcade through the dining room and the noren doorway: the patch runs along the floor west of the island.
      lamp: [-6.0, 3.0, (NOREN.z0 + NOREN.z1) / 2],
      swing: [0, 1.8],
      aim: { center: [-2.5, NOREN.h / 2, (NOREN.z0 + NOREN.z1) / 2], rx: 0, rz: 0 },
      cone: [26, 12],
      reach: 5,
      gain: 0.34,
      phase: 1.9,
      aperture: { center: [-2.5, NOREN.h / 2, (NOREN.z0 + NOREN.z1) / 2], x: [0, 0, 1], z: [0, 1, 0], half: [(NOREN.z1 - NOREN.z0) / 2, NOREN.h / 2], soft: 0.06 },
      quads: [
        { o: [-2.48, 0.012, 1.98], a: [4.96, 0, 0], b: [0, 0, -3.36], fade: [0.1, 0.1, 0.1, 0.3] },
        { o: [2.488, 0.02, 1.98], a: [0, 0, -3.36], b: [0, 2.7, 0], fade: [0.1, 0.3, 0.05, 0.5] },
        { o: [-0.7, 0.912, 0.8], a: [1.5, 0, 0], b: [0, 0, -0.7] },
      ],
    },
  ],
};

/**
 * The foot officers search the tiles: the hand torch pitched down 0.55 rad (the patrol's 0.36 holds the cone's top edge level
 * at the hip, so a rat 1 to 3 m in front looked straight down the cone and saw it as a bright disc). The beam's centre meets
 * the floor about 1.6 m ahead.
 */
export const SEARCH_TORCH = { pitch: 0.55 } as const;

// ---- The arcade (x 0 to 40 along it, z -4 to 4 across it): three foot officers with torches and Mori, the Kujo van parked at
// the east end (south side, its rear doors open toward the arcade), the patrol cars' beacons in the street past the east exit.
// P6-012 (M41): officers 2 and 1 sweep across the arcade (x 12 and x 31.2: the north row, then the south row, a stop facing
// each), officer 3 and Mori stand on the van's far (south) side watching the south row. The north row's shop fronts are the
// way east: officer 2 is passed while he faces south, the walkway (route E) passes over officer 1's beat, and its east end
// is over the floor the van hides from Mori.
/** P6-048: the arcade's dark wet tiles hide dark mud: its prints are lifted to a tan mud colour. */
const ARCADE_PRINTS = 2.6;
/** P7-217: the pale paper art blew out to a white smudge under the sirens and the wet tile; darker it keeps its tan and its prints. */
const FLYER_BRIGHT = 0.95;
const FLYER_TINT = 0xffc880;

const ARCADE: RaidSpec = {
  region: 'shotengai',
  anchors: {
    raid_arc_1a: { pos: [31.2, 0, -2.3], yaw: Math.PI },
    raid_arc_1b: { pos: [31.2, 0, 1.9], yaw: 0 },
    raid_arc_2a: { pos: [12.0, 0, -2.4], yaw: Math.PI },
    raid_arc_2b: { pos: [12.0, 0, 2.1], yaw: 0 },
    raid_arc_3: { pos: [36.25, 0, 3.2], yaw: -HALF_PI },
    raid_arc_van_doors: { pos: [34.9, 0, 1.75], yaw: HALF_PI },
    raid_arc_mori: { pos: [37.1, 0, 3.15], yaw: -HALF_PI },
    // M41: the floor under the walkway's east end where the drop off it lands (north of the van, behind Mori).
    raid_arc_drop: { pos: [38.05, 0, -1.95], yaw: Math.PI / 4 },
    // M41's caught scene (src/data/cutscenes/M41_caught.json): Haru at the exit turned back to Tetsu, and the two Kujo staff
    // at the cage on the floor (1: behind it, north west and north east of it) and at the van's rear sill (2: either side of
    // the open doors).
    raid_cut_haru: { pos: [38.95, 0, -0.15], yaw: -2.36 },
    raid_cut_staff_a1: { pos: [36.12, 0, -0.86], yaw: 0.73 },
    raid_cut_staff_b1: { pos: [37.15, 0, -0.78], yaw: -0.94 },
    raid_cut_staff_a2: { pos: [35.42, 0, 1.12], yaw: 0.83 },
    raid_cut_staff_b2: { pos: [35.42, 0, 2.38], yaw: 2.31 },
  },
  humans: [
    {
      id: 'raid_off_1',
      archetype: 'officer',
      at: 'raid_arc_1a',
      flashlight: SEARCH_TORCH,
      route: [
        { anchor: 'raid_arc_1a', wait: 4, look: true, yaw: Math.PI },
        { anchor: 'raid_arc_1b', wait: 4, look: true, yaw: 0 },
      ],
    },
    {
      id: 'raid_off_2',
      archetype: 'officer',
      at: 'raid_arc_2a',
      flashlight: SEARCH_TORCH,
      route: [
        { anchor: 'raid_arc_2a', wait: 4, look: true, yaw: Math.PI },
        { anchor: 'raid_arc_2b', wait: 4, look: true, yaw: 0 },
      ],
    },
    { id: 'raid_off_3', archetype: 'officer', at: 'raid_arc_3', flashlight: SEARCH_TORCH, route: [{ anchor: 'raid_arc_3', wait: 6, look: true, yaw: -HALF_PI }] },
    { id: 'raid_mori', archetype: 'mori', at: 'raid_arc_mori', flashlight: true, route: [{ anchor: 'raid_arc_mori', wait: 6, look: true, yaw: -HALF_PI }] },
  ],
  sprayers: [],
  van: { rear: [35.75, 0, 1.75], yaw: HALF_PI, length: 4.4, width: 1.72, height: 1.95 },
  // P6-048: the men's wet prints out of the van's rear doors west down the arcade (officer 1's beat) and round its south side
  // (officer 3 and Mori), across officer 2's beat; flyers knocked off the shop fronts and trampled on the tiles.
  decals: [
    ...bootTrail([[35.45, 1.35], [33.6, 0.85], [31.75, 0.2], [31.3, -1.9]], 0.75, ARCADE_PRINTS),
    ...bootTrail([[35.5, 2.25], [35.9, 2.85], [36.6, 3.15]], 0.75, ARCADE_PRINTS),
    ...bootTrail([[13.4, 1.6], [12.2, 0.4], [12.05, -1.9]], 0.75, ARCADE_PRINTS),
    { id: 'decal_trampled_flyers', x: 33.3, z: -0.75, yaw: 0.6, scale: 0.75, bright: FLYER_BRIGHT, tint: FLYER_TINT },
    { id: 'decal_trampled_flyers', x: 29.1, z: -3.0, yaw: 2.1, scale: 0.7, bright: FLYER_BRIGHT, tint: FLYER_TINT },
    { id: 'decal_trampled_flyers', x: 34.7, z: -2.7, yaw: 4.2, scale: 0.65, bright: FLYER_BRIGHT, tint: FLYER_TINT },
    { id: 'decal_trampled_flyers', x: 26.2, z: 1.4, yaw: 3.7, scale: 0.75, bright: FLYER_BRIGHT, tint: FLYER_TINT },
    { id: 'decal_trampled_flyers', x: 12.9, z: -0.9, yaw: 1.3, scale: 0.7, bright: FLYER_BRIGHT, tint: FLYER_TINT },
  ],
  sirens: [
    {
      id: 'arcade_east',
      // The light bar on a riot van's roof (3 m up) in the street: its beams come down the arcade over the wet tiles at a low
      // angle, so the card's gain is high (the grazing floor takes little of it).
      lamp: [42.5, 3.0, -0.6],
      aim: { center: [32, 0.6, -0.36], rx: 6, rz: 1.6 },
      cone: [12, 4],
      reach: 16,
      gain: 0.42,
      phase: 0,
      quads: [
        { o: [24, 0.012, 3.86], a: [15.9, 0, 0], b: [0, 0, -7.72], fade: [5, 0.2, 0.2, 0.2] },
        { o: [24, 0.02, -3.88], a: [15.9, 0, 0], b: [0, 2.6, 0], fade: [5, 0.2, 0.05, 0.6] },
        { o: [39.9, 0.02, 3.88], a: [-15.9, 0, 0], b: [0, 2.6, 0], fade: [0.2, 5, 0.05, 0.6] },
      ],
    },
  ],
  ambience: { id: 'sfx_amb_raid_rain_arcade', at: [20, 4, 0], radius: 26, gain: 0.55 },
};

/** P6-047: every raid man gives up a rat out of his reach (`RAID.reachGiveUp`) unless his own spawn says otherwise. */
const withRaidMen = (spec: RaidSpec): RaidSpec => ({ ...spec, humans: spec.humans.map((h) => ({ reachGiveUp: RAID.reachGiveUp, ...h })) });

export const RAID_SPECS: Readonly<Record<RaidRegion, RaidSpec>> = { den: withRaidMen(DEN), ramen_kitchen: withRaidMen(KITCHEN), shotengai: withRaidMen(ARCADE) };

/** The raid's spec for a region (null: the region is never raided). */
export function raidSpec(region: string | null | undefined): RaidSpec | null {
  return isRaidRegion(region) ? RAID_SPECS[region] : null;
}

/** The humans a raid spawns in a region (empty for a region it never touches). */
export function raidSpawns(region: string | null | undefined): HumanSpawn[] {
  return raidSpec(region)?.humans ?? [];
}

/** True when the raid shuts this region link (the den's drain exit under the Kujo trap). */
export function raidLinkShut(region: string | null | undefined, via: string): boolean {
  return raidSpec(region)?.trap?.via === via;
}

/** True when the point is inside the trap's box (on the floor plane and up to its top). */
export function inRaidTrap(trap: RaidTrap, p: Vec3Tuple, pad = 0): boolean {
  return p[0] >= trap.min[0] - pad && p[0] <= trap.max[0] + pad && p[2] >= trap.min[2] - pad && p[2] <= trap.max[2] + pad && p[1] >= trap.min[1] - pad && p[1] <= trap.max[1] + pad;
}

/** Where a siren beam aims at time t (s) for the red (0) or blue (1) beacon: the middle of its lit patch for a spot. */
export function sirenAim(s: RaidSiren, t: number, beam: 0 | 1, hz: number = RAID.siren.hz): Vec3Tuple {
  const a = 2 * Math.PI * hz * t + s.phase + (beam === 1 ? Math.PI : 0);
  return [s.aim.center[0] + s.aim.rx * Math.cos(a), s.aim.center[1], s.aim.center[2] + s.aim.rz * Math.sin(a)];
}

/** A siren beacon's pose at time t (s) for the red (0) or blue (1) beam: the lamp (with its swing) and the beam's unit direction. */
export function sirenPose(s: RaidSiren, t: number, beam: 0 | 1, hz: number = RAID.siren.hz): { lamp: Vec3Tuple; dir: Vec3Tuple } {
  const a = 2 * Math.PI * hz * t + s.phase + (beam === 1 ? Math.PI : 0);
  const sw = s.swing ?? [0, 0];
  const lamp: Vec3Tuple = [s.lamp[0] + sw[0] * Math.cos(a), s.lamp[1], s.lamp[2] + sw[1] * Math.sin(a)];
  const aim = sirenAim(s, t, beam, hz);
  const dx = aim[0] - lamp[0];
  const dy = aim[1] - lamp[1];
  const dz = aim[2] - lamp[2];
  const l = Math.hypot(dx, dy, dz) || 1;
  return { lamp, dir: [dx / l, dy / l, dz / l] };
}

/**
 * The middle of a siren beam's lit patch on the floor (height `floorY`) at time t: along the beam for a spot, along the ray
 * from the lamp through the opening's middle for an aperture siren. Null when that line never comes down to the floor.
 */
export function sirenPatch(s: RaidSiren, t: number, beam: 0 | 1, floorY = 0): Vec3Tuple | null {
  const { lamp, dir } = sirenPose(s, t, beam);
  let d = dir;
  if (s.aperture) {
    const c = s.aperture.center;
    const v: Vec3Tuple = [c[0] - lamp[0], c[1] - lamp[1], c[2] - lamp[2]];
    const l = Math.hypot(...v) || 1;
    d = [v[0] / l, v[1] / l, v[2] / l];
  }
  if (d[1] >= -1e-4) return null;
  const k = (floorY - lamp[1]) / d[1];
  return [lamp[0] + d[0] * k, floorY, lamp[2] + d[2] * k];
}

/** The seconds between a sprayer's clouds (seeded by his id and the cloud count), in `RAID.gas.every`. */
export function sprayGap(id: string, n: number): number {
  let h = 2166136261;
  const s = `${id}:${n}`;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  const u = ((h >>> 0) % 10007) / 10007;
  return RAID.gas.every.min + (RAID.gas.every.max - RAID.gas.every.min) * u;
}

/** The music bed of a mission region: the raid's while the region is raided. */
export const raidBed = (raided: boolean): string | null => (raided ? RAID.music : null);
