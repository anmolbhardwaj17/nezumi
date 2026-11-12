import m31Dialogue from '../../data/dialogue/M31.json';
import type { Vec3Tuple } from '../../core/events';
import type { DialogueDef } from '../../narrative/dialogue';
import { defsFromFile, registerDialogue, triggersOf } from '../../narrative/dialogueData';
import { DialogueQueue, lineAllowed } from '../../narrative/queue';
import type { Interactable } from '../../systems/interact';
import { REACH_ANCHORS, REACH_FLOWS, TOWERS } from '../../world/regions/storm_drains/reachLayout';
import type { RuntimeActorLooks } from '../../world/arrival';
import type { MissionScript, MissionScriptHost } from '../runtime/def';
import {
  AGAINST_FOR,
  AGAINST_SHARE,
  BEAT_OF,
  CAMP_IDS,
  CAMP_SPAWNS,
  DRAINS_ID,
  EEL_AT,
  EEL_RADIUS,
  EEL_TAKE,
  EV,
  gateMarker,
  KEEP,
  LAMP_NEAR,
  M31,
  MESSAGE_AT,
  MESSAGE_RADIUS,
  MESSAGE_TAKE,
  onNorthQuay,
  queueBeat,
  SENTRY_IDS,
  SHELF_FOOT_NEAR,
} from './data';
import { createStashKit, type StashKit } from './stash';
import { outroFor } from '../outro';

/**
 * The end talk at the grate (the talk objective `m31_end` plays it): Ginko's "Message safe. Eel too.", Haru's joke about the
 * lamps, Ginko's "They will be angrier tomorrow"; never seen all run, then her "Not once seen. Even the lamps are jealous."
 * (`M31_optional_done`).
 */
export const FINALE_ID = 'M31_end_final';

export function composeFinale(file: unknown, _neverSeen: boolean): DialogueDef {
  const defs = new Map(defsFromFile(file).map((d) => [d.id, d]));
  const end = defs.get('M31_end')?.lines ?? [];
  // P7-211: the outro runs 20 s or less: Ginko's "Not once seen" (M31_280) is cut (the results mark the optional).
  return { id: FINALE_ID, lines: end };
}

const PLAY = [M31.gate, M31.canal, M31.camp, M31.message, M31.eel, M31.home] as const;
const REACH_PLAY = [M31.canal, M31.camp, M31.message, M31.eel, M31.home] as const;

/**
 * P2-116: the objectives during which each M31.json dialogue may start. The opening and the bonus at the grate and on the way
 * in; the current's lines wherever a swimmer meets one (the canal, the way home); the rafts on the way up; the towers, the
 * flicker, the pipe and the shelf on the way to the stash; the stash at the stash; the message and the eel as they are taken
 * (each ends its own step: its lines carry into the next); the way home on the home step; the end talk at the grate.
 */
export const M31_LINE_OBJECTIVES: Readonly<Record<string, readonly string[]>> = {
  M31_open: [M31.gate, M31.canal],
  M31_current: [...REACH_PLAY],
  M31_current_against: [...REACH_PLAY],
  M31_platform: [M31.gate, M31.canal, M31.camp],
  M31_platform_sink: [...REACH_PLAY],
  M31_towers: [M31.canal, M31.camp],
  M31_flicker: [M31.canal, M31.camp, M31.message, M31.eel],
  M31_pipe: [M31.canal, M31.camp],
  M31_wallkick: [M31.canal, M31.camp],
  M31_stash: [M31.camp, M31.message],
  M31_message: [M31.message, M31.eel],
  M31_eel: [M31.eel, M31.home],
  M31_exit: [M31.home],
  M31_end: [M31.end],
  M31_caught: [...PLAY],
  M31_retry: [...PLAY],
  M31_idle: [...PLAY],
  M31_optional: [M31.gate, M31.canal],
  M31_optional_done: [M31.end],
  [FINALE_ID]: [M31.end],
};

/** Lines at most this often (s): Ginko's catch line, a sentry's lamp bark. */
const CAUGHT_GAP = 15;
const LAMP_BARK_GAP = 20;
/** A Dobu-kai bark plays only with a camp sentry this close (m): the speaker stands near. */
const BARK_NEAR = 7;
/** Seconds of the run without progress before Ginko's nudge (`idle:30`) and the sentry's (`idle:60`). */
const IDLE_NUDGE = 30;
const IDLE_BARK = 60;
const MOVED = 0.5;
/** Within this (m) of the stash anchor on the camp step: the stash lines (beat 3) as Haru gets there. */
const STASH_NEAR = 2.5;
/** West of the parapet (x) and north of the south quay (z): the camp's bank or the shelf, the towers ahead (beat 2). */
const BANK_X = -1.0;
const BANK_Z = -6.4;

