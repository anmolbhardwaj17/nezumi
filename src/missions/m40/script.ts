import m40Dialogue from '../../data/dialogue/M40.json';
import type { Vec3Tuple } from '../../core/events';
import { defsFromFile, triggersOf } from '../../narrative/dialogueData';
import { DialogueQueue, lineAllowed } from '../../narrative/queue';
import type { MissionScript, MissionScriptHost } from '../runtime/def';
import { DRAINS_ID, EV, FINALE_CUTSCENE, HIT_GAP, KEEP, LANE_MID, M40, OBJECTIVE_OF_PHASE, PARRY, PHASE_OF, queueBeat, STALK_GAP, UP_Y, WIN_MAX, WIN_SETTLE, WIN_STILL } from './data';

/** The fight's objectives (the boss brain runs through them). */
const FIGHT = [M40.phase1, M40.phase2, M40.phase3] as const;
const PLAY = [M40.enter, ...FIGHT] as const;

/**
 * P2-116: the objectives during which each M40.json dialogue may start. The handler brief at the start runs into the first
 * phase (Haru may be down the ramp before it ends); Gonzo's entrance with phase 1; each phase's lines and cues in their phase;
 * the parry and valve B lines in phase 3; the finale's lines are CH4_end's own (its shots say them).
 */
export const M40_LINE_OBJECTIVES: Readonly<Record<string, readonly string[]>> = {
  M40_open: [M40.enter, M40.phase1],
  M40_gonzo_in: [M40.phase1],
  M40_phase1: [M40.phase1],
  M40_cp1: [M40.phase1],
  M40_dodge: [...FIGHT],
  M40_slam_tell: [M40.phase1, M40.phase2],
  M40_stunned: [M40.phase1, M40.phase2],
  M40_phase2: [M40.phase2],
  M40_cp2: [M40.phase2],
  M40_junk: [M40.phase2, M40.phase3],
  M40_valve_a: [M40.phase2],
  M40_valve_a_done: [M40.phase2],
  M40_phase3: [M40.phase3],
  M40_cp3: [M40.phase3],
  M40_bite_tell: [M40.phase3],
  M40_parry: [M40.phase2, M40.phase3],
  M40_valve_b: [M40.phase3],
  M40_slam: [M40.phase3, M40.end],
  M40_jump: [M40.phase3],
  M40_caught: [...FIGHT],
  M40_retry1: [M40.phase1],
  M40_retry2: [M40.phase2],
  M40_retry3: [M40.phase3],
  M40_idle: [...PLAY],
  M40_optional: [M40.phase3],
  M40_optional_done: [M40.phase2, M40.phase3, M40.end],
  M40_cut1: [M40.end],
  M40_cut2: [M40.end],
  M40_cut3: [M40.end],
};

/**
 * P2-116/P2-129: M40's instruction lines. None: the fight strip (`BossHost.hint`) and the step's own hint carry what to do
 * in each phase, and a handler line could not start within 3 s of every phase start over the roar and the bar's slow motion.
 */
export const M40_INSTRUCTIONS: Readonly<Record<string, readonly string[]>> = {};

/**
 * P5-033 the step hints the script swaps in as the fight goes (`MissionScriptHost.setHint`): phase 2 once valve A is open,
 * phase 3 once valve B is open. The defs' own hints are the valve hints.
 */
export const M40_HINTS = {
  phase2Open: 'Press {dodge} off his red line, then bite with {attack} while he is stunned',
  phase3Open: "Stand in the current's lane and hold {block} on his red flash: the water slams him",
} as const;

/** CH4_end's shots that say the finale's lines raise these events (the shots play the lines, never the queue). */
export const CUTSCENE_EVENTS: Readonly<Record<string, string>> = {
  CH4_end_s1: EV.cutDown,
  CH4_end_s3: EV.cutReveal,
  CH4_end_s5: EV.cutQuiet,
};

/** Brain events whose lines play only once per phase (Ginko's tell lines); their barks may repeat (`BARK_GAP`). */
const ONCE_A_PHASE = new Set<string>([EV.chargeTell, EV.slamTell, EV.stunned, EV.junk, EV.biteTell]);
/** Brain events that are only barks (Gonzo's taunts): at most every `BARK_GAP` s. */
const BARK_EVENTS = new Set<string>([EV.charge, EV.miss, EV.hurt, EV.stunned, EV.slamTell, EV.summoned]);
const BARK_GAP = 8;
/** Idle nudge: no step of progress (moving half a metre) this long (s) in a play objective. */
const IDLE_NUDGE = 30;
const MOVED = 0.5;

