import type { Vec3Tuple } from '../../core/events';
import { climbDown, face, goto, gnaw, holdInteract, jump, retry, sneak, wait, waitUntil, when } from '../../debug/autopilot/steps';
import type { Step, World } from '../../debug/autopilot/types';
import { CULVERT_PATH, culvertLength } from '../../world/regions/connectors/facilityHarborLayout';
import { pathPointAt } from '../../world/prefabs/connectors/kit';
import { BELT, DRUM, KUJO_ANCHORS, RACK_TOP, SLOT_X, STAND_POLE, STEP_HI, STEP_LO, VALVE } from '../../world/regions/kujo_facility/layout';
import { HARBOR_ANCHORS } from '../../world/regions/harbor/layout';
import { CONNECTOR_ID, FACILITY_ID, FUSE_STAND, HARBOR_ID, ROUND_ID, TRAP_STAND } from '../m44/data';
import { hop } from './m43Routes';

/**
 * P6-022: M44's walks as autopilot steps (input only), shared by the solution and the headless tests. Haru alone from the office to
 * the wheel, the cage room, the last trap, by route C "over the office" to the hall's box, back through the office's floor slot
 * round to the prisoners, then the line by route E "the escort route". The waits read what a player
 * watches: the round man at the cage room's door, the staff on their way out.
 * Each list starts where its first goto can walk from and ends standing on its last point.
 */
type P = [number, number];
const at = (name: string): P => {
  const a = KUJO_ANCHORS[name]?.pos as Vec3Tuple | undefined;
  return [a?.[0] ?? 0, a?.[2] ?? 0];
};
const y = (w: World): number => w.pos()?.[1] ?? 0;
const SPRINT = { mode: 'sprint' as const };
const S = { mode: 'sneak' as const };
const mode = (w: World): string | undefined => w.state().player?.mode;
const ground = (w: World): boolean => mode(w) === 'ground';
const inFacility = (w: World): boolean => w.region() === FACILITY_ID;

/** Beside the office door, out of the landing's sight line. */
const DOOR_SIDE: P = [13.82, 6.55];
const DOOR_N: P = [14.6, 6.5];
const DOOR_S: P = [14.6, 2.6];
const OFFICE_WIRES = at('office_wires');
const WHEEL = at('sprinkler_valve');

/** The office's middle to the wires under the desk, all three. */
export const toWires = (): Step[] => [goto([10.3, 8.5], { tol: 0.1, timeout: 12 }), goto([OFFICE_WIRES[0] - 0.03, OFFICE_WIRES[1] - 0.02], { tol: 0.04, timeout: 8 })];
export const biteWires = (): Step[] => [gnaw(), wait(0.4), gnaw(), wait(0.4), gnaw()];

/** From under the desk to the office door's west side (he cannot see in along the door's line there). */
export const toDoorSide = (): Step[] => [goto([10.3, 8.5], { tol: 0.12, timeout: 8 }), goto(DOOR_SIDE, { tol: 0.08, timeout: 10 })];

/** The round man stands at the cage room's door (his back to the landing): the gap for the wheel. */
export const roundAtDoor = (w: World): boolean => {
  const g = w.guard(ROUND_ID);
  return !g || g.pos[0] > 15.3;
};

/** Over the landing, through the service door, to the wheel; the held turn. */
export const toWheel = (): Step[] => [goto(DOOR_N, { ...SPRINT, tol: 0.15, timeout: 5 }), goto(DOOR_S, { ...SPRINT, tol: 0.15, timeout: 5 }), goto([12.4, 1.0], { ...SPRINT, tol: 0.15, timeout: 5 }), goto(WHEEL, { tol: 0.06, timeout: 5 })];
// The prompt asks for the rat to face it: he can arrive on a turn (P6-022 flake, 1 in 3 under load). `face` only turns the camera, and
// the step's own creep went to the point he stood on (P6-054: 3 in 21 runs): it creeps at the wheel on the wall.
export const turnWheel = (): Step[] => [face({ yaw: Math.PI }), holdInteract({ focus: 'sprinkler_valve', at: [VALVE.at[0], VALVE.at[2]], timeout: 12 })];

