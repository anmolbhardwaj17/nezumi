import { ARCADE_ID, CHEESE, CUTSCENE, DEN_ID, FIND_RADIUS, KITCHEN_ID, LINK_GAP, M41, MISO_AT, NEVER_SPOTTED, SCROLL_ID, SCROLL_ITEM, SPOTTED_KEY, TETSU_AT } from '../m41/data';
import { createM41Script, M41_INSTRUCTIONS, M41_LINE_OBJECTIVES } from '../m41/script';
import type { MissionDef } from '../runtime/def';

/**
 * M41 "Sirens" (chapter 5, night, heavy rain, present; play as Haru; the den, the ramen kitchen, the arcade). missions.json:
 * "regions": ["den", "ramen_kitchen", "shotengai"], "start": "den.tetsu_mat", "end": "shotengai.east_exit", "time": "night",
 * "weather": "heavy_rain", "era": "present", "play_as": "haru". The raid state (P6-011) is on in all three regions. The four
 * beats of missions.json and the objectives that carry them (missions.json has no moved_in beats for M41):
 *  1 Flashlights and gas everywhere: the den is being     m41_scroll (collect: start on Tetsu's mat; Tetsu's brief in person,
 *    searched.                                            the two raid exterminators search the den with chest torches and
 *                                                         tanks; take the oath scroll lying on the mat)
 *  2 Carry Tetsu's oath scroll (bulky) and keep Kobu      m41_kobu (scripted: Kobu hides in the dry drain bed by the wet
 *    close.                                               pipe; found within 0.45 m of him, he holds Haru's tail and follows
 *                                                         from then on; the Kujo trap over the drain exit is met on the way),
 *                                                         m41_pipe (reach ramen_kitchen.floor_drain: up the kitchen pipe, the
 *                                                         connector's short way, with the scroll and Kobu close behind)
 *  3 Kitchen full of exterminators; police in the         m41_counter (reach counter_edge: kitchen route 1 "stove run", its
 *    arcade.                                              first leg up the power cord onto counter A, where Obaa Miso hid
 *                                                         by the sink), m41_noren (reach shotengai.ramen_noren: route 1's
 *                                                         way back down off counter A's front at the sink, along the west
 *                                                         wall behind the men, out under the noren), m41_walkway (reach roof_walkway: arcade route E
 *                                                         "roof walkway": east along the north row past officer 2, up the
 *                                                         walkway ladder past officer 1, along the walkway to its east end)
 *  4 Reach the east exit. Cutscene: Tetsu buys time and   m41_exit (reach shotengai.east_exit: off the walkway's end behind
 *    is caught in a Kujo cage.                            Mori and the van), m41_caught (the cutscene M41_caught, straight
 *                                                         after the exit with no step between: Tetsu stays, walks into the
 *                                                         torches, a Kujo cage drops over him and two Kujo staff lift it
 *                                                         into the van; Haru and Kobu at the exit in the rain)
 * Kobu is an escort (P2-029), the scroll a bulky carry with tap jumps only (P6-011): neither route needs a squeeze or a full
 * jump, and every leg is one Kobu can follow (a pole, a ladder, a drop; never a thin line). Optional "Kobu is never spotted."
 * (custom, the script's: a guard's `escort_spotted` keeps `m41_kobu_spotted` for the run; clean at the exit it is marked).
 * Cast: Tetsu in person on his mat for the den beats and in the cutscene; Obaa Miso in person on counter A; Kobu the escort.
 * Ginko is the handler voice and Denki the radio all mission (offscreen). Reward (missions.json, applied by the runtime): 60
 * cheese and aviators_gold in Obaa Miso's shop.
 * Links: the den's kitchen pipe (with the scroll and Kobu close), the kitchen's noren (after the counter step, the same), the
 * den's drain exit is shut by the raid's Kujo trap; no way back.
 */
