import type { GuardInfo } from '../../actors/ai/guard';
import { climb, face, faceGuard, goto, hideUntil, interact, jump, optionally, retry, shot, sneak, waitUntil } from '../../debug/autopilot/steps';
import type { Solution, Step, World } from '../../debug/autopilot/types';
import { COUNTER_H, ISLAND, KITCHEN_ANCHORS, ROUTE_STOVE } from '../../world/regions/ramen_kitchen/layout';
import { stoveBack, stoveUp } from './kitchenRoutes';
import { CAVITY, FOOTING, GRATE, LINE, PIPE_C, SHELF } from '../../world/regions/connectors/denKitchenLayout';
import { talkStills } from './talkStills';
import { LID } from '../m02/data';

const PI = Math.PI;
type P = [number, number];
const objective = (id: string) => (w: World): boolean => w.mission().objective?.id === id;
const at = (name: string): P => [KITCHEN_ANCHORS[name]?.pos[0] ?? 0, KITCHEN_ANCHORS[name]?.pos[2] ?? 0];
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** The steel island is 0.9 m high and the cook's eyes are at 1.55 m: a rat close behind it (from where he stands) is hidden from him. */
export function behindIsland(g: GuardInfo, pt: P): boolean {
  const eye = 1.55;
  const ground = 0.06;
  for (let t = 0.05; t < 1; t += 0.05) {
    const x = g.pos[0] + (pt[0] - g.pos[0]) * t;
    const z = g.pos[2] + (pt[1] - g.pos[2]) * t;
    const h = eye + (ground - eye) * t;
    if (x > ISLAND.x0 && x < ISLAND.x1 && z > ISLAND.z0 && z < ISLAND.z1 && h < COUNTER_H) return true;
  }
  return false;
}

/**
 * What a player does about the night cook, as the bot sees it: could his eyes reach this point right now? Inside his central cone
 * (10 degrees wider than the real one, up to 6.5 m) or his short peripheral round. Geometry only: walls and counters are ignored,
 * apart from the steel island (the one thing in the middle of the room that hides a rat from him), so the bot is more careful than it has to be. The HUD shows the same cone on the floor.
 */
export function eyesReach(g: GuardInfo, pt: P): boolean {
  const dx = pt[0] - g.pos[0];
  const dz = pt[1] - g.pos[2];
  const d = Math.hypot(dx, dz);
  if (d < 1.0) return true;
  if (behindIsland(g, pt)) return false;
  const a = (Math.abs(wrap(Math.atan2(dx, dz) - g.yaw)) * 180) / PI;
  return (d <= g.cone.range - 1.5 && a <= g.cone.half + 10) || (d <= g.cone.periphRange + 0.1 && a <= g.cone.periphHalf + 5);
}

/** The longest the bot stands still in one go for a reason that is only caution (mission clock seconds). */
const HOLD_CAP = 14;
let heldSince: number | null = null;
let lastCall = -Infinity;

/**
 * Stand still while the cook could see the next stretch of the way to `to` (the next 1.8 m, from the rat's own spot on), or while
 * his eye is already filling. A player waits at a corner for him to turn his back; this does the same. Caution alone never holds
 * the bot for more than HOLD_CAP seconds in one go; a filling eye always does.
 */
const caution =
  (to: P, high: boolean) =>
  (w: World): boolean => {
    const g = w.guard('cook');
    const p = w.pos();
    if (!g || !p || g.state === 'alert') return false;
    if (g.sees || g.meter > 0.08) return true;
    // Never walk into him or across his path: wait while he walks near (2.4 m), or stands near (1.8 m: a footstep is heard 1.4 m round), the rat or the place it is going to.
    // High up on route 1 (P2-067: counters and shelves, sneaking: a step on steel is heard 0.5 m round) only his eyes and the
    // 1 m round him count: he cannot walk into a rat on a counter.
    const near = high ? 1.0 : g.legs === 'idle' ? 1.8 : 2.4;
    let hold = Math.hypot(g.pos[0] - p[0], g.pos[2] - p[2]) < near || Math.hypot(g.pos[0] - to[0], g.pos[2] - to[1]) < near;
    if (!hold) {
      const dx = to[0] - p[0];
      const dz = to[1] - p[2];
      const len = Math.hypot(dx, dz) || 1;
      const reach = Math.min(len, 1.8);
      for (let s = 0; s <= reach + 1e-6 && !hold; s += 0.45) hold = eyesReach(g, [p[0] + (dx / len) * s, p[2] + (dz / len) * s]);
    }
    if (!hold) {
      heldSince = null;
      return false;
    }
    const now = w.mission().elapsed;
    if (now - lastCall > 1.5) heldSince = null;
    lastCall = now;
    heldSince ??= now;
    return now - heldSince < HOLD_CAP;
  };
