import { CHEESE, EXIT_RADIUS, GHOST, KOBAN_ID, M35, PAIR, TUBE_IDS, TUBE_ITEM } from '../m35/data';
import { createM35Script, M35_LINE_OBJECTIVES } from '../m35/script';
import type { MissionDef } from '../runtime/def';

/**
 * M35 "Evidence" (chapter 4, night, rain, present; play as Haru; the koban's police station interior only). A full heist
 * inside the Kurohama Police Station for the twelve confiscated capsules in the evidence room. Ginko is the handler all
 * mission; Denki handed Haru his magnet charm in the den brief and is on the radio (`away`); Mori and the officers only bark.
 * The beats of missions.json and the objectives that carry them (moved_in from M15 and M08: the drawer and the order choice):
 *  1 Choose an entry: vent A or vent B.                 m35_entry (scripted: the heist kit's commit zones, `heist:entry`;
 *                                                       markers on both vents: A up the cable conduit onto the duct (short,
 *                                                       the lobby camera sees the stairs), B the squeeze by the radiator
 *                                                       (long, quiet); vent_a_chosen / vent_b_chosen. Checkpoint cp_entry
 *                                                       after it)
 *  2 Blind the camera room (gnaw the feed cable) or     m35_cameras (scripted, anyOf `cameras_and_drawer`: done on
 *    time your moves around three cameras.              `camera:blind` (the feed cable gnawed on the recorder rack:
 *    (moved in: drawer_interact, objective_order_choice) feed_cable, feed_cut, an officer comes to check 20 s later:
 *                                                       the HUD warns, camera_check) or on reaching hall_end timed past the
 *                                                       cameras (camera_sweep)), m35_drawer (scripted, the pair's other
 *                                                       member: Mori's drawer opened (`drawer:open` mori), the keypad
 *                                                       cover tag in it: drawer_hint, mori_coffee, mori_back, drawer_open,
 *                                                       got_tag, drawer_noticed). Either first: order_hint
 *  3 Enter the keypad code from Mori's page (M26) by    m35_keypad (scripted: `keypad:ok`; the pad stays dark until the pair
 *    stepping on the keys in order.                     is done; the code is the save's M26 page (`secretCode`), shown on
 *                                                       his pinboard page and in the hint; keypad_right, keypad_wrong,
 *                                                       keypad_alarm (three wrongs: the nearest officer searches the pad).
 *                                                       Checkpoint cp_keypad after it)
 *  4 Denki's magnet charm pulls the capsules out of     m35_pull (collect 12 `capsule_tube`: each pull lands a tube in the
 *    the locker.                                        mouth, the script stows it but the last; magnet_hint, magnet_pull,
 *                                                       magnet_clink. Checkpoint cp_pull after it)
 *  5 Escape through the exit vent.                      m35_exit (reach exit_vent: out through vent B, up the nook;
 *                                                       capsules_taken), m35_end (talk, auto: Ginko and Denki on the radio,
 *                                                       Ginko's "A ghost." when nobody saw Haru)
 * Start: koban.station_vent. End: koban.exit_vent. Time night, weather rain, era present, play as Haru (missions.json:
 * "regions": ["koban"]). The bot takes part 1's route B ("under the desks") or A ("ceiling duct and pipe") to hall_end and
 * evidence route A ("the long way", layout.ts EVIDENCE_ROUTES) on to the exit vent.
 * Optional "Ghost: never detected." (`never_detected`; the results screen evaluates it).
 * Reward (missions.json, applied by the runtime): 60 cheese, the magnet charm (owned; equipped from the workshop).
 * Links: none taken (exit_vent's link to the back alley is not in this mission's regions).
 */
