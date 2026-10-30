import { STAIRS_HIDE, STAIRS_RADIUS, BASKET_FEED, BROTH_CUTSCENE, DOOR_RADIUS, FISH_CAKE, KEEP, KITCHEN_COOK, KITTEN_UNSEEN, M24 } from '../m24/data';
import { createM24Script, FINALE_ID, M24_INSTRUCTIONS, M24_LINE_OBJECTIVES } from '../m24/script';
import type { MissionDef } from '../runtime/def';

/**
 * M24 "Thirty Years of Rain" (chapter 3, day, rain, era past: the first flashback; play as young Tetsu; the ramen kitchen,
 * then the back alley). Its fresh start opens on the "Thirty years ago" card (P4-010) and plays in the sepia past look.
 * The five beats of missions.json and the objectives that carry them:
 *  1 Sepia daylight. Young Tetsu hears a kitten crying     m24_climb (reach ramen_kitchen.counter_edge: up the power strip
 *                                                          cord onto counter A, the stove run's first leg; old Tetsu's
 *                                                          narration and young Tetsu's "Someone is crying", the kitten's
 *                                                          mew through the back door's gap every few seconds; kitten_hungry)
 *  2 Steal a fish cake from the old cook's counter         m24_fishcake (collect the narutomaki slice on the old cook's board
 *                                                          on counter B: the stove run, P2-067 route 1, behind the cook's
 *                                                          back in his north lane; cook_turns_away, cook_notices_missing)
 *  3 Bring it to the kitten in a basket by the back        m24_door (reach back_alley.kitchen_back_door: out under the back
 *    door; the kitten follows you and its bell jingles     door with the fish cake in the mouth), m24_feed (deliver it at the
 *    (noise)                                               kitten's basket on the stoop: it eats and hops out; kitten_fed,
 *                                                          kitten_follow), m24_follow (lead it to the stairs, walking:
 *                                                          it rings its bell on every step, bell_jingle; optional_goal)
 *  4 Hide the kitten from the old cook                     m24_hide (state: the cook steps out of the back door after a
 *                                                          warning (cook_near), looks down the alley and goes back in
 *                                                          (cook_gone); hidden under the stairs with the kitten tucked in; a
 *                                                          cook who sees it sends it to its basket (kitten_seen): fetch it)
 *  5 The kitten falls asleep against Tetsu                 m24_sleep (back on the stoop by the door, standing still with
 *                                                          the kitten close: it curls up against him, kitten_asleep),
 *                                                          m24_end (talk, auto: old Tetsu's closing narration, "The cook never
 *                                                          knew" first when earned)
 *  moved in (M25): Miso brews Inari Broth for a shaken     m24_broth (the cutscene M24_broth in the present den, broth_scene;
 *    Tetsu; inari_broth unlocks; her Chapter 3 shop        Haru is the player there: a load in another era is Haru's,
 *    list opens                                            MissionRuntime.playerRat). missions.json moved_in.unlocks
 *                                                          (inari_broth) is applied with the reward by the runtime, also on a
 *                                                          skip; items.json's inari skin, dashi drop and ginger sliver carry
 *                                                          `after: "M24"` (Miso's stall)
 * Start: ramen_kitchen.floor_drain. End: back_alley.kitchen_back_door. Time day, weather rain, era past, play as young_tetsu
 * (missions.json): no gadget, no throwable, no cosmetic on him (`meta/loadout.ts`).
 *
 * Optional "The cook never sees the kitten." (custom: the script's raw `kitten_unseen` at the end talk when no human saw it all
 * run; kept over restarts). Reward (missions.json, applied by the runtime): 40 cheese; inari_broth.
 * Links: the kitchen's back door gap opens only with the fish cake in the mouth; never back in from the alley.
 */
