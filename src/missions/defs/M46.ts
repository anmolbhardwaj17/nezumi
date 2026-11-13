import { BLOWN_KEY, CHEESE, CLOCK_SECONDS, CUTSCENE, HARBOR_ID, M46, NEVER_BLOWN } from '../m46/data';
import { createM46Script, M46_INSTRUCTIONS, M46_LINE_OBJECTIVES, M46_STALE } from '../m46/script';
import type { MissionDef } from '../runtime/def';
import { BOAT_LEFT } from '../runtime/retry';

/**
 * M46 "Typhoon Warning" (chapter 5, night, storm, present; play as Haru; the harbor). missions.json: "regions": ["harbor"], "start":
 * "harbor.warehouse_floor", "end": "harbor.dock_edge", "time": "night", "weather": "storm", "era": "present", "play_as": "haru". The four
 * beats of missions.json and the moved_in note, and the objectives that carry them:
 *  1 Cross the docks in typhoon gusts; shelter behind       m46_door (reach warehouse_door: route A, B or the lit floor),
 *    containers; loose objects fly.                         m46_shelter (scripted: a gust seen out in a lee, shelter_reached),
 *                                                           m46_brace (scripted: a gust held on a sneak in the open, gust_held: the
 *                                                           lesson the rope needs; debris_near, debris_hit)
 *  2 Climb a mooring rope onto the boat.                    m46_rope (scripted: on a bollard's head or a rope), m46_deck (scripted: on
 *                                                           the boat at deck height, rope_climb, boat_deck). Her gangway is hauled off
 *                                                           the quay all run (`boat:order hold`): no way aboard but the ropes
 *  3 Gnaw the lock string on Tetsu's cage and the others.   m46_tetsu (scripted: a rescue chew; tetsu_freed starts m46_clock, the 75 s
 *                                                           timer, the gangway lifts, the dock's men go in), m46_others (scripted: the
 *                                                           two other cages, others_freed, all_cages_open; each rat runs for the
 *                                                           stern and leaps, Tetsu last)
 *  4 Jump to the dock before the boat leaves.               m46_dock (scripted: on the quay by the stern jump or rope b, jump_to_dock)
 *  moved_in: Tetsu says he must face Shiro alone.           m46_cut (the cutscene M46_tetsu, cutscene_tetsu_goes: no step between; she
 *                                                           sails out behind them, he goes off into the storm)
 * Routes (regions.json harbor, layout.ts ROUTES): A or B to the door, C "the container tops" or D "the crane base and its cable", ropes
 * mooring_rope_a or mooring_rope_b; the bot takes A, D and mooring_rope_a. Enemies: three kujo_staff and a dock_worker (`STAFF`). Fail: at
 * 0 the boat casts off, 6 s later `boat_missed`: "The boat left", back at the cage. A fall into the sea is a knock out. Optional "Never
 * blown off a ledge." (custom: the script marks it on the quay; `player:blown_off` keeps a fact over restarts). Reward (missions.json,
 * applied by the runtime): 60 cheese. Cast: Tetsu and the two Dobu-kai are rats of the mission's line (`userData.speaker`), the cutscene's
 * Tetsu is its cast; Ginko is the handler, Denki the radio. Card placeholder: keyart_m46_typhoon_boat.
 * Links: none are taken (fish_market_road and facility_gate stay shut).
 */
