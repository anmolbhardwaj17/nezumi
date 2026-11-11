import { CP_BALL, CROW_C, KEEP, M22, NEST_DROP, NO_CROW_HIT, SHINIES } from '../m22/data';
import { createM22Script, M22_INSTRUCTIONS, M22_LINE_OBJECTIVES } from '../m22/script';
import type { MissionDef } from '../runtime/def';

/**
 * M22 "A Crow Wants Shiny Things" (chapter 3, day, clear, present; play as Haru; the rooftops). The first job of Chapter 3:
 * its first start shows the Chapter 3 loading screen with the chapter named (P7-175, main.ts `startStory`; missions.json chapter 3 first core mission).
 * The four beats of missions.json and the objectives that carry them:
 *  1 Crows dive at you in the open; their shadows       m22_shade (reach rooftops.laundry_roof under the laundry canopy: from
 *    telegraph the dive                                  ladder_top across roof A's open east side under crow_a's and the
 *                                                        mission's crow_c's circles (crow_b reaches it from roof B); a dodge
 *                                                        on the growing shadow or cover breaks a dive), and on through m22_cap
 *                                                        on the open tank lid (crow_b, crow_c) and roof C (crow_b's edge);
 *                                                        crow_shadow,
 *                                                        crow_dodged, crow_cover, crow_hit (the crows' events),
 *                                                        daylight_exposed (the script, the first lock). Crows never stoop at a
 *                                                        rat on the cable bridge (over the street gap: CROW.sight.gap)
 *  2 Wind gusts at gaps between buildings                m22_bridge (reach roof C over the cable bridge: the gust zone along the
 *                                                        canyon; a sneaking or still rat holds, a gallop is thrown; wind_gust),
 *                                                        m22_ball (back over the cable with the ball)
 *  3 Shiny things: a bottle cap on the water tank, a     m22_ring (deliver the ring from the laundry basket at the nest: route
 *    ring in the laundry, a pachinko ball in a gutter    A's crate stair, laundry line and lagged pipe; shiny_ring,
 *                                                        laundry_line, balance_pipe), m22_cap (deliver the bottle cap from the
 *                                                        tank lid; shiny_cap), m22_ball (deliver the pachinko ball from roof
 *                                                        C's box gutter; shiny_ball, three_shinies, tall_wall): each carried on
 *                                                        its own (the nest takes only the one asked for)
 *  4 Karasu reveals the stolen capsule went to a         m22_end (talk, auto: the composed end talk, Karasu's "Your capsule
 *    Dobu-kai drop at the Inari shrine                   went to a Dobu-kai drop at the Inari shrine"; "Not a feather on you"
 *                                                        first when earned)
 *  moved in (M21): bonito_flakes unlocks, Karasu pays    missions.json moved_in.unlocks (the Dancing Bonito dish) and
 *    part of the deal in katsuobushi                     reward.ingredients (katsuobushi to the pantry), applied with the
 *                                                        reward by the runtime (Karasu's M22_222 line says it)
 * Start: rooftops.ladder_top. End: rooftops.karasu_nest. Time day, weather clear, era present, play as Haru (missions.json).
 *
 * Optional "Never hit by a crow." (custom: the script's raw `no_crow_hit` at the end talk when no crow strike landed all
 * run; kept over restarts). Reward (missions.json, applied by the runtime): 45 cheese; bonito_flakes; katsuobushi.
 * Links: none taken in the job (the ladder down to the alley and the antenna's cable to the shrine are shut).
 */