export const M41_MISSION: MissionDef = {
  id: 'M41',
  title: 'Sirens',
  regions: [DEN_ID, KITCHEN_ID, ARCADE_ID],
  start: { region: DEN_ID, anchor: 'tetsu_mat' },
  variant: { time: 'night', weather: 'heavy_rain', era: 'present' },
  playAs: 'haru',
  raid: [DEN_ID, KITCHEN_ID, ARCADE_ID],
  // The arcade's foot officers carry torches (pooled carrier lights shown from the load, P6-011).
  carriedLights: [ARCADE_ID],
  // Chapter 5 knows the kitchen pipe: its short way up (the long one has a squeeze and a full jump, the scroll allows neither).
  connectorTrip: 'short',
  objectives: [
    { id: M41.scroll, type: 'collect', text: 'Take Tetsu’s oath scroll', hint: 'Press {interact} to take it. With it you only hop: tap {jump}', tip: 'The scroll is heavy. Take it, then plan every jump as a small one.', item: SCROLL_ITEM, marker: 'tetsu_mat', region: DEN_ID },
    { id: M41.kobu, type: 'scripted', text: 'Find Kobu in the dry drain bed', hint: 'Wait for the torches to pass, then go down into the drain bed', tip: 'Do not call him. Wait out the torches, slip down, and he will find you.', marker: 'a_bridge_east', region: DEN_ID, after: [M41.scroll] },
    { id: M41.pipe, type: 'reach', text: 'Take them up the kitchen pipe', hint: 'Walk, do not sneak: Kobu freezes when you sneak', tip: 'Keep Kobu close and the scroll closer. One slow step at a time up the pipe.', anchor: 'floor_drain', radius: 0.35, region: KITCHEN_ID, after: [M41.kobu] },
    { id: M41.counter, type: 'reach', text: 'Climb the cord to Obaa Miso', hint: 'Climb the cord by the sink while the men search the far side', tip: 'Obaa Miso is on the counter, waiting. Do not keep an old woman waiting.', anchor: 'counter_edge', radius: 0.3, region: KITCHEN_ID, after: [M41.pipe] },
    { id: M41.noren, type: 'reach', text: 'Slip out under the noren', hint: 'Drop down by the sink, then keep to the west wall behind the men', tip: 'Hug the west wall, behind the men. The noren is a curtain, not a door.', anchor: 'ramen_noren', radius: 0.5, region: ARCADE_ID, after: [M41.counter] },
    { id: M41.walkway, type: 'reach', text: 'Climb the walkway ladder', hint: 'Cross above the police on the north row. Pass each torch while it faces the far side', tip: 'North row, and wait for each torch to turn. They are slow, so be slower.', anchor: 'roof_walkway', radius: 0.5, region: ARCADE_ID, after: [M41.noren] },
    { id: M41.exit, type: 'reach', text: 'Drop to the east exit', hint: 'Hop the walkway edge with a tap of {jump}. Drop while the torches face away', tip: 'Do not leap blind. Wait until the torches look away, then hop and run.', anchor: 'east_exit', radius: 0.6, region: ARCADE_ID, markerIcon: 'icon_exit_marker_east', after: [M41.walkway] },
    { id: M41.caught, type: 'cutscene', text: 'Watch Tetsu buy you time', cutscene: CUTSCENE, region: ARCADE_ID, after: [M41.exit] },
  ],
  checkpoints: [
    // `face` (P2-133): a restart looks at the next goal. Each load gives the scroll back into the mouth and Kobu behind.
    { id: 'cp_kitchen', region: KITCHEN_ID, anchor: 'floor_drain', done: [M41.scroll, M41.kobu, M41.pipe], face: 'counter_edge', label: 'in the kitchen' },
    { id: 'cp_arcade', region: ARCADE_ID, anchor: 'ramen_noren', done: [M41.scroll, M41.kobu, M41.pipe, M41.counter, M41.noren], face: 'pachinko_front', label: 'under the noren' },
    { id: 'cp_walkway', region: ARCADE_ID, anchor: 'roof_walkway', done: [M41.scroll, M41.kobu, M41.pipe, M41.counter, M41.noren, M41.walkway], face: 'east_exit', label: 'on the walkway' },
  ],
  // P2-172: the places the script judges itself (the trigger audit, harness/bin/triggers.mjs).
  spots: [{ objective: M41.kobu, region: DEN_ID, radius: FIND_RADIUS, note: 'within 0.45 m of Kobu in the dry drain bed at (2.3, -0.1, -0.12), feet within 0.25 m of his height' }],
  // Tetsu briefs Haru on his mat (in person) while she takes the scroll and finds Kobu; Obaa Miso hid on counter A.
  cast: [
    { who: 'tetsu', region: DEN_ID, at: TETSU_AT, face: 'tetsu_mat', during: [M41.scroll, M41.kobu, M41.pipe] },
    { who: 'miso', region: KITCHEN_ID, at: MISO_AT, face: 'counter_edge', during: [M41.counter, M41.noren] },
  ],
  cheese: [
    { id: 'cheese_mat', region: DEN_ID, at: [...CHEESE.mat] },
    { id: 'cheese_counter', region: KITCHEN_ID, at: [...CHEESE.counter] },
    { id: 'cheese_walkway', region: ARCADE_ID, at: [...CHEESE.walkway] },
  ],
  lines: M41_LINE_OBJECTIVES,
  instructions: M41_INSTRUCTIONS,
  optional: { id: NEVER_SPOTTED, text: 'Kobu is never spotted', kind: 'custom', lostKey: SPOTTED_KEY },
  reward: 60,
  travelGate: (link, now) => {
    const withBoth = (): boolean => now.carrying === SCROLL_ID && (!now.escort || (!now.escort.stuck && now.escort.gap <= LINK_GAP));
    // Up the den's pipe once Kobu is found, with the scroll in the mouth and Kobu close behind.
    if (link.via === 'kitchen_pipe') return now.done.includes(M41.kobu) && withBoth();
    // Out under the noren after the counter leg, the same.
    if (link.via === 'noren_doorway') return now.done.includes(M41.counter) && withBoth();
    return false;
  },
  barkers: ['exterminator', 'officer', 'mori'],
  onEvent: (e, api) => {
    if (e.type === NEVER_SPOTTED) api.markOptional(NEVER_SPOTTED);
  },
  script: createM41Script,
};
