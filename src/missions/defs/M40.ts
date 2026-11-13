import { CHEESE, DRAINS_ID, FINALE_CUTSCENE, GONZO_ID, GONZO_WAIT, M40, PARRY } from '../m40/data';
import { createM40Script, M40_INSTRUCTIONS, M40_LINE_OBJECTIVES } from '../m40/script';
import type { MissionDef } from '../runtime/def';

/**
 * M40 "King of the Gutter" (chapter 4, night, storm, present; play as Haru; the storm drains). The Chapter 4 finale and
 * Gonzo's boss fight (types boss) in his flooded arena (storm_drains part 3). missions.json: "regions": ["storm_drains"],
 * "start": "storm_drains.arena", "end": "storm_drains.arena", "time": "night", "weather": "storm", "era": "present",
 * "play_as": "haru". The beats of missions.json and the objectives that carry them:
 *  moved_in (M39) The Dobu-kai muster is told in the     the den briefing card (CH4.json briefings M40: "Every grunt
 *    briefing; Gonzo's bridge line (M40_050) changes.     mustered at the bridge last night") and the start's handler
 *                                                         brief (M40_open: M40_010 the muster, M40_015 the contract, Denki's
 *                                                         mended shield M40_020); Gonzo's entrance taunt M40_050 and M40_060
 *                                                         (gonzo_enters) is about the muster and the courier contract
 *  (walk in)                                              m40_enter (reach arena_face on the low ring: round the walkway
 *                                                         and down the north east ramp, the arena's route A; Gonzo waits
 *                                                         there, his fight off)
 *  1 Phase 1: dodge his charges, bait him into the walls  m40_phase1 (scripted: the boss fight starts, BossHost.startFight
 *    to stun him, bite.                                   phase 1 through the region's staging; his entrance taunt, then
 *                                                         the charges, the slam and the wall stuns; done on boss:phase 2.
 *                                                         Checkpoint cp_phase1 at its start)
 *  2 Phase 2: he summons grunts and throws junk; open     m40_phase2 (scripted: the roar calls two grunts to the ramp tops,
 *    valve A to flood the low ring.                       the junk; the marker on valve A until it is open (route A or B
 *                                                         round the walkway), valve A's flood sends the grunts off; done on
 *                                                         boss:phase 3. Checkpoint cp_phase2 at its start)
 *  3 Phase 3: the arena floods; parry with the shield     m40_phase3 (scripted: the flood; block his bite (the shield forced
 *    and open valve B so the current slams him.           into the gadget slot), the marker on valve B until it is open
 *                                                         (route A or C), then on the current's lane; a parry there and the
 *                                                         current slams him: boss:end; done once the slam settled and Haru
 *                                                         stands still. Checkpoint cp_phase3 at its start)
 *  4 Cutscene: Gonzo laughs and reveals the cat wants     m40_end (the Chapter 4 finale cutscene CH4_end, raised straight
 *    Tetsu.                                               after phase 3 with no step between; its shots raise
 *                                                         cutscene_gonzo_down, cutscene_gonzo_reveal, cutscene_quiet; its
 *                                                         staging is the finale task's)
 * A knock out in the fight is the brain's retry at the phase start (Gonzo, his health, the arena and the grunts put back,
 * Haru on full pips: retry_phase<n>), never a mission fail. Cast: Haru and Gonzo in person (Gonzo is the boss host's actor,
 * `actors` kind gonzo: the speaker check finds him by `boss_gonzo`), the grunts only bark; Ginko is a handler voice and Denki
 * a radio voice all mission (offscreen). Optional "Parry 5 times." (custom: 5 perfect blocks, `player:shield` perfect, counted
 * over restarts; marked at the 5th, before the finale; the results screen evaluates it). Reward (missions.json, applied by the
 * runtime): 80 cheese and foil_tooth. The music: the boss loops of the brain's phases (raised again on the run's start).
 */
