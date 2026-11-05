import { ALL_SAFE, DRAIN, FLOOD_CUTSCENE, HOME, lineTogether, M16, PEST_SPAWNS } from '../m16/data';
import { createM16Script, FINALE_ID, M16_INSTRUCTIONS, M16_LINE_OBJECTIVES } from '../m16/script';
import type { MissionDef } from '../runtime/def';
import { PUPS_LOST } from '../runtime/retry';

/**
 * M16 "White Vans" (chapter 2, dusk, clear, present; play as Haru; the back alley, then the den).
 * The four beats of missions.json and the moved in den beat, and the objectives that carry them:
 *  1 Exterminators lay bait and spray gas clouds that      m16_alley (start at back_alley.street_end, the Kujo van at the
 *    drift (hazard zones; hold your breath with stamina)    mouth: up the alley to the nests, m16_nests; two exterminators
 *                                                          walk their lanes and kneel at the bait spots, each puff over a box
 *                                                          drifts as a gas cloud: in it Haru holds his breath on stamina)
 *  2 Gather 4 pups; they follow your squeak and wait       m16_gather (scripted: every pup that is not lost is in the line;
 *    when you stop                                         a squeak calls the pups within 6 m, they follow in a line, sneaking
 *                                                          or standing still sits them; a pup in gas runs back to its nest,
 *                                                          a pup an exterminator catches is lost to the van)
 *  3 Avoid the sprayer and his flashlight; van headlights  m16_drain (scripted: at the drain's mouth, m16_drain_mouth, with
 *    sweep the alley                                       the line close behind; the sprayer walks the south lane with his
 *                                                          chest torch, the van's headlights sweep the east half)
 *  4 Reach the drain entrance and the den                  m16_den (reach den.drain_exit: down the drain, which opens only
 *                                                          with the line together), m16_home (scripted: at Haru's nest,
 *                                                          den.spawn_nest, with every pup that came close by)
 *  moved in from M13 and M14: back in the den, Tetsu        m16_end (talk, auto: the home talk at the nest, Ginko's "All
 *    watches the rescued pups sleep and tells the story     four", Kobu's "Are they safe?"), m16_flood (the cutscene
 *    of the old flood (foreshadowing)                      M16_flood, P3-032: the pups asleep in the east nests, Tetsu's
 *                                                          flood story by his mat, Obaa Miso's Onigiri Bite; a pup lost:
 *                                                          no count, "One bed is empty")
 * Start: back_alley.street_end. End: den.spawn_nest (m16_home). Time dusk, weather clear (missions.json).
 *
 * Pup rules (GAME.md "Chapter 2 systems"): a gassed pup runs home (gather it again), a grabbed one is lost, and the mission
 * fails only when all four are lost (`pups_all_lost`, the toast "The van took every pup"). A catch of Haru himself is the
 * usual caught flow. A restart in the alley puts all four back in their nests; a restart in the den keeps the ones lost.
 * Optional "All four pups safe." (custom, decided at the nest by the script). Reward (missions.json, applied by the runtime):
 * 40 cheese and the knit scarf in Obaa Miso's shop; the moved in Onigiri Bite recipe.
 * Links: only the alley's drain to the den (gated on the pups); the den has no way back.
 */
