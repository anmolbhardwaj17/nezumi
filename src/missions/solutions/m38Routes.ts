import { climb, face, goto, hold, retry, sneak, tilt, wait, waitUntil, when } from '../../debug/autopilot/steps';
import type { Step, World } from '../../debug/autopilot/types';
import { BENCH, CHANNEL, LOCKERS, SENTO_ANCHORS, TOWEL } from '../../world/regions/sento/layout';
import { STORM_DRAINS_ANCHORS } from '../../world/regions/storm_drains/layout';
import { FORT_ANCHORS } from '../../world/regions/storm_drains/fortLayout';
import { REACH_ANCHORS } from '../../world/regions/storm_drains/reachLayout';
import { PIPE_PATH, pipeLength } from '../../world/regions/connectors/sentoDrainsLayout';
import { pathPointAt } from '../../world/prefabs/connectors/kit';
import { ATTENDANT_ID, CAT_ID, CHEESE, M38 } from '../m38/data';
import { quayToGrate } from './m31Routes';
import { inSump, onTops, sumpToDrain } from './m26Routes';

/**
 * P5-024: M38's walks as autopilot steps (input only), shared by the solution, the scenarios (`m38_stealth_steam`,
 * `m38_stealth_tops`) and the headless tests (`m38Routes.test.ts`, `cheeseReach.test.ts`). The bathhouse: through the noren,
 * north of the dozing bather's bench to the glass door's west side, then one of the two stealth lines into the bath hall and
 * to the boiler room's staff door with Ginko:
 *   steam   when the attendant has gone on to the bath front (his back to the hall's east side), through the glass door, up
 *           the east aisle into the steam pocket by the drain and out of it to the door's gap; Ginko follows.
 *   tops    first a lookout from the locker tops (Ginko told to wait at the towel), back down beside her; then at the glass
 *           door, when the attendant has come to his hall stop by the east aisle, Ginko is sent to rattle the stools by the
 *           island's west end: he goes to look, Haru walks to the door's gap and she follows when she is back.
 * Then through the gap to the envoy, the trap (the fish scrap thrown at the cat's far side, the shield fight), out the gap
 * through the steam pocket to the drain slide, the sump, the outflow, and in the storm drains south along the east ledge to
 * the quay and M31's way back to the grate. Each list starts where its first goto can walk from and ends standing on its
 * last point.
 */
type P = [number, number];
const PI = Math.PI;
const sAt = (name: string): P => {
  const a = SENTO_ANCHORS[name]?.pos;
  return [a?.[0] ?? 0, a?.[2] ?? 0];
};
const dAt = (name: string): P => {
  const a = (FORT_ANCHORS[name] ?? REACH_ANCHORS[name] ?? STORM_DRAINS_ANCHORS[name])?.pos;
  return [a?.[0] ?? 0, a?.[2] ?? 0];
};
const flat = (a: readonly number[], b: readonly number[]): number => Math.hypot((a[0] ?? 0) - (b[0] ?? 0), (a[2] ?? 0) - (b[2] ?? 0));
const mode = (w: World): string | undefined => w.state().player?.mode;
const y = (w: World): number => w.pos()?.[1] ?? 0;
const onFloor = (w: World): boolean => mode(w) === 'ground' && Math.abs(y(w)) < 0.05;

/** The noren's two sides; north of the bench's west end; the glass door's west side (behind the partition's tiled base). */
export const NOREN_IN: P = [2.6, 2.2];
export const NOREN_OUT: P = [3.25, 2.2];
export const BENCH_NW: P = [BENCH.x0 - 0.55, BENCH.z1 + 0.7];
export const DOOR_SIDE: P = [6.15, 4.55];
/** In the glass doorway, on the duckboard inside it. */
export const GLASS_OUT: P = [7.0, 4.82];
export const GLASS_IN: P = sAt('m38_glass_in');
/** The hall's east aisle; the steam pocket by the drain; the staff door's gap (hall side, boiler room side). */
export const AISLE: P = [8.4, 5.95];
export const AISLE_N: P = [9.8, 6.6];
export const DOOR_HALL: P = sAt('door_hall');
export const DOOR_BOILER: P = sAt('door_boiler');
export const MEET: P = sAt('boiler_room');
export const SLIDE_HEAD: P = sAt('b_slide');
/** The towel's foot (route A's climb) and where Ginko waits beside it. */
export const TOWEL_FOOT: P = sAt('a_towel');
/** The tops line's lookout on the locker tops (over lockers 9 and 10: the attendant's lane below). */
export const LOOKOUT: P = [LOCKERS.x0 + 1.9, 0.25];
/**
 * Where Haru sends Ginko to rattle in the tops line: the buckets west of the island, by the west wash stations (the far side
 * of the hall from the staff door), while the attendant sweeps the bath front: he goes west to look, his back to the door.
 */