export const M40_MISSION: MissionDef = {
  id: 'M40',
  title: 'King of the Gutter',
  regions: [DRAINS_ID],
  start: { region: DRAINS_ID, anchor: 'arena' },
  variant: { time: 'night', weather: 'storm', era: 'present' },
  playAs: 'haru',
  // Gonzo waits on the low ring (his fight off until Haru faces him); the script starts his brain.
  actors: [{ kind: 'gonzo', id: GONZO_ID, at: { pos: [...GONZO_WAIT.pos], yaw: GONZO_WAIT.yaw } }],
  // P4-050: phase 2's grunts are spawned by the brain at run time: meshed with the storm drains' load.
  runtimeActors: { [DRAINS_ID]: { rivals: [{ kind: 'grunt' }] } },
  objectives: [
    { id: M40.enter, type: 'reach', text: 'Go down a ramp to face Gonzo', hint: 'Walk round the walkway to the north east ramp, then down it', tip: 'Take the north east ramp slowly. He will see you, so let him.', anchor: 'arena_face', radius: 0.6, region: DRAINS_ID },
    { id: M40.phase1, type: 'scripted', text: 'Fight Gonzo', hint: 'Press {dodge} to roll off his red line into a wall. Bite with {attack} when he is stunned', tip: 'He charges down a red line. Step out of it and let the wall do the hitting.', region: DRAINS_ID, after: [M40.enter] },
    { id: M40.phase2, type: 'scripted', markerIcon: 'icon_valve_wheel', text: 'Turn valve A, flood the low ring', hint: 'Hold {interact} at valve A. Roll out of the junk’s shadow with {dodge}', tip: 'The valve takes time. Hold it while the grunts are far, then roll, then hold again.', marker: 'valve_a', region: DRAINS_ID, after: [M40.phase1] },
    { id: M40.phase3, type: 'scripted', markerIcon: 'icon_valve_wheel', text: 'Turn valve B and block his bite', hint: 'Hold {block} as his bite flashes red. Hold {interact} at valve B while he reels', tip: 'Block when his bite flashes red. He leaves a gap after, so take the valve then.', marker: 'valve_b', region: DRAINS_ID, after: [M40.phase2] },
    { id: M40.end, type: 'cutscene', text: 'Watch Gonzo fall', cutscene: FINALE_CUTSCENE, region: DRAINS_ID, after: [M40.phase3] },
  ],
  checkpoints: [
    // `face` (P2-133): a restart looks at Gonzo. Each phase start is a checkpoint; the fight starts there at that phase.
    { id: 'cp_phase1', region: DRAINS_ID, anchor: 'arena_face', done: [M40.enter], face: 'arena_low', label: 'facing Gonzo' },
    { id: 'cp_phase2', region: DRAINS_ID, anchor: 'arena_face', done: [M40.enter, M40.phase1], face: 'arena_low', label: 'as the grunts come' },
    { id: 'cp_phase3', region: DRAINS_ID, anchor: 'arena', done: [M40.enter, M40.phase1, M40.phase2], face: 'valve_b', label: 'in the flood' },
  ],
  // P2-172: the places the script judges itself (the trigger audit, harness/bin/triggers.mjs).
  spots: [
    { objective: M40.phase1, region: DRAINS_ID, at: 'arena_face', radius: null, note: "judged by the fight: done when Gonzo's first bar is empty and his brain starts phase 2 (boss:phase 2, not a retry)" },
    { objective: M40.phase2, region: DRAINS_ID, at: 'valve_a', radius: null, note: "judged by the fight: done when his second bar is empty and phase 3 starts (boss:phase 3); valve A (hold interact 3 s at its wheel) is the marker until it is open" },
    { objective: M40.phase3, region: DRAINS_ID, at: 'valve_b', radius: null, note: 'judged by the fight: done when the current slams him (boss:end) and the slam has settled with Haru standing still; valve B is the marker until it is open, then the current\'s lane' },
  ],
  cheese: [
    { id: 'cheese_gap', region: DRAINS_ID, at: [...CHEESE.gap] },
    { id: 'cheese_walk_west', region: DRAINS_ID, at: [...CHEESE.walkWest] },
    { id: 'cheese_north', region: DRAINS_ID, at: [...CHEESE.north] },
  ],
  lines: M40_LINE_OBJECTIVES,
  instructions: M40_INSTRUCTIONS,
  optional: { id: PARRY.id, text: PARRY.text, kind: 'custom' },
  reward: 80,
  // The bottle-cap shield is forced into the gadget slot (phase 3's parry, the junk).
  gadget: 'bottlecap_shield',
  // No region link is taken: the tunnel back to the fortress stays shut until the fight is over.
  travelGate: () => false,
  onEvent: (e, api) => {
    if (e.type === PARRY.id) api.markOptional(PARRY.id);
  },
  script: createM40Script,
};
