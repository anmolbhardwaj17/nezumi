import { BARS_RADIUS, CHEESE, FACILITY_ID, KARASU_AT, M43, NEVER_DETECTED, STAFF, TETSU_AT, TETSU_RADIUS, TETSU_YAW } from '../m43/data';
import { BRIEF_ID, createM43Script, M43_INSTRUCTIONS, M43_LINE_OBJECTIVES, M43_STALE } from '../m43/script';
import type { MissionDef } from '../runtime/def';

/**
 * M43 "Kujo Facility" (chapter 5, night, clear, present; play as Haru; the Kujo facility only). missions.json: "regions":
 * ["kujo_facility"], "start": "kujo_facility.vent_route", "end": "kujo_facility.tetsu_cage", "time": "night", "weather":
 * "clear", "era": "present", "play_as": "haru". Inside the cold, bright pest control facility: find Tetsu's cage. The beats of
 * missions.json (with moved_in from M42: Karasu's briefing) and the objectives that carry them:
 *  M42 Karasu tells Haru where the Kujo vans went          m43_brief (talk, auto: M43_open: Karasu in person on the duct at the
 *      (briefing).                                         vent mouth, Ginko the handler)
 *  1 Enter by the vent route.                              m43_duct (scripted: east along the duct's top past the branch, or
 *                                                          off the duct: vent_entered, Denki on the radio)
 *  2 Hazmat-suited staff hear poorly but see well;         m43_lab (scripted: to the corridor's opening, across the lab's floor
 *    cameras everywhere.                                   by route B past kujo_lab_n and cam_lab, or along the duct by route
 *                                                          A to the fire collar: hazmat_first, hazmat_breath, camera_first,
 *                                                          optional_goal. Checkpoint cp_chambers after it)
 *  3 The gas chamber cycles: time your crossing.           m43_gas (scripted: into the cage room, through a chamber in its safe
 *                                                          phase, or over them on the duct: gas_chamber, gas:phase, gas_clear,
 *                                                          gas_risk, gas_cycle_start. Checkpoint cp_cages after it)
 *  4 Find Tetsu in the cage room; he needs the master      m43_tetsu (scripted: at tetsu_cage, the end of missions.json: beat 3,
 *    switch in the security office.                        tetsu_encourages, camera_check), m43_bars (scripted: up the sample
 *                                                          crate onto the table, to the bars, nobody on to the rat), m43_talk
 *                                                          (talk, auto: M43_tetsu_found, M43_tetsu_info, M43_end, found_tetsu,
 *                                                          tetsu_warns; "the third wire is the master"; Ginko's last line
 *                                                          sends him to the office)
 * Routes (regions.json kujo_facility, layout.ts ROUTES): A "ducts and cable trays", B "the cage rack run"; the steps are zones
 * both pass, on any level. Enemies: four kujo_staff (`STAFF`) and the region's three cameras. Optional "Never detected."
 * (`never_detected`; the results screen evaluates it; a camera's alert counts). Reward (missions.json, applied by the runtime):
 * 60 cheese. Cast: Karasu in person on the duct for the brief, Tetsu in person in his cage from the chambers on; Ginko the
 * handler, Denki the radio. No link is taken (the dock's link to the harbor is not in this mission's regions).
 */
