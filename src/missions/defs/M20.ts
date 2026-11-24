import { CAPSULE } from '../m04/capsule';
import { AMBUSH, FIVE_HITS, inBack, M20 } from '../m20/data';
import { createM20Script, FINALE_CUTSCENE, GOT_AWAY, M20_INSTRUCTIONS, M20_LINE_OBJECTIVES } from '../m20/script';
import type { MissionDef } from '../runtime/def';
import { THIEF_LOST } from '../runtime/retry';

/**
 * M20 "The Ambush" (chapter 2 finale, night, heavy rain, present; play as Haru; the Golden Dragon pachinko parlour, the back
 * alley, the storm drains). The four beats of missions.json (nothing moved in but the fedora's unlock from M19), and the
 * objectives that carry them:
 *  1 Head for the staff room as usual                    m20_staff (scripted: start at pachinko.entrance with the capsule in
 *                                                          the mouth; the hall is empty and quiet, "Where are the staff?"; done
 *                                                          the moment he is down on the floor of the staff corridor or the
 *                                                          staff room: by the staff door, the cable line or the duct)
 *  2 Ambush: three Dobu-kai rats; fight or flee; the      m20_ambush (scripted: the three grunts step out round him, stare while
 *    thief grabs the capsule                               the lines play, then fight as one group; done at the grab: two grunts
 *                                                          beaten, 40 s of fight, or he ran (3 m clear of them, or out into the hall); the
 *                                                          thief pulls the capsule from his mouth, the grunts run off)
 *  3 Chase the thief through the machine rows, out the    m20_chase (scripted: the thief's run, P3-015, out of the corridor,
 *    back, down the alley (scripted chase)                 west down the middle aisle, round island B, back along the back
 *                                                          aisle, up the corridor and out the back exit: done when he is out),
 *                                                          m20_alley (scripted: out the back exit after him; he runs ahead down
 *                                                          the flooded alley to the drain culvert: done when he dives in).
 *                                                          Losing him (`thief:lost`: over 8 m behind for 6 s) restarts at the
 *                                                          chase's checkpoint with the "Lost him" toast.
 *  4 He dives into the storm drain. Cutscene: Gonzo     m20_drain (reach back_alley.drain_entrance: into the culvert after
 *    rises from black water                                him), m20_grate (reach storm_drains.entrance_grate: down in the
 *                                                          entrance chamber), m20_end (the Chapter 2 finale cutscene CH2_end,
 *                                                          P3-036: the thief runs out of the culvert and dives into the black
 *                                                          water, Gonzo rises, "Tell the old man the gutters belong to the
 *                                                          Dobu-kai now.", sinks back; Ginko calls Haru home; the Chapter 2
 *                                                          complete and Chapter 3 cards; a skip completes it too)
 * Start: pachinko.entrance. End: storm_drains.entrance_grate. Time night, weather heavy_rain (missions.json); the parlour
 * stays dry inside (regions.json pachinko lists only clear: decisions.md P3-035) and the rain line plays in the alley's flood.
 *
 * A knock out in the fight (three bites) is the caught flow: back at cp_ambush by the staff door, the capsule in the mouth, the
 * grunts waiting in the corridor again. Optional "Land 5 hits." (custom: five bites or lunges landed on Dobu-kai rats, kept
 * over restarts). Reward (missions.json, applied by the runtime): 50 cheese; the fedora (items.json, unlock M20) unlocks.
 * Links: out the back exit once the thief is out (the chase beat done); into the drain once he dived (the alley's culvert leads
 * to the storm drains here, not the den); nothing leads back.
 */