export const M24_MISSION: MissionDef = {
  id: 'M24',
  title: 'Thirty Years of Rain',
  regions: ['ramen_kitchen', 'back_alley'],
  start: { region: 'ramen_kitchen', anchor: 'floor_drain' },
  variant: { time: 'day', weather: 'rain', era: 'past' },
  playAs: 'young_tetsu',
  // P4-050: the kitten in its basket is spawned as the alley is entered: meshed and compiled with the alley's load.
  runtimeActors: { back_alley: { cats: ['kit_shiro'] } },
  objectives: [
    { id: M24.climb, type: 'reach', text: 'Climb the cord up onto the counter. Keep out of the old cook’s sight', hint: 'Wait for his back. Push into the cord to climb', anchor: 'counter_edge', radius: 0.3, region: 'ramen_kitchen' },
    { id: M24.fishcake, type: 'collect', text: 'Steal the fish cake from the old cook’s board on the far counter', hint: 'Go along the counter, the shelf and the stove’s back shelf. Sneak on the steel', item: FISH_CAKE.itemId, region: 'ramen_kitchen', after: [M24.climb] },
    { id: M24.door, type: 'reach', text: 'Carry it out through the gap under the back door', hint: 'Drop down by the fridge, then go along the east wall', anchor: 'kitchen_back_door', radius: 0.6, region: 'back_alley', after: [M24.fishcake] },
    { id: M24.feed, type: 'deliver', text: 'Give the fish cake to the kitten in the basket', at: BASKET_FEED, item: FISH_CAKE.prop, marker: 'kitten_basket', region: 'back_alley', after: [M24.door] },
    { id: M24.follow, type: 'scripted', text: 'Lead the kitten up the alley to the stairs. Walk: it cannot keep up with a run', hint: 'Listen for its bell: it rings on every step', marker: 'm24_stairs', region: 'back_alley', after: [M24.feed] },
    { id: M24.hide, type: 'scripted', text: 'Hide with the kitten under the stairs until the cook goes back in', hint: 'Stand close first: it hides with you from within a metre', marker: 'm24_stairs', region: 'back_alley', after: [M24.follow] },
    { id: M24.sleep, type: 'scripted', text: 'Take the kitten home to the back door and stay with it', hint: 'Hop up onto the stoop and stand still', marker: 'kitchen_back_door', region: 'back_alley', after: [M24.hide] },
    { id: M24.end, type: 'talk', text: 'Listen to Tetsu', dialogue: FINALE_ID, auto: true, region: 'back_alley', after: [M24.sleep] },
    // Moved in from M25: the den scene in the present (the cutscene loads the den; a skip still completes it).
    { id: M24.broth, type: 'cutscene', text: 'Watch Miso brew the Inari broth', cutscene: BROTH_CUTSCENE, region: 'back_alley', after: [M24.end] },
  ],
  checkpoints: [
    // `face` (P2-133): a restart looks at the next goal. cp_alley gives the fish cake back into the mouth; cp_kitten has the
    // kitten fed: it hops out of its basket and follows.
    { id: 'cp_alley', region: 'back_alley', anchor: 'kitchen_back_door', done: [M24.climb, M24.fishcake, M24.door], face: 'kitten_basket' },
    { id: 'cp_kitten', region: 'back_alley', anchor: 'kitchen_back_door', done: [M24.climb, M24.fishcake, M24.door, M24.feed], face: 'm24_stairs' },
  ],
  // P2-172: the places the script judges itself (the trigger audit, harness/bin/triggers.mjs).
  spots: [
    { objective: M24.follow, region: 'back_alley', at: 'm24_stairs', radius: STAIRS_RADIUS, note: 'in front of the stairs\' landing with the kitten following within 1.2 m' },
    { objective: M24.hide, region: 'back_alley', radius: null, note: `judged by the old cook's visit: done when he went back in and the kitten is with young Tetsu (the stairs' hide spot ${STAIRS_HIDE} keeps them both unseen)` },
    { objective: M24.sleep, region: 'back_alley', at: 'kitchen_back_door', radius: DOOR_RADIUS, note: 'on the stoop by the door, standing still 1 s with the kitten within 0.9 m: it curls up against him' },
  ],
  // Three wedges off the way: on the pantry sacks' top (up their burlap), on the steel rack's top board (up its south west
  // post: route 2's first leg), and on the alley's steel meter box by the gas meters (a hop up).
  cheese: [
    { id: 'cheese_sacks', region: 'ramen_kitchen', at: [2.12, 0.5, 1.6] },
    { id: 'cheese_rack', region: 'ramen_kitchen', at: [2.3, 1.647, 0.42] },
    { id: 'cheese_meter', region: 'back_alley', at: [5.3, 0.3, 1.36] },
  ],
  lines: M24_LINE_OBJECTIVES,
  instructions: M24_INSTRUCTIONS,
  optional: { id: KITTEN_UNSEEN.id, text: 'The cook never sees the kitten', kind: 'custom', lostKey: KEEP.seen },
  reward: 40,
  // The old cook in his kitchen (the run's start region); the script brings him out into the alley for beat 4.
  actors: [KITCHEN_COOK],
  barkers: ['old_cook'],
  // The fish cake is held all the way to the kitten (no Drop; the basket's deliver spot takes it).
  holdCarry: [FISH_CAKE.prop],
  travelGate: (link, now) => {
    // Out under the back door only with the fish cake in the mouth; never back into the kitchen from the alley.
    if (link.via === 'back_door_gap') return now.carrying === FISH_CAKE.prop;
    return false;
  },
  onEvent: (e, api) => {
    if (e.type === KITTEN_UNSEEN.id) api.markOptional(KITTEN_UNSEEN.id);
  },
  script: createM24Script,
};
