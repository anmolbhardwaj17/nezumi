import type { Vec3Tuple } from '../../core/events';
import { climb, face, gnaw, goto, hideUntil, interact, jump, magnet, retry, shot, waitUntil, when } from '../../debug/autopilot/steps';
import type { Step, Target, World } from '../../debug/autopilot/types';
import { KEY_LABELS, plateWorld } from '../../systems/heist';
import { CAPSULES, KOBAN_ANCHORS, KPAD } from '../../world/regions/koban/layout';
import { M35 } from '../m35/data';

/**
 * P5-021: M35's walks in the koban's police station as autopilot steps (input only), shared by the solution and the headless
 * tests (`m35Routes.test.ts`, `cheeseReach.test.ts`). The ways in are the region's part 1 routes (layout.ts `ROUTES`): A
 * "ceiling duct and pipe" (up the conduit into vent A, the duct, the ceiling pipe, the stairs) and C "camera room" (vent B,
 * the transfer grille, the recorder rack, the feed cable gnawed); the drawer, the pad, the pull and the way out are evidence
 * route A's ("the long way", `EVIDENCE_ROUTES`) with the pull from inside the door (B's spot, the camera's blind ring). The
 * waits read what a player watches: the officers' rounds and Mori's coffee run (`World.staff`, `World.guard`).
 * Each list starts where its first goto can walk from and ends standing on its last point.
 */
type P = [number, number];
const PI = Math.PI;
const at = (name: string): P => {
  const a = KOBAN_ANCHORS[name]?.pos;
  return [a?.[0] ?? 0, a?.[2] ?? 0];
};
const mode = (w: World): string | undefined => w.state().player?.mode;
const x = (w: World): number => w.pos()?.[0] ?? 0;
const y = (w: World): number => w.pos()?.[1] ?? 0;
const done = (id: string) => (w: World): boolean => w.mission().done.includes(id) || w.mission().status === 'complete';
const ground = (w: World): boolean => mode(w) === 'ground';
const S = { mode: 'sneak' as const };

export const HALL_END: P = at('hall_end');
export const EV_DOOR: P = at('ev_door');
export const EV_IN: P = at('evidence_room');
export const PAD_EAST: P = at('keypad');
export const MORI_DESK: P = at('mori_desk');
/** The capsule locker's tubes (the pull's aim: the middle of the row behind the door's grille). */
export const TUBES: P = [((CAPSULES[0]?.x ?? 8.53) + (CAPSULES[CAPSULES.length - 1]?.x ?? 8.84)) / 2, CAPSULES[0]?.z ?? 7.93];

// ---- The station's staff, as a player watches them -------------------------------------------------------------------------

const HALL_PAIR = ['off_hall_a', 'off_hall_b'];
/** The hall pair is at the counter (no round, no camera check, no alarm) and the next round is over `margin` s away. */
export const hallQuiet = (margin: number) => (w: World): boolean => {
  const s = w.staff?.();
  if (!s) return true;
  if (HALL_PAIR.some((id) => s.jobs[id] !== null && s.jobs[id] !== undefined)) return false;
  return s.next.round - s.clock > margin;
};
/** The officer sent to look at the blind cameras has been and gone (or none was sent). */
export const checkOver = (w: World): boolean => {
  const s = w.staff?.();
  if (!s || s.blindAt === null) return true;
  if (s.checkAt !== null && s.clock < s.checkAt + 1) return false;
  return Object.values(s.jobs).every((j) => !j || j.kind !== 'check');
};
/** Mori sits at his desk (his chair within 0.3 m), or is up and over 1 m from it (his coffee run). */
const moriFromSeat = (w: World): number | null => {
  const m = w.guard('mori');
  const seat = KOBAN_ANCHORS['mori_seat']?.pos;
  return m && seat ? Math.hypot(m.pos[0] - seat[0], m.pos[2] - seat[2]) : null;
};
export const moriSeated = (w: World): boolean => (moriFromSeat(w) ?? 0) < 0.3;
export const moriAway = (w: World): boolean => (moriFromSeat(w) ?? 9) > 1.0;
/** A fresh coffee run: wait for him to sit (if he is up), then for him to get up and walk off to the kettle. */
export const waitForMoriCoffee = (): Step[] => [
  waitUntil('Mori back in his chair', (w) => moriSeated(w) || moriAway(w), { timeout: 30 }),
  when((w) => moriAway(w), [waitUntil('Mori sat down again', moriSeated, { timeout: 40 })]),
  waitUntil('Mori up for his coffee', moriAway, { timeout: 120 }),
];

