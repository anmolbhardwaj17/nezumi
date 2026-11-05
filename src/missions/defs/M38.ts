import { CHEESE, DOOR_RADIUS, DRAINS_ID, ENVOY_AT, EV, GRATE_RADIUS, KEEP, M38, MEET_RADIUS, SENTO_ID, TRAP_CUTSCENE, UNHURT } from '../m38/data';
import { BRIEF_ID, createM38Script, FINALE_ID, M38_LINE_OBJECTIVES } from '../m38/script';
import type { MissionDef } from '../runtime/def';

/**
 * M38 "Bathhouse Truce" (chapter 4, night, clear, present; play as Haru; the sento, then the storm drains). Tetsu orders a
 * truce meeting in the bathhouse boiler room; Haru escorts Ginko. It's a trap. The beats of missions.json (the four, then the
 * two moved in from M21 and M37) and the objectives that carry them:
 *  1 Escort Ginko to the boiler room unseen (she can       m38_brief (talk, auto: Tetsu's den brief, unseen; Ginko beside
 *    distract on your command).                            Haru at the shoe lockers), m38_changing (scripted: Haru and Ginko
 *                                                          into the bath hall through the glass door, past the bather dozing
 *                                                          on the bench and the attendant; her commands on: command_hint,
 *                                                          the HUD chip and the one-time hint teach Wait and Distract; the
 *                                                          tops line: towel_climb, on_tops), m38_hall (scripted: to the
 *                                                          boiler room's staff door with her, unseen: through the steam
 *                                                          aisle, or her rattle pulling the attendant off. Checkpoint cp_door
 *                                                          after it), m38_boiler (scripted: through the door's gap to
 *                                                          boiler_room with her, the envoy waiting by the firewood)
 *  2 The meeting (dialogue). Trap: Dobu-kai rats and a    m38_trap (cutscene M38_trap: meeting_start, the envoy's lines;
 *    hired market cat.                                     trap_sprung, the grunts drop in, the cat in the steam; a skip
 *                                                          still springs it: trap_closed. Checkpoint cp_trap after it)
 *  M21 Throw a fish scrap to turn the hired market cat.    m38_cat (scripted: a scrap (two lent) thrown near the cat at the
 *                                                          door: it eats and is turned for good (cat_turned); without one it
 *                                                          sees Haru and pounces: the caught flow)
 *  M37 Break out of the trap with a short shield fight     m38_fight (scripted: the two door grunts come once the cat is
 *    against two grunts.                                   turned; the shield in the gadget slot; shield_fight_start,
 *                                                          block_hint, perfect_block, shield_fight_won)
 *  3 Escape with Ginko through steam and down the drain    m38_escape (scripted: out the door's gap (out_door), through the
 *    channel.                                              hall's steam (steam_cover) to the drain channel's head (beat 5),
 *                                                          down the slide into the sump with her. Checkpoint cp_sump after
 *                                                          it), m38_outflow (scripted: into the outflow pipe: the storm
 *                                                          drains. Checkpoint cp_drains after it, P5-035)
 *  4 Reach the drain grate home.                          m38_home (scripted: along the east ledge, the south quay, the
 *                                                          tunnel, the junk gate, the ring ledge to entrance_grate with her:
 *                                                          grate_reached), m38_end (talk, auto: Ginko and Haru)
 * Start: sento.entrance_shoes. End: storm_drains.entrance_grate. Time night, weather clear, era present, play as Haru
 * (missions.json: "regions": ["sento", "storm_drains"]). Ginko must survive: a guard's catch of her, or her third lost pip,
 * fails the run ("Ginko is hurt", reason ally_hurt). Optional "Ginko is never hurt." (custom: lost on her first lost pip,
 * `KEEP.hurt`; marked done when the end talk starts without one; the results screen evaluates it).
 * Enemies: the attendant (the sento's own), the hired market cat, four grunts (two drop at the door in the cutscene with two
 * more by the envoy; the two at the door stay and fight). Reward (missions.json, applied by the runtime): 55 cheese.
 */
