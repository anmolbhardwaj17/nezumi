import m33Dialogue from '../../data/dialogue/M33.json';
import type { Vec3Tuple } from '../../core/events';
import type { DialogueDef } from '../../narrative/dialogue';
import { defsFromFile, registerDialogue, triggersOf } from '../../narrative/dialogueData';
import { DialogueQueue, lineAllowed } from '../../narrative/queue';
import { FORT_ANCHORS } from '../../world/regions/storm_drains/fortLayout';
import type { MissionScript, MissionScriptHost } from '../runtime/def';
import {
  BACK_NEAR,
  BARK_NEAR,
  BEAT_OF,
  CAMP_IDS,
  CAMP_SPAWNS,
  COVER_NEAR,
  DRAINS_ID,
  EV,
  GORI_ID,
  GRUNT_IDS,
  HOME_AT,
  HOME_RADIUS,
  inPipe,
  inYard,
  KEEP,
  LEDGER_AT,
  LEDGER_ITEM,
  LEDGER_PROP,
  M33,
  onNorthQuay,
  PAIR_IDS,
  PAIR_NEAR,
  pastGate,
  queueBeat,
  tunnelMarker,
} from './data';
import { outroFor } from '../outro';

/** Denki's brief at the grate (the talk objective `m33_brief`): M33_open, then his block lesson (M33_shield). */
export const BRIEF_ID = 'M33_brief';
/**
 * The end talk on the north quay (the talk objective `m33_end`): Denki reads the wet ledger on the radio and Ginko finds the
 * circled line (M33_read), the end lines (M33_end), and with no takedown all run Ginko's "Nobody bitten" (M33_optional_done).
 */
export const FINALE_ID = 'M33_end_final';

export function composeBrief(file: unknown): DialogueDef {
  const defs = new Map(defsFromFile(file).map((d) => [d.id, d]));
  return { id: BRIEF_ID, lines: [...(defs.get('M33_open')?.lines ?? []), ...(defs.get('M33_shield')?.lines ?? [])] };
}

export function composeFinale(file: unknown, clean: boolean): DialogueDef {
  const defs = new Map(defsFromFile(file).map((d) => [d.id, d]));
  // P7-210: the outro runs 20 s or less: Denki's two ledger lines (M33_170, M33_220) are cut; Ginko's circled "S" and the cat stay.
  const read = (defs.get('M33_read')?.lines ?? []).filter((l) => l.id === 'M33_180');
  const end = (defs.get('M33_end')?.lines ?? []).filter((l) => l.id !== 'M33_220');
  const bonus = clean ? (defs.get('M33_optional_done')?.lines ?? []) : [];
  return { id: FINALE_ID, lines: [...read, ...end, ...bonus] };
}

const PLAY = [M33.tunnel, M33.canal, M33.culvert, M33.gate, M33.yard, M33.room, M33.ledger, M33.home] as const;
const FORT_PLAY = [M33.gate, M33.yard, M33.room, M33.ledger, M33.home] as const;

/**
 * P2-116: the objectives during which each M33.json dialogue may start. Denki's brief is the talk (its own objective); the bonus
 * on the way to the junk gate; the gate's lines from the culvert on; the cover, the pairs and the takedown lesson in the yard
 * (the takedown's lines and the stir may land as Haru goes on into the pipe); the junction at the room; the pipe on the way in;
 * the ledger and the refusal from the pickup on; the way home and the chute on the home step; the end talk at the quay.
 */
export const M33_LINE_OBJECTIVES: Readonly<Record<string, readonly string[]>> = {
  M33_open: [M33.brief],
  M33_shield: [M33.brief],
  [BRIEF_ID]: [M33.brief],
  M33_optional: [M33.tunnel, M33.canal],
  M33_gate: [M33.culvert, M33.gate, M33.yard],
  M33_rear_up: [M33.yard],
  M33_patrol: [M33.gate, M33.yard],
  M33_takedown: [M33.yard, M33.room],
  M33_takedown_done: [...FORT_PLAY],
  M33_wake_warning: [...FORT_PLAY],
  M33_pipes: [M33.yard, M33.room],
  M33_junction: [M33.room, M33.ledger],
  M33_ledger: [M33.home],
  M33_bulky_block: [M33.home],
  M33_escape: [M33.home],
  M33_slide: [M33.home],
  M33_read: [M33.end],
  M33_end: [M33.end],
  M33_optional_done: [M33.end],
  [FINALE_ID]: [M33.end],
  M33_caught: [...PLAY],
  M33_retry: [...PLAY],
  M33_idle: [...PLAY],
};