// ---- The way in --------------------------------------------------------------------------------------------------------

/** From station_vent north along the nook to vent B's gap, the squeeze beside the radiator's pipe into the interrogation room. */
export const throughVentB = (): Step[] => [
  goto([-0.6, 8.1], { tol: 0.1, timeout: 10 }),
  goto([-0.55, 9.0], { tol: 0.08, timeout: 10 }),
  goto('vent_b', { tol: 0.04, timeout: 8 }),
  retry([goto([0.42, 9.0], { ...S, tol: 0.06, timeout: 25 }), waitUntil('out of vent B', ground, { timeout: 4 })], (w) => x(w) > 0.3 && ground(w), { tries: 3 }),
];

/** From station_vent south to the conduit's foot, up it (a pole) and into vent A's mouth onto the duct. */
export const upToVentA = (): Step[] => [
  goto([-0.75, 6.0], { tol: 0.1, timeout: 10 }),
  goto([-0.45, 5.1], { tol: 0.1, timeout: 10 }),
  goto('vent_a', { tol: 0.04, timeout: 8 }),
  climb([-0.15, 5.15], { timeout: 30 }),
  waitUntil('on the duct inside vent A', (w) => y(w) > 2.45 && ground(w), { timeout: 6 }),
];

/** Route A: east along the duct's top (sneak), the ceiling pipe south over the stairs (balance), the stairs down to the lobby. */
export const ductToLobby = (): Step[] => [
  goto([1.3, 5.0], { ...S, tol: 0.06, timeout: 15 }),
  goto([3.0, 5.0], { ...S, tol: 0.1, timeout: 20 }),
  goto([6.0, 5.0], { ...S, tol: 0.1, timeout: 25 }),
  goto([9.5, 5.0], { ...S, tol: 0.1, timeout: 30 }),
  goto([11.1, 5.0], { ...S, tol: 0.08, timeout: 15 }),
  goto([11.1, 4.9], { ...S, tol: 0.04, timeout: 8 }),
  face({ yaw: PI }),
  // The ceiling pipe south to its end over the stairs (a balance line), standing at its end.
  goto([11.1, 1.9], { ...S, tol: 0.06, timeout: 30 }),
  // The lobby camera looking toward the front door (away from the stairs), as a player waits for its sweep.
  waitUntil('the lobby camera looking away from the stairs', lobbyCamAway, { timeout: 30 }),
  // Off the pipe's end onto the stair under it, then down the stairs to the lobby's floor at their foot.
  goto([11.1, 1.6], { tol: 0.06, timeout: 8 }),
  waitUntil('on the stair under the pipe', (w) => ground(w) && y(w) < 2.3, { timeout: 5 }),
  goto([11.1, 4.85], { tol: 0.08, timeout: 25 }),
  waitUntil('on the lobby floor', (w) => ground(w) && y(w) < 0.05, { timeout: 5 }),
];

/** The lobby camera turned away from the stairs (its yaw over 0.95 rad off them), or dead. */
export const lobbyCamAway = (w: World): boolean => {
  const c = w.camera('cam_lobby');
  if (!c || c.state === 'off') return true;
  const b = Math.atan2(11.1 - c.pos[0], 3.0 - c.pos[2]);
  const d = Math.atan2(Math.sin(c.yaw - b), Math.cos(c.yaw - b));
  return Math.abs(d) > 0.95 && c.state === 'unaware';
};

// ---- The cameras -------------------------------------------------------------------------------------------------------

/** Route C: through the transfer grille into the camera room, up onto the recorder rack, the feed cable gnawed. */
export const gnawFeed = (): Step[] => [
  goto([0.6, 10.3], { ...S, tol: 0.1, timeout: 15 }),
  goto([3.3, 10.3], { ...S, tol: 0.08, timeout: 20 }),
  goto([3.5, 10.3], { ...S, tol: 0.04, timeout: 8 }),
  retry([goto([4.15, 10.3], { ...S, tol: 0.06, timeout: 20 }), waitUntil('out of the transfer grille', ground, { timeout: 4 })], (w) => x(w) > 3.9 && ground(w), { tries: 3 }),
  goto([4.4, 9.2], { ...S, tol: 0.1, timeout: 10 }),
  // A standing hop from 7 cm off the rack's face (from 10 cm it fell short 1 run in 1).
  goto([5.93, 8.83], { ...S, tol: 0.03, timeout: 10 }),
  face({ yaw: PI / 2 }),
  retry([goto([5.94, 8.83], { ...S, tol: 0.03, timeout: 6 }), jump({ toward: [6.25, 8.83], pullUp: true }), waitUntil('on the rack', (w) => ground(w) && y(w) > 0.3, { timeout: 3 })], (w) => ground(w) && y(w) > 0.3, { tries: 3 }),
  goto([6.2, 8.83], { tol: 0.04, timeout: 6 }),
  gnaw('koban_feed_cable', { timeout: 20 }),
];

