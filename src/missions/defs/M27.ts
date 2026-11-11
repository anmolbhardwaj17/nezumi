import { TAIL_LOST, TAIL_SEEN } from '../runtime/retry';
import { ALLEY_ID, CHEESE, EV, KEEP, leftWindow, M27, NEVER_RED, onFirstUnit, ROOFTOPS_ID } from '../m27/data';
import { createM27Script, M27_INSTRUCTIONS, M27_LINE_OBJECTIVES } from '../m27/script';
import type { MissionDef } from '../runtime/def';

/**
 * M27 "The Inspector's Cat" (chapter 3, dusk, clear, present; play as Haru; the back alley, then the rooftops). The first time
 * the name Shiro is heard (Mori says it at the window); nothing before this mission names him.
 * The four beats of missions.json (and the moved in M19 crowds and M29 firecracker) and the objectives that carry them:
 *  1 Tail meter: stay close enough to keep him in       m27_alley (scripted: Mori, a tailed man, walks west up the alley from
 *    sight, far enough not to be seen                   the street end to the arcade's back door; the tail meter runs (green
 *                                                       4 to 12 m and seen within 3 s; meter_close, meter_far, meter_red), one
 *                                                       look back on the way (mori_stops, mori_looks_back). Done when he goes
 *                                                       in: the hand over (`tail:end` with `handover`), the meter waits)
 *  2 Use the rooftops running parallel to the street    m27_ladder (reach rooftops.ladder_top: up the alley's roof ladder, the
 *                                                       link opens once he is gone), m27_roofs (reach rooftops.c_plank_w: route A
 *                                                       over roof A, the laundry line and the pipe, the cable bridge, roof C to
 *                                                       the crossing board), m27_canyon (scripted: over the board onto roof D,
 *                                                       up onto its north coping (rear_up_hint) and down onto the first outdoor
 *                                                       unit over the street canyon (roof_parallel): Mori comes round the
 *                                                       corner below, the meter runs again), m27_tail (scripted: along the
 *                                                       lagged lines over the canyon behind him (east route C) while he walks
 *                                                       home; done at his door (mori_at_door)). Moved in (M19): the canyon's
 *                                                       pedestrians are the crowd archetype (pedestrian_near, pedestrian_kick)
 *  3 At the apartment window: Shiro jumps into Mori's   m27_window (reach rooftops.mori_window: up the bend onto the corner,
 *    arms. The reveal.                                  onto the window unit (roof_gap) and the double jump over the slot onto
 *                                                       his lit sill), m27_reveal (scripted: the white cat off the sofa into
 *                                                       Mori's arms, Mori says his name (shiro_jumps); Haru reports to Ginko
 *                                                       (report_ginko). Done when the radio talk ends)
 *  4 Leave quietly before Shiro notices                 m27_leave (scripted: back over the slot on the plank laid from the
 *                                                       window unit to the sill's edge once the reveal is over (P6-080; the
 *                                                       double jump back still works) and down
 *                                                       behind it before the cat's attention from the window is full: his ears
 *                                                       (shiro_ears) at 0.45, "Seen" at 1, back to cp_window), m27_vent
 *                                                       (reach rooftops.m27_vent, 1.7 m from mori_window behind the window unit),
 *                                                       m27_denki (scripted, moved in from M29: Denki hands over the firecracker,
 *                                                       denki_vent; in the pouch from now on), m27_end (talk, auto: the end
 *                                                       talk, Ginko's "Never red." when earned)
 * Start: back_alley.street_end. End: rooftops.mori_window (the window objective; the vent is beside it). Time dusk, weather
 * clear, era present, play as Haru (missions.json).
 *
 * Fails: the tail meter red for 5 s is "Lost him" (`tail_lost`), Mori's alert is "Seen" (`tail_seen`); both restart at the last
 * checkpoint (the start in the alley). The cat's full attention at the window is "Seen" too (back to cp_window).
 * Optional "The tail meter never turns red." (custom: the script's raw `never_red` at the end talk when the meter never went red
 * all run; kept over restarts). Reward (missions.json, applied by the runtime): 50 cheese; leather_vest (opens in Obaa Miso's
 * shop, as M23's eye patch) and the firecracker (owned, in the pouch when it is empty). Links: only the roof ladder, once Mori
 * is in.
 */
