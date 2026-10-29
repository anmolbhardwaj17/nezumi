import m30Dialogue from '../../data/dialogue/M30.json';
import type { Vec3Tuple } from '../../core/events';
import type { CutsceneDef } from '../../narrative/cutscene';
import { setCutsceneEdit } from '../../narrative/cutsceneData';
import type { DialogueDef } from '../../narrative/dialogue';
import { defsFromFile, registerDialogue, triggersOf } from '../../narrative/dialogueData';
import { beatClear, DialogueQueue, GivenInstructions, instructionAllowed, instructionDialogues, leadInFits, leadsNow, lineAllowed, type FilterLine } from '../../narrative/queue';
import { trappedUnder } from '../../world/regions/rooftops/neonSign';
import { STAY_GNAW } from '../../world/regions/rooftops/eastLayout';
import { GoalEta } from '../runtime/eta';
import type { MissionScript, MissionScriptHost } from '../runtime/def';
import {
  APPEAR,
  APPEAR_YAW,
  atFeedCable,
  BAY,
  BAY_YAW,
  BEAT_OF,
  BOARD_APPEAR,
  BOARD_YAW,
  catBox,
  EV,
  HUNT_AFTER,
  HUNT_AFTER_LINE,
  HUNT_CUE_LINE,
  HUNT_RESTART,
  IDLE_NUDGE,
  inMaze,
  KARASU_HELP,
  KEEP,
  M30,
  MOVED,
  NO_PELLET,
  onCableBridge,
  onCatwalk,
  queueBeat,
  ROOFTOPS_ID,
  SWOOP_BLIND,
} from './data';

/**
 * P4-057: the sign and lure steps' hints by where Haru is (`MissionScriptHost.setHint`): on the catwalk's grating, at the sign's
 * feed wire, waiting on the sign, and once the white cat is in the bay under it.
 */
export const SIGN_HINTS = {
  catwalk: 'Follow the catwalk’s grating to the sign’s wire',
  cable: 'Push into the sign’s wire to climb onto the sign',
  wait: 'Stay up on the sign: he comes into the bay under you',
  gnaw: 'Hold {gnaw} at the clamp now: he is under you',
} as const;

/** The boss music's track (`music:boss`) during the white cat's three phases. */
export const BOSS_TRACK = 'mus_boss_shiro';

/** Karasu's warning at the nest (the karasu talk objective plays it): the opening and the warning, start and beat 1. */
export const KARASU_TALK = 'M30_karasu_talk';
/**
 * P4-035: the Chapter 3 finale cutscene (the end objective): the tilt's two lines, the pin, Shiro's message, Haru alone. Its
 * shots play the lines (the queue never says them); the script raises the M30.json events as the shots that say them start.
 */
export const FINALE_CUTSCENE = 'CH3_end';
export const CUTSCENE_EVENTS: Readonly<Record<string, string>> = {
  CH3_end_s2: EV.pin,
  CH3_end_s7: EV.after,
};
/** Ginko's "No pellets." (M30_optional_done), added to CH3_end's last shot for a run that threw none (a per run edit). */
export const NO_PELLET_LINE = 'M30_330';
/** The last shot's lines end with Ginko's no pellets line (once). */
export function withNoPelletLine(def: CutsceneDef): CutsceneDef {
  const last = [...def.shots].reverse().find((sh) => !sh.card && (sh.lines ?? []).length > 0);
  if (!last || (last.lines ?? []).includes(NO_PELLET_LINE)) return def;
  return { ...def, shots: def.shots.map((sh) => (sh === last ? { ...sh, lines: [...(sh.lines ?? []), NO_PELLET_LINE] } : sh)) };
}
/** P4-035: the lure ends this long after the trap at the earliest (the sign's rebound and its ride are over) ... */
export const TRAP_SETTLE = 1.4;
/** ... once Haru has stood still `TRAP_STILL` s (a scripted step handing to a cutscene), or at `TRAP_MAX` s. */
export const TRAP_STILL = 0.4;
export const TRAP_MAX = 4;

export function composeKarasu(file: unknown): DialogueDef {
  const defs = new Map(defsFromFile(file).map((d) => [d.id, d]));
  return { id: KARASU_TALK, lines: [...(defs.get('M30_open')?.lines ?? []), ...(defs.get('M30_warning')?.lines ?? [])] };
}