/**
 * Off the rack, under the monitor desk (the camera room's hide) until the officer sent to look at the blind cameras has been
 * and gone and the hall pair are at the counter with the next round a while off.
 */
export const hideFromCheck = (): Step[] => [
  goto([5.6, 8.83], { tol: 0.1, timeout: 6 }),
  waitUntil('down off the rack', (w) => ground(w) && y(w) < 0.05, { timeout: 4 }),
  goto([5.0, 10.05], { ...S, tol: 0.08, timeout: 10 }),
  hideUntil('hide_monitor_desk', (w) => checkOver(w) && hallQuiet(14)(w), { at: [5.0, 10.62], timeout: 150 }),
];

/** Out of the camera room into the hall's west end, into the office by its hall door, along the file aisle, over the file boxes. */
export const cameraRoomToOffice = (): Step[] => [
  goto([5.8, 8.0], { ...S, tol: 0.1, timeout: 10 }),
  goto([5.8, 7.55], { ...S, tol: 0.08, timeout: 8 }),
  goto([5.8, 6.95], { ...S, tol: 0.1, timeout: 8 }),
  goto([4.45, 5.8], { ...S, tol: 0.1, timeout: 12 }),
  ...hallDoorToOfficeDoor(),
];

/** From the hall's west end, into the office, east along the file aisle, a hop over the boxes, down by the lobby door. */
export const hallDoorToOfficeDoor = (): Step[] => [
  goto([4.45, 5.2], { ...S, tol: 0.1, timeout: 8 }),
  goto([4.45, 4.6], { ...S, tol: 0.1, timeout: 8 }),
  goto([5.3, 4.475], { ...S, tol: 0.08, timeout: 10 }),
  goto([7.15, 4.475], { ...S, tol: 0.05, timeout: 15 }),
  // A standing hop from 8 cm off the boxes' face (from 30 cm it fell short).
  goto([7.37, 4.475], { ...S, tol: 0.03, timeout: 8 }),
  face({ yaw: PI / 2 }),
  retry([goto([7.37, 4.475], { ...S, tol: 0.03, timeout: 6 }), jump({ toward: [7.65, 4.475], pullUp: true }), waitUntil('on the file boxes', (w) => ground(w) && y(w) > 0.25, { timeout: 3 })], (w) => ground(w) && y(w) > 0.25, { tries: 3 }),
  goto([8.05, 4.35], { tol: 0.06, timeout: 6 }),
  waitUntil('down off the boxes', (w) => ground(w) && y(w) < 0.05, { timeout: 4 }),
];

/** Route A's end: from the stairs' foot across the lobby, under the bench, to the office's lobby door (inside, by the jamb). */
export const stairsToOfficeDoor = (): Step[] => [
  goto([11.15, 4.6], { ...S, tol: 0.1, timeout: 8 }),
  goto([11.15, 5.25], { ...S, tol: 0.1, timeout: 8 }),
  ...lobbyToOfficeDoor(),
];

/** The lobby door's inside (LOBBY_S) to the office's lobby door: under the waiting bench, through the door, by its jamb. */
export const lobbyToOfficeDoor = (): Step[] => [
  goto([9.75, 5.18], { ...S, tol: 0.1, timeout: 12 }),
  goto([8.8, 5.18], { ...S, tol: 0.1, timeout: 10 }),
  goto([8.6, 4.3], { ...S, tol: 0.1, timeout: 10 }),
  goto([8.05, 4.3], { ...S, tol: 0.05, timeout: 8 }),
];

/** The office's lobby door back through the lobby to the hall's east end (hall_end), the hall pair at the counter. */
export const officeDoorToHallEnd = (): Step[] => [
  waitUntil('the hall pair at the counter, no round soon', hallQuiet(25), { timeout: 120 }),
  goto([8.6, 4.3], { ...S, tol: 0.1, timeout: 8 }),
  goto([8.8, 5.18], { ...S, tol: 0.1, timeout: 10 }),
  goto([9.75, 5.18], { ...S, tol: 0.1, timeout: 10 }),
  goto([11.15, 5.25], { ...S, tol: 0.1, timeout: 12 }),
  goto([11.15, 5.85], { ...S, tol: 0.1, timeout: 8 }),
  goto(HALL_END, { ...S, tol: 0.06, timeout: 8 }),
];

