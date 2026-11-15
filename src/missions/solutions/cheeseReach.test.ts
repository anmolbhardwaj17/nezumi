import { beforeAll, describe, expect, it } from 'vitest';
import type { Vec3Tuple } from '../../core/events';
import { initRapier } from '../../physics/rapier';
import { setMovePreset } from '../../actors/player/moveTuning';
import { DEFAULT_MOVE_PRESET } from '../../actors/player/movePresets';
import { QUALITY_PRESETS } from '../../render/quality';
import { climb, face, goto, jump, retry, sneak, waitUntil } from '../../debug/autopilot/steps';
import type { Step, World } from '../../debug/autopilot/types';
import { den } from '../../world/regions/den/index';
import { BENCH, DEN_ANCHORS, NESTS, SHRINE } from '../../world/regions/den/layout';
import { BENCH_PAST } from '../../world/regions/den/props';
import { ramenKitchen } from '../../world/regions/ramen_kitchen/index';
import { KITCHEN_ANCHORS, SACKS } from '../../world/regions/ramen_kitchen/layout';
import { shotengai } from '../../world/regions/shotengai/index';
import { SHOTENGAI_ANCHORS } from '../../world/regions/shotengai/layout';
import { backAlley } from '../../world/regions/back_alley/index';
import { pachinko } from '../../world/regions/pachinko/index';
import { PACHINKO_ANCHORS } from '../../world/regions/pachinko/layout';
import { gadoshita } from '../../world/regions/gadoshita/index';
import { GADOSHITA_ANCHORS } from '../../world/regions/gadoshita/layout';
import { BACK_ALLEY_ANCHORS, BACK_ALLEY_PAST_ANCHORS, STAIRS, STAIR_LANDING_Y } from '../../world/regions/back_alley/layout';
import type { BuiltRegion } from '../../world/region';
import { M01_MISSION } from '../defs/M01';
import { M02_MISSION } from '../defs/M02';
import { M04_MISSION } from '../defs/M04';
import { M05_MISSION } from '../defs/M05';
import { M07_MISSION } from '../defs/M07';
import { M09_MISSION } from '../defs/M09';
import { M10_MISSION } from '../defs/M10';
import { M11_MISSION } from '../defs/M11';
import { M16_MISSION } from '../defs/M16';
import { M17_MISSION } from '../defs/M17';
import { M18_MISSION } from '../defs/M18';
import { M20_MISSION } from '../defs/M20';
import type { MissionDef } from '../runtime/def';
import { CHEESE_PICKUP_RADIUS, withinAnchor } from '../runtime/triggers';
import { DAIS_JUMP } from './M01.solution';
import { driveRoute } from './headless';
import { routeALine, routeAUp } from './m04Routes';
import { onAc1, onAc2, routeOverFlood } from './m05Routes';
import { pantryUp, pipeToNest } from './m07Routes';
import { binUp, cupToUmbrella } from './m09Routes';
import { backShelfCheese, benchUp, saltUp } from './m10Routes';
import { onTopB } from './m11Routes';
import { intoVendingPocket, onSeat, pillarUp } from './m17Routes';
import { courseHook, courseUp, LANE_Z, ladderUp } from './m18Routes';
import { futonUp, nestToRoofB, toMastNorth } from './m22Routes';
import { rooftops } from '../../world/regions/rooftops/index';
import { ROOFTOPS_ANCHORS } from '../../world/regions/rooftops/layout';
import { M22_MISSION } from '../defs/M22';
import { M24_MISSION } from '../defs/M24';
import { M23_MISSION } from '../defs/M23';
import { rackUp } from './kitchenRoutes';
import { inariShrine } from '../../world/regions/inari_shrine/index';
import { SHRINE_ANCHORS, SILL, TORII_N } from '../../world/regions/inari_shrine/layout';
import { slabsToSill, stairsUp, tableDownNorth, underTable } from './m23Routes';
import { sento } from '../../world/regions/sento/index';
import { SENTO_ANCHORS } from '../../world/regions/sento/layout';
import { M26_MISSION } from '../defs/M26';
import { pipeCheese, topsToL12 } from './m26Routes';
import { M27_MISSION } from '../defs/M27';
import { M28_MISSION } from '../defs/M28';
import { M30_MISSION } from '../defs/M30';
import { toCatwalkCheese, toMastCheese, toMazeCheese } from './m30Routes';
import { createBoards } from '../m28/boards';
import { chestFromWater, westToDais } from './m28Routes';
import { overPlank, toMazeTank } from './m27Routes';
import { ROOFTOPS_ALL_ANCHORS } from '../../world/regions/rooftops/eastLayout';
import { stormDrains } from '../../world/regions/storm_drains/index';
import { STORM_DRAINS_ANCHORS } from '../../world/regions/storm_drains/layout';
import { REACH_ANCHORS } from '../../world/regions/storm_drains/reachLayout';
import { M31_MISSION } from '../defs/M31';
import { M33_MISSION } from '../defs/M33';
import { FORT_ANCHORS } from '../../world/regions/storm_drains/fortLayout';
import { ARENA_ANCHORS } from '../../world/regions/storm_drains/arenaLayout';
import { koban } from '../../world/regions/koban/index';
import { KOBAN_ANCHORS } from '../../world/regions/koban/layout';
import { M35_MISSION } from '../defs/M35';
import { M38_MISSION } from '../defs/M38';
import { M40_MISSION } from '../defs/M40';
import { M49_MISSION } from '../defs/M49';
import { M50_MISSION } from '../defs/M50';
import { norenToUmbrella } from './m50Routes';
import { kurosawaHq } from '../../world/regions/kurosawa_hq/index';
import { KUROSAWA_ANCHORS } from '../../world/regions/kurosawa_hq/layout';
import { plantCheese, skylightCheese, ventCheese } from './m49Routes';
import { M41_MISSION } from '../defs/M41';
import { M43_MISSION } from '../defs/M43';
import { M44_MISSION } from '../defs/M44';
import { M46_MISSION } from '../defs/M46';
import { harbor } from '../../world/regions/harbor';
import { HARBOR_ANCHORS } from '../../world/regions/harbor/layout';
import { upStairTwo, upStepCrates } from './m44Routes';
import { kujoFacility } from '../../world/regions/kujo_facility/index';
import { KUJO_ANCHORS } from '../../world/regions/kujo_facility/layout';
import { branchToShelfEnd } from './m43Routes';
import { gapCheese, northCheese, westCheese } from './m40Routes';
import { ledgeCheese, tankCheese, topsCheese } from './m38Routes';


