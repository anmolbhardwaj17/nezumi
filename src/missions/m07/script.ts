import m07Dialogue from '../../data/dialogue/M07.json';
import type { Vec3Tuple } from '../../core/events';
import { COSMETIC_MAKERS, RatModel } from '../../actors/rat';
import type { CutsceneDef } from '../../narrative/cutscene';
import { setCutsceneEdit } from '../../narrative/cutsceneData';
import { defsFromFile, triggersOf } from '../../narrative/dialogueData';
import { beatClear, DialogueQueue, GivenInstructions, instructionAllowed, instructionDialogues, leadInFits, leadsNow, lineAllowed, type FilterLine } from '../../narrative/queue';
import { M07_CAGE, M07_TRAP } from '../../world/regions/ramen_kitchen/layout';
import { GoalEta } from '../runtime/eta';
import type { MissionScript, MissionScriptHost } from '../runtime/def';
import { BEAT_OF, CONNECTOR_ID, COOK_ID, COOK_SPAWN, COOLDOWN, DEN_ID, EV, FIND_RADIUS, HOME_HARU, HOME_KOBU, KITCHEN_ID, KOBU_AT, KOBU_ID, KOBU_YAW, M07, NEVER_SPOTTED, PAPER, SPOTTED_KEY, STRING, STRING_POS } from './data';
import { CageKit, cageColliders, GlueTrapKit, insideCage } from './traps';

/**
 * P4-074: the homecoming at Haru's nest (src/data/cutscenes/M07_home.json, M07's last objective): Obaa Miso scolds and hugs
 * Kobu, Ginko has the last word (M07_end). Both waited at the nest (`MissionDef.cast`), so every line is said in person.
 */
export const HOME_CUTSCENE = 'M07_home';
/** Haru's "Not one glance. We are professionals." and Kobu's question (M07_end_clean), when Kobu was never spotted. */
export const CLEAN_LINES = ['M07_300', 'M07_310'] as const;

/** The homecoming for this run: when Kobu was never spotted the last shot gets the clean lines too (and the time for them). */
export function homeForRun(def: CutsceneDef, clean: boolean): CutsceneDef {
  if (!clean) return def;
  const last = def.shots.length - 1;
  return {
    ...def,
    shots: def.shots.map((s, i) => (i === last ? { ...s, lines: [...(s.lines ?? []), ...CLEAN_LINES], duration: (s.duration ?? 0) + 5 } : s)),
  };
}

const ESCORTING = [M07.drain, M07.home] as const;
const AFTER_FREE = [M07.cage, M07.drain, M07.home] as const;

/**
 * P2-116: the objectives during which each M07.json dialogue may start. `M07_end` and `M07_end_clean` are played as the
 * composed finale (`M07_end_final`); they are listed so the table covers the file. The freed and disarmed reactions play
 * while their own beat is still current (the director finishes it after them), so the next beat's instruction is on time.
 */
export const M07_LINE_OBJECTIVES: Readonly<Record<string, readonly string[]>> = {
  M07_brief: [M07.pipe, M07.find],
  M07_stuck: [M07.free],
  M07_gnaw: [M07.free],
  M07_gnaw_stop: [M07.free],
  M07_paper_one: [M07.free],
  M07_paper_two: [M07.free],
  M07_freed: [M07.free],
  M07_cage: [M07.cage],
  M07_disarmed: [M07.cage],
  M07_escort: ESCORTING,
  M07_left: ESCORTING,
  M07_spotted: [M07.free, ...AFTER_FREE],
  M07_end: [M07.end],
  M07_end_clean: [M07.end],
  M07_idle: [M07.find],
  M07_listen: [M07.find],
};

/**
 * P2-116: M07's instruction lines and the objectives during which each may show: listen for the squeaks (the brief, which
 * also covers finding him), the cage and its string, and how the escort works (the drain and the walk home).
 */
