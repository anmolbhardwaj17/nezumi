import { CLOCK_SECONDS, DRAIN, FLOOD_CUTSCENE, FLOOD_SPARE, M28, RETRY_LEFT, SHRINE_DELIVER, SPARE_SECONDS } from '../m28/data';
import { createM28Script, m28DenWarm, M28_LINE_OBJECTIVES } from '../m28/script';
import { WATER_TOOK } from '../runtime/retry';
import type { MissionDef } from '../runtime/def';

/**
 * M28 "Flood Night" (chapter 3, night, storm, era past: the second flashback; play as young Tetsu; the den, the back alley
 * only in the flood scene). Its fresh start opens on the "Thirty years ago" card (P4-010) and plays in the sepia past look of
 * the den's flood night (P4-026). The beats of missions.json and the objectives that carry them:
 *  1 Water rises in the den on a visible clock               m28_flood (timer, 4:30, the den's rising water driven from it:
 *                                                            0 to 0.45 m, `water:rise`; its clock shows beside every pup
 *                                                            objective; timer_half at 2:15; the opening narration and young
 *                                                            Tetsu's "Pups, to me!" under m28_pup1; optional_goal)
 *  2 Carry 4 pups one by one to the high shrine shelf        m28_pup1, m28_pup2, m28_pup3 (deliver: a pup carried by the scruff
 *    (carry, basic swimming)                                 set down on the shrine dais, the deliver spot m28_shrine_shelf;
 *                                                            the pups lie by the start's nest, on Miso's stall, up on the third
 *                                                            jar shelf (the pantry shelf run's far end) and on Tetsu's mat, and
 *                                                            float once the water reaches them; the flood boards lead out of the
 *                                                            water; swim_hint, stamina_low, pup_saved_1 to _3, the pups' barks)
 *  3 The kitten cries from the alley; a dogcatcher van       m28_drain (scripted: the cry through the grate, kitten_cry; swim
 *    arrives                                                 into the drain's mouth toward it: its current pours in faster than
 *                                                            any swim and throws him back, drain_current; the van pulls up over
 *                                                            the grate: engine, door, a headlight pass through the bars,
 *                                                            van_arrives)
 *  4 Only one can be reached in time. The last pup is in     m28_last (deliver: the last pup swept into the water by the drain,
 *    the water. Cutscene: the dogcatcher takes the basket    last_pup_adrift; set down on the dais the flood clock stops),
 *                                                            m28_end (cutscene M28_flood, P4-033, cutscene_basket: the den
 *                                                            grate in the van's lights, the dogcatcher's van in the alley's
 *                                                            mouth, the basket lifted off the stoop, the van gone, young
 *                                                            Tetsu on the dais; the basket's lines and old Tetsu's closing
 *                                                            narration play from its shots; a skip still completes it)
 *  moved in (M06): the first mission timer                   m28_flood: 0 with pups left fails "The water took them"
 *                                                            (`WATER_TOOK`) and restarts at the last checkpoint with that
 *                                                            checkpoint's clock and water level
 *                                                            (at least `RETRY_LEFT` 60 s left: no restart loop)
 * Start: den.spawn_nest. End: den.shrine. Time night, weather storm, era past, play as young_tetsu (missions.json): no gadget,
 * no throwable, no cosmetic on him (`meta/loadout.ts`); Haru is back on the first load after the run.
 *
 * Optional "Save the pups with 30 s to spare." (custom: the script's raw `flood_spare` when the fourth pup is set down with
 * 30 s or more on the clock). Reward (missions.json, applied by the runtime): 40 cheese.
 * Links: the drain's mouth leads to the alley, but no link opens during the run (the current throws a swimmer back first).
 */
