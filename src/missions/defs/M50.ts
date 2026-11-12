import { ALL_CHEESE, ARCADE_ID, CHEESE, DEN_ID, ENDING_CUTSCENE, GINKO_AT, M50, ROOFS_ID, TALK_LENS, TETSU_AT } from '../m50/data';
import { createM50Script, M50_INSTRUCTIONS, M50_LINE_OBJECTIVES } from '../m50/script';
import type { MissionDef } from '../runtime/def';

/**
 * M50 "Oath of the Gutter" (chapter 5, day, clear, present; play as Haru; the arcade, the rooftops, then the den). The morning after
 * the typhoon: a relaxed courier run (a thank you note to Karasu). missions.json: "regions": ["shotengai", "rooftops", "den"],
 * "start": "shotengai.ramen_noren", "end": "den.tetsu_mat", "time": "day", "weather": "clear", "era": "present", "play_as": "haru".
 * The beats of missions.json and the objectives that carry them:
 *  1 Daylight, cleanup crews, puddles shining.            all of the run (`morning: ['shotengai', 'rooftops']`: the washed dressing,
 *                                                         the sweeper and the shopkeeper work their routes and never chase);
 *                                                         the opening lines at m50_kobu, the arcade line at m50_arcade
 *  2 A relaxed final courier run across the arcade and    m50_kobu (talk at morning_kobu, Kobu in person), m50_arcade (reach
 *    the rooftops; Karasu, Denki and Kobu cameos.         e_ladder, the arcade floor east), m50_walkway (reach rooftops.ladder_top:
 *                                                         route E, the walkway ladder and the link at roof_walkway), m50_denki
 *                                                         (talk at morning_denki, Denki in person), m50_nest (talk at karasu_nest:
 *                                                         route A of the roofs, the note and the bottle cap, Karasu in person),
 *                                                         then m50_home (the story cut: a fade under the loading screen to the den)
 *  3 Back in the den: Tetsu hands his haori to Ginko;     m50_mat (reach den.tetsu_mat, Ginko and Tetsu in person at the mat),
 *    Haru is named wakagashira.                           m50_ending (the cutscene CH5_end: its s4 and s5)
 *  moved_in (M45, M47) The clan shares Miso's Oath        m50_ending (CH5_end s2, cutscene_den, and s3, cutscene_ledger);
 *    Feast; Ginko says the ledger reached old Kurosawa.   oath_feast is unlocked by the moved_in reward (`missionRewards`)
 *  4 Credits.                                             the end of CH5_end (`cardsAfterResults`; the ending task P6-040)
 * Optional "Find all three hidden cheeses one last time." (custom, m50_all_cheese: the script marks it on the third wedge, each kept
 * over restarts; the results screen evaluates it). Reward (missions.json, applied by the runtime): 100 cheese, rank wakagashira and
 * oath_feast. Cast: Kobu at morning_kobu, Denki at morning_denki, Karasu is the roofs' own perched crow at his dish; Ginko is a
 * handler voice on the run and in person in the den. A catch is only a sprint into the crew's feet (`crewFootCatch`). The music:
 * mus_epilogue_courier (`MISSION_BEDS`).
 */
