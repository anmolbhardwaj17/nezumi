import m20Dialogue from '../../data/dialogue/M20.json';
import type { Object3D } from 'three';
import type { Vec3Tuple } from '../../core/events';
import { rivalModel } from '../../actors/dobu/rival';
import { COSMETIC_MAKERS, RatModel } from '../../actors/rat';
import { defsFromFile, triggersOf } from '../../narrative/dialogueData';
import { beatClear, DialogueQueue, GivenInstructions, instructionAllowed, instructionDialogues, leadInFits, leadsNow, lineAllowed, type FilterLine } from '../../narrative/queue';
import { GoalEta } from '../runtime/eta';
import type { MissionScript, MissionScriptHost } from '../runtime/def';
import { CAPSULE, createCapsuleKit, type CapsuleKit } from '../m04/capsule';
import {
  ALLEY_ID,
  AMBUSH,
  ambushSpawns,
  BEAT_OF,
  CHASE,
  DRAINS_ID,
  EV,
  FIVE_HITS,
  FLOOD_X,
  GRAB,
  GRUNT_IDS,
  IDLE,
  inBack,
  KEEP,
  M20,
  PACHINKO_ID,
  QUIET_AFTER,
  ROWS_X,
  staffDuctGoal,
  THIEF_ID,
  PICKUP,
  thiefAfterGrab,
  thiefAlley,
  thiefToCapsule,
  thiefRestart,
} from './data';

/** P3-036: the Chapter 2 finale cutscene (`m20_end`): the dive, Gonzo rising, the end lines, both chapter cards. */
export const FINALE_CUTSCENE = 'CH2_end';
/**
 * P3-036: the M20.json events of the finale, raised as its shots start (the shots play the lines themselves, so the queue
 * never says them): the dive (M20_260), the edge (M20_270), Gonzo stirring (M20_180), his rise (M20_190, M20_280), the
 * key line (M20_200).
 */
export const CUTSCENE_EVENTS: Readonly<Record<string, string>> = {
  CH2_end_s2: 'cutscene_dive',
  CH2_end_s3: 'cutscene_edge',
  CH2_end_s4: 'cutscene_gonzo',
  CH2_end_s5: 'cutscene_rise',
  CH2_end_s6: 'cutscene_gonzo_2',
};
/** P3-036: when the staged thief goes under in the finale's first shot (its `delay` plus the run and the leap, s). */
export const CUT_SPLASH = { shot: 'CH2_end_s1', at: 1.65 } as const;
/** The raw mission event the script raises when the thief got away (the def's `onEvent` turns it into the "Lost him" fail). */
export const GOT_AWAY = 'm20_thief_got_away';

const IN_CHASE = [M20.chase, M20.alley] as const;
const AFTER_GRAB = [M20.chase, M20.alley, M20.drain, M20.grate] as const;
const ALL = [M20.staff, M20.ambush, ...AFTER_GRAB] as const;

/**
 * P2-116: the objectives during which each M20.json dialogue may start. The ambush's lines start as the staff beat hands over
 * to the fight (said with the fight's beat); the grab's as the fight hands over to the chase; the chase lines on either chase
 * beat; the dive's as the alley beat hands over to the drain. The finale's lines (`cutscene_*` events and the end lines,
 * P3-036) are played by the CH2_end shots, never by the queue (the end node is the cutscene).
 */
export const M20_LINE_OBJECTIVES: Readonly<Record<string, readonly string[]>> = {
  M20_open: [M20.staff],
  M20_rain: [M20.alley, M20.drain],
  M20_staff: [M20.staff],
  M20_odd: [M20.staff],
  M20_ambush: [M20.staff, M20.ambush],
  M20_fight: [M20.ambush],
  M20_hint: [M20.ambush],
  M20_hint2: [M20.ambush],
  M20_down: [M20.ambush],
  M20_grab: [M20.ambush, M20.chase],
  M20_chase: [M20.chase],
  M20_chase_rows: [M20.chase],
  M20_chase_alley: [M20.alley],
  M20_thief_lost: [...IN_CHASE],
  M20_thief_found: [...IN_CHASE],
  M20_grate: [M20.alley, M20.drain],
  M20_hits: [M20.ambush, ...AFTER_GRAB],
  M20_gonzo1: [M20.end],
  M20_gonzo2: [M20.end],
  M20_end: [M20.end],
  M20_caught: [M20.ambush],
  M20_retry: [...ALL],
  M20_idle: [M20.staff],
  M20_cut_dive: [M20.end],
  M20_cut_edge: [M20.end],
  M20_cut_rise: [M20.end],
};

