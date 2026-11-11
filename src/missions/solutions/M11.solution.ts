import type { GuardInfo } from '../../actors/ai/guard';
import { face, goto, hold, interact, optionally, retry, shot, sneak, wait, waitUntil } from '../../debug/autopilot/steps';
import type { Solution, World } from '../../debug/autopilot/types';
import { BAGMAN_ID, CAMERA_BITE, CAMERA_ID, DROP, M11, STAFF_IDS } from '../m11/data';
import { boxToLee, cabinetToBox, chimneyUp, conduitUp, ductToCabinet, ductToEnd, entranceToGap, onCabinet, topToConduit } from './m11Routes';
import { CONNECTOR_WAIT } from './M02.solution';
import { atOutro, outroStills } from './talkStills';

type P = [number, number];
const objective = (id: string) => (w: World): boolean => w.mission().objective?.id === id;
const done = (id: string) => (w: World): boolean => w.mission().done.includes(id);

/** The last automatic door event: open for a walker (the customer), as a player sees the glass slide. */
const doorsOpenForHim = (w: World): boolean => {
  const ev = w.events();
  for (let i = ev.length - 1; i >= 0; i--) {
    const e = ev[i];
    if (e?.type !== 'world:door') continue;
    const d = e.data as { open?: boolean; by?: string } | undefined;
    return d?.open === true && d.by === 'human';
  }
  return false;
};

/** A staff member has the rat in his eyes (his floor cone on it) or his eye is filling: stand still until it calms. */
const staffWatching = (w: World): boolean =>
  STAFF_IDS.some((id) => {
    const g = w.guard(id);
    return !!g && g.state !== 'alert' && (g.sees || g.meter > 0.03);
  });
const holdStaff = (_to: P) => staffWatching;

/** The bagman's counting: eyes on the cash, and how long until his next glance up (his age clock). */
const bagman = (w: World): GuardInfo | null => w.guard(BAGMAN_ID);
const countingFor = (w: World): number => {
  const g = bagman(w);
  const c = g?.counting;
  if (!g || !c || !c.eyesDown || c.up || !g.seated) return 0;
  return c.start > g.age ? c.start - g.age : 0;
};
/** He sees nothing of the rat right now (his eye calm), and counts on for at least `sec` s. */
const headDown = (sec: number) => (w: World): boolean => {
  const g = bagman(w);
  return !!g && (g.state === 'idle' || g.state === 'patrol') && g.meter < 0.05 && countingFor(w) >= sec;
};

/**
 * The corridor camera, as a player reads its floor cone: it looks south east (away from the staff room door) and swings on
 * that way, or rests at that end.
 */
let lastPan: number | null = null;
const cameraAway = (w: World): boolean => {
  const c = w.camera(CAMERA_ID);
  if (!c) return true;
  if (c.state === 'off') return true;
  const prev = lastPan;
  lastPan = c.panDeg;
  if (c.state !== 'unaware') return false;
  // Pan + is south east (its yaw grows from the base east heading toward south).
  return c.panDeg > 25 && prev !== null && c.panDeg >= prev - 0.01;
};
const camOff = (w: World): boolean => w.camera(CAMERA_ID)?.state === 'off';
/** A step off the wall beside the cable's bite (the gnaw reaches 0.2 m). */
const AT_BITE: P = [CAMERA_BITE[0] + 0.1, CAMERA_BITE[2]];

/** Inside the staff room south of the door's line (the camera cannot see through the wall there), off the bagman's eyes. */
const ROOM_WAIT: P = [16.02, 9.15];
const DOOR_IN: P = [15.95, 9.6];

/**
 * Solution for M11 "Golden Dragon" (input only; nothing here moves or places the rat). Pachinko route B, "chimney and duct"
 * (layout.ts ROUTES.B). Arcade: beside the doors until they slide open for a customer, in behind him through the vestibule.
 * Parlour: up the west aisle (sneaking on the carpet in the roar, still whenever a staff member's eye is on it), into island
 * B's service gap, wall kicks up its chimney, the steel top east (a sprint, the cheese on the way), the conduit into the tin
 * duct, along it over the staff corridor (the cheese of the duct beat is the one on the top), out onto the steel cabinet; with
 * the bagman's head down, onto the desk and the capsule into his cigarette box, off the desk's front into its lee; with his
 * head down again, to the staff room door; when the corridor camera looks away south east, across to its cable under the
 * lens and gnawed through; the back exit.
 */