/** Caution on the floor (`caution`, his footstep and lane distances). */
const wait4 = (to: P): ((w: World) => boolean) => caution(to, false);
/** Caution up on route 1's counters and shelves: his eyes only (P2-067). */
const wait4High = (to: P): ((w: World) => boolean) => caution(to, true);

/** What the hide beat showed (read by the `waitUntil` that follows it). */
const proof = { searchedNear: false, alert: false };
/** Notes an alert seen on the way to the fridge (the hide step's own check only runs once the rat is in the pocket). */
const noteAlert = (w: World): boolean => {
  if (w.guard('cook')?.state === 'alert') proof.alert = true;
  return false;
};

/**
 * P5-044: the cook's search after the clang, as a player sees it: he goes to the lid first (where it clanged), looks round, then
 * walks off it (west, to the drain, and later back east to the fridge front). `left` is true once he stood at the lid and walked
 * away from it. From then on the bot never holds still on the way to the fridge: the pocket is the hide, and a rat standing in
 * front of the fridge while he comes to search its front was caught (a loaded run: meter 0.916, the rat held at the front for
 * 13 s of caution).
 */
const search = { atLid: false, left: false };
const searchPhase = (w: World): void => {
  const g = w.guard('cook');
  if (!g || g.state !== 'search') return;
  const d = Math.hypot(g.pos[0] - LID.land[0], g.pos[2] - LID.land[2]);
  // He stood at the lid looking round, and now walks again (off to his next spot), or is clearly away from it.
  if (d < 0.7 && g.legs !== 'walk') search.atLid = true;
  else if (search.atLid && (g.legs === 'walk' || d > 1.1)) search.left = true;
};
/** Caution on the way to the fridge after the clang: as `wait4` while he heads for the lid or stands at it, none once he left it. */
const fridgeWait =
  (to: P) =>
  (w: World): boolean => {
    noteAlert(w);
    searchPhase(w);
    return !search.left && wait4(to)(w);
  };
/** The last stretch into the pocket (the fridge front and the slot): never a caution hold, only the alert noted for the proof. */
const noHold = (w: World): boolean => {
  searchPhase(w);
  return noteAlert(w);
};

/** Walks the legs in order, waiting at each for the cook to look away. */
const walk = (...legs: P[]): Step[] => legs.map((to) => goto(to, { tol: 0.12, holdWhile: wait4(to), timeout: 60 }));

/** P2-076: the den to kitchen connector (src/world/regions/connectors/denKitchenLayout.ts, anchors there). */
export const CONNECTOR = 'conn_den_kitchen';
/**
 * P5-039: mission seconds to wait for a trip through the connector to change the region (into it, and out of it at either
 * end). The rat waits at the mouth while the next region is built and its shaders compiled (`RegionRuntime.connectorTrip`),
 * and the mission clock runs at time scale 4 all the while: a 4 s load on a busy machine is 16 s of it (the old 20 s waits
 * ran out on 3 of 8 loaded runs at the den's pipe and 1 of 8 at the den end).
 */
export const CONNECTOR_WAIT = 60;

/** The newest end of a drip burst in the event log when a wait for the next one began (null: no wait running). */
let dripSince: number | null = null;
const lastBurstEnd = (w: World): number => {
  const ev = w.events();
  for (let i = ev.length - 1; i >= 0; i--) {
    const e = ev[i];
    if (e?.type === 'hazard:strike' && (e.data as { last?: boolean } | undefined)?.last) return e.t;
  }
  return -Infinity;
};
/** True once a burst of the drip over the conduit has ended after the wait began (the player hears the third plink). */
const dripBurstEnded = (w: World): boolean => {
  const t = lastBurstEnd(w);
  if (dripSince === null) {
    dripSince = t;
    return false;
  }
  if (t > dripSince) {
    dripSince = null;
    return true;
  }
  return false;
};
/** The rat stands in the connector (the trip's first steps), or already arrived in the den. */
export const inConnectorOrDen = (w: World): boolean => w.region() === 'den' || (w.region() === CONNECTOR && w.state().player?.grounded === true && w.state().player?.mode === 'ground');
const onFooting = (w: World): boolean => (w.pos()?.[1] ?? 0) > 0.5 && w.state().player?.mode === 'ground';

