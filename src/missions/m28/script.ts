import m28Dialogue from '../../data/dialogue/M28.json';
import type { Object3D } from 'three';
import type { Vec3Tuple } from '../../core/events';
import type { CutsceneDef } from '../../narrative/cutscene';
import { setCutsceneEdit } from '../../narrative/cutsceneData';
import { defsFromFile, triggersOf } from '../../narrative/dialogueData';
import { DialogueQueue, lineAllowed } from '../../narrative/queue';
import type { Interactable } from '../../systems/interact';
import { makePupCarry, type PupCarry } from '../../actors/pup/pupCarry';
import { PupActor } from '../../actors/pup/pup';
import { PUP_LOOKS } from '../../actors/pup/pupEscort';
import { PUP_BELLY_Y, TRENCH } from '../../world/regions/den/layout';
import type { MissionScript, MissionScriptHost } from '../runtime/def';
import { createBoards, type BoardKit } from './boards';
import { createCurrentFx, type CurrentFx } from './current';
import {
  BEAT_OF,
  CLOCK_SECONDS,
  CRY_EVERY,
  DEN_ID,
  DRAIN,
  END_LINES,
  EV,
  FLOOD,
  FLOOD_CUTSCENE,
  FLOOD_SPARE,
  floodLevel,
  GRATE_AT,
  IDLE_NUDGE,
  KEEP,
  LAST_PUP_AT,
  M28,
  MOVED,
  PUP_COLD_AFTER,
  PUP_DRAFT,
  PUP_OBJECTIVES,
  PUP_PREFIX,
  PUP_SPOTS,
  queueBeat,
  SAVED_AT,
  SHRINE_DELIVER,
  SHRINE_RADIUS,
  SHRINE_TOP,
  SPARE_LINE,
  SPARE_SECONDS,
  STAMINA_LOW_AFTER,
  VAN_AFTER,
  VAN_HOLD,
} from './data';

/**
 * P4-033: the flood scene of this run. With the optional earned old Tetsu's "Thirty seconds to spare. It still was not
 * enough." goes in before his closing narration (the shot that plays `END_LINES`); else the file as it is.
 */
export function withSpareLine(def: CutsceneDef): CutsceneDef {
  return {
    ...def,
    shots: def.shots.map((sh) => {
      const lines = sh.lines ?? [];
      const at = lines.indexOf(END_LINES[0]);
      if (at < 0 || lines.includes(SPARE_LINE)) return sh;
      return { ...sh, lines: [...lines.slice(0, at), SPARE_LINE, ...lines.slice(at)] };
    }),
  };
}

const PUPS = [M28.pup1, M28.pup2, M28.pup3] as const;
const PLAY = [...PUPS, M28.drain, M28.last] as const;

/**
 * P2-116: the objectives during which each M28.json dialogue may start. The opening and the clock under the first pup; each
 * saved pup's line as the next objective starts; the kitten, the drain and the van in beat 3; the choice with the last pup;
 * the basket's lines and the end in the flood scene (the cutscene plays them by line).
 */
export const M28_LINE_OBJECTIVES: Readonly<Record<string, readonly string[]>> = {
  M28_open: [M28.pup1],
  M28_clock: [M28.pup1],
  M28_optional: [M28.pup1, M28.pup2],
  M28_half: [...PLAY],
  M28_swim: [...PLAY],
  M28_stamina: [...PLAY],
  M28_pup1: [M28.pup2],
  M28_pup2: [M28.pup3],
  M28_pup3: [M28.drain],
  M28_kitten: [M28.drain],
  M28_drain: [M28.drain],
  M28_van: [M28.drain, M28.last],
  M28_choice: [M28.last],
  M28_caught: [...PLAY],
  M28_retry: [...PLAY],
  M28_idle: [...PLAY],
  M28_basket: [M28.end],
  M28_end: [M28.end],
  M28_optional_done: [M28.end],
};

