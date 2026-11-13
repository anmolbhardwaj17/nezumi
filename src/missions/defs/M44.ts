import { ALL_OUT, CHEESE, CUTSCENE, FACILITY_ID, FLOOR_RADIUS, FUSE_STAND, HARBOR_ID, lineTogether, M44, NORTH_NEAR, TRAP_STAND } from '../m44/data';
import { createM44Script, FREED_ID, M44_INSTRUCTIONS, M44_LINE_OBJECTIVES, M44_STALE } from '../m44/script';
import type { MissionDef } from '../runtime/def';
import { PRISONERS_LOST } from '../runtime/retry';

/**
 * M44 "Cages" (chapter 5, night, storm, present; play as Haru; the Kujo facility, then the harbor). missions.json: "regions":
 * ["kujo_facility", "harbor"], "start": "kujo_facility.security_office", "end": "harbor.warehouse_floor", "time": "night", "weather":
 * "storm", "era": "present", "play_as": "haru". The four beats of missions.json and the moved_in note, and the objectives that carry them:
 *  1 Gnaw the security office wires to unlock the cages.   m44_wires (scripted: three wires under the desk, the third is the master:
 *                                                          `cages:open`. The screens over the desk show Tetsu's trolley rolling out)
 *  2 Open the sprinkler valve to blind the cameras and     m44_valve (scripted: the wheel in the service corridor, past the round
 *    drive the staff out.                                  man: `sprinklers_on`; three men leave, the two nearest take the dock's posts)
 *  3 Lead the escape: 8 rats follow your squeak through    m44_north (scripted: the north aisle, the seven out of their cages),
 *    the conveyor and loading dock.                        m44_lock (scripted: the eighth's field trap, a rescue chew of its string),
 *                                                          m44_talk (talk, auto: "you freed us", "the blue boat"),
 *                                                          m44_fuse (scripted: ahead alone by route C, the hall's cable bitten: the two
 *                                                          men leave the door for the box; back by the office slot),
 *                                                          m44_gather (scripted: the squeak calls all eight),
 *                                                          m44_belt (scripted: the escort route, onto the belt, through the curtain),
 *                                                          m44_dock (reach dock_lip: past the door, the link fires with the line close)
 *  moved_in: first visit to the harbor (loading dock).     m44_culvert (reach harbor.facility_gate: the storm culvert with the line
 *                                                          behind), harbor_first_sight
 *  4 Tetsu's cage is empty: they moved him to the          m44_floor (scripted: harbor.warehouse_floor with the line close), m44_empty
 *    Kujo boat.                                            (the cutscene M44_empty: the trolley, the empty cage, all the rats)
 * Routes (regions.json kujo_facility, layout.ts ROUTES): C "over the office" (Haru alone, the bot's way to the hall), E "the escort
 * route" (the line). A player may ride the belt or run D ahead instead. Enemies: five kujo_staff (`STAFF`, missions.json, spawned by the script in the facility: a start at the harbor's checkpoint has none) and the region's
 * cameras until the rain fogs them. Fail: the fifth grab (fewer than 4 left, `prisoners_lost`); a catch of Haru is the usual catch. Optional "Every prisoner
 * escapes." (custom: the script marks it at the warehouse floor with no rat lost). Reward (missions.json, applied by the runtime): 60
 * cheese. Cast: the Dobu-kai rats of the line speak `dobu_grunt` (`userData.speaker`), Ginko is the handler, Denki the radio.
 * Links: the dock's lip (after the belt, with the line close); no way back.
 */