/**
 * P2-173: every hidden cheese of the built missions can be reached by a player. Each wedge gets a route (input only, the real
 * player in the region's colliders, headless: no AI, no renderer) from a spot the mission puts the rat on (a start, a
 * checkpoint, the end of a route its solution walks), and the run must end with the feet in the cheese's pickup reach
 * (`cheeseInReach`: 0.14 m across, 0.2 m in height). A mission def that gains a wedge without a route here fails.
 */
type P = [number, number];
const PI = Math.PI;
const y = (w: World): number => w.pos()?.[1] ?? 0;
const grounded = (w: World): boolean => w.state().player?.mode === 'ground';

interface CheeseRoute {
  region: string;
  start: string;
  steps: () => Step[];
  /** P3-034: a gadget in the slot (M18 lends the Thread-Line for the run). */
  gadget?: string;
}

const regions: Record<string, { built: BuiltRegion; anchors: Record<string, { pos: Vec3Tuple; yaw?: number }> }> = {};

beforeAll(async () => {
  await initRapier();
  setMovePreset(DEFAULT_MOVE_PRESET);
  const q = { quality: QUALITY_PRESETS.medium };
  regions['den'] = { built: await den.build(q, { time: 'night', weather: 'rain', era: 'present' }), anchors: DEN_ANCHORS };
  regions['ramen_kitchen'] = { built: await ramenKitchen.build(q, { time: 'night', weather: 'rain', era: 'present' }), anchors: KITCHEN_ANCHORS };
  regions['shotengai'] = { built: await shotengai.build(q, { time: 'night', weather: 'heavy_rain', era: 'present' }), anchors: SHOTENGAI_ANCHORS };
  regions['back_alley'] = { built: await backAlley.build(q, { time: 'night', weather: 'heavy_rain', era: 'present' }), anchors: BACK_ALLEY_ANCHORS };
  // P3-031: M16's dusk alley (the bait boxes the van laid have colliders; no flood).
  regions['back_alley_dusk'] = { built: await backAlley.build(q, { time: 'dusk', weather: 'clear', era: 'present' }), anchors: BACK_ALLEY_ANCHORS };
  regions['pachinko'] = { built: await pachinko.build(q, { time: 'night', weather: 'clear', era: 'present' }), anchors: PACHINKO_ANCHORS };
  regions['gadoshita'] = { built: await gadoshita.build(q, { time: 'night', weather: 'rain', era: 'present' }), anchors: GADOSHITA_ANCHORS };
  // P4-027: M22's rooftops by day.
  regions['rooftops'] = { built: await rooftops.build(q, { time: 'day', weather: 'clear', era: 'present' }), anchors: ROOFTOPS_ANCHORS };
  // P4-029: M24's flashback builds (thirty years ago, a rainy day): the past kitchen and alley.
  regions['ramen_kitchen_past'] = { built: await ramenKitchen.build(q, { time: 'day', weather: 'rain', era: 'past' }), anchors: KITCHEN_ANCHORS };
  regions['back_alley_past'] = { built: await backAlley.build(q, { time: 'day', weather: 'rain', era: 'past' }), anchors: { ...BACK_ALLEY_ANCHORS, ...BACK_ALLEY_PAST_ANCHORS } };
  // P4-028: M23's shrine at night in the fog.
  regions['inari_shrine'] = { built: await inariShrine.build(q, { time: 'night', weather: 'fog', era: 'present' }), anchors: SHRINE_ANCHORS };
  // P6-022: M44's way out.
  regions['harbor'] = { built: await harbor.build(q, { time: 'night', weather: 'storm', era: 'present' }), anchors: HARBOR_ANCHORS };
  // P6-036: M49's roof in the typhoon (the gusts run on the fight's clock, off here).
  regions['kurosawa_hq'] = { built: await kurosawaHq.build(q, { time: 'night', weather: 'storm', era: 'present' }), anchors: KUROSAWA_ANCHORS };
  // P6-017: M43's Kujo facility at night.
  regions['kujo_facility'] = { built: await kujoFacility.build(q, { time: 'night', weather: 'clear', era: 'present' }), anchors: KUJO_ANCHORS };
  // P4-030: M26's sento at night.
  regions['sento'] = { built: await sento.build(q, { time: 'night', weather: 'clear', era: 'present' }), anchors: SENTO_ANCHORS };
  // P4-032: M28's den on the flood night (thirty years ago) with the flood boards its script lays at the start.
  {
    const b = await den.build(q, { time: 'night', weather: 'storm', era: 'past' });
    regions['den_past_m28'] = { built: { ...b, colliders: [...b.colliders, ...createBoards().colliders()] }, anchors: DEN_ANCHORS };
  }
  // P5-010: M31's storm drains on a clear night (the entrance chamber and the first reach).
  regions['storm_drains'] = { built: await stormDrains.build(q, { time: 'night', weather: 'clear', era: 'present' }), anchors: { ...STORM_DRAINS_ANCHORS, ...REACH_ANCHORS, ...FORT_ANCHORS, ...ARENA_ANCHORS } };
  // P5-021: M35's police station at night in the rain.
  regions['koban'] = { built: await koban.build(q, { time: 'night', weather: 'rain', era: 'present' }), anchors: KOBAN_ANCHORS };
  // P4-031: M27's rooftops (the colliders of the day build; dusk changes only the light) with the east block's anchors.
  regions['rooftops_all'] = { built: regions['rooftops'].built, anchors: ROOFTOPS_ALL_ANCHORS };
});

const xz = (c: { at: Vec3Tuple }): P => [c.at[0], c.at[2]];
const at = (def: MissionDef, id: string): P => {
  const c = def.cheese.find((x) => x.id === id);
  if (!c || typeof c.at === 'string') throw new Error(`${def.id} ${id}`);
  return xz(c as { at: Vec3Tuple });
};
/** The last walk onto the wedge (tight, so the feet end inside its 0.14 m reach). */
const onto = (p: P, timeout = 15): Step => goto(p, { tol: 0.06, timeout });

/** The external stairs (back alley): from the first step (`w_reset`, where a rat swept off the curb climbs out), a hop per tread. */
const stairHops = (): Step[] => {
  const steps: Step[] = [];
  const z = 1.12;
  for (let i = 1; i < STAIRS.steps; i++) {
    const below = STAIRS.x0 + (i - 1) * STAIRS.run;
    const top = STAIRS.rise * (i + 1);
    steps.push(
      retry(
        [goto([below + 0.08, z], { tol: 0.04, timeout: 6 }), face({ yaw: PI / 2 }), jump({ takeoff: [below + 0.1, z], toward: [below + STAIRS.run + 0.12, z], hold: 0.14 }), waitUntil(`on tread ${i}`, (w) => grounded(w) && y(w) > top - 0.03, { timeout: 2 })],
        (w) => grounded(w) && y(w) > top - 0.03,
        { tries: 3 },
      ),
    );
  }
  // The last tread (1.44 m) is the landing's own height: walk on.
  steps.push(goto([STAIRS.landing.x0 + 0.3, z], { tol: 0.06, timeout: 8 }), waitUntil('on the landing', (w) => grounded(w) && y(w) > STAIR_LANDING_Y - 0.03, { timeout: 3 }));
  return steps;
};

