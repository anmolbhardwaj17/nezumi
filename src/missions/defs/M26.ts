import { CHEESE, DRAIN_RADIUS, KEEP, LOCKERS_RADIUS, M26, MORI_LOCKER_AT, PAGE_ITEM, PAGE_TAKE_RADIUS, PAGE_WHOLE, SENTO_ID } from '../m26/data';
import { createM26Script, M26_INSTRUCTIONS, M26_LINE_OBJECTIVES } from '../m26/script';
import type { MissionDef } from '../runtime/def';

/**
 * M26 "Steam" (chapter 3, night, clear, present; play as Haru; the sento, Matsu-no-yu). Inspector Mori bathes every Thursday:
 * the page of his notebook with his notes on the evidence room is in locker 12.
 * The four beats of missions.json (and the moved in M15 wake meter and M21 slippery floor) and the objectives that carry them:
 *  1 Steam cuts everyone's vision; wet tiles make you   m26_lockers (reach sento.lockers: in front of locker 12's door; through
 *    slide; bathers' feet everywhere. Moved in (M15):   the noren, past the bather dozing on the bench (the first sleeping
 *    sleeping bathers are the first sleeping humans     human: his wake meter fills with noise, snores mask; bather_sleeping,
 *    (wake meter); (M21) wet tiles are the first        bather_stirring, bather_snore, bather_waking) and the attendant
 *    slippery floor                                     scrubbing the lockers' lane (bather_feet); over the locker tops or
 *                                                       along the floor). The bath hall's steam and wet tiles are on the way
 *                                                       out (m26_drain: steam_cover, wet_tiles, bather_hot): the steam
 *                                                       volumes cut sight on their cycles, the wet tiles slip a gallop stop
 *  2 Squeeze into locker 12 through the ventilation    m26_slit (scripted: into the box through the 9 cm slit at the foot of
 *    slit                                               its door, the squeeze; inside_locker)
 *  3 Gnaw out the notebook page slowly so it does not  m26_page (scripted: the delicate page `mori_page` by slow gnaw (taps:
 *    tear (slow gnaw mode)                              the tear meter; gnaw_too_fast), then Take it: in the teeth
 *                                                       (page_taken). Half out, Mori gets up for his locker with a fair
 *                                                       warning (mori_leaving): the window to get out first)
 *  4 Escape down the drain channel                      m26_out (scripted: out of the box before Mori opens it; still in it
 *                                                       when he does, he finds the rat: caught), m26_drain (reach
 *                                                       sento.drain_channel: through the glass door into the steam and over
 *                                                       the wet tiles, down the drain channel slide into the sump),
 *                                                       m26_end (talk, auto: the end talk, Ginko's "Not one tear" when earned)
 * Start: sento.entrance_shoes. End: sento.drain_channel. Time night, weather clear, era present, play as Haru (missions.json).
 *
 * The page holds the four digit evidence room code: the save's `codes.evidence_room` (drawn once per save,
 * `MissionScriptHost.secretCode`), written on the page in the game (the region's staging); M35 opens the evidence room with it.
 * Optional "Take the page without tearing it." (custom: the script's raw `page_whole` when the page comes out whole, again at
 * the end talk; kept over restarts). Reward (missions.json, applied by the runtime): 45 cheese. No links (the sento's are stubs).
 */
