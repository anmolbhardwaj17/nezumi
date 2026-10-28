import type { HumanSpawn } from '../../actors/ai/spawn';
import type { Vec3Tuple } from '../../core/events';
import { AC5, AC_DEPTH, BA } from '../../world/regions/back_alley/layout';
import { ROOF_PARTS, WALKWAY, WORK_LAMPS, type RoofPartId } from '../../world/regions/shotengai/layout';

/** Objective ids of M18 (the def in `defs/M18.ts` builds the graph from these). */
export const M18 = {
  hook: 'm18_hook',
  zip: 'm18_zip',
  roof: 'm18_roof',
  parts: 'm18_parts',
  back: 'm18_back',
  end: 'm18_end',
} as const;

/**
 * Beat number (1 to 4) of an objective id: the four beats of missions.json M18 (1 the test course, 2 up to the roof for the
 * parts, 3 the parts under the maintenance worker's eye, 4 back to Denki). M18.json's `beat:<n>` triggers use these numbers.
 */
export const BEAT_OF: Record<string, number> = {
  [M18.hook]: 1,
  [M18.zip]: 1,
  [M18.roof]: 2,
  [M18.parts]: 3,
  [M18.back]: 4,
  [M18.end]: 4,
};

export const ALLEY_ID = 'back_alley';
export const ARCADE_ID = 'shotengai';

/**
 * Mission events the script raises (raw `mission:event`s; dialogue triggers of M18.json are `event:<type>`). The AI raises
 * `detected` (the worker or anyone noticing the rat).
 */
export const EV = {
  /** On AC4's top in reach of the course's hook (Denki's "See that AC hook?"). */
  acHook: 'ac_hook',
  /** The line caught a hook (each time; the course's first plays Denki's "Swing! Let go at the top!"). */
  hookSwing: 'hook_swing',
  /** On AC5's top after the swing: the laundry zip line is next (Denki's "Clip on and ride the laundry line!"). */
  laundry: 'laundry_line',
  /** Off the zip line: the test course is done. */
  courseComplete: 'course_complete',
  /** A landing from 1 m or more, or a knock out (Denki's "within tolerances"); the optional is lost. */
  fell: 'fell',
  part: (k: RoofPartId): string => PARTS[k].event,
  /** The worker comes near facing the rat's way (Ginko's "Down, behind the vent"), then walks off again. */
  workerNear: 'worker_near',
  workerPassed: 'worker_passed',
  /** The end talk: Obaa Miso's hachimaki (the moved in M14 unlock), raised as the talk starts. */
  hachimaki: 'reward_hachimaki',
  retry: 'retry',
  /** A zip ride (each time, `line` in its data). */
  zipRide: 'zip_ride',
} as const;

/**
 * The three parts on the roof (missions.json M18 `reward.parts`: spring, led_bead, wire_coil; the runtime credits them with
 * the reward, the script never does): which roof spot (`ROOF_PARTS`), the event and the line.
 */
export const PARTS: Record<RoofPartId, { part: string; event: string; label: string }> = {
  spring: { part: 'spring', event: 'part_spring', label: 'Spring' },
  led: { part: 'led_bead', event: 'part_led', label: 'LED bead' },
  coil: { part: 'wire_coil', event: 'part_coil', label: 'Wire coil' },
};
export const PART_IDS = Object.keys(ROOF_PARTS) as RoofPartId[];
/** A part is taken when the rat's body (its feet 5 cm up) comes this close (m) to it: on the line, never from the walkway. */
export const PART_REACH = 0.35;
export const BODY_UP = 0.05;

/** The optional ("No falls."): no landing from `height` m or more and no knock out the whole run (kept over restarts). */
export const NO_FALLS = { id: 'no_falls', height: 1.0 } as const;

/** Kept facts (P2-173, over checkpoint restarts): the run started once, a fall, each part taken. */
export const KEEP = { ran: 'm18_ran', fell: 'm18_fell', part: (k: RoofPartId): string => `m18_part_${k}` } as const;

/** AC4's top (the course's first unit, where the hook line is in reach) and AC5's (where the swing lands). */
export const AC4_TOP = { x0: 5.5, x1: 6.3, y: 1.4 } as const;
export const AC5_TOP = { x0: AC5.x0, x1: AC5.x1, z1: BA.zN + AC_DEPTH, y: AC5.y1 } as const;