/** The cage room's two walking out are past the hall door (they are gone from the rooms a rat walks next). */
export const cageRoomClear = (w: World): boolean => ['kujo_round', 'kujo_aisle', 'kujo_north'].every((id) => {
  const g = w.guard(id);
  return !g || g.pos[2] > 12;
});

/** Back over the landing, in by the cage room's door, round R3's west end into the north aisle. */
export const toNorthAisle = (): Step[] => [goto([14.6, 3.6], { tol: 0.15, timeout: 8 }), goto([15.75, 4.5], { tol: 0.15, timeout: 6 }), goto([16.7, 5.2], { tol: 0.15, timeout: 6 }), goto([16.7, 7.6], { tol: 0.15, timeout: 6 })];

/** Along the aisle north of the prisoners to the trap; the string. */
export const toTrap = (): Step[] => [goto([17.4, 8.9], { tol: 0.15, timeout: 6 }), goto([20.2, 9.3], { tol: 0.15, timeout: 8 }), goto([TRAP_STAND[0], TRAP_STAND[2]], { tol: 0.04, timeout: 6 })];
export const chewTrap = (): Step[] => [gnaw('m44_trap_string')];

/** From the floor west of R4's crates (c_crates), a hop onto each. */
export const upStepCrates = (): Step[] => [...hop('the low crate', at('c_crates'), [19.46, 9.58], [19.85, 9.58], STEP_LO.top), ...hop('the high crate', [19.85, 9.52], [19.85, 9.64], [19.85, 10.02], STEP_HI.top)];

/** From the harbor stair's foot (a_foot), a hop onto its first two stacks. */
export const upStairTwo = (): Step[] => [...hop('stack one', [14.62, 6.5], [14.74, 6.5], [15.4, 6.5], 0.4), ...hop('stack two', [15.4, 6.5], [15.68, 6.5], [16.3, 6.5], 0.8)];

/**
 * Route C "over the office": round to the crates under R4, up them onto its wire tops, west to the cable drum, a balance along the
 * bundle over the belt's head and through the wall onto the monitor stand, its post down to the office floor, the floor slot north
 * (a squeeze) into the hall by the box. Haru alone: the prisoners wait in the aisle.
 */
export const routeC = (): Step[] => [
  goto([19.9, 9.15], { tol: 0.15, timeout: 6 }),
  goto(at('c_crates'), { tol: 0.05, timeout: 6 }),
  ...upStepCrates(),
  ...hop("R4's tops", [19.85, 9.95], [19.85, 10.1], [19.85, 10.55], RACK_TOP),
  goto([19.0, 10.55], { ...S, tol: 0.05, timeout: 8 }),
  ...hop('the cable drum', [19.0, 10.55], [18.82, 10.55], [18.42, 10.55], DRUM.top),
  goto([17.6, 10.55], { ...S, tol: 0.1, timeout: 8 }),
  goto([15.1, 10.55], { ...S, tol: 0.1, timeout: 20 }),
  goto([14.56, 10.55], { ...S, tol: 0.03, timeout: 6 }),
  sneak(true),
  climbDown([STAND_POLE.x, 10.55], { timeout: 20 }),
  sneak(false),
  goto([14.46, 10.12], { tol: 0.1, timeout: 6 }),
  goto([SLOT_X, 10.4], { tol: 0.1, timeout: 6 }),
  goto([SLOT_X, 10.8], { tol: 0.05, timeout: 6 }),
  goto([SLOT_X, 11.5], { tol: 0.1, timeout: 12 }),
  goto([SLOT_X, 11.75], { tol: 0.15, timeout: 6 }),
  waitUntil('through the slot', (w) => ground(w) && (w.pos()?.[2] ?? 0) > 11.3, { timeout: 5 }),
];

