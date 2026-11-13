import { AMBUSH, ANTENNA, APPEAR_X, CAPSULE_RADIUS, CHASE, CHEESE, KEEP, M23, MOUTH, MOUTH_RADIUS, NO_PELLET, PRIEST, PRIEST_ID, ROOFTOPS_ID, SHRINE_ID } from '../m23/data';
import { createM23Script, M23_INSTRUCTIONS, M23_LINE_OBJECTIVES } from '../m23/script';
import type { MissionDef } from '../runtime/def';

/**
 * M23 "The Offering Table" (chapter 3, night, fog, present; play as Haru; the Inari shrine, then the rooftops). Nothing a
 * player sees names Shiro before M27 (decisions 2026-10-21): the card, the HUD and the subtitles say "White cat" (speaker
 * `white_cat`, Shiro's portrait).
 * The five beats of missions.json and the objectives that carry them:
 *  1 Denki radios in: take this pepper pellet, just in   m23_gate (reach inari_shrine.torii_tunnel_start: up the stone
 *    case                                                steps and along the sando past the priest sweeping the forecourt;
 *                                                        Ginko's opening, Denki's radio check and his pellet (two pepper
 *                                                        pellets lent for the job: MissionDef.throwable), Ginko's bonus;
 *                                                        optional_goal, priest_near, priest_notice)
 *  2 Gravel is the loudest surface in the game: use the  m23_tunnel (scripted: past the torii tunnel's east end on the
 *    stone paths and torii bases                         stepping slabs, the torii bases' sill, the wooden lantern and the
 *                                                        crossbeams, route A; Ginko's gravel lesson; gravel_loud on a loud
 *                                                        step or landing on the gravel)
 *  3 Recover the stolen capsule from the offering table  m23_capsule (scripted: Take the capsule beside the Dobu-kai drop's
 *                                                        packet, off the ema rail onto the cloth; capsule_recovered: it is
 *                                                        empty, decisions 2026-10-21), m23_home (scripted: back west
 *                                                        through the tunnel, the way home)
 *  4 Shiro appears: escape a hunter that predicts your   m23_escape (scripted: out of the tunnel's mouth the white cat is on
 *    route; use the torii tunnel and the pepper pellet   the north fox statue without a sound (shiro_appears, held still
 *                                                        while he speaks); then he hunts (MissionDef.ambushSpots at the shrine's
 *                                                        two ways up: the rain chain's basin and the west lantern pole; the
 *                                                        marker on the eave, so he predicts the chain: shiro_predicts);
 *                                                        out of his reach (up a pole, onto a rope, the eave) is the
 *                                                        escape (shiro_escaped); his lose (a bark) is not. The torii
 *                                                        gaps he cannot follow (torii_tunnel), the pellet (pellet_ready, pellet_hit), his tell
 *                                                        and losing Haru (shiro_pounce, shiro_lost_you), his catch: the
 *                                                        caught flow back at cp_chase with the capsule kept)
 *  5 Climb the roof eaves to the rooftops                m23_eaves (reach roof_eaves: the lantern string and the shimenawa,
 *                                                        or the rain chain), m23_cable (reach rooftops.antenna: up the old
 *                                                        cable off the eave's north end, the link), m23_end (talk, auto:
 *                                                        the composed end talk, Denki's "a gift for nothing" when earned)
 * Start: inari_shrine.steps_bottom. End: rooftops.antenna. Time night, weather fog, era present, play as Haru (missions.json).
 *
 * Optional "Escape without using a pellet." (custom: the script's raw `no_pellet` at the end talk when no pellet was thrown all
 * run; kept over restarts). Reward (missions.json, applied by the runtime): 50 cheese; pepper_pellet (owned, in the pouch)
 * and eye_patch. Links: the eave's cable to the rooftops opens once he is escaped.
 */
