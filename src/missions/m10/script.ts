import m10Dialogue from '../../data/dialogue/M10.json';
import type { Object3D } from 'three';
import type { Vec3Tuple } from '../../core/events';
import { RatModel } from '../../actors/rat';
import { CLAN, ClanMember, type ClanId } from '../../hub/clan';
import type { DialogueDef } from '../../narrative/dialogue';
import { defsFromFile, registerDialogue, triggersOf } from '../../narrative/dialogueData';
import { beatClear, DialogueQueue, GivenInstructions, instructionAllowed, instructionDialogues, leadInFits, leadsNow, lineAllowed, type FilterLine } from '../../narrative/queue';
import { STOVE } from '../../world/regions/den/layout';
import { GoalEta } from '../runtime/eta';
import type { MissionScript, MissionScriptHost } from '../runtime/def';
import { BEAT_OF, CONNECTOR_ID, COOK_ID, COOK_SEAT, COOK_SPAWN, COOLDOWN, DEN_ID, DISH_ID, EV, GINKO_AT, GRADE_A, GRADE_A_KEY, KITCHEN_ID, LAP, M10, MISO_AT, NOTICED_KEY, stepLook, TAKE, TETSU_AT, type LookState } from './data';
import { candleCollider, M10KitchenKit, m10Colliders } from './props';

/**
 * Dialogues the script composes from M10.json: the placeholder finale (the ceremony lines, then the closing pair; the
 * finale cutscene task replaces it), Obaa Miso's "Rice is ready" alone as beat 3's instruction (her "Salt a little" is the
 * season tip on the cooking card), and the three lines the cooking card shows (season and plate tips, the grade A line).
 */
export const FINALE_ID = 'M10_end_final';
/** P2-035: the Chapter 1 finale (src/data/cutscenes/CH1_end.json), M10's last objective. */
export const FINALE_CUTSCENE = 'CH1_end';
export const COMPOSED = { go: 'M10_cooking_go', season: 'M10_card_season', plate: 'M10_card_plate', grade: 'M10_card_grade' } as const;

export function composeLines(file: unknown): DialogueDef[] {
  const defs = new Map(defsFromFile(file).map((d) => [d.id, d]));
  const lines = (id: string): DialogueDef['lines'] => defs.get(id)?.lines ?? [];
  const pick = (dlg: string, lineId: string): DialogueDef['lines'] => lines(dlg).filter((l) => l.id === lineId);
  return [
    { id: FINALE_ID, lines: [...lines('M10_ceremony'), ...lines('M10_end')] },
    { id: COMPOSED.go, lines: pick('M10_cooking', 'M10_120') },
    { id: COMPOSED.season, lines: pick('M10_cooking', 'M10_130') },
    { id: COMPOSED.plate, lines: lines('M10_plate') },
    { id: COMPOSED.grade, lines: lines('M10_grade_A') },
  ];
}

const KITCHEN_BEATS = [M10.candle, M10.salt, M10.sake] as const;
/** Ginko's idle nudge ("Candle, sake, salt") is for a player lost on the first two; at the cook's cup it would only repeat. */
const NUDGED = [M10.candle, M10.salt] as const;

/**
 * P2-116: the objectives during which each M10.json dialogue may start. Reactions to taking a thing play while the next
 * objective is already up (the take finishes its objective at once). The card lines (`COMPOSED.season`, `plate`, `grade`)
 * show on the cooking card only; `M10_plate` and `M10_grade_A` are listed for the file but never queued.
 */
export const M10_LINE_OBJECTIVES: Readonly<Record<string, readonly string[]>> = {
  M10_brief: [M10.pipe],
  M10_candle: [M10.candle, M10.salt],
  M10_salt: [M10.salt, M10.sake],
  M10_cook: [M10.sake],
  M10_sake: [M10.sake, M10.home],
  M10_cooking: [M10.cook],
  [COMPOSED.go]: [M10.cook],
  M10_plate: [M10.cook],
  M10_den: [M10.mat],
  M10_ceremony: [M10.end],
  M10_mori_cut: [M10.end],
  M10_end: [M10.end],
  [FINALE_ID]: [M10.end],
  M10_never_cook: [M10.sake, M10.home],
  M10_idle: [...NUDGED],
  M10_grade_A: [M10.cook, M10.mat],
  M10_fell: [M10.sake],
  M10_stove: [M10.home, M10.cook],
};

