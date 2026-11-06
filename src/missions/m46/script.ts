import m46Dialogue from '../../data/dialogue/M46.json';
import type { Vec3Tuple } from '../../core/events';
import type { CutsceneDef } from '../../narrative/cutscene';
import { setCutsceneEdit } from '../../narrative/cutsceneData';
import { defsFromFile, triggersOf } from '../../narrative/dialogueData';
import { DialogueQueue, lineAllowed } from '../../narrative/queue';
import { RELEASE_BEAT } from '../../systems/gnawSets';
import { shelterAt } from '../../systems/gusts';
import { DOCK_GUSTS } from '../../world/regions/harbor/docksLayout';
import type { MissionScript, MissionScriptHost } from '../runtime/def';
import {
  BEAT_OF,
  BLOWN_KEY,
  BOLLARD_NEAR,
  CAGES,
  CALL_10,
  CALL_30,
  CLEAN_LINE,
  COOLDOWN,
  CUTSCENE,
  DEBRIS_CALL,
  DEBRIS_CALLS,
  DOBU_A,
  DOBU_B,
  DOCK_LEAVE,
  DOCK_MAN,
  DOCK_STAFF,
  EAST_CAGE,
  EAST_RUN,
  EV,
  FLOOR_STAFF,
  GANGWAY_MAN,
  HARBOR_ID,
  IDLE_AFTER,
  LEAVING_SECONDS,
  M46,
  MISSED_LINE,
  NEVER_BLOWN,
  ON_BOLLARD_Y,
  onDeck,
  onQuay,
  PAST_LEE_X,
  RAN_KEY,
  ROPE_BOLLARDS,
  RUN_SPEED,
  STAFF_SPEAKS,
  STAND_ON_QUAY,
  TETSU_CAGE,
  TETSU_LOOK,
  TETSU_RAT,
  TETSU_RUN,
  WEST_CAGE,
  WEST_RUN,
  type DeckCage,
} from './data';
import { buildBeam, buildDeckCages, cageColliders, type DeckProps } from './props';

/** Every step Haru plays, the steps on the docks. */
const PLAY = [M46.door, M46.shelter, M46.brace, M46.rope, M46.deck, M46.tetsu, M46.others, M46.dock] as const;
const WINDY: readonly string[] = [M46.shelter, M46.brace, M46.rope, M46.deck];
/** After Tetsu's cage: the clock runs. */
const CLOCKED = [M46.others, M46.dock] as const;

/** P2-116: the objectives during which each M46.json dialogue may start. */
export const M46_LINE_OBJECTIVES: Readonly<Record<string, readonly string[]>> = {
  M46_open: [M46.door],
  M46_gust: WINDY,
  M46_shelter: [M46.shelter, M46.brace],
  M46_debris: WINDY,
  M46_hit: WINDY,
  M46_blown: PLAY,
  M46_rope: [M46.rope, M46.deck],
  M46_climb: [M46.deck],
  M46_deck: [M46.tetsu],
  M46_cage: [M46.tetsu],
  M46_gnaw: [M46.tetsu, M46.others],
  M46_freed: [M46.tetsu, M46.others, M46.dock],
  M46_others: CLOCKED,
  M46_allfree: CLOCKED,
  M46_t30: CLOCKED,
  M46_t10: CLOCKED,
  M46_leave: CLOCKED,
  M46_missed: CLOCKED,
  M46_cut: [M46.cut],
  M46_caught: PLAY,
  M46_retry: PLAY,
  M46_idle: PLAY,
  M46_opt: [M46.door, M46.shelter],
};

/** P6-051: what "They saw you" and Tetsu's release may cut mid line: the running talk on the way, never Tetsu's own. */
export const M46_STALE = ['M46_open', 'M46_gust', 'M46_shelter', 'M46_debris', 'M46_rope', 'M46_climb', 'M46_deck', 'M46_cage', 'M46_gnaw', 'M46_idle', 'M46_retry', 'M46_opt'] as const;

/** Instruction lines (P2-129): none. Each step's HUD text and hint carry what to do. */
export const M46_INSTRUCTIONS: Readonly<Record<string, readonly string[]>> = {};

const flat = (a: readonly number[], b: readonly number[]): number => Math.hypot((a[0] ?? 0) - (b[0] ?? 0), (a[2] ?? 0) - (b[2] ?? 0));
const ZONE = DOCK_GUSTS[1];
const BARKS = (m46Dialogue as unknown as { barks: Array<{ id: string; speaker: string }> }).barks ?? [];
/** Each bark of the file and who says it. */
const BARK_SPEAKER: Readonly<Record<string, string>> = Object.fromEntries(BARKS.map((b) => [b.id, b.speaker]));