const PLAY = [M30.cross, M30.tanks, M30.maze, M30.sign, M30.lure] as const;
const HUNTED = [M30.tanks, M30.maze, M30.sign, M30.lure] as const;

/**
 * P2-116: the objectives during which each M30.json dialogue may start. Karasu's talk is the talk objective's own; the bonus
 * and the cable on the crossing; the white cat's appearance and his moves in phase 1; Karasu's swoop from the end of phase 1
 * into phase 2; the maze and his losing Haru in phase 2; the sign, the wire and the lure in phase 3; the end talk at the end.
 */
export const M30_LINE_OBJECTIVES: Readonly<Record<string, readonly string[]>> = {
  [KARASU_TALK]: [M30.karasu],
  M30_open: [M30.karasu],
  M30_warning: [M30.karasu],
  M30_optional: [M30.cross],
  M30_slide: [M30.cross],
  M30_phase1: [M30.tanks],
  M30_tell: [...HUNTED],
  M30_ambush: [...HUNTED],
  M30_pounce_tell: [...HUNTED],
  M30_crow_help: [M30.tanks, M30.maze, M30.sign],
  M30_phase2: [M30.maze, M30.sign],
  M30_shiro_lost: [M30.maze, M30.sign],
  M30_phase3: [M30.sign],
  M30_swing_hint: [M30.sign],
  M30_lure: [M30.lure],
  M30_caught: [...HUNTED],
  M30_retry: [...PLAY],
  M30_idle: [...PLAY],
  M30_tilt: [M30.end],
  M30_pinned: [M30.end],
  M30_after: [M30.end],
  M30_optional_done: [M30.end],
};

/**
 * P2-116/P2-129: M30's instruction lines. None: every objective's first line comes after a reaction or a place (Karasu's
 * talk runs into the crossing, the cable line plays on the cable, Karasu's swoop and the cat's lose lines come first), so
 * none can start within 3 s of its objective; the HUD's objective and hint carry the instruction (P2-129 pace rule).
 */
export const M30_INSTRUCTIONS: Readonly<Record<string, readonly string[]>> = {};

/** Reaction lines that play even when their beat is about to end (they are about now). */
const REACTIONS = new Set(['M30_090', 'M30_095', 'M30_100', 'M30_102', 'M30_125', 'M30_127', 'M30_128', 'M30_129', 'M30_150', 'M30_180', 'M30_190', 'M30_290', 'M30_300']);

/** Lines at most this often (s): his catch line, his stalking barks. */
const CAUGHT_GAP = 15;
const STALK_GAP = 20;
const STALK_BARKS = [EV.stalking, `${EV.stalking}_2`, `${EV.stalking}_3`] as const;
/** After phase 2's lose, he is held crouched where he stands this long (s) after his line starts (he gave up the maze). */
const flat = (a: readonly number[], b: readonly number[]): number => Math.hypot((a[0] ?? 0) - (b[0] ?? 0), (a[2] ?? 0) - (b[2] ?? 0));

/**
 * M30 director (P4-034). The rooftops at night in heavy rain. Karasu's warning at his nest (the talk), then the cable bridge
 * east and the board over the second gap onto roof D. Phase 1, the water tanks: the white cat appears north of the maze
 * (held while he speaks, then the hunt with the ambush spots by the west tanks' stands, the marker on the maze's west gap);
 * a pounce that misses, or Haru inside the maze, ends it, and Karasu stoops at his face (blind a few seconds). Phase 2, the
 * laundry maze: under the sheets out of his sight until he gives Haru up (his `lose`), then he crouches where he is. Phase 3:
 * up the catwalk's leg and the sign's feed cable onto the neon sign; there, the white cat comes back under the board and
 * runs onto the catwalk to the sign bay (the lure) and waits under Haru; the stay gnawed with him in the bay brings the
 * sign down on him (trapped); once the sign has settled and Haru stands still the finale cutscene CH3_end plays (P4-035:
 * the pin, the message, Haru alone); gnawed too soon, the sign falls on nothing: the fail `sign_early` (back at phase 3's
 * checkpoint, the sign upright). The boss music plays from his appearance to the trap.
 */