/** Lines at most this often (s): Ginko's catch line. */
const CAUGHT_GAP = 15;
/** Seconds of the run without progress before Ginko's nudge (`idle:30`) and a grunt's barks (`idle:30`, `idle:50`). */
const IDLE_NUDGE = 30;
const IDLE_BARK = 50;
const MOVED = 0.5;
/** A downed Gori missed this long (s) with a grunt near Haru: "Hey, where did Gori go?" */
const MISSING_AFTER = 10;
/** The takedown hint stands in for the yard step's own hint this long (s). */
const HINT_FOR = 10;

const flat = (a: readonly number[], b: readonly number[]): number => Math.hypot((a[0] ?? 0) - (b[0] ?? 0), (a[2] ?? 0) - (b[2] ?? 0));
const MID_S = FORT_ANCHORS['fort_mid_s']?.pos ?? [0, 0, 0];
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * The takedown lesson's judge (pure): rat `r` walks (speed over 0.2 m/s) with its back to Haru (Haru inside 60 degrees of its
 * tail) within `BACK_NEAR` m, and no other camp rat stands within 1.2 m of it (alone).
 */
export function backTurned(r: { pos: Vec3Tuple; yaw: number; speed: number; mode: string }, feet: Vec3Tuple, others: ReadonlyArray<{ pos: Vec3Tuple }>): boolean {
  if (r.speed < 0.2 || r.mode !== 'patrol') return false;
  const d = flat(r.pos, feet);
  if (d > BACK_NEAR || d < 0.05) return false;
  const toHaru = Math.atan2(feet[0] - r.pos[0], feet[2] - r.pos[2]);
  if (Math.abs(wrap(toHaru - (r.yaw + Math.PI))) > Math.PI / 3) return false;
  return !others.some((o) => flat(o.pos, r.pos) < 1.2);
}

/**
 * M33 director (P5-014). Gonzo's fortress on a clear night: Denki waits at the grate with the bottle-cap shield (the mission
 * lends it, `MissionDef.gadget`; the reward makes it Haru's), the fortress camp (the watch post sentry, the two patrol pairs and
 * Gori, a lone pacer on the yard's west strip) is spawned at every load. The script judges the canal (feet on the north
 * quay), the junk gate (through the squeeze onto the deck) and the way home (current_channel with the ledger in the mouth),
 * gives the ledger back on a load at the channel head (cp_channel), and raises the events M33.json's lines hang on: the cover,
 * a pair close, a lone grunt's back (the takedown lesson), a takedown and the stir, the pipe, the ledger, a squeeze refused,
 * the chute, a detection, a downed grunt found or missed, the ledger stolen under a grunt's nose.
 */
