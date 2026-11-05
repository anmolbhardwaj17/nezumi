import m41Dialogue from '../../data/dialogue/M41.json';
import type { Vec3Tuple } from '../../core/events';
import { COSMETIC_MAKERS, RatModel } from '../../actors/rat';
import type { CutsceneDef } from '../../narrative/cutscene';
import { setCutsceneEdit } from '../../narrative/cutsceneData';
import { defsFromFile, triggersOf } from '../../narrative/dialogueData';
import { DialogueQueue, lineAllowed } from '../../narrative/queue';
import { inRaidTrap } from '../../systems/raid';
import { oathScrollProp } from '../../world/raid/oathScroll';
import type { MissionScript, MissionScriptHost } from '../runtime/def';
import {
  ARCADE_ID,
  BARK_PREFIX,
  BEAT_OF,
  CAUGHT_UP,
  CONNECTOR_ID,
  COOLDOWN,
  CUTSCENE,
  DEN_ID,
  EV,
  EXIT_CLOSE,
  FIND_RADIUS,
  GAS_NEAR,
  KITCHEN_ID,
  KOBU_AT,
  KOBU_BARKS,
  KOBU_BEHIND,
  KOBU_GAS,
  KOBU_ID,
  KOBU_YAW,
  M41,
  MORI_ID,
  MORI_NEAR,
  NEVER_SPOTTED,
  RAIN,
  RAN_KEY,
  SCROLL_AT,
  SCROLL_ID,
  SCROLL_YAW,
  SPOTTED_KEY,
  TRAP,
  TRAP_SEEN,
} from './data';

/** P6-043: the ids of Kobu's escort barks (`M41_bark_kobu_<state>[_2|_3]`). */
export const KOBU_BARK_ID = 'M41_bark_kobu_';

const PLAY = [M41.scroll, M41.kobu, M41.pipe, M41.counter, M41.noren, M41.walkway, M41.exit] as const;
const CARRYING = [M41.kobu, M41.pipe, M41.counter, M41.noren, M41.walkway, M41.exit] as const;
const ESCORTING = [M41.pipe, M41.counter, M41.noren, M41.walkway, M41.exit] as const;

/**
 * The objectives during which each M41.json dialogue may start (P2-116). The found lines end their beat at once (Kobu's find
 * completes m41_kobu) so they may play on the pipe beat too; the cutscene's own lines are played by its shots.
 */
export const M41_LINE_OBJECTIVES: Readonly<Record<string, readonly string[]>> = {
  M41_open: [M41.scroll, M41.kobu, M41.pipe],
  M41_kobu: [M41.kobu, M41.pipe],
  M41_raid: [M41.kobu, M41.pipe],
  M41_gas: PLAY,
  M41_scroll: CARRYING,
  M41_drain: [M41.kobu, M41.pipe],
  M41_kitchen: [M41.counter, M41.noren],
  M41_arcade: [M41.walkway, M41.exit],
  M41_mori_close: [M41.walkway, M41.exit],
  M41_dropped: CARRYING,
  M41_exit: [M41.exit],
  M41_cut1: [M41.caught],
  M41_cut2: [M41.caught],
  M41_end: [M41.caught],
  M41_caught: PLAY,
  M41_retry: PLAY,
  M41_idle: PLAY,
  M41_optional: [M41.kobu, M41.pipe, M41.counter],
  M41_optional_done: [M41.caught],
};

/**
 * Instruction lines (P2-129): none. Each step's HUD text and hint carry what to do; the brief (Tetsu, then Ginko on carrying
 * the scroll) is story that runs on while a quick player already has the scroll and Kobu, so it is not judged for pace.
 */
export const M41_INSTRUCTIONS: Readonly<Record<string, readonly string[]>> = {};

/** Reaction lines that cut in (they are about now): spotted, the scroll on the floor. */
const URGENT = new Set(['M41_caught', 'M41_dropped']);
/** Kobu's "I was so quiet" and Ginko's "Not one sighting" (M41_optional_done), added to the cutscene's last shot when clean. */
export const CLEAN_LINES = ['M41_440', 'M41_450'] as const;

