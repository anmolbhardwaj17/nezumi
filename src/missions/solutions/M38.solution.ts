import { cutscene, fight, face, goto, shot, wait, waitUntil, when } from '../../debug/autopilot/steps';
import type { Solution, World } from '../../debug/autopilot/types';
import { ATTENDANT_ID, M38 } from '../m38/data';
import { FINALE_ID } from '../m38/script';
import {
  attendantIntoHall,
  attendantToBath,
  catEating,
  distractToDoor,
  DOOR_BOILER,
  doorToMeet,
  FIGHT_ARENA,
  doorToSump,
  entranceToNoren,
  ginkoNear,
  norenToDoorSide,
  outflowToQuay,
  PIPE_CONNECTOR,
  quayToGrateVia,
  throughOutflowPipe,
  steamToDoor,
  sumpToDrain,
  throwScrap,
  toDoorBoiler,
  towelLookout,
  towelToDoorSide,
} from './m38Routes';
import { talkStills } from './talkStills';
import { CONNECTOR_WAIT } from './M02.solution';

/**
 * Which stealth line the run takes into the boiler room: the steam line by default; the tops line when the page asks
 * (`?m38line=tops`, or `window.__m38Line = 'tops'` set by the m38_stealth_tops scenario). A choice of the run, never game state.
 */
export const m38Line = (): 'steam' | 'tops' => {
  const g = (globalThis as { __m38Line?: unknown }).__m38Line;
  if (g === 'tops' || g === 'steam') return g;
  try {
    return new URLSearchParams((globalThis as { location?: { search?: string } }).location?.search ?? '').get('m38line') === 'tops' ? 'tops' : 'steam';
  } catch {
    return 'steam';
  }
};
const viaSteam = (): boolean => m38Line() === 'steam';
const viaTops = (): boolean => m38Line() === 'tops';

const objective = (id: string) => (w: World): boolean => w.mission().objective?.id === id;
const done = (id: string) => (w: World): boolean => w.mission().done.includes(id) || w.mission().status === 'complete';
/** The attendant is in the changing room (on his way to or at the lockers): the hall's east side is empty for a while. */
const attendantInChanging = (w: World): boolean => {
  const g = w.guard(ATTENDANT_ID);
  return !g || (g.pos[2] < 4.6 && (g.goal === null || g.goal[2] < 4.6));
};

/**
 * Solution for M38 "Bathhouse Truce" (input only; nothing here moves or places the rat, Ginko, the attendant, the cat or the
 * grunts). The steam line (m38Routes.ts): Ginko follows all the way.
 * Beat 1: Tetsu's brief and Ginko at the shoe lockers; through the noren; when the attendant has gone into the bath hall, north
 * of the dozing bather's bench to the glass door's west side; when he has gone on to the bath front, through the glass door,
 * up the east aisle into the steam pocket by the drain and out of it to the staff door's gap (cp_door), through it to the
 * envoy at boiler_room.
 * Beat 2: the meeting and the trap (the cutscene, its stills).
 * M21: a fish scrap thrown past the cat at the door toward the crate: it goes to eat and is turned.
 * M37: the two door grunts (the autopilot's fight bot: dodge and bite; the shield in the slot).
 * Beat 3: when the attendant is back in the changing room, out the gap, through the steam pocket to the drain's head, down
 * the slide into the sump (cp_sump), the outflow pipe.
 * Beat 4: in the storm drains south along the east ledge, the quay, the tunnel, the junk gate, the ring ledge to the grate;
 * the end talk. About 5 to 7 minutes of mission clock.
 */