export function createM33Script(host: MissionScriptHost): MissionScript {
  const fileDefs = defsFromFile(m33Dialogue);
  const triggers = triggersOf(m33Dialogue);
  const barkIds = new Set(((m33Dialogue as { barks?: Array<{ id: string }> }).barks ?? []).map((b) => b.id));
  const known = new Set([...fileDefs.map((d) => d.id), ...barkIds, BRIEF_ID, FINALE_ID]);
  let tookDown = host.kept?.(KEEP.takedown) === true;
  registerDialogue(composeBrief(m33Dialogue));
  registerDialogue(outroFor('M33', composeFinale(m33Dialogue, !tookDown)));
  const queue = new DialogueQueue(host.dialogue, lineAllowed(M33_LINE_OBJECTIVES, () => host.current()));

  let cur: string | null = null;
  let enteredAt = host.elapsed();
  let progressAt = enteredAt;
  const idleFired = new Set<string>();
  let regionDirty = true;
  let ready: string | null = null;
  const removers: Array<() => void> = [];
  const said = new Set<string>();
  const done = (id: string): boolean => host.done().includes(id);
  let lastCaught = -Infinity;
  let lastDetect = -Infinity;
  let lastBlocked = -Infinity;
  let feetNow: Vec3Tuple | null = null;
  /** When Gori went down (mission clock), or null. */
  let goriDownAt: number | null = null;
  /** When the takedown hint took the yard step's hint (mission clock), or null: the step's own hint is back 10 s later. */
  let hintAt: number | null = null;

  /** A camp grunt sees Haru now (the ledger taken under its nose). */
  const gruntSees = (): boolean => (host.rivals?.() ?? []).some((r) => GRUNT_IDS.includes(r.id) && r.mode !== 'down' && r.sees);
  const gruntNear = (): boolean => {
    if (!feetNow) return false;
    const rats = host.rivals?.() ?? [];
    return rats.some((r) => GRUNT_IDS.includes(r.id) && r.mode !== 'down' && Math.hypot(r.pos[0] - feetNow![0], r.pos[1] - feetNow![1], r.pos[2] - feetNow![2]) < BARK_NEAR);
  };
  const fire = (trigger: string, beat: number): void => {
    for (const id of triggers[trigger] ?? []) {
      if (!known.has(id)) continue;
      if (barkIds.has(id)) {
        if (gruntNear()) queue.bark(id);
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

  /** A camp rat went alert or the watch post whistled: a detection for the runtime (the grade), Ginko's "Use the shield." */
  const detected = (by: string): void => {
    const now = host.elapsed();
    if (now - lastDetect < 2) return;
    lastDetect = now;
    host.bus.emit('mission:event', { type: EV.detected, data: { by, source: 'm33' } });
    host.keep?.(KEEP.seen);
    if (now - lastCaught >= CAUGHT_GAP) {
      lastCaught = now;
      fire(`event:${EV.detected}`, beatNow());
    }
  };

  const teardown = (): void => {
    for (const off of removers.splice(0)) off();
    ready = null;
    goriDownAt = null;
    host.setMarker(null);
  };

  /** The drains: the camp; on a load at the channel head with the ledger taken, the ledger back in the mouth. */
  const setupDrains = (): void => {
    teardown();
    ready = DRAINS_ID;
    if (host.spawnRivals) removers.push(host.spawnRivals(CAMP_SPAWNS));
    if (done(M33.ledger) && !done(M33.home) && host.carrying?.() !== LEDGER_PROP) {
      // The carry raises its own item:pickup: the ledger's lines were said before the load, so it counts as said.
      said.add(EV.gotLedger);
      host.takeProp?.(LEDGER_PROP);
    }
  };

  /**
   * Steps run so far: an objective entered before the first step ends is the run's start or a checkpoint load's restore (the
   * graph restores it as the script starts), not one Haru just reached: its pickup lines were said before the load.
   */
  let stepped = false;
  const enter = (id: string): void => {
    const restore = !stepped && !host.fresh;
    const beat = queueBeat(id);
    queue.dropBefore(beat);
    switch (id) {
      case M33.brief:
        // The shield is in the slot (lent by the mission): Denki hands it over in person at the grate.
        host.emit(EV.shieldGiven);
        break;
      case M33.tunnel:
        if (!said.has(EV.optionalGoal)) {
          said.add(EV.optionalGoal);
          host.emit(EV.optionalGoal);
          fire(`event:${EV.optionalGoal}`, queueBeat(M33.canal));
        }
        break;
      case M33.culvert:
        // The junk gate and the pairs ahead (beat 2): said on the way up the culvert.
        if (!said.has('beat:2')) {
          said.add('beat:2');
          fire('beat:2', queueBeat(M33.gate));
        }
        break;
      case M33.room:
        if (!said.has('beat:4')) {
          said.add('beat:4');
          fire('beat:4', beat);
        }
        break;
      case M33.home:
        // The ledger's lines first (the pickup ended the collect step at once: the runtime started this step before the
        // script's own pickup listener ran), then the escape (beat 5) only when the camp noticed Haru.
        if (!restore && host.carrying?.() === LEDGER_PROP) {
          once(EV.gotLedger, { bulky: true }, beat);
          if (gruntSees()) once(EV.ledgerStolen, undefined, beat);
        }
        if (host.kept?.(KEEP.seen) || said.has(EV.ledgerStolen)) fire(`beat:${BEAT_OF[id] ?? 5}`, beat);
        break;
      case M33.end:
        // The outro (M33_outro) plays the composed end talk; no takedown all run raises Ginko's bonus line's event.
        queue.yieldStage(); // P7-180: the outro step: nothing more from our queue (the line on screen finishes)
        host.emit(EV.ledgerOpen);
        // Raw on the bus (not `host.emit`, whose events never reach the def's onEvent): the def marks the optional done.
        if (!tookDown) host.bus.emit('mission:event', { type: EV.optionalDone, data: { source: 'm33' } });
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
      // The takedown system's stir, 3 s before a downed grunt wakes: "He stirs."
      if (e.type === EV.gruntWaking) fire(`event:${EV.gruntWaking}`, beatNow());
    }),
    host.bus.on('region:loaded', () => {
      regionDirty = true;
    }),
    host.bus.on('item:pickup', (e) => {
      if ((e.itemId ?? e.id) !== LEDGER_ITEM && e.id !== LEDGER_PROP) return;
      progressAt = host.elapsed();
      // The pickup ends the collect step at once: its lines carry the home step's beat.
      once(EV.gotLedger, { bulky: e.bulky }, queueBeat(M33.home));
      if (gruntSees()) once(EV.ledgerStolen, undefined, queueBeat(M33.home));
    }),
    host.bus.on('player:blocked', (e) => {
      if (e.verb !== 'squeeze' || e.reason !== 'bulky') return;
      const now = host.elapsed();
      if (now - lastBlocked < 6) return;
      lastBlocked = now;
      if (!said.has(EV.squeezeBlocked)) {
        said.add(EV.squeezeBlocked);
        event(EV.squeezeBlocked, { reason: e.reason });
      } else host.emit(EV.squeezeBlocked, { reason: e.reason });
    }),
    host.bus.on('player:mode', (e) => {
      if (e.to === 'slide' && ready === DRAINS_ID) once(EV.chuteSlide);
    }),
    host.bus.on('takedown:done', (e) => {
      if (e.by !== 'haru') return;
      progressAt = host.elapsed();
      if (e.id === GORI_ID) goriDownAt = host.elapsed();
      if (!tookDown) {
        tookDown = true;
        host.keep?.(KEEP.takedown);
        registerDialogue(outroFor('M33', composeFinale(m33Dialogue, false)));
      }
      event(EV.takedownDone, { id: e.id });
    }),
    host.bus.on('takedown:wake', (e) => {
      if (e.id === GORI_ID) goriDownAt = null;
    }),
    host.bus.on('rival:body', (e) => {
      if (!CAMP_IDS.includes(e.id)) return;
      once(EV.bodyFound, { id: e.id, body: e.body });
    }),
    host.bus.on('rival:detect', (e) => {
      if (CAMP_IDS.includes(e.id) && e.to === 'alert') detected(e.id);
    }),
    host.bus.on('dobu:whistle', (e) => {
      if (CAMP_IDS.includes(e.id)) detected(e.id);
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
    // The canal step: on the north quay (off the ferry, or out of the water at the canal's head).
    if (cur === M33.canal && onNorthQuay(feet)) host.complete(M33.canal);
    // The junk gate step: out of the squeeze onto the deck north of the scrap door.
    if (cur === M33.gate && pastGate(feet)) host.complete(M33.gate);
    // The home step: current_channel with the ledger in the mouth (the bulky carry the wide way round).
    if (cur === M33.home && flat(feet, HOME_AT) < HOME_RADIUS && Math.abs(feet[1] - HOME_AT[1]) < 0.15 && host.carrying?.() === LEDGER_PROP) host.complete(M33.home);
    if (cur === M33.ledger && !done(M33.ledger) && host.carrying?.() !== LEDGER_PROP) host.setMarker(LEDGER_AT);
    // P5-102: the junk gate's chamber mouth on the tunnel step from the chamber (the squeeze is hidden), else the target's own.
    else host.setMarker(tunnelMarker(cur, feet));

    if (cur === M33.yard || cur === M33.room) {
      const rats = host.rivals?.() ?? [];
      const camp = rats.filter((r) => CAMP_IDS.includes(r.id) && r.alive && r.mode !== 'down');
      if (inYard(feet)) {
        // Behind the cover at the middle strip's south end: "Rear up. See over the cans, then duck."
        if (flat(feet, MID_S) < COVER_NEAR) once(EV.behindCover);
        // A patrol pair close: "Watch the gap."
        if (!said.has(EV.pairNear) && camp.some((r) => (PAIR_IDS as readonly string[]).includes(r.id) && flat(r.pos, feet) < PAIR_NEAR)) once(EV.pairNear);
        // The takedown lesson: the first lone grunt walking away from Haru. The hint names the sneak and the bite.
        if (!said.has(EV.backTurned)) {
          const lone = camp.find((r) => r.kind === 'grunt' && backTurned(r, feet, camp.filter((o) => o.id !== r.id)));
          if (lone) {
            once(EV.backTurned, { id: lone.id, dist: Number(flat(lone.pos, feet).toFixed(2)), at: lone.pos.map((n) => Number(n.toFixed(2))), feet: feet.map((n) => Number(n.toFixed(2))) });
            if (cur === M33.yard) {
              host.setHint?.('Sneak up behind a lone guard and press {attack} to bite his neck');
              hintAt = now;
            }
          }
        }
      }
      if (inPipe(feet)) once(EV.pipeIn);
    }
    if (hintAt !== null && (now - hintAt > HINT_FOR || cur !== M33.yard)) {
      hintAt = null;
      if (cur === M33.yard) host.setHint?.(null);
    }
    // Gori down 10 s with a grunt near Haru: "Hey, where did Gori go?"
    if (goriDownAt !== null && now - goriDownAt > MISSING_AFTER && !said.has(EV.gruntMissing) && gruntNear()) once(EV.gruntMissing);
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
      stepped = true;
      // No nudge on the canal step: the ferry's round trip is a wait by design.
      if (cur && cur !== M33.canal && (PLAY as readonly string[]).includes(cur) && !queue.busy) {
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
