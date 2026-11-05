import { COOK_SPAWN, DRAIN_GAP, FIND_RADIUS, HOME_HARU, M07, NEVER_SPOTTED, PAPER, SPOTTED_KEY, STRING } from '../m07/data';
import { createM07Script, HOME_CUTSCENE, M07_INSTRUCTIONS, M07_LINE_OBJECTIVES, M07_STALE_LINES } from '../m07/script';
import type { MissionDef } from '../runtime/def';

/**
 * M07 "The Night Cook's Trap" (chapter 1, night, rain, present; play as Haru; the den, the den to kitchen pipe, Hotaru
 * Ramen's kitchen). The four beats of missions.json and the objectives that carry them:
 *  1 Follow Kobu's squeaks to find him (directional      m07_pipe (start at den.a_pipe_foot; up the kitchen pipe connector,
 *    audio)                                                done on arrival at the kitchen's floor_drain), m07_find (scripted, no
 *                                                          marker: Kobu squeaks from the glue trap behind the island every 5 s,
 *                                                          a positional sound and the HUD squeak pill; done within reach of him)
 *  2 Gnaw the glue trap's paper backing to free him;     m07_free (scripted: the paper is a gnawable, 4.5 s; every gnaw pulse is
 *    gnawing is noisy in pulses, time it to the cook's     heard 2 m round by the night cook, who works at the range with his
 *    back                                                  back turned for 10 s, then turns to the island facing the trap for
 *                                                          5 s; done when Kobu is free and his "I am free!" is over)
 *  3 A cage trap blocks the floor drain: gnaw its         m07_cage (scripted: the cage over the drain, its trigger string a
 *    trigger string to disarm it                           gnawable at its back end; walking into the armed cage snaps its door:
 *                                                          caught)
 *  4 Escort Kobu home: he follows you and freezes when    m07_drain (reach den.a_pipe_out: down the drain, with Kobu close
 *    you sneak                                             behind, through the connector), m07_home (scripted: Haru and Kobu at
 *                                                          den.spawn_nest, through the drawer slot), m07_end (the
                                                          homecoming scene M07_home: Miso hugs Kobu, Ginko)
 * Start: the den next to the kitchen pipe (`a_pipe_foot`, a step before the pipe mouth `kitchen_pipe`: a rat that starts ON a
 * link has to step off before it opens, as M02). End: den.spawn_nest. Time night, weather rain (missions.json).
 *
 * Kobu is an escort (P2-029) the script spawns on every region load: stuck on the trap until freed, then behind Haru. The
 * optional "Kobu is never spotted." is the script's: a guard's `escort_spotted` (a real sighting of him, P2-030) is kept for
 * the run (`host.keep`), and at the end a raw `kobu_never_spotted` marks the optional when he never was.
 * Links: the den's kitchen pipe leads up only for beat 1; the kitchen's drain opens once the cage is disarmed and Kobu is
 * free and close behind (`now.escort`), never while he is stuck or far back.
 */