/**
 * The maintenance worker (P3-012 `maintenance_worker`: a headlamp, his carried light, a spare tube in his left hand). He walks
 * the walkway's middle line only (`walkway`: the catwalk, never the arcade floor) between two work lamps, x 28.0 by the
 * ladder's landing and x 32.5 (`roof_lane_0`, `roof_lane_1`), and looks up at each (`work: lamp`) for `LAMP_STOP` s: there
 * he faces the north rail with his head up, his headlamp on the lamp, so he sees only what is high (P3-012) and the deck round
 * him is dark. Walking, his headlamp lights the grating ahead of him. The wire coil (x 28) is by his west stop, the spring
 * (x 32) by his east one, the LED bead (x 36) past his round; the ladder's landing and its vent are inside it.
 */
export const WORKER_ID = 'roof_worker';
/** His sight's fill rate (the archetype's is 1.4): standing in his headlamp's beam gets the rat noticed in about a second. */
export const WORKER_FILL = 2.4;
export const LAMP_STOP = 22;
export const WORKER_STOPS = [28.0, 32.5] as const;
export const WORKER_SPAWN: HumanSpawn = {
  id: WORKER_ID,
  archetype: 'maintenance_worker',
  at: 'roof_lane_1',
  route: WORKER_STOPS.map((x, i) => ({ anchor: `roof_lane_${i}`, wait: LAMP_STOP, look: false, work: { kind: 'lamp' as const, at: WORK_LAMPS.find((l) => Math.abs(l[0] - x) < 0.01) ?? [x, WALKWAY.top + 0.75, WALKWAY.z0 + 0.05] } })),
  mode: 'pingpong',
  flashlight: true,
  // His headlamp is his eyes on the dark roof: a rat in its beam is seen fast (the archetype's 1.4 is for the lit arcade).
  overrides: { fillRate: WORKER_FILL },
  walkway: [
    [WALKWAY.x0 + 0.25, WALKWAY.top, (WALKWAY.z0 + WALKWAY.z1) / 2],
    [WALKWAY.x1 - 0.25, WALKWAY.top, (WALKWAY.z0 + WALKWAY.z1) / 2],
  ],
};

/** "He turns your way": within this flat distance (m) of the rat and facing within `WORKER_NEAR.cone` rad of it. */
export const WORKER_NEAR = { dist: 4.0, cone: 0.9, passed: 5.5 } as const;
/** The rat is on the roof walkway (the deck, the landing): within this height of its top. */
export const ON_ROOF = { y: WALKWAY.top - 0.3 } as const;

/** Seconds of the parts beat without progress before Denki's nudge ("Think of the angle!"). */
export const IDLE_NUDGE = 35;

/**
 * P4-056 (Anmol 2026-10-27: fewer hooks in a row): the wire coil fell off its box onto the walkway grating, east of the
 * worker's round between his east lamp and the LED bead's hook: picked up walking by. The spring and the LED bead stay on
 * their boxes (a swing out, a climb up the line).
 */
export const COIL_DECK: Vec3Tuple = [34.6, WALKWAY.top, -2.78];

/** Where each part lies (for the HUD marker on the nearest one not taken, and its reach). */
export const partAt = (k: RoofPartId): Vec3Tuple => (k === 'coil' ? [COIL_DECK[0], COIL_DECK[1] + 0.02, COIL_DECK[2]] : [...ROOF_PARTS[k].item]);

/**
 * P4-056: Denki meets Haru on the roof walkway's east end with the parts (he came up through the roof hatch): he stands a
 * body length east of `roof_end`, facing west along the walkway.
 */
export const DENKI_ROOF: Vec3Tuple = [37.62, WALKWAY.top, (WALKWAY.z0 + WALKWAY.z1) / 2];
export const DENKI_ROOF_YAW = -Math.PI / 2;

/**
 * P4-056 checkpoints by zone (the script raises them): on AC4's top before the swing, on the walkway's east end once one
 * part (then two) is in. The others come with the objectives (after the swing, after the zip, up on the roof).
 */
export const CP_ZONE = { ac4: 'cp_ac4', part1: 'cp_part1', part2: 'cp_part2' } as const;
/** P4-056: a fall from this high (m, landing below the air time's start) on the roof during the parts is a fall off: back to the checkpoint. */
export const FALL_OFF = 2.0;
/** P4-056: the raw mission events the def turns into fails (the caught flow restarts at the last checkpoint). */
export const GATE_EV = { swept: 'm18_swept', fellOff: 'm18_fell_off' } as const;