export const RATTLE: P = [2.2, 6.2];

// ---- What a player watches: the attendant's lane and Ginko ------------------------------------------------------------

const ATT_LOCKERS: readonly number[] = SENTO_ANCHORS['att_lockers']?.pos ?? [7.6, 0, 1.3];
const ATT_HALL: readonly number[] = SENTO_ANCHORS['att_hall']?.pos ?? [8.9, 0, 6.3];
const ATT_BATH: readonly number[] = SENTO_ANCHORS['att_bath']?.pos ?? [4.6, 0, 9.25];
const att = (w: World) => w.guard(ATTENDANT_ID);
/** The attendant walks into the bath hall toward his stop by the east aisle (he has passed the glass door). */
export const attendantIntoHall = (w: World): boolean => {
  const g = att(w);
  if (!g) return true;
  return g.pos[2] > 5.3 && (g.goal === null || flat(g.goal, ATT_HALL) < 0.3 || flat(g.goal, ATT_BATH) < 0.3);
};
/** He has come to his hall stop by the east aisle and sweeps there (facing north), seen leaving it first. */
export const attendantAtHallStop = (): ((w: World) => boolean) => {
  let away = false;
  return (w) => {
    const g = att(w);
    if (!g) return true;
    const there = flat(g.pos, ATT_HALL) < 0.3;
    if (!there) away = true;
    return away && there;
  };
};
/** He sweeps at his hall stop by the east aisle now (facing north). */
export const attendantAtHall = (w: World): boolean => {
  const g = att(w);
  return !g || (flat(g.pos, ATT_HALL) < 0.3 && g.state === 'patrol');
};
/**
 * He has left his hall stop and walks west to the bath front (his back to the hall's east side; he sweeps there 6 s more):
 * the start of the window, never its end (once he sweeps the bath he soon walks back east).
 */
export const attendantToBath = (w: World): boolean => {
  const g = att(w);
  if (!g) return true;
  return g.state === 'patrol' && g.goal !== null && flat(g.goal, ATT_BATH) < 0.3 && flat(g.pos, ATT_HALL) > 0.2 && flat(g.pos, ATT_BATH) > 2.5;
};
/** He is at his stop in front of the lockers (sweeping, facing them) and seen arriving. */
export const attendantAtLockers = (): ((w: World) => boolean) => {
  let away = false;
  return (w) => {
    const g = att(w);
    if (!g) return true;
    const there = flat(g.pos, ATT_LOCKERS) < 0.3;
    if (!there) away = true;
    return away && there;
  };
};
/** He went to look at Ginko's rattle (an investigation or a search). */
export const attendantLooking = (w: World): boolean => {
  const g = att(w);
  return !g || g.state === 'investigate' || g.state === 'search' || g.state === 'suspicious';
};
/** He sweeps the bath front now (facing the bath). */
export const attendantAtBath = (w: World): boolean => {
  const g = att(w);
  return !g || (flat(g.pos, ATT_BATH) < 0.3 && g.state === 'patrol');
};
/** Ginko's snapshot. */
const ginko = (w: World) => w.ally?.() ?? null;
/** She stands within `d` m of Haru (following, not on a trip). */
export const ginkoNear = (d = 1.7) => (w: World): boolean => {
  const g = ginko(w);
  const p = w.pos();
  return !!g && !!p && flat(g.pos, p) < d && (g.ally === 'follow' || g.ally === 'wait');
};
/** She is back on Haru's trail (or still with him), not on a trip. */
export const ginkoHome = (w: World): boolean => {
  const g = ginko(w);
  return !g || (g.ally !== 'go' && g.ally !== 'rattle' && g.ally !== 'back');
};

/** A clean press of an action (released, held a moment, released). */
export const tap = (action: string, seconds = 0.12): Step[] => [hold(action, { seconds })];

// ---- The bathhouse: the changing room ----------------------------------------------------------------------------------

/** From entrance_shoes through the noren onto the changing room boards (Ginko behind). */
export const entranceToNoren = (): Step[] => [goto(NOREN_IN, { tol: 0.1, timeout: 12 }), goto(NOREN_OUT, { tol: 0.08, timeout: 8 })];