/** Vent A's way back: the corridor's foot through the hall's east end and the lobby to the office's lobby door. */
export const hallEndToOfficeDoor = (): Step[] => [
  waitUntil('the hall pair at the counter, no round soon', hallQuiet(25), { timeout: 120 }),
  goto(HALL_END, { ...S, tol: 0.1, timeout: 8 }),
  goto([11.15, 5.85], { ...S, tol: 0.1, timeout: 8 }),
  goto([11.15, 5.25], { ...S, tol: 0.1, timeout: 8 }),
  ...lobbyToOfficeDoor(),
];

// ---- The drawer ----------------------------------------------------------------------------------------------------------

/** From the office's lobby door (hidden from Mori's chair and the counter): Mori's coffee run, his drawer, back to the door. */
export const theDrawer = (): Step[] => [
  ...waitForMoriCoffee(),
  // A sneak all the way: a walk's steps on the vinyl carry 1.4 m, and the hall pair at the front counter are 1.3 m off the way.
  goto([8.05, 3.3], { ...S, tol: 0.1, timeout: 10 }),
  goto([8.0, 0.76], { ...S, tol: 0.08, timeout: 15 }),
  retry([goto(MORI_DESK, { ...S, tol: 0.04, timeout: 8 }), face({ yaw: 0 }), interact({ focus: 'drawer:mori', at: [MORI_DESK[0], MORI_DESK[1] + 0.12], timeout: 5 }), waitUntil('the drawer open', done(M35.drawer), { timeout: 3 })], done(M35.drawer), { tries: 3 }),
  goto([8.0, 0.76], { ...S, tol: 0.08, timeout: 8 }),
  goto([8.05, 3.3], { ...S, tol: 0.1, timeout: 15 }),
  goto([8.05, 4.3], { ...S, tol: 0.06, timeout: 8 }),
];

// ---- The keypad ----------------------------------------------------------------------------------------------------------

const PAD = { pos: KPAD.pos as Vec3Tuple, yaw: KPAD.yaw };
/** Plate `key`'s middle (x, z). */
export const plateAt = (key: string): P => {
  const p = plateWorld(PAD, KEY_LABELS.indexOf(key as (typeof KEY_LABELS)[number]));
  return [p[0], p[2]];
};
/** The code as the keypad step's hint shows it (Mori's page: "Stand still on each plate in turn: 7 3 9 5. ..."). */
export const codeFromHint = (w: World): string | null => {
  const m = /in turn: (\d) (\d) (\d) (\d)/.exec(w.mission().objective?.hint ?? '');
  return m ? `${m[1]}${m[2]}${m[3]}${m[4]}` : null;
};
const digit = (i: number) => (w: World): string | null => codeFromHint(w)?.[i] ?? null;
const typed = (w: World): number => {
  const e = [...w.events()].reverse().find((v) => v.type === 'keypad:digit' || v.type === 'keypad:wrong' || v.type === 'keypad:ok');
  return e?.type === 'keypad:digit' ? ((e.data as { typed?: number } | undefined)?.typed ?? 0) : 0;
};

/**
 * The code on the pad: for each digit the plate's middle (a step off first when the plate is the one just pressed: the same
 * plate again only after stepping off it), standing still there until the pad answers.
 */
export const enterCode = (o: { shot?: string } = {}): Step[] => {
  const out: Step[] = [goto(PAD_EAST, { ...S, tol: 0.05, timeout: 10 }), face({ yaw: -PI / 2 }), waitUntil('the code on the hint', (w) => codeFromHint(w) !== null, { timeout: 4 })];
  if (o.shot) out.push(shot(o.shot));
  for (let i = 0; i < 4; i++) {
    const plate: Target = (w) => {
      const d = digit(i)(w);
      return d ? plateAt(d) : null;
    };
    const off: Target = (w) => {
      const d = digit(i)(w);
      if (!d) return null;
      const p = plateAt(d);
      return [p[0] + 0.12, p[1] - 0.12];
    };
    out.push(
      when((w) => i > 0 && digit(i)(w) === digit(i - 1)(w), [goto(off, { ...S, tol: 0.03, timeout: 6 })]),
      goto(plate, { ...S, tol: 0.03, timeout: 8 }),
      waitUntil(`the pad to take digit ${i + 1}`, (w) => typed(w) >= i + 1 || w.mission().done.includes(M35.keypad), { timeout: 3 }),
    );
  }
  out.push(waitUntil('the door open', done(M35.keypad), { timeout: 3 }));
  return out;
};