const flat = (a: readonly number[], b: readonly number[]): number => Math.hypot((a[0] ?? 0) - (b[0] ?? 0), (a[2] ?? 0) - (b[2] ?? 0));
const isPup = (id: string | null | undefined): id is string => typeof id === 'string' && id.startsWith(PUP_PREFIX);

/**
 * P4-078: stand-ins of what the script lays in the den right after any load (the flood boards, the drain's foam and the four
 * pups as carry props), for `MissionDef.runtimeActors` (`ActorStandIns`): drawn in the den load's warm up and held, so the
 * set up after the card compiles no programs. Before this the fresh start's set up compiled 8 programs in one frame (50 to
 * 83 ms alone, over 100 ms under load: spawn_hitch_m28). P2-164's `arrivalFor` only reached connector trips.
 */
export function m28DenWarm(): { objects: Object3D[]; dispose(): void } {
  const b = createBoards();
  const fx = createCurrentFx();
  const pups = PUP_SPOTS.map((s) => makePupCarry(`${s.id}_warm`, s.at, s.yaw, s.look));
  return {
    objects: [b.object, fx.object, ...pups.map((p) => p.spec.mesh)],
    dispose: () => {
      b.dispose();
      fx.dispose();
      for (const p of pups) p.dispose();
    },
  };
}

/**
 * M28 director (P4-032). The den thirty years ago on the flood night: the water rises on the mission's clock (the timer
 * objective `m28_flood`, 4:30; the den's `risingWater` driven by the bus `water:rise` from the clock, so a checkpoint restart
 * has that checkpoint's level). The den's nest pups are taken out (its staging); four pups lie round the den as carry props
 * that float once the water reaches them (`PropSpec.floats`); the young clan's flood boards lead out of the water onto the
 * shrine dais, over the matchbox chest and onto Miso's pantry. A pup set down on the dais (its deliver spot) sleeps there.
 * After the third: the kitten cries through the grate, young Tetsu tries the drain (its current pours in faster than he can
 * swim), the dogcatcher's van pulls up over the grate (its engine, a headlight pass through the bars). Beat 4: the last pup
 * swept into the water by the drain; saved, the flood clock stops (the water holds where it was) and the flood scene plays
 * (the cutscene M28_flood, P4-033: the den grate, the dogcatcher taking the basket in the alley, young Tetsu on the dais).
 */