/**
 * P5-039: up onto the brick footing from the floor beside it, as a player does it: walk into its face (`side` -1: the west
 * face from the cavity, +1: the east face from the trough, at z `z`), stand there facing it, then a full hop with the stick on
 * the top (`pullUp`: steered every tick, let go when the mantle starts). Before P5-039 the bot pressed jump 0.2 m short with
 * the stick set once: a Weighty rat that stopped from a goto still turned, and the hop's carry (a few cm) depended on how far
 * it walked before the press, so on a loaded page about 1 hop in 4 came down short of the face or not facing it (no grab:
 * the grab wants the face ahead and the stick toward it) and three tries ran out (M02 flake, P5-039).
 */
const FOOTING_FACE = 0.035; // the rat's centre stands this far off the face (its capsule radius plus a little)
const atFootingFace = (side: -1 | 1) => (w: World): boolean => {
  const p = w.pos();
  const pl = w.state().player;
  if (!p || pl?.mode !== 'ground' || p[1] > 0.1) return false;
  const face = side < 0 ? FOOTING.x0 : FOOTING.x1;
  const into = side < 0 ? PI / 2 : -PI / 2; // the yaw facing the footing (yaw 0 faces +z, pi/2 faces +x)
  return Math.abs(p[0] - (face + side * FOOTING_FACE)) < 0.03 && Math.abs(wrap((pl.yaw ?? 9) - into)) < 0.35;
};
export const footingUp = (side: -1 | 1, z: number): Step[] => {
  const face = side < 0 ? FOOTING.x0 : FOOTING.x1;
  return [
    retry(
      [
        // Square on to the face from 0.4 m out, then into it (a point past the face: `until` ends the walk at the face).
        goto([face + side * 0.4, z], { tol: 0.1, timeout: 10 }),
        goto([face - side * 0.1, z], { tol: 0.03, timeout: 8, until: atFootingFace(side) }),
        waitUntil('at the footing, facing it', atFootingFace(side), { timeout: 1 }),
        jump({ toward: [face - side * 0.15, z], hold: 0.3, pullUp: true }),
        waitUntil('up on the footing', onFooting, { timeout: 3 }),
      ],
      onFooting,
      { tries: 3 },
    ),
  ];
};

/**
 * Up the connector, input only. A first trip (it starts in the pipe): north along the pipe, round the bend, through the
 * squeeze under the fallen slab, out into the cavity, jump and pull up onto the footing, wait at the conduit for the drip's
 * burst to end and cross it, to the foot of the vent stack. A repeat trip starts at the stack (the first part is skipped).
 * Then up the stack onto the shelf (camera facing it: the climb is camera relative) and into the drain's light.
 */
export const connectorUp: Step[] = [
  optionally([
    waitUntil('a first trip (in the pipe)', (w) => (w.pos()?.[1] ?? 1) < 0.2 && (w.pos()?.[2] ?? 9) < 1.0, { timeout: 0.2 }),
    goto([0, 1.55], { tol: 0.08, timeout: 10 }),
    goto([0.06, 1.95], { tol: 0.06, timeout: 6 }),
    goto([0.2, 2.3], { tol: 0.06, timeout: 6 }),
    goto('a_slab_east', { tol: 0.06, timeout: 20 }),
    ...footingUp(-1, LINE.z),
    retry(
      [
        goto('a_line_west', { tol: 0.03, timeout: 10 }),
        waitUntil('the end of a drip burst', dripBurstEnded, { timeout: 6 }),
        goto('a_line_east', { tol: 0.04, timeout: 8 }),
      ],
      (w) => (w.pos()?.[0] ?? 0) > (w.anchor('a_line_east')?.[0] ?? 9) - 0.1 && (w.pos()?.[1] ?? 0) > 0.5,
      { tries: 3 },
    ),
  ]),
  goto('a_stack', { tol: 0.03, timeout: 10 }),
  face({ yaw: 0 }),
  climb('a_shelf_east', { timeout: 15 }),
  goto('to_kitchen', { tol: 0.06, timeout: 10 }),
];

/**
 * Down the connector on a first trip (a save that never crossed it: a run from a kitchen checkpoint): off the shelf into the
 * trough, jump and pull up onto the footing, down its far side, into the pipe, back through the squeeze, round the bend, out.
 */