const flat = (a: readonly number[], b: readonly number[]): number => Math.hypot((a[0] ?? 0) - (b[0] ?? 0), (a[2] ?? 0) - (b[2] ?? 0));

/**
 * M40 director (P5-033). Gonzo's flooded arena in the storm drains, night, storm. The handler brief (Ginko tells of the
 * Dobu-kai muster, Denki of the mended shield) while Haru goes round the walkway and down a ramp to face Gonzo on the low
 * ring; there the boss fight starts (`BossHost.startFight` through the region's staging, `{boss: {fight}}`): his entrance
 * taunt, then phase 1 (dodge his charges into the walls, bite him stunned), phase 2 (the roar, two grunts at the ramp tops,
 * the junk; valve A floods the low ring and sends the grunts off), phase 3 (the flood; block his bite, turn valve B, parry him
 * in the current's lane so the water slams him). Each phase objective ends on the brain's `boss:phase` (a knock out is the
 * brain's own retry at the phase start, `retry_phase<n>`); phase 3 ends on `boss:end` once the slam has settled and Haru
 * stands still, and the finale cutscene CH4_end plays (no step between). A checkpoint start (or a restart) starts the fight
 * at that checkpoint's phase with Haru on its start. The optional counts perfect blocks (`player:shield` perfect).
 */
