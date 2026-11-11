import { AC5_TOP, CP_ZONE, GATE_EV, KEEP, M18, NO_FALLS, WORKER_SPAWN } from '../m18/data';
import { createM18Script, M18_INSTRUCTIONS, M18_LINE_OBJECTIVES } from '../m18/script';
import type { MissionDef } from '../runtime/def';
import { VENT, VENT_SILL } from '../../world/regions/back_alley/layout';
import { FELL_OFF, SWEPT } from '../runtime/retry';

/**
 * M18 "Denki's Toy" (chapter 2, night, clear, present; play as Haru; the back alley, then the shotengai's roof walkway).
 * The four beats of missions.json and the objectives that carry them:
 *  1 Test course: zip along the laundry line, grapple to  m18_hook (scripted: start at back_alley.denki_vent, Denki hands
 *    AC hook points                                        Haru the Thread-Line (lent for the run, `gadget`); up the beer
 *                                                          crates and the towel onto AC4, the line at the AC hook in AC5's
 *                                                          line set (hook_ac_s), a swing across the alley: done standing on
 *                                                          AC5's top, which only the swing reaches), m18_zip (scripted: under
 *                                                          the laundry zip line's high end on AC5, the ride down the alley
 *                                                          onto the arcade's back landing: done when a ride on laundry_zip
 *                                                          ends standing on the landing; `course_complete`). P4-056: the
 *                                                          flooded floor between the landing and the vent is a gate (swept
 *                                                          back to the checkpoint), so the swing and the zip are the only
 *                                                          way forward
 *  2 Collect a spring, an LED bead and a wire coil from  m18_roof (reach shotengai.e_walkway: out the arcade's back door,
 *    the arcade roof walkway                               across the arcade, up the walkway ladder's rail 4.9 m to its
 *                                                          landing and a few steps east along the walkway),
 *                                                          m18_parts (scripted: the spring on its junction box off the
 *                                                          walkway by a pumped swing out over the arcade from the hook under
 *                                                          the x 32 truss tie, the LED bead by climbing the line beside the
 *                                                          x 36 tie, the wire coil fallen onto the grating east of the
 *                                                          worker's round (P4-056: fewer hooks); `part_coil`, `part_spring`,
 *                                                          `part_led`)
 *  3 A maintenance worker checks the roof lights: avoid   in m18_parts: the worker walks the walkway (only it) between the
 *    him                                                   work lamps at x 28 and 32.5 and looks up at each with his
 *                                                          headlamp; seen, the usual caught flow (cp_roof); `worker_near`,
 *                                                          `worker_passed`; under the landing's roof vent is a hide spot
 *  4 Bring the parts back to Denki                         m18_back (reach shotengai.roof_end: P4-056, Denki came up through
 *                                                          the roof hatch and meets Haru on the walkway's east end, no walk
 *                                                          back to the start), m18_end (talk, auto: the composed end talk
 *                                                          with Obaa Miso's hachimaki, `reward_hachimaki`; "No falls!" first
 *                                                          when earned)
 *  moved in (M14): the hachimaki unlock                    missions.json moved_in.unlocks, applied with the reward
 * Start: back_alley.denki_vent. End: shotengai.roof_end. Time night, weather heavy rain (missions.json; P4-056: the rain
 * floods the alley floor, the gate under the course).
 *
 * Checkpoints (P4-056, a checkpoint after every swing or ride): on AC4 before the swing (zone, the script), on AC5 after it,
 * on the landing after the zip, at the ladder's foot once up on the roof, then on the walkway's east end after the first
 * and the second part (zones). Swept off the floor or a fall off the roof onto the arcade floor (2 m or more) restarts at the
 * last one.
 *
 * Optional "No falls." (custom: the script's raw `no_falls` at the end talk when no landing all run came down 1 m or more
 * below where its air time began, and no knock out; kept over restarts). Reward (missions.json, applied by the runtime): 35
 * cheese; the Thread-Line owned and equipped (items.json gadgets), the hachimaki in Obaa Miso's shop; the spring, the LED bead
 * and the wire coil into the save's parts for Denki's upgrade (reward.parts: the script never credits them).
 * Links: the alley's arcade_back to the arcade once the course is done; the arcade's alley_mouth back once the parts are in.
 */
