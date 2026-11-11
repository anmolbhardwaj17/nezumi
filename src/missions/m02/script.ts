import m02Dialogue from '../../data/dialogue/M02.json';
import type { Vec3Tuple } from '../../core/events';
import { defsFromFile, triggersOf } from '../../narrative/dialogueData';
import { beatClear, DialogueQueue, GivenInstructions, instructionAllowed, instructionDialogues, leadInFits, leadsNow, lineAllowed, type FilterLine } from '../../narrative/queue';
import { GoalEta } from '../runtime/eta';
import type { Interactable } from '../../systems/interact';
import type { MissionScript, MissionScriptHost } from '../runtime/def';
import { THRESHOLDS } from '../../actors/ai/tuning';
import { BEAT_OF, COOK_ID, COOK_SPAWN, deliveredCount, DRAIN_DROP, DRAIN_POS, KITCHEN_ID, KNOCK_AT_X, KNOCK_WAIT, LID, M02, markedScrap, SCRAPS, scrapsLeft, SEARCH_SECONDS, SEARCH_SPOTS } from './data';
import { createLid, LID_HITS, LID_REST, type LidMesh } from './lid';
import { createScrapKit, type ScrapKit } from './scraps';

const COOLDOWN = { detected: 25, mop: 1.25 } as const;

const IN_KITCHEN = [M02.shadow, M02.scraps, M02.lid, M02.hide, M02.last] as const;

/**
 * P2-116: the objectives during which each M02.json dialogue may show (see `M01_LINE_OBJECTIVES`). The director refuses a
 * trigger outside its objectives and cuts a dialogue on screen when its objective ends; the runtime logs any line shown
 * outside them (`debug.mission('lines')`).
 */
export const M02_LINE_OBJECTIVES: Readonly<Record<string, readonly string[]>> = {
  M02_brief: [M02.pipe, M02.shadow],
  M02_cone: [M02.shadow],
  M02_idle_cone: [M02.shadow],
  M02_idle_shadow: [M02.shadow, M02.scraps],
  M02_scraps: [M02.scraps],
  M02_b01: [M02.scraps],
  M02_picked: [M02.scraps, M02.last],
  M02_dropped: [M02.scraps],
  M02_search: [M02.hide],
  M02_hid: [M02.hide],
  M02_gave_up: [M02.hide, M02.last],
  M02_pantry: [M02.last, M02.drop],
  M02_detected: IN_KITCHEN,
  M02_end: [M02.end],
};

/** P2-116: M02's instruction lines by line id and the objectives during which each may show (see `M01_INSTRUCTIONS`). */
export const M02_INSTRUCTIONS: Readonly<Record<string, readonly string[]>> = {
  M02_100: [M02.scraps],
  M02_110: [M02.scraps],
  M02_160: [M02.hide],
  M02_170: [M02.hide],
  M02_190: [M02.hide],
  M02_200: [M02.hide, M02.last],
  M02_210: [M02.last, M02.drop],
};

/** Seconds a line about the end of the hide beat waits at most while the rat stays tucked in (it plays as soon as the rat comes out). */
const HIDDEN_LINE_DELAY = 6.5;
/** Seconds from the moment the lid is let go (the cook stands at the west end) until it is knocked off. */
const LID_DELAY = 0.2;
/** Seconds the hide objective may wait for a cook that is not there before it gives in (a failsafe, never reached in play). */
const NO_COOK_GIVE_UP = 6;
/** Seconds the cook walks his lane before he searches again after a search that ended with the rat in his sight (P5-037). */
const RESEARCH_DELAY = 7;

/** A mission event when the last scrap is down (informational; the pantry is filled by the def's `ingredients`, P2-017). */
export const INGREDIENT_HOOK = 'ingredient';

/**
 * M02 director. In the den it only plays Ginko's opening. When the kitchen loads (first arrival, or a restart from a checkpoint
 * in it) it spawns the night cook on his mopping loop, puts the scraps that are not in the drain yet on the floor, the pot lid on
 * the front burner and the drain's "Drop in" spot. It then plays the file's lines on the beats, keeps the HUD marker on the nearest
 * scrap or the drain, mops (a slosh with every step the cook takes) and runs the search: after the second scrap the lid is
 * knocked off the range, the cook is sent to search the lid and the fridge front, and the hide objective ends when he gives up
 * while the rat is hidden or out of his sight (P5-037: under the fridge is the suggested spot, not the only one).
 */