export const M27_MISSION: MissionDef = {
  id: 'M27',
  title: "The Inspector's Cat",
  regions: [ALLEY_ID, ROOFTOPS_ID],
  // P4-066: Haru starts below the arcade's back step behind Mori, who walks down the alley to the street end by the roof ladder.
  start: { region: ALLEY_ID, anchor: 'm27_start' },
  variant: { time: 'dusk', weather: 'clear', era: 'present' },
  playAs: 'haru',
  // P4-050: the white cat appears on Mori's sofa when he is home: meshed and compiled with the rooftops' load.
  runtimeActors: { [ROOFTOPS_ID]: { cats: ['shiro'] } },
  objectives: [
    { id: M27.alley, type: 'scripted', text: 'Follow Mori down the alley', hint: 'Keep him in sight but not too close. Watch the tail meter, freeze when he looks back', tip: 'Stay one lamp post behind him. Close enough to follow, far enough to deny it.', region: ALLEY_ID },
    { id: M27.ladder, type: 'reach', text: 'Climb the roof ladder', hint: 'Push into the ladder by the street end', tip: 'Do not lose him while you climb. Be quick, then find his coat again from above.', anchor: 'ladder_top', radius: 0.6, region: ROOFTOPS_ID, after: [M27.alley] },
    { id: M27.roofs, type: 'reach', text: 'Cross the roofs above his street', hint: 'Take the laundry line, pipe and cable bridge to the crossing board. Sneak on the cable', tip: 'The rooftops are a straight line, so use them. He walks, you leap.', anchor: 'c_plank_w', radius: 0.5, region: ROOFTOPS_ID, after: [M27.ladder] },
    { id: M27.canyon, type: 'scripted', text: 'Cross the board and the canyon', hint: 'Cross the board, climb the parapet, then drop onto the outdoor unit over the street', tip: 'Look at the gap before you jump. Mori will not wait for your nerves.', marker: 'm27_out_ac1', region: ROOFTOPS_ID, after: [M27.roofs] },
    { id: M27.tail, type: 'scripted', text: 'Follow Mori home along the pipes', hint: 'Stay level behind his coat. Freeze when he looks back', tip: 'Match his pace. When his shoulders turn, you freeze. The pipes are good cover.', marker: 'mori_door', region: ROOFTOPS_ID, after: [M27.canyon] },
    { id: M27.window, type: 'reach', text: 'Jump across to his lit window', hint: 'Get onto the window unit, sprint and jump, then jump again at the top', tip: 'Two jumps. The first gets you up, the second gets you across. Do not skip the second.', anchor: 'mori_window', radius: 0.3, region: ROOFTOPS_ID, after: [M27.tail] },
    { id: M27.reveal, type: 'scripted', text: 'Watch the window', marker: 'm27_mori_home', region: ROOFTOPS_ID, after: [M27.window] },
    { id: M27.leave, type: 'scripted', text: 'Leave quietly over the plank', hint: 'Walk the plank back to the window unit, then drop down behind it. Do not linger', tip: 'Do not stare at the room, Haru. Back across the gap, now.', marker: 'm27_vent', region: ROOFTOPS_ID, after: [M27.reveal] },
    { id: M27.vent, type: 'reach', text: 'Drop down behind the window unit', hint: 'Meet Denki at the vent', tip: 'Denki is at the vent behind the unit. Drop down quietly and say nothing.', anchor: 'm27_vent', radius: 0.4, region: ROOFTOPS_ID, after: [M27.leave] },
    { id: M27.denki, type: 'scripted', text: 'Listen to Denki', marker: 'm27_vent', region: ROOFTOPS_ID, after: [M27.vent] },
    // P7-180: the outro (M27_outro.json) plays the end talk with faces in frame, then the fade to the results.
    { id: M27.end, type: 'cutscene', text: 'Listen to Ginko', cutscene: 'M27_outro', region: ROOFTOPS_ID, after: [M27.denki] },
  ],
  checkpoints: [
    // `face` (P2-133): a restart looks at the next goal. Up on roof A (route A ahead); at the crossing board over his street;
    // on his sill after the reveal (Mori and the cat in the room, the way back over the slot ahead).
    { id: 'cp_roofs', region: ROOFTOPS_ID, anchor: 'ladder_top', done: [M27.alley, M27.ladder], face: 'laundry_roof', label: 'up on the roofs' },
    { id: 'cp_canyon', region: ROOFTOPS_ID, anchor: 'c_plank_w', done: [M27.alley, M27.ladder, M27.roofs], face: 'c_coping', label: 'at the crossing board' },
    // P4-066: Mori home (the tail done): on the window unit, facing his window across the slot. A fall at the jump no longer
    // repeats the board, the coping, the outdoor units and his timed walk.
    { id: 'cp_unit', region: ROOFTOPS_ID, anchor: 'm27_unit', done: [M27.alley, M27.ladder, M27.roofs, M27.canyon, M27.tail], face: 'mori_window', label: 'on the window unit' },
    { id: 'cp_window', region: ROOFTOPS_ID, anchor: 'mori_window', done: [M27.alley, M27.ladder, M27.roofs, M27.canyon, M27.tail, M27.window, M27.reveal], face: 'c_win_ac', label: "on Mori's sill" },
  ],
  // P2-172: the places the script judges itself (the trigger audit, harness/bin/triggers.mjs).
  spots: [
    { objective: M27.alley, region: ALLEY_ID, at: 'm27_mori_curb', radius: null, note: 'judged by Mori, not a place: done when he reaches the curb at the street end (tail:end with the hand over), 2.5 m from the roof ladder' },
    { objective: M27.canyon, region: ROOFTOPS_ID, at: 'c_coping', radius: null, zone: onFirstUnit, note: 'a box, not a zone: done when the feet are on the first outdoor unit hung over the canyon (x 29.5 to 30.75, its top 0.82 m)' },
    { objective: M27.tail, region: ROOFTOPS_ID, at: 'mori_door', radius: null, note: 'judged by Mori: done when he reaches his door (tail:end, no hand over)' },
    { objective: M27.reveal, region: ROOFTOPS_ID, at: 'mori_window', radius: null, note: "judged by the reveal: the cat's jump 1.6 s after the feet are on the sill, done when Ginko's radio talk ends" },
    { objective: M27.leave, region: ROOFTOPS_ID, at: 'm27_vent', radius: null, zone: leftWindow, note: 'a box, not a zone: done when the feet are down on roof D south of the window unit (z under 12.55)' },
    { objective: M27.denki, region: ROOFTOPS_ID, at: 'm27_vent', radius: null, note: "judged by the talk: done when Denki's hand over has played (the firecracker in the pouch)" },
  ],
  // P4-074: Denki at the fan grille behind the window unit ("Psst! Vent!"): the hand over of the firecracker is in person.
  cast: [{ who: 'denki', region: ROOFTOPS_ID, at: [36.62, 0, 12.4], face: 'm27_vent', during: [M27.vent, M27.denki, M27.end] }],
  cheese: [
    { id: 'cheese_landing', region: ALLEY_ID, at: [...CHEESE.landing] },
    { id: 'cheese_futon', region: ROOFTOPS_ID, at: [...CHEESE.futon] },
    { id: 'cheese_maze', region: ROOFTOPS_ID, at: [...CHEESE.maze] },
  ],
  lines: M27_LINE_OBJECTIVES,
  instructions: M27_INSTRUCTIONS,
  optional: { id: NEVER_RED.id, text: 'The tail meter never turns red', kind: 'custom', lostKey: KEEP.red },
  reward: 50,
  // At dusk the rooftops' two crows still fly: they are out of this job (a dive would knock Haru off the canyon's lines).
  removeActors: ['crow_a', 'crow_b'],
  barkers: ['mori'],
  travelGate: (link, now) => {
    // Up the roof ladder once Mori has gone in; no other way out of the alley or off the roofs tonight.
    if (link.via === 'roof_ladder' && link.to === ROOFTOPS_ID) return now.done.includes(M27.alley);
    return false;
  },
  onEvent: (e, api) => {
    if (e.type === NEVER_RED.id) api.markOptional(NEVER_RED.id);
    // P4-013: the tail meter's fails ("Lost him", "Seen"); P4-031: the cat at the window saw Haru ("Seen").
    if (e.type === 'tail_fail') api.fail((e.data as { why?: string } | undefined)?.why === 'seen' ? TAIL_SEEN : TAIL_LOST);
    if (e.type === EV.shiroSees) api.fail(TAIL_SEEN);
  },
  script: createM27Script,
};