export function createM30Script(host: MissionScriptHost): MissionScript {
  const fileDefs = defsFromFile(m30Dialogue);
  const triggers = triggersOf(m30Dialogue);
  const barkIds = new Set(((m30Dialogue as { barks?: Array<{ id: string }> }).barks ?? []).map((b) => b.id));
  const known = new Set([...fileDefs.map((d) => d.id), ...barkIds, KARASU_TALK]);
  let pelletUsed = host.kept?.(KEEP.pellet) === true;
  registerDialogue(composeKarasu(m30Dialogue));
  // P4-035: the finale's last shot ends on Ginko's "No pellets." for a run that threw none (read when the cutscene loads).
  setCutsceneEdit(FINALE_CUTSCENE, (def) => (pelletUsed ? def : withNoPelletLine(def)));
  const leads = leadsNow(instructionDialogues(fileDefs, M30_INSTRUCTIONS), () => host.current());
  const eta = new GoalEta();
  const instrOk = instructionAllowed(M30_INSTRUCTIONS, () => host.current());
  const given = new GivenInstructions(M30_INSTRUCTIONS);
  const offGiven = host.bus.on('dialogue:line', (e) => given.shown(e.line));
  const clear = beatClear(M30_INSTRUCTIONS, () => host.current(), () => eta.seconds(), undefined, () => eta.soon(), { given: (o) => given.has(o) });
  const leadIn = leadInFits(M30_INSTRUCTIONS, () => {
    const c = host.current();
    return c === M30.karasu ? null : c;
  }, () => host.elapsed() - enteredAt);
  const lineOk = (line: FilterLine, index: number, lines: readonly FilterLine[]): boolean => (line.id !== undefined && REACTIONS.has(line.id)) || (instrOk(line) && clear(line, index, lines) && leadIn(line, index, lines));
  const queue = new DialogueQueue(host.dialogue, lineAllowed(M30_LINE_OBJECTIVES, () => host.current()), lineOk, { leads });

  let cur: string | null = null;
  let enteredAt = host.elapsed();
  let progressAt = enteredAt;
  const idleFired = new Set<string>();
  let regionDirty = true;
  let ready: string | null = null;
  const said = new Set<string>();
  const done = (id: string): boolean => host.done().includes(id);
  /** The white cat this load: when he appeared, when his hunt starts (null: on his line), hunting, lured, held. */
  let appearedAt: number | null = null;
  let huntAt: number | null = null;
  let hunting = false;
  let lured = false;
  let held = false;
  /** A phase's first bell tick heard (Ginko's tell line), per phase. */
  const tellPhases = new Set<string>();
  let lastCaught = -Infinity;
  let lastStalk = -Infinity;
  let stalkN = 0;
  let boss: string | null = null;
  /** P4-035: the sign came down on him at this time (the lure ends once the sign has settled and Haru stands still). */
  let trappedAt: number | null = null;
  let stillFrom: Vec3Tuple | null = null;
  let stillAt = 0;
  /** The rat's movement mode (ground, climb, balance ...) from `player:mode`. */
  let mode = 'ground';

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
  const music = (track: string | null): void => {
    if (boss === track) return;
    boss = track;
    host.bus.emit('music:boss', { track });
  };

  if (!host.fresh && host.kept?.(KEEP.ran)) event(EV.retry);
  host.keep?.(KEEP.ran);

  const teardown = (): void => {
    appearedAt = null;
    huntAt = null;
    hunting = false;
    lured = false;
    held = false;
    host.setMarker(null);
  };

  /** The white cat at an anchor, held still; his hunt `after` s later (null: on his line). */
  const appear = (anchor: string, yaw: number, after: number | null): boolean => {
    if (!host.shiro?.({ op: 'appear', anchor, yaw })) return false;
    appearedAt = host.elapsed();
    huntAt = after === null ? null : appearedAt + after;
    hunting = false;
    lured = false;
    held = false;
    host.keep?.(KEEP.met);
    return true;
  };

  const startHunt = (): void => {
    if (hunting || appearedAt === null) return;
    hunting = true;
    host.shiro?.({ op: 'hunt', state: 'stalk' });
  };

  /** Phase 3's lure: he comes back onto roof D under the board and runs for the sign bay under Haru. */
  const startLure = (): void => {
    if (lured) return;
    if (!appear(BOARD_APPEAR, BOARD_YAW, null)) return;
    hunting = true;
    host.shiro?.({ op: 'hunt', state: 'stalk' });
    lured = host.shiro?.({ op: 'lure', anchor: BAY, yaw: BAY_YAW }) ?? false;
  };

  /** He is held crouched where he stands, the hunt over (phase 2 lost Haru; the sign came down on him). */
  const hold = (): void => {
    if (held) return;
    held = host.shiro?.({ op: 'hold' }) ?? false;
    hunting = false;
  };

  /** The rooftops at a load: the cat as the run stands (a restart in a phase brings him back as that phase has him). */
  const setup = (): void => {
    teardown();
    ready = ROOFTOPS_ID;
    if (done(M30.lure)) return;
    if (done(M30.maze)) {
      // Phase 3: he lost Haru in the maze; he comes back for the lure once Haru is on the sign.
      if (cur === M30.lure) startLure();
      return;
    }
    if (done(M30.tanks)) {
      // A restart in phase 2: he is back by the north west tank and stalks Haru again (break his sight once more).
      if (appear('m30_amb_nw', 0, HUNT_RESTART + 0.5)) music(BOSS_TRACK);
      return;
    }
    if (done(M30.cross)) {
      // A restart in phase 1: he is there again and hunts after a moment.
      if (appear(APPEAR, APPEAR_YAW, HUNT_RESTART)) music(BOSS_TRACK);
    }
  };

  /** Phase 1 survived (a pounce missed him, or he got into the maze): Karasu stoops at the cat's face; phase 2. */
  const endTanks = (how: string): void => {
    if (cur !== M30.tanks) return;
    host.complete(M30.tanks);
    host.shiro?.({ op: 'swoop', seconds: SWOOP_BLIND, crow: KARASU_HELP });
    queue.clear();
    once(EV.crowHelp, { how }, queueBeat(M30.maze));
  };

  const enter = (id: string): void => {
    const beat = queueBeat(id);
    queue.dropBefore(beat);
    switch (id) {
      case M30.karasu:
        // The talk objective plays Karasu's warning (the opening and beat 1 composed): nothing fired here.
        break;
      case M30.cross:
        // "Fly well, Haru": over the cable bridge east. Ginko's bonus (no pellets) on the way.
        if (!said.has(EV.optionalGoal)) once(EV.optionalGoal);
        break;
      case M30.tanks:
        // Phase 1 (beat 2): the white cat north of the maze, held while Ginko and he speak (a restart's load puts him there
        // itself, `setup`); the boss music.
        if (ready === ROOFTOPS_ID && appearedAt === null && appear(APPEAR, APPEAR_YAW, null)) once(EV.appears);
        fire(`beat:${BEAT_OF[id] ?? 2}`, beat);
        music(BOSS_TRACK);
        break;
      case M30.maze:
        // Phase 2 (beat 3): the laundry maze. Ginko's "Break line of sight" after Karasu's swoop lines.
        fire(`beat:${BEAT_OF[id] ?? 3}`, beat);
        music(BOSS_TRACK);
        break;
      case M30.sign:
        // Phase 3 (beat 4): the catwalk, the wire, the sign.
        fire(`beat:${BEAT_OF[id] ?? 4}`, beat);
        music(BOSS_TRACK);
        break;
      case M30.lure:
        // Haru on the sign's top: he comes back for him and runs onto the catwalk.
        if (ready === ROOFTOPS_ID) startLure();
        music(BOSS_TRACK);
        break;
      case M30.end:
        // P4-035: the finale cutscene (CH3_end) plays the end; the boss music ends with the trap.
        queue.clear();
        music(null);
        noPellet();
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

  /** The sign came down: on him in the bay (trapped: the end), or on nothing (the fail, back to phase 3's checkpoint). */
  const signDown = (): void => {
    if (cur !== M30.lure && cur !== M30.sign) return;
    const info = host.shiroInfo?.() ?? null;
    const box = info ? catBox(info.pos, info.yaw) : null;
    const trapped = !!box && trappedUnder(box);
    if (trapped && info) {
      hold();
      music(null);
      host.emit(EV.trapped, { pos: info.pos, yaw: info.yaw });
      // P4-035: the lure ends (and CH3_end starts) once the sign has settled on its chain and Haru stands still (`stepTrap`).
      trappedAt = host.elapsed();
      stillFrom = null;
      return;
    }
    host.emit(EV.early, { shiro: info ? info.pos : null, state: info?.state ?? null });
    host.bus.emit('mission:event', { type: EV.early, data: { source: 'm30', shiro: info ? info.pos : null } });
  };

  const offs = [
    host.bus.on('mission:event', (e) => {
      if (e.type === 'objective_start') {
        syncObjective();
        queue.step();
        return;
      }
      // A run's start clears the music's boss state (`AudioBus`): a checkpoint start's first step may have set it already.
      if (e.type === 'start' && boss !== null) host.bus.emit('music:boss', { track: boss });
      const data = (e.data ?? {}) as { source?: string; by?: string };
      if (data.source === 'mission' || data.source === 'm30') return;
      // The region's: the stay parted and the sign is down.
      if (e.type === 'sign_tilt') return signDown();
      // The cat's chase or pounce reported (the hunter's `detected`): Ginko's "He has you. Break away".
      if (e.type === 'detected' && data.by === 'shiro' && host.elapsed() - lastCaught >= CAUGHT_GAP) {
        lastCaught = host.elapsed();
        fire('event:detected', beatNow());
      }
    }),
    host.bus.on('region:loaded', () => {
      regionDirty = true;
      mode = 'ground';
    }),
    host.bus.on('dialogue:line', (e) => {
      // His "Little rat. You came back.": he moves once it is said.
      if (e.line === HUNT_CUE_LINE && appearedAt !== null && !hunting) huntAt = host.elapsed() + Math.min(HUNT_AFTER_LINE, e.seconds ?? HUNT_AFTER_LINE);
    }),
    // P4-035: CH3_end's shots raise the M30.json events of the lines they say (the pin, Haru alone).
    host.bus.on('cutscene:shot', (e) => {
      if (e.id !== FINALE_CUTSCENE) return;
      const ev = CUTSCENE_EVENTS[e.shot];
      if (ev) host.emit(ev);
    }),
    host.bus.on('ai:shiro', (e) => {
      if (e.id !== 'shiro') return;
      const now = host.elapsed();
      const d = (e.data ?? {}) as { hit?: boolean; spot?: string };
      if (e.type === 'tick' && cur && !tellPhases.has(cur) && (HUNTED as readonly string[]).includes(cur)) {
        tellPhases.add(cur);
        event(EV.tell);
      } else if (e.type === 'state') {
        if (e.from === 'ambush' && e.to === 'pounce') event(EV.ambush);
        if (e.to === 'pounce') once(EV.pounceTell);
        if (e.to === 'stalk' && hunting && now - lastStalk >= STALK_GAP) {
          lastStalk = now;
          event(STALK_BARKS[stalkN % STALK_BARKS.length] as string);
          stalkN++;
        }
      } else if (e.type === 'land' && d.hit === false) {
        host.emit(EV.survived);
        endTanks('missed');
      } else if (e.type === 'lose' && cur === M30.maze) {
        host.complete(M30.maze);
        once(EV.lost, undefined, queueBeat(M30.sign));
        hold();
      } else if (e.type === 'arrived' && lured && d.spot === BAY) {
        once(EV.inBay);
      }
    }),
    host.bus.on('ai:crow', (e) => {
      if (e.phase === 'swoop' || e.phase === 'dive') event(EV.crowSwoop, { by: e.id });
    }),
    host.bus.on('throw:event', (e) => {
      if (e.phase !== 'toss') return;
      progressAt = host.elapsed();
      if (!pelletUsed) {
        pelletUsed = true;
        host.keep?.(KEEP.pellet);
      }
    }),
    host.bus.on('player:mode', (e) => {
      mode = e.to;
    }),
  ];

  /** Where the rat last moved from: half a metre away from it is progress (the nudge is for a rat standing about). */
  let movedFrom: Vec3Tuple | null = null;
  const stepRoofs = (feet: Vec3Tuple): void => {
    const now = host.elapsed();
    if (!movedFrom || flat(feet, movedFrom) > MOVED || Math.abs(feet[1] - movedFrom[1]) > MOVED) {
      movedFrom = [...feet];
      progressAt = now;
    }
    // The crossing: on the cable bridge, Ginko's "Sneak it" and Karasu's cheer from his dish.
    if (cur === M30.cross && mode === 'balance' && onCableBridge(feet)) {
      once(EV.cable);
      once(EV.cheer);
    }
    // The hunt starts on his line, else on the clock (a dropped line must not leave him standing there).
    if (appearedAt !== null && !hunting && !held && !lured) {
      if ((huntAt !== null && now >= huntAt) || now - appearedAt >= HUNT_AFTER) startHunt();
    }
    // Phase 1: into the maze while he hunts is getting past the tanks too.
    if (cur === M30.tanks && hunting && inMaze(feet)) endTanks('maze');
    // Phase 3: Ginko's wire hint at the feed cable.
    if (cur === M30.sign && atFeedCable(feet)) once(EV.signCable);
    // The lure: his feet onto the catwalk's deck.
    if (cur === M30.lure && lured && !said.has(EV.onCatwalk)) {
      const info = host.shiroInfo?.() ?? null;
      if (info && onCatwalk(info.pos)) once(EV.onCatwalk);
    }
    // Markers: the stay's clamp once he waits under the sign; nothing in the maze (break his sight, no goal) and nothing while
    // Haru waits on the sign for him (P4-057: the bay's marker sat right under Haru there).
    if (cur === M30.lure) host.setMarker(said.has(EV.inBay) ? [STAY_GNAW[0], STAY_GNAW[1], STAY_GNAW[2]] : null);
    else host.setMarker(null);
    // P4-057: the hint follows Haru up (the def's is for the roof under the catwalk's leg), and the lure says when to gnaw.
    if (cur === M30.sign) host.setHint?.(atFeedCable(feet) ? SIGN_HINTS.cable : onCatwalk(feet) ? SIGN_HINTS.catwalk : null);
    else if (cur === M30.lure) host.setHint?.(said.has(EV.inBay) ? SIGN_HINTS.gnaw : SIGN_HINTS.wait);
  };

  /**
   * The optional (no pellet thrown all run), once. P4-035: raised before the lure completes, since a run whose only node left
   * is the finale cutscene is saved (and its results built) at once.
   */
  let noPelletSent = false;
  const noPellet = (): void => {
    if (pelletUsed || noPelletSent) return;
    noPelletSent = true;
    host.bus.emit('mission:event', { type: NO_PELLET.id, data: { source: 'm30' } });
    host.emit(EV.optionalDone);
  };

  /** P4-035: the trap's settle (see `TRAP_SETTLE`): then the lure is done and the finale starts. */
  const stepTrap = (feet: Vec3Tuple | null): void => {
    if (trappedAt === null) return;
    if (cur !== M30.lure) {
      trappedAt = null;
      return;
    }
    const now = host.elapsed();
    if (feet && (!stillFrom || Math.hypot(feet[0] - stillFrom[0], feet[1] - stillFrom[1], feet[2] - stillFrom[2]) > 0.01)) {
      stillFrom = [...feet];
      stillAt = now;
    }
    const since = now - trappedAt;
    if ((since >= TRAP_SETTLE && stillFrom !== null && now - stillAt >= TRAP_STILL) || since >= TRAP_MAX) {
      trappedAt = null;
      noPellet();
      host.complete(M30.lure);
    }
  };

  return {
    step(_dt: number): void {
      const now = host.elapsed();
      syncObjective();
      eta.update(host.goalGap?.() ?? null, now);
      const region = host.region();
      const feet = host.feet();
      if (feet && (regionDirty || (region === ROOFTOPS_ID) !== (ready === ROOFTOPS_ID))) {
        regionDirty = false;
        if (region === ROOFTOPS_ID) setup();
        else {
          teardown();
          ready = region ?? null;
        }
      }
      if (feet && ready === ROOFTOPS_ID) stepRoofs(feet);
      stepTrap(feet);
      queue.step();
      if (cur && (PLAY as readonly string[]).includes(cur) && !queue.busy && now - progressAt > IDLE_NUDGE && !idleFired.has('nudge')) {
        idleFired.add('nudge');
        fire(`idle:${IDLE_NUDGE}`, beatNow());
      }
    },
    dispose(): void {
      offGiven();
      for (const off of offs) off();
      setCutsceneEdit(FINALE_CUTSCENE, null);
      queue.clear();
      teardown();
      if (boss !== null) host.bus.emit('music:boss', { track: null });
    },
  };
}
