import { FAST_LOSE, LANE_LINE, M17, STALL_SCRAPS } from '../m17/data';
import { createM17Script, M17_INSTRUCTIONS, M17_LINE_OBJECTIVES } from '../m17/script';
import type { MissionDef } from '../runtime/def';

/**
 * M17 "Gutter Society" (chapter 2, night, rain, present; play as Haru; the shotengai, then gadoshita under the tracks).
 * The four beats of missions.json and the three moved in from M12, M14 and M19, and the objectives that carry them:
 *  1 Notice the tail (two rats keep your distance)        m17_notice (scripted: start at shotengai.ramen_noren; two Dobu-kai
 *                                                          grunts tail from the start, P3-015 tail mode on Haru's own trail;
 *                                                          done when he has walked 3 m with them behind him)
 *  2 Lose them: gaps they are too big for, bicycles,       m17_lose (scripted: both grunts lost him, `rival:lost`: a vending
 *    shutter gaps                                          machine's squeeze slot, the drainpipe and the lantern line, the
 *                                                          bike rail, the pawn shop's shutter gap; 5 s unseen with no way on)
 *  3 They taunt you (dialogue)                             in m17_lose: taunts at 6 s and 18 s while they still tail, the
 *                                                          shout from afar after the loss (`taunt_1` to `taunt_3`)
 *  moved in (M12, M19): under the tracks, trains pass on   m17_exit (reach gadoshita.west_arch: out the arcade's east exit,
 *    a schedule (noise windows); grill smoke hides you     open only once the tail is lost), m17_lane (scripted: along the
 *    and the grills are heat zones                         lane past the yakitori stall on the floor, x 7.9; the trains' windows,
 *                                                          the grill's smoke and the grill and the charcoal box's heat on the
 *                                                          way, each with its line)
 *  moved in (M14): a Dobu-kai rat cuts Haru off by the     m17_fight (scripted: a third grunt by the izakaya's crate seats,
 *    izakaya: combat tutorial (dodge, bite, lunge)         `m17_ambush`, a stare down, then the fight; Ginko's dodge, bite and lunge hints from
 *                                                          M17.json at the first of each; won when he is beaten)
 *  moved in (M19, optional): grab a chicken scrap, a tare  the stall's three floor scraps (Take prompts in the script, the
 *    drop and a charcoal bit at the yakitori stall         pantry through `ingredients`: on: 'deliver')
 *  4 Deliver to the izakaya counter                        m17_deliver (reach gadoshita.izakaya_counter: up the crate stair,
 *                                                          the lantern wire and the noren rod, or the pillar, the girder and
 *                                                          the lantern cord), m17_end (talk: the end lines, the red bandana)
 * Start: shotengai.ramen_noren. End: gadoshita.izakaya_counter. Time night, weather rain (missions.json).
 *
 * A knock out in the fight (three bites) is the caught flow: back at cp_fight with full pips and the grunt in front again.
 * Optional "Lose them in under 60 seconds." (custom: the script's raw `fast_lose`, timed from the lose beat's start to the
 * second rat lost). Reward (missions.json, applied by the runtime): 40 cheese; the red bandana (items.json cosmetics) and the
 * Tsukune Skewer (items.json dishes) unlock with M17.
 * Links: only the arcade's east exit to the tracks (after the loss); no way back to the arcade, the kitchen or the alley.
 */
