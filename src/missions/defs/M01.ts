import { createM01Script, FINALE_ID, M01, M01_INSTRUCTIONS, M01_LINE_OBJECTIVES } from '../m01/script';
import type { MissionDef } from '../runtime/def';

/**
 * M01 "Rain on Tin" (chapter 1 tutorial, den at night in the rain). Five beats, each teaches a verb:
 *  1 move and camera (walk to the ladder), 2 climb (chopstick ladder to the shrine), 3 squeeze (matchbox drawer),
 *  4 sprint and stamina (the wet pipe before the drip floods it), 5 sneak and the noise ring (past the sleeping pups).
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
    { id: M01.move, type: 'reach', text: 'Look around, then walk to the chopstick ladder', hint: '{look} Look around  ·  {move} Walk', anchor: 'a_ladder', region: 'den' },
    { id: M01.climb, type: 'reach', text: 'Climb the chopsticks up to the shrine (walk into them, or jump and hold on)', hint: 'Walk into them, or {jump} jump on', anchor: 'shrine', radius: 0.3, region: 'den', after: [M01.move] },
    { id: M01.squeeze, type: 'reach', text: 'Squeeze through the matchbox drawer (push into the slot)', hint: '{move} Push into the slot', anchor: 'a_chest_east', region: 'den', after: [M01.climb] },
    { id: M01.pipe, type: 'reach', text: 'Hop on the wet pipe and sprint across before the drip floods it', hint: 'Hold {sprint} to sprint', anchor: 'a_bridge_east', region: 'den', after: [M01.squeeze] },
    { id: M01.pups, type: 'reach', text: 'Sneak past the sleeping pups to Ginko at the hatch (hold sneak)', hint: 'Hold {sneak} to sneak', anchor: 'hatch', region: 'den', after: [M01.pipe] },
    { id: M01.end, type: 'talk', text: 'Listen to Ginko', dialogue: FINALE_ID, auto: true, region: 'den', after: [M01.pups] },
  ],
  checkpoints: [
    // `face` (P2-133): a respawn looks at the next goal (the drawer's far side, the pipe's far end, the hatch), never a wall.
    // cp_drawer puts the rat at the pipe's west foot: right at the drawer's east mouth the chest and the south wall leave the
    // camera no low spot from which the pipe is in view (it lifted to a top down view of the floor).
    { id: 'cp_shrine', region: 'den', anchor: 'shrine', done: [M01.climb], face: 'a_chest_east' },
    { id: 'cp_drawer', region: 'den', anchor: 'a_bridge_west', done: [M01.squeeze], face: 'a_bridge_east' },
    { id: 'cp_pipe', region: 'den', anchor: 'a_bridge_east', done: [M01.pipe], face: 'hatch' },
  ],
  // Three wedges: on the shrine dais behind the candle, in front of Miso's stall, and between two sleeping pups.
  cheese: [
    { id: 'cheese_shrine', region: 'den', at: [-2.3, 0.4, -1.58] },
    { id: 'cheese_stall', region: 'den', at: [-0.3, 0, 1.4] },
    { id: 'cheese_pups', region: 'den', at: [2.2, 0, 0.65] },
  ],
  lines: M01_LINE_OBJECTIVES,
  instructions: M01_INSTRUCTIONS,
  optional: { id: 'quiet', text: 'Do not wake any pups', kind: 'never_detected' },
  reward: 10,
  script: createM01Script,
};
