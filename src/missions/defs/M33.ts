import { CHEESE, DENKI_AT, DRAINS_ID, EV, HOME_RADIUS, KEEP, LEDGER_ITEM, LEDGER_PROP, M33, NO_TAKEDOWN } from '../m33/data';
import { BRIEF_ID, createM33Script, M33_LINE_OBJECTIVES } from '../m33/script';
import type { MissionDef } from '../runtime/def';

/**
 * M33 "Gonzo's Ledger" (chapter 4, night, clear, present; play as Haru; the storm drains only). Into the Dobu-kai junk
 * fortress north of the first reach for Gonzo's ledger, the list of who pays whom in Kurohama. Denki is in person at the grate
 * for his brief (`cast`), then on the radio; Ginko is the handler all mission. The five beats of missions.json and the
 * objectives that carry them:
 *  1 Denki hands over the bottle-cap shield.            m33_brief (talk, auto: Denki at the grate beside the landing, "Shield!
 *                                                       Bottle cap!", his block lesson (hold block, the red flash); the
 *                                                       shield is lent for the run (`gadget`): shield_given, block lesson)
 *  2 Through the junk gate; Dobu-kai patrol in pairs.   m33_tunnel (reach reach_quay: round the ring ledge, the squeeze
 *                                                       under the chamber's junk wall, up the tunnel; the bonus line),
 *                                                       m33_canal (scripted: the ferry up the canal, feet on the north
 *                                                       quay), m33_culvert (reach fort_door: up the culvert's walkway to
 *                                                       the fortress's junk gate; Ginko's gate and pairs lines (beat 2).
 *                                                       Checkpoint cp_gate after it), m33_gate (scripted: the squeeze
 *                                                       beside the scrap door onto the deck)
 *  3 Sneak takedown: a bite from behind stuns a rival   m33_yard (reach fort_pipe_mouth: up the middle strip between the
 *    rat for 30 s.                                      two patrol pairs to the ledger pipe under the shelf; behind_cover,
 *                                                       pair_near; the lesson the first time a lone grunt (Gori, the yard's
 *                                                       west strip) walks away from Haru: back_turned, Ginko's line and the
 *                                                       step's hint name the bite, the HUD's Takedown prompt shows behind
 *                                                       him; takedown_done, grunt_waking (the stir), body_found,
 *                                                       grunt_missing. Never required: the optional is no takedowns)
 *  4 Steal the ledger from the pipe-junction room       m33_room (reach ledger_room: the ledger pipe round its bend;
 *    (bulky carry: no squeezing).                       pipe_in; the junction lines (beat 4). Checkpoint cp_room after
 *                                                       it), m33_ledger (collect gonzo_ledger: a bulky carry; got_ledger,
 *                                                       ledger_stolen. Checkpoint cp_channel after it, the ledger given
 *                                                       back in the mouth on its load)
 *  5 Escape down the current channel.                   m33_home (scripted: current_channel with the ledger in the mouth;
 *                                                       the HUD hint says the wide way: a squeeze refuses the ledger,
 *                                                       squeeze_blocked; the channel's 0.7 m/s current, the lip, the chute
 *                                                       (a slide): chute_slide), m33_end (talk, auto: Denki reads the wet
 *                                                       ledger on the radio (ledger_open), Ginko's "S again", with her bonus
 *                                                       line when no takedown all run)
 * Start: storm_drains.entrance_grate. End: storm_drains.current_channel. Time night, weather clear, era present, play as Haru
 * (missions.json: "regions": ["storm_drains"]). The bot takes the reach's route A (swim and raft, P5-007) and the fortress's
 * route A ("patrol lanes", P5-013 fortLayout.ts); B ("pipes and chain") and C ("under the planks", which refuses the ledger)
 * reach the room too.
 *
 * Fighting is not required but possible: the shield is in the slot, so a fight's control strip shows its Block row.
 * Optional "No takedowns." (no_takedowns: a custom goal, lost on the first takedown (`KEEP.takedown`), marked done when the
 * end talk starts without one; the results screen evaluates it).
 * Reward (missions.json, applied by the runtime): 55 cheese, the bottle-cap shield (owned; equipped from the workshop).
 * The six grunts: the five of P5-013's camp (the watch post's sentry, two patrol pairs) and Gori, a lone pacer (decisions.md).
 * Links: none taken (the grate's way up stays shut; current_channel's subway link is not built).
 */
