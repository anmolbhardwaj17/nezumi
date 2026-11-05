import { AMBUSH, BAY, CHEESE, KARASU_HELPER, KEEP, M30, MAZE_GATE, NO_PELLET, ROOFTOPS_ID, SIGN_TOP } from '../m30/data';
import { createM30Script, FINALE_CUTSCENE, KARASU_TALK, M30_INSTRUCTIONS, M30_LINE_OBJECTIVES } from '../m30/script';
import type { MissionDef } from '../runtime/def';
import { SIGN_EARLY } from '../runtime/retry';

/**
 * M30 "White on the Rooftops" (chapter 3, night, heavy rain, present; play as Haru; the rooftops). The Chapter 3 finale and
 * the white cat's boss chase (types boss_chase). The five beats of missions.json and the objectives that carry them:
 *  1 Karasu's warning (dialogue)                         m30_karasu (talk, auto at karasu_nest: M30_open and M30_warning
 *                                                        composed, "the white cat and the Dobu-kai share a roof"), m30_cross
 *                                                        (reach m30_d_entry on roof D: over the cable bridge (cable_bridge,
 *                                                        karasu_cheer), roof C and the crossing board; optional_goal)
 *  2 Phase 1: water tanks; survive Shiro's ambushes      m30_tanks (scripted: the white cat appears north of the maze, held
 *                                                        while he speaks (shiro_appears), then hunts with the ambush spots
 *                                                        by the west tanks' stands (MissionDef.ambushSpots, marker the maze's
 *                                                        west gap); done when a pounce misses (shiro_missed: a dodge or a
 *                                                        turn on his wiggle) or Haru gets into the maze; shiro_tell,
 *                                                        shiro_ambush, shiro_pounce_tell, shiro_stalking, detected; then
 *                                                        Karasu stoops at his face: crow_swoop_help, he is blind 7 s)
 *  3 Phase 2: the laundry maze; break line of sight      m30_maze (scripted: under the sheets out of his sight until his search
 *                                                        gives Haru up (his `lose`: shiro_lost); then he crouches there)
 *  4 Phase 3: lure Shiro onto the billboard catwalk and  m30_sign (reach neon_sign: up the catwalk's west leg (a pole), along
 *    gnaw the neon sign's support cable; the sign tilts   the grating, up the sign's feed cable (route D: sign_cable)),
 *    and traps him                                       m30_lure (scripted: on the sign he comes back under the board and runs
 *                                                        onto the catwalk to the sign bay (shiro_on_catwalk, shiro_in_bay);
 *                                                        the stay gnawed with him in the bay brings the sign down on him
 *                                                        (the region's sign_tilt, shiro_trapped; done once the sign settled
 *                                                        and Haru stands still); gnawed too soon the sign
 *                                                        falls on nothing: the fail sign_early, back at cp_sign with the
 *                                                        sign upright)
 *  5 Cutscene: Shiro pins Haru, then lets go             m30_end (the Chapter 3 finale cutscene CH3_end, P4-035: the
 *                                                        trapped cat under the tilted sign, the pin on the catwalk, "Tell
 *                                                        Tetsu I remember the flood.", he walks off, Haru alone; the
 *                                                        shots raise cutscene_pin and cutscene_after; Chapter 3 complete
 *                                                        and the Chapter 4 card after the results; a skip completes it)
 * Start: rooftops.karasu_nest. End: rooftops.neon_sign. Time night, weather heavy rain, era present, play as Haru
 * (missions.json). The boss music (`music:boss` mus_boss_shiro) plays from his appearance to the trap.
 *
 * Optional "Use no pellets." (custom: the script's raw `no_pellet` as the finale starts when no pellet was thrown all run;
 * kept over restarts; Ginko's line for it ends CH3_end). Two pepper pellets are carried (MissionDef.throwable). Reward (missions.json, applied by the runtime): 60
 * cheese; haori_mini; the rank made_rat. Links: none taken (the ladder and the antenna's cable stay shut).
 */