export const M44_MISSION: MissionDef = {
  id: 'M44',
  title: 'Cages',
  regions: [FACILITY_ID, HARBOR_ID],
  start: { region: FACILITY_ID, anchor: 'security_office' },
  variant: { time: 'night', weather: 'storm', era: 'present' },
  playAs: 'haru',
  barkers: ['kujo_staff'],
  objectives: [
    { id: M44.wires, type: 'scripted', markerIcon: 'icon_master_switch', text: 'Bite through the three wires', hint: 'Hold {gnaw} at the wires under the desk, one wire at a time', tip: 'The wires run along the wall under the desk. Three bites, then the cages open.', marker: 'office_wires', region: FACILITY_ID },
    { id: M44.valve, type: 'scripted', markerIcon: 'icon_valve_wheel', text: 'Turn the sprinkler wheel', hint: 'Slip past the man in the service corridor, then hold {interact} at the red wheel', tip: 'Wait until he walks to the cage room door. Then cross, and turn the wheel.', marker: 'sprinkler_valve', region: FACILITY_ID, after: [M44.wires] },
    { id: M44.north, type: 'scripted', text: 'Find the prisoners in the cage room', hint: 'Go through the cage room, round to the north aisle. The rain has blinded the cameras', tip: 'Let the staff leave first. Then the north aisle, past the racks.', marker: 'cage_north', region: FACILITY_ID, after: [M44.valve] },
    { id: M44.lock, type: 'scripted', markerIcon: 'icon_cage_lock_string', text: 'Free the last prisoner', hint: 'Hold {gnaw} at the string that ties his trap shut', tip: 'The switch never reached that trap. Chew the string on its door.', marker: 'm44_trap_spot', region: FACILITY_ID, after: [M44.north] },
    { id: M44.talk, type: 'talk', text: 'Listen to the prisoners', dialogue: FREED_ID, auto: true, region: FACILITY_ID, after: [M44.lock] },
    { id: M44.fuse, type: 'scripted', text: 'Lure the two men off the dock', hint: 'Go ahead alone, along the belt or over the office. Bite the cable at the hall box', tip: 'Bite the cable, then get out by the floor slot beside it before they reach you.', marker: 'm44_fuse_spot', region: FACILITY_ID, after: [M44.talk] },
    { id: M44.gather, type: 'scripted', text: 'Go back and call the prisoners', hint: 'Slip out by the floor slot. Press {squeak} by the prisoners: all must follow you', tip: 'Stand among them and squeak. A squeak reaches six metres.', marker: 'cage_north', region: FACILITY_ID, after: [M44.fuse] },
    { id: M44.belt, type: 'scripted', text: 'Lead the line along the belt', hint: 'Run at the belt, tap {jump} at its head, and ride. They hop on behind you', tip: 'A run and a low hop. From a stand you climb, and they cannot follow a climb.', marker: 'belt_head', region: FACILITY_ID, after: [M44.gather] },
    { id: M44.dock, type: 'reach', text: 'Lead them out of the roll door', hint: 'Walk, do not sneak. Keep them close behind you', tip: 'Off the belt and straight for the door. If they sit down, squeak again.', anchor: 'dock_lip', radius: 0.6, region: FACILITY_ID, after: [M44.belt] },
    { id: M44.culvert, type: 'reach', text: 'Take them through the culvert', hint: 'Follow the pipe to the harbor gate', tip: 'One long pipe. Keep walking and they will keep up.', anchor: 'facility_gate', radius: 1.0, region: HARBOR_ID, after: [M44.dock] },
    { id: M44.floor, type: 'scripted', text: 'Lead them to the warehouse floor', hint: 'Go in through the west door, to the trolley', tip: 'In through the open door, then straight to the trolley.', marker: 'warehouse_floor', region: HARBOR_ID, after: [M44.culvert] },
    { id: M44.empty, type: 'cutscene', text: 'Watch the trolley: Tetsu’s cage is empty', cutscene: CUTSCENE, region: HARBOR_ID, after: [M44.floor] },
  ],
  checkpoints: [
    // `face` (P2-133): a restart looks at the next goal. Each load stages what is done (the wires, the rain, the trap, the box).
    { id: 'cp_rain', region: FACILITY_ID, anchor: 'sprinkler_valve', done: [M44.wires, M44.valve], face: 'cage_room', label: 'at the wheel' },
    { id: 'cp_line', region: FACILITY_ID, anchor: 'cage_north', done: [M44.wires, M44.valve, M44.north, M44.lock, M44.talk, M44.fuse], face: 'belt_head', label: 'with the prisoners' },
    { id: 'cp_harbor', region: HARBOR_ID, anchor: 'facility_gate', done: [M44.wires, M44.valve, M44.north, M44.lock, M44.talk, M44.fuse, M44.gather, M44.belt, M44.dock, M44.culvert], face: 'west_door', label: 'at the harbor gate' },
  ],
  // P2-172: the places the script judges itself (the trigger audit, harness/bin/triggers.mjs).
  spots: [
    { objective: M44.wires, region: FACILITY_ID, at: 'office_wires', radius: 0.3, note: 'judged by the wires: the third cut raises cages:open (gnaw prompts in reach at each)' },
    { objective: M44.valve, region: FACILITY_ID, at: 'sprinkler_valve', radius: 0.42, note: 'judged by the wheel: the 3 s held turn raises sprinklers_on (a hold prompt)' },
    { objective: M44.north, region: FACILITY_ID, at: 'cage_north', radius: NORTH_NEAR, note: 'within 2.6 m of the north aisle west of the prisoners' },
    { objective: M44.lock, region: FACILITY_ID, at: 'm44_trap_spot', radius: 0.3, note: `a gnaw prompt on the trap's string, Haru's stand ${TRAP_STAND.join(', ')}` },
    { objective: M44.fuse, region: FACILITY_ID, at: 'm44_fuse_spot', radius: 0.3, note: `a gnaw prompt on the box's cable, Haru's stand ${FUSE_STAND.join(', ')}` },
    { objective: M44.gather, region: FACILITY_ID, radius: null, note: 'judged by the line: every prisoner left is in it (a squeak within 6 m)' },
    { objective: M44.belt, region: FACILITY_ID, radius: null, note: 'a line, not a spot: past the strip curtain into the hall, on any level' },
    { objective: M44.floor, region: HARBOR_ID, at: 'warehouse_floor', radius: FLOOR_RADIUS, note: 'within 0.6 m of warehouse_floor with the line within 6 m' },
  ],
  cheese: [
    { id: 'cheese_crate', region: FACILITY_ID, at: [...CHEESE.crate] },
    { id: 'cheese_desk', region: FACILITY_ID, at: [...CHEESE.desk] },
    { id: 'cheese_stair', region: HARBOR_ID, at: [...CHEESE.stair] },
  ],
  lines: M44_LINE_OBJECTIVES,
  instructions: M44_INSTRUCTIONS,
  staleLines: M44_STALE,
  optional: { id: ALL_OUT, text: 'Every prisoner escapes', kind: 'custom' },
  reward: 60,
  travelGate: (link, now) => {
    // Out at the dock's lip once the line has ridden the belt, with every rat left close behind.
    if (link.via === 'loading_dock') return now.done.includes(M44.belt) && lineTogether(now.prisoners);
    return false;
  },
  onEvent: (e, api) => {
    if (e.type === 'prisoners_lost') api.fail(PRISONERS_LOST);
    if (e.type === ALL_OUT) api.markOptional(ALL_OUT);
  },
  script: createM44Script,
};