export const M07_INSTRUCTIONS: Readonly<Record<string, readonly string[]>> = {
  M07_040: [M07.pipe, M07.find],
  // P4-084: the same words over the whisker line when Haru went up the pipe before Ginko said them at the pipe.
  M07_045: [M07.find],
  M07_140: [M07.cage],
  M07_190: [M07.drain, M07.home],
};

/** P6-051: lines the moment overtakes: the chewing advice and Kobu's reactions make way for the release and for "Too loud". */
export const M07_STALE_LINES = ['M07_gnaw', 'M07_paper_one', 'M07_paper_two'] as const;

/** Reaction lines that play even when their beat is about to end (they are about now): the noise warning, Kobu spotted. */
const REACTIONS = new Set(['M07_110', 'M07_230']);
/** A guard state that means he heard or saw something (the gnaw noise line). */
const WARY = new Set(['suspicious', 'investigate']);
/** How long (s) the director waits for a reaction (freed, disarmed) to finish before it ends the beat anyway. */
const REACTION_MAX = 8;
/** Kobu stands this far behind Haru when he is put into a region mid escort (the den after the pipe, a restart). */
const KOBU_BEHIND = 0.35;

/**
 * M07 director. In the den: Ginko's brief. In the kitchen: the night cook (`COOK_SPAWN`: the range with his back to the room,
 * then the island facing the trap), Kobu stuck on the glue trap behind the island (an escort spawned stuck; his squeaks and
 * the HUD squeak pill lead Haru to him) with the trap's paper backing as a gnawable (`PAPER`, 4.5 s); from beat 2 on the cage
 * over the drain (its colliders, its trigger string a gnawable). Chewing through the paper frees Kobu (`kobu_freed`, the
 * escort's free event), the string disarms the cage (`cage_disarmed`); walking into the armed cage snaps its door (a raw
 * `caught`). The drain opens with the cage disarmed and Kobu close behind (`travelGate`), Kobu is spawned again behind Haru
 * in the connector and the den, and the walk home ends when both stand at Haru's nest. An escort spotted by a guard
 * (`escort_spotted`, P2-030: a real sighting) loses the optional for the whole run (`host.keep`); at the end the finale
 * gets Haru's "Not one glance" when he never was.
 */
/** P4-084: Ginko's brief lines said in person beside the den pipe (`MissionDef.cast`): never played outside the den. */
const IN_PERSON_DEN = new Set(['M07_040']);