export const M38_MISSION: MissionDef = {
  id: 'M38',
  title: 'Bathhouse Truce',
  regions: [SENTO_ID, DRAINS_ID],
  start: { region: SENTO_ID, anchor: 'entrance_shoes' },
  variant: { time: 'night', weather: 'clear', era: 'present' },
  playAs: 'haru',
  // The envoy waits by the firewood: in person for the meeting (the cutscene draws its own while it plays).
  cast: [{ who: 'dobu_envoy', region: SENTO_ID, at: ENVOY_AT, face: 'boiler_room', during: [M38.boiler, M38.trap] }],
  // P4-050: the trap's two grunts and the hired cat are spawned by the script at the boiler room: meshed with the sento's load.
  runtimeActors: { [SENTO_ID]: { cats: ['market'], rivals: [{ kind: 'grunt' }] } },
  // Inspector Mori bathes on Thursdays (M26): not this night.
  removeActors: ['mori'],
  objectives: [
    { id: M38.brief, type: 'talk', text: 'Listen to Tetsu and Ginko', dialogue: BRIEF_ID, auto: true, region: SENTO_ID },
    { id: M38.changing, type: 'scripted', text: 'Lead Ginko to the bath hall', hint: 'Sneak past the dozing bather. Go as the attendant turns. {ally_hold}: Ginko waits, follows', tip: 'I will stay put when you ask. Go when the attendant turns, not before.', marker: 'm38_glass_in', region: SENTO_ID, after: [M38.brief] },
    { id: M38.hall, type: 'scripted', text: 'Take Ginko to the door, unseen', hint: 'Go as the attendant walks to the bath, or {ally_distract}: Ginko rattles far from the door', tip: 'Let the attendant walk to the bath, then go. Or I rattle something far away.', marker: 'door_hall', region: SENTO_ID, after: [M38.changing] },
    { id: M38.boiler, type: 'scripted', text: 'Meet the envoy in the boiler room', hint: 'Walk to the envoy by the firewood. Ginko follows', tip: 'Go to the envoy. I am right behind you, trying not to look nervous.', marker: 'boiler_room', region: SENTO_ID, after: [M38.hall] },
    { id: M38.trap, type: 'cutscene', text: 'Watch the meeting', cutscene: TRAP_CUTSCENE, region: SENTO_ID, after: [M38.boiler] },
    { id: M38.cat, type: 'scripted', text: 'Throw a fish scrap at the cat', marker: 'm38_cat_post', hint: 'Aim near the cat and press {throw}. Stand still until it eats', tip: 'Aim near the cat and stand still. A fed cat is a calm cat.', region: SENTO_ID, after: [M38.trap] },
    { id: M38.fight, type: 'scripted', text: 'Beat the two grunts at the door', hint: 'Hold {block} when a grunt flashes red, then bite with {attack}', tip: 'Block the red flash, then bite. Do not chase them, they come to you.', marker: 'door_boiler', region: SENTO_ID, after: [M38.cat] },
    { id: M38.escape, type: 'scripted', text: 'Escape with Ginko down the drain', hint: 'Go out the door gap, left through the steam to the drain by the bath. Slide down it', tip: 'Steam is cover. Go left, down the slide, and I will follow.', marker: 'b_slide', region: SENTO_ID, after: [M38.fight] },
    { id: M38.outflow, type: 'scripted', text: 'Go through the outflow pipe', hint: 'Walk into the pipe at the end of the sump', tip: 'Walk into the pipe at the end of the sump. I will be right behind you.', marker: 'drain_channel', region: SENTO_ID, after: [M38.escape] },
    { id: M38.home, type: 'scripted', text: 'Lead Ginko home to the grate', hint: 'Go south along the ledge, down the tunnel, under the junk wall and round the ledge', tip: 'South along the ledge, under the junk wall. Check that I am still behind you.', marker: 'entrance_grate', region: DRAINS_ID, after: [M38.outflow] },
    { id: M38.end, type: 'talk', text: 'Listen to Ginko', dialogue: FINALE_ID, auto: true, region: DRAINS_ID, after: [M38.home] },
  ],
  checkpoints: [
    // `face` (P2-133): a restart looks at the next goal. Before the boiler room: at the staff door's gap in the hall.
    { id: 'cp_door', region: SENTO_ID, anchor: 'door_hall', done: [M38.brief, M38.changing, M38.hall], face: 'door_boiler', label: 'at the boiler room door' },
    // After the trap: in the boiler room, the grunts in their stare down, the cat coming.
    { id: 'cp_trap', region: SENTO_ID, anchor: 'boiler_room', done: [M38.brief, M38.changing, M38.hall, M38.boiler, M38.trap], face: 'm38_cat_post', label: 'in the trap' },
    // At the sump: past the drain slide's foot, the outflow ahead.
    { id: 'cp_sump', region: SENTO_ID, anchor: 'm38_sump', done: [M38.brief, M38.changing, M38.hall, M38.boiler, M38.trap, M38.cat, M38.fight, M38.escape], face: 'drain_channel', label: 'in the sump' },
    // P5-035: out of the outflow pipe on the drains' east ledge, as every arrival stands (facing out over the canal; Ginko
    // comes out of the pipe behind him). A slip into the entrance chamber's well on the way home no longer restarts in the sump.
    { id: 'cp_drains', region: DRAINS_ID, anchor: 'sento_outflow', done: [M38.brief, M38.changing, M38.hall, M38.boiler, M38.trap, M38.cat, M38.fight, M38.escape, M38.outflow], label: 'in the storm drains, out of the outflow pipe' },
  ],
  // P2-172: the places the script judges itself (the trigger audit, harness/bin/triggers.mjs).
  spots: [
    { objective: M38.changing, region: SENTO_ID, at: 'm38_glass_in', radius: null, note: "a line, not a zone: done once Haru's and Ginko's feet are both in the bath hall past the glass door (z over 5.25)" },
    { objective: M38.hall, region: SENTO_ID, at: 'door_hall', radius: DOOR_RADIUS, note: 'the hall side of the staff door\'s gap, with Ginko within 1.9 m' },
    { objective: M38.boiler, region: SENTO_ID, at: 'boiler_room', radius: MEET_RADIUS, note: 'boiler_room on the boiler room floor, with Ginko in the boiler room' },
    { objective: M38.cat, region: SENTO_ID, at: 'm38_cat_post', radius: null, note: 'an event, not a zone: done when the market cat starts eating a thrown fish scrap (ai:marketcat eat); the marker follows the cat' },
    { objective: M38.fight, region: SENTO_ID, at: 'door_boiler', radius: null, note: 'an event, not a zone: done when both door grunts are beaten (fled or gone)' },
    { objective: M38.escape, region: SENTO_ID, at: 'm38_sump', radius: null, note: "a box, not a zone: done once the feet are on the sump's floor (down the drain slide)" },
    { objective: M38.outflow, region: SENTO_ID, at: 'drain_channel', radius: null, note: 'a region change: done on arriving in the storm drains (the outflow pipe, the link drain_channel)' },
    { objective: M38.home, region: DRAINS_ID, at: 'entrance_grate', radius: GRATE_RADIUS, note: 'entrance_grate on the landing, with Ginko within 1.9 m' },
  ],
  cheese: [
    { id: 'cheese_tops', region: SENTO_ID, at: [...CHEESE.tops] },
    { id: 'cheese_tank', region: SENTO_ID, at: [...CHEESE.tank] },
    { id: 'cheese_ledge', region: DRAINS_ID, at: [...CHEESE.ledge] },
  ],
  lines: M38_LINE_OBJECTIVES,
  optional: { id: UNHURT.id, text: 'Ginko is never hurt', kind: 'custom', lostKey: KEEP.hurt },
  reward: 55,
  // The shield is forced into the gadget slot (the short shield fight). Two fish scraps are handed over by the script at the
  // cat step (`lendThrowable`), so the throw chip and its one-time hint come up when they are needed.
  gadget: 'bottlecap_shield',
  // Only the outflow pipe is taken, and only once the escape is done (the sento's front door stays a stub).
  travelGate: (link, now) => link.to === DRAINS_ID && now.done.includes(M38.escape),
  onEvent: (e, api) => {
    if (e.type === EV.optionalDone) api.markOptional(UNHURT.id);
  },
  script: createM38Script,
};