const flat = (a: readonly number[], b: readonly number[]): number => Math.hypot((a[0] ?? 0) - (b[0] ?? 0), (a[2] ?? 0) - (b[2] ?? 0));
const TOWER_AT = new Map(TOWERS.map((t) => [`sentry_${t.id.slice(-1)}`, [t.x, 0, t.z] as Vec3Tuple]));
const SHELF_FOOT = REACH_ANCHORS['shelf_foot']?.pos ?? [0, 0, 0];
const STASH = REACH_ANCHORS['stash']?.pos ?? [0, 0, 0];

/** The current a point is in (the reach's flows), or null. */
export function flowAt(p: Vec3Tuple): (typeof REACH_FLOWS)[number] | null {
  for (const f of REACH_FLOWS) if (p[0] >= f.min[0] && p[0] <= f.max[0] && p[2] >= f.min[1] && p[2] <= f.max[1]) return f;
  return null;
}

/**
 * Swimming against a current (pure, the script's judge): the feet over the last `AGAINST_FOR` s in one current, carried down
 * it at under `AGAINST_SHARE` of its speed (a swimmer letting it carry him goes at its speed, one swimming across it too).
 */
export class AgainstJudge {
  private samples: Array<{ t: number; p: Vec3Tuple; id: string }> = [];
  step(t: number, p: Vec3Tuple, swimming: boolean): boolean {
    const f = swimming ? flowAt(p) : null;
    if (!f) {
      this.samples.length = 0;
      return false;
    }
    if (this.samples.length > 0 && this.samples[0]?.id !== f.id) this.samples.length = 0;
    this.samples.push({ t, p: [...p], id: f.id });
    while (this.samples.length > 2 && t - (this.samples[1]?.t ?? t) >= AGAINST_FOR) this.samples.shift();
    const first = this.samples[0];
    if (!first || t - first.t < AGAINST_FOR) return false;
    const n = Math.hypot(f.dir[0], f.dir[1]) || 1;
    const along = ((p[0] - first.p[0]) * f.dir[0] + (p[2] - first.p[2]) * f.dir[1]) / n;
    return along / (t - first.t) < AGAINST_SHARE * f.speed;
  }
}

/**
 * P4-078: the message and the eel the script lays on the stash after the card: drawn in the drains' load warm up (and held),
 * so the frame they appear on compiles nothing.
 */
export const m31DrainsWarm: NonNullable<RuntimeActorLooks['warm']> = () => {
  const kit = createStashKit();
  kit.message.position.set(...MESSAGE_AT);
  kit.eel.position.set(...EEL_AT);
  return { objects: [kit.message, kit.eel], dispose: () => kit.dispose() };
};

/**
 * M31 director (P5-010). The Drowned Quarter's first reach on a clear night: the camp (two sentries on their towers with
 * lighter lamps, the patrol pair on the bank) is spawned at every load; the message (the paper the Dobu-kai took out of the
 * capsule) lies on the stash tin and the eel scrap on the crate lid in the stash alcove. Ginko is the handler all mission.
 * The script judges the canal step (feet on the north quay, by the ferry or the shelf), the two Take prompts, and raises the
 * events M31.json's lines hang on: the first current, swimming against one, the first raft, a sinking raft, a lamp going out
 * near Haru, a sentry's lamp turned on a spot, a pipe walk, the shelf's foot, a detection (a camp rat alert or a whistle),
 * the whistle, the stash opened, the message and the eel.
 */
