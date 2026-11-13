import { CAPSULE } from '../m04/capsule';
import { BAGMAN_ID, DROP, M11, UNDER_SIX } from '../m11/data';
import { createM11Script, M11_INSTRUCTIONS, M11_LINE_OBJECTIVES } from '../m11/script';
import type { MissionDef } from '../runtime/def';
import { CAPSULE_SEEN } from '../runtime/retry';

/**
 * M11 "Golden Dragon" (chapter 2, night, clear, present; play as Haru; the shotengai, the Golden Dragon pachinko parlour).
 * The five beats of missions.json and the moved in M13 beat, and the objectives that carry them:
 *  1 Slip in under the automatic doors behind a          m11_doors (start at shotengai.pachinko_front, the capsule in the
 *    customer                                              mouth: the doors open only for people; a customer comes along the
 *                                                          shop fronts and walks in, the doors hold while he passes; done on
 *                                                          arrival at pachinko.entrance)
 *  2 Cross the machine rows: ambient noise masks you;     m11_rows (reach the top of island B by the conduit, `b_top`: the
 *    rolling balls are hazards and tools (knock a ball     west aisle, island B's service gap, wall kicks up its chimney, a
 *    box to keep staff busy)                               sprint east along the steel top; the roar masks every step, three
 *                                                          staff walk the aisles, loose balls slip a running rat, a knocked
 *                                                          ball box sends the staff to sweep)
 *  3 Climb into the ceiling duct to reach the staff       m11_duct (reach ceiling_duct: up the conduit, into the tin duct,
 *    room                                                  along it over the staff corridor), m11_crawl (P5-075: reach
 *                                                          duct_end, the duct's lit open end over the staff room's cabinet)
 *  4 Put the capsule in the bagman's cigarette box while  m11_box (scripted: out of the duct onto the steel cabinet, onto the
 *    he counts money                                       desk; the Drop it in prompt at the cigarette box while his eyes are
 *                                                          on the cash; pressed while he looks up it is a catch)
 *  5 Leave by the back exit                               m11_exit (reach pachinko.back_exit), m11_end (Ginko, talk)
 *  moved in from M13: one CCTV camera sweeps the          the camera over the staff corridor, between the staff room door
 *    corridor to the staff room: time it, or gnaw its      and the back exit (m11_exit's way out): cross while it looks south,
 *    cable (optional)                                      or gnaw its cable under the lens (a cut camera stays off for the run)
 * Start: shotengai.pachinko_front (P3-023: the tile a step out from the doors; missions.json names it). End: pachinko.back_exit.
 * Time night, weather clear (missions.json).
 *
 * The capsule rule (decisions.md 2026-10-07, M04 on): an alert while Haru carries the capsule fails the run with
 * `capsule_seen` (the caught flow; back at the checkpoint with it in the mouth again), and so does the drop while the bagman
 * looks up. A camera alert counts as a detection (P3-030), so it also catches a rat still carrying the capsule.
 * Optional "Finish under 6:00." (under_time 360 s, judged on the results screen). Reward (missions.json, applied by the
 * runtime): 35 cheese, the cigarette unlocked in Obaa Miso's shop.
 * Links: the arcade's doors lead in; nothing leads back out to the arcade; the back exit is the end (the alley is not listed).
 */
