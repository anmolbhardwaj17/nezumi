import { CHEESE, DRAINS_ID, EEL_AT, EEL_RADIUS, FERRY_NORTH, M31, MESSAGE_RADIUS, NEVER_SEEN } from '../m31/data';
import { createM31Script, m31DrainsWarm, M31_LINE_OBJECTIVES } from '../m31/script';
import type { MissionDef } from '../runtime/def';

/**
 * M31 "Into the Drowned Quarter" (chapter 4, night, clear, present; play as Haru; the storm drains only). The first
 * Chapter 4 job (its first start shows the Chapter 4 card, `startCardDue`): into Dobu-kai water for the MESSAGE they took out of
 * the capsule (M23 found the capsule empty; the paper is the objective, not the capsule). Ginko is the handler (away) on every
 * line; no other speaker is in person (the sentries' barks play only with one near). The five beats of missions.json and
 * the objectives that carry them:
 *  1 Swim with and against currents; ride floating      m31_gate (reach reach_quay: round the ring ledge, the squeeze
 *    trash platforms                                    under the junk wall's east end (junk_gate), up the tunnel to the
 *                                                       south quay at the canal; the opening, optional_goal),
 *                                                       m31_canal (scripted: feet on the north quay. Route A rides the
 *                                                       ferry (a crate lid) up the canal from the south quay: raft_board;
 *                                                       the head of the canal runs 0.8 m/s, so a swimmer against it is
 *                                                       carried back: current_enter, current_against; the foam block by
 *                                                       the camp sinks under him: raft_sink. Route B climbs the west shelf
 *                                                       (shelf_foot) past the towers and walks its pipe (pipe_walk), then
 *                                                       drops onto the quay. Checkpoint cp_raft after it)
 *  2 Sneak past sentry towers lit by lighter lamps      m31_camp (reach stash: west along the north quay behind tower_b
 *                                                       and the patrol pair's north corners to the stash alcove; the towers'
 *                                                       lines (beat 2) here or on the bank; lamp_gap when a lamp near Haru
 *                                                       sputters out (cross in the flicker gaps), lamp_turn, detected and
 *                                                       sentry_whistle when the camp sees him)
 *  3 Find the MESSAGE in a sentry's stash               m31_message (scripted: Take the message off the stash tin; the
 *    (missions.json: "the stolen capsule"; P5-001:      stash lines (beat 3) on the way in; got_message, stash_open. The
 *    the paper, not the capsule)                        HUD and the results say the message)
 *  4 Pick up an eel scrap (new recipe)                  m31_eel (scripted: Take the eel scrap off the crate lid; got_eel,
 *                                                       eel_taken when a sentry is looking. Checkpoint cp_stash after it)
 *  5 Get back to the grate                              m31_home (reach entrance_grate: into the canal's head and down
 *                                                       the current to the south quay (with it: fast), the squeeze back
 *                                                       under the junk wall, the ring ledge), m31_end (talk, auto: Ginko's
 *                                                       end lines on the radio, with her bonus line when never seen)
 * Start: storm_drains.entrance_grate. End: storm_drains.entrance_grate. Time night, weather clear, era present, play as Haru
 * (missions.json: "regions": ["storm_drains"]). Routes A ("swim and raft") and B ("ledges and pipes") of the storm drains'
 * part 1 (P5-007, reachLayout.ts); C ("tower bypass") also reaches the stash.
 *
 * Optional "Never detected." (never_detected: no camp rat alert and no whistle all run; the results screen evaluates it).
 * Reward (missions.json, applied by the runtime): 50 cheese, the eel_skewer recipe, the eel scrap in the pantry.
 * Links: none taken (the grate's way up to the alley stays shut until the end).
 */