/** Route A's steps up to standing on AC2 (back alley), the laundry line's start. */
const upToAc2 = (): Step[] => {
  const all = routeOverFlood();
  const i = all.findIndex((s) => s.kind === 'retry' && s.until === onAc2);
  return all.slice(0, i + 1);
};

const ROUTES: Record<string, Record<string, CheeseRoute>> = {
  M11: {
    // Beside the pachinko front's west display window: from the mission start a step out from the doors, west along the glass.
    cheese_window: { region: 'shotengai', start: 'pachinko_front', steps: () => [goto([25.1, -3.3], { tol: 0.08, timeout: 10 }), onto(at(M11_MISSION, 'cheese_window'))] },
    // In island A's service gap (the chimney's twin): from the entrance (cp_hall) up the west aisle and into the gap's west end.
    cheese_gap_a: { region: 'pachinko', start: 'entrance', steps: () => [goto([1.0, 1.0], { tol: 0.12, timeout: 20 }), goto([1.0, 4.0], { tol: 0.1, timeout: 20 }), goto([2.0, 4.0], { tol: 0.06, timeout: 10 }), onto(at(M11_MISSION, 'cheese_gap_a'))] },
    // On island B's steel top past the chimney: from the top by the conduit (route B's end of the sprint), back west along it.
    cheese_top_b: { region: 'pachinko', start: 'b_top', steps: () => [goto([10.2, 8.1], { tol: 0.08, timeout: 10 }), waitUntil('on the top', onTopB, { timeout: 2 }), onto(at(M11_MISSION, 'cheese_top_b'))] },
  },
  M01: {
    // On the shrine dais behind the candle: the double jump to the dais edge (M01 beat 2), then along the dais.
    cheese_shrine: {
      region: 'den',
      start: 'a_ladder',
      steps: () => [
        retry(
          [goto(DAIS_JUMP.runUp, { tol: 0.08, timeout: 20 }), face({ yaw: PI }), jump({ toward: DAIS_JUMP.toward, takeoff: DAIS_JUMP.takeoff, hold: DAIS_JUMP.hold, double: DAIS_JUMP.double }), waitUntil('up on the dais', (w) => y(w) > SHRINE.h - 0.05, { timeout: 4 })],
          (w) => y(w) > SHRINE.h - 0.05,
          { tries: 3 },
        ),
        onto(at(M01_MISSION, 'cheese_shrine')),
      ],
    },
    // In front of Miso's stall: from the drawer's far side (cp_drawer) across the floor.
    cheese_stall: { region: 'den', start: 'a_bridge_west', steps: () => [onto(at(M01_MISSION, 'cheese_stall'), 20)] },
    // Between two sleeping pups: from the pipe's east end (cp_pipe), sneaking, the solution's way in.
    cheese_pups: {
      region: 'den',
      start: 'a_bridge_east',
      steps: () => {
        const c = at(M01_MISSION, 'cheese_pups');
        return [sneak(true), goto(c, { via: [[NESTS.pups[0].x - 0.7, -0.3], [NESTS.pups[0].x - 0.4, 0.4]], tol: 0.06, timeout: 30 })];
      },
    },
  },
  M02: {
    // On top of the pantry sacks: up their burlap face (a cloth climbable) from in front of them.
    cheese_sacks: {
      region: 'ramen_kitchen',
      start: 'floor_drain',
      steps: () => {
        const c = at(M02_MISSION, 'cheese_sacks');
        const foot: P = [SACKS.x0 - 0.12, c[1]];
        return [
          goto([SACKS.x0 - 0.4, c[1]], { tol: 0.06, timeout: 25 }),
          retry([goto(foot, { tol: 0.04, timeout: 10 }), face({ yaw: PI / 2 }), climb([SACKS.x0 + 0.3, c[1]], { timeout: 10 })], (w) => grounded(w) && y(w) > SACKS.height - 0.05, { tries: 3 }),
          onto(c),
        ];
      },
    },
    // By the trash bin: across the floor.
    cheese_bin: { region: 'ramen_kitchen', start: 'floor_drain', steps: () => [onto(at(M02_MISSION, 'cheese_bin'), 25)] },
    // In the pocket under the fridge: through its slot (a squeeze), as the M02 solution hides there.
    cheese_fridge: {
      region: 'ramen_kitchen',
      start: 'floor_drain',
      steps: () => [goto([1.75, -1.05], { tol: 0.08, timeout: 25 }), face({ yaw: PI / 2 }), onto(at(M02_MISSION, 'cheese_fridge'), 20)],
    },
  },
  M04: {
    // Along the kitchen's west wall north of the noren doorway: from the drain (cp_kitchen).
    cheese_kitchen: { region: 'ramen_kitchen', start: 'floor_drain', steps: () => [onto(at(M04_MISSION, 'cheese_kitchen'), 25)] },
    // On the ramen awning by the drainpipe: route A up (the drainpipe), then west along the awning.
    cheese_awning: { region: 'shotengai', start: 'ramen_noren', steps: () => [...routeAUp(), onto(at(M04_MISSION, 'cheese_awning'))] },
    // On the pharmacy's flattened boxes across the arcade.
    // P7-277b: out from the noren and round the broom on pier 8 and the sleeper's bag by the pharmacy's boxes.
    cheese_pharmacy: { region: 'shotengai', start: 'ramen_noren', steps: () => [goto([6.3, -3.3], { tol: 0.1, timeout: 8 }), goto([8.3, -3.35], { tol: 0.1, timeout: 12 }), onto(at(M04_MISSION, 'cheese_pharmacy'), 25)] },
  },
  M05: {
    // On the tobacconist's awning past the lantern line's end: route A up and along the line, then east along the awning.
    cheese_awning: { region: 'shotengai', start: 'ramen_noren', steps: () => [...routeAUp(), ...routeALine(), onto(at(M05_MISSION, 'cheese_awning'))] },
    // On AC2's top past the laundry line's start: route A over the flood up to AC2.
    cheese_ac2: { region: 'back_alley', start: 'arcade_back', steps: () => [...upToAc2(), sneak(true), onto(at(M05_MISSION, 'cheese_ac2'))] },
    // On the external stairs' landing: from the first step (where the flood's sweep puts a rat), up the treads.
    cheese_landing: { region: 'back_alley', start: 'w_reset', steps: () => [...stairHops(), onto(at(M05_MISSION, 'cheese_landing'))] },
  },
  M07: {
    // On top of Miso's pantry: the den's pantry shelf run's first leg (a jump and a ledge grab) from the mission start; the
    // pull up lands on it.
    cheese_pantry: { region: 'den', start: 'a_pipe_foot', steps: () => [...pantryUp(), onto(at(M07_MISSION, 'cheese_pantry'), 6)] },
    // Behind the kitchen's mop bucket: from the drain (cp_kitchen) along the west wall.
    cheese_mop: { region: 'ramen_kitchen', start: 'floor_drain', steps: () => [goto([-2.36, 1.2], { tol: 0.08, timeout: 20 }), onto(at(M07_MISSION, 'cheese_mop'))] },
    // By the west wall behind Haru's nest: from the kitchen pipe's foot (cp_den) through the drawer slot, the walk home.
    cheese_nest: { region: 'den', start: 'a_pipe_out', steps: () => [...pipeToNest(), onto(at(M07_MISSION, 'cheese_nest'), 20)] },
  },
  M09: {
    // On the floor behind the bike rack, the strip the solution sneaks along: from the cover (cp_cover), west.
    cheese_rack: { region: 'shotengai', start: 'm09_cover', steps: () => [sneak(true), onto(at(M09_MISSION, 'cheese_rack'), 20)] },
    // On the cans bin's lid: route B's first move from the coin return (a jump and a pull up).
    cheese_bin: { region: 'shotengai', start: 'drop_tobacco_machine', steps: () => [...binUp(), onto(at(M09_MISSION, 'cheese_bin'), 6)] },
    // Beside the umbrella stand (beat 3's other hiding place): from the coin return west along the vending row.
    cheese_umbrella: { region: 'shotengai', start: 'drop_tobacco_machine', steps: () => [...cupToUmbrella(), onto(at(M09_MISSION, 'cheese_umbrella'), 15)] },
  },
  M16: {
    // On AC1's top at the alley's west end: a hop up onto the arcade's back landing from the floor in front of the AC stack,
    // then the AC stack route's first climb (route A: AC1's coil guard and the mantle), west along the top.
    cheese_ac1: {
      region: 'back_alley',
      start: 'ac_units',
      steps: () => [
        goto([1.7, -0.35], { tol: 0.06, timeout: 10 }),
        face({ yaw: -PI / 2 }),
        retry([goto([1.7, -0.35], { tol: 0.06, timeout: 6 }), jump({ takeoff: [1.42, -0.35], toward: [0.9, -0.35], hold: 0.14 }), waitUntil('on the landing', (w) => grounded(w) && y(w) > 0.15, { timeout: 3 })], (w) => grounded(w) && y(w) > 0.15, { tries: 3 }),
        ...routeOverFlood().slice(0, 4),
        waitUntil('on AC1', onAc1, { timeout: 2 }),
        onto(at(M16_MISSION, 'cheese_ac1'), 8),
      ],
    },
    // On the meter box's steel top (0.3 m) by the gas meters: a hop up from the floor in front of it (where the sprayer kneels
    // at bait_meter).
    cheese_meter: {
      region: 'back_alley',
      start: 'bait_meter',
      steps: () => [
        goto([5.28, 0.72], { tol: 0.05, timeout: 10 }),
        face({ yaw: 0 }),
        retry([goto([5.28, 0.72], { tol: 0.06, timeout: 6 }), jump({ takeoff: [5.28, 0.95], toward: [5.28, 1.36], hold: 0.2 }), waitUntil('on the meter box', (w) => grounded(w) && y(w) > 0.25, { timeout: 3 })], (w) => grounded(w) && y(w) > 0.25, { tries: 3 }),
        onto(at(M16_MISSION, 'cheese_meter'), 6),
      ],
    },
    // On the kitchen's back stoop (0.18 m) at its west end: a hop up from the alley floor in front of it.
    cheese_stoop: {
      region: 'back_alley',
      start: 'bait_meter',
      steps: () => [
        goto([4.6, -0.55], { tol: 0.06, timeout: 10 }),
        face({ yaw: PI }),
        retry([goto([4.6, -0.55], { tol: 0.06, timeout: 6 }), jump({ takeoff: [4.6, -0.82], toward: [4.6, -1.25], hold: 0.14 }), waitUntil('on the stoop', (w) => grounded(w) && y(w) > 0.15, { timeout: 3 })], (w) => grounded(w) && y(w) > 0.15, { tries: 3 }),
        onto(at(M16_MISSION, 'cheese_stoop'), 6),
      ],
    },
  },
  M17: {
    // In the east vending machine's pocket: through the 9 cm slot under its kickplate (a squeeze), east along the pocket.
    cheese_vending: { region: 'shotengai', start: 'vending_row', steps: () => [...intoVendingPocket(3, 0.24), onto(at(M17_MISSION, 'cheese_vending'), 6)] },
    // On track pillar P1's seat (2.3 m): route B's conduit and the mantle, then west along the seat.
    cheese_seat: { region: 'gadoshita', start: 'west_arch', steps: () => [...pillarUp(), waitUntil('on the seat', onSeat, { timeout: 2 }), onto(at(M17_MISSION, 'cheese_seat'), 6)] },
    // Under the drunk bench's east end: from the lane in front of it, in under the seat (0.45 m: the rat walks under it).
    cheese_bench: { region: 'gadoshita', start: 'drunk_bench', steps: () => [goto([7.2, 0.85], { tol: 0.06, timeout: 10 }), onto(at(M17_MISSION, 'cheese_bench'), 8)] },
  },
  M18: {
    // On AC5's top at its west end: the Thread-Line course's hook swing from AC4 (route C), the only way onto it.
    cheese_ac5: { region: 'back_alley', start: 'denki_vent', gadget: 'thread_line', steps: () => [...courseUp(), ...courseHook(), onto(at(M18_MISSION, 'cheese_ac5'), 6)] },
    // At the roof walkway's west end: up the walkway ladder (route E's rail), west along the grating.
    cheese_walkway_w: { region: 'shotengai', start: 'e_ladder', steps: () => [...ladderUp(), goto([23.3, LANE_Z], { tol: 0.1, timeout: 30 }), onto(at(M18_MISSION, 'cheese_walkway_w'), 8)] },
    // At its east end between the hatch ladder's rails: up the ladder, east along the grating under the hatch ladder's rungs.
    cheese_hatch: { region: 'shotengai', start: 'e_ladder', steps: () => [...ladderUp(), goto([37.5, LANE_Z], { tol: 0.1, timeout: 40 }), onto(at(M18_MISSION, 'cheese_hatch'), 8)] },
  },
  M24: {
    // On top of the pantry sacks: up their burlap face from in front of them (as M02's wedge), from the floor drain start.
    cheese_sacks: {
      region: 'ramen_kitchen',
      start: 'floor_drain',
      steps: () => {
        const c = at(M24_MISSION, 'cheese_sacks');
        const foot: P = [SACKS.x0 - 0.12, c[1]];
        return [
          goto([SACKS.x0 - 0.4, c[1]], { tol: 0.06, timeout: 25 }),
          retry([goto(foot, { tol: 0.04, timeout: 10 }), face({ yaw: PI / 2 }), climb([SACKS.x0 + 0.3, c[1]], { timeout: 10 })], (w) => grounded(w) && y(w) > SACKS.height - 0.05, { tries: 3 }),
          onto(c),
        ];
      },
    },
    // On the steel rack's top board: kitchen route 2's first leg (up the rack's south west post from the east lane).
    cheese_rack: { region: 'ramen_kitchen', start: 'a_rack', steps: () => [...rackUp().slice(0, 3), sneak(true), onto(at(M24_MISSION, 'cheese_rack'), 8), sneak(false)] },
    // On the alley's steel meter box (0.3 m) by the gas meters: a hop up from the floor in front of it.
    cheese_meter: {
      region: 'back_alley',
      start: 'bait_meter',
      steps: () => [
        goto([5.28, 0.72], { tol: 0.05, timeout: 10 }),
        face({ yaw: 0 }),
        retry([goto([5.28, 0.72], { tol: 0.06, timeout: 6 }), jump({ takeoff: [5.28, 0.95], toward: [5.28, 1.36], hold: 0.2 }), waitUntil('on the meter box', (w) => grounded(w) && y(w) > 0.25, { timeout: 3 })], (w) => grounded(w) && y(w) > 0.25, { tries: 3 }),
        onto(at(M24_MISSION, 'cheese_meter'), 6),
      ],
    },
  },
  M27: {
    // On the external stairs' landing at its east end (Mori walks by under it): the stair hops from the first step.
    cheese_landing: { region: 'back_alley', start: 'w_reset', steps: () => [...stairHops(), onto(at(M27_MISSION, 'cheese_landing'), 8)] },
    // On the futon airing at the back of roof A's laundry roof (route A's crate stair side): M22's jump onto its edge.
    cheese_futon: { region: 'rooftops', start: 'laundry_roof', steps: () => [...futonUp(), onto(at(M27_MISSION, 'cheese_futon'), 8)] },
    // In roof D's laundry maze by the north west tank's stand, under the sheets: over the crossing board and south.
    cheese_maze: { region: 'rooftops', start: 'c_plank_w', steps: () => [...overPlank().slice(0, 2), ...toMazeTank(), onto(at(M27_MISSION, 'cheese_maze'), 8)] },
  },
  M31: {
    // In the tunnel's north west corner behind the junk gate: a look back up the tunnel after the squeeze (from junk_gate).
    cheese_tunnel: { region: 'storm_drains', start: 'junk_gate', steps: () => [goto([0.2, -3.6], { tol: 0.1, timeout: 10 }), onto(at(M31_MISSION, 'cheese_tunnel'), 10)] },
    // At the far north end of the narrow east ledge over the canal: along the east wall from the south quay (reach_quay).
    cheese_ledge: { region: 'storm_drains', start: 'reach_quay', steps: () => [goto([0.98, -5.2], { tol: 0.08, timeout: 10 }), goto([0.98, -6.6], { tol: 0.08, timeout: 15 }), onto(at(M31_MISSION, 'cheese_ledge'), 15)] },
    // In the north quay's east corner by the pier: a few steps east of the ferry's north end (cp_raft, ferry_north).
    cheese_pier: { region: 'storm_drains', start: 'ferry_north', steps: () => [onto(at(M31_MISSION, 'cheese_pier'), 10)] },
  },
  M33: {
    // In the pocket under the planks (route C): from the culvert walkway's foot, the squeeze under the ramp and the deck.
    cheese_pocket: {
      region: 'storm_drains',
      start: 'fort_culvert',
      steps: () => [
        goto([-0.55, -15.17], { mode: 'sneak', tol: 0.04, timeout: 10 }),
        retry([goto([-0.55, -17.9], { mode: 'sneak', tol: 0.08, timeout: 30 }), waitUntil('out of the gap in the pocket', (w) => w.state().player?.mode === 'ground', { timeout: 4 })], (w) => (w.pos()?.[2] ?? 0) < -17.6 && w.state().player?.mode === 'ground', { tries: 3 }),
        onto(at(M33_MISSION, 'cheese_pocket'), 10),
      ],
    },
    // On the yard's west strip by the camp lamp's bucket (Gori's beat): through the gate, west along the yard's south side
    // north of B's crate steps, round the drum and up the strip.
    cheese_lamp: {
      region: 'storm_drains',
      start: 'fort_gate_in',
      steps: () => [goto([-0.95, -17.4], { tol: 0.08, timeout: 10 }), goto([-2.45, -17.45], { tol: 0.08, timeout: 10 }), goto([-3.12, -17.6], { tol: 0.08, timeout: 10 }), goto([-3.12, -18.45], { tol: 0.08, timeout: 10 }), onto(at(M33_MISSION, 'cheese_lamp'), 8)],
    },
    // In the ledger room's north west corner beside the trunk pipe: west of the ledger (round it, never into it), then north.
    cheese_room: { region: 'storm_drains', start: 'ledger_room', steps: () => [goto([-0.4, -20.95], { tol: 0.06, timeout: 10 }), onto(at(M33_MISSION, 'cheese_room'), 10)] },
  },
  M38: {
    // On the locker tops over locker 20 (the tops line's lookout): from the tops' west end (up the bath towel), east along them.
    cheese_tops: { region: 'sento', start: 'a_locker_top', steps: () => [...topsCheese().slice(0, -1), onto(at(M38_MISSION, 'cheese_tops'), 16)] },
    // Behind the hot water tank in the boiler room (from boiler_room: east past the chopping block, round the tank's south).
    cheese_tank: { region: 'sento', start: 'boiler_room', steps: () => [...tankCheese().slice(0, -1), onto(at(M38_MISSION, 'cheese_tank'), 8)] },
    // On the storm drains' east ledge at its north end, a few steps north of the outflow pipe's mouth (sento_outflow).
    cheese_ledge: { region: 'storm_drains', start: 'sento_outflow', steps: () => [...ledgeCheese().slice(0, -1), onto(at(M38_MISSION, 'cheese_ledge'), 8)] },
  },
  M44: {
    // On route C's high crate by R4: from the floor west of the crates, a hop onto each.
    cheese_crate: { region: 'kujo_facility', start: 'c_crates', steps: () => [...upStepCrates(), onto(at(M44_MISSION, 'cheese_crate'), 6)] },
    // In the far corner under the office desk: along the wall from the wires.
    cheese_desk: { region: 'kujo_facility', start: 'office_wires', steps: () => [goto([9.42, 7.8], { tol: 0.1, timeout: 8 }), onto(at(M44_MISSION, 'cheese_desk'), 6)] },
    // On the harbor stair's second stack (route A's first two hops), a look back from high up.
    cheese_stair: { region: 'harbor', start: 'a_foot', steps: () => [...upStairTwo(), onto(at(M44_MISSION, 'cheese_stair'), 6)] },
  },
  M46: {
    // On the crane house's roof by its south rim, a walk off route D's way east (d_roof).
    cheese_roof: { region: 'harbor', start: 'd_roof', steps: () => [goto([34.6, 23.5], { mode: 'sneak', tol: 0.1, timeout: 10 }), onto(at(M46_MISSION, 'cheese_roof'), 8)] },
    // At row 2's far east end, past where route C drops off the tops (c_gap_e).
    cheese_tops: { region: 'harbor', start: 'c_gap_e', steps: () => [goto([51.3, 20.8], { tol: 0.1, timeout: 12 }), onto(at(M46_MISSION, 'cheese_tops'), 8)] },
    // Behind the east stack by the cabin: from Tetsu's cage round the north of the stack.
    cheese_deck: { region: 'harbor', start: 'tetsu_cage', steps: () => [goto([44.7, 32.9], { tol: 0.08, timeout: 5 }), goto([44.72, 33.5], { tol: 0.08, timeout: 5 }), onto(at(M46_MISSION, 'cheese_deck'), 8)] },
  },
  M43: {
    // At the reagent shelf's west end: off the branch onto the shelf (route B's drop), west along its top, away from the bench.
    cheese_shelf: { region: 'kujo_facility', start: 'a_branch', steps: () => [...branchToShelfEnd(), onto(at(M43_MISSION, 'cheese_shelf'), 10)] },
    // On the fan box's south corner over the cage room's door (route A: through the wall on the duct, south instead of north).
    cheese_fan: { region: 'kujo_facility', start: 'a_fan_box', steps: () => [goto([16.15, 4.4], { tol: 0.08, timeout: 8 }), onto(at(M43_MISSION, 'cheese_fan'), 8)] },
    // Behind the feed sacks in the cage room's north west corner, under the monitor bank: along the west wall from the door.
    cheese_sacks: { region: 'kujo_facility', start: 'cage_room', steps: () => [goto([15.5, 6.2], { tol: 0.1, timeout: 8 }), goto([15.45, 8.9], { tol: 0.1, timeout: 8 }), onto(at(M43_MISSION, 'cheese_sacks'), 8)] },
  },
  M41: {
    // Behind Tetsu's mat by the south wall: from the start on the mat, off its south west corner.
    cheese_mat: { region: 'den', start: 'tetsu_mat', steps: () => [goto([3.12, 1.62], { tol: 0.08, timeout: 10 }), onto(at(M41_MISSION, 'cheese_mat'), 10)] },
    // On counter A east of the cord's top (the kitchen route's counter leg, cp_kitchen's next step): east along the counter.
    cheese_counter: { region: 'ramen_kitchen', start: 'counter_edge', steps: () => [goto([-0.85, -1.62], { tol: 0.08, timeout: 10 }), onto(at(M41_MISSION, 'cheese_counter'), 10)] },
    // At the walkway's west end: from route E's landing (the top of the ladder) out onto the walkway and west along it.
    cheese_walkway: { region: 'shotengai', start: 'e_landing', steps: () => [goto([29.25, -2.6], { tol: 0.08, timeout: 10 }), goto([25.0, -2.6], { tol: 0.12, timeout: 20 }), onto(at(M41_MISSION, 'cheese_walkway'), 10)] },
  },
  M50: {
    // P6-039: from the noren across the arcade behind the umbrella stand on the south row (M09's wedge).
    cheese_umbrella: { region: 'shotengai', start: 'ramen_noren', steps: () => [...norenToUmbrella(), onto(at(M50_MISSION, 'cheese_umbrella'), 8)] },
    // Under the pachinko parlour's display window, on the way to the walkway ladder (M11's wedge).
    cheese_window: { region: 'shotengai', start: 'pachinko_front', steps: () => [goto([25.1, -3.3], { tol: 0.08, timeout: 10 }), onto(at(M50_MISSION, 'cheese_window'))] },
    // The futon airing on roof A, from the laundry roof (M22's wedge).
    cheese_futon: { region: 'rooftops', start: 'laundry_roof', steps: () => [...futonUp(), onto(at(M50_MISSION, 'cheese_futon'), 8)] },
  },
  M49: {
    // P6-036: the Kurosawa roof (from the door): the south wedge by vent A, the skylight's top, behind the condenser plant.
    cheese_vent: { region: 'kurosawa_hq', start: 'roof_door', steps: () => [...ventCheese(), onto(at(M49_MISSION, 'cheese_vent'), 10)] },
    cheese_skylight: { region: 'kurosawa_hq', start: 'roof_door', steps: () => [...skylightCheese(), onto(at(M49_MISSION, 'cheese_skylight'), 10)] },
    cheese_plant: { region: 'kurosawa_hq', start: 'roof_door', steps: () => [...plantCheese(), onto(at(M49_MISSION, 'cheese_plant'), 10)] },
  },
  M40: {
    // P5-033: Gonzo's arena (route A round the walkway; the low ring behind the south junk pile).
    cheese_gap: { region: 'storm_drains', start: 'arena_low', steps: () => [...gapCheese(), onto(at(M40_MISSION, 'cheese_gap'), 10)] },
    cheese_walk_west: { region: 'storm_drains', start: 'valve_a', steps: () => [...westCheese(), onto(at(M40_MISSION, 'cheese_walk_west'), 8)] },
    cheese_north: { region: 'storm_drains', start: 'arena', steps: () => [...northCheese(), onto(at(M40_MISSION, 'cheese_north'), 10)] },
  },
  M35: {
    // Under the interrogation table: a step north of the way across the room from vent B (vent_b_in, cp_entry).
    cheese_table: { region: 'koban', start: 'vent_b_in', steps: () => [goto([1.0, 8.95], { tol: 0.08, timeout: 10 }), onto(at(M35_MISSION, 'cheese_table'), 10)] },
    // Under the camera room's monitor desk, in its corner by the hide spot (from the recorder rack's front, camera_room).
    cheese_monitor: { region: 'koban', start: 'camera_room', steps: () => [goto([5.55, 10.0], { tol: 0.08, timeout: 10 }), onto(at(M35_MISSION, 'cheese_monitor'), 10)] },
    // In the evidence room's west nook under the fan's chain, between the west lockers' end and the corner shelf (from inside
    // the door, evidence_room: along the north shelf's foot, then south).
    cheese_nook: { region: 'koban', start: 'evidence_room', steps: () => [goto([8.3, 10.15], { tol: 0.08, timeout: 10 }), goto([7.6, 10.05], { tol: 0.08, timeout: 10 }), onto(at(M35_MISSION, 'cheese_nook'), 10)] },
  },
  M30: {
    // On roof C behind the antenna mast (round its plinth's west side), off the walk to the crossing board.
    cheese_mast: { region: 'rooftops', start: 'antenna', steps: () => [goto([20.9, 11.4], { tol: 0.1, timeout: 10 }), ...toMastCheese()] },
    // In the maze's south east cell by its tank's stand: from the north west cell through the cross line's gap, under a sheet.
    cheese_maze: { region: 'rooftops', start: 'maze_mid', steps: () => [...toMazeCheese(), onto(at(M30_MISSION, 'cheese_maze'), 8)] },
    // On the catwalk's east end over the slot (hq_view): east along the grating past the sign bay from the leg's top.
    cheese_catwalk: { region: 'rooftops', start: 'billboard_catwalk', steps: () => [goto([33.0, 1.95], { tol: 0.1, timeout: 15 }), ...toCatwalkCheese(), onto(at(M30_MISSION, 'cheese_catwalk'), 8)] },
  },
  M28: {
    // On the matchbox chest's top at its north end, by the pier: up the chest's east flood board from the middle room.
    cheese_chest: { region: 'den', start: 'a_chest_east', steps: () => [...chestFromWater(), goto([-0.85, 0.95], { tol: 0.05, timeout: 8 }), onto(at(M28_MISSION, 'cheese_chest'), 8)] },
    // On Denki's bench in the east room (the past's plank bench, 0.30 m): a hop up from the floor in front of its east crate
    // (P7-244: the plank spans an open gap between two crates, so the hop goes where a crate stands under it), then along.
    cheese_bench: {
      region: 'den',
      start: 'denki_bench',
      steps: () => {
        const c = at(M28_MISSION, 'cheese_bench');
        const hx = BENCH.cx + BENCH_PAST.crateX;
        const onBench = (w: World): boolean => grounded(w) && y(w) > 0.27;
        return [
          goto([hx, -1.38], { tol: 0.05, timeout: 10 }),
          face({ yaw: PI }),
          retry([goto([hx, -1.38], { tol: 0.06, timeout: 6 }), jump({ takeoff: [hx, -1.48], toward: [hx, -1.7], hold: 0.3 }), waitUntil('on the bench', onBench, { timeout: 3 })], onBench, { tries: 3 }),
          // Along the plank's middle (it is 26 cm deep, open underneath: a turn at its front edge stepped off it).
          goto([hx, -1.79], { tol: 0.04, timeout: 4 }),
          goto([c[0] + 0.04, -1.79], { tol: 0.04, timeout: 6 }),
          onto(c, 6),
        ];
      },
    },
    // On the shrine dais behind its west candle: up the shrine's flood board from the start's nest.
    cheese_shrine: { region: 'den', start: 'spawn_nest', steps: () => [goto([-1.92, 1.3], { tol: 0.1, timeout: 20 }), ...westToDais(), goto([-2.2, -1.62], { tol: 0.06, timeout: 10 }), onto(at(M28_MISSION, 'cheese_shrine'), 8)] },
  },
  M26: {
    // On the hot water pipe over the changing room's east end: route A from the locker tops (the way the solution walks).
    cheese_pipe: { region: 'sento', start: 'a_locker_top', steps: () => [...topsToL12(), ...pipeCheese().slice(0, 4), onto(at(M26_MISSION, 'cheese_pipe'), 6)] },
    // Behind the massage chair against the glass wall: along the slot between them from its west end.
    cheese_massage: { region: 'sento', start: 'changing_room', steps: () => [goto([8.7, 4.6], { tol: 0.08, timeout: 12 }), goto([8.85, 4.9], { tol: 0.05, timeout: 8 }), onto(at(M26_MISSION, 'cheese_massage'), 8)] },
    // On the folded towel on the bath's bucket stack: route B's hops, the stool and the stack, from in front of them.
    cheese_buckets: {
      region: 'sento',
      start: 'bucket_stack',
      steps: () => {
        const onStool = (w: World): boolean => grounded(w) && Math.abs(y(w) - 0.2) < 0.03;
        const onStack = (w: World): boolean => grounded(w) && Math.abs(y(w) - 0.42) < 0.03;
        return [
          face({ yaw: 0 }),
          retry([goto([8.4, 8.95], { tol: 0.04, timeout: 6 }), jump({ toward: [8.4, 9.3], hold: 0.2 }), waitUntil('on the stool', onStool, { timeout: 2 })], onStool, { tries: 3 }),
          retry([goto([8.4, 9.3], { tol: 0.04, timeout: 4 }), jump({ toward: [8.4, 9.56], hold: 0.26 }), waitUntil('on the bucket stack', onStack, { timeout: 2 })], onStack, { tries: 3 }),
          onto(at(M26_MISSION, 'cheese_buckets'), 6),
        ];
      },
    },
  },
  M23: {
    // Behind the north fox statue's plinth (its hide spot): up the stone steps from the street, round the gate's north post.
    cheese_fox: { region: 'inari_shrine', start: 'steps_bottom', steps: () => [...stairsUp(), goto([4.8, 5.6], { tol: 0.1, timeout: 10 }), goto([4.75, 7.6], { tol: 0.08, timeout: 10 }), onto(at(M23_MISSION, 'cheese_fox'), 8)] },
    // On the north torii bases' sill in the tunnel's first section: along the slabs from the mouth, a hop north onto the sill.
    cheese_sill: {
      region: 'inari_shrine',
      start: 'torii_tunnel_start',
      steps: () => {
        const onSill = (w: World): boolean => grounded(w) && Math.abs(y(w) - SILL.top) < 0.03;
        return [
          ...slabsToSill().slice(0, 3),
          retry([goto([9.08, 5.2], { tol: 0.04, timeout: 4 }), face({ yaw: 0 }), jump({ toward: [9.08, TORII_N - 0.13], hold: 0.26 }), waitUntil('up on the north sill', onSill, { timeout: 2 })], onSill, { tries: 3 }),
          face({ yaw: PI / 2 }),
          onto(at(M23_MISSION, 'cheese_sill'), 15),
          sneak(false),
        ];
      },
    },
    // Under the offering table's cloth, in from its open north side: off the table's north edge (from the offering table).
    cheese_cloth: { region: 'inari_shrine', start: 'offering_table', steps: () => [...tableDownNorth(), ...underTable()] },
  },
  M20: {
    // In island B's service gap east of the chimney: the west aisle from the entrance, into the gap's west end, along it.
    cheese_gap_b: { region: 'pachinko', start: 'entrance', steps: () => [goto([1.0, 1.0], { tol: 0.12, timeout: 20 }), goto([1.0, 4.0], { tol: 0.1, timeout: 20 }), goto([1.0, 7.95], { tol: 0.1, timeout: 20 }), goto([1.95, 8.0], { tol: 0.06, timeout: 10 }), onto(at(M20_MISSION, 'cheese_gap_b'))] },
    // On the carton stack in the staff corridor: route A's drop off the rack (under the cable line's end) onto it.
    cheese_stack: { region: 'pachinko', start: 'a_rack', steps: () => [sneak(true), retry([goto([15.37, 5.98], { tol: 0.06, timeout: 8 }), waitUntil('on the stack', onStack, { timeout: 3 })], onStack, { tries: 2 }), onto(at(M20_MISSION, 'cheese_stack'), 8), sneak(false)] },
    // Behind the trash bags' west end by the alley's north wall (after the dive, on the way to the drain), from cp_alley.
    cheese_trash: { region: 'back_alley', start: 'arcade_back', steps: () => [goto([8.6, -0.45], { tol: 0.1, timeout: 30 }), onto(at(M20_MISSION, 'cheese_trash'), 10)] },
  },
  M22: {
    // On the futon airing at the back of the laundry roof (under the canopy): from cp_laundry, a jump at its east end.
    cheese_futon: { region: 'rooftops', start: 'laundry_roof', steps: () => [...futonUp(), onto(at(M22_MISSION, 'cheese_futon'), 8)] },
    // In the shade under the water tank's stand on roof B: from the nest (cp_nest), off the machine room roof's west edge.
    cheese_stand: { region: 'rooftops', start: 'karasu_nest', steps: () => [...nestToRoofB(), onto(at(M22_MISSION, 'cheese_stand'), 8)] },
    // On the antenna mast's plinth between its legs: from roof C by the box gutter (where the bridge objective ends).
    cheese_mast: { region: 'rooftops', start: 'gutter_ball', steps: () => [...toMastNorth(), onto([21.4, 11.04], 8)] },
  },
  M10: {
    // On Denki's bench: from Tetsu's mat (the start), M01's bench hop.
    cheese_bench: { region: 'den', start: 'tetsu_mat', steps: () => [...benchUp(), onto(at(M10_MISSION, 'cheese_bench'), 6)] },
    // On the range's steel back shelf: kitchen route 1 up to the salt board, the short hop onto the steel, west to the wedge.
    cheese_back_shelf: { region: 'ramen_kitchen', start: 'a_cord', steps: () => [...saltUp(), ...backShelfCheese(undefined, at(M10_MISSION, 'cheese_back_shelf')).slice(0, 1), onto(at(M10_MISSION, 'cheese_back_shelf'), 8)] },
    // On top of the pantry sacks: up their burlap face (a cloth climbable) from in front of them.
    cheese_sacks: {
      region: 'ramen_kitchen',
      start: 'floor_drain',
      steps: () => {
        const c = at(M10_MISSION, 'cheese_sacks');
        const foot: P = [SACKS.x0 - 0.12, 1.6];
        return [
          goto([SACKS.x0 - 0.4, 1.6], { tol: 0.06, timeout: 25 }),
          retry([goto(foot, { tol: 0.04, timeout: 10 }), face({ yaw: PI / 2 }), climb([SACKS.x0 + 0.3, 1.6], { timeout: 10 })], (w) => grounded(w) && y(w) > SACKS.height - 0.05, { tries: 3 }),
          onto(c),
        ];
      },
    },
  },
};