export const M43_MISSION: MissionDef = {
  id: 'M43',
  title: 'Kujo Facility',
  regions: [FACILITY_ID],
  start: { region: FACILITY_ID, anchor: 'vent_route' },
  variant: { time: 'night', weather: 'clear', era: 'present' },
  playAs: 'haru',
  actors: [...STAFF],
  barkers: ['kujo_staff'],
  portraits: { tetsu: 'portrait_tetsu_caged' },
  objectives: [
    { id: M43.brief, type: 'talk', text: 'Listen to Karasu', dialogue: BRIEF_ID, auto: true, region: FACILITY_ID },
    { id: M43.duct, type: 'scripted', text: 'Follow the duct east', hint: 'Walk along the top of the duct. Mind the edges, the lab floor is a long way down', tip: 'Stay on top of the duct and do not rush. The lab is three metres down.', marker: 'a_branch', region: FACILITY_ID, after: [M43.brief] },
    { id: M43.lab, type: 'scripted', text: 'Get to the gas chambers', hint: 'Drop down the branch to the bench and cross the lab, or stay on the duct to the wall', tip: 'Down through the lab is quick but watched. The duct is slow and safe. Pick one.', marker: 'gas_chamber', region: FACILITY_ID, after: [M43.duct] },
    { id: M43.gas, type: 'scripted', text: 'Get past the gas chambers', hint: 'Watch the lamp: dark, red, gas, clear. Hold {sprint} and cross as it goes dark', tip: 'The lamp is a clock. Wait for dark, count four, and be out before the red.', marker: 'south_mouth', markers: ['north_mouth'], region: FACILITY_ID, after: [M43.lab] },
    { id: M43.tetsu, type: 'scripted', text: 'Find Tetsu in the cage room', hint: 'Follow the filter breaths. Cross behind the staff, they see far but hear little', tip: 'They hear nothing and see everything. Stay behind their backs, not their ears.', marker: 'tetsu_cage', region: FACILITY_ID, after: [M43.gas] },
    { id: M43.bars, type: 'scripted', text: 'Climb up to his cage', hint: 'Press {jump} onto the crate, {jump} again onto the table, then round to the bars', tip: 'The crate is your step. Jump onto it, jump onto the table, then get close to the bars.', marker: 'tetsu_bars', region: FACILITY_ID, after: [M43.tetsu] },
    // P7-180: the outro (M43_outro.json) plays Tetsu's talk with faces in frame, then the fade to the results.
    { id: M43.talk, type: 'cutscene', text: 'Listen to Tetsu', cutscene: 'M43_outro', region: FACILITY_ID, after: [M43.bars] },
  ],
  checkpoints: [
    // `face` (P2-133): a restart looks at the next goal. A run that came along the duct is put back on the duct by the script.
    { id: 'cp_chambers', region: FACILITY_ID, anchor: 'gas_chamber', done: [M43.brief, M43.duct, M43.lab], face: 'south_mouth', label: 'at the gas chambers' },
    { id: 'cp_cages', region: FACILITY_ID, anchor: 'cage_room', done: [M43.brief, M43.duct, M43.lab, M43.gas], face: 'tetsu_cage', label: 'in the cage room' },
  ],
  // P2-172: the places the script judges itself (the trigger audit, harness/bin/triggers.mjs).
  spots: [
    { objective: M43.duct, region: FACILITY_ID, at: 'a_branch', radius: null, note: 'a line, not a spot: east of x 4.3 along the duct, or off the duct (a fall into the lab)' },
    { objective: M43.lab, region: FACILITY_ID, at: 'gas_chamber', radius: null, note: "a line, not a spot: the lab wall's west face (x 9), on the corridor floor or on the duct at the fire collar" },
    { objective: M43.gas, region: FACILITY_ID, at: 'cage_room', radius: null, note: 'a line, not a spot: the cage room wall (x 15.15), on any level: through a chamber or over them on the duct' },
    { objective: M43.tetsu, region: FACILITY_ID, at: 'tetsu_cage', radius: TETSU_RADIUS, note: 'within 0.7 m of tetsu_cage (flat)' },
    { objective: M43.bars, region: FACILITY_ID, at: 'tetsu_bars', radius: BARS_RADIUS, note: 'within 0.25 m of tetsu_bars on the table top, with no staff on to the rat, stood still 0.5 s' },
  ],
  // Karasu on the duct at the vent mouth for the brief; Tetsu in his cage from the chambers on (the region's own stays hidden).
  cast: [
    { who: 'karasu', region: FACILITY_ID, at: KARASU_AT, face: 'vent_route', during: [M43.brief, M43.duct] },
    { who: 'tetsu', region: FACILITY_ID, at: TETSU_AT, yaw: TETSU_YAW, during: [M43.gas, M43.tetsu, M43.bars, M43.talk] },
  ],
  cheese: [
    { id: 'cheese_shelf', region: FACILITY_ID, at: [...CHEESE.shelf] },
    { id: 'cheese_fan', region: FACILITY_ID, at: [...CHEESE.fan] },
    { id: 'cheese_sacks', region: FACILITY_ID, at: [...CHEESE.sacks] },
  ],
  lines: M43_LINE_OBJECTIVES,
  instructions: M43_INSTRUCTIONS,
  staleLines: M43_STALE,
  optional: { id: NEVER_DETECTED, text: 'Never detected', kind: 'never_detected' },
  reward: 60,
  // The loading dock's link to the harbor is not in this mission's regions.
  travelGate: () => false,
  script: createM43Script,
};