export const M28_MISSION: MissionDef = {
  id: 'M28',
  title: 'Flood Night',
  regions: ['den', 'back_alley'],
  start: { region: 'den', anchor: 'spawn_nest' },
  variant: { time: 'night', weather: 'storm', era: 'past' },
  playAs: 'young_tetsu',
  objectives: [
    { id: M28.pup1, type: 'deliver', text: 'Carry a pup up to the shrine', hint: 'Pick it up by the scruff. Follow the boards up before the water rises', at: SHRINE_DELIVER, marker: 'shrine', region: 'den' },
    { id: M28.pup2, type: 'deliver', text: 'Carry the next pup up to the shrine', hint: 'Go over the drawer chest on the boards', at: SHRINE_DELIVER, marker: 'shrine', region: 'den', after: [M28.pup1] },
    { id: M28.pup3, type: 'deliver', text: 'Carry the third pup up to the shrine', hint: 'Climb the pantry board and walk the jar shelves: high and dry', at: SHRINE_DELIVER, marker: 'shrine', region: 'den', after: [M28.pup2] },
    { id: M28.drain, type: 'scripted', text: 'Swim to the drain', hint: 'Find the drain mouth at the end of the basin. The kitten is crying in the alley', marker: 'm28_drain', region: 'den', after: [M28.pup3] },
    { id: M28.last, type: 'deliver', text: 'Save the last pup in the water', hint: 'Swim to it, then up the boards to the shrine', at: SHRINE_DELIVER, marker: 'shrine', region: 'den', after: [M28.drain] },
    // P4-033: the flood scene (it loads the past alley inside the mission and comes back to the den; a skip still completes it).
    { id: M28.end, type: 'cutscene', text: 'Watch the flood night', cutscene: FLOOD_CUTSCENE, region: 'den', after: [M28.last] },
    // Beat 1 (moved in from M06): the flood clock. Listed after the pups so the tracker shows a pup with the clock beside it.
    { id: M28.flood, type: 'timer', text: 'Keep ahead of the rising water', timerIcon: 'icon_flood_timer', seconds: CLOCK_SECONDS, onExpire: 'fail', failReason: WATER_TOOK, retryLeft: RETRY_LEFT, region: 'den' },
  ],
  checkpoints: [
    // `face` (P2-133): a restart on the dais looks down the board into the den. `clock`: a debug start here has run this long.
    { id: 'cp_pups', region: 'den', anchor: 'shrine', done: [M28.pup1, M28.pup2], face: 'm28_board_foot', clock: 95 },
    { id: 'cp_drain', region: 'den', anchor: 'shrine', done: [M28.pup1, M28.pup2, M28.pup3, M28.drain], face: 'm28_board_foot', clock: 190 },
  ],
  // P2-172: the places the script judges itself (the trigger audit, harness/bin/triggers.mjs).
  spots: [
    { objective: M28.drain, region: 'den', at: 'm28_drain', radius: DRAIN.radius, note: `swimming in the drain's current at its mouth for ${DRAIN.tryFor} s (or within the radius of the mouth) after the kitten's cry; the van then pulls up and the beat ends` },
  ],
  // Three wedges off the way: on the matchbox chest's top at its north end (by the pier, off the boards' crossing), on Denki's
  // bench in the east room (a jump down off the third jar shelf), on the dais behind the shrine's west candle.
  cheese: [
    { id: 'cheese_chest', region: 'den', at: [-0.85, 0.474, 0.8] },
    { id: 'cheese_bench', region: 'den', at: [3.92, 0.3, -1.74] },
    { id: 'cheese_shrine', region: 'den', at: [-2.36, 0.7, -1.74] },
  ],
  lines: M28_LINE_OBJECTIVES,
  optional: { id: FLOOD_SPARE.id, text: `Save the pups with ${SPARE_SECONDS} s to spare`, kind: 'custom' },
  reward: 40,
  // P4-050: the pups are carry props built in the script's setup right after the load: their four looks are meshed behind the
  // loading screen (the den's past night build lists them in `prebuildRats`). No AI human in play: the dogcatcher is only
  // heard; in the flood scene he is a cast human in the alley.
  // P4-078: the boards, the drain's foam and the pups the script lays after the card are drawn in the den load's warm up (and
  // held), so the set up frame compiles nothing.
  runtimeActors: { den: { warm: m28DenWarm } },
  travelGate: () => false,
  onEvent: (e, api) => {
    if (e.type === FLOOD_SPARE.id) api.markOptional(FLOOD_SPARE.id);
  },
  script: createM28Script,
};
