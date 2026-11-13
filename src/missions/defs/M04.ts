import { CAPSULE } from '../m04/capsule';
import { DROP_ID, M04 } from '../m04/data';
import { createM04Script, M04_INSTRUCTIONS, M04_LINE_OBJECTIVES } from '../m04/script';
import type { MissionDef } from '../runtime/def';
import { RAMEN_DOOR_X } from '../../world/regions/shotengai/layout';
import { CAPSULE_SEEN } from '../runtime/retry';

/**
 * M04 "Paper in a Capsule" (chapter 1, night, rain, present; play as Haru; den, the ramen kitchen, the shotengai). The five
 * beats of missions.json and the objectives that carry them:
 *  1 Ginko's briefing: never be seen carrying a capsule;   m04_pipe (start at den.hatch; the brief plays while the rat sneaks
 *    capsules do not fit through tight gaps                  past the pups, crosses the drain and climbs the kitchen pipe: done on
 *                                                            arrival at the kitchen's floor_drain), m04_capsule (pick up the
 *                                                            capsule the ramen master left by the drain grate)
 *  2 Through the kitchen and under the ramen noren into    m04_noren (the empty kitchen to its noren doorway: the link opens only
 *    the arcade                                              with the capsule in the mouth; done on arrival at shotengai.ramen_noren)
 *  3 Move along the vending row; a patrol officer cycles   m04_row (to the tobacconist past the vending row: the bicycle patrol
 *    by every minute; learn loud (wet tile, tin) vs quiet    rides one lap a minute, wet tile is loud and cardboard and cloth quiet,
 *    (cardboard, cloth) surfaces                             shown by the HUD noise ring; the arcade's route A, the lantern
 *                                                            line, crosses above his eye line)
 *  4 Drop the capsule into the tobacco machine's coin      m04_drop (deliver at the coin return `drop_tobacco`)
 *    return
 *  5 Return to the ramen noren by any route                m04_back (reach shotengai.ramen_noren), m04_end (Ginko and Tetsu, talk)
 * Start: den.hatch. End: shotengai.ramen_noren. Time night, weather rain (missions.json).
 *
 * The capsule rule (decisions.md 2026-10-07): an AI reaching alert while Haru carries the capsule fails the mission with
 * reason `capsule_seen` (the script turns the `detected` into the mission event `capsule_seen`); the caught flow puts her back
 * at the last checkpoint with the capsule in her mouth again. Rule two: the capsule is bulky, so every squeeze gap (and every
 * hide spot) refuses her while she carries it (`player:blocked` squeeze bulky, the mission event `capsule_too_big`).
 * Links: the kitchen's drain does not lead back down, the noren opens only with the capsule, and the arcade's noren does not
 * lead back into the kitchen (the mission ends on its arcade side).
 */