export const M22_MISSION: MissionDef = {
  id: 'M22',
  title: 'A Crow Wants Shiny Things',
  regions: ['rooftops'],
  start: { region: 'rooftops', anchor: 'ladder_top' },
  variant: { time: 'day', weather: 'clear', era: 'present' },
  playAs: 'haru',
  objectives: [
    { id: M22.shade, type: 'reach', text: 'Cross the roof to the laundry canopy. Hide under cover or dodge when a crow dives', hint: 'Run under cover or press {dodge} just before a diving crow lands', tip: 'Watch the shadow grow. Dodge just before it lands, then run for cover while the crow turns around.', anchor: 'laundry_roof', radius: 0.6, region: 'rooftops' },
    { id: M22.ring, type: 'deliver', text: 'Carry the ring to Karasu’s nest', hint: 'Climb the crates, then walk the laundry line and the pipe', tip: 'The crates are your stairs. Take the line slowly and the pipe more slowly.', at: NEST_DROP, item: SHINIES.ring.prop, marker: 'karasu_nest', region: 'rooftops', after: [M22.shade] },
    { id: M22.cap, type: 'deliver', text: 'Bring Karasu the bottle cap', hint: 'Press {dodge} just before a diving crow lands: there is no cover on the tank', tip: 'Karasu will not wait. Grab it from the tank and run for the nest between dives.', at: NEST_DROP, item: SHINIES.cap.prop, marker: 'karasu_nest', region: 'rooftops', after: [M22.ring] },
    { id: M22.bridge, type: 'reach', text: 'Cross the cable bridge to roof C. Never jump in a gust', hint: 'Wait out the gusts and never jump in one. Walk slow on the wire', tip: 'Gusts come in waves. Stand still on the coping and cross in the lull.', anchor: 'gutter_ball', radius: 1.0, region: 'rooftops', after: [M22.cap] },
    { id: M22.ball, type: 'deliver', text: 'Bring the pachinko ball back: jump up the junction box, then over the cable', hint: 'Jump up the junction box, climb onto the coping, then walk the wire between gusts', tip: 'Box, coping, wire. Three small steps beat one big jump. Wait for the lull.', at: NEST_DROP, item: SHINIES.ball.prop, marker: 'karasu_nest', region: 'rooftops', after: [M22.bridge] },
    // P7-180: the outro (M22_outro.json) plays the end talk with faces in frame, then the fade to the results.
    { id: M22.end, type: 'cutscene', text: 'Listen to Karasu', cutscene: 'M22_outro', region: 'rooftops', after: [M22.ball] },
  ],
  checkpoints: [
    // `face` (P2-133): a restart looks at the next goal.
    { id: 'cp_laundry', region: 'rooftops', anchor: 'laundry_roof', done: [M22.shade], face: 'laundry_ring', label: 'under the laundry canopy' },
    { id: 'cp_nest', region: 'rooftops', anchor: 'karasu_nest', done: [M22.ring], face: 'tank_cap', label: "at Karasu's nest" },
    // At the cable bridge's west end: a fall off the cable (a gust throws a galloping rat) restarts here.
    { id: 'cp_bridge', region: 'rooftops', anchor: 'cable_bridge', done: [M22.cap], face: 'antenna', label: 'at the cable bridge' },
    // P4-064: on roof C once the ball is picked up (a zone the script raises), the ball back in the mouth, facing the way
    // back over the cable: a fall on the return trip no longer repeats the outbound crossing.
    { id: CP_BALL.id, region: 'rooftops', anchor: CP_BALL.anchor, done: [M22.shade, M22.ring, M22.cap, M22.bridge], zone: CP_BALL.zone, face: 'cable_bridge', label: 'on roof C with the ball' },
  ],
  // P2-172: the places the script judges itself (the trigger audit, harness/bin/triggers.mjs).
  spots: [
    { objective: M22.ring, region: 'rooftops', at: 'karasu_nest', radius: 0.42, prompt: 'Give to Karasu', note: "the nest's deliver spot (any facing): open only with the ring in the mouth" },
    { objective: M22.cap, region: 'rooftops', at: 'karasu_nest', radius: 0.42, prompt: 'Give to Karasu', note: "the nest's deliver spot: open only with the bottle cap in the mouth" },
    { objective: M22.ball, region: 'rooftops', at: 'karasu_nest', radius: 0.42, prompt: 'Give to Karasu', note: "the nest's deliver spot: open only with the pachinko ball in the mouth" },
  ],
  // Three wedges off the roads: on the futon airing at the back of the laundry roof (a jump and a pull up), in the shade
  // under the water tank's stand on roof B (a drop off the machine room), on the antenna mast's plinth between its legs.
  cheese: [
    { id: 'cheese_futon', region: 'rooftops', at: [6.6, 0.56, 13.25] },
    { id: 'cheese_stand', region: 'rooftops', at: [13.6, -1.4, 7.2] },
    { id: 'cheese_mast', region: 'rooftops', at: [21.4, 0.14, 10.92] },
  ],
  lines: M22_LINE_OBJECTIVES,
  instructions: M22_INSTRUCTIONS,
  optional: { id: NO_CROW_HIT.id, text: 'Never hit by a crow', kind: 'custom', lostKey: KEEP.hit },
  reward: 45,
  // The third crow (the region spawns two, over roofs A and B): over roof A's north east, spawned with every run and restart.
  actors: [CROW_C],
  // No region link is taken in the job: the ladder down to the alley and the antenna's cable to the shrine stay shut.
  travelGate: () => false,
  onEvent: (e, api) => {
    if (e.type === NO_CROW_HIT.id) api.markOptional(NO_CROW_HIT.id);
  },
  script: createM22Script,
};