export const M35_MISSION: MissionDef = {
  id: 'M35',
  title: 'Evidence',
  regions: [KOBAN_ID],
  start: { region: KOBAN_ID, anchor: 'station_vent' },
  variant: { time: 'night', weather: 'rain', era: 'present' },
  playAs: 'haru',
  objectives: [
    { id: M35.entry, type: 'scripted', text: 'Pick a way in: vent A or vent B', hint: 'Climb the conduit to vent A (short, watched) or crawl into vent B (long, quiet)', tip: 'Vent A is quick but watched. Vent B is long and quiet. I know which I would take.', marker: 'vent_a_in', markers: ['vent_b_in'], region: KOBAN_ID },
    { id: M35.cameras, type: 'scripted', text: 'Get past the hall cameras', hint: 'Bite the cable on the recorder rack, or sneak to the hall\'s east end while they look away', tip: 'Learn one sweep and go behind it. Or bite the cable and ignore them all.', marker: 'hall_end', markers: ['c_rack'], region: KOBAN_ID, anyOf: PAIR, after: [M35.entry] },
    { id: M35.drawer, type: 'scripted', text: 'Open Mori’s drawer for the tag', hint: 'Wait by the office door till Mori goes for coffee, then {interact} at his drawer', tip: 'Mori leaves for coffee, always. Wait by the door and be patient.', marker: 'mori_desk', region: KOBAN_ID, anyOf: PAIR, after: [M35.entry] },
    { id: M35.keypad, type: 'scripted', text: 'Enter Mori’s code on the keypad', hint: "Stand still on each plate of Mori's code. Three wrong plates ring the alarm", tip: 'Take the plates one at a time. A wrong plate is worse than a slow one.', marker: 'keypad', region: KOBAN_ID, after: [M35.cameras, M35.drawer] },
    { id: M35.pull, type: 'collect', text: 'Pull the tubes with the magnet', hint: 'Face the locker within 3 m and press {gadget} for each of the twelve tubes', tip: 'Face the locker and press once per tube. Twelve tubes, no hurry, no noise.', item: TUBE_ITEM, count: TUBE_IDS.length, marker: 'lockers', region: KOBAN_ID, after: [M35.keypad] },
    { id: M35.exit, type: 'reach', text: 'Escape through the exit vent', hint: 'Go back out through vent B, then up the nook to the open grille', tip: 'Out the way you came in, then up the nook. Vent B is quiet, so use it.', anchor: 'exit_vent', radius: EXIT_RADIUS, region: KOBAN_ID, after: [M35.pull] },
    // P7-180: the outro (M35_outro.json) plays the end talk with faces in frame, then the fade to the results.
    { id: M35.end, type: 'cutscene', text: 'Listen to Ginko and Denki', cutscene: 'M35_outro', region: KOBAN_ID, after: [M35.exit] },
  ],
  checkpoints: [
    // `face` (P2-133): a restart looks at the next goal. After the entry: inside vent B (a run that took vent A is put back on
    // the duct inside vent A by the script).
    { id: 'cp_entry', region: KOBAN_ID, anchor: 'vent_b_in', done: [M35.entry], face: 'interrogation', label: 'inside the station' },
    { id: 'cp_keypad', region: KOBAN_ID, anchor: 'ev_door', done: [M35.entry, M35.cameras, M35.drawer, M35.keypad], face: 'evidence_room', label: 'at the open evidence room door' },
    { id: 'cp_pull', region: KOBAN_ID, anchor: 'evidence_room', done: [M35.entry, M35.cameras, M35.drawer, M35.keypad, M35.pull], face: 'ev_door', label: 'in the evidence room, the capsules taken' },
  ],
  // P2-172: the places the script judges itself (the trigger audit, harness/bin/triggers.mjs).
  spots: [
    { objective: M35.entry, region: KOBAN_ID, at: 'vent_a_in', radius: 0.4, note: 'either vent: the heist kit\'s commit zones just inside each (on the duct inside vent A, on the floor out of vent B: vent_a_in, vent_b_in)' },
    { objective: M35.cameras, region: KOBAN_ID, at: 'hall_end', radius: 0.45, note: 'hall_end within 0.45 m on the floor (the cameras timed), or the feed cable gnawed (`camera:blind`, at c_rack)' },
    { objective: M35.drawer, region: KOBAN_ID, at: 'mori_desk', radius: null, note: "judged by Mori's drawer coming open (`drawer:open` mori): its Pull prompt in front of it at mori_desk" },
    { objective: M35.keypad, region: KOBAN_ID, at: 'keypad', radius: null, note: 'judged by the code entered on the pad (`keypad:ok`): the plates round the keypad anchor' },
  ],
  cheese: [
    { id: 'cheese_table', region: KOBAN_ID, at: [...CHEESE.table] },
    { id: 'cheese_monitor', region: KOBAN_ID, at: [...CHEESE.monitor] },
    { id: 'cheese_nook', region: KOBAN_ID, at: [...CHEESE.nook] },
  ],
  lines: M35_LINE_OBJECTIVES,
  optional: { id: GHOST.id, text: 'Ghost: never detected', kind: 'never_detected' },
  reward: 60,
  // Denki's magnet charm in the gadget slot for the whole run (the reward makes it Haru's).
  gadget: 'magnet_charm',
  // The last capsule tube stays in the mouth from the pull to the exit vent (no Drop prompt).
  holdCarry: [...TUBE_IDS],
  // No region link is taken: the exit vent's duct to the back alley is not in this mission's regions.
  travelGate: () => false,
  script: createM35Script,
};