export const M04_MISSION: MissionDef = {
  id: 'M04',
  title: 'Paper in a Capsule',
  regions: ['den', 'ramen_kitchen', 'shotengai'],
  start: { region: 'den', anchor: 'hatch' },
  variant: { time: 'night', weather: 'rain', era: 'present' },
  objectives: [
    { id: M04.pipe, type: 'reach', text: 'Sneak past the pups to the kitchen pipe and climb up to the ramen kitchen', hint: '{hold} {sneak} to sneak', tip: 'Pups sleep light. Hold sneak and walk past them.', anchor: 'floor_drain', radius: 0.35, region: 'ramen_kitchen' },
    { id: M04.capsule, type: 'collect', text: 'Pick up the capsule by the drain', hint: 'Press {interact} to pick it up', tip: 'The capsule is by the drain. Walk up and take it, quickly.', item: CAPSULE.itemId, region: 'ramen_kitchen', after: [M04.pipe] },
    { id: M04.noren, type: 'reach', text: 'Carry it out under the noren into the arcade', tip: 'Duck under the noren. A cook is looking at his pot, not at the floor.', anchor: 'ramen_noren', radius: 0.5, region: 'shotengai', after: [M04.capsule] },
    { id: M04.row, type: 'reach', text: 'Get past the vending row to the tobacconist, unseen', tip: 'Tile is loud. Cardboard is your friend. Keep behind the vending row.', anchor: 'drop_tobacco_machine', radius: 0.9, region: 'shotengai', after: [M04.noren] },
    { id: M04.drop, type: 'deliver', text: "Drop the capsule in the tobacco machine's coin return", tip: 'The coin return is the little slot. Drop it in and leave.', at: DROP_ID, item: CAPSULE.id, marker: 'drop_tobacco_machine', region: 'shotengai', after: [M04.row] },
    { id: M04.back, type: 'reach', text: 'Go back to the ramen noren, any route', tip: 'Any route home works. Pick the one with the fewest humans.', anchor: 'ramen_noren', radius: 0.45, region: 'shotengai', after: [M04.drop] },
    // P7-190: the outro (M04_outro.json) plays the end talk with faces in frame, then the fade to the results.
    { id: M04.end, type: 'cutscene', text: 'Listen to Ginko', cutscene: 'M04_outro', region: 'shotengai', after: [M04.back] },
  ],
  checkpoints: [
    // `face` (P2-133): a restart looks at the next goal. The arcade checkpoint gives the capsule back into the mouth.
    { id: 'cp_kitchen', region: 'ramen_kitchen', anchor: 'floor_drain', done: [M04.pipe], face: 'noren_doorway' },
    { id: 'cp_arcade', region: 'shotengai', anchor: 'ramen_noren', done: [M04.noren], face: 'drop_tobacco_machine' },
    // cp_delivered stands a step out from the coin return (the delivered capsule sits in it, P2-170).
    { id: 'cp_delivered', region: 'shotengai', anchor: 'tobacco_front', done: [M04.drop], face: 'ramen_noren' },
  ],
  // Three wedges: along the kitchen's west wall north of the noren doorway, on the ramen awning by the drainpipe (route A's reward) and on
  // the pharmacy's flattened boxes across the arcade.
  // P4-074: Ginko's "Sit. Listen." brief by the hatch; Ginko and Tetsu wait under the ramen noren for the end talk.
  cast: [
    { who: 'ginko', region: 'den', at: 'cast_hatch', face: 'hatch', during: [M04.pipe] },
    { who: 'ginko', region: 'shotengai', at: [RAMEN_DOOR_X - 0.42, 0, -3.5], face: 'ramen_noren', during: [M04.back, M04.end] },
    { who: 'tetsu', region: 'shotengai', at: [RAMEN_DOOR_X + 0.42, 0, -3.5], face: 'ramen_noren', during: [M04.back, M04.end] },
  ],
  cheese: [
    { id: 'cheese_kitchen', region: 'ramen_kitchen', at: [-2.3, 0, -0.75] },
    { id: 'cheese_awning', region: 'shotengai', at: [5.25, 2.2, -3.5] },
    { id: 'cheese_pharmacy', region: 'shotengai', at: [10.25, 0.012, -3.55] },
  ],
  lines: M04_LINE_OBJECTIVES,
  instructions: M04_INSTRUCTIONS,
  optional: { id: 'under_five', text: 'Finish under 5:00', kind: 'under_time', seconds: 300 },
  reward: 25,
  travelGate: (link, now) => {
    // Up the den's pipe only (the kitchen's drain is not a way back down in this mission).
    if (link.via === 'floor_drain') return false;
    // Out under the noren only with the capsule in the mouth: it is the job.
    if (link.via === 'noren_doorway') return now.carrying === CAPSULE.id;
    // The arcade side of the noren is where the mission ends: never back into the kitchen.
    if (link.via === 'ramen_noren') return false;
    return true;
  },
  // The bicycle officer is spawned by the script: his bark portrait is preloaded with the dialogue portraits (P2-134).
  barkers: ['officer'],
  // P2B-003: the bike patrol's headlight (and in M09 Mori's flashlight) in the arcade: its carrier lights are shown.
  carriedLights: ['shotengai'],
  onEvent: (e, api) => {
    if (e.type === 'capsule_seen') api.fail(CAPSULE_SEEN);
  },
  script: createM04Script,
};
