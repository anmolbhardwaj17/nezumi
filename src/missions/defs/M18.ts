import { AC5_TOP, M18, NO_FALLS, WORKER_SPAWN } from '../m18/data';
import { createM18Script, FINALE_ID, M18_INSTRUCTIONS, M18_LINE_OBJECTIVES } from '../m18/script';
import type { MissionDef } from '../runtime/def';

/**
 * M18 "Denki's Toy" (chapter 2, night, clear, present; play as Haru; the back alley, then the shotengai's roof walkway).
 * The four beats of missions.json and the objectives that carry them:
 *  1 Test course: zip along the laundry line, grapple to  m18_hook (scripted: start at back_alley.denki_vent, Denki hands
 *    AC hook points                                        Haru the Thread-Line (lent for the run, `gadget`); up the beer
 *                                                          crates and the towel onto AC4, the line at the AC hook in AC5's
 *                                                          line set (hook_ac_s), a swing across the alley: done standing on
 *                                                          AC5's top, which only the swing reaches), m18_zip (scripted: under
 *                                                          the laundry zip line's high end on AC5, the ride down across the
 *                                                          alley onto the crates: done when a ride on laundry_zip ends on a
 *                                                          floor; `course_complete`)
 *  2 Collect a spring, an LED bead and a wire coil from  m18_roof (reach shotengai.e_walkway: out the arcade's back door,
 *    the arcade roof walkway                               across the arcade, up the walkway ladder's rail 4.9 m to its
 *                                                          landing and a few steps east along the walkway),
 *                                                          m18_parts (scripted: the three parts on junction boxes
 *                                                          off the walkway, each taken on a hook's line only: the wire coil
 *                                                          and the spring by a pumped swing out over the arcade from the hooks
 *                                                          under the x 28 and 32 truss ties, the LED bead by climbing the
 *                                                          line beside the x 36 tie; `part_coil`, `part_spring`, `part_led`)
 *  3 A maintenance worker checks the roof lights: avoid   in m18_parts: the worker walks the walkway (only it) between the
 *    him                                                   work lamps at x 28 and 32.5 and looks up at each with his
 *                                                          headlamp; seen, the usual caught flow (cp_roof); `worker_near`,
 *                                                          `worker_passed`; under the landing's roof vent is a hide spot
 *  4 Bring the parts back to Denki                         m18_back (reach back_alley.denki_vent: down the ladder, back
 *                                                          through the alley mouth, over the alley to the vent), m18_end
 *                                                          (talk, auto: the composed end talk with Obaa Miso's hachimaki,
 *                                                          `reward_hachimaki`; "No falls!" first when earned)
 *  moved in (M14): the hachimaki unlock                    missions.json moved_in.unlocks, applied with the reward
 * Start: back_alley.denki_vent. End: back_alley.denki_vent. Time night, weather clear (missions.json).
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
  variant: { time: 'night', weather: 'clear', era: 'present' },
  objectives: [
    { id: M18.hook, type: 'scripted', text: 'Swing across the alley on the AC hook', hint: 'On AC4, face the red tag and press {gadget}. Pump with the stick, jump at the top', marker: 'c_ac4_hook', region: 'back_alley' },
    { id: M18.zip, type: 'scripted', text: 'Ride the laundry line down to the crates', hint: 'Stand under its high end and press {gadget}', marker: 'c_zip_start', region: 'back_alley', after: [M18.hook] },
    { id: M18.roof, type: 'reach', text: 'Up to the arcade roof walkway', hint: 'The ladder by the pachinko parlour: climb its rail', anchor: 'e_walkway', radius: 0.4, region: 'shotengai', after: [M18.zip] },
    { id: M18.parts, type: 'scripted', text: 'Collect the spring, the LED bead and the wire coil', hint: 'Swing out on the hooks under the roof. Keep out of the worker’s headlamp', marker: 'roof_hook_spring', region: 'shotengai', after: [M18.roof] },
    { id: M18.back, type: 'reach', text: 'Bring the parts back to Denki', hint: 'Down the ladder, back through the alley', anchor: 'denki_vent', radius: 0.3, region: 'back_alley', after: [M18.parts] },
    { id: M18.end, type: 'talk', text: 'Give Denki the parts', dialogue: FINALE_ID, auto: true, region: 'back_alley', after: [M18.back] },
  ],
  checkpoints: [
    // `face` (P2-133): a restart looks at the next goal.
    { id: 'cp_course', region: 'back_alley', anchor: 'denki_vent', done: [M18.zip], face: 'arcade_back' },
    // At the foot of the walkway ladder (the worker never comes down): the parts taken are kept.
    { id: 'cp_roof', region: 'shotengai', anchor: 'e_ladder', done: [M18.roof] },
  ],
  // P2-172: the places the script judges itself (the trigger audit, harness/bin/triggers.mjs).
  spots: [
    { objective: M18.hook, region: 'back_alley', at: 'c_ac5_top', radius: null, note: `judged by state: standing on AC5's top (0.8 by 0.33 m at ${AC5_TOP.y} m; only the hook swing reaches it)` },
    { objective: M18.zip, region: 'back_alley', radius: null, note: 'judged by state: a ride on the laundry zip line ended and the rat stands' },
    { objective: M18.parts, region: 'shotengai', radius: null, note: 'judged by the parts: each taken when the body comes within 0.35 m of it, only on a hook line' },
  ],
  // Three wedges: on AC5's top at its west end (the swing's landing; nothing else reaches it), at the roof walkway's west end
  // and at its east end between the hatch ladder's rails (both past the worker's round).
  cheese: [
    { id: 'cheese_ac5', region: 'back_alley', at: [5.92, 1.4, -1.33] },
    { id: 'cheese_walkway_w', region: 'shotengai', at: [22.8, 4.9, -2.6] },
    { id: 'cheese_hatch', region: 'shotengai', at: [38.06, 4.9, -2.6] },
  ],
  lines: M18_LINE_OBJECTIVES,
  instructions: M18_INSTRUCTIONS,
  optional: { id: NO_FALLS.id, text: 'No falls', kind: 'custom' },
  reward: 35,
  // P3-034: Denki's Thread-Line in the slot for the whole run (owned and equipped only with the reward).
  gadget: 'thread_line',
  // P2B-003: the worker's headlamp borrows the arcade's pooled carrier light (shown at the load).
  carriedLights: ['shotengai'],
  // P2-134: the script spawns the worker: his bark portrait is preloaded with the dialogue portraits.
  barkers: [WORKER_SPAWN.archetype],
  travelGate: (link, now) => {
    // Out to the arcade once the course is done; back to the alley once the three parts are in.
    if (link.via === 'arcade_back') return now.done.includes(M18.zip);
    if (link.via === 'alley_mouth') return now.done.includes(M18.parts);
    return false;
  },
  onEvent: (e, api) => {
    if (e.type === NO_FALLS.id) api.markOptional(NO_FALLS.id);
  },
  script: createM18Script,
};
