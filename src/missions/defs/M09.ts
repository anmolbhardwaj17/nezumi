import { CAPSULE } from '../m04/capsule';
import { COVER_RADIUS, M09, NEVER_SUSPICIOUS, NOREN_RADIUS, WRAPPER_CUT, EV, MORI_ID, OFFICER_ID, SUSPICIOUS_KEY } from '../m09/data';
import { createM09Script, FINALE_ID, M09_INSTRUCTIONS, M09_LINE_OBJECTIVES } from '../m09/script';
import type { MissionDef } from '../runtime/def';
import { CAPSULE_SEEN } from '../runtime/retry';

/**
 * M09 "The Watcher" (chapter 1, night, heavy rain, present; play as Haru; the shotengai). Inspector Mori's first appearance.
 * The four beats of missions.json and the objectives that carry them:
 *  1 Watch Mori from cover; he picks up a chewed        m09_watch (scripted: start at shotengai.m09_start; done at the cover
 *    wrapper and frowns (short cutscene)                  behind the bike rack's east end `m09_cover` once Ginko has named him),
 *                                                         m09_wrapper (the cutscene M09_wrapper: Mori bends for M04's chewed
 *                                                         wrapper on the cardboard, takes it, frowns over it)
 *  2 Retrieve the capsule from the coin return while     m09_lure (scripted, the moved in beat from M08 and M03: Ginko's lure
 *    Mori checks the bicycles; his flashlight is a        lesson; a squeak lure or a can knocked off the crate east of the bikes
 *    moving light cone                                    sends him to look 3 m or more from the machine: `mori_lured`),
 *                                                         m09_capsule (collect `message_capsule`: Take it from the coin return
 *                                                         while he looks round the noise and checks the parked bikes, his
 *                                                         flashlight sweeping; route B's balance line, the bike rail, and the floor
 *                                                         behind the rack are the way past him)
 *  3 Mori gets suspicious and searches: hide in the      m09_hide (scripted: back at the machine he finds the cup empty and
 *    umbrella stand or a shutter gap                      searches three spots round it; done when he gives up: hidden in the
 *                                                         umbrella stand or the pawn shop's shutter gap, both roomy enough for
 *                                                         the capsule)
 *  4 Escape to the ramen noren                           m09_escape (scripted: at shotengai.ramen_noren with the capsule in the
 *                                                         mouth), m09_end (Ginko and Haru, talk)
 * Start: shotengai.m09_start (the alley mouth, facing west). End: shotengai.ramen_noren. Time night, weather heavy_rain (missions.json).
 *
 * The capsule rule (decisions.md 2026-10-07, M04 on): an alert while Haru carries the capsule fails the run with
 * `capsule_seen` (the caught flow). The bicycle officer also passes, a lap a minute. Optional "Mori never becomes
 * suspicious." (custom): the script keeps any suspicion of his that a lure did not cause (`host.keep`), and at the end a raw
 * `mori_never_suspicious` marks it when he never was. Links: none leave the mission (only the shotengai is listed).
 */