export const M46_MISSION: MissionDef = {
  id: 'M46',
  title: 'Typhoon Warning',
  regions: [HARBOR_ID],
  start: { region: HARBOR_ID, anchor: 'warehouse_floor' },
  variant: { time: 'night', weather: 'storm', era: 'present' },
  playAs: 'haru',
  barkers: ['kujo_staff', 'dock_worker'],
  objectives: [
    { id: M46.door, type: 'reach', text: 'Get to the roll door', hint: 'Go up over the pallets, or run the floor when the men turn away', tip: 'The pallet stair and the bands keep you over their heads.', anchor: 'warehouse_door', radius: 0.7, region: HARBOR_ID },
    { id: M46.shelter, type: 'scripted', text: 'Wait out a gust behind the shed', hint: 'Stay in the lee of the wall until the wind drops', tip: 'Behind a wall or a container the wind cannot touch you.', marker: 'd_lee', region: HARBOR_ID, after: [M46.door] },
    { id: M46.brace, type: 'scripted', text: 'Sneak through a gust in the open', hint: '{hold} {sneak} out of the lee when the arrow shows: a sneaking rat cannot be thrown', tip: 'Walk on a ledge in a gust and it throws you off. Sneak and it cannot.', marker: 'crane_base', region: HARBOR_ID, after: [M46.shelter] },
    { id: M46.rope, type: 'scripted', markerIcon: 'icon_mooring_rope', text: 'Get to a mooring rope', hint: 'Go by the crane and its cable, or the container tops. Hop onto the bollard', tip: 'The Kujo man walks the quay. Keep to the lee behind him.', marker: 'mooring_rope_a', region: HARBOR_ID, after: [M46.brace] },
    { id: M46.deck, type: 'scripted', markerIcon: 'icon_mooring_rope', text: 'Climb the rope onto the boat', hint: 'Walk up it between gusts. {hold} {sneak} at the arrow or the wind throws you off', tip: 'Sneak when the arrow shows. A walk in a gust ends in the sea.', marker: 'kujo_boat', region: HARBOR_ID, after: [M46.rope] },
    { id: M46.tetsu, type: 'scripted', markerIcon: 'icon_cage_lock_string', text: "Free Tetsu: chew his cage's lock string", hint: 'Hold {gnaw} at the string on his door. The clock starts when he is out', tip: 'Tetsu sits on the crate by the cabin. The string is low on his door.', marker: 'tetsu_cage', region: HARBOR_ID, after: [M46.deck] },
    { id: M46.others, type: 'scripted', markerIcon: 'icon_cage_lock_string', text: 'Free the other two prisoners', hint: 'Hold {gnaw} at each lock string. One cage west of Tetsu, one by the east rail', tip: 'Two cages left. Chew fast: the boat will not wait.', marker: 'm46_west_cage', region: HARBOR_ID, after: [M46.tetsu] },
    { id: M46.dock, type: 'scripted', text: 'Jump to the dock before the boat leaves', hint: 'Sprint through the stern gate and jump, or walk down rope b', tip: 'A walking jump falls short. Sprint at the gate, then jump.', marker: 'dock_edge', region: HARBOR_ID, after: [M46.others] },
    { id: M46.cut, type: 'cutscene', text: 'Watch Tetsu go', cutscene: CUTSCENE, region: HARBOR_ID, after: [M46.dock] },
    // Beat 3: the departure clock. Listed last so the tracker shows the step with the clock beside it. Run out, the script casts her off.
    { id: M46.clock, type: 'timer', text: 'Keep ahead of the departure clock', timerIcon: 'icon_boat_departure', seconds: CLOCK_SECONDS, onExpire: 'complete', optional: true, region: HARBOR_ID, after: [M46.tetsu] },
  ],
  checkpoints: [
    // `face` (P2-133): a restart looks at the next goal.
    { id: 'cp_docks', region: HARBOR_ID, anchor: 'warehouse_door', done: [M46.door], face: 'dock_door', label: 'at the roll door' },
    { id: 'cp_rope', region: HARBOR_ID, anchor: 'mooring_rope_a', done: [M46.door, M46.shelter, M46.brace, M46.rope], face: 'rail_a', label: 'at the mooring rope' },
    { id: 'cp_cage', region: HARBOR_ID, anchor: 'tetsu_cage', done: [M46.door, M46.shelter, M46.brace, M46.rope, M46.deck], label: "at Tetsu's cage" },
  ],
  // P2-172: the places the script judges itself (the trigger audit, harness/bin/triggers.mjs).
  spots: [
    { objective: M46.shelter, region: HARBOR_ID, radius: null, note: 'judged by the wind: a gust ends with the rat in a lee, or he is past x 31 on any level' },
    { objective: M46.brace, region: HARBOR_ID, radius: null, note: 'judged by the wind: 0.6 s of a gust held on a sneak outside every lee, on any level; a rat already at a rope ends it' },
    { objective: M46.rope, region: HARBOR_ID, at: 'mooring_rope_a', radius: 0.32, note: "within 0.32 m of either working bollard on its head, or up on a rope past the lip's line" },
    { objective: M46.deck, region: HARBOR_ID, at: 'kujo_boat', radius: null, note: 'on the boat at deck height, anywhere aft of the cabin' },
    { objective: M46.tetsu, region: HARBOR_ID, at: 'tetsu_cage', radius: 0.26, prompt: 'Free Tetsu', note: 'a gnaw prompt on the lock string of his door ("Free Tetsu")' },
    { objective: M46.others, region: HARBOR_ID, at: 'm46_west_cage', radius: 0.26, prompt: 'Free the prisoner', note: 'gnaw prompts on the two lock strings ("Free the prisoner"), the second is m46_east_cage' },
    { objective: M46.dock, region: HARBOR_ID, at: 'dock_edge', radius: null, note: 'on the quay at floor height by any way off the boat' },
  ],
  cheese: [
    { id: 'cheese_roof', region: HARBOR_ID, at: [...CHEESE.roof] },
    { id: 'cheese_tops', region: HARBOR_ID, at: [...CHEESE.tops] },
    { id: 'cheese_deck', region: HARBOR_ID, at: [...CHEESE.deck] },
  ],
  lines: M46_LINE_OBJECTIVES,
  instructions: M46_INSTRUCTIONS,
  staleLines: M46_STALE,
  optional: { id: NEVER_BLOWN, text: 'Never blown off a ledge', kind: 'custom', lostKey: BLOWN_KEY },
  reward: 60,
  travelGate: () => false,
  onEvent: (e, api) => {
    if (e.type === 'boat_missed') api.fail(BOAT_LEFT);
    if (e.type === NEVER_BLOWN) api.markOptional(NEVER_BLOWN);
  },
  script: createM46Script,
};