/** The caught scene for this run: when Kobu was never spotted its last shot gets the clean lines too (and the time for them). */
export function caughtForRun(def: CutsceneDef, clean: boolean): CutsceneDef {
  if (!clean) return def;
  const last = def.shots.length - 1;
  return { ...def, shots: def.shots.map((s, i) => (i === last ? { ...s, lines: [...(s.lines ?? []), ...CLEAN_LINES], duration: (s.duration ?? 0) + 5 } : s)) };
}

/** The raid's men of the arcade, held still facing these yaws while the caught scene plays (Tetsu draws them to the van). */
const CUT_HOLD: Readonly<Record<string, number>> = { raid_off_1: Math.PI / 2, raid_off_2: Math.PI / 2, raid_off_3: -Math.PI / 2, [MORI_ID]: -2.36 };

/** Haru within this distance (m) of the exit (its reach is 0.6 m): the optional is marked before the run is scored. */
const MARK_AT = 1.3;
const flat = (a: readonly number[], b: readonly number[]): number => Math.hypot((a[0] ?? 0) - (b[0] ?? 0), (a[2] ?? 0) - (b[2] ?? 0));

/**
 * M41 director (P6-012). Each load of a raided region (the runtime lays the raid, `MissionDef.raid`): the den's sleeping pups
 * are taken out (the clan ran, `nestPups: false`); the oath scroll lies on Tetsu's mat until it is taken (the raid's own scroll,
 * `stageRegion({raid: {scroll}})`), and after that every load puts it straight back in the mouth (a carry does not cross a
 * link; in the connector, which is not raided, a plain carry prop); Kobu hides in the drain bed until found (an escort spawned
 * stuck, freed by `found_kobu`) and is behind Haru on every later load. The script raises every `event:` trigger of M41.json
 * (the found, the trap, the gas, the stuck and dropped scroll, Mori close, the exit close, the cutscene's two, the optional,
 * the barks) and judges Kobu's find. Kobu spotted (`escort_spotted`) loses the optional for the run (`host.keep`); clean at
 * the exit, the caught scene's last shot gets Kobu's and Ginko's lines and a raw `kobu_never_spotted` marks it.
 */
