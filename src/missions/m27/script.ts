import m27Dialogue from '../../data/dialogue/M27.json';
import type { Vec3Tuple } from '../../core/events';
import type { DialogueDef } from '../../narrative/dialogue';
import { defsFromFile, registerDialogue, triggersOf } from '../../narrative/dialogueData';
import { beatClear, DialogueQueue, GivenInstructions, instructionAllowed, instructionDialogues, leadInFits, leadsNow, lineAllowed, type FilterLine } from '../../narrative/queue';
import { arcY, catArc } from '../../world/nav/catNav';
import { GoalEta } from '../runtime/eta';
import type { MissionScript, MissionScriptHost } from '../runtime/def';
import { createSillPlank } from './plank';
import {
  ALLEY_ID,
  ATTENTION,
  BEAT_OF,
  CROWD_COUNT,
  CROWD_EVERY,
  CROWD_FROM_X,
  EARS_AT,
  EV,
  IDLE_NUDGE,
  JUMP_AT,
  KEEP,
  leaveGoal,
  leftWindow,
  M27,
  MORI_ALLEY,
  MORI_HOME,
  MORI_HOME_ID,
  MORI_HOME_YAW,
  MORI_ID,
  MORI_STREET,
  MORI_WAIT,
  MOVED,
  NEVER_RED,
  onFirstUnit,
  onNorthCoping,
  onSill,
  onWindowUnit,
  PED_NEAR,
  PLANK_SLIDE,
  plankSlide,
  queueBeat,
  ROOFTOPS_ID,
  SHIRO_ARMS_AT,
  SHIRO_ARMS_YAW,
  SHIRO_BOWL,
  SHIRO_BOWL_AT,
  SHIRO_BOWL_YAW,
  SILL_AT,
  SILL_CAM,
  sillCamZone,
} from './data';
import { outroFor } from '../outro';

/**
 * The end talk at the vent (the talk objective `m27_end` plays it): Haru's "He called him Shiro. Like a pet. Like family.",
 * with the meter never red Ginko's "Never red. You would make a fine spy." (`M27_optional_done`), then Ginko's "Tetsu has to
 * hear this. Come home."
 */
export const FINALE_ID = 'M27_end_final';

export function composeFinale(file: unknown, neverRed: boolean): DialogueDef {
  const defs = new Map(defsFromFile(file).map((d) => [d.id, d]));
  const end = defs.get('M27_end')?.lines ?? [];
  const bonus = neverRed ? (defs.get('M27_optional_done')?.lines ?? []) : [];
  return { id: FINALE_ID, lines: [...end.slice(0, 1), ...bonus, ...end.slice(1)] };
}

const PLAY = [M27.alley, M27.ladder, M27.roofs, M27.canyon, M27.tail, M27.window, M27.reveal, M27.leave, M27.vent, M27.denki] as const;
const TAILING = [M27.alley, M27.tail] as const;

/**
 * P2-116: the objectives during which each M27.json dialogue may start. The opening and the meter lesson in the alley; the
 * meter's warnings and Mori's look back while he is tailed; the rooftops' lines on the way up and across; the canyon's lines
 * on the lines over it; the window, the reveal and Ginko's radio at the window; Shiro's ears while Haru leaves; Denki at the
 * vent; the end talk on the end.
 */
export const M27_LINE_OBJECTIVES: Readonly<Record<string, readonly string[]>> = {
  M27_open: [M27.alley],
  M27_meter: [M27.alley],
  M27_too_close: [...TAILING],
  M27_too_far: [...TAILING],
  M27_losing: [...TAILING],
  M27_mori_turn: [...TAILING],
  M27_pedestrian: [M27.canyon, M27.tail, M27.window],
  M27_kicked: [...PLAY],
  M27_roofs: [M27.ladder, M27.roofs],
  M27_roof_run: [M27.tail],
  M27_gap: [M27.window],
  M27_rear_up: [M27.canyon],
  M27_arrive: [M27.window],
  M27_reveal: [M27.reveal],
  M27_ginko_radio: [M27.reveal],
  M27_plank: [M27.leave],
  M27_shiro_ears: [M27.leave],
  M27_vent: [M27.denki],
  M27_end: [M27.end],
  M27_caught: [...PLAY],
  M27_lost: [...PLAY],
  M27_retry: [...PLAY],
  M27_idle: [...PLAY],
  M27_optional: [M27.alley],
  M27_optional_done: [M27.end],
  [FINALE_ID]: [M27.end],
};