/** North of the dozing bather's bench (sneaking near him), to the glass door's west side (behind the partition's base). */
export const norenToDoorSide = (): Step[] => [
  sneak(true),
  goto(BENCH_NW, { tol: 0.12, timeout: 12 }),
  goto([BENCH.x1 - 0.2, BENCH.z1 + 0.75], { tol: 0.12, timeout: 12 }),
  sneak(false),
  goto(DOOR_SIDE, { tol: 0.08, timeout: 10 }),
];

/**
 * The steam line: through the glass door and east along the hall's south side to the gap (the steam by the drain on the left)
 * while the attendant walks off to the bath front.
 */
/** The hall step done (the game's own check: within 0.4 m of the gap, Ginko near) and Haru within 0.2 m of the gap. */
const hallDoneAtDoor = (w: World): boolean => {
  const p = w.pos();
  return !!p && Math.hypot(p[0] - DOOR_HALL[0], p[2] - DOOR_HALL[1]) <= 0.2 && w.mission().done.includes(M38.hall);
};

export const steamToDoor = (): Step[] => [
  goto(GLASS_OUT, { tol: 0.1, timeout: 8 }),
  goto(GLASS_IN, { tol: 0.1, timeout: 8 }),
  goto(AISLE, { tol: 0.15, timeout: 10 }),
  goto(AISLE_N, { tol: 0.15, timeout: 10 }),
  goto([DOOR_HALL[0] - 0.25, DOOR_HALL[1]], { tol: 0.1, timeout: 10 }),
  // P5-035: the last few cm end once the game has the hall step done within 0.2 m of the gap (one run in 3 stuck 0.18 m
  // short, inside the step's 0.4 m radius: a bot miss the soft `when` swallowed, never a skipped step).
  goto(DOOR_HALL, { tol: 0.06, timeout: 8, until: hallDoneAtDoor }),
];

/** The tops line, part 1: Ginko told to wait at the towel, up onto the locker tops, the lookout, back down beside her. */
export const towelLookout = (o: { until: (w: World) => boolean; timeout?: number }): Step[] => [
  sneak(true),
  goto([TOWEL_FOOT[0], 0.85], { tol: 0.08, timeout: 12 }),
  goto(TOWEL_FOOT, { tol: 0.04, timeout: 6 }),
  waitUntil('Ginko behind at the towel', ginkoNear(1.7), { timeout: 8 }),
  ...tap('ally_hold'),
  waitUntil('Ginko waiting', (w) => ginko(w)?.order === 'wait', { timeout: 3 }),
  retry([goto(TOWEL_FOOT, { tol: 0.05, timeout: 4 }), face({ yaw: PI / 2 }), climb([TOWEL.x + 0.2, TOWEL_FOOT[1]], { timeout: 12 }), waitUntil('up on the locker tops', onTops, { timeout: 3 })], onTops, { tries: 3 }),
  goto([LOCKERS.x0 + 0.35, 0.25], { tol: 0.06, timeout: 8 }),
  goto(LOOKOUT, { tol: 0.06, timeout: 12 }),
  face({ yaw: 0 }),
  waitUntil('the attendant seen from the tops', o.until, { timeout: o.timeout ?? 90 }),
  sneak(false),
  face({ yaw: -PI / 2 }),
  goto([LOCKERS.x0 + 0.3, 0.25], { tol: 0.06, timeout: 12 }),
  // Off the tops' front edge by the towel (sneak held: a soft landing), down beside her.
  sneak(true),
  face({ yaw: 0 }),
  goto([LOCKERS.x0 + 0.3, LOCKERS.z1 + 0.35], { tol: 0.08, timeout: 8, until: onFloor }),
  waitUntil('down on the boards', onFloor, { timeout: 4 }),
  goto([TOWEL_FOOT[0] + 0.3, 0.85], { tol: 0.08, timeout: 6 }),
  ...tap('ally_hold'),
  waitUntil('Ginko following again', (w) => ginko(w)?.order === 'follow', { timeout: 3 }),
];

/** From beside the towel north round the bench's west end to the glass door's west side. */
export const towelToDoorSide = (): Step[] => [sneak(false), goto([3.9, 1.7], { tol: 0.12, timeout: 10 }), sneak(true), goto(BENCH_NW, { tol: 0.12, timeout: 12 }), goto([BENCH.x1 - 0.2, BENCH.z1 + 0.75], { tol: 0.12, timeout: 12 }), sneak(false), goto(DOOR_SIDE, { tol: 0.08, timeout: 10 })];