export function createM41Script(host: MissionScriptHost): MissionScript {
  setCutsceneEdit(CUTSCENE, null);
  const triggers = triggersOf(m41Dialogue);
  const fileDefs = defsFromFile(m41Dialogue);
  const known = new Set(fileDefs.map((d) => d.id));
  const queue = new DialogueQueue(host.dialogue, lineAllowed(M41_LINE_OBJECTIVES, () => host.current()));

  // Kobu's look meshed now (under the loading screen), so his spawn mid run does not mesh mid play.
  const kobuWarm = new RatModel('kobu');
  kobuWarm.setCosmetic('tail', COSMETIC_MAKERS.bandage());

  let cur: string | null = null;
  let enteredAt = host.elapsed();
  let regionDirty = true;
  let ready: string | null = null;
  const removers: Array<() => void> = [];
  let kobuOff: (() => void) | null = null;
  const once = new Set<string>();
  const last: Record<string, number> = {};
  let cleanSent = false;
  let cutHeld = false;
  let stillFrom: { at: Vec3Tuple | null; t: number } = { at: null, t: host.elapsed() };
  /** P6-043: Kobu fell behind (squeaked) and has not caught up yet; when he was first back close; a cloud by him (time). */
  let behindPending = false;
  let closeSince: number | null = null;
  let gasAt: number | null = null;
  let rainNext: number | null = null;

  const done = (id: string): boolean => host.done().includes(id);
  const beatNow = (): number => BEAT_OF[cur ?? ''] ?? 0;
  const spotted = (): boolean => host.kept?.(SPOTTED_KEY) === true;
  const fire = (trigger: string, beat = beatNow()): void => {
    for (const id of triggers[trigger] ?? []) {
      // Kobu's own barks are escort barks (one take, rotating, in the bark system): never every take from here.
      if (!known.has(id) || id.startsWith(KOBU_BARK_ID)) continue;
      if (id.includes('_b')) queue.bark(id);
      else queue.say(id, beat);
    }
  };
  /** Raises an `event:` trigger of the file (a raw mission event too, for the verify log) and says its lines. */
  const event = (type: string, data?: Record<string, unknown>, urgent = false): void => {
    host.emit(type, data);
    if (urgent) {
      queue.clear();
      host.dialogue.stop?.();
    }
    fire(`event:${type}`);
  };
  const eventOnce = (type: string, data?: Record<string, unknown>): void => {
    if (once.has(type)) return;
    once.add(type);
    event(type, data);
  };
  const emitOnce = (type: string): void => {
    if (once.has(type)) return;
    once.add(type);
    host.emit(type);
  };
  const cooled = (key: string, gap: number): boolean => {
    const now = host.elapsed();
    if (now - (last[key] ?? -Infinity) < gap) return false;
    last[key] = now;
    return true;
  };
  /** A bark of a human kind: only while a man of that kind is in the region within 10 m of Haru (the speaker stands near). */
  const barkNear = (type: string, archetype: string): boolean => {
    const feet = host.feet();
    if (!feet || once.has(type)) return false;
    if (!host.guards().some((g) => g.archetype === archetype && flat(g.pos, feet) < 10)) return false;
    once.add(type);
    host.emit(type);
    fire(`event:${type}`);
    return true;
  };

  const teardown = (): void => {
    for (const off of removers.splice(0)) off();
    kobuOff?.();
    kobuOff = null;
    ready = null;
    // A load puts Kobu straight back behind Haru: nothing to catch up on, no cloud by him.
    behindPending = false;
    closeSince = null;
    gasAt = null;
  };

  /** No line up or waiting (the script's, a bark, the director's): a Kobu line of his own may start. */
  const quiet = (): boolean => !queue.busy && !host.dialogue.active;
  /**
   * P6-043: one of Kobu's own lines the script raises (rain, gas, caught up): a raw mission event for the log, and an escort
   * bark (`M41_bark_kobu_<state>`, its takes rotating in the bark system), never all of a trigger's takes at once.
   */
  const kobuBark = (type: keyof typeof KOBU_BARKS): void => {
    host.emit(type);
    host.bus.emit('escort:bark', { id: KOBU_ID, who: KOBU_ID, state: KOBU_BARKS[type], prefix: BARK_PREFIX });
  };

  /** Kobu: hiding in the drain bed (stuck until found) or behind Haru. */
  const spawnKobu = (): void => {
    if (!host.spawnEscort) return;
    kobuOff?.();
    const feet = host.feet() ?? KOBU_AT;
    kobuOff = done(M41.kobu)
      ? host.spawnEscort({ id: KOBU_ID, at: feet, yaw: 0, behind: KOBU_BEHIND, behindTurn: 1.0, freeOn: EV.foundKobu, barkPrefix: BARK_PREFIX })
      : host.spawnEscort({ id: KOBU_ID, at: KOBU_AT, yaw: KOBU_YAW, stuck: true, freeOn: EV.foundKobu, barkPrefix: BARK_PREFIX });
  };

  /** The scroll in the mouth after a load (the raid's own scroll in a raided region, a plain carry prop in the connector). */
  const carryScroll = (region: string): void => {
    const feet = host.feet();
    if (!feet || host.carrying?.() === SCROLL_ID) return;
    if (region === CONNECTOR_ID) {
      if (host.carryProp) removers.push(host.carryProp(oathScrollProp(feet, 0)));
    } else host.stageRegion?.({ raid: { scroll: [feet[0], feet[1], feet[2]], carry: true } });
  };

  const setup = (region: string): void => {
    teardown();
    ready = region;
    if (region === DEN_ID) {
      // The clan ran: no sleeping pups in their nests (only Kobu hid, and Tetsu stayed on his mat).
      host.stageRegion?.({ nestPups: false });
      if (!done(M41.scroll)) host.stageRegion?.({ raid: { scroll: SCROLL_AT, yaw: SCROLL_YAW } });
      else carryScroll(region);
    } else if (done(M41.scroll)) carryScroll(region);
    if (region !== DEN_ID && !done(M41.kobu)) return;
    if (!done(M41.caught)) spawnKobu();
  };

  const enter = (id: string): void => {
    const beat = BEAT_OF[id] ?? 0;
    queue.dropBefore(beat);
    switch (id) {
      case M41.scroll:
        if (host.fresh) fire('start', beat);
        else if (host.kept?.(RAN_KEY)) event(EV.retry);
        host.keep?.(RAN_KEY);
        host.setMarker([SCROLL_AT[0], SCROLL_AT[1] + 0.02, SCROLL_AT[2]]);
        break;
      case M41.kobu:
        // The torches: Denki on the radio, Ginko's "Wait for the beam to pass"; the men's search bark.
        fire('beat:1', beat);
        host.setMarker([KOBU_AT[0], KOBU_AT[1] + 0.05, KOBU_AT[2]]);
        break;
      case M41.pipe: {
        const pipe = host.anchor('kitchen_pipe');
        if (pipe && host.region() === DEN_ID) host.setMarker(pipe);
        if (!host.fresh && !once.has('retry_said') && host.kept?.(RAN_KEY)) {
          once.add('retry_said');
          event(EV.retry);
        }
        break;
      }
      case M41.noren:
        // Up on counter A with Obaa Miso (in person): her kitchen, the pups sent out the back, "Go, boy!".
        fire('beat:2', beat);
        break;
      case M41.walkway:
        fire('beat:3', beat);
        break;
      case M41.caught: {
        // The caught scene has its own Kobu and Tetsu: the escort steps out; the raid's men are held still (Tetsu draws them).
        queue.clear();
        kobuOff?.();
        kobuOff = null;
        const clean = !spotted();
        setCutsceneEdit(CUTSCENE, (def) => caughtForRun(def, clean));
        holdMen(true);
        markClean();
        if (clean) emitOnce(EV.optionalDone);
        break;
      }
    }
  };

  /** The caught scene: the raid's men stand still (no senses) turned to the van and Tetsu; back to their beats at its end. */
  const holdMen = (on: boolean): void => {
    if (on === cutHeld || !host.actGuard) return;
    cutHeld = on;
    for (const [id, yaw] of Object.entries(CUT_HOLD)) host.actGuard(id, on ? { state: 'look', yaw } : null);
  };

  const syncObjective = (): void => {
    const c = host.current();
    if (c === cur) return;
    cur = c;
    enteredAt = host.elapsed();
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
      const data = (e.data ?? {}) as { source?: string };
      if (e.type === 'travel') {
        // A link is taken: the next region (or the connector) loads while the rat waits at the mouth, on the wall clock (a
        // load is up to 16 s of mission clock on a busy machine). The men of the region being left hold still meanwhile, so
        // the load itself never decides a sighting.
        for (const g of host.guards()) host.actGuard?.(g.id, { state: 'look', yaw: g.bodyYaw });
        return;
      }
      if (e.type === 'escort_spotted') {
        // A real sighting of Kobu (a guard's alert came from him, or he was seen clearly beside Haru): the optional is lost.
        host.keep?.(SPOTTED_KEY);
        if (cooled('spotted', COOLDOWN.spotted)) event(EV.kobuSpotted, { by: (e.data as { by?: string } | undefined)?.by ?? null });
      } else if (e.type === 'detected' && data.source !== 'mission' && data.source !== 'm41') {
        if (cooled('detected', COOLDOWN.detected)) {
          queue.clear();
          host.dialogue.stop?.();
          fire(`event:${EV.detected}`);
        }
      }
    }),
    host.bus.on('region:loaded', () => {
      regionDirty = true;
    }),
    host.bus.on('item:drop', (e) => {
      if (e.id !== SCROLL_ID || cur === M41.caught) return;
      if (cooled('drop', COOLDOWN.drop)) event(EV.scrollDropped, { at: e.pos }, URGENT.has('M41_dropped'));
      else host.emit(EV.scrollDropped, { at: e.pos });
    }),
    host.bus.on('item:pickup', (e) => {
      if (e.id === SCROLL_ID && done(M41.scroll)) host.emit('scroll_taken', { at: e.pos ?? null });
    }),
    host.bus.on('player:blocked', (e) => {
      if (e.reason !== 'bulky' || host.carrying?.() !== SCROLL_ID) return;
      if (cooled('stuck', 20)) event(EV.scrollStuck, { verb: e.verb });
    }),
    host.bus.on('raid:gas', (e) => {
      // P6-043: a new cloud by Kobu: his "That smell!" once the line on screen is done (Ginko's gas line may come first).
      const k = kobuOff ? (host.escort?.() ?? null) : null;
      if (k && ESCORTING.includes(cur as (typeof ESCORTING)[number]) && flat(e.pos, k.pos) <= KOBU_GAS.near) gasAt = host.elapsed();
      const feet = host.feet();
      if (!feet || flat(e.pos, feet) > GAS_NEAR || once.has(`gas_${host.region()}`)) return;
      once.add(`gas_${host.region()}`);
      event(EV.gasVent, { by: e.by });
    }),
    host.bus.on('escort:squeak', (e) => {
      if (e.reason !== 'behind' || !ESCORTING.includes(cur as (typeof ESCORTING)[number])) return;
      behindPending = true;
      closeSince = null;
      if (!cooled('behind', COOLDOWN.behind)) return;
      host.emit(EV.kobuBehind);
      fire(`event:${EV.kobuBehind}`);
    }),
    host.bus.on('escort:bark', (e) => {
      // P6-043: Kobu back with Haru after falling behind: the escort's happy bark there is his "I caught up!" (raised now, it
      // replaces the happy take before either plays: escort barks reach the queue in order).
      if (e.id !== KOBU_ID || e.prefix !== BARK_PREFIX || e.state !== 'happy' || !behindPending) return;
      behindPending = false;
      closeSince = null;
      kobuBark(EV.kobuCaughtUp);
    }),
    // The caught scene's two triggers: raised for the log, their lines (M41_cut1, M41_cut2) are played by its shots.
    host.bus.on('cutscene:start', (e) => {
      if (e.id === CUTSCENE) emitOnce(EV.tetsuStays);
    }),
    host.bus.on('cutscene:shot', (e) => {
      // Shot 4 drops the cage over Tetsu: Ginko's "Do not look back" follows the cage shot (played by shot 5).
      if (e.id === CUTSCENE && e.index === 3) emitOnce(EV.caught);
    }),
    host.bus.on('cutscene:end', (e) => {
      if (e.id !== CUTSCENE) return;
      emitOnce(EV.caught);
      holdMen(false);
    }),
  ];

  /**
   * The optional: Kobu never spotted, marked as Haru comes up to the exit (the run is scored as the exit completes, with only
   * the cutscene left: P4-035), never later.
   */
  const markClean = (): void => {
    if (cleanSent || spotted()) return;
    cleanSent = true;
    host.bus.emit('mission:event', { type: NEVER_SPOTTED, data: { source: 'm41' } });
  };

  /** Haru found Kobu: within reach of him in the drain bed (or on its bank). */
  const stepFind = (feet: Vec3Tuple): void => {
    if (cur !== M41.kobu || ready !== DEN_ID) return;
    if (flat(feet, KOBU_AT) > FIND_RADIUS || Math.abs(feet[1] - KOBU_AT[1]) > 0.25) return;
    // His squeak and the hold on Haru's tail; Ginko's optional dare once he is with her.
    host.emit(EV.foundKobu);
    fire(`event:${EV.foundKobu}`, BEAT_OF[M41.pipe]);
    if (!once.has(EV.optionalGoal)) {
      once.add(EV.optionalGoal);
      host.emit(EV.optionalGoal);
      fire(`event:${EV.optionalGoal}`, BEAT_OF[M41.pipe]);
    }
    host.complete(M41.kobu);
  };

  /**
   * P6-043: Kobu's own lines while he walks with Haru: caught up (when his happy bark was held back by its cool down), a gas
   * cloud by him, and the rain now and then on a quiet stretch (no man on to them, nothing said).
   */
  const stepKobu = (): void => {
    const k = kobuOff && ESCORTING.includes(cur as (typeof ESCORTING)[number]) ? (host.escort?.() ?? null) : null;
    const now = host.elapsed();
    if (!k) {
      closeSince = null;
      return;
    }
    if (behindPending && !k.stuck && k.gap <= CAUGHT_UP.gap) {
      closeSince ??= now;
      if (now - closeSince >= CAUGHT_UP.hold) {
        behindPending = false;
        closeSince = null;
        kobuBark(EV.kobuCaughtUp);
        return;
      }
    } else closeSince = null;
    if (gasAt !== null) {
      // P6-047: once per region (a sprayer at the rat every ~30 s had Kobu say it over and over), and at most once a gap.
      const key = `kobu_gas_${host.region()}`;
      if (now - gasAt > KOBU_GAS.wait || once.has(key)) gasAt = null;
      else if (quiet() && cooled('kobu_gas', KOBU_GAS.gap)) {
        gasAt = null;
        once.add(key);
        kobuBark(EV.kobuGas);
        return;
      }
    }
    const walking = (k.state === 'follow' || k.state === 'wait') && !k.stuck && !k.hidden && k.gap <= RAIN.near;
    if (!walking) return;
    rainNext ??= now + RAIN.first;
    if (now < rainNext || !quiet()) return;
    if (host.guards().some((g) => g.state !== 'patrol' && g.state !== 'idle' && g.state !== 'return')) return;
    rainNext = now + RAIN.gap;
    kobuBark(EV.kobuRain);
  };

  /** The places that raise a line once: the trap over the drain, Mori close, the exit close; the barks of the men. */
  const stepPlaces = (feet: Vec3Tuple): void => {
    const region = host.region();
    if (region === DEN_ID) {
      if (!once.has(EV.drainTrapped) && inRaidTrap(TRAP, feet, TRAP_SEEN)) eventOnce(EV.drainTrapped);
      if (cur === M41.kobu && host.elapsed() - enteredAt > 1.5) barkNear(EV.exterminatorsSearch, 'exterminator');
    } else if (region === KITCHEN_ID) {
      if (cur === M41.counter || cur === M41.noren) barkNear(EV.exterminatorsEnter, 'exterminator');
    } else if (region === ARCADE_ID) {
      if (cur === M41.walkway && host.elapsed() - enteredAt > 8) barkNear(EV.arcadeCrowd, 'officer');
      const mori = host.guards().find((g) => g.id === MORI_ID);
      if (mori) {
        const d = flat(mori.pos, feet);
        if (d < 11 && !once.has(EV.moriPatrol)) barkNear(EV.moriPatrol, 'mori');
        if (d < MORI_NEAR && feet[1] < 0.5 && (cur === M41.walkway || cur === M41.exit)) eventOnce(EV.moriNear);
      }
      const exit = host.anchor('east_exit');
      if (exit && cur === M41.exit && flat(exit, feet) < EXIT_CLOSE && feet[1] < 0.5) eventOnce(EV.exitClose);
      if (exit && cur === M41.exit && flat(exit, feet) < MARK_AT && feet[1] < 0.5) markClean();
    }
  };

  return {
    step(): void {
      syncObjective();
      const region = host.region();
      const feet = host.feet();
      if (feet && region && (regionDirty || ready !== region)) {
        regionDirty = false;
        if (region === DEN_ID || region === KITCHEN_ID || region === ARCADE_ID || region === CONNECTOR_ID) setup(region);
        else if (ready !== null) teardown();
      }
      if (feet) {
        stepFind(feet);
        stepPlaces(feet);
      }
      stepKobu();
      queue.step();
      // Denki's and Ginko's nudge for a player who stands still a long while in the raid (30 s without moving on this step).
      if (feet && (!stillFrom.at || flat(feet, stillFrom.at) > 0.25 || Math.abs(feet[1] - stillFrom.at[1]) > 0.25)) stillFrom = { at: feet, t: host.elapsed() };
      if (cur && PLAY.includes(cur as (typeof PLAY)[number]) && host.elapsed() - Math.max(enteredAt, stillFrom.t) > 30 && !queue.busy && !once.has(`idle_${cur}`)) {
        once.add(`idle_${cur}`);
        fire('idle:30');
      }
    },
    // The raid's men and Kobu come with the load of each raided region (a connector trip builds the kitchen in the background).
    arrivalFor: (region: string) => {
      if (region !== KITCHEN_ID && region !== DEN_ID && region !== ARCADE_ID) return null;
      return {
        warm: () => {
          const k = new RatModel('kobu');
          k.setCosmetic('tail', COSMETIC_MAKERS.bandage());
          return { objects: [k.object], dispose: () => k.dispose() };
        },
      };
    },
    dispose(): void {
      setCutsceneEdit(CUTSCENE, null);
      holdMen(false);
      for (const off of offs) off();
      queue.clear();
      host.setMarker(null);
      teardown();
      kobuWarm.dispose();
    },
  };
}