export function createM02Script(host: MissionScriptHost): MissionScript {
  const triggers = triggersOf(m02Dialogue);
  const known = new Set(defsFromFile(m02Dialogue).map((d) => d.id));
  // P2-129: a dialogue with the current objective's instruction plays first; leftover lines of earlier beats finish only the
  // line on screen. This is what makes "The fridge. Hide under it. Now." (M02_search) cut in over the scraps chatter.
  const leads = leadsNow(instructionDialogues(defsFromFile(m02Dialogue), M02_INSTRUCTIONS), () => host.current());
  // A long story line does not start just before the rat reaches the goal (it would hold the next beat's instruction back).
  const eta = new GoalEta();
  const instrOk = instructionAllowed(M02_INSTRUCTIONS, () => host.current());
  // P2-138: the first instruction of a beat is never skipped as "about to be done" (it may have waited behind a leftover line).
  const given = new GivenInstructions(M02_INSTRUCTIONS);
  const offGiven = host.bus.on('dialogue:line', (e) => given.shown(e.line));
  const clear = beatClear(M02_INSTRUCTIONS, () => host.current(), () => eta.seconds(), undefined, () => eta.soon(), { given: (o) => given.has(o) });
  // A lead-in line before the beat's instruction plays only when the instruction still starts within the pace limit.
  const leadIn = leadInFits(M02_INSTRUCTIONS, () => host.current(), () => host.elapsed() - enteredAt);
  // P5-044: the hid dialogue's lines (Ginko's "Stay still", Haru's dusty line) belong to the hide beat only: one not started when
  // the cook gives up is skipped at its line boundary. A rat tucked in under the fridge got Haru's line after the beat ended, and
  // "He gave up. Back to the drain." waited behind it past the 3 s pace limit.
  const hidLines = new Set(defsFromFile(m02Dialogue).find((d) => d.id === 'M02_hid')?.lines.map((l) => l.id ?? '') ?? []);
  const hidOk = (line: FilterLine): boolean => !line.id || !hidLines.has(line.id) || host.current() === M02.hide;
  const lineOk = (line: FilterLine, index: number, lines: readonly FilterLine[]): boolean => instrOk(line) && hidOk(line) && clear(line, index, lines) && leadIn(line, index, lines);
  const queue = new DialogueQueue(host.dialogue, lineAllowed(M02_LINE_OBJECTIVES, () => host.current()), lineOk, { leads });
  let cur: string | null = null;
  let enteredAt = host.elapsed();
  const idleFired = new Set<string>();
  let lastDetected = -Infinity;
  let lastBark = host.elapsed();
  // Kitchen content, made when the kitchen is the current region.
  let kitchenReady = false;
  let regionDirty = true;
  const removers: Array<() => void> = [];
  let lid: LidMesh | null = null;
  let kit: ScrapKit | null = null;
  const lying = new Map<string, Vec3Tuple>();
  /** P5-037: the scrap the marker is on (it stays there until another is clearly nearer). */
  let marked: string | null = null;
  // What the player carries and has done.
  let carrying: string | null = null;
  let pickedBefore = false;
  let delivered = 0;
  /** The rat is tucked into a hide spot (the hide camera is a few cm from it: a subtitle box would cover it). */
  let hiddenNow = false;
  // The search.
  let knockAt: number | null = null;
  let lidPlayed = 0;
  let searching = false;
  let tipAt: number | null = null;
  let hideStarted = 0;
  /** The hide objective is active and the lid has not been let go yet. */
  let armed = false;
  let mopT = 0;


  const fire = (trigger: string, beat: number): void => {
    for (const id of triggers[trigger] ?? []) if (known.has(id)) queue.say(id, beat);
  };
  /** Lines held while the rat is tucked in, in the order they were fired. */
  const held: Array<{ at: number; trigger: string; beat: number }> = [];
  /**
   * Like `fire`, but a rat in its hiding place gets the line when it comes out, or HIDDEN_LINE_DELAY later if it stays (the
   * end of the search is shown by the tracker first). P2-129: released at once on coming out, so "He gave up. Back to the
   * drain." arrives within the pace limit of the last scrap's objective.
   */
  const fireAfterHide = (trigger: string, beat: number): void => {
    if (hiddenNow) held.push({ at: host.elapsed() + HIDDEN_LINE_DELAY, trigger, beat });
    else fire(trigger, beat);
  };
  const releaseHeld = (now: number): void => {
    while (held.length && (!hiddenNow || (held[0]?.at ?? Infinity) <= now)) {
      const h = held.shift();
      if (h) fire(h.trigger, h.beat);
    }
  };

  const teardownKitchen = (): void => {
    for (const off of removers.splice(0)) off();
    lid?.dispose();
    lid = null;
    kit?.dispose();
    kit = null;
    lying.clear();
    marked = null;
    kitchenReady = false;
  };

  const deliverOpen = (): boolean => {
    const c = host.current();
    return c === M02.scraps || c === M02.last;
  };

  const setupKitchen = (): void => {
    teardownKitchen();
    delivered = deliveredCount(host.done());
    // The cook is not removed with the rest: a catch ends the run from inside his own step and the results screen shows him standing there;
    // the next region load (Retry, quit) clears him with the whole guard system.
    host.spawnActors([COOK_SPAWN]);
    lid = createLid();
    removers.push(host.addObject(lid.object));
    kit = createScrapKit();
    const specs = scrapsLeft(delivered).flatMap((def, i) => {
      const at = host.anchor(def.anchor);
      if (!at || !kit) return [];
      lying.set(def.id, at);
      return [kit.spec(def, at, 0.6 + i * 1.9)];
    });
    removers.push(host.addProps(specs));
    const drain: Interactable = {
      id: DRAIN_DROP,
      kind: 'deliver',
      pos: DRAIN_POS,
      radius: 0.36,
      prompt: 'Drop in',
      acceptsCarry: true,
      needsCarry: true,
      // A place, not a thing in front of the nose: in reach from any side.
      anyFacing: true,
      enabled: deliverOpen,
    };
    removers.push(host.addInteractable(drain));
    knockAt = null;
    lidPlayed = 0;
    searching = false;
    tipAt = null;
    kitchenReady = true;
  };

  /** P2-076: the beat 2 lines wait for the kitchen (the objective starts at the pipe in the den, before the connector). */
  let coneLinesWait = false;
  const enter = (id: string, prev: string | null): void => {
    const beat = BEAT_OF[id] ?? 0;
    queue.dropBefore(beat);
    switch (id) {
      case M02.pipe:
        if (host.fresh && prev === null) fire('start', beat);
        break;
      case M02.shadow:
        // P2-076: the pipe is a connector now: Ginko explains the cone when the rat is in the kitchen and can see it.
        if (host.region() === KITCHEN_ID) fire('beat:2', beat);
        else coneLinesWait = true;
        break;
      case M02.scraps:
        fire('beat:3', beat);
        break;
      case M02.lid:
        // The second scrap is in: the lid falls when the cook is at the far end of his lane (`runSearch`), and the hide beat starts with the clang.
        hideStarted = host.elapsed();
        knockAt = null;
        lidPlayed = 0;
        searching = false;
        tipAt = null;
        armed = true;
        break;
      case M02.hide:
        // The clang: the tracker and Ginko's warning arrive together.
        fire('beat:4', beat);
        break;
      case M02.last:
        fireAfterHide('beat:5', beat);
        break;
      case M02.drop:
        break;
      case M02.end:
        queue.yieldStage(); // P7-190: the outro step: nothing more from our queue (the line on screen finishes)
        break;
    }
  };

  /** Runs `enter` for a new objective (from the objective_start event, and every step as a fallback). */
  const syncObjective = (): void => {
    const c = host.current();
    if (c === cur) return;
    const prev = cur;
    cur = c;
    enteredAt = host.elapsed();
    idleFired.clear();
    eta.update(null, enteredAt); // a new goal: no prediction until the rat is seen closing in on it
    if (c) enter(c, prev);
  };

  const offs = [
    // The objective changed: enter the new beat at once, in the step it changed (P2-129), so its instruction is waiting before
    // the dialogue system reaches the end of the line on screen; a stale line is cut at once (P2-116).
    host.bus.on('mission:event', (e) => {
      if (e.type !== 'objective_start') return;
      syncObjective();
      queue.step();
    }),
    host.bus.on('region:loaded', () => {
      regionDirty = true;
    }),
    host.bus.on('item:pickup', (e) => {
      carrying = e.id;
      if (!pickedBefore && (cur === M02.scraps || cur === M02.last)) {
        pickedBefore = true;
        fire('event:scrap_picked', BEAT_OF[cur ?? ''] ?? 3);
      }
    }),
    host.bus.on('item:drop', (e) => {
      carrying = null;
      // P5-037: a scrap put down somewhere else is marked where it now lies (about its floor: the drop point is its centre).
      if (SCRAPS.some((d) => d.id === e.id)) lying.set(e.id, [e.pos[0], Math.max(0, e.pos[1] - 0.03), e.pos[2]]);
    }),
    host.bus.on('item:deliver', (e) => {
      if (e.at !== DRAIN_DROP) return;
      carrying = null;
      lying.delete(e.id);
      delivered++;
      host.bus.emit('sfx:play', { id: 'sfx_scrap_drop_drain', pos: DRAIN_POS });
      if (delivered === 1) fire('event:scrap_dropped', 3);
      if (delivered >= 3) host.emit(INGREDIENT_HOOK, { id: 'cheese_rind' });
    }),
    host.bus.on('player:hide', (e) => {
      hiddenNow = e.hidden;
      // P5-044: tucked in during the hide beat, the step's marker (on the fridge pocket the rat is in) has done its job: it is
      // dropped until the rat comes out (the hide view frames the searching cook, and the marker sat on him).
      if (cur === M02.hide) host.hideMarker?.(e.hidden);
      if (e.hidden && cur === M02.hide && searching) fire('event:hid', 4);
    }),
    host.bus.on('ai:state', (e) => {
      if (e.id !== COOK_ID) return;
      if (e.to === 'search' && e.reason === 'tipped') searching = true;
      else if (searching && e.from === 'search' && e.to !== 'alert') {
        searching = false;
        if (cur !== M02.hide) return;
        if (hiddenNow || !cookNotices()) {
          // He gave up and the rat is tucked in or out of his sight (P5-037, Anmol 2026-10-29: the fridge is the suggested spot,
          // not the only one; only a catch fails): the beat is done. "Back to the drain" (the last scrap's beat) goes first: the
          // new objective's own lines are queued in this same call (P2-129 enters the beat on objective_start).
          fireAfterHide('event:cook_gave_up', BEAT_OF[M02.last] ?? 5);
          host.complete(M02.hide);
        } else {
          // He gives up with the rat in his sight and his eye filling: he goes back to his lane and searches again on his next pass.
          tipAt = host.elapsed() + RESEARCH_DELAY;
        }
      }
    }),
    // A raw `detected` (the cook went alert) gets Ginko's reproach, not too often. The runtime counts it for the optional and the grade.
    host.bus.on('mission:event', (e) => {
      const data = (e.data ?? {}) as { source?: string };
      if (e.type !== 'detected' || data.source === 'mission') return;
      const now = host.elapsed();
      if (now - lastDetected < COOLDOWN.detected) return;
      lastDetected = now;
      fire('event:detected', BEAT_OF[cur ?? ''] ?? 2);
    }),
  ];

  /**
   * The scrap to pick up (P5-037: the nearest in 3D, at its own height, so the chashu end on the back shelf is marked up there),
   * or the drain while the mouth is full.
   */
  const markerTarget = (feet: Vec3Tuple): Vec3Tuple | null => {
    if (!deliverOpen()) return null;
    if (carrying) return DRAIN_POS;
    marked = markedScrap(feet, lying, marked);
    const p = marked ? lying.get(marked) : undefined;
    return p ? [p[0], p[1], p[2]] : DRAIN_POS;
  };

  /** P5-037: the cook has the rat in his sight and his eye is filling (not a glimpse at the edge of the dark). */
  const cookNotices = (): boolean => {
    const cook = host.guards().find((g) => g.id === COOK_ID);
    return !!cook && cook.sees && cook.meter >= THRESHOLDS.suspicious;
  };

  /** Runs the lid fall and the tip off. */
  const runSearch = (now: number): void => {
    if (armed && knockAt === null && cur === M02.lid) {
      const cook = host.guards().find((g) => g.id === COOK_ID);
      const farWest = !!cook && cook.state === 'patrol' && cook.legs === 'idle' && cook.pos[0] < KNOCK_AT_X;
      if (!cook || farWest || now - hideStarted > KNOCK_WAIT) {
        armed = false;
        knockAt = now + LID_DELAY;
        lidPlayed = 0;
      }
    }
    if (knockAt === null) return;
    const t = now - knockAt;
    if (t < 0) return;
    lid?.set(t);
    // Each hit of the lid on the tile: the clang (the first is loud and heard by the cook, the others are its rattle).
    while (lidPlayed < LID_HITS.length && t >= (LID_HITS[lidPlayed] ?? Infinity)) {
      const loud = lidPlayed === 0;
      host.bus.emit('sfx:play', { id: 'sfx_pot_lid_clang', pos: [LID.land[0], 0.05, LID.land[2]], gain: loud ? 1 : 0.5 });
      if (loud) {
        host.bus.emit('noise:emit', { kind: 'knock', pos: [LID.land[0], 0, LID.land[2]], radius: 6.5, surface: 'metal', source: 'm02_lid' });
        tipAt = now;
        // The hide beat starts with the clang (the tracker text and Ginko's warning together).
        if (cur === M02.lid) host.complete(M02.lid);
      }
      lidPlayed++;
    }
    if (t > LID_REST && lidPlayed >= LID_HITS.length) lid?.set(LID_REST);
    // Send the cook to search; a cook who is busy (a chase, a catch, a walk back to his lane) is asked again until he can.
    if (tipAt !== null && !searching && cur === M02.hide && now >= tipAt) {
      if (host.tipGuard(COOK_ID, SEARCH_SPOTS, SEARCH_SECONDS)) tipAt = null;
      else tipAt = now + 0.5;
    }
    // A kitchen without a cook cannot search: the objective gives in rather than hang.
    if (cur === M02.hide && now - hideStarted > NO_COOK_GIVE_UP && !searching && tipAt !== null && host.guards().every((g) => g.id !== COOK_ID)) host.complete(M02.hide);
  };

  return {
    step(dt: number): void {
      const now = host.elapsed();
      syncObjective();
      eta.update(host.goalGap?.() ?? null, now);
      releaseHeld(now);
      // The kitchen: set up when it is the current region (and again after every load of it).
      const region = host.region();
      if (region === KITCHEN_ID && (regionDirty || !kitchenReady) && host.feet()) {
        regionDirty = false;
        setupKitchen();
        if (coneLinesWait && cur === M02.shadow) {
          // Up out of the drain: the cone lines, and the beat's idle nudges count from here (not from the pipe in the den).
          coneLinesWait = false;
          enteredAt = now;
          fire('beat:2', BEAT_OF[M02.shadow] ?? 2);
        }
        // A restart in the middle of the hide beat starts it again: `enter` ran before the kitchen existed, so arm it here.
        if (cur === M02.lid) {
          armed = true;
          knockAt = null;
          lidPlayed = 0;
          hideStarted = now;
        }
      } else if (region !== KITCHEN_ID && kitchenReady) {
        teardownKitchen();
        host.setMarker(null);
      }
      queue.step();
      const feet = host.feet();
      if (kitchenReady && feet) {
        host.setMarker(markerTarget(feet));
        runSearch(now);
        // The mop: a slosh with every second step of the cook.
        const info = host.guards().find((g) => g.id === COOK_ID);
        if (info && info.legs === 'walk') {
          mopT += dt;
          if (mopT >= COOLDOWN.mop) {
            mopT = 0;
            host.bus.emit('sfx:play', { id: 'sfx_mop_slosh', pos: [info.pos[0], 0.05, info.pos[2]], gain: 0.6 });
          }
        }
      }
      // Gentle nudges when the player dawdles, and the cook's rhythm as a bark.
      const here = now - enteredAt;
      const beat = BEAT_OF[cur ?? ''] ?? 0;
      const once = (key: string, trigger: string): void => {
        if (idleFired.has(key)) return;
        idleFired.add(key);
        fire(trigger, beat);
      };
      if (cur === M02.shadow && here > 30) once('i30', 'idle:30');
      if ((cur === M02.shadow || cur === M02.scraps) && here > 55) once('i55', 'idle:55');
      if (cur === M02.scraps && here > 75 && now - lastBark > 40 && !queue.busy) {
        lastBark = now;
        once('i75', 'idle:75');
      }
    },
    // P2-164: the cook, the lid and the scraps come the moment the kitchen loads: a connector trip up to it builds the cook
    // and compiles all three (stand-ins for the lid and the scraps) in the background.
    arrivalFor: (region: string) =>
      region === KITCHEN_ID
        ? {
            actors: [COOK_SPAWN],
            warm: () => {
              const l = createLid();
              const k = createScrapKit();
              return {
                objects: [l.object, ...SCRAPS.map((d) => k.spec(d, [0, 0, 0], 0).mesh)],
                dispose: () => {
                  l.dispose();
                  k.dispose();
                },
              };
            },
          }
        : null,
    dispose(): void {
      offGiven();
      for (const off of offs) off();
      queue.clear();
      host.setMarker(null);
      teardownKitchen();
    },
  };
}