/**
 * P2-116: M10's instruction lines: Ginko's list (candle, sake, salt) for the whole kitchen run, her "Just one drop" for the
 * cup, Miso's "Season it, then plate it" for the cook, "Go to Tetsu-san" for the walk to the mat, the idle nudge, and "He
 * saw you. Hide" while the cook is near.
 */
export const M10_INSTRUCTIONS: Readonly<Record<string, readonly string[]>> = {
  M10_030: [M10.pipe, ...KITCHEN_BEATS],
  M10_090: [M10.sake],
  M10_120: [M10.cook],
  M10_150: [M10.mat],
  M10_330: [...NUDGED],
  M10_350: [M10.sake],
};

/** Reaction lines that play even when their beat is about to end (they are about now). */
const REACTIONS = new Set(['M10_350', 'M10_360']);
const WARY = new Set(['suspicious', 'investigate', 'alert', 'search']);
/** The den's stove cook spot (the hub's `STOVE_SPOT`, in front of the stove east of Miso) and its reach. */
export const STOVE_COOK = { id: 'm10_stove', pos: [STOVE.cx + 0.17, 0.05, STOVE.cz + 0.36] as Vec3Tuple, radius: 0.28 } as const;
/** Seconds after the den arrival that beat 3 starts even if Miso's first stove line did not show. */
const STOVE_LINE_WAIT = 2.5;
/** Seconds of an objective without progress before Ginko's nudge. */
const IDLE_NUDGE = 35;

const clanSpec = (id: ClanId, at: { pos: Vec3Tuple; yaw: number }) => {
  const base = CLAN.find((c) => c.id === id);
  if (!base) throw new Error(`no clan member ${id}`);
  return { ...base, pos: at.pos, yaw: at.yaw };
};

/**
 * M10 director. Den: Ginko's brief by Tetsu's mat (Ginko on the mat in front of Haru, Obaa Miso at her stove; the hub's crate
 * lid lies over the drain, `den:plank`). Kitchen: the night cook drinking on his stool at counter B (`COOK_SPAWN` seated with
 * `seatGuard`; his cup, then a swivel round to the radio on the rack, then back: `stepLook`), the candle stub by the
 * clogs, the salt on the spice shelf, the sake at his cup: each a Take prompt (P2-171: in reach 0.2 m, a visible prompt).
 * The drain opens once the sake is taken. Den again: Miso's first stove line (`first_stove`), then the cook spot opens the
 * cooking minigame for the Sake Rice Ball (her season and plate tips on the card); Tetsu sits on his mat for the ceremony
 * (a placeholder talk the finale cutscene replaces). A grade A or S rice ball wins the optional (kept over restarts).
 */
