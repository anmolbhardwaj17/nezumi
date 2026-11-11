import { COOK_SPAWN, DRAIN_DROP, M02 } from '../m02/data';
import { createM02Script, M02_INSTRUCTIONS, M02_LINE_OBJECTIVES } from '../m02/script';
import type { MissionDef } from '../runtime/def';

/**
 * M02 "Kitchen After Close" (chapter 1, night, rain, present; play as Haru; den, then Hotaru Ramen's kitchen). The five beats
 * of missions.json and the objectives that carry them:
 *  1 Climb the pipe and pop out of the floor drain      m02_pipe (through the connector; done on arrival at the kitchen's floor_drain)
 *  2 The cook mops: learn his vision cone and the light  m02_shadow (reach the sink counter, `shade_a`, along the walls the cook's
 *    gem, move through shadow under the counters           cone leaves free; Ginko explains the cone on the floor and the gem)
 *  3 Collect chashu, noodles and a cheese rind (carry,   m02_scraps (deliver 2 of the 3 scraps to the floor drain, one at a time;
 *    one at a time) and drop each into the floor drain     the third waits for beat 5). P2-067: the chashu end lies on the range's
 *                                                          steel back shelf, 1.27 m up behind the stock pots ("by the stove"):
 *                                                          kitchen route 1 reaches it (cord, counter A, the spice shelf's low board,
 *                                                          a short hop; a full jump rings the steel and the cook looks up)
 *  4 The cook hears something and searches: hide under   m02_lid (scripted, a few seconds: the second scrap is in, the pot lid is
 *    the fridge                                            knocked off the range when the cook is at the far end of his lane),
 *                                                          m02_hide (scripted, starts with the clang: the cook searches, it ends
 *                                                          when he gives up while the rat is hidden or out of his sight; P5-037:
 *                                                          the marker and Ginko suggest `under_fridge`, only a catch fails)
 *  5 Drop down to the den pantry with the last scrap     m02_last (deliver the last scrap, the drain then opens), m02_drop (reach the
 *                                                          den pantry), m02_end (Miso, the closing talk)
 * Start: the den next to the kitchen pipe (`a_pipe_foot`, a step before the pipe mouth `kitchen_pipe`: a rat that starts ON a link
 * has to step off before it opens). End: den.pantry. The drain link is held shut until the last scrap is in (`travelGate`).
 * The director in `m02/script.ts` spawns the cook, scraps, lid and drain spot when the kitchen loads, so a restart from a
 * checkpoint puts back only the scraps that are not in the drain yet.
 *
 * Ingredient hook: the cheese rind (the last scrap) is reported as the mission event `ingredient` {id: 'cheese_rind'} when the
 * third scrap is in; the ingredient inventory (cooking, a later phase) listens for it and adds one `cheese_rind`.
 */