export function createM31Script(host: MissionScriptHost): MissionScript {
  const fileDefs = defsFromFile(m31Dialogue);
  const triggers = triggersOf(m31Dialogue);
  const barkIds = new Set(((m31Dialogue as { barks?: Array<{ id: string }> }).barks ?? []).map((b) => b.id));
  const known = new Set([...fileDefs.map((d) => d.id), ...barkIds, FINALE_ID]);
  let seen = host.kept?.(KEEP.seen) === true;
  registerDialogue(outroFor('M31', composeFinale(m31Dialogue, !seen)));
  const queue = new DialogueQueue(host.dialogue, lineAllowed(M31_LINE_OBJECTIVES, () => host.current()));

  let cur: string | null = null;
  let enteredAt = host.elapsed();
  let progressAt = enteredAt;
  const idleFired = new Set<string>();
  let regionDirty = true;
  let ready: string | null = null;
  const removers: Array<() => void> = [];
  const said = new Set<string>();
  const done = (id: string): boolean => host.done().includes(id);
  let kit: StashKit | null = null;
  let messageOff: (() => void) | null = null;
  let eelOff: (() => void) | null = null;
  let mode = 'ground';
  let lastCaught = -Infinity;
  let lastLampBark = -Infinity;
  let lastDetect = -Infinity;
  /** Each camp rat's meter state (rival:detect). */
  const states = new Map<string, string>();
  const against = new AgainstJudge();
  let feetNow: Vec3Tuple | null = null;

  const nearSentry = (): boolean => {
    if (!feetNow) return false;
    const rats = host.rivals?.() ?? [];
    return rats.some((r) => SENTRY_IDS.includes(r.id) && Math.hypot(r.pos[0] - feetNow![0], r.pos[1] - feetNow![1], r.pos[2] - feetNow![2]) < BARK_NEAR);
  };
  const fire = (trigger: string, beat: number, o: { barks?: boolean } = {}): void => {
    for (const id of triggers[trigger] ?? []) {
      if (!known.has(id)) continue;
      if (barkIds.has(id)) {
        if (o.barks !== false && nearSentry()) queue.bark(id);
      } else queue.say(id, beat);
    }
  };
  const beatNow = (): number => queueBeat(cur);
  const event = (type: string, data?: Record<string, unknown>, beat = beatNow()): void => {
    host.emit(type, data);
    fire(`event:${type}`, beat);
  };
  /** Once per run of this script. */
  const once = (type: string, data?: Record<string, unknown>, beat = beatNow()): void => {
    if (said.has(type)) return;
    said.add(type);
    event(type, data, beat);
  };

  if (!host.fresh && host.kept?.(KEEP.ran)) event(EV.retry);
  host.keep?.(KEEP.ran);

  /** A camp rat went alert or whistled: a detection for the runtime (the optional and the grade), Ginko's "Dive." */
  const detected = (by: string): void => {
    const now = host.elapsed();
    if (now - lastDetect < 2) return;
    lastDetect = now;
    host.bus.emit('mission:event', { type: EV.detected, data: { by, source: 'm31' } });
    if (!seen) {
      seen = true;
      host.keep?.(KEEP.seen);
      registerDialogue(outroFor('M31', composeFinale(m31Dialogue, false)));
    }
    if (now - lastCaught >= CAUGHT_GAP) {
      lastCaught = now;
      fire(`event:${EV.detected}`, beatNow());
    }
  };

  const teardown = (): void => {
    for (const off of removers.splice(0)) off();
    messageOff = null;
    eelOff = null;
    kit?.dispose();
    kit = null;
    ready = null;
    states.clear();
    host.setMarker(null);
  };

  /** The drains: the camp, the message on the stash tin (until taken), the eel on the crate lid (until taken). */
  const setupDrains = (): void => {
    teardown();
    ready = DRAINS_ID;
    if (host.spawnRivals) removers.push(host.spawnRivals(CAMP_SPAWNS));
    kit = createStashKit();
    if (!done(M31.message)) {
      kit.message.position.set(...MESSAGE_AT);
      kit.message.rotation.y = 0.35;
      const off = host.addObject(kit.message);
      let gone = false;
      messageOff = () => {
        if (!gone) off();
        gone = true;
      };
      removers.push(messageOff);
      const take: Interactable = {
        id: MESSAGE_TAKE,
        kind: 'generic',
        pos: [...MESSAGE_AT],
        radius: MESSAGE_RADIUS,
        prompt: 'Take the message',
        needsFreeMouth: true,
        enabled: () => host.current() === M31.message,
        use: () => {
          if (host.current() !== M31.message) return;
          messageOff?.();
          progressAt = host.elapsed();
          host.complete(M31.message);
        },
      };
      removers.push(host.addInteractable(take));
    }
    if (!done(M31.eel)) {
      kit.eel.position.set(...EEL_AT);
      kit.eel.rotation.y = -0.4;
      const off = host.addObject(kit.eel);
      let gone = false;
      eelOff = () => {
        if (!gone) off();
        gone = true;
      };
      removers.push(eelOff);
      const take: Interactable = {
        id: EEL_TAKE,
        kind: 'generic',
        pos: [...EEL_AT],
        radius: EEL_RADIUS,
        prompt: 'Take the eel scrap',
        needsFreeMouth: true,
        enabled: () => host.current() === M31.eel,
        use: () => {
          if (host.current() !== M31.eel) return;
          eelOff?.();
          progressAt = host.elapsed();
          host.complete(M31.eel);
        },
      };
      removers.push(host.addInteractable(take));
    }
  };

  const enter = (id: string): void => {
    const beat = queueBeat(id);
    queue.dropBefore(beat);
    switch (id) {
      case M31.gate:
        // Ginko's opening and the bonus; their beat is the canal's, so a rat quick through the gate still hears them out.
        if (host.fresh) fire('start', queueBeat(M31.canal));
        if (!said.has(EV.optionalGoal)) {
          said.add(EV.optionalGoal);
          host.emit(EV.optionalGoal);
          fire(`event:${EV.optionalGoal}`, queueBeat(M31.canal));
        }
        break;
      case M31.camp:
        // The towers (beat 2), unless Haru already met them on the shelf.
        if (!said.has('beat:2')) {
          said.add('beat:2');
          fire(`beat:${BEAT_OF[id] ?? 2}`, beat);
        }
        break;
      case M31.message:
        if (!said.has('beat:3')) {
          said.add('beat:3');
          fire(`beat:${BEAT_OF[id] ?? 3}`, beat);
        }
        host.emit(EV.stashOpen);
        break;
      case M31.home:
        fire(`beat:${BEAT_OF[id] ?? 5}`, beat);
        break;
      case M31.end:
        // The outro (M31_outro) plays the composed end talk; never seen all run raises Ginko's bonus line's event.
        queue.yieldStage(); // P7-180: the outro step: nothing more from our queue (the line on screen finishes)
        if (!seen) host.emit(EV.optionalDone);
        break;
    }
  };

  const syncObjective = (): void => {
    const c = host.current();
    if (c === cur) return;
    cur = c;
    enteredAt = host.elapsed();
    progressAt = enteredAt;
    idleFired.clear();
    queue.prune();
    if (c) enter(c);
  };

  const offs = [
    host.bus.on('mission:event', (e) => {
      if (e.type === 'objective_start') {
        syncObjective();
        queue.step();
        return;
      }
      if (e.type === 'objective_complete') {
        const id = (e.data as { id?: string } | undefined)?.id;
        // Each Take ends its step at once: its lines carry the next step's beat.
        if (id === M31.message) {
          once(EV.message, undefined, queueBeat(M31.eel));
          if (nearSentry()) fire(`event:${EV.stashOpen}`, queueBeat(M31.eel));
        } else if (id === M31.eel) {
          once(EV.eel, undefined, queueBeat(M31.home));
          const looking = SENTRY_IDS.some((s) => {
            const st = states.get(s);
            return st === 'suspicious' || st === 'investigating' || st === 'alert';
          });
          if (looking) event(EV.eelSeen, undefined, queueBeat(M31.home));
        }
      }
    }),
    host.bus.on('region:loaded', () => {
      regionDirty = true;
      mode = 'ground';
    }),
    host.bus.on('player:mode', (e) => {
      mode = e.to;
      // A pipe of the reach (the shelf pipe or the high pipe over the towers): "Walk it slowly."
      if (e.to === 'balance' && ready === DRAINS_ID && feetNow && feetNow[1] > 0.5) once(EV.pipeWalk);
    }),
    host.bus.on('flow:enter', () => {
      if (ready === DRAINS_ID) progressAt = host.elapsed();
    }),
    host.bus.on('raft:board', (e) => {
      progressAt = host.elapsed();
      once(EV.raftBoard, { id: e.id, kind: e.kind });
    }),
    host.bus.on('raft:sink', (e) => {
      once(EV.raftSink, { id: e.id });
    }),
    host.bus.on('dobu:lamp', (e) => {
      if (e.phase !== 'gap' || !feetNow || cur === null || !([M31.canal, M31.camp, M31.message, M31.eel] as readonly string[]).includes(cur)) return;
      // Near a tower and out of the canal (on the bank, the shelf or the north quay): the flame dips where Haru must cross.
      const t = TOWER_AT.get(e.id);
      const dry = feetNow[1] > 0.1 && (feetNow[0] < BANK_X || onNorthQuay(feetNow));
      if (t && dry && flat(t, feetNow) < LAMP_NEAR) once(EV.lampGap, { id: e.id });
    }),
    host.bus.on('rival:detect', (e) => {
      if (!CAMP_IDS.includes(e.id)) return;
      states.set(e.id, e.to);
      if (e.to === 'alert') detected(e.id);
      else if (e.to === 'suspicious' && SENTRY_IDS.includes(e.id)) {
        const now = host.elapsed();
        host.emit(EV.lampTurn, { id: e.id });
        if (now - lastLampBark >= LAMP_BARK_GAP && nearSentry()) {
          lastLampBark = now;
          fire(`event:${EV.lampTurn}`, beatNow());
        }
      }
    }),
    host.bus.on('dobu:whistle', (e) => {
      host.emit(EV.whistle, { id: e.id, called: e.called });
      detected(e.id);
    }),
    host.bus.on('rival:lost', (e) => {
      if (CAMP_IDS.includes(e.id) && e.was === 'hunt') host.emit(EV.lostHim, { id: e.id });
    }),
  ];

  /** Where the rat last moved from: half a metre away from it is progress (the nudges are for a rat standing about). */
  let movedFrom: Vec3Tuple | null = null;
  const stepDrains = (feet: Vec3Tuple): void => {
    const now = host.elapsed();
    if (!movedFrom || flat(feet, movedFrom) > MOVED || Math.abs(feet[1] - movedFrom[1]) > MOVED) {
      movedFrom = [...feet];
      progressAt = now;
    }
    // The first current a swimmer is in (a hop over the canal's head does not count): "Current pulls."
    const flow = mode === 'swim' ? flowAt(feet) : null;
    if (flow) once(EV.currentEnter, { id: flow.id, speed: flow.speed });
    // Swimming against a current: "Against it. Bad idea."
    if (against.step(now, feet, mode === 'swim')) once(EV.currentAgainst);
    // The canal step: on the north quay (off the ferry, or down off the shelf's end).
    if (cur === M31.canal && onNorthQuay(feet)) host.complete(M31.canal);
    if (cur === M31.canal || cur === M31.camp) {
      // On the camp's bank or the shelf with the towers ahead: their lines now (beat 2), with the camp step's beat.
      if (!said.has('beat:2') && feet[0] < BANK_X && feet[2] < BANK_Z) {
        said.add('beat:2');
        fire('beat:2', queueBeat(M31.camp));
      }
      // At the shelf's foot: Ginko's climb lesson.
      if (feet[1] < 0.3 && flat(feet, SHELF_FOOT) < SHELF_FOOT_NEAR) once(EV.shelfFoot);
    }
    // Close to the stash on the camp step: its lines as Haru gets there (beat 3).
    if (cur === M31.camp && !said.has('beat:3') && flat(feet, STASH) < STASH_NEAR) {
      said.add('beat:3');
      fire('beat:3', queueBeat(M31.message));
    }
    if (cur === M31.message && !done(M31.message)) host.setMarker([MESSAGE_AT[0], MESSAGE_AT[1] + 0.01, MESSAGE_AT[2]]);
    else if (cur === M31.eel && !done(M31.eel)) host.setMarker([EEL_AT[0], EEL_AT[1] + 0.01, EEL_AT[2]]);
    // P5-048: the hidden squeeze's mouth on the player's side of the junk wall (gate step, home step), else the target's own.
    else host.setMarker(gateMarker(cur, feet));
  };

  return {
    step(_dt: number): void {
      const now = host.elapsed();
      syncObjective();
      const region = host.region();
      const feet = host.feet();
      feetNow = feet;
      if (feet && (regionDirty || (region === DRAINS_ID) !== (ready === DRAINS_ID))) {
        regionDirty = false;
        if (region === DRAINS_ID) setupDrains();
        else {
          teardown();
          ready = region ?? null;
        }
      }
      if (feet && ready === DRAINS_ID) stepDrains(feet);
      queue.step();
      if (cur && (PLAY as readonly string[]).includes(cur) && !queue.busy) {
        if (now - progressAt > IDLE_NUDGE && !idleFired.has('nudge')) {
          idleFired.add('nudge');
          fire(`idle:${IDLE_NUDGE}`, beatNow());
        } else if (now - progressAt > IDLE_BARK && !idleFired.has('bark')) {
          idleFired.add('bark');
          fire(`idle:${IDLE_BARK}`, beatNow());
        }
      }
    },
    dispose(): void {
      for (const off of offs) off();
      queue.clear();
      teardown();
    },
  };
}
