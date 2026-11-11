import m17Dialogue from '../../data/dialogue/M17.json';
import type { Object3D } from 'three';
import type { Vec3Tuple } from '../../core/events';
import type { DialogueDef } from '../../narrative/dialogue';
import { defsFromFile, registerDialogue, triggersOf } from '../../narrative/dialogueData';
import { beatClear, DialogueQueue, GivenInstructions, instructionAllowed, instructionDialogues, leadInFits, leadsNow, lineAllowed, type FilterLine } from '../../narrative/queue';
import { GoalEta } from '../runtime/eta';
import type { MissionScript, MissionScriptHost } from '../runtime/def';
import { outroFor } from '../outro';
import {
  AMBUSH_HOLD,
  LESSON_MAX,
  LESSON_ROW_MS,
  AMBUSH_ID,
  AMBUSH_RESTART_HOLD,
  AMBUSH_SPAWN,
  ARCADE_ID,
  BEAT_OF,
  BEATEN_ID,
  BEATEN_MAX,
  BENCH_AT,
  BIKE_RAIL,
  boxGap,
  COOLDOWN,
  EV,
  FAST_LOSE,
  FIGHT_OPEN_CAP,
  FIGHT_OPEN_MAX,
  HEAT_BOXES,
  IDLE_NUDGE,
  IZAKAYA_FRONT,
  KEEP,
  LANE_LINE,
  loseWayFor,
  LUNGE_LINE_HOLD,
  M17,
  NEAR,
  NOTICE_LINE,
  NOTICE_MAX,
  NOTICE_WALK,
  STORY_FINISH_MAX,
  SCRAP_RADIUS,
  SHUTTER_AT,
  STALL_AT,
  STALL_SCRAPS,
  TAIL_IDS,
  TAIL_SPAWNS,
  TAUNTS,
  TRACKS_ID,
  YAKITORI_AT,
} from './data';
import { createScrapKit, type ScrapKit } from './scraps';

/**
 * Dialogue the script composes from M17.json: the end talk at the izakaya counter (Haru's "They knew my chain", Ginko's
 * "I will tell Tetsu", the red bandana tied to the counter leg, "Otsukare"). The outro `M17_outro` (the objective `m17_end`) plays it.
 */
export const FINALE_ID = 'M17_end_final';

/**
 * The fight's opening, split in two (M17_fight_start): the ambusher's "Hand it over" and Haru's "He is alone. And big" play
 * as the lane beat ends (he stands and stares, `AMBUSH_SPAWN.hold`). P4-067: Ginko's lesson opens the fight beat (from her
 * "Then fight smart. Listen.": dodge the red flash, three bites and the third is a lunge, hold the bite to lunge), each line
 * with its row lit on the HUD's control strip and its prompt as the step's hint; he stares until the lesson is over.
 */
export const FIGHT_OPEN_ID = 'M17_fight_open';
export const FIGHT_HINT_ID = 'M17_fight_hint';
/** The lesson starts at this line of M17_fight_start (everything before it is the opening). */
export const LESSON_FIRST = 'M17_330';

export function composeFight(file: unknown): { open: DialogueDef; hint: DialogueDef } {
  const lines = defsFromFile(file).find((d) => d.id === 'M17_fight_start')?.lines ?? [];
  const at = Math.max(0, lines.findIndex((l) => l.id === LESSON_FIRST));
  return { open: { id: FIGHT_OPEN_ID, lines: lines.slice(0, at) }, hint: { id: FIGHT_HINT_ID, lines: lines.slice(at) } };
}

/**
 * P4-067: the lesson's lines, the control strip row each lights and the hint it puts on the step (the device's real glyphs).
 */
export const LESSON: Readonly<Record<string, { row: 'dodge' | 'bite' | 'lunge' | 'guard'; hint: string }>> = {
  M17_332: { row: 'dodge', hint: 'Press {dodge} when he flashes red' },
  M17_334: { row: 'bite', hint: 'Tap {attack} three times: bite, bite, lunge' },
  M17_336: { row: 'lunge', hint: 'Hold {attack} to lunge (it costs stamina)' },
  // P4-090: the guard (P4-082): lone bites are blocked; the combo's finisher or a counter breaks it.
  M17_337: { row: 'guard', hint: 'Tap {attack} three times to break his guard' },
  M17_338: { row: 'guard', hint: 'Dodge his strike, then tap {attack} to counter' },
};