export const M31_MISSION: MissionDef = {
  id: 'M31',
  title: 'Into the Drowned Quarter',
  regions: [DRAINS_ID],
  start: { region: DRAINS_ID, anchor: 'entrance_grate' },
  variant: { time: 'night', weather: 'clear', era: 'present' },
  playAs: 'haru',
  // P4-050: the camp's sentries and patrol pair are spawned by the script at each load: meshed with the drains' load.
  // P4-078: the message and the eel the script lays are drawn in the load's warm up.
  runtimeActors: { [DRAINS_ID]: { rivals: [{ kind: 'sentry' }, { kind: 'grunt' }], warm: m31DrainsWarm } },
  objectives: [
    { id: M31.gate, type: 'reach', text: 'Squeeze under the junk wall', hint: 'Go round the ledge to its east end at the junk. Push into the gap, then up the tunnel', tip: 'The gap is small and so are you. Go in low, and do not fight the junk.', anchor: 'reach_quay', radius: 0.5, region: DRAINS_ID },
    { id: M31.canal, type: 'scripted', text: 'Ride a raft up the canal', hint: 'Hop onto the crate lid at the south quay, or climb the west shelf past the towers', tip: 'Rafts drift on their own. Hop on, stay still, and let the canal do the work.', marker: FERRY_NORTH, region: DRAINS_ID, after: [M31.gate] },
    { id: M31.camp, type: 'reach', text: 'Sneak past the camp to the stash', hint: 'Stay out of the lamp light. Cross when the flame dips', tip: 'The lamp flame dips and the dark gets thicker. Cross in the dip, not before.', anchor: 'stash', radius: 0.35, region: DRAINS_ID, after: [M31.canal] },
    { id: M31.message, type: 'scripted', text: 'Take the message off the tin', hint: 'Stand at the tin and press {interact}', tip: 'Press interact at the red tin, then leave. Reading it is for later.', region: DRAINS_ID, after: [M31.camp] },
    { id: M31.eel, type: 'scripted', text: 'Take the eel scrap off the crate', hint: 'Stand at the crate beside the tin and press {interact}', tip: 'Grab it and go. Sentries notice a rat who lingers at a crate.', region: DRAINS_ID, after: [M31.message] },
    { id: M31.home, type: 'reach', text: 'Swim back down the canal', hint: 'Jump in at the canal head and ride the current south. Then crawl under the junk wall', tip: 'Let the current do the work. The grate is south, so keep swimming.', anchor: 'entrance_grate', radius: 0.35, region: DRAINS_ID, after: [M31.eel] },
    // P7-180: the outro (M31_outro.json) plays the end talk with faces in frame, then the fade to the results.
    { id: M31.end, type: 'cutscene', text: 'Listen to Ginko', cutscene: 'M31_outro', region: DRAINS_ID, after: [M31.home] },
  ],
  checkpoints: [
    // `face` (P2-133): a restart looks at the next goal. After the first raft crossing: on the north quay at the ferry's end.
    { id: 'cp_raft', region: DRAINS_ID, anchor: FERRY_NORTH, done: [M31.gate, M31.canal], face: 'stash', label: 'on the north quay, past the canal' },
    // After the stash: at the canal's head, the swim home right in front.
    { id: 'cp_stash', region: DRAINS_ID, anchor: 'current_channel', done: [M31.gate, M31.canal, M31.camp, M31.message, M31.eel], face: 'reach_quay', label: 'at the canal head, message and eel taken' },
  ],
  // P2-172: the places the script judges itself (the trigger audit, harness/bin/triggers.mjs).
  spots: [
    { objective: M31.canal, region: DRAINS_ID, at: FERRY_NORTH, radius: null, note: 'a line, not a zone: done once the feet stand on the north quay (north of the canal head, z under -14.02, on the floor), off the ferry or down off the west shelf\'s end' },
    { objective: M31.message, region: DRAINS_ID, at: 'm31_capsule', radius: MESSAGE_RADIUS, prompt: 'Take the message', note: 'the folded message on the red stash tin in the alcove (a Take prompt, empty mouth)' },
    { objective: M31.eel, region: DRAINS_ID, at: 'm31_eel', radius: EEL_RADIUS, prompt: 'Take the eel scrap', note: `the eel scrap on the crate lid beside the tin (${EEL_AT.map((n) => n.toFixed(2)).join(', ')}; a Take prompt, empty mouth)` },
  ],
  cheese: [
    { id: 'cheese_tunnel', region: DRAINS_ID, at: [...CHEESE.tunnel] },
    { id: 'cheese_ledge', region: DRAINS_ID, at: [...CHEESE.ledge] },
    { id: 'cheese_pier', region: DRAINS_ID, at: [...CHEESE.pier] },
  ],
  lines: M31_LINE_OBJECTIVES,
  optional: { id: NEVER_SEEN.id, text: 'Never detected', kind: 'never_detected' },
  reward: 50,
  // No region link is taken: the grate's way up to the alley stays shut.
  travelGate: () => false,
  script: createM31Script,
};