export const M11_MISSION: MissionDef = {
  id: 'M11',
  title: 'Golden Dragon',
  regions: ['shotengai', 'pachinko'],
  start: { region: 'shotengai', anchor: 'pachinko_front' },
  variant: { time: 'night', weather: 'clear', era: 'present' },
  objectives: [
    { id: M11.doors, type: 'reach', text: 'Slip in under the automatic doors behind a customer', hint: 'Wait by them: they open for people, not for rats', tip: 'Doors open for customers, not rats. Slip in right behind one.', anchor: 'entrance', radius: 0.5, region: 'pachinko' },
    {
      id: M11.rows,
      type: 'reach',
      // P4-061: the step ends on island B's steel top (b_top), past the chimney: the text says where and the move.
      text: 'Climb to the top of island B: into its service gap, then wall kick up the chimney',
      hint: 'Jump, then press {jump} again near the wall. Keep pressing {jump} to zigzag up',
      tip: 'Do not look down. Jump again just as you touch the wall.',
      anchor: 'b_top',
      radius: 0.5,
      region: 'pachinko',
      after: [M11.doors],
    },
    { id: M11.duct, type: 'reach', text: 'Climb the pipe at the row end into the ceiling duct', tip: 'Pipe up to the duct. It is a tight crawl, but quiet.', anchor: 'ceiling_duct', radius: 0.35, region: 'pachinko', after: [M11.rows] },
    {
      // P5-075 (Anmol: "it shows you have to go down, but there is nothing like that"): inside the duct the box step's marker
      // sat under the duct's floor. This step points along the duct to its lit open end, where the drop is.
      id: M11.crawl,
      type: 'reach',
      text: 'Crawl to the end of the duct. Drop into the staff room',
      hint: 'Walk off the lit end onto the steel cabinet below',
      tip: 'The duct drops you in the staff room. Look before you leap, and aim for the cabinet.',
      anchor: 'duct_end',
      radius: 0.3,
      region: 'pachinko',
      after: [M11.duct],
    },
    {
      id: M11.box,
      type: 'scripted',
      text: "Sneak to the bagman's cigarette box while he counts and drop the capsule in",
      // P5-074: the rule in one line (the watch meter by the tracker shows his eyes and why they came up). P5-075: the sneak
      // key as a glyph, like the drop's.
      hint: 'Wait till his head is down. {hold} {sneak} to the box, then press {interact}',
      tip: 'Wait for his head to go down. Sneak to the box, drop the capsule, leave.',
      marker: 'staff_desk',
      region: 'pachinko',
      after: [M11.crawl],
    },
    { id: M11.exit, type: 'reach', text: 'Leave by the back exit, past the corridor camera', hint: 'Time its sweep, or bite through its cable', tip: 'The camera sweeps. Time it, or ask your teeth to bite its cable.', anchor: 'back_exit', radius: 0.45, region: 'pachinko', after: [M11.box] },
    // P7-190: the outro (M11_outro.json) plays the end talk with faces in frame, then the fade to the results.
    { id: M11.end, type: 'cutscene', text: 'Listen to Ginko', cutscene: 'M11_outro', region: 'pachinko', after: [M11.exit] },
  ],
  checkpoints: [
    // `face` (P2-133): a restart looks at the next goal. The first two give the capsule back into the mouth.
    { id: 'cp_hall', region: 'pachinko', anchor: 'entrance', done: [M11.doors], face: 'b_gap' },
    { id: 'cp_duct', region: 'pachinko', anchor: 'ceiling_duct', done: [M11.duct], face: 'b_cabinet' },
    // In the desk's lee (hidden from the bagman's chair), the staff room door ahead.
    { id: 'cp_drop', region: 'pachinko', anchor: 'm11_room_out', done: [M11.box], face: 'm11_room_door' },
  ],
  // P2-172: the places the script judges itself (the trigger audit, harness/bin/triggers.mjs).
  spots: [{ objective: M11.box, region: 'pachinko', at: 'staff_desk', radius: DROP.radius, prompt: DROP.prompt, note: 'Drop it in prompt at the cigarette box on the desk (0.25 m from staff_desk); judged by the bagman eyes down' }],
  // Three wedges: beside the pachinko front's west display window (on the tile by the doors, beat 1's wait), in island A's
  // service gap (the twin of the chimney, hidden), and on island B's steel top past the chimney (route B's sprint).
  cheese: [
    { id: 'cheese_window', region: 'shotengai', at: [24.75, 0, -3.62] },
    { id: 'cheese_gap_a', region: 'pachinko', at: [2.7, 0, 4.0] },
    { id: 'cheese_top_b', region: 'pachinko', at: [8.4, 1.6, 8.1] },
  ],
  lines: M11_LINE_OBJECTIVES,
  instructions: M11_INSTRUCTIONS,
  // P2-172: the capsule cannot be dropped at will (only the cigarette box takes it), and the arcade's tobacco machine Drop
  // spot (M04's coin return) offers no prompt: it would take the capsule.
  holdCarry: [CAPSULE.id],
  muteInteractables: ['drop_tobacco'],
  optional: { id: UNDER_SIX.id, text: 'Finish under 6:00', kind: 'under_time', seconds: UNDER_SIX.seconds },
  reward: 35,
  travelGate: (link) => {
    // In through the doors' vestibule; never back out to the arcade (the job is inside), and the alley is the end.
    if (link.via === 'pachinko_entrance') return true;
    return false;
  },
  // The script spawns the staff and the bagman (the customer is ambient: no barks): their bark portraits are preloaded (P2-134).
  barkers: ['staff', BAGMAN_ID],
  onEvent: (e, api) => {
    if (e.type === 'capsule_seen') api.fail(CAPSULE_SEEN);
  },
  script: createM11Script,
};