/**
 * The tops line, part 2: into the glass doorway with Ginko, the marker on the stools by the island's west end, the distract;
 * when the attendant goes to look, east up the aisle to the gap while she runs back and follows.
 */
export const distractToDoor = (): Step[] => [
  goto(GLASS_OUT, { tol: 0.08, timeout: 8 }),
  goto(GLASS_IN, { tol: 0.08, timeout: 8 }),
  waitUntil('Ginko behind in the doorway', ginkoNear(1.7), { timeout: 8 }),
  face(RATTLE),
  // The look up (a player raises the view to send her far): the marker at the far end of her run.
  tilt(-0.8),
  wait(0.3),
  ...tap('ally_distract'),
  waitUntil('the attendant goes to look', attendantLooking, { timeout: 10 }),
  tilt(0.5),
  goto(AISLE, { tol: 0.15, timeout: 10 }),
  goto(AISLE_N, { tol: 0.15, timeout: 10 }),
  goto([DOOR_HALL[0] - 0.25, DOOR_HALL[1]], { tol: 0.1, timeout: 10 }),
  goto(DOOR_HALL, { tol: 0.06, timeout: 8 }),
];

/** Through the gap into the boiler room, to the envoy at boiler_room. */
export const doorToMeet = (): Step[] => [goto(DOOR_BOILER, { tol: 0.1, timeout: 8 }), goto([12.4, 6.0], { tol: 0.15, timeout: 10 }), goto(MEET, { tol: 0.06, timeout: 10 })];

// ---- The trap ------------------------------------------------------------------------------------------------------------

/** Where the fish scrap is thrown: past the cat toward the crate by the tank (the cat walks away from the rats to eat it). */
export const SCRAP_AIM: P = [14.0, 7.2];
const cat = (w: World) => (w.marketCats?.() ?? []).find((c) => c.id === CAT_ID) ?? null;
/** The cat is at its post by the door (guarding), or still running there. */
export const catOut = (w: World): boolean => {
  const c = cat(w);
  return !!c && (c.state === 'guard' || c.state === 'ambush');
};
export const catEating = (w: World): boolean => {
  const c = cat(w);
  return !!c && (c.state === 'eat' || c.state === 'lured');
};
/** The scrap: face past the cat toward the crate, one throw press, until it goes for the scrap (a second throw if not). */
export const throwScrap = (): Step[] => [
  waitUntil('the cat out of its lurk spot', catOut, { timeout: 8 }),
  face(SCRAP_AIM),
  // The look up (a player raises the view to throw far): the marker goes out to the far end of the throw.
  tilt(-1.2),
  retry([...tap('throw'), waitUntil('the cat goes for the scrap', catEating, { timeout: 4 })], catEating, { tries: 2 }),
  tilt(0.6),
];

// ---- The escape -----------------------------------------------------------------------------------------------------------

/** The boiler room's open floor for the fight bot (its dodges go toward it, never behind the boiler or into a corner). */
export const FIGHT_ARENA = { min: [11.45, 3.45] as [number, number], max: [13.9, 7.9] as [number, number] };
/**
 * From the boiler room to the gap's boiler room side (after the fight, wherever it ended): out of the room's south end by its
 * west side first (the boiler, the firewood and the chopping block fill the middle), then north to the gap.
 */
const px = (w: World): number => w.pos()?.[0] ?? 0;
const pz = (w: World): number => w.pos()?.[2] ?? 9;
export const toDoorBoiler = (): Step[] => [
  // East of the boiler and the chopping block: north first.
  when((w) => pz(w) < 3.4 && px(w) > 13.85, [goto([14.5, 3.6], { tol: 0.15, timeout: 10 })]),
  // Behind or beside the boiler (its south gap, the firebox side): west along it, past the turned cat's spot, then north.
  when((w) => pz(w) < 1.6 && px(w) <= 13.85, [goto([11.33, 0.55], { tol: 0.2, timeout: 10, until: (w) => px(w) < 11.6 }), goto([11.33, 3.6], { tol: 0.15, timeout: 12 })]),
  goto([12.3, 6.4], { tol: 0.2, timeout: 12 }),
  goto(DOOR_BOILER, { tol: 0.08, timeout: 10 }),
];