export function composeFinale(file: unknown): DialogueDef {
  const defs = new Map(defsFromFile(file).map((d) => [d.id, d]));
  const end = defs.get('M17_end')?.lines ?? [];
  const bandana = defs.get('M17_bandana')?.lines ?? [];
  // The bandana before the goodbye: "Take it. You earned it." then "Otsukare. Be careful at night."
  return { id: FINALE_ID, lines: [...end.slice(0, -1), ...bandana, ...end.slice(-1)] };
}

const IN_ARCADE = [M17.notice, M17.lose] as const;
const UNDER_TRACKS = [M17.lane, M17.fight, M17.deliver] as const;
/**
 * P5-051: the lane's flavour (trains, smoke, the grills, the stall and its scraps) never starts during the fight: a story
 * line on screen as he is beaten would hold his urgent line back (Ginko's train lines took 15 s, and he ran out of range).
 */
const LANE_TALK = [M17.lane, M17.deliver] as const;
const ALL = [M17.notice, M17.lose, M17.exit, ...UNDER_TRACKS] as const;

/**
 * P2-116: the objectives during which each M17.json dialogue may start. The tail's lines on the two arcade beats (the
 * loss's own lines as the lose beat hands over to the exit); the lane's lines (trains, smoke, the grills, the stall's scraps)
 * on any beat under the tracks; the fight's on the fight; the end talk on the end.
 */
export const M17_LINE_OBJECTIVES: Readonly<Record<string, readonly string[]>> = {
  M17_open: [M17.notice],
  M17_notice: [M17.notice],
  M17_dobu: [M17.lose],
  M17_taunt1: [M17.lose],
  M17_taunt2: [M17.lose],
  M17_gaps: [M17.lose],
  M17_gap_ok: [...IN_ARCADE],
  M17_bike: [...IN_ARCADE],
  M17_shutter: [...IN_ARCADE],
  M17_lost: [M17.lose, M17.exit],
  M17_taunt3: [M17.lose, M17.exit],
  M17_fast: [M17.lose, M17.exit],
  M17_counter: [M17.deliver],
  M17_end: [M17.end],
  M17_bandana: [M17.end],
  [FINALE_ID]: [M17.end],
  M17_caught: [M17.lose],
  M17_retry: [...ALL],
  M17_idle: [M17.lose],
  M17_train: [M17.exit, ...LANE_TALK],
  M17_train_warn: [M17.exit, ...LANE_TALK],
  M17_smoke: [...LANE_TALK],
  M17_heat_near: [...LANE_TALK],
  M17_heat_hurt: [...LANE_TALK],
  M17_stall: [M17.exit, ...LANE_TALK],
  M17_fight_start: [M17.fight],
  [FIGHT_OPEN_ID]: [M17.lane, M17.fight],
  [FIGHT_HINT_ID]: [M17.fight],
  M17_telegraph: [M17.fight],
  M17_dodge: [M17.fight],
  M17_bite: [M17.fight],
  M17_lunge: [M17.fight],
  M17_hurt: [M17.fight],
  M17_low: [M17.fight],
  M17_beaten: [M17.fight, M17.deliver],
  M17_scrap: [M17.exit, ...LANE_TALK],
  M17_tare: [M17.exit, ...LANE_TALK],
  M17_charcoal: [M17.exit, ...LANE_TALK],
  M17_tsukune: [M17.exit, ...LANE_TALK],
};

/**
 * P2-116: M17's instruction lines: "Do not lead them home", "Go through the narrow gaps", "Find a gap and squeeze", "Use it"
 * (the lose beat), "Finish the run" (the loss), the fight's dodge, lunge and back off lines, "Deliver, then breathe" (Ginko's
 * "Do not brag. Deliver." closes the fight's beaten lines, before the delivery beat starts). The lane's reactions ("Do not dawdle" at a train, "Be quiet" in the smoke, "Go around" at a grill) are flavour:
 * they come when Haru gets there, not as the beat starts (P2-129's pace rule).
 */
export const M17_INSTRUCTIONS: Readonly<Record<string, readonly string[]>> = {
  M17_040: [M17.lose],
  M17_080: [M17.lose],
  M17_190: [M17.lose],
  M17_210: [M17.lose],
  M17_120: [M17.lose, M17.exit],
  M17_330: [M17.fight],
  M17_332: [M17.fight],
  M17_334: [M17.fight],
  M17_336: [M17.fight],
  M17_337: [M17.fight],
  M17_338: [M17.fight],
  M17_340: [M17.fight],
  M17_350: [M17.fight],
  // P5-051: Ginko's bite lesson is an instruction like the dodge's and the lunge's (it ends when he is beaten).
  M17_360: [M17.fight],
  M17_380: [M17.fight],
  M17_390: [M17.fight],
  M17_400: [M17.fight],
  M17_140: [M17.deliver],
};