/** From hall_end into the evidence corridor and up it to the floor east of the keypad. */
export const hallEndToPad = (): Step[] => [goto([11.0, 7.75], { ...S, tol: 0.1, timeout: 8 }), goto([11.0, 9.0], { ...S, tol: 0.1, timeout: 10 })];

// ---- The pull ------------------------------------------------------------------------------------------------------------

/** Across the open pad, through the door, inside it (the camera's blind ring), twelve pulls through the locker's door grille. */
export const pullTubes = (o: { shotFirst?: string } = {}): Step[] => {
  // Inside the door (the evidence camera's blind ring) the camera turned to the locker: the tubes and the line in the frame.
  const out: Step[] = [goto(EV_DOOR, { ...S, tol: 0.06, timeout: 10 }), goto(EV_IN, { ...S, tol: 0.05, timeout: 8 }), face(TUBES),
    // The clinks carry 2 m: the locker's reaches the hall's east end through the wall. Pull while the hall pair are at the counter.
    waitUntil('the hall pair at the counter, no round soon', hallQuiet(25), { timeout: 120 })];
  for (let i = 0; i < CAPSULES.length; i++) {
    out.push(magnet(TUBES, { timeout: 8 }));
    if (i === 0 && o.shotFirst) out.push(shot(o.shotFirst));
  }
  out.push(waitUntil('all twelve tubes out', done(M35.pull), { timeout: 4 }));
  return out;
};

// ---- The way out ---------------------------------------------------------------------------------------------------------

/** Out of the evidence room to the corridor's foot (by the hall), waiting there while the hall pair walk a round. */
export const roomToCorridor = (): Step[] => [goto(EV_DOOR, { ...S, tol: 0.08, timeout: 8 }), goto([11.0, 9.0], { ...S, tol: 0.1, timeout: 10 }), goto([11.0, 7.75], { ...S, tol: 0.1, timeout: 10 })];

/** Cameras blind: from the corridor's foot west down the hall, into the interrogation room, out through vent B, the exit vent. */
export const hallWestToExit = (until?: (w: World) => boolean): Step[] => [
  waitUntil('the hall pair at the counter, no round soon', hallQuiet(30), { timeout: 120 }),
  goto(HALL_END, { ...S, tol: 0.1, timeout: 8 }),
  goto([8.0, 6.4], { tol: 0.15, timeout: 15 }),
  goto([4.6, 6.2], { tol: 0.12, timeout: 20 }),
  ...interrogationToExit(until),
];

/** Cameras live: the office's lobby door, west past the file rows while Mori is at the kettle, the hall's west end, and on out. */
export const officeToExit = (until?: (w: World) => boolean): Step[] => [
  ...waitForMoriCoffee(),
  goto([8.05, 3.3], { ...S, tol: 0.1, timeout: 10 }),
  goto([8.0, 2.3], { ...S, tol: 0.1, timeout: 10 }),
  goto([5.25, 2.3], { ...S, tol: 0.1, timeout: 20 }),
  goto([5.25, 4.6], { ...S, tol: 0.1, timeout: 15 }),
  goto([4.6, 5.25], { ...S, tol: 0.1, timeout: 8 }),
  goto([4.6, 5.8], { ...S, tol: 0.1, timeout: 8 }),
  ...interrogationToExit(until),
];

/** The hall's west end (the west camera's blind ring) into the interrogation room, out through vent B, up the nook. */
/** `until` (P7-180): ends the last leg early (the exit's radius ends the step and the outro takes Haru). */
export const interrogationToExit = (until?: (w: World) => boolean): Step[] => [
  goto([3.95, 6.15], { ...S, tol: 0.1, timeout: 8 }),
  goto([3.4, 6.15], { ...S, tol: 0.1, timeout: 8 }),
  goto('interrogation', { ...S, tol: 0.1, timeout: 12 }),
  goto('vent_b_in', { ...S, tol: 0.06, timeout: 12 }),
  goto([0.12, 9.0], { ...S, tol: 0.04, timeout: 8 }),
  retry([goto([-0.42, 9.0], { ...S, tol: 0.06, timeout: 25 }), waitUntil('out of vent B', ground, { timeout: 4 })], (w) => x(w) < -0.2 && ground(w), { tries: 3 }),
  goto([-0.6, 9.7], { tol: 0.1, timeout: 10 }),
  goto('exit_vent', { tol: 0.08, timeout: 10, ...(until ? { until } : {}) }),
];