/** P2-116: M27's instruction lines: Ginko's tail meter lesson as the alley's tail starts. */
export const M27_INSTRUCTIONS: Readonly<Record<string, readonly string[]>> = {
  M27_040: [M27.alley],
};

/** Reaction lines that play even when their beat is about to end (they are about now). */
const REACTIONS = new Set(['M27_050', 'M27_060', 'M27_065', 'M27_070', 'M27_075', 'M27_120', 'M27_125', 'M27_140', 'M27_150', 'M27_155', 'M27_160', 'M27_197', 'M27_200', 'M27_210', 'M27_240', 'M27_245']);

/** The last line of the reveal, of Ginko's radio and of Denki's hand over (their talks end on these). */
const REVEAL_LAST = 'M27_160';
const RADIO_LAST = 'M27_195';
const DENKI_LAST = 'M27_228';
/** Longest wait (s) for a talk's last line before the script goes on anyway (a line the queue dropped). */
const TALK_CAP = { reveal: 16, radio: 20, denki: 60 } as const;

/** P7-179: a restart's rat moved this far (m) from where it stood: the sill hint follows its place again (`sillCamZone`). */
const RESTART_STILL = 0.05;
/** Lines at most this often (s): the meter's warnings, Ginko's "He saw you", Mori's look back bark. */
const METER_GAP = 12;
const DETECTED_GAP = 15;
const LOOK_GAP = 10;
const flat = (a: readonly number[], b: readonly number[]): number => Math.hypot((a[0] ?? 0) - (b[0] ?? 0), (a[2] ?? 0) - (b[2] ?? 0));
const lerp3 = (a: Vec3Tuple, b: Vec3Tuple, t: number): Vec3Tuple => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** Shiro's attention one step (pure): rises near the window by how Haru moves and the noise he makes, cools away from it. */
export function attentionStep(a: number, o: { near: boolean; movement: 'still' | 'sneak' | 'move'; noise: number; dt: number }): number {
  if (!o.near) return Math.max(0, a - ATTENTION.cool * o.dt);
  const rate = o.movement === 'still' ? ATTENTION.still : o.movement === 'sneak' ? ATTENTION.sneak : ATTENTION.move;
  return Math.min(1, a + rate * o.dt + o.noise * ATTENTION.noise);
}

/**
 * M27 director (P4-031). Dusk, clear. The back alley: Mori (a tailed man, `HumanSpawn.tail`) walks east down the alley from
 * the arcade's back step to the street end (P4-066: west to the arcade's door before); the tail meter runs; at the curb he
 * stops (the hand over: the meter waits for him on the rooftops' street). Up the roof ladder beside him (the link opens once
 * he is there), route A over the roofs (the two flying crows
 * are out of this mission: dusk), the cable bridge and roof C, the crossing board onto roof D, up onto its north coping and
 * down onto the first outdoor unit over the street canyon: Mori comes round the corner below and the meter runs again while
 * he walks the canyon home (pedestrians on its lanes). At his door he goes in; the room behind the lit window: Mori home and
 * the white cat on the sofa. On the sill the reveal: the cat jumps into Mori's arms and Mori says his name; Haru's horror,
 * Ginko on the radio. Then leave before the cat notices (his attention from the window: a rat near it, moving or making a
 * noise, fills it; full is "Seen", back to the window checkpoint). Behind the window unit Denki hands over the firecracker
 * (the pouch, from now on). The end talk; the optional "never red".
 */