/** From the slot's mouth along the wall to the box; the cable. */
export const toBox = (): Step[] => [goto([FUSE_STAND[0] + 0.3, FUSE_STAND[2] + 0.1], { tol: 0.12, timeout: 6 }), goto([FUSE_STAND[0], FUSE_STAND[2]], { tol: 0.04, timeout: 6 })];
export const biteCable = (): Step[] => [gnaw('m44_fuse_cable')];

/** One step east to the slot's mouth, through it (route C's squeeze, south), the office, the landing, the cage room, the aisle. */
export const boxToAisle = (): Step[] => [
  goto([SLOT_X, 11.5], { tol: 0.05, timeout: 6 }),
  goto([SLOT_X, 10.5], { tol: 0.1, timeout: 12 }),
  goto([SLOT_X, 10.2], { tol: 0.15, timeout: 6 }),
  waitUntil('through the slot', (w) => ground(w) && (w.pos()?.[2] ?? 99) < 10.8, { timeout: 5 }),
  goto([14.6, 7.0], { ...SPRINT, tol: 0.2, timeout: 8 }),
  goto([14.6, 5.0], { ...SPRINT, tol: 0.2, timeout: 5 }),
  goto([15.75, 4.5], { ...SPRINT, tol: 0.2, timeout: 5 }),
  goto([16.7, 5.2], { ...SPRINT, tol: 0.2, timeout: 5 }),
  goto([16.7, 7.6], { ...SPRINT, tol: 0.2, timeout: 5 }),
  goto([19.0, 8.75], { tol: 0.15, timeout: 6 }),
];

/** Route E: to the belt's head from well back, a running hop on (from a stand it would be a climb the line cannot follow), the ride. */
export const lineOntoBelt = (): Step[] => [
  goto([BELT.a[0], 8.75], { tol: 0.08, timeout: 10 }),
  retry([goto([BELT.a[0], 8.85], { tol: 0.1, timeout: 6 }), jump({ takeoff: [BELT.a[0], 9.3], toward: [BELT.a[0], 10.1], hold: 0.4 }), waitUntil('standing', ground, { timeout: 3 })], (w) => Math.abs(y(w) - BELT.top) < 0.06 && ground(w), { tries: 3 }),
];

/** She stands and rides: the belt carries her through the curtain; off its end, over the dock line, through the door, to the lip. */
export const rideBelt = (): Step[] => [waitUntil('at the belt end', (w) => (w.pos()?.[2] ?? 0) > 15.9, { timeout: 30 })];
export const beltToDock = (): Step[] => [goto([BELT.a[0], 16.8], { tol: 0.1, timeout: 6 }), goto(at('loading_dock'), { tol: 0.15, timeout: 8 }), goto([BELT.a[0], 20.3], { tol: 0.15, timeout: 6 })];
export const dockToLip = (): Step[] => [when(inFacility, [goto(at('dock_lip'), { tol: 0.1, timeout: 12 })])];

/** The culvert's centre line, a point every metre (a straight goto cuts its bends). */
export const throughCulvert = (): Step[] => {
  const path = CULVERT_PATH();
  const L = culvertLength();
  const steps: Step[] = [];
  for (let s = 1.5; s < L; s = s + 1 > L - 0.5 && s < L - 0.2 ? L - 0.15 : s + 1) {
    const p = pathPointAt(path, s);
    steps.push(when((w) => w.region() === CONNECTOR_ID, [goto([p[0], p[1]], { tol: 0.25, timeout: 6 })]));
  }
  return steps;
};

const HW = (name: string): P => {
  const a = HARBOR_ANCHORS[name]?.pos as Vec3Tuple | undefined;
  return [a?.[0] ?? 0, a?.[2] ?? 0];
};
/** From the gate across the yard, through the west door, to the warehouse floor. */
export const yardToFloor = (): Step[] => [when((w) => w.region() === HARBOR_ID, [goto(HW('west_door'), { tol: 0.2, timeout: 12 })]), when((w) => w.region() === HARBOR_ID, [goto(HW('warehouse_floor'), { tol: 0.12, timeout: 14 })])];