export const M17_MISSION: MissionDef = {
  id: 'M17',
  title: 'Gutter Society',
  regions: ['shotengai', 'gadoshita'],
  start: { region: 'shotengai', anchor: 'ramen_noren' },
  variant: { time: 'night', weather: 'rain', era: 'present' },
  // P4-050: the Dobu-kai rats it adds at run time (the two tails, the lane's ambusher): meshed and compiled with the loads.
  runtimeActors: { shotengai: { rivals: [{ kind: 'grunt' }] }, gadoshita: { rivals: [{ kind: 'grunt' }] } },
  objectives: [
    { id: M17.notice, type: 'scripted', text: 'Set off down the arcade', hint: 'Turn the camera and look back: two rats are on you', tip: 'Listen for claws on tile behind you. Then look, and then decide.', marker: 'vending_row', region: 'shotengai' },
    {
      id: M17.lose,
      type: 'scripted',
      // P4-063: the marker is the vending slot by the row (the script moves it to the nearest way: the drainpipe, the bike
      // rail, the pawn shop gap), never the start corner behind Haru.
      text: 'Lose the two rats: squeeze under a vending machine, or climb where they cannot follow',
      hint: 'Use a vending slot, the drainpipe or the bike rail: they are too big and cannot climb',
      tip: 'Pick the nearest gap and go. They are bigger than you, and that is your whole advantage.',
      marker: 'm17_slot',
      region: 'shotengai',
      after: [M17.notice],
    },
    { id: M17.exit, type: 'reach', text: 'Go out the east exit to the tracks', tip: 'Follow the arcade to its end. The tracks are the noise overhead.', anchor: 'west_arch', radius: 0.6, region: 'gadoshita', after: [M17.lose] },
    { id: M17.lane, type: 'scripted', text: 'Go along the lane to the izakaya', hint: 'Go around the grills: they are hot', tip: 'The grills burn. Keep to the clear side of the lane and watch your tail.', marker: 'm17_ambush', region: 'gadoshita', after: [M17.exit] },
    { id: M17.fight, type: 'scripted', text: 'Beat the Dobu-kai rat', hint: 'Press {dodge} when he flashes red, then {attack} to bite and lunge', tip: 'He flashes red before he lunges. Roll away, then bite. Do not trade blows.', marker: 'm17_ambush', region: 'gadoshita', after: [M17.lane] },
    {
      id: M17.deliver,
      type: 'reach',
      text: 'Deliver to the izakaya counter',
      hint: 'Climb the beer crates and walk the lantern wire',
      tip: 'Steady on the wire. A slow rat arrives, a fast rat becomes a story.',
      anchor: 'izakaya_counter',
      radius: 0.35,
      region: 'gadoshita',
      after: [M17.fight],
    },
    // P7-190: the outro (M17_outro.json) plays the end talk with faces in frame, then the fade to the results.
    { id: M17.end, type: 'cutscene', text: 'Listen to Ginko', cutscene: 'M17_outro', region: 'gadoshita', after: [M17.deliver] },
  ],
  checkpoints: [
    // `face` (P2-133): a restart looks at the next goal.
    { id: 'cp_tracks', region: 'gadoshita', anchor: 'west_arch', done: [M17.exit], face: 'beer_crates' },
    // On the lane by the crate seats, the ambusher ahead: a knock out in the fight restarts here.
    // P4-082: its save mark waits for Ginko's lesson (M17_fight_hint, `FIGHT_HINT_ID`) to end, not over her first line.
    { id: 'cp_fight', region: 'gadoshita', anchor: 'm17_fight', done: [M17.lane], face: 'm17_ambush', markAfter: 'M17_fight_hint' },
  ],
  // P2-172: the places the script judges itself (the trigger audit, harness/bin/triggers.mjs).
  spots: [
    { objective: M17.notice, region: 'shotengai', radius: null, note: 'judged by the walk: 3 m with the tail behind him (or a rat already blocked or lost)' },
    { objective: M17.lose, region: 'shotengai', radius: null, note: 'judged by the tail: both grunts lost him (rival:lost)' },
    { objective: M17.lane, region: 'gadoshita', radius: null, note: `judged by a line across the lane: feet past x ${LANE_LINE.x} on the floor (the whole 6 m width), then the ambusher's opening lines` },
    { objective: M17.fight, region: 'gadoshita', radius: null, note: 'judged by the fight: the ambusher beaten (dobu_beaten)' },
  ],
  // Three wedges: under the east vending machine (in its pocket, through the slot: the way to lose the tail), on the seat of the
  // track pillar P1 (route B, up the conduit), under the drunk bench's east end (behind the salarymen's legs).
  cheese: [
    { id: 'cheese_vending', region: 'shotengai', at: [7.82, 0, 3.47] },
    { id: 'cheese_seat', region: 'gadoshita', at: [4.12, 2.3, 5.2] },
    { id: 'cheese_bench', region: 'gadoshita', at: [7.2, 0, 0.24] },
  ],
  lines: M17_LINE_OBJECTIVES,
  instructions: M17_INSTRUCTIONS,
  // P3-020: the stall's scraps go to the den pantry (charcoal_bit waits for the Eel Skewer, Chapter 3).
  ingredients: STALL_SCRAPS.map((s) => ({ id: s.id, on: 'deliver' as const })),
  optional: { id: FAST_LOSE.id, text: 'Lose them in under 60 seconds', kind: 'custom' },
  reward: 40,
  travelGate: (link, now) => {
    // Out to the tracks only once the tail is lost (never lead them on); no way back, nor to the kitchen or the alley.
    if (link.via === 'east_exit') return now.done.includes(M17.lose);
    return false;
  },
  onEvent: (e, api) => {
    if (e.type === FAST_LOSE.id) api.markOptional(FAST_LOSE.id);
  },
  script: createM17Script,
};
