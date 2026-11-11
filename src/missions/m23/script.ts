import m23Dialogue from '../../data/dialogue/M23.json';
import type { Vec3Tuple } from '../../core/events';
import type { DialogueDef } from '../../narrative/dialogue';
import { defsFromFile, registerDialogue, triggersOf } from '../../narrative/dialogueData';
import { beatClear, DialogueQueue, GivenInstructions, instructionAllowed, instructionDialogues, leadInFits, leadsNow, lineAllowed, type FilterLine } from '../../narrative/queue';
import type { Interactable } from '../../systems/interact';
import { createCapsuleKit, type CapsuleKit } from '../m04/capsule';
import { GoalEta } from '../runtime/eta';
import type { MissionScript, MissionScriptHost } from '../runtime/def';
import {
  BEAT_OF,
  CABLE_TOP,
  CAPSULE_AT,
  CAPSULE_RADIUS,
  CAPSULE_TAKE,
  CAPSULE_YAW,
  EV,
  GRAVEL_LOUD,
  HUNT_AFTER,
  HUNT_CUE_LINE,
  HUNT_RESTART,
  IDLE_CAT,
  IDLE_NUDGE,
  KEEP,
  M23,
  APPEAR_X,
  MOVED,
  NO_PELLET,
  outOfReach,
  pastTunnel,
  PELLET_RANGE,
  PERCH,
  PERCH_YAW,
  PRIEST_ID,
  PRIEST_NEAR,
  queueBeat,
  SHRINE_ID,
} from './data';
import { outroFor } from '../outro';

/**
 * The end talk on the rooftops (the talk objective `m23_end` plays it): Haru's "He knew where I was going before I did",
 * Ginko's "Then we learn his habits", then Denki: with no pellet thrown all run his "Then I made a gift for nothing"
 * (`M23_optional_done`), else his "Was the pellet good?".
 */
export const FINALE_ID = 'M23_end_final';

export function composeFinale(file: unknown, noPellet: boolean): DialogueDef {
  const defs = new Map(defsFromFile(file).map((d) => [d.id, d]));
  const end = defs.get('M23_end')?.lines ?? [];
  const denki = noPellet ? (defs.get('M23_optional_done')?.lines ?? []) : end.filter((l) => l.speaker === 'denki');
  return { id: FINALE_ID, lines: [...end.filter((l) => l.speaker !== 'denki'), ...denki] };
}

const PLAY = [M23.gate, M23.tunnel, M23.capsule, M23.home, M23.escape, M23.eaves, M23.cable] as const;
const SHRINE_PLAY = [M23.gate, M23.tunnel, M23.capsule, M23.home] as const;
const HUNTED = [M23.escape, M23.eaves] as const;

/**
 * P2-116: the objectives during which each M23.json dialogue may start. The opening, Denki's pellet and the bonus on the way
 * up the steps and into the tunnel; the gravel all through the shrine before the cat; the priest in the forecourt; the table
 * at the capsule; the white cat's lines from the tunnel's mouth (he appears as the home objective ends); the hunt's lines in
 * the escape; the pellet and the cat's catch while hunted; the eaves on the eaves; the end talk on the end.
 */
export const M23_LINE_OBJECTIVES: Readonly<Record<string, readonly string[]>> = {
  M23_open: [M23.gate],
  M23_denki: [M23.gate, M23.tunnel],
  M23_gravel: [...SHRINE_PLAY],
  M23_gravel_hint: [M23.tunnel],
  M23_priest: [M23.gate, M23.tunnel, M23.home],
  M23_table: [M23.capsule],
  M23_got_capsule: [M23.capsule, M23.home],
  M23_shiro_appear: [M23.home, M23.escape],
  M23_hunt: [M23.escape],
  M23_predict: [M23.escape],
  M23_tunnel: [M23.escape],
  M23_pellet: [...HUNTED],
  M23_pellet_hit: [...HUNTED],
  M23_eaves: [M23.eaves, M23.cable],
  M23_end: [M23.end],
  M23_caught: [...HUNTED],
  M23_retry: [...PLAY],
  M23_idle: [...PLAY],
  M23_optional: [M23.gate, M23.tunnel],
  M23_optional_done: [M23.end],
  [FINALE_ID]: [M23.end],
};

