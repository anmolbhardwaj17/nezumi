import { climb, face, goto, jump, retry, sneak, waitUntil, when } from '../../debug/autopilot/steps';
import type { Step, World } from '../../debug/autopilot/types';
import { CAP_TOP, EMA, KENTO, POLES, ROOF, SHIMENAWA, SHRINE_ANCHORS, SILL, SILL_S_Z, STEPS, stepTop, stepX, TABLE, TORII, TOPS_2, EAVES_CABLE } from '../../world/regions/inari_shrine/layout';
import { CAPSULE_AT, CHEESE } from '../m23/data';

/**
 * P4-028: M23's walks in the Inari shrine as autopilot steps (input only), shared by the solution and the headless tests
 * (`m23Routes.test.ts`, `cheeseReach.test.ts`). Route A (layout.ts ROUTES.A, "stepping slabs, torii bases and crossbeams")
 * up to the offering table; back west along the stepping slabs to the tunnel's mouth; route B's second half from the west
 * lantern pole (the pole, the lantern string, the east cap, the shimenawa) onto the eave; north along it and up the old cable.
 * Each list starts where its first goto can walk from and ends standing on its last point.
 */
type P = [number, number];
const PI = Math.PI;
const y = (w: World): number => w.pos()?.[1] ?? 0;
const x = (w: World): number => w.pos()?.[0] ?? 0;
const mode = (w: World): string | undefined => w.state().player?.mode;
const grounded = (w: World): boolean => mode(w) === 'ground';
const at = (name: string): P => {
  const a = SHRINE_ANCHORS[name]?.pos;
  return [a?.[0] ?? 0, a?.[2] ?? 0];
};
/** Standing on a top `h` m high (on the floor mode, within `tol`). */
export const onTop = (h: number, tol = 0.04) => (w: World): boolean => grounded(w) && Math.abs(y(w) - h) < tol;
const ZC = TORII.z;

/** The tunnel's mouth at the forecourt (torii_tunnel_start). */
export const MOUTH: P = at('torii_tunnel_start');

/**
 * From steps_bottom: across the street and up the five stone steps (0.2 m each) and the precinct's edge onto the sando, a
 * hop a tread from 0.2 m short of its riser (a hop that comes back down is walked again).
 */
export const stairsUp = (): Step[] => {
  const steps: Step[] = [goto([stepX(0) - 0.3, ZC], { tol: 0.05, timeout: 10 }), face({ yaw: PI / 2 })];
  for (let k = 0; k <= STEPS.n; k++) {
    const riser = stepX(k);
    const top = k < STEPS.n ? stepTop(k) : 0.015;
    const up = (w: World): boolean => grounded(w) && y(w) > top - 0.03;
    steps.push(
      retry(
        [goto([riser - 0.22, ZC], { tol: 0.04, timeout: 6, mode: 'sneak' }), jump({ takeoff: [riser - 0.2, ZC], toward: [riser + 0.15, ZC], hold: 0.2 }), waitUntil(`up on ${k < STEPS.n ? `stone step ${k + 1}` : 'the sando'}`, up, { timeout: 2 })],
        up,
        { tries: 3 },
      ),
    );
  }
  return steps;
};

/** Along the sando under the gate, between the fox statues, to the tunnel's mouth. */
export const sandoToMouth = (): Step[] => [goto([MOUTH[0] - 0.3, ZC], { tol: 0.08, timeout: 12 }), goto(MOUTH, { tol: 0.06, timeout: 6 })];

export const onFloor = (w: World): boolean => grounded(w) && y(w) < 0.1;
export const onSill = onTop(SILL.top, 0.03);
const onKentoFoot = onTop(KENTO.base.top, 0.03);
const onKentoCap = onTop(KENTO.top, 0.04);
const onTops = onTop(TORII.top, 0.05);
export const onTable = onTop(TABLE.top, 0.04);
const onRail = (w: World): boolean => mode(w) === 'balance' && y(w) > EMA.top - 0.1;

/** Into the tunnel along the stepping slabs (sneaking), a hop onto the south torii bases' sill, east along it. */
export const slabsToSill = (): Step[] => [
  sneak(true),
  face({ yaw: PI / 2 }),
  goto([9.08, ZC], { tol: 0.06, timeout: 20 }),
  goto([9.08, 4.8], { tol: 0.03, timeout: 4 }),
  retry([goto([9.08, 4.8], { tol: 0.04, timeout: 4 }), face({ yaw: PI }), jump({ toward: [9.08, SILL_S_Z - 0.04], hold: 0.26 }), waitUntil('up on the sill', onSill, { timeout: 2 })], onSill, { tries: 3 }),
  face({ yaw: PI / 2 }),
  goto([SILL.x1 - 0.08, SILL_S_Z], { tol: 0.04, timeout: 25 }),
];

