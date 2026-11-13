import { CHEESE, FINALE_CUTSCENE, FINALE_LINES, M49, NEVER_PINNED, KEEP, OPEN_CUTSCENE, OPEN_LINES, ROOF_ID, SHIRO_ID, SHIRO_WAIT, TETSU_AHEAD, TETSU_CORNER, TETSU_OFF, TETSU_ON, TETSU_SIDE } from '../m49/data';
import { createM49Script, M49_INSTRUCTIONS, M49_LINE_OBJECTIVES } from '../m49/script';
import type { MissionDef } from '../runtime/def';

/**
 * M49 "White Cat, Red Neon" (chapter 5, night, storm, present; play as Haru; the Kurosawa rooftop). The final fight against Shiro
 * (types boss) under the huge neon sign. missions.json: "regions": ["kurosawa_hq"], "start": "kurosawa_hq.roof_door", "end":
 * "kurosawa_hq.roof_edge", "time": "night", "weather": "storm", "era": "present", "play_as": "haru". The beats of missions.json and
 * the objectives that carry them:
 *  moved_in (M48) Opening cutscene: Tetsu climbs to       m49_climb (the cutscene OPEN_CUTSCENE `M49_climb`, raised first; until
 *    the Kurosawa roof alone and Haru follows.            P6-037 writes its file the node plays the dialogue M49_climb, M49_010 to
 *                                                         M49_040, as a beat with Tetsu cast at his corner; the fight is not on)
 *  1 Phase 1: draw Shiro away from Tetsu; read his       m49_phase1 (scripted: the boss fight starts, BossHost.startShiroFight
 *    pounce tells; use the water tank and antenna.       phase 1 through the region's staging; Shiro's taunt M49_050 to M49_090,
 *                                                         a squeak draws him, the tank's legs and the mast stun him; done on
 *                                                         boss:phase 2. Checkpoint cp_phase1 at its start)
 *  2 Phase 2: typhoon gusts; gnaw the bolts of the       m49_phase2 (scripted: the gusts, the ladder or the guy wire to the
 *    giant neon letter 黒 so it falls between Shiro      catwalk, route A or B, the three bolts; the letter falls between them;
 *    and Tetsu.                                           done on boss:phase 3. Checkpoint cp_phase2 at its start)
 *  3 Phase 3: Shiro slips off the edge; catch his tail   m49_phase3 (scripted: the slip, the 3 s window, the Thread-Line forced
 *    with the thread-line and hold on (stamina).         into the gadget slot by the tail hold, the needle in the band, Tetsu
 *                                                         takes the line; boss:end once he is up; done once the pull up settled and
 *                                                         Haru stands still. Checkpoint cp_phase3 at its start)
 *  4 Cutscene: Tetsu: 'I chose wrong once. Not          m49_end (the rescue cutscene FINALE_CUTSCENE `M49_rescue`, raised straight
 *    again.' Shiro walks into the rain and leaves his   after phase 3 with no step between; until P6-037 writes its file the node
 *    silent bell.                                         plays the dialogue M49_end, M49_410, with Tetsu cast beside the hold)
 * A knock out in the fight is the brain's retry at the phase start (Shiro, his will, the roof and Haru put back: retry_phase<n>),
 * never a mission fail. Cast: Haru, Shiro and Tetsu in person (Shiro is the boss host's actor, `actors` kind shiro_boss: the speaker
 * check finds him by `boss_shiro`; Tetsu is cast at his corner for the opening and phases 1 and 2, beside the hold from phase 3 and
 * off the stage on `tetsu_on_line`, when the tail hold's own Tetsu runs in, back on `tetsu_off_line`); Ginko is a handler voice and
 * Denki a radio voice all mission (offscreen). Optional "Never get pinned." (custom: `shiro_pin` keeps m49_pinned, lost on the HUD;
 * marked at the fight's end, before the rescue; the results screen evaluates it). Reward (missions.json, applied by the runtime): 100
 * cheese and silent_bell. The music: mus_boss_shiro (the brain raises it with each phase; the tail hold's rescue layer on phase 3).
 */
