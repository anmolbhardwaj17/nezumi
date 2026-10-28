import m24Dialogue from '../../data/dialogue/M24.json';
import type { Object3D } from 'three';
import type { Vec3Tuple } from '../../core/events';
import type { DialogueDef } from '../../narrative/dialogue';
import { defsFromFile, registerDialogue, triggersOf } from '../../narrative/dialogueData';
import { beatClear, DialogueQueue, GivenInstructions, instructionAllowed, instructionDialogues, leadInFits, leadsNow, lineAllowed, type FilterLine } from '../../narrative/queue';
import type { Interactable } from '../../systems/interact';
import { GoalEta } from '../runtime/eta';
import type { MissionScript, MissionScriptHost } from '../runtime/def';
import {
  ALLEY_COOK,
  ALLEY_ID,
  ASLEEP_FOR,
  STAIRS_AT,
  STAIRS_RADIUS,
  BASKET_AT,
  BASKET_FEED,
  BASKET_RADIUS,
  BEAT_OF,
  BROTH_CUTSCENE,
  COOK_AFTER_HID,
  COOK_AT_DOOR_YAW,
  COOK_DOOR_AT,
  COOK_ID,
  COOK_LOOK_AT,
  COOK_OUT_AFTER,
  COOK_STAND_MAX,
  CRY_EVERY,
  DOOR_AT,
  DOOR_GAP_AT,
  DOOR_RADIUS,
  EAT_SECONDS,
  EV,
  FISH_CAKE,
  IDLE_NUDGE,
  KEEP,
  KITCHEN_ID,
  KITTEN_NEAR,
  KITTEN_TONE,
  KITTEN_UNSEEN,
  M24,
  MOVED,
  queueBeat,
  SETTLE,
} from './data';
import { createFishCakeKit, type FishCakeKit } from './fishcake';

/**
 * The end talk on the stoop (the talk objective `m24_end` plays it): with the kitten never seen, old Tetsu's "The cook never
 * knew" (`M24_optional_done`) first, then his closing narration (`M24_end`).
 */
export const FINALE_ID = 'M24_end_final';

export function composeFinale(file: unknown, unseen: boolean): DialogueDef {
  const defs = new Map(defsFromFile(file).map((d) => [d.id, d]));
  const kept = unseen ? (defs.get('M24_optional_done')?.lines ?? []) : [];
  return { id: FINALE_ID, lines: [...kept, ...(defs.get('M24_end')?.lines ?? [])] };
}

const PLAY = [M24.climb, M24.fishcake, M24.door, M24.feed, M24.follow, M24.hide, M24.sleep] as const;
const KITCHEN_PLAY = [M24.climb, M24.fishcake, M24.door] as const;
const ENDING = [M24.end, M24.broth] as const;

/**
 * P2-116: the objectives during which each M24.json dialogue may start. The opening and the steal in the kitchen; the basket,
 * the bell and the follow in the alley; the hide while the cook is out; the sleep and the end narration on the stoop; the den
 * scene's lines are played by the cutscene.
 */
export const M24_LINE_OBJECTIVES: Readonly<Record<string, readonly string[]>> = {
  M24_open: [M24.climb],
  M24_steal: [M24.fishcake],
  M24_cook_turns: [M24.fishcake],
  M24_basket: [M24.feed, M24.follow],
  M24_bell: [M24.follow, M24.hide, M24.sleep],
  M24_follow: [M24.follow],
  M24_hide: [M24.hide],
  M24_cook_near: [M24.hide],
  M24_sleep: [M24.sleep, M24.end],
  M24_end: [...ENDING],
  M24_caught: [...PLAY],
  M24_kitten_seen: [M24.follow, M24.hide, M24.sleep],
  M24_retry: [...PLAY],
  M24_idle: [...PLAY],
  M24_optional: [M24.follow, M24.hide],
  M24_optional_done: [...ENDING],
  M24_broth: [...ENDING],
  [FINALE_ID]: [...ENDING],
};

/**
 * P2-116: M24's instruction line: "Under the stairs. Quiet, quiet." (the hide). "His back is turned. Now." is a reaction to the
 * cook turning (P2-129: an instruction must be able to play within 3 s of its objective's start).
 */
export const M24_INSTRUCTIONS: Readonly<Record<string, readonly string[]>> = {
  M24_130: [M24.hide],
};

