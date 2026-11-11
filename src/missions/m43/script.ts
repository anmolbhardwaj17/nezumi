import m43Dialogue from '../../data/dialogue/M43.json';
import type { Vec3Tuple } from '../../core/events';
import type { DialogueDef } from '../../narrative/dialogue';
import { defsFromFile, registerDialogue, triggersOf } from '../../narrative/dialogueData';
import { DialogueQueue, leadsNow, lineAllowed } from '../../narrative/queue';
import { CHAMBERS, KUJO_ANCHORS } from '../../world/regions/kujo_facility/layout';
import type { MissionScript, MissionScriptHost } from '../runtime/def';
import { buildStepCrate, stepCrateColliders } from './props';
import {
  AISLE_ID,
  BARS_RADIUS,
  BEAT_OF,
  CAGE_STAFF,
  CHAMBER_NEAR,
  CHAMBER_UP,
  COOLDOWN,
  DUCT_END_X,
  EV,
  FACILITY_ID,
  GAS_END_X,
  HAZMAT_NEAR,
  HIGH_GAS_KEY,
  HIGH_LAB_KEY,
  HIGH_Y,
  LAB_END_X,
  LAB_STAFF,
  M43,
  OFF_DUCT_Y,
  RAN_KEY,
  SEEN_KEY,
  STAFF_SPEAKS,
  STAND_STILL,
  TABLE_Y,
  TALK_CLEAR,
  TETSU_NEAR,
  TETSU_RADIUS,
} from './data';
import { outroFor } from '../outro';

/** The talk objectives' dialogues: the brief (the vent's lines) and the finale (the cage's lines, the end, the clean run's line). */
export const BRIEF_ID = 'M43_brief';
export const FINALE_ID = 'M43_end_final';

export function composeBrief(file: unknown): DialogueDef {
  const defs = new Map(defsFromFile(file).map((d) => [d.id, d]));
  return { id: BRIEF_ID, lines: [...(defs.get('M43_open')?.lines ?? [])] };
}

export function composeFinale(file: unknown, _clean: boolean): DialogueDef {
  const defs = new Map(defsFromFile(file).map((d) => [d.id, d]));
  const lines = (id: string) => defs.get(id)?.lines ?? [];
  // P7-210: the outro runs 20 s or less (Tetsu speaks slowly): Tetsu's "Only old, Haru" and the bars' switch and wires stay;
  // Haru's two short lines, Ginko's office pointer (M43_280) and the optional praise (M43_340) are cut.
  return { id: FINALE_ID, lines: [...lines('M43_tetsu_found').filter((l) => l.id === 'M43_240'), ...lines('M43_tetsu_info')] };
}

const PLAY = [M43.duct, M43.lab, M43.gas, M43.tetsu, M43.bars] as const;
const LAB_ON = PLAY;

/** P2-116: the objectives during which each M43.json dialogue may start. The talks play their own composed dialogues. */
export const M43_LINE_OBJECTIVES: Readonly<Record<string, readonly string[]>> = {
  M43_open: [M43.brief],
  [BRIEF_ID]: [M43.brief],
  M43_vent: [M43.duct, M43.lab],
  M43_optional: [M43.duct, M43.lab, M43.gas],
  M43_camera: LAB_ON,
  M43_hazmat: LAB_ON,
  M43_breath: LAB_ON,
  M43_gas: [M43.gas],
  M43_gas_warn: [M43.gas],
  M43_gas_mid: [M43.gas],
  M43_gas_late: [M43.gas],
  M43_cage_room: [M43.tetsu, M43.bars],
  M43_caught: PLAY,
  M43_retry: PLAY,
  M43_idle: PLAY,
  [FINALE_ID]: [M43.talk],
};

/** P6-051: what "Seen!" may cut mid line: the running talk on the way, never Tetsu's or Karasu's. */
export const M43_STALE = ['M43_vent', 'M43_optional', 'M43_camera', 'M43_hazmat', 'M43_breath', 'M43_gas', 'M43_gas_warn', 'M43_gas_mid', 'M43_gas_late', 'M43_cage_room', 'M43_retry', 'M43_idle'] as const;