export function createM40Script(host: MissionScriptHost): MissionScript {
  const fileDefs = defsFromFile(m40Dialogue);
  const triggers = triggersOf(m40Dialogue);
  const barkIds = new Set(((m40Dialogue as { barks?: Array<{ id: string }> }).barks ?? []).map((b) => b.id));
  const known = new Set([...fileDefs.map((d) => d.id), ...barkIds]);
  const queue = new DialogueQueue(host.dialogue, lineAllowed(M40_LINE_OBJECTIVES, () => host.current()));

  let cur: string | null = null;
  let progressAt = host.elapsed();
  let idleFired = false;
  let movedFrom: Vec3Tuple | null = null;
  let regionDirty = true;
  let ready = false;
  /** The fight this load: started (a `boss:phase` heard), its phase, the win's time. */
  let fightOn = false;
  let phase = 0;
  let startTries = 0;
  let winAt: number | null = null;
  let stillFrom: Vec3Tuple | null = null;
  let stillAt = 0;
  /** The boss music's track as last raised (the run's `start` clears it: raised again then). */
  let track: string | null = null;
  const valves = { valve_a: false, valve_b: false };
  /** Lines and events said once per phase (`<event>:<phase>`) or once per run of this script. */
  const said = new Set<string>();
  let lastHit = -Infinity;
  let lastStalk = -Infinity;
  const lastBark = new Map<string, number>();
  let parries = 0;
  for (let n = 1; n <= PARRY.need; n++) if (host.kept?.(KEEP.parry(n))) parries = n;

  /** Plays a trigger's dialogues (story lines in the queue, barks rate limited); `barksOnly` skips its story lines. */
  const fire = (trigger: string, beat = queueBeat(cur), barksOnly = false): void => {
    for (const id of triggers[trigger] ?? []) {
      if (!known.has(id) || (barksOnly && !barkIds.has(id))) continue;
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
  const once = (key: string, type: string, data?: Record<string, unknown>): void => {
    if (said.has(key)) return;
    said.add(key);
    event(type, data);
  };

  host.keep?.(KEEP.ran);

  /** Starts the fight at a phase (Haru put on its start for a checkpoint start); `boss:phase` confirms it. */
  const startFight = (n: 1 | 2 | 3, placeHaru: boolean): void => {
    startTries++;
    host.stageRegion?.({ boss: { fight: n, placeHaru } });
  };

  /** The arena at a load: a run past the walk in starts its fight at the current phase objective's phase. */
  const setup = (): void => {
    ready = true;
    fightOn = false;
    phase = 0;
    startTries = 0;
    winAt = null;
    valves.valve_a = false;
    valves.valve_b = false;
    host.setMarker(null);
    host.hideMarker?.(false);
    host.setHint?.(null);
  };

  const enter = (id: string): void => {
    const beat = queueBeat(id);
    queue.dropBefore(beat);
    host.setMarker(null);
    host.hideMarker?.(false);
    host.setHint?.(null);
    const n = PHASE_OF[id];
    if (n !== undefined) {
      // A phase objective: its handler line, or (a start at this phase's checkpoint) Ginko's checkpoint line instead.
      if (!host.fresh && !said.has('restart_line')) {
        said.add('restart_line');
        fire(`checkpoint:${n}`, beat);
      } else fire(`beat:${beat}`, beat);
      if (n === 3 && !said.has(EV.optionalGoal)) once(EV.optionalGoal, EV.optionalGoal);
    }
    // The finale cutscene plays the end (its shots say the lines): nothing of ours waits on top of it.
    if (id === M40.end) queue.clear();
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

  /** The fight's phase moved on (not a retry): the phase objective before it is done. */
  const onPhase = (n: number, retry: boolean): void => {
    fightOn = true;
    phase = n;
    if (retry) {
      // A knock out put the phase back to its start (the brain restored the arena): its valve is shut again.
      if (n === 2) valves.valve_a = false;
      valves.valve_b = false;
      winAt = null;
      host.setMarker(null);
      host.hideMarker?.(false);
      host.setHint?.(null);
      return;
    }
    if (n === 2 && cur === M40.phase1) host.complete(M40.phase1);
    else if (n === 3 && cur === M40.phase2) host.complete(M40.phase2);
  };

  /** A perfect block (the shield raised in the window): the optional's count, kept over restarts. */
  const onPerfect = (): void => {
    if (parries >= PARRY.need) return;
    parries++;
    host.keep?.(KEEP.parry(parries));
    host.emit('parry_count', { n: parries, need: PARRY.need });
    if (parries === PARRY.need) {
      host.bus.emit('mission:event', { type: PARRY.id, data: { source: 'm40', n: parries } });
      event(EV.optionalDone, { n: parries });
    }
  };

  const offs = [
    host.bus.on('mission:event', (e) => {
      if (e.type === 'objective_start') {
        syncObjective();
        queue.step();
        return;
      }
      // A run's start clears the music's boss state (`AudioBus`): a fight started on the run's first step raises it again.
      if (e.type === 'start' && track !== null) host.bus.emit('music:boss', { track });
      const data = (e.data ?? {}) as { source?: string; n?: number; retry?: boolean };
      if (data.source === 'mission' || data.source === 'm40') return;
      // The boss brain's events (no source): their lines.
      const t = e.type;
      if (/^retry_phase[123]$/.test(t)) return fire(`event:${t}`);
      if (t === EV.enters) return fire(`event:${t}`);
      if (t === 'grunts_flushed') return fire(`event:${EV.gruntDown}`);
      // Ginko's tell lines once a phase (the parry's once a run), the barks of the same trigger each time (rate limited).
      if (ONCE_A_PHASE.has(t) || t === EV.parry) {
        const key = t === EV.parry ? `${t}:run` : `${t}:${phase}`;
        if (!said.has(key)) {
          said.add(key);
          return fire(`event:${t}`);
        }
      }
      if (ONCE_A_PHASE.has(t) || BARK_EVENTS.has(t) || t === EV.parry) fire(`event:${t}`, queueBeat(cur), true);
    }),
    host.bus.on('boss:phase', (e) => onPhase(e.n, e.retry)),
    host.bus.on('boss:end', () => {
      if (winAt === null) winAt = host.elapsed();
    }),
    host.bus.on('music:boss', (e) => {
      track = e.track;
    }),
    host.bus.on('player:shield', (e) => {
      if (e.phase === 'perfect' && fightOn) onPerfect();
    }),
    host.bus.on('player:hurt', () => {
      if (!fightOn || host.elapsed() - lastHit < HIT_GAP) return;
      lastHit = host.elapsed();
      event(EV.haruHit);
    }),
    host.bus.on('valve:turn', (e) => {
      if (e.id !== 'valve_a' && e.id !== 'valve_b') return;
      once(`${e.id}:${phase}`, e.id === 'valve_a' ? EV.valveA : EV.valveB);
    }),
    host.bus.on('valve:open', (e) => {
      if (e.id !== 'valve_a' && e.id !== 'valve_b') return;
      valves[e.id] = true;
      once(`${e.id}_open:${phase}`, e.id === 'valve_a' ? EV.valveAOpen : EV.valveBOpen);
    }),
    host.bus.on('gonzo:slam', () => once('slammed', EV.slammed)),
    host.bus.on('mission:event', (e) => {
      if (e.type === 'dobu_beaten' && fightOn) event(EV.gruntDown);
    }),
    host.bus.on('region:loaded', () => {
      regionDirty = true;
    }),
    // CH4_end's shots raise the M40.json events of the lines they say.
    host.bus.on('cutscene:shot', (e) => {
      if (e.id !== FINALE_CUTSCENE) return;
      const ev = CUTSCENE_EVENTS[e.shot];
      if (ev) host.emit(ev);
    }),
  ];

  /** The phase objective now and the fight: start it at the right phase, the markers and hints by the valves. */
  const stepFight = (feet: Vec3Tuple): void => {
    const now = host.elapsed();
    const n = cur ? PHASE_OF[cur] : undefined;
    if (n !== undefined && !fightOn && startTries < 240) {
      // A fresh phase 1 starts where Haru stands (he walked down to face him); a checkpoint start puts him on the phase start.
      startFight(n, n !== 1 || !host.fresh);
    }
    // Markers point where the player goes: valve A in phase 2 until it is open, valve B in phase 3, then the current's lane.
    if (cur === M40.phase2 && valves.valve_a) {
      host.hideMarker?.(true);
      host.setHint?.(M40_HINTS.phase2Open);
    } else if (cur === M40.phase3 && valves.valve_b) {
      host.setMarker([...LANE_MID]);
      host.setHint?.(M40_HINTS.phase3Open);
    }
    // Phase 3's flood rising with Haru down on the low ring: Ginko's "the walkway is high ground", once.
    if (cur === M40.phase3 && fightOn && feet[1] < UP_Y && !valves.valve_b) once('high_ground', EV.highGround);
    // Gonzo's prowl bark now and then while he walks at Haru.
    if (fightOn && n !== undefined && now - lastStalk >= STALK_GAP && now - progressAt < 4) {
      lastStalk = now;
      fire(`event:${EV.stalk}`);
    }
    if (!movedFrom || flat(feet, movedFrom) > MOVED) {
      movedFrom = [...feet];
      progressAt = now;
    }
  };

  /** The win's hand over: the slam settled and Haru still (or the cap), then phase 3 is done and CH4_end plays. */
  const stepWin = (feet: Vec3Tuple | null): void => {
    if (winAt === null || cur !== M40.phase3) return;
    const now = host.elapsed();
    if (feet && (!stillFrom || Math.hypot(feet[0] - stillFrom[0], feet[1] - stillFrom[1], feet[2] - stillFrom[2]) > 0.01)) {
      stillFrom = [...feet];
      stillAt = now;
    }
    const since = now - winAt;
    if ((since >= WIN_SETTLE && stillFrom !== null && now - stillAt >= WIN_STILL) || since >= WIN_MAX) {
      winAt = null;
      host.complete(M40.phase3);
    }
  };

  return {
    step(_dt: number): void {
      syncObjective();
      const feet = host.feet();
      const inArena = host.region() === DRAINS_ID;
      if (feet && (regionDirty || inArena !== ready)) {
        regionDirty = false;
        if (inArena) setup();
        else ready = false;
      }
      if (feet && ready) stepFight(feet);
      stepWin(feet);
      queue.step();
      if (cur && (PLAY as readonly string[]).includes(cur) && !queue.busy && !idleFired && host.elapsed() - progressAt > IDLE_NUDGE) {
        idleFired = true;
        fire(`idle:${IDLE_NUDGE}`);
      }
    },
    dispose(): void {
      for (const off of offs) off();
      queue.clear();
      if (fightOn) host.stageRegion?.({ boss: { stop: true } });
      if (track !== null) host.bus.emit('music:boss', { track: null });
    },
  };
}

/** The phase objective of a fight phase (tests). */
export const objectiveOfPhase = (n: 1 | 2 | 3): string => OBJECTIVE_OF_PHASE[n];