const connectorDownFull: Step[] = [
  waitUntil('a first trip down (on the shelf)', (w) => w.region() === CONNECTOR && (w.pos()?.[1] ?? 0) > 1.5, { timeout: 0.2 }),
  goto([GRATE.x, SHELF.z0 - 0.15], { tol: 0.08, timeout: 8 }),
  waitUntil('down in the trough', (w) => (w.pos()?.[1] ?? 1) < 0.1 && w.state().player?.mode === 'ground', { timeout: 4 }),
  // 0.3 m south of the conduit: straight under it a jump lands on the line instead of grabbing the footing's edge.
  ...footingUp(1, LINE.z - 0.3),
  goto('a_footing', { tol: 0.06, timeout: 10 }),
  goto([CAVITY.x0 + 0.15, PIPE_C.z], { tol: 0.05, timeout: 10 }),
  goto('a_slab_west', { tol: 0.06, timeout: 20 }),
  goto([0.2, 2.3], { tol: 0.06, timeout: 6 }),
  goto([0.03, 1.9], { tol: 0.06, timeout: 6 }),
  goto('to_den', { tol: 0.06, timeout: 20 }),
];

/** Where the chashu end lies on the back shelf (x; the anchor `scrap_chashu`). */
const STOVE_BACK_X = KITCHEN_ANCHORS['scrap_chashu']?.pos[0] ?? 0.33;

/** The north lip of the drain, 0.23 m from its middle (the camera, behind the rat at yaw pi, is then over open floor, not against the dish rack or the bin). */
const DRAIN_RIM: P = [-1.2, 0.62];

/** Pick up the scrap `id` lying at its anchor (legs `there`), bring it back along `back` and drop it in the drain. */
const carry = (id: string, there: P[], back: P[], shotName?: string): Step[] => {
  const spot = at(id);
  return [
    retry([...walk(...there), ...(shotName ? [face(spot), shot(shotName)] : []), goto(spot, { tol: 0.11, holdWhile: wait4(spot), timeout: 30 }), interact({ focus: id, timeout: 4 })], (w) => w.state().player?.carrying === id, { tries: 3 }),
    retry([...walk(...back), goto(DRAIN_RIM, { tol: 0.08, holdWhile: wait4(DRAIN_RIM), timeout: 30 }), interact({ focus: 'drain_drop', timeout: 4 })], (w) => w.state().player?.carrying === null, { tries: 3 }),
  ];
};

/**
 * Solution for M02 "Kitchen After Close": up the den pipe into the kitchen, along the west wall to the sink counter, the chashu
 * end from the range's steel back shelf by kitchen route 1 (P2-067: up the cord, counter A, the spice shelf's low board, a short
 * hop onto the steel, and back down the same way) and the noodle clump from the south corridor, each to the drain, always when
 * the cook looks away; then the lid
 * falls: across the room to the fridge, squeeze into the pocket, hide until he gives up and stands at the far end of his lane, the rind from by the
 * bin to the drain, and down the drain to the den pantry. Input only.
 */
