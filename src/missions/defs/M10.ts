import { COOK_SPAWN, DISH_ID, GRADE_A, M10 } from '../m10/data';
import { createM10Script, FINALE_ID, M10_INSTRUCTIONS, M10_LINE_OBJECTIVES } from '../m10/script';
import type { MissionDef } from '../runtime/def';

/**
 * M10 "Sakazuki" (chapter 1 finale, night, clear, present; play as Haru; the den, the den to kitchen pipe, Hotaru Ramen's
 * kitchen). The four beats of missions.json and the objectives that carry them:
 *  1 Ginko: tonight is your sakazuki. Gather a candle     m10_pipe (start at den.tetsu_mat, Ginko's brief by the mat; across
 *    stub, a drop of the cook's sake and a pinch of salt    the hub's crate lid and up the kitchen pipe connector, done at the
 *    from the kitchen (Obaa Miso has the rice)              kitchen's floor_drain), m10_candle (scripted: Take the candle stub
 *                                                           by the back door's clogs), m10_salt (scripted: Take a pinch from the
 *                                                           morishio dish on the spice shelf's low board: kitchen route 1, up
 *                                                           the cord, along counter A, a jump and a grab onto the board)
 *  2 The night cook is drinking at the counter: take     m10_sake (scripted: the cook sits on his stool at counter B, looks
 *    the sake drop from his cup's rim                       down at his cup, swivels round to the radio now and then; up the
 *                                                           empty stool beside him and onto the counter while he looks away,
 *                                                           Take a drop at the cup's rim)
 *  3 Cook the Sake Rice Ball (season, plate)             m10_home (scripted: down the drain (open once the sake is taken),
 *                                                           the connector, the den; Obaa Miso's first stove line), m10_cook
 *                                                           (cook the Sake Rice Ball at her stove: the cook spot opens the
 *                                                           minigame, her season and plate tips show the first time)
 *  4 Ceremony cutscene: Tetsu pours the sake, gives      m10_mat (reach den.tetsu_mat: Tetsu sits on his mat, Ginko beside
 *    Haru the gold chain. Above, Mori finds a chewed        it), m10_end (talk: the ceremony and closing lines, a placeholder
 *    capsule                                                the finale cutscene task P2-035 replaces)
 * Start: den.tetsu_mat. End: den.tetsu_mat. Time night, weather clear (missions.json).
 *
 * Optional "Grade A rice ball." (custom): a cook graded A or S is kept for the run (`host.keep`) and marked at the end. Reward
 * (missions.json, applied by the runtime): 50 cheese, gold_chain and sake_rice_ball unlocked, rank courier. Links: the den's
 * kitchen pipe leads up until the sake is taken; the kitchen's drain leads down only once it is.
 */
export const M10_MISSION: MissionDef = {
  id: 'M10',
  title: 'Sakazuki',
  regions: ['den', 'ramen_kitchen'],
  start: { region: 'den', anchor: 'tetsu_mat' },
  variant: { time: 'night', weather: 'clear', era: 'present' },
  objectives: [
    { id: M10.pipe, type: 'reach', text: 'Climb the pipe up to the ramen kitchen', anchor: 'floor_drain', radius: 0.35, region: 'ramen_kitchen' },
    { id: M10.candle, type: 'scripted', text: 'Take the candle stub by the back door', hint: 'Press {interact} at the candle', marker: 'm10_candle', region: 'ramen_kitchen', after: [M10.pipe] },
    { id: M10.salt, type: 'scripted', text: 'Climb to the spice shelf for a pinch of salt', hint: 'Up the cord by the sink, then jump to the shelf', marker: 'm10_salt', region: 'ramen_kitchen', after: [M10.candle] },
    {
      id: M10.sake,
      type: 'scripted',
      text: "Take a drop from the cook's cup while he looks away. If he sees you, hide",
      hint: 'Jump onto the empty stool, then onto the counter',
      marker: 'm10_cup',
      region: 'ramen_kitchen',
      after: [M10.salt],
    },
    { id: M10.home, type: 'scripted', text: 'Take the offerings home: down the drain', marker: 'floor_drain', region: 'ramen_kitchen', after: [M10.sake] },
    { id: M10.cook, type: 'cook', text: "Cook the Sake Rice Ball at Obaa Miso's stove", hint: 'Press {interact} at the stove', dish: DISH_ID, marker: 'stove', region: 'den', after: [M10.home] },
    { id: M10.mat, type: 'reach', text: "Go to Tetsu-san's mat", anchor: 'tetsu_mat', radius: 0.6, region: 'den', after: [M10.cook] },
    { id: M10.end, type: 'talk', text: 'The sakazuki', dialogue: FINALE_ID, auto: true, region: 'den', after: [M10.mat] },
  ],
  checkpoints: [
    // `face` (P2-133): a restart looks at the next goal.
    { id: 'cp_kitchen', region: 'ramen_kitchen', anchor: 'floor_drain', done: [M10.pipe], face: 'm10_candle' },
    // In the shade of counter A's west half, the stools and the cook across the room.
    { id: 'cp_salt', region: 'ramen_kitchen', anchor: 'm10_shade', done: [M10.salt], face: 'm10_cook_seat' },
    { id: 'cp_den', region: 'den', anchor: 'a_pipe_out', done: [M10.home], face: 'stove' },
  ],
  // Three wedges: on Denki's bench (the den's bench hop, on the way from the mat to the pipe), on the range's steel back
  // shelf (kitchen route 1's hop from the salt board) and on top of the pantry sacks by the radio (climb the burlap).
  cheese: [
    { id: 'cheese_bench', region: 'den', at: [4.2, 0.23, -1.72] },
    { id: 'cheese_back_shelf', region: 'ramen_kitchen', at: [-0.18, 1.27, -1.935] },
    { id: 'cheese_sacks', region: 'ramen_kitchen', at: [1.95, 0.5, 1.72] },
  ],
  lines: M10_LINE_OBJECTIVES,
  instructions: M10_INSTRUCTIONS,
  optional: { id: GRADE_A, text: 'Grade A rice ball', kind: 'custom' },
  reward: 50,
  travelGate: (link, now) => {
    // Up the den's pipe while the sake is still to take; down the kitchen's drain once it is taken.
    if (link.via === 'kitchen_pipe') return !now.done.includes(M10.sake);
    if (link.via === 'floor_drain') return now.done.includes(M10.sake);
    return true;
  },
  // P2-134: the script spawns the night cook: his bark portrait is preloaded with the dialogue portraits.
  barkers: [COOK_SPAWN.archetype],
  onEvent: (e, api) => {
    if (e.type === GRADE_A) api.markOptional(GRADE_A);
  },
  script: createM10Script,
};