/** P3-035: on the corridor's carton stack (pachinko route A's step down off the rack under the cable line's end). */
const onStack = (w: World): boolean => grounded(w) && Math.abs(y(w) - 0.9) < 0.04;

const MISSIONS = [M50_MISSION, M01_MISSION, M02_MISSION, M04_MISSION, M05_MISSION, M07_MISSION, M09_MISSION, M10_MISSION, M11_MISSION, M16_MISSION, M17_MISSION, M18_MISSION, M20_MISSION, M22_MISSION, M23_MISSION, M24_MISSION, M26_MISSION, M27_MISSION, M28_MISSION, M30_MISSION, M31_MISSION, M33_MISSION, M35_MISSION, M38_MISSION, M40_MISSION, M41_MISSION, M43_MISSION, M44_MISSION, M46_MISSION, M49_MISSION];
/** P3-031: a mission's own variant of a region, when it is not the one built under the region's id (M16's dusk alley). */
const BUILD_OF: Record<string, Record<string, string>> = { M27: { back_alley: 'back_alley_dusk', rooftops: 'rooftops_all' }, M30: { rooftops: 'rooftops_all' }, M16: { back_alley: 'back_alley_dusk' }, M24: { ramen_kitchen: 'ramen_kitchen_past', back_alley: 'back_alley_past' }, M28: { den: 'den_past_m28' } };