/**
 * P2-116: M23's instruction line: Ginko's "Stay calm. Do not run in straight lines. He reads them." as the hunt starts (the
 * escape objective starts as the cat's lines end, so it is said within the beat pace). The rest are reactions or flavour; the
 * HUD's objective and hint carry the instruction.
 */
export const M23_INSTRUCTIONS: Readonly<Record<string, readonly string[]>> = {
  M23_170: [M23.escape],
};

/** Reaction lines that play even when their beat is about to end (they are about now). */
const REACTIONS = new Set(['M23_080', 'M23_100', 'M23_120', 'M23_125', 'M23_127', 'M23_130', 'M23_140', 'M23_150', 'M23_160', 'M23_180', 'M23_190', 'M23_200', 'M23_210', 'M23_220', 'M23_230', 'M23_240', 'M23_300', 'M23_310']);

/** Lines at most this often (s): the gravel, the cat's catch line, his pounce bark, the priest's bark. */
const GRAVEL_GAP = 40;
const CAUGHT_GAP = 15;
const POUNCE_GAP = 8;
const NOTICE_GAP = 12;
/** The hunter's states in which he is after Haru (the pellet line). */
const AFTER_HIM = new Set(['stalk', 'chase', 'pounce', 'recover', 'search']);
const flat = (a: readonly number[], b: readonly number[]): number => Math.hypot((a[0] ?? 0) - (b[0] ?? 0), (a[2] ?? 0) - (b[2] ?? 0));

/**
 * M23 director (P4-028). The Inari shrine at night in the fog: the priest sweeps the forecourt's south gravel (the mission's
 * own, his back to the sando); the capsule lies on the offering table beside the Dobu-kai drop's packet (taken, it is empty:
 * stowed, the mouth stays free for the pellets). Heading home the way he came, at the tunnel's mouth the white cat is on
 * the north fox statue (held still while he talks); then Shiro hunts with the mission's ambush spots (the rain chain's
 * basin and the west lantern pole): the marker on the eave, so he predicts the chain and waits there. Out of his reach (a
 * pole, a rope, the eave) or lost is the escape; then the eaves and the old cable to the rooftops, and the end talk.
 * Lines on the gravel, the priest, the capsule, the cat's moves (his pick, the tell, losing Haru), the pellet, the torii
 * gaps; Ginko's nudges and the barks when Haru stands about.
 */