export const M38_SOLUTION: Solution = {
  steps: [
    // Beat 1: the brief at the shoe lockers (Haru stands still for it).
    waitUntil('the brief', (w) => objective(M38.brief)(w) || done(M38.brief)(w), { timeout: 20 }),
    wait(1.0),
    shot('m38_beat1_entrance'),
    // Tetsu's two lines are his den brief (unseen); Ginko's is the one in person.
    waitUntil("Ginko's line", (w) => w.events().some((e) => e.type === 'dialogue:line' && (e.data as { line?: string } | undefined)?.line === 'M38_030') || done(M38.brief)(w), { timeout: 30 }),
    wait(0.3),
    shot('m38_beat1_ginko'),
    waitUntil('the brief over', done(M38.brief), { timeout: 60 }),
    ...entranceToNoren(),
    // The steam line: Ginko follows; through the hall's steam pocket while the attendant sweeps the bath front.
    when(viaSteam, [
      waitUntil('the attendant into the bath hall', attendantIntoHall, { timeout: 90 }),
      ...norenToDoorSide(),
      waitUntil('Ginko behind at the glass door', ginkoNear(1.8), { timeout: 8 }),
      shot('m38_beat1_glass'),
      waitUntil('the attendant on to the bath front', attendantToBath, { timeout: 60 }),
      ...steamToDoor(),
    ]),
    // The tops line: a lookout from the locker tops while Ginko waits, then her rattle pulls the attendant off the east aisle.
    when(viaTops, [
      ...towelLookout({ until: attendantIntoHall, timeout: 90 }),
      shot('m38_tops_down'),
      ...towelToDoorSide(),
      waitUntil('Ginko behind at the glass door', ginkoNear(1.8), { timeout: 8 }),
      waitUntil('the attendant off to the bath front', attendantToBath, { timeout: 90 }),
      ...distractToDoor(),
      waitUntil('Ginko back with Haru at the door', ginkoNear(1.8), { timeout: 30 }),
    ]),
    waitUntil('at the staff door with Ginko', done(M38.hall), { timeout: 8 }),
    shot('m38_beat1_door'),
    goto(DOOR_BOILER, { tol: 0.08, timeout: 8 }),
    // cp_door's still (verify takes it up to 8 s late): standing just inside the boiler room, looking at the envoy.
    face([12.9, 4.0]),
    wait(9),
    ...doorToMeet(),

    // Beat 2: the meeting and the trap (the cutscene starts once Ginko is in the room).
    cutscene({ start: 12, shots: [{ name: 'm38_trap_s1', at: 2.2 }, { name: 'm38_trap_s2', at: 9.2 }, { name: 'm38_trap_s3', at: 13.6 }, { name: 'm38_trap_s4', at: 18.2 }, { name: 'm38_trap_s5', at: 21.6 }] }),
    waitUntil('the cat step', (w) => objective(M38.cat)(w) || done(M38.cat)(w), { timeout: 10 }),
    shot('m38_beat2_trap'),

    // M21: the fish scrap.
    ...throwScrap(),
    waitUntil('the cat eating', catEating, { timeout: 6 }),
    wait(0.6),
    shot('m38_beat2_cat'),
    waitUntil('the cat turned', done(M38.cat), { timeout: 10 }),

    // M37: the two door grunts.
    fight({ until: done(M38.fight), timeout: 120, arena: FIGHT_ARENA }),
    waitUntil('the grunts beaten', done(M38.fight), { timeout: 10 }),
    wait(0.8),
    shot('m38_beat2_fight'),

    // Beat 3: the escape.
    ...toDoorBoiler(),
    waitUntil('the attendant back in the changing room', attendantInChanging, { timeout: 90 }),
    ...doorToSump(),
    waitUntil('in the sump', done(M38.escape), { timeout: 6 }),
    shot('m38_beat3_sump'),
    // cp_sump's still: standing still on the sump's floor.
    wait(9),
    ...sumpToDrain(),
    waitUntil('into the outflow pipe', (w) => w.region() === PIPE_CONNECTOR || w.region() === 'storm_drains', { timeout: CONNECTOR_WAIT }),
    // P5-114: each pipe goto runs only while Haru is still in the pipe (the hand over comes before its last points).
    ...throughOutflowPipe(),
    waitUntil('into the storm drains', (w) => w.region() === 'storm_drains', { timeout: CONNECTOR_WAIT }),
    waitUntil('the outflow done', done(M38.outflow), { timeout: 10 }),

    // Beat 4: home to the grate with Ginko (a look back up the reach from the south quay on the way).
    ...outflowToQuay(),
    face({ yaw: Math.PI }),
    wait(1.0),
    shot('m38_beat3_outflow'),
    // P5-109: she must be with him on the quay (a swim on the way there leaves her blocked at the ledge for good).
    waitUntil('Ginko behind on the quay', ginkoNear(1.8), { timeout: 10 }),
    ...quayToGrateVia(),
    waitUntil('at the grate with Ginko', done(M38.home), { timeout: 30 }),
    shot('m38_beat4_grate'),
    ...talkStills('m38', FINALE_ID, 3),
    waitUntil('the mission to end', (w) => w.mission().status === 'complete', { timeout: 90 }),
  ],
};