export const M33_MISSION: MissionDef = {
  id: 'M33',
  title: "Gonzo's Ledger",
  regions: [DRAINS_ID],
  start: { region: DRAINS_ID, anchor: 'entrance_grate' },
  variant: { time: 'night', weather: 'clear', era: 'present' },
  playAs: 'haru',
  // Denki hands over the shield at the grate: in person for his brief, still there as Haru heads for the junk wall.
  cast: [{ who: 'denki', region: DRAINS_ID, at: DENKI_AT, face: 'entrance_grate', during: [M33.brief, M33.tunnel] }],
  // P4-050: the fortress camp (a sentry, five grunts) is spawned by the script at each load: meshed with the drains' load.
  runtimeActors: { [DRAINS_ID]: { rivals: [{ kind: 'sentry' }, { kind: 'grunt' }] } },
  objectives: [
    { id: M33.brief, type: 'talk', text: 'Listen to Denki', dialogue: BRIEF_ID, auto: true, region: DRAINS_ID },
    { id: M33.tunnel, type: 'reach', text: 'Squeeze under the junk wall', hint: 'Go round the ledge to the gap under the junk. Crawl through', tip: 'You have been under this junk wall before. Same gap, different mood.', anchor: 'reach_quay', radius: 0.5, region: DRAINS_ID, after: [M33.brief] },
    { id: M33.canal, type: 'scripted', text: 'Ride the ferry to the north quay', hint: 'Hop onto the crate lid at the south quay. Stand still while it carries you', tip: 'The ferry is the crate lid. Stand still on it, touch nothing, say nothing.', marker: 'ferry_north', region: DRAINS_ID, after: [M33.tunnel] },
    { id: M33.culvert, type: 'reach', text: 'Climb the culvert ramp', hint: 'Walk up the walkway west of the chute to the scrap door', tip: 'Up the ramp, west of the chute. Rats in a hurry slide back down, so go steady.', anchor: 'fort_door', radius: 0.3, region: DRAINS_ID, after: [M33.canal] },
    { id: M33.gate, type: 'scripted', text: 'Squeeze through the junk gate', hint: 'Crawl into the gap in the junk west of the door', tip: 'Low and slow. The junk gate is a gap, not a door, so do not push hard.', marker: 'fort_gate_in', region: DRAINS_ID, after: [M33.culvert] },
    { id: M33.yard, type: 'reach', text: 'Sneak between the patrol pairs', hint: '{hold} {sneak} up the middle strip to the pipe. Cross behind crates while pairs walk away', tip: 'Each pair walks, then turns. Move on the turn, and stay behind the crates.', anchor: 'fort_pipe_mouth', radius: 0.3, region: DRAINS_ID, after: [M33.gate] },
    { id: M33.room, type: 'reach', text: 'Go through the pipe into the room', hint: 'Follow the pipe round its bend under the shelf to Gonzo’s ledger room', tip: 'Follow the pipe. It bends once, then ends in Gonzo’s own room. Rude of him.', anchor: 'ledger_room', radius: 0.35, region: DRAINS_ID, after: [M33.yard] },
    { id: M33.ledger, type: 'collect', markerIcon: 'icon_ledger', text: 'Steal Gonzo’s ledger', hint: 'Stand at the ledger by the desk and press {interact}', tip: 'It is on the floor by the desk. Press interact, and do not stop to read.', item: LEDGER_ITEM, marker: 'ledger_room', region: DRAINS_ID, after: [M33.room] },
    { id: M33.home, type: 'scripted', text: 'Escape down the current channel', hint: 'Take the wide way to the north quay: the ledger is too big to squeeze. Swim, then slide', tip: 'It is too big for the tight way. Go wide and fast, then ride the slide.', marker: 'current_channel', region: DRAINS_ID, after: [M33.ledger] },
    // P7-180: the outro (M33_outro.json) plays the end talk with faces in frame, then the fade to the results.
    { id: M33.end, type: 'cutscene', text: 'Listen to Ginko and Denki', cutscene: 'M33_outro', region: DRAINS_ID, after: [M33.home] },
  ],
  checkpoints: [
    // `face` (P2-133): a restart looks at the next goal. At the junk gate: the long way from the grate saved.
    { id: 'cp_gate', region: DRAINS_ID, anchor: 'fort_door', done: [M33.brief, M33.tunnel, M33.canal, M33.culvert], face: 'fort_gate_in', label: 'at the junk gate' },
    { id: 'cp_room', region: DRAINS_ID, anchor: 'ledger_room', done: [M33.brief, M33.tunnel, M33.canal, M33.culvert, M33.gate, M33.yard, M33.room], label: 'in the ledger room' },
    // After the ledger: at the channel's head on the room's bank, the ledger given back in the mouth (the script, `takeProp`).
    { id: 'cp_channel', region: DRAINS_ID, anchor: 'fort_channel_bank', done: [M33.brief, M33.tunnel, M33.canal, M33.culvert, M33.gate, M33.yard, M33.room, M33.ledger], label: 'at the channel head, the ledger in your mouth' },
  ],
  // P2-172: the places the script judges itself (the trigger audit, harness/bin/triggers.mjs).
  spots: [
    { objective: M33.canal, region: DRAINS_ID, at: 'ferry_north', radius: null, note: 'a line, not a zone: done once the feet stand on the north quay (north of the canal head, z under -14.02, on the floor), off the ferry or out of the water' },
    { objective: M33.gate, region: DRAINS_ID, at: 'fort_gate_in', radius: null, note: 'a line, not a zone: done once the feet stand on the deck north of the scrap door\'s jamb (z under -16.68), out of the squeeze fort_gate' },
    { objective: M33.home, region: DRAINS_ID, at: 'current_channel', radius: HOME_RADIUS, note: 'current_channel on the north quay with the ledger in the mouth (the carry cannot be dropped: `holdCarry`)' },
  ],
  cheese: [
    { id: 'cheese_pocket', region: DRAINS_ID, at: [...CHEESE.pocket] },
    { id: 'cheese_lamp', region: DRAINS_ID, at: [...CHEESE.lamp] },
    { id: 'cheese_room', region: DRAINS_ID, at: [...CHEESE.room] },
  ],
  lines: M33_LINE_OBJECTIVES,
  optional: { id: NO_TAKEDOWN.id, text: 'No takedowns', kind: 'custom', lostKey: KEEP.takedown },
  reward: 55,
  // Denki's bottle-cap shield in the gadget slot for the whole run (the reward makes it Haru's).
  gadget: 'bottlecap_shield',
  // The ledger stays in the mouth from its pickup to the quay (no Drop prompt).
  holdCarry: [LEDGER_PROP],
  // No region link is taken: the grate's way up stays shut.
  travelGate: () => false,
  onEvent: (e, api) => {
    if (e.type === EV.optionalDone) api.markOptional(NO_TAKEDOWN.id);
  },
  script: createM33Script,
};