export const M11_SOLUTION: Solution = {
  steps: [
    // Beat 1 (arcade): beside the doors (out of the customer's way) until they open for him; in behind him.
    waitUntil('the doors objective', objective(M11.doors), { timeout: 10 }),
    wait(1.0),
    shot('m11_beat1_doors'),
    sneak(true),
    goto('m11_wait', { tol: 0.06, timeout: 10 }),
    face({ yaw: Math.PI }),
    waitUntil('the doors open for the customer', doorsOpenForHim, { timeout: 40 }),
    shot('m11_beat1_customer'),
    sneak(false),
    goto([26.3, -3.85], { tol: 0.1, timeout: 6 }),
    goto('pachinko_entrance', { tol: 0.08, timeout: 8 }),
    waitUntil('the parlour', (w) => w.region() === 'pachinko', { timeout: CONNECTOR_WAIT }),

    // Beat 2: the machine rows, the west aisle, island B's chimney.
    waitUntil('the rows objective', objective(M11.rows), { timeout: 10 }),
    wait(0.8),
    shot('m11_beat2_hall'),
    optionally([sneak(true), goto([2.7, 4.0], { via: [[1.0, 1.0], [1.0, 4.0]], tol: 0.06, timeout: 40, holdWhile: staffWatching }), sneak(false)]),
    ...entranceToGap(holdStaff),
    shot('m11_beat2_gap'),
    ...chimneyUp(),
    ...topToConduit(holdStaff, () => [face({ yaw: Math.PI / 2 }), shot('m11_beat2_top')]),

    // Beat 3: up the conduit into the duct, along it over the corridor into the staff room.
    waitUntil('the duct objective', objective(M11.duct), { timeout: 10 }),
    ...conduitUp(),
    // A few steps in, the duct's tin and its far end ahead (at the mouth the camera looks back out at the dark hall ceiling).
    goto([11.9, 8.3], { tol: 0.1, timeout: 8 }),
    shot('m11_beat3_duct'),
    // P5-075: the crawl step (the duct's lit end ahead, its marker over the drop), shot from a metre and a half short of it.
    ...ductToEnd([waitUntil('the crawl objective', objective(M11.crawl), { timeout: 4 }), face({ yaw: Math.PI / 2 }), wait(0.4), shot('m11_beat3_end')]),
    ...ductToCabinet(),

    // Beat 4: on the cabinet until the bagman counts with his head down for long enough; onto the desk, into the box.
    waitUntil('the box objective', objective(M11.box), { timeout: 10 }),
    retry(
      [
        waitUntil('on the cabinet', onCabinet, { timeout: 2 }),
        waitUntil('the bagman counting, head down', headDown(3.4), { timeout: 60 }),
        ...cabinetToBox([DROP.pos[0], DROP.pos[2]]),
        shot('m11_beat4_box'),
        waitUntil('still counting', headDown(0.6), { timeout: 12 }),
        interact({ focus: DROP.id, timeout: 3 }),
      ],
      done(M11.box),
      { tries: 2 },
    ),
    ...boxToLee(),

    // Beat 5: to the staff room door with his head down; across to the camera's cable while it looks south east; gnawed
    // through; the back exit.
    waitUntil('the exit objective', objective(M11.exit), { timeout: 10 }),
    waitUntil('the bagman counting, head down', headDown(2.4), { timeout: 60 }),
    goto([17.3, 8.36], { tol: 0.1, timeout: 10 }),
    goto(ROOM_WAIT, { tol: 0.08, timeout: 12, holdWhile: (w) => !headDown(1.0)(w) }),
    face({ yaw: -Math.PI / 2 }),
    shot('m11_beat5_door'),
    retry(
      [
        waitUntil('the camera looking south east', cameraAway, { timeout: 30 }),
        sneak(false),
        goto(DOOR_IN, { tol: 0.12, timeout: 4 }),
        goto(AT_BITE, { tol: 0.06, timeout: 6 }),
        shot('m11_beat5_cable'),
        // Held until the LED dies (the camera's own state, as a player sees it go dark).
        hold('gnaw', { until: camOff, timeout: 10 }),
      ],
      camOff,
      { tries: 2 },
    ),
    optionally([waitUntil('the camera dark', camOff, { timeout: 1 })]),
    goto([14.95, 10.9], { tol: 0.1, timeout: 8, holdWhile: (w) => !camOff(w) && !cameraAway(w) }),
    // P7-190: the exit's radius ends the step first and the outro takes Haru from there: the leg ends with it.
    goto('back_exit', { tol: 0.1, timeout: 10, until: atOutro }),
    waitUntil('the end talk', (w) => w.mission().objective?.id === M11.end || w.mission().status === 'complete', { timeout: 10 }),
    // P7-190: the outro (Ginko on the radio, Haru out by the back exit), a still per shot.
    ...outroStills('m11', 'M11'),
    waitUntil('the mission to end', (w) => w.mission().status === 'complete', { timeout: 40 }),
  ],
};