/** The scene for this run: never blown off, Ginko says so after her "Good work" (a per run edit, M41's way). */
export function tetsuForRun(def: CutsceneDef, clean: boolean): CutsceneDef {
  if (!clean) return def;
  return { ...def, shots: def.shots.map((s, i) => (i === 0 ? { ...s, lines: [...(s.lines ?? []), CLEAN_LINE] } : s)) };
}

/**
 * M46 director (P6-026). The boat lies moored, her gangway hauled off the quay (`boat:order hold`), so the ropes are the way aboard.
 * The wind's two lessons come first: a gust seen out in a lee, then a gust held on a sneak in the open. On deck three cages open by
 * rescue chews. Tetsu's starts the 75 s clock and the gangway lifts, his two men leave the quay; the two Dobu-kai take their own run to the
 * stern gate, the leap and the quay once chewed free, Tetsu when both are out. At 0 the boat casts off; 6 s on it is a knock out to the
 * cage. On the quay with the lines said the cutscene starts with no step between, and she sails.
 */
export function createM46Script(host: MissionScriptHost): MissionScript {
  setCutsceneEdit(CUTSCENE, null);
  const triggers = triggersOf(m46Dialogue);
  const known = new Set(defsFromFile(m46Dialogue).map((d) => d.id));
  const queue = new DialogueQueue(host.dialogue, lineAllowed(M46_LINE_OBJECTIVES, () => host.current()));

  let cur: string | null = null;
  let enteredAt = host.elapsed();
  let staged = false;
  const once = new Set<string>();
  const last: Record<string, number> = {};
  const removers: Array<() => void> = [];
  let deck: DeckProps | null = null;
  let beam: ReturnType<typeof buildBeam> | null = null;
  let removeMen: (() => void) | null = null;
  let removeLine: (() => void) | null = null;
  /** The wind now: the rows' zone (one gust, one schedule). */
  let phase: string = 'quiet';
  /** Seconds of this gust held on a sneak in the open, and whether a blow caught him in a lee. */
  let heldFor = 0;
  let inLee = false;
  /** The boat cast off (mission clock). */
  let leftAt: number | null = null;
  /** When each freed rat's beat ends (mission clock), the ids already on their way. */
  const beats = new Map<string, number>();
  const ran = new Set<string>();
  const freed = new Set<string>();
  let landedAt: number | null = null;
  let debrisCalls = 0;
  let stillFrom: { at: Vec3Tuple | null; t: number } = { at: null, t: host.elapsed() };

  const beatNow = (): number => BEAT_OF[cur ?? ''] ?? 0;
  const done = (id: string): boolean => host.done().includes(id);
  const barkNear = (speaker: string): boolean => {
    const feet = host.feet();
    return !!feet && host.guards().some((g) => g.archetype === speaker && flat(g.pos, feet) < STAFF_SPEAKS);
  };
  const fire = (trigger: string, beat = beatNow()): void => {
    for (const id of triggers[trigger] ?? []) {
      if (!known.has(id)) continue;
      const speaker = BARK_SPEAKER[id];
      if (speaker) {
        if (barkNear(speaker)) queue.bark(id);
      } else queue.say(id, beat);
    }
  };
  /** Raises an `event:` trigger of the file (a raw mission event too, for the verify log) and says its lines. */
  const event = (type: string, data?: Record<string, unknown>, beat = beatNow()): void => {
    host.emit(type, data);
    fire(`event:${type}`, beat);
  };
  const eventOnce = (type: string, data?: Record<string, unknown>, beat = beatNow()): boolean => {
    if (once.has(type)) return false;
    once.add(type);
    event(type, data, beat);
    return true;
  };
  const quiet = (): boolean => !queue.busy && !host.dialogue.active;
  const cooled = (key: string, gap: number): boolean => {
    const now = host.elapsed();
    if (now - (last[key] ?? -Infinity) < gap) return false;
    last[key] = now;
    return true;
  };
  const order = (op: 'hold' | 'gangway' | 'depart' | 'sail'): void => void host.bus.emit('boat:order', { op });

  /** The rats on the boat: each in its cage, or (a restart past it) out where its beat ended; a rat that ran is on the quay. */
  const spawnRats = (): void => {
    if (!host.spawnPrisoners) return;
    removeLine?.();
    const spots = CAGES.map((c, i) => {
      const rat = c.rat === TETSU_RAT ? { rat: { ...TETSU_LOOK } } : { look: 3 + i };
      return { id: c.rat, nest: [...c.nest] as Vec3Tuple, yaw: c.ratYaw, caged: true, ...rat };
    });
    removeLine = host.spawnPrisoners({ pups: spots, noChip: true });
  };

  /** The men on the dock go in out of the wind as the gangway comes up: their backs to the stern, the quay clear for the jump. */
  const menLeave = (): void => {
    for (const [i, id] of [DOCK_MAN, GANGWAY_MAN].entries()) {
      const p = DOCK_LEAVE[i];
      if (p) host.routeGuard?.(id, [{ pos: [...p], wait: 1e5, look: false, yaw: -Math.PI / 2 }]);
    }
  };

  const chewDone = (c: DeckCage): void => {
    deck?.cages[c.id]?.string.snap();
    deck?.cages[c.id]?.open();
    host.bus.emit('sfx:play', { id: 'sfx_lock_string_gnaw_snap', pos: [...c.bite] });
    freed.add(c.rat);
    beats.set(c.rat, host.elapsed() + RELEASE_BEAT.seconds);
    if (c === TETSU_CAGE) {
      // His lines start on the moment; what was still queued is over. The next step's beat: they outlive this one.
      queue.clear();
      host.dialogue.stop?.();
      event(EV.tetsuFreed, undefined, BEAT_OF[M46.others]);
      order('gangway');
      menLeave();
      host.complete(M46.tetsu);
      return;
    }
    const left = CAGES.filter((k) => !freed.has(k.rat)).length;
    // The marker moves on to the cage still shut.
    const next = CAGES.find((k) => !freed.has(k.rat));
    if (next) host.setMarker([...next.stand]);
    if (left === 1) eventOnce(EV.othersFreed);
    if (left === 0) eventOnce(EV.allCagesOpen);
  };

  const setup = (): void => {
    if (staged) return;
    staged = true;
    order('hold');
    host.stageRegion?.({ boat: { tetsuCage: false } });
    host.spawnActors(FLOOR_STAFF);
    removeMen = host.spawnActors(DOCK_STAFF);
    const d = buildDeckCages();
    deck = d;
    const b = buildBeam();
    beam = b;
    host.stageRegion?.({ boat: { attach: d.object } });
    host.stageRegion?.({ boat: { attach: b.object } });
    const offCol = host.addColliders?.(cageColliders(), 'm46_cages');
    removers.push(() => {
      offCol?.();
      d.dispose();
      b.dispose();
    });
    spawnRats();
    for (const c of CAGES) {
      const off = host.addGnawable?.({
        id: `m46_string_${c.id}`,
        kind: 'string',
        prompt: c.prompt,
        pos: c.bite,
        time: c.time,
        reach: 0.26,
        rescue: { who: c.rat },
        onStage: (s) => deck?.cages[c.id]?.string.setStage(s),
        onDone: () => chewDone(c),
        // Tetsu's first: the others open with him out (the clock is running).
        enabled: () => (c === TETSU_CAGE ? cur === M46.tetsu : cur === M46.others) && !freed.has(c.rat),
      });
      if (off) removers.push(off);
    }
  };

  const enter = (id: string): void => {
    const beat = BEAT_OF[id] ?? 0;
    queue.dropBefore(beat);
    // The first step of this script: a restart after a catch says Ginko's retry line.
    if (!once.has('started')) {
      once.add('started');
      if (host.kept?.(RAN_KEY) && !host.fresh) event(EV.retry);
      host.keep?.(RAN_KEY);
    }
    switch (id) {
      case M46.door:
        if (host.fresh) fire('start', beat);
        eventOnce(EV.optionalGoal);
        break;
      case M46.rope:
        fire('beat:1', beat);
        break;
      case M46.tetsu:
        // Up the rope this run: a restart at the cage has no arrival.
        if (once.has('climbed')) eventOnce(EV.boatDeck, undefined, beat);
        fire('beat:2', beat);
        break;
      case M46.dock:
        host.setMarker(null);
        break;
      case M46.cut:
        queue.clear();
        host.dialogue.stop?.();
        // The cast's Tetsu takes over from the line's: the two Dobu-kai are away down the quay.
        removeLine?.();
        removeLine = null;
        removeMen?.();
        removeMen = null;
        order('sail');
        host.emit(EV.cutsceneTetsuGoes);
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

  /** The wind's phases on the rows' zone. A gust that ends with the rat in a lee ends the shelter step; one held on a sneak ends the sneak's. */
  const onPhase = (to: string): void => {
    phase = to;
    if (to === 'warning') {
      if (!once.has('gust_warned') && cur !== M46.door) {
        once.add('gust_warned');
        fire('event:gust:phase');
      }
      if (cooled('bark', COOLDOWN.bark)) fire('event:gust:bark');
      return;
    }
    if (to === 'gust') {
      heldFor = 0;
      inLee = false;
      return;
    }
    if (cur === M46.shelter && inLee) host.complete(M46.shelter);
    else if (cur === M46.brace && heldFor >= 0.6) {
      event(EV.gustHeld, { held: +heldFor.toFixed(2) });
      host.complete(M46.brace);
    }
  };

  const offs = [
    host.bus.on('mission:event', (e) => {
      if (e.type === 'objective_start') {
        syncObjective();
        queue.step();
        return;
      }
      const data = (e.data ?? {}) as { source?: string };
      if (data.source === 'mission') return;
      if (e.type === 'detected') {
        if (!cooled('detected', COOLDOWN.detected) || cur === M46.cut) return;
        queue.clear();
        host.dialogue.stop?.();
        fire(`event:${EV.detected}`);
      }
    }),
    host.bus.on('gust:phase', (e) => {
      if (e.zone === ZONE?.id) onPhase(e.to);
    }),
    host.bus.on('player:blown_off', () => {
      host.keep?.(BLOWN_KEY);
      // About now: it cuts the running talk.
      queue.clear();
      host.dialogue.stop?.();
      fire('event:player:blown_off');
    }),
    host.bus.on('debris:event', (e) => {
      const feet = host.feet();
      if (!feet) return;
      if (e.what === 'telegraph' && flat(e.pos, feet) < DEBRIS_CALL && debrisCalls < DEBRIS_CALLS && cooled('debris', COOLDOWN.debris)) {
        debrisCalls++;
        event(EV.debrisNear, { kind: e.kind });
      }
      else if (e.what === 'hit') event(EV.debrisHit, { kind: e.kind });
    }),
    host.bus.on('gnaw:rescue', (e) => {
      if (e.phase === 'chew' && !once.has('gnawing')) {
        once.add('gnawing');
        fire('event:gnaw:rescue');
      }
    }),
    host.bus.on('boat:state', (e) => {
      if (e.phase === 'depart') fire('event:boat:state');
    }),
  ];

  /** Is the rat in a lee of the rows' zone now? */
  const sheltered = (feet: Vec3Tuple): boolean => !!ZONE && shelterAt(ZONE, feet) !== null;

  const stepWind = (feet: Vec3Tuple, dt: number): void => {
    if (phase !== 'gust') return;
    const lee = sheltered(feet);
    if (lee) {
      inLee = true;
      if (cur === M46.shelter || cur === M46.brace) eventOnce(EV.shelterReached);
    } else if (host.sneaking?.()) heldFor += dt;
  };

  const stepPlaces = (feet: Vec3Tuple): void => {
    if (cur === M46.door) return;
    // A rat ahead of the lessons: nothing holds him back, the rope or the deck ends them (every step still shows in order).
    if (cur === M46.shelter && feet[0] > PAST_LEE_X) host.complete(M46.shelter);
    else if ((cur === M46.brace || cur === M46.rope) && ROPE_BOLLARDS.some((b) => flat(feet, [b.x, 0, b.z]) <= BOLLARD_NEAR) && feet[1] >= ON_BOLLARD_Y) {
      if (cur === M46.brace) host.complete(M46.brace);
      else host.complete(M46.rope);
    } else if ((cur === M46.brace || cur === M46.rope) && feet[2] > 26.2 && feet[1] > 0.5) host.complete(cur);
    else if (cur === M46.deck) {
      if (!once.has(EV.ropeClimb) && feet[1] > 0.6) eventOnce(EV.ropeClimb);
      if (onDeck(feet)) {
        once.add('climbed');
        host.complete(M46.deck);
      }
    } else if (cur === M46.others) {
      if (freed.size === CAGES.length && (beats.get(EAST_CAGE.rat) ?? 0) - 0.4 <= host.elapsed() && (beats.get(WEST_CAGE.rat) ?? 0) - 0.4 <= host.elapsed()) host.complete(M46.others);
    } else if (cur === M46.dock) stepDock(feet);
  };

  /**
   * On the quay: the optional is decided here, the clock stops, and the step ends as he stands: a rat left standing at the lip in a gust goes
   * into the sea. The jump's lines open the cutscene (no step between).
   */
  const stepDock = (feet: Vec3Tuple): void => {
    if (!onQuay(feet)) return;
    if (landedAt === null) {
      landedAt = host.elapsed();
      if (!host.kept?.(BLOWN_KEY)) {
        host.bus.emit('mission:event', { type: NEVER_BLOWN, data: { source: 'm46' } });
        once.add(EV.optionalDone);
      }
      const clean = once.has(EV.optionalDone);
      setCutsceneEdit(CUTSCENE, (def) => tetsuForRun(def, clean));
      if (clean) host.emit(EV.optionalDone);
      host.complete(M46.clock);
      host.emit(EV.jumpToDock);
    }
    if (host.elapsed() - landedAt >= STAND_ON_QUAY) host.complete(M46.dock);
  };

  /** The freed rats go when their beat ends: the two Dobu-kai at once, Tetsu once both are out. */
  const stepRats = (): void => {
    const now = host.elapsed();
    for (const c of [WEST_CAGE, EAST_CAGE]) {
      if (ran.has(c.rat) || (beats.get(c.rat) ?? Infinity) > now) continue;
      if (c.rat === DOBU_A) host.runPrisoner?.(DOBU_A, WEST_RUN, RUN_SPEED, -Math.PI / 2);
      else if (c.rat === DOBU_B) host.runPrisoner?.(DOBU_B, EAST_RUN, RUN_SPEED, -Math.PI / 2);
      ran.add(c.rat);
    }
    if (!ran.has(TETSU_RAT) && ran.has(DOBU_A) && ran.has(DOBU_B) && (beats.get(TETSU_RAT) ?? Infinity) <= now) {
      ran.add(TETSU_RAT);
      host.runPrisoner?.(TETSU_RAT, TETSU_RUN, RUN_SPEED, Math.PI / 2);
    }
  };

  const stepClock = (): void => {
    if (done(M46.dock) || cur === M46.cut) return;
    const left = host.timerLeft?.(M46.clock);
    if (typeof left === 'number') {
      if (left <= CALL_30) eventOnce(EV.timer30);
      if (left <= CALL_10) eventOnce(EV.timer10);
      return;
    }
    if (!done(M46.clock) || landedAt !== null) return;
    if (leftAt === null) {
      leftAt = host.elapsed();
      once.add(EV.boatLeaving);
      event(EV.boatLeaving);
      order('depart');
      return;
    }
    const gone = host.elapsed() - leftAt;
    // Ginko's line ends as the fade comes.
    if (gone >= LEAVING_SECONDS - MISSED_LINE && !once.has('missed_line')) {
      once.add('missed_line');
      fire(`event:${EV.boatMissed}`);
    }
    if (gone >= LEAVING_SECONDS && !once.has(EV.boatMissed)) {
      once.add(EV.boatMissed);
      // A raw event: `MissionDef.onEvent` fails the run on it (`host.emit` never reaches it).
      host.bus.emit('mission:event', { type: EV.boatMissed, data: { source: 'm46' } });
    }
  };

  return {
    step(dt: number): void {
      setup();
      syncObjective();
      const feet = host.feet();
      if (feet && host.region() === HARBOR_ID) {
        stepWind(feet, dt);
        stepPlaces(feet);
      }
      deck?.step(dt);
      beam?.step(host.elapsed());
      stepRats();
      stepClock();
      queue.step();
      // Denki's nudge for a player who stands still a long while.
      if (feet && (!stillFrom.at || flat(feet, stillFrom.at) > 0.25)) stillFrom = { at: feet, t: host.elapsed() };
      if (cur && cur !== M46.cut && host.elapsed() - Math.max(enteredAt, stillFrom.t) > IDLE_AFTER && quiet() && !once.has(`idle_${cur}`)) {
        once.add(`idle_${cur}`);
        fire('idle:30');
      }
    },
    dispose(): void {
      for (const off of offs) off();
      for (const off of removers.splice(0)) off();
      removeLine?.();
      queue.clear();
      host.setMarker(null);
      host.stageRegion?.(null);
    },
  };
}