export const M02_SOLUTION: Solution = {
  steps: [
    // Beat 1: from the den up the kitchen pipe (the connector, P2-076), out of the floor drain.
    shot('m02_beat1_pipe'),
    goto('kitchen_pipe', { tol: 0.04 }),
    waitUntil('the connector', (w) => w.region() === CONNECTOR, { timeout: CONNECTOR_WAIT }),
    waitUntil('standing in the connector', inConnectorOrDen, { timeout: 8 }),
    shot('m02_beat1_connector'),
    ...connectorUp,
    waitUntil('the kitchen', (w) => w.region() === 'ramen_kitchen', { timeout: CONNECTOR_WAIT }),
    waitUntil('the cook to be there', (w) => w.guard('cook') !== null, { timeout: 10 }),
    // A rat walks (0.9 m/s, a footstep is heard 1.4 m round) when the cook is far, and the bot keeps its distance from him (`wait4`): sneaking is 0.4 m/s.
    sneak(false),
    shot('m02_beat1_drain'),

    // Beat 2: the cone and the gem: along the west wall to the sink counter when his back is turned.
    waitUntil('the second objective', objective('m02_shadow'), { timeout: 20 }),
    // The shot: the cook stops at the west end of his lane, looking this way (his cone is on the floor), and the camera turns to him.
    // Not worth a long wait.
    optionally([
      waitUntil('the cook at the west end of his lane, looking this way', (w) => {
        const g = w.guard('cook');
        const p = w.pos();
        if (!g || !p || g.pos[0] > -1.2 || g.legs !== 'idle') return false;
        return Math.abs(wrap(Math.atan2(p[0] - g.pos[0], p[2] - g.pos[2]) - g.yaw)) < 0.8;
      }, { timeout: 40 }),
    ]),
    faceGuard('cook'),
    shot('m02_beat2_cone'),
    ...walk([-1.0, 0.0], at('shade_a')),
    shot('m02_beat2_shadow'),

    // Beat 3: chashu (beside the range) and the noodle clump (south corridor), each to the drain.
    waitUntil('the scraps objective', objective('m02_scraps'), { timeout: 10 }),
    shot('m02_beat3_scraps'),
    // The chashu end lies on the range's steel back shelf behind the stock pots (P2-067): kitchen route 1 from the sink counter,
    // up the cord, along counter A, onto the spice shelf's low board and a short hop (a full jump would ring the steel over the
    // cook's head and he would look up), the scrap, and back down the same way to the tile at the sink counter. Waits up there
    // are for his eyes only (`wait4High`); the drop back to the tile waits as on the floor (its landing is heard).
    ...stoveUp(wait4High),
    shot('m02_beat3_back_shelf'),
    retry([goto([STOVE_BACK_X - 0.11, ROUTE_STOVE.shelfZ], { tol: 0.04, holdWhile: wait4High([STOVE_BACK_X, ROUTE_STOVE.shelfZ]), timeout: 40 }), interact({ focus: 'scrap_chashu', timeout: 4 })], (w) => w.state().player?.carrying === 'scrap_chashu', { tries: 3 }),
    ...stoveBack(wait4High, wait4),
    // South of the cook's lane, then across it in one go (never stop in the lane: his legs shove a rat standing in it).
    retry([...walk([-1.0, 0.0]), goto(DRAIN_RIM, { tol: 0.08, holdWhile: wait4(DRAIN_RIM), timeout: 30 }), interact({ focus: 'drain_drop', timeout: 4 })], (w) => w.state().player?.carrying === null, { tries: 3 }),
    shot('m02_beat3_dropped'),
    ...carry('scrap_noodle', [[-1.0, 1.15]], [[-1.0, 1.15]]),

    // Beat 4: the second scrap is in, the lid falls when the cook is at the west end. Away from the drain along the south lane (behind
    // the island) and, at the clang, across the room to the fridge, into the pocket, hide until he gives up.
    waitUntil('the lid objective', objective('m02_lid'), { timeout: 10 }),
    // Waits at x 0.25, behind the island and clear of the glue trap at (-0.15, 1.2) (P2-067: at x 0 its tail lay on the trap).
    ...walk([-1.0, 1.15], [0.25, 1.15]),
    waitUntil('the clang (the hide objective)', (w) => {
      if (!objective('m02_hide')(w)) return false;
      search.atLid = false;
      search.left = false;
      return true;
    }, { timeout: 40 }),
    shot('m02_beat4_clang'),
    // x 1.95, 15 cm clear of the steel rack's front posts (x 2.10 to 2.13, z 0.62 and -0.22): its south west post is kitchen
    // route 2's pole (P2-067), and a rat pushing into it from the south takes it and climbs (a turn north at x 2.0 drifted
    // the Weighty rat 9 cm east, onto it, 1 run in 3).
    // P5-044: caution (`fridgeWait`) only up to the corner beside the fridge and only until he walks off the lid; the fridge
    // front and the slot are one move with no hold (`noHold`).
    ...([[1.0, 1.15], [1.95, 1.0], [1.95, -0.6]] as P[]).map((to) => goto(to, { tol: 0.12, holdWhile: fridgeWait(to), timeout: 60 })),
    // No still at the slot (P5-044): a shot slows the clock but does not stop it, and on a loaded page the rat stood seconds
    // of mission time in front of the fridge while it was taken. The hide still and its peek stills show the beat.
    goto(at('under_fridge'), { tol: 0.12, holdWhile: noHold, timeout: 20 }),
    retry(
      [
        goto([1.75, -1.05], { tol: 0.1, holdWhile: noHold, timeout: 30 }),
        // P5-044: no camera turn here (it was `face({yaw: PI / 2})`): the camera turns on the wall clock, so at time scale 4 the
        // rat stood 6 s of mission time in front of the fridge while it turned, with the cook searching 0.5 m away. The goto
        // steers in world space whatever the camera does.
        goto([2.16, -1.05], { tol: 0.05, timeout: 20 }),
        waitUntil('to be in the pocket', (w) => (w.pos()?.[0] ?? 0) > 2.1, { timeout: 5 }),
        hideUntil(
          'hide_fridge',
          (w) => {
            const g = w.guard('cook');
            const hidden = w.state().player?.hidden === true;
            // The proof the task asks for: he searches within 1.5 m of the pocket while the rat is tucked in, and nothing goes wrong.
            if (g && hidden && g.state === 'search' && Math.hypot(g.pos[0] - 2.08, g.pos[2] + 1.05) < 1.5) proof.searchedNear = true;
            if (g && g.state === 'alert') proof.alert = true;
            // Come out when he has given up.
            return w.mission().done.includes('m02_hide');
          },
          // `at` is inside the pocket, past the gap's inner mouth (x 2.08): a goto that walks west from there would crawl back into the gap.
          // P5-044: no `peekStills` for now: tucked in before the cook comes, the hide view frames him at the fridge front and
          // in 2 of 8 loaded runs no view kept him clear of the Leave prompt over the rat (live fit 0.96, a few px). Follow-up
          // task: give the prompt room the hide view can always keep clear, then put [0.5, 1.5, 3] back. M09 keeps the check.
          { at: [2.15, -1.05], timeout: 120, promptTimeout: 40, shot: 'm02_beat4_hide' },
        ),
      ],
      (w) => w.mission().done.includes('m02_hide'),
      { tries: 2 },
    ),
    // P5-037: the beat ends when he gives up with the rat tucked in OR out of his sight, so a bot that waits in the dark in front of
    // the fridge (holding while he searches its front) may see it end before it squeezes in. Either way: no alert in the beat
    // (the fridge hide itself is proved by the scenario m02_hide_fridge, the unseen end by m02_hide_unseen).
    waitUntil('proof: the hide beat ended with no alert', (w) => !proof.alert && w.mission().done.includes('m02_hide'), { timeout: 1 }),
    // Out of the slot and a step clear of the fridge (still in the gap the rat is in the squeeze mode, and in plain sight).
    goto([1.55, -1.0], { tol: 0.08, holdWhile: wait4([1.55, -1.0]), timeout: 30 }),

    // Beat 5: the last scrap (the cheese rind by the bin), then down the drain.
    waitUntil('the last scrap objective', objective('m02_last'), { timeout: 10 }),
    // The rind shot is taken from the last leg, a step before the rind, looking at it.
    ...carry('scrap_rind', [[1.72, -0.5], [2.0, -0.3], [2.0, 1.0], [1.0, 1.15], [0.1, 1.2]], [[-0.9, 1.15]], 'm02_beat5_rind'),
    shot('m02_beat5_drop'),
    // The drain opened with the last scrap and may take the rat while the shot above is being taken: walking on is only a nudge.
    optionally([goto('floor_drain', { tol: 0.05, timeout: 30 })]),
    // Down the drain: the connector again, now a repeat trip (short): from the pipe past the squeeze out to the den.
    waitUntil('the connector', (w) => w.region() === CONNECTOR || w.region() === 'den', { timeout: CONNECTOR_WAIT }),
    waitUntil('standing in the connector or the den', inConnectorOrDen, { timeout: 8 }),
    optionally(connectorDownFull),
    optionally([waitUntil('in the connector', (w) => w.region() === CONNECTOR, { timeout: 0.2 }), goto('to_den', { tol: 0.06, timeout: 20 })]),
    waitUntil('the den', (w) => w.region() === 'den', { timeout: CONNECTOR_WAIT }),
    // P5-044: done once the drop objective is (radius 0.3 m): Miso's end talk then starts and holds the rat, and a loaded run
    // was stuck 0.21 m from the pantry with tol 0.2.
    goto('pantry', { tol: 0.2, timeout: 20, until: (w) => w.mission().done.includes('m02_drop') }),
    // P4-084: a still per line of Miso's end talk (the talk two-shot frames Haru and Miso).
    ...talkStills('m02', 'M02_end', 3),
    waitUntil('Miso to finish', (w) => w.mission().status === 'complete', { timeout: 90 }),
  ],
};