/** From the sill's east end: a hop onto the wooden lantern's stone foot, round to its west face, the climb onto its cap. */
export const sillToKento = (): Step[] => [
  retry([goto([SILL.x1 - 0.08, SILL_S_Z], { tol: 0.04, timeout: 6 }), jump({ toward: [KENTO.base.x0 + 0.14, SILL_S_Z], hold: 0.16 }), waitUntil("up on the lantern's foot", onKentoFoot, { timeout: 2 })], onKentoFoot, { tries: 3 }),
  goto([KENTO.x0 - 0.1, (KENTO.z0 + KENTO.z1) / 2], { tol: 0.03, timeout: 4 }),
  face({ yaw: PI / 2 }),
  retry([goto([KENTO.x0 - 0.1, (KENTO.z0 + KENTO.z1) / 2], { tol: 0.04, timeout: 4 }), climb([(KENTO.x0 + KENTO.x1) / 2, (KENTO.z0 + KENTO.z1) / 2], { timeout: 12 })], onKentoCap, { tries: 3 }),
];

/** On the floor in the tunnel's break (a fall off the lantern's cap or a missed jump onto the crossbeams lands there). */
const inBreak = (w: World): boolean => onFloor(w) && x(w) > KENTO.base.x0 - 0.4 && x(w) < TOPS_2.x0 + 0.6;
/** From the break's floor back up: a hop onto the lantern's foot from the west, round to its west face, the climb. */
const backOntoKento = (): Step[] => [
  goto([KENTO.base.x0 - 0.25, SILL_S_Z], { tol: 0.06, timeout: 8 }),
  face({ yaw: PI / 2 }),
  retry([goto([KENTO.base.x0 - 0.22, SILL_S_Z], { tol: 0.04, timeout: 6 }), jump({ toward: [KENTO.base.x0 + 0.14, SILL_S_Z], hold: 0.2 }), waitUntil("up on the lantern's foot", onKentoFoot, { timeout: 2 })], onKentoFoot, { tries: 3 }),
  goto([KENTO.x0 - 0.1, (KENTO.z0 + KENTO.z1) / 2], { tol: 0.03, timeout: 4 }),
  face({ yaw: PI / 2 }),
  retry([goto([KENTO.x0 - 0.1, (KENTO.z0 + KENTO.z1) / 2], { tol: 0.04, timeout: 4 }), climb([(KENTO.x0 + KENTO.x1) / 2, (KENTO.z0 + KENTO.z1) / 2], { timeout: 12 })], onKentoCap, { tries: 3 }),
];

/**
 * From the lantern's cap: a jump onto the second section's crossbeam tops 0.17 m up (the forepaws catch their edge, a pull
 * up), pressed 0.14 m short of the cap's east edge after a short run (a press right under the tops' edge hits it). A jump
 * that falls into the break climbs the lantern again.
 */
export const kentoToTops = (): Step[] => [
  retry(
    [
      when(inBreak, backOntoKento()),
      goto([KENTO.x0 + 0.08, (KENTO.z0 + KENTO.z1) / 2], { tol: 0.03, timeout: 4, mode: 'sneak' }),
      face({ yaw: PI / 2 }),
      jump({ takeoff: [KENTO.x1 - 0.14, (KENTO.z0 + KENTO.z1) / 2], toward: [TOPS_2.x0 + 0.2, 4.3], hold: 0.3 }),
      waitUntil('up on the crossbeam tops', onTops, { timeout: 3 }),
    ],
    onTops,
    { tries: 3 },
  ),
];

/**
 * East along the crossbeam tops on the ema rail's line, off their end down onto the rail (balance), along it and off its east
 * end down onto the offering table's cloth.
 */
export const topsToTable = (): Step[] => [
  goto([12.5, 5.0], { tol: 0.08, timeout: 8 }),
  goto([15.3, EMA.z], { tol: 0.06, timeout: 25 }),
  goto([EMA.x1 - 0.12, EMA.z], { tol: 0.06, timeout: 30, until: onTable }),
  waitUntil('on the ema rail', (w) => onRail(w) || onTable(w), { timeout: 4 }),
  goto([TABLE.x0 + 0.3, EMA.z], { tol: 0.06, timeout: 8, until: onTable }),
  waitUntil('down on the offering table', onTable, { timeout: 4 }),
  sneak(false),
];

/** On the table west of the capsule (the rice tray to the south), facing it: the Take prompt's reach. */
export const CAPSULE_FRONT: P = [CAPSULE_AT[0] - 0.13, CAPSULE_AT[2]];
export const tableToCapsule = (): Step[] => [sneak(true), goto([19.7, 6.12], { tol: 0.05, timeout: 6 }), goto(CAPSULE_FRONT, { tol: 0.03, timeout: 6 }), face({ yaw: PI / 2 }), sneak(false)];