export const M16_MISSION: MissionDef = {
  id: 'M16',
  title: 'White Vans',
  regions: ['back_alley', 'den'],
  start: { region: 'back_alley', anchor: 'street_end' },
  variant: { time: 'dusk', weather: 'clear', era: 'present' },
  objectives: [
    { id: M16.alley, type: 'reach', text: 'Slip up the alley to the pups’ nests', hint: 'Keep out of the gas: holding your breath uses stamina', tip: 'Do not fight the gas, Haru. Wait for it to thin, then cross on one breath.', anchor: 'm16_nests', radius: 0.8, region: 'back_alley' },
    { id: M16.gather, type: 'scripted', text: 'Gather the four pups', hint: 'Press {squeak} near a nest. Stop and they sit and wait', tip: 'Squeak at each nest. A pup you leave behind sits down, so go back for it.', marker: 'pup_nest_3', region: 'back_alley', after: [M16.alley] },
    { id: M16.drain, type: 'scripted', text: 'Lead the pups to the drain', hint: 'Keep them out of his torch. Pups cannot climb', tip: 'Watch the sprayer, not the drain. Move the line when his light swings away.', marker: 'drain_entrance', region: 'back_alley', after: [M16.gather] },
    { id: M16.den, type: 'reach', text: 'Take the pups down the drain', tip: 'Do not sprint. The pups trail behind, and a long line is an easy line to lose.', anchor: 'drain_exit', radius: 0.6, region: 'den', after: [M16.drain] },
    { id: M16.home, type: 'scripted', text: 'Bring the pups home to your nest', hint: 'Go through the drawer slot', tip: 'Count them as they pass the slot. Four in, then I can stop worrying.', marker: 'spawn_nest', region: 'den', after: [M16.den] },
    { id: M16.end, type: 'talk', text: 'Listen to Ginko', dialogue: FINALE_ID, auto: true, region: 'den', after: [M16.home] },
    // P3-032: the den scene (replaces the composed placeholder's flood story and onigiri lines). A skip still completes it.
    { id: M16.flood, type: 'cutscene', text: 'Listen to Tetsu’s flood story', cutscene: FLOOD_CUTSCENE, region: 'den', after: [M16.end] },
  ],
  checkpoints: [
    // `face` (P2-133): a restart looks at the next goal. In the alley all four pups are back in their nests.
    { id: 'cp_nests', region: 'back_alley', anchor: 'm16_nests', done: [M16.alley], face: 'pup_nest_1', label: 'by the nests' },
    // P4-062: the four pups gathered: by the drain with the line behind (the script spawns them following). A catch on the way
    // to the drain no longer repeats the whole gather.
    { id: 'cp_line', region: 'back_alley', anchor: 'm16_line', done: [M16.gather], face: 'm16_drain_mouth', label: 'by the drain, pups in line' },
    { id: 'cp_den', region: 'den', anchor: 'drain_exit', done: [M16.den], face: 'shop_stall', label: 'home in the den' },
  ],
  // P2-172: the places the script judges itself (the trigger audit, harness/bin/triggers.mjs).
  spots: [
    { objective: M16.gather, region: 'back_alley', radius: null, note: 'judged by the pups: every pup that is not lost in the line (P3-016 counts)' },
    { objective: M16.drain, region: 'back_alley', at: DRAIN.at, radius: DRAIN.radius, note: 'at the drain mouth with the line within 3 m behind' },
    { objective: M16.home, region: 'den', at: HOME.at, radius: HOME.haru, note: 'at spawn_nest, every pup that came in the line within 1.9 m (through the drawer slot)' },
  ],
  // Three wedges off the pups' floor: on AC1's top (the AC stack at the west end: up from the arcade's back landing), on the
  // steel meter box's top by the gas meters' nest (a hop up), and on the kitchen's back stoop at its west end, by the broom (a hop up).
  // P4-074: Kobu and Ginko wait at Haru's nest for the pups (the end talk is said in person).
  cast: [
    { who: 'kobu', region: 'den', at: 'cast_nest_a', face: 'spawn_nest', during: [M16.home, M16.end, M16.flood] },
    { who: 'ginko', region: 'den', at: 'cast_nest_b', face: 'spawn_nest', during: [M16.home, M16.end, M16.flood] },
  ],
  cheese: [
    { id: 'cheese_ac1', region: 'back_alley', at: [1.5, 0.7, -1.33] },
    { id: 'cheese_meter', region: 'back_alley', at: [5.3, 0.3, 1.36] },
    { id: 'cheese_stoop', region: 'back_alley', at: [4.63, 0.18, -1.3] },
  ],
  lines: M16_LINE_OBJECTIVES,
  instructions: M16_INSTRUCTIONS,
  optional: { id: ALL_SAFE.id, text: 'All four pups safe', kind: 'custom' },
  reward: 40,
  // P2B-003: the sprayer's chest torch borrows the alley's pooled carrier light (shown at the load).
  carriedLights: ['back_alley'],
  travelGate: (link, now) => {
    // Down the drain only after beat 3, with every pup that is not lost in the line close behind.
    if (link.via === 'drain_entrance') return now.done.includes(M16.drain) && (!now.pups || lineTogether(now.pups));
    return false;
  },
  // P2-134: the script spawns the exterminators: their bark portraits are preloaded with the dialogue portraits.
  barkers: [...new Set(PEST_SPAWNS.map((s) => s.archetype))],
  onEvent: (e, api) => {
    if (e.type === 'pups_all_lost') api.fail(PUPS_LOST);
    if (e.type === ALL_SAFE.id) api.markOptional(ALL_SAFE.id);
  },
  script: createM16Script,
};