export const M18_MISSION: MissionDef = {
  id: 'M18',
  title: "Denki's Toy",
  regions: ['back_alley', 'shotengai'],
  start: { region: 'back_alley', anchor: 'denki_vent' },
  variant: { time: 'night', weather: 'heavy_rain', era: 'present' },
  objectives: [
    { id: M18.hook, type: 'scripted', text: 'Swing over the alley on the hook', hint: 'Press {gadget} at the red tag. Hold toward the far unit, {jump} to let go', tip: 'Swing first, think later. The far unit is bigger than it looks.', marker: 'c_ac4_hook', region: 'back_alley' },
    { id: M18.zip, type: 'scripted', text: 'Ride the laundry line down', hint: 'Stand under its high end, press {gadget}, ride to the arcade’s back door', tip: 'Stand right under the high end. Too far out and the line will not take you.', marker: 'c_zip_start', region: 'back_alley', after: [M18.hook] },
    { id: M18.roof, type: 'reach', text: 'Climb up to the arcade roof', hint: 'Climb the ladder rail by the pachinko parlour', tip: 'Climb slowly and keep your eyes up. The walkway is wider than the rail.', anchor: 'e_walkway', radius: 0.4, region: 'shotengai', after: [M18.zip] },
    { id: M18.parts, type: 'scripted', text: 'Collect the three parts', hint: 'Take the spring and LED bead off the hooks, the coil off the walkway. Go when he looks up', tip: 'The worker’s lamp sweeps slowly. Swing out when it turns away, grab, swing back.', marker: 'roof_hook_spring', region: 'shotengai', after: [M18.roof] },
    { id: M18.back, type: 'reach', text: 'Bring the parts to Denki', hint: 'Go east along the walkway, out of the worker’s beam', tip: 'East along the walkway. When his beam turns away, you walk.', anchor: 'roof_end', radius: 0.3, region: 'shotengai', after: [M18.parts] },
    // P7-190: the outro (M18_outro.json) plays the end talk with faces in frame, then the fade to the results.
    { id: M18.end, type: 'cutscene', text: 'Meet Denki and give him the parts', cutscene: 'M18_outro', region: 'shotengai', after: [M18.back] },
  ],
  checkpoints: [
    // `face` (P2-133): a restart looks at the next goal. P4-056: one before and one after every swing or ride.
    { id: 'cp_ac4', region: 'back_alley', anchor: 'c_ac4_hook', done: [], zone: CP_ZONE.ac4, face: 'c_ac5_top' },
    { id: 'cp_ac5', region: 'back_alley', anchor: 'c_zip_start', done: [M18.hook], face: 'c_zip_end' },
    { id: 'cp_course', region: 'back_alley', anchor: 'c_zip_end', done: [M18.zip], face: 'arcade_back' },
    // At the foot of the walkway ladder (the worker never comes down): the parts taken are kept.
    { id: 'cp_roof', region: 'shotengai', anchor: 'e_ladder', done: [M18.roof] },
    // On the walkway's east end, past the worker's round, after the first and the second part.
    { id: 'cp_part1', region: 'shotengai', anchor: 'roof_end', done: [M18.roof], zone: CP_ZONE.part1, face: 'e_walkway' },
    { id: 'cp_part2', region: 'shotengai', anchor: 'roof_end', done: [M18.roof], zone: CP_ZONE.part2, face: 'e_walkway' },
  ],
  // P2-172: the places the script judges itself (the trigger audit, harness/bin/triggers.mjs).
  spots: [
    { objective: M18.hook, region: 'back_alley', at: 'c_ac5_top', radius: null, note: `judged by state: standing on AC5's top (0.8 by 0.33 m at ${AC5_TOP.y} m; only the hook swing reaches it)` },
    { objective: M18.zip, region: 'back_alley', at: 'c_zip_end', radius: null, note: "judged by state: a ride on the laundry zip line ended and the rat stands on the arcade's back landing" },
    { objective: M18.parts, region: 'shotengai', radius: null, note: 'judged by the parts: each taken when the body comes within 0.35 m of it (the spring and the LED bead only on a hook line, the coil on the deck)' },
  ],
  // Three wedges: on AC5's top at its west end (the swing's landing; nothing else reaches it), at the roof walkway's west end
  // and at its east end between the hatch ladder's rails (both past the worker's round).
  // P4-074: Denki on his vent's sill beside Haru (clear of the lighter and the bottle cap on it) for the hand over and the alley course (he calls the hook, the swing and the
  // zip from there); from the way back he waits at the roof hatch (the script's DenkiActor).
  cast: [{ who: 'denki', region: 'back_alley', at: [VENT.x + 0.15, VENT_SILL.top, 1.18], face: 'denki_vent', during: [M18.hook, M18.zip, M18.roof] }],
  cheese: [
    { id: 'cheese_ac5', region: 'back_alley', at: [5.92, 1.4, -1.33] },
    { id: 'cheese_walkway_w', region: 'shotengai', at: [22.8, 4.9, -2.6] },
    { id: 'cheese_hatch', region: 'shotengai', at: [38.06, 4.9, -2.6] },
  ],
  lines: M18_LINE_OBJECTIVES,
  instructions: M18_INSTRUCTIONS,
  optional: { id: NO_FALLS.id, text: 'No falls', kind: 'custom', lostKey: KEEP.fell },
  reward: 35,
  // P3-034: Denki's Thread-Line in the slot for the whole run (owned and equipped only with the reward).
  gadget: 'thread_line',
  // P2B-003: the worker's headlamp borrows the arcade's pooled carrier light (shown at the load).
  carriedLights: ['shotengai'],
  // P2-134: the script spawns the worker: his bark portrait is preloaded with the dialogue portraits.
  barkers: [WORKER_SPAWN.archetype],
  travelGate: (link, now) => {
    // Out to the arcade once the course is done (P4-056: the mission ends on the roof, nothing leads back).
    if (link.via === 'arcade_back') return now.done.includes(M18.zip);
    return false;
  },
  onEvent: (e, api) => {
    if (e.type === NO_FALLS.id) api.markOptional(NO_FALLS.id);
    // P4-056: swept off the flooded floor, or a fall off the roof: back to the last checkpoint (the caught flow).
    if (e.type === GATE_EV.swept) api.fail(SWEPT);
    if (e.type === GATE_EV.fellOff) api.fail(FELL_OFF);
  },
  script: createM18Script,
};
