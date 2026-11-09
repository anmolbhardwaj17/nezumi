import m49Dialogue from '../../data/dialogue/M49.json';
import type { Vec3Tuple } from '../../core/events';
import { defsFromFile, triggersOf } from '../../narrative/dialogueData';
import { DialogueQueue, DROP_ALL, lineAllowed } from '../../narrative/queue';
import type { MissionScript, MissionScriptHost } from '../runtime/def';
import { EV, KEEP, M49, NEVER_PINNED, PHASE_OF, PIN_GAP, queueBeat, ROOF_ID, TETSU_SIDE, WIN_MAX, WIN_SETTLE, WIN_STILL } from './data';

/** The fight's objectives (the boss brain runs through them). */
const FIGHT = [M49.phase1, M49.phase2, M49.phase3] as const;
const PLAY = [...FIGHT] as const;

/**
 * The objectives during which each M49.json dialogue may start. The opening cutscene's lines are its own; Shiro's taunt opens
 * phase 1; each phase's lines in their phase; the letter's fall hands phase 2 to phase 3 in one step, so its lines are allowed in
 * both; the rescue's lines are the finale's.
 */
export const M49_LINE_OBJECTIVES: Readonly<Record<string, readonly string[]>> = {
  M49_climb: [M49.climb],
  M49_open: [M49.phase1],
  M49_p1: [M49.phase1],
  M49_tell: [M49.phase1, M49.phase2],
  M49_miss: [M49.phase1, M49.phase2],
  M49_s1: [M49.phase1],
  M49_s2: [M49.phase1],
  M49_s3: [M49.phase1],
  M49_p2: [M49.phase2],
  M49_gust: [M49.phase2],
  M49_ambush: [M49.phase2],
  M49_shut: [M49.phase1],
  M49_b1: [M49.phase2],
  M49_b2: [M49.phase2],
  M49_b3: [M49.phase2],
  M49_creak: [M49.phase2],
  M49_fall: [M49.phase2, M49.phase3],
  M49_slip: [M49.phase3],
  M49_slipmiss: [M49.phase3],
  M49_caught: [M49.phase3],
  M49_low: [M49.phase3],
  M49_tline: [M49.phase3],
  M49_up: [M49.phase3, M49.end],
  M49_letgo: [M49.phase3],
  M49_end: [M49.end],
  M49_bell: [M49.end],
  M49_pinned: [M49.phase1, M49.phase2],
  M49_ko: [...FIGHT],
  M49_retry: [...FIGHT],
  M49_idle: [M49.phase1, M49.phase2],
  M49_optdone: [M49.phase3, M49.end],
};

/**
 * No instruction lines: the fight strip (`BossHost.hint`), the step hint and the hints swapped in below say what to do, and a
 * handler line could not start within 3 s of every phase start over Shiro's entrance.
 */
export const M49_INSTRUCTIONS: Readonly<Record<string, readonly string[]>> = {};

/** The step hints the script swaps in (`MissionScriptHost.setHint`): the gust's brace, a pin's struggle. */
export const M49_HINTS = {
  gust: 'Hold {sneak} to brace when the arrow shows, or the gust pushes you off the wire',
  pin: 'Tap {attack} fast to wriggle out from under his paw',
} as const;

/**
 * The cutscenes' shots that say lines raise these events (the shots play the lines, never the queue). The shot ids are the files'
 * P6-037 writes (`M49_climb.json`, `M49_rescue.json`); no shot of that name is played while the files do not exist.
 */
export const CUTSCENE_EVENTS: Readonly<Record<string, string>> = {
  M49_climb_s2: EV.cutClimb,
  M49_rescue_s3: EV.cutLeaves,
  M49_rescue_s5: EV.cutBell,
};

const BARK_GAP = 8;
/** Idle nudge: no step of progress (moving half a metre) this long (s) in phases 1 and 2. */
const IDLE_NUDGE = 30;
const MOVED = 0.5;

const flat = (a: readonly number[], b: readonly number[]): number => Math.hypot((a[0] ?? 0) - (b[0] ?? 0), (a[2] ?? 0) - (b[2] ?? 0));

/**
 * M49 director (P6-036). The typhoon rooftop of the Kurosawa HQ, night, storm. The opening cutscene (Tetsu climbs to the roof, Haru
 * follows: `OPEN_CUTSCENE`) is the first objective; then the boss fight starts (`BossHost.startShiroFight` through the region's
 * staging, `{boss: {fight}}`, as M40's does): phase 1 draws Shiro off Tetsu (a squeak, the tank's legs and the mast), phase 2's gusts
 * and the three bolts until 黒 falls, phase 3's slip and the tail hold. Each phase objective ends on the brain's `boss:phase` (a
 * knock out is the brain's own retry at the phase start, `retry_phase<n>`); phase 3 ends on `boss:end` once the pull up settled, and
 * the rescue cutscene (`FINALE_CUTSCENE`) is raised straight after (no step between). A checkpoint start (or a restart) starts the
 * fight at that checkpoint's phase with Haru on its start. The optional counts pins (`shiro_pin`, kept over restarts).
 */