export function createM07Script(host: MissionScriptHost): MissionScript {
  setCutsceneEdit(HOME_CUTSCENE, null);
  const triggers = triggersOf(m07Dialogue);
  const fileDefs = defsFromFile(m07Dialogue);
  const known = new Set(fileDefs.map((d) => d.id));
  const leads = leadsNow(instructionDialogues(fileDefs, M07_INSTRUCTIONS), () => host.current());
  const eta = new GoalEta();
  const instrOk = instructionAllowed(M07_INSTRUCTIONS, () => host.current());
  const given = new GivenInstructions(M07_INSTRUCTIONS);
  /** P6-051: the dialogue on screen now: only a stale one is stopped for something that is about now, never the story's talk. */
  let inPlay: string | null = null;
  const offGiven = host.bus.on('dialogue:line', (e) => {
    given.shown(e.line);
    inPlay = e.dialogue ?? null;
  });
  const stopStale = (): void => {
    if (inPlay !== null && (M07_STALE_LINES as readonly string[]).includes(inPlay)) host.dialogue.stop?.();
  };
  const clear = beatClear(M07_INSTRUCTIONS, () => host.current(), () => eta.seconds(), undefined, () => eta.soon(), { given: (o) => given.has(o) });
  const leadIn = leadInFits(M07_INSTRUCTIONS, () => {
    const c = host.current();
    return c === M07.pipe ? null : c;
  }, () => host.elapsed() - enteredAt);
  // P4-084: the brief's last line ("Listen for his squeaks") is said in person by Ginko at the pipe: it plays only while Haru
  // is still in the den with her (up the pipe it is skipped, never said from an absent speaker).
  const inPerson = (line: FilterLine): boolean => !IN_PERSON_DEN.has(line.id ?? '') || host.region() === 'den';
  const lineOk = (line: FilterLine, index: number, lines: readonly FilterLine[]): boolean => inPerson(line) && ((line.id !== undefined && REACTIONS.has(line.id)) || (instrOk(line) && clear(line, index, lines) && leadIn(line, index, lines)));
  const queue = new DialogueQueue(host.dialogue, lineAllowed(M07_LINE_OBJECTIVES, () => host.current()), lineOk, { leads });

  // Kobu's look meshed now (about 0.4 s, under the mission's loading screen), so his spawn later does not mesh mid run; the
  // model itself is a stand-in a connector trip compiles with the kitchen (`arrivalFor`).
  const kobuWarm = new RatModel('kobu');
  kobuWarm.setCosmetic('tail', COSMETIC_MAKERS.bandage());

  let cur: string | null = null;
  let enteredAt = host.elapsed();
  const idleFired = new Set<string>();
  let regionDirty = true;
  let ready: string | null = null;
  const removers: Array<() => void> = [];
  let glue: GlueTrapKit | null = null;
  let cage: CageKit | null = null;
  let cageOff: Array<() => void> = [];
  let kobuOff: (() => void) | null = null;
  // Beat state.
  let gnawLines = false;
  let lastNoise = -Infinity;
  let lastBehind = -Infinity;
  let lastSpotted = -Infinity;
  /** A beat the director ends once its reaction lines are over (`id`, since when). */
  let finishing: { id: string; since: number } | null = null;
  let snapped = false;
  /** The string was chewed through this run (the beat ends a moment later, after Haru's line). */
  let disarmedHere = false;
  let cleanSent = false;
  let gnawingPaper = false;
  /** P6-051: the paper's steps Kobu has reacted to in this run. */
  let paperLines = 0;

  const fire = (trigger: string, beat: number): void => {
    for (const id of triggers[trigger] ?? []) if (known.has(id)) queue.say(id, beat);
  };
  const beatNow = (): number => BEAT_OF[cur ?? ''] ?? 0;
  const done = (id: string): boolean => host.done().includes(id);
  const spotted = (): boolean => host.kept?.(SPOTTED_KEY) === true;

  const removeCage = (): void => {
    for (const off of cageOff.splice(0)) off();
    cage?.dispose();
    cage = null;
  };

  const teardown = (): void => {
    for (const off of removers.splice(0)) off();
    kobuOff?.();
    kobuOff = null;
    glue?.dispose();
    glue = null;
    removeCage();
    ready = null;
  };

  /** Kobu in this region: stuck on the trap until freed; freed, behind Haru (a region load mid escort or a restart). */
  const spawnKobu = (): void => {
    if (!host.spawnEscort) return;
    kobuOff?.();
    const freed = done(M07.free);
    const feet = host.feet() ?? KOBU_AT;
    kobuOff = freed
      ? host.spawnEscort({ id: KOBU_ID, at: feet, yaw: 0, behind: KOBU_BEHIND, behindTurn: 1.0, freeOn: EV.freed })
      : host.spawnEscort({ id: KOBU_ID, at: KOBU_AT, yaw: KOBU_YAW, stuck: true, freeOn: EV.freed });
  };

  /** The cage over the drain (from beat 2 on): its colliders, and its string as a gnawable until it is cut. */
  const placeCage = (): void => {
    if (cage || ready !== KITCHEN_ID) return;
    cage = new CageKit([M07_CAGE.x, 0, M07_CAGE.z]);
    cageOff.push(host.addObject(cage.object));
    cageOff.push(host.addColliders?.(cageColliders(M07_CAGE.x, M07_CAGE.z, 'm07_cage', cage.specs), 'm07_cage') ?? (() => undefined));
    if (done(M07.cage)) cage.cut();
    else if (host.addGnawable) {
      cageOff.push(
        host.addGnawable({
          id: STRING.id,
          kind: 'string',
          prompt: 'Chew through the string',
          pos: STRING_POS,
          time: STRING.time,
          reach: STRING.reach,
          onStage: (s) => cage?.setStage(s),
          onDone: () => {
            disarmedHere = true;
            cage?.cut();
            host.emit(EV.disarmed);
            fire(`event:${EV.disarmed}`, beatNow());
            finishing = { id: M07.cage, since: host.elapsed() };
          },
        }),
      );
    }
  };

  /** The kitchen: the cook, the glue trap with Kobu (stuck, or freed and behind Haru), the paper, the cage from beat 2. */
  const setupKitchen = (): void => {
    teardown();
    ready = KITCHEN_ID;
    // The cook is not removed with the rest (as M02's): a catch ends the run from inside his own step; the next load clears him.
    host.spawnActors([COOK_SPAWN]);
    glue = new GlueTrapKit([M07_TRAP.x, 0, M07_TRAP.z], M07_TRAP.d);
    removers.push(host.addObject(glue.object));
    // Its top as a thin collider (cardboard): Kobu's feet stand on the glue, not 1.4 cm down in it with his legs hidden.
    removers.push(host.addColliders?.([{ shape: 'box', pos: [M07_TRAP.x, 0.007, M07_TRAP.z], half: [M07_TRAP.w / 2, 0.007, M07_TRAP.d / 2], tag: 'm07_glue', surface: 'cardboard' }], 'm07_glue') ?? (() => undefined));
    if (done(M07.free)) glue.setFreed();
    else if (host.addGnawable) {
      removers.push(
        host.addGnawable({
          id: PAPER.id,
          kind: 'paper',
          // P6-051: the reference case: the prompt says what it does, Kobu reacts (`gnaw:rescue`), the release is a beat.
          prompt: 'Free Kobu',
          rescue: { who: KOBU_ID },
          pos: PAPER.pos,
          time: PAPER.time,
          reach: PAPER.reach,
          onStage: (s) => {
            glue?.setStage(s);
            // Kobu feels it go: his two lines, once a run.
            if (paperLines < s) {
              paperLines = s;
              fire(`event:${s === 1 ? EV.paperOne : EV.paperTwo}`, beatNow());
            }
          },
          onDone: () => {
            glue?.setStage(3);
            host.bus.emit('sfx:play', { id: 'sfx_glue_trap_rip', pos: KOBU_AT });
            // The escort listens for this event and walks free. The gnawing advice still queued or playing is stale now:
            // his thanks plays right on the release.
            host.emit(EV.freed);
            queue.clear();
            stopStale();
            fire(`event:${EV.freed}`, beatNow());
            finishing = { id: M07.free, since: host.elapsed() };
          },
        }),
      );
    }
    spawnKobu();
    if (done(M07.find)) placeCage();
  };

  /** The connector and the den: Kobu behind Haru once he is free. */
  const setupOther = (region: string): void => {
    teardown();
    ready = region;
    // Home (the homecoming scene has its own Kobu): the escort is not spawned again.
    if (done(M07.free) && !done(M07.home)) spawnKobu();
  };

  const enter = (id: string): void => {
    const beat = BEAT_OF[id] ?? 0;
    queue.dropBefore(beat);
    switch (id) {
      case M07.pipe:
        if (host.fresh) fire('start', beat);
        break;
      case M07.find:
        // P4-084: "Listen for his squeaks" is said in person at the den pipe (M07_040); up the pipe before it, Ginko says it
        // over the whisker line (M07_045, handler).
        if (!given.has(M07.find)) fire(`event:${EV.listenUpPipe}`, beat);
        break;
      case M07.free:
        // Haru found him: Kobu's "My feet are stuck!" and the talk; the cage goes over the drain behind her now (Ginko's
        // brief said there is one by the drain; it is on it from here on, out of her view while she faces Kobu).
        fire('beat:2', beat);
        placeCage();
        break;
      case M07.cage:
        fire('beat:3', beat);
        break;
      case M07.drain:
        fire('beat:4', beat);
        break;
      case M07.end: {
        // The homecoming scene plays the closing lines with its own cast Kobu (the escort steps out); Haru's "Not one glance"
        // is added when Kobu was never spotted.
        queue.clear();
        kobuOff?.();
        kobuOff = null;
        const clean = !spotted();
        setCutsceneEdit(HOME_CUTSCENE, (def) => homeForRun(def, clean));
        if (clean && !cleanSent) {
          cleanSent = true;
          host.bus.emit('mission:event', { type: NEVER_SPOTTED, data: { source: 'm07' } });
        }
        break;
      }
    }
  };

  const syncObjective = (): void => {
    const c = host.current();
    if (c === cur) return;
    cur = c;
    enteredAt = host.elapsed();
    idleFired.clear();
    eta.update(null, enteredAt);
    if (c) enter(c);
  };

  const offs = [
    host.bus.on('mission:event', (e) => {
      if (e.type === 'objective_start') {
        syncObjective();
        queue.step();
      } else if (e.type === 'escort_spotted') {
        // P2-030: a real sighting of Kobu (the guard's alert came from him, or he was seen clearly beside Haru).
        host.keep?.(SPOTTED_KEY);
        host.emit(EV.spotted);
        const now = host.elapsed();
        if (now - lastSpotted >= COOLDOWN.noise) {
          lastSpotted = now;
          queue.clear();
          host.dialogue.stop?.();
          fire(`event:${EV.spotted}`, beatNow());
        }
      }
    }),
    host.bus.on('region:loaded', () => {
      regionDirty = true;
    }),
    host.bus.on('gnaw:progress', (e) => {
      if (e.id === PAPER.id) glue?.setTorn(e.progress);
    }),
    host.bus.on('player:mode', (e) => {
      // The first bite at the paper: Ginko's "Gnaw the backing, not the glue" (once a run).
      gnawingPaper = e.to === 'gnaw' && cur === M07.free;
      if (!gnawingPaper || gnawLines) return;
      gnawLines = true;
      host.emit(EV.gnawStart);
      fire(`event:${EV.gnawStart}`, beatNow());
    }),
    // The cook heard the gnawing: "Too loud. Stop. Wait for his back."
    host.bus.on('ai:state', (e) => {
      if (e.id !== COOK_ID || !WARY.has(e.to) || e.reason !== 'heard' || cur !== M07.free) return;
      const now = host.elapsed();
      host.emit(EV.gnawNoise, { to: e.to });
      if (now - lastNoise < COOLDOWN.noise) return;
      lastNoise = now;
      // P6-051: the warning is about now: it takes over from the advice and Kobu's reactions in the queue.
      queue.clear();
      stopStale();
      fire(`event:${EV.gnawNoise}`, beatNow());
    }),
    // Left behind on the way home: his squeak, and Ginko's "You are too far ahead".
    host.bus.on('escort:squeak', (e) => {
      if (e.reason !== 'behind' || (cur !== M07.drain && cur !== M07.home)) return;
      const now = host.elapsed();
      host.emit(EV.leftBehind);
      if (now - lastBehind < COOLDOWN.behind) return;
      lastBehind = now;
      fire(`event:${EV.leftBehind}`, beatNow());
    }),
  ];

  /** The armed cage snaps on a rat whose feet enter it: the door drops and the run fails with Caught. */
  const stepCage = (feet: Vec3Tuple | null, dt: number): void => {
    if (!cage) return;
    cage.step(dt);
    if (snapped || !feet || disarmedHere || done(M07.cage)) return;
    if (!insideCage(feet, M07_CAGE.x, M07_CAGE.z)) return;
    snapped = true;
    cage.snap();
    host.bus.emit('sfx:play', { id: 'sfx_cage_trap_slam', pos: [M07_CAGE.x, 0.1, M07_CAGE.z] });
    host.bus.emit('noise:emit', { kind: 'knock', pos: [M07_CAGE.x, 0.05, M07_CAGE.z], radius: 2.2, source: 'm07_cage' });
    host.emit(EV.snapped);
    host.bus.emit('mission:event', { type: 'caught', data: { source: 'm07', by: 'cage' } });
  };

  /** Home: both at Haru's nest. */
  const stepHome = (feet: Vec3Tuple | null): void => {
    if (cur !== M07.home || !feet) return;
    const nest = host.anchor('spawn_nest');
    const k = host.escort?.() ?? null;
    if (!nest) return;
    const haru = Math.hypot(feet[0] - nest[0], feet[2] - nest[2]);
    const kobu = k ? Math.hypot(k.pos[0] - nest[0], k.pos[2] - nest[2]) : 0;
    if (haru <= HOME_HARU && kobu <= HOME_KOBU) host.complete(M07.home);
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
        else if (region === DEN_ID || region === CONNECTOR_ID) setupOther(region);
        else if (ready !== null) teardown();
      }
      // Beat 1: found him (Haru within 0.35 m of the trap's middle, on the floor).
      if (cur === M07.find && feet && ready === KITCHEN_ID && Math.hypot(feet[0] - KOBU_AT[0], feet[2] - KOBU_AT[2]) < FIND_RADIUS && feet[1] < 0.1) host.complete(M07.find);
      if (ready === KITCHEN_ID) stepCage(feet, dt);
      glue?.step(dt);
      // A freed or disarmed beat ends once its reaction lines are over (the next beat's instruction is then on time).
      if (finishing && cur === finishing.id && ((!queue.busy && !host.dialogue.active && now - finishing.since > 0.4) || now - finishing.since > REACTION_MAX)) {
        const id = finishing.id;
        finishing = null;
        host.complete(id);
      } else if (finishing && cur !== finishing.id) finishing = null;
      stepHome(feet);
      queue.step();
      // Ginko's nudge for a player who has not found him after a while.
      if (cur === M07.find && now - enteredAt > 30 && !queue.busy && !idleFired.has('i30')) {
        idleFired.add('i30');
        fire('idle:30', beatNow());
      }
    },
    // P2-164: the cook, the traps and Kobu come the moment the kitchen loads: a connector trip builds and compiles them in
    // the background; Kobu's model is a stand-in for the den and the connector too.
    arrivalFor: (region: string) => {
      const warm = (withTraps: boolean): (() => { objects: import('three').Object3D[]; dispose(): void }) => () => {
        const g = withTraps ? new GlueTrapKit([0, 0, 0], M07_TRAP.d) : null;
        const c = withTraps ? new CageKit([0, 0, 0]) : null;
        const k = new RatModel('kobu');
        k.setCosmetic('tail', COSMETIC_MAKERS.bandage());
        const objects = [k.object, ...(g ? [g.object] : []), ...(c ? [c.object] : [])];
        return {
          objects,
          dispose: () => {
            g?.dispose();
            c?.dispose();
            k.dispose();
          },
        };
      };
      if (region === KITCHEN_ID) return { actors: [COOK_SPAWN], warm: warm(true) };
      if (region === DEN_ID && done(M07.free)) return { warm: warm(false) };
      return null;
    },
    dispose(): void {
      setCutsceneEdit(HOME_CUTSCENE, null);
      offGiven();
      for (const off of offs) off();
      queue.clear();
      host.setMarker(null);
      teardown();
      kobuWarm.dispose();
    },
  };
}
