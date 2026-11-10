import m50Dialogue from '../../data/dialogue/M50.json';
import type { Vec3Tuple } from '../../core/events';
import { defsFromFile, triggersOf } from '../../narrative/dialogueData';
import { DialogueQueue, lineAllowed } from '../../narrative/queue';
import type { MissionScript, MissionScriptHost } from '../runtime/def';
import { ALL_CHEESE, ARCADE_ID, CHEESE, CUT_AFTER_LINE, DEN_ARRIVAL, DEN_ID, EV, KEEP, M50, queueBeat } from './data';

/** The run's own steps (the lines that may play between them). */
const RUN = [M50.kobu, M50.arcade, M50.walkway, M50.denki, M50.nest] as const;
const TALK = [M50.kobu, M50.denki, M50.nest] as const;

/**
 * The objectives during which each M50.json dialogue may start. The cameos are their talk nodes' lines; a cheese or a splash can be
 * found anywhere on the run; the home step says Haru's last line of the run; the den's lines are CH5_end's, never the queue's.
 */
export const M50_LINE_OBJECTIVES: Readonly<Record<string, readonly string[]>> = {
  M50_open: [M50.kobu],
  M50_opt: [M50.kobu],
  M50_kobu: [M50.kobu],
  M50_arcade: [M50.arcade],
  M50_splash: [...RUN],
  M50_roofs: [M50.denki],
  M50_denki: [M50.denki],
  M50_karasu: [M50.nest],
  M50_cheese: [...RUN],
  M50_cheeseall: [...RUN],
  M50_optdone: [...RUN, M50.home],
  M50_end: [M50.home],
  M50_idle: [...RUN],
  M50_caught: [M50.arcade],
  M50_den1: [M50.ending],
  M50_ledger: [M50.ending],
  M50_haori: [M50.ending],
  M50_waka: [M50.ending],
  M50_toast: [M50.ending],
};

/** No instruction lines: the step text, the hints and the markers say what to do on a relaxed run. */
export const M50_INSTRUCTIONS: Readonly<Record<string, readonly string[]>> = {};

/** CH5_end's shots that say lines raise these events (the shots play the lines, never the queue). */
export const CUTSCENE_EVENTS: Readonly<Record<string, string>> = {
  CH5_end_s2: EV.cutDen,
  CH5_end_s3: EV.cutLedger,
  CH5_end_s4: EV.cutHaori,
  CH5_end_s5: EV.cutWaka,
  CH5_end_s6: EV.cutToast,
};

/** Each cameo step's talk (the two-shot that hides the goal ring). */
const TALK_DIALOGUES: Readonly<Record<string, string>> = { [M50.kobu]: 'M50_kobu', [M50.denki]: 'M50_denki', [M50.nest]: 'M50_karasu' };

const BARK_GAP = 8;
/** Idle nudge: no step of progress (moving half a metre) this long (s) on the run. */
const IDLE_NUDGE = 30;
const MOVED = 0.5;
/** How often a crew member's good morning may be spoken (s), and how near (m). */
const HELLO_GAP = 18;
const HELLO_NEAR = 5;
/** How often the crew's look up may be spoken (s). */
const NOTICE_GAP = 30;
/** A crew member with the rat in his eyes this far up his (capped) meter has looked up. */
const NOTICE_METER = 0.25;

const flat = (a: readonly number[], b: readonly number[]): number => Math.hypot((a[0] ?? 0) - (b[0] ?? 0), (a[2] ?? 0) - (b[2] ?? 0));

/**
 * M50 director (P6-039). The morning after the typhoon (the washing is `MissionDef.morning`, the crew is its own): a relaxed run
 * across the arcade and the roofs, three cameos in person, then the story cut (a fade under the loading screen, not a connector)
 * from Karasu's nest to the den, the walk to Tetsu's mat, and the den ceremony (CH5_end) as the last objective. The optional counts
 * the three hidden wedges and is kept over restarts.
 */