export const M23_MISSION: MissionDef = {
  id: 'M23',
  title: 'The Offering Table',
  regions: [SHRINE_ID, ROOFTOPS_ID],
  start: { region: SHRINE_ID, anchor: 'steps_bottom' },
  variant: { time: 'night', weather: 'fog', era: 'present' },
  playAs: 'haru',
  // P4-050: the white cat appears on the fox statue mid run: meshed and compiled with the shrine's load.
  runtimeActors: { [SHRINE_ID]: { cats: ['shiro'] } },
  objectives: [
    { id: M23.gate, type: 'reach', text: 'Follow the stone path to the torii', hint: 'Climb the steps, stay on the stone and keep quiet: the priest is sweeping', tip: 'Stone is quiet, gravel is not. Stay on the path and let the priest sweep.', anchor: MOUTH, radius: MOUTH_RADIUS, region: SHRINE_ID },
    { id: M23.tunnel, type: 'scripted', text: 'Go through the torii tunnel', hint: '{hold} {sneak} on the slabs. Hop torii bases, lantern and crossbeams. Keep off the gravel', tip: 'Sneak on the slabs. Gravel is loud and the priest has good ears.', marker: 'torii_tunnel_end', region: SHRINE_ID, after: [M23.gate] },
    { id: M23.capsule, type: 'scripted', text: 'Take the capsule from the table', hint: 'Walk the ema rack’s rail, then drop onto the table', tip: 'Rail first, then drop. Land soft, grab quick, and skip the ceremony.', marker: 'm23_capsule', region: SHRINE_ID, after: [M23.tunnel] },
    { id: M23.home, type: 'scripted', text: 'Take it home through the tunnel', hint: 'Drop off the table onto the stone path, then go west along the slabs', tip: 'Same way back, only faster. The cat was not in the tunnel before. Yet.', marker: CHASE, region: SHRINE_ID, after: [M23.capsule] },
    { id: M23.escape, type: 'scripted', text: 'Escape the white cat', hint: 'Climb a pole or rope: he cannot follow. {throw} a pepper pellet at his face', tip: 'He is faster on the flat. Pepper his face, then pick a pole and climb.', marker: 'roof_eaves', region: SHRINE_ID, after: [M23.home] },
    { id: M23.eaves, type: 'reach', text: 'Climb up onto the hall’s eave', hint: 'Walk the lantern string and climb the straw rope, or climb the rain chain', tip: 'Lantern string is quick, the rain chain is safe. Take what suits your nerves.', anchor: 'roof_eaves', radius: 0.65, region: SHRINE_ID, after: [M23.escape] },
    { id: M23.cable, type: 'reach', text: 'Climb the cable to the rooftops', hint: 'Go north along the eave, then walk the cable', tip: 'Along the eave, then the cable. Walk it like a rat who has had a long night.', anchor: ANTENNA, radius: 0.6, region: ROOFTOPS_ID, after: [M23.eaves] },
    // P7-180: the outro (M23_outro.json) plays the end talk with faces in frame, then the fade to the results.
    { id: M23.end, type: 'cutscene', text: 'Listen to Ginko and Denki', cutscene: 'M23_outro', region: ROOFTOPS_ID, after: [M23.cable] },
  ],
  checkpoints: [
    // `face` (P2-133): a restart looks at the next goal.
    { id: 'cp_tunnel', region: SHRINE_ID, anchor: MOUTH, done: [M23.gate], face: 'torii_tunnel_end', label: "at the torii tunnel's mouth" },
    // P4-065: on the sando's stone just past the tunnel's east end (the priest sweeps the forecourt 11 m west, the tunnel
    // between), facing the offering table: a catch at the table no longer repeats the 43 torii. The capsule is still there.
    { id: 'cp_table', region: SHRINE_ID, anchor: 'torii_tunnel_end', done: [M23.gate, M23.tunnel], face: 'offering_table', label: 'past the torii tunnel' },
    // The chase: out of the tunnel's mouth with the capsule kept, facing the north fox statue (the cat is there again).
    { id: 'cp_chase', region: SHRINE_ID, anchor: CHASE, done: [M23.gate, M23.tunnel, M23.capsule, M23.home], face: 'm23_perch', label: "at the tunnel's mouth, capsule taken" },
    // Up on the eave: a fall off the cable restarts here.
    { id: 'cp_eaves', region: SHRINE_ID, anchor: 'roof_eaves', done: [M23.gate, M23.tunnel, M23.capsule, M23.home, M23.escape, M23.eaves], face: 'eaves_cable_top', label: "up on the hall's eave" },
  ],
  // P2-172: the places the script judges itself (the trigger audit, harness/bin/triggers.mjs).
  spots: [
    { objective: M23.tunnel, region: SHRINE_ID, at: 'torii_tunnel_end', radius: null, note: 'a line, not a zone: done once the feet pass the tunnel\'s east end (x 15.65) on the floor, the crossbeams or the ema rail' },
    { objective: M23.capsule, region: SHRINE_ID, at: 'm23_capsule', radius: CAPSULE_RADIUS, prompt: 'Take the capsule', note: 'the capsule on the offering table beside the Dobu-kai drop\'s packet (a Take prompt, empty mouth)' },
    { objective: M23.home, region: SHRINE_ID, at: CHASE, radius: null, note: `a line, not a zone: the white cat appears on the north fox statue when the feet come west of x ${APPEAR_X} on the floor (out of the tunnel's mouth); done when he has spoken and moves (his hunt starts)` },
    { objective: M23.escape, region: SHRINE_ID, radius: null, note: 'judged by the hunt: done when Haru is out of the white cat\'s reach (on a pole or a rope 0.6 m up, or up on the eave)' },
  ],
  cheese: [
    { id: 'cheese_fox', region: SHRINE_ID, at: [...CHEESE.fox] },
    { id: 'cheese_sill', region: SHRINE_ID, at: [...CHEESE.sill] },
    { id: 'cheese_cloth', region: SHRINE_ID, at: [...CHEESE.cloth] },
  ],
  lines: M23_LINE_OBJECTIVES,
  instructions: M23_INSTRUCTIONS,
  optional: { id: NO_PELLET.id, text: 'Escape without using a pellet', kind: 'custom', lostKey: KEEP.pellet },
  reward: 50,
  // P4-007: Denki hands Haru his first pepper pellets (two a job) for the run.
  throwable: 'pepper_pellet',
  // P4-009: the white cat's ambush spots; the script puts him on the fox statue and starts the hunt (`MissionScriptHost.shiro`).
  ambushSpots: AMBUSH,
  // The shrine's own priest (the courtyard, facing the tunnel's end) is replaced by the mission's in the forecourt.
  removeActors: [PRIEST_ID],
  actors: [PRIEST],
  barkers: ['priest'],
  travelGate: (link, now) => {
    // Up the eave's old cable only once out of the white cat's reach; the street has no way home tonight.
    if (link.via === 'roof_eaves') return now.done.includes(M23.escape);
    return false;
  },
  onEvent: (e, api) => {
    if (e.type === NO_PELLET.id) api.markOptional(NO_PELLET.id);
  },
  script: createM23Script,
};