export function createM10Script(host: MissionScriptHost): MissionScript {
  for (const d of composeLines(m10Dialogue)) registerDialogue(d);
  const triggers = triggersOf(m10Dialogue);
  const fileDefs = defsFromFile(m10Dialogue);
  const known = new Set([...fileDefs.map((d) => d.id), FINALE_ID, COMPOSED.go]);
  const leads = leadsNow(instructionDialogues(fileDefs, M10_INSTRUCTIONS), () => host.current());
  const eta = new GoalEta();
  const instrOk = instructionAllowed(M10_INSTRUCTIONS, () => host.current());
  const given = new GivenInstructions(M10_INSTRUCTIONS);
  const offGiven = host.bus.on('dialogue:line', (e) => given.shown(e.line));
  const clear = beatClear(M10_INSTRUCTIONS, () => host.current(), () => eta.seconds(), undefined, () => eta.soon(), { given: (o) => given.has(o) });
  const leadIn = leadInFits(M10_INSTRUCTIONS, () => {
    const c = host.current();
    return c === M10.pipe ? null : c;
  }, () => host.elapsed() - enteredAt);
  const lineOk = (line: FilterLine, index: number, lines: readonly FilterLine[]): boolean => (line.id !== undefined && REACTIONS.has(line.id)) || (instrOk(line) && clear(line, index, lines) && leadIn(line, index, lines));
  const queue = new DialogueQueue(host.dialogue, lineAllowed(M10_LINE_OBJECTIVES, () => host.current()), lineOk, { leads });

  // The clan's looks meshed now (under the mission's loading screen), so their spawns later do not mesh mid run.
  const clanWarm = (['ginko', 'miso', 'tetsu'] as const).map((id) => new RatModel(id));

  let cur: string | null = null;
  let enteredAt = host.elapsed();
  let progressAt = enteredAt;
  const idleFired = new Set<string>();
  let regionDirty = true;
  let ready: string | null = null;
  const removers: Array<() => void> = [];
  let kit: M10KitchenKit | null = null;
  let candleOff: (() => void) | null = null;
  const clan: ClanMember[] = [];
  let tetsu: ClanMember | null = null;
  let look: LookState = { phase: 'cup', t: 0 };
  let seatSent = '';
  let lastSeen = -Infinity;
  let cooking = false;
  let denSince: number | null = null;
  let stoveLineUp = false;
  let stoveSent = false;

  const fire = (trigger: string, beat: number): void => {
    for (const id of triggers[trigger] ?? []) if (known.has(id)) queue.say(id, beat);
  };
  const beatNow = (): number => BEAT_OF[cur ?? ''] ?? 0;
  const done = (id: string): boolean => host.done().includes(id);

  /** Collider removers of the clan members (their boxes go with them: the finale's cameras look across the mat). */
  const clanColliders: Array<() => void> = [];
  const removeClan = (): void => {
    for (const c of clan.splice(0)) c.dispose();
    for (const off of clanColliders.splice(0)) off();
    tetsu = null;
  };

  const teardown = (): void => {
    for (const off of removers.splice(0)) off();
    candleOff?.();
    candleOff = null;
    kit?.dispose();
    kit = null;
    removeClan();
    ready = null;
    seatSent = '';
  };

  /** Puts a clan member in the den with a solid box round the body (Haru walks round them). */
  const addClan = (id: ClanId, at: { pos: Vec3Tuple; yaw: number }): ClanMember => {
    const m = new ClanMember(clanSpec(id, at));
    clan.push(m);
    removers.push(host.addObject(m.object));
    clanColliders.push(host.addColliders?.([m.collider()], `m10_clan_${id}`) ?? (() => undefined));
    return m;
  };

  const placeTetsu = (): void => {
    if (tetsu || ready !== DEN_ID) return;
    tetsu = addClan('tetsu', TETSU_AT);
  };

  /** A Take prompt for one of the three things; `then` runs when Haru takes it. */
  const takeSpot = (t: (typeof TAKE)[keyof typeof TAKE], objective: string, then: () => void): void => {
    if (done(objective)) return;
    let taken = false;
    removers.push(
      host.addInteractable({
        id: t.id,
        // 'generic': a 'pickup' is a carried prop's (the player takes it into the mouth); these go into Haru's keeping.
        kind: 'generic',
        pos: t.pos,
        radius: t.radius,
        prompt: t.prompt,
        anyFacing: true,
        enabled: () => !taken && cur === objective,
        use: () => {
          if (taken || cur !== objective) return;
          taken = true;
          progressAt = host.elapsed();
          then();
          host.complete(objective);
        },
      }),
    );
  };

  const setupKitchen = (): void => {
    teardown();
    ready = KITCHEN_ID;
    // The cook is not removed with the rest (as M02's): a catch ends the run from inside his own step; the next load clears him.
    host.spawnActors([COOK_SPAWN]);
    host.seatGuard?.(COOK_ID, COOK_SEAT);
    look = { phase: 'cup', t: 0 };
    kit = new M10KitchenKit();
    removers.push(host.addObject(kit.object));
    removers.push(host.addColliders?.(m10Colliders('m10_set'), 'm10_set') ?? (() => undefined));
    if (done(M10.candle)) kit.setCandleTaken(true);
    else candleOff = host.addColliders?.(candleCollider('m10_candle'), 'm10_candle') ?? null;
    takeSpot(TAKE.candle, M10.candle, () => {
      kit?.setCandleTaken(true);
      candleOff?.();
      candleOff = null;
      host.emit(EV.candle);
      fire(`event:${EV.candle}`, beatNow());
    });
    takeSpot(TAKE.salt, M10.salt, () => {
      host.emit(EV.salt);
      fire(`event:${EV.salt}`, beatNow());
    });
    takeSpot(TAKE.sake, M10.sake, () => {
      host.emit(EV.sake);
      fire(`event:${EV.sake}`, beatNow());
      if (!host.kept?.(NOTICED_KEY)) {
        host.emit(EV.neverNoticed);
        fire(`event:${EV.neverNoticed}`, beatNow());
      }
    });
  };

  const setupDen = (): void => {
    teardown();
    ready = DEN_ID;
    // The clan laid the hub's crate lids over the drain for the evening (P2-144 `den:plank`): the way to the kitchen pipe.
    host.bus.emit('den:plank', { on: true });
    removers.push(() => host.bus.emit('den:plank', { on: false }));
    addClan('ginko', GINKO_AT);
    addClan('miso', MISO_AT);
    if (done(M10.cook)) placeTetsu();
    removers.push(
      host.addInteractable({
        id: STOVE_COOK.id,
        kind: 'generic',
        pos: STOVE_COOK.pos,
        radius: STOVE_COOK.radius,
        prompt: 'Cook',
        anyFacing: true,
        enabled: () => cur === M10.cook && !cooking && !host.dialogue.active && !queue.busy && host.openCooking !== undefined,
        use: () => openStove(),
      }),
    );
  };

  const setupOther = (region: string): void => {
    teardown();
    ready = region;
  };

  /** The cook spot: the minigame for the Sake Rice Ball, Miso's season and plate tips and her grade A line on its card. */
  const openStove = (): void => {
    if (cooking || cur !== M10.cook || !host.openCooking) return;
    cooking = host.openCooking(DISH_ID, {
      tipLines: { season: COMPOSED.season, plate: COMPOSED.plate },
      gradeLines: { S: COMPOSED.grade, A: COMPOSED.grade },
      onTip: (kind) => {
        if (kind === 'plate') host.emit(EV.tipPlate);
      },
      onDone: (r) => {
        cooking = false;
        if (r && (r.grade === 'S' || r.grade === 'A')) {
          host.keep?.(GRADE_A_KEY);
          host.emit(EV.gradeA, { grade: r.grade });
        }
      },
    });
  };

  const enter = (id: string): void => {
    const beat = BEAT_OF[id] ?? 0;
    queue.dropBefore(beat);
    switch (id) {
      case M10.pipe:
        if (host.fresh) fire('start', beat);
        break;
      case M10.sake:
        fire('beat:2', beat);
        break;
      case M10.cook:
        // Miso's first stove line is on screen (or just went by): her "Rice is ready" follows it.
        queue.say(COMPOSED.go, beat);
        break;
      case M10.mat:
        placeTetsu();
        fire('beat:4', beat);
        break;
      case M10.end:
        // The finale cutscene (CH1_end) plays the ceremony and closing lines.
        queue.clear();
        host.emit(EV.ceremony);
        if (host.kept?.(GRADE_A_KEY)) host.bus.emit('mission:event', { type: GRADE_A, data: { source: 'm10' } });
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

  const offs = [
    host.bus.on('mission:event', (e) => {
      if (e.type === 'objective_start') {
        syncObjective();
        queue.step();
      } else if (e.type === 'detected' && cur === M10.sake) {
        // "He saw you. Hide, wait, then try again."
        const now = host.elapsed();
        if (now - lastSeen < COOLDOWN.seen) return;
        lastSeen = now;
        queue.clear();
        host.dialogue.stop?.();
        fire('event:detected', beatNow());
      }
    }),
    host.bus.on('region:loaded', () => {
      regionDirty = true;
    }),
    host.bus.on('ai:state', (e) => {
      if (e.id === COOK_ID && WARY.has(e.to)) host.keep?.(NOTICED_KEY);
    }),
    host.bus.on('dialogue:line', (e) => {
      if (e.line === 'M10_360') stoveLineUp = true;
    }),
    // P2-035: the finale cutscene brings its own cast round Tetsu's mat (the clan of this run steps out for it).
    host.bus.on('cutscene:start', (e) => {
      if (e.id !== FINALE_CUTSCENE) return;
      queue.clear();
      removeClan();
    }),
  ];

  /** The cook's drinking cycle while he sits: his cup, a swivel round to the radio, back. Resent only when it changes. */
  const stepCook = (dt: number): void => {
    const g = host.guards().find((x) => x.id === COOK_ID);
    if (!g || !g.seated) {
      look = { phase: 'cup', t: 0 };
      return;
    }
    const r = stepLook(look, g.bodyYaw, dt);
    look = r.state;
    const lap = look.phase === 'out' || look.phase === 'away';
    const key = `${r.yaw.toFixed(3)}|${lap}`;
    if (key === seatSent) return;
    seatSent = key;
    host.seatGuard?.(COOK_ID, { ...COOK_SEAT, yaw: r.yaw, ...(lap ? LAP : {}) });
  };

  /** Beat 3 starts in the den: Miso's first stove line, then (with it on screen) the cook objective. */
  const stepHome = (): void => {
    if (cur !== M10.home || ready !== DEN_ID) return;
    const now = host.elapsed();
    denSince ??= now;
    if (!stoveSent) {
      stoveSent = true;
      host.emit(EV.firstStove);
      fire(`event:${EV.firstStove}`, beatNow());
    }
    if (stoveLineUp || now - denSince > STOVE_LINE_WAIT) host.complete(M10.home);
  };

  return {
    step(dt: number): void {
      const now = host.elapsed();
      syncObjective();
      eta.update(host.goalGap?.() ?? null, now);
      const region = host.region();
      const feet = host.feet();
      if (feet && (regionDirty || ready !== region)) {
        regionDirty = false;
        if (region === KITCHEN_ID) setupKitchen();
        else if (region === DEN_ID) setupDen();
        else if (region === CONNECTOR_ID) setupOther(region);
        else if (ready !== null) teardown();
      }
      if (ready === KITCHEN_ID) stepCook(dt);
      if (ready === DEN_ID) for (const c of clan) c.step(dt, feet);
      stepHome();
      queue.step();
      // Ginko's nudge for a player who has not taken the next thing in a while.
      if (cur && (NUDGED as readonly string[]).includes(cur) && now - progressAt > IDLE_NUDGE && !queue.busy && !idleFired.has(cur)) {
        idleFired.add(cur);
        fire(`idle:${IDLE_NUDGE}`, beatNow());
      }
    },
    // P2-164: the cook and the kitchen set come the moment the kitchen loads, the clan the moment the den does: a connector
    // trip builds and compiles them in the background.
    arrivalFor: (region: string) => {
      if (region === KITCHEN_ID) {
        return {
          actors: [COOK_SPAWN],
          warm: () => {
            const k = new M10KitchenKit();
            return { objects: [k.object] as Object3D[], dispose: () => k.dispose() };
          },
        };
      }
      if (region === DEN_ID) {
        return {
          warm: () => {
            const ms = (['ginko', 'miso', 'tetsu'] as const).map((id) => new ClanMember(clanSpec(id, id === 'ginko' ? GINKO_AT : id === 'miso' ? MISO_AT : TETSU_AT)));
            return { objects: ms.map((m) => m.object), dispose: () => ms.forEach((m) => m.dispose()) };
          },
        };
      }
      return null;
    },
    dispose(): void {
      offGiven();
      for (const off of offs) off();
      queue.clear();
      host.setMarker(null);
      teardown();
      for (const m of clanWarm) m.dispose();
    },
  };
}