export const M26_MISSION: MissionDef = {
  id: 'M26',
  title: 'Steam',
  regions: [SENTO_ID],
  start: { region: SENTO_ID, anchor: 'entrance_shoes' },
  variant: { time: 'night', weather: 'clear', era: 'present' },
  playAs: 'haru',
  objectives: [
    { id: M26.lockers, type: 'reach', text: 'Find locker 12 in the changing room', hint: 'Go to locker 12: bottom row, sixth from the west. Sneak: the dozing bather wakes to noise', tip: 'Count lockers from the west wall, and keep off the wet tiles. Wet means noisy.', anchor: 'lockers', radius: LOCKERS_RADIUS, region: SENTO_ID },
    { id: M26.slit, type: 'scripted', text: 'Squeeze into locker 12', hint: 'Push into the slit at the foot of its door', tip: 'It is a tight fit. Go straight in, no wriggling, and stay low.', marker: 'lockers', region: SENTO_ID, after: [M26.lockers] },
    { id: M26.page, type: 'scripted', markerIcon: 'icon_notebook_page', text: 'Ease the page out of the notebook', hint: 'Tap {gnaw} slowly. A full tear meter rips the page', tip: 'Tap, wait, tap. Rush the tear and the whole page goes with a noise.', marker: 'locker_12_inside', region: SENTO_ID, after: [M26.slit] },
    { id: M26.out, type: 'scripted', text: 'Get out before Mori opens it', hint: 'Crawl back out through the slit', tip: 'He is coming for the locker. Do not admire the notebook, back out now.', marker: 'lockers', region: SENTO_ID, after: [M26.page] },
    { id: M26.drain, type: 'reach', text: 'Escape down the bath hall drain', hint: 'Go through the steam. Wet tiles slide: no sharp turns', tip: 'The steam hides you, but the tiles do not forgive. Straight lines, Haru.', anchor: 'drain_channel', radius: DRAIN_RADIUS, region: SENTO_ID, after: [M26.out] },
    // P7-180: the outro (M26_outro.json) plays the end talk with faces in frame, then the fade to the results.
    { id: M26.end, type: 'cutscene', text: 'Listen to Ginko', cutscene: 'M26_outro', region: SENTO_ID, after: [M26.drain] },
  ],
  checkpoints: [
    // `face` (P2-133): a restart looks at the next goal. In front of locker 12; then, the page in the teeth, out of the box
    // again facing the glass door (Mori gets up for his locker again).
    { id: 'cp_lockers', region: SENTO_ID, anchor: 'lockers', done: [M26.lockers] },
    { id: 'cp_page', region: SENTO_ID, anchor: 'lockers', done: [M26.lockers, M26.slit, M26.page], face: 'changing_room' },
  ],
  // P2-172: the places the script judges itself (the trigger audit, harness/bin/triggers.mjs).
  spots: [
    { objective: M26.slit, region: SENTO_ID, at: 'locker_12_inside', radius: null, note: "a box, not a zone: done when the feet are inside locker 12's box (through the slit's squeeze)" },
    { objective: M26.page, region: SENTO_ID, at: 'locker_12_inside', radius: PAGE_TAKE_RADIUS, prompt: 'Take the page', note: 'the gnawed page lies loose on the box floor by the door: the Take prompt (an empty mouth)' },
    { objective: M26.out, region: SENTO_ID, at: 'lockers', radius: null, note: `a line, not a zone: done when the feet are out on the boards past the slit's outer mouth (Mori comes to ${MORI_LOCKER_AT.map((n) => n.toFixed(2)).join(', ')})` },
  ],
  // Three wedges off the way: on the hot water pipe (route A, past the locker tops), behind the massage chair, on the bath's
  // bucket stack (route B's hops).
  cheese: [
    { id: 'cheese_pipe', region: SENTO_ID, at: [...CHEESE.pipe] },
    { id: 'cheese_massage', region: SENTO_ID, at: [...CHEESE.massage] },
    { id: 'cheese_buckets', region: SENTO_ID, at: [...CHEESE.buckets] },
  ],
  lines: M26_LINE_OBJECTIVES,
  instructions: M26_INSTRUCTIONS,
  optional: { id: PAGE_WHOLE.id, text: 'Take the page without tearing it', kind: 'custom', lostKey: KEEP.torn },
  reward: 45,
  // The page is held all the way to the drain (no Drop).
  holdCarry: [PAGE_ITEM],
  travelGate: () => false,
  onEvent: (e, api) => {
    if (e.type === PAGE_WHOLE.id) api.markOptional(PAGE_WHOLE.id);
  },
  script: createM26Script,
};