export const M49_MISSION: MissionDef = {
  id: 'M49',
  title: 'White Cat, Red Neon',
  regions: [ROOF_ID],
  start: { region: ROOF_ID, anchor: 'roof_door' },
  variant: { time: 'night', weather: 'storm', era: 'present' },
  playAs: 'haru',
  // P7-186: the storm's own portraits in the subtitle box: Shiro soaked on the roof, Tetsu resolved in the rain.
  portraits: { shiro: 'portrait_shiro_wet', tetsu: 'portrait_tetsu_rooftop' },
  // Shiro waits at the brain's phase 1 start (his fight off until the opening is over); the script starts his brain.
  actors: [{ kind: 'shiro_boss', id: SHIRO_ID, at: { pos: [...SHIRO_WAIT.pos], yaw: SHIRO_WAIT.yaw } }],
  // P6-028: his wet coat and body are meshed and compiled with the roof's load, so the spawn costs no frame.
  runtimeActors: { [ROOF_ID]: { cats: ['shiro'] } },
  cast: [
    // The opening: he waits on the open roof ahead of Haru (his line M49_020 is said in person, within 8 m of the door).
    { who: 'tetsu', region: ROOF_ID, at: [...TETSU_AHEAD], face: [...SHIRO_WAIT.pos], during: [M49.climb] },
    { who: 'tetsu', region: ROOF_ID, at: [...TETSU_CORNER], face: [...SHIRO_WAIT.pos], during: [M49.phase1, M49.phase2] },
    { who: 'tetsu', region: ROOF_ID, at: [...TETSU_SIDE], face: 'roof_edge', during: [M49.phase3, M49.end], hideOn: TETSU_ON, showOn: TETSU_OFF },
  ],
  objectives: [
    { id: M49.climb, type: 'cutscene', text: 'Watch Tetsu climb to the roof', cutscene: OPEN_CUTSCENE, dialogue: OPEN_LINES, region: ROOF_ID },
    { id: M49.phase1, type: 'scripted', text: 'Keep Shiro away from Tetsu', hint: 'Press {squeak} to draw him off. Roll with {dodge} when his tail goes flat', region: ROOF_ID, after: [M49.climb] },
    { id: M49.phase2, type: 'scripted', markerIcon: 'icon_neon_bolt', text: 'Gnaw the sign’s three bolts', hint: 'Gnaw the bolts at the sign’s foot with {gnaw}. Stay out of the lane when it falls', marker: 'roof_sign', region: ROOF_ID, after: [M49.phase1] },
    { id: M49.phase3, type: 'scripted', text: 'Save Shiro from the edge', hint: 'Press {gadget} to throw the line at his tail. Steer to keep the needle in the band', marker: 'roof_edge', region: ROOF_ID, after: [M49.phase2] },
    { id: M49.end, type: 'cutscene', text: 'Watch Shiro leave', cutscene: FINALE_CUTSCENE, dialogue: FINALE_LINES, region: ROOF_ID, after: [M49.phase3] },
  ],
  checkpoints: [
    // `face` (P2-133): a restart looks at the next goal. Each phase start is a checkpoint; the fight starts there at that phase.
    { id: 'cp_phase1', region: ROOF_ID, anchor: 'roof_door', done: [M49.climb], face: 'roof_mid', label: 'at the roof door' },
    { id: 'cp_phase2', region: ROOF_ID, anchor: 'phase2_start', done: [M49.climb, M49.phase1], face: 'roof_sign', label: 'as the wind rises' },
    { id: 'cp_phase3', region: ROOF_ID, anchor: 'phase3_start', done: [M49.climb, M49.phase1, M49.phase2], face: 'roof_edge', label: 'at the edge' },
  ],
  // P2-172: the places the script judges itself (the trigger audit, harness/bin/triggers.mjs).
  spots: [
    { objective: M49.phase1, region: ROOF_ID, at: 'roof_tank', radius: null, note: 'judged by the fight: done when Shiro’s first bar is empty (three slams into the tank or the mast) and his brain starts phase 2 (boss:phase 2, not a retry)' },
    { objective: M49.phase2, region: ROOF_ID, at: 'roof_sign', radius: null, note: 'judged by the fight: done when the third bolt is cut and the letter has fallen (boss:phase 3); the sign’s catwalk is the marker' },
    { objective: M49.phase3, region: ROOF_ID, at: 'roof_edge', radius: null, note: 'judged by the fight: done when the tail hold pulls him up (boss:end) and the roof has settled with Haru standing still; the edge is the marker' },
  ],
  cheese: [
    { id: 'cheese_vent', region: ROOF_ID, at: [...CHEESE.vent] },
    { id: 'cheese_skylight', region: ROOF_ID, at: [...CHEESE.skylight] },
    { id: 'cheese_plant', region: ROOF_ID, at: [...CHEESE.plant] },
  ],
  lines: M49_LINE_OBJECTIVES,
  instructions: M49_INSTRUCTIONS,
  optional: { id: NEVER_PINNED.id, text: NEVER_PINNED.text, kind: 'custom', lostKey: KEEP.pinned },
  reward: 100,
  // No region link is taken: the building under the roof is not built (the links fire only in the sealed room).
  travelGate: () => false,
  onEvent: (e, api) => {
    if (e.type === NEVER_PINNED.id) api.markOptional(NEVER_PINNED.id);
  },
  script: createM49Script,
};