export function createM49Script(host: MissionScriptHost): MissionScript {
  const fileDefs = defsFromFile(m49Dialogue);
  const triggers = triggersOf(m49Dialogue);
  const barkIds = new Set(((m49Dialogue as { barks?: Array<{ id: string }> }).barks ?? []).map((b) => b.id));
  const known = new Set([...fileDefs.map((d) => d.id), ...barkIds]);
  const queue = new DialogueQueue(host.dialogue, lineAllowed(M49_LINE_OBJECTIVES, () => host.current()));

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
  let slams = 0;
  /** Lines and events said once per phase (`<event>:<phase>`) or once per run of this script. */
  const said = new Set<string>();
  let lastPin = -Infinity;
  const lastBark = new Map<string, number>();
  let knockouts = 0;
  for (let n = 1; n <= 8; n++) if (host.kept?.(KEEP.ko(n))) knockouts = n;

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
  const once = (key: string, type: string, data?: Record<string, unknown>, beat = queueBeat(cur)): void => {
    if (said.has(key)) return;
    said.add(key);
    event(type, data, beat);
  };

  host.keep?.('m49_ran');

  /** Starts the fight at a phase (Haru put on its start for a checkpoint start); `boss:phase` confirms it. */
  const startFight = (n: 1 | 2 | 3, placeHaru: boolean): void => {
    startTries++;
    host.stageRegion?.({ boss: { fight: n, placeHaru } });
  };

  const setup = (): void => {
    ready = true;
    fightOn = false;
    phase = 0;
    startTries = 0;
    winAt = null;
    slams = 0;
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
    // The opening plays its own lines (the cutscene's, or the node's beat); the fight's first lines come with Shiro's entrance.
    if (id === M49.phase1) fire('beat:1', beat);
    // The finale plays the end (its shots say the lines): nothing of ours waits on top of it.
    if (id === M49.end) queue.clear();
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

  const onPhase = (n: number, retry: boolean): void => {
    fightOn = true;
    phase = n;
    slams = 0;
    if (retry) {
      winAt = null;
      host.setHint?.(null);
      knockouts++;
      host.keep?.(KEEP.ko(Math.min(knockouts, 8)));
      // The retry put the phase back: the lines still waiting (a pin, a gust) are stale, his line comes first.
      queue.dropBefore(DROP_ALL);
      // The first knock out says what happens; the later ones only steady him.
      if (knockouts === 1) event(EV.knockedOut, { n });
      else event(EV.retry, { n });
      return;
    }
    if (n === 2) {
      if (cur === M49.phase1) host.complete(M49.phase1);
      // The phase 2 lines belong to the new objective (the step above ended it at once).
      event(EV.phase2, {}, queueBeat(M49.phase2));
    } else if (n === 3 && cur === M49.phase2) host.complete(M49.phase2);
  };

  /** A pin: the optional is lost (kept over restarts), Ginko's line (rate limited), the struggle's hint until it lets go. */
  const onPin = (): void => {
    host.keep?.(KEEP.pinned);
    host.setHint?.(M49_HINTS.pin);
    if (host.elapsed() - lastPin < PIN_GAP) return;
    lastPin = host.elapsed();
    fire(`event:${EV.pin}`);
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
      const data = (e.data ?? {}) as { source?: string; move?: string; n?: number };
      if (data.source === 'mission' || data.source === 'm49') return;
      const t = e.type;
      switch (t) {
        case EV.enters:
          // A checkpoint start at phase 1 is not a fresh fight: no taunt again.
          if (host.fresh && !said.has(EV.enters)) {
            said.add(EV.enters);
            fire(`event:${t}`);
          }
          return;
        case EV.tell:
          // Denki's line is about the pounce; the swipe's tell has none. Shiro's bark of the same trigger plays on each pounce.
          if (data.move === 'pounce') {
            const key = `${t}:${phase}`;
            if (!said.has(key)) {
              said.add(key);
              fire(`event:${t}`);
            } else fire(`event:${t}`, queueBeat(cur), true);
          }
          return;
        case 'shiro_slam':
          if (phase === 1 && slams < 3) {
            slams++;
            event(EV.slam(slams));
          }
          return;
        case EV.slip:
        case EV.pulledUp:
        case EV.letGo:
        case EV.creak:
        case EV.ambush:
        case EV.boltsShut:
        case 'bolt_1':
        case 'bolt_2':
        case 'bolt_3':
          return fire(`event:${t}`);
        case EV.fallen:
          // The fall hands phase 2 to phase 3 in one step: the lines belong to phase 3.
          return fire(`event:${t}`, queueBeat(M49.phase3));
        case EV.pin:
          return onPin();
        default:
          return;
      }
    }),
    host.bus.on('boss:phase', (e) => onPhase(e.n, e.retry)),
    host.bus.on('boss:end', () => {
      if (winAt !== null) return;
      winAt = host.elapsed();
      // Never pinned: decided here, before the rescue (the results screen evaluates it).
      if (!host.kept?.(KEEP.pinned)) {
        host.bus.emit('mission:event', { type: NEVER_PINNED.id, data: { source: 'm49' } });
        event(EV.optionalDone);
      }
    }),
    host.bus.on('music:boss', (e) => {
      track = e.track;
    }),
    // A pounce that landed on the floor and hit nothing: Haru's "Missed me!" (once a run) and Shiro's bark.
    host.bus.on('shiro:boss', (e) => {
      if (!fightOn) return;
      if (e.type === 'land' && e.data['hit'] === false && (phase === 1 || phase === 2)) {
        if (!said.has(EV.missed)) {
          said.add(EV.missed);
          event(EV.missed);
        } else fire(`event:${EV.missed}`, queueBeat(cur), true);
      } else if (e.type === 'pin_end') host.setHint?.(null);
    }),
    host.bus.on('gust:phase', (e) => {
      if (!fightOn || phase !== 2) return;
      if (e.to === 'warning') {
        host.setHint?.(M49_HINTS.gust);
        once(`gust:${phase}`, EV.gustWarning);
      } else if (e.to === 'gust') fire(`event:${EV.gust}`, queueBeat(cur), true);
      else if (e.to === 'quiet') host.setHint?.(null);
    }),
    host.bus.on('tail_hold:event', (e) => {
      if (!fightOn || phase !== 3) return;
      if (e.type === 'missed') event(EV.slipMissed);
      else if (e.type === 'caught') once('caught', EV.caught);
      else if (e.type === 'stamina_low') once('low', EV.holdLow);
      else if (e.type === 'tetsu') once('tetsu_line', EV.tetsuLine);
      else if (e.type === 'restart') {
        // A let go starts the slip again: its lines may come again.
        said.delete('caught');
        said.delete('low');
        said.delete('tetsu_line');
      }
    }),
    host.bus.on('region:loaded', () => {
      regionDirty = true;
    }),
    // The cutscenes' shots raise the M49.json events of the lines they say.
    host.bus.on('cutscene:shot', (e) => {
      const ev = CUTSCENE_EVENTS[e.shot];
      if (ev) host.emit(ev);
      // The dropped silent bell is about 6 px at 1.5 m: a small bell ping at its beat (the existing sfx_small_bell_ring) tells the eye where to look.
      if (ev === EV.cutBell) host.bus.emit('sfx:play', { id: 'sfx_small_bell_ring', pos: [...(host.feet() ?? TETSU_SIDE)] as Vec3Tuple, gain: 0.9 });
    }),
  ];

  const stepFight = (feet: Vec3Tuple): void => {
    const now = host.elapsed();
    const n = cur ? PHASE_OF[cur] : undefined;
    if (n !== undefined && !fightOn && startTries < 240) {
      // A fresh phase 1 starts where Haru stands (he came out of the door); a checkpoint start puts him on the phase start.
      startFight(n, n !== 1 || !host.fresh);
    }
    if (!movedFrom || flat(feet, movedFrom) > MOVED) {
      movedFrom = [...feet];
      progressAt = now;
    }
  };

  /** The win's hand over: the pull up done and Haru still (or the cap), then phase 3 is done and the rescue is raised. */
  const stepWin = (feet: Vec3Tuple | null): void => {
    if (winAt === null || cur !== M49.phase3) return;
    const now = host.elapsed();
    if (feet && (!stillFrom || Math.hypot(feet[0] - stillFrom[0], feet[1] - stillFrom[1], feet[2] - stillFrom[2]) > 0.01)) {
      stillFrom = [...feet];
      stillAt = now;
    }
    const since = now - winAt;
    if ((since >= WIN_SETTLE && stillFrom !== null && now - stillAt >= WIN_STILL) || since >= WIN_MAX) {
      winAt = null;
      host.complete(M49.phase3);
    }
  };

  return {
    step(_dt: number): void {
      syncObjective();
      const feet = host.feet();
      const inRoof = host.region() === ROOF_ID;
      if (feet && (regionDirty || inRoof !== ready)) {
        regionDirty = false;
        if (inRoof) setup();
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