export const M30_MISSION: MissionDef = {
  id: 'M30',
  title: 'White on the Rooftops',
  regions: [ROOFTOPS_ID],
  start: { region: ROOFTOPS_ID, anchor: 'karasu_nest' },
  variant: { time: 'night', weather: 'heavy_rain', era: 'present' },
  playAs: 'haru',
  // P4-050: the white cat appears mid run: meshed and compiled with the rooftops' load.
  runtimeActors: { [ROOFTOPS_ID]: { cats: ['shiro'] } },
  objectives: [
    { id: M30.karasu, type: 'talk', text: 'Listen to Karasu', dialogue: KARASU_TALK, auto: true, region: ROOFTOPS_ID },
    { id: M30.cross, type: 'reach', text: 'Sneak over the bridge to roof D', hint: 'Walk slow on the wire. Wait out the gusts', tip: 'Bridge first. Walk slow on the wire, and do not jump in a gust.', anchor: 'm30_d_entry', radius: 0.7, region: ROOFTOPS_ID, after: [M30.karasu] },
    { id: M30.tanks, type: 'scripted', text: 'Get past the water tanks', hint: 'Press {dodge} when he wiggles: he leaps next', tip: 'He wiggles before he leaps. Dodge sideways on the wiggle, not after.', marker: MAZE_GATE, region: ROOFTOPS_ID, after: [M30.cross] },
    { id: M30.maze, type: 'scripted', text: 'Break his line of sight', hint: 'Slip under the sheets in the laundry maze. Keep moving away until he loses you', tip: 'Sheets block his eyes. Slip under one, change direction, repeat until he gives up.', region: ROOFTOPS_ID, after: [M30.tanks] },
    { id: M30.sign, type: 'reach', text: 'Climb onto the neon sign', hint: 'Climb the leg at the catwalk’s west end, then the sign’s wire', tip: 'Catwalk leg first, sign wire second. Do not look down, he is not worth the dizziness.', anchor: SIGN_TOP, radius: 0.35, region: ROOFTOPS_ID, after: [M30.maze] },
    { id: M30.lure, type: 'scripted', text: 'Wait on the sign, then bite', hint: 'Bite through the sign’s stay: hold {gnaw} at the clamp once he is in the bay', tip: 'Patience. Let him walk under the sign, then hold the bite until the stay gives.', region: ROOFTOPS_ID, after: [M30.sign] },
    // P4-035: the Chapter 3 finale cutscene (the trap, the pin, the message, Haru alone); its chapter cards come after the results.
    { id: M30.end, type: 'cutscene', text: 'Watch the white cat fall', cutscene: FINALE_CUTSCENE, region: ROOFTOPS_ID, after: [M30.lure] },
  ],
  checkpoints: [
    // `face` (P2-133): a restart looks at the next goal.
    { id: 'cp_tanks', region: ROOFTOPS_ID, anchor: 'm30_d_entry', done: [M30.karasu, M30.cross], face: MAZE_GATE },
    { id: 'cp_maze', region: ROOFTOPS_ID, anchor: 'maze_mid', done: [M30.karasu, M30.cross, M30.tanks], face: 'm30_maze_deep' },
    { id: 'cp_sign', region: ROOFTOPS_ID, anchor: 'd_leg_foot', done: [M30.karasu, M30.cross, M30.tanks, M30.maze], face: 'billboard_catwalk' },
  ],
  // P2-172: the places the script judges itself (the trigger audit, harness/bin/triggers.mjs).
  spots: [
    { objective: M30.tanks, region: ROOFTOPS_ID, at: MAZE_GATE, radius: null, note: 'judged by the hunt: done when a pounce of the white cat lands and misses, or the feet are inside the maze (the square of its four tanks\' lines) while he hunts' },
    { objective: M30.maze, region: ROOFTOPS_ID, radius: null, note: 'judged by the hunt: done when the white cat gives Haru up (his lose: unseen 6 s and no short way to him, or his search ends)' },
    { objective: M30.lure, region: ROOFTOPS_ID, at: BAY, radius: null, note: 'judged by the sign: done when the stay is gnawed (the region gnawable neon_stay, Gnaw at the clamp on the sign\'s top) and the sign comes down with the white cat\'s body inside the bay\'s trapped zone' },
  ],
  cheese: [
    { id: 'cheese_mast', region: ROOFTOPS_ID, at: [...CHEESE.mast] },
    { id: 'cheese_maze', region: ROOFTOPS_ID, at: [...CHEESE.maze] },
    { id: 'cheese_catwalk', region: ROOFTOPS_ID, at: [...CHEESE.catwalk] },
  ],
  lines: M30_LINE_OBJECTIVES,
  instructions: M30_INSTRUCTIONS,
  optional: { id: NO_PELLET.id, text: 'Use no pellets', kind: 'custom', lostKey: KEEP.pellet },
  reward: 60,
  // Two pepper pellets carried for the job (P4-007).
  throwable: 'pepper_pellet',
  // P4-009: phase 1's ambush spots by the west tanks' stands (the script starts the hunt, `MissionScriptHost.shiro`).
  ambushSpots: AMBUSH,
  // Karasu roosts on the billboard's top over roof D tonight; his swoop at the white cat ends phase 1.
  actors: [KARASU_HELPER],
  // No region link is taken: the ladder down to the alley and the antenna's cable to the shrine stay shut.
  travelGate: () => false,
  onEvent: (e, api) => {
    if (e.type === NO_PELLET.id) api.markOptional(NO_PELLET.id);
    if (e.type === SIGN_EARLY) api.fail(SIGN_EARLY);
  },
  script: createM30Script,
};