/** P2-116: M20's instruction lines: "Staff room next", "Fight smart or run", "After him. Do not lose him." */
export const M20_INSTRUCTIONS: Readonly<Record<string, readonly string[]>> = {
  M20_050: [M20.staff],
  M20_090: [M20.ambush],
  M20_130: [M20.chase],
};

/** Reaction lines that play even when their beat is about to end (they are about now). */
const REACTIONS = new Set(['M20_040', 'M20_060', 'M20_070', 'M20_080', 'M20_100', 'M20_105', 'M20_106', 'M20_110', 'M20_120', 'M20_140', 'M20_150', 'M20_152', 'M20_154', 'M20_156', 'M20_160', 'M20_170', 'M20_230', 'M20_240']);

const flat = (a: Vec3Tuple, b: Vec3Tuple): number => Math.hypot(a[0] - b[0], a[2] - b[2]);

/**
 * M20 director. The parlour (night, the doors shut behind him; the staff are gone): Haru with the capsule in the mouth (it is
 * given back on a restart before the grab); the floor's silence once he is a few meters in; the ambush the moment he is down on
 * the floor of the staff corridor or the staff room (three grunts step out where `ambushSpawns` puts them, stare while the lines
 * play, then fight as one group); the fight's hints (the first windup, the first bite taken, one pip left, the first grunt
 * down); the grab when two grunts are beaten, the fight ran long, or he ran (`AMBUSH`): the thief pulls the capsule from his
 * mouth and runs (`thiefAfterGrab`: a grid path to his route, then the hall loop), the grunts are called off. The chase: the
 * HUD marker on the thief, the rows line, "Where did he go?" when he is far ahead, "Got you" when back on him, the thief's own
 * `thief:lost` is the fail ("Lost him", back at the chase's checkpoint); out of the back exit the chase beat is done. The alley
 * (heavy rain, the flood): the thief again ahead of him, the rain line in the water, the dive into the culvert ends the beat.
 * Five hits landed (kept over restarts) mark the optional.
 */