/** Reaction lines that play even when their beat is about to end (they are about now). */
const REACTIONS = new Set(['M24_070', 'M24_090', 'M24_100', 'M24_110', 'M24_120', 'M24_130', 'M24_140', 'M24_160', 'M24_190', 'M24_195', 'M24_200']);

/** A detected line plays at most this often (s). */
const DETECTED_GAP = 12;
/** Up on the counters (feet over this height) the cook's turn is news. */
const ON_COUNTERS = 0.8;
/** The cook comes this close (m, flat) to his board after the fish cake was taken: he notices. */
const BOARD_NOTICE = 1.45;
/** The cook back within this (m, flat) of the door after his look: he goes in. */
const COOK_IN = 0.4;
/** He reached his look spot within this (m, flat). */
const COOK_LOOKED = 0.5;
const flat = (a: readonly number[], b: readonly number[]): number => Math.hypot((a[0] ?? 0) - (b[0] ?? 0), (a[2] ?? 0) - (b[2] ?? 0));
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const FOLLOWING = new Set(['follow', 'sit', 'hide']);

/**
 * M24 director (P4-029). Thirty years ago, a rainy day: young Tetsu in the ramen kitchen (the old cook mopping M02's north
 * lane), the kitten crying out by the back door (its mew through the door gap every few seconds). The fish cake lies on the
 * old cook's board on counter B (the stove run's end): taken, it opens the back door's gap. In the alley the kitten sits
 * hungry in its basket on the stoop (held there until fed); given the fish cake it eats, hops out and follows, its bell
 * ringing. Led to the external stairs, the old cook steps out of the back door (a warning first), looks down the alley and
 * goes back in: young Tetsu hides with the kitten under the stairs. A cook who sees the kitten sends it running to its basket (the
 * optional is lost; fetch it again). Home on the stoop it curls up asleep against him; old Tetsu's narration; then the den
 * scene in the present (the cutscene node).
 */
