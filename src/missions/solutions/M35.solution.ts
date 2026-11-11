import { shot, wait, waitUntil, when } from '../../debug/autopilot/steps';
import type { Solution, World } from '../../debug/autopilot/types';
import { M35 } from '../m35/data';
import { atOutro, outroStills } from './talkStills';
import {
  cameraRoomToOffice,
  ductToLobby,
  enterCode,
  gnawFeed,
  hallEndToOfficeDoor,
  hallEndToPad,
  hallWestToExit,
  hideFromCheck,
  officeDoorToHallEnd,
  officeToExit,
  pullTubes,
  roomToCorridor,
  stairsToOfficeDoor,
  theDrawer,
  throughVentB,
  upToVentA,
} from './m35Routes';

const done = (id: string) => (w: World): boolean => w.mission().done.includes(id) || w.mission().status === 'complete';

/**
 * Which vent the run takes: B by default; A when the page asks (`?m35entry=a`, or `window.__m35Entry = 'A'` set by the
 * m35_entry_a scenario). A choice of the run, read once a step; never game state.
 */
export const m35Entry = (): 'A' | 'B' => {
  const g = (globalThis as { __m35Entry?: unknown }).__m35Entry;
  if (g === 'A' || g === 'a') return 'A';
  if (g === 'B' || g === 'b') return 'B';
  try {
    const q = new URLSearchParams((globalThis as { location?: { search?: string } }).location?.search ?? '').get('m35entry');
    return q === 'a' || q === 'A' ? 'A' : 'B';
  } catch {
    return 'B';
  }
};
const viaA = (): boolean => m35Entry() === 'A';
const viaB = (): boolean => m35Entry() === 'B';

/**
 * Solution for M35 "Evidence" (input only; nothing here moves or places the rat, the staff or the cameras). Two ways through,
 * one per entry (the order choice is played both ways):
 *  Vent B (default): the squeeze by the radiator (beat 1), the transfer grille into the camera room, the feed cable gnawed on
 *  the recorder rack (the cameras step), under the monitor desk while the officer checks the blind cameras, out by the hall's
 *  west end into the office's file aisle and over the boxes to the lobby door, Mori's drawer on his coffee run (beat 2, the
 *  camera first), through the lobby to the corridor, the code (beat 3), twelve pulls from inside the door (beat 4), the
 *  corridor until a round has passed, west down the dark hall, the interrogation room, vent B, the exit vent (beat 5).
 *  Vent A: up the conduit into vent A, the duct, the ceiling pipe, the stairs after the lobby camera's sweep, under the bench to
 *  the office's lobby door, Mori's drawer on his coffee run (the drawer first), through the lobby to hall_end (the cameras
 *  timed), the code, the pulls, back through the lobby to the office, west past the file rows while Mori is at the kettle, the
 *  hall's west end, vent B, the exit vent.
 * About 5 to 7 minutes of mission clock (the waits for Mori's coffee and the rounds).
 */
export const M35_SOLUTION: Solution = {
  steps: [
    waitUntil('the entry step', (w) => w.mission().objective?.id === M35.entry || done(M35.entry)(w), { timeout: 20 }),
    wait(1.0),
    shot('m35_beat1_start'),

    // ---- Beat 1: the entry.
    when(viaB, [...throughVentB()]),
    when(viaA, [...upToVentA()]),
    waitUntil('a vent taken', done(M35.entry), { timeout: 6 }),
    wait(0.6),
    shot('m35_beat1_inside'),

    // ---- Beat 2: the pair (vent B: the cameras first; vent A: the drawer first).
    when(viaB, [
      ...gnawFeed(),
      waitUntil('the cameras blind', done(M35.cameras), { timeout: 4 }),
      wait(0.5),
      shot('m35_beat2_gnawed'),
      ...hideFromCheck(),
      ...cameraRoomToOffice(),
      ...theDrawer(),
      wait(0.3),
      shot('m35_beat2_drawer'),
      ...officeDoorToHallEnd(),
    ]),
    when(viaA, [
      ...ductToLobby(),
      shot('m35_beat2_lobby'),
      ...stairsToOfficeDoor(),
      ...theDrawer(),
      wait(0.3),
      shot('m35_beat2_drawer'),
      ...officeDoorToHallEnd(),
      waitUntil('the cameras passed', done(M35.cameras), { timeout: 4 }),
    ]),
    waitUntil('the pair done', (w) => done(M35.cameras)(w) && done(M35.drawer)(w), { timeout: 4 }),

    // ---- Beat 3: the keypad.
    ...hallEndToPad(),
    ...enterCode({ shot: 'm35_beat3_pad' }),
    wait(1.2),
    shot('m35_beat3_open'),

    // ---- Beat 4: the magnet pull.
    ...pullTubes({ shotFirst: 'm35_beat4_pull' }),
    wait(0.5),
    shot('m35_beat4_pulled'),

    // ---- Beat 5: the way out.
    ...roomToCorridor(),
    // P7-180: one top level step for both ways out: a top level step that starts while the outro plays watches it with no
    // stills, so the branch not taken must not be a step of its own after the exit.
    when(() => true, [when(viaB, [...hallWestToExit(atOutro)]), when(viaA, [...hallEndToOfficeDoor(), ...officeToExit(atOutro)])]),
    // P7-180: the outro (twelve capsules out, Ginko and Denki on the radio), a still per shot.
    ...outroStills('m35', 'M35'),
    waitUntil('the mission to end', (w) => w.mission().status === 'complete', { timeout: 90 }),
  ],
};