export function createM27Script(host: MissionScriptHost): MissionScript {
  const fileDefs = defsFromFile(m27Dialogue);
  const triggers = triggersOf(m27Dialogue);
  const barkIds = new Set(((m27Dialogue as { barks?: Array<{ id: string }> }).barks ?? []).map((b) => b.id));
  const known = new Set([...fileDefs.map((d) => d.id), ...barkIds, FINALE_ID]);
  let red = host.kept?.(KEEP.red) === true;
  registerDialogue(outroFor('M27', composeFinale(m27Dialogue, !red)));
  const leads = leadsNow(instructionDialogues(fileDefs, M27_INSTRUCTIONS), () => host.current());
  const eta = new GoalEta();
  const instrOk = instructionAllowed(M27_INSTRUCTIONS, () => host.current());
  const given = new GivenInstructions(M27_INSTRUCTIONS);
  const clear = beatClear(M27_INSTRUCTIONS, () => host.current(), () => eta.seconds(), undefined, () => eta.soon(), { given: (o) => given.has(o) });
  const leadIn = leadInFits(M27_INSTRUCTIONS, () => {
    const c = host.current();
    return c === M27.alley ? null : c;
  }, () => host.elapsed() - enteredAt);
  const lineOk = (line: FilterLine, index: number, lines: readonly FilterLine[]): boolean => (line.id !== undefined && REACTIONS.has(line.id)) || (instrOk(line) && clear(line, index, lines) && leadIn(line, index, lines));
  const queue = new DialogueQueue(host.dialogue, lineAllowed(M27_LINE_OBJECTIVES, () => host.current()), lineOk, { leads });

  let cur: string | null = null;
  let enteredAt = host.elapsed();
  let progressAt = enteredAt;
  const idleFired = new Set<number>();
  let regionDirty = true;
  let ready: string | null = null;
  const removers: Array<() => void> = [];
  const said = new Set<string>();
  const done = (id: string): boolean => host.done().includes(id);
  /** Lines shown this run of the script (by id), and when the last one showed. */
  const shown = new Set<string>();
  let lastLineAt = -Infinity;
  const offGiven = host.bus.on('dialogue:line', (e) => {
    given.shown(e.line);
    if (e.line) shown.add(e.line);
    lastLineAt = host.elapsed();
  });
  let lastDetected = -Infinity;
  let lastLook = -Infinity;
  let lastClose = -Infinity;
  let lastFar = -Infinity;
  /** Mori's removers (the alley's, the street's, the room's). */
  let moriOff: (() => void) | null = null;
  let homeOff: (() => void) | null = null;
  let crowdSpawned = 0;
  let crowdAt = -Infinity;
  /** The tailed man spawned on his street (once a load: the objective changes a step after its completion). */
  let streetSpawned = false;
  /** The reveal: when Haru stood on the sill (this load), the cat's flight, the talks' marks. */
  let revealAt: number | null = null;
  let hop: { from: Vec3Tuple; to: Vec3Tuple; time: number; at: number } | null = null;
  let inArms = false;
  /** Mori's act now (null: not set since he was spawned). */
  let moriCradle: boolean | null = null;
  let radioAt: number | null = null;
  let attention = 0;
  let noise = 0;
  let denkiAt: number | null = null;
  /** P6-080: the plank back from the sill (laid once the reveal is over, this load), and the leave step's marker now. */
  let plankLaid = false;
  let leaveShown: ReturnType<typeof leaveGoal> | undefined;
  /** P7-179: the plank's slide (its kit and when it was laid) while it runs, and the camera hint on now. */
  let plankSliding: { kit: ReturnType<typeof createSillPlank>; laid: number; at: number | null } | null = null;
  let camHint = false;
  /**
   * P7-179: this run saw the reveal (else the leave step came with a restart at cp_window: the rat stands at the reveal's spot
   * facing the way out, and keeps the hint until it moves `RESTART_STILL` m from `restartAt`).
   */
  let sawReveal = false;
  let restartAt: Vec3Tuple | null = null;
  const setCamHint = (on: boolean): void => {
    if (on === camHint) return;
    camHint = on;
    host.cameraHint?.(on ? { yaw: SILL_CAM.yaw } : null);
  };

  const fire = (trigger: string, beat: number): void => {
    for (const id of triggers[trigger] ?? []) {
      if (!known.has(id)) continue;
      if (barkIds.has(id)) queue.bark(id);
      else queue.say(id, beat);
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

  const teardown = (): void => {
    for (const off of removers.splice(0)) off();
    moriOff = null;
    homeOff = null;
    ready = null;
    crowdSpawned = 0;
    crowdAt = -Infinity;
    streetSpawned = false;
    revealAt = null;
    hop = null;
    inArms = false;
    radioAt = null;
    attention = 0;
    noise = 0;
    denkiAt = null;
    plankLaid = false;
    leaveShown = undefined;
    plankSliding = null;
    sawReveal = false;
    restartAt = null;
    setCamHint(false);
    host.setMarker(null);
  };

  /** P6-080: the plank from the window unit to the sill's edge, the way back (from the leave step on; the way in stays the jump). */
  const layPlank = (): void => {
    if (plankLaid) return;
    plankLaid = true;
    const kit = createSillPlank();
    // P7-179: it slides in from over the window unit (Denki pushes it), its collider in place at once.
    kit.slide(0);
    plankSliding = { kit, laid: host.elapsed(), at: null };
    removers.push(host.addObject(kit.object));
    removers.push(host.addColliders?.(kit.colliders(), 'm27_plank') ?? (() => undefined));
    removers.push(() => kit.dispose());
  };
  /** P7-179: the plank's slide; on landing Denki's "Plank's across. Go." (unseen, behind the unit). */
  const stepPlank = (): void => {
    if (!plankSliding) return;
    const now = host.elapsed();
    // Denki pushes once Haru steps toward the way out (the sill's camera hint on: he sees it come), or after `wait` s.
    if (plankSliding.at === null) {
      if (cur !== M27.leave || (!camHint && now - plankSliding.laid < PLANK_SLIDE.wait)) return;
      plankSliding.at = now;
      host.emit(EV.plankPush);
    }
    const t = now - plankSliding.at;
    plankSliding.kit.slide(plankSlide(t));
    if (t < PLANK_SLIDE.delay + PLANK_SLIDE.time) return;
    plankSliding = null;
    once(EV.plankAcross, undefined, queueBeat(M27.leave));
  };

  const spawnMori = (spec: typeof MORI_ALLEY): void => {
    moriOff?.();
    const off = host.spawnActors([spec]);
    moriOff = off;
    removers.push(off);
  };
  const removeMori = (): void => {
    moriOff?.();
    moriOff = null;
  };

  /** Mori home and the white cat: on the sofa before the reveal, in his arms after it. */
  const stageHome = (arms: boolean): void => {
    if (homeOff) return;
    homeOff = host.spawnActors([MORI_HOME]);
    removers.push(homeOff);
    moriCradle = null;
    host.shiro?.({ op: 'appear', anchor: SHIRO_BOWL, yaw: SHIRO_BOWL_YAW });
    inArms = arms;
    poseHome(0);
  };
  /** One step of the room: Mori's act (standing, or the cradle once the cat comes), the cat (sofa, flight, arms). */
  const poseHome = (dt: number): void => {
    const cradle = inArms || (hop !== null && host.elapsed() >= hop.at - 0.35);
    if (cradle !== moriCradle) {
      moriCradle = cradle;
      host.actGuard?.(MORI_HOME_ID, cradle ? { state: 'cradle', amount: 1, yaw: MORI_HOME_YAW } : { state: 'idle', yaw: MORI_HOME_YAW });
    }
    const look = attention >= EARS_AT ? catLookAtRat() : null;
    if (inArms) host.shiro?.({ op: 'drive', at: [...SHIRO_ARMS_AT], yaw: SHIRO_ARMS_YAW, dt, hold: 'sit', look });
    else if (hop && host.elapsed() >= hop.at) {
      const s = Math.min(1, (host.elapsed() - hop.at) / hop.time);
      const p = lerp3(hop.from, hop.to, s);
      p[1] = arcY(hop.from, catArc('jump', hop.from, hop.to), s);
      if (s >= 1) {
        inArms = true;
        host.shiro?.({ op: 'drive', at: [...SHIRO_ARMS_AT], yaw: SHIRO_ARMS_YAW, dt, hold: 'sit' });
      } else host.shiro?.({ op: 'drive', at: p, yaw: SHIRO_ARMS_YAW, dt, hop: { t: s, from: hop.from, to: hop.to } });
    } else host.shiro?.({ op: 'drive', at: [...SHIRO_BOWL_AT], yaw: SHIRO_BOWL_YAW, dt, hold: 'sit' });
  };
  /** The cat's head turned toward Haru (relative to his body), for the ears' moment and after. */
  const catLookAtRat = (): { yaw: number; pitch: number } | null => {
    const f = host.feet();
    if (!f) return null;
    const want = Math.atan2(f[0] - SHIRO_ARMS_AT[0], f[2] - SHIRO_ARMS_AT[2]);
    let d = want - SHIRO_ARMS_YAW;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    return { yaw: Math.max(-0.9, Math.min(0.9, d)), pitch: 0.15 };
  };

  /** The alley: Mori on his walk east to the street end (unless the alley is done: he has gone on along his street). */
  const setupAlley = (): void => {
    if (!done(M27.alley)) spawnMori(MORI_ALLEY);
  };
  /** The rooftops: the dusk crows out (def), the room staged once he is home. */
  const setupRoofs = (): void => {
    if (done(M27.tail)) stageHome(done(M27.reveal));
    // Mori stopped on his street (the hand over's other end) until Haru is out over the canyon.
    else if (!done(M27.canyon)) spawnMori(MORI_WAIT);
  };

  const setup = (region: string): void => {
    teardown();
    ready = region;
    if (region === ALLEY_ID) setupAlley();
    else if (region === ROOFTOPS_ID) setupRoofs();
  };

  const enter = (id: string): void => {
    const beat = queueBeat(id);
    queue.dropBefore(beat);
    switch (id) {
      case M27.alley:
        // Ginko's opening, her meter lesson (beat 1) and the bonus.
        if (host.fresh) fire('start', beat);
        fire(`beat:${BEAT_OF[id] ?? 1}`, beat);
        once(EV.optionalGoal, undefined, beat);
        break;
      case M27.ladder:
        // Up the roof ladder: the rooftops beside his street (beat 2).
        fire(`beat:${BEAT_OF[id] ?? 2}`, beat);
        break;
      case M27.window:
        // His lit window (beat 3).
        fire(`beat:${BEAT_OF[id] ?? 3}`, beat);
        break;
      case M27.end:
        // The outro (M27_outro) plays the composed end talk; never red marks the optional (a raw event for the def's onEvent).
        queue.yieldStage(); // P7-180: the outro step: nothing more from our queue (the line on screen finishes)
        if (!red) {
          host.bus.emit('mission:event', { type: NEVER_RED.id, data: { source: 'm27' } });
          host.emit(EV.optionalDone);
        }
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
    eta.update(null, enteredAt);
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
      const data = (e.data ?? {}) as { source?: string; why?: string };
      if (e.type === 'tail_fail' && data.why === 'lost') {
        queue.clear();
        event(EV.tailLost);
        return;
      }
      if (e.type !== 'detected' || data.source === 'mission') return;
      const now = host.elapsed();
      if (now - lastDetected < DETECTED_GAP) return;
      lastDetected = now;
      fire('event:detected', beatNow());
    }),
    host.bus.on('region:loaded', () => {
      regionDirty = true;
    }),
    host.bus.on('tail:band', (e) => {
      if (e.id !== MORI_ID) return;
      const now = host.elapsed();
      if (e.to === 'red') {
        if (!red) {
          red = true;
          host.keep?.(KEEP.red);
          registerDialogue(outroFor('M27', composeFinale(m27Dialogue, false)));
        }
        queue.clear();
        event(EV.meterRed, { why: e.why });
      } else if (e.to === 'amber' && e.why === 'close' && now - lastClose >= METER_GAP) {
        lastClose = now;
        event(EV.meterClose, { dist: e.dist });
      } else if (e.to === 'amber' && (e.why === 'far' || e.why === 'unseen') && now - lastFar >= METER_GAP) {
        lastFar = now;
        event(EV.meterFar, { why: e.why, dist: e.dist });
      }
    }),
    host.bus.on('tail:look', (e) => {
      if (e.id !== MORI_ID) return;
      if (e.phase === 'tell') once(EV.moriStops, { index: e.index });
      else if (e.phase === 'look') {
        const now = host.elapsed();
        if (now - lastLook < LOOK_GAP) return;
        lastLook = now;
        event(EV.moriLooksBack, { index: e.index });
      }
    }),
    host.bus.on('tail:end', (e) => {
      if (e.id !== MORI_ID) return;
      if (e.handover && cur === M27.alley) {
        // P4-066: he stops at the curb, his back to the alley (the meter waits for him on his street); he stays there, a man
        // waiting to cross, while Haru climbs the roof ladder behind him (the region change takes him away).
        host.complete(M27.alley);
      } else if (!e.handover && host.region() === ROOFTOPS_ID && cur === M27.tail) {
        // At his door: "Shiro, oide." He goes in; the room behind the lit window has him and the cat.
        event(EV.moriAtDoor);
        removeMori();
        stageHome(false);
        host.complete(M27.tail);
      }
    }),
    host.bus.on('crowd:kick', () => {
      if (host.region() === ROOFTOPS_ID) event(EV.pedestrianKick);
    }),
    host.bus.on('noise:emit', (e) => {
      if ((e.source && e.source !== 'player') || !e.pos) return;
      if (cur !== M27.leave || flat(e.pos, SILL_AT) > ATTENTION.near + 0.6) return;
      noise += e.radius ?? 0;
    }),
  ];

  /** Where the rat last moved from: half a metre away from it is progress (the nudges are for a rat standing about). */
  let movedFrom: Vec3Tuple | null = null;
  let lastFeet: Vec3Tuple | null = null;

  const stepAlley = (_feet: Vec3Tuple): void => {
    if (cur === M27.alley) host.setMarker(null);
  };

  const stepRoofs = (feet: Vec3Tuple, dt: number): void => {
    const now = host.elapsed();
    // The canyon's pedestrians, one a little after another once Haru is on roof C (each body built in a frame of its own).
    if (feet[0] > CROWD_FROM_X && crowdSpawned < CROWD_COUNT && now - crowdAt >= CROWD_EVERY && !done(M27.tail)) {
      crowdAt = now;
      crowdSpawned++;
      const off = host.spawnCrowd?.(1, `m27_crowd_${crowdSpawned}`);
      if (off) removers.push(off);
    }
    if (cur === M27.canyon && onNorthCoping(feet)) once(EV.rearUpHint);
    // Out over the canyon on the first outdoor unit: Mori walks on below (the tailed man in the staged one's place: the meter runs).
    if (cur === M27.canyon && onFirstUnit(feet) && !streetSpawned) {
      streetSpawned = true;
      spawnMori(MORI_STREET);
      host.complete(M27.canyon);
      once(EV.roofParallel, undefined, queueBeat(M27.tail));
    }
    if (cur === M27.window && onWindowUnit(feet)) once(EV.roofGap);
    // The room: Mori, the cat's flight and his arms.
    if (homeOff) poseHome(dt);
    // On the sill: the reveal.
    if (cur === M27.reveal) {
      if (revealAt === null && onSill(feet)) {
        revealAt = now;
        const t = catArc('jump', SHIRO_BOWL_AT, SHIRO_ARMS_AT).time;
        hop = { from: [...SHIRO_BOWL_AT], to: [...SHIRO_ARMS_AT], time: t, at: now + JUMP_AT };
      }
      if (hop && !said.has(EV.shiroJumps) && now >= hop.at) {
        // Mori says the name as the cat jumps; Haru's horror.
        queue.clear();
        once(EV.shiroJumps);
      }
      if (said.has(EV.shiroJumps) && radioAt === null && inArms && ((shown.has(REVEAL_LAST) && !queue.busy && now - lastLineAt > 0.6) || now - (hop?.at ?? now) > TALK_CAP.reveal)) {
        radioAt = now;
        once(EV.reportGinko);
      }
      if (radioAt !== null && ((shown.has(RADIO_LAST) && !queue.busy && now - lastLineAt > 0.6) || now - radioAt > TALK_CAP.radio)) host.complete(M27.reveal);
    }
    if (cur === M27.reveal) sawReveal = true;
    if (done(M27.reveal) && !plankLaid && !sawReveal && cur === M27.leave) restartAt = [...feet];
    if (done(M27.reveal)) layPlank();
    stepPlank();
    // P7-179: on the sill's outer part and the plank in the leave step the camera looks back toward the window unit (the way
    // out), not along the wall; after a restart at cp_window also at the reveal's spot until the rat moves.
    if (restartAt && flat(feet, restartAt) > RESTART_STILL) restartAt = null;
    setCamHint(cur === M27.leave && (sillCamZone(feet) || restartAt !== null));
    // Leaving: the cat's attention from the window.
    if (cur === M27.leave) {
      // P6-080: east of the window unit the marker and hint point at the plank's foot on the unit; on it, the vent again.
      const goal = leaveGoal(feet);
      if (goal !== leaveShown) {
        leaveShown = goal;
        host.setMarker(goal ? [...goal.at] : null);
        host.setHint?.(goal ? goal.hint : null);
      }
      const near = flat(feet, SILL_AT) < ATTENTION.near && feet[1] > 0.6;
      const moved = lastFeet ? flat(feet, lastFeet) / Math.max(dt, 1e-3) : 0;
      const movement = moved < 0.03 ? 'still' : moved < 0.55 ? 'sneak' : 'move';
      attention = attentionStep(attention, { near, movement, noise, dt });
      noise = 0;
      if (attention >= EARS_AT) once(EV.shiroEars, { attention: +attention.toFixed(2) });
      if (attention >= 1) {
        event(EV.shiroSees);
        host.bus.emit('mission:event', { type: EV.shiroSees, data: { source: 'm27' } });
        attention = 0;
      }
      if (leftWindow(feet)) host.complete(M27.leave);
    }
    // Denki at the vent: the firecracker, then his talk.
    if (cur === M27.denki) {
      if (denkiAt === null) {
        denkiAt = now;
        host.lendThrowable?.('firecracker');
        host.emit(EV.firecracker, { item: 'firecracker' });
        queue.clear();
        once(EV.denkiVent);
      }
      if ((shown.has(DENKI_LAST) && !queue.busy && now - lastLineAt > 0.6) || now - denkiAt > TALK_CAP.denki) host.complete(M27.denki);
    }
    // The marker: the window's sill while on the way to it (the reach), the vent after.
    if (cur === M27.reveal) host.setMarker(null);
    if (cur !== M27.leave && leaveShown) {
      leaveShown = undefined;
      host.setMarker(null);
      host.setHint?.(null);
    }
  };

  /** Pedestrians close below (flat): "Feet everywhere." */
  const stepCrowdNear = (feet: Vec3Tuple): void => {
    if (said.has(EV.pedestrianNear) || host.region() !== ROOFTOPS_ID) return;
    if (cur !== M27.tail && cur !== M27.canyon) return;
    for (const p of host.crowd?.() ?? []) if (flat(p, feet) < PED_NEAR) return void once(EV.pedestrianNear);
  };

  return {
    step(dt: number): void {
      const now = host.elapsed();
      syncObjective();
      eta.update(host.goalGap?.() ?? null, now);
      const region = host.region();
      const feet = host.feet();
      if (feet && region && (regionDirty || region !== ready)) {
        regionDirty = false;
        setup(region);
      }
      if (feet) {
        if (!movedFrom || flat(feet, movedFrom) > MOVED || Math.abs(feet[1] - movedFrom[1]) > MOVED) {
          movedFrom = [...feet];
          progressAt = now;
        }
        if (ready === ALLEY_ID) stepAlley(feet);
        else if (ready === ROOFTOPS_ID) {
          stepRoofs(feet, dt);
          stepCrowdNear(feet);
        }
        lastFeet = [...feet];
      }
      queue.step();
      if (cur && (PLAY as readonly string[]).includes(cur) && cur !== M27.reveal && cur !== M27.denki && !queue.busy && now - progressAt > IDLE_NUDGE && !idleFired.has(IDLE_NUDGE)) {
        idleFired.add(IDLE_NUDGE);
        fire(`idle:${IDLE_NUDGE}`, beatNow());
      }
    },
    // P2-164: Mori on his street and Mori home come with the rooftops' load (their bodies built in the trip, spawned later).
    arrivalFor: (region: string) => (region === ROOFTOPS_ID ? { actors: [MORI_WAIT, MORI_STREET, MORI_HOME] } : null),
    dispose(): void {
      offGiven();
      for (const off of offs) off();
      queue.clear();
      teardown();
    },
  };
}