/** The dialogue that takes over from the vent's chatter as the lab opens up: Haru is in a camera's sweep from the branch on. */
const M43_LEADS: Readonly<Record<string, readonly string[]>> = { M43_camera: [M43.lab] };
/** The steps Ginko talks about the staff in: never at the chambers, that stage is the lamp's. */
const STAFF_TALK: ReadonlySet<string> = new Set([M43.lab, M43.tetsu, M43.bars]);

/**
 * Instruction lines (P2-129): none. Each step's HUD text and hint carry what to do; Ginko's gas lines answer the lamp when the
 * rat is by a chamber at a red lamp and the stage is free (tried again each lamp). Staff lines play in the lab, or the cage room.
 */
export const M43_INSTRUCTIONS: Readonly<Record<string, readonly string[]>> = {};

const flat = (a: readonly number[], b: readonly number[]): number => Math.hypot((a[0] ?? 0) - (b[0] ?? 0), (a[2] ?? 0) - (b[2] ?? 0));
const inBox = (p: Vec3Tuple, b: { min: readonly number[]; max: readonly number[] }): boolean => p[0] > (b.min[0] ?? 0) && p[0] < (b.max[0] ?? 0) && p[2] > (b.min[2] ?? 0) && p[2] < (b.max[2] ?? 0) && p[1] < (b.max[1] ?? 0);
const nearChamber = (p: Vec3Tuple, b: { min: readonly number[]; max: readonly number[] }): boolean => {
  const dx = Math.max((b.min[0] ?? 0) - p[0], 0, p[0] - (b.max[0] ?? 0));
  const dz = Math.max((b.min[2] ?? 0) - p[2], 0, p[2] - (b.max[2] ?? 0));
  return Math.hypot(dx, dz) <= CHAMBER_NEAR && p[1] < CHAMBER_UP;
};
const ALERTED = new Set(['alert', 'investigate', 'search']);
const BARS = KUJO_ANCHORS['tetsu_bars']?.pos as Vec3Tuple;

/**
 * M43 director (P6-017). Tetsu's cast body stands in the cage (the region's own Tetsu is hidden for the whole run, so the talk
 * two-shot frames him). The steps are zones, so neither route nor a fall skips one: past the branch or off the duct, the
 * corridor's opening, the cage room. The script raises every `event:` trigger of M43.json. A camera's alert is a detection and
 * the alarm: the nearest man is on his way (the camera's own call) and the room's other man is tipped to the spot; Ginko's
 * "Seen!". Haru up on the table at the bars with nobody on to him: the main aisle's man is called off, Tetsu's talk starts.
 */