export function createM28Script(host: MissionScriptHost): MissionScript {
  const fileDefs = defsFromFile(m28Dialogue);
  const triggers = triggersOf(m28Dialogue);
  const barkIds = new Set(((m28Dialogue as { barks?: Array<{ id: string }> }).barks ?? []).map((b) => b.id));
  const known = new Set([...fileDefs.map((d) => d.id), ...barkIds]);
  let spare = host.kept?.(KEEP.spare) === true;
  // P4-033: the flood scene reads the run's spare when it loads (the delivery that earns it comes before).
  setCutsceneEdit(FLOOD_CUTSCENE, (def) => (spare ? withSpareLine(def) : def));
  const queue = new DialogueQueue(host.dialogue, lineAllowed(M28_LINE_OBJECTIVES, () => host.current()));

  let cur: string | null = null;
  let progressAt = host.elapsed();
  let idleFired = false;
  let kittenIdleFired = false;
  let ready = false;
  let regionDirty = true;
  const said = new Set<string>();
  const removers: Array<() => void> = [];
  let boards: BoardKit | null = null;
  let currentFx: CurrentFx | null = null;
  /** Pups lying in the den (or in the mouth), by prop id; saved pups asleep on the dais. */
  const lying = new Map<string, { pc: PupCarry; off: () => void }>();
  const saved: Array<{ actor: PupActor; off: () => void }> = [];
  let movedFrom: Vec3Tuple | null = null;
  let resyncAt = 0;
  // Swimming: since when (continuous), and a pup's time in the water in the mouth.
  let swimSince: number | null = null;
  let carriedWetFor = 0;
  let carriedWetId: string | null = null;
  // Beat 3: the cry's next mew, the time in the current, when the try was made, the van.
  let cryAt: number | null = null;
  let currentFor = 0;
  let triedAt: number | null = null;
  let vanAt: number | null = null;
  let lastStep = host.elapsed();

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
  const savedCount = (): number => PUP_OBJECTIVES.filter((id) => done(id)).length;
  const isPupObjective = (id: string | null): boolean => id !== null && (PUP_OBJECTIVES as readonly string[]).includes(id);
  /** P4-033: where the flood clock stopped (the fourth pup set down): the water holds there (the flood scene's den too). */
  let stoppedAt: number | null = null;
  /** Seconds the flood clock has run (its timer objective's), where it stopped, or the whole clock. */
  const clockT = (): number => {
    const left = host.timerLeft?.(M28.flood);
    return left === null || left === undefined ? (stoppedAt ?? CLOCK_SECONDS) : CLOCK_SECONDS - left;
  };
  const level = (): number => floodLevel(clockT());
  const pupInMouth = (): string | null => {
    const c = host.carrying?.() ?? null;
    return isPup(c) ? c : null;
  };
  let finished: string | null = null;
  const finish = (id: string): void => {
    if (finished === id || cur !== id) return;
    finished = id;
    host.complete(id);
  };
  const event = (type: string, data?: Record<string, unknown>, o: { barks?: boolean } = {}): void => {
    host.emit(type, data);
    fire(`event:${type}`, beatNow(), o);
  };
  const once = (type: string, data?: Record<string, unknown>, o: { barks?: boolean } = {}): void => {
    if (said.has(type)) return;
    said.add(type);
    event(type, data, o);
  };

  // A restart is after a fail (the flood clock ran out, or he drowned): "The water took them. Again!", then "Hold on".
  if (!host.fresh && host.kept?.(KEEP.ran)) {
    event(EV.failed);
    event(EV.retry);
  }
  host.keep?.(KEEP.ran);

  /** A pup asleep on the dais (the n-th saved, 0 based). */
  const sleepOnDais = (n: number): void => {
    const at = SAVED_AT[Math.min(n, SAVED_AT.length - 1)] as Vec3Tuple;
    const look = PUP_LOOKS[(PUP_SPOTS[n]?.look ?? n) % PUP_LOOKS.length] ?? {};
    // `pos` is the belly on the surface it lies on (the den's sleepers: PUP_BELLY_Y over their nests).
    const actor = new PupActor({ id: `m28_saved_${n}`, pos: [at[0], at[1] + PUP_BELLY_Y, at[2]], yaw: 2.6 + n * 0.9, look: { ...look } }, null);
    const off = host.addObject(actor.object);
    saved.push({ actor, off });
  };

  /** A pup lying at `at` (feet on the surface under it); `afloat`: in the water at the surface. */
  const layPup = (id: string, at: Vec3Tuple, yaw: number, look: number): void => {
    const pc = makePupCarry(id, at, yaw, look);
    pc.spec.floats = { draft: PUP_DRAFT };
    const off = host.addProps([pc.spec]);
    lying.set(id, { pc, off });
  };
  const removePup = (id: string): void => {
    const p = lying.get(id);
    if (!p) return;
    p.off();
    p.pc.dispose();
    lying.delete(id);
  };

  const teardown = (): void => {
    for (const off of removers.splice(0)) off();
    for (const id of [...lying.keys()]) removePup(id);
    for (const s of saved.splice(0)) {
      s.off();
      s.actor.dispose();
    }
    boards?.dispose();
    boards = null;
    currentFx?.dispose();
    currentFx = null;
    ready = false;
    host.setMarker(null);
    host.removeWater?.(DRAIN.id);
  };

  /** The water at the clock's level now (a checkpoint restart: that checkpoint's), rising with the clock. */
  const syncWater = (): void => {
    if (host.timerLeft?.(M28.flood) === null || host.timerLeft?.(M28.flood) === undefined) host.bus.emit('water:rise', { hold: level() });
    else host.bus.emit('water:rise', { rise: { ...FLOOD }, t: clockT() });
    resyncAt = host.elapsed() + 5;
  };

  /** The drain's current at the mouth: deep as the trench plus the flood, pouring north into the den. */
  const setCurrent = (): void => {
    host.setWater?.({ id: DRAIN.id, shape: { kind: 'box', min: [...DRAIN.box.min], max: [...DRAIN.box.max] }, floorY: -TRENCH.depth, depth: level() + TRENCH.depth, dir: [0, -1], strength: DRAIN.strength });
  };

  /** The den on the flood night: the nest pups out, the boards, the pups (saved ones asleep on the dais), the spot, the water. */
  const setup = (): void => {
    teardown();
    ready = true;
    host.stageRegion?.({ nestPups: false });
    boards = createBoards();
    removers.push(host.addObject(boards.object));
    removers.push(host.addColliders?.(boards.colliders(), 'm28_boards') ?? (() => undefined));
    currentFx = createCurrentFx();
    removers.push(host.addObject(currentFx.object));
    const n = savedCount();
    for (let i = 0; i < n; i++) sleepOnDais(i);
    const beat4 = done(M28.drain);
    for (let i = n; i < PUP_SPOTS.length; i++) {
      const s = PUP_SPOTS[i];
      if (!s) continue;
      // From beat 4 on the last pup is in the water by the drain.
      if (beat4) layPup(s.id, [LAST_PUP_AT[0], level() - PUP_DRAFT, LAST_PUP_AT[2]], s.yaw, s.look);
      else layPup(s.id, s.at, s.yaw, s.look);
    }
    const spot: Interactable = {
      id: SHRINE_DELIVER,
      kind: 'deliver',
      pos: SHRINE_TOP,
      radius: SHRINE_RADIUS,
      prompt: 'Set the pup down',
      acceptsCarry: true,
      needsCarry: true,
      anyFacing: true,
      enabled: () => pupInMouth() !== null && isPupObjective(host.current()),
    };
    removers.push(host.addInteractable(spot));
    syncWater();
    setCurrent();
  };

  /** Beat 4: the last pup (unless it is in the mouth) swept into the water toward the drain's mouth. */
  const sweepLastPup = (): void => {
    if (pupInMouth()) return;
    const id = [...lying.keys()][0];
    if (!id) return;
    const s = PUP_SPOTS.find((p) => p.id === id);
    removePup(id);
    layPup(id, [LAST_PUP_AT[0], level() - PUP_DRAFT, LAST_PUP_AT[2]], s?.yaw ?? 0, s?.look ?? 3);
    host.bus.emit('sfx:play', { id: 'sfx_water_swept', pos: [LAST_PUP_AT[0], level(), LAST_PUP_AT[2]], gain: 0.8 });
    host.emit(EV.lastPupAdrift, { id });
  };

  const enter = (id: string): void => {
    const beat = queueBeat(id);
    queue.dropBefore(beat);
    switch (id) {
      case M28.pup1:
        if (host.fresh) {
          fire('start', beat);
          fire(`beat:${BEAT_OF[M28.flood] ?? 1}`, beat);
          // Old Tetsu's "Thirty seconds to spare" after the opening: said with the next beat's number, so the first pup set
          // down before the opening ends does not drop it.
          if (!said.has(EV.optionalGoal)) {
            said.add(EV.optionalGoal);
            host.emit(EV.optionalGoal);
            fire(`event:${EV.optionalGoal}`, queueBeat(M28.pup2));
          }
        }
        break;
      case M28.drain:
        // "Three. Hold on, little one" first (said as the third is set down); the cry from the alley a moment later.
        cryAt = host.elapsed() + 2.5;
        currentFor = 0;
        triedAt = null;
        vanAt = null;
        break;
      case M28.last:
        fire(`beat:${BEAT_OF[M28.last] ?? 4}`, beat);
        sweepLastPup();
        break;
      case M28.end:
        // P4-033: the flood scene (the cutscene M28_flood plays its own lines: the basket's, the spare's, the end's).
        queue.clear();
        host.emit(EV.cutsceneBasket);
        break;
    }
  };

  const syncObjective = (): void => {
    const c = host.current();
    if (c === cur) return;
    cur = c;
    progressAt = host.elapsed();
    idleFired = false;
    kittenIdleFired = false;
    queue.prune();
    if (c) enter(c);
  };

  const offs = [
    host.bus.on('mission:event', (e) => {
      if (e.type === 'objective_start') {
        syncObjective();
        queue.step();
      }
    }),
    host.bus.on('region:loaded', () => {
      regionDirty = true;
    }),
    host.bus.on('item:pickup', (e) => {
      if (!isPup(e.id)) return;
      progressAt = host.elapsed();
      carriedWetFor = 0;
      carriedWetId = e.id;
      event(EV.pupPickup);
    }),
    host.bus.on('item:deliver', (e) => {
      if (!isPup(e.id) || e.at !== SHRINE_DELIVER) return;
      progressAt = host.elapsed();
      removePup(e.id);
      const n = savedCount();
      sleepOnDais(Math.max(0, n - 1));
      host.bus.emit('sfx:play', { id: 'sfx_rat_pickup', pos: [...SHRINE_TOP], gain: 0.5 });
      if (n <= 3) {
        event(EV.pupOnShelf);
        event(EV.pupSaved(n));
        return;
      }
      // The fourth: the flood clock stops (with the spare it had), the water holds.
      const left = host.timerLeft?.(M28.flood) ?? 0;
      stoppedAt = clockT();
      host.complete(M28.flood);
      host.bus.emit('water:rise', { hold: level() });
      if (left >= SPARE_SECONDS) {
        spare = true;
        host.keep?.(KEEP.spare);
        // A raw event for the def's onEvent (the runtime's own `mission` events never reach it).
        host.bus.emit('mission:event', { type: FLOOD_SPARE.id, data: { source: 'm28', left } });
        host.emit(EV.optionalDone, { left });
      }
    }),
    host.bus.on('player:swim', (e) => {
      if (e.swimming) {
        swimSince ??= host.elapsed();
        once(EV.swimHint);
      } else swimSince = null;
    }),
    host.bus.on('stamina:exhausted', (e) => {
      if (e.exhausted && swimSince !== null) once(EV.staminaLow);
    }),
  ];

  /** The marker: the nearest pup lying round the den while the mouth is empty (the dais while one is carried). */
  const mark = (feet: Vec3Tuple): void => {
    if (!ready || !isPupObjective(cur) || pupInMouth()) return host.setMarker(null);
    let best: Vec3Tuple | null = null;
    let bestD = Infinity;
    for (const { pc } of lying.values()) {
      const p = pc.spec.mesh.position;
      const d = Math.hypot(p.x - feet[0], p.z - feet[2]);
      if (d < bestD) {
        bestD = d;
        best = [p.x, p.y + 0.05, p.z];
      }
    }
    host.setMarker(best);
  };

  /** Beat 3: the cry through the grate, the try at the drain's mouth, the van pulling up over the grate. */
  const stepDrain = (feet: Vec3Tuple, now: number, dt: number): void => {
    if (cryAt !== null && now >= cryAt) {
      host.bus.emit('sfx:play', { id: 'sfx_kitten_mew', pos: [...GRATE_AT], gain: 0.9 });
      if (!said.has(EV.kittenCry)) once(EV.kittenCry);
      cryAt = now + CRY_EVERY;
    }
    if (cur !== M28.drain) return;
    const inBox = feet[0] > DRAIN.box.min[0] - 0.15 && feet[0] < DRAIN.box.max[0] + 0.15 && feet[2] > DRAIN.box.min[1] - 0.15 && feet[1] < level() + 0.03;
    const near = flat(feet, DRAIN.at) <= DRAIN.radius && feet[1] < level() + 0.03;
    if (triedAt === null && said.has(EV.kittenCry) && (inBox || near)) {
      currentFor += dt;
      if (currentFor >= DRAIN.tryFor) {
        triedAt = now;
        host.bus.emit('sfx:play', { id: 'sfx_water_rush', pos: [DRAIN.at[0], level(), DRAIN.box.max[1] - 0.1], gain: 1 });
        event(EV.drainCurrent);
      }
    }
    // The van pulls up over the grate a moment after the try (the drain's lines go on over it).
    if (triedAt !== null && vanAt === null && now - triedAt >= VAN_AFTER) {
      vanAt = now;
      host.stageRegion?.({ van: true });
      host.bus.emit('sfx:play', { id: 'sfx_van_engine_idle', pos: [...GRATE_AT], gain: 1 });
      event(EV.vanArrives);
    }
    if (vanAt !== null && now - vanAt >= 1.6 && !said.has('van_door')) {
      said.add('van_door');
      host.bus.emit('sfx:play', { id: 'sfx_van_door_slam', pos: [...GRATE_AT], gain: 0.9 });
    }
    if (vanAt !== null && now - vanAt >= VAN_HOLD) finish(M28.drain);
  };

  /** Swimming and carrying: the stamina line, "Do not drop me!", "So cold...". */
  const stepSwim = (now: number, dt: number): void => {
    if (swimSince !== null && now - swimSince >= STAMINA_LOW_AFTER) once(EV.staminaLow);
    const pup = pupInMouth();
    if (pup && swimSince !== null) {
      if (carriedWetId !== pup) {
        carriedWetId = pup;
        carriedWetFor = 0;
      }
      if (carriedWetFor === 0) event(EV.pupCarried);
      carriedWetFor += dt;
      if (carriedWetFor >= PUP_COLD_AFTER && !said.has(`cold_${pup}`)) {
        said.add(`cold_${pup}`);
        event(EV.pupCold);
      }
    }
  };

  return {
    step(_dt: number): void {
      const now = host.elapsed();
      const dt = Math.max(0, now - lastStep);
      lastStep = now;
      syncObjective();
      const feet = host.feet();
      if (feet && (regionDirty || !ready) && host.region() === DEN_ID) {
        regionDirty = false;
        setup();
      }
      if (!ready || !feet) {
        queue.step();
        return;
      }
      if (now >= resyncAt && host.timerLeft?.(M28.flood) !== null) syncWater();
      setCurrent();
      currentFx?.update(level(), dt);
      if (!movedFrom || Math.hypot(feet[0] - movedFrom[0], feet[1] - movedFrom[1], feet[2] - movedFrom[2]) > MOVED) {
        movedFrom = [...feet];
        progressAt = now;
      }
      const left = host.timerLeft?.(M28.flood);
      if (typeof left === 'number' && left <= CLOCK_SECONDS / 2) once(EV.timerHalf);
      stepSwim(now, dt);
      stepDrain(feet, now, dt);
      mark(feet);
      queue.step();
      if (cur && (PLAY as readonly string[]).includes(cur) && !queue.busy) {
        if (!idleFired && now - progressAt > IDLE_NUDGE) {
          idleFired = true;
          fire(`idle:${IDLE_NUDGE}`, beatNow(), { barks: false });
        } else if (!kittenIdleFired && (cur === M28.drain || cur === M28.last) && now - progressAt > 15) {
          kittenIdleFired = true;
          fire('idle:15', beatNow());
        }
      }
    },
    dispose(): void {
      setCutsceneEdit(FLOOD_CUTSCENE, null);
      for (const off of offs) off();
      queue.clear();
      teardown();
    },
  };
}