export const M09_MISSION: MissionDef = {
  id: 'M09',
  title: 'The Watcher',
  regions: ['shotengai'],
  // P2-172: `m09_start` faces west, Mori in view while Haru talks about him (alley_mouth faced the north row's shutters).
  start: { region: 'shotengai', anchor: 'm09_start' },
  variant: { time: 'night', weather: 'heavy_rain', era: 'present' },
  objectives: [
    { id: M09.watch, type: 'scripted', text: 'Sneak behind the parked bikes and watch the man at the tobacco machine', hint: '{hold} {sneak} to sneak  ·  Stop at the marker', tip: 'Stay behind the bikes and keep still. He will not look at what he does not expect.', marker: 'm09_cover', region: 'shotengai' },
    { id: M09.wrapper, type: 'cutscene', text: 'Watch him', cutscene: WRAPPER_CUT, region: 'shotengai', after: [M09.watch] },
    { id: M09.lure, type: 'scripted', text: 'Pull Mori away from the machine: squeak, or knock a can off the crate', hint: 'Press {squeak} to squeak', tip: 'Squeak once, then hide. A man with a mystery goes looking for it.', marker: 'm09_crate', region: 'shotengai', after: [M09.wrapper] },
    { id: M09.capsule, type: 'collect', text: 'Take the capsule from the coin return while he checks the bikes', hint: 'Press {interact} at the coin return', tip: 'He checks the bikes first. Take the capsule while his back is to the machine.', item: CAPSULE.itemId, marker: 'drop_tobacco_machine', region: 'shotengai', after: [M09.lure] },
    { id: M09.hide, type: 'scripted', text: 'Hide until Mori gives up: the umbrella stand or the shutter gap', hint: 'Press {interact} at a hiding place', tip: 'Umbrella stand or shutter gap. Pick one before he turns around.', region: 'shotengai', after: [M09.capsule] },
    { id: M09.escape, type: 'scripted', text: 'Carry the capsule back to the ramen noren', tip: 'Walk the capsule back to the noren. A running rat is a noticed rat.', marker: 'ramen_noren', region: 'shotengai', after: [M09.hide] },
    { id: M09.end, type: 'talk', text: 'Listen to Ginko', dialogue: FINALE_ID, auto: true, region: 'shotengai', after: [M09.escape] },
  ],
  checkpoints: [
    // `face` (P2-133): a restart looks at the next goal. cp_cover: behind the bike rack after the cutscene, Mori at his post.
    { id: 'cp_cover', region: 'shotengai', anchor: 'm09_cover', done: [M09.wrapper], face: 'mori_post' },
    // cp_hidden: a step out of the pawn shop's shutter gap with the capsule back in the mouth, the noren ahead.
    { id: 'cp_hidden', region: 'shotengai', anchor: 'm09_gap_out', done: [M09.hide], face: 'ramen_noren' },
  ],
  // Three wedges: on the floor behind the bike rack (the way past Mori), on the cans bin's lid (route B's ledge grab) and
  // beside the umbrella stand (a hiding place of beat 3).
  // P2-172: the tobacco machine's Drop spot would take the capsule straight back into the cup (a double tap of E under Mori's light).
  muteInteractables: ['drop_tobacco'],
  // P2-172: and the capsule cannot be dropped at will (the carry's own Drop prompt showed through the whole carry).
  holdCarry: [CAPSULE.id],
  // P2-172: the places the script judges itself (the trigger audit, harness/bin/triggers.mjs).
  spots: [
    { objective: M09.watch, region: 'shotengai', at: 'm09_cover', radius: COVER_RADIUS, note: 'at m09_cover, standing still 0.4 s' },
    { objective: M09.lure, region: 'shotengai', radius: null, note: 'state: a squeak or a knocked can sends Mori 2 m or more from the machine' },
    { objective: M09.hide, region: 'shotengai', radius: null, note: 'state: Mori gives up his search of the machine (hide spots have a Hide prompt)' },
    { objective: M09.escape, region: 'shotengai', at: 'ramen_noren', radius: NOREN_RADIUS, note: 'at ramen_noren with the capsule' },
  ],
  cheese: [
    { id: 'cheese_rack', region: 'shotengai', at: [13.9, 0, 3.78] },
    { id: 'cheese_bin', region: 'shotengai', at: [11.62, 0.62, 3.62] },
    { id: 'cheese_umbrella', region: 'shotengai', at: [2.25, 0, 3.62] },
  ],
  lines: M09_LINE_OBJECTIVES,
  instructions: M09_INSTRUCTIONS,
  optional: { id: NEVER_SUSPICIOUS, text: 'Mori never becomes suspicious', kind: 'custom', lostKey: SUSPICIOUS_KEY },
  reward: 30,
  // Nothing leads out of the arcade in this mission (the noren, the alley mouth, the drains go to regions it does not list).
  travelGate: () => false,
  // The script spawns Mori and the officer: their bark portraits are preloaded with the dialogue portraits (P2-134).
  barkers: [MORI_ID, OFFICER_ID],
  // P2B-003: the bike patrol's headlight (and in M09 Mori's flashlight) in the arcade: its carrier lights are shown.
  carriedLights: ['shotengai'],
  onEvent: (e, api) => {
    if (e.type === 'capsule_seen') api.fail(CAPSULE_SEEN);
    else if (e.type === EV.never) api.markOptional(NEVER_SUSPICIOUS);
  },
  script: createM09Script,
};
