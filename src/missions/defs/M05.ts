import { CAT_CALM, M05, SWEPT_EVENT } from '../m05/data';
import { createM05Script, M05_INSTRUCTIONS, M05_LINE_OBJECTIVES, STIRRED_KEY } from '../m05/script';
import type { MissionDef } from '../runtime/def';
import { SWEPT } from '../runtime/retry';

/**
 * M05 "Grates and Gutters" (chapter 1, night, heavy rain, present; play as Haru; the shotengai and the back alley). The four
 * beats of missions.json and the objectives that carry them:
 *  1 The sweeper's hose pushes you around: get to the alley   m05_alley (start at shotengai.ramen_noren; the street sweeper
 *    mouth                                                      walks the north half of the arcade floor hosing it, his
 *                                                               stream a moving water flow zone that carries a rat ahead of
 *                                                               him, into his view; the lantern line and the bike rail go over
 *                                                               and round him; done on arrival at back_alley.arcade_step (P7-423)
 *                                                               through the alley mouth)
 *  2 The alley floor is flooded: climb AC units and cross the  m05_line (reach AC4's top, a_ac4_top: the AC stack and the
 *    laundry line                                               laundry line over the flood, or the gas pipe and the meter box)
 *  3 A cat sleeps on the beer crate right on the route: sneak  m05_cat (reach back_alley.denki_vent: off AC4 onto the crates
 *    past (cat wake meter)                                      and along their front edge past the cat, sneaking; a sprint
 *                                                               wakes it and its pounce is a catch)
 *  4 Find the broken vent and meet Denki (dialogue)            m05_denki (Denki, talk), m05_end (Denki's goodbye, the menma
 *                                                               crunch recipe, Ginko from afar; talk)
 * Start: shotengai.ramen_noren. End: back_alley.denki_vent. Time night, weather heavy_rain (missions.json).
 *
 * P4-056 (Anmol 2026-10-27): the flooded floor between the arcade's back landing and the vent is a gate (`alleyGate.ts`): a
 * rat in the water there is swept back to the last checkpoint ("Swept away"), so the AC units and the laundry line (or the
 * gas pipe) are the only way to AC4 and the vent.
 *
 * The optional "The cat never stirs." is decided by the script: it is marked (a raw `cat_never_stirred` mission event) when
 * Denki is met and the cat never lifted its head. Links: the alley's arcade_back does not lead back into the arcade.
 */
export const M05_MISSION: MissionDef = {
  id: 'M05',
  title: 'Grates and Gutters',
  regions: ['shotengai', 'back_alley'],
  start: { region: 'shotengai', anchor: 'ramen_noren' },
  variant: { time: 'night', weather: 'heavy_rain', era: 'present' },
  objectives: [
    { id: M05.alley, type: 'reach', text: "Get to the alley mouth across the arcade, out of the sweeper's hose", hint: 'Stay off the floor: take the lantern line or the bike rail', tip: 'The hose sweeps the arcade floor. Stay above it and keep moving.', anchor: 'arcade_step', radius: 0.5, region: 'back_alley' },
    { id: M05.line, type: 'reach', text: 'Climb the AC units and cross the laundry line: the alley is flooded', hint: 'Walk into the coil guard to climb', tip: 'AC units are steps. Climb them one after another, then walk the line.', anchor: 'a_ac4_top', radius: 0.35, region: 'back_alley', after: [M05.alley] },
    { id: M05.cat, type: 'reach', text: 'Sneak past the sleeping cat on the crates to the broken vent', hint: '{hold} {sneak} to sneak', tip: 'He is asleep. Keep him that way and sneak past the crates.', anchor: 'denki_vent', radius: 0.3, region: 'back_alley', after: [M05.line] },
    { id: M05.denki, type: 'talk', text: 'Meet Denki', dialogue: 'M05_denki', auto: true, region: 'back_alley', after: [M05.cat] },
    // P7-190: the outro (M05_outro.json) plays the end talk with faces in frame, then the fade to the results.
    { id: M05.end, type: 'cutscene', text: 'Listen to Denki', cutscene: 'M05_outro', region: 'back_alley', after: [M05.denki] },
  ],
  checkpoints: [
    // `face` (P2-133): a restart looks at the next goal. cp_line stands on AC4's top, the cat a step away on the crates.
    // P7-423: cp_alley (and the trip in from the arcade) lands on arcade_step: on arcade_back the camera sat behind the ajar door.
    { id: 'cp_alley', region: 'back_alley', anchor: 'arcade_step', done: [M05.alley], face: 'ac_units' },
    { id: 'cp_line', region: 'back_alley', anchor: 'a_ac4_top', done: [M05.line], face: 'denki_vent' },
  ],
  // Three wedges: on the tobacconist's awning past the lantern line's end, on AC2's top past the laundry line's start, and on
  // the external stairs' landing (where a rat swept off the curb climbs out).
  cheese: [
    { id: 'cheese_awning', region: 'shotengai', at: [11.2, 2.2, 3.55] },
    { id: 'cheese_ac2', region: 'back_alley', at: [2.45, 1.4, -1.3] },
    { id: 'cheese_landing', region: 'back_alley', at: [12.3, 1.44, 1.1] },
  ],
  lines: M05_LINE_OBJECTIVES,
  instructions: M05_INSTRUCTIONS,
  optional: { id: CAT_CALM, text: 'The cat never stirs', kind: 'custom', lostKey: STIRRED_KEY },
  reward: 20,
  travelGate: (link) => {
    // The mission goes on in the alley: its arcade_back does not lead back out into the arcade.
    if (link.via === 'arcade_back') return false;
    return true;
  },
  // The sweeper is spawned by the script: his bark portrait is preloaded with the dialogue portraits (P2-134).
  barkers: ['sweeper'],
  onEvent: (e, api) => {
    if (e.type === 'cat_never_stirred') api.markOptional(CAT_CALM);
    // P4-056: the flooded floor between the landing and the vent is a gate: swept back to the last checkpoint.
    if (e.type === SWEPT_EVENT) api.fail(SWEPT);
  },
  script: createM05Script,
};