describe('every hidden cheese has a route a player can take, headless (P2-173)', () => {
  it('each built mission\'s three wedges have a route here', () => {
    for (const def of MISSIONS) {
      expect(def.cheese.length, def.id).toBe(3);
      expect(Object.keys(ROUTES[def.id] ?? {}).sort(), def.id).toEqual(def.cheese.map((c) => c.id).sort());
      for (const c of def.cheese) expect(ROUTES[def.id]?.[c.id]?.region, `${def.id} ${c.id}`).toBe(c.region);
    }
  });

  for (const def of MISSIONS) {
    for (const c of def.cheese) {
      it(`${def.id} ${c.id}`, async () => {
        const route = ROUTES[def.id]?.[c.id];
        expect(route).toBeDefined();
        const reg = regions[BUILD_OF[def.id]?.[route!.region] ?? route!.region]!;
        const a = reg.anchors[route!.start];
        expect(a, route!.start).toBeDefined();
        const cheese = c.at as Vec3Tuple;
        const run = await driveRoute(route!.steps(), { region: reg.built, anchors: reg.anchors, start: a!.pos, yaw: a!.yaw ?? 0, seed: 900 + def.cheese.indexOf(c), scale: 4, maxFrameMs: 40, ...(route!.gadget ? { gadget: route!.gadget } : {}) });
        const where = `${def.id} ${c.id}: ${run.r.reason ?? ''} path ${run.tr.path.join(' ')} end ${run.end.map((n) => n.toFixed(3))} cheese ${cheese.join(',')} t ${run.tr.t.toFixed(1)}`;
        expect(run.r.ok, where).toBe(true);
        expect(withinAnchor(run.end, cheese, CHEESE_PICKUP_RADIUS, 0.2), where).toBe(true);
      });
    }
  }
});