export const M20_MISSION: MissionDef = {
  id: 'M20',
  title: 'The Ambush',
  regions: ['pachinko', 'back_alley', 'storm_drains'],
  start: { region: 'pachinko', anchor: 'entrance' },
  variant: { time: 'night', weather: 'heavy_rain', era: 'present' },
  // P4-050: the Dobu-kai rats it adds at run time (the three grunts' ambush, the thief with the capsule): meshed and
  // compiled with the loads.
  runtimeActors: { pachinko: { rivals: [{ kind: 'grunt', pool: 3 }, { kind: 'thief', carry: 'capsule' }] }, back_alley: { rivals: [{ kind: 'thief', carry: 'capsule' }] } },
  objectives: [
    { id: M20.staff, type: 'scripted', text: 'Go to the staff room at the back', hint: 'Use the staff door, or climb the duct', tip: 'Back of the hall, past the machines. Use the duct if the door is watched.', marker: 'm20_staff_in', region: 'pachinko' },
    { id: M20.ambush, type: 'scripted', text: 'Fight them off, or run', hint: 'Dodge when one rears back. Keep a wall behind you', tip: 'Back to a wall, dodge when one rears, bite on the recovery. Or just run.', marker: 'm20_corridor', region: 'pachinko', after: [M20.staff] },
    { id: M20.chase, type: 'scripted', text: 'Chase the thief. Do not lose him', hint: 'Keep him in sight', tip: 'Do not sprint blind. Stay close enough to see his tail, and no closer.', marker: 'back_exit', region: 'pachinko', after: [M20.ambush] },
    { id: M20.alley, type: 'scripted', text: 'Follow him down the alley', hint: 'Keep him in sight', tip: 'He cuts corners. Cut them too, and watch for the drain at the end.', marker: 'drain_entrance', region: 'back_alley', after: [M20.chase] },
    { id: M20.drain, type: 'reach', text: 'Follow him into the drain', tip: 'The drain mouth is at the end of the alley. Do not think about it, just go.', anchor: 'drain_entrance', radius: 0.3, region: 'back_alley', after: [M20.alley] },
    { id: M20.grate, type: 'reach', text: 'Drop down into the storm drain', tip: 'It is a drop. Land, shake it off, keep moving.', anchor: 'entrance_grate', radius: 0.5, region: 'storm_drains', after: [M20.drain] },
    // P3-036: the Chapter 2 finale cutscene (the dive, Gonzo rising from the black water, both chapter cards).
    { id: M20.end, type: 'cutscene', text: 'Meet Gonzo', cutscene: FINALE_CUTSCENE, region: 'storm_drains', after: [M20.grate] },
  ],
  checkpoints: [
    // `face` (P2-133): a restart looks at the next goal. By the staff door, the grunts waiting in the corridor beyond it.
    { id: 'cp_ambush', region: 'pachinko', anchor: 'staff_door', done: [M20.staff], face: 'm20_corridor' },
    // In the corridor after the grab, the thief ahead by the staff door.
    { id: 'cp_chase', region: 'pachinko', anchor: 'm20_chase', done: [M20.ambush], face: 'staff_door' },
    // On the arcade's back landing, the thief ahead in the flooded alley.
    { id: 'cp_alley', region: 'back_alley', anchor: 'arcade_step', done: [M20.chase], face: 'drain_entrance' },
  ],
  // P2-172: the places the script judges itself (the trigger audit, harness/bin/triggers.mjs).
  spots: [
    { objective: M20.staff, region: 'pachinko', radius: null, zone: inBack, note: 'judged by the floor: the feet down on the staff corridor or the staff room floor (the whole corridor, wall to wall)' },
    { objective: M20.ambush, region: 'pachinko', radius: null, note: `judged by the fight: two grunts beaten, ${AMBUSH.fightMax} s of fight, or he ran (every grunt ${AMBUSH.flee} m off for ${AMBUSH.fleeFor} s, or out into the hall)` },
    { objective: M20.chase, region: 'pachinko', radius: null, note: 'judged by the thief: out of the back exit (thief:goal)' },
    { objective: M20.alley, region: 'back_alley', radius: null, note: 'judged by the thief: into the drain culvert (thief:goal)' },
  ],
  // Three wedges: in island B's service gap (east of the chimney), on the corridor's carton stack under the cable line's end
  // (route A), behind the trash bags' west end in the alley (after the dive, on the way to the drain).
  cheese: [
    { id: 'cheese_gap_b', region: 'pachinko', at: [3.7, 0, 8.0] },
    { id: 'cheese_stack', region: 'pachinko', at: [15.37, 0.9, 6.12] },
    { id: 'cheese_trash', region: 'back_alley', at: [8.95, 0, -1.28] },
  ],
  lines: M20_LINE_OBJECTIVES,
  instructions: M20_INSTRUCTIONS,
  // The capsule cannot be dropped at will (the thief takes it).
  holdCarry: [CAPSULE.id],
  optional: { id: FIVE_HITS.id, text: 'Land 5 hits', kind: 'custom' },
  reward: 50,
  travelGate: (link, now) => {
    // Out the back exit only once the thief is out; into the drain only once he dived (to the storm drains); no way back.
    if (link.via === 'back_exit') return now.done.includes(M20.chase);
    if (link.via === 'drain_entrance') return link.to === 'storm_drains' && now.done.includes(M20.alley);
    return false;
  },
  onEvent: (e, api) => {
    if (e.type === FIVE_HITS.id) api.markOptional(FIVE_HITS.id);
    if (e.type === GOT_AWAY) api.fail(THIEF_LOST);
  },
  script: createM20Script,
};