export const M50_MISSION: MissionDef = {
  id: 'M50',
  title: 'Oath of the Gutter',
  regions: [ARCADE_ID, ROOFS_ID, DEN_ID],
  start: { region: ARCADE_ID, anchor: 'ramen_noren' },
  variant: { time: 'day', weather: 'clear', era: 'present' },
  playAs: 'haru',
  morning: [ARCADE_ID, ROOFS_ID],
  barkers: ['sweeper', 'shopkeeper'],
  // The roofs' day crows would stoop at Haru on a relaxed run: only Karasu is up there this morning.
  removeActors: ['crow_a', 'crow_b'],
  // P6-040: Tetsu home after the typhoon, older and at peace (the ceremony's lines and the rank card).
  portraits: { tetsu: 'portrait_tetsu_elder_peace' },
  cast: [
    { who: 'kobu', region: ARCADE_ID, at: 'morning_kobu' },
    { who: 'denki', region: ROOFS_ID, at: 'morning_denki' },
    { who: 'tetsu', region: DEN_ID, at: [...TETSU_AT], yaw: Math.PI, during: [M50.mat] },
    { who: 'ginko', region: DEN_ID, at: [...GINKO_AT], yaw: -1.9, during: [M50.mat] },
  ],
  objectives: [
    { id: M50.kobu, type: 'talk', text: 'Meet Kobu by the shutters', hint: 'Walk over to Kobu and press {interact}. There is no hurry today', dialogue: 'M50_kobu', anchor: 'morning_kobu', radius: 0.6, prompt: 'Talk', lens: TALK_LENS, region: ARCADE_ID },
    { id: M50.arcade, type: 'reach', text: 'Walk the arcade to the ladder', hint: 'Go east past the crew. Sneak or walk near their feet', tip: 'The crew are busy. Just keep out from under their boots.', anchor: 'e_ladder', radius: 0.7, region: ARCADE_ID, after: [M50.kobu] },
    { id: M50.walkway, type: 'reach', text: 'Climb up to the roofs', hint: 'Climb the ladder rail, then go east along the walkway to the far end', anchor: 'ladder_top', radius: 0.6, region: ROOFS_ID, after: [M50.arcade] },
    { id: M50.denki, type: 'talk', text: 'Find Denki on the roof', hint: 'Walk over to Denki on this roof and press {interact}', dialogue: 'M50_denki', anchor: 'morning_denki', radius: 0.6, prompt: 'Talk', lens: TALK_LENS, region: ROOFS_ID, after: [M50.walkway] },
    { id: M50.nest, type: 'talk', text: 'Give Karasu the note', hint: 'Climb the crates, walk the laundry line and the pipe to his dish. Press {interact}', tip: 'Crates, then the line, then the pipe. Karasu will wait. He has nowhere better.', dialogue: 'M50_karasu', cutscene: 'M50_karasu', anchor: 'karasu_nest', radius: 0.7, prompt: 'Give the note', lens: TALK_LENS, region: ROOFS_ID, after: [M50.denki] },
    { id: M50.home, type: 'scripted', text: 'Watch the morning, then go home', region: DEN_ID, after: [M50.nest] },
    { id: M50.mat, type: 'reach', text: 'Go to Tetsu’s mat', hint: 'Walk to the mat. The clan is waiting', anchor: 'tetsu_mat', radius: 0.7, region: DEN_ID, after: [M50.home] },
    { id: M50.ending, type: 'cutscene', text: 'Watch the oath', cutscene: ENDING_CUTSCENE, region: DEN_ID, after: [M50.mat] },
  ],
  checkpoints: [
    { id: 'cp_ladder', region: ARCADE_ID, anchor: 'e_ladder', done: [M50.kobu, M50.arcade], face: 'e_landing', label: 'at the walkway ladder' },
    { id: 'cp_roofs', region: ROOFS_ID, anchor: 'ladder_top', done: [M50.kobu, M50.arcade, M50.walkway], face: 'laundry_roof', label: 'up on the roofs' },
    { id: 'cp_laundry', region: ROOFS_ID, anchor: 'laundry_roof', done: [M50.kobu, M50.arcade, M50.walkway, M50.denki], face: 'karasu_nest', label: 'under the laundry' },
  ],
  // P2-172: the places the script judges itself (the trigger audit, harness/bin/triggers.mjs).
  spots: [
    { objective: M50.home, region: ROOFS_ID, at: 'karasu_nest', radius: null, note: 'judged by the story: done when the den has loaded under the story cut (Haru’s last line, a beat of quiet, the fade); never a walk' },
  ],
  cheese: [
    { id: 'cheese_umbrella', region: ARCADE_ID, at: [...CHEESE.umbrella] },
    { id: 'cheese_window', region: ARCADE_ID, at: [...CHEESE.window] },
    { id: 'cheese_futon', region: ROOFS_ID, at: [...CHEESE.futon] },
  ],
  lines: M50_LINE_OBJECTIVES,
  instructions: M50_INSTRUCTIONS,
  optional: { id: ALL_CHEESE.id, text: ALL_CHEESE.text, kind: 'custom' },
  reward: 100,
  // The only way between regions is the arcade's walkway up to the roofs; the den is reached by the story cut, never by a link.
  travelGate: (link) => link.via === 'roof_walkway' && link.to === ROOFS_ID,
  onEvent: (e, api) => {
    if (e.type === ALL_CHEESE.id) api.markOptional(ALL_CHEESE.id);
  },
  script: createM50Script,
};