export const M07_MISSION: MissionDef = {
  id: 'M07',
  title: "The Night Cook's Trap",
  regions: ['den', 'ramen_kitchen'],
  start: { region: 'den', anchor: 'a_pipe_foot' },
  variant: { time: 'night', weather: 'rain', era: 'present' },
  objectives: [
    { id: M07.pipe, type: 'reach', text: 'Climb the pipe up to the ramen kitchen', tip: 'Same pipe, same kitchen. Watch the cook this time.', anchor: 'floor_drain', radius: 0.35, region: 'ramen_kitchen' },
    { id: M07.find, type: 'scripted', text: "Find Kobu: follow his squeaks", hint: 'Listen: the squeaks come from where he is', tip: 'Stand still and listen. The squeaks get louder the closer you are.', marker: 'kobu_trap', region: 'ramen_kitchen', after: [M07.pipe] },
    { id: M07.free, type: 'scripted', text: "Free Kobu: chew the trap's paper while the cook's back is turned", hint: 'Hold {gnaw} at the edge of the trap', tip: 'Chew only while the cook has his back turned. Stop when he turns.', marker: 'kobu_trap', region: 'ramen_kitchen', after: [M07.find] },
    { id: M07.cage, type: 'scripted', text: "Chew through the cage trap's string at its back end", hint: 'Stay out of the open door. Hold {gnaw} at the string', tip: 'Do not stand in the open door. Chew the string from the back.', marker: 'm07_string', region: 'ramen_kitchen', after: [M07.free] },
    { id: M07.drain, type: 'reach', text: 'Take Kobu down the drain', hint: 'Walk, do not sneak: he freezes when you sneak', tip: 'Kobu follows close but he panics easily. Do not rush the little one.', anchor: 'a_pipe_out', radius: 0.5, region: 'den', after: [M07.cage] },
    { id: M07.home, type: 'scripted', text: 'Bring Kobu home to the nest', hint: 'Go through the drawer slot', tip: 'Through the drawer slot with Kobu behind you. Then I get some quiet.', marker: 'spawn_nest', region: 'den', after: [M07.drain] },
    // P4-074: the homecoming scene at the nest (Miso and Ginko wait there, `cast`; Miso hugs Kobu).
    { id: M07.end, type: 'cutscene', text: 'Watch Obaa Miso welcome Kobu home', cutscene: HOME_CUTSCENE, region: 'den', after: [M07.home] },
  ],
  checkpoints: [
    // `face` (P2-133): a restart looks at the next goal. cp_freed stands east of the trap (the cage is over the drain then).
    { id: 'cp_kitchen', region: 'ramen_kitchen', anchor: 'floor_drain', done: [M07.pipe], face: 'kobu_trap' },
    { id: 'cp_freed', region: 'ramen_kitchen', anchor: 'm07_freed', done: [M07.free], face: 'floor_drain' },
    { id: 'cp_den', region: 'den', anchor: 'a_pipe_out', done: [M07.drain], face: 'shop_stall' },
  ],
  // Three wedges: on top of Miso's pantry (the first leg of the den's pantry shelf run, P2-066: a jump and a ledge grab),
  // behind the kitchen's mop bucket in the south west corner, and by the west wall behind Haru's nest.
  // P2-172: the places the script judges itself (the trigger audit, harness/bin/triggers.mjs).
  spots: [
    { objective: M07.find, region: 'ramen_kitchen', at: 'kobu_trap', radius: FIND_RADIUS, note: 'round the glue trap (kobu_trap), on the floor' },
    { objective: M07.free, region: 'ramen_kitchen', radius: PAPER.reach, prompt: 'Free Kobu', note: 'the chew on the trap paper' },
    { objective: M07.cage, region: 'ramen_kitchen', radius: STRING.reach, prompt: 'Chew through the string', note: 'the chew on the cage string' },
    { objective: M07.home, region: 'den', at: 'spawn_nest', radius: HOME_HARU, note: 'at spawn_nest, Kobu within 0.7 m too' },
  ],
  // P4-074: Ginko's brief beside the kitchen pipe; Obaa Miso and Ginko wait at Haru's nest for the walk home and the scene.
  cast: [
    { who: 'ginko', region: 'den', at: 'cast_pipe', face: 'a_pipe_foot', during: [M07.pipe] },
    { who: 'miso', region: 'den', at: 'cast_nest_a', face: 'spawn_nest', during: [M07.home, M07.end] },
    { who: 'ginko', region: 'den', at: 'cast_nest_b', face: 'spawn_nest', during: [M07.home, M07.end] },
  ],
  cheese: [
    { id: 'cheese_pantry', region: 'den', at: [0.28, 0.53, -1.9] },
    { id: 'cheese_mop', region: 'ramen_kitchen', at: [-2.36, 0, 1.86] },
    { id: 'cheese_nest', region: 'den', at: [-2.8, 0, 1.12] },
  ],
  lines: M07_LINE_OBJECTIVES,
  instructions: M07_INSTRUCTIONS,
  staleLines: M07_STALE_LINES,
  optional: { id: NEVER_SPOTTED, text: 'Kobu is never spotted', kind: 'custom', lostKey: SPOTTED_KEY },
  reward: 25,
  travelGate: (link, now) => {
    // Up the den's pipe for beat 1 only.
    if (link.via === 'kitchen_pipe') return !now.done.includes(M07.pipe);
    // Down the drain only with the cage disarmed and Kobu free and close behind.
    if (link.via === 'floor_drain') {
      if (!now.done.includes(M07.cage)) return false;
      const k = now.escort;
      return !k || (!k.stuck && k.gap <= DRAIN_GAP);
    }
    return true;
  },
  // P2-134: the script spawns the night cook: his bark portrait is preloaded with the dialogue portraits.
  barkers: [COOK_SPAWN.archetype],
  onEvent: (e, api) => {
    if (e.type === NEVER_SPOTTED) api.markOptional(NEVER_SPOTTED);
  },
  script: createM07Script,
};