export const M02_MISSION: MissionDef = {
  id: 'M02',
  title: 'Kitchen After Close',
  regions: ['den', 'ramen_kitchen'],
  start: { region: 'den', anchor: 'a_pipe_foot' },
  variant: { time: 'night', weather: 'rain', era: 'present' },
  objectives: [
    // P2-076 attempt 2: done on arrival at the kitchen's floor drain (the connector's far end), not at the den's pipe mouth.
    { id: M02.pipe, type: 'reach', text: 'Climb the pipe up to the ramen kitchen', tip: 'The pipe is steady. Climb it, and try not to look at the cook.', anchor: 'floor_drain', radius: 0.35, region: 'ramen_kitchen' },
    { id: M02.shadow, type: 'reach', text: 'Sneak past the night cook to the sink counter', tip: 'Wait until his back is turned, then run to the sink counter.', anchor: 'shade_a', radius: 0.3, region: 'ramen_kitchen', after: [M02.pipe] },
    { id: M02.scraps, type: 'deliver', text: 'Carry the scraps to the floor drain, one at a time', tip: 'One scrap at a time to the drain. Two is greedy, and greedy gets caught.', at: DRAIN_DROP, count: 2, marker: 'floor_drain', region: 'ramen_kitchen', after: [M02.shadow] },
    { id: M02.lid, type: 'scripted', text: 'Stay out of the cook\'s sight', tip: 'Stay low behind the lid until he looks elsewhere.', region: 'ramen_kitchen', after: [M02.scraps] },
    { id: M02.hide, type: 'scripted', text: 'Stay hidden until the cook gives up', tip: 'Stay hidden until he gives up. Move now and you start over.', marker: 'under_fridge', region: 'ramen_kitchen', after: [M02.lid] },
    { id: M02.last, type: 'deliver', text: 'Carry the last scrap to the floor drain', tip: 'Last scrap. Same drain, same care. Do not celebrate yet.', at: DRAIN_DROP, marker: 'floor_drain', region: 'ramen_kitchen', after: [M02.hide] },
    { id: M02.drop, type: 'reach', text: 'Drop down the drain to the den pantry', tip: 'Down the drain. The pantry is below, and Miso is probably waiting.', anchor: 'pantry', radius: 0.3, region: 'den', after: [M02.last] },
    // P7-190: the outro (M02_outro.json) plays the end talk with faces in frame, then the fade to the results.
    { id: M02.end, type: 'cutscene', text: 'Listen to Miso', cutscene: 'M02_outro', region: 'den', after: [M02.drop] },
  ],
  checkpoints: [
    // `face` (P2-133): a respawn looks at the next goal (the nearest scrap, the range where the lid falls and the cook works,
    // the rind), never a wall. The lid beat has no marker; facing the fridge from the drain would look at the island's side.
    { id: 'cp_shade', region: 'ramen_kitchen', anchor: 'shade_a', done: [M02.shadow], face: 'scrap_chashu' },
    { id: 'cp_scraps', region: 'ramen_kitchen', anchor: 'floor_drain', done: [M02.scraps], face: 'lid_spot' },
    { id: 'cp_hid', region: 'ramen_kitchen', anchor: 'floor_drain', done: [M02.hide], face: 'scrap_rind' },
  ],
  // Three wedges: on the burlap sacks, behind the trash bin, and in the pocket under the fridge (the hide spot).
  // P2-172: the places the script judges itself (the trigger audit, harness/bin/triggers.mjs).
  spots: [
    { objective: M02.lid, region: 'ramen_kitchen', radius: null, note: 'state: the lid falls and the cook comes; no place to stand' },
    { objective: M02.hide, region: 'ramen_kitchen', radius: null, note: 'state: hidden or unseen when the cook gives up (any hide spot or out of his sight; the marker suggests under_fridge, hide_fridge has a Hide prompt)' },
  ],
  // P4-074: Ginko's brief beside the kitchen pipe; Obaa Miso by her pantry when Haru drops in with the scraps.
  cast: [
    { who: 'ginko', region: 'den', at: 'cast_pipe', face: 'a_pipe_foot', during: [M02.pipe] },
    { who: 'miso', region: 'den', at: 'hub_miso', face: 'pantry', during: [M02.drop, M02.end] },
  ],
  cheese: [
    { id: 'cheese_sacks', region: 'ramen_kitchen', at: [2.12, 0.5, 1.6] },
    { id: 'cheese_bin', region: 'ramen_kitchen', at: [-0.9, 0, 1.97] },
    { id: 'cheese_fridge', region: 'ramen_kitchen', at: [2.1, 0, -1.05] },
  ],
  lines: M02_LINE_OBJECTIVES,
  instructions: M02_INSTRUCTIONS,
  optional: { id: 'never_fully_detected', text: 'Never fully detected', kind: 'never_detected' },
  reward: 20,
  // P2-017: the cheese rind dropped down the drain goes to the den pantry (Cheese Rind Ramen, M03).
  ingredients: [{ id: 'cheese_rind', on: 'deliver', item: 'scrap_rind' }],
  // The drain opens only for the last scrap; the pipe in the den closes again once the last scrap is in (no way back up).
  travelGate: (link, now) => {
    if (link.via === 'floor_drain') return now.done.includes(M02.last);
    if (link.via === 'kitchen_pipe') return !now.done.includes(M02.last);
    return true;
  },
  // P2-134: the script spawns the night cook (COOK_SPAWN): his bark portrait is preloaded with the dialogue portraits.
  barkers: [COOK_SPAWN.archetype],
  script: createM02Script,
};