/** Off the table's north edge down onto the gravel (a 0.9 m drop), out from under its edge (the wedge's way in). */
export const tableDownNorth = (): Step[] => [goto([19.9, TABLE.z1 - 0.06], { tol: 0.05, timeout: 6 }), goto([19.9, TABLE.z1 + 0.35], { tol: 0.08, timeout: 6 }), waitUntil('down on the gravel', onFloor, { timeout: 4 })];

/** Under the offering table's cloth from its open north side (the hidden wedge). */
export const underTable = (): Step[] => [goto([CHEESE.cloth[0], TABLE.z1 + 0.25], { tol: 0.06, timeout: 6 }), face({ yaw: PI }), goto([CHEESE.cloth[0], CHEESE.cloth[2]], { tol: 0.06, timeout: 6, mode: 'sneak' })];

/** Out of the tunnel's mouth on the sando's south side, facing home: where the white cat is seen on the fox statue (`m23_chase`). */
export const CHASE_AT: P = at('m23_chase');

/**
 * From the capsule west of the rice tray, off the table's south edge down onto the sando (a 0.9 m drop), west along it past
 * the ema rack, through the tunnel along the stepping slabs and out of its mouth (`m23_chase`).
 */
export const tableToChase = (): Step[] => [
  goto([19.8, 6.08], { tol: 0.05, timeout: 6 }),
  goto([19.8, TABLE.z0 + 0.08], { tol: 0.05, timeout: 6 }),
  goto([19.8, TABLE.z0 - 0.4], { tol: 0.1, timeout: 6 }),
  waitUntil('down on the sando', onFloor, { timeout: 4 }),
  goto([16.1, ZC], { tol: 0.1, timeout: 12 }),
  sneak(true),
  goto([MOUTH[0] + 0.55, ZC], { tol: 0.08, timeout: 40 }),
  goto(CHASE_AT, { tol: 0.05, timeout: 6 }),
  sneak(false),
];

/** The west festival lantern pole: its foot (south side) and its cap. */
export const POLE_FOOT: P = [POLES.p1[0], POLES.p1[1] - 0.2];
export const onPoleCap = (w: World): boolean => onTop(CAP_TOP, 0.03)(w) && Math.abs(x(w) - POLES.p1[0]) < 0.1;
/** From the sando by the tunnel's mouth round its north west corner (clear of the north stone lantern) to the pole's foot. */
export const chaseToPole = (): Step[] => [
  goto([7.3, 6.05], { tol: 0.12, timeout: 8 }),
  goto([POLE_FOOT[0] - 0.05, POLE_FOOT[1] - 0.05], { tol: 0.1, timeout: 8 }),
  goto(POLE_FOOT, { tol: 0.04, timeout: 4 }),
];

/** Up the bamboo pole (steering at it every tick) and the mantle onto its cap. */
export const poleUp = (): Step[] => [face({ yaw: 0 }), retry([goto(POLE_FOOT, { tol: 0.05, timeout: 4 }), climb([POLES.p1[0], POLES.p1[1]], { timeout: 14 })], onPoleCap, { tries: 3 })];

export const onEave = (w: World): boolean => grounded(w) && y(w) > ROOF.edgeY - 0.05 && x(w) > ROOF.edgeX;
/** From the pole's cap east along the lantern string, over the east pole's cap, up the shimenawa onto the eave's north end. */
export const linesToEave = (): Step[] => [
  face({ yaw: PI / 2 }),
  goto([POLES.p2[0] - 0.12, POLES.p2[1]], { tol: 0.06, timeout: 40 }),
  goto([SHIMENAWA.end[0] + 0.1, SHIMENAWA.end[2]], { tol: 0.08, timeout: 40, until: onEave }),
  waitUntil('up on the eave', onEave, { timeout: 4 }),
];

/** On the eave north to the old cable's foot (lined up behind it, on its line) and up it: the link to the rooftops fires on it. */
const CABLE_DIR: P = (() => {
  const dx = EAVES_CABLE.mid[0] - EAVES_CABLE.foot[0];
  const dz = EAVES_CABLE.mid[2] - EAVES_CABLE.foot[2];
  const l = Math.hypot(dx, dz);
  return [dx / l, dz / l];
})();
export const eaveToCable = (): Step[] => [
  goto([EAVES_CABLE.foot[0] - CABLE_DIR[0] * 0.35, EAVES_CABLE.foot[2] - CABLE_DIR[1] * 0.35], { tol: 0.03, timeout: 12, mode: 'sneak' }),
  face({ yaw: Math.atan2(CABLE_DIR[0], CABLE_DIR[1]) }),
  goto([EAVES_CABLE.mid[0], EAVES_CABLE.mid[2]], { tol: 0.08, timeout: 20, until: (w) => w.region() !== 'inari_shrine' }),
];