export function createM24Script(host: MissionScriptHost): MissionScript {
  const fileDefs = defsFromFile(m24Dialogue);
  const triggers = triggersOf(m24Dialogue);
  const barkIds = new Set(((m24Dialogue as { barks?: Array<{ id: string }> }).barks ?? []).map((b) => b.id));
  const known = new Set([...fileDefs.map((d) => d.id), ...barkIds, FINALE_ID]);
  let seen = host.kept?.(KEEP.seen) === true;
  registerDialogue(composeFinale(m24Dialogue, !seen));
  const leads = leadsNow(instructionDialogues(fileDefs, M24_INSTRUCTIONS), () => host.current());
  const eta = new GoalEta();
  const instrOk = instructionAllowed(M24_INSTRUCTIONS, () => host.current());
  const given = new GivenInstructions(M24_INSTRUCTIONS);
  const offGiven = host.bus.on('dialogue:line', (e) => given.shown(e.line));
  const clear = beatClear(M24_INSTRUCTIONS, () => host.current(), () => eta.seconds(), undefined, () => eta.soon(), { given: (o) => given.has(o) });
  const leadIn = leadInFits(M24_INSTRUCTIONS, () => {
    const c = host.current();
    return c === M24.climb ? null : c;
  }, () => host.elapsed() - enteredAt);
  const lineOk = (line: FilterLine, index: number, lines: readonly FilterLine[]): boolean => (line.id !== undefined && REACTIONS.has(line.id)) || (instrOk(line) && clear(line, index, lines) && leadIn(line, index, lines));
  const queue = new DialogueQueue(host.dialogue, lineAllowed(M24_LINE_OBJECTIVES, () => host.current()), lineOk, { leads });

  let cur: string | null = null;
  let enteredAt = host.elapsed();
  let progressAt = enteredAt;
  let idleFired = false;
  let regionDirty = true;
  let ready: string | null = null;
  const removers: Array<() => void> = [];
  const said = new Set<string>();
  let kit: FishCakeKit | null = null;
  let kittenOff: (() => void) | null = null;
  let cookOff: (() => void) | null = null;
  // The kitchen: the cook's last facing toward the rat (for "his back is turned"), the next cry through the door.
  let cookFacedRat = false;
  let nextCry = host.elapsed() + 2.5;
  // The alley: the kitten eating (when it hops out), the cook's visit (warned at, out at, looked, gone), the settle on the stoop.
  let fedAt: number | null = null;
  /** The fish cake's still copy in the basket while it eats. */
  let eatenOff: (() => void) | null = null;
  let warnedAt: number | null = null;
  /** The cook's stand at the door: staged until he walks (null: not out yet; false: walking his route). */
  let cookActing: boolean | null = null;
  let cookLooked = false;
  let cookGone = false;
  /** Young Tetsu tucked into a hide spot now (bus `player:hide`), and since when both he and the kitten are hidden. */
  let ratHidden = false;
  let bothHidSince: number | null = null;
  let stillSince: number | null = null;
  let lastFeet: Vec3Tuple | null = null;
  let nestledAt: number | null = null;
  let lastDetected = -Infinity;
  let movedFrom: Vec3Tuple | null = null;

  const fire = (trigger: string, beat: number, o: { barks?: boolean } = {}): void => {
    for (const id of triggers[trigger] ?? []) {
      if (!known.has(id)) continue;
      if (barkIds.has(id)) {
        if (o.barks !== false) queue.bark(id);
      } else queue.say(id, beat);
    }
  };
  const beatNow = (): number => queueBeat(cur);
  const done = (id: string): boolean => host.done().includes(id);
  /** Finishes the current scripted objective once (the runtime moves on; a repeat in the same step is not sent). */
  let finished: string | null = null;
  const finish = (id: string): void => {
    if (finished === id || cur !== id) return;
    finished = id;
    host.complete(id);
  };
  const holding = (): boolean => host.carrying?.() === FISH_CAKE.prop;
  const event = (type: string, data?: Record<string, unknown>, o: { barks?: boolean } = {}): void => {
    host.emit(type, data);
    fire(`event:${type}`, beatNow(), o);
  };
  /** Once per run of this script. */
  const once = (type: string, data?: Record<string, unknown>, o: { barks?: boolean } = {}): void => {
    if (said.has(type)) return;
    said.add(type);
    event(type, data, o);
  };

  if (!host.fresh && host.kept?.(KEEP.ran)) event(EV.retry);
  host.keep?.(KEEP.ran);

  const removeCook = (): void => {
    cookOff?.();
    cookOff = null;
  };
  const teardown = (): void => {
    for (const off of removers.splice(0)) off();
    kittenOff?.();
    kittenOff = null;
    removeCook();
    kit?.dispose();
    kit = null;
    ready = null;
    host.setMarker(null);
  };

  /** The kitchen: the old cook's board with the narutomaki and, until it is taken, the slice in front of it. */
  const setupKitchen = (): void => {
    teardown();
    ready = KITCHEN_ID;
    kit = createFishCakeKit();
    removers.push(host.addObject(kit.board()));
    removers.push(host.addColliders?.(kit.colliders(), 'm24_naruto') ?? (() => undefined));
    if (!done(M24.fishcake)) removers.push(host.addProps([kit.spec(FISH_CAKE.slice)]));
  };

  /** The kitten in its basket: hungry (held in) until fed; after the feeding (a restart, a reload) it hops straight out. */
  const spawnKitten = (): void => {
    if (!host.spawnKitten) return;
    kittenOff = host.spawnKitten({ at: BASKET_AT, yaw: -Math.PI / 2, basket: BASKET_AT, inBasket: true, keepIn: true, tone: KITTEN_TONE });
    if (done(M24.feed)) host.kittenAct?.({ kind: 'release' });
  };

  /** The alley: the kitten's basket (and its deliver spot while hungry); the fish cake in the mouth on the way to it. */
  const setupAlley = (feet: Vec3Tuple): void => {
    teardown();
    ready = ALLEY_ID;
    kit = createFishCakeKit();
    spawnKitten();
    if (done(M24.fishcake) && !done(M24.feed)) {
      // A carry does not survive a region change (P2-021): the fish cake comes back into the mouth here.
      const spec = kit.spec(feet);
      removers.push(host.carryProp ? host.carryProp(spec) : host.addProps([spec]));
    }
    const feed: Interactable = {
      id: BASKET_FEED,
      kind: 'deliver',
      pos: BASKET_AT,
      radius: BASKET_RADIUS,
      prompt: 'Give the fish cake',
      acceptsCarry: true,
      needsCarry: true,
      anyFacing: true,
      enabled: () => holding() && host.current() === M24.feed,
    };
    removers.push(host.addInteractable(feed));
    // The kitten crying in its basket as young Tetsu comes out with the fish cake.
    if (!done(M24.feed) && !said.has('hungry_alley')) {
      said.add('hungry_alley');
      event(EV.hungry);
    }
  };

  const kittenState = (): string | null => host.kitten?.()?.state ?? null;
  const kittenWith = (feet: Vec3Tuple, near = KITTEN_NEAR): boolean => {
    const k = host.kitten?.();
    return !!k && FOLLOWING.has(k.state) && flat(k.pos, feet) <= near;
  };

  const enter = (id: string): void => {
    const beat = queueBeat(id);
    queue.dropBefore(beat);
    switch (id) {
      case M24.climb:
        // Old Tetsu's narration and young Tetsu hearing the cry (beat 1); after a restart only the cry.
        if (host.fresh) fire('start', beat);
        once(EV.hungry);
        break;
      case M24.fishcake:
        fire(`beat:${BEAT_OF[id] ?? 2}`, beat);
        break;
      case M24.follow:
        once(EV.optionalGoal);
        break;
      case M24.hide:
        // "Under the stairs", then the door's latch and the cook's grumble: he steps out a few seconds later.
        fire(`beat:${BEAT_OF[id] ?? 4}`, beat);
        warnedAt = host.elapsed();
        cookActing = null;
        cookLooked = false;
        cookGone = false;
        host.bus.emit('sfx:play', { id: 'sfx_kitchen_back_door', pos: [DOOR_AT[0], 1.0, DOOR_AT[2] - 0.2] });
        event(EV.cookNear);
        break;
      case M24.sleep:
        stillSince = null;
        nestledAt = null;
        break;
      case M24.end:
        // The talk objective plays the composed end talk; the kitten never seen marks the optional (a raw event for the def's
        // onEvent: the runtime's own `mission` events never reach it).
        queue.clear();
        if (!seen) {
          host.bus.emit('mission:event', { type: KITTEN_UNSEEN.id, data: { source: 'm24' } });
          host.emit(EV.optionalDone);
        }
        break;
      case M24.broth:
        queue.clear();
        break;
    }
  };

  const syncObjective = (): void => {
    const c = host.current();
    if (c === cur) return;
    cur = c;
    enteredAt = host.elapsed();
    progressAt = enteredAt;
    idleFired = false;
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
      if (e.type === 'cutscene_start' && (e.data as { id?: string } | undefined)?.id === BROTH_CUTSCENE) {
        // The den scene: its lines are the cutscene's (never the queue's).
        host.emit(EV.broth);
        return;
      }
      const data = (e.data ?? {}) as { source?: string };
      if (e.type !== 'detected' || data.source === 'mission') return;
      const now = host.elapsed();
      if (now - lastDetected < DETECTED_GAP) return;
      lastDetected = now;
      fire('event:detected', beatNow());
    }),
    host.bus.on('region:loaded', () => {
      regionDirty = true;
    }),
    host.bus.on('item:pickup', (e) => {
      if (e.id !== FISH_CAKE.prop) return;
      progressAt = host.elapsed();
    }),
    host.bus.on('item:deliver', (e) => {
      if (e.id !== FISH_CAKE.prop || e.at !== BASKET_FEED) return;
      // In the basket in front of it while it eats; "Here, little one. Eat. Slowly." (beat 3).
      progressAt = host.elapsed();
      fedAt = host.elapsed();
      if (kit) {
        const s = kit.still();
        s.position.set(BASKET_AT[0] - 0.07, BASKET_AT[1] + FISH_CAKE.thick / 2 + 0.002, BASKET_AT[2] + 0.06);
        const off = host.addObject(s);
        let gone = false;
        const remove = (): void => {
          if (!gone) off();
          gone = true;
        };
        removers.push(remove);
        eatenOff = remove;
      }
      host.emit(EV.fed);
      fire(`beat:${BEAT_OF[M24.feed] ?? 3}`, queueBeat(M24.feed));
    }),
    host.bus.on('kitten:state', (e) => {
      progressAt = host.elapsed();
      if (e.to === 'follow' && (e.reason === 'fetched' || e.reason === 'fed') && !said.has(EV.follow)) once(EV.follow);
      if (e.to === 'bolt' && (e.reason ?? '').startsWith('seen')) {
        // A human saw it: it runs back to its basket; the optional is lost (kept over restarts).
        if (!seen) {
          seen = true;
          host.keep?.(KEEP.seen);
          registerDialogue(composeFinale(m24Dialogue, false));
        }
        // Young Tetsu's "He saw the little one!" (M24_kitten_seen, once a run). The kitten seen is not Tetsu detected: the
        // cook's alert line ("The cook saw!") plays only on a real detection of him (the runtime's `detected`).
        if (said.has('kitten_seen_line')) host.emit(EV.kittenSeen, { by: e.reason });
        else {
          said.add('kitten_seen_line');
          event(EV.kittenSeen, { by: e.reason });
        }
      }
      if (e.to === 'sleep') {
        nestledAt = host.elapsed();
        host.emit(EV.asleep);
        fire(`beat:${BEAT_OF[M24.sleep] ?? 5}`, queueBeat(M24.sleep));
      }
    }),
    host.bus.on('player:hide', (e) => {
      ratHidden = e.hidden;
    }),
    host.bus.on('noise:emit', (e) => {
      // The first bell rings once it follows: "Shh! Your bell is loud!"
      if (e.kind !== 'bell' || !String(e.source ?? '').startsWith('kitten:')) return;
      if (cur === M24.follow || cur === M24.hide || cur === M24.sleep) once(EV.bell);
    }),
  ];

  /** The kitchen's own beats: the cry through the door, the cook turning his back, the cook at his empty board. */
  const stepKitchen = (feet: Vec3Tuple): void => {
    const now = host.elapsed();
    if (!holding() && now >= nextCry && !done(M24.fishcake)) {
      nextCry = now + CRY_EVERY;
      host.bus.emit('sfx:play', { id: 'sfx_kitten_mew', pos: [...DOOR_GAP_AT], gain: 0.7 });
    }
    const g = host.guards().find((x) => x.id === COOK_ID);
    if (!g) return;
    if (cur === M24.fishcake && feet[1] > ON_COUNTERS) {
      const toRat = Math.atan2(feet[0] - g.pos[0], feet[2] - g.pos[2]);
      const off = Math.abs(wrap(toRat - g.yaw));
      if (off < 1.2) cookFacedRat = true;
      else if (cookFacedRat && off > 2.0 && !said.has(EV.cookTurns)) {
        once(EV.cookTurns);
      }
    }
    if (done(M24.fishcake) && flat(g.pos, FISH_CAKE.board) < BOARD_NOTICE) once(EV.cookMissing);
  };

  /** The alley's beats: the kitten out after eating, the cook's visit, the end on the stoop. */
  const stepAlley = (feet: Vec3Tuple): void => {
    const now = host.elapsed();
    if (fedAt !== null && now - fedAt >= EAT_SECONDS) {
      fedAt = null;
      eatenOff?.();
      eatenOff = null;
      host.kittenAct?.({ kind: 'release' });
    }
    // The lead to the stairs: the kitten close behind.
    if (cur === M24.follow && flat(feet, STAIRS_AT) <= STAIRS_RADIUS && Math.abs(feet[1] - STAIRS_AT[1]) < 0.15 && kittenWith(feet)) finish(M24.follow);
    if (cur === M24.hide) stepCook(now);
    if (cur === M24.sleep) stepHome(feet, now);
  };

  /**
   * Beat 4: the cook out of the door with his warning, a stand there (staged: he sees nothing, the time to hide), then down
   * the alley to look and back in.
   */
  const stepCook = (now: number): void => {
    if (warnedAt !== null && !cookOff && !cookGone) {
      cookOff = host.spawnActors([ALLEY_COOK]);
      cookActing = null;
    }
    const g = host.guards().find((x) => x.id === COOK_ID);
    if (cookOff && g && cookActing === null && host.actGuard?.(COOK_ID, { state: 'idle', yaw: COOK_AT_DOOR_YAW })) cookActing = true;
    const bothHid = ratHidden && host.kitten?.()?.hidden === true;
    bothHidSince = bothHid ? (bothHidSince ?? now) : null;
    const stood = warnedAt !== null ? now - warnedAt : 0;
    const go = stood >= COOK_STAND_MAX || (stood >= COOK_OUT_AFTER && bothHidSince !== null && now - bothHidSince >= COOK_AFTER_HID);
    if (cookOff && g && cookActing !== false && go) {
      host.actGuard?.(COOK_ID, null);
      cookActing = false;
      host.emit('cook_out');
    }
    if (cookOff && g && cookActing === false) {
      if (flat(g.pos, COOK_LOOK_AT) < COOK_LOOKED) cookLooked = true;
      const calm = g.state === 'idle' || g.state === 'patrol' || g.state === 'return';
      if (cookLooked && calm && flat(g.pos, COOK_DOOR_AT) < COOK_IN) {
        removeCook();
        cookGone = true;
        host.bus.emit('sfx:play', { id: 'sfx_kitchen_back_door', pos: [DOOR_AT[0], 1.0, DOOR_AT[2] - 0.2] });
        host.emit(EV.cookGone);
      }
    }
    // Done once he is back in and the kitten is with young Tetsu again (fetched from its basket if he saw it).
    const st = kittenState();
    if (cookGone && st !== null && FOLLOWING.has(st)) finish(M24.hide);
  };

  /** Beat 5: on the stoop by the door, standing still with the kitten close: it curls up against him and falls asleep. */
  const stepHome = (feet: Vec3Tuple, now: number): void => {
    if (nestledAt !== null) {
      if (now - nestledAt >= ASLEEP_FOR) finish(M24.sleep);
      return;
    }
    if (host.kitten?.()?.curling) return;
    const still = lastFeet !== null && Math.hypot(feet[0] - lastFeet[0], feet[2] - lastFeet[2]) < 0.002;
    const there = flat(feet, DOOR_AT) <= DOOR_RADIUS && Math.abs(feet[1] - DOOR_AT[1]) < 0.06;
    if (!there || !still || !kittenWith(feet, 0.9)) {
      stillSince = null;
      return;
    }
    stillSince ??= now;
    if (now - stillSince >= SETTLE) host.kittenAct?.({ kind: 'nestle', side: 0.13 });
  };

  /**
   * The marker: on the kitten's basket while it waits there (seen by the cook, or not yet fetched). P4-057: in the kitchen, on
   * the fish cake on the old cook's board until it is in the mouth.
   */
  const mark = (): void => {
    if (ready === KITCHEN_ID && cur === M24.fishcake && !holding()) return host.setMarker([FISH_CAKE.slice[0], FISH_CAKE.slice[1], FISH_CAKE.slice[2]]);
    if (ready !== ALLEY_ID) return host.setMarker(null);
    const st = kittenState();
    if ((cur === M24.follow || cur === M24.hide || cur === M24.sleep) && (st === 'basket' || st === 'bolt')) host.setMarker([BASKET_AT[0], BASKET_AT[1] + 0.12, BASKET_AT[2]]);
    else host.setMarker(null);
  };

  return {
    step(_dt: number): void {
      const now = host.elapsed();
      syncObjective();
      eta.update(host.goalGap?.() ?? null, now);
      const region = host.region();
      const feet = host.feet();
      if (feet && (regionDirty || region !== ready)) {
        regionDirty = false;
        if (region === KITCHEN_ID) setupKitchen();
        else if (region === ALLEY_ID) setupAlley(feet);
        else if (ready) teardown();
      }
      if (feet) {
        if (!movedFrom || Math.hypot(feet[0] - movedFrom[0], feet[1] - movedFrom[1], feet[2] - movedFrom[2]) > MOVED) {
          movedFrom = [...feet];
          progressAt = now;
        }
        if (ready === KITCHEN_ID) stepKitchen(feet);
        else if (ready === ALLEY_ID) stepAlley(feet);
        lastFeet = [...feet];
      }
      mark();
      queue.step();
      if (cur && (PLAY as readonly string[]).includes(cur) && !queue.busy && !idleFired && now - progressAt > IDLE_NUDGE) {
        idleFired = true;
        // The old cook's "Rain again today." only in his kitchen.
        fire(`idle:${IDLE_NUDGE}`, beatNow(), { barks: (KITCHEN_PLAY as readonly string[]).includes(cur) && ready === KITCHEN_ID });
      }
    },
    // P2-164: the board and the slice come with the kitchen's load (built and compiled with the region on a trip).
    arrivalFor: (region: string) => {
      if (region !== KITCHEN_ID) return null;
      return {
        warm: (): { objects: Object3D[]; dispose(): void } => {
          const k = createFishCakeKit();
          return { objects: [k.board(), k.spec(FISH_CAKE.slice).mesh], dispose: () => k.dispose() };
        },
      };
    },
    dispose(): void {
      offGiven();
      for (const off of offs) off();
      queue.clear();
      teardown();
    },
  };
}
