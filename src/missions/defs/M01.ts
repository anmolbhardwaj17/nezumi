import { createM01Script, M01, M01_INSTRUCTIONS, M01_LINE_OBJECTIVES } from '../m01/script';
import type { MissionDef } from '../runtime/def';
import { NESTS, SHRINE } from '../../world/regions/den/layout';

/**
 * M01 "Rain on Tin" (chapter 1 tutorial, den at night in the rain). Five beats, each teaches a verb (P2-066: retuned to
 * the new movement):
 *  1 move and camera (walk to the ladder), 2 climb or double jump (the chopstick ladder, or a double jump and a grab of the
 *  70 cm dais edge), 3 the landing roll and squeeze (the long drop off the dais, the matchbox drawer), 4 balance and sprint
 *  (the wet pipe, a balance line over the 2.2 m drain, before the drip floods it), 5 rear up, sneak and the noise ring
 *  (spot the pups over the nest rims, then the quiet way past them: sneak, the soft cloth runner, or Denki's LED string).
 * The director in `m01/script.ts` plays Ginko's lines, runs the flood and reacts to the pups; a woken pup counts as a
 * detection, so "do not wake any pups" is the standard never_detected optional.
 */
export const M01_MISSION: MissionDef = {
  id: 'M01',
  title: 'Rain on Tin',
  regions: ['den'],
  start: { region: 'den', anchor: 'spawn_nest' },
  variant: { time: 'night', weather: 'rain', era: 'present' },
  objectives: [
    { id: M01.move, type: 'reach', text: 'Look around, then walk to the chopstick ladder', hint: '{look} Look around  ·  {move} Walk', tip: 'Look around first, Haru. It is free and it saves you later.', anchor: 'a_ladder', radius: 0.35, region: 'den' },
    { id: M01.climb, type: 'reach', text: 'Climb to the shrine: up the chopsticks, or jump, jump again in the air and grab the edge', hint: 'Walk into them, or {jump} twice', tip: 'Chopsticks are a ladder. Walk into them. Or jump twice, if you want to show off.', anchor: 'shrine', radius: 0.3, region: 'den', after: [M01.move] },
    // P4-059: done by the crawl itself (the script hears the squeeze out of the slot's east mouth), not by a place.
    { id: M01.squeeze, type: 'scripted', text: 'Drop off the dais (keep moving to roll), then squeeze through the matchbox drawer', hint: '{move} Push into the slot', tip: 'The drawer is a gap in the box. Walk straight at the slot and keep moving.', marker: 'a_chest_east', region: 'den', after: [M01.climb] },
    { id: M01.pipe, type: 'reach', text: 'Walk onto the wet pipe and balance across, sprint if you dare, before the drip floods it', hint: 'Push the stick along the pipe  ·  {sprint} Sprint', tip: 'Steady feet on the wet pipe. If the drip is close, sprint, but not before.', anchor: 'a_bridge_east', radius: 0.35, region: 'den', after: [M01.squeeze] },
    { id: M01.pups, type: 'reach', text: 'Rear up to spot the pups, then sneak past them to Ginko at the hatch (cloth is quiet)', hint: '{rear} Rear up  ·  {hold} {sneak} to sneak', tip: 'Pups are light sleepers. Cloth is quiet, tile is loud. Pick cloth.', anchor: 'hatch', radius: 0.35, region: 'den', after: [M01.pipe] },
    // P7-190: the outro (M01_outro.json) plays the end talk with faces in frame, then the fade to the results.
    { id: M01.end, type: 'cutscene', text: 'Listen to Ginko', cutscene: 'M01_outro', region: 'den', after: [M01.pups] },
  ],
  checkpoints: [
    // `face` (P2-133): a respawn looks at the next goal (the drawer's far side, the pipe's far end, the hatch), never a wall.
    // cp_drawer puts the rat at the pipe's west foot: right at the drawer's east mouth the chest and the south wall leave the
    // camera no low spot from which the pipe is in view (it lifted to a top down view of the floor).
    { id: 'cp_shrine', region: 'den', anchor: 'shrine', done: [M01.climb], face: 'a_chest_east' },
    { id: 'cp_drawer', region: 'den', anchor: 'a_bridge_west', done: [M01.squeeze], face: 'a_bridge_east' },
    { id: 'cp_pipe', region: 'den', anchor: 'a_bridge_east', done: [M01.pipe], face: 'hatch' },
  ],
  // P2-172: the places the script judges itself (the trigger audit, harness/bin/triggers.mjs).
  spots: [{ objective: M01.squeeze, region: 'den', at: 'a_chest_east', radius: null, note: "judged by the crawl: the rat squeezes through the drawer slot (matchbox_drawer) out of its east mouth" }],
  // Three wedges: on the shrine dais behind the candle, in front of Miso's stall, and between two sleeping pups.
  // P4-074: Ginko waits by the hatch for the last beats (her "Finally. You are slow, but you are quiet." is said in person);
  // her guiding lines before are the handler's (offscreen in M01.json).
  cast: [{ who: 'ginko', region: 'den', at: 'cast_hatch', face: 'a_pups', during: [M01.pups, M01.end] }],
  cheese: [
    { id: 'cheese_shrine', region: 'den', at: [-2.3, SHRINE.h, -1.58] },
    { id: 'cheese_stall', region: 'den', at: [-0.3, 0, 1.4] },
    { id: 'cheese_pups', region: 'den', at: [NESTS.pups[0].x - 0.1, 0, 0.65] },
  ],
  lines: M01_LINE_OBJECTIVES,
  instructions: M01_INSTRUCTIONS,
  optional: { id: 'quiet', text: 'Do not wake any pups', kind: 'never_detected' },
  reward: 10,
  script: createM01Script,
};