/** Out the gap, left (north) into the steam pocket by the drain, to the channel's head and down the slide into the sump. */
export const doorToSump = (): Step[] => [
  goto(DOOR_HALL, { tol: 0.1, timeout: 8 }),
  goto([10.1, 8.4], { tol: 0.12, timeout: 8 }),
  goto([SLIDE_HEAD[0], 9.4], { tol: 0.1, timeout: 10 }),
  goto(SLIDE_HEAD, { tol: 0.06, timeout: 8 }),
  face({ yaw: PI / 2 }),
  sneak(false),
  retry([goto([CHANNEL.x0 + 0.5, CHANNEL.z], { tol: 0.1, timeout: 8, until: (w) => mode(w) === 'slide' || inSump(w) }), waitUntil('down in the sump', inSump, { timeout: 8 })], inSump, { tries: 3 }),
];
export { sumpToDrain };

/**
 * The outflow pipe (the connector conn_sento_drains): down its S bends to the drains end's grate (the hand over). P5-114: the
 * region switches to storm_drains before the last points (the hand over is short of the pipe's end), and a goto started
 * after it walked at pipe coordinates in the drains until it timed out (~19 s of mission clock every run): each point is
 * walked only while Haru is still in the pipe.
 */
export const PIPE_CONNECTOR = 'conn_sento_drains';
export const inOutflowPipe = (w: World): boolean => w.region() === PIPE_CONNECTOR;
export const throughOutflowPipe = (): Step[] => {
  const path = PIPE_PATH();
  const L = pipeLength();
  const out: Step[] = [];
  for (let s = 0.9; s < L - 0.2; s += 0.6) {
    const p = pathPointAt(path, s);
    out.push(when(inOutflowPipe, [goto([p[0], p[1]], { tol: 0.14, timeout: 8 })]));
  }
  const end = pathPointAt(path, L - 0.05);
  out.push(when(inOutflowPipe, [goto([end[0], end[1]], { tol: 0.1, timeout: 8 })]));
  return out;
};

// ---- The storm drains -------------------------------------------------------------------------------------------------------

export const OUTFLOW: P = dAt('sento_outflow');
/**
 * From the outflow pipe's mouth south along the east ledge to the south quay. P5-109: up the ledge's middle onto the quay
 * first (z past CANAL.z1 -5.4), then west along it: the old straight line from the ledge to (0.55, -5.15) cut the canal's
 * corner (x < 0.8 while z < -5.4) and put Haru in the water, a swim Ginko cannot follow (blocked, rejoined only when he came
 * back within 0.4 m of her stop: by chance, so the grate wait timed out once). m38Routes.test.ts is the headless probe.
 */
export const outflowToQuay = (): Step[] => [
  goto([OUTFLOW[0] - 0.05, -6.2], { tol: 0.12, timeout: 10 }),
  goto([OUTFLOW[0] - 0.05, -5.15], { tol: 0.12, timeout: 10 }),
  goto([0.55, -5.15], { tol: 0.12, timeout: 10 }),
];
/**
 * From the south quay M31's way down the tunnel, through the junk gate and round the ring ledge, then into the alley
 * culvert's mouth and back north onto the landing at entrance_grate (Ginko behind in the culvert's light for the end talk).
 */
export const quayToGrateVia = (): Step[] => [...quayToGrate().slice(0, -1), goto([0.35, 2.35], { tol: 0.12, timeout: 10 }), goto([0.2, 1.7], { tol: 0.1, timeout: 8 }), goto(dAt('entrance_grate'), { tol: 0.06, timeout: 8 })];
export const outflowToGrate = (): Step[] => [...outflowToQuay(), ...quayToGrateVia()];

/** The wedge on the east ledge's north end (a few steps north of the outflow pipe), back to the pipe's mouth. */
export const ledgeCheese = (): Step[] => [goto([OUTFLOW[0], CHEESE.ledge[2] + 0.35], { tol: 0.08, timeout: 10 }), goto([CHEESE.ledge[0], CHEESE.ledge[2]], { tol: 0.05, timeout: 8 })];
/** The wedge behind the hot water tank, from boiler_room. */
export const tankCheese = (): Step[] => [goto([14.1, 4.45], { tol: 0.08, timeout: 10 }), goto([CHEESE.tank[0], CHEESE.tank[2]], { tol: 0.05, timeout: 8 })];
/** The wedge on the locker tops over locker 20, from the tops' west end. */
export const topsCheese = (): Step[] => [sneak(true), goto([LOCKERS.x0 + 0.35, 0.25], { tol: 0.06, timeout: 8 }), goto([CHEESE.tops[0], CHEESE.tops[2]], { tol: 0.05, timeout: 16 })];

/** A wait that ends early when `test` holds (soft). */
export const waitFor = (label: string, test: (w: World) => boolean, timeout: number): Step => when((w) => !test(w), [waitUntil(label, test, { timeout })]);