export function createM50Script(host: MissionScriptHost): MissionScript {
  const fileDefs = defsFromFile(m50Dialogue);
  const triggers = triggersOf(m50Dialogue);
  const barkIds = new Set(((m50Dialogue as { barks?: Array<{ id: string }> }).barks ?? []).map((b) => b.id));
  const known = new Set([...fileDefs.map((d) => d.id), ...barkIds]);
  const queue = new DialogueQueue(host.dialogue, lineAllowed(M50_LINE_OBJECTIVES, () => host.current()));

  let cur: string | null = null;
  let progressAt = host.elapsed();
  let idleFired = false;
  let movedFrom: Vec3Tuple | null = null;
  /** Lines and events said once per run of this script. */
  const said = new Set<string>();
  const lastBark = new Map<string, number>();
  let lastNotice = -Infinity;
  let lastHello = -Infinity;
  let helloIdx = 0;
  /** The story cut: asked for, the moment the line ended. */
  let cutAsked = false;
  let quietAt: number | null = null;
  /** Wedges found this run or before a restart. */
  const found = new Set<string>(Object.keys(CHEESE).map((k) => `cheese_${k}`).filter((id) => host.kept?.(KEEP.found(id))));

  const fire = (trigger: string, beat = queueBeat(cur)): void => {
    for (const id of triggers[trigger] ?? []) {
      if (!known.has(id)) continue;
      if (barkIds.has(id)) {
        const at = lastBark.get(id) ?? -Infinity;
        if (host.elapsed() - at < BARK_GAP) continue;
        if (queue.bark(id)) lastBark.set(id, host.elapsed());
      } else queue.say(id, beat);
    }
  };
  /** A script event: on the bus (the trigger audit and the verify run read it) and its lines. */
  const event = (type: string, data?: Record<string, unknown>, beat = queueBeat(cur)): void => {
    host.emit(type, data);
    fire(`event:${type}`, beat);
  };
  const once = (key: string, type: string, data?: Record<string, unknown>, beat = queueBeat(cur)): void => {
    if (said.has(key)) return;
    said.add(key);
    event(type, data, beat);
  };
  /** A talk's start: the event on the bus; the node plays the lines. */
  const cameo = (type: string): void => {
    if (said.has(type)) return;
    said.add(type);
    host.emit(type);
  };

  const enter = (id: string): void => {
    const beat = queueBeat(id);
    queue.dropBefore(beat);
    host.setHint?.(null);
    host.hideMarker?.(false);
    if (id === M50.kobu) {
      if (host.fresh) {
        fire('start', beat);
        once(EV.optionalGoal, EV.optionalGoal, {}, beat);
      }
      cameo(EV.kobu);
    } else if (id === M50.arcade) {
      once(EV.arcade, EV.arcade, {}, beat);
      once(EV.kobuBark, EV.kobuBark, {}, beat);
    }
    else if (id === M50.denki) {
      once(EV.roofs, EV.roofs, {}, beat);
      cameo(EV.denki);
    } else if (id === M50.nest) cameo(EV.karasu);
    else if (id === M50.home) {
      cutAsked = false;
      quietAt = null;
      once(EV.home, EV.home, {}, beat);
    } else if (id === M50.ending) queue.clear();
  };

  const syncObjective = (): void => {
    const c = host.current();
    if (c === cur) return;
    cur = c;
    progressAt = host.elapsed();
    idleFired = false;
    queue.prune();
    if (c) enter(c);
  };

  /** A wedge found: kept over restarts; the third marks the optional. */
  const onCheese = (id: string): void => {
    host.keep?.(KEEP.found(id));
    found.add(id);
    if (found.size < 3) return void event(EV.cheese, { id, found: found.size });
    event(EV.cheeseAll);
    host.bus.emit('mission:event', { type: ALL_CHEESE.id, data: { source: 'm50' } });
    once(EV.optionalDone, EV.optionalDone);
  };

  const offs = [
    host.bus.on('mission:event', (e) => {
      if (e.type === 'objective_start') {
        syncObjective();
        queue.step();
        return;
      }
      if (e.type === 'cheese') {
        const d = (e.data ?? {}) as { id?: unknown };
        if (typeof d.id === 'string') onCheese(d.id);
      }
    }),
    host.bus.on('sfx:play', (e) => {
      if (e.id === 'sfx_puddle_splash_run') once(EV.splash, EV.splash);
    }),
    // A cameo's talk has started: the goal ring (a wide ground circle at the talk spot) is not left under the two-shot.
    host.bus.on('dialogue:line', (e) => {
      if (cur && (TALK as readonly string[]).includes(cur) && TALK_DIALOGUES[cur] === e.dialogue) host.hideMarker?.(true);
    }),
    // The cutscene's shots raise the M50.json events of the lines they say.
    host.bus.on('cutscene:shot', (e) => {
      const ev = CUTSCENE_EVENTS[e.shot];
      if (ev) host.emit(ev);
    }),
  ];

  /** The crew never detect (P6-038): one looking up says so, on a long gap. */
  const stepCrew = (): void => {
    if (host.region() !== ARCADE_ID) return;
    const feet = host.feet();
    // A good morning from the nearest crew member Haru passes (his own barks, in Japanese).
    if (feet && host.elapsed() - lastHello >= HELLO_GAP && !queue.busy) {
      const near = host.guards().filter((g) => g.id.startsWith('morning_') && flat(feet, g.pos) < HELLO_NEAR).sort((a, b) => flat(feet, a.pos) - flat(feet, b.pos))[0];
      const barks = near ? [...barkIds].filter((id) => id.includes(near.id.replace('morning_', '')) && (triggers[`event:${EV.crewHello}`] ?? []).includes(id)) : [];
      const id = barks[helloIdx % Math.max(1, barks.length)];
      if (near && id && queue.bark(id)) {
        lastHello = host.elapsed();
        helloIdx++;
        host.emit(EV.crewHello, { by: near.id });
      }
    }
    if (host.elapsed() - lastNotice < NOTICE_GAP) return;
    if (!host.guards().some((g) => g.sees && g.meter > NOTICE_METER)) return;
    lastNotice = host.elapsed();
    event(EV.noticed);
  };

  /** The way home: Haru's line said, a beat of quiet, then the cut; the den's load ends the step. */
  const stepHome = (): void => {
    if (host.region() === DEN_ID) return host.complete(M50.home);
    if (cutAsked) return;
    if (queue.busy) {
      quietAt = null;
      return;
    }
    if (quietAt === null) quietAt = host.elapsed();
    if (host.elapsed() - quietAt < CUT_AFTER_LINE) return;
    cutAsked = host.storyCut?.(DEN_ID, DEN_ARRIVAL, 'tetsu_mat') === true;
  };

  host.keep?.('m50_ran');

  return {
    step(_dt: number): void {
      syncObjective();
      queue.step();
      if (cur === M50.home) stepHome();
      if (!cur || !(RUN as readonly string[]).includes(cur)) return;
      const feet = host.feet();
      if (feet && (!movedFrom || flat(feet, movedFrom) > MOVED)) {
        movedFrom = [...feet];
        progressAt = host.elapsed();
      }
      stepCrew();
      if (!(TALK as readonly string[]).includes(cur) && !queue.busy && !idleFired && host.elapsed() - progressAt > IDLE_NUDGE) {
        idleFired = true;
        fire(`idle:${IDLE_NUDGE}`);
      }
    },
    dispose(): void {
      for (const off of offs) off();
      queue.clear();
    },
  };
}