export function createM20Script(host: MissionScriptHost): MissionScript {
  const fileDefs = defsFromFile(m20Dialogue);
  const triggers = triggersOf(m20Dialogue);
  const barkIds = new Set(((m20Dialogue as { barks?: Array<{ id: string }> }).barks ?? []).map((b) => b.id));
  const known = new Set(fileDefs.map((d) => d.id));
  const leads = leadsNow(instructionDialogues(fileDefs, M20_INSTRUCTIONS), () => host.current());
  const eta = new GoalEta();
  const instrOk = instructionAllowed(M20_INSTRUCTIONS, () => host.current());
  const given = new GivenInstructions(M20_INSTRUCTIONS);
  const offGiven = host.bus.on('dialogue:line', (e) => given.shown(e.line));
  const clear = beatClear(M20_INSTRUCTIONS, () => host.current(), () => eta.seconds(), undefined, () => eta.soon(), { given: (o) => given.has(o) });
  const leadIn = leadInFits(M20_INSTRUCTIONS, () => {
    const c = host.current();
    return c === M20.staff ? null : c;
  }, () => host.elapsed() - enteredAt);
  const lineOk = (line: FilterLine, index: number, lines: readonly FilterLine[]): boolean => (line.id !== undefined && REACTIONS.has(line.id)) || (instrOk(line) && clear(line, index, lines) && leadIn(line, index, lines));
  const queue = new DialogueQueue(host.dialogue, lineAllowed(M20_LINE_OBJECTIVES, () => host.current()), lineOk, { leads });

  let cur: string | null = null;
  let enteredAt = host.elapsed();
  let progressAt = enteredAt;
  let progressFeet: Vec3Tuple | null = null;
  const idleFired = new Set<string>();
  let regionDirty = true;
  let ready: string | null = null;
  const removers: Array<() => void> = [];
  const said = new Set<string>();
  let capsuleKit: CapsuleKit | null = null;
  let capsuleOff: (() => void) | null = null;
  // The capsule on the floor (dropped as the ambush jumps him): where, and its remover (also takes it out of his mouth when he
  // picked it up again).
  let floor: { pos: Vec3Tuple; off: () => void } | null = null;
  // The thief is on his way to the capsule (the grab is when he has it).
  let pickPending = false;
  let startFeet: Vec3Tuple | null = null;
  // The ambush: when and where it caught him (this load), the stare down's end, the grunts beaten.
  /** P5-075: the duct goal the marker and hint show now (null: the step's own). */
  let ductShown: ReturnType<typeof staffDuctGoal> = null;
  let ambushAt: number | null = null;
  let ambushFeet: Vec3Tuple | null = null;
  // Seconds every grunt still standing has been at least `AMBUSH.flee` m off (he ran).
  let awayT = 0;
  const beaten = new Set<string>();
  let grabbed = false;
  let grabWhy = '';
  let grabAt: number | null = null;
  // Lines over: the opening, the ambush's, the grab's (each ends its beat or opens the next one).
  let openDone = false;
  let ambushLinesDone = false;
  let grabLinesDone = false;
  const offEnd = host.bus.on('dialogue:end', (e) => {
    if (e.id === 'M20_open') openDone = true;
    if (e.id === 'M20_ambush') ambushLinesDone = true;
    if (e.id === 'M20_grab') grabLinesDone = true;
  });
  // The chase: how long he has been far behind, the far line said (and not yet answered), when the thief got away.
  let farT = 0;
  let warned = false;
  let lostAt: number | null = null;
  let failed = false;
  // P3-036: when the finale's staged thief hits the water (the splash), null when none is due.
  let splashAt: number | null = null;
  // Haru's heading: the way he last moved (the host gives no yaw; the grab only needs where his snout is).
  let lastFeet: Vec3Tuple | null = null;
  let heading = 0;
  // The hits landed in the run (kept over restarts: one key per hit).
  let hits = 0;
  while (host.kept?.(KEEP.hit(hits + 1))) hits++;

  const fire = (trigger: string, beat: number): void => {
    for (const id of triggers[trigger] ?? []) {
      if (!known.has(id) && !barkIds.has(id)) continue;
      if (barkIds.has(id)) queue.bark(id);
      else queue.say(id, beat);
    }
  };
  const beatNow = (): number => BEAT_OF[cur ?? ''] ?? 0;
  const done = (id: string): boolean => host.done().includes(id);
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

  // A restart's "Not this time, Dobu-kai." carries the beat it restarts on (said before the beat starts it was dropped).
  let retryPending = !host.fresh && host.kept?.(KEEP.ran) === true;
  host.keep?.(KEEP.ran);

  const teardown = (): void => {
    for (const off of removers.splice(0)) off();
    capsuleOff = null;
    floor = null;
    pickPending = false;
    capsuleKit?.dispose();
    capsuleKit = null;
    ready = null;
  };

  /** The capsule straight into the mouth (the run starts with it; a restart before the grab gives it back). */
  const giveCapsule = (feet: Vec3Tuple): void => {
    if (!capsuleKit || done(M20.ambush)) return;
    const spec = capsuleKit.spec(feet, 0);
    capsuleKit.setLying(false);
    if (host.carryProp) {
      capsuleOff = host.carryProp(spec);
      removers.push(() => capsuleOff?.());
    } else {
      // A host that cannot put it in the mouth (script tests, the trigger audit): it lies at the rat's feet.
      removers.push(host.addProps([spec]));
      capsuleKit.setLying(true);
    }
  };

  const spawnThief = (spec: Parameters<NonNullable<MissionScriptHost['spawnRivals']>>[0][number]): void => {
    if (!host.spawnRivals) return;
    removers.push(host.spawnRivals([spec]));
    farT = 0;
    warned = false;
  };

  const setupParlour = (feet: Vec3Tuple): void => {
    teardown();
    ready = PACHINKO_ID;
    startFeet ??= [...feet];
    capsuleKit = createCapsuleKit();
    giveCapsule(feet);
    // A restart at cp_chase: the thief stands by the staff door ahead of him with the capsule, then runs.
    if (done(M20.ambush) && !done(M20.chase)) spawnThief(thiefRestart());
  };

  const setupAlley = (): void => {
    teardown();
    ready = ALLEY_ID;
    if (done(M20.alley)) return;
    // Out of the back exit after him (or back at cp_alley): he is ahead in the flooded alley, running for the drain.
    const restart = !host.fresh && cur === M20.alley && host.elapsed() - enteredAt < 0.5 && !said.has(EV.alley);
    spawnThief(thiefAlley(restart ? GRAB.alleyRestartWait : GRAB.alleyWait));
    once(EV.alley);
    queue.bark('M20_b04');
    host.emit(EV.taunt2);
  };

  /**
   * The three grunts step out where he is and stare; their "Surprise, runner" and his "Dobu-kai!" end the staff beat (as
   * M17's ambush ends its lane beat), then Ginko's "Fight smart or run" opens the fight beat on time.
   */
  const startAmbush = (feet: Vec3Tuple): void => {
    ambushAt = host.elapsed();
    ambushFeet = [...feet];
    progressAt = ambushAt;
    if (host.spawnRivals) removers.push(host.spawnRivals(ambushSpawns(feet)));
    dropCapsule(feet);
    // The parlour's flavour still waiting gives way: the ambush is now.
    queue.dropBefore(Number.MAX_SAFE_INTEGER);
    event(EV.ambush, { at: [...feet] });
  };

  /** The capsule falls from his mouth as they jump him (he cannot bite with it in): it lies glinting on the floor. */
  const dropCapsule = (feet: Vec3Tuple): void => {
    if (!capsuleKit || !holding()) return;
    capsuleOff?.();
    capsuleOff = null;
    const pos: Vec3Tuple = [feet[0], feet[1], feet[2]];
    const spec = capsuleKit.spec(pos, heading + Math.PI / 2);
    capsuleKit.setLying(true);
    const off = host.addProps([spec]);
    let gone = false;
    const remove = (): void => {
      if (!gone) off();
      gone = true;
    };
    removers.push(remove);
    floor = { pos, off: remove };
    host.bus.emit('sfx:play', { id: 'sfx_capsule_drop', pos });
  };
  const holding = (): boolean => (host.carrying ? host.carrying() === CAPSULE.id : capsuleOff !== null);

  /**
   * The grab: with the capsule on the floor the thief darts in from an entry to it (the pick up is the grab, `stepPick`); with
   * it in Haru's mouth (he took it up again) he pulls it out of his mouth at once.
   */
  const grab = (feet: Vec3Tuple, why: string): void => {
    if (grabbed) return;
    grabbed = true;
    grabWhy = why;
    if (floor && !holding()) {
      spawnThief(thiefToCapsule(floor.pos, feet));
      pickPending = true;
      return;
    }
    floor?.off();
    floor = null;
    capsuleOff?.();
    capsuleOff = null;
    spawnThief(thiefAfterGrab(feet, heading));
    grabbed2(feet);
  };

  /** He has it: the grunts run off; "Got it! Run, boys, run!" and "My capsule!" end the fight beat. */
  const grabbed2 = (at: Vec3Tuple): void => {
    pickPending = false;
    host.bus.emit('sfx:play', { id: 'sfx_rat_pickup', pos: [...at] });
    host.callOffRivals?.([...GRUNT_IDS]);
    grabAt = host.elapsed();
    progressAt = grabAt;
    // "Got it! Run, boys, run!" and "My capsule!" end the fight beat; the chase beat's "After him" follows them.
    queue.dropBefore(Number.MAX_SAFE_INTEGER);
    event(EV.grab, { why: grabWhy });
  };


  const enter = (id: string): void => {
    const beat = BEAT_OF[id] ?? 0;
    queue.dropBefore(beat);
    switch (id) {
      case M20.staff:
        // The opening first ("A routine drop"), then "Staff room next" (`stepLines`); straight away on a restart.
        if (host.fresh) fire('start', beat);
        else openDone = true;
        break;
      case M20.ambush:
        fire('beat:2', beat);
        break;
      case M20.chase:
        fire('beat:3', beat);
        break;
      case M20.end:
        // P3-036: the finale cutscene plays its own lines; nothing of the run's queue may talk over it.
        queue.clear();
        break;
    }
    if (retryPending) {
      retryPending = false;
      event(EV.retry, undefined, beat);
    }
  };

  const syncObjective = (): void => {
    const c = host.current();
    if (c === cur) return;
    cur = c;
    enteredAt = host.elapsed();
    progressAt = enteredAt;
    progressFeet = null;
    idleFired.clear();
    eta.update(null, enteredAt);
    if (c) enter(c);
  };

  const offs = [
    host.bus.on('mission:event', (e) => {
      if (e.type === 'objective_start') {
        syncObjective();
        queue.step();
        return;
      }
      const data = (e.data ?? {}) as { source?: string; id?: string; target?: string };
      if (data.source === 'mission') return;
      if (e.type === 'combat_start' && cur === M20.ambush && !said.has(EV.hint)) {
        // The first strike winds up: "Bite him!" (the rival system's own event), Ginko's "Do not stand where all three can
        // reach you".
        fire('event:combat_start', beatNow());
        once(EV.hint);
        return;
      }
      if (e.type === 'dobu_beaten' && typeof data.id === 'string' && (GRUNT_IDS as readonly string[]).includes(data.id)) {
        beaten.add(data.id);
        progressAt = host.elapsed();
        if (beaten.size < AMBUSH.beaten) once(EV.gruntDown, { id: data.id });
        return;
      }
      if (e.type === 'bite_hit' || e.type === 'lunge_hit') {
        if (data.target !== THIEF_ID && !(GRUNT_IDS as readonly string[]).includes(data.target ?? '')) return;
        hits++;
        host.keep?.(KEEP.hit(hits));
        if (hits === FIVE_HITS.n) {
          // A raw event: the def's onEvent marks the optional (the runtime's own `mission` events never reach it).
          host.bus.emit('mission:event', { type: FIVE_HITS.id, data: { source: 'm20', hits } });
          fire(`event:${EV.fiveHits}`, beatNow());
        }
      }
    }),
    host.bus.on('region:loaded', () => {
      regionDirty = true;
    }),
    host.bus.on('player:hurt', (e) => {
      if (cur !== M20.ambush || !(e.source.startsWith('bite:') || e.source.startsWith('lunge:'))) return;
      once(EV.hint2, { pips: e.pips });
      if (e.pips === 1 && !e.knockout) once(EV.healthLow);
    }),
    host.bus.on('thief:lost', (e) => {
      if (e.id !== THIEF_ID || lostAt !== null) return;
      lostAt = host.elapsed();
      if (!warned) {
        warned = true;
        event(EV.lost, { behind: e.behind });
      }
    }),
    // P3-036: the finale's events by shot (M20.json's cutscene_* triggers), and the thief's splash in the first shot.
    host.bus.on('cutscene:shot', (e) => {
      if (e.id !== FINALE_CUTSCENE) return;
      if (e.shot === CUT_SPLASH.shot) splashAt = host.elapsed() + CUT_SPLASH.at;
      const type = CUTSCENE_EVENTS[e.shot];
      if (type) host.emit(type, { shot: e.shot });
    }),
    host.bus.on('cutscene:start', (e) => {
      if (e.id !== FINALE_CUTSCENE) return;
      queue.clear();
      splashAt = null;
    }),
    host.bus.on('cutscene:end', (e) => {
      if (e.id === FINALE_CUTSCENE) splashAt = null;
    }),
    host.bus.on('thief:goal', (e) => {
      if (e.id !== THIEF_ID || e.lost) return;
      progressAt = host.elapsed();
      if (ready === PACHINKO_ID && cur === M20.chase) {
        // Out the propped back exit: the chase beat is done, the alley's door opens (the travel gate).
        host.complete(M20.chase);
      } else if (ready === ALLEY_ID && cur === M20.alley) {
        host.bus.emit('sfx:play', { id: 'sfx_thief_drain_dive', pos: [...e.pos] });
        queue.dropBefore(Number.MAX_SAFE_INTEGER);
        event(EV.dive, { pos: e.pos }, BEAT_OF[M20.drain] ?? 4);
        host.complete(M20.alley);
      }
    }),
  ];

  /**
   * The thief on his way to the capsule: he takes it up off the floor at its spot, or out of Haru's mouth when Haru took it up
   * again and is in reach (or once the thief is past the spot: he does not leave without it).
   */
  let closest = Infinity;
  const stepPick = (feet: Vec3Tuple): void => {
    if (!pickPending) return;
    const th = (host.rivals?.() ?? []).find((r) => r.id === THIEF_ID);
    if (!th) return;
    const spot = floor?.pos ?? null;
    const d = spot ? flat(th.pos, spot) : Infinity;
    closest = Math.min(closest, d);
    const haru = holding();
    const take = (!haru && d <= PICKUP.reach) || (haru && flat(th.pos, feet) <= PICKUP.snatch) || (closest < 0.6 && d > closest + 0.15);
    if (!take) return;
    floor?.off();
    floor = null;
    capsuleOff?.();
    capsuleOff = null;
    host.rivalCarry?.(THIEF_ID, 'capsule');
    grabbed2([...th.pos]);
  };

  /** The chase's slack lines, the HUD marker on the thief, the rows line, the got away fail. */
  const stepChase = (dt: number): void => {
    const th = (host.rivals?.() ?? []).find((r) => r.id === THIEF_ID && r.run !== null);
    // The HUD marker floats over him (on his body it hides a small rat a few meters off).
    if (th && th.mode === 'run') host.setMarker([th.pos[0], th.pos[1] + 0.35, th.pos[2]]);
    if (th?.run && !th.run.lost && !th.run.done) {
      if (th.run.behind > CHASE.warn) farT += dt;
      else farT = 0;
      if (!warned && farT >= CHASE.warnFor) {
        warned = true;
        event(EV.lost, { behind: th.run.behind });
      } else if (warned && th.run.behind < CHASE.regain && lostAt === null) {
        warned = false;
        event(EV.regained, { behind: th.run.behind });
      }
      if (ready === PACHINKO_ID && th.pos[0] < ROWS_X && th.pos[2] < 7.0) once(EV.rows);
      // "Catch me if you can!" once the grab's lines are over (a bark never cuts a story line).
      if (ready === PACHINKO_ID && th.run.s > 1.2 && !queue.busy) once(EV.taunt);
    }
    // He got away (the thief's own lost rule): the lines, then back at the checkpoint.
    if (lostAt !== null && !failed) {
      const up = host.elapsed() - lostAt;
      if ((up > 1.0 && !queue.busy) || up > CHASE.failMax) {
        failed = true;
        host.bus.emit('mission:event', { type: GOT_AWAY, data: { source: 'm20' } });
      }
    }
  };

  /** The parlour: the empty floor, the ambush, the grab, the chase. */
  const stepParlour = (feet: Vec3Tuple, dt: number): void => {
    const now = host.elapsed();
    if (cur === M20.staff && startFeet && flat(feet, startFeet) >= QUIET_AFTER) once(EV.quiet);
    if ((cur === M20.staff || cur === M20.ambush) && ambushAt === null && !done(M20.ambush) && inBack(feet)) startAmbush(feet);
    // P5-075: through the duct, the marker and hint follow it (its lit end, then the room's floor), not the door below.
    const ductGoal = cur === M20.staff ? staffDuctGoal(feet) : null;
    if (ductGoal !== ductShown) {
      ductShown = ductGoal;
      host.setMarker(ductGoal ? [...ductGoal.at] : null);
      host.setHint?.(ductGoal ? ductGoal.hint : null);
    }
    if (cur === M20.staff && ambushAt !== null && (ambushLinesDone || now - ambushAt >= AMBUSH.openMax)) host.complete(M20.staff);
    if (cur === M20.ambush && grabAt !== null && (grabLinesDone || now - grabAt >= AMBUSH.grabMax)) host.complete(M20.ambush);
    if (cur === M20.ambush && ambushAt !== null && ambushFeet && !grabbed) {
      const fought = now - ambushAt - AMBUSH.hold;
      // The stare down is over: "Nowhere to run!" as they move in.
      if (fought >= 0 && !queue.busy) once(EV.fightOpen);
      const near = (host.rivals?.() ?? []).filter((r) => (GRUNT_IDS as readonly string[]).includes(r.id) && r.alive).reduce((m, r) => Math.min(m, flat(r.pos, feet)), Infinity);
      // (During the stare down only once he moved off: they step out a few meters from him.)
      const moving = fought >= 0 || flat(feet, ambushFeet) >= 1.5;
      awayT = near >= AMBUSH.flee && moving ? awayT + dt : 0;
      const fled = awayT >= AMBUSH.fleeFor || feet[0] < AMBUSH.hallX;
      if (beaten.size >= AMBUSH.beaten) grab(feet, 'beaten');
      else if (fought >= AMBUSH.fightMax) grab(feet, 'long');
      else if (fled) grab(feet, 'fled');
    }
    stepPick(feet);
    if ((grabbed && !pickPending) || cur === M20.chase) stepChase(dt);
  };

  const stepAlley = (feet: Vec3Tuple, dt: number): void => {
    if (feet[0] > FLOOD_X && feet[1] < 0.1) once(EV.rain);
    if (cur === M20.alley) stepChase(dt);
  };

  return {
    step(dt: number): void {
      const now = host.elapsed();
      syncObjective();
      eta.update(host.goalGap?.() ?? null, now);
      const region = host.region();
      const feet = host.feet();
      if (feet && lastFeet) {
        const dx = feet[0] - lastFeet[0];
        const dz = feet[2] - lastFeet[2];
        if (Math.hypot(dx, dz) > 0.004) heading = Math.atan2(dx, dz);
      }
      lastFeet = feet ? [...feet] : null;
      if (feet && (regionDirty || ready !== region)) {
        regionDirty = false;
        if (region === PACHINKO_ID) setupParlour(feet);
        else if (region === ALLEY_ID) setupAlley();
        else if (region === DRAINS_ID) {
          teardown();
          ready = DRAINS_ID;
          host.setMarker(null);
        } else if (ready !== null) teardown();
      }
      if (feet && ready === PACHINKO_ID) stepParlour(feet, dt);
      // The glint only on the capsule lying on the floor (not once he took it up again).
      if (floor && capsuleKit) capsuleKit.setLying(!holding());
      if (feet && ready === ALLEY_ID) stepAlley(feet, dt);
      if (splashAt !== null && now >= splashAt) {
        splashAt = null;
        host.bus.emit('sfx:play', { id: 'sfx_thief_drain_dive', pos: [0.48, 0, 0.55] });
      }
      if (!ductShown && !(grabbed && !done(M20.chase)) && cur !== M20.chase && cur !== M20.alley) host.setMarker(null);
      // The opening first, then "Staff room next" (the instruction would jump the queue ahead of it).
      if (cur === M20.staff && !said.has('beat:1') && (openDone || now - enteredAt > 14)) {
        said.add('beat:1');
        fire('beat:1', BEAT_OF[M20.staff] ?? 1);
      }
      queue.step();
      // Ginko's nudge: the staff beat with no walk for a while.
      if (feet && cur === M20.staff) {
        if (!progressFeet || flat(feet, progressFeet) >= IDLE.walk) {
          progressFeet = [...feet];
          progressAt = now;
        }
        if (now - progressAt > IDLE.after && !queue.busy && !idleFired.has(cur)) {
          idleFired.add(cur);
          fire(`idle:${IDLE.after}`, beatNow());
        }
      }
    },
    // P2-164: the rival rats' look (the grunt, the thief with the capsule) and the capsule are built with the parlour and
    // the alley, so the ambush and the grab mesh nothing new (a rat's shape takes about 0.4 s the first time).
    // P3-036: the storm drains warm the finale's staged rats (Gonzo with his chain, the thief), so CH2_end meshes nothing new.
    arrivalFor: (region: string) => {
      if (region !== PACHINKO_ID && region !== ALLEY_ID && region !== DRAINS_ID) return null;
      return {
        warm: (): { objects: Object3D[]; dispose(): void } => {
          const k = createCapsuleKit();
          const models = region === PACHINKO_ID ? [rivalModel('grunt'), rivalModel('thief', 'capsule')] : region === DRAINS_ID ? [gonzoModel(), rivalModel('thief', 'capsule')] : [rivalModel('thief', 'capsule')];
          return {
            objects: [k.spec([0, 0, 0], 0).mesh, ...models.map((m) => m.object)],
            dispose: () => {
              k.dispose();
              for (const m of models) m.dispose();
            },
          };
        },
      };
    },
    dispose(): void {
      offGiven();
      offEnd();
      for (const off of offs) off();
      queue.clear();
      host.setMarker(null);
      teardown();
    },
  };
}

/** P3-036: Gonzo's drawn rat as the storm drains stage him (the `gonzo` look with his chain), for the warm up. */
function gonzoModel(): RatModel {
  const m = new RatModel('gonzo');
  m.setCosmetic('neck', COSMETIC_MAKERS.silverChain());
  return m;
}

/** The capsule's prop id (the def holds it in the mouth: no Drop prompt). */
export const CAPSULE_ID = CAPSULE.id;