/** Reaction lines that play even when their beat is about to end (they are about now). */
const REACTIONS = new Set(['M17_090', 'M17_100', 'M17_110', 'M17_120', 'M17_150', 'M17_190', 'M17_250', 'M17_260', 'M17_280', 'M17_290', 'M17_340', 'M17_350', 'M17_360', 'M17_370', 'M17_400', 'M17_410', 'M17_440', 'M17_450', 'M17_460']);
/** The fight tutorial's events (the rival system's `mission:event`s): each plays Ginko's hint once a run. */
const TUTORIAL = new Set(['combat_start', 'combat_telegraph', 'dodge_ok', 'bite_hit', 'lunge_hit']);
/**
 * P5-051: the fight's own dialogues (its opening, the lesson, the tutorial and hurt reactions). Once he is beaten they are
 * stale: never queued again, and their lines still to come are refused, so his line follows the one on screen.
 */
const FIGHT_TALK = ['M17_telegraph', 'M17_dodge', 'M17_bite', 'M17_lunge', 'M17_hurt', 'M17_low'] as const;

const flat = (a: Vec3Tuple, b: Vec3Tuple): number => Math.hypot(a[0] - b[0], a[2] - b[2]);

/**
 * M17 director. Arcade (night, rain): the two Dobu-kai grunts tailing Haru from the start (P3-015 tail mode: his trail,
 * 3.9 and 4.6 m behind); notice (he walks 3 m with them behind him), lose (both `rival:lost`: a squeeze gap, a climb, a
 * balance line, a hide where they cannot follow), the taunts, the loss's lines and the optional's clock. Under the tracks:
 * the stall's three scraps (Take prompts: the pantry through `item:deliver`), the lines for the trains (`noise:window`),
 * the smoke (`hazard:zone`), the grills (near and burnt), the stall; the lane beat (past the stall on the floor), then
 * the ambush (a third grunt by the izakaya's crate seats: a stare down, then the fight), the fight's tutorial lines once each, the fight won
 * when he is beaten; the counter (a reach); the end talk with the bandana line.
 */