export function createM23Script(host: MissionScriptHost): MissionScript {
  const fileDefs = defsFromFile(m23Dialogue);
  const triggers = triggersOf(m23Dialogue);
  const barkIds = new Set(((m23Dialogue as { barks?: Array<{ id: string }> }).barks ?? []).map((b) => b.id));
  const known = new Set([...fileDefs.map((d) => d.id), ...barkIds, FINALE_ID]);
  let pelletUsed = host.kept?.(KEEP.pellet) === true;
  registerDialogue(outroFor('M23', composeFinale(m23Dialogue, !pelletUsed)));
  const leads = leadsNow(instructionDialogues(fileDefs, M23_INSTRUCTIONS), () => host.current());
  const eta = new GoalEta();
  const instrOk = instructionAllowed(M23_INSTRUCTIONS, () => host.current());
  const given = new GivenInstructions(M23_INSTRUCTIONS);
  const offGiven = host.bus.on('dialogue:line', (e) => given.shown(e.line));
  const clear = beatClear(M23_INSTRUCTIONS, () => host.current(), () => eta.seconds(), undefined, () => eta.soon(), { given: (o) => given.has(o) });
  const leadIn = leadInFits(M23_INSTRUCTIONS, () => {
    const c = host.current();
    return c === M23.gate ? null : c;
  }, () => host.elapsed() - enteredAt);
  const lineOk = (line: FilterLine, index: number, lines: readonly FilterLine[]): boolean => (line.id !== undefined && REACTIONS.has(line.id)) || (instrOk(line) && clear(line, index, lines) && leadIn(line, index, lines));
  const queue = new DialogueQueue(host.dialogue, lineAllowed(M23_LINE_OBJECTIVES, () => host.current()), lineOk, { leads });

  let cur: string | null = null;
  let enteredAt = host.elapsed();
  let progressAt = enteredAt;
  const idleFired = new Set<string>();
  let regionDirty = true;
  let ready: string | null = null;
  const removers: Array<() => void> = [];
  const said = new Set<string>();
  const done = (id: string): boolean => host.done().includes(id);
  let kit: CapsuleKit | null = null;
  let capsuleOff: (() => void) | null = null;
  // The white cat: when he appeared (this load), when the hunt starts (null: on the cue line), whether it started.
  let appearedAt: number | null = null;
  let huntAt: number | null = null;
  let hunting = false;
  let lastGravel = -Infinity;
  let lastCaught = -Infinity;
  let lastPounce = -Infinity;
  let lastNotice = -Infinity;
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
  const event = (type: string, data?: Record<string, unknown>): void => {
    host.emit(type, data);
    fire(`event:${type}`, beatNow());
  };
  /** Once per run of this script. */
  const once = (type: string, data?: Record<string, unknown>): void => {
    if (said.has(type)) return;
    said.add(type);
    event(type, data);
  };

  if (!host.fresh && host.kept?.(KEEP.ran)) event(EV.retry);
  host.keep?.(KEEP.ran);

  const teardown = (): void => {
    for (const off of removers.splice(0)) off();
    capsuleOff = null;
    kit?.dispose();
    kit = null;
    ready = null;
    appearedAt = null;
    huntAt = null;
    hunting = false;
    host.setMarker(null);
  };

  /** The white cat on the north fox statue, held still (his lines), the hunt `after` s later or on the cue line. */
  const appear = (after: number | null): void => {
    if (appearedAt !== null) return;
    if (!host.shiro?.({ op: 'appear', anchor: PERCH, yaw: PERCH_YAW })) return;
    appearedAt = host.elapsed();
    huntAt = after === null ? null : appearedAt + after;
  };

  const startHunt = (): void => {
    if (hunting || appearedAt === null) return;
    hunting = true;
    host.shiro?.({ op: 'hunt', state: 'stalk' });
    // The home objective ends as he moves: the escape (and the chase checkpoint) starts here.
    if (cur === M23.home) host.complete(M23.home);
  };

  /** The shrine: the capsule on the offering table (until taken); after the cat met him, the cat and the hunt again. */
  const setupShrine = (): void => {
    teardown();
    ready = SHRINE_ID;
    if (!done(M23.capsule)) {
      kit = createCapsuleKit();
      const mesh = kit.spec([...CAPSULE_AT], CAPSULE_YAW).mesh;
      mesh.position.set(CAPSULE_AT[0], CAPSULE_AT[1] + 0.0075, CAPSULE_AT[2]);
      mesh.rotation.set(0, CAPSULE_YAW, 0);
      kit.setLying(true);
      const off = host.addObject(mesh);
      let gone = false;
      capsuleOff = () => {
        if (!gone) off();
        gone = true;
      };
      removers.push(capsuleOff);
      const take: Interactable = {
        id: CAPSULE_TAKE,
        kind: 'generic',
        pos: [...CAPSULE_AT],
        radius: CAPSULE_RADIUS,
        prompt: 'Take the capsule',
        needsFreeMouth: true,
        enabled: () => host.current() === M23.capsule,
        use: () => {
          if (host.current() !== M23.capsule) return;
          capsuleOff?.();
          host.complete(M23.capsule);
        },
      };
      removers.push(host.addInteractable(take));
    }
    // A checkpoint restart in the chase (home done): he is on the fox statue again and hunts after a moment.
    if (done(M23.home) && !done(M23.escape)) appear(HUNT_RESTART);
  };

  const enter = (id: string): void => {
    const beat = queueBeat(id);
    queue.dropBefore(beat);
    switch (id) {
      case M23.gate:
        // Ginko's opening, then Denki's pellet (beat 1) and the bonus; their beat is the tunnel's, so a rat quick up the
        // steps still hears Denki out. After a restart only Denki's lesson.
        if (host.fresh) fire('start', queueBeat(M23.tunnel));
        fire(`beat:${BEAT_OF[id] ?? 1}`, queueBeat(M23.tunnel));
        if (!said.has(EV.optionalGoal)) {
          said.add(EV.optionalGoal);
          host.emit(EV.optionalGoal);
          fire(`event:${EV.optionalGoal}`, queueBeat(M23.tunnel));
        }
        break;
      case M23.tunnel:
        // Into the torii tunnel: the gravel lesson (beat 2).
        fire(`beat:${BEAT_OF[id] ?? 2}`, beat);
        break;
      case M23.capsule:
        // The offering table ahead (beat 3).
        fire(`beat:${BEAT_OF[id] ?? 3}`, beat);
        break;
      case M23.escape:
        // The hunt (beat 4): Ginko's "Do not run in straight lines".
        fire(`beat:${BEAT_OF[id] ?? 4}`, beat);
        break;
      case M23.eaves:
        // Out of his reach: up to the eaves (beat 5).
        fire(`beat:${BEAT_OF[id] ?? 5}`, beat);
        break;
      case M23.end:
        // The outro (M23_outro) plays the composed end talk; no pellet thrown all run marks the optional (a raw event for the
        // def's onEvent: the runtime's own `mission` events never reach it).
        queue.yieldStage(); // P7-180: the outro step: nothing more from our queue (the line on screen finishes)
        if (!pelletUsed) {
          host.bus.emit('mission:event', { type: NO_PELLET.id, data: { source: 'm23' } });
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
      if (e.type === 'objective_complete') {
        const id = (e.data as { id?: string } | undefined)?.id;
        // The capsule off the table: it rattles, it is empty (beat 3's turn).
        if (id === M23.capsule) once(EV.capsule);
        return;
      }
      const data = (e.data ?? {}) as { source?: string; by?: string };
      if (data.source === 'mission') return;
      // The cat's chase or pounce reported (the hunter's `detected`): Ginko's "Break his line of sight".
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
      // Haru's "Ginko! There is a cat!": the cat has said his piece and moves.
      if (e.line === HUNT_CUE_LINE && appearedAt !== null && !hunting) startHunt();
    }),
    host.bus.on('noise:emit', (e) => {
      if ((e.source ?? 'player') !== 'player' || e.surface !== 'gravel' || e.radius < GRAVEL_LOUD) return;
      if (cur === null || !(SHRINE_PLAY as readonly string[]).includes(cur)) return;
      const now = host.elapsed();
      if (now - lastGravel < GRAVEL_GAP) return;
      lastGravel = now;
      event(EV.gravelLoud, { radius: +e.radius.toFixed(2) });
    }),
    host.bus.on('ai:state', (e) => {
      // The priest heard something: his "Hm? Nan no oto da?".
      if (e.id !== PRIEST_ID || (e.to !== 'suspicious' && e.to !== 'investigate')) return;
      const now = host.elapsed();
      if (now - lastNotice < NOTICE_GAP) return;
      lastNotice = now;
      event(EV.priestNotice, { to: e.to });
    }),
    host.bus.on('ai:shiro', (e) => {
      if (e.id !== 'shiro') return;
      const now = host.elapsed();
      if (e.type === 'ambush' && cur === M23.escape) once(EV.predicts, { spot: (e.data as { spot?: string } | undefined)?.spot ?? null });
      else if (e.type === 'tell' && now - lastPounce >= POUNCE_GAP) {
        lastPounce = now;
        event(EV.pounce);
      } else if (e.type === 'lose') once(EV.lostYou, { route: (e.data as { route?: string } | undefined)?.route ?? null });
    }),
    host.bus.on('ai:sneeze', (e) => {
      // The pellet got him: "Eat pepper!" right after the line on screen (older lines waiting are dropped), with the eaves'
      // beat (a blind cat is the moment to get out of reach: the escape often ends before the lines are said).
      if (e.id !== 'shiro' || said.has(EV.pelletHit)) return;
      said.add(EV.pelletHit);
      host.emit(EV.pelletHit, { seconds: e.seconds });
      queue.clear();
      fire(`event:${EV.pelletHit}`, queueBeat(M23.eaves));
    }),
    host.bus.on('throw:event', (e) => {
      if (e.phase !== 'toss') return;
      progressAt = host.elapsed();
      if (!pelletUsed) {
        pelletUsed = true;
        host.keep?.(KEEP.pellet);
        registerDialogue(outroFor('M23', composeFinale(m23Dialogue, false)));
      }
    }),
    host.bus.on('player:mode', (e) => {
      mode = e.to;
      // Hunted, into a gap between the torii posts: a cat cannot follow ("Torii tunnel. Tight for a cat.").
      if (e.to === 'squeeze' && hunting && (cur === M23.escape || cur === M23.eaves)) once(EV.tunnel);
    }),
  ];

  /** Where the rat last moved from: half a metre away from it is progress (the nudges are for a rat standing about). */
  let movedFrom: Vec3Tuple | null = null;
  const stepShrine = (feet: Vec3Tuple): void => {
    const now = host.elapsed();
    if (!movedFrom || flat(feet, movedFrom) > MOVED || Math.abs(feet[1] - movedFrom[1]) > MOVED) {
      movedFrom = [...feet];
      progressAt = now;
    }
    // Through the tunnel: past its east end (the floor, the crossbeams or the ema rail).
    if (cur === M23.tunnel && pastTunnel(feet)) host.complete(M23.tunnel);
    // The priest close by (the forecourt): Haru's "The priest. Freeze behind the stone fox."
    if (!said.has(EV.priestNear) && (cur === M23.gate || cur === M23.tunnel)) {
      const p = host.guards().find((g) => g.id === PRIEST_ID);
      if (p && flat(p.pos, feet) < PRIEST_NEAR) once(EV.priestNear);
    }
    // Heading home west through the tunnel: the white cat is on the north fox statue, seen through the mouth.
    if (cur === M23.home && appearedAt === null && feet[0] < APPEAR_X && feet[1] < 0.3) {
      appear(null);
      if (appearedAt !== null && !said.has(EV.appears)) {
        // His lines run into the escape (the hunt starts on Haru's last one): queued with the escape's beat, so its start
        // does not drop them.
        said.add(EV.appears);
        host.emit(EV.appears);
        fire(`event:${EV.appears}`, queueBeat(M23.escape));
      }
    }
    // The hunt starts on the cue line, else on the clock (a dropped line must not leave him sitting there).
    if (appearedAt !== null && !hunting) {
      if ((huntAt !== null && now >= huntAt) || now - appearedAt >= HUNT_AFTER) startHunt();
    }
    // Out of his reach (a pole, a rope, the eave): the escape is done. Losing him is not (his `lose` waits until he sees or
    // hears Haru again, wherever he stands: the chain's basin stays watched).
    if (cur === M23.escape && hunting) {
      const info = host.shiroInfo?.() ?? null;
      if (outOfReach(mode, feet)) {
        host.complete(M23.escape);
        host.emit(EV.escaped, { mode });
      } else if (!pelletUsed && info && (AFTER_HIM.has(info.state) || (info.state === 'ambush' && info.atSpot)) && info.ratDist !== null && info.ratDist < PELLET_RANGE) once(EV.pelletReady);
    }
    // The old cable's top is the way to the rooftops (the cable objective's spot is over there).
    if (cur === M23.cable) {
      const top = host.anchor(CABLE_TOP);
      host.setMarker(top);
    } else if (cur === M23.capsule && !done(M23.capsule)) host.setMarker([CAPSULE_AT[0], CAPSULE_AT[1] + 0.03, CAPSULE_AT[2]]);
    else host.setMarker(null);
  };

  return {
    step(_dt: number): void {
      const now = host.elapsed();
      syncObjective();
      eta.update(host.goalGap?.() ?? null, now);
      const region = host.region();
      const feet = host.feet();
      if (feet && (regionDirty || (region === SHRINE_ID) !== (ready === SHRINE_ID))) {
        regionDirty = false;
        if (region === SHRINE_ID) setupShrine();
        else {
          teardown();
          ready = region ?? null;
        }
      }
      if (feet && ready === SHRINE_ID) stepShrine(feet);
      queue.step();
      if (cur && (PLAY as readonly string[]).includes(cur) && !queue.busy) {
        if (now - progressAt > IDLE_NUDGE && !idleFired.has('nudge')) {
          idleFired.add('nudge');
          fire(`idle:${IDLE_NUDGE}`, beatNow());
        } else if (hunting && now - progressAt > IDLE_CAT && !idleFired.has('cat')) {
          idleFired.add('cat');
          fire(`idle:${IDLE_CAT}`, beatNow());
        }
      }
    },
    dispose(): void {
      offGiven();
      for (const off of offs) off();
      queue.clear();
      teardown();
    },
  };
}