export function createM43Script(host: MissionScriptHost): MissionScript {
  const triggers = triggersOf(m43Dialogue);
  const fileDefs = defsFromFile(m43Dialogue);
  const known = new Set(fileDefs.map((d) => d.id));
  const queue = new DialogueQueue(host.dialogue, lineAllowed(M43_LINE_OBJECTIVES, () => host.current()), undefined, { leads: leadsNow(M43_LEADS, () => host.current()) });
  registerDialogue(composeBrief(m43Dialogue));
  registerDialogue(outroFor('M43', composeFinale(m43Dialogue, host.kept?.(SEEN_KEY) !== true)));

  let cur: string | null = null;
  let enteredAt = host.elapsed();
  let regionDirty = true;
  let stagedRestart = false;
  const once = new Set<string>();
  const last: Record<string, number> = {};
  const removers: Array<() => void> = [];
  let stillFrom: { at: Vec3Tuple | null; t: number } = { at: null, t: host.elapsed() };
  /** Where Haru stood still last (the talk's two-shot needs him stopped, not on his last step). */
  let stoodFrom: { at: Vec3Tuple | null; t: number } = { at: null, t: host.elapsed() };
  /** The chamber whose lamp went red with the rat by it (Ginko's clear line waits for that chamber). */
  let warned: string | null = null;

  const beatNow = (): number => BEAT_OF[cur ?? ''] ?? 0;
  const seen = (): boolean => host.kept?.(SEEN_KEY) === true;
  const fire = (trigger: string, beat = beatNow()): void => {
    for (const id of triggers[trigger] ?? []) {
      if (!known.has(id)) continue;
      if (id.includes('_b')) queue.bark(id);
      else queue.say(id, beat);
    }
  };
  /** Raises an `event:` trigger of the file (a raw mission event too, for the verify log) and says its lines. */
  const event = (type: string, data?: Record<string, unknown>): void => {
    host.emit(type, data);
    fire(`event:${type}`);
  };
  const eventOnce = (type: string, data?: Record<string, unknown>): boolean => {
    if (once.has(type)) return false;
    once.add(type);
    event(type, data);
    return true;
  };
  const quiet = (): boolean => !queue.busy && !host.dialogue.active;
  const cooled = (key: string, gap: number): boolean => {
    const now = host.elapsed();
    if (now - (last[key] ?? -Infinity) < gap) return false;
    last[key] = now;
    return true;
  };
  /** A staff bark of the file: only with a man within `STAFF_SPEAKS` m (the speaker stands near) and no line up. */
  const barkNear = (type: string): boolean => {
    const feet = host.feet();
    if (!feet || once.has(type) || !quiet()) return false;
    if (!host.guards().some((g) => g.archetype === 'kujo_staff' && flat(g.pos, feet) < STAFF_SPEAKS)) return false;
    once.add(type);
    event(type);
    return true;
  };

  const setup = (): void => {
    // Tetsu's cast body stands in the cage from the chambers on: never two of him.
    host.stageRegion?.({ kujo: { tetsu: false } });
    // The sample crate against his table, the way up to the bars.
    for (const off of removers.splice(0)) off();
    const crate = buildStepCrate();
    const offObject = host.addObject(crate.object);
    const offColliders = host.addColliders?.(stepCrateColliders(), 'm43_step_crate');
    removers.push(() => {
      offObject();
      offColliders?.();
      crate.dispose();
    });
    if (stagedRestart || host.fresh) return;
    stagedRestart = true;
    // A restart at a checkpoint reached up on the duct goes back on the duct (the anchor is the floor way's).
    const cp = host.checkpointAnchor();
    if (cp === 'gas_chamber' && host.kept?.(HIGH_LAB_KEY)) host.placePlayer('a_corridor');
    else if (cp === 'cage_room' && host.kept?.(HIGH_GAS_KEY)) host.placePlayer('a_fan_box');
  };

  const enter = (id: string): void => {
    const beat = BEAT_OF[id] ?? 0;
    queue.dropBefore(beat);
    // The first step of this script: a restart after a catch says Ginko's retry line.
    if (!once.has('started')) {
      once.add('started');
      if (host.kept?.(RAN_KEY) && !host.fresh && id !== M43.brief) event(EV.retry);
      host.keep?.(RAN_KEY);
    }
    switch (id) {
      case M43.duct:
        eventOnce(EV.ventEntered);
        break;
      case M43.lab:
        // The lab opens up here: Ginko's cameras first (`M43_LEADS`), the quickest way across is about 13 s.
        eventOnce(EV.cameraFirst, { by: 'cam_lab' });
        break;
      case M43.gas:
        eventOnce(EV.gasChamber);
        break;
      case M43.tetsu:
        fire('beat:3', beat);
        break;
      case M43.talk:
        queue.yieldStage(); // P7-180: the outro step: nothing more from our queue (the line on screen finishes)
        host.emit(EV.foundTetsu);
        if (!seen()) {
          host.emit(EV.optionalDone);
          once.add(EV.optionalDone);
        }
        break;
    }
  };

  const syncObjective = (): void => {
    const c = host.current();
    if (c === cur) return;
    cur = c;
    enteredAt = host.elapsed();
    queue.prune();
    if (c) enter(c);
  };

  /** Haru was seen: the optional is lost for the run, Ginko's "Seen!" at once. */
  const sawHaru = (): void => {
    if (!seen()) {
      host.keep?.(SEEN_KEY);
      registerDialogue(outroFor('M43', composeFinale(m43Dialogue, false)));
    }
    if (cur === M43.talk || cur === M43.brief || !cooled('detected', COOLDOWN.detected)) return;
    // About now: it cuts Ginko's flavour (`M43_STALE`), never a talk.
    queue.clear();
    host.dialogue.stop?.();
    fire(`event:${EV.detected}`);
  };

  /** The alarm: a camera saw Haru. It calls the nearest man itself; the room's other man is tipped to the spot too. */
  const alarm = (by: string, pos: Vec3Tuple | null): void => {
    const room = pos && pos[0] < GAS_END_X ? LAB_STAFF : CAGE_STAFF;
    const sent: string[] = [];
    if (pos) for (const id of room) if (host.tipGuard(id, [pos], 14)) sent.push(id);
    host.emit(EV.alarm, { by, pos, sent });
    host.bus.emit('mission:event', { type: EV.detected, data: { source: 'm43_camera', by } });
  };

  const offs = [
    host.bus.on('mission:event', (e) => {
      if (e.type === 'objective_start') {
        syncObjective();
        queue.step();
        return;
      }
      const data = (e.data ?? {}) as { source?: string; by?: string; pos?: Vec3Tuple };
      if (data.source === 'mission') return;
      if (e.type === 'camera_spotted') alarm(String(data.by ?? 'camera'), data.pos ?? null);
      else if (e.type === 'camera_seen_first') eventOnce(EV.cameraFirst, { by: data.by ?? null });
      else if (e.type === 'detected') sawHaru();
    }),
    host.bus.on('region:loaded', () => {
      regionDirty = true;
    }),
    host.bus.on('ai:breath', (e) => {
      if (e.heard && cur && STAFF_TALK.has(cur) && once.has(EV.hazmatFirst) && quiet()) eventOnce(EV.hazmatBreath, { by: e.id });
    }),
    host.bus.on('gas:phase', (e) => {
      const feet = host.feet();
      if (!feet || cur !== M43.gas) return;
      const box = CHAMBERS.find((c) => c.id === e.id);
      if (!box) return;
      const near = nearChamber(feet, box);
      if (e.phase === 'warning') {
        if (inBox(feet, box)) {
          // Too late: this cuts any flavour, it is about the next seconds.
          if (!once.has(EV.gasRisk)) {
            queue.clear();
            host.dialogue.stop?.();
            warned = e.id;
            eventOnce(EV.gasRisk, { id: e.id });
          }
        } else if (near) {
          // The first warning with the stage free is Ginko's (one shot, tried again a lamp later); the staff's bark comes after it.
          if (!once.has('warn')) {
            if (quiet()) {
              once.add('warn');
              warned = e.id;
              // The real bus event's line (M43_gas_warn).
              fire('event:gas:phase');
            }
          } else barkNear(EV.gasCycleStart);
        }
      } else if (e.phase === 'safe' && e.prev === 'clear' && near && warned === e.id && quiet()) eventOnce(EV.gasClear, { id: e.id });
    }),
    host.bus.on('dialogue:line', (e) => {
      // Tetsu's "These bars answer to one switch" (the talk's second part, its lines are the talk's): raised for the log.
      if (e.line === 'M43_260' && !once.has(EV.tetsuWarns)) {
        once.add(EV.tetsuWarns);
        host.emit(EV.tetsuWarns);
      }
    }),
  ];

  /** The zones that end the scripted steps, the places that raise a line once. */
  const stepPlaces = (feet: Vec3Tuple): void => {
    if (!stoodFrom.at || Math.hypot(feet[0] - stoodFrom.at[0], feet[1] - stoodFrom.at[1], feet[2] - stoodFrom.at[2]) > 0.01) stoodFrom = { at: feet, t: host.elapsed() };
    if (cur === M43.duct) {
      if (feet[0] >= DUCT_END_X || feet[1] < OFF_DUCT_Y) host.complete(M43.duct);
    } else if (cur === M43.lab) {
      if (feet[0] >= LAB_END_X) {
        if (feet[1] > HIGH_Y) host.keep?.(HIGH_LAB_KEY);
        host.complete(M43.lab);
      }
    } else if (cur === M43.gas) {
      if (feet[1] > HIGH_Y && !once.has('gas_high')) {
        once.add('gas_high');
        host.setHint?.('Keep to the duct over the chambers, on through the wall into the cage room');
      }
      if (feet[0] >= GAS_END_X) {
        if (feet[1] > HIGH_Y) host.keep?.(HIGH_GAS_KEY);
        host.complete(M43.gas);
      }
    } else if (cur === M43.tetsu || cur === M43.bars) {
      const cage = KUJO_ANCHORS['tetsu_cage']?.pos as Vec3Tuple;
      if (flat(cage, feet) <= TETSU_NEAR && quiet()) eventOnce(EV.tetsuEncourages);
      if (cur === M43.tetsu) {
        if (flat(cage, feet) <= TETSU_RADIUS) host.complete(M43.tetsu);
      } else {
        const calm = !host.guards().some((g) => ALERTED.has(g.state));
        // A radio call as the climb starts: the man on the main aisle goes to its west end and stands there, his back to the cage.
        // The crate stands on his aisle's line: left walking his lane he looks straight at a rat climbing it, at the end of the stealth.
        if (calm && !once.has('called_off')) {
          once.add('called_off');
          const west = KUJO_ANCHORS['staff_aisle_w']?.pos as Vec3Tuple;
          host.routeGuard?.(AISLE_ID, [{ pos: [west[0], 0, west[2]], wait: 9999, yaw: -Math.PI / 2 }, { pos: [west[0] - 0.4, 0, west[2]], wait: 9999, yaw: -Math.PI / 2 }], 'pingpong');
        }
        // Tetsu talks once he is well off (he would stand in the talk's two-shot).
        if (flat(BARS, feet) <= BARS_RADIUS && feet[1] > TABLE_Y && calm && host.elapsed() - stoodFrom.t >= STAND_STILL && !host.guards().some((g) => flat(g.pos, feet) < TALK_CLEAR)) host.complete(M43.bars);
      }
    }
    // Ginko's hazmat lines: the first man near once the stage is free, so nothing can drop them: in the lab, or for a rat too quick
    // for that in the cage room (from the duct he is a shape below).
    if (cur && STAFF_TALK.has(cur) && !once.has(EV.hazmatFirst) && quiet() && host.elapsed() - enteredAt > 1 && host.guards().some((g) => g.archetype === 'kujo_staff' && flat(g.pos, feet) < HAZMAT_NEAR)) eventOnce(EV.hazmatFirst);
    // The dare, in the first free moment after the cameras and the staff, before the lamp's first warning.
    if (((cur === M43.lab && once.has(EV.hazmatFirst)) || (cur === M43.gas && !warned)) && quiet()) eventOnce(EV.optionalGoal);
    if (cur === M43.lab && host.elapsed() - enteredAt > 3) barkNear(EV.patrolStart);
    if (cur === M43.tetsu && host.elapsed() - enteredAt > 5) barkNear(EV.cameraCheck);
  };

  return {
    step(): void {
      syncObjective();
      const feet = host.feet();
      if (feet && host.region() === FACILITY_ID && regionDirty) {
        regionDirty = false;
        setup();
      }
      if (feet) stepPlaces(feet);
      queue.step();
      // Ginko's nudge for a player who stands still a long while (30 s without moving on this step).
      if (feet && (!stillFrom.at || flat(feet, stillFrom.at) > 0.25 || Math.abs(feet[1] - stillFrom.at[1]) > 0.25)) stillFrom = { at: feet, t: host.elapsed() };
      if (cur && PLAY.includes(cur as (typeof PLAY)[number]) && host.elapsed() - Math.max(enteredAt, stillFrom.t) > 30 && !queue.busy && !once.has(`idle_${cur}`)) {
        once.add(`idle_${cur}`);
        fire('idle:30');
      }
    },
    dispose(): void {
      for (const off of offs) off();
      for (const off of removers.splice(0)) off();
      queue.clear();
      host.setMarker(null);
      host.stageRegion?.(null);
    },
  };
}