export function createM17Script(host: MissionScriptHost): MissionScript {
  const fileDefs = defsFromFile(m17Dialogue);
  registerDialogue(outroFor('M17', composeFinale(m17Dialogue)));
  const fightLines = composeFight(m17Dialogue);
  registerDialogue(fightLines.open);
  registerDialogue(fightLines.hint);
  const triggers = triggersOf(m17Dialogue);
  const barkIds = new Set(((m17Dialogue as { barks?: Array<{ id: string }> }).barks ?? []).map((b) => b.id));
  const known = new Set([...fileDefs.map((d) => d.id), FINALE_ID, FIGHT_OPEN_ID, FIGHT_HINT_ID]);
  const leads = leadsNow(instructionDialogues(fileDefs, M17_INSTRUCTIONS), () => host.current());
  const eta = new GoalEta();
  const instrOk = instructionAllowed(M17_INSTRUCTIONS, () => host.current());
  const given = new GivenInstructions(M17_INSTRUCTIONS);
  let noticeSaid = false;
  let openDone = false;
  /** When the ambush's opening lines started (P5-051: the lane's end counts from here). */
  let openAt: number | null = null;
  let crossedAt: number | null = null;
  /** P5-051: the line on screen and its dialogue (a story line is never cut when he is beaten). */
  let shown: { dialogue: string | null; line: string | null; end: number } | null = null;
  const offGiven = host.bus.on('dialogue:line', (e) => {
    shown = { dialogue: e.dialogue ?? null, line: e.line ?? null, end: host.elapsed() + (e.seconds ?? 0) };
    given.shown(e.line);
    if (openAt === null && crossedAt !== null && e.line !== undefined && e.line !== null && e.line === fightLines.open.lines[0]?.id) openAt = host.elapsed();
    if (e.line === NOTICE_LINE) noticeSaid = true;
    // P4-067: the lesson: each line lights its row of the control strip and puts its prompt on the step.
    const l = e.line ? LESSON[e.line] : undefined;
    if (l && cur === M17.fight) {
      host.bus.emit('combat:lesson', { row: l.row, ms: LESSON_ROW_MS });
      host.setHint?.(l.hint);
    }
  });
  /** P4-067: the lesson is over (its last line done, or `LESSON_MAX` s into the fight beat): he stops staring and fights. */
  let lessonOver = false;
  const endLesson = (): void => {
    if (lessonOver) return;
    lessonOver = true;
    host.holdRival?.(AMBUSH_ID, 0);
    host.setHint?.(null);
  };
  let beatenAt: number | null = null;
  let beatenDone = false;
  const offEnd = host.bus.on('dialogue:end', (e) => {
    if (shown && e.id === shown.dialogue) shown = null;
    if (e.id === FIGHT_OPEN_ID) openDone = true;
    if (e.id === BEATEN_ID) beatenDone = true;
    if (e.id === FIGHT_HINT_ID) endLesson();
  });
  const clear = beatClear(M17_INSTRUCTIONS, () => host.current(), () => eta.seconds(), undefined, () => eta.soon(), { given: (o) => given.has(o) });
  const leadIn = leadInFits(M17_INSTRUCTIONS, () => {
    const c = host.current();
    return c === M17.notice ? null : c;
  }, () => host.elapsed() - enteredAt);
  const fightTalk = new Set<string>([...FIGHT_TALK, FIGHT_OPEN_ID, FIGHT_HINT_ID]);
  const fightLineIds = new Set<string>(
    [...fileDefs.filter((d) => fightTalk.has(d.id)), fightLines.open, fightLines.hint].flatMap((d) => d.lines.map((l) => l.id ?? '')).filter((id) => id !== ''),
  );
  /** P5-051: he is beaten: the fight's talk is over (its waiting dialogues dropped, its next lines refused). */
  const fightOver = (): boolean => beatenAt !== null;
  const lineOk = (line: FilterLine, index: number, lines: readonly FilterLine[]): boolean => {
    if (fightOver() && line.id !== undefined && fightLineIds.has(line.id)) return false;
    return (line.id !== undefined && REACTIONS.has(line.id)) || (instrOk(line) && clear(line, index, lines) && leadIn(line, index, lines));
  };
  const allowedNow = lineAllowed(M17_LINE_OBJECTIVES, () => host.current());
  const queue = new DialogueQueue(host.dialogue, (id) => !(fightOver() && fightTalk.has(id)) && allowedNow(id), lineOk, { leads });
  /**
   * P5-051: a short story line of the mission is on screen and finishes before his beaten line (the runtime's cut rule: a
   * listed dialogue's line that is not an instruction is never cut). Haru's "Lunge! Take that!" (2 s) is one; Ginko's
   * lesson and tutorial lines are instructions and are cut. A story line with more than `STORY_FINISH_MAX` s left is cut
   * too (none can start in the fight: `LANE_TALK`), since he would be out of speaker range by its end.
   */
  const storyOnScreen = (): boolean => {
    const s = shown;
    if (!s || s.dialogue === null || !host.dialogue.active) return false;
    if (host.dialogue.currentId !== undefined && host.dialogue.currentId !== null && host.dialogue.currentId !== s.dialogue) return false;
    if (s.end - host.elapsed() > STORY_FINISH_MAX) return false;
    return Object.hasOwn(M17_LINE_OBJECTIVES, s.dialogue) && !(s.line !== null && Object.hasOwn(M17_INSTRUCTIONS, s.line));
  };
  /** P5-051: the hit that raised a tutorial event beat him (his health is down before the event): no lesson line for it. */
  const ambushDown = (): boolean => {
    const r = host.rivals?.().find((x) => x.id === AMBUSH_ID);
    return r !== undefined && !r.alive;
  };
  /** P5-051: he is stunned by a lunge (the finisher window: a bite or lunge now does double damage and may beat him). */
  const ambushStunned = (): boolean => host.rivals?.().find((x) => x.id === AMBUSH_ID)?.stunned === true;
  /**
   * P5-051: when the first lunge landed; its lines wait for the step (`stepLungeLine`) and while the stun holds. A
   * finisher in the stun beats him: the lines are dropped, so "Lunge! Take that!" never starts under his beaten line.
   */
  let lungeAt: number | null = null;

  let cur: string | null = null;
  let enteredAt = host.elapsed();
  let progressAt = enteredAt;
  const idleFired = new Set<string>();
  let regionDirty = true;
  let ready: string | null = null;
  const removers: Array<() => void> = [];
  const said = new Set<string>();
  // Arcade: how far Haru walked with the tail behind him, the rats that lost him, when the lose beat started and ended.
  let walked = 0;
  let lastFeet: Vec3Tuple | null = null;
  const lostBy = new Set<string>();
  let blocks = 0;
  let loseAt: number | null = null;
  let lostAt: number | null = null;
  let lastClose = -Infinity;
  /** P4-063: the way to lose them the lose step's marker shows now (null: the def's own, the vending slot). */
  let loseWay: string | null = null;
  // Under the tracks: the scraps (their kit and removers), the ambusher spawned this region load.
  let kit: ScrapKit | null = null;
  let ambushOff: (() => void) | null = null;
  const took = new Set<string>(STALL_SCRAPS.filter((s) => host.kept?.(KEEP.took(s.id)) === true).map((s) => s.id));

  const fire = (trigger: string, beat: number): void => {
    for (const id of triggers[trigger] ?? []) {
      if (!known.has(id)) continue;
      if (barkIds.has(id)) queue.bark(id);
      else queue.say(id, beat);
    }
  };
  const beatNow = (): number => BEAT_OF[cur ?? ''] ?? 0;
  const done = (id: string): boolean => host.done().includes(id);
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
  const tailing = (): boolean => ready === ARCADE_ID && !done(M17.lose) && lostBy.size < TAIL_IDS.length;

  if (!host.fresh && host.kept?.(KEEP.ran)) event(EV.retry);
  host.keep?.(KEEP.ran);

  const teardown = (): void => {
    for (const off of removers.splice(0)) off();
    ambushOff = null;
    kit?.dispose();
    kit = null;
    ready = null;
  };

  /** The arcade: the two grunts tailing from the west of the ramen front (none once the tail was lost). */
  const setupArcade = (): void => {
    teardown();
    ready = ARCADE_ID;
    lostBy.clear();
    walked = 0;
    lastFeet = null;
    if (!done(M17.lose) && host.spawnRivals) removers.push(host.spawnRivals(TAIL_SPAWNS));
  };

  /** One stall scrap: lying on the floor with a Take prompt; taken, it goes to the pantry (once a run, kept over restarts). */
  const addScrap = (s: (typeof STALL_SCRAPS)[number], k: ScrapKit): void => {
    const obj = k.place(s.id, s.pos, s.id === 'chicken_scrap' ? 0.6 : 0);
    const offObj = host.addObject(obj);
    let gone = false;
    removers.push(() => {
      if (!gone) offObj();
      gone = true;
    });
    removers.push(
      host.addInteractable({
        id: `m17_take_${s.id}`,
        kind: 'generic',
        pos: [s.pos[0], s.pos[1] + 0.01, s.pos[2]],
        radius: SCRAP_RADIUS,
        prompt: 'Take',
        anyFacing: true,
        needsFreeMouth: true,
        enabled: () => !took.has(s.id),
        use: () => {
          if (took.has(s.id)) return;
          took.add(s.id);
          host.keep?.(KEEP.took(s.id));
          if (!gone) offObj();
          gone = true;
          host.bus.emit('sfx:play', { id: 'sfx_rat_pickup', pos: [...s.pos] });
          // The pantry: the def's `ingredients` (on: 'deliver') take it once a run (the runtime keeps it over restarts).
          host.bus.emit('item:deliver', { id: s.id, at: STALL_AT });
          progressAt = host.elapsed();
          event(s.event, { id: s.id });
          if (STALL_SCRAPS.every((x) => took.has(x.id))) once(EV.tsukune);
        },
      }),
    );
  };

  /** Under the tracks: the scraps not taken yet; the ambusher when the fight is (still) to come. */
  const setupTracks = (): void => {
    teardown();
    ready = TRACKS_ID;
    kit = createScrapKit();
    for (const s of STALL_SCRAPS) if (!took.has(s.id)) addScrap(s, kit);
    if (done(M17.lane) && !done(M17.fight)) spawnAmbush(AMBUSH_RESTART_HOLD);
  };

  /**
   * The ambusher cuts him off: he stands and stares (`hold` s: the opening lines, then Ginko's first hint), then fights. A
   * restart at cp_fight has him there again with a shorter stare (the hint only).
   */
  const spawnAmbush = (hold: number): void => {
    if (ambushOff || !host.spawnRivals) return;
    const off = host.spawnRivals([{ ...AMBUSH_SPAWN, hold }]);
    ambushOff = off;
    removers.push(off);
    event(EV.cornered);
  };

  const enter = (id: string): void => {
    const beat = BEAT_OF[id] ?? 0;
    queue.dropBefore(beat);
    switch (id) {
      case M17.notice:
        if (host.fresh) fire('start', beat);
        fire('beat:1', beat);
        break;
      case M17.lose:
        // The tail is confirmed as the lose beat starts: Ginko names the Dobu-kai, then the gaps.
        loseAt = host.elapsed();
        host.emit(EV.tailConfirmed);
        fire(`event:${EV.tailConfirmed}`, beat);
        fire('beat:2', beat);
        break;
      case M17.exit:
        fire('beat:3', beat);
        break;
      case M17.lane:
        fire('beat:4', beat);
        break;
      case M17.fight:
        fire('beat:5', beat);
        // Ginko's first hint opens the fight (the opening lines played as the lane ended); the fight's own combat_start
        // (the first windup) then plays nothing more.
        said.add('combat_start');
        queue.say(FIGHT_HINT_ID, beat);
        break;
      case M17.deliver:
        fire('beat:6', beat);
        break;
      case M17.end:
        // The outro plays the composed end talk (with the bandana): the unlock is the runtime's on completion.
        queue.yieldStage(); // P7-190: the outro step: nothing more from our queue (the line on screen finishes)
        host.emit(EV.bandana);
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
    if (c) enter(c);
  };

  /** Both rats lost him: the lose beat is done (and under a minute from its start, the optional). */
  const onTailLost = (): void => {
    if (lostAt !== null) return;
    lostAt = host.elapsed();
    progressAt = lostAt;
    // The loss's lines belong to the exit beat that starts now (fired with the lose beat's number they were dropped at its end).
    const beat = BEAT_OF[M17.exit] ?? 3;
    host.emit(EV.tailLost);
    fire(`event:${EV.tailLost}`, beat);
    const sec = loseAt === null ? 0 : lostAt - loseAt;
    if (sec < FAST_LOSE.seconds) {
      // A raw event: the def's onEvent marks the optional (the runtime's own `mission` events never reach it).
      host.bus.emit('mission:event', { type: FAST_LOSE.id, data: { source: 'm17', sec: Number(sec.toFixed(1)) } });
      fire(`event:${EV.fastLose}`, beat);
    }
  };

  const offs = [
    host.bus.on('mission:event', (e) => {
      if (e.type === 'objective_start') {
        syncObjective();
        queue.step();
        return;
      }
      const data = (e.data ?? {}) as { source?: string; id?: string };
      if (data.source === 'mission') return;
      // The fight tutorial: the rival system's events, Ginko's hint once each.
      if (TUTORIAL.has(e.type) && ready === TRACKS_ID && cur === M17.fight) {
        // P5-051: once he is beaten the lesson is over: the beating blow's own reaction ("Lunge! Take that!") is never said,
        // so it cannot hold his line back or be cut by it.
        if (!said.has(e.type) && beatenAt === null) {
          said.add(e.type);
          if (e.type === 'lunge_hit') lungeAt = host.elapsed();
          else if (!ambushDown()) fire(`event:${e.type}`, beatNow());
        }
        return;
      }
      if (e.type === 'dobu_beaten' && data.id === AMBUSH_ID && ready === TRACKS_ID) {
        progressAt = host.elapsed();
        // He runs off; his "The boss will hear about this", Haru's brag and Ginko's "Deliver" close the fight beat (the
        // tutorial lines still waiting are stale now), then the delivery beat starts (`stepTracks`).
        // P5-051: urgent: his line is said as he turns to run (he flees at 2.8 m/s and is gone in 4 s, out of speaker range
        // in under 3 s), so nothing waits in front of it. A lesson line on screen is cut; a story line on screen (Haru's
        // "Lunge! Take that!", 2 s at most) finishes, its dialogue's other fight lines are refused, and his line follows it.
        beatenAt ??= host.elapsed();
        if (!said.has(e.type)) {
          said.add(e.type);
          queue.clear();
          if (!storyOnScreen()) host.dialogue.stop?.();
          fire(`event:${e.type}`, beatNow());
        }
      }
    }),
    host.bus.on('region:loaded', () => {
      regionDirty = true;
    }),
    host.bus.on('rival:lost', (e) => {
      if (ready !== ARCADE_ID || !(TAIL_IDS as readonly string[]).includes(e.id) || lostBy.has(e.id)) return;
      lostBy.add(e.id);
      progressAt = host.elapsed();
      if (lostBy.size === 1 && lostBy.size < TAIL_IDS.length) event(EV.tailLostOne, { id: e.id, why: e.why });
    }),
    host.bus.on('rival:blocked', (e) => {
      if (!tailing() || !(TAIL_IDS as readonly string[]).includes(e.id)) return;
      blocks++;
      if (e.why !== 'too_big') return;
      // The first rat stuck at a squeeze gap shouts after him; the second one curses the gap.
      if (!said.has(EV.squeezed)) once(EV.squeezed, { id: e.id, gap: e.gap });
      else once(EV.blockedGap, { id: e.id, gap: e.gap });
    }),
    host.bus.on('player:hide', (e) => {
      if (e.hidden && e.spot === 'hide_shutter_gap' && tailing()) once(EV.shutter);
    }),
    // The trains overhead (P3-008): the rumble's warning, the first window's teaching lines.
    host.bus.on('noise:window', (e) => {
      // P5-051: not during the fight (the lines would be dropped there): the first window after it teaches them.
      if (ready !== TRACKS_ID || cur === M17.fight) return;
      if (e.to === 'warning') once(EV.trainWarning, { zone: e.zone });
      if (e.to === 'window') once(EV.trainFirst, { zone: e.zone });
    }),
    host.bus.on('hazard:zone', (e) => {
      if (ready === TRACKS_ID && cur !== M17.fight && e.kind === 'smoke' && e.phase === 'enter') once(EV.smoke, { id: e.id });
    }),
    host.bus.on('player:hurt', (e) => {
      if (ready !== TRACKS_ID) return;
      if (e.source === 'heat') once(EV.heatHurt);
      if ((e.source.startsWith('bite:') || e.source.startsWith('lunge:')) && cur === M17.fight) {
        once(EV.hurtFirst, { pips: e.pips });
        if (e.pips === 1 && !e.knockout) once(EV.healthLow);
      }
    }),
  ];

  /** The arcade: the notice walk, the taunts, the bike rail, the shutter gap, a rat closing right in, the loss. */
  const stepArcade = (feet: Vec3Tuple): void => {
    const now = host.elapsed();
    if (lastFeet && flat(lastFeet, feet) < 1) walked += flat(lastFeet, feet);
    lastFeet = [...feet];
    // Noticed: he has walked a few meters with them behind him and said so ("Two rats behind me"), or they are already stuck.
    if (cur === M17.notice && ((walked >= NOTICE_WALK && (noticeSaid || now - enteredAt >= NOTICE_MAX)) || lostBy.size > 0 || blocks > 0)) {
      progressAt = now;
      host.complete(M17.notice);
    }
    const rats = host.rivals?.() ?? [];
    if (tailing()) {
      if (cur === M17.lose && loseAt !== null) {
        if (now - loseAt >= TAUNTS.first) once(EV.taunt1);
        if (now - loseAt >= TAUNTS.second) once(EV.taunt2);
      }
      if (feet[1] > BIKE_RAIL.y - 0.1 && feet[1] < BIKE_RAIL.y + 0.1 && feet[0] > BIKE_RAIL.x0 && feet[0] < BIKE_RAIL.x1 && Math.abs(feet[2] - BIKE_RAIL.z) < NEAR.bikeRail) once(EV.bike);
      if (flat(feet, SHUTTER_AT) < NEAR.shutter && feet[1] < 0.1) once(EV.shutter);
      // A rat right behind him that sees him, while he is still down on the floor: "They have you. Find a gap".
      // (Its gap along his trail, not the straight distance: walking back past them is not them closing in.)
      if (cur === M17.lose && feet[1] < 0.3 && now - lastClose >= COOLDOWN.close && rats.some((r) => r.mode === 'tail' && r.sees && (TAIL_IDS as readonly string[]).includes(r.id) && (r.tail?.gap ?? 9) < NEAR.tail && flat(r.pos, feet) < NEAR.tail)) {
        lastClose = now;
        event(EV.tailClose);
      }
    }
    // P4-063: the lose step's marker follows the nearest way to lose them (a vending slot by default), never the start corner.
    if (cur === M17.lose) {
      const w = loseWayFor(feet, loseWay);
      if (w.id !== loseWay) {
        loseWay = w.id;
        host.setMarker(w.at);
      }
    } else if (loseWay !== null) {
      loseWay = null;
      host.setMarker(null);
    }
    if (cur === M17.lose && lostBy.size >= TAIL_IDS.length) {
      onTailLost();
      host.complete(M17.lose);
    }
    if (lostAt !== null && now - lostAt >= TAUNTS.afterLost) once(EV.taunt3);
  };

  /** Under the tracks: the stall, the grills, the lane's end and the ambush, the barks of the cook and the drunk. */
  const stepTracks = (feet: Vec3Tuple): void => {
    if (flat(feet, YAKITORI_AT) <= NEAR.stall) once(EV.stall);
    for (const b of HEAT_BOXES) if (feet[1] < b.y1 && boxGap(feet, b) > 0 && boxGap(feet, b) <= NEAR.heat) once(EV.heatNear, { id: b.id });
    if (flat(feet, IZAKAYA_FRONT) <= NEAR.izakaya) once(EV.cookCall);
    if (flat(feet, BENCH_AT) <= NEAR.bench) once(EV.drunkCall);
    // Past the stall on the floor: the ambusher steps out and stares while his taunt and Haru's line play; the lane
    // beat ends with them (or after `FIGHT_OPEN_MAX` s), and the fight begins.
    const now = host.elapsed();
    if (cur === M17.lane && crossedAt === null && feet[0] >= LANE_LINE.x && feet[1] < LANE_LINE.floor) {
      crossedAt = now;
      progressAt = now;
      spawnAmbush(AMBUSH_HOLD);
      // The lane's flavour still waiting (the stall, a scrap) gives way: the ambush is now. Its lines carry the fight's beat.
      queue.dropBefore(Number.MAX_SAFE_INTEGER);
      queue.say(FIGHT_OPEN_ID, BEAT_OF[M17.fight] ?? 5);
    }
    const openOver = openDone || (openAt !== null && now - openAt >= FIGHT_OPEN_MAX) || (crossedAt !== null && now - crossedAt >= FIGHT_OPEN_CAP);
    if (cur === M17.lane && crossedAt !== null && openOver) {
      progressAt = now;
      host.complete(M17.lane);
    }
  };

  /**
   * P5-051: the first lunge's lines ("Lunge! Take that!", Ginko's rhythm) start once its stun is over (at most
   * `LUNGE_LINE_HOLD` s), or never when he was beaten meanwhile (the finisher): a story line cut by his urgent line is a
   * mission cut violation, and one left to finish holds his line back while he runs off.
   */
  const stepLungeLine = (): void => {
    if (lungeAt === null) return;
    if (beatenAt !== null || ambushDown() || cur !== M17.fight || ready !== TRACKS_ID) {
      lungeAt = null;
      return;
    }
    if (ambushStunned() && host.elapsed() - lungeAt < LUNGE_LINE_HOLD) return;
    lungeAt = null;
    fire('event:lunge_hit', beatNow());
  };

  /** The fight is won once his beaten lines are over (or `BEATEN_MAX` s after he ran): the delivery beat. */
  const stepFightEnd = (): void => {
    if (cur === M17.fight && !lessonOver && host.elapsed() - enteredAt >= LESSON_MAX) endLesson();
    if (cur !== M17.fight || beatenAt === null) return;
    if (beatenDone || host.elapsed() - beatenAt >= BEATEN_MAX) {
      progressAt = host.elapsed();
      host.complete(M17.fight);
    }
  };

  return {
    step(_dt: number): void {
      const now = host.elapsed();
      syncObjective();
      eta.update(host.goalGap?.() ?? null, now);
      const region = host.region();
      const feet = host.feet();
      if (feet && (regionDirty || ready !== region)) {
        regionDirty = false;
        if (region === ARCADE_ID) setupArcade();
        else if (region === TRACKS_ID) setupTracks();
        else if (ready !== null) teardown();
      }
      if (feet && ready === ARCADE_ID) stepArcade(feet);
      if (feet && ready === TRACKS_ID) stepTracks(feet);
      stepFightEnd();
      stepLungeLine();
      queue.step();
      if (cur === M17.lose && now - progressAt > IDLE_NUDGE && !queue.busy && !idleFired.has(cur)) {
        idleFired.add(cur);
        fire(`idle:${IDLE_NUDGE}`, beatNow());
      }
    },
    // P2-164: the stall's scraps come the moment the lane loads (stand-ins compiled with the region on a trip).
    arrivalFor: (region: string) => {
      if (region !== TRACKS_ID) return null;
      return {
        warm: (): { objects: Object3D[]; dispose(): void } => {
          const k = createScrapKit();
          return { objects: STALL_SCRAPS.map((s) => k.place(s.id, s.pos)), dispose: () => k.dispose() };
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
